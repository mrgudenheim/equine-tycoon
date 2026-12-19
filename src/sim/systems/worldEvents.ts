import { BREED_DEFS, STAFF_ROLE_DEFS } from '../config';
import { createGeneratedHorse } from '../entities/genetics';
import {
  findPastureSpawnTile,
  getAvailablePastures,
  getAvailableStalls,
} from '../entities/horseSim';
import { hireStaff } from '../entities/staffSim';
import type {
  ActionResult,
  EstateBuffKind,
  EstatePerkId,
  PendingWorldEvent,
  WorldState,
} from '../types';
import { formatDayStamp, pushNews, recomputeEstateRating } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import { recordExpense, recordIncome } from './economy';

export const PERMANENT_PERK_DEFS: Record<
  EstatePerkId,
  { label: string; icon: string; description: string }
> = {
  master_horsemanship: {
    label: 'Master Horsemanship Charter',
    icon: '🏅',
    description: 'Permanent +1 stat gain & +2 Bond on all Trainer schooling and private lessons.',
  },
  veterinary_charter: {
    label: 'Veterinary Excellence Charter',
    icon: '🩺',
    description: 'Permanent -35% horse strain/injury risk across schooling and competitions.',
  },
  heritage_pastures: {
    label: 'Heritage Pasture Stewardship',
    icon: '🌿',
    description: 'Permanent +20% grazing health resilience & +100 Estate Reputation.',
  },
  royal_patronage: {
    label: 'Royal Equestrian Patronage',
    icon: '👑',
    description: 'Permanent +150 Estate Reputation & prestige boost for boarding and shows.',
  },
};

export function hasActiveBuff(world: WorldState, kind: EstateBuffKind): boolean {
  return (world.activeBuffs ?? []).some((b) => b.kind === kind && b.daysRemaining > 0);
}

export function hasPermanentPerk(world: WorldState, perkId: EstatePerkId): boolean {
  return (world.permanentPerks ?? []).includes(perkId);
}

export function addOrRefreshEstateBuff(
  world: WorldState,
  kind: EstateBuffKind,
  label: string,
  description: string,
  days: number
): void {
  if (!Array.isArray(world.activeBuffs)) world.activeBuffs = [];
  const existing = world.activeBuffs.find((b) => b.kind === kind);
  if (existing) {
    existing.daysRemaining = Math.max(existing.daysRemaining, days);
    existing.label = label;
    existing.description = description;
  } else {
    world.activeBuffs.push({
      id: `buff_${world.nextId++}`,
      kind,
      label,
      description,
      daysRemaining: days,
    });
  }
}

export const WORLD_EVENT_COOLDOWN_DAYS = 12;

export function maybeTriggerWorldEvent(
  world: WorldState,
  rng: () => number = Math.random
): PendingWorldEvent | null {
  if (world.pendingWorldEvent) return null;
  if (world.totalDaysElapsed < 5) return null;
  const sinceLast = world.totalDaysElapsed - (world.lastWorldEventDay ?? 0);
  if (sinceLast < WORLD_EVENT_COOLDOWN_DAYS) return null;

  // Build eligible dynamic event pool
  const pool: (() => PendingWorldEvent)[] = [];

  // 1. Visiting Veterinary Clinic (timed 28-day buff)
  pool.push(() => ({
    id: `ev_${world.nextId++}`,
    kind: 'vet_clinic',
    title: 'Visiting Equine Veterinary Clinic',
    icon: '🩺',
    description:
      'A renowned equine sports veterinarian is hosting a regional clinic nearby. Attending gives your entire herd a health tune-up and a 28-day protective buff (-35% strain & injury risk).',
    offeredDay: world.totalDaysElapsed,
    choices: [
      {
        id: 'attend',
        label: 'Attend Vet Clinic (-$350)',
        cost: 350,
        summary: '+20 Health to all horses + 28-day Vet Clinic buff (-35% injury risk)',
      },
      {
        id: 'decline',
        label: 'Skip This Session',
        cost: 0,
        summary: 'Save your cash for now.',
      },
    ],
  }));

  // 2. Master Training Clinic (timed 25-day buff)
  pool.push(() => ({
    id: `ev_${world.nextId++}`,
    kind: 'training_clinic',
    title: 'Olympic Dressage & Jumping Clinic',
    icon: '🎓',
    description:
      'An international coach is offering a hands-on clinic for your Trainers. For the next 25 days, every schooling session and private lesson grants bonus stat growth and Bond!',
    offeredDay: world.totalDaysElapsed,
    choices: [
      {
        id: 'attend',
        label: 'Enroll Staff (-$400)',
        cost: 400,
        summary: '25-day Training Clinic buff (+1 extra stat & +2 Bond per session)',
      },
      {
        id: 'decline',
        label: 'Pass for Now',
        cost: 0,
        summary: 'Keep current schedule.',
      },
    ],
  }));

  // 3. Charity Equestrian Exhibition
  pool.push(() => ({
    id: `ev_${world.nextId++}`,
    kind: 'charity_exhibition',
    title: 'County Charity Equestrian Exhibition',
    icon: '🎪',
    description:
      'The County Agricultural Society invites your estate to host a weekend charity showcase. Sponsoring refreshments costs $250, boosts your Estate Reputation by +90, and draws enthusiastic guests for 21 days!',
    offeredDay: world.totalDaysElapsed,
    choices: [
      {
        id: 'host',
        label: 'Host Charity Showcase (-$250)',
        cost: 250,
        summary: '+90 Reputation + 21-day Estate Buzz (+$300 local patronage)',
      },
      {
        id: 'decline',
        label: 'Decline Politely',
        cost: 0,
        summary: 'No cost, no change.',
      },
    ],
  }));

  // 4. Away Competition Invitational (if estate owns a healthy adult horse)
  const readyOwned = world.horses.filter(
    (h) => !h.isBoarded && h.condition === 'healthy' && (h.restDaysRemaining ?? 0) === 0 && h.lifeStage === 'adult'
  );
  if (readyOwned.length > 0) {
    const star = [...readyOwned].sort(
      (a, b) =>
        b.stats.speed + b.stats.agility + b.stats.grace - (a.stats.speed + a.stats.agility + a.stats.grace)
    )[0];
    pool.push(() => ({
      id: `ev_${world.nextId++}`,
      kind: 'away_invitational',
      title: 'Regional Away Cup Invitational',
      icon: '🏆',
      description: `Your ${BREED_DEFS[star.breed].label} ${star.name} has been invited to the Regional Away Invitational! Covering trailering & entry ($180) could win a trophy ribbon, +60 Reputation, and up to $1,500 in prize money.`,
      offeredDay: world.totalDaysElapsed,
      choices: [
        {
          id: 'enter',
          label: `Send ${star.name} (-$180)`,
          cost: 180,
          summary: 'Compete away for $850–$1,500 purse, ribbon & +60 Reputation',
        },
        {
          id: 'decline',
          label: 'Stay Home',
          cost: 0,
          summary: `Rest ${star.name} at the estate.`,
        },
      ],
    }));
  }

  // 5. Rare Wild Mustang Opportunity (if open stall or pasture exists)
  const hasHousing = getAvailableStalls(world).length > 0 || getAvailablePastures(world).length > 0;
  if (hasHousing) {
    pool.push(() => ({
      id: `ev_${world.nextId++}`,
      kind: 'rare_horse_offer',
      title: 'Rare High-Country Mustang Adoption',
      icon: '🐎',
      description:
        'A wildlife sanctuary has a remarkably athletic, gentle-eyed Mustang prospect (88–96 genetic potentials!) looking for an experienced equestrian estate. Adopt this rare mount for $1,400?',
      offeredDay: world.totalDaysElapsed,
      choices: [
        {
          id: 'adopt',
          label: 'Adopt Rare Mustang (-$1,400)',
          cost: 1400,
          summary: 'Adds an elite Mustang prospect directly to your herd (+35 Reputation)',
        },
        {
          id: 'decline',
          label: 'Pass Opportunity',
          cost: 0,
          summary: 'Let another sanctuary take them in.',
        },
      ],
    }));
  }

  // 6. Visiting Elite Staff Offer
  const offerRole = rng() < 0.5 ? 'trainer' : 'vet';
  pool.push(() => ({
    id: `ev_${world.nextId++}`,
    kind: 'elite_staff_offer',
    title: `Elite ★4 ${STAFF_ROLE_DEFS[offerRole].label} Seeking Placement`,
    icon: STAFF_ROLE_DEFS[offerRole].icon,
    description: `A celebrated ★4 ${STAFF_ROLE_DEFS[offerRole].label} heard glowing reviews of your estate and is willing to join at a discounted signing fee ($420 instead of standard ★4 rate)!`,
    offeredDay: world.totalDaysElapsed,
    staffRole: offerRole,
    choices: [
      {
        id: 'hire',
        label: `Hire ★4 ${STAFF_ROLE_DEFS[offerRole].label} (-$420)`,
        cost: 420,
        summary: `Immediately adds a ★4 ${STAFF_ROLE_DEFS[offerRole].label} to your staff roster`,
      },
      {
        id: 'decline',
        label: 'Not Hiring Right Now',
        cost: 0,
        summary: 'Keep current payroll unchanged.',
      },
    ],
  }));

  // 7. Rare Milestone Grand Symposium -> Permanent Estate Perk (once Reputation >= 500)
  const allPerks: EstatePerkId[] = [
    'master_horsemanship',
    'veterinary_charter',
    'heritage_pastures',
    'royal_patronage',
  ];
  const unownedPerks = allPerks.filter((p) => !hasPermanentPerk(world, p));
  if (world.estateRating >= 500 && unownedPerks.length > 0 && rng() < 0.45) {
    const perkId = unownedPerks[Math.floor(rng() * unownedPerks.length)];
    const perkDef = PERMANENT_PERK_DEFS[perkId];
    const event: PendingWorldEvent = {
      id: `ev_${world.nextId++}`,
      kind: 'milestone_perk',
      title: `Grand Estate Charter: ${perkDef.label}`,
      icon: perkDef.icon,
      description: `Because of your estate's growing Reputation, the Equestrian Guild offers you a rare PERMANENT Charter! Granting this endowment unlocks ${perkDef.label} forever: ${perkDef.description}`,
      offeredDay: world.totalDaysElapsed,
      perkId,
      choices: [
        {
          id: 'claim_perk',
          label: `Endow Permanent Charter (-$1,200)`,
          cost: 1200,
          summary: `Permanent Perk: ${perkDef.description}`,
        },
        {
          id: 'decline',
          label: 'Defer Charter',
          cost: 0,
          summary: 'It may be offered again later.',
        },
      ],
    };
    world.pendingWorldEvent = event;
    world.lastWorldEventDay = world.totalDaysElapsed;
    return event;
  }

  const chosen = pool[Math.floor(rng() * pool.length)]();
  world.pendingWorldEvent = chosen;
  world.lastWorldEventDay = world.totalDaysElapsed;
  return chosen;
}

export function resolveWorldEventChoice(
  world: WorldState,
  choiceId: string,
  rng: () => number = Math.random
): ActionResult & { outcomeText?: string } {
  const ev = world.pendingWorldEvent;
  if (!ev) return { ok: false, cost: 0, reason: 'No active global event' };
  const choice = ev.choices.find((c) => c.id === choiceId);
  if (!choice) return { ok: false, cost: 0, reason: 'Invalid event choice' };

  const cost = choice.cost ?? 0;
  if (cost > 0 && world.cash < cost) {
    return {
      ok: false,
      cost,
      reason: `Insufficient funds ($${cost.toLocaleString()} required)`,
    };
  }

  let outcomeText = 'Decision recorded.';

  if (choiceId === 'decline') {
    outcomeText = `Passed on ${ev.title}.`;
    pushNews(world, outcomeText, 'info');
    world.pendingWorldEvent = null;
    return { ok: true, cost: 0, outcomeText };
  }

  if (cost > 0) {
    world.cash -= cost;
    recordExpense(world, 'breedingAndEvents', cost);
  }

  if (ev.kind === 'vet_clinic') {
    for (const h of world.horses) {
      h.needs.health = Math.min(100, h.needs.health + 20);
    }
    addOrRefreshEstateBuff(
      world,
      'vet_clinic',
      'Vet Clinic Mastery',
      '-35% horse strain & injury risk across estate',
      28
    );
    outcomeText = 'Attended Vet Clinic! Herd health +20 and 28-day Vet Clinic Mastery buff active.';
    pushNews(world, `🩺 ${outcomeText}`, 'good');
  } else if (ev.kind === 'training_clinic') {
    addOrRefreshEstateBuff(
      world,
      'training_clinic',
      'Master Training Clinic',
      '+1 bonus stat & +2 Bond on all Trainer schooling and lessons',
      25
    );
    outcomeText = 'Enrolled in Training Clinic! 25-day Master Training Clinic buff active.';
    pushNews(world, `🎓 ${outcomeText}`, 'good');
  } else if (ev.kind === 'charity_exhibition') {
    world.reputationModifier = (world.reputationModifier ?? 0) + 90;
    world.cash += 300;
    recordIncome(world, 'eventRevenue', 300);
    addOrRefreshEstateBuff(
      world,
      'guest_buzz',
      'Charity Showcase Buzz',
      'Heightened estate prestige and enthusiastic visitors',
      21
    );
    recomputeEstateRating(world);
    outcomeText = 'Charity Showcase was a hit! +90 Reputation, +$300 patronage & 21-day Buzz buff.';
    pushNews(world, `🎪 ${outcomeText}`, 'good');
  } else if (ev.kind === 'away_invitational') {
    const ready = world.horses.filter(
      (h) => !h.isBoarded && h.condition === 'healthy' && (h.restDaysRemaining ?? 0) === 0
    );
    const star = ready.sort(
      (a, b) =>
        b.stats.speed + b.stats.agility + b.stats.grace - (a.stats.speed + a.stats.agility + a.stats.grace)
    )[0];
    const avgStat = star
      ? (star.stats.speed + star.stats.agility + star.stats.grace + (star.bond ?? 0) * 0.25) / 3
      : 55;
    const roll = avgStat + rng() * 35;
    const place: 1 | 2 | 3 = roll >= 85 ? 1 : roll >= 68 ? 2 : 3;
    const purse = place === 1 ? 1500 : place === 2 ? 1050 : 650;
    const repGain = place === 1 ? 75 : place === 2 ? 50 : 30;
    world.cash += purse;
    recordIncome(world, 'eventRevenue', purse);
    world.reputationModifier = (world.reputationModifier ?? 0) + repGain;
    if (star) {
      star.needs.energy = Math.max(20, star.needs.energy - 22);
      star.bond = Math.min(100, (star.bond ?? 0) + 5);
      if (!Array.isArray(star.ribbons)) star.ribbons = [];
      star.ribbons.push({
        id: `rib_${world.nextId++}`,
        eventName: 'Regional Away Cup',
        discipline: 'jumping',
        place,
        dayStamp: formatDayStamp(world),
      });
    }
    recomputeEstateRating(world);
    outcomeText = `${star?.name ?? 'Your entry'} placed #${place} at the Regional Away Cup! Won $${purse.toLocaleString()} & +${repGain} Reputation!`;
    pushNews(world, `🏆 ${outcomeText}`, 'good');
  } else if (ev.kind === 'rare_horse_offer') {
    const freeStalls = getAvailableStalls(world);
    const freePastures = getAvailablePastures(world);
    if (freeStalls.length === 0 && freePastures.length === 0) {
      // Refund if housing became full before player clicked
      world.cash += cost;
      return { ok: false, cost: 0, reason: 'No open stall or pasture slot available for this Mustang!' };
    }
    const mustang = createGeneratedHorse(`horse_rare_${world.nextId++}`, 'mustang', rng);
    mustang.potentials = {
      speed: Math.max(88, mustang.potentials.speed),
      stamina: Math.max(92, mustang.potentials.stamina),
      agility: Math.max(90, mustang.potentials.agility),
      grace: Math.max(80, mustang.potentials.grace),
      temperament: Math.max(82, mustang.potentials.temperament),
      conformation: Math.max(90, mustang.potentials.conformation),
    };
    mustang.healthTrait = 'robust';
    mustang.healthTraitRevealed = true;
    mustang.assignedStall = freeStalls[0] ? { ...freeStalls[0] } : null;
    mustang.assignedPastureId = freePastures[0]?.id ?? null;
    if (mustang.assignedStall) {
      mustang.x = mustang.assignedStall.x + 0.5;
      mustang.y = mustang.assignedStall.y + 0.5;
    } else if (freePastures[0]) {
      const sp = findPastureSpawnTile(world, freePastures[0]);
      mustang.x = sp.x + 0.5;
      mustang.y = sp.y + 0.5;
    }
    mustang.targetX = mustang.x;
    mustang.targetY = mustang.y;
    world.horses.push(mustang);
    world.reputationModifier = (world.reputationModifier ?? 0) + 35;
    recomputePastures(world);
    recomputeEstateRating(world);
    outcomeText = `Adopted rare Mustang ${mustang.name} (${mustang.appearance.label}) into your herd (+35 Reputation)!`;
    pushNews(world, `🐎 ${outcomeText}`, 'good');
  } else if (ev.kind === 'elite_staff_offer') {
    const role = ev.staffRole ?? 'trainer';
    // Refund discounted fee first so hireStaff can run cleanly, then adjust to exact $420 discounted cost
    const standardCost = Math.round(STAFF_ROLE_DEFS[role].hireCost * (0.75 + 4 * 0.25));
    world.cash += standardCost;
    const res = hireStaff(world, role, 4);
    if (!res.ok) {
      world.cash -= standardCost;
      world.cash += cost;
      return res;
    }
    outcomeText = `Hired elite ★4 ${STAFF_ROLE_DEFS[role].label} at discounted signing fee (-$${cost})!`;
  } else if (ev.kind === 'milestone_perk' && ev.perkId) {
    if (!Array.isArray(world.permanentPerks)) world.permanentPerks = [];
    if (!world.permanentPerks.includes(ev.perkId)) {
      world.permanentPerks.push(ev.perkId);
    }
    const pDef = PERMANENT_PERK_DEFS[ev.perkId];
    recomputeEstateRating(world);
    outcomeText = `Unlocked Permanent Estate Charter: ${pDef.label}! (${pDef.description})`;
    pushNews(world, `${pDef.icon} ${outcomeText}`, 'good');
  }

  world.pendingWorldEvent = null;
  return { ok: true, cost, outcomeText };
}

export function stepWorldEventsDaily(
  world: WorldState,
  rng: () => number = Math.random
): void {
  if (Array.isArray(world.activeBuffs) && world.activeBuffs.length > 0) {
    const remaining = [];
    for (const buff of world.activeBuffs) {
      buff.daysRemaining -= 1;
      if (buff.daysRemaining > 0) {
        remaining.push(buff);
      } else {
        pushNews(world, `⏱️ ${buff.label} buff has concluded.`, 'info');
      }
    }
    world.activeBuffs = remaining;
  }
  maybeTriggerWorldEvent(world, rng);
}

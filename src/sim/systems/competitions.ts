import { COMPETITION_TIER_DEFS, DISCIPLINE_LABELS } from '../config';
import { computeHorseMarketValue } from '../entities/genetics';
import type {
  ActionResult,
  CompetitionDiscipline,
  CompetitionRecord,
  CompetitionResultEntry,
  CompetitionTier,
  Horse,
  WorldState,
} from '../types';
import { formatDayStamp, pushNews, recomputeEstateRating } from '../world/buildActions';
import { recordExpense, recordIncome } from './economy';

const RIVAL_HORSES = [
  ['Duchess Aria', 'Ashford Stables'],
  ['Crimson Comet', 'Oakridge Farm'],
  ['Northwind Jet', 'Highland Manor'],
  ['Velvet Crown', 'Silverbrook Stud'],
  ['Thunder Bolt', 'Briarwood Downs'],
  ['Celtic Star', 'Cloverfield Club'],
];

export interface EligibleCourseOption {
  id: string;
  name: string;
  ratingSummary: string;
  linkedGrandstands: number;
  footingQuality: number;
}

export function getEligibleCourses(
  world: WorldState,
  discipline: CompetitionDiscipline
): EligibleCourseOption[] {
  if (discipline === 'dressage') {
    return (world.arenas ?? [])
      .filter((a) => a.kind === 'dressage')
      .map((a) => ({
        id: a.id,
        name: a.name,
        ratingSummary: `Accuracy ${a.ratings.difficulty.toFixed(1)} · Flow ${a.ratings.flow.toFixed(1)}`,
        linkedGrandstands: a.linkedGrandstands,
        footingQuality: a.avgFootingQuality,
      }));
  }
  if (discipline === 'jumping') {
    return (world.arenas ?? [])
      .filter((a) => a.kind === 'jumping' && a.jumpSequence.length >= 2)
      .map((a) => ({
        id: a.id,
        name: a.name,
        ratingSummary: `${a.jumpSequence.length} jumps · Exc ${a.ratings.excitement.toFixed(1)}`,
        linkedGrandstands: a.linkedGrandstands,
        footingQuality: a.avgFootingQuality,
      }));
  }
  if (discipline === 'xc') {
    return (world.xcCourses ?? [])
      .filter((c) => c.obstacles.length >= 2)
      .map((c) => ({
        id: c.id,
        name: c.name,
        ratingSummary: `${c.obstacles.length} obstacles · Chal ${c.ratings.challenge.toFixed(1)}`,
        linkedGrandstands: 0,
        footingQuality: 90,
      }));
  }
  return (world.raceTracks ?? [])
    .filter((t) => t.isClosedCircuit)
    .map((t) => ({
      id: t.id,
      name: t.name,
      ratingSummary: `Thrill ${t.ratings.thrill.toFixed(1)} · Prestige ${t.ratings.prestige.toFixed(1)}`,
      linkedGrandstands: t.linkedGrandstands,
      footingQuality: t.avgFootingQuality,
    }));
}

function scoreHorseForDiscipline(
  horse: Horse,
  discipline: CompetitionDiscipline,
  footingQuality: number
): number {
  let base = 50;
  if (discipline === 'dressage') {
    base = horse.stats.grace * 0.65 + horse.effectiveTemperament * 0.25 + horse.stats.agility * 0.1;
  } else if (discipline === 'jumping') {
    base = horse.stats.agility * 0.6 + horse.stats.stamina * 0.25 + horse.stats.speed * 0.15;
  } else if (discipline === 'xc') {
    base = horse.stats.stamina * 0.45 + horse.stats.agility * 0.35 + horse.stats.speed * 0.2;
  } else {
    base = horse.stats.speed * 0.62 + horse.stats.stamina * 0.38;
  }

  // Shoe & welfare bonuses
  let shoeBonus = 0;
  if (discipline === 'racing' && horse.shoeType === 'aluminum_racing') shoeBonus = 6;
  if ((discipline === 'jumping' || discipline === 'xc') && horse.shoeType === 'studded_jump') {
    shoeBonus = 6;
  }
  const welfareBonus = ((horse.needs.happiness + horse.needs.energy) / 200) * 8;
  const bondBonus = (horse.bond / 100) * 4;
  const footingPenalty = footingQuality < 60 ? -5 : 0;
  const variance = Math.random() * 10 - 4;

  return Math.max(10, Math.min(100, Math.round((base + shoeBonus + welfareBonus + bondBonus + footingPenalty + variance) * 10) / 10));
}

export interface HostEventResult extends ActionResult {
  record?: CompetitionRecord;
  wonRibbon?: boolean;
}

export function hostCompetition(
  world: WorldState,
  discipline: CompetitionDiscipline,
  courseId: string,
  tier: CompetitionTier,
  enteredHorseIds: string[]
): HostEventResult {
  const courses = getEligibleCourses(world, discipline);
  const course = courses.find((c) => c.id === courseId);
  if (!course) {
    return { ok: false, cost: 0, reason: 'Build an eligible course for this discipline first!' };
  }

  const tierDef = COMPETITION_TIER_DEFS[tier];
  if (world.cash < tierDef.hostCost) {
    return { ok: false, cost: tierDef.hostCost, reason: 'Insufficient funds to host event' };
  }

  // Validate entered estate horses (adult, healthy, owned or boarded)
  const validEntered: Horse[] = [];
  for (const hid of enteredHorseIds.slice(0, 2)) {
    const h = world.horses.find((x) => x.id === hid);
    if (h && h.ageYears >= 3 && h.condition === 'healthy') {
      validEntered.push(h);
    }
  }

  // Deduct hosting fee
  world.cash -= tierDef.hostCost;
  recordExpense(world, 'breedingAndEvents', tierDef.hostCost);

  // Collect visitor entry fees & grandstand ticket revenue
  const eventRevenue =
    tierDef.entryFeeRevenue + course.linkedGrandstands * tierDef.spectatorBonusPerStand;
  world.cash += eventRevenue;
  recordIncome(world, 'eventRevenue', eventRevenue);

  // Build entrant pool (entered horses + 4 named AI rivals)
  const entries: CompetitionResultEntry[] = [];
  for (const h of validEntered) {
    entries.push({
      horseName: h.name,
      horseId: h.id,
      owner: h.isBoarded ? `${h.ownerName} (Boarded)` : world.estateName,
      score: scoreHorseForDiscipline(h, discipline, course.footingQuality),
      place: 0,
      prize: 0,
    });
    // Event exertion
    h.needs.energy = Math.max(18, h.needs.energy - 20);
  }

  for (let i = 0; i < 4; i++) {
    const [rName, rOwner] = RIVAL_HORSES[(world.nextId + i) % RIVAL_HORSES.length];
    const aiScore =
      Math.round((tierDef.aiSkillBase + (Math.random() * 18 - 8)) * 10) / 10;
    entries.push({
      horseName: rName,
      owner: rOwner,
      score: Math.max(20, Math.min(98, aiScore)),
      place: 0,
      prize: 0,
    });
  }

  entries.sort((a, b) => b.score - a.score);
  const prizes = [tierDef.firstPrize, tierDef.secondPrize, tierDef.thirdPrize];
  let prizePayout = 0;
  let wonRibbon = false;
  const dayStamp = formatDayStamp(world);
  const eventName = `${tierDef.label}: ${DISCIPLINE_LABELS[discipline].label}`;

  entries.forEach((e, idx) => {
    e.place = idx + 1;
    if (idx < 3) {
      e.prize = prizes[idx];
      if (e.horseId) {
        const h = world.horses.find((x) => x.id === e.horseId);
        if (h) {
          wonRibbon = true;
          prizePayout += e.prize;
          world.cash += e.prize;
          recordIncome(world, 'eventRevenue', e.prize);
          if (!h.ribbons) h.ribbons = [];
          h.ribbons.unshift({
            id: `rib_${world.nextId++}`,
            eventName,
            discipline,
            place: (idx + 1) as 1 | 2 | 3,
            dayStamp,
          });
          h.marketValue = computeHorseMarketValue(h);
        }
      }
    }
  });

  // Activate live visual riding on the hosted course & locate venue staging tile for entered horses!
  let venueTile: { x: number; y: number } | null = null;
  if (discipline === 'dressage' || discipline === 'jumping') {
    const a = world.arenas.find((x) => x.id === courseId);
    if (a) {
      a.testRideActive = true;
      const openTile =
        a.tiles.find((t) => !world.tiles[t.y]?.[t.x]?.object) ??
        a.tiles[Math.floor(a.tiles.length / 2)];
      if (openTile) venueTile = { x: openTile.x, y: openTile.y };
    }
  } else if (discipline === 'xc') {
    const c = world.xcCourses.find((x) => x.id === courseId);
    if (c) {
      c.testRideActive = true;
      venueTile = { x: c.startBox.x, y: c.startBox.y };
    }
  } else {
    const t = world.raceTracks.find((x) => x.id === courseId);
    if (t) {
      t.testRideActive = true;
      if (t.pieces.length > 0) {
        venueTile = { x: t.pieces[0].x, y: t.pieces[0].y };
      }
    }
  }

  // Queue each entered horse to be led on a lead rope to the competition venue (then home afterward!)
  if (venueTile) {
    for (const h of validEntered) {
      h.transitDest = 'competition';
      h.transitDestTile = { ...venueTile };
      h.transitVenueName = course.name;
      h.transitPath = undefined;
      h.transitWaitTicks = 0;
      h.competitionHoldTicks = 35;
    }
  }

  const record: CompetitionRecord = {
    id: `event_${world.nextId++}`,
    name: eventName,
    discipline,
    tier,
    courseName: course.name,
    dayStamp,
    entries,
    eventRevenue,
    prizePayout,
  };

  if (!world.competitionHistory) world.competitionHistory = [];
  world.competitionHistory.unshift(record);
  if (world.competitionHistory.length > 20) world.competitionHistory.length = 20;

  recomputeEstateRating(world);
  const winner = entries[0];
  pushNews(
    world,
    `🏆 ${eventName} at ${course.name}: ${winner.horseName} won 1st! (+$${(eventRevenue + prizePayout).toLocaleString()} total earned)`,
    wonRibbon ? 'good' : 'info'
  );

  return { ok: true, cost: tierDef.hostCost, record, wonRibbon };
}

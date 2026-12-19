import { getTrainerMaxLessonsPerDay, GUEST_ARCHETYPE_DEFS } from '../config';
import { recordIncome } from '../systems/economy';
import { findPath } from '../systems/pathfinding';
import { getGrandstandAccessStatus } from '../world/accessRules';
import type {
  Guest,
  GuestArchetype,
  Rotation,
  TileCoord,
  WorldState,
} from '../types';
import { formatDayStamp } from '../world/buildActions';
import {
  hasCleanEstateTack,
  hasOnlyDirtyEstateTack,
  wearBarnTack,
} from '../world/barnBuilder';

const GUEST_FIRST = [
  'Emma', 'Lucas', 'Maya', 'Noah', 'Chloe', 'Ethan', 'Zoe', 'Jack',
  'Ava', 'Leo', 'Grace', 'Henry', 'Olivia', 'Liam', 'Sophia', 'Ben',
  'Harper', 'Milo', 'Stella', 'Aiden', 'Ruby', 'Caleb',
];

const GUEST_LAST = [
  'Miller', 'Chen', 'Davis', 'Patel', 'Brooks', 'Rivera', 'Kim', 'Wright',
  'Cooper', 'Morgan', 'Foster', 'Bell', 'Ward', 'Hayes', 'Price', 'Ross',
];

function addGuestThought(
  world: WorldState,
  guest: Guest,
  text: string,
  tone: 'good' | 'neutral' | 'warn'
): void {
  guest.thoughts.unshift({
    text,
    tone,
    dayStamp: formatDayStamp(world),
  });
  if (guest.thoughts.length > 12) {
    guest.thoughts.length = 12;
  }
}

function dirToFacing(dx: number, dy: number): Rotation {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 1 : 3;
  return dy >= 0 ? 2 : 0;
}

function getEntranceTile(world: WorldState): TileCoord {
  return { x: Math.floor(world.size / 2), y: world.size - 2 };
}

function findTreatStandTile(world: WorldState): TileCoord | null {
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      if (world.tiles[y][x].object?.type === 'treat_stand') {
        return { x, y };
      }
    }
  }
  return null;
}

function hasTrashBinNearby(world: WorldState, x: number, y: number, radius = 4): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (world.tiles[ny]?.[nx]?.object?.type === 'trash_bin') return true;
    }
  }
  return false;
}

function pickAvailableArchetype(world: WorldState): GuestArchetype | null {
  const weights: [GuestArchetype, number][] = [];
  const hasTrail = (world.trails ?? []).some((t) => t.length >= 4);
  const hasArena = (world.arenas ?? []).length > 0;
  const hasTrainer = (world.staff ?? []).some((s) => s.role === 'trainer');
  const hasHorse = (world.horses ?? []).length > 0;
  const hasBoarders = (world.boardingContracts ?? []).length > 0;
  const hasAttractions =
    (world.raceTracks ?? []).some((r) => r.isClosedCircuit) ||
    (world.pastures ?? []).length > 0 ||
    (world.barns ?? []).length > 0 ||
    hasArena;

  if (hasTrail) weights.push(['trail_rider', 35]);
  if (hasArena && hasTrainer && hasHorse) weights.push(['lesson_student', 40]);
  if (hasBoarders) weights.push(['boarder_visitor', 24]);
  if (hasAttractions) weights.push(['spectator', 30]);

  if (weights.length === 0) return null;
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let roll = Math.random() * total;
  for (const [arch, w] of weights) {
    roll -= w;
    if (roll <= 0) return arch;
  }
  return weights[0][0];
}

function assignGuestDestination(world: WorldState, guest: Guest): boolean {
  const start = {
    x: Math.max(0, Math.min(world.size - 1, Math.floor(guest.x))),
    y: Math.max(0, Math.min(world.size - 1, Math.floor(guest.y))),
  };

  let dest: TileCoord | null = null;

  if (guest.archetype === 'trail_rider') {
    const trails = (world.trails ?? []).filter((t) => t.length >= 4);
    if (trails.length > 0) {
      const chosen = trails[Math.floor(Math.random() * trails.length)];
      dest = chosen.trailhead;
      guest.targetCourseId = chosen.id;
      guest.activityLabel = `Heading to ${chosen.name}`;
    }
  } else if (guest.archetype === 'lesson_student') {
    const arenas = world.arenas ?? [];
    if (arenas.length > 0) {
      const chosen = arenas[Math.floor(Math.random() * arenas.length)];
      dest = chosen.tiles[Math.floor(chosen.tiles.length / 2)];
      guest.targetCourseId = chosen.id;
      guest.activityLabel = `Walking to lesson at ${chosen.name}`;
    }
  } else if (guest.archetype === 'boarder_visitor') {
    const contracts = world.boardingContracts ?? [];
    if (contracts.length > 0) {
      const c = contracts[Math.floor(Math.random() * contracts.length)];
      const horse = world.horses.find((h) => h.id === c.horseId);
      if (horse) {
        dest = {
          x: Math.max(0, Math.min(world.size - 1, Math.floor(horse.x))),
          y: Math.max(0, Math.min(world.size - 1, Math.floor(horse.y))),
        };
        guest.targetHorseId = horse.id;
        guest.name = c.ownerName;
        guest.activityLabel = `Visiting boarded horse ${horse.name}`;
      }
    }
  } else {
    // Spectator: visit an accessible Grandstand (via front or side entry), Bench, Pasture, or Barn
    const spots: { tile: TileCoord; label: string }[] = [];
    const seenGrandstands = new Set<string>();
    for (let y = 0; y < world.size; y++) {
      for (let x = 0; x < world.size; x++) {
        const obj = world.tiles[y][x].object;
        if (obj?.type === 'grandstand') {
          const origin = obj.partOf ?? { x, y };
          const gKey = `${origin.x},${origin.y}`;
          if (seenGrandstands.has(gKey)) continue;
          seenGrandstands.add(gKey);
          const originObj = world.tiles[origin.y]?.[origin.x]?.object;
          const gFacing = (originObj?.facing ?? obj.facing ?? 0) as Rotation;
          const access = getGrandstandAccessStatus(world, origin.x, origin.y, gFacing);
          if (access.clearTiles.length > 0) {
            const pickTile = access.clearTiles[Math.floor(Math.random() * access.clearTiles.length)];
            spots.push({ tile: pickTile, label: 'Watching from Grandstand' });
          }
        } else if (obj?.type === 'bench') {
          spots.push({ tile: { x, y }, label: 'Relaxing on viewing bench' });
        }
      }
    }
    for (const p of world.pastures ?? []) {
      if (p.tiles.length > 0) {
        spots.push({ tile: p.tiles[0], label: `Admiring horses at ${p.name}` });
      }
    }
    for (const b of world.barns ?? []) {
      if (b.tiles.length > 0) {
        spots.push({ tile: b.tiles[0], label: `Touring ${b.name}` });
      }
    }
    if (spots.length > 0) {
      const pick = spots[Math.floor(Math.random() * spots.length)];
      dest = pick.tile;
      guest.activityLabel = pick.label;
    }
  }

  if (!dest) return false;
  const path = findPath(world, start, dest, 1200);
  if (!path) {
    // Try adjacent walkable tile around destination (e.g., outside fenced pasture)
    const adj: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    for (const [dx, dy] of adj) {
      const p2 = findPath(world, start, { x: dest.x + dx, y: dest.y + dy }, 900);
      if (p2) {
        guest.targetTile = { x: dest.x + dx, y: dest.y + dy };
        guest.path = p2;
        guest.state = 'walking';
        return true;
      }
    }
    return false;
  }

  guest.targetTile = dest;
  guest.path = path;
  guest.state = 'walking';
  return true;
}

export const DEFAULT_MAX_GUESTS = 26;
export const MOBILE_MAX_GUESTS = 14;

export function spawnGuest(world: WorldState, revenueMult = 1): Guest | null {
  const arch = pickAvailableArchetype(world);
  if (!arch) return null;
  const def = GUEST_ARCHETYPE_DEFS[arch];
  const entrance = getEntranceTile(world);
  const first = GUEST_FIRST[(world.nextId * 7) % GUEST_FIRST.length];
  const last = GUEST_LAST[(world.nextId * 13) % GUEST_LAST.length];
  const shirtHex = def.colors[world.nextId % def.colors.length];

  const guest: Guest = {
    id: `guest_${world.nextId++}`,
    name: `${first} ${last}`,
    archetype: arch,
    shirtHex,
    happiness: 72,
    energy: 95,
    cash: 90 + Math.floor(Math.random() * 140),
    spent: 0,
    state: 'arriving',
    activityLabel: 'Arriving at estate',
    targetTile: null,
    x: entrance.x + 0.5,
    y: entrance.y + 0.5,
    facing: 0,
    path: [],
    animPhase: 0,
    activityTicksRemaining: 0,
    visitTicks: 0,
    boughtTreat: false,
    paidMainActivity: false,
    thoughts: [],
  };

  // Charge gate entry fee for non-boarders
  const gateFee = world.pricing.gateEntry;
  const fairGate = Math.max(8, Math.round(world.estateRating / 38));
  if (arch !== 'boarder_visitor' && gateFee > 0) {
    if (gateFee > fairGate + 10) {
      addGuestThought(
        world,
        guest,
        `Gate entry ($${gateFee}) is way too pricey for this estate!`,
        'warn'
      );
      guest.happiness = 42;
      guest.state = 'leaving';
      guest.activityLabel = 'Leaving (prices too high)';
      world.guests.push(guest);
      return guest;
    }
    guest.cash -= gateFee;
    guest.spent += gateFee;
    const gatePayout = Math.round(gateFee * revenueMult);
    world.cash += gatePayout;
    recordIncome(world, 'gateTickets', gatePayout);
    if (gateFee <= fairGate - 3) {
      addGuestThought(world, guest, 'Great value gate admission!', 'good');
      guest.happiness = Math.min(100, guest.happiness + 6);
    }
  }

  if (!assignGuestDestination(world, guest)) {
    guest.state = 'leaving';
    guest.activityLabel = 'Could not reach destination';
    addGuestThought(
      world,
      guest,
      'I could not find an open gate or path to get around!',
      'warn'
    );
  }

  world.guests.push(guest);
  return guest;
}

function beginMainActivity(world: WorldState, guest: Guest, revenueMult = 1): void {
  guest.state = 'activity';
  guest.activityTicksRemaining = 26;

  if (guest.archetype === 'trail_rider') {
    const trail = world.trails?.find((t) => t.id === guest.targetCourseId);
    const fee = world.pricing.trailTicket;
    const fair = trail ? Math.round(18 + trail.ratings.scenic * 4.2) : 25;
    if (fee > fair + 18 || guest.cash < fee) {
      addGuestThought(world, guest, `$${fee} is too much for this trail ride!`, 'warn');
      guest.happiness = Math.max(20, guest.happiness - 18);
      guest.activityTicksRemaining = 6;
      return;
    }
    guest.cash -= fee;
    guest.spent += fee;
    guest.paidMainActivity = true;
    const trailPayout = Math.round(fee * revenueMult);
    world.cash += trailPayout;
    recordIncome(world, 'trailTickets', trailPayout);
    guest.activityLabel = `Riding ${trail?.name ?? 'trail'}`;
    // Mount the trail rider onto an available healthy adult estate horse along the real trail route!
    if (trail && trail.route.length >= 2) {
      const trailHorse = world.horses.find(
        (h) =>
          h.condition === 'healthy' &&
          (h.restDaysRemaining ?? 0) === 0 &&
          h.lifeStage === 'adult' &&
          !h.mountedRider &&
          !h.leadByStaffId &&
          h.needs.energy > 35
      );
      if (trailHorse) {
        const routePts = [
          ...trail.route.map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 })),
          ...[...trail.route].reverse().slice(1).map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 })),
        ];
        const rideTicks = Math.min(72, Math.max(26, routePts.length * 6));
        trailHorse.mountedRider = {
          discipline: 'trail',
          jerseyHex: guest.shirtHex,
          riderName: guest.name,
          guestId: guest.id,
          courseId: trail.id,
        };
        trailHorse.rideRoute = routePts;
        trailHorse.rideRouteIndex = 0;
        trailHorse.rideTicksRemaining = rideTicks;
        trailHorse.x = routePts[0].x;
        trailHorse.y = routePts[0].y;
        trailHorse.jumpArc = 0;
        guest.mountedHorseId = trailHorse.id;
        guest.activityTicksRemaining = rideTicks;
      }
    }
    if (trail && trail.ratings.safety < 6.0 && Math.random() < 0.1) {
      addGuestThought(
        world,
        guest,
        'Took a minor bump on that steep trail — resting on a bench to catch my breath!',
        'warn'
      );
      guest.happiness = Math.max(25, guest.happiness - 14);
      guest.energy = Math.max(15, guest.energy - 35);
      guest.state = 'resting';
      guest.activityLabel = 'Resting after a trail bump';
      guest.activityTicksRemaining = 28;
      return;
    }
    if (trail && trail.ratings.scenic >= 6.5) {
      addGuestThought(world, guest, `${trail.name} was gorgeous and peaceful!`, 'good');
      guest.happiness = Math.min(100, guest.happiness + 16);
    } else {
      addGuestThought(world, guest, 'Nice casual trail ride, though more trees/bridges would help.', 'neutral');
      guest.happiness = Math.min(100, guest.happiness + 6);
    }
  } else if (guest.archetype === 'lesson_student') {
    const arena = world.arenas?.find((a) => a.id === guest.targetCourseId);
    const trainers = world.staff.filter(
      (s) => s.role === 'trainer' && (s.restDaysRemaining ?? 0) === 0
    );
    const availableTrainer = trainers.find(
      (s) => (s.lessonsToday ?? 0) < getTrainerMaxLessonsPerDay(s.skill)
    );
    if (trainers.length > 0 && !availableTrainer) {
      addGuestThought(
        world,
        guest,
        'All trainers are fully booked for lessons today — hire another Trainer!',
        'warn'
      );
      guest.happiness = Math.max(35, guest.happiness - 10);
      guest.activityLabel = 'Trainers booked today';
      guest.activityTicksRemaining = 6;
      return;
    }
    const trainer = availableTrainer ?? trainers[0];
    const fee = world.pricing.lessonFee;
    const cleanTackBonus = hasCleanEstateTack(world) ? 8 : 0;
    const fair =
      35 +
      (trainer ? trainer.skill * 11 : 0) +
      (arena ? Math.round(arena.ratings.excitement * 4) : 0) +
      cleanTackBonus;
    if (fee > fair + 22 || guest.cash < fee) {
      addGuestThought(world, guest, `Riding lessons ($${fee}) feel overpriced here.`, 'warn');
      guest.happiness = Math.max(20, guest.happiness - 16);
      guest.activityTicksRemaining = 6;
      return;
    }
    guest.cash -= fee;
    guest.spent += fee;
    guest.paidMainActivity = true;
    const lessonPayout = Math.round(fee * revenueMult);
    world.cash += lessonPayout;
    recordIncome(world, 'lessonFees', lessonPayout);
    wearBarnTack(world, null, 6);
    if (hasOnlyDirtyEstateTack(world)) {
      addGuestThought(world, guest, 'The lesson saddles could use a good cleaning.', 'warn');
    }
    guest.activityLabel = `Taking lesson at ${arena?.name ?? 'arena'}`;

    // Check horse temperament & arena footing quality for authentic RCT feedback!
    const schoolHorse = world.horses.find((h) => !h.isBoarded && h.condition === 'healthy') ?? world.horses[0];
    if (
      ((schoolHorse && schoolHorse.effectiveTemperament < 38) ||
        (arena && (arena.avgFootingQuality < 55 || arena.ratings.safety < 5.5))) &&
      Math.random() < 0.1
    ) {
      addGuestThought(
        world,
        guest,
        `Took a small tumble during my lesson — sitting out on a bench to recover!`,
        'warn'
      );
      guest.happiness = Math.max(25, guest.happiness - 14);
      guest.energy = Math.max(15, guest.energy - 35);
      guest.state = 'resting';
      guest.activityLabel = 'Resting after a riding tumble';
      guest.activityTicksRemaining = 28;
      return;
    }
    if (schoolHorse && schoolHorse.effectiveTemperament < 42) {
      addGuestThought(
        world,
        guest,
        `${schoolHorse.name} was way too hot/energetic for my lesson! (Try less grain or Calming)`,
        'warn'
      );
      guest.happiness = Math.max(30, guest.happiness - 10);
    } else if (arena && arena.avgFootingQuality < 60) {
      addGuestThought(world, guest, `The arena footing at ${arena.name} needs dragging!`, 'warn');
      guest.happiness = Math.max(35, guest.happiness - 8);
    } else {
      addGuestThought(
        world,
        guest,
        `Fantastic riding lesson with ${trainer?.name ?? 'the trainer'}!`,
        'good'
      );
      guest.happiness = Math.min(100, guest.happiness + 18);
    }
  } else if (guest.archetype === 'boarder_visitor') {
    const horse = world.horses.find((h) => h.id === guest.targetHorseId);
    guest.activityLabel = `Spending time with ${horse?.name ?? 'their horse'}`;
    if (!horse) return;
    if (horse.condition !== 'healthy') {
      addGuestThought(
        world,
        guest,
        `My boarded horse ${horse.name} is unwell — please call a Vet or Farrier!`,
        'warn'
      );
      guest.happiness = Math.max(20, guest.happiness - 22);
    } else if (horse.needs.happiness >= 75) {
      addGuestThought(
        world,
        guest,
        `${horse.name} looks so happy and well cared for here!`,
        'good'
      );
      guest.happiness = Math.min(100, guest.happiness + 16);
    } else {
      addGuestThought(
        world,
        guest,
        `${horse.name} could use cleaner bedding and fresher feed.`,
        'warn'
      );
      guest.happiness = Math.max(35, guest.happiness - 8);
    }
  } else {
    // Spectator
    const tracks = (world.raceTracks ?? []).filter((t) => t.isClosedCircuit);
    if (tracks.length > 0 && tracks[0].ratings.thrill >= 5.5) {
      addGuestThought(world, guest, `Watching ${tracks[0].name} is thrilling!`, 'good');
      guest.happiness = Math.min(100, guest.happiness + 14);
    } else {
      addGuestThought(world, guest, 'Such a charming equestrian countryside!', 'good');
      guest.happiness = Math.min(100, guest.happiness + 8);
    }
  }

  // Rainy or snowy weather dampens outdoor joy slightly
  if (world.weather === 'rainy') {
    guest.happiness = Math.max(25, guest.happiness - 5);
  } else if (world.weather === 'snowy') {
    guest.happiness = Math.max(30, guest.happiness - 2);
  }
}

export function stepGuests(
  world: WorldState,
  stepFactor: number,
  maxGuestsCap = DEFAULT_MAX_GUESTS
): void {
  if (!world.guests) world.guests = [];

  const naturalMaxGuests = Math.min(DEFAULT_MAX_GUESTS, 3 + Math.floor(world.estateRating / 38));
  const maxGuests = Math.max(1, Math.min(maxGuestsCap, naturalMaxGuests));
  // Keep estate income equivalent when compact/mobile viewports render fewer simultaneous visitors
  const revenueMult =
    maxGuests < naturalMaxGuests ? Math.min(1.85, naturalMaxGuests / maxGuests) : 1;

  // Spawn new guests if estate is open
  if (world.estateOpen) {
    const weatherMult =
      world.weather === 'rainy' ? 0.55 : world.weather === 'snowy' ? 0.65 : 1.0;
    const spawnChance = 0.022 * weatherMult * stepFactor;
    if (world.guests.length < maxGuests && Math.random() < spawnChance) {
      spawnGuest(world, revenueMult);
    }
  }

  const entrance = getEntranceTile(world);
  const toRemove = new Set<string>();

  for (const guest of world.guests) {
    guest.visitTicks += stepFactor;

    if (guest.path.length > 0) {
      const wp = guest.path[0];
      const tx = wp.x + 0.5;
      const ty = wp.y + 0.5;
      const dx = tx - guest.x;
      const dy = ty - guest.y;
      const dist = Math.hypot(dx, dy);
      const speed = 0.095 * stepFactor;
      if (dist <= speed) {
        guest.x = tx;
        guest.y = ty;
        guest.path.shift();
      } else {
        guest.x += (dx / dist) * speed;
        guest.y += (dy / dist) * speed;
        guest.facing = dirToFacing(dx, dy);
      }
      guest.animPhase += 0.34 * stepFactor;
      continue;
    }

    // Arrived at path end
    if (guest.state === 'leaving') {
      const distToExit = Math.hypot(guest.x - (entrance.x + 0.5), guest.y - (entrance.y + 0.5));
      if (distToExit <= 1.2 || guest.visitTicks > 320) {
        toRemove.add(guest.id);
      } else {
        const start = {
          x: Math.max(0, Math.min(world.size - 1, Math.floor(guest.x))),
          y: Math.max(0, Math.min(world.size - 1, Math.floor(guest.y))),
        };
        const exitPath = findPath(world, start, entrance, 900);
        if (exitPath && exitPath.length > 0) guest.path = exitPath;
        else toRemove.add(guest.id);
      }
    } else if (guest.state === 'walking') {
      if (!guest.paidMainActivity) {
        beginMainActivity(world, guest, revenueMult);
      } else {
        // Arrived at Treat Stand secondary stop!
        const cupPrice = world.pricing.treatCupPrice;
        if (!guest.boughtTreat && guest.cash >= cupPrice && cupPrice <= 9) {
          guest.boughtTreat = true;
          guest.cash -= cupPrice;
          guest.spent += cupPrice;
          const treatPayout = Math.round(cupPrice * revenueMult);
          world.cash += treatPayout;
          recordIncome(world, 'treatStandSales', treatPayout);
          // Boost a horse in a treat-allowed pasture!
          const friendlyPastures = world.pastures.filter((p) => p.allowGuestTreats);
          const fedHorse = world.horses.find(
            (h) =>
              h.assignedPastureId &&
              friendlyPastures.some((p) => p.id === h.assignedPastureId)
          );
          if (fedHorse) {
            fedHorse.needs.happiness = Math.min(100, fedHorse.needs.happiness + 6);
            addGuestThought(
              world,
              guest,
              `Feeding carrots to ${fedHorse.name} made my day!`,
              'good'
            );
            guest.happiness = Math.min(100, guest.happiness + 10);
          } else {
            addGuestThought(world, guest, 'Grabbed a cup of carrots at the Treat Stand!', 'good');
            guest.happiness = Math.min(100, guest.happiness + 5);
          }
          // Tiny litter chance on nearby footpath if no Trash Bin is placed!
          const gx = Math.floor(guest.x);
          const gy = Math.floor(guest.y);
          const curTile = world.tiles[gy]?.[gx];
          if (
            curTile &&
            (curTile.surface === 'path_gravel' || curTile.surface === 'path_cobble') &&
            !hasTrashBinNearby(world, gx, gy, 4) &&
            Math.random() < 0.35
          ) {
            curTile.pathCleanliness = Math.max(20, (curTile.pathCleanliness ?? 100) - 22);
          }
        }
        // Head out after treat stop
        guest.state = 'leaving';
        guest.activityLabel = 'Heading home happily';
        const exitPath = findPath(
          world,
          { x: Math.floor(guest.x), y: Math.floor(guest.y) },
          entrance,
          900
        );
        if (exitPath) guest.path = exitPath;
      }
    } else if (guest.state === 'activity') {
      guest.activityTicksRemaining -= stepFactor;
      guest.animPhase += 0.1 * stepFactor;
      if (guest.activityTicksRemaining <= 0) {
        if (guest.mountedHorseId) {
          const mh = world.horses.find((h) => h.id === guest.mountedHorseId);
          if (mh && mh.mountedRider?.guestId === guest.id) {
            mh.mountedRider = null;
            mh.rideRoute = undefined;
            mh.rideTicksRemaining = undefined;
            mh.jumpArc = 0;
          }
          guest.mountedHorseId = null;
        }
        // Optional stop at Carrot Treat Stand before heading home!
        const stand = !guest.boughtTreat ? findTreatStandTile(world) : null;
        const start = {
          x: Math.max(0, Math.min(world.size - 1, Math.floor(guest.x))),
          y: Math.max(0, Math.min(world.size - 1, Math.floor(guest.y))),
        };
        const standPath = stand && Math.random() < 0.65 ? findPath(world, start, stand, 800) : null;
        if (standPath && standPath.length > 0) {
          guest.state = 'walking';
          guest.activityLabel = 'Visiting Carrot Treat Stand';
          guest.path = standPath;
        } else {
          guest.state = 'leaving';
          guest.activityLabel = 'Heading home';
          const exitPath = findPath(world, start, entrance, 900);
          if (exitPath) guest.path = exitPath;
        }
      }
    } else if (guest.state === 'resting') {
      guest.activityTicksRemaining -= stepFactor;
      guest.animPhase += 0.05 * stepFactor;
      if (guest.activityTicksRemaining <= 0) {
        guest.state = 'leaving';
        guest.activityLabel = 'Heading home after resting';
        const start = {
          x: Math.max(0, Math.min(world.size - 1, Math.floor(guest.x))),
          y: Math.max(0, Math.min(world.size - 1, Math.floor(guest.y))),
        };
        const exitPath = findPath(world, start, entrance, 900);
        if (exitPath && exitPath.length > 0) guest.path = exitPath;
        else toRemove.add(guest.id);
      }
    }
  }

  if (toRemove.size > 0) {
    world.guests = world.guests.filter((g) => !toRemove.has(g.id));
  }
}

export interface AggregatedThought {
  text: string;
  tone: 'good' | 'neutral' | 'warn';
  count: number;
}

export function aggregateGuestThoughts(world: WorldState): AggregatedThought[] {
  const map = new Map<string, AggregatedThought>();
  for (const g of world.guests ?? []) {
    for (const th of g.thoughts) {
      const existing = map.get(th.text);
      if (existing) existing.count++;
      else map.set(th.text, { text: th.text, tone: th.tone, count: 1 });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
}

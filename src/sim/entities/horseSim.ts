import { BIOME_DEFS, BREED_DEFS, FORAGE_DEFS, GRAIN_DEFS, SHOE_DEFS, TICKS_PER_DAY } from '../config';
import { recordExpense, recordIncome } from '../systems/economy';
import {
  computeEffectiveTemperament,
  resolveHorseFeedPlan,
} from '../systems/nutrition';
import { findPath, isPastureFixtureObstacle, isPathBlockingObject } from '../systems/pathfinding';
import type {
  ActionResult,
  HorseBreed,
  MarketListing,
  PastureFacility,
  Rotation,
  ShoeType,
  TileCoord,
  WorldState,
} from '../types';
import { isStallAccessible } from '../world/barnBuilder';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import {
  getPastureHayFeederCoverage,
  getPastureShelterCoverage,
  getRunInEntranceOffset,
  recomputePastures,
} from '../world/pastureBuilder';
import { computeHorseMarketValue, createGeneratedHorse } from './genetics';

export const MARKET_REFRESH_COST = 150;
export const MARKET_SIZE = 7;
export const MARKET_PASSIVE_INTERVAL_DAYS = 2;

export function getDaysUntilMarketRefresh(world: WorldState): number {
  const elapsed = world.totalDaysElapsed - (world.lastMarketRefreshDay ?? 0);
  return Math.max(0, MARKET_PASSIVE_INTERVAL_DAYS - elapsed);
}

export function getAllStallTiles(world: WorldState): TileCoord[] {
  const stalls: TileCoord[] = [];
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      if (world.tiles[y][x].object?.type === 'stall') {
        stalls.push({ x, y });
      }
    }
  }
  return stalls;
}

export function isStallOccupied(world: WorldState, tile: TileCoord, excludeHorseId?: string): boolean {
  return world.horses.some(
    (h) =>
      h.id !== excludeHorseId &&
      ((h.assignedStall !== null &&
        h.assignedStall.x === tile.x &&
        h.assignedStall.y === tile.y) ||
        (h.tempRecoveryStall != null &&
          h.tempRecoveryStall.x === tile.x &&
          h.tempRecoveryStall.y === tile.y))
  );
}

export function getAvailableStalls(world: WorldState, excludeHorseId?: string): TileCoord[] {
  const free = getAllStallTiles(world).filter((s) => !isStallOccupied(world, s, excludeHorseId));
  // Prefer aisle-accessible stalls before any blocked stalls
  free.sort((a, b) => Number(isStallAccessible(world, b.x, b.y)) - Number(isStallAccessible(world, a.x, a.y)));
  return free;
}

export function getPastureHorseCount(world: WorldState, pastureId: string, excludeHorseId?: string): number {
  return world.horses.filter(
    (h) => h.id !== excludeHorseId && h.assignedPastureId === pastureId
  ).length;
}

export function getAvailablePastures(world: WorldState, excludeHorseId?: string): PastureFacility[] {
  return world.pastures.filter(
    (p) => getPastureHorseCount(world, p.id, excludeHorseId) < p.capacity
  );
}

export function refreshHorseMarket(world: WorldState, rng: () => number = Math.random): void {
  // Shuffle all 13 breeds so every market rotation guarantees 7 distinct breeds across the full roster
  const breeds = Object.keys(BREED_DEFS) as HorseBreed[];
  for (let i = breeds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = breeds[i];
    breeds[i] = breeds[j];
    breeds[j] = tmp;
  }
  const listings: MarketListing[] = [];
  for (let i = 0; i < MARKET_SIZE; i++) {
    const breed = i < breeds.length ? breeds[i] : breeds[Math.floor(rng() * breeds.length)];
    const horse = createGeneratedHorse(`horse_${world.nextId++}`, breed, rng);
    const markup = 0.92 + rng() * 0.18;
    const askingPrice = Math.max(500, Math.round((horse.marketValue * markup) / 50) * 50);
    listings.push({
      id: `listing_${world.nextId++}`,
      horse,
      askingPrice,
      vetExamined: false,
      listedDay: world.totalDaysElapsed,
    });
  }
  world.market = listings;
  world.lastMarketRefreshDay = world.totalDaysElapsed;
}

/**
 * Passively rotate the Horse Market over time: retires the 2 oldest listings and refills
 * back up to MARKET_SIZE with fresh breeds not currently listed so the market feels alive.
 */
export function rotateHorseMarketPassive(
  world: WorldState,
  rng: () => number = Math.random
): number {
  if (world.market.length === 0) {
    refreshHorseMarket(world, rng);
    return world.market.length;
  }
  // Drop up to 2 oldest listings (keeping newer ones so players don't lose every prospect overnight)
  const retireCount = Math.min(2, world.market.length);
  const kept = world.market.slice(retireCount);
  const presentBreeds = new Set<HorseBreed>(kept.map((l) => l.horse.breed));
  const allBreeds = Object.keys(BREED_DEFS) as HorseBreed[];
  const freshPool = allBreeds.filter((b) => !presentBreeds.has(b));
  const sourcePool = freshPool.length > 0 ? freshPool : [...allBreeds];
  for (let i = sourcePool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = sourcePool[i];
    sourcePool[i] = sourcePool[j];
    sourcePool[j] = tmp;
  }

  let added = 0;
  while (kept.length < MARKET_SIZE) {
    const breed =
      added < sourcePool.length
        ? sourcePool[added]
        : allBreeds[Math.floor(rng() * allBreeds.length)];
    const horse = createGeneratedHorse(`horse_${world.nextId++}`, breed, rng);
    const markup = 0.92 + rng() * 0.18;
    const askingPrice = Math.max(500, Math.round((horse.marketValue * markup) / 50) * 50);
    kept.push({
      id: `listing_${world.nextId++}`,
      horse,
      askingPrice,
      vetExamined: false,
      listedDay: world.totalDaysElapsed,
    });
    added++;
  }
  world.market = kept;
  world.lastMarketRefreshDay = world.totalDaysElapsed;
  return added;
}

export function manualRefreshMarket(world: WorldState): ActionResult {
  if (world.cash < MARKET_REFRESH_COST) {
    return { ok: false, cost: MARKET_REFRESH_COST, reason: 'Insufficient funds' };
  }
  world.cash -= MARKET_REFRESH_COST;
  recordExpense(world, 'horsePurchases', MARKET_REFRESH_COST);
  refreshHorseMarket(world);
  pushNews(world, 'New horses have arrived at the regional Horse Market!', 'info');
  return { ok: true, cost: MARKET_REFRESH_COST };
}

export function getPrePurchaseExamCost(world: WorldState): number {
  const hasStaffVet = world.staff.some((s) => s.role === 'vet');
  return hasStaffVet ? 75 : 150;
}

export function vetExamineListing(world: WorldState, listingId: string): ActionResult {
  const listing = world.market.find((l) => l.id === listingId);
  if (!listing) return { ok: false, cost: 0, reason: 'Listing not found' };
  if (listing.vetExamined) return { ok: false, cost: 0, reason: 'Already examined' };
  const cost = getPrePurchaseExamCost(world);
  if (world.cash < cost) return { ok: false, cost, reason: 'Insufficient funds' };

  world.cash -= cost;
  recordExpense(world, 'vetAndFarrier', cost);
  listing.vetExamined = true;
  listing.horse.healthTraitRevealed = true;
  listing.horse.marketValue = computeHorseMarketValue(listing.horse);
  return { ok: true, cost };
}

export function findPastureSpawnTile(world: WorldState, pasture: PastureFacility): TileCoord {
  const open = pasture.tiles.filter((t) => world.tiles[t.y][t.x].object === null);
  const walkable =
    open.length > 0
      ? open
      : pasture.tiles.filter((t) => !isPathBlockingObject(world.tiles[t.y][t.x].object?.type));
  const pool = walkable.length > 0 ? walkable : pasture.tiles;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function buyMarketHorse(
  world: WorldState,
  listingId: string,
  preferredStall?: TileCoord | null,
  preferredPastureId?: string | null
): ActionResult {
  const idx = world.market.findIndex((l) => l.id === listingId);
  if (idx === -1) return { ok: false, cost: 0, reason: 'Listing no longer available' };

  const listing = world.market[idx];
  if (world.cash < listing.askingPrice) {
    return { ok: false, cost: listing.askingPrice, reason: 'Insufficient funds' };
  }

  const freeStalls = getAvailableStalls(world);
  const freePastures = getAvailablePastures(world);

  let chosenStall: TileCoord | null = null;
  if (preferredStall && !isStallOccupied(world, preferredStall)) {
    chosenStall = { ...preferredStall };
  } else if (freeStalls.length > 0) {
    chosenStall = { ...freeStalls[0] };
  }

  let chosenPasture: PastureFacility | null = null;
  if (preferredPastureId) {
    const found = freePastures.find((p) => p.id === preferredPastureId);
    if (found) chosenPasture = found;
  } else if (freePastures.length > 0) {
    chosenPasture = freePastures[0];
  }

  if (!chosenStall && !chosenPasture) {
    return {
      ok: false,
      cost: listing.askingPrice,
      reason: 'Build a Barn Stall or enclose a Pasture first!',
    };
  }

  world.cash -= listing.askingPrice;
  recordExpense(world, 'horsePurchases', listing.askingPrice);
  const horse = listing.horse;
  horse.purchasePrice = listing.askingPrice;
  horse.assignedStall = chosenStall;
  horse.assignedPastureId = chosenPasture ? chosenPasture.id : null;

  if (chosenPasture) {
    const spawn = findPastureSpawnTile(world, chosenPasture);
    horse.x = spawn.x + 0.5;
    horse.y = spawn.y + 0.5;
  } else if (chosenStall) {
    horse.x = chosenStall.x + 0.5;
    horse.y = chosenStall.y + 0.5;
  }
  horse.targetX = horse.x;
  horse.targetY = horse.y;

  world.horses.push(horse);
  world.market.splice(idx, 1);
  recomputePastures(world);
  recomputeEstateRating(world);

  const breedName = BREED_DEFS[horse.breed].label;
  pushNews(
    world,
    `Purchased ${horse.name} (${horse.appearance.label} ${breedName}) for $${listing.askingPrice.toLocaleString()}!`,
    'good'
  );
  return { ok: true, cost: listing.askingPrice };
}

export function sellHorse(world: WorldState, horseId: string): ActionResult {
  const idx = world.horses.findIndex((h) => h.id === horseId);
  if (idx === -1) return { ok: false, cost: 0, reason: 'Horse not found' };
  const horse = world.horses[idx];
  if (horse.isBoarded) {
    return {
      ok: false,
      cost: 0,
      reason: 'Cannot sell a boarded horse — cancel the boarding contract in the Boarding tab instead.',
    };
  }
  const plan = resolveHorseFeedPlan(world, horse);
  const price = computeHorseMarketValue({
    ...horse,
    hasOmegaShine: plan.supplements.includes('omega_shine'),
  });
  world.cash += price;
  recordIncome(world, 'horseSales', price);
  world.horses.splice(idx, 1);
  recomputePastures(world);
  recomputeEstateRating(world);
  pushNews(
    world,
    `Sold ${horse.name} for $${price.toLocaleString()}.`,
    'info'
  );
  return { ok: true, cost: -price };
}

export function assignHorseStall(
  world: WorldState,
  horseId: string,
  stall: TileCoord | null
): ActionResult {
  const horse = world.horses.find((h) => h.id === horseId);
  if (!horse) return { ok: false, cost: 0, reason: 'Horse not found' };
  if (!stall && !horse.assignedPastureId) {
    return {
      ok: false,
      cost: 0,
      reason: 'Assign a pasture before removing this horse from its stall',
    };
  }
  if (stall && isStallOccupied(world, stall, horseId)) {
    return { ok: false, cost: 0, reason: 'Stall is already occupied' };
  }
  horse.assignedStall = stall ? { ...stall } : null;
  if (stall && !horse.assignedPastureId) {
    const curTile = {
      x: Math.max(0, Math.min(world.size - 1, Math.floor(horse.x))),
      y: Math.max(0, Math.min(world.size - 1, Math.floor(horse.y))),
    };
    if (findPath(world, curTile, stall) !== null) {
      horse.transitDest = 'stall';
      horse.transitDestTile = { ...stall };
      horse.transitPath = undefined;
      horse.transitWaitTicks = 0;
    } else {
      horse.x = stall.x + 0.5;
      horse.y = stall.y + 0.5;
      horse.targetX = horse.x;
      horse.targetY = horse.y;
    }
  }
  return { ok: true, cost: 0 };
}

export function assignHorsePasture(
  world: WorldState,
  horseId: string,
  pastureId: string | null
): ActionResult {
  const horse = world.horses.find((h) => h.id === horseId);
  if (!horse) return { ok: false, cost: 0, reason: 'Horse not found' };
  if (!pastureId && !horse.assignedStall) {
    return {
      ok: false,
      cost: 0,
      reason: 'Assign a stall before removing this horse from its pasture',
    };
  }
  const curTile = {
    x: Math.max(0, Math.min(world.size - 1, Math.floor(horse.x))),
    y: Math.max(0, Math.min(world.size - 1, Math.floor(horse.y))),
  };
  if (pastureId) {
    const p = world.pastures.find((x) => x.id === pastureId);
    if (!p) return { ok: false, cost: 0, reason: 'Pasture not found' };
    if (getPastureHorseCount(world, pastureId, horseId) >= p.capacity) {
      return { ok: false, cost: 0, reason: 'Pasture is at capacity' };
    }
    horse.assignedPastureId = pastureId;
    const spawn = findPastureSpawnTile(world, p);
    if (findPath(world, curTile, spawn) !== null) {
      horse.transitDest = 'pasture';
      horse.transitDestTile = { ...spawn };
      horse.transitPath = undefined;
      horse.transitWaitTicks = 0;
    } else {
      horse.x = spawn.x + 0.5;
      horse.y = spawn.y + 0.5;
      horse.targetX = horse.x;
      horse.targetY = horse.y;
    }
  } else {
    horse.assignedPastureId = null;
    if (horse.assignedStall) {
      if (findPath(world, curTile, horse.assignedStall) !== null) {
        horse.transitDest = 'stall';
        horse.transitDestTile = { ...horse.assignedStall };
        horse.transitPath = undefined;
        horse.transitWaitTicks = 0;
      } else {
        horse.x = horse.assignedStall.x + 0.5;
        horse.y = horse.assignedStall.y + 0.5;
        horse.targetX = horse.x;
        horse.targetY = horse.y;
      }
    }
  }
  recomputePastures(world);
  recomputeEstateRating(world);
  return { ok: true, cost: 0 };
}

export function setHorseDesiredShoe(world: WorldState, horseId: string, shoe: ShoeType): void {
  const horse = world.horses.find((h) => h.id === horseId);
  if (horse) horse.desiredShoeType = shoe;
}

/**
 * 1-click Stall-Rest Triage: borrow a vacant stall or swap a healthy stalled horse
 * (preferably non-boarded, or one with an available pasture) out to pasture so an injured/recovering
 * field-board horse can rest at full 100% recovery speed!
 */
export function swapHealthyHorseForRecovery(
  world: WorldState,
  recoveringHorseId: string
): ActionResult {
  const horse = world.horses.find((h) => h.id === recoveringHorseId);
  if (!horse) return { ok: false, cost: 0, reason: 'Horse not found' };
  if (horse.assignedStall || horse.tempRecoveryStall) {
    return { ok: false, cost: 0, reason: `${horse.name} already has a recovery stall` };
  }

  // First check if a vacant stall exists right now
  const freeStalls = getAvailableStalls(world, horse.id);
  if (freeStalls.length > 0) {
    horse.tempRecoveryStall = { ...freeStalls[0] };
    pushNews(
      world,
      `🏥 Moved ${horse.name} into an open stall for full-speed stall rest.`,
      'good'
    );
    return { ok: true, cost: 0 };
  }

  // Otherwise find a healthy stalled horse that can move to a pasture temporarily
  const healthyStalled = world.horses
    .filter(
      (other) =>
        other.id !== horse.id &&
        other.assignedStall !== null &&
        other.condition === 'healthy' &&
        (other.restDaysRemaining ?? 0) === 0
    )
    .sort((a, b) => Number(Boolean(a.isBoarded)) - Number(Boolean(b.isBoarded)));

  for (const donor of healthyStalled) {
    const donorPasture =
      donor.assignedPastureId ??
      getAvailablePastures(world, donor.id)[0]?.id ??
      horse.assignedPastureId;
    if (!donorPasture) continue;
    const stallToBorrow = { ...donor.assignedStall! };
    donor.assignedStall = null;
    if (!donor.assignedPastureId) {
      donor.assignedPastureId = donorPasture;
    }
    horse.tempRecoveryStall = stallToBorrow;
    pushNews(
      world,
      `🏥 Stall-rest triage: moved healthy ${donor.name} to pasture so ${horse.name} can recover at full speed!`,
      'good'
    );
    recomputePastures(world);
    return { ok: true, cost: 0 };
  }

  return {
    ok: false,
    cost: 0,
    reason: 'No healthy stalled horse with pasture access available to swap — build another Barn Stall!',
  };
}

/**
 * Clean up stale stall or pasture assignments after bulldozing/re-fencing.
 */
export function validateHorseAssignments(world: WorldState): void {
  for (const horse of world.horses) {
    if (horse.assignedStall) {
      const { x, y } = horse.assignedStall;
      const obj = world.tiles[y]?.[x]?.object;
      if (!obj || obj.type !== 'stall') {
        horse.assignedStall = null;
      }
    }
    if (horse.tempRecoveryStall) {
      const { x, y } = horse.tempRecoveryStall;
      const obj = world.tiles[y]?.[x]?.object;
      if (!obj || obj.type !== 'stall') {
        horse.tempRecoveryStall = null;
      }
    }
    if (horse.assignedPastureId) {
      const exists = world.pastures.some((p) => p.id === horse.assignedPastureId);
      if (!exists) {
        horse.assignedPastureId = null;
      }
    }
  }
}

function isTileFlatForSleep(world: WorldState, tx: number, ty: number): boolean {
  const tile = world.tiles[ty]?.[tx];
  if (!tile || tile.surface !== 'grass' || tile.object !== null) return false;
  const h00 = world.heights[ty]?.[tx];
  const h10 = world.heights[ty]?.[tx + 1];
  const h01 = world.heights[ty + 1]?.[tx];
  const h11 = world.heights[ty + 1]?.[tx + 1];
  return h00 !== undefined && h00 === h10 && h00 === h01 && h00 === h11;
}

function isPastureHayStocked(world: WorldState): boolean {
  const inv = world.feedInventory;
  if (!inv) return true;
  return (inv.grass_hay ?? 0) + (inv.alfalfa ?? 0) > 0;
}

/**
 * Check if a tile at (tx, ty) is cardinally adjacent to a stocked, non-blocked `hay_feeder`
 * inside `pasture`, returning the feeder tile & facing direction toward it.
 */
function findAdjacentStockedHayFeeder(
  world: WorldState,
  pasture: PastureFacility,
  tx: number,
  ty: number
): { fx: number; fy: number; facing: Rotation } | null {
  if (!isPastureHayStocked(world)) return null;
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  for (const [dx, dy] of dirs) {
    const fx = tx + dx;
    const fy = ty + dy;
    const obj = world.tiles[fy]?.[fx]?.object;
    if (!obj || obj.type !== 'hay_feeder') continue;
    if ((obj.hayLevel ?? 100) <= 5) continue;
    if (pasture.blockedTiles?.some((bt) => bt.x === fx && bt.y === fy)) continue;
    if (!pasture.tiles.some((pt) => pt.x === fx && pt.y === fy)) continue;
    return { fx, fy, facing: directionToFacing(dx, dy) };
  }
  return null;
}

/**
 * Find the nearest open walkable standing tile inside `pasture` adjacent to a stocked `hay_feeder`.
 */
function findStockedHayFeederSpotInPasture(
  world: WorldState,
  pasture: PastureFacility,
  fromX: number,
  fromY: number
): { x: number; y: number; facing: Rotation } | null {
  if (!isPastureHayStocked(world)) return null;
  const tileSet = new Set(pasture.tiles.map((c) => `${c.x},${c.y}`));
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let best: { x: number; y: number; facing: Rotation; dist: number } | null = null;
  for (const c of pasture.tiles) {
    const obj = world.tiles[c.y]?.[c.x]?.object;
    if (!obj || obj.type !== 'hay_feeder') continue;
    if ((obj.hayLevel ?? 100) <= 5) continue;
    if (pasture.blockedTiles?.some((bt) => bt.x === c.x && bt.y === c.y)) continue;
    for (const [dx, dy] of dirs) {
      const sx = c.x + dx;
      const sy = c.y + dy;
      if (!tileSet.has(`${sx},${sy}`)) continue;
      const standObj = world.tiles[sy]?.[sx]?.object?.type;
      if (isPathBlockingObject(standObj) || isPastureFixtureObstacle(standObj) || standObj === 'run_in_shed') {
        continue;
      }
      const d = Math.hypot(sx + 0.5 - fromX, sy + 0.5 - fromY);
      if (!best || d < best.dist) {
        best = { x: sx, y: sy, facing: directionToFacing(c.x - sx, c.y - sy), dist: d };
      }
    }
  }
  return best ? { x: best.x, y: best.y, facing: best.facing } : null;
}

/**
 * Find the nearest open entrance tile right in front of an accessible Run-In Shelter in `pasture`
 * so horses actively huddle under shelters when it rains or snows!
 */
function findShelterSpotInPasture(
  world: WorldState,
  pasture: PastureFacility,
  fromX: number,
  fromY: number
): { x: number; y: number; facing: Rotation } | null {
  const tileSet = new Set(pasture.tiles.map((c) => `${c.x},${c.y}`));
  let best: { x: number; y: number; facing: Rotation; dist: number } | null = null;
  for (const c of pasture.tiles) {
    const obj = world.tiles[c.y]?.[c.x]?.object;
    if (!obj || obj.type !== 'run_in_shed') continue;
    if (pasture.blockedTiles?.some((bt) => bt.x === c.x && bt.y === c.y)) continue;
    const [edx, edy] = getRunInEntranceOffset((obj.facing ?? 0) as Rotation);
    const sx = c.x + edx;
    const sy = c.y + edy;
    if (!tileSet.has(`${sx},${sy}`)) continue;
    const standObj = world.tiles[sy]?.[sx]?.object?.type;
    if (isPathBlockingObject(standObj) || isPastureFixtureObstacle(standObj) || standObj === 'run_in_shed') {
      continue;
    }
    const d = Math.hypot(sx + 0.5 - fromX, sy + 0.5 - fromY);
    if (!best || d < best.dist) {
      best = { x: sx, y: sy, facing: (obj.facing ?? 0) as Rotation, dist: d };
    }
  }
  return best ? { x: best.x, y: best.y, facing: best.facing } : null;
}

function directionToFacing(dx: number, dy: number): Rotation {
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 1 : 3;
  }
  return dy >= 0 ? 2 : 0;
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/**
 * Advance all horses by `stepFactor` simulation ticks (1, 2, or 4).
 */
export function stepHorses(world: WorldState, stepFactor: number): void {
  const dayFrac = world.clock.tickInDay / TICKS_PER_DAY;
  const isTurnoutHours = dayFrac >= 0.14 && dayFrac <= 0.78;
  const pastureHorseCounts = new Map<string, number>();
  for (const h of world.horses) {
    if (h.assignedPastureId) {
      pastureHorseCounts.set(
        h.assignedPastureId,
        (pastureHorseCounts.get(h.assignedPastureId) ?? 0) + 1
      );
    }
  }

  for (const horse of world.horses) {
    const plan = resolveHorseFeedPlan(world, horse);
    const hasBiotin = plan.supplements.includes('biotin');
    const hasJoint = plan.supplements.includes('joint');
    const hasProbiotic = plan.supplements.includes('probiotic');
    const hasOmega = plan.supplements.includes('omega_shine');
    const energyDietMult =
      FORAGE_DEFS[plan.forage].energyBoost * GRAIN_DEFS[plan.grain].energyBoost;

    const pasture = horse.assignedPastureId
      ? world.pastures.find((p) => p.id === horse.assignedPastureId) ?? null
      : null;
    const pastureHerdSize = pasture ? (pastureHorseCounts.get(pasture.id) ?? 1) : 0;
    const shelterCoverage = pasture
      ? getPastureShelterCoverage(pasture.shelterCount, pastureHerdSize)
      : 0;
    const feederCoverage = pasture
      ? getPastureHayFeederCoverage(pasture.hayFeederCount, pastureHerdSize)
      : 0;
    // Stall-rest triage: if injured/resting without an assigned stall, auto-borrow any vacant stall!
    const needsStallRest = horse.condition !== 'healthy' || (horse.restDaysRemaining ?? 0) > 0;
    if (needsStallRest && !horse.assignedStall) {
      if (
        horse.tempRecoveryStall &&
        (world.tiles[horse.tempRecoveryStall.y]?.[horse.tempRecoveryStall.x]?.object?.type !== 'stall' ||
          isStallOccupied(world, horse.tempRecoveryStall, horse.id))
      ) {
        horse.tempRecoveryStall = null;
      }
      if (!horse.tempRecoveryStall) {
        const vacant = getAvailableStalls(world, horse.id);
        if (vacant.length > 0) {
          horse.tempRecoveryStall = { ...vacant[0] };
          pushNews(
            world,
            `🏥 Auto-assigned vacant recovery stall to ${horse.name} while resting.`,
            'info'
          );
        }
      }
    } else if (!needsStallRest && horse.tempRecoveryStall) {
      horse.tempRecoveryStall = null;
    }

    const stall = horse.assignedStall ?? horse.tempRecoveryStall ?? null;

    // Validate active lead-rope handler (if any)
    if (horse.leadByStaffId) {
      const handler = world.staff.find(
        (s) =>
          s.id === horse.leadByStaffId &&
          s.currentTask &&
          s.currentTask.targetHorseId === horse.id &&
          (s.currentTask.kind === 'lead_horse' || s.currentTask.kind === 'school_horse')
      );
      if (!handler) {
        horse.leadByStaffId = null;
      }
    }

    const curTileX = Math.max(0, Math.min(world.size - 1, Math.floor(horse.x)));
    const curTileY = Math.max(0, Math.min(world.size - 1, Math.floor(horse.y)));
    const insidePasture =
      pasture !== null && pasture.tiles.some((t) => t.x === curTileX && t.y === curTileY);
    const atStall =
      stall !== null && curTileX === stall.x && curTileY === stall.y;

    // Determine whether horse wants to be in pasture or stall right now (injured or on stall rest -> stay in stall!)
    const wantsPasture =
      pasture !== null &&
      (stall === null || (isTurnoutHours && horse.needs.energy > 28 && !needsStallRest));

    if (horse.mountedRider) {
      // Actively ridden in an arena (schooling/lessons) or along a bridle trail!
      const rider = horse.mountedRider;
      const route = horse.rideRoute;
      const disc = rider.discipline;
      const rideSpeed = (disc === 'jumping' ? 0.135 : disc === 'dressage' ? 0.1 : 0.075) * stepFactor;
      if (route && route.length > 0) {
        const idx = (horse.rideRouteIndex ?? 0) % route.length;
        const wp = route[idx];
        const dx = wp.x - horse.x;
        const dy = wp.y - horse.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= rideSpeed) {
          horse.x = wp.x;
          horse.y = wp.y;
          horse.rideRouteIndex = (idx + 1) % route.length;
        } else {
          horse.x += (dx / dist) * rideSpeed;
          horse.y += (dy / dist) * rideSpeed;
          horse.facing = directionToFacing(dx, dy);
        }
        horse.gait = disc === 'jumping' ? 'canter' : disc === 'dressage' ? 'trot' : 'walk';
        horse.animPhase += (disc === 'jumping' ? 0.52 : disc === 'dressage' ? 0.42 : 0.3) * stepFactor;
        if (wp.isJump && dist < 1.15) {
          horse.jumpArc = Math.max(0.05, Math.min(0.98, 1 - dist / 1.15));
        } else {
          horse.jumpArc = 0;
        }
      } else {
        horse.gait = 'walk';
        horse.animPhase += 0.28 * stepFactor;
        horse.jumpArc = 0;
      }

      // Sync mounted guest coordinates so selecting/dismounting is seamless
      if (rider.guestId) {
        const g = world.guests?.find((x) => x.id === rider.guestId);
        if (g) {
          g.x = horse.x;
          g.y = horse.y;
          g.facing = horse.facing;
        }
      }

      horse.needs.energy = clamp100(horse.needs.energy - 0.035 * stepFactor);
      horse.needs.hooves = clamp100(horse.needs.hooves - 0.02 * stepFactor);
      horse.bond = clamp100(horse.bond + 0.015 * stepFactor);
      horse.targetX = horse.x;
      horse.targetY = horse.y;

      if (horse.rideTicksRemaining !== undefined) {
        horse.rideTicksRemaining -= stepFactor;
        const heldByActiveStaff =
          rider.staffId &&
          world.staff.some(
            (s) => s.id === rider.staffId && s.currentTask?.targetHorseId === horse.id
          );
        if (horse.rideTicksRemaining <= 0 && !heldByActiveStaff) {
          if (rider.guestId) {
            const g = world.guests?.find((x) => x.id === rider.guestId);
            if (g && g.mountedHorseId === horse.id) g.mountedHorseId = null;
          }
          horse.mountedRider = null;
          horse.rideRoute = undefined;
          horse.rideTicksRemaining = undefined;
          horse.jumpArc = 0;
        }
      }
    } else if (horse.leadByStaffId) {
      // Escorted by a Stablehand or Trainer — staffSim smoothly drives movement along the lead rope
      horse.transitPath = undefined;
      horse.transitWaitTicks = 0;
    } else if (
      horse.transitDest !== 'competition' &&
      (horse.competitionHoldTicks ?? 0) > 0
    ) {
      // Brief showcase pause at the competition venue before returning to pasture/stall
      horse.competitionHoldTicks = Math.max(0, (horse.competitionHoldTicks ?? 0) - stepFactor);
      horse.gait = 'idle';
      horse.animPhase += 0.14 * stepFactor;
      if (horse.competitionHoldTicks <= 0) {
        horse.transitVenueName = null;
      }
    } else {
      // Preserve active competition transit until arrived; otherwise sync with stall/pasture routine
      if (horse.transitDest === 'competition' && horse.transitDestTile) {
        if (
          curTileX === horse.transitDestTile.x &&
          curTileY === horse.transitDestTile.y
        ) {
          horse.transitDest = null;
          horse.transitDestTile = null;
          horse.transitPath = undefined;
          horse.transitWaitTicks = 0;
        }
      } else if (wantsPasture && pasture && !insidePasture) {
        horse.transitDest = 'pasture';
        const validExistingDest =
          horse.transitDestTile &&
          pasture.tiles.some(
            (t) => t.x === horse.transitDestTile!.x && t.y === horse.transitDestTile!.y
          );
        if (!validExistingDest && pasture.tiles.length > 0) {
          horse.transitDestTile = { ...findPastureSpawnTile(world, pasture) };
        }
      } else if (!wantsPasture && stall && !atStall) {
        horse.transitDest = 'stall';
        horse.transitDestTile = { ...stall };
      } else {
        horse.transitDest = null;
        horse.transitDestTile = null;
        horse.transitPath = undefined;
        horse.transitWaitTicks = 0;
      }

      // If traveling under own A* path (fallback when no handler claimed after waiting), step smoothly
      if (horse.transitDest && horse.transitDestTile) {
        if (horse.transitPath && horse.transitPath.length > 0) {
          const wp = horse.transitPath[0];
          const wx = wp.x + 0.5;
          const wy = wp.y + 0.5;
          const dx = wx - horse.x;
          const dy = wy - horse.y;
          const dist = Math.hypot(dx, dy);
          const walkSpeed = 0.08 * stepFactor;
          if (dist <= walkSpeed) {
            horse.x = wx;
            horse.y = wy;
            horse.transitPath.shift();
          } else {
            horse.x += (dx / dist) * walkSpeed;
            horse.y += (dy / dist) * walkSpeed;
            horse.facing = directionToFacing(dx, dy);
          }
          horse.gait = 'walk';
          horse.animPhase += 0.3 * stepFactor;
          horse.targetX = horse.x;
          horse.targetY = horse.y;
          if (horse.transitPath.length === 0) {
            horse.transitPath = undefined;
            horse.transitDest = null;
            horse.transitDestTile = null;
            horse.transitWaitTicks = 0;
          }
        } else {
          // Wait briefly for a Stablehand or Trainer to come lead the horse; if none hired/free, walk via A*
          horse.transitWaitTicks = (horse.transitWaitTicks ?? 0) + stepFactor;
          const hasHandlerStaff = world.staff.some(
            (s) => s.role === 'stablehand' || s.role === 'trainer'
          );
          const waitLimit = hasHandlerStaff ? 45 : 6;
          if (horse.transitWaitTicks >= waitLimit) {
            const path = findPath(
              world,
              { x: curTileX, y: curTileY },
              horse.transitDestTile
            );
            if (path && path.length > 0) {
              horse.transitPath = path;
              horse.transitWaitTicks = 0;
            } else {
              // No door/gate path exists yet — back off ~35 ticks before retrying A*
              horse.transitWaitTicks = -34;
            }
          }
          horse.gait = 'idle';
          horse.animPhase += 0.06 * stepFactor;
        }
      } else if (insidePasture && pasture) {
        // Wander & graze smoothly inside the pasture
        const dx = horse.targetX - horse.x;
        const dy = horse.targetY - horse.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 0.08) {
          const speed =
            (horse.gait === 'canter' ? 0.135 : horse.gait === 'trot' ? 0.095 : 0.055) * stepFactor;
          const move = Math.min(dist, speed);
          const nextX = horse.x + (dx / dist) * move;
          const nextY = horse.y + (dy / dist) * move;
          const nextTx = Math.max(0, Math.min(world.size - 1, Math.floor(nextX)));
          const nextTy = Math.max(0, Math.min(world.size - 1, Math.floor(nextY)));
          const nextObjType = world.tiles[nextTy]?.[nextTx]?.object?.type;
          const blockedAhead =
            (nextTx !== curTileX || nextTy !== curTileY) &&
            (isPathBlockingObject(nextObjType) ||
              isPastureFixtureObstacle(nextObjType) ||
              nextObjType === 'run_in_shed');
          if (blockedAhead) {
            // Steer cleanly around trees, shrubs, rocks, or grandstands inside the pasture
            const goalTx = Math.max(0, Math.min(world.size - 1, Math.floor(horse.targetX)));
            const goalTy = Math.max(0, Math.min(world.size - 1, Math.floor(horse.targetY)));
            const detour = findPath(world, { x: curTileX, y: curTileY }, { x: goalTx, y: goalTy }, 180);
            if (detour && detour.length > 0) {
              horse.targetX = detour[0].x + 0.5;
              horse.targetY = detour[0].y + 0.5;
            } else {
              horse.targetX = horse.x;
              horse.targetY = horse.y;
              horse.gait = 'idle';
              horse.idleTicks = 6;
            }
          } else {
            horse.x = nextX;
            horse.y = nextY;
            horse.facing = directionToFacing(dx, dy);
            horse.animPhase +=
              (horse.gait === 'canter' ? 0.56 : horse.gait === 'trot' ? 0.45 : 0.28) * stepFactor;
          }
        } else {
          const isWetWeather = world.weather === 'rainy' || world.weather === 'snowy';
          const isNightTime = world.clock.tickInDay >= TICKS_PER_DAY * 0.8;

          // Wake sleeping horses immediately if rain/snow starts or night arrives
          if (horse.gait === 'sleep' && (isWetWeather || isNightTime)) {
            horse.gait = 'idle';
            horse.idleTicks = 6;
          }

          // Stop hay-feeder eating if feeder emptied or horse is full
          const adjFeeder = findAdjacentStockedHayFeeder(world, pasture, curTileX, curTileY);
          if (horse.gait === 'eat_hay' && (!adjFeeder || horse.needs.hunger >= 95)) {
            horse.gait = 'idle';
            horse.idleTicks = 8;
          }

          // If horse just arrived adjacent to a stocked hay feeder while hungry, begin eating hay!
          if (
            adjFeeder &&
            horse.gait !== 'eat_hay' &&
            horse.gait !== 'sleep' &&
            horse.needs.hunger < 88 &&
            (horse.gait === 'walk' || horse.gait === 'trot' || horse.gait === 'canter')
          ) {
            horse.gait = 'eat_hay';
            horse.facing = adjFeeder.facing;
            horse.idleTicks = 24 + Math.floor(Math.random() * 20);
          }

          horse.idleTicks -= stepFactor;
          horse.animPhase +=
            (horse.gait === 'eat_hay' ? 0.14 : horse.gait === 'sleep' ? 0.07 : 0.09) * stepFactor;

          if (horse.idleTicks <= 0) {
            const canSleepHere = !isWetWeather && !isNightTime && isTileFlatForSleep(world, curTileX, curTileY);
            const isSunnyAfternoon =
              world.weather === 'sunny' &&
              world.clock.tickInDay >= TICKS_PER_DAY * 0.35 &&
              world.clock.tickInDay < TICKS_PER_DAY * 0.78;
            const haySpot =
              horse.needs.hunger < 84
                ? findStockedHayFeederSpotInPasture(world, pasture, horse.x, horse.y)
                : null;
            const shelterSpot = isWetWeather
              ? findShelterSpotInPasture(world, pasture, horse.x, horse.y)
              : null;

            // Priority 0: In rain or snow, pasture horses actively seek out a Run-In Shelter!
            if (shelterSpot && horse.needs.hunger >= 40) {
              if (shelterSpot.x === curTileX && shelterSpot.y === curTileY) {
                horse.gait = 'idle';
                horse.facing = shelterSpot.facing;
                horse.idleTicks = 20;
              } else {
                horse.targetX = shelterSpot.x + 0.5;
                horse.targetY = shelterSpot.y + 0.5;
                horse.gait = 'trot';
                horse.idleTicks = 10;
              }
            // Priority 1: Hungry pasture horses seek out a stocked hay feeder
            } else if (haySpot && (horse.needs.hunger < 72 || Math.random() < 0.45)) {
              if (haySpot.x === curTileX && haySpot.y === curTileY) {
                horse.gait = 'eat_hay';
                horse.facing = haySpot.facing;
                horse.idleTicks = 24 + Math.floor(Math.random() * 20);
              } else {
                horse.targetX = haySpot.x + 0.5;
                horse.targetY = haySpot.y + 0.5;
                horse.gait = 'walk';
                horse.idleTicks = 10;
              }
            // Priority 2: Tired or relaxed sunny-afternoon horses nap on flat grass
            } else if (
              canSleepHere &&
              (horse.needs.energy < 55 || (isSunnyAfternoon && Math.random() < 0.22))
            ) {
              horse.gait = 'sleep';
              horse.idleTicks = 34 + Math.floor(Math.random() * 28);
            } else {
              const roll = Math.random();
              if (roll < 0.42) {
                horse.gait = 'graze';
                horse.idleTicks = 18 + Math.floor(Math.random() * 24);
              } else if (roll < 0.62) {
                horse.gait = 'idle';
                horse.idleTicks = 12 + Math.floor(Math.random() * 16);
              } else {
                const dest = findPastureSpawnTile(world, pasture);
                horse.targetX = dest.x + 0.25 + Math.random() * 0.5;
                horse.targetY = dest.y + 0.25 + Math.random() * 0.5;
                if (horse.needs.energy > 75 && Math.random() < 0.22) {
                  horse.gait = 'canter';
                } else if (horse.needs.energy > 65 && Math.random() < 0.28) {
                  horse.gait = 'trot';
                } else {
                  horse.gait = 'walk';
                }
                horse.idleTicks = 10;
              }
            }
          }
        }

        // Pasture self-care bonuses (scales with tile grazing health, herd feeder coverage & trough water)
        const curTileObj = world.tiles[curTileY]?.[curTileX];
        const turfQuality = (curTileObj?.grazingHealth ?? 100) / 100;
        const grassBonus =
          pasture.grassRatio * turfQuality * 0.14 + 0.12 * feederCoverage;
        if (horse.gait === 'eat_hay') {
          const feederRef = findAdjacentStockedHayFeeder(world, pasture, curTileX, curTileY);
          if (feederRef) {
            horse.facing = feederRef.facing;
            const feederObj = world.tiles[feederRef.fy]?.[feederRef.fx]?.object;
            if (feederObj && feederObj.type === 'hay_feeder') {
              feederObj.hayLevel = Math.max(0, (feederObj.hayLevel ?? 100) - 0.18 * stepFactor);
            }
            if (horse.needs.hunger < 96) {
              horse.needs.hunger = clamp100(horse.needs.hunger + 0.36 * stepFactor);
            }
          }
        } else if (horse.gait === 'graze' && horse.needs.hunger < 84) {
          horse.needs.hunger = clamp100(horse.needs.hunger + grassBonus * stepFactor);
        }
        const hasUsableWater = pasture.tiles.some((c) => {
          const obj = world.tiles[c.y]?.[c.x]?.object;
          if (!obj) return false;
          if (pasture.blockedTiles?.some((bt) => bt.x === c.x && bt.y === c.y)) return false;
          if (obj.type === 'auto_waterer') return true;
          if (obj.type === 'water_trough') return (obj.troughLevel ?? 100) > 12;
          return false;
        });
        if (hasUsableWater && horse.needs.thirst < 88) {
          horse.needs.thirst = clamp100(horse.needs.thirst + 0.14 * stepFactor);
        }
        // Field-boarded / pasture-turned-out horses recover energy (boosted +0.26/tick while sleeping in field!)
        if (horse.gait === 'sleep' && horse.needs.energy < 96) {
          horse.needs.energy = clamp100(
            horse.needs.energy + 0.26 * energyDietMult * stepFactor
          );
        } else if (
          (horse.gait === 'idle' || horse.gait === 'graze' || horse.gait === 'eat_hay') &&
          horse.needs.energy < 92
        ) {
          const shelterRestBonus = 0.12 + 0.06 * shelterCoverage;
          horse.needs.energy = clamp100(
            horse.needs.energy + shelterRestBonus * energyDietMult * stepFactor
          );
        }
      } else if (atStall && stall) {
        // Resting cleanly inside stall
        horse.x = stall.x + 0.5;
        horse.y = stall.y + 0.5;
        horse.targetX = horse.x;
        horse.targetY = horse.y;
        horse.gait = horse.needs.energy < 85 ? 'rest' : 'idle';
        horse.animPhase += 0.06 * stepFactor;
        horse.needs.energy = clamp100(horse.needs.energy + 0.28 * energyDietMult * stepFactor);

        // Slowly dirty the stall bedding
        const stallObj = world.tiles[stall.y]?.[stall.x]?.object;
        if (stallObj && stallObj.type === 'stall') {
          stallObj.cleanliness = clamp100((stallObj.cleanliness ?? 100) - 0.13 * stepFactor);
        }
      } else {
        horse.gait = 'idle';
        horse.animPhase += 0.05 * stepFactor;
      }
    }

    // Core need decay per tick (modified by biome, shoes, traits & supplements)
    const biomeDef = BIOME_DEFS[world.biome ?? 'meadow'] ?? BIOME_DEFS.meadow;
    const shoeWear = SHOE_DEFS[horse.shoeType].wearMultiplier;
    const hoofTraitMult =
      horse.healthTrait === 'sensitive_hooves'
        ? 1.45
        : horse.healthTrait === 'robust'
          ? 0.72
          : 1.0;
    const biotinMult = hasBiotin ? 0.65 : 1.0;
    const omegaGroomMult = hasOmega ? 0.6 : 1.0;

    horse.needs.hunger = clamp100(horse.needs.hunger - 0.085 * stepFactor);
    horse.needs.thirst = clamp100(
      horse.needs.thirst - 0.095 * biomeDef.thirstDecayMult * stepFactor
    );
    horse.needs.grooming = clamp100(horse.needs.grooming - 0.065 * omegaGroomMult * stepFactor);
    horse.needs.hooves = clamp100(
      horse.needs.hooves -
        0.055 * shoeWear * hoofTraitMult * biotinMult * biomeDef.hoofWearMult * stepFactor
    );
    if (horse.gait === 'canter') {
      horse.needs.energy = clamp100(horse.needs.energy - 0.22 * stepFactor);
    } else if (horse.gait === 'trot') {
      horse.needs.energy = clamp100(horse.needs.energy - 0.14 * stepFactor);
    } else if (horse.gait === 'walk') {
      horse.needs.energy = clamp100(horse.needs.energy - 0.04 * stepFactor);
    }

    // Live temperament adjusted by grain/alfalfa hotness and calming supplement
    horse.effectiveTemperament = computeEffectiveTemperament(horse, plan);

    // Check stall cleanliness impact
    const stallClean = stall
      ? (world.tiles[stall.y]?.[stall.x]?.object?.cleanliness ?? 100)
      : 80;

    // Trigger treatable conditions if neglected (modified by forage, grain, shoes & probiotic!)
    if (horse.condition === 'healthy') {
      const glueOnMult = horse.shoeType === 'glue_on' ? 0.5 : 1.0;
      const hoofRiskMult = (hasBiotin ? 0.45 : 1.0) * glueOnMult;
      if (horse.needs.hooves < 22 && Math.random() < 0.015 * hoofRiskMult * stepFactor) {
        horse.condition = 'sore_hooves';
        pushNews(world, `${horse.name} developed sore hooves — needs a Farrier!`, 'warn');
      } else {
        const baseColic =
          horse.needs.hunger < 22 || horse.needs.thirst < 22 || stallClean < 25
            ? horse.healthTrait === 'colic_prone'
              ? 0.016
              : 0.008
            : plan.grain === 'performance' && horse.healthTrait === 'colic_prone' && horse.gait === 'idle'
              ? 0.0018
              : 0;
        const dietColicMult =
          FORAGE_DEFS[plan.forage].colicFactor *
          GRAIN_DEFS[plan.grain].colicFactor *
          (hasProbiotic ? 0.35 : 1.0);
        if (baseColic > 0 && Math.random() < baseColic * dietColicMult * stepFactor) {
          horse.condition = 'mild_colic';
          pushNews(world, `${horse.name} has mild colic — needs a Veterinarian!`, 'warn');
        }
      }
    }

    // Update overall Health & Happiness (Joint support & Bond provide positive boosts)
    const careAvg =
      (horse.needs.hunger +
        horse.needs.thirst +
        horse.needs.hooves +
        horse.needs.grooming +
        stallClean) /
      5;
    const jointBonus = hasJoint ? 6 : 0;
    const targetHealth =
      horse.condition === 'healthy'
        ? Math.min(100, careAvg + 15 + jointBonus)
        : Math.min(62 + jointBonus, careAvg);
    horse.needs.health = clamp100(
      horse.needs.health + (targetHealth - horse.needs.health) * (hasJoint ? 0.03 : 0.02) * stepFactor
    );

    const turnoutBonus = pasture ? 10 : -8;
    const stallBonus = stall ? 6 : pasture ? -4 + 6 * shelterCoverage : -4;
    const bondBonus = (horse.bond ?? 0) * 0.08;
    // In rain or winter snow, Run-In Shelters (scaled by herd size) or Barn Stalls keep horses comfortable
    const wetWeatherComfortAdj =
      (world.weather === 'snowy' || world.weather === 'rainy') && pasture
        ? shelterCoverage > 0
          ? -1 + 4 * shelterCoverage
          : stall
            ? 0
            : world.weather === 'rainy'
              ? -6
              : -5
        : 0;
    const targetHappy = clamp100(
      careAvg * 0.78 +
        horse.needs.health * 0.22 +
        turnoutBonus +
        stallBonus +
        bondBonus +
        wetWeatherComfortAdj
    );
    horse.needs.happiness = clamp100(
      horse.needs.happiness + (targetHappy - horse.needs.happiness) * 0.03 * stepFactor
    );

    horse.marketValue = computeHorseMarketValue({
      ...horse,
      hasOmegaShine: hasOmega,
    });
  }
}

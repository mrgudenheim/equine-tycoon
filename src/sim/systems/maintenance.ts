import {
  BIOME_DEFS,
  EDGE_WEAR_RATES,
  MAINTENANCE_SHED_CAPACITY,
  MAINTENANCE_SHED_MONTHLY_UPKEEP,
} from '../config';
import type { ActionResult, EdgeCoord, Rotation, TileObjectType, WorldState } from '../types';
import { isPathBlockingObject } from './pathfinding';
import { isMaintenanceShedFrontClear } from '../world/accessRules';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import {
  getEdge,
  getEdgeDurability,
  getGrassPatchFactor,
  getTileEdges,
  isTileCliff,
  setEdgeDurability,
} from '../world/tileGrid';
import { getSeasonInfo } from './nutrition';

const shedCountCache = new WeakMap<WorldState, { accessible: number; built: number }>();

export function invalidateMaintenanceShedCache(world: WorldState): void {
  shedCountCache.delete(world);
}

function getMaintenanceShedCounts(world: WorldState): { accessible: number; built: number } {
  const cached = shedCountCache.get(world);
  if (cached !== undefined) return cached;
  let built = 0;
  let accessible = 0;
  for (let y = 0; y < world.size; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < world.size; x++) {
      const obj = row[x].object;
      if (obj?.type === 'maintenance_shed') {
        built++;
        if (isMaintenanceShedFrontClear(world, x, y, (obj.facing ?? 0) as Rotation)) {
          accessible++;
        }
      }
    }
  }
  const counts = { accessible, built };
  shedCountCache.set(world, counts);
  return counts;
}

/**
 * Count accessible Maintenance Sheds (utility door opens onto a clear outdoor tile).
 * Only accessible sheds grant Groundskeeper tractor capacity.
 */
export function countMaintenanceSheds(world: WorldState): number {
  return getMaintenanceShedCounts(world).accessible;
}

export function countBuiltMaintenanceSheds(world: WorldState): number {
  return getMaintenanceShedCounts(world).built;
}

export function getTractorCapacity(world: WorldState): number {
  return countMaintenanceSheds(world) * MAINTENANCE_SHED_CAPACITY;
}

export function getMaintenanceShedMonthlyUpkeep(world: WorldState): number {
  return countBuiltMaintenanceSheds(world) * MAINTENANCE_SHED_MONTHLY_UPKEEP;
}

export function hasMaintenanceShed(world: WorldState): boolean {
  return countMaintenanceSheds(world) > 0;
}

/**
 * Returns the IDs of Groundskeepers equipped with a utility tractor from Maintenance Sheds.
 * Each shed supports MAINTENANCE_SHED_CAPACITY (2) Groundskeepers, prioritizing highest skill first.
 */
export function getGroundskeeperTractorSet(world: WorldState): Set<string> {
  const cap = getTractorCapacity(world);
  const covered = new Set<string>();
  if (cap <= 0) return covered;
  const groundskeepers = (world.staff ?? [])
    .filter((s) => s.role === 'groundskeeper')
    .sort((a, b) => b.skill - a.skill);
  for (const g of groundskeepers.slice(0, cap)) {
    covered.add(g.id);
  }
  return covered;
}

export function groundskeeperHasTractor(world: WorldState, staffId: string): boolean {
  return getGroundskeeperTractorSet(world).has(staffId);
}

export function canTileGrowGrass(tile: {
  surface: string;
  object: { type: string } | null;
}): boolean {
  if (tile.surface !== 'grass') return false;
  const objType = tile.object?.type as TileObjectType | undefined;
  return objType !== 'flowers' && !isPathBlockingObject(objType);
}

/**
 * Returns true if tile (x, y) shares a cardinal edge with a water tile (or a wood bridge spanning water).
 * Used for natural soil irrigation of flowers and waterside turf recovery.
 */
export function isTileAdjacentToWater(world: WorldState, x: number, y: number): boolean {
  const { size, tiles } = world;
  if (y > 0) {
    const s = tiles[y - 1][x].surface;
    if (s === 'water' || s === 'wood_bridge') return true;
  }
  if (y + 1 < size) {
    const s = tiles[y + 1][x].surface;
    if (s === 'water' || s === 'wood_bridge') return true;
  }
  if (x > 0) {
    const s = tiles[y][x - 1].surface;
    if (s === 'water' || s === 'wood_bridge') return true;
  }
  if (x + 1 < size) {
    const s = tiles[y][x + 1].surface;
    if (s === 'water' || s === 'wood_bridge') return true;
  }
  return false;
}

// Reusable flat typed arrays for stepMaintenance (eliminates per-tick allocations & string keys)
let maintScratchSize = 0;
let maintScratchSeed = -1;
let horseTileCounts = new Uint8Array(0);
let pastureIdxByTile = new Int16Array(0);
let grassPatchVariance = new Float32Array(0);

function ensureMaintenanceScratch(size: number, terrainSeed = 0): void {
  const total = size * size;
  const seedKey = terrainSeed & 0xffff;
  if (total !== maintScratchSize) {
    maintScratchSize = total;
    horseTileCounts = new Uint8Array(total);
    pastureIdxByTile = new Int16Array(total);
    grassPatchVariance = new Float32Array(total);
    maintScratchSeed = -1;
  }
  if (maintScratchSeed !== seedKey) {
    maintScratchSeed = seedKey;
    for (let y = 0; y < size; y++) {
      const rowOff = y * size;
      for (let x = 0; x < size; x++) {
        // Smooth 2D noise patch rate (0.58x .. 1.42x) so wild grass spreads in organic clumps
        grassPatchVariance[rowOff + x] = 0.58 + getGrassPatchFactor(x, y, seedKey) * 0.84;
      }
    }
  }
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/**
 * Advance grass growth, grazing wear, pasture rest recovery, manure buildup,
 * water trough depletion, flower drying, and fence/wall durability wear.
 */
export function stepMaintenance(world: WorldState, stepFactor: number): void {
  const size = world.size;
  ensureMaintenanceScratch(size, world.terrainSeed ?? 0);

  const biomeDef = BIOME_DEFS[world.biome ?? 'meadow'] ?? BIOME_DEFS.meadow;
  const season = getSeasonInfo(world.clock.month).season;
  const isRainy = world.weather === 'rainy';
  const growthMult =
    season === 'Spring' ? 1.15 : season === 'Summer' ? 1.0 : season === 'Autumn' ? 0.55 : 0.05;
  const rainGrowthMult = isRainy ? 1.15 : 1.0;
  const rainRecoveryMult = isRainy ? 1.45 : 1.0;

  horseTileCounts.fill(0);
  pastureIdxByTile.fill(-1);

  // Map tiles currently occupied by grazing horses & track active pastures
  const activePastureIds = new Set<string>();
  for (const h of world.horses) {
    if (h.assignedPastureId) {
      activePastureIds.add(h.assignedPastureId);
      const tx = Math.max(0, Math.min(size - 1, Math.floor(h.x)));
      const ty = Math.max(0, Math.min(size - 1, Math.floor(h.y)));
      horseTileCounts[ty * size + tx]++;
    }
  }

  // Mark pasture tiles directly in flat Int16Array (O(pastureTiles), zero string keys)
  const pastureIsActive: boolean[] = new Array(world.pastures.length);
  for (let pi = 0; pi < world.pastures.length; pi++) {
    const p = world.pastures[pi];
    pastureIsActive[pi] = activePastureIds.has(p.id);
    for (const c of p.tiles) {
      pastureIdxByTile[c.y * size + c.x] = pi;
    }
  }

  // 1. Tile-level growth, grazing, manure, troughs & flowers (also refreshes shed counts in O(0) extra work)
  let foundBuiltSheds = 0;
  let foundAccessibleSheds = 0;
  for (let y = 0; y < size; y++) {
    const row = world.tiles[y];
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const tile = row[x];
      const idx = rowOff + x;
      const horsesHere = horseTileCounts[idx];
      const pi = pastureIdxByTile[idx];
      if (tile.object?.type === 'maintenance_shed') {
        foundBuiltSheds++;
        if (isMaintenanceShedFrontClear(world, x, y, (tile.object.facing ?? 0) as Rotation)) {
          foundAccessibleSheds++;
        }
      }

      if (tile.surface === 'grass') {
        if (!canTileGrowGrass(tile) || isTileCliff(world.heights, x, y)) {
          // Keep grass suppressed underneath flowers, rocks, and sheer rock cliff faces
          if ((tile.grassHeight ?? 20) > 20) tile.grassHeight = 20;
        } else if (horsesHere > 0) {
          // Grazing trims tall grass naturally, wears down turf, and adds manure
          tile.grassHeight = clamp100((tile.grassHeight ?? 20) - 0.35 * stepFactor);
          tile.grazingHealth = clamp100(
            (tile.grazingHealth ?? 100) - 0.24 * horsesHere * stepFactor
          );
          tile.manure = clamp100((tile.manure ?? 0) + 0.14 * horsesHere * stepFactor);
        } else {
          // Grass grows naturally in organic 2D-noise patches across all unmaintained grass tiles
          const tileVariance = grassPatchVariance[idx];
          tile.grassHeight = clamp100(
            (tile.grassHeight ?? 20) +
              0.024 * growthMult * rainGrowthMult * biomeDef.grassGrowthMult * tileVariance * stepFactor
          );
          // Resting pastures (no horses assigned) naturally regrow lush grazing turf!
          if (pi < 0 || !pastureIsActive[pi]) {
            if ((tile.grazingHealth ?? 100) < 100) {
              const nearWater = isTileAdjacentToWater(world, x, y);
              // Icelandic geothermal springs keep nearby pastures warm and lush even in Winter!
              const watersideMult = nearWater
                ? world.biome === 'iceland'
                  ? 1.5
                  : 1.25
                : 1.0;
              tile.grazingHealth = clamp100(
                (tile.grazingHealth ?? 100) +
                  0.06 *
                    growthMult *
                    rainRecoveryMult *
                    watersideMult *
                    biomeDef.grazingRecoveryMult *
                    stepFactor
              );
            }
          }
        }
      }

      if (tile.object?.type === 'water_trough') {
        const drinkingMult = pi >= 0 && pastureIsActive[pi] ? 1.8 : 0.6;
        // Cold snowfall chills/freezes standard troughs faster (Heated Auto-Waterers & Icelandic geothermal springs stay frost-free!)
        const nearGeothermal = world.biome === 'iceland' && isTileAdjacentToWater(world, x, y);
        const snowChillMult = world.weather === 'snowy' && !nearGeothermal ? 1.6 : 1.0;
        const rainRefill = isRainy && tile.surface !== 'barn_floor' ? 0.12 : 0;
        tile.object.troughLevel = clamp100(
          (tile.object.troughLevel ?? 100) +
            (rainRefill - 0.055 * drinkingMult * snowChillMult) * stepFactor
        );
      } else if (tile.object?.type === 'tack_rack') {
        // Daily leather dust & routine tack use wears condition slowly when horses are stabled
        const useRate = world.horses.length > 0 ? 0.032 : 0.008;
        tile.object.tackCondition = clamp100((tile.object.tackCondition ?? 100) - useRate * stepFactor);
      } else if (tile.object?.type === 'flowers') {
        const nearWater = isTileAdjacentToWater(world, x, y);
        if (isRainy || nearWater) {
          // Rainfall and adjacent water tiles naturally keep flower beds hydrated
          const hydrateRate = isRainy && nearWater ? 0.4 : isRainy ? 0.3 : 0.22;
          tile.flowerWater = clamp100((tile.flowerWater ?? 100) + hydrateRate * stepFactor);
        } else {
          const heatMult = season === 'Summer' ? 1.5 : season === 'Winter' ? 0.4 : 1.0;
          tile.flowerWater = clamp100((tile.flowerWater ?? 100) - 0.045 * heatMult * stepFactor);
        }
      }
    }
  }
  shedCountCache.set(world, { accessible: foundAccessibleSheds, built: foundBuiltSheds });

  // 2. Fence, Gate & Barn Wall durability wear
  let newlyBroken = false;
  const wearEdge = (edge: EdgeCoord) => {
    const type = getEdge(world, edge);
    if (type === 'none') return;
    const baseRate = EDGE_WEAR_RATES[type] ?? 0;
    if (baseRate <= 0) return;
    const biomeFenceMult =
      type === 'fence_wood' || type === 'pasture_gate' ? biomeDef.woodFenceWearMult : 1.0;
    const rate = baseRate * biomeFenceMult;
    const prev = getEdgeDurability(world, edge);
    if (prev <= 0) return;
    const next = Math.max(0, prev - rate * stepFactor);
    setEdgeDurability(world, edge, next);
    if (prev > 0 && next === 0) {
      newlyBroken = true;
    }
  };

  for (let y = 0; y <= world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      if (world.hEdges[y][x] !== 'none') {
        wearEdge({ orientation: 'h', x, y });
      }
    }
  }
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x <= world.size; x++) {
      if (world.vEdges[y][x] !== 'none') {
        wearEdge({ orientation: 'v', x, y });
      }
    }
  }

  if (newlyBroken) {
    recomputePastures(world);
    recomputeEstateRating(world);
    pushNews(
      world,
      'A fence or wall has broken! Send a Groundskeeper or use Quick Repair in the Inspector.',
      'warn'
    );
  }
}

/**
 * Collect all perimeter edges belonging to a region of tiles.
 */
function collectPerimeterEdges(
  world: WorldState,
  regionTiles: { x: number; y: number }[]
): EdgeCoord[] {
  const tileSet = new Set(regionTiles.map((t) => `${t.x},${t.y}`));
  const seen = new Set<string>();
  const result: EdgeCoord[] = [];
  const dirs: [number, number, number][] = [
    [0, -1, 0],
    [1, 0, 1],
    [0, 1, 2],
    [-1, 0, 3],
  ];

  for (const c of regionTiles) {
    const edges = getTileEdges(c.x, c.y);
    for (const [dx, dy, eIdx] of dirs) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      if (tileSet.has(`${nx},${ny}`)) continue;
      const ec = edges[eIdx];
      const key = `${ec.orientation}:${ec.x},${ec.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (getEdge(world, ec) !== 'none') {
        result.push(ec);
      }
    }
  }
  return result;
}

export function quickRepairPastureFences(world: WorldState, pastureId: string): ActionResult {
  const pasture = world.pastures.find((p) => p.id === pastureId);
  if (!pasture) return { ok: false, cost: 0, reason: 'Pasture not found' };
  const edges = collectPerimeterEdges(world, pasture.tiles).filter(
    (e) => getEdgeDurability(world, e) < 85
  );
  if (edges.length === 0) {
    return { ok: false, cost: 0, reason: 'All fences are already in great shape!' };
  }
  const cost = edges.length * 15;
  if (world.cash < cost) return { ok: false, cost, reason: 'Insufficient funds' };
  world.cash -= cost;
  for (const e of edges) {
    setEdgeDurability(world, e, 100);
  }
  recomputePastures(world);
  recomputeEstateRating(world);
  pushNews(world, `Repaired ${edges.length} fence sections on ${pasture.name} (-$${cost}).`, 'good');
  return { ok: true, cost };
}

export function quickRepairBarnWalls(world: WorldState, barnId: string): ActionResult {
  const barn = world.barns.find((b) => b.id === barnId);
  if (!barn) return { ok: false, cost: 0, reason: 'Barn not found' };
  const edges = collectPerimeterEdges(world, barn.tiles).filter(
    (e) => getEdgeDurability(world, e) < 85
  );
  if (edges.length === 0) {
    return { ok: false, cost: 0, reason: 'All barn walls are already in great shape!' };
  }
  const cost = edges.length * 18;
  if (world.cash < cost) return { ok: false, cost, reason: 'Insufficient funds' };
  world.cash -= cost;
  for (const e of edges) {
    setEdgeDurability(world, e, 100);
  }
  pushNews(world, `Repaired ${edges.length} wall sections on ${barn.name} (-$${cost}).`, 'good');
  return { ok: true, cost };
}

import {
  BIOME_DEFS,
  EDGE_WEAR_RATES,
  MAINTENANCE_SHED_CAPACITY,
  MAINTENANCE_SHED_MONTHLY_UPKEEP,
} from '../config';
import type { ActionResult, EdgeCoord, WorldState } from '../types';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import {
  getEdge,
  getEdgeDurability,
  getTileEdges,
  setEdgeDurability,
} from '../world/tileGrid';
import { getSeasonInfo } from './nutrition';

const shedCountCache = new WeakMap<WorldState, number>();

export function invalidateMaintenanceShedCache(world: WorldState): void {
  shedCountCache.delete(world);
}

export function countMaintenanceSheds(world: WorldState): number {
  const cached = shedCountCache.get(world);
  if (cached !== undefined) return cached;
  let count = 0;
  for (let y = 0; y < world.size; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < world.size; x++) {
      if (row[x].object?.type === 'maintenance_shed') count++;
    }
  }
  shedCountCache.set(world, count);
  return count;
}

export function getTractorCapacity(world: WorldState): number {
  return countMaintenanceSheds(world) * MAINTENANCE_SHED_CAPACITY;
}

export function getMaintenanceShedMonthlyUpkeep(world: WorldState): number {
  return countMaintenanceSheds(world) * MAINTENANCE_SHED_MONTHLY_UPKEEP;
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

// Reusable flat typed arrays for stepMaintenance (eliminates ~50,000 neighbor lookups & string keys/tick)
let maintScratchSize = 0;
let managedMask = new Uint8Array(0);
let horseTileCounts = new Uint8Array(0);
let pastureIdxByTile = new Int16Array(0);

function ensureMaintenanceScratch(size: number): void {
  const total = size * size;
  if (total === maintScratchSize) return;
  maintScratchSize = total;
  managedMask = new Uint8Array(total);
  horseTileCounts = new Uint8Array(total);
  pastureIdxByTile = new Int16Array(total);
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
  ensureMaintenanceScratch(size);

  const biomeDef = BIOME_DEFS[world.biome ?? 'meadow'] ?? BIOME_DEFS.meadow;
  const season = getSeasonInfo(world.clock.month).season;
  const growthMult =
    season === 'Spring' ? 1.15 : season === 'Summer' ? 1.0 : season === 'Autumn' ? 0.55 : 0.05;

  managedMask.fill(0);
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

  // Mark pasture tiles directly in flat Int16Array + managedMask (O(pastureTiles), zero string keys)
  const pastureIsActive: boolean[] = new Array(world.pastures.length);
  for (let pi = 0; pi < world.pastures.length; pi++) {
    const p = world.pastures[pi];
    pastureIsActive[pi] = activePastureIds.has(p.id);
    for (const c of p.tiles) {
      const idx = c.y * size + c.x;
      pastureIdxByTile[idx] = pi;
      managedMask[idx] = 1;
    }
  }

  // Stamp managed-grounds radius (r = 3) ONLY around developed tiles instead of scanning 7x7 per grass tile
  const r = 3;
  for (let y = 0; y < size; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < size; x++) {
      const t = row[x];
      const s = t.surface;
      const obj = t.object;
      const isDeveloped =
        s === 'barn_floor' ||
        s === 'path_gravel' ||
        s === 'path_cobble' ||
        s === 'sand' ||
        (obj !== null &&
          obj.type !== 'tree_oak' &&
          obj.type !== 'tree_pine' &&
          obj.type !== 'rock_boulder' &&
          obj.type !== 'rock_outcrop');
      if (!isDeveloped) continue;

      const minY = Math.max(0, y - r);
      const maxY = Math.min(size - 1, y + r);
      const minX = Math.max(0, x - r);
      const maxX = Math.min(size - 1, x + r);
      for (let ny = minY; ny <= maxY; ny++) {
        const rowOff = ny * size;
        for (let nx = minX; nx <= maxX; nx++) {
          managedMask[rowOff + nx] = 1;
        }
      }
    }
  }

  // 1. Tile-level growth, grazing, manure, troughs & flowers (also refreshes shed count in O(0) extra work)
  let foundSheds = 0;
  for (let y = 0; y < size; y++) {
    const row = world.tiles[y];
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      const tile = row[x];
      const idx = rowOff + x;
      const horsesHere = horseTileCounts[idx];
      const pi = pastureIdxByTile[idx];
      if (tile.object?.type === 'maintenance_shed') foundSheds++;

      if (tile.surface === 'grass') {
        if (horsesHere > 0) {
          // Grazing trims tall grass naturally, wears down turf, and adds manure
          tile.grassHeight = clamp100((tile.grassHeight ?? 20) - 0.35 * stepFactor);
          tile.grazingHealth = clamp100(
            (tile.grazingHealth ?? 100) - 0.24 * horsesHere * stepFactor
          );
          tile.manure = clamp100((tile.manure ?? 0) + 0.14 * horsesHere * stepFactor);
        } else {
          // Grass grows organically across all managed estate grounds & pastures
          if (managedMask[idx] === 1) {
            const tileVariance = 0.72 + (((x * 37 + y * 17) % 11) / 10) * 0.56;
            tile.grassHeight = clamp100(
              (tile.grassHeight ?? 20) +
                0.024 * growthMult * biomeDef.grassGrowthMult * tileVariance * stepFactor
            );
          }
          // Resting pastures (no horses assigned) naturally regrow lush grazing turf!
          if (pi < 0 || !pastureIsActive[pi]) {
            if ((tile.grazingHealth ?? 100) < 100) {
              tile.grazingHealth = clamp100(
                (tile.grazingHealth ?? 100) +
                  0.06 * growthMult * biomeDef.grazingRecoveryMult * stepFactor
              );
            }
          }
        }
      }

      if (tile.object?.type === 'water_trough') {
        const drinkingMult = pi >= 0 && pastureIsActive[pi] ? 1.8 : 0.6;
        // Cold snowfall chills/freezes standard troughs faster (Heated Auto-Waterers stay frost-free!)
        const snowChillMult = world.weather === 'snowy' ? 1.6 : 1.0;
        tile.object.troughLevel = clamp100(
          (tile.object.troughLevel ?? 100) - 0.055 * drinkingMult * snowChillMult * stepFactor
        );
      } else if (tile.object?.type === 'tack_rack') {
        // Daily leather dust & routine tack use wears condition slowly when horses are stabled
        const useRate = world.horses.length > 0 ? 0.032 : 0.008;
        tile.object.tackCondition = clamp100((tile.object.tackCondition ?? 100) - useRate * stepFactor);
      } else if (tile.object?.type === 'flowers') {
        const heatMult = season === 'Summer' ? 1.5 : season === 'Winter' ? 0.4 : 1.0;
        tile.flowerWater = clamp100((tile.flowerWater ?? 100) - 0.045 * heatMult * stepFactor);
      }
    }
  }
  shedCountCache.set(world, foundSheds);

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

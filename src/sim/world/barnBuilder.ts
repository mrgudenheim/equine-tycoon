import { DEFAULT_FEED_PLAN } from '../config';
import type { BarnFacility, Horse, TileCoord, WorldState } from '../types';
import { getEdge, getTileEdges, isBarnEdge, isInBounds } from './tileGrid';

const DIRS: [number, number, number][] = [
  [0, -1, 0], // North -> edge idx 0
  [1, 0, 1],  // East  -> edge idx 1
  [0, 1, 2],  // South -> edge idx 2
  [-1, 0, 3], // West  -> edge idx 3
];

/**
 * Flood-fill connected barn_floor regions (respecting interior solid barn_wall partitions),
 * determine enclosure status, compute ratings/warnings, and preserve names of existing barns.
 */
export function recomputeBarns(world: WorldState): BarnFacility[] {
  const { size, tiles } = world;
  const visited: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false)
  );
  const prevBarns = world.barns;
  const usedPrevIds = new Set<string>();
  const detected: BarnFacility[] = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (visited[y][x] || tiles[y][x].surface !== 'barn_floor') continue;

      const comp: TileCoord[] = [];
      const compSet = new Set<string>();
      const queue: TileCoord[] = [{ x, y }];
      visited[y][x] = true;

      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        compSet.add(`${cur.x},${cur.y}`);

        const edges = getTileEdges(cur.x, cur.y);
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          if (!isInBounds(nx, ny, size)) continue;
          if (visited[ny][nx] || tiles[ny][nx].surface !== 'barn_floor') continue;
          const edgeVal = getEdge(world, edges[eIdx]);
          // Solid walls separate rooms; doors or open edges connect them
          if (edgeVal === 'barn_wall' || edgeVal === 'barn_window') continue;
          visited[ny][nx] = true;
          queue.push({ x: nx, y: ny });
        }
      }

      // Inspect perimeter edges and interior props
      let enclosed = true;
      let doorCount = 0;
      let windowCount = 0;
      let stallCount = 0;
      let cleanlinessSum = 0;
      let hasHayBin = false;
      let hasTackRack = false;
      let tackRackCount = 0;
      let tackConditionSum = 0;
      let hasWashBay = false;
      const countedEdges = new Set<string>();

      for (const cell of comp) {
        const tile = tiles[cell.y][cell.x];
        if (tile.object) {
          if (tile.object.type === 'stall') {
            stallCount++;
            cleanlinessSum += tile.object.cleanliness ?? 100;
          } else if (tile.object.type === 'hay_bin') {
            hasHayBin = true;
          } else if (tile.object.type === 'tack_rack') {
            hasTackRack = true;
            tackRackCount++;
            tackConditionSum += tile.object.tackCondition ?? 100;
          } else if (tile.object.type === 'wash_bay') {
            hasWashBay = true;
          }
        }

        const edges = getTileEdges(cell.x, cell.y);
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          const isExternal = !isInBounds(nx, ny, size) || !compSet.has(`${nx},${ny}`);
          if (!isExternal) continue;

          const edgeCoord = edges[eIdx];
          const edgeKey = `${edgeCoord.orientation}:${edgeCoord.x},${edgeCoord.y}`;
          const edgeVal = getEdge(world, edgeCoord);

          if (!isBarnEdge(edgeVal)) {
            enclosed = false;
          } else if (!countedEdges.has(edgeKey)) {
            countedEdges.add(edgeKey);
            if (edgeVal === 'barn_door') doorCount++;
            if (edgeVal === 'barn_window') windowCount++;
          }
        }
      }

      const warnings: string[] = [];
      if (!enclosed) {
        warnings.push('Enclose all outer floor edges with Barn Walls, Windows, or Doors.');
      }
      if (doorCount === 0) {
        warnings.push('Add at least one Sliding Barn Door for horse & staff access.');
      }
      if (stallCount === 0) {
        warnings.push('Place Horse Stall Boxes inside to house horses.');
      }
      if (!hasHayBin) {
        warnings.push('Add a Hay & Feed Bin to raise comfort.');
      }

      const tackCondition =
        tackRackCount > 0 ? Math.round(tackConditionSum / tackRackCount) : 100;
      if (hasTackRack && tackCondition < 50) {
        warnings.push(
          'Tack & saddles need cleaning/oiling — Stablehands will polish tack to restore training, lesson & competition bonuses.'
        );
      }

      const comfort = Math.min(
        100,
        35 +
          (enclosed ? 25 : 0) +
          Math.min(18, windowCount * 6) +
          (hasHayBin ? 12 : 0) +
          (hasWashBay ? 10 : 0)
      );
      const cleanliness = stallCount > 0 ? Math.round(cleanlinessSum / stallCount) : 100;
      const tackPrestige = hasTackRack
        ? Math.round(14 * Math.max(0.25, tackCondition / 100))
        : 0;
      const prestige = Math.min(
        100,
        20 +
          (enclosed ? 20 : 0) +
          (doorCount > 0 ? 10 : 0) +
          Math.min(16, windowCount * 4) +
          tackPrestige +
          (hasWashBay ? 14 : 0) +
          Math.min(10, stallCount * 2)
      );

      // Match previous barn by overlapping tiles so custom names persist
      let matchedPrev: BarnFacility | undefined;
      for (const prev of prevBarns) {
        if (usedPrevIds.has(prev.id)) continue;
        if (prev.tiles.some((pt) => compSet.has(`${pt.x},${pt.y}`))) {
          matchedPrev = prev;
          usedPrevIds.add(prev.id);
          break;
        }
      }

      const id = matchedPrev ? matchedPrev.id : `barn_${world.nextId++}`;
      const name = matchedPrev
        ? matchedPrev.name
        : `Timber Barn #${detected.length + 1}`;

      detected.push({
        id,
        name,
        tiles: comp,
        enclosed,
        stallCount,
        doorCount,
        windowCount,
        hasHayBin,
        hasTackRack,
        tackCondition: hasTackRack ? tackCondition : undefined,
        hasWashBay,
        ratings: { comfort, cleanliness, prestige },
        defaultFeedPlan: matchedPrev?.defaultFeedPlan
          ? {
              forage: matchedPrev.defaultFeedPlan.forage,
              grain: matchedPrev.defaultFeedPlan.grain,
              supplements: [...matchedPrev.defaultFeedPlan.supplements],
            }
          : {
              forage: DEFAULT_FEED_PLAN.forage,
              grain: DEFAULT_FEED_PLAN.grain,
              supplements: [...DEFAULT_FEED_PLAN.supplements],
            },
        warnings,
      });
    }
  }

  world.barns = detected;
  return detected;
}

export function findBarnAtTile(world: WorldState, x: number, y: number): BarnFacility | null {
  for (const barn of world.barns) {
    if (barn.tiles.some((t) => t.x === x && t.y === y)) return barn;
  }
  return null;
}

/** True if the horse's stabled barn has a clean, maintained Tack & Saddle Rack (>= 50%). */
export function hasCleanTackForHorse(world: WorldState, horse: Horse | undefined): boolean {
  if (!horse?.assignedStall) return false;
  const barn = findBarnAtTile(world, horse.assignedStall.x, horse.assignedStall.y);
  if (!barn || !barn.hasTackRack) return false;
  return (barn.tackCondition ?? 100) >= 50;
}

/** True if any operational barn on the estate currently has a clean Tack & Saddle Rack (>= 50%). */
export function hasCleanEstateTack(world: WorldState): boolean {
  return world.barns.some((b) => b.hasTackRack && (b.tackCondition ?? 100) >= 50);
}

/** True if the estate has at least one Tack Rack, and all of them are currently dirty (< 50%). */
export function hasOnlyDirtyEstateTack(world: WorldState): boolean {
  const tackBarns = world.barns.filter((b) => b.hasTackRack);
  return tackBarns.length > 0 && tackBarns.every((b) => (b.tackCondition ?? 100) < 50);
}

/** Wear down tack condition across a specific barn (or the best clean tack barn on the estate). */
export function wearBarnTack(
  world: WorldState,
  barn: BarnFacility | null,
  amount: number
): void {
  const target =
    barn && barn.hasTackRack
      ? barn
      : world.barns.find((b) => b.hasTackRack && (b.tackCondition ?? 100) >= 50) ??
        world.barns.find((b) => b.hasTackRack) ??
        null;
  if (!target) return;

  let count = 0;
  let sum = 0;
  for (const cell of target.tiles) {
    const obj = world.tiles[cell.y]?.[cell.x]?.object;
    if (obj?.type === 'tack_rack') {
      obj.tackCondition = Math.max(0, Math.min(100, (obj.tackCondition ?? 100) - amount));
      count++;
      sum += obj.tackCondition;
    }
  }
  if (count > 0) {
    target.tackCondition = Math.round(sum / count);
  }
}

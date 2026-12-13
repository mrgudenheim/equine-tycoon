import { DEFAULT_FEED_PLAN } from '../config';
import type { BarnFacility, Horse, Rotation, TileCoord, TileObjectType, WorldState } from '../types';
import { getEdge, getTileEdges, isBarnEdge, isInBounds } from './tileGrid';

const DIRS: [number, number, number][] = [
  [0, -1, 0], // North -> edge idx 0
  [1, 0, 1],  // East  -> edge idx 1
  [0, 1, 2],  // South -> edge idx 2
  [-1, 0, 3], // West  -> edge idx 3
];

/**
 * Returns the world-space [dx, dy] offset of a barn stall's open Dutch V-yoke aisle front
 * matching `drawTileObject` (`aisle` at local oy = +13.3):
 * 0 = South (+y), 1 = West (-x), 2 = North (-y), 3 = East (+x).
 */
export function getStallAisleOffset(facing: Rotation): [number, number] {
  if (facing === 0) return [0, 1];
  if (facing === 1) return [-1, 0];
  if (facing === 2) return [0, -1];
  return [1, 0];
}

export function getStallFacingLabel(facing: Rotation): string {
  if (facing === 0) return 'South';
  if (facing === 1) return 'West';
  if (facing === 2) return 'North';
  return 'East';
}

/** True for interior barn structures that block aisleway walkthrough (stalls & barn fixtures). */
export function isBarnInteriorObstacle(type: TileObjectType | undefined | null): boolean {
  return type === 'stall' || type === 'hay_bin' || type === 'tack_rack' || type === 'wash_bay';
}

/**
 * Returns the edge index (0=N, 1=E, 2=S, 3=W) on tile (x,y) facing a stall's aisle front.
 */
function stallAisleEdgeIdx(facing: Rotation): number {
  if (facing === 0) return 2; // South
  if (facing === 1) return 3; // West
  if (facing === 2) return 0; // North
  return 1; // East
}

function isInternalEdgePassable(edgeVal: string): boolean {
  return (
    edgeVal === 'none' ||
    edgeVal === 'barn_door' ||
    edgeVal === 'pasture_gate' ||
    edgeVal === 'arena_gate'
  );
}

/**
 * True if a stall at (x, y) with `facing` opens directly onto an unobstructed barn floor aisle tile
 * across a passable edge (used for placement preview arrows & inspector hints).
 */
export function isStallFrontClear(
  world: WorldState,
  x: number,
  y: number,
  facing: Rotation
): boolean {
  const [dx, dy] = getStallAisleOffset(facing);
  const ax = x + dx;
  const ay = y + dy;
  if (!isInBounds(ax, ay, world.size)) return false;
  const edges = getTileEdges(x, y);
  const frontEdge = getEdge(world, edges[stallAisleEdgeIdx(facing)]);
  if (!isInternalEdgePassable(frontEdge)) return false;
  const frontTile = world.tiles[ay][ax];
  return frontTile.surface === 'barn_floor' && frontTile.object === null;
}

/**
 * Returns true if the stall at (x, y) is in a barn and reachable via an open aisleway from a barn door.
 */
export function isStallAccessible(world: WorldState, x: number, y: number): boolean {
  const barn = findBarnAtTile(world, x, y);
  if (!barn) return false;
  if (barn.doorCount === 0) return false;
  return !(barn.blockedTiles ?? []).some((t) => t.x === x && t.y === y);
}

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
      const doorEntryTiles: TileCoord[] = [];
      let blockedDoorEntryCount = 0;

      for (const cell of comp) {
        const tile = tiles[cell.y][cell.x];
        if (tile.object && tile.object.type === 'stall') {
          stallCount++;
          cleanlinessSum += tile.object.cleanliness ?? 100;
        }

        const edges = getTileEdges(cell.x, cell.y);
        let touchesDoor = false;
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          const isExternal = !isInBounds(nx, ny, size) || !compSet.has(`${nx},${ny}`);
          if (!isExternal) continue;

          const edgeCoord = edges[eIdx];
          const edgeKey = `${edgeCoord.orientation}:${edgeCoord.x},${edgeCoord.y}`;
          const edgeVal = getEdge(world, edgeCoord);

          if (edgeVal === 'barn_door') {
            touchesDoor = true;
          }

          if (!isBarnEdge(edgeVal)) {
            enclosed = false;
          } else if (!countedEdges.has(edgeKey)) {
            countedEdges.add(edgeKey);
            if (edgeVal === 'barn_door') doorCount++;
            if (edgeVal === 'barn_window') windowCount++;
          }
        }

        if (touchesDoor) {
          if (tile.object === null) {
            doorEntryTiles.push(cell);
          } else {
            blockedDoorEntryCount++;
          }
        }
      }

      // Flood-fill open aisleway tiles (object === null) reachable from clear Barn Door entry tiles
      const reachableAisleKeys = new Set<string>();
      const aisleQueue: TileCoord[] = [];
      for (const entry of doorEntryTiles) {
        const k = `${entry.x},${entry.y}`;
        if (!reachableAisleKeys.has(k)) {
          reachableAisleKeys.add(k);
          aisleQueue.push(entry);
        }
      }
      while (aisleQueue.length > 0) {
        const cur = aisleQueue.shift()!;
        const edges = getTileEdges(cur.x, cur.y);
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          const nk = `${nx},${ny}`;
          if (!compSet.has(nk) || reachableAisleKeys.has(nk)) continue;
          if (!isInternalEdgePassable(getEdge(world, edges[eIdx]))) continue;
          if (tiles[ny][nx].object !== null) continue;
          reachableAisleKeys.add(nk);
          aisleQueue.push({ x: nx, y: ny });
        }
      }

      // Evaluate aisleway reachability for every stall (strictly from its Dutch front door) & fixture.
      // Hay bins, tack racks, and wash bays ONLY grant their barn benefits when at least one adjacent
      // barn floor tile is empty and reachable via pathfinding from a Barn Door (or open interior if no door yet).
      let accessibleStallCount = 0;
      let blockedStallCount = 0;
      let blockedFixtureCount = 0;
      const blockedTiles: TileCoord[] = [];

      const fixtureHasAccessibleNeighbor = (cx: number, cy: number): boolean => {
        const edges = getTileEdges(cx, cy);
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cx + dx;
          const ny = cy + dy;
          const nk = `${nx},${ny}`;
          if (!compSet.has(nk)) continue;
          if (!isInternalEdgePassable(getEdge(world, edges[eIdx]))) continue;
          if (doorCount > 0) {
            if (reachableAisleKeys.has(nk)) return true;
          } else if (tiles[ny][nx].object === null) {
            return true;
          }
        }
        return false;
      };

      for (const cell of comp) {
        const obj = tiles[cell.y][cell.x].object;
        if (!obj) continue;
        const edges = getTileEdges(cell.x, cell.y);
        if (obj.type === 'stall') {
          if (doorCount > 0) {
            const [dx, dy] = getStallAisleOffset(obj.facing ?? 0);
            const ax = cell.x + dx;
            const ay = cell.y + dy;
            const frontEdgePassable = isInternalEdgePassable(
              getEdge(world, edges[stallAisleEdgeIdx(obj.facing ?? 0)])
            );
            if (frontEdgePassable && reachableAisleKeys.has(`${ax},${ay}`)) {
              accessibleStallCount++;
            } else {
              blockedStallCount++;
              blockedTiles.push({ x: cell.x, y: cell.y });
            }
          }
        } else if (
          obj.type === 'hay_bin' ||
          obj.type === 'tack_rack' ||
          obj.type === 'wash_bay'
        ) {
          if (fixtureHasAccessibleNeighbor(cell.x, cell.y)) {
            if (obj.type === 'hay_bin') {
              hasHayBin = true;
            } else if (obj.type === 'tack_rack') {
              hasTackRack = true;
              tackRackCount++;
              tackConditionSum += obj.tackCondition ?? 100;
            } else if (obj.type === 'wash_bay') {
              hasWashBay = true;
            }
          } else {
            blockedFixtureCount++;
            blockedTiles.push({ x: cell.x, y: cell.y });
          }
        }
      }

      const warnings: string[] = [];
      if (!enclosed) {
        warnings.push('Enclose all outer floor edges with Barn Walls, Windows, or Doors.');
      }
      if (doorCount === 0) {
        warnings.push('Add at least one Sliding Barn Door for horse & staff access.');
      } else if (doorEntryTiles.length === 0 && blockedDoorEntryCount > 0) {
        warnings.push('Keep a clear barn floor aisle tile directly inside the Barn Door.');
      }
      if (stallCount === 0) {
        warnings.push('Place Horse Stall Boxes inside to house horses.');
      } else if (blockedStallCount > 0) {
        warnings.push(
          `${blockedStallCount} stall${blockedStallCount > 1 ? 's' : ''} blocked from the aisleway — leave a clear floor tile in front of each stall door (press T to rotate stalls).`
        );
      }
      if (blockedFixtureCount > 0) {
        warnings.push(
          `${blockedFixtureCount} barn fixture${blockedFixtureCount > 1 ? 's' : ''} need an open aisle tile next to them.`
        );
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
        accessibleStallCount,
        blockedStallCount,
        blockedFixtureCount,
        blockedTiles,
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

import type { ArenaFacility, Rotation, TileCoord, TileObjectType, WorldState } from '../types';
import { isGrandstandAccessible } from './accessRules';
import {
  getEdge,
  getTileEdges,
  isEnclosureBarrier,
  isInBounds,
  isTileCliff,
  isTileFlat,
} from './tileGrid';

const DIRS: [number, number, number][] = [
  [0, -1, 0],
  [1, 0, 1],
  [0, 1, 2],
  [-1, 0, 3],
];

const JUMP_DIFFICULTY: Partial<Record<TileObjectType, number>> = {
  jump_crossrail: 2.6,
  jump_vertical: 5.0,
  jump_oxer: 7.4,
  jump_water_tray: 9.2,
};

export function isArenaJump(type?: TileObjectType): boolean {
  return (
    type === 'jump_crossrail' ||
    type === 'jump_vertical' ||
    type === 'jump_oxer' ||
    type === 'jump_water_tray'
  );
}

export function isXcJumpObstacle(type?: TileObjectType): boolean {
  return (
    type === 'xc_log' ||
    type === 'xc_brush' ||
    type === 'xc_water_splash' ||
    type === 'xc_bank'
  );
}

export function isAnyJumpObstacle(type?: TileObjectType): boolean {
  return isArenaJump(type) || isXcJumpObstacle(type);
}

/**
 * Returns the [entrance (takeoff), exit (landing)] tile coordinates perpendicular to a jump's rails.
 * Matches `getJumpPerpAxis(facing)` in `testRiders.ts`:
 * - facing 0 or 2: rails run East-West, horses jump North-South -> [North (x, y-1), South (x, y+1)]
 * - facing 1 or 3: rails run North-South, horses jump East-West -> [West (x-1, y), East (x+1, y)]
 */
export function getJumpClearanceTiles(
  x: number,
  y: number,
  facing: Rotation
): [TileCoord, TileCoord] {
  const ax = facing === 1 || facing === 3 ? 1 : 0;
  const ay = facing === 1 || facing === 3 ? 0 : 1;
  return [
    { x: x - ax, y: y - ay },
    { x: x + ax, y: y + ay },
  ];
}

function edgeIdxForDelta(dx: number, dy: number): number {
  if (dy < 0) return 0; // North
  if (dx > 0) return 1; // East
  if (dy > 0) return 2; // South
  return 3; // West
}

/**
 * Evaluate whether a jump obstacle at (x, y) with `facing` has clear entrance (takeoff)
 * and exit (landing) tiles on both perpendicular sides of its rail.
 */
export function getJumpClearanceStatus(
  world: WorldState,
  x: number,
  y: number,
  facing: Rotation,
  mode: 'arena' | 'xc',
  allowedTiles?: Set<string>
): { entrance: TileCoord; exit: TileCoord; entranceClear: boolean; exitClear: boolean } {
  const [entrance, exit] = getJumpClearanceTiles(x, y, facing);
  const edges = getTileEdges(x, y);

  const checkSide = (side: TileCoord): boolean => {
    if (!isInBounds(side.x, side.y, world.size)) return false;
    if (allowedTiles && !allowedTiles.has(`${side.x},${side.y}`)) return false;
    const eIdx = edgeIdxForDelta(side.x - x, side.y - y);
    if (getEdge(world, edges[eIdx]) !== 'none') return false;
    if (isTileCliff(world.heights, side.x, side.y)) return false;
    const t = world.tiles[side.y][side.x];
    if (mode === 'arena') {
      if (t.surface !== 'sand' && t.surface !== 'fiber_sand') return false;
      return t.object === null;
    }
    if (t.surface === 'water' || t.surface === 'barn_floor') return false;
    return t.object === null || t.object.type === 'flowers';
  };

  return {
    entrance,
    exit,
    entranceClear: checkSide(entrance),
    exitClear: checkSide(exit),
  };
}

function round1(v: number): number {
  return Math.max(0.5, Math.min(10, Math.round(v * 10) / 10));
}

function countNearbyGrandstands(world: WorldState, tiles: TileCoord[], radius = 4): number {
  let count = 0;
  const seen = new Set<string>();
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      const obj = world.tiles[y][x].object;
      if (obj?.type !== 'grandstand') continue;
      const origin = obj.partOf ?? { x, y };
      const key = `${origin.x},${origin.y}`;
      if (seen.has(key)) continue;
      const originObj = world.tiles[origin.y]?.[origin.x]?.object;
      const gFacing = (originObj?.facing ?? obj.facing ?? 0) as Rotation;
      if (!isGrandstandAccessible(world, origin.x, origin.y, gFacing)) continue;
      if (tiles.some((t) => Math.abs(t.x - x) + Math.abs(t.y - y) <= radius)) {
        seen.add(key);
        count++;
      }
    }
  }
  return count;
}

/**
 * Order arena jump obstacles into a smooth riding sequence via nearest-neighbor chaining.
 */
function orderJumpSequence(jumps: TileCoord[]): TileCoord[] {
  if (jumps.length <= 2) return [...jumps];
  const remaining = [...jumps];
  // Start at top-leftmost jump for deterministic order
  remaining.sort((a, b) => a.y - b.y || a.x - b.x);
  const ordered: TileCoord[] = [remaining.shift()!];
  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = Math.hypot(remaining[i].x - last.x, remaining[i].y - last.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * Detect enclosed Sand / Fiber-Sand Arenas (minimum 9 tiles) bounded by Arena Rails/Gates
 * (or fences/walls) and classify as Dressage or Show Jumping with RCT 0.0-10.0 ratings.
 */
export function recomputeArenas(world: WorldState): ArenaFacility[] {
  const { size, tiles, heights } = world;
  const visited: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false)
  );
  const prevArenas = world.arenas ?? [];
  const usedPrev = new Set<string>();
  const detected: ArenaFacility[] = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const surf = tiles[y][x].surface;
      if (visited[y][x] || (surf !== 'sand' && surf !== 'fiber_sand')) continue;

      const comp: TileCoord[] = [];
      const compSet = new Set<string>();
      const queue: TileCoord[] = [{ x, y }];
      visited[y][x] = true;
      let enclosed = true;
      let arenaRailEdges = 0;
      let gateCount = 0;
      const seenEdges = new Set<string>();

      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        compSet.add(`${cur.x},${cur.y}`);

        const edges = getTileEdges(cur.x, cur.y);
        for (const [dx, dy, eIdx] of DIRS) {
          const edgeCoord = edges[eIdx];
          const edgeVal = getEdge(world, edgeCoord);
          const nx = cur.x + dx;
          const ny = cur.y + dy;

          if (isEnclosureBarrier(edgeVal)) {
            const ek = `${edgeCoord.orientation}:${edgeCoord.x},${edgeCoord.y}`;
            if (!seenEdges.has(ek)) {
              seenEdges.add(ek);
              if (edgeVal === 'arena_rail') arenaRailEdges++;
              if (edgeVal === 'arena_gate' || edgeVal === 'pasture_gate') {
                gateCount++;
                if (edgeVal === 'arena_gate') arenaRailEdges++;
              }
            }
            continue;
          }

          if (!isInBounds(nx, ny, size)) {
            enclosed = false;
            continue;
          }
          const nSurf = tiles[ny][nx].surface;
          if (nSurf === 'sand' || nSurf === 'fiber_sand') {
            if (!visited[ny][nx]) {
              visited[ny][nx] = true;
              queue.push({ x: nx, y: ny });
            }
          } else {
            enclosed = false;
          }
        }
      }

      if (!enclosed || comp.length < 9) continue;

      let letterCount = 0;
      let fiberCount = 0;
      let flatCount = 0;
      let footingSum = 0;
      const jumps: TileCoord[] = [];
      const blockedJumps: TileCoord[] = [];
      const jumpTypes = new Set<TileObjectType>();

      let minX = size;
      let maxX = 0;
      let minY = size;
      let maxY = 0;

      for (const c of comp) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);

        const t = tiles[c.y][c.x];
        if (t.surface === 'fiber_sand') fiberCount++;
        if (isTileFlat(heights, c.x, c.y)) flatCount++;
        footingSum += t.footingQuality ?? 100;

        if (t.object?.type === 'dressage_letters') letterCount++;
        if (t.object && isArenaJump(t.object.type)) {
          const jFacing = (t.object.facing ?? 0) as Rotation;
          const clearance = getJumpClearanceStatus(world, c.x, c.y, jFacing, 'arena', compSet);
          if (clearance.entranceClear && clearance.exitClear) {
            jumps.push(c);
            jumpTypes.add(t.object.type);
          } else {
            blockedJumps.push(c);
          }
        }
      }

      // Require arena rails, fiber sand, letters, or jumps (so plain dirt/sand pastures stay pastures!)
      if (
        arenaRailEdges === 0 &&
        fiberCount === 0 &&
        letterCount === 0 &&
        jumps.length === 0 &&
        blockedJumps.length === 0
      ) {
        continue;
      }

      const width = maxX - minX + 1;
      const height = maxY - minY + 1;
      const isRectangular = width * height === comp.length;
      const hasFiberSand = fiberCount / comp.length >= 0.5;
      const avgFootingQuality = Math.round(footingSum / comp.length);
      const flatRatio = flatCount / comp.length;
      const linkedGrandstands = countNearbyGrandstands(world, comp, 4);
      const kind = jumps.length > 0 || blockedJumps.length > 0 ? 'jumping' : 'dressage';
      const jumpSequence = orderJumpSequence(jumps);

      const warnings: string[] = [];
      if (gateCount === 0) {
        warnings.push('Add an Arena Entry Gate so riders & groundskeepers can enter.');
      }
      if (flatRatio < 0.9) {
        warnings.push('Flatten sloped tiles for safe competition footing.');
      }
      if (avgFootingQuality < 65) {
        warnings.push('Footing is rutted — send a Groundskeeper to drag the arena.');
      }

      let difficulty = 4.0;
      let flow = 5.0;
      let excitement = 4.5;
      let safety = 6.5;

      if (kind === 'jumping') {
        const diffAvg =
          jumpSequence.length > 0
            ? jumpSequence.reduce(
                (s, c) => s + (JUMP_DIFFICULTY[tiles[c.y][c.x].object!.type] ?? 4),
                0
              ) / jumpSequence.length
            : 2.0;
        difficulty = round1(diffAvg + Math.min(1.6, jumpSequence.length * 0.28));

        // Evaluate stride spacing between consecutive jumps
        let crampedPairs = 0;
        for (let i = 1; i < jumpSequence.length; i++) {
          const d = Math.hypot(
            jumpSequence[i].x - jumpSequence[i - 1].x,
            jumpSequence[i].y - jumpSequence[i - 1].y
          );
          if (d < 1.8) crampedPairs++;
        }
        flow = round1(
          5.8 +
            Math.min(2.2, jumpSequence.length * 0.35) +
            (comp.length >= 20 ? 1.0 : 0) -
            crampedPairs * 1.4 -
            blockedJumps.length * 1.0
        );
        excitement = round1(
          4.2 +
            jumpTypes.size * 0.95 +
            Math.min(1.8, jumpSequence.length * 0.25) +
            Math.min(1.5, linkedGrandstands * 0.8) +
            (jumpTypes.has('jump_water_tray') ? 0.7 : 0)
        );
        safety = round1(
          5.8 +
            (hasFiberSand ? 1.4 : 0.4) +
            (avgFootingQuality / 100) * 1.8 -
            crampedPairs * 1.2 -
            blockedJumps.length * 1.4 -
            (1 - flatRatio) * 2.5 -
            (gateCount === 0 ? 1.0 : 0)
        );

        if (blockedJumps.length > 0) {
          warnings.push(
            `${blockedJumps.length} jump${blockedJumps.length > 1 ? 's' : ''} need clear takeoff & landing tiles inside the arena (press T to rotate or leave 1 tile from rails).`
          );
        }
        if (crampedPairs > 0) {
          warnings.push('Some jumps are too close together — leave 2+ tiles for clean strides.');
        }
        if (jumpSequence.length < 3) {
          warnings.push('Add at least 3 jumps with clear takeoff & landing tiles for a full Show Jumping course.');
        }
      } else {
        // Dressage Arena
        const regSize = comp.length >= 20 && Math.min(width, height) >= 4;
        difficulty = round1(
          3.8 +
            Math.min(2.8, letterCount * 0.7) +
            (regSize ? 1.8 : 0.4) +
            (isRectangular ? 1.0 : 0)
        );
        flow = round1(
          5.5 +
            (isRectangular ? 1.8 : 0) +
            (hasFiberSand ? 1.4 : 0.4) +
            (avgFootingQuality / 100) * 1.2
        );
        excitement = round1(
          3.8 +
            Math.min(2.2, letterCount * 0.55) +
            (hasFiberSand ? 1.2 : 0.3) +
            Math.min(1.8, linkedGrandstands * 0.9) +
            (regSize ? 0.8 : 0)
        );
        safety = round1(
          6.8 +
            (hasFiberSand ? 1.3 : 0.3) +
            (avgFootingQuality / 100) * 1.6 -
            (1 - flatRatio) * 3.0 -
            (gateCount === 0 ? 1.0 : 0)
        );

        if (letterCount === 0) {
          warnings.push('Place Dressage Letters inside to designate this as a Dressage Arena (or add Jumps for Show Jumping!).');
        } else if (letterCount < 4) {
          warnings.push(`Place ${4 - letterCount} more Dressage Letter marker(s) for full regulation bonus.`);
        }
      }

      let matchedPrev: ArenaFacility | undefined;
      for (const prev of prevArenas) {
        if (usedPrev.has(prev.id)) continue;
        if (prev.tiles.some((pt) => compSet.has(`${pt.x},${pt.y}`))) {
          matchedPrev = prev;
          usedPrev.add(prev.id);
          break;
        }
      }

      const id = matchedPrev ? matchedPrev.id : `arena_${world.nextId++}`;
      const defaultName =
        kind === 'jumping'
          ? `Show Jumping Ring #${detected.length + 1}`
          : `Dressage Arena #${detected.length + 1}`;
      const prevWasAutoNamed =
        matchedPrev !== undefined &&
        (/^(Dressage Arena|Show Jumping Ring) #\d+$/.test(matchedPrev.name));
      const resolvedName =
        matchedPrev && !(prevWasAutoNamed && matchedPrev.kind !== kind)
          ? matchedPrev.name
          : defaultName;

      detected.push({
        id,
        name: resolvedName,
        kind,
        tiles: comp,
        tileCount: comp.length,
        width,
        height,
        gateCount,
        letterCount,
        jumpSequence,
        blockedJumpCount: blockedJumps.length,
        blockedTiles: blockedJumps,
        avgFootingQuality,
        hasFiberSand,
        linkedGrandstands,
        ratings: { difficulty, flow, excitement, safety },
        testRideActive: matchedPrev?.testRideActive ?? false,
        warnings,
      });
    }
  }

  world.arenas = detected;
  return detected;
}

export function findArenaAtTile(world: WorldState, x: number, y: number): ArenaFacility | null {
  for (const a of world.arenas ?? []) {
    if (a.tiles.some((t) => t.x === x && t.y === y)) return a;
  }
  return null;
}

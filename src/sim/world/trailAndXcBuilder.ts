import { BIOME_DEFS } from '../config';
import type {
  CrossCountryCourse,
  Rotation,
  TileCoord,
  TileObjectType,
  TrailCourse,
  WorldState,
} from '../types';
import { getJumpClearanceStatus } from './arenaBuilder';
import { getTileAvgHeight, isInBounds, isTileWaterfall } from './tileGrid';

const DIRS4: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function round1(v: number): number {
  return Math.max(0.5, Math.min(10, Math.round(v * 10) / 10));
}

export function isXcObstacle(type?: TileObjectType): boolean {
  return (
    type === 'xc_log' ||
    type === 'xc_brush' ||
    type === 'xc_water_splash' ||
    type === 'xc_bank'
  );
}

const XC_CHALLENGE: Partial<Record<TileObjectType, number>> = {
  xc_log: 4.5,
  xc_brush: 6.4,
  xc_water_splash: 8.2,
  xc_bank: 8.8,
};

function isTrailSurface(surface: string): boolean {
  return surface === 'bridle_trail' || surface === 'wood_bridge';
}

/**
 * Sample scenic elements (trees, water, flowers, hill elevation variety) within radius 3.
 */
function evaluateSceneryAround(world: WorldState, cells: TileCoord[]): {
  scenicScore: number;
  elevationGain: number;
} {
  let trees = 0;
  let water = 0;
  let waterfalls = 0;
  let flowers = 0;
  let muckPenalty = 0;
  const seen = new Set<string>();
  let minElev = 99;
  let maxElev = 0;

  for (const c of cells) {
    const elev = getTileAvgHeight(world.heights, c.x, c.y);
    minElev = Math.min(minElev, elev);
    maxElev = Math.max(maxElev, elev);

    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        if (!isInBounds(nx, ny, world.size)) continue;
        const k = `${nx},${ny}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const t = world.tiles[ny][nx];
        if (t.surface === 'water') {
          water++;
          if (isTileWaterfall(world.heights, t)) waterfalls++;
        }
        if (
          t.object?.type === 'tree_oak' ||
          t.object?.type === 'tree_pine' ||
          t.object?.type === 'shrub_meadow' ||
          t.object?.type === 'rock_boulder' ||
          t.object?.type === 'rock_outcrop'
        ) {
          trees++;
        }
        if (t.object?.type === 'flowers' || t.object?.type === 'shrub_flowering') flowers++;
        if ((t.manure ?? 0) > 65 || (t.object?.type === 'stall' && (t.object.cleanliness ?? 100) < 35)) {
          muckPenalty++;
        }
      }
    }
  }

  const elevationGain = Math.max(0, Math.round((maxElev - minElev) * 10) / 10);
  const scenicScore =
    3.5 +
    Math.min(2.6, trees * 0.22) +
    Math.min(1.8, water * 0.25) +
    Math.min(1.1, waterfalls * 0.55) +
    Math.min(1.2, flowers * 0.35) +
    Math.min(1.4, elevationGain * 0.7) -
    Math.min(2.0, muckPenalty * 0.5);

  return { scenicScore: round1(scenicScore), elevationGain };
}

/**
 * Trace an ordered riding path starting from trailhead across connected trail tiles.
 */
function buildTrailRoute(start: TileCoord, tileSet: Set<string>): {
  route: TileCoord[];
  isLoop: boolean;
} {
  const visited = new Set<string>([`${start.x},${start.y}`]);
  const route: TileCoord[] = [start];

  let cur = start;
  while (true) {
    let next: TileCoord | null = null;
    for (const [dx, dy] of DIRS4) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const k = `${nx},${ny}`;
      if (tileSet.has(k) && !visited.has(k)) {
        next = { x: nx, y: ny };
        break;
      }
    }
    if (!next) break;
    visited.add(`${next.x},${next.y}`);
    route.push(next);
    cur = next;
  }

  // Check if end connects back adjacent to start (closed scenic loop!)
  const end = route[route.length - 1];
  const isLoop =
    route.length >= 6 &&
    Math.abs(end.x - start.x) + Math.abs(end.y - start.y) === 1;

  if (!isLoop && route.length > 1) {
    // Out-and-back return leg
    for (let i = route.length - 2; i >= 0; i--) {
      route.push(route[i]);
    }
  } else if (isLoop) {
    route.push(start);
  }

  return { route, isLoop };
}

/**
 * Detect Casual Trail Ride courses anchored by Trailhead Mounting Blocks + Bridle Trail / Wood Bridges.
 */
export function recomputeTrails(world: WorldState): TrailCourse[] {
  const { size, tiles } = world;
  const prevTrails = world.trails ?? [];
  const detected: TrailCourse[] = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (tiles[y][x].object?.type !== 'trailhead') continue;

      const start: TileCoord = { x, y };
      const comp: TileCoord[] = [start];
      const compSet = new Set<string>([`${x},${y}`]);
      const queue: TileCoord[] = [start];
      let bridgeCount = 0;

      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const [dx, dy] of DIRS4) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          if (!isInBounds(nx, ny, size)) continue;
          const k = `${nx},${ny}`;
          if (compSet.has(k)) continue;
          if (!isTrailSurface(tiles[ny][nx].surface)) continue;
          compSet.add(k);
          const coord = { x: nx, y: ny };
          comp.push(coord);
          if (tiles[ny][nx].surface === 'wood_bridge') bridgeCount++;
          queue.push(coord);
        }
      }

      const { route, isLoop } = buildTrailRoute(start, compSet);
      const { scenicScore, elevationGain } = evaluateSceneryAround(world, comp);
      const lengthTiles = comp.length;

      const biomeBonus = (BIOME_DEFS[world.biome ?? 'meadow'] ?? BIOME_DEFS.meadow).scenicTrailBonus;
      const lengthRating = round1(1.8 + Math.min(8.2, lengthTiles * 0.34));
      const scenic = round1(scenicScore + Math.min(1.2, bridgeCount * 0.5) + biomeBonus);
      const relaxation = round1(
        5.0 +
          (isLoop ? 1.5 : 0.4) +
          Math.min(2.2, scenic * 0.25) +
          (lengthTiles >= 10 ? 0.9 : 0)
      );
      const safety = round1(
        8.2 + (isLoop ? 0.6 : 0) - Math.max(0, elevationGain - 3) * 0.6
      );

      const warnings: string[] = [];
      if (lengthTiles < 6) {
        warnings.push('Lay at least 6 connected Bridle Trail tiles from the Trailhead.');
      }
      if (!isLoop && lengthTiles >= 6) {
        warnings.push('Tip: Connect the trail back to the Trailhead for a Scenic Loop bonus!');
      }
      if (scenic < 6.0) {
        warnings.push('Tip: Plant Oak/Pine trees, flowers, or cross a pond with a Wood Bridge to boost Scenic rating.');
      }

      const prev = prevTrails.find(
        (t) => t.trailhead.x === x && t.trailhead.y === y
      );
      const id = prev ? prev.id : `trail_${world.nextId++}`;

      detected.push({
        id,
        name: prev ? prev.name : `Pine Ridge Trail #${detected.length + 1}`,
        trailhead: start,
        tiles: comp,
        route,
        length: lengthTiles,
        isLoop,
        bridgeCount,
        elevationGain,
        ratings: {
          scenic,
          relaxation,
          length: lengthRating,
          safety,
        },
        testRideActive: prev?.testRideActive ?? false,
        warnings,
      });
    }
  }

  world.trails = detected;
  return detected;
}

/**
 * Detect Cross-Country courses anchored by XC Start Boxes + nearby/chained XC obstacles.
 */
export function recomputeCrossCountry(world: WorldState): CrossCountryCourse[] {
  const { size, tiles } = world;
  const prevXc = world.xcCourses ?? [];
  const allObstacles: TileCoord[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (tiles[y][x].object && isXcObstacle(tiles[y][x].object!.type)) {
        allObstacles.push({ x, y });
      }
    }
  }

  const detected: CrossCountryCourse[] = [];
  const claimedObstacles = new Set<string>();

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (tiles[y][x].object?.type !== 'xc_start') continue;

      const startBox: TileCoord = { x, y };
      // Collect XC obstacles chained within 10 tiles of startBox or another obstacle in this course
      const pool: TileCoord[] = [];
      let added = true;
      const anchors: TileCoord[] = [startBox];

      while (added) {
        added = false;
        for (const obs of allObstacles) {
          const k = `${obs.x},${obs.y}`;
          if (claimedObstacles.has(k)) continue;
          const near = anchors.some((a) => Math.hypot(a.x - obs.x, a.y - obs.y) <= 10.5);
          if (near) {
            claimedObstacles.add(k);
            pool.push(obs);
            anchors.push(obs);
            added = true;
          }
        }
      }

      // Separate clear vs blocked XC obstacles (each requires clear takeoff & landing tiles)
      const clearPool: TileCoord[] = [];
      const blockedObs: TileCoord[] = [];
      for (const obs of pool) {
        const obsFacing = (tiles[obs.y][obs.x].object?.facing ?? 0) as Rotation;
        const clearance = getJumpClearanceStatus(world, obs.x, obs.y, obsFacing, 'xc');
        if (clearance.entranceClear && clearance.exitClear) {
          clearPool.push(obs);
        } else {
          blockedObs.push(obs);
        }
      }

      // Order valid obstacles sequentially starting from startBox
      const remaining = [...clearPool];
      const ordered: TileCoord[] = [];
      let cur = startBox;
      while (remaining.length > 0) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const d = Math.hypot(remaining[i].x - cur.x, remaining[i].y - cur.y);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const next = remaining.splice(bestIdx, 1)[0];
        ordered.push(next);
        cur = next;
      }

      const route: TileCoord[] = [startBox, ...ordered, startBox];
      const { scenicScore, elevationGain } = evaluateSceneryAround(world, route);
      const types = new Set(ordered.map((o) => tiles[o.y][o.x].object!.type));
      const hasWaterSplash = types.has('xc_water_splash');

      const avgObsChallenge =
        ordered.length > 0
          ? ordered.reduce(
              (s, o) => s + (XC_CHALLENGE[tiles[o.y][o.x].object!.type] ?? 5),
              0
            ) / ordered.length
          : 1.5;

      let totalDist = 0;
      let steepDrops = 0;
      for (let i = 1; i < route.length; i++) {
        const a = route[i - 1];
        const b = route[i];
        totalDist += Math.hypot(b.x - a.x, b.y - a.y);
        const dh = Math.abs(
          getTileAvgHeight(world.heights, b.x, b.y) -
            getTileAvgHeight(world.heights, a.x, a.y)
        );
        if (dh > 2.2) steepDrops++;
      }

      const challenge = round1(
        ordered.length === 0
          ? 1.5
          : avgObsChallenge + Math.min(1.6, ordered.length * 0.25) + Math.min(1.0, elevationGain * 0.4)
      );
      const scenic = round1(scenicScore + (hasWaterSplash ? 0.8 : 0));
      const stamina = round1(
        2.5 + Math.min(5.5, totalDist * 0.16) + Math.min(2.0, elevationGain * 0.7)
      );
      const safety = round1(
        7.8 -
          steepDrops * 1.1 -
          blockedObs.length * 1.2 -
          Math.max(0, ordered.length - 10) * 0.3 +
          (types.has('xc_log') ? 0.4 : 0)
      );

      const warnings: string[] = [];
      if (blockedObs.length > 0) {
        warnings.push(
          `${blockedObs.length} XC obstacle${blockedObs.length > 1 ? 's' : ''} need clear takeoff & landing tiles (press T to rotate or clear nearby obstacles).`
        );
      }
      if (ordered.length < 3) {
        warnings.push('Place at least 3 Cross-Country obstacles (Logs, Brush, Water Splash, Banks) near the XC Start Box.');
      }
      if (!hasWaterSplash) {
        warnings.push('Tip: Add an XC Water Splash obstacle for a major Challenge & Scenic boost!');
      }
      if (elevationGain < 1) {
        warnings.push('Tip: Route obstacles across hills for higher Stamina & Scenic ratings.');
      }

      const prev = prevXc.find(
        (c) => c.startBox.x === x && c.startBox.y === y
      );
      const id = prev ? prev.id : `xc_${world.nextId++}`;

      detected.push({
        id,
        name: prev ? prev.name : `Emerald Cross-Country #${detected.length + 1}`,
        startBox,
        obstacles: ordered,
        blockedJumpCount: blockedObs.length,
        blockedTiles: blockedObs,
        route,
        elevationGain,
        hasWaterSplash,
        ratings: { challenge, scenic, stamina, safety },
        testRideActive: prev?.testRideActive ?? false,
        warnings,
      });
    }
  }

  world.xcCourses = detected;
  return detected;
}

export function findTrailAtTile(world: WorldState, x: number, y: number): TrailCourse | null {
  for (const t of world.trails ?? []) {
    if (t.tiles.some((c) => c.x === x && c.y === y)) return t;
  }
  return null;
}

export function findXcAtTile(world: WorldState, x: number, y: number): CrossCountryCourse | null {
  for (const c of world.xcCourses ?? []) {
    if (
      (c.startBox.x === x && c.startBox.y === y) ||
      c.obstacles.some((o) => o.x === x && o.y === y)
    ) {
      return c;
    }
  }
  return null;
}

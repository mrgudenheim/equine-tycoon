import type { Rotation, TestRider, TileCoord, WorldState } from '../types';

const JOCKEY_SILKS = ['#d93838', '#2a6fdb', '#2e8f48', '#d9961e', '#8b3fd9'];
const COAT_PALETTE: [string, string][] = [
  ['#854322', '#1c1715'],
  ['#c5c9cc', '#7c8287'],
  ['#d6a44b', '#f7f0d6'],
  ['#2a2829', '#141314'],
];

function dirToFacing(dx: number, dy: number): Rotation {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 1 : 3;
  return dy >= 0 ? 2 : 0;
}

/**
 * Returns the unit vector perpendicular to a jump/XC obstacle's rails in world space.
 * In drawTileObject, jump rails run along object-local `ox`:
 * - facing 0 or 2: rails run East-West (world X), so riders jump North-South (0, ±1).
 * - facing 1 or 3: rails run North-South (world Y), so riders jump East-West (±1, 0).
 */
export function getJumpPerpAxis(facing: Rotation): [number, number] {
  return facing === 1 || facing === 3 ? [1, 0] : [0, 1];
}

/**
 * Expand an ordered sequence of jump/obstacle tiles into orientation-aware equestrian waypoints:
 * Optional smooth line-up approach -> Takeoff point (before rails) -> Landing point (past rails, `isJump: true`).
 * The segment from Takeoff to Landing passes straight across the obstacle center perpendicular to its rails,
 * so the horse takes off before the fence, peaks directly over the rails, and touches down past them.
 */
function buildOrientedJumpWaypoints(
  world: WorldState,
  obstacles: TileCoord[],
  opts: {
    allowedTiles?: Set<string>;
    anchorBeforeFirst?: { x: number; y: number };
    anchorAfterLast?: { x: number; y: number };
    closedLoop?: boolean;
  }
): { x: number; y: number; isJump?: boolean }[] {
  if (obstacles.length === 0) return [];
  const { allowedTiles, anchorBeforeFirst, anchorAfterLast, closedLoop = false } = opts;

  const isTileClear = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) return false;
    if (allowedTiles && !allowedTiles.has(`${tx},${ty}`)) return false;
    return world.tiles[ty][tx].surface !== 'water';
  };

  // First pass: choose the cleanest perpendicular jump direction (+axis vs -axis) for each obstacle
  const dirs: [number, number][] = [];
  let prevPos =
    anchorBeforeFirst ??
    (closedLoop && obstacles.length > 1
      ? {
          x: obstacles[obstacles.length - 1].x + 0.5,
          y: obstacles[obstacles.length - 1].y + 0.5,
        }
      : { x: obstacles[0].x + 0.5, y: obstacles[0].y + 0.5 });

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const cx = obs.x + 0.5;
    const cy = obs.y + 0.5;
    const facing: Rotation = world.tiles[obs.y]?.[obs.x]?.object?.facing ?? 0;
    const [ax, ay] = getJumpPerpAxis(facing);
    const nextObs =
      i + 1 < obstacles.length
        ? { x: obstacles[i + 1].x + 0.5, y: obstacles[i + 1].y + 0.5 }
        : anchorAfterLast ?? (closedLoop ? { x: obstacles[0].x + 0.5, y: obstacles[0].y + 0.5 } : null);

    const inDx = cx - prevPos.x;
    const inDy = cy - prevPos.y;
    const inLen = Math.hypot(inDx, inDy);
    const inUx = inLen > 0.01 ? inDx / inLen : 0;
    const inUy = inLen > 0.01 ? inDy / inLen : 0;

    const outDx = nextObs ? nextObs.x - cx : 0;
    const outDy = nextObs ? nextObs.y - cy : 0;
    const outLen = Math.hypot(outDx, outDy);
    const outUx = outLen > 0.01 ? outDx / outLen : 0;
    const outUy = outLen > 0.01 ? outDy / outLen : 0;

    const scoreDir = (dx: number, dy: number): number => {
      let score = 0;
      const takeClear = isTileClear(obs.x - dx, obs.y - dy);
      const landClear = isTileClear(obs.x + dx, obs.y + dy);
      score += takeClear ? 3.5 : -5.0;
      score += landClear ? 3.5 : -5.0;
      // Prefer not taking off/landing directly on top of another obstacle tile
      if (takeClear && world.tiles[obs.y - dy]?.[obs.x - dx]?.object) score -= 1.2;
      if (landClear && world.tiles[obs.y + dy]?.[obs.x + dx]?.object) score -= 1.2;
      // Align with natural incoming & outgoing course flow
      score += (inUx * dx + inUy * dy) * 2.1;
      score += (outUx * dx + outUy * dy) * 1.6;
      return score;
    };

    const sPos = scoreDir(ax, ay);
    const sNeg = scoreDir(-ax, -ay);
    const chosen: [number, number] = sPos >= sNeg ? [ax, ay] : [-ax, -ay];
    dirs.push(chosen);
    prevPos = { x: cx + chosen[0] * 0.72, y: cy + chosen[1] * 0.72 };
  }

  // Second pass: emit Approach (when turning into the jump) -> Takeoff -> Landing (`isJump: true`)
  const waypoints: { x: number; y: number; isJump?: boolean }[] = [];
  let cursor =
    anchorBeforeFirst ??
    (closedLoop && obstacles.length > 0
      ? {
          x: obstacles[obstacles.length - 1].x + 0.5 + dirs[obstacles.length - 1][0] * 0.72,
          y: obstacles[obstacles.length - 1].y + 0.5 + dirs[obstacles.length - 1][1] * 0.72,
        }
      : null);

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const cx = obs.x + 0.5;
    const cy = obs.y + 0.5;
    const [nx, ny] = dirs[i];

    const takeClear = isTileClear(obs.x - nx, obs.y - ny);
    const landClear = isTileClear(obs.x + nx, obs.y + ny);
    const takeDist = takeClear ? 0.74 : 0.42;
    const landDist = landClear ? 0.74 : 0.42;

    const takeX = cx - nx * takeDist;
    const takeY = cy - ny * takeDist;
    const landX = cx + nx * landDist;
    const landY = cy + ny * landDist;

    // Add a smooth straightening approach waypoint before takeoff when coming from an angled turn
    if (cursor && takeClear) {
      const toTakeDx = takeX - cursor.x;
      const toTakeDy = takeY - cursor.y;
      const toTakeLen = Math.hypot(toTakeDx, toTakeDy);
      if (toTakeLen > 0.65) {
        const align = (toTakeDx * nx + toTakeDy * ny) / toTakeLen;
        if (align < 0.88) {
          const approachDist = isTileClear(obs.x - nx * 2, obs.y - ny * 2) ? 1.32 : 1.12;
          const appX = cx - nx * approachDist;
          const appY = cy - ny * approachDist;
          const appTx = Math.floor(appX);
          const appTy = Math.floor(appY);
          if (isTileClear(appTx, appTy) && Math.hypot(appX - cursor.x, appY - cursor.y) > 0.35) {
            waypoints.push({ x: appX, y: appY });
          }
        }
      }
    }

    waypoints.push({ x: takeX, y: takeY });
    waypoints.push({ x: landX, y: landY, isJump: true });
    cursor = { x: landX, y: landY };
  }

  // If an arena has only 1 jump, route a clean return circle around the jump wing back to takeoff
  if (closedLoop && obstacles.length === 1) {
    const obs = obstacles[0];
    const [nx, ny] = dirs[0];
    const sideA = { x: obs.x + 0.5 + ny * 1.45, y: obs.y + 0.5 - nx * 1.45 };
    const sideB = { x: obs.x + 0.5 - ny * 1.45, y: obs.y + 0.5 + nx * 1.45 };
    if (isTileClear(Math.floor(sideA.x), Math.floor(sideA.y))) {
      waypoints.push(sideA);
    } else if (isTileClear(Math.floor(sideB.x), Math.floor(sideB.y))) {
      waypoints.push(sideB);
    }
  }

  return waypoints;
}

export function buildWaypointsForCourse(
  world: WorldState,
  kind: TestRider['courseKind'],
  courseId: string
): { x: number; y: number; isJump?: boolean }[] {
  if (kind === 'arena') {
    const arena = world.arenas?.find((a) => a.id === courseId);
    if (!arena || arena.tiles.length === 0) return [];
    if (arena.kind === 'jumping' && arena.jumpSequence.length > 0) {
      const allowedTiles = new Set(arena.tiles.map((c) => `${c.x},${c.y}`));
      return buildOrientedJumpWaypoints(world, arena.jumpSequence, {
        allowedTiles,
        closedLoop: true,
      });
    }
    // Dressage perimeter schooling pattern
    let minX = world.size;
    let maxX = 0;
    let minY = world.size;
    let maxY = 0;
    for (const c of arena.tiles) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y);
    }
    const cx = (minX + maxX) * 0.5 + 0.5;
    const cy = (minY + maxY) * 0.5 + 0.5;
    return [
      { x: minX + 0.6, y: minY + 0.6 },
      { x: maxX + 0.4, y: minY + 0.6 },
      { x: cx, y: cy },
      { x: maxX + 0.4, y: maxY + 0.4 },
      { x: minX + 0.6, y: maxY + 0.4 },
    ];
  }
  if (kind === 'trail') {
    const trail = world.trails?.find((t) => t.id === courseId);
    if (!trail || trail.route.length < 2) return [];
    return trail.route.map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 }));
  }
  if (kind === 'xc') {
    const xc = world.xcCourses?.find((c) => c.id === courseId);
    if (!xc || xc.route.length < 2) return [];
    const startPt = { x: xc.startBox.x + 0.5, y: xc.startBox.y + 0.5 };
    const jumpWps = buildOrientedJumpWaypoints(world, xc.obstacles, {
      anchorBeforeFirst: startPt,
      anchorAfterLast: startPt,
      closedLoop: false,
    });
    return [startPt, ...jumpWps, startPt];
  }
  if (kind === 'track') {
    const track = world.raceTracks?.find((t) => t.id === courseId);
    if (!track || !track.isClosedCircuit || track.pieces.length < 4) return [];
    const pts: { x: number; y: number }[] = [];
    for (const p of track.pieces) {
      for (const c of p.tiles) {
        pts.push({ x: c.x + 0.5, y: c.y + 0.5 });
      }
    }
    return pts;
  }
  return [];
}

/**
 * Sync live Test Riders to all active arenas, trails, XC courses, and race tracks,
 * advance them along their course waypoints, and gradually wear arena/track footing!
 */
export function stepTestRiders(world: WorldState, stepFactor: number): void {
  if (!world.testRiders) world.testRiders = [];

  const desired: { kind: TestRider['courseKind']; id: string }[] = [];
  for (const a of world.arenas ?? []) {
    if (a.testRideActive) desired.push({ kind: 'arena', id: a.id });
  }
  for (const t of world.trails ?? []) {
    if (t.testRideActive && t.route.length >= 2) desired.push({ kind: 'trail', id: t.id });
  }
  for (const xc of world.xcCourses ?? []) {
    if (xc.testRideActive && xc.obstacles.length >= 1) desired.push({ kind: 'xc', id: xc.id });
  }
  for (const tr of world.raceTracks ?? []) {
    if (tr.testRideActive && tr.isClosedCircuit) desired.push({ kind: 'track', id: tr.id });
  }

  // Remove stale riders
  world.testRiders = world.testRiders.filter((r) =>
    desired.some((d) => d.kind === r.courseKind && d.id === r.courseId)
  );

  // Spawn missing riders (race tracks get 2 competing jockeys!)
  for (const d of desired) {
    const targetCount = d.kind === 'track' ? 2 : 1;
    const existing = world.testRiders.filter(
      (r) => r.courseKind === d.kind && r.courseId === d.id
    );
    if (existing.length < targetCount) {
      const wps = buildWaypointsForCourse(world, d.kind, d.id);
      if (wps.length < 2) continue;
      for (let i = existing.length; i < targetCount; i++) {
        const startIdx = i === 0 ? 0 : Math.min(1, wps.length - 1);
        const [coatHex, maneHex] = COAT_PALETTE[(world.nextId + i) % COAT_PALETTE.length];
        world.testRiders.push({
          id: `rider_${world.nextId++}`,
          courseKind: d.kind,
          courseId: d.id,
          waypoints: wps,
          waypointIndex: (startIdx + 1) % wps.length,
          x: wps[startIdx].x,
          y: wps[startIdx].y,
          facing: 1,
          animPhase: i * 1.5,
          jumpArc: 0,
          coatHex,
          maneHex,
          jerseyHex: JOCKEY_SILKS[(world.nextId + i) % JOCKEY_SILKS.length],
        });
      }
    }
  }

  // Advance riders along waypoints
  for (const r of world.testRiders) {
    const wps = buildWaypointsForCourse(world, r.courseKind, r.courseId);
    if (wps.length < 2) continue;
    r.waypoints = wps;
    if (r.waypointIndex >= wps.length) r.waypointIndex = 0;

    const target = wps[r.waypointIndex];
    const prevWp = wps[(r.waypointIndex - 1 + wps.length) % wps.length];
    const dx = target.x - r.x;
    const dy = target.y - r.y;
    const dist = Math.hypot(dx, dy);

    const baseSpeed =
      r.courseKind === 'track'
        ? 0.24
        : r.courseKind === 'xc'
          ? 0.16
          : r.courseKind === 'arena'
            ? 0.12
            : 0.085;
    // Slight athletic surge while leaping cleanly over an obstacle
    const step = baseSpeed * (target.isJump ? 1.18 : 1.0) * stepFactor;

    if (dist <= step) {
      r.x = target.x;
      r.y = target.y;
      r.jumpArc = 0;
      r.waypointIndex = (r.waypointIndex + 1) % wps.length;
    } else {
      r.x += (dx / dist) * step;
      r.y += (dy / dist) * step;
      r.facing = dirToFacing(dx, dy);

      // Compute exact spatial jump arc (0 = takeoff before rails -> 0.5 = apex right over rails -> 1 = landing!)
      if (target.isJump) {
        const segDx = target.x - prevWp.x;
        const segDy = target.y - prevWp.y;
        const segLen = Math.hypot(segDx, segDy);
        const remDist = Math.hypot(target.x - r.x, target.y - r.y);
        if (segLen > 0.2 && remDist < segLen) {
          r.jumpArc = Math.max(0, Math.min(1, 1 - remDist / segLen));
          r.facing = dirToFacing(segDx, segDy);
        } else {
          r.jumpArc = 0;
        }
      } else {
        r.jumpArc = 0;
      }
    }

    const isCanterCourse =
      r.courseKind === 'xc' || (r.courseKind === 'arena' && r.waypoints.some((w) => w.isJump));
    r.animPhase += (r.courseKind === 'track' ? 0.65 : isCanterCourse ? 0.5 : 0.38) * stepFactor;

    // Wear footing on arena & track tiles as riders train/gallop -> triggers Groundskeeper dragging!
    const tx = Math.max(0, Math.min(world.size - 1, Math.floor(r.x)));
    const ty = Math.max(0, Math.min(world.size - 1, Math.floor(r.y)));
    const tile = world.tiles[ty]?.[tx];
    if (
      tile &&
      (tile.surface === 'sand' ||
        tile.surface === 'fiber_sand' ||
        tile.surface === 'track_dirt' ||
        tile.surface === 'track_turf')
    ) {
      const wearRate = tile.surface === 'fiber_sand' ? 0.12 : 0.26;
      tile.footingQuality = Math.max(15, (tile.footingQuality ?? 100) - wearRate * stepFactor);
    }
  }
}

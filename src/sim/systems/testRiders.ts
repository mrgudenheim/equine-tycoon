import type { Rotation, TestRider, WorldState } from '../types';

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

function buildWaypointsForCourse(
  world: WorldState,
  kind: TestRider['courseKind'],
  courseId: string
): { x: number; y: number; isJump?: boolean }[] {
  if (kind === 'arena') {
    const arena = world.arenas?.find((a) => a.id === courseId);
    if (!arena || arena.tiles.length === 0) return [];
    if (arena.kind === 'jumping' && arena.jumpSequence.length > 0) {
      return arena.jumpSequence.map((c) => ({ x: c.x + 0.5, y: c.y + 0.5, isJump: true }));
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
    return xc.route.map((c, idx) => ({
      x: c.x + 0.5,
      y: c.y + 0.5,
      isJump: idx > 0 && idx < xc.route.length - 1,
    }));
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
    const step = baseSpeed * stepFactor;

    if (dist <= step) {
      r.x = target.x;
      r.y = target.y;
      if (target.isJump) {
        r.jumpArc = 1.0;
      }
      r.waypointIndex = (r.waypointIndex + 1) % wps.length;
    } else {
      r.x += (dx / dist) * step;
      r.y += (dy / dist) * step;
      r.facing = dirToFacing(dx, dy);
    }

    r.animPhase += (r.courseKind === 'track' ? 0.65 : 0.38) * stepFactor;
    if (r.jumpArc > 0) {
      r.jumpArc = Math.max(0, r.jumpArc - 0.14 * stepFactor);
    }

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

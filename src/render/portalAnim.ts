import type { EdgeCoord, EdgeType, TileCoord, WorldState } from '../sim/types';
import { isInBounds } from '../sim/world/tileGrid';

export interface PortalAnimEntry {
  /** Linear animation progress in [0, 1] (0 = closed, 1 = fully open). */
  progress: number;
  /** Brief hold timer in seconds after the last entity clears the threshold. */
  holdSec: number;
}

export interface PortalAnimStore {
  portals: Map<number, PortalAnimEntry>;
  lastTimeSec: number | null;
}

const worldPortalStores = new WeakMap<WorldState, PortalAnimStore>();
const scratchTriggered = new Set<number>();

export function isPortalEdgeType(type: EdgeType): boolean {
  return type === 'barn_door' || type === 'pasture_gate' || type === 'arena_gate';
}

export function portalEdgeKey(
  orientation: 'h' | 'v',
  x: number,
  y: number,
  size: number
): number {
  const stride = size + 1;
  const base = orientation === 'h' ? 0 : stride * stride;
  return base + y * stride + x;
}

/**
 * Smooth cubic ease-in-out curve for door/gate swing motion (soft takeoff + soft latch settle).
 */
export function easePortalOpen(progress: number): number {
  const t = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  return t * t * (3 - 2 * t);
}

function edgeBetweenAdjacentTiles(
  ax: number,
  ay: number,
  bx: number,
  by: number
): { orientation: 'h' | 'v'; x: number; y: number } | null {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 1 && dy === 0) return { orientation: 'v', x: ax + 1, y: ay };
  if (dx === -1 && dy === 0) return { orientation: 'v', x: ax, y: ay };
  if (dx === 0 && dy === 1) return { orientation: 'h', x: ax, y: ay + 1 };
  if (dx === 0 && dy === -1) return { orientation: 'h', x: ax, y: ay };
  return null;
}

function triggerNearbyPortalsForEntity(
  world: WorldState,
  ex: number,
  ey: number,
  isMoving: boolean,
  path: TileCoord[] | undefined,
  outTriggered: Set<number>
): void {
  const { size, hEdges, vEdges } = world;
  const tx = Math.floor(ex);
  const ty = Math.floor(ey);

  // 1. Path lookahead: smoothly open doors/gates just BEFORE the entity arrives
  if (path && path.length > 0) {
    let prevX = tx;
    let prevY = ty;
    const lookaheadSteps = Math.min(2, path.length);
    for (let i = 0; i < lookaheadSteps; i++) {
      const next = path[i];
      const stepEdge = edgeBetweenAdjacentTiles(prevX, prevY, next.x, next.y);
      if (stepEdge) {
        const edgeType =
          stepEdge.orientation === 'h'
            ? hEdges[stepEdge.y]?.[stepEdge.x]
            : vEdges[stepEdge.y]?.[stepEdge.x];
        if (edgeType && isPortalEdgeType(edgeType)) {
          const cx = stepEdge.orientation === 'h' ? stepEdge.x + 0.5 : stepEdge.x;
          const cy = stepEdge.orientation === 'h' ? stepEdge.y : stepEdge.y + 0.5;
          const maxLookDist = i === 0 ? 1.35 : 1.15;
          if (Math.hypot(ex - cx, ey - cy) <= maxLookDist) {
            outTriggered.add(portalEdgeKey(stepEdge.orientation, stepEdge.x, stepEdge.y, size));
          }
        }
      }
      prevX = next.x;
      prevY = next.y;
    }
  }

  // 2. Proximity / straddling check: keep doors/gates held open while bodies (incl. led horses) pass through
  //    Idle/grazing horses centered on an adjacent tile sit at perpDist = 0.50 (> 0.44), so they won't prop gates open.
  const perpThreshold = isMoving ? 0.72 : 0.44;
  const alongThreshold = isMoving ? 0.56 : 0.5;

  // Check nearby horizontal edges
  const hxMin = Math.max(0, tx - 1);
  const hxMax = Math.min(size - 1, tx + 1);
  const hyMin = Math.max(0, ty);
  const hyMax = Math.min(size, ty + 1);
  for (let y = hyMin; y <= hyMax; y++) {
    const row = hEdges[y];
    if (!row) continue;
    for (let x = hxMin; x <= hxMax; x++) {
      const et = row[x];
      if (!isPortalEdgeType(et)) continue;
      const perpDist = Math.abs(ey - y);
      const alongDist = Math.abs(ex - (x + 0.5));
      if (perpDist < perpThreshold && alongDist < alongThreshold) {
        outTriggered.add(portalEdgeKey('h', x, y, size));
      }
    }
  }

  // Check nearby vertical edges
  const vxMin = Math.max(0, tx);
  const vxMax = Math.min(size, tx + 1);
  const vyMin = Math.max(0, ty - 1);
  const vyMax = Math.min(size - 1, ty + 1);
  for (let y = vyMin; y <= vyMax; y++) {
    const row = vEdges[y];
    if (!row) continue;
    for (let x = vxMin; x <= vxMax; x++) {
      const et = row[x];
      if (!isPortalEdgeType(et)) continue;
      const perpDist = Math.abs(ex - x);
      const alongDist = Math.abs(ey - (y + 0.5));
      if (perpDist < perpThreshold && alongDist < alongThreshold) {
        outTriggered.add(portalEdgeKey('v', x, y, size));
      }
    }
  }
}

/**
 * Collect numeric edge keys for all barn doors and pasture/arena gates currently triggered
 * by approaching or passing staff, horses, guests, or test riders.
 */
export function collectTriggeredPortals(
  world: WorldState,
  outTriggered: Set<number> = new Set<number>()
): Set<number> {
  outTriggered.clear();

  for (const s of world.staff) {
    triggerNearbyPortalsForEntity(world, s.x, s.y, s.path.length > 0, s.path, outTriggered);
  }
  for (const h of world.horses) {
    const isMoving =
      Boolean(h.leadByStaffId) ||
      h.gait === 'walk' ||
      h.gait === 'trot' ||
      h.gait === 'canter' ||
      (h.transitPath?.length ?? 0) > 0;
    triggerNearbyPortalsForEntity(world, h.x, h.y, isMoving, h.transitPath, outTriggered);
  }
  for (const g of world.guests ?? []) {
    triggerNearbyPortalsForEntity(world, g.x, g.y, g.path.length > 0, g.path, outTriggered);
  }
  for (const r of world.testRiders ?? []) {
    triggerNearbyPortalsForEntity(world, r.x, r.y, true, undefined, outTriggered);
  }

  return outTriggered;
}

/**
 * Advance portal open/close animation progress smoothly by `dtSec`.
 * Scales cleanly with `simSpeed` and freezes when paused (`simSpeed === 0`).
 */
export function stepPortalAnimations(
  store: PortalAnimStore,
  triggered: Set<number>,
  dtSec: number,
  simSpeed: number
): void {
  if (simSpeed <= 0 || dtSec <= 0) return;

  const clampedDt = Math.min(0.1, dtSec);
  const speedScale = Math.max(1, Math.min(4, simSpeed));
  const openRate = 2.8 * speedScale;
  const closeRate = 1.9 * speedScale;
  const holdDuration = 0.35 / Math.sqrt(speedScale);

  for (const key of triggered) {
    let entry = store.portals.get(key);
    if (!entry) {
      entry = { progress: 0, holdSec: holdDuration };
      store.portals.set(key, entry);
    } else {
      entry.holdSec = holdDuration;
    }
    entry.progress = Math.min(1, entry.progress + openRate * clampedDt);
  }

  for (const [key, entry] of store.portals) {
    if (triggered.has(key)) continue;
    if (entry.holdSec > 0) {
      entry.holdSec = Math.max(0, entry.holdSec - clampedDt);
    } else {
      entry.progress = Math.max(0, entry.progress - closeRate * clampedDt);
      if (entry.progress <= 0) {
        store.portals.delete(key);
      }
    }
  }
}

export function getOrCreatePortalStore(world: WorldState): PortalAnimStore {
  let store = worldPortalStores.get(world);
  if (!store) {
    store = { portals: new Map(), lastTimeSec: null };
    worldPortalStores.set(world, store);
  }
  return store;
}

/**
 * Update all portal open/close animations for `world` at render frame `timeSec`.
 */
export function updateWorldPortalAnimations(world: WorldState, timeSec: number): PortalAnimStore {
  const store = getOrCreatePortalStore(world);
  const dtSec = store.lastTimeSec === null ? 0 : Math.max(0, timeSec - store.lastTimeSec);
  store.lastTimeSec = timeSec;

  if (world.clock.speed > 0 && dtSec > 0) {
    collectTriggeredPortals(world, scratchTriggered);
    stepPortalAnimations(store, scratchTriggered, dtSec, world.clock.speed);
  }
  return store;
}

/**
 * Return the eased open amount in [0, 1] for a canonical edge.
 */
export function getPortalOpenAmount(
  store: PortalAnimStore | undefined,
  edge: EdgeCoord,
  size: number
): number {
  if (!store || store.portals.size === 0) return 0;
  const entry = store.portals.get(portalEdgeKey(edge.orientation, edge.x, edge.y, size));
  return entry ? easePortalOpen(entry.progress) : 0;
}

function isWalkwayOrBarnSurface(surface: string | undefined): boolean {
  return (
    surface === 'path_gravel' ||
    surface === 'path_cobble' ||
    surface === 'bridle_trail' ||
    surface === 'wood_bridge' ||
    surface === 'barn_floor'
  );
}

/**
 * Determine canonical swing direction (+1 toward +y/+x side, -1 toward -y/-x side)
 * so doors and gates swing naturally in world space (invariant across Q/E camera rotation):
 * - Barn doors swing OUTWARD away from `barn_floor`
 * - Arena gates swing INWARD into `sand`/`fiber_sand`
 * - Pasture gates swing INWARD into the enclosed pasture (or away from walkways)
 */
export function computePortalSwingSign(
  world: WorldState,
  edge: EdgeCoord,
  edgeType: EdgeType,
  pastureTileKeys?: Set<number>
): 1 | -1 {
  const { size, tiles } = world;
  const ax = edge.orientation === 'h' ? edge.x : edge.x - 1;
  const ay = edge.orientation === 'h' ? edge.y - 1 : edge.y;
  const bx = edge.x;
  const by = edge.y;

  const aValid = isInBounds(ax, ay, size);
  const bValid = isInBounds(bx, by, size);
  const surfA = aValid ? tiles[ay][ax].surface : undefined;
  const surfB = bValid ? tiles[by][bx].surface : undefined;

  if (edgeType === 'barn_door') {
    const aIsBarn = surfA === 'barn_floor';
    const bIsBarn = surfB === 'barn_floor';
    if (aIsBarn && !bIsBarn) return 1;
    if (bIsBarn && !aIsBarn) return -1;
    return 1;
  }

  if (edgeType === 'arena_gate') {
    const aIsArena = surfA === 'sand' || surfA === 'fiber_sand';
    const bIsArena = surfB === 'sand' || surfB === 'fiber_sand';
    if (aIsArena && !bIsArena) return -1;
    if (bIsArena && !aIsArena) return 1;
    return 1;
  }

  if (edgeType === 'pasture_gate') {
    if (pastureTileKeys) {
      const aInPasture = aValid && pastureTileKeys.has(ay * size + ax);
      const bInPasture = bValid && pastureTileKeys.has(by * size + bx);
      if (aInPasture && !bInPasture) return -1;
      if (bInPasture && !aInPasture) return 1;
    }
    const aWalk = isWalkwayOrBarnSurface(surfA);
    const bWalk = isWalkwayOrBarnSurface(surfB);
    if (aWalk && !bWalk) return 1;
    if (bWalk && !aWalk) return -1;
    return 1;
  }

  return 1;
}

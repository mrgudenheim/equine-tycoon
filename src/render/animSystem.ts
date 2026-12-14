import type { Rotation, WeatherType, WorldState } from '../sim/types';
import { getStallAisleOffset } from '../sim/world/barnBuilder';
import { easePortalOpen } from './portalAnim';

export interface SmoothEntityAnim {
  /** Smoothed 60 FPS world tile coordinates */
  renderX: number;
  renderY: number;
  /** Last observed 10 Hz simulation coordinates */
  lastSimX: number;
  lastSimY: number;
  /** Continuous 60 FPS animation phase (advances smoothly between 10 Hz sim ticks) */
  renderPhase: number;
  /** Last observed sim animPhase */
  lastSimPhase: number;
  /** Estimated phase rate (radians/sec) derived from recent sim ticks */
  phaseRate: number;
  /** Smooth 0..1 posture blends */
  grazeBlend: number;
  workBlend: number;
  /** Previous jumpArc for detecting takeoff/landing micro-FX events */
  prevJumpArc: number;
  /** 4-Direction Head-Lead Pivot Turn Transition state */
  lastFacing: Rotation;
  prevFacing: Rotation;
  /** 0 -> 1 over ~140ms when changing direction (1 = settled) */
  turnProgress: number;
  /** -1 = turning left (CCW), +1 = turning right (CW), 0 = settled */
  turnDir: number;
  /** Last frame stamp for stale-entry pruning */
  seenFrame: number;
}

export interface HorseTurnPivotPose {
  /** Which 4-way facing to draw at this moment in the pivot (flips smoothly at progress 0.45) */
  activeFacing: Rotation;
  /** +1 facing right, -1 facing left */
  flipX: 1 | -1;
  /** True when showing rear 3/4 view (NE or NW) */
  facingAway: boolean;
  /** Head & neck lead-in offset along turn curve (in sprite px, ~[-1.8..+1.8]) */
  headTurnLead: number;
  /** Subtle body bank into turn curve (radians, max ~0.07 rad) */
  bankAngle: number;
  /** Subtle pivot step compression (0.93..1.0, preserves clean 3/4 silhouette without foreshortening) */
  pivotScaleX: number;
}

/**
 * Compute a smooth 4-Direction Head-Lead Pivot Turn pose:
 * - Preserves crisp 3/4 isometric horse silhouettes (no muddy head-on foreshortening)
 * - 0..0.45: head & neck turn into the new direction + subtle curve bank + quick pivot step
 * - 0.45: clean facing flip to nextFacing
 * - 0.45..1.0: settle follow-through back to neutral 3/4 stance
 */
export function computeHorseTurnPivot(
  prevFacing: Rotation,
  nextFacing: Rotation,
  turnProgress: number,
  cameraRotation: Rotation
): HorseTurnPivotPose {
  const t = Math.max(0, Math.min(1, turnProgress));
  const flipPoint = 0.45;
  const activeFacing: Rotation = t < flipPoint ? prevFacing : nextFacing;
  const viewFacing = (((activeFacing - cameraRotation) % 4) + 4) % 4;
  const flipX: 1 | -1 = viewFacing === 0 || viewFacing === 1 ? 1 : -1;
  const facingAway = viewFacing === 0 || viewFacing === 3;

  if (prevFacing === nextFacing || t >= 0.999) {
    return {
      activeFacing: nextFacing,
      flipX,
      facingAway,
      headTurnLead: 0,
      bankAngle: 0,
      pivotScaleX: 1,
    };
  }

  // Smooth bell envelope peaking at the pivot midpoint (0 -> 1 -> 0)
  const bell = Math.sin(t * Math.PI);
  // Head leads before the flip (+), settles softly after (-)
  const headLeadRaw = t < flipPoint ? Math.sin((t / flipPoint) * Math.PI * 0.5) : Math.cos(((t - flipPoint) / (1 - flipPoint)) * Math.PI * 0.5) * 0.45;
  const signedDir = (((nextFacing - prevFacing + 4) % 4) === 1 ? 1 : -1);
  return {
    activeFacing,
    flipX,
    facingAway,
    headTurnLead: headLeadRaw * 1.65 * signedDir,
    bankAngle: bell * 0.055 * signedDir,
    pivotScaleX: 1 - bell * 0.065,
  };
}

export interface StallDoorAnimEntry {
  progress: number;
  holdSec: number;
}

export interface RenderAnimStore {
  entities: Map<string, SmoothEntityAnim>;
  stallDoors: Map<number, StallDoorAnimEntry>;
  lastTimeSec: number | null;
  /** Accumulated active simulation-scaled render time (freezes cleanly when paused!) */
  simTimeSec: number;
  frameSeq: number;
}

const worldAnimStores = new WeakMap<WorldState, RenderAnimStore>();
const scratchTriggeredStalls = new Set<number>();

export function getOrCreateAnimStore(world: WorldState): RenderAnimStore {
  let store = worldAnimStores.get(world);
  if (!store) {
    store = {
      entities: new Map(),
      stallDoors: new Map(),
      lastTimeSec: null,
      simTimeSec: 0,
      frameSeq: 0,
    };
    worldAnimStores.set(world, store);
  }
  return store;
}

function updateEntitySmooth(
  store: RenderAnimStore,
  id: string,
  simX: number,
  simY: number,
  simPhase: number,
  isGrazing: boolean,
  isWorking: boolean,
  jumpArc: number,
  dtSec: number,
  simSpeed: number,
  facing: Rotation = 1
): SmoothEntityAnim {
  let entry = store.entities.get(id);
  if (!entry) {
    entry = {
      renderX: simX,
      renderY: simY,
      lastSimX: simX,
      lastSimY: simY,
      renderPhase: simPhase,
      lastSimPhase: simPhase,
      phaseRate: 0,
      grazeBlend: isGrazing ? 1 : 0,
      workBlend: isWorking ? 1 : 0,
      prevJumpArc: jumpArc,
      lastFacing: facing,
      prevFacing: facing,
      turnProgress: 1,
      turnDir: 0,
      seenFrame: store.frameSeq,
    };
    store.entities.set(id, entry);
    return entry;
  }

  entry.seenFrame = store.frameSeq;

  // Detect large teleport/reset (> 2.2 tiles) and snap cleanly instead of sliding across the map
  const snapDist = Math.hypot(simX - entry.renderX, simY - entry.renderY);
  if (snapDist > 2.2) {
    entry.renderX = simX;
    entry.renderY = simY;
    entry.lastSimX = simX;
    entry.lastSimY = simY;
    entry.renderPhase = simPhase;
    entry.lastSimPhase = simPhase;
    entry.phaseRate = 0;
    entry.grazeBlend = isGrazing ? 1 : 0;
    entry.workBlend = isWorking ? 1 : 0;
    entry.prevJumpArc = jumpArc;
    entry.lastFacing = facing;
    entry.prevFacing = facing;
    entry.turnProgress = 1;
    entry.turnDir = 0;
    return entry;
  }

  if (simSpeed <= 0 || dtSec <= 0) {
    // Freeze smoothly in place while simulation is paused
    return entry;
  }

  const speedScale = Math.max(1, Math.min(8, simSpeed));

  // Track 4-direction head-lead pivot turn transition (~140ms at 1x)
  if (facing !== entry.lastFacing) {
    const diff = (facing - entry.lastFacing + 4) % 4;
    entry.prevFacing = entry.lastFacing;
    entry.lastFacing = facing;
    entry.turnDir = diff === 1 ? 1 : diff === 3 ? -1 : 1;
    entry.turnProgress = 0;
  } else if (entry.turnProgress < 1) {
    entry.turnProgress = Math.min(1, entry.turnProgress + dtSec * 7.2 * Math.min(2.4, speedScale));
    if (entry.turnProgress >= 1) {
      entry.prevFacing = entry.lastFacing;
      entry.turnDir = 0;
    }
  }
  // Critically-damped exponential smoothing: glides smoothly across 100ms sim ticks without lagging
  const posRate = 16 * Math.min(4, speedScale);
  const posAlpha = 1 - Math.exp(-posRate * dtSec);
  entry.renderX += (simX - entry.renderX) * posAlpha;
  entry.renderY += (simY - entry.renderY) * posAlpha;

  // Snap microscopic residual (< 0.002 tiles) once arrived
  if (Math.abs(simX - entry.renderX) < 0.002) entry.renderX = simX;
  if (Math.abs(simY - entry.renderY) < 0.002) entry.renderY = simY;

  // Continuous 60 FPS phase smoothing
  const simPhaseDelta = simPhase - entry.lastSimPhase;
  if (simPhaseDelta > 0.0001 && simPhaseDelta < 6) {
    // 10 Hz base simulation ticks -> approximate radians/sec
    entry.phaseRate = Math.min(28, simPhaseDelta * 10);
    entry.lastSimPhase = simPhase;
  } else if (simPhaseDelta < -0.5) {
    // Phase wrapped or reset
    entry.renderPhase = simPhase;
    entry.lastSimPhase = simPhase;
    entry.phaseRate = 0;
  } else {
    entry.phaseRate *= Math.exp(-6 * dtSec);
  }

  // Advance renderPhase smoothly and gently pull toward authoritative simPhase so it never drifts
  entry.renderPhase += entry.phaseRate * dtSec;
  const phaseErr = simPhase - entry.renderPhase;
  if (Math.abs(phaseErr) > 3.5) {
    entry.renderPhase = simPhase;
  } else {
    entry.renderPhase += phaseErr * (1 - Math.exp(-12 * dtSec));
  }

  // Smooth posture cross-fades (0.28s transition at 1x)
  const blendAlpha = 1 - Math.exp(-7.5 * Math.min(3, speedScale) * dtSec);
  const grazeTarget = isGrazing ? 1 : 0;
  const workTarget = isWorking ? 1 : 0;
  entry.grazeBlend += (grazeTarget - entry.grazeBlend) * blendAlpha;
  entry.workBlend += (workTarget - entry.workBlend) * blendAlpha;

  entry.lastSimX = simX;
  entry.lastSimY = simY;
  return entry;
}

/**
 * Collect tile keys (`ty * size + tx`) of barn stalls whose Dutch V-yoke half-door should swing open
 * because a horse or staff member is entering, exiting, or working at the stall threshold.
 */
export function collectTriggeredStallDoors(
  world: WorldState,
  outSet: Set<number> = new Set<number>()
): Set<number> {
  outSet.clear();
  const { size, tiles } = world;

  const checkEntity = (
    ex: number,
    ey: number,
    isMoving: boolean,
    nextTile: { x: number; y: number } | undefined
  ) => {
    const tx = Math.floor(ex);
    const ty = Math.floor(ey);

    // Check current tile and its 4 orthogonal neighbors for a stall being entered or exited
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > 1) continue;
        const sx = tx + dx;
        const sy = ty + dy;
        if (sx < 0 || sy < 0 || sx >= size || sy >= size) continue;
        const obj = tiles[sy][sx].object;
        if (obj?.type !== 'stall') continue;

        const [adx, ady] = getStallAisleOffset(obj.facing ?? 0);
        // Exact world center of the stall's Dutch V-yoke threshold edge
        const doorX = sx + 0.5 + adx * 0.46;
        const doorY = sy + 0.5 + ady * 0.46;
        const distToDoor = Math.hypot(ex - doorX, ey - doorY);

        // 1. Entity physically straddling the Dutch door threshold -> always open!
        if (distToDoor < 0.42) {
          outSet.add(sy * size + sx);
          continue;
        }
        // 2. Actively moving horse/staff heading into or out of this stall -> open ahead of arrival!
        if (isMoving && distToDoor < 0.82) {
          const headingIntoStall = nextTile && nextTile.x === sx && nextTile.y === sy;
          const exitingFromStall =
            tx === sx && ty === sy && nextTile && nextTile.x === sx + adx && nextTile.y === sy + ady;
          const ledCrossing = tx === sx && ty === sy;
          if (headingIntoStall || exitingFromStall || ledCrossing) {
            outSet.add(sy * size + sx);
          }
        }
      }
    }
  };

  for (const s of world.staff) {
    checkEntity(s.x, s.y, s.path.length > 0, s.path[0]);
  }
  for (const h of world.horses) {
    const isMoving =
      Boolean(h.leadByStaffId) ||
      h.gait === 'walk' ||
      h.gait === 'trot' ||
      h.gait === 'canter' ||
      (h.transitPath?.length ?? 0) > 0;
    checkEntity(h.x, h.y, isMoving, h.transitPath?.[0]);
  }

  return outSet;
}

/**
 * Advance all 60 FPS entity interpolation states, wind clock, and Dutch stall door animations.
 */
export function updateWorldRenderAnimations(
  world: WorldState,
  timeSec: number
): { store: RenderAnimStore; dtSec: number } {
  const store = getOrCreateAnimStore(world);
  const rawDt = store.lastTimeSec === null ? 0 : Math.max(0, timeSec - store.lastTimeSec);
  const dtSec = Math.min(0.1, rawDt);
  store.lastTimeSec = timeSec;
  store.frameSeq += 1;

  const simSpeed = world.clock.speed;
  if (simSpeed > 0 && dtSec > 0) {
    store.simTimeSec += dtSec * Math.min(4, Math.max(1, simSpeed));
  }

  for (const h of world.horses) {
    updateEntitySmooth(
      store,
      h.id,
      h.x,
      h.y,
      h.animPhase,
      h.gait === 'graze' || h.gait === 'eat_hay' || h.gait === 'sleep',
      false,
      0,
      dtSec,
      simSpeed,
      h.facing
    );
  }
  for (const s of world.staff) {
    const isWorking =
      Boolean(s.currentTask) && s.currentTask?.kind !== 'patrol' && s.path.length === 0;
    updateEntitySmooth(store, s.id, s.x, s.y, s.animPhase, false, isWorking, 0, dtSec, simSpeed, s.facing);
  }
  for (const g of world.guests ?? []) {
    updateEntitySmooth(store, g.id, g.x, g.y, g.animPhase, false, false, 0, dtSec, simSpeed, g.facing);
  }
  for (const r of world.testRiders ?? []) {
    updateEntitySmooth(
      store,
      r.id,
      r.x,
      r.y,
      r.animPhase,
      false,
      false,
      r.jumpArc,
      dtSec,
      simSpeed,
      r.facing
    );
  }

  // Prune stale entity entries (e.g., departed guests or sold horses) every 60 frames
  if (store.frameSeq % 60 === 0) {
    for (const [id, entry] of store.entities) {
      if (entry.seenFrame !== store.frameSeq) {
        store.entities.delete(id);
      }
    }
  }

  // Step Dutch stall half-door open/close animations
  if (simSpeed > 0 && dtSec > 0) {
    collectTriggeredStallDoors(world, scratchTriggeredStalls);
    const speedScale = Math.max(1, Math.min(4, simSpeed));
    const openRate = 3.1 * speedScale;
    const closeRate = 2.0 * speedScale;
    const holdDuration = 0.3 / Math.sqrt(speedScale);

    for (const key of scratchTriggeredStalls) {
      let entry = store.stallDoors.get(key);
      if (!entry) {
        entry = { progress: 0, holdSec: holdDuration };
        store.stallDoors.set(key, entry);
      } else {
        entry.holdSec = holdDuration;
      }
      entry.progress = Math.min(1, entry.progress + openRate * dtSec);
    }

    for (const [key, entry] of store.stallDoors) {
      if (scratchTriggeredStalls.has(key)) continue;
      if (entry.holdSec > 0) {
        entry.holdSec = Math.max(0, entry.holdSec - dtSec);
      } else {
        entry.progress = Math.max(0, entry.progress - closeRate * dtSec);
        if (entry.progress <= 0) {
          store.stallDoors.delete(key);
        }
      }
    }
  }

  return { store, dtSec };
}

/**
 * Return the eased 0..1 open amount for a barn stall's Dutch V-yoke half-door at tile (wx, wy).
 */
export function getStallDoorOpenAmount(
  store: RenderAnimStore | undefined,
  wx: number,
  wy: number,
  size: number
): number {
  if (!store || store.stallDoors.size === 0) return 0;
  const entry = store.stallDoors.get(wy * size + wx);
  return entry ? easePortalOpen(entry.progress) : 0;
}

/**
 * Sample the unified spatial wind field at tile (wx, wy) for swaying trees, flowers, flags & grass.
 * Returns a smooth value roughly in [-1.35, 1.35] scaled by weather intensity.
 */
export function sampleWindField(
  wx: number,
  wy: number,
  simTimeSec: number,
  weather: WeatherType = 'sunny'
): number {
  const amp =
    weather === 'rainy'
      ? 1.35
      : weather === 'snowy'
        ? 1.05
        : weather === 'partly_cloudy'
          ? 0.85
          : 0.55;
  const primary = Math.sin(simTimeSec * 1.65 + wx * 0.52 + wy * 0.34);
  const gust = Math.sin(simTimeSec * 0.72 + wx * 0.19 - wy * 0.27) * 0.4;
  return (primary + gust) * 0.72 * amp;
}

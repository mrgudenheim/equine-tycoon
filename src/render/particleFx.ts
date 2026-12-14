import type { Rotation, WorldState } from '../sim/types';
import { entityPosToIso } from './entitySprites';
import type { RenderAnimStore } from './animSystem';
import { STYLE_A_INK_OUTER } from './styleA';

export type MicroParticleKind =
  | 'dust'
  | 'splash'
  | 'straw'
  | 'sparkle'
  | 'exhaust'
  | 'rain_ring'
  | 'petal'
  | 'steam'
  | 'zzz';

interface MicroParticle {
  active: boolean;
  kind: MicroParticleKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size: number;
  color: string;
  shadeColor: string;
}

export const MAX_MICRO_PARTICLES = 256;

export interface ParticlePool {
  items: MicroParticle[];
  cursor: number;
  emitAccum: number;
  rngState: number;
}

const worldParticlePools = new WeakMap<WorldState, ParticlePool>();

export function createParticlePool(): ParticlePool {
  const items: MicroParticle[] = [];
  for (let i = 0; i < MAX_MICRO_PARTICLES; i++) {
    items.push({
      active: false,
      kind: 'dust',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 0.5,
      size: 2,
      color: '#d8c59e',
      shadeColor: '#b39d74',
    });
  }
  return { items, cursor: 0, emitAccum: 0, rngState: 1337 };
}

export function getOrCreateParticlePool(world: WorldState): ParticlePool {
  let pool = worldParticlePools.get(world);
  if (!pool) {
    pool = createParticlePool();
    worldParticlePools.set(world, pool);
  }
  return pool;
}

function nextPoolRand(pool: ParticlePool): number {
  pool.rngState = (pool.rngState * 1664525 + 1013904223) >>> 0;
  return pool.rngState / 4294967296;
}

/**
 * Emit a single micro-particle into the fixed-size ring buffer (zero GC allocations).
 */
export function emitMicroParticle(
  pool: ParticlePool,
  kind: MicroParticleKind,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  maxAge: number,
  size: number,
  color: string,
  shadeColor = '#8c7a5c'
): void {
  const p = pool.items[pool.cursor];
  pool.cursor = (pool.cursor + 1) % MAX_MICRO_PARTICLES;
  p.active = true;
  p.kind = kind;
  p.x = x;
  p.y = y;
  p.z = z;
  p.vx = vx;
  p.vy = vy;
  p.vz = vz;
  p.age = 0;
  p.maxAge = maxAge;
  p.size = size;
  p.color = color;
  p.shadeColor = shadeColor;
}

/**
 * Advance particle physics and emit contextual Style A micro-FX (hoof dust, jump landing puffs,
 * water splashes, tractor exhaust/clippings, stall mucking straw & grooming sparkles).
 */
export function stepWorldParticles(
  world: WorldState,
  animStore: RenderAnimStore,
  dtSec: number,
  tractorStaffIds: Set<string>
): ParticlePool {
  const pool = getOrCreateParticlePool(world);
  if (world.clock.speed <= 0 || dtSec <= 0) return pool;

  const speedScale = Math.max(1, Math.min(4, world.clock.speed));
  const stepDt = Math.min(0.08, dtSec) * Math.min(2.5, speedScale);

  // 1. Advance existing particles
  for (let i = 0; i < MAX_MICRO_PARTICLES; i++) {
    const p = pool.items[i];
    if (!p.active) continue;
    p.age += stepDt;
    if (p.age >= p.maxAge) {
      p.active = false;
      continue;
    }
    p.x += p.vx * stepDt;
    p.y += p.vy * stepDt;
    p.z += p.vz * stepDt;

    if (p.kind === 'splash' || p.kind === 'straw') {
      p.vz -= 26 * stepDt; // crisp gravity arc
      if (p.z < 0) {
        p.z = 0;
        p.vz = 0;
      }
    } else if (p.kind === 'dust' || p.kind === 'exhaust') {
      p.vx *= Math.exp(-3 * stepDt);
      p.vy *= Math.exp(-3 * stepDt);
      p.vz *= Math.exp(-2 * stepDt);
    } else if (p.kind === 'petal') {
      // Gentle sinusoidal flutter as sakura petals drift down on the breeze
      p.x += Math.sin(p.age * 4.5 + i) * 0.14 * stepDt;
      p.y += Math.cos(p.age * 3.8 + i) * 0.1 * stepDt;
      if (p.z < 0.5) p.z = 0.5;
    } else if (p.kind === 'steam') {
      // Soft rising geothermal mist expanding upward
      p.vx *= Math.exp(-1.2 * stepDt);
      p.vy *= Math.exp(-1.2 * stepDt);
    } else if (p.kind === 'zzz') {
      // Gentle storybook floating sleep 'z' drifting softly upward
      p.x += Math.sin(p.age * 3.1 + i) * 0.04 * stepDt;
    }
  }

  // 2. Periodic emitters (throttled cleanly at ~12 Hz scaled time to keep FX crisp & tasteful)
  pool.emitAccum += stepDt;
  const shouldEmit = pool.emitAccum >= 0.085;
  if (shouldEmit) {
    pool.emitAccum = 0;
  }

  // Jump takeoff & landing dust / water splash bursts for Test Riders
  for (const r of world.testRiders ?? []) {
    const sm = animStore.entities.get(r.id);
    const prevArc = sm?.prevJumpArc ?? 0;
    const tx = Math.max(0, Math.min(world.size - 1, Math.floor(r.x)));
    const ty = Math.max(0, Math.min(world.size - 1, Math.floor(r.y)));
    const tile = world.tiles[ty]?.[tx];
    const isWaterSplash = tile?.object?.type === 'xc_water_splash' || tile?.surface === 'water';

    // Detect jump takeoff or landing edge
    if ((prevArc <= 0.02 && r.jumpArc > 0.02) || (prevArc > 0.15 && r.jumpArc <= 0.02)) {
      const count = isWaterSplash ? 5 : 4;
      for (let i = 0; i < count; i++) {
        const ang = nextPoolRand(pool) * Math.PI * 2;
        const spd = 0.28 + nextPoolRand(pool) * 0.35;
        if (isWaterSplash) {
          emitMicroParticle(
            pool,
            'splash',
            r.x,
            r.y,
            2,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            9 + nextPoolRand(pool) * 6,
            0.48,
            2.1,
            '#e8f8ff',
            '#6cc2e8'
          );
        } else {
          const dustCol = tile?.surface === 'track_turf' || tile?.surface === 'grass' ? '#b8ba78' : '#e0caa2';
          emitMicroParticle(
            pool,
            'dust',
            r.x,
            r.y,
            1,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            3.5 + nextPoolRand(pool) * 2.5,
            0.52,
            2.7 + nextPoolRand(pool) * 1.4,
            dustCol,
            '#a89068'
          );
        }
      }
    } else if (shouldEmit && r.jumpArc <= 0.02 && nextPoolRand(pool) < 0.45) {
      // Rhythmic hoof dust puffs while galloping on arenas, trails & derby tracks
      const dustCol =
        tile?.surface === 'track_turf'
          ? '#a9bd72'
          : tile?.surface === 'sand' || tile?.surface === 'fiber_sand'
            ? '#ebd8b2'
            : '#c7a47b';
      emitMicroParticle(
        pool,
        'dust',
        r.x + (nextPoolRand(pool) - 0.5) * 0.2,
        r.y + (nextPoolRand(pool) - 0.5) * 0.2,
        0.5,
        (nextPoolRand(pool) - 0.5) * 0.16,
        (nextPoolRand(pool) - 0.5) * 0.16,
        2.8 + nextPoolRand(pool) * 1.8,
        0.44,
        2.2 + nextPoolRand(pool) * 1.1,
        dustCol,
        '#9c8260'
      );
    }

    if (sm) sm.prevJumpArc = r.jumpArc;
  }

  if (shouldEmit) {
    // Sleeping horse floating storybook 'z' puffs & hay-feeder eating wisps (Phase 4)
    for (const h of world.horses) {
      if (h.gait === 'sleep' && nextPoolRand(pool) < 0.075) {
        emitMicroParticle(
          pool,
          'zzz',
          h.x + (nextPoolRand(pool) - 0.5) * 0.14,
          h.y + (nextPoolRand(pool) - 0.5) * 0.14,
          12 + nextPoolRand(pool) * 3,
          (nextPoolRand(pool) - 0.5) * 0.04,
          (nextPoolRand(pool) - 0.5) * 0.04,
          6.8 + nextPoolRand(pool) * 2.2,
          1.45,
          2.6 + nextPoolRand(pool) * 0.9,
          '#f6eedb',
          '#403226'
        );
      } else if (h.gait === 'eat_hay' && nextPoolRand(pool) < 0.09) {
        emitMicroParticle(
          pool,
          'straw',
          h.x + (nextPoolRand(pool) - 0.5) * 0.22,
          h.y + (nextPoolRand(pool) - 0.5) * 0.22,
          10 + nextPoolRand(pool) * 3,
          (nextPoolRand(pool) - 0.5) * 0.25,
          (nextPoolRand(pool) - 0.5) * 0.25,
          2.5 + nextPoolRand(pool) * 2.0,
          0.42,
          1.6,
          '#eccb6a',
          '#a67d26'
        );
      }
    }

    // Staff task micro-FX (tractor exhaust & clippings, stall mucking straw, grooming/tack shine!)
    for (const s of world.staff) {
      const task = s.currentTask;
      if (!task) continue;
      const isRidingTractor =
        tractorStaffIds.has(s.id) &&
        s.role === 'groundskeeper' &&
        (task.kind === 'mow_grass' || task.kind === 'harrow_pasture' || task.kind === 'drag_footing');

      if (isRidingTractor && nextPoolRand(pool) < 0.55) {
        emitMicroParticle(
          pool,
          'exhaust',
          s.x + (nextPoolRand(pool) - 0.5) * 0.12,
          s.y + (nextPoolRand(pool) - 0.5) * 0.12,
          13,
          (nextPoolRand(pool) - 0.5) * 0.12,
          (nextPoolRand(pool) - 0.5) * 0.12,
          7 + nextPoolRand(pool) * 3,
          0.62,
          2.2,
          '#e3e6e8',
          '#a6aeb5'
        );
        if (s.path.length === 0 || nextPoolRand(pool) < 0.4) {
          const clipCol = task.kind === 'mow_grass' ? '#79b34b' : '#d6bc8e';
          emitMicroParticle(
            pool,
            'dust',
            s.x + (nextPoolRand(pool) - 0.5) * 0.25,
            s.y + (nextPoolRand(pool) - 0.5) * 0.25,
            1,
            (nextPoolRand(pool) - 0.5) * 0.24,
            (nextPoolRand(pool) - 0.5) * 0.24,
            3.5,
            0.42,
            2.1,
            clipCol,
            '#6c8a48'
          );
        }
      } else if (s.path.length === 0 && nextPoolRand(pool) < 0.42) {
        if (task.kind === 'muck_stall') {
          emitMicroParticle(
            pool,
            'straw',
            s.x + (nextPoolRand(pool) - 0.5) * 0.28,
            s.y + (nextPoolRand(pool) - 0.5) * 0.28,
            5,
            (nextPoolRand(pool) - 0.5) * 0.45,
            (nextPoolRand(pool) - 0.5) * 0.45,
            8 + nextPoolRand(pool) * 5,
            0.46,
            2.0,
            '#f2d472',
            '#b88e2e'
          );
        } else if (
          task.kind === 'groom_horse' ||
          task.kind === 'clean_tack' ||
          task.kind === 'treat_horse'
        ) {
          emitMicroParticle(
            pool,
            'sparkle',
            s.x + (nextPoolRand(pool) - 0.5) * 0.35,
            s.y + (nextPoolRand(pool) - 0.5) * 0.35,
            10 + nextPoolRand(pool) * 8,
            (nextPoolRand(pool) - 0.5) * 0.1,
            (nextPoolRand(pool) - 0.5) * 0.1,
            4.5,
            0.55,
            2.8,
            '#fff4b8',
            '#f0b93c'
          );
        } else if (task.kind === 'water_flowers') {
          emitMicroParticle(
            pool,
            'splash',
            s.x + (nextPoolRand(pool) - 0.5) * 0.25,
            s.y + (nextPoolRand(pool) - 0.5) * 0.25,
            7,
            (nextPoolRand(pool) - 0.5) * 0.35,
            (nextPoolRand(pool) - 0.5) * 0.35,
            5,
            0.38,
            1.7,
            '#d9f4ff',
            '#6bc0e8'
          );
        }
      }
    }

    // Subtle puddle ripple rings during Rainy weather
    if (world.weather === 'rainy' && nextPoolRand(pool) < 0.7) {
      const rx = 2 + nextPoolRand(pool) * (world.size - 4);
      const ry = 2 + nextPoolRand(pool) * (world.size - 4);
      emitMicroParticle(pool, 'rain_ring', rx, ry, 0.2, 0, 0, 0, 0.55, 5.5, '#d6eeff', '#7eb4db');
    }

    // Biome-specific ambient micro-FX (drifting sakura petals & Icelandic geothermal hot-spring steam!)
    if (world.biome === 'sakura' && nextPoolRand(pool) < 0.55) {
      // Probe a few random tiles for a cherry blossom tree canopy
      for (let attempt = 0; attempt < 5; attempt++) {
        const tx = Math.floor(nextPoolRand(pool) * world.size);
        const ty = Math.floor(nextPoolRand(pool) * world.size);
        if (world.tiles[ty]?.[tx]?.object?.type === 'tree_oak') {
          emitMicroParticle(
            pool,
            'petal',
            tx + 0.5 + (nextPoolRand(pool) - 0.5) * 0.6,
            ty + 0.5 + (nextPoolRand(pool) - 0.5) * 0.6,
            24 + nextPoolRand(pool) * 8,
            0.22 + nextPoolRand(pool) * 0.24,
            0.08 + (nextPoolRand(pool) - 0.5) * 0.16,
            -(5.5 + nextPoolRand(pool) * 3.5),
            2.2 + nextPoolRand(pool) * 1.1,
            2.2,
            nextPoolRand(pool) < 0.5 ? '#ffb8d2' : '#ffe3ee',
            '#d46e94'
          );
          break;
        }
      }
    } else if (world.biome === 'iceland' && nextPoolRand(pool) < 0.55) {
      // Probe a few random tiles for a turquoise geothermal water tile
      for (let attempt = 0; attempt < 6; attempt++) {
        const tx = Math.floor(nextPoolRand(pool) * world.size);
        const ty = Math.floor(nextPoolRand(pool) * world.size);
        if (world.tiles[ty]?.[tx]?.surface === 'water') {
          emitMicroParticle(
            pool,
            'steam',
            tx + 0.5 + (nextPoolRand(pool) - 0.5) * 0.6,
            ty + 0.5 + (nextPoolRand(pool) - 0.5) * 0.6,
            2 + nextPoolRand(pool) * 3,
            0.06 + (nextPoolRand(pool) - 0.5) * 0.1,
            (nextPoolRand(pool) - 0.5) * 0.1,
            5.0 + nextPoolRand(pool) * 3.5,
            1.7 + nextPoolRand(pool) * 0.9,
            3.6 + nextPoolRand(pool) * 2.2,
            'rgba(235, 250, 255, 0.72)',
            'rgba(180, 224, 235, 0.4)'
          );
          break;
        }
      }
    }
  }

  return pool;
}

/**
 * Render all active Style A micro-particles in world isometric coordinates.
 */
export interface GpuParticleSample {
  sx: number;
  sy: number;
  radius: number;
  alpha: number;
  colorHex: number;
  kind: 'circle' | 'ring' | 'petal' | 'zzz';
}

const gpuParticleScratch: GpuParticleSample[] = [];

function parseHexColorInt(hex: string): number {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.slice(0, 6);
  const v = parseInt(full, 16);
  return Number.isNaN(v) ? 0xd8c59e : v;
}

/**
 * Snapshot currently active micro-particles in world-iso screen space for PixiJS WebGL2 ParticleLayer.
 * Reuses a scratch array to avoid per-frame GC churn.
 */
export function getActiveParticlesForGPU(
  world: WorldState,
  rot: Rotation
): readonly GpuParticleSample[] {
  const pool = worldParticlePools.get(world);
  gpuParticleScratch.length = 0;
  if (!pool) return gpuParticleScratch;

  for (let i = 0; i < pool.items.length; i++) {
    const p = pool.items[i];
    if (!p.active) continue;
    const t = Math.min(1, p.age / p.maxAge);
    const alpha = Math.max(0, 1 - t * t);
    const iso = entityPosToIso(p.x, p.y, world, rot);
    const radius =
      p.kind === 'dust' || p.kind === 'exhaust'
        ? p.size * (0.75 + t * 0.75)
        : p.kind === 'rain_ring'
          ? 1.2 + t * p.size
          : p.kind === 'steam'
            ? p.size * (0.7 + t * 1.15)
            : Math.max(0.8, p.size * (1 - t * 0.3));
    gpuParticleScratch.push({
      sx: iso.sx,
      sy: iso.sy - p.z,
      radius,
      alpha: p.kind === 'steam' ? alpha * 0.42 : p.kind === 'zzz' ? alpha * 0.92 : alpha * 0.85,
      colorHex: parseHexColorInt(p.kind === 'zzz' ? p.shadeColor : p.color),
      kind:
        p.kind === 'rain_ring'
          ? 'ring'
          : p.kind === 'petal'
            ? 'petal'
            : p.kind === 'zzz'
              ? 'zzz'
              : 'circle',
    });
  }
  return gpuParticleScratch;
}

export function renderWorldParticles(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  pool: ParticlePool,
  rot: Rotation
): void {
  ctx.save();
  for (let i = 0; i < MAX_MICRO_PARTICLES; i++) {
    const p = pool.items[i];
    if (!p.active) continue;
    const t = p.age / p.maxAge;
    const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
    if (alpha <= 0.02) continue;

    const iso = entityPosToIso(p.x, p.y, world, rot);
    const sx = iso.sx;
    const sy = iso.sy - p.z;
    ctx.globalAlpha = alpha * 0.88;

    if (p.kind === 'dust' || p.kind === 'exhaust') {
      const r = p.size * (0.75 + t * 0.75);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = 'rgba(64, 50, 38, 0.28)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (p.kind === 'splash') {
      const r = p.size * (1 - t * 0.35);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.shadeColor;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(0.8, r), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (p.kind === 'straw') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx - p.size, sy - 0.8);
      ctx.lineTo(sx + p.size, sy + 0.8);
      ctx.stroke();
    } else if (p.kind === 'sparkle') {
      // Delicate storybook 4-point star glint
      const r = p.size * (0.65 + Math.sin(t * Math.PI) * 0.65);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.52;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.quadraticCurveTo(sx + r * 0.22, sy - r * 0.22, sx + r, sy);
      ctx.quadraticCurveTo(sx + r * 0.22, sy + r * 0.22, sx, sy + r);
      ctx.quadraticCurveTo(sx - r * 0.22, sy + r * 0.22, sx - r, sy);
      ctx.quadraticCurveTo(sx - r * 0.22, sy - r * 0.22, sx, sy - r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (p.kind === 'rain_ring') {
      const r = 1.2 + t * p.size;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(sx, sy, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'petal') {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.age * 3.2 + i);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.shadeColor;
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (p.kind === 'steam') {
      const r = p.size * (0.7 + t * 1.15);
      ctx.globalAlpha = alpha * 0.42;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'zzz') {
      // Gentle hand-inked storybook 'z' puff floating above sleeping horses
      const r = p.size * (0.72 + t * 0.45);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sx - r, sy - r);
      ctx.lineTo(sx + r, sy - r);
      ctx.lineTo(sx - r, sy + r);
      ctx.lineTo(sx + r, sy + r);
      ctx.stroke();
      ctx.strokeStyle = p.shadeColor;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(sx - r, sy - r);
      ctx.lineTo(sx + r, sy - r);
      ctx.lineTo(sx - r, sy + r);
      ctx.lineTo(sx + r, sy + r);
      ctx.stroke();
    }
  }
  ctx.restore();
}

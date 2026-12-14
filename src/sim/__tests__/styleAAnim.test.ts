import { describe, expect, it } from 'vitest';
import horseManifest from '../../../public/assets/storybook/entities_horses.json';
import {
  collectTriggeredStallDoors,
  computeHorseTurnPivot,
  getStallDoorOpenAmount,
  sampleWindField,
  updateWorldRenderAnimations,
} from '../../render/animSystem';
import { selectHorseLocomotionFrame } from '../../render/entitySprites';
import {
  clearStorybookSpriteCache,
  getCachedSprite,
  getStorybookCacheStats,
} from '../../render/storybookAtlas';
import {
  createParticlePool,
  emitMicroParticle,
  MAX_MICRO_PARTICLES,
  stepWorldParticles,
} from '../../render/particleFx';
import { celShiftHex, styleACelRamp, styleAInnerAlpha } from '../../render/styleA';
import { createGeneratedHorse } from '../entities/genetics';
import { applyRectBuild, applyTileTool } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';

describe('Phase 1: Style A toolkit, 60 FPS animation interpolation & micro-particles', () => {
  it('computes hue-shifted cel ramps and zoom-adaptive inner crease alpha cleanly', () => {
    const ramp = styleACelRamp('#8c5e34');
    expect(ramp.base).toBe('#8c5e34');
    expect(ramp.hi).not.toBe(ramp.base);
    expect(ramp.shadow).not.toBe(ramp.base);
    expect(ramp.deep).not.toBe(ramp.shadow);
    expect(celShiftHex('#8c5e34', 24)).toBe(ramp.hi);

    expect(styleAInnerAlpha(1.2)).toBe(1);
    expect(styleAInnerAlpha(0.5)).toBeCloseTo(0.35, 3);
    expect(styleAInnerAlpha(0.75)).toBeGreaterThan(0.35);
    expect(styleAInnerAlpha(0.75)).toBeLessThan(1);
  });

  it('smoothly interpolates entity movement at 60 FPS, snaps teleports, and freezes on pause', () => {
    const world = createInitialWorld(20);
    const horse = createGeneratedHorse('h_smooth', 'warmblood');
    horse.x = 10.5;
    horse.y = 10.5;
    horse.gait = 'walk';
    horse.animPhase = 0;
    world.horses = [horse];
    world.staff = [];
    world.guests = [];
    world.clock.speed = 1;

    // Initial frame registers position at (10.5, 10.5)
    let { store } = updateWorldRenderAnimations(world, 1.0);
    expect(store.entities.get('h_smooth')?.renderX).toBeCloseTo(10.5, 4);

    // Sim advances 1 tile East on next 10Hz tick -> 16ms later renderX interpolates smoothly partway!
    horse.x = 11.5;
    horse.animPhase = 0.6;
    ({ store } = updateWorldRenderAnimations(world, 1.016));
    const midX = store.entities.get('h_smooth')!.renderX;
    expect(midX).toBeGreaterThan(10.55);
    expect(midX).toBeLessThan(11.45);

    // Pausing freezes renderX and simTimeSec right in place
    world.clock.speed = 0;
    const pausedSimTime = store.simTimeSec;
    ({ store } = updateWorldRenderAnimations(world, 1.5));
    expect(store.entities.get('h_smooth')!.renderX).toBeCloseTo(midX, 5);
    expect(store.simTimeSec).toBeCloseTo(pausedSimTime, 5);

    // Large teleport (> 2.2 tiles) snaps cleanly instead of gliding across the estate
    world.clock.speed = 1;
    horse.x = 16.5;
    horse.y = 16.5;
    ({ store } = updateWorldRenderAnimations(world, 1.516));
    expect(store.entities.get('h_smooth')!.renderX).toBeCloseTo(16.5, 4);
    expect(store.entities.get('h_smooth')!.renderY).toBeCloseTo(16.5, 4);
  });

  it('triggers Dutch stall half-doors when entering/exiting and closes smoothly afterward', () => {
    const world = createInitialWorld(20);
    world.cash = 50000;
    for (let vy = 7; vy <= 12; vy++) {
      for (let vx = 8; vx <= 13; vx++) world.heights[vy][vx] = 0;
    }
    for (let y = 7; y <= 11; y++) {
      for (let x = 8; x <= 12; x++) {
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    expect(applyRectBuild(world, 'barn_rect', { x: 9, y: 8 }, { x: 11, y: 10 }, 'fence_wood', 0).ok).toBe(
      true
    );
    expect(applyTileTool(world, 'obj_stall', 9, 8, 0).ok).toBe(true); // opens South into (9, 9)

    const horse = createGeneratedHorse('h_stall', 'arabian');
    horse.x = 9.5;
    horse.y = 8.95; // straddling the South Dutch door threshold at y = 8.96
    horse.gait = 'walk';
    world.horses = [horse];
    world.staff = [];
    world.clock.speed = 1;

    const triggered = collectTriggeredStallDoors(world);
    expect(triggered.has(8 * world.size + 9)).toBe(true);

    // Advance 0.5s -> Dutch door opens fully
    let t = 0;
    let store;
    for (let i = 0; i < 10; i++) {
      t += 0.05;
      ({ store } = updateWorldRenderAnimations(world, t));
    }
    expect(getStallDoorOpenAmount(store, 9, 8, world.size)).toBe(1);

    // Horse settles inside stall center resting -> door holds briefly then closes cleanly to 0
    horse.y = 8.45;
    horse.gait = 'rest';
    for (let i = 0; i < 20; i++) {
      t += 0.06;
      ({ store } = updateWorldRenderAnimations(world, t));
    }
    expect(getStallDoorOpenAmount(store, 9, 8, world.size)).toBe(0);
  });

  it('wraps fixed-capacity particle ring buffer cleanly and scales wind by weather', () => {
    const pool = createParticlePool();
    for (let i = 0; i < MAX_MICRO_PARTICLES + 20; i++) {
      emitMicroParticle(pool, 'dust', 5, 5, 1, 0.1, 0, 2, 0.5, 2, '#ebd8b2');
    }
    expect(pool.items.length).toBe(MAX_MICRO_PARTICLES);
    expect(pool.cursor).toBe(20);

    const world = createInitialWorld(16);
    world.clock.speed = 1;
    const { store } = updateWorldRenderAnimations(world, 0.1);
    const updated = stepWorldParticles(world, store, 0.05, new Set());
    expect(updated.items.length).toBe(MAX_MICRO_PARTICLES);

    // Rainy wind amplitude exceeds sunny wind amplitude at same phase
    const sunnyPeak = Math.abs(sampleWindField(4, 4, 1.0, 'sunny'));
    const rainyPeak = Math.abs(sampleWindField(4, 4, 1.0, 'rainy'));
    expect(rainyPeak).toBeGreaterThan(sunnyPeak);
  });

  it('tracks 4-direction horse head-lead pivot turn transitions without foreshortening', () => {
    const world = createInitialWorld(16);
    const horse = createGeneratedHorse('h_turn', 'friesian');
    horse.x = 8.5;
    horse.y = 8.5;
    horse.facing = 1;
    world.horses = [horse];
    world.staff = [];
    world.guests = [];
    world.clock.speed = 1;

    // Initial settled facing
    let { store } = updateWorldRenderAnimations(world, 1.0);
    let sm = store.entities.get('h_turn')!;
    expect(sm.lastFacing).toBe(1);
    expect(sm.turnProgress).toBe(1);

    // Horse pivots 90 deg from SE (1) -> SW (2)
    horse.facing = 2;
    ({ store } = updateWorldRenderAnimations(world, 1.016));
    sm = store.entities.get('h_turn')!;
    expect(sm.prevFacing).toBe(1);
    expect(sm.lastFacing).toBe(2);
    expect(sm.turnProgress).toBe(0);

    // Lead-in phase (t=0.25): stays in prevFacing with head lead & gentle curve bank, never squashes flat
    const leadPose = computeHorseTurnPivot(1, 2, 0.25, 0);
    expect(leadPose.activeFacing).toBe(1);
    expect(Math.abs(leadPose.headTurnLead)).toBeGreaterThan(0.5);
    expect(Math.abs(leadPose.bankAngle)).toBeGreaterThan(0.01);
    expect(leadPose.pivotScaleX).toBeGreaterThan(0.9);

    // Post-flip phase (t=0.65): flipped cleanly to nextFacing (2)
    const postPose = computeHorseTurnPivot(1, 2, 0.65, 0);
    expect(postPose.activeFacing).toBe(2);
    expect(postPose.flipX).toBe(-1);

    // Advance 250ms -> turn settles cleanly to 1.0
    for (let i = 0; i < 5; i++) {
      ({ store } = updateWorldRenderAnimations(world, 1.066 + i * 0.05));
    }
    expect(store.entities.get('h_turn')!.turnProgress).toBe(1);
  });

  it('handles storybook offscreen sprite cache gracefully in headless Vitest', () => {
    clearStorybookSpriteCache();
    expect(getStorybookCacheStats().spriteCount).toBe(0);
    // Without DOM document, getCachedSprite safely returns null without throwing
    const entry = getCachedSprite('test_oak', 48, 48, () => {});
    expect(entry).toBeNull();
    expect(getStorybookCacheStats().spriteMisses).toBeGreaterThanOrEqual(1);
    clearStorybookSpriteCache();
    expect(getStorybookCacheStats().spriteMisses).toBe(0);
  });

  it('maps all 108 illustrated horse frames cleanly across walk, trot, canter, gallop, jump, graze, eat_hay, sleep & idle', () => {
    const frames = horseManifest.frames as Record<string, unknown>;
    expect(Object.keys(frames).length).toBe(108);
    expect(horseManifest.width).toBeLessThanOrEqual(2048);
    expect(horseManifest.height).toBeLessThanOrEqual(1024);

    const sampleSet = (
      gait: 'walk' | 'trot' | 'canter' | 'gallop' | 'graze' | 'eat_hay' | 'sleep',
      facingAway: boolean
    ) => {
      const seen = new Set<string>();
      for (let i = 0; i < 128; i++) {
        const phase = (i / 128) * Math.PI * 10;
        seen.add(selectHorseLocomotionFrame(gait, phase, facingAway, 0));
      }
      return seen;
    };

    for (const gait of ['walk', 'trot', 'canter', 'gallop'] as const) {
      const front = sampleSet(gait, false);
      const back = sampleSet(gait, true);
      expect(front.size).toBe(8);
      expect(back.size).toBe(8);
      for (const f of [...front, ...back]) {
        expect(frames[f]).toBeDefined();
      }
    }

    // Phase 3: Continuous 8-stage jumping arc across [0.04..0.98] for front & back parity
    const jumpFront = new Set<string>();
    const jumpBack = new Set<string>();
    for (let i = 0; i < 32; i++) {
      const arc = 0.05 + (i / 31) * 0.92;
      jumpFront.add(selectHorseLocomotionFrame('canter', 0, false, arc));
      jumpBack.add(selectHorseLocomotionFrame('canter', 0, true, arc));
    }
    expect(jumpFront.size).toBe(8);
    expect(jumpBack.size).toBe(8);
    for (const f of [...jumpFront, ...jumpBack]) {
      expect(frames[f]).toBeDefined();
    }
    expect(selectHorseLocomotionFrame('canter', 0, false, 0.06)).toBe('horse_jump_0');
    expect(selectHorseLocomotionFrame('canter', 0, false, 0.55)).toBe('horse_jump_4');
    expect(selectHorseLocomotionFrame('canter', 0, false, 0.96)).toBe('horse_jump_7');
    expect(selectHorseLocomotionFrame('canter', 0, true, 0.06)).toBe('horse_back_jump_0');
    expect(selectHorseLocomotionFrame('canter', 0, true, 0.55)).toBe('horse_back_jump_4');
    expect(selectHorseLocomotionFrame('canter', 0, true, 0.96)).toBe('horse_back_jump_7');

    // Phase 4: Grazing (6/4), Hay-Feeder Eating (4/4), and Field Sleeping (4/4)
    const grazeFront = sampleSet('graze', false);
    const grazeBack = sampleSet('graze', true);
    const eatHayFront = sampleSet('eat_hay', false);
    const eatHayBack = sampleSet('eat_hay', true);
    const sleepFront = sampleSet('sleep', false);
    const sleepBack = sampleSet('sleep', true);

    expect(grazeFront.size).toBe(6);
    expect(grazeBack.size).toBe(4);
    expect(eatHayFront.size).toBe(4);
    expect(eatHayBack.size).toBe(4);
    expect(sleepFront.size).toBe(4);
    expect(sleepBack.size).toBe(4);
    for (const f of [
      ...grazeFront,
      ...grazeBack,
      ...eatHayFront,
      ...eatHayBack,
      ...sleepFront,
      ...sleepBack,
      selectHorseLocomotionFrame('idle', 0, false, 0),
      selectHorseLocomotionFrame('idle', 0, true, 0),
    ]) {
      expect(frames[f]).toBeDefined();
    }

    // Sleeping horses emit floating storybook 'zzz' puffs cleanly
    const world = createInitialWorld(16);
    const sleeper = createGeneratedHorse('h_sleeper', 'warmblood');
    sleeper.x = 8.5;
    sleeper.y = 8.5;
    sleeper.gait = 'sleep';
    world.horses = [sleeper];
    world.staff = [];
    world.guests = [];
    world.clock.speed = 1;
    const { store } = updateWorldRenderAnimations(world, 0.1);
    let sawZzz = false;
    for (let step = 0; step < 60; step++) {
      const p = stepWorldParticles(world, store, 0.08, new Set());
      if (p.items.some((it) => it.active && it.kind === 'zzz')) {
        sawZzz = true;
        break;
      }
    }
    expect(sawZzz).toBe(true);
  });
});

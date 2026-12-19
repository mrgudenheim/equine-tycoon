import { describe, expect, it } from 'vitest';
import { BIOME_ORDER, BREED_DEFS } from '../config';
import { createGeneratedHorse } from '../entities/genetics';
import { createInitialWorld } from '../world/tileGrid';
import type { HorseBreed, Rotation, SurfaceType } from '../types';
import { getActiveParticlesForGPU, getOrCreateParticlePool, emitMicroParticle } from '../../render/particleFx';
import { getTerrainAtlasUrl, selectAtlasTier } from '../../render/webgl/assetManifest';
import { computeIsoDepthKey, DEPTH_LAYER } from '../../render/webgl/depthSort';
import {
  BIOME_TINT_PROFILES,
  computeHorseShaderParams,
} from '../../render/webgl/illustratedAtlas';
import {
  buildIslandSkirtBuffers,
  buildTerrainMeshBuffers,
  buildTerrainSplatBuffers,
  computeGeometryVersionKey,
  computeTerrainVersionKey,
  getBiomeShaderColors,
  SURFACE_TO_ID,
  WATER_SDF_SCALE,
} from '../../render/webgl/splatData';

describe('WebGL2 Terrain Splatting & Depth Sort (Phase 1 + 2)', () => {
  it('maps all 12 SurfaceTypes to unique compact shader IDs 0..11', () => {
    const allSurfaces: SurfaceType[] = [
      'grass',
      'path_cobble',
      'bridle_trail',
      'sand',
      'fiber_sand',
      'barn_floor',
      'path_gravel',
      'dirt',
      'track_turf',
      'track_dirt',
      'water',
      'wood_bridge',
    ];
    const ids = allSurfaces.map((s) => SURFACE_TO_ID[s]);
    expect(new Set(ids).size).toBe(12);
    expect(Math.min(...ids)).toBe(0);
    expect(Math.max(...ids)).toBe(11);
  });

  it('builds valid surfaceData and smooth curved water SDF buffers', () => {
    const world = createInitialWorld(12);
    // Carve a 3x3 pond in the middle & add cobble + sand next to it
    for (let y = 4; y <= 6; y++) {
      for (let x = 4; x <= 6; x++) {
        world.tiles[y][x].surface = 'water';
      }
    }
    world.tiles[2][2].surface = 'path_cobble';
    world.tiles[2][3].surface = 'sand';

    const splat = buildTerrainSplatBuffers(world);
    expect(splat.size).toBe(12);
    expect(splat.surfaceData.length).toBe(12 * 12 * 4);
    expect(splat.sdfSize).toBe(12 * WATER_SDF_SCALE);
    expect(splat.waterSdfData.length).toBe(splat.sdfSize * splat.sdfSize * 4);

    // Check surface IDs encoded accurately
    expect(splat.surfaceData[(2 * 12 + 2) * 4]).toBe(SURFACE_TO_ID.path_cobble);
    expect(splat.surfaceData[(2 * 12 + 3) * 4]).toBe(SURFACE_TO_ID.sand);
    expect(splat.surfaceData[(5 * 12 + 5) * 4]).toBe(SURFACE_TO_ID.water);

    // Center of 3x3 pond (5.5, 5.5) must have SDF > 128 (inside water) and zero flow (calm pond ~ 128)
    const pondCenterSub = (5 * WATER_SDF_SCALE + 2) * splat.sdfSize + (5 * WATER_SDF_SCALE + 2);
    expect(splat.waterSdfData[pondCenterSub * 4]).toBeGreaterThan(140);
    expect(Math.abs(splat.waterSdfData[pondCenterSub * 4 + 1] - 128)).toBeLessThanOrEqual(2);
    expect(Math.abs(splat.waterSdfData[pondCenterSub * 4 + 2] - 128)).toBeLessThanOrEqual(2);

    // Dry meadow far from pond (0.5, 0.5) must have SDF < 128 (dry land)
    const drySub = 2 * splat.sdfSize + 2;
    expect(splat.waterSdfData[drySub * 4]).toBeLessThan(110);

    // 1-tile-wide creek channel must carry non-zero directional flow
    const creekWorld = createInitialWorld(12);
    for (let x = 2; x <= 8; x++) {
      creekWorld.tiles[5][x].surface = 'water';
    }
    const creekSplat = buildTerrainSplatBuffers(creekWorld);
    const creekMidSub = (5 * WATER_SDF_SCALE + 2) * creekSplat.sdfSize + (5 * WATER_SDF_SCALE + 2);
    const fx = (creekSplat.waterSdfData[creekMidSub * 4 + 1] - 128) / 127;
    const fy = (creekSplat.waterSdfData[creekMidSub * 4 + 2] - 128) / 127;
    expect(Math.hypot(fx, fy)).toBeGreaterThan(0.5);
  });

  it('builds exact indexed terrain & island skirt meshes across all 4 rotations', () => {
    const world = createInitialWorld(10);
    world.heights[5][5] = 3;
    const rotations: Rotation[] = [0, 1, 2, 3];

    for (const rot of rotations) {
      const mesh = buildTerrainMeshBuffers(world.heights, rot, world.size);
      expect(mesh.vertexCount).toBe(11 * 11);
      expect(mesh.indexCount).toBe(10 * 10 * 6);
      expect(mesh.positions.every((v) => Number.isFinite(v))).toBe(true);
      expect(mesh.worldCoords.every((v) => v >= 0 && v <= 10)).toBe(true);
      expect(mesh.slopeGrad.length).toBe(11 * 11 * 2);
      expect(mesh.curvature.length).toBe(11 * 11);

      // Raised peak at (5,5) must produce smooth sunlit (+) and shaded (-) gradients + convex crest & concave base
      let hasSunlit = false;
      let hasShaded = false;
      let hasGrad = false;
      let hasConvexCrest = false;
      let hasConcaveBase = false;
      for (let i = 0; i < mesh.vertexCount; i++) {
        const s = mesh.slopeAndElev[i * 2];
        const c = mesh.curvature[i];
        if (s > 0.35) hasSunlit = true;
        if (s < -0.35) hasShaded = true;
        if (c > 0.4) hasConvexCrest = true;
        if (c < -0.25) hasConcaveBase = true;
        if (Math.hypot(mesh.slopeGrad[i * 2], mesh.slopeGrad[i * 2 + 1]) > 0.4) {
          hasGrad = true;
        }
      }
      expect(hasSunlit).toBe(true);
      expect(hasShaded).toBe(true);
      expect(hasGrad).toBe(true);
      expect(hasConvexCrest).toBe(true);
      expect(hasConcaveBase).toBe(true);

      const skirt = buildIslandSkirtBuffers(world.heights, rot, world.size, 24);
      expect(skirt.positions.length).toBe(10 * 2 * 4 * 2);
      expect(skirt.indices.length).toBe(10 * 2 * 6);
      expect(skirt.positions.every((v) => Number.isFinite(v))).toBe(true);
    }

    const keyBefore = computeTerrainVersionKey(world);
    const geomBefore = computeGeometryVersionKey(world.heights, 0, world.size);
    world.tiles[1][1].surface = 'bridle_trail';
    expect(computeTerrainVersionKey(world)).not.toBe(keyBefore);
    expect(computeGeometryVersionKey(world.heights, 0, world.size)).toBe(geomBefore);
    world.heights[2][2] = 2;
    expect(computeGeometryVersionKey(world.heights, 0, world.size)).not.toBe(geomBefore);
  });

  it('produces valid biome shader uniforms for all 10 biomes and selects dual-tier atlases', () => {
    for (const biome of BIOME_ORDER) {
      const colors = getBiomeShaderColors(biome, 'sunny');
      for (const vec of [
        colors.grassRgb,
        colors.dirtRgb,
        colors.waterRgb,
        colors.cliffLeftRgb,
        colors.cliffRightRgb,
        colors.skyTopRgb,
        colors.skyMidRgb,
        colors.skyBotRgb,
      ]) {
        expect(vec.length).toBe(3);
        expect(vec.every((c) => c >= 0 && c <= 1)).toBe(true);
      }
    }

    expect(selectAtlasTier(true, 8)).toBe('1x');
    expect(selectAtlasTier(false, 4)).toBe('1x');
    expect(selectAtlasTier(false, 8)).toBe('2x');
    expect(getTerrainAtlasUrl('1x')).toContain('terrain_tiles_1x.webp');
    expect(getTerrainAtlasUrl('2x')).toContain('terrain_tiles.webp');
  });

  it('orders isometric depth keys monotonically back-to-front', () => {
    const back = computeIsoDepthKey(2, 2, 0, 36, DEPTH_LAYER.TILE_OBJECT);
    const front = computeIsoDepthKey(5, 5, 0, 36, DEPTH_LAYER.TILE_OBJECT);
    const roofAtSameTile = computeIsoDepthKey(5, 5, 0, 36, DEPTH_LAYER.ROOF);
    expect(front).toBeGreaterThan(back);
    expect(roofAtSameTile).toBeGreaterThan(front);
  });

  it('defines valid biome foliage/rock tint profiles for all 10 biomes & coat-genetics shader uniforms for all 13 breeds', () => {
    for (const biome of BIOME_ORDER) {
      const prof = BIOME_TINT_PROFILES[biome];
      expect(prof).toBeDefined();
      expect(prof.foliageRgb.length).toBe(3);
      expect(prof.accentRgb.length).toBe(3);
      expect(prof.rockRgb.length).toBe(3);
      expect(prof.accentMix).toBeGreaterThanOrEqual(0);
      expect(prof.accentMix).toBeLessThanOrEqual(1);
    }
    expect(BIOME_TINT_PROFILES.sakura.accentMix).toBeGreaterThan(0.7);
    expect(BIOME_TINT_PROFILES.autumn.accentMix).toBeGreaterThan(0.6);

    const breeds = Object.keys(BREED_DEFS) as HorseBreed[];
    expect(breeds.length).toBe(13);
    for (const breed of breeds) {
      const horse = createGeneratedHorse(`test_${breed}`, breed);
      const params = computeHorseShaderParams(horse);
      expect(params.coatRgb.every((c) => c >= 0 && c <= 1)).toBe(true);
      expect(params.maneRgb.every((c) => c >= 0 && c <= 1)).toBe(true);
      expect(params.patternMode).toBeGreaterThanOrEqual(0);
      expect(params.patternMode).toBeLessThanOrEqual(5);
    }
  });

  it('exports active micro-particles cleanly for PixiJS WebGL2 ParticleLayer', () => {
    const world = createInitialWorld(12);
    const pool = getOrCreateParticlePool(world);
    emitMicroParticle(pool, 'dust', 5.5, 5.5, 1, 0.1, 0, 0.2, 0.8, 2.2, '#d8c59e', '#b39d74');
    emitMicroParticle(pool, 'rain_ring', 6.2, 6.2, 0, 0, 0, 0, 0.5, 4.0, '#eaf7ff', '#c8e6f8');
    const samples = getActiveParticlesForGPU(world, 0);
    expect(samples.length).toBe(2);
    expect(samples[0].kind).toBe('circle');
    expect(samples[1].kind).toBe('ring');
    expect(samples[0].colorHex).toBe(0xd8c59e);
  });
});

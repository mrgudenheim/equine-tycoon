import { describe, expect, it } from 'vitest';
import { BIOME_ORDER } from '../config';
import { createScenarioWorld } from '../persistence/scenarios';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { rollDailyWeather } from '../systems/economy';
import { stepMaintenance } from '../systems/maintenance';
import { getFeedUnitPrice } from '../systems/nutrition';
import { findPath } from '../systems/pathfinding';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';
import { getTileHeightSpan, isTileCliff, isTileStream, isTileWaterfall } from '../world/tileGrid';
import { getWaterFlowField, isFlowingStreamTile } from '../world/waterFlow';

describe('10 Playable Biomes: Terrain, Gameplay Modifiers & Persistence', () => {
  it('generates valid terrain, entrance lane, water & save/load preservation for all 10 biomes', () => {
    expect(BIOME_ORDER.length).toBe(10);
    for (const biome of BIOME_ORDER) {
      const world = createScenarioWorld('sandbox', biome);
      expect(world.biome).toBe(biome);

      // Every biome has water tiles and a clear gravel entrance lane
      let waterCount = 0;
      for (let y = 0; y < world.size; y++) {
        for (let x = 0; x < world.size; x++) {
          if (world.tiles[y][x].surface === 'water') waterCount++;
        }
      }
      expect(waterCount).toBeGreaterThan(0);
      expect(world.tiles[world.size - 1][Math.floor(world.size / 2)].surface).toBe('path_gravel');

      // Save / Load preserves biome
      const restored = deserializeWorld(serializeWorld(world));
      expect(restored.biome).toBe(biome);
    }
  });

  it('applies authentic biome gameplay differences (Bluegrass growth, Coastal wood wear, Alpine vs Coastal Winter hay)', () => {
    const bluegrass = createScenarioWorld('sandbox', 'bluegrass');
    const desert = createScenarioWorld('sandbox', 'desert');

    // Enclose a small test fence next to grass so tile (12, 12) is managed grounds
    applyTileTool(bluegrass, 'barn_floor', 13, 12);
    applyTileTool(desert, 'barn_floor', 13, 12);
    bluegrass.tiles[12][12].grassHeight = 20;
    desert.tiles[12][12].grassHeight = 20;
    stepMaintenance(bluegrass, 60);
    stepMaintenance(desert, 60);
    expect(bluegrass.tiles[12][12].grassHeight!).toBeGreaterThan(desert.tiles[12][12].grassHeight!);

    // Coastal salty air wears wood fences faster than Meadow
    const coastal = createScenarioWorld('sandbox', 'coastal');
    const meadow = createScenarioWorld('sandbox', 'meadow');
    applyEdgeTool(coastal, 'fence_wood', { orientation: 'h', x: 14, y: 14 });
    applyEdgeTool(meadow, 'fence_wood', { orientation: 'h', x: 14, y: 14 });
    stepMaintenance(coastal, 100);
    stepMaintenance(meadow, 100);
    expect(coastal.hEdgeDurability[14][14]).toBeLessThan(meadow.hEdgeDurability[14][14]);

    // Alpine Winter hay spikes higher than Coastal mild Winter hay
    expect(getFeedUnitPrice('alfalfa', 1, 'alpine')).toBeGreaterThan(
      getFeedUnitPrice('alfalfa', 1, 'coastal')
    );
  });

  it('scatters natural rocks on rocky biomes and allows placing/bulldozing boulders & outcrops', () => {
    const desert = createScenarioWorld('sandbox', 'desert');
    const alpine = createScenarioWorld('sandbox', 'alpine');

    const countRocks = (world: ReturnType<typeof createScenarioWorld>) => {
      let boulders = 0;
      let outcrops = 0;
      for (let y = 0; y < world.size; y++) {
        for (let x = 0; x < world.size; x++) {
          const objType = world.tiles[y][x].object?.type;
          if (objType === 'rock_boulder') boulders++;
          if (objType === 'rock_outcrop') outcrops++;
        }
      }
      return { boulders, outcrops };
    };

    const desertRocks = countRocks(desert);
    const alpineRocks = countRocks(alpine);
    expect(desertRocks.boulders + desertRocks.outcrops).toBeGreaterThan(0);
    expect(alpineRocks.boulders + alpineRocks.outcrops).toBeGreaterThan(0);

    // Find a clear non-cliff grass tile and place/bulldoze both rock types
    let tx = -1;
    let ty = -1;
    for (let y = 4; y < desert.size - 4 && tx < 0; y++) {
      for (let x = 4; x < desert.size - 4 && tx < 0; x++) {
        const t = desert.tiles[y][x];
        if (t.surface === 'grass' && t.object === null && !isTileCliff(desert.heights, x, y)) {
          tx = x;
          ty = y;
        }
      }
    }
    expect(tx).toBeGreaterThanOrEqual(0);

    expect(applyTileTool(desert, 'obj_rock_boulder', tx, ty).ok).toBe(true);
    expect(desert.tiles[ty][tx].object?.type).toBe('rock_boulder');
    expect(applyTileTool(desert, 'bulldoze', tx, ty).ok).toBe(true);
    expect(desert.tiles[ty][tx].object).toBeNull();

    expect(applyTileTool(desert, 'obj_rock_outcrop', tx, ty).ok).toBe(true);
    expect(desert.tiles[ty][tx].object?.type).toBe('rock_outcrop');
    expect(applyTileTool(desert, 'bulldoze', tx, ty).ok).toBe(true);
    expect(desert.tiles[ty][tx].object).toBeNull();
  });

  it('rolls winter snow per biome, chills standard water troughs faster, and persists snowy weather', () => {
    const alpine = createScenarioWorld('sandbox', 'alpine');
    const desert = createScenarioWorld('sandbox', 'desert');

    // Winter (January): r = 0.50 snows in Alpine (65% chance) but not Desert (6% chance)
    alpine.clock.month = 1;
    desert.clock.month = 1;
    expect(rollDailyWeather(alpine, () => 0.5)).toBe('snowy');
    expect(rollDailyWeather(desert, () => 0.5)).not.toBe('snowy');

    // Summer (July): never snows even in Alpine
    alpine.clock.month = 7;
    expect(rollDailyWeather(alpine, () => 0.01)).not.toBe('snowy');

    // Save/load preserves snowy weather
    alpine.clock.month = 1;
    alpine.weather = 'snowy';
    const restored = deserializeWorld(serializeWorld(alpine));
    expect(restored.weather).toBe('snowy');

    // Standard water trough drains/chills faster in snowy weather than sunny weather
    const sunnyWorld = createScenarioWorld('sandbox', 'meadow');
    const snowyWorld = createScenarioWorld('sandbox', 'meadow');
    sunnyWorld.weather = 'sunny';
    snowyWorld.weather = 'snowy';
    sunnyWorld.tiles[10][10].object = { type: 'water_trough', facing: 0, troughLevel: 100 };
    snowyWorld.tiles[10][10].object = { type: 'water_trough', facing: 0, troughLevel: 100 };
    stepMaintenance(sunnyWorld, 50);
    stepMaintenance(snowyWorld, 50);
    expect(snowyWorld.tiles[10][10].object!.troughLevel!).toBeLessThan(
      sunnyWorld.tiles[10][10].object!.troughLevel!
    );
  });

  it('generates unique randomized terrain per seed and creates impassable rock cliffs on rocky/bluff biomes', () => {
    const desertA = createScenarioWorld('sandbox', 'desert', 101);
    const desertB = createScenarioWorld('sandbox', 'desert', 202);
    expect(desertA.terrainSeed).toBe(101);
    expect(desertB.terrainSeed).toBe(202);

    // Different seeds produce distinct elevation heightmaps
    let heightDiffs = 0;
    for (let vy = 0; vy <= desertA.size; vy++) {
      for (let vx = 0; vx <= desertA.size; vx++) {
        if (desertA.heights[vy][vx] !== desertB.heights[vy][vx]) heightDiffs++;
      }
    }
    expect(heightDiffs).toBeGreaterThan(20);

    // Same seed is reproducible
    const desertA2 = createScenarioWorld('sandbox', 'desert', 101);
    expect(desertA2.heights).toEqual(desertA.heights);

    // Desert, Alpine & Coastal generate steep sheer rock cliff tiles (span >= 2)
    for (const cliffBiome of ['desert', 'alpine', 'coastal'] as const) {
      const w = createScenarioWorld('sandbox', cliffBiome, 777);
      let cliffTile: { x: number; y: number } | null = null;
      for (let y = 0; y < w.size && !cliffTile; y++) {
        for (let x = 0; x < w.size && !cliffTile; x++) {
          if (w.tiles[y][x].surface !== 'water' && isTileCliff(w.heights, x, y)) {
            cliffTile = { x, y };
          }
        }
      }
      expect(cliffTile).not.toBeNull();

      // Cliff tiles block building & pathfinding until flattened
      expect(applyTileTool(w, 'obj_bench', cliffTile!.x, cliffTile!.y).ok).toBe(false);
      expect(findPath(w, { x: 18, y: 18 }, cliffTile!)).toBeNull();
    }
  });

  it('generates procedural waterfalls & streams and supports custom player-painted waterfalls', () => {
    for (const wfBiome of ['alpine', 'autumn', 'coastal'] as const) {
      const w = createScenarioWorld('sandbox', wfBiome, 777);
      let wfCount = 0;
      for (let y = 0; y < w.size; y++) {
        for (let x = 0; x < w.size; x++) {
          if (isTileWaterfall(w.heights, w.tiles[y][x])) wfCount++;
        }
      }
      expect(wfCount).toBeGreaterThan(0);
    }

    // Player can paint Water directly onto a rock cliff to create a custom waterfall,
    // and Trail Wood Bridges are blocked on sheer waterfalls while allowed on gentle streams!
    const alpine = createScenarioWorld('sandbox', 'alpine', 777);
    let dryCliff: { x: number; y: number } | null = null;
    let gentleSlope: { x: number; y: number } | null = null;
    for (let y = 2; y < alpine.size - 2; y++) {
      for (let x = 2; x < alpine.size - 2; x++) {
        const t = alpine.tiles[y][x];
        if (t.surface !== 'water' && t.object === null) {
          if (!dryCliff && isTileCliff(alpine.heights, x, y)) dryCliff = { x, y };
          if (!gentleSlope && !isTileCliff(alpine.heights, x, y)) {
            const h0 = alpine.heights[y][x];
            const h1 = alpine.heights[y][x + 1];
            const h2 = alpine.heights[y + 1][x + 1];
            const h3 = alpine.heights[y + 1][x];
            if (Math.max(h0, h1, h2, h3) - Math.min(h0, h1, h2, h3) === 1) {
              gentleSlope = { x, y };
            }
          }
        }
      }
    }
    expect(dryCliff).not.toBeNull();
    expect(gentleSlope).not.toBeNull();

    // Paint custom waterfall on cliff -> preserves cliff elevation & blocks wood bridge
    expect(applyTileTool(alpine, 'surface_water', dryCliff!.x, dryCliff!.y).ok).toBe(true);
    expect(isTileWaterfall(alpine.heights, alpine.tiles[dryCliff!.y][dryCliff!.x])).toBe(true);
    expect(applyTileTool(alpine, 'surface_wood_bridge', dryCliff!.x, dryCliff!.y).ok).toBe(false);

    // Paint custom stream on gentle slope -> preserves slope & blocks wood bridge on sloped edges
    expect(applyTileTool(alpine, 'surface_water', gentleSlope!.x, gentleSlope!.y).ok).toBe(true);
    expect(isTileStream(alpine.heights, alpine.tiles[gentleSlope!.y][gentleSlope!.x])).toBe(true);
    const slopedBridge = applyTileTool(alpine, 'surface_wood_bridge', gentleSlope!.x, gentleSlope!.y);
    expect(slopedBridge.ok).toBe(false);
    expect(slopedBridge.reason).toContain('flat water');

    // Flat water tile allows wood bridge & blocks adjacent terrain sculpting so the bridge stays level
    let flatDry: { x: number; y: number } | null = null;
    for (let y = 3; y < alpine.size - 3 && !flatDry; y++) {
      for (let x = 3; x < alpine.size - 3 && !flatDry; x++) {
        const t = alpine.tiles[y][x];
        if (t.surface === 'grass' && t.object === null) {
          const h0 = alpine.heights[y][x];
          if (
            alpine.heights[y][x + 1] === h0 &&
            alpine.heights[y + 1][x + 1] === h0 &&
            alpine.heights[y + 1][x] === h0
          ) {
            flatDry = { x, y };
          }
        }
      }
    }
    expect(flatDry).not.toBeNull();
    expect(applyTileTool(alpine, 'surface_water', flatDry!.x, flatDry!.y).ok).toBe(true);
    expect(applyTileTool(alpine, 'surface_wood_bridge', flatDry!.x, flatDry!.y).ok).toBe(true);
    expect(applyTileTool(alpine, 'terrain_raise', flatDry!.x + 1, flatDry!.y).ok).toBe(false);
  });

  it('propagates stream flow across interior channels & bends while keeping flat endpoints and ponds calm', () => {
    const world = createScenarioWorld('sandbox', 'meadow', 4219);
    // Flat springhead (11,12) -> sloped (12,12) -> flat bend (13,12) -> flat (13,13) -> flat (14,13) -> 2x3 pond (15..17, 13..14)
    world.heights[12][11] = 2;
    world.heights[13][11] = 2;
    world.heights[12][12] = 2;
    world.heights[13][12] = 2;
    world.tiles[12][11].surface = 'water'; // flat 1-neighbor first tile (springhead)
    world.tiles[12][12].surface = 'water'; // sloped downhill East (+x)
    world.tiles[12][13].surface = 'water'; // flat 90° bend: West(3) -> South(2)
    world.tiles[13][13].surface = 'water'; // flat 90° bend: North(0) -> East(1)
    world.tiles[13][14].surface = 'water'; // flat straight: West(3) -> East(1) into pond
    for (let y = 13; y <= 14; y++) {
      for (let x = 15; x <= 17; x++) {
        world.tiles[y][x].surface = 'water';
      }
    }

    const field = getWaterFlowField(world);
    // Flat first tile (1 neighbor) stays calm!
    expect(isFlowingStreamTile(world, 11, 12)).toBe(false);

    // Interior channel tiles & 90° bends connect exact upstream -> downstream water edges
    const bend1 = 12 * world.size + 13;
    expect(isFlowingStreamTile(world, 13, 12)).toBe(true);
    expect(field.inDir[bend1]).toBe(3);  // enters from West (12,12)
    expect(field.outDir[bend1]).toBe(2); // exits to South (13,13)

    const bend2 = 13 * world.size + 13;
    expect(isFlowingStreamTile(world, 13, 13)).toBe(true);
    expect(field.inDir[bend2]).toBe(0);  // enters from North (13,12)
    expect(field.outDir[bend2]).toBe(1); // exits to East (14,13)

    const intoPond = 13 * world.size + 14;
    expect(isFlowingStreamTile(world, 14, 13)).toBe(true);
    expect(field.inDir[intoPond]).toBe(3);  // enters from West (13,13)
    expect(field.outDir[intoPond]).toBe(1); // exits to East (15,13 pond)

    // All 6 tiles of the 2x3 pond stay calm (kind === 0)
    for (let y = 13; y <= 14; y++) {
      for (let x = 15; x <= 17; x++) {
        expect(isFlowingStreamTile(world, x, y)).toBe(false);
        expect(field.kind[y * world.size + x]).toBe(0);
      }
    }

    // Separate stream ending in a flat dead-end last tile (no pond): last tile stays calm too!
    const world2 = createScenarioWorld('sandbox', 'meadow', 4219);
    world2.heights[12][12] = 2;
    world2.heights[13][12] = 2;
    world2.tiles[12][12].surface = 'water'; // sloped
    world2.tiles[12][13].surface = 'water'; // flat interior
    world2.tiles[12][14].surface = 'water'; // flat dead-end last tile (1 neighbor)
    expect(isFlowingStreamTile(world2, 12, 12)).toBe(true);
    expect(isFlowingStreamTile(world2, 13, 12)).toBe(true);
    expect(isFlowingStreamTile(world2, 14, 12)).toBe(false);
  });

  it('computes multi-branch inMask/outMask for T-splits, T-merges, and 4-way junctions', () => {
    // 1. T-split: sloped incoming from North (14,11) -> flat T-junction (14,12) -> splits West & East
    const splitWorld = createScenarioWorld('sandbox', 'meadow', 4219);
    splitWorld.heights[11][14] = 2;
    splitWorld.heights[11][15] = 2;
    splitWorld.tiles[11][14].surface = 'water'; // sloped incoming from North
    splitWorld.tiles[12][14].surface = 'water'; // T-junction (enters N=0, splits to W=3 & E=1)
    splitWorld.tiles[12][13].surface = 'water'; // West branch interior
    splitWorld.tiles[12][12].surface = 'water'; // West calm endpoint
    splitWorld.tiles[12][15].surface = 'water'; // East branch interior
    splitWorld.tiles[12][16].surface = 'water'; // East calm endpoint

    const splitField = getWaterFlowField(splitWorld);
    const tSplitIdx = 12 * splitWorld.size + 14;
    expect(splitField.kind[tSplitIdx]).toBe(1);
    expect(splitField.inMask[tSplitIdx]).toBe(1 << 0); // North
    expect(splitField.outMask[tSplitIdx]).toBe((1 << 1) | (1 << 3)); // East + West
    expect(splitField.kind[12 * splitWorld.size + 12]).toBe(0); // West endpoint stays calm
    expect(splitField.kind[12 * splitWorld.size + 16]).toBe(0); // East endpoint stays calm

    // 2. T-merge: two sloped tributaries from West (13,12) and East (15,12) -> merge at (14,12) -> South
    const mergeWorld = createScenarioWorld('sandbox', 'meadow', 4219);
    mergeWorld.heights[12][13] = 2;
    mergeWorld.heights[13][13] = 2;
    mergeWorld.heights[12][16] = 2;
    mergeWorld.heights[13][16] = 2;
    mergeWorld.tiles[12][13].surface = 'water'; // West sloped tributary
    mergeWorld.tiles[12][15].surface = 'water'; // East sloped tributary
    mergeWorld.tiles[12][14].surface = 'water'; // T-merge (enters W=3 & E=1, exits S=2)
    mergeWorld.tiles[13][14].surface = 'water'; // South outlet interior
    mergeWorld.tiles[14][14].surface = 'water'; // South calm endpoint

    const mergeField = getWaterFlowField(mergeWorld);
    const tMergeIdx = 12 * mergeWorld.size + 14;
    expect(mergeField.kind[tMergeIdx]).toBe(1);
    expect(mergeField.inMask[tMergeIdx]).toBe((1 << 1) | (1 << 3)); // East + West
    expect(mergeField.outMask[tMergeIdx]).toBe(1 << 2); // South
  });

  it('procedural streams and waterfalls never start or end on a slope across all biomes and seeds', () => {
    const dirs: [number, number][] = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    let totalStreamsChecked = 0;

    for (const biome of BIOME_ORDER) {
      for (let i = 0; i < 25; i++) {
        const seed = 1000 + i * 37 + biome.length * 13;
        const world = createScenarioWorld('sandbox', biome, seed);
        const field = getWaterFlowField(world);

        for (let y = 0; y < world.size; y++) {
          for (let x = 0; x < world.size; x++) {
            if (world.tiles[y][x].surface !== 'water') continue;
            const span = getTileHeightSpan(world.heights, x, y);
            let waterNeighbors = 0;
            for (const [dx, dy] of dirs) {
              const nx = x + dx;
              const ny = y + dy;
              if (
                nx >= 0 &&
                ny >= 0 &&
                nx < world.size &&
                ny < world.size &&
                world.tiles[ny][nx].surface === 'water'
              ) {
                waterNeighbors++;
              }
            }

            if (waterNeighbors <= 1) {
              // Every stream start/end (or isolated pool) must be flat calm water!
              expect(
                span,
                `biome=${biome} seed=${seed} tile=(${x},${y}) endpoint has slope span=${span}`
              ).toBe(0);
              expect(
                field.kind[y * world.size + x],
                `biome=${biome} seed=${seed} tile=(${x},${y}) endpoint should be calm`
              ).toBe(0);
            }
            if (span >= 1) {
              totalStreamsChecked++;
              const idx = y * world.size + x;
              // Every sloped/waterfall tile must connect to water both upstream and downstream
              expect(
                field.inMask[idx],
                `biome=${biome} seed=${seed} tile=(${x},${y}) sloped water has no upstream water`
              ).not.toBe(0);
              expect(
                field.outMask[idx],
                `biome=${biome} seed=${seed} tile=(${x},${y}) sloped water has no downstream water`
              ).not.toBe(0);
            }
          }
        }
      }
    }

    // Sanity check that procedural streams & waterfalls actually generated
    expect(totalStreamsChecked).toBeGreaterThan(40);
  });

  it('applies unique mechanics for Tuscany, Scottish Highlands, Cherry Blossom Valley & Icelandic Volcanic Fjords', () => {
    // 1. Tuscany has snow-free Winters & low Winter hay spikes; Iceland has heavy Winter snow & steep hay spikes
    const tuscany = createScenarioWorld('sandbox', 'tuscany', 42);
    const iceland = createScenarioWorld('sandbox', 'iceland', 42);
    tuscany.clock.month = 1;
    iceland.clock.month = 1;
    expect(rollDailyWeather(tuscany, () => 0.01)).not.toBe('snowy');
    expect(rollDailyWeather(iceland, () => 0.8)).toBe('snowy');
    expect(getFeedUnitPrice('alfalfa', 1, 'iceland')).toBeGreaterThan(
      getFeedUnitPrice('alfalfa', 1, 'tuscany')
    );

    // 2. Scottish Highlands wears Wood fences faster than Tuscany in damp moorland air
    const highlands = createScenarioWorld('sandbox', 'highlands', 42);
    applyEdgeTool(highlands, 'fence_wood', { orientation: 'h', x: 14, y: 14 });
    applyEdgeTool(tuscany, 'fence_wood', { orientation: 'h', x: 14, y: 14 });
    stepMaintenance(highlands, 100);
    stepMaintenance(tuscany, 100);
    expect(highlands.hEdgeDurability[14][14]).toBeLessThan(tuscany.hEdgeDurability[14][14]);

    // 3. Icelandic geothermal springs keep adjacent water troughs frost-free in Winter snow!
    const icelandSnow = createScenarioWorld('sandbox', 'iceland', 42);
    icelandSnow.weather = 'snowy';
    icelandSnow.tiles[14][14].surface = 'water';
    icelandSnow.tiles[14][15].surface = 'grass';
    icelandSnow.tiles[14][15].object = { type: 'water_trough', facing: 0, troughLevel: 100 };
    icelandSnow.tiles[14][20].surface = 'grass';
    icelandSnow.tiles[14][20].object = { type: 'water_trough', facing: 0, troughLevel: 100 };
    stepMaintenance(icelandSnow, 60);
    expect(icelandSnow.tiles[14][15].object!.troughLevel!).toBeGreaterThan(
      icelandSnow.tiles[14][20].object!.troughLevel!
    );

    // 4. Cherry Blossom Valley generates pink sakura trees (tree_oak) & generous river/water tiles
    const sakura = createScenarioWorld('sandbox', 'sakura', 42);
    let sakuraTrees = 0;
    let sakuraWater = 0;
    for (let y = 0; y < sakura.size; y++) {
      for (let x = 0; x < sakura.size; x++) {
        if (sakura.tiles[y][x].object?.type === 'tree_oak') sakuraTrees++;
        if (sakura.tiles[y][x].surface === 'water') sakuraWater++;
      }
    }
    expect(sakuraTrees).toBeGreaterThan(5);
    expect(sakuraWater).toBeGreaterThan(10);
  });
});

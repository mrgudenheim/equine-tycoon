import { describe, expect, it } from 'vitest';
import { BIOME_ORDER } from '../config';
import { createScenarioWorld } from '../persistence/scenarios';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { stepMaintenance } from '../systems/maintenance';
import { getFeedUnitPrice } from '../systems/nutrition';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';

describe('6 Playable Biomes: Terrain, Gameplay Modifiers & Persistence', () => {
  it('generates valid terrain, entrance lane, water & save/load preservation for all 6 biomes', () => {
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

    // Find a clear grass tile and place/bulldoze both rock types
    let tx = -1;
    let ty = -1;
    for (let y = 4; y < desert.size - 4 && tx < 0; y++) {
      for (let x = 4; x < desert.size - 4 && tx < 0; x++) {
        const t = desert.tiles[y][x];
        if (t.surface === 'grass' && t.object === null) {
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
});

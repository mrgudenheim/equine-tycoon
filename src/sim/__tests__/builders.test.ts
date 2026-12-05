import { describe, expect, it } from 'vitest';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';

describe('terrain, barn & pasture tile-by-tile builders', () => {
  it('maintains max 1-step elevation difference when sculpting terrain', () => {
    const world = createInitialWorld(16);
    expect(applyTileTool(world, 'terrain_raise', 8, 8).ok).toBe(true);
    expect(applyTileTool(world, 'terrain_raise', 8, 8).ok).toBe(true);
    expect(applyTileTool(world, 'terrain_raise', 8, 8).ok).toBe(true);

    // Every pair of adjacent vertices must differ by <= 1
    for (let vy = 0; vy <= world.size; vy++) {
      for (let vx = 0; vx <= world.size; vx++) {
        if (vx < world.size) {
          expect(Math.abs(world.heights[vy][vx] - world.heights[vy][vx + 1])).toBeLessThanOrEqual(1);
        }
        if (vy < world.size) {
          expect(Math.abs(world.heights[vy][vx] - world.heights[vy + 1][vx])).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('detects custom tile-by-tile barns, enclosure, doors, stalls, and ratings', () => {
    const world = createInitialWorld(20);
    // Lay a 3x2 barn floor at x=10..12, y=10..11
    for (let y = 10; y <= 11; y++) {
      for (let x = 10; x <= 12; x++) {
        expect(applyTileTool(world, 'barn_floor', x, y).ok).toBe(true);
      }
    }

    expect(world.barns.length).toBe(1);
    expect(world.barns[0].enclosed).toBe(false);

    // Enclose perimeter with walls, a window, and a sliding door
    for (let x = 10; x <= 12; x++) {
      expect(applyEdgeTool(world, x === 11 ? 'barn_window' : 'barn_wall', { orientation: 'h', x, y: 10 }).ok).toBe(true);
      expect(applyEdgeTool(world, x === 11 ? 'barn_door' : 'barn_wall', { orientation: 'h', x, y: 12 }).ok).toBe(true);
    }
    for (let y = 10; y <= 11; y++) {
      expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 10, y }).ok).toBe(true);
      expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 13, y }).ok).toBe(true);
    }

    // Place 2 stalls and a hay bin inside
    expect(applyTileTool(world, 'obj_stall', 10, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 12, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_bin', 10, 11).ok).toBe(true);

    const barn = world.barns[0];
    expect(barn.enclosed).toBe(true);
    expect(barn.doorCount).toBe(1);
    expect(barn.windowCount).toBe(1);
    expect(barn.stallCount).toBe(2);
    expect(barn.hasHayBin).toBe(true);
    expect(barn.ratings.comfort).toBeGreaterThanOrEqual(70);

    // Rename barn and verify name persists after adding a tack rack
    barn.name = 'Sunset Stables';
    expect(applyTileTool(world, 'obj_tack_rack', 12, 11).ok).toBe(true);
    expect(world.barns[0].name).toBe('Sunset Stables');
    expect(world.barns[0].hasTackRack).toBe(true);

    // Bulldozing one perimeter wall marks barn unenclosed
    expect(applyEdgeTool(world, 'bulldoze', { orientation: 'h', x: 10, y: 10 }).ok).toBe(true);
    expect(world.barns[0].enclosed).toBe(false);
  });

  it('detects enclosed fenced pastures, splits on interior fence, and dissolves when opened', () => {
    const world = createInitialWorld(24);
    // Enclose a 4x3 grass pasture at x=14..17, y=12..14 (12 tiles -> capacity 3)
    for (let x = 14; x <= 17; x++) {
      expect(applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 12 }).ok).toBe(true);
      expect(
        applyEdgeTool(world, x === 15 ? 'pasture_gate' : 'fence_white', { orientation: 'h', x, y: 15 }).ok
      ).toBe(true);
    }
    for (let y = 12; y <= 14; y++) {
      expect(applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 14, y }).ok).toBe(true);
      expect(applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 18, y }).ok).toBe(true);
    }

    expect(world.pastures.length).toBe(1);
    expect(world.pastures[0].tileCount).toBe(12);
    expect(world.pastures[0].capacity).toBe(3);
    expect(world.pastures[0].gateCount).toBe(1);

    // Place a water trough inside -> safety rating increases
    const safetyBefore = world.pastures[0].ratings.safety;
    expect(applyTileTool(world, 'obj_water_trough', 15, 13).ok).toBe(true);
    expect(world.pastures[0].waterTroughCount).toBe(1);
    expect(world.pastures[0].ratings.safety).toBeGreaterThan(safetyBefore);

    // Split the 4x3 pasture into two 2x3 (6-tile) pastures with a central fence
    for (let y = 12; y <= 14; y++) {
      expect(applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 16, y }).ok).toBe(true);
    }
    expect(world.pastures.length).toBe(2);
    expect(world.pastures.map((p) => p.tileCount).sort()).toEqual([6, 6]);

    // Bulldoze an outer fence on the left pasture -> it leaks to open countryside and dissolves
    expect(applyEdgeTool(world, 'bulldoze', { orientation: 'v', x: 14, y: 12 }).ok).toBe(true);
    expect(world.pastures.length).toBe(1);
  });

  it('round-trips world state cleanly through JSON serialization', () => {
    const world = createInitialWorld(20);
    for (let x = 10; x <= 11; x++) {
      applyTileTool(world, 'barn_floor', x, 10);
      applyTileTool(world, 'barn_floor', x, 11);
      applyEdgeTool(world, 'barn_wall', { orientation: 'h', x, y: 10 });
      applyEdgeTool(world, x === 10 ? 'barn_door' : 'barn_wall', { orientation: 'h', x, y: 12 });
    }
    applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 10, y: 10 });
    applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 10, y: 11 });
    applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 12, y: 10 });
    applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 12, y: 11 });
    applyTileTool(world, 'obj_stall', 11, 10);
    world.barns[0].name = 'Golden Oak Barn';

    const raw = serializeWorld(world);
    const restored = deserializeWorld(raw);

    expect(restored.cash).toBe(world.cash);
    expect(restored.barns.length).toBe(1);
    expect(restored.barns[0].name).toBe('Golden Oak Barn');
    expect(restored.barns[0].enclosed).toBe(true);
    expect(restored.barns[0].stallCount).toBe(1);
  });
});

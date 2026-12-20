import { describe, expect, it } from 'vitest';
import { getObjectDisplayName } from '../config';
import {
  deleteSaveSlot,
  deserializeWorld,
  listSaveSlots,
  loadWorldFromSlot,
  renameSaveSlot,
  saveWorldToSlot,
  serializeWorld,
} from '../persistence/serializer';
import { countMaintenanceSheds, getTractorCapacity } from '../systems/maintenance';
import { findPath } from '../systems/pathfinding';
import { isGrandstandAccessible, isMaintenanceShedFrontClear } from '../world/accessRules';
import { isStallAccessible } from '../world/barnBuilder';
import { recomputePastures } from '../world/pastureBuilder';
import {
  applyEdgeTool,
  applyRectBuild,
  applyTileTool,
  planRectBuild,
  rotateTileObject,
} from '../world/buildActions';
import { createInitialWorld, getEdge, isTileCliff } from '../world/tileGrid';

describe('terrain, barn & pasture tile-by-tile builders', () => {
  it('maintains max 1-step elevation difference when sculpting terrain', () => {
    const world = createInitialWorld(16);
    expect(applyTileTool(world, 'terrain_raise', 8, 8).ok).toBe(true);
    expect(applyTileTool(world, 'terrain_raise', 8, 8).ok).toBe(true);
    expect(applyTileTool(world, 'terrain_raise', 8, 8).ok).toBe(true);

    // Every pair of adjacent vertices must differ by <= 1 in Smooth mode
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

    // Raising in Sheer Cliff mode (maxStep = 3) creates sheer rock cliff walls around the plateau
    const cliffWorld = createInitialWorld(16, 'meadow', 4219);
    expect(applyTileTool(cliffWorld, 'terrain_raise', 8, 8, 0, 3).ok).toBe(true);
    expect(applyTileTool(cliffWorld, 'terrain_raise', 8, 8, 0, 3).ok).toBe(true);
    expect(isTileCliff(cliffWorld.heights, 7, 8)).toBe(true);
    expect(isTileCliff(cliffWorld.heights, 9, 8)).toBe(true);
    // Flatten smoothly grades a sheer cliff face back down
    expect(applyTileTool(cliffWorld, 'terrain_flatten', 7, 8).ok).toBe(true);
    expect(isTileCliff(cliffWorld.heights, 7, 8)).toBe(false);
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

  it('supports Quick Barn and Quick Pasture drag-region builders with centered door/gate & validation', () => {
    const world = createInitialWorld(24);
    // Ensure a clean flat grass patch at x=10..17, y=7..9 for deterministic testing
    for (let vy = 7; vy <= 10; vy++) {
      for (let vx = 10; vx <= 18; vx++) {
        world.heights[vy][vx] = 0;
      }
    }
    for (let y = 7; y <= 9; y++) {
      for (let x = 10; x <= 17; x++) {
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    const startCash = world.cash;

    // 1. Quick Barn rejects 1x3 (too narrow)
    expect(planRectBuild(world, 'barn_rect', { x: 10, y: 7 }, { x: 10, y: 9 }).ok).toBe(false);

    // Build a 4x3 Quick Barn at x=10..13, y=7..9
    const barnRes = applyRectBuild(world, 'barn_rect', { x: 10, y: 7 }, { x: 13, y: 9 }, 'fence_wood', 0);
    expect(barnRes.ok).toBe(true);
    expect(world.barns.length).toBe(1);
    expect(world.barns[0].enclosed).toBe(true);
    expect(world.barns[0].tiles.length).toBe(12);
    expect(world.barns[0].doorCount).toBe(1);
    // Centered south edge (x=11, y=10) has the auto-placed Sliding Barn Door
    expect(getEdge(world, { orientation: 'h', x: 11, y: 10 })).toBe('barn_door');
    expect(world.cash).toBe(startCash - barnRes.cost);

    // 2. Quick Pasture adjacent to the barn's east wall (x=14..17, y=7..9) preserves barn walls & adds 1 gate
    const pastureRes = applyRectBuild(
      world,
      'pasture_rect',
      { x: 14, y: 7 },
      { x: 17, y: 9 },
      'fence_white',
      0
    );
    expect(pastureRes.ok).toBe(true);
    expect(world.pastures.length).toBe(1);
    expect(world.pastures[0].tileCount).toBe(12);
    expect(world.pastures[0].capacity).toBe(3);
    expect(world.pastures[0].gateCount).toBe(1);
    // Barn east wall at v(14, 7..9) must remain barn_wall (not overwritten by white fence)
    expect(getEdge(world, { orientation: 'v', x: 14, y: 7 })).toBe('barn_wall');
    expect(getEdge(world, { orientation: 'h', x: 15, y: 10 })).toBe('pasture_gate');
    expect(getEdge(world, { orientation: 'h', x: 14, y: 7 })).toBe('fence_white');
    // Barn remains enclosed
    expect(world.barns[0].enclosed).toBe(true);

    // 3. Quick Pasture rejects < 4 tiles
    expect(planRectBuild(world, 'pasture_rect', { x: 4, y: 4 }, { x: 5, y: 4 }).ok).toBe(false);
  });

  it('enforces barn aisleway rules for directional stall access and interior fixtures', () => {
    const world = createInitialWorld(24);
    world.cash = 50000;
    for (let vy = 7; vy <= 12; vy++) {
      for (let vx = 8; vx <= 14; vx++) {
        world.heights[vy][vx] = 0;
      }
    }
    for (let y = 7; y <= 11; y++) {
      for (let x = 8; x <= 13; x++) {
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // Build a 4x3 Quick Barn at x=9..12, y=8..10 (door on south edge h(10, 11))
    expect(applyRectBuild(world, 'barn_rect', { x: 9, y: 8 }, { x: 12, y: 10 }, 'fence_wood', 0).ok).toBe(
      true
    );
    const outsideDoor = { x: 10, y: 11 };

    // 1. Place a stall at (9, 8) facing NORTH (2 -> into the north barn wall): must be blocked!
    expect(applyTileTool(world, 'obj_stall', 9, 8, 2).ok).toBe(true);
    expect(world.barns[0].accessibleStallCount).toBe(0);
    expect(world.barns[0].blockedStallCount).toBe(1);
    expect(isStallAccessible(world, 9, 8)).toBe(false);
    expect(findPath(world, outsideDoor, { x: 9, y: 8 })).toBeNull();

    // 2. Rotate stall twice (2 -> 3 East into open aisle (10,8)): now accessible!
    expect(rotateTileObject(world, 9, 8, 1).ok).toBe(true);
    expect(world.tiles[8][9].object?.facing).toBe(3);
    expect(world.barns[0].accessibleStallCount).toBe(1);
    expect(world.barns[0].blockedStallCount).toBe(0);
    expect(isStallAccessible(world, 9, 8)).toBe(true);
    const pathToEastStall = findPath(world, outsideDoor, { x: 9, y: 8 });
    expect(pathToEastStall).not.toBeNull();
    // Second-to-last step MUST be the open aisle tile (10, 8) directly in front of the East-facing stall!
    expect(pathToEastStall![pathToEastStall!.length - 2]).toEqual({ x: 10, y: 8 });

    // 3. Place a Hay Bin directly in front of the stall at (10, 8) -> blocks the stall!
    expect(applyTileTool(world, 'obj_hay_bin', 10, 8).ok).toBe(true);
    expect(world.barns[0].blockedStallCount).toBe(1);
    expect(isStallAccessible(world, 9, 8)).toBe(false);
    expect(findPath(world, outsideDoor, { x: 9, y: 8 })).toBeNull();

    // 4. Rotate stall at (9, 8) to face SOUTH (0 -> into open aisle tile (9, 9)): accessible again!
    expect(rotateTileObject(world, 9, 8, 1).ok).toBe(true);
    expect(world.tiles[8][9].object?.facing).toBe(0);
    expect(world.barns[0].accessibleStallCount).toBe(1);
    expect(world.barns[0].blockedStallCount).toBe(0);
    const pathToSouthStall = findPath(world, outsideDoor, { x: 9, y: 8 });
    expect(pathToSouthStall).not.toBeNull();
    expect(pathToSouthStall![pathToSouthStall!.length - 2]).toEqual({ x: 9, y: 9 });

    // 5. Wall off a Tack Rack at (12, 8) with a Wash Bay at (11, 8) and a Hay Bin at (12, 9) -> fixture blocked!
    expect(applyTileTool(world, 'obj_tack_rack', 12, 8).ok).toBe(true);
    expect(applyTileTool(world, 'obj_wash_bay', 11, 8).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_bin', 12, 9).ok).toBe(true);
    expect(world.barns[0].blockedFixtureCount).toBe(1);
    expect(findPath(world, outsideDoor, { x: 12, y: 8 })).toBeNull();
  });

  it('prevents natural scenery on paths, auto-clears wildflowers under new paths, and keeps curb props allowed', () => {
    const world = createInitialWorld(20, 'meadow', 404);
    for (let y = 5; y <= 8; y++) {
      for (let x = 5; x <= 9; x++) {
        world.tiles[y][x].object = null;
        world.tiles[y][x].surface = 'grass';
        world.heights[y][x] = 1;
        world.heights[y][x + 1] = 1;
        world.heights[y + 1][x] = 1;
        world.heights[y + 1][x + 1] = 1;
      }
    }

    // Lay a cobblestone path and confirm flowers/trees/boulders are rejected, while benches are allowed
    expect(applyTileTool(world, 'path_cobble', 6, 6).ok).toBe(true);
    expect(applyTileTool(world, 'obj_flowers', 6, 6).ok).toBe(false);
    expect(applyTileTool(world, 'obj_tree_oak', 6, 6).ok).toBe(false);
    expect(applyTileTool(world, 'obj_rock_boulder', 6, 6).ok).toBe(false);
    expect(applyTileTool(world, 'obj_bench', 6, 6).ok).toBe(true);

    // Painting a path over wildflowers automatically clears the flowers
    expect(applyTileTool(world, 'obj_flowers', 7, 6).ok).toBe(true);
    expect(world.tiles[6][7].object?.type).toBe('flowers');
    expect(applyTileTool(world, 'path_gravel', 7, 6).ok).toBe(true);
    expect(world.tiles[6][7].surface).toBe('path_gravel');
    expect(world.tiles[6][7].object).toBeNull();

    // Painting a path over trees or boulders is blocked until cleared
    expect(applyTileTool(world, 'obj_tree_oak', 8, 6).ok).toBe(true);
    expect(applyTileTool(world, 'path_gravel', 8, 6).ok).toBe(false);
    expect(applyTileTool(world, 'obj_rock_boulder', 9, 6).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 9, 6).ok).toBe(false);
  });

  it('scales pasture Run-In Shelter (1 per 3) and Hay Feeder (1 per 4) ratings & warnings with herd size', () => {
    const world = createInitialWorld(24, 'meadow', 505);
    world.cash = 100000;
    // Build a 6x4 (24-tile, capacity 6) enclosed grass pasture with 1 gate, 1 waterer, 1 shelter, 1 hay feeder
    for (let y = 8; y <= 11; y++) {
      for (let x = 8; x <= 13; x++) {
        world.tiles[y][x].object = null;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].grazingHealth = 100;
        world.tiles[y][x].manure = 0;
        world.heights[y][x] = 1;
        world.heights[y][x + 1] = 1;
        world.heights[y + 1][x] = 1;
        world.heights[y + 1][x + 1] = 1;
      }
    }
    for (let x = 8; x <= 13; x++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 8 });
      applyEdgeTool(world, x === 10 ? 'pasture_gate' : 'fence_white', { orientation: 'h', x, y: 12 });
    }
    for (let y = 8; y <= 11; y++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 8, y });
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 14, y });
    }
    expect(applyTileTool(world, 'obj_auto_waterer', 8, 8).ok).toBe(true);
    expect(applyTileTool(world, 'obj_run_in_shed', 9, 8).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_feeder', 10, 8).ok).toBe(true);

    const pasture = world.pastures[0];
    expect(pasture).toBeDefined();
    expect(pasture.capacity).toBe(6);

    // Helper to populate N horses assigned to this pasture
    const assignHerdSize = (n: number) => {
      world.horses = Array.from({ length: n }, (_, i) => ({
        id: `h_${i}`,
        assignedPastureId: pasture.id,
        assignedStall: null,
        needs: { happiness: 85, health: 90 },
      })) as typeof world.horses;
      recomputePastures(world);
    };

    // 3 horses -> 1 shelter & 1 feeder provide 100% coverage (no crowding warnings)
    assignHerdSize(3);
    const p3 = world.pastures[0];
    expect(p3.ratings.safety).toBe(100);
    expect(p3.ratings.grassQuality).toBe(100);
    expect(p3.warnings.some((w) => w.includes('Crowded'))).toBe(false);

    // 4 horses -> shelter becomes crowded (1 per 3), while 1 hay feeder still covers all 4!
    assignHerdSize(4);
    const p4 = world.pastures[0];
    expect(p4.ratings.safety).toBeLessThan(p3.ratings.safety);
    expect(p4.ratings.grassQuality).toBe(100);
    expect(p4.warnings.some((w) => w.includes('Crowded shelter'))).toBe(true);
    expect(p4.warnings.some((w) => w.includes('Crowded hay feeder'))).toBe(false);

    // 5 horses -> exceeds 4-horse hay feeder threshold too -> both crowded!
    assignHerdSize(5);
    const p5Crowded = world.pastures[0];
    expect(p5Crowded.ratings.safety).toBeLessThan(p3.ratings.safety);
    expect(p5Crowded.ratings.grassQuality).toBeLessThan(p3.ratings.grassQuality);
    expect(p5Crowded.warnings.some((w) => w.includes('Crowded shelter'))).toBe(true);
    expect(p5Crowded.warnings.some((w) => w.includes('Crowded hay feeder'))).toBe(true);

    // Add 2nd Run-In Shelter + 2nd Hay Feeder -> restores 100% ratings & clears both crowding warnings!
    expect(applyTileTool(world, 'obj_run_in_shed', 11, 8).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_feeder', 12, 8).ok).toBe(true);
    const p5Full = world.pastures[0];
    expect(p5Full.ratings.safety).toBe(100);
    expect(p5Full.ratings.grassQuality).toBe(100);
    expect(p5Full.warnings.some((w) => w.includes('Crowded'))).toBe(false);
  });

  it('blocks A* pathfinding across shrubs, trees, rocks, and both tiles of 2x1 grandstands', () => {
    const world = createInitialWorld(20);
    // Flatten & clear a 12x12 test yard
    for (let y = 3; y <= 14; y++) {
      for (let x = 3; x <= 14; x++) {
        world.heights[y][x] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    const obstacleTools = [
      'obj_tree_oak',
      'obj_tree_pine',
      'obj_shrub_meadow',
      'obj_shrub_flowering',
      'obj_rock_boulder',
      'obj_rock_outcrop',
    ] as const;

    // Place a vertical barrier of all 6 natural obstacles along x = 8, y = 5..10
    obstacleTools.forEach((tool, idx) => {
      const ty = 5 + idx;
      expect(applyTileTool(world, tool, 8, ty).ok).toBe(true);
      // Cannot path directly onto any natural obstacle
      expect(findPath(world, { x: 6, y: ty }, { x: 8, y: ty })).toBeNull();
    });

    // Place a 2x1 Grandstand at (8, 11) with facing 1 -> occupies (8, 11) and (8, 12)
    expect(applyTileTool(world, 'obj_grandstand', 8, 11, 1).ok).toBe(true);
    expect(findPath(world, { x: 6, y: 11 }, { x: 8, y: 11 })).toBeNull();
    expect(findPath(world, { x: 6, y: 12 }, { x: 8, y: 12 })).toBeNull();

    // Path from west (6, 8) to east (10, 8) must detour cleanly around the entire obstacle wall!
    const detour = findPath(world, { x: 6, y: 8 }, { x: 10, y: 8 });
    expect(detour).not.toBeNull();
    expect(detour!.length).toBeGreaterThan(4);
    for (const step of detour!) {
      expect(world.tiles[step.y][step.x].object).toBeNull();
    }

    // Meanwhile flowers remain passable so manicured flower beds don't trap paths
    expect(applyTileTool(world, 'obj_flowers', 7, 8).ok).toBe(true);
    expect(findPath(world, { x: 6, y: 8 }, { x: 7, y: 8 })).not.toBeNull();
  });

  it('requires an open directional entrance tile for Run-In Shelters in pastures and pathfinding', () => {
    const world = createInitialWorld(20);
    for (let y = 5; y <= 12; y++) {
      for (let x = 5; x <= 12; x++) {
        world.heights[y][x] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    // Enclose a 4x4 pasture (x: 6..9, y: 6..9) with a gate on the south wall
    for (let x = 6; x <= 9; x++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 6 });
      applyEdgeTool(world, x === 7 ? 'pasture_gate' : 'fence_white', { orientation: 'h', x, y: 10 });
    }
    for (let y = 6; y <= 9; y++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 6, y });
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 10, y });
    }

    // Place Run-In Shelter at north-west corner (7, 6) facing North (2) -> directly into north fence!
    expect(applyTileTool(world, 'obj_run_in_shed', 7, 6, 2).ok).toBe(true);
    const pBlockedFence = world.pastures[0];
    expect(pBlockedFence.shelterCount).toBe(0);
    expect(pBlockedFence.blockedShelterCount).toBe(1);
    expect(pBlockedFence.blockedTiles).toEqual([{ x: 7, y: 6 }]);
    expect(pBlockedFence.warnings.some((w) => w.includes('run-in shelter'))).toBe(true);

    // Pathfinding from inside pasture (7, 7) cannot enter shelter from behind (north-facing back wall)
    expect(findPath(world, { x: 7, y: 7 }, { x: 7, y: 6 })).toBeNull();

    // Rotate shelter to face South (0) -> opens onto clear pasture tile (7, 7)!
    world.tiles[6][7].object!.facing = 0;
    recomputePastures(world);
    const pClear = world.pastures[0];
    expect(pClear.shelterCount).toBe(1);
    expect(pClear.blockedShelterCount).toBe(0);
    expect(pClear.blockedTiles).toEqual([]);

    // Pathfinding now enters cleanly from South (7, 7) -> (7, 6), and never cuts through from West (6, 6) -> East (8, 6)
    const enterPath = findPath(world, { x: 7, y: 8 }, { x: 7, y: 6 });
    expect(enterPath).not.toBeNull();
    expect(enterPath![enterPath!.length - 2]).toEqual({ x: 7, y: 7 });
    const aroundPath = findPath(world, { x: 6, y: 6 }, { x: 8, y: 6 });
    expect(aroundPath).not.toBeNull();
    expect(aroundPath!.some((c) => c.x === 7 && c.y === 6)).toBe(false);

    // Blocking the front entrance tile (7, 7) with a hay feeder marks the shelter blocked again!
    expect(applyTileTool(world, 'obj_hay_feeder', 7, 7).ok).toBe(true);
    expect(world.pastures[0].shelterCount).toBe(0);
    expect(world.pastures[0].blockedShelterCount).toBe(1);
  });

  it('requires at least one adjacent reachable empty tile for hay feeders, waterers, wash bays, tack racks, and hay bins', () => {
    const world = createInitialWorld(22);
    for (let y = 4; y <= 15; y++) {
      for (let x = 4; x <= 17; x++) {
        world.heights[y][x] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // 1. Barn (x: 5..7, y: 5..7) with door on south edge of (6, 7)
    for (let y = 5; y <= 7; y++) {
      for (let x = 5; x <= 7; x++) {
        expect(applyTileTool(world, 'barn_floor', x, y).ok).toBe(true);
      }
    }
    for (let x = 5; x <= 7; x++) {
      applyEdgeTool(world, 'barn_wall', { orientation: 'h', x, y: 5 });
      applyEdgeTool(world, x === 6 ? 'barn_door' : 'barn_wall', { orientation: 'h', x, y: 8 });
    }
    for (let y = 5; y <= 7; y++) {
      applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 5, y });
      applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 8, y });
    }

    // Put hay_bin (5,5), tack_rack (6,5), wash_bay (7,5) in back row, then wall them off behind 3 stalls across y=6!
    expect(applyTileTool(world, 'obj_hay_bin', 5, 5).ok).toBe(true);
    expect(applyTileTool(world, 'obj_tack_rack', 6, 5).ok).toBe(true);
    expect(applyTileTool(world, 'obj_wash_bay', 7, 5).ok).toBe(true);
    expect(world.barns[0].hasHayBin).toBe(true);
    expect(world.barns[0].hasTackRack).toBe(true);
    expect(world.barns[0].hasWashBay).toBe(true);

    // Block the entire middle row y=6 with stalls -> back row has zero adjacent reachable empty tiles!
    expect(applyTileTool(world, 'obj_stall', 5, 6, 0).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 6, 6, 0).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 7, 6, 0).ok).toBe(true);
    expect(world.barns[0].hasHayBin).toBe(false);
    expect(world.barns[0].hasTackRack).toBe(false);
    expect(world.barns[0].hasWashBay).toBe(false);
    expect(world.barns[0].blockedFixtureCount).toBe(3);

    // Remove middle stall (6, 6) -> opens aisle to (6, 5) tack_rack only; (5,5) & (7,5) stay boxed in!
    expect(applyTileTool(world, 'bulldoze', 6, 6).ok).toBe(true);
    expect(world.barns[0].hasTackRack).toBe(true);
    expect(world.barns[0].hasHayBin).toBe(false);
    expect(world.barns[0].hasWashBay).toBe(false);
    expect(world.barns[0].blockedFixtureCount).toBe(2);

    // 2. Pasture (x: 11..14, y: 5..8) with gate on south edge of (12, 8)
    for (let x = 11; x <= 14; x++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 5 });
      applyEdgeTool(world, x === 12 ? 'pasture_gate' : 'fence_white', { orientation: 'h', x, y: 9 });
    }
    for (let y = 5; y <= 8; y++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 11, y });
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 15, y });
    }

    // Place water_trough (11,5), auto_waterer (12,5), hay_feeder (13,5) in top row
    expect(applyTileTool(world, 'obj_water_trough', 11, 5).ok).toBe(true);
    expect(applyTileTool(world, 'obj_auto_waterer', 12, 5).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_feeder', 13, 5).ok).toBe(true);
    expect(world.pastures[0].waterTroughCount).toBe(2);
    expect(world.pastures[0].hayFeederCount).toBe(1);
    expect(world.pastures[0].blockedFixtureCount).toBe(0);

    // Wall off all 3 fixtures behind rocks/trees on row y=6 + (14,5) -> zero adjacent reachable empty tiles!
    expect(applyTileTool(world, 'obj_rock_boulder', 11, 6).ok).toBe(true);
    expect(applyTileTool(world, 'obj_rock_boulder', 12, 6).ok).toBe(true);
    expect(applyTileTool(world, 'obj_rock_boulder', 13, 6).ok).toBe(true);
    expect(applyTileTool(world, 'obj_rock_boulder', 14, 5).ok).toBe(true);
    expect(world.pastures[0].waterTroughCount).toBe(0);
    expect(world.pastures[0].hayFeederCount).toBe(0);
    expect(world.pastures[0].blockedFixtureCount).toBe(3);
    expect(world.pastures[0].warnings.some((w) => w.includes('pasture fixture'))).toBe(true);

    // Cannot walk through a hay_feeder as a corridor, only approach it as goal when adjacent tile is clear
    expect(applyTileTool(world, 'bulldoze', 13, 6).ok).toBe(true);
    expect(world.pastures[0].hayFeederCount).toBe(1);
    expect(world.pastures[0].waterTroughCount).toBe(0);
    expect(findPath(world, { x: 12, y: 8 }, { x: 13, y: 5 })).not.toBeNull();
    expect(findPath(world, { x: 12, y: 8 }, { x: 12, y: 5 })).toBeNull();
  });

  it('requires a clear utility door tile for Maintenance Sheds and front-or-side access for Grandstands', () => {
    const world = createInitialWorld(22);
    for (let y = 4; y <= 15; y++) {
      for (let x = 4; x <= 16; x++) {
        world.heights[y][x] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // 1. Maintenance Shed at (7, 7) facing South (0) -> door opens onto (7, 8), and shed itself blocks pathfinding
    expect(applyTileTool(world, 'obj_maintenance_shed', 7, 7, 0).ok).toBe(true);
    expect(findPath(world, { x: 5, y: 7 }, { x: 7, y: 7 })).toBeNull();
    expect(isMaintenanceShedFrontClear(world, 7, 7, 0)).toBe(true);
    expect(countMaintenanceSheds(world)).toBe(1);
    expect(getTractorCapacity(world)).toBe(2);

    // Blocking (7, 8) with a boulder disables tractor capacity until rotated or cleared!
    expect(applyTileTool(world, 'obj_rock_boulder', 7, 8).ok).toBe(true);
    expect(isMaintenanceShedFrontClear(world, 7, 7, 0)).toBe(false);
    expect(countMaintenanceSheds(world)).toBe(0);
    expect(getTractorCapacity(world)).toBe(0);

    // Rotating the shed 90° West (facing 1 -> door opens onto clear (6, 7)) restores capacity immediately!
    expect(rotateTileObject(world, 7, 7, 1).ok).toBe(true);
    expect(countMaintenanceSheds(world)).toBe(1);
    expect(getTractorCapacity(world)).toBe(2);

    // 2. Build a 3x3 Arena (x: 11..13, y: 8..10) and place a 2x1 Grandstand right along its north rail
    for (let y = 8; y <= 10; y++) {
      for (let x = 11; x <= 13; x++) {
        expect(applyTileTool(world, 'surface_sand', x, y).ok).toBe(true);
      }
    }
    for (let x = 11; x <= 13; x++) {
      applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 8 });
      applyEdgeTool(world, x === 12 ? 'arena_gate' : 'arena_rail', { orientation: 'h', x, y: 11 });
    }
    for (let y = 8; y <= 10; y++) {
      applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 11, y });
      applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 14, y });
    }

    // Grandstand at (11, 7) facing South (0) -> footprint (11, 7)-(12, 7), front edge is the arena rail,
    // BUT both side ends (10, 7) and (13, 7) are open -> still accessible & linked!
    expect(applyTileTool(world, 'obj_grandstand', 11, 7, 0).ok).toBe(true);
    expect(isGrandstandAccessible(world, 11, 7, 0)).toBe(true);
    expect(world.arenas[0].linkedGrandstands).toBe(1);

    // Block BOTH side ends (10, 7) and (13, 7) -> even though north back (11, 6)-(12, 6) is open,
    // the grandstand has NO front or side entry -> inaccessible & unlinked!
    expect(applyTileTool(world, 'obj_tree_oak', 10, 7).ok).toBe(true);
    expect(applyTileTool(world, 'obj_tree_oak', 13, 7).ok).toBe(true);
    expect(isGrandstandAccessible(world, 11, 7, 0)).toBe(false);
    expect(world.arenas[0].linkedGrandstands).toBe(0);

    // Clear one side end (10, 7) -> grandstand becomes accessible & linked again!
    expect(applyTileTool(world, 'bulldoze', 10, 7).ok).toBe(true);
    expect(isGrandstandAccessible(world, 11, 7, 0)).toBe(true);
    expect(world.arenas[0].linkedGrandstands).toBe(1);
  });

  it('builds Quick Arenas with sand/fiber-sand footing and Empty, Dressage, or Jumping presets', () => {
    const world = createInitialWorld(28, 'meadow', 909);
    world.cash = 100000;
    for (let y = 4; y <= 22; y++) {
      for (let x = 4; x <= 22; x++) {
        world.heights[y][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // 1. Dressage quick arena (5x5, fiber_sand)
    const dPlan = planRectBuild(world, 'arena_rect', { x: 5, y: 5 }, { x: 9, y: 9 }, 'fence_wood', 0, {
      footing: 'fiber_sand',
      preset: 'dressage',
    });
    expect(dPlan.ok).toBe(true);
    expect(dPlan.objects && dPlan.objects.length).toBeGreaterThanOrEqual(4);
    expect(
      applyRectBuild(world, 'arena_rect', { x: 5, y: 5 }, { x: 9, y: 9 }, 'fence_wood', 0, {
        footing: 'fiber_sand',
        preset: 'dressage',
      }).ok
    ).toBe(true);
    expect(world.arenas.some((a) => a.kind === 'dressage' && a.hasFiberSand)).toBe(true);

    // 2. Jumping quick arena (5x5, sand)
    expect(
      applyRectBuild(world, 'arena_rect', { x: 12, y: 5 }, { x: 16, y: 9 }, 'fence_wood', 0, {
        footing: 'sand',
        preset: 'jumping',
      }).ok
    ).toBe(true);
    expect(world.arenas.some((a) => a.kind === 'jumping' && a.jumpSequence.length >= 1)).toBe(true);
  });

  it('auto-places wood bridges when dragging bridle or visitor paths over flat water', () => {
    const world = createInitialWorld(18, 'meadow', 910);
    world.cash = 20000;
    for (let y = 6; y <= 10; y++) {
      for (let x = 6; x <= 10; x++) {
        world.heights[y][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    // Paint a water tile at (8, 8)
    expect(applyTileTool(world, 'surface_water', 8, 8).ok).toBe(true);
    expect(world.tiles[8][8].surface).toBe('water');

    // Dragging bridle trail onto water converts it cleanly into a wood bridge (not dirt/trail!)
    expect(applyTileTool(world, 'surface_bridle_trail', 8, 8).ok).toBe(true);
    expect(world.tiles[8][8].surface).toBe('wood_bridge');

    // Same for gravel path over water
    expect(applyTileTool(world, 'surface_water', 9, 8).ok).toBe(true);
    expect(applyTileTool(world, 'path_gravel', 9, 8).ok).toBe(true);
    expect(world.tiles[8][9].surface).toBe('wood_bridge');
  });

  it('supports multiple named save slots and displays hay_bin as Hay Storage', () => {
    expect(getObjectDisplayName('hay_bin')).toBe('Hay Storage');

    // Mock localStorage in Node test env if absent
    const store = new Map<string, string>();
    const prevLS = (globalThis as { localStorage?: Storage }).localStorage;
    if (!prevLS) {
      (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      };
    }

    try {
      const w1 = createInitialWorld(16, 'meadow', 111);
      w1.cash = 12345;
      const w2 = createInitialWorld(16, 'desert', 222);
      w2.cash = 54321;

      expect(saveWorldToSlot('slot_1', w1, 'Meadow Farm')).toBe(true);
      expect(saveWorldToSlot('slot_2', w2, 'Red Rock Ranch')).toBe(true);
      expect(saveWorldToSlot('autosave', w1)).toBe(true);

      const slots = listSaveSlots();
      expect(slots.some((s) => s.id === 'slot_1' && s.name === 'Meadow Farm')).toBe(true);
      expect(slots.some((s) => s.id === 'slot_2' && s.name === 'Red Rock Ranch')).toBe(true);
      expect(slots.some((s) => s.id === 'autosave')).toBe(true);

      renameSaveSlot('slot_1', 'Golden Meadow');
      expect(listSaveSlots().find((s) => s.id === 'slot_1')?.name).toBe('Golden Meadow');

      const loaded2 = loadWorldFromSlot('slot_2');
      expect(loaded2?.cash).toBe(54321);
      expect(loaded2?.biome).toBe('desert');

      deleteSaveSlot('slot_2');
      expect(loadWorldFromSlot('slot_2')).toBeNull();
    } finally {
      if (!prevLS) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it('attaches Quick Barn door, Quick Pasture gate, and Quick Arena gate to a bordering path', () => {
    const world = createInitialWorld(24, 'meadow', 920);
    world.cash = 100000;
    for (let y = 3; y <= 20; y++) {
      for (let x = 3; x <= 20; x++) {
        world.heights[y][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // 1. Quick Barn at (6..8, 6..8) with a single gravel path stub bordering its East side at (9, 6)
    // Even with cameraRotation = 0 (default South), door must attach to East edge (v, 9, 6)!
    expect(applyTileTool(world, 'path_gravel', 9, 6).ok).toBe(true);
    const barnPlan = planRectBuild(world, 'barn_rect', { x: 6, y: 6 }, { x: 8, y: 8 }, 'fence_wood', 0);
    expect(barnPlan.ok).toBe(true);
    const barnDoor = barnPlan.edges.find((e) => e.type === 'barn_door');
    expect(barnDoor?.edge).toEqual({ orientation: 'v', x: 9, y: 6 });

    // 2. Quick Pasture at (12..14, 6..8) with a cobblestone path running along its North side (y = 5)
    for (let x = 12; x <= 14; x++) {
      expect(applyTileTool(world, 'path_cobble', x, 5).ok).toBe(true);
    }
    const pasturePlan = planRectBuild(world, 'pasture_rect', { x: 12, y: 6 }, { x: 14, y: 8 }, 'fence_wood', 0);
    expect(pasturePlan.ok).toBe(true);
    const pastureGate = pasturePlan.edges.find((e) => e.type === 'pasture_gate');
    // Centered along the bordering North path -> (h, 13, 6)
    expect(pastureGate?.edge).toEqual({ orientation: 'h', x: 13, y: 6 });

    // 3. Quick Arena at (6..9, 13..16) with a bridle trail bordering its West side at (5, 16)
    expect(applyTileTool(world, 'surface_bridle_trail', 5, 16).ok).toBe(true);
    const arenaPlan = planRectBuild(
      world,
      'arena_rect',
      { x: 6, y: 13 },
      { x: 9, y: 16 },
      'fence_wood',
      0,
      { footing: 'sand', preset: 'empty' }
    );
    expect(arenaPlan.ok).toBe(true);
    const arenaGate = arenaPlan.edges.find((e) => e.type === 'arena_gate');
    expect(arenaGate?.edge).toEqual({ orientation: 'v', x: 6, y: 16 });
  });

  it('does not treat unfenced water as a pasture boundary, requiring fences along the shoreline', () => {
    const world = createInitialWorld(18, 'meadow', 921);
    world.cash = 50000;
    for (let y = 4; y <= 13; y++) {
      for (let x = 4; x <= 13; x++) {
        world.heights[y][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // Place a river along x = 10 (y: 6..9) bordering a 3x3 grass field (x: 7..9, y: 6..8)
    for (let y = 5; y <= 9; y++) {
      world.tiles[y][10].surface = 'water';
    }

    // Fence North, West, and South sides (leaving the East shoreline bordering water unfenced)
    for (let x = 7; x <= 9; x++) {
      expect(applyEdgeTool(world, 'fence_wood', { orientation: 'h', x, y: 6 }).ok).toBe(true);
      expect(applyEdgeTool(world, x === 8 ? 'pasture_gate' : 'fence_wood', { orientation: 'h', x, y: 9 }).ok).toBe(
        true
      );
    }
    for (let y = 6; y <= 8; y++) {
      expect(applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 7, y }).ok).toBe(true);
    }

    // Water alone must NOT seal the pasture
    expect(world.pastures.length).toBe(0);

    // Fencing the shoreline edges along x = 10 closes the pasture cleanly
    for (let y = 6; y <= 8; y++) {
      expect(applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 10, y }).ok).toBe(true);
    }
    expect(world.pastures.length).toBe(1);
    expect(world.pastures[0].tileCount).toBe(9);
  });
});

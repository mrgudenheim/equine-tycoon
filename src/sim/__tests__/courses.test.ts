import { describe, expect, it } from 'vitest';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { stepSimulation } from '../systems/simulation';
import { buildWaypointsForCourse, stepTestRiders } from '../systems/testRiders';
import { applyEdgeTool, applyTileTool, rotateTileObject } from '../world/buildActions';
import {
  addTrackPiece,
  createRaceTrack,
  undoLastTrackPiece,
} from '../world/raceTrackBuilder';
import { createInitialWorld } from '../world/tileGrid';

describe('Phase 3: Dressage/Jumping Arenas, Trails, Cross-Country & RCT Race Tracks', () => {
  it('recognizes enclosed Fiber-Sand Dressage & Show Jumping Arenas and scores ratings', () => {
    const world = createInitialWorld(28);
    // Build a 5x5 flat Fiber-Sand arena at x=12..16, y=10..14 so jumps have clear takeoff & landing tiles
    for (let y = 10; y <= 14; y++) {
      for (let x = 12; x <= 16; x++) {
        world.heights[y][x] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].object = null;
        expect(applyTileTool(world, 'surface_fiber_sand', x, y).ok).toBe(true);
      }
    }
    for (let x = 12; x <= 16; x++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 10 }).ok).toBe(true);
      expect(
        applyEdgeTool(world, x === 14 ? 'arena_gate' : 'arena_rail', {
          orientation: 'h',
          x,
          y: 15,
        }).ok
      ).toBe(true);
    }
    for (let y = 10; y <= 14; y++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 12, y }).ok).toBe(true);
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 17, y }).ok).toBe(true);
    }

    // Add 4 dressage letters -> Dressage Arena, NOT counted as Pasture
    expect(applyTileTool(world, 'obj_dressage_letters', 12, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_dressage_letters', 16, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_dressage_letters', 12, 14).ok).toBe(true);
    expect(applyTileTool(world, 'obj_dressage_letters', 16, 14).ok).toBe(true);

    expect(world.pastures.length).toBe(0);
    expect(world.arenas.length).toBe(1);
    expect(world.arenas[0].kind).toBe('dressage');
    expect(world.arenas[0].letterCount).toBe(4);
    expect(world.arenas[0].ratings.safety).toBeGreaterThanOrEqual(8.0);

    // Add 3 jumps with clear takeoff & landing tiles -> switches to Show Jumping Arena with ordered sequence
    expect(applyTileTool(world, 'obj_jump_crossrail', 13, 11, 0).ok).toBe(true);
    expect(applyTileTool(world, 'obj_jump_oxer', 15, 12, 0).ok).toBe(true);
    expect(applyTileTool(world, 'obj_jump_water_tray', 13, 13, 1).ok).toBe(true);

    expect(world.arenas[0].kind).toBe('jumping');
    expect(world.arenas[0].jumpSequence.length).toBe(3);
    expect(world.arenas[0].ratings.excitement).toBeGreaterThanOrEqual(6.5);
  });

  it('builds a Scenic Trail Loop with a Wooden Bridge over water and a hilly Cross-Country course', () => {
    const world = createInitialWorld(28);
    // Create a 1-tile stream and bridge it inside a 3x3 closed trail loop (x=15..17, y=14..16)
    expect(applyTileTool(world, 'surface_water', 16, 14).ok).toBe(true);
    expect(applyTileTool(world, 'obj_trailhead', 15, 14).ok).toBe(true);
    expect(applyTileTool(world, 'surface_wood_bridge', 16, 14).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 17, 14).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 17, 15).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 17, 16).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 16, 16).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 15, 16).ok).toBe(true);
    expect(applyTileTool(world, 'surface_bridle_trail', 15, 15).ok).toBe(true);

    expect(world.trails.length).toBe(1);
    expect(world.trails[0].isLoop).toBe(true);
    expect(world.trails[0].bridgeCount).toBe(1);
    expect(world.trails[0].length).toBe(8);

    // Cross-Country course with 4 obstacles
    expect(applyTileTool(world, 'obj_xc_start', 10, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_log', 10, 13).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_brush', 12, 15).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_water_splash', 14, 15).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_bank', 12, 11).ok).toBe(true);

    expect(world.xcCourses.length).toBe(1);
    expect(world.xcCourses[0].obstacles.length).toBe(4);
    expect(world.xcCourses[0].hasWaterSplash).toBe(true);
    expect(world.xcCourses[0].ratings.challenge).toBeGreaterThanOrEqual(7.0);
  });

  it('builds a closed RCT-style Race Track oval, links Grandstands, runs Test Gallops & serializes cleanly', () => {
    const world = createInitialWorld(32);
    // Start Gate at (14, 12) heading East (1)
    const created = createRaceTrack(world, 14, 12, 1, 'turf');
    expect(created.result.ok).toBe(true);
    const id = created.track!.id;

    // Build a compact oval using wide & sharp turns + finish arch:
    // Start(14,12,E) -> Straight(15,12,E) -> SharpR(16,12->S) -> Straight(16,13,S) ->
    // SharpR(16,14->W) -> Finish(15,14,W) -> Straight(14,14,W) -> SharpR(13,14->N) ->
    // Straight(13,13,N) -> SharpR(13,12->E exits at 14,12 heading E = CLOSED!)
    const seq = [
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
      'finish_line',
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
    ] as const;

    for (const p of seq) {
      expect(addTrackPiece(world, id, p).ok).toBe(true);
    }

    const track = world.raceTracks[0];
    expect(track.isClosedCircuit).toBe(true);
    expect(track.hasFinishLine).toBe(true);
    expect(track.testRideActive).toBe(true);

    // Place a Grandstand beside the track -> boosts Spectator Appeal
    const appealBefore = track.ratings.spectatorAppeal;
    expect(applyTileTool(world, 'obj_grandstand', 15, 11).ok).toBe(true);
    expect(track.linkedGrandstands).toBe(1);
    expect(track.ratings.spectatorAppeal).toBeGreaterThan(appealBefore);

    // Step simulation -> 2 test jockeys gallop around the track and wear track footing
    world.clock.speed = 4;
    for (let i = 0; i < 40; i++) {
      stepSimulation(world);
    }
    expect(world.testRiders.length).toBe(2);
    expect(world.tiles[12][14].footingQuality).toBeLessThan(100);

    // JSON save/load preserves race track & ratings
    const restored = deserializeWorld(serializeWorld(world));
    expect(restored.raceTracks.length).toBe(1);
    expect(restored.raceTracks[0].isClosedCircuit).toBe(true);

    // Undo last piece re-opens circuit
    expect(undoLastTrackPiece(world, id).ok).toBe(true);
    expect(track.isClosedCircuit).toBe(false);
  });

  it('routes jumping riders perpendicular to each jump orientation and peaks jumpArc directly over the obstacle', () => {
    const world = createInitialWorld(24);
    world.cash = 50000;
    // Flatten vertices & clear starter props before laying a 6x5 Fiber-Sand Show Jumping Arena at x=8..13, y=8..12
    for (let vy = 8; vy <= 13; vy++) {
      for (let vx = 8; vx <= 14; vx++) {
        world.heights[vy][vx] = 0;
      }
    }
    for (let y = 8; y <= 12; y++) {
      for (let x = 8; x <= 13; x++) {
        world.tiles[y][x].object = null;
        world.tiles[y][x].surface = 'grass';
        expect(applyTileTool(world, 'surface_fiber_sand', x, y).ok).toBe(true);
      }
    }
    for (let x = 8; x <= 13; x++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 8 }).ok).toBe(true);
      expect(applyEdgeTool(world, x === 9 ? 'arena_gate' : 'arena_rail', { orientation: 'h', x, y: 13 }).ok).toBe(true);
    }
    for (let y = 8; y <= 12; y++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 8, y }).ok).toBe(true);
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 14, y }).ok).toBe(true);
    }

    // Place a vertical jump at (10, 10) with facing 0 (rails E-W -> jump axis N-S)
    expect(applyTileTool(world, 'obj_jump_vertical', 10, 10, 0).ok).toBe(true);
    const arena = world.arenas[0];
    arena.testRideActive = true;

    const wpsNS = buildWaypointsForCourse(world, 'arena', arena.id);
    const jumpIdxNS = wpsNS.findIndex((w) => w.isJump);
    expect(jumpIdxNS).toBeGreaterThan(0);
    const takeNS = wpsNS[jumpIdxNS - 1];
    const landNS = wpsNS[jumpIdxNS];
    // Takeoff & Landing straddle (10.5, 10.5) strictly along Y (N-S, dx === 0)
    expect(takeNS.x).toBeCloseTo(10.5, 5);
    expect(landNS.x).toBeCloseTo(10.5, 5);
    expect((takeNS.y + landNS.y) * 0.5).toBeCloseTo(10.5, 5);
    expect(Math.abs(landNS.y - takeNS.y)).toBeGreaterThan(1.2);

    // Step the rider across the jump and verify apex (peak Math.sin(jumpArc * Math.PI)) occurs over the jump center!
    stepTestRiders(world, 1);
    const rider = world.testRiders[0];
    expect(rider).toBeDefined();
    let bestLift = 0;
    let distAtPeak = Infinity;
    for (let i = 0; i < 30; i++) {
      stepTestRiders(world, 1);
      const lift = rider.jumpArc > 0 ? Math.sin(rider.jumpArc * Math.PI) : 0;
      if (lift > bestLift) {
        bestLift = lift;
        distAtPeak = Math.hypot(rider.x - 10.5, rider.y - 10.5);
      }
    }
    expect(bestLift).toBeGreaterThan(0.95);
    expect(distAtPeak).toBeLessThan(0.25);

    // Rotate the jump 90° -> facing 1 (rails N-S -> jump axis must switch to E-W, dy === 0!)
    expect(rotateTileObject(world, 10, 10, 1).ok).toBe(true);
    const wpsEW = buildWaypointsForCourse(world, 'arena', arena.id);
    const jumpIdxEW = wpsEW.findIndex((w) => w.isJump);
    expect(jumpIdxEW).toBeGreaterThan(0);
    const takeEW = wpsEW[jumpIdxEW - 1];
    const landEW = wpsEW[jumpIdxEW];
    expect(takeEW.y).toBeCloseTo(10.5, 5);
    expect(landEW.y).toBeCloseTo(10.5, 5);
    expect((takeEW.x + landEW.x) * 0.5).toBeCloseTo(10.5, 5);
    expect(Math.abs(landEW.x - takeEW.x)).toBeGreaterThan(1.2);
  });

  it('requires clear entrance (takeoff) and exit (landing) tiles for both Arena and XC jumps', () => {
    const world = createInitialWorld(24);
    for (let y = 6; y <= 15; y++) {
      for (let x = 6; x <= 17; x++) {
        world.heights[y][x] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // Build a 4x4 arena at x=7..10, y=7..10
    for (let y = 7; y <= 10; y++) {
      for (let x = 7; x <= 10; x++) {
        expect(applyTileTool(world, 'surface_fiber_sand', x, y).ok).toBe(true);
      }
    }
    for (let x = 7; x <= 10; x++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 7 }).ok).toBe(true);
      expect(applyEdgeTool(world, x === 8 ? 'arena_gate' : 'arena_rail', { orientation: 'h', x, y: 11 }).ok).toBe(true);
    }
    for (let y = 7; y <= 10; y++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 7, y }).ok).toBe(true);
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 11, y }).ok).toBe(true);
    }

    // Place a jump right against the north rail (8, 7) with facing 0 (N-S jump axis -> blocked by north rail!)
    expect(applyTileTool(world, 'obj_jump_vertical', 8, 7, 0).ok).toBe(true);
    expect(world.arenas[0].kind).toBe('jumping');
    expect(world.arenas[0].jumpSequence.length).toBe(0);
    expect(world.arenas[0].blockedJumpCount).toBe(1);
    expect(world.arenas[0].blockedTiles).toEqual([{ x: 8, y: 7 }]);
    expect(world.arenas[0].warnings.some((w) => w.includes('takeoff & landing'))).toBe(true);

    // Rotate 90° to facing 1 (E-W jump axis -> entrance (7, 7) & exit (9, 7) are both clear inside arena!)
    expect(rotateTileObject(world, 8, 7, 1).ok).toBe(true);
    expect(world.arenas[0].jumpSequence.length).toBe(1);
    expect(world.arenas[0].blockedJumpCount).toBe(0);
    expect(world.arenas[0].blockedTiles).toEqual([]);

    // Place a Cross-Country start box + XC log at (14, 10) facing 0 (N-S), then block its south landing with a tree!
    expect(applyTileTool(world, 'obj_xc_start', 14, 7).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_log', 14, 10, 0).ok).toBe(true);
    expect(world.xcCourses[0].obstacles.length).toBe(1);
    expect(world.xcCourses[0].blockedJumpCount).toBe(0);

    expect(applyTileTool(world, 'obj_tree_oak', 14, 11).ok).toBe(true);
    expect(world.xcCourses[0].obstacles.length).toBe(0);
    expect(world.xcCourses[0].blockedJumpCount).toBe(1);
    expect(world.xcCourses[0].blockedTiles).toEqual([{ x: 14, y: 10 }]);

    // Rotating the XC log 90° to E-W clears the blocked landing (west (13, 10) & east (15, 10) are open!)
    expect(rotateTileObject(world, 14, 10, 1).ok).toBe(true);
    expect(world.xcCourses[0].obstacles.length).toBe(1);
    expect(world.xcCourses[0].blockedJumpCount).toBe(0);
  });
});

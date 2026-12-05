import { describe, expect, it } from 'vitest';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { stepSimulation } from '../systems/simulation';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';
import {
  addTrackPiece,
  createRaceTrack,
  undoLastTrackPiece,
} from '../world/raceTrackBuilder';
import { createInitialWorld } from '../world/tileGrid';

describe('Phase 3: Dressage/Jumping Arenas, Trails, Cross-Country & RCT Race Tracks', () => {
  it('recognizes enclosed Fiber-Sand Dressage & Show Jumping Arenas and scores ratings', () => {
    const world = createInitialWorld(28);
    // Build a 4x3 flat Fiber-Sand arena at x=12..15, y=10..12
    for (let y = 10; y <= 12; y++) {
      for (let x = 12; x <= 15; x++) {
        expect(applyTileTool(world, 'surface_fiber_sand', x, y).ok).toBe(true);
      }
    }
    for (let x = 12; x <= 15; x++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 10 }).ok).toBe(true);
      expect(
        applyEdgeTool(world, x === 13 ? 'arena_gate' : 'arena_rail', {
          orientation: 'h',
          x,
          y: 13,
        }).ok
      ).toBe(true);
    }
    for (let y = 10; y <= 12; y++) {
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 12, y }).ok).toBe(true);
      expect(applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 16, y }).ok).toBe(true);
    }

    // Add 4 dressage letters -> Dressage Arena, NOT counted as Pasture
    expect(applyTileTool(world, 'obj_dressage_letters', 12, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_dressage_letters', 15, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_dressage_letters', 12, 12).ok).toBe(true);
    expect(applyTileTool(world, 'obj_dressage_letters', 15, 12).ok).toBe(true);

    expect(world.pastures.length).toBe(0);
    expect(world.arenas.length).toBe(1);
    expect(world.arenas[0].kind).toBe('dressage');
    expect(world.arenas[0].letterCount).toBe(4);
    expect(world.arenas[0].ratings.safety).toBeGreaterThanOrEqual(8.0);

    // Add 3 jumps -> switches to Show Jumping Arena with ordered sequence
    expect(applyTileTool(world, 'obj_jump_crossrail', 13, 10).ok).toBe(true);
    expect(applyTileTool(world, 'obj_jump_oxer', 14, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_jump_water_tray', 13, 12).ok).toBe(true);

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
});

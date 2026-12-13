import { describe, expect, it } from 'vitest';
import {
  getTilePolygon,
  pickEdgeAtIso,
  pickExistingEdgeAtIso,
  pickTileAtIso,
  rotateTile,
  rotateVertex,
  unrotateTile,
  unrotateVertex,
  vertexToIso,
} from '../../render/isoMath';
import { computeCliffTopSide, computePathEdgeSide, computeWaterfallNeighborMask } from '../../render/renderer';
import { rotateCamera, type CameraState } from '../../render/camera';
import {
  collectTriggeredPortals,
  computePortalSwingSign,
  easePortalOpen,
  getPortalOpenAmount,
  portalEdgeKey,
  stepPortalAnimations,
  type PortalAnimStore,
} from '../../render/portalAnim';
import type { Rotation } from '../types';
import { applyEdgeTool, applyTileTool, isRotatableObject, rotateTileObject } from '../world/buildActions';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { createGeneratedHorse } from '../entities/genetics';
import { createInitialWorld } from '../world/tileGrid';
import { getWaterFlowField } from '../world/waterFlow';

describe('isometric math & picking', () => {
  it('round-trips vertex and tile rotations across all 4 orientations', () => {
    const size = 20;
    const rots: Rotation[] = [0, 1, 2, 3];
    for (const rot of rots) {
      for (const [vx, vy] of [
        [0, 0],
        [5, 12],
        [20, 20],
        [19, 3],
      ]) {
        const [rx, ry] = rotateVertex(vx, vy, rot, size);
        const [ux, uy] = unrotateVertex(rx, ry, rot, size);
        expect([ux, uy]).toEqual([vx, vy]);
      }
      for (const [x, y] of [
        [0, 0],
        [7, 14],
        [19, 19],
        [12, 2],
      ]) {
        const [rx, ry] = rotateTile(x, y, rot, size);
        const [ux, uy] = unrotateTile(rx, ry, rot, size);
        expect([ux, uy]).toEqual([x, y]);
      }
    }
  });

  it('picks the exact tile center across all 4 rotations on flat and hilly terrain', () => {
    const world = createInitialWorld(24);
    const rots: Rotation[] = [0, 1, 2, 3];
    const samples: [number, number][] = [
      [3, 3],   // On northwest hill (elev 3)
      [12, 12], // Flat central meadow
      [0, 0],   // Corner
      [23, 23], // Opposite corner
    ];

    for (const rot of rots) {
      for (const [tx, ty] of samples) {
        const quad = getTilePolygon(tx, ty, world.heights, rot, world.size);
        const cx = (quad[0].sx + quad[2].sx) * 0.5;
        const cy = (quad[0].sy + quad[2].sy) * 0.5;
        const picked = pickTileAtIso(cx, cy, world.heights, rot, world.size);
        expect(picked).toEqual({ x: tx, y: ty });
      }
    }
  });

  it('snaps edge picking to the nearest tile border', () => {
    const world = createInitialWorld(16);
    const quad = getTilePolygon(8, 8, world.heights, 0, world.size);
    // Midpoint of top-right edge (North edge of tile (8, 8) in rot 0)
    const mx = (quad[0].sx + quad[1].sx) * 0.5;
    const my = (quad[0].sy + quad[1].sy) * 0.5 + 1;
    const edge = pickEdgeAtIso(mx, my, world.heights, 0, world.size);
    expect(edge).toEqual({ orientation: 'h', x: 8, y: 8 });
  });

  it('hit-tests tall barn walls anywhere along their vertical face', () => {
    const world = createInitialWorld(20);
    expect(applyTileTool(world, 'barn_floor', 11, 11).ok).toBe(true);
    expect(applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 11, y: 11 }).ok).toBe(true);

    const p1 = vertexToIso(11, 11, world.heights[11][11], 0, world.size);
    const p2 = vertexToIso(12, 11, world.heights[11][12], 0, world.size);
    // Point 18px above the midpoint of the wall's base (upper half of the 30px wall)
    const mx = (p1.sx + p2.sx) * 0.5;
    const my = (p1.sy + p2.sy) * 0.5 - 18;

    const picked = pickExistingEdgeAtIso(mx, my, world, 0);
    expect(picked).toEqual({ orientation: 'h', x: 11, y: 11 });
  });

  it('keeps cliff & waterfall top crest direction strictly invariant across all 4 camera rotations (even on tied corner cliffs)', () => {
    const rots: Rotation[] = [0, 1, 2, 3];
    // Test straight cliffs, 3-high-1-low outer corner cliffs, and 1-high-3-low inner corner cliffs
    const cases: { corners: [number, number, number, number]; inDir: number; outDir: number; expectedWorldTop?: number }[] = [
      { corners: [4, 4, 0, 0], inDir: -1, outDir: -1, expectedWorldTop: 0 }, // Straight North crest
      { corners: [4, 4, 4, 0], inDir: -1, outDir: -1 }, // Tied N (8) & E (8) dry corner cliff
      { corners: [4, 0, 0, 0], inDir: -1, outDir: -1 }, // Tied N (4) & W (4) corner cliff
      // Corner waterfall: tied N & E high edges, water enters from E (1) and exits S (2) -> crest stays N (0) at all 4 rotations!
      { corners: [4, 4, 4, 0], inDir: 1, outDir: 2, expectedWorldTop: 0 },
      // Same corner waterfall with water entering N (0) and exiting W (3) -> crest stays E (1) at all 4 rotations!
      { corners: [4, 4, 4, 0], inDir: 0, outDir: 3, expectedWorldTop: 1 },
    ];

    for (const c of cases) {
      const heights = [
        [c.corners[0], c.corners[1]],
        [c.corners[3], c.corners[2]],
      ];
      const worldTops = rots.map((rot) => {
        const quadSide = computeCliffTopSide(heights, 0, 0, rot, c.inDir, c.outDir);
        return (quadSide + rot) & 3;
      });
      // Every rotation must map back to the exact same physical world crest edge!
      expect(new Set(worldTops).size).toBe(1);
      if (c.expectedWorldTop !== undefined) {
        expect(worldTops[0]).toBe(c.expectedWorldTop);
      }
    }
  });

  it('computes identical waterfall neighbor masks across all 4 rotations on a 90-degree corner waterfall', () => {
    const world = createInitialWorld(16);
    for (let vy = 0; vy <= 16; vy++) {
      for (let vx = 0; vx <= 16; vx++) {
        world.heights[vy][vx] = 0;
      }
    }
    // Upper plateau at height 2: (5,5) flat pool, (5,6) 3-high-1-low corner waterfall [2,2,0,2],
    // (5,7) 1-high-3-low corner waterfall [2,0,0,0], (6,7) flat lower pool
    for (const [vx, vy] of [
      [5, 5], [6, 5], [5, 6], [6, 6], [5, 7],
    ] as const) {
      world.heights[vy][vx] = 2;
    }
    world.tiles[5][5].surface = 'water'; // Upper flat pool
    world.tiles[6][5].surface = 'water'; // Tile 1: corner waterfall [2,2,0,2]
    world.tiles[7][5].surface = 'water'; // Tile 2: 1-high-3-low corner waterfall [2,0,0,0]
    world.tiles[7][6].surface = 'water'; // Lower flat pool

    const flow = getWaterFlowField(world);
    const idx1 = 6 * world.size + 5;
    const idx2 = 7 * world.size + 5;

    const rots: Rotation[] = [0, 1, 2, 3];
    for (const rot of rots) {
      const top1 = computeCliffTopSide(world.heights, 5, 6, rot, flow.inDir[idx1], flow.outDir[idx1]);
      const mask1 = computeWaterfallNeighborMask(world, 5, 6, rot, top1);
      // Tile 1: wTop=true (1), wBot=true (4), botIsWaterfall=true (32) -> 37
      expect(mask1).toBe(1 | 4 | 32);

      const top2 = computeCliffTopSide(world.heights, 5, 7, rot, flow.inDir[idx2], flow.outDir[idx2]);
      const mask2 = computeWaterfallNeighborMask(world, 5, 7, rot, top2);
      // Tile 2: wTop=false, wRight=true (2), wBot=true (4), wLeft=false -> 6 (triggers right_to_bot bend!)
      expect(mask2).toBe(2 | 4);

      // Geometrically verify that for every rotSide (0..3), neighbor (wx, wy) + worldDir((rotSide+rot)&3)
      // actually shares the exact two screen vertices of quad[rotSide] and quad[(rotSide+1)&3]!
      const qCenter = getTilePolygon(5, 6, world.heights, rot, world.size);
      for (let rotSide = 0; rotSide < 4; rotSide++) {
        const wd = (rotSide + rot) & 3;
        const nx = 5 + (wd === 1 ? 1 : wd === 3 ? -1 : 0);
        const ny = 6 + (wd === 2 ? 1 : wd === 0 ? -1 : 0);
        const qNb = getTilePolygon(nx, ny, world.heights, rot, world.size);
        const a = qCenter[rotSide];
        const b = qCenter[(rotSide + 1) & 3];
        const opp = (rotSide + 2) & 3;
        const nbA = qNb[(opp + 1) & 3];
        const nbB = qNb[opp];
        expect(nbA.sx).toBeCloseTo(a.sx, 5);
        expect(nbA.sy).toBeCloseTo(a.sy, 5);
        expect(nbB.sx).toBeCloseTo(b.sx, 5);
        expect(nbB.sy).toBeCloseTo(b.sy, 5);
      }
    }
  });

  it('tucks pathside benches, trash bins, and hitching posts onto the best curb edge invariantly across rotations', () => {
    const world = createInitialWorld(16);
    // Clear a clean horizontal cobblestone path along y = 8 (x = 6..10), flanked by grass north (y=7) and south (y=9)
    for (let y = 6; y <= 10; y++) {
      for (let x = 5; x <= 11; x++) {
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    for (let x = 6; x <= 10; x++) {
      world.tiles[8][x].surface = 'path_cobble';
    }

    // 1. Non-path tile returns undefined (props stay centered on grass)
    expect(computePathEdgeSide(world, 8, 7, 0, 'bench')).toBeUndefined();
    expect(computePathEdgeSide(world, 8, 8, 0, 'flowers')).toBeUndefined();

    // 2. Solid barn wall on South edge (worldSide 2) wins over open grass curb on North (worldSide 0)
    world.hEdges[9][8] = 'barn_wall';
    const rots: Rotation[] = [0, 1, 2, 3];
    for (const rot of rots) {
      for (const obj of ['bench', 'trash_bin', 'hitching_post', 'trailhead'] as const) {
        const rotSide = computePathEdgeSide(world, 8, 8, rot, obj);
        expect(rotSide).toBeDefined();
        // World side = (rotSide + rot) & 3 must stay South (2) under all 4 camera rotations
        expect(((rotSide as number) + rot) & 3).toBe(2);
      }
    }

    // 3. Replacing the South wall with a barn_door causes the prop to avoid the doorway and pick North grass curb (0)
    world.hEdges[9][8] = 'barn_door';
    for (const rot of rots) {
      const rotSide = computePathEdgeSide(world, 8, 8, rot, 'bench');
      expect(rotSide).toBeDefined();
      expect(((rotSide as number) + rot) & 3).toBe(0);
    }

    // 4. On a path tile bordered by path on N/E/S and grass only on West (worldSide 3), pick West (3)
    world.hEdges[9][8] = 'none';
    world.tiles[7][8].surface = 'path_cobble';
    world.tiles[9][8].surface = 'path_cobble';
    world.tiles[8][7].surface = 'grass'; // West neighbor is grass
    world.tiles[8][9].surface = 'path_cobble'; // East neighbor is path
    for (const rot of rots) {
      const rotSide = computePathEdgeSide(world, 8, 8, rot, 'hitching_post');
      expect(rotSide).toBeDefined();
      expect(((rotSide as number) + rot) & 3).toBe(3);
    }
  });

  it('rotates jumps and directional isometric objects through all 4 facings and persists them', () => {
    const world = createInitialWorld(16);
    world.cash = 50000;
    for (let y = 5; y <= 9; y++) {
      for (let x = 5; x <= 9; x++) {
        world.heights[y][x] = 0;
        world.tiles[y][x].surface = 'sand';
        world.tiles[y][x].object = null;
      }
    }

    // Place a vertical jump with initial facing 1
    const placeRes = applyTileTool(world, 'obj_jump_vertical', 7, 7, 1);
    expect(placeRes.ok).toBe(true);
    expect(world.tiles[7][7].object?.facing).toBe(1);
    expect(isRotatableObject('jump_vertical')).toBe(true);
    expect(isRotatableObject('grandstand')).toBe(true);
    expect(isRotatableObject('tree_oak')).toBe(false);

    // Cycle through 90° clockwise rotations: 1 -> 2 -> 3 -> 0 -> 1
    expect(rotateTileObject(world, 7, 7, 1).ok).toBe(true);
    expect(world.tiles[7][7].object?.facing).toBe(2);
    expect(rotateTileObject(world, 7, 7, 1).ok).toBe(true);
    expect(world.tiles[7][7].object?.facing).toBe(3);
    expect(rotateTileObject(world, 7, 7, 1).ok).toBe(true);
    expect(world.tiles[7][7].object?.facing).toBe(0);
    expect(rotateTileObject(world, 7, 7, -1).ok).toBe(true);
    expect(world.tiles[7][7].object?.facing).toBe(3);

    // Non-rotatable organic props are rejected cleanly
    world.tiles[6][6].surface = 'grass';
    expect(applyTileTool(world, 'obj_tree_oak', 6, 6, 0).ok).toBe(true);
    expect(rotateTileObject(world, 6, 6, 1).ok).toBe(false);

    // Facing survives save/load serialization round-trip
    const restored = deserializeWorld(serializeWorld(world));
    expect(restored.tiles[7][7].object?.facing).toBe(3);
  });

  it('animates barn doors, pasture gates, and arena gates open and closed with proper swing directions', () => {
    const world = createInitialWorld(16);
    // Clear entities so triggers are strictly controlled
    world.staff = [];
    world.horses = [];
    world.guests = [];
    world.testRiders = [];

    // Place a barn_door between barn_floor (north: 6,5) and path_cobble (south: 6,6) -> swings outward (+1)
    world.tiles[5][6].surface = 'barn_floor';
    world.tiles[6][6].surface = 'path_cobble';
    world.hEdges[6][6] = 'barn_door';
    expect(computePortalSwingSign(world, { orientation: 'h', x: 6, y: 6 }, 'barn_door')).toBe(1);

    // Place an arena_gate between path_cobble (north: 8,5) and fiber_sand (south: 8,6) -> swings inward (+1)
    world.tiles[5][8].surface = 'path_cobble';
    world.tiles[6][8].surface = 'fiber_sand';
    world.hEdges[6][8] = 'arena_gate';
    expect(computePortalSwingSign(world, { orientation: 'h', x: 8, y: 6 }, 'arena_gate')).toBe(1);

    // Place a pasture_gate between grass pasture (west: 9,8) and gravel path (east: 10,8) -> swings inward (-1)
    world.tiles[8][9].surface = 'grass';
    world.tiles[8][10].surface = 'path_gravel';
    world.vEdges[8][10] = 'pasture_gate';
    const pastureTiles = new Set<number>([8 * world.size + 9]);
    expect(
      computePortalSwingSign(world, { orientation: 'v', x: 10, y: 8 }, 'pasture_gate', pastureTiles)
    ).toBe(-1);

    // 1. Staff member approaching the barn_door along a path triggers it early via lookahead
    world.staff.push({
      id: 's1',
      name: 'Clara',
      role: 'stablehand',
      skill: 2,
      monthlyWage: 500,
      energy: 100,
      x: 6.5,
      y: 6.8,
      facing: 0,
      path: [{ x: 6, y: 5 }],
      currentTask: null,
      tasksCompleted: 0,
      workZone: [],
      zoneColor: '#4caf50',
      animPhase: 0,
      activityLog: [],
    });

    const barnDoorKey = portalEdgeKey('h', 6, 6, world.size);
    const triggered = collectTriggeredPortals(world);
    expect(triggered.has(barnDoorKey)).toBe(true);

    // Step animation smoothly open over ~0.45s
    const store: PortalAnimStore = { portals: new Map(), lastTimeSec: 0 };
    for (let i = 0; i < 6; i++) {
      stepPortalAnimations(store, triggered, 0.08, 1);
    }
    expect(getPortalOpenAmount(store, { orientation: 'h', x: 6, y: 6 }, world.size)).toBe(1);
    expect(easePortalOpen(0.5)).toBe(0.5);

    // Pausing (simSpeed = 0) freezes doors right where they are
    const emptyTriggers = new Set<number>();
    stepPortalAnimations(store, emptyTriggers, 0.1, 0);
    expect(getPortalOpenAmount(store, { orientation: 'h', x: 6, y: 6 }, world.size)).toBe(1);

    // After entity moves far away, door holds briefly then closes cleanly back to 0
    world.staff[0].x = 2.5;
    world.staff[0].y = 2.5;
    world.staff[0].path = [];
    const cleared = collectTriggeredPortals(world);
    expect(cleared.size).toBe(0);

    // During short hold grace period (~0.15s), still open
    stepPortalAnimations(store, cleared, 0.08, 1);
    stepPortalAnimations(store, cleared, 0.08, 1);
    expect(getPortalOpenAmount(store, { orientation: 'h', x: 6, y: 6 }, world.size)).toBe(1);

    // After hold expires + ~0.7s close sweep, returns cleanly to 0 and cleans up map entry
    for (let i = 0; i < 12; i++) {
      stepPortalAnimations(store, cleared, 0.08, 1);
    }
    expect(getPortalOpenAmount(store, { orientation: 'h', x: 6, y: 6 }, world.size)).toBe(0);
    expect(store.portals.size).toBe(0);

    // 2. Idle grazing horse centered next to a pasture gate (perpDist = 0.50) does NOT prop it open
    const testHorse = createGeneratedHorse('h1', 'warmblood');
    testHorse.x = 9.5;
    testHorse.y = 8.5;
    testHorse.targetX = 9.5;
    testHorse.targetY = 8.5;
    testHorse.gait = 'graze';
    testHorse.leadByStaffId = null;
    testHorse.transitPath = undefined;
    world.horses.push(testHorse);
    const gateKey = portalEdgeKey('v', 10, 8, world.size);
    expect(collectTriggeredPortals(world).has(gateKey)).toBe(false);

    // Walking / led horse passing near the pasture gate DOES trigger it open
    world.horses[0].gait = 'walk';
    expect(collectTriggeredPortals(world).has(gateKey)).toBe(true);
  });

  it('rotateCamera pivots cleanly around whatever world point is centered on screen across all 4 rotations (flat & elevated)', () => {
    const mapSize = 36;
    const flatHeights = Array.from({ length: mapSize + 1 }, () => Array(mapSize + 1).fill(0));
    const hillHeights = Array.from({ length: mapSize + 1 }, () => Array(mapSize + 1).fill(3));

    const testPoints: { wx: number; wy: number; z: number; heights?: number[][] }[] = [
      { wx: 10.4, wy: 14.7, z: 0, heights: flatHeights },
      { wx: 28.2, wy: 7.5, z: 0, heights: undefined },
      { wx: 12.6, wy: 22.3, z: 3, heights: hillHeights },
    ];

    for (const pt of testPoints) {
      const startIso = vertexToIso(pt.wx, pt.wy, pt.z, 0, mapSize);
      let cam: CameraState = { x: startIso.sx, y: startIso.sy, zoom: 1.8, rotation: 0 };

      // Rotate +1 four times (full 360°) — exact target world point must stay centered at every step!
      for (let step = 1; step <= 4; step++) {
        cam = rotateCamera(cam, 1, mapSize, pt.heights);
        const expectedRot = (step % 4) as Rotation;
        expect(cam.rotation).toBe(expectedRot);
        const expectedIso = vertexToIso(pt.wx, pt.wy, pt.z, expectedRot, mapSize);
        expect(cam.x).toBeCloseTo(expectedIso.sx, 4);
        expect(cam.y).toBeCloseTo(expectedIso.sy, 4);
      }

      // Rotate -1 four times (reverse 360°) — exact target world point must stay centered at every step!
      for (let step = 1; step <= 4; step++) {
        cam = rotateCamera(cam, -1, mapSize, pt.heights);
        const expectedRot = ((4 - (step % 4)) % 4) as Rotation;
        expect(cam.rotation).toBe(expectedRot);
        const expectedIso = vertexToIso(pt.wx, pt.wy, pt.z, expectedRot, mapSize);
        expect(cam.x).toBeCloseTo(expectedIso.sx, 4);
        expect(cam.y).toBeCloseTo(expectedIso.sy, 4);
      }
    }
  });

  it('places, rotates, and bulldozes 2x1 Spectator Grandstands cleanly across both footprint tiles', () => {
    const world = createInitialWorld(24);
    world.cash = 50000;
    // Ensure flat clear area around (8..11, 8..11)
    for (let y = 7; y <= 12; y++) {
      for (let x = 7; x <= 12; x++) {
        world.heights[y][x] = 0;
        if (y < 24 && x < 24) {
          world.tiles[y][x].surface = 'grass';
          world.tiles[y][x].object = null;
        }
      }
    }

    // Place facing 0 (South) -> occupies (8, 8) origin and (9, 8) partner
    expect(applyTileTool(world, 'obj_grandstand', 8, 8, 0).ok).toBe(true);
    expect(world.tiles[8][8].object).toEqual({ type: 'grandstand', facing: 0 });
    expect(world.tiles[8][9].object).toEqual({ type: 'grandstand', facing: 0, partOf: { x: 8, y: 8 } });

    // Placing another object on the partner tile (9, 8) is rejected
    expect(applyTileTool(world, 'obj_bench', 9, 8).ok).toBe(false);

    // Rotate 90° clockwise from the partner tile -> moves partner from (9, 8) to (8, 9) and updates facing to 1!
    expect(rotateTileObject(world, 9, 8, 1).ok).toBe(true);
    expect(world.tiles[8][9].object).toBeNull();
    expect(world.tiles[8][8].object).toEqual({ type: 'grandstand', facing: 1 });
    expect(world.tiles[9][8].object).toEqual({ type: 'grandstand', facing: 1, partOf: { x: 8, y: 8 } });

    // Bulldozing from the partner tile (8, 9) cleanly removes BOTH tiles!
    expect(applyTileTool(world, 'bulldoze', 8, 9).ok).toBe(true);
    expect(world.tiles[8][8].object).toBeNull();
    expect(world.tiles[9][8].object).toBeNull();
  });
});

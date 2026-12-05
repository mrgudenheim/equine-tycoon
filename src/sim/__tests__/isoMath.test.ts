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
import type { Rotation } from '../types';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';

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
});

import { MAX_ELEVATION } from '../config';
import type { ActionResult, WorldState } from '../types';
import {
  getTileCornerHeights,
  isInBounds,
  isTileFlat,
  relaxHeightsAround,
} from './tileGrid';
import { invalidateWaterFlowCache } from './waterFlow';

export function canSculptTile(
  world: WorldState,
  x: number,
  y: number,
  mode: 'raise' | 'lower' | 'flatten'
): ActionResult {
  if (!isInBounds(x, y, world.size)) {
    return { ok: false, cost: 0, reason: 'Out of bounds' };
  }
  const tile = world.tiles[y][x];
  if (tile.surface === 'barn_floor' || tile.surface === 'wood_bridge' || tile.object !== null) {
    return { ok: false, cost: 0, reason: 'Clear structures before sculpting terrain' };
  }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (isInBounds(nx, ny, world.size) && world.tiles[ny][nx].surface === 'wood_bridge') {
        return { ok: false, cost: 0, reason: 'Remove adjacent bridge before sculpting terrain' };
      }
    }
  }
  const [nw, ne, se, sw] = getTileCornerHeights(world.heights, x, y);
  if (mode === 'raise' && nw >= MAX_ELEVATION && ne >= MAX_ELEVATION && se >= MAX_ELEVATION && sw >= MAX_ELEVATION) {
    return { ok: false, cost: 0, reason: 'Maximum elevation reached' };
  }
  if (mode === 'lower' && nw <= 0 && ne <= 0 && se <= 0 && sw <= 0) {
    return { ok: false, cost: 0, reason: 'Minimum elevation reached' };
  }
  if (mode === 'flatten' && isTileFlat(world.heights, x, y)) {
    return { ok: false, cost: 0, reason: 'Tile is already flat' };
  }
  return { ok: true, cost: mode === 'flatten' ? 15 : 20 };
}

export function sculptTile(
  world: WorldState,
  x: number,
  y: number,
  mode: 'raise' | 'lower' | 'flatten',
  maxStep = 1
): ActionResult {
  const check = canSculptTile(world, x, y, mode);
  if (!check.ok) return check;
  if (world.cash < check.cost) {
    return { ok: false, cost: check.cost, reason: 'Insufficient funds' };
  }

  const corners: [number, number][] = [
    [x, y],
    [x + 1, y],
    [x + 1, y + 1],
    [x, y + 1],
  ];

  if (mode === 'raise') {
    const minH = Math.min(...corners.map(([vx, vy]) => world.heights[vy][vx]));
    const targetH = Math.min(MAX_ELEVATION, minH + 1);
    for (const [vx, vy] of corners) {
      if (world.heights[vy][vx] < targetH) {
        world.heights[vy][vx] = targetH;
      }
    }
    relaxHeightsAround(world.heights, corners, 'up', maxStep);
  } else if (mode === 'lower') {
    const maxH = Math.max(...corners.map(([vx, vy]) => world.heights[vy][vx]));
    const targetH = Math.max(0, maxH - 1);
    for (const [vx, vy] of corners) {
      if (world.heights[vy][vx] > targetH) {
        world.heights[vy][vx] = targetH;
      }
    }
    relaxHeightsAround(world.heights, corners, 'down', maxStep);
  } else {
    // Flatten smoothly to the rounded average height (always grades cliffs back into ramps)
    const avg = Math.round(
      corners.reduce((sum, [vx, vy]) => sum + world.heights[vy][vx], 0) / 4
    );
    for (const [vx, vy] of corners) {
      world.heights[vy][vx] = avg;
    }
    relaxHeightsAround(world.heights, corners, 'both', 1);
  }

  invalidateWaterFlowCache(world);
  world.cash -= check.cost;
  return check;
}

import type { WorldState } from '../types';
import { getTileAvgHeight, getTileHeightSpan, isInBounds } from './tileGrid';

export interface WaterFlowField {
  size: number;
  /** 0 = calm water (pond/lake/isolated puddle), 1 = flowing stream/rapids, 2 = waterfall */
  kind: Uint8Array;
  /** World-space unit flow vector X (-1..+1) */
  dirX: Float32Array;
  /** World-space unit flow vector Y (-1..+1) */
  dirY: Float32Array;
}

const flowCache = new WeakMap<WorldState, WaterFlowField>();

export function invalidateWaterFlowCache(world: WorldState): void {
  flowCache.delete(world);
}

const DIRS4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function isWaterOrBridge(world: WorldState, x: number, y: number): boolean {
  if (!isInBounds(x, y, world.size)) return false;
  const s = world.tiles[y][x].surface;
  return s === 'water' || s === 'wood_bridge';
}

/**
 * Returns true if flat water tile (x, y) belongs to at least one 2x2 block of water tiles
 * (a wide pond, lake, or cove rather than a 1-tile-wide stream channel).
 */
function isInPondBlock(world: WorldState, x: number, y: number): boolean {
  const { size, tiles } = world;
  const isW = (cx: number, cy: number) =>
    cx >= 0 && cy >= 0 && cx < size && cy < size && tiles[cy][cx].surface === 'water';

  return (
    (isW(x - 1, y - 1) && isW(x, y - 1) && isW(x - 1, y)) ||
    (isW(x + 1, y - 1) && isW(x, y - 1) && isW(x + 1, y)) ||
    (isW(x - 1, y + 1) && isW(x, y + 1) && isW(x - 1, y)) ||
    (isW(x + 1, y + 1) && isW(x, y + 1) && isW(x + 1, y))
  );
}

/**
 * Compute (and cache) the water flow classification & world-space flow vectors for all water tiles:
 * - Waterfalls (span >= 2) and sloped rapids (span === 1) always flow downhill.
 * - Flat 1-tile-wide channel tiles (not part of a 2x2 pond block) connected to any sloped/waterfall
 *   water tile also flow smoothly along the channel toward lower water / ponds via harmonic smoothing.
 * - Multi-tile ponds / coves (part of any 2x2 water block) remain calm water (kind = 0).
 */
export function getWaterFlowField(world: WorldState): WaterFlowField {
  const cached = flowCache.get(world);
  if (cached && cached.size === world.size) return cached;

  const { size, heights, tiles } = world;
  const total = size * size;
  const kind = new Uint8Array(total);
  const dirX = new Float32Array(total);
  const dirY = new Float32Array(total);
  const isPond = new Uint8Array(total);
  const isChannel = new Uint8Array(total);
  const potential = new Float32Array(total);
  const fixedPot = new Uint8Array(total);

  const bfsQueue: number[] = [];

  // 1. Classify waterfalls, sloped streams, pond blocks & narrow channel candidates
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const surface = tiles[y][x].surface;
      if (surface !== 'water' && surface !== 'wood_bridge') continue;

      const span = getTileHeightSpan(heights, x, y);
      const avgH = getTileAvgHeight(heights, x, y);
      potential[idx] = avgH * 100;

      if (surface === 'water' && span >= 2) {
        kind[idx] = 2;
        fixedPot[idx] = 1;
        bfsQueue.push(idx);
      } else if (surface === 'water' && span === 1) {
        kind[idx] = 1;
        fixedPot[idx] = 1;
        bfsQueue.push(idx);
      } else if (surface === 'water' && isInPondBlock(world, x, y)) {
        isPond[idx] = 1;
        fixedPot[idx] = 1;
      } else {
        // Flat narrow channel tile (or wood bridge spanning a channel)
        isChannel[idx] = 1;
      }
    }
  }

  // 2. Flood-fill from all sloped/waterfall water tiles through connected narrow channel tiles,
  // tracking the nearest sloped/waterfall seed's elevation for each reached channel tile.
  const visited = new Uint8Array(total);
  const nearestSlopePot = new Float32Array(total);
  for (const seedIdx of bfsQueue) {
    visited[seedIdx] = 1;
    nearestSlopePot[seedIdx] = potential[seedIdx];
  }
  let head = 0;
  while (head < bfsQueue.length) {
    const cur = bfsQueue[head++];
    const cx = cur % size;
    const cy = (cur - cx) / size;
    const seedPot = nearestSlopePot[cur];
    for (const [dx, dy] of DIRS4) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isInBounds(nx, ny, size)) continue;
      const nIdx = ny * size + nx;
      if (visited[nIdx] || !isChannel[nIdx]) continue;
      visited[nIdx] = 1;
      nearestSlopePot[nIdx] = seedPot;
      if (tiles[ny][nx].surface === 'water') {
        kind[nIdx] = 1;
      }
      bfsQueue.push(nIdx);
    }
  }

  // Anchor dead-end channel tips (1 water neighbor) as either uphill springs (+25) or downhill outlets (-25)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (kind[idx] !== 1 || fixedPot[idx]) continue;
      let nbCount = 0;
      for (const [dx, dy] of DIRS4) {
        if (isWaterOrBridge(world, x + dx, y + dy)) nbCount++;
      }
      if (nbCount === 1) {
        potential[idx] =
          potential[idx] > nearestSlopePot[idx] ? potential[idx] + 25 : potential[idx] - 25;
        fixedPot[idx] = 1;
      }
    }
  }

  // 3. Harmonic relaxation on flat flowing channel tiles -> strictly monotonic potential downhill!
  const freeChannelIndices: number[] = [];
  for (let i = 0; i < total; i++) {
    if ((kind[i] === 1 || (isChannel[i] && visited[i])) && !fixedPot[i]) {
      freeChannelIndices.push(i);
    }
  }
  if (freeChannelIndices.length > 0) {
    for (let iter = 0; iter < 32; iter++) {
      for (let k = 0; k < freeChannelIndices.length; k++) {
        const idx = freeChannelIndices[k];
        const x = idx % size;
        const y = (idx - x) / size;
        let sum = 0;
        let cnt = 0;
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx;
          const ny = y + dy;
          if (!isWaterOrBridge(world, nx, ny)) continue;
          sum += potential[ny * size + nx];
          cnt++;
        }
        if (cnt > 0) potential[idx] = sum / cnt;
      }
    }
  }

  // 4. Compute smooth unit world-space flow vectors (dirX, dirY) for every flowing tile
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (kind[idx] === 0) continue;

      const span = getTileHeightSpan(heights, x, y);
      let fx = 0;
      let fy = 0;

      if (span >= 1) {
        // Exact topographic downhill slope vector from the 4 corner heights
        const h0 = heights[y][x];
        const h1 = heights[y][x + 1];
        const h2 = heights[y + 1][x + 1];
        const h3 = heights[y + 1][x];
        fx = (h0 + h3 - (h1 + h2)) * 0.5;
        fy = (h0 + h1 - (h3 + h2)) * 0.5;
      } else {
        // Negative gradient of smoothed hydraulic potential across adjacent water/bridge neighbors
        const herePot = potential[idx];
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx;
          const ny = y + dy;
          if (!isWaterOrBridge(world, nx, ny)) continue;
          const diff = herePot - potential[ny * size + nx];
          fx += dx * diff;
          fy += dy * diff;
        }
      }

      const len = Math.hypot(fx, fy);
      if (len > 1e-4) {
        dirX[idx] = fx / len;
        dirY[idx] = fy / len;
      } else {
        // Fallback along first connected channel axis
        for (const [dx, dy] of DIRS4) {
          if (isWaterOrBridge(world, x + dx, y + dy)) {
            dirX[idx] = dx;
            dirY[idx] = dy;
            break;
          }
        }
      }
    }
  }

  const field: WaterFlowField = { size, kind, dirX, dirY };
  flowCache.set(world, field);
  return field;
}

/**
 * Returns true if (x, y) is a flowing stream tile (either sloped rapids or a narrow channel
 * connected to sloped/waterfall water, excluding 2x2+ calm ponds).
 */
export function isFlowingStreamTile(world: WorldState, x: number, y: number): boolean {
  if (!isInBounds(x, y, world.size)) return false;
  const field = getWaterFlowField(world);
  return field.kind[y * world.size + x] === 1;
}

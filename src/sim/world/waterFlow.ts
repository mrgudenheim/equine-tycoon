import type { WorldState } from '../types';
import { getTileAvgHeight, getTileHeightSpan, isInBounds } from './tileGrid';

export interface WaterFlowField {
  size: number;
  /** 0 = calm water (pond/lake/flat endpoint/isolated puddle), 1 = flowing stream/rapids, 2 = waterfall */
  kind: Uint8Array;
  /** World-space unit flow vector X (-1..+1) */
  dirX: Float32Array;
  /** World-space unit flow vector Y (-1..+1) */
  dirY: Float32Array;
  /** World cardinal side (0=N, 1=E, 2=S, 3=W, -1=none) where primary stream enters */
  inDir: Int8Array;
  /** World cardinal side (0=N, 1=E, 2=S, 3=W, -1=none) where primary stream exits */
  outDir: Int8Array;
  /** 4-bit bitmask of all incoming water sides (supports T-merges & 4-way junctions) */
  inMask: Uint8Array;
  /** 4-bit bitmask of all outgoing water sides (supports T-splits & 4-way junctions) */
  outMask: Uint8Array;
}

const flowCache = new WeakMap<WorldState, WaterFlowField>();

export function invalidateWaterFlowCache(world: WorldState): void {
  flowCache.delete(world);
}

// Canonical cardinal order matching renderer sides: 0 = N (0,-1), 1 = E (+1,0), 2 = S (0,+1), 3 = W (-1,0)
const CARDINAL_DIRS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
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

function countWaterNeighbors(world: WorldState, x: number, y: number): number {
  let c = 0;
  for (let d = 0; d < 4; d++) {
    if (isWaterOrBridge(world, x + CARDINAL_DIRS[d][0], y + CARDINAL_DIRS[d][1])) c++;
  }
  return c;
}

/**
 * Compute (and cache) water flow classification & exact entry/exit edges for all water tiles:
 * - Waterfalls (span >= 2) and sloped rapids (span === 1) flow downhill.
 * - Flat 1-tile-wide interior channel tiles (>= 2 water/bridge neighbors, not in a 2x2 pond block)
 *   connected to any sloped/waterfall water tile flow smoothly along the channel from their upstream
 *   water neighbor to their downstream water neighbor (curving cleanly around 90-degree bends).
 * - Flat first/last endpoint tiles (only 1 water neighbor) and 2x2+ pond tiles remain calm (kind = 0).
 */
export function getWaterFlowField(world: WorldState): WaterFlowField {
  const cached = flowCache.get(world);
  if (cached && cached.size === world.size) return cached;

  const { size, heights, tiles } = world;
  const total = size * size;
  const kind = new Uint8Array(total);
  const dirX = new Float32Array(total);
  const dirY = new Float32Array(total);
  const inDir = new Int8Array(total).fill(-1);
  const outDir = new Int8Array(total).fill(-1);
  const inMask = new Uint8Array(total);
  const outMask = new Uint8Array(total);

  const isPond = new Uint8Array(total);
  const isChannel = new Uint8Array(total);
  const isFlatEndpoint = new Uint8Array(total);
  const potential = new Float32Array(total);
  const fixedPot = new Uint8Array(total);

  const bfsQueue: number[] = [];

  // 1. Classify waterfalls, sloped streams, pond blocks, flat endpoints & interior channel tiles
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
        const nbs = countWaterNeighbors(world, x, y);
        if (surface === 'water' && nbs <= 1) {
          // Flat first/last tile in a stream (springhead or end pool): stays calm, not flowing
          isFlatEndpoint[idx] = 1;
        } else {
          // Interior flat narrow channel tile (or bridge spanning a channel)
          isChannel[idx] = 1;
        }
      }
    }
  }

  // 2. Flood-fill from all sloped/waterfall water tiles through connected narrow channel tiles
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
    for (let d = 0; d < 4; d++) {
      const nx = cx + CARDINAL_DIRS[d][0];
      const ny = cy + CARDINAL_DIRS[d][1];
      if (!isInBounds(nx, ny, size)) continue;
      const nIdx = ny * size + nx;
      if (visited[nIdx]) continue;
      if (isChannel[nIdx]) {
        visited[nIdx] = 1;
        nearestSlopePot[nIdx] = seedPot;
        if (tiles[ny][nx].surface === 'water') {
          kind[nIdx] = 1;
        }
        bfsQueue.push(nIdx);
      } else if (isFlatEndpoint[nIdx]) {
        // Anchor flat endpoint potential so interior tiles flow cleanly away from uphill springs / toward outlets
        visited[nIdx] = 1;
        nearestSlopePot[nIdx] = seedPot;
        potential[nIdx] =
          potential[nIdx] > seedPot ? potential[nIdx] + 25 : potential[nIdx] - 25;
        fixedPot[nIdx] = 1;
      }
    }
  }

  // 3. Harmonic relaxation on interior flowing channel tiles -> strictly monotonic potential downhill!
  const freeChannelIndices: number[] = [];
  for (let i = 0; i < total; i++) {
    if ((kind[i] === 1 || (isChannel[i] && visited[i])) && !fixedPot[i]) {
      freeChannelIndices.push(i);
    }
  }
  if (freeChannelIndices.length > 0) {
    for (let iter = 0; iter < 40; iter++) {
      for (let k = 0; k < freeChannelIndices.length; k++) {
        const idx = freeChannelIndices[k];
        const x = idx % size;
        const y = (idx - x) / size;
        let sum = 0;
        let cnt = 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + CARDINAL_DIRS[d][0];
          const ny = y + CARDINAL_DIRS[d][1];
          if (!isWaterOrBridge(world, nx, ny)) continue;
          sum += potential[ny * size + nx];
          cnt++;
        }
        if (cnt > 0) potential[idx] = sum / cnt;
      }
    }
  }

  // 4. Determine exact upstream entry edge (inDir) & downstream exit edge (outDir) connecting adjacent water tiles
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (kind[idx] === 0) continue;

      const span = getTileHeightSpan(heights, x, y);
      const herePot = potential[idx];

      // Gather connected water/bridge neighbors with their hydraulic potentials
      const neighbors: { d: number; pot: number; isPondNb: boolean }[] = [];
      for (let d = 0; d < 4; d++) {
        const nx = x + CARDINAL_DIRS[d][0];
        const ny = y + CARDINAL_DIRS[d][1];
        if (!isWaterOrBridge(world, nx, ny)) continue;
        const nIdx = ny * size + nx;
        neighbors.push({ d, pot: potential[nIdx], isPondNb: isPond[nIdx] === 1 });
      }

      if (neighbors.length >= 2) {
        // Connect upstream water neighbor(s) -> downstream water neighbor(s) (handles straights, bends, T-splits, T-merges & 4-ways!)
        neighbors.sort((a, b) => b.pot - a.pot);
        const up = neighbors[0];
        const down = neighbors[neighbors.length - 1];
        inDir[idx] = up.d;
        outDir[idx] = down.d;

        let iMask = 0;
        let oMask = 0;
        for (const nb of neighbors) {
          if (nb.pot > herePot + 0.05 && !nb.isPondNb) {
            iMask |= 1 << nb.d;
          } else if (nb.pot < herePot - 0.05 || nb.isPondNb) {
            oMask |= 1 << nb.d;
          }
        }
        // Guarantee at least one entry and one exit (and classify every connected neighbor on T/4-way tiles)
        if (iMask === 0) iMask |= 1 << up.d;
        if (oMask === 0) oMask |= 1 << down.d;
        for (const nb of neighbors) {
          const bit = 1 << nb.d;
          if ((iMask & bit) === 0 && (oMask & bit) === 0) {
            if (nb.pot >= herePot) iMask |= bit;
            else oMask |= bit;
          }
        }
        inMask[idx] = iMask;
        outMask[idx] = oMask;

        // World vector from entry edge midpoint to exit edge midpoint
        const fx = CARDINAL_DIRS[down.d][0] - CARDINAL_DIRS[up.d][0];
        const fy = CARDINAL_DIRS[down.d][1] - CARDINAL_DIRS[up.d][1];
        const len = Math.hypot(fx, fy);
        if (len > 1e-4) {
          dirX[idx] = fx / len;
          dirY[idx] = fy / len;
        }
      } else if (neighbors.length === 1) {
        // Sloped/waterfall tile with 1 water neighbor: align strictly with that connected water edge!
        const nb = neighbors[0];
        const opp = (nb.d + 2) & 3;
        if (nb.pot >= herePot && !nb.isPondNb) {
          inDir[idx] = nb.d;
          outDir[idx] = opp;
        } else {
          inDir[idx] = opp;
          outDir[idx] = nb.d;
        }
        inMask[idx] = 1 << inDir[idx];
        outMask[idx] = 1 << outDir[idx];
        dirX[idx] = CARDINAL_DIRS[outDir[idx]][0];
        dirY[idx] = CARDINAL_DIRS[outDir[idx]][1];
      } else if (span >= 1) {
        // Isolated sloped/cliff water tile with 0 neighbors: align with steepest cardinal downhill axis
        const h0 = heights[y][x];
        const h1 = heights[y][x + 1];
        const h2 = heights[y + 1][x + 1];
        const h3 = heights[y + 1][x];
        const gx = (h0 + h3 - (h1 + h2)) * 0.5;
        const gy = (h0 + h1 - (h3 + h2)) * 0.5;
        let bestOut = 2;
        if (Math.abs(gx) >= Math.abs(gy)) {
          bestOut = gx >= 0 ? 1 : 3;
        } else {
          bestOut = gy >= 0 ? 2 : 0;
        }
        outDir[idx] = bestOut;
        inDir[idx] = (bestOut + 2) & 3;
        inMask[idx] = 1 << inDir[idx];
        outMask[idx] = 1 << outDir[idx];
        dirX[idx] = CARDINAL_DIRS[bestOut][0];
        dirY[idx] = CARDINAL_DIRS[bestOut][1];
      }
    }
  }

  const field: WaterFlowField = { size, kind, dirX, dirY, inDir, outDir, inMask, outMask };
  flowCache.set(world, field);
  return field;
}

/**
 * Returns true if (x, y) is a flowing stream tile (sloped rapids or an interior narrow channel
 * connected to sloped/waterfall water; excludes calm 2x2+ ponds and flat first/last endpoints).
 */
export function isFlowingStreamTile(world: WorldState, x: number, y: number): boolean {
  if (!isInBounds(x, y, world.size)) return false;
  const field = getWaterFlowField(world);
  return field.kind[y * world.size + x] === 1;
}

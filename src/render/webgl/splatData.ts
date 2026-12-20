import { BIOME_DEFS } from '../../sim/config';
import { canTileGrowGrass } from '../../sim/systems/maintenance';
import type { BiomeId, Rotation, SurfaceType, WorldState } from '../../sim/types';
import { getEdge, getTileEdges, getTileHeightSpan } from '../../sim/world/tileGrid';
import { getWaterFlowField } from '../../sim/world/waterFlow';
import { ELEV_PX, vertexToIso } from '../isoMath';

/**
 * Compact numeric IDs matching the GPU terrain splatting shader (terrainSplat.ts).
 */
export const SURFACE_TO_ID: Record<SurfaceType, number> = {
  grass: 0,
  path_cobble: 1,
  bridle_trail: 2,
  sand: 3,
  fiber_sand: 4,
  barn_floor: 5,
  path_gravel: 6,
  dirt: 7,
  track_turf: 8,
  track_dirt: 9,
  water: 10,
  wood_bridge: 11,
};

export const WATER_SDF_SCALE = 4; // 4x sub-tile resolution (144x144 for a 36x36 estate)

export interface TerrainSplatBuffers {
  size: number;
  /** size x size RGBA8: R=surfaceId, G=grassHeight, B=grazingOrFooting, A=manure */
  surfaceData: Uint8Array;
  /** (size*4) x (size*4) RGBA8: R=smooth water SDF (128=shore), G=flowX, B=flowY, A=cliffMask */
  waterSdfData: Uint8Array;
  sdfSize: number;
}

export interface TerrainMeshBuffers {
  /** Interleaved or separate vertex arrays for PixiJS v8 MeshGeometry */
  positions: Float32Array;
  /** World tile coordinates (0..size, 0..size) for rotation-invariant UV & splat lookups */
  worldCoords: Float32Array;
  /** Smooth per-vertex directional slope lighting (-1..+1) and normalized elevation (0..1) packed in vec2 */
  slopeAndElev: Float32Array;
  /** Smooth per-vertex world slope gradient (gx, gy) for curved contour wisps & downhill grass strokes */
  slopeGrad: Float32Array;
  /** Smooth per-vertex Laplacian curvature (-1..+1): >0 convex ridge/crest, <0 concave valley/base */
  curvature: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
}

export interface IslandSkirtBuffers {
  positions: Float32Array;
  /** u = position along edge, v = 0 at turf lip .. 1 at bottom soil base, side = 0 (right) or 1 (left) */
  uvs: Float32Array;
  sides: Float32Array;
  indices: Uint32Array;
}

/**
 * Parse a #rrggbb hex string into normalized [0..1] RGB floats for GLSL uniforms.
 */
export function hexToRgbVec3(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.7, 0.78, 0.45];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

export interface BiomeShaderColors {
  grassRgb: [number, number, number];
  dirtRgb: [number, number, number];
  waterRgb: [number, number, number];
  cliffLeftRgb: [number, number, number];
  cliffRightRgb: [number, number, number];
  skyTopRgb: [number, number, number];
  skyMidRgb: [number, number, number];
  skyBotRgb: [number, number, number];
}

export function getBiomeShaderColors(
  biome: BiomeId,
  weather: WorldState['weather']
): BiomeShaderColors {
  const def = BIOME_DEFS[biome] ?? BIOME_DEFS.meadow;
  const sky =
    weather === 'snowy'
      ? def.skySnowy
      : weather === 'rainy'
        ? def.skyRainy
        : weather === 'partly_cloudy'
          ? def.skyCloudy
          : def.skySunny;
  return {
    grassRgb: hexToRgbVec3(def.grassHex),
    dirtRgb: hexToRgbVec3(def.dirtHex),
    waterRgb: hexToRgbVec3(def.waterHex),
    cliffLeftRgb: hexToRgbVec3(def.cliffLeftHex),
    cliffRightRgb: hexToRgbVec3(def.cliffRightHex),
    skyTopRgb: hexToRgbVec3(sky[0]),
    skyMidRgb: hexToRgbVec3(sky[1]),
    skyBotRgb: hexToRgbVec3(sky[2]),
  };
}

/**
 * Fast 2-pass Chamfer distance transform returning distances in sub-tile units.
 */
function computeChamferDistance(mask: Uint8Array, w: number, h: number, targetVal: number): Float32Array {
  const n = w * h;
  const dist = new Float32Array(n);
  const INF = 1e6;
  for (let i = 0; i < n; i++) {
    dist[i] = mask[i] === targetVal ? 0 : INF;
  }
  const D1 = 1.0;
  const D2 = 1.41421356;

  // Forward pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let d = dist[row + x];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[row + x - 1] + D1);
      if (y > 0) {
        d = Math.min(d, dist[row - w + x] + D1);
        if (x > 0) d = Math.min(d, dist[row - w + x - 1] + D2);
        if (x < w - 1) d = Math.min(d, dist[row - w + x + 1] + D2);
      }
      dist[row + x] = d;
    }
  }

  // Backward pass
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      let d = dist[row + x];
      if (d === 0) continue;
      if (x < w - 1) d = Math.min(d, dist[row + x + 1] + D1);
      if (y < h - 1) {
        d = Math.min(d, dist[row + w + x] + D1);
        if (x > 0) d = Math.min(d, dist[row + w + x - 1] + D2);
        if (x < w - 1) d = Math.min(d, dist[row + w + x + 1] + D2);
      }
      dist[row + x] = d;
    }
  }
  return dist;
}

/**
 * Separable 3-tap box blur for rounding 90-degree tile bends into organic watercolor shorelines.
 */
function smoothField(src: Float32Array, w: number, h: number, passes: number): Float32Array {
  let cur = new Float32Array(src);
  let tmp = new Float32Array(src.length);
  for (let p = 0; p < passes; p++) {
    // Horizontal
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        tmp[row + x] = (cur[row + xm] + cur[row + x] * 2 + cur[row + xp]) * 0.25;
      }
    }
    // Vertical
    for (let y = 0; y < h; y++) {
      const ym = (y > 0 ? y - 1 : 0) * w;
      const y0 = y * w;
      const yp = (y < h - 1 ? y + 1 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        cur[y0 + x] = (tmp[ym + x] + tmp[y0 + x] * 2 + tmp[yp + x]) * 0.25;
      }
    }
  }
  return cur;
}

function dirBitToVec(mask: number): [number, number] {
  // World directions: bit 0=N(0,-1), 1=E(1,0), 2=S(0,1), 3=W(-1,0)
  let dx = 0;
  let dy = 0;
  if (mask & 1) dy -= 1;
  if (mask & 2) dx += 1;
  if (mask & 4) dy += 1;
  if (mask & 8) dx -= 1;
  return [dx, dy];
}

/**
 * Water-masked smoothing so creek flow vectors curve smoothly around bends without
 * dry-land zeros diluting stream banks or bleeding into calm ponds.
 */
function smoothWaterFlowField(
  srcX: Float32Array,
  srcY: Float32Array,
  waterMask: Uint8Array,
  w: number,
  h: number,
  passes: number
): [Float32Array, Float32Array] {
  let curX = new Float32Array(srcX);
  let curY = new Float32Array(srcY);
  let nxtX = new Float32Array(srcX.length);
  let nxtY = new Float32Array(srcY.length);

  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!waterMask[i]) {
          nxtX[i] = 0;
          nxtY[i] = 0;
          continue;
        }
        let sx = curX[i] * 2;
        let sy = curY[i] * 2;
        let wt = 2;
        const neighbors = [
          x > 0 ? i - 1 : -1,
          x < w - 1 ? i + 1 : -1,
          y > 0 ? i - w : -1,
          y < h - 1 ? i + w : -1,
        ];
        for (const ni of neighbors) {
          if (ni >= 0 && waterMask[ni]) {
            sx += curX[ni];
            sy += curY[ni];
            wt += 1;
          }
        }
        nxtX[i] = sx / wt;
        nxtY[i] = sy / wt;
      }
    }
    const tx = curX; curX = nxtX; nxtX = tx;
    const ty = curY; curY = nxtY; nxtY = ty;
  }
  return [curX, curY];
}

function isTileInPondBlock(tiles: WorldState['tiles'], size: number, x: number, y: number): boolean {
  const isW = (cx: number, cy: number) =>
    cx >= 0 &&
    cy >= 0 &&
    cx < size &&
    cy < size &&
    (tiles[cy][cx].surface === 'water' || tiles[cy][cx].surface === 'wood_bridge');
  return (
    (isW(x - 1, y - 1) && isW(x, y - 1) && isW(x - 1, y)) ||
    (isW(x + 1, y - 1) && isW(x, y - 1) && isW(x + 1, y)) ||
    (isW(x - 1, y + 1) && isW(x, y + 1) && isW(x - 1, y)) ||
    (isW(x + 1, y + 1) && isW(x, y + 1) && isW(x + 1, y))
  );
}

const CARDINAL_OFFSETS: readonly [number, number, number][] = [
  [0, -1, 0], // North
  [1, 0, 1],  // East
  [0, 1, 2],  // South
  [-1, 0, 3], // West
];

/**
 * Compute visual wear/health (0..100) for a tile's surface metadata texture.
 * Grass tiles occupied by fixtures/scenery (e.g. hay feeders, troughs, shelters) inherit
 * surrounding unfenced grazed pasture wear so they blend naturally instead of forming green islands.
 */
function computeVisualWearVal(world: WorldState, wx: number, wy: number): number {
  const { size, tiles } = world;
  const tile = tiles[wy][wx];
  if (
    tile.surface === 'sand' ||
    tile.surface === 'fiber_sand' ||
    tile.surface === 'track_dirt' ||
    tile.surface === 'track_turf'
  ) {
    return Math.max(0, Math.min(100, tile.footingQuality ?? 100));
  }
  const own = Math.max(0, Math.min(100, tile.grazingHealth ?? 100));
  if (tile.surface === 'grass' && tile.object !== null && tile.object.type !== 'none') {
    const edges = getTileEdges(wx, wy);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < CARDINAL_OFFSETS.length; i++) {
      const [dx, dy, eIdx] = CARDINAL_OFFSETS[i];
      const nx = wx + dx;
      const ny = wy + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      if (getEdge(world, edges[eIdx]) !== 'none') continue;
      const nb = tiles[ny][nx];
      if (nb.surface === 'grass' && (nb.object === null || nb.object.type === 'none')) {
        sum += Math.max(0, Math.min(100, nb.grazingHealth ?? 100));
        count++;
      }
    }
    if (count > 0) {
      const avg = sum / count;
      if (avg < own) {
        return own * 0.15 + avg * 0.85;
      }
    }
  }
  return own;
}

/**
 * Build compact RGBA data textures describing surface types, pasture/footing wear,
 * smoothed curved water SDF, flow vectors, and steep cliff flags.
 */
export function buildTerrainSplatBuffers(world: WorldState): TerrainSplatBuffers {
  const { size, tiles, heights } = world;
  const surfaceData = new Uint8Array(size * size * 4);
  const waterFlow = getWaterFlowField(world);

  const sdfSize = size * WATER_SDF_SCALE;
  const waterMask = new Uint8Array(sdfSize * sdfSize);
  const cliffSub = new Float32Array(sdfSize * sdfSize);
  const flowXSub = new Float32Array(sdfSize * sdfSize);
  const flowYSub = new Float32Array(sdfSize * sdfSize);

  for (let wy = 0; wy < size; wy++) {
    for (let wx = 0; wx < size; wx++) {
      const tile = tiles[wy][wx];
      const id = SURFACE_TO_ID[tile.surface] ?? 0;
      const idx4 = (wy * size + wx) * 4;
      const grassH = canTileGrowGrass(tile)
        ? Math.max(0, Math.min(100, tile.grassHeight ?? 24))
        : 12;
      const wearVal = computeVisualWearVal(world, wx, wy);
      const manure = Math.max(0, Math.min(100, tile.manure ?? 0));

      surfaceData[idx4] = id;
      surfaceData[idx4 + 1] = Math.round((grassH / 100) * 255);
      surfaceData[idx4 + 2] = Math.round((wearVal / 100) * 255);
      surfaceData[idx4 + 3] = Math.round((manure / 100) * 255);

      const isWaterLike = tile.surface === 'water' || tile.surface === 'wood_bridge';
      const isCliff = getTileHeightSpan(heights, wx, wy) >= 2 ? 1 : 0;

      // True flow vector: (0,0) on dry land & calm 2x2+ ponds; lively unit vector on creeks & waterfalls
      const fIdx = wy * size + wx;
      let fvx = 0;
      let fvy = 0;
      if (isWaterLike) {
        if (waterFlow.kind[fIdx] >= 1) {
          const dx = waterFlow.dirX[fIdx];
          const dy = waterFlow.dirY[fIdx];
          const dLen = Math.hypot(dx, dy);
          if (dLen > 0.05) {
            fvx = dx / dLen;
            fvy = dy / dLen;
          } else {
            const [inX, inY] = dirBitToVec(waterFlow.inMask[fIdx]);
            const [outX, outY] = dirBitToVec(waterFlow.outMask[fIdx]);
            const rx = outX - inX;
            const ry = outY - inY;
            const rLen = Math.hypot(rx, ry);
            if (rLen > 0.05) {
              fvx = rx / rLen;
              fvy = ry / rLen;
            }
          }
        } else if (!isTileInPondBlock(tiles, size, wx, wy)) {
          // Flat 1-tile-wide decorative creek: gently flow along its connected channel neighbors
          const isW = (nx: number, ny: number) =>
            nx >= 0 &&
            ny >= 0 &&
            nx < size &&
            ny < size &&
            (tiles[ny][nx].surface === 'water' || tiles[ny][nx].surface === 'wood_bridge');
          const nbs: Array<[number, number]> = [];
          if (isW(wx, wy - 1)) nbs.push([0, -1]);
          if (isW(wx + 1, wy)) nbs.push([1, 0]);
          if (isW(wx, wy + 1)) nbs.push([0, 1]);
          if (isW(wx - 1, wy)) nbs.push([-1, 0]);
          if (nbs.length >= 2) {
            // Orient tangent consistently downstream (+x/+y bias)
            let tx = nbs[1][0] - nbs[0][0];
            let ty = nbs[1][1] - nbs[0][1];
            if (tx + ty < 0) {
              tx = -tx;
              ty = -ty;
            }
            const tLen = Math.hypot(tx, ty);
            if (tLen > 0.05) {
              fvx = (tx / tLen) * 0.85;
              fvy = (ty / tLen) * 0.85;
            }
          } else if (nbs.length === 1) {
            // Creek headwater/mouth endpoint: flow along connection axis
            let tx = nbs[0][0];
            let ty = nbs[0][1];
            if (tx + ty < 0) {
              tx = -tx;
              ty = -ty;
            }
            fvx = tx * 0.72;
            fvy = ty * 0.72;
          }
        }
      }

      const sx0 = wx * WATER_SDF_SCALE;
      const sy0 = wy * WATER_SDF_SCALE;
      for (let dy = 0; dy < WATER_SDF_SCALE; dy++) {
        const row = (sy0 + dy) * sdfSize + sx0;
        for (let dx = 0; dx < WATER_SDF_SCALE; dx++) {
          const si = row + dx;
          waterMask[si] = isWaterLike ? 1 : 0;
          cliffSub[si] = isCliff;
          flowXSub[si] = fvx;
          flowYSub[si] = fvy;
        }
      }
    }
  }

  // Signed distance field: positive inside water, negative outside water
  const distToDry = computeChamferDistance(waterMask, sdfSize, sdfSize, 0);
  const distToWater = computeChamferDistance(waterMask, sdfSize, sdfSize, 1);
  const rawSdf = new Float32Array(sdfSize * sdfSize);
  for (let i = 0; i < rawSdf.length; i++) {
    rawSdf[i] = waterMask[i] === 1 ? distToDry[i] - 0.5 : -(distToWater[i] - 0.5);
  }
  // 3 smoothing passes round outer corners into natural curved streams & ponds,
  // while capping dry sub-tiles keeps water tightly contained inside actual water tiles
  // (preventing concave bends or waterfalls from spilling across adjacent non-water tiles).
  const smoothedSdf = smoothField(rawSdf, sdfSize, sdfSize, 3);
  for (let i = 0; i < smoothedSdf.length; i++) {
    if (waterMask[i] === 0 && smoothedSdf[i] > 0.0) {
      smoothedSdf[i] = 0.0;
    }
  }
  // 3 smoothing passes round rectangular cliff tiles into organic curved hillside bands
  const smoothedCliff = smoothField(cliffSub, sdfSize, sdfSize, 3);
  // Water-only flow smoothing keeps calm ponds at exact (0,0) while curving creek flow around bends
  const [smoothedFlowX, smoothedFlowY] = smoothWaterFlowField(
    flowXSub,
    flowYSub,
    waterMask,
    sdfSize,
    sdfSize,
    3
  );

  const waterSdfData = new Uint8Array(sdfSize * sdfSize * 4);
  const maxRange = WATER_SDF_SCALE * 2.2;
  for (let i = 0; i < smoothedSdf.length; i++) {
    const normSdf = Math.max(-1, Math.min(1, smoothedSdf[i] / maxRange));
    const idx4 = i * 4;
    waterSdfData[idx4] = Math.round((normSdf * 0.5 + 0.5) * 255);
    waterSdfData[idx4 + 1] = Math.round((Math.max(-1, Math.min(1, smoothedFlowX[i])) * 0.5 + 0.5) * 255);
    waterSdfData[idx4 + 2] = Math.round((Math.max(-1, Math.min(1, smoothedFlowY[i])) * 0.5 + 0.5) * 255);
    waterSdfData[idx4 + 3] = Math.round(Math.max(0, Math.min(1, smoothedCliff[i])) * 255);
  }

  return {
    size,
    surfaceData,
    waterSdfData,
    sdfSize,
  };
}

/**
 * Fast O(size^2) surface-only metadata buffer update (used when grass/manure/footing changes
 * without altering water tiles or terrain heights, avoiding 144x144 Chamfer SDF rebuilds).
 */
export function buildSurfaceDataOnly(world: WorldState): Uint8Array {
  const { size, tiles } = world;
  const surfaceData = new Uint8Array(size * size * 4);
  for (let wy = 0; wy < size; wy++) {
    const row = tiles[wy];
    for (let wx = 0; wx < size; wx++) {
      const tile = row[wx];
      const id = SURFACE_TO_ID[tile.surface] ?? 0;
      const idx4 = (wy * size + wx) * 4;
      const grassH = canTileGrowGrass(tile)
        ? Math.max(0, Math.min(100, tile.grassHeight ?? 24))
        : 12;
      const wearVal = computeVisualWearVal(world, wx, wy);
      const manure = Math.max(0, Math.min(100, tile.manure ?? 0));

      surfaceData[idx4] = id;
      surfaceData[idx4 + 1] = Math.round((grassH / 100) * 255);
      surfaceData[idx4 + 2] = Math.round((wearVal / 100) * 255);
      surfaceData[idx4 + 3] = Math.round((manure / 100) * 255);
    }
  }
  return surfaceData;
}

/**
 * Water & elevation topology key — only changes when water/bridge tiles or vertex heights change,
 * letting routine grass/grazing/manure ticks skip the expensive 144x144 Chamfer water SDF pass.
 */
export function computeWaterTopologyKey(world: WorldState): string {
  const { size, tiles, heights } = world;
  let hw = 2166136261 >>> 0;
  let hh = 2166136261 >>> 0;
  for (let y = 0; y < size; y++) {
    const row = tiles[y];
    for (let x = 0; x < size; x++) {
      const surf = row[x].surface;
      const wFlag = surf === 'water' ? 1 : surf === 'wood_bridge' ? 2 : 0;
      hw = Math.imul(hw ^ (wFlag + 3), 16777619) >>> 0;
    }
  }
  for (let vy = 0; vy <= size; vy++) {
    const hrow = heights[vy];
    for (let vx = 0; vx <= size; vx++) {
      hh = Math.imul(hh ^ (hrow[vx] + 17), 16777619) >>> 0;
    }
  }
  return `${size}:${hw.toString(36)}:${hh.toString(36)}`;
}

/**
 * Compute a lightweight deterministic signature of terrain surfaces & heights so GPU buffers
 * only rebuild when tiles or elevation actually change (zero per-frame rebuild overhead).
 */
export function computeTerrainVersionKey(world: WorldState): string {
  const { size, tiles, heights } = world;
  let h1 = 2166136261 >>> 0;
  let h2 = 2166136261 >>> 0;
  for (let y = 0; y < size; y++) {
    const row = tiles[y];
    for (let x = 0; x < size; x++) {
      const t = row[x];
      const id = SURFACE_TO_ID[t.surface] ?? 0;
      const gh = ((t.grassHeight ?? 24) / 8) | 0;
      const gr = ((t.grazingHealth ?? 100) / 10) | 0;
      const mn = ((t.manure ?? 0) / 10) | 0;
      const fq = ((t.footingQuality ?? 100) / 10) | 0;
      h1 = Math.imul(h1 ^ (id | (gh << 4) | (gr << 8) | (mn << 12) | (fq << 16)), 16777619) >>> 0;
    }
  }
  for (let vy = 0; vy <= size; vy++) {
    const hrow = heights[vy];
    for (let vx = 0; vx <= size; vx++) {
      h2 = Math.imul(h2 ^ (hrow[vx] + 17), 16777619) >>> 0;
    }
  }
  return `${size}:${world.biome ?? 'meadow'}:${h1.toString(36)}:${h2.toString(36)}`;
}

/**
 * Compute an elevation-only version key so mesh vertex positions only rebuild on sculpt or camera rotation.
 */
export function computeGeometryVersionKey(
  heights: number[][],
  rotation: Rotation,
  size: number
): string {
  let h = 2166136261 >>> 0;
  for (let vy = 0; vy <= size; vy++) {
    const hrow = heights[vy];
    for (let vx = 0; vx <= size; vx++) {
      h = Math.imul(h ^ (hrow[vx] + 31), 16777619) >>> 0;
    }
  }
  return `${size}:${rotation}:${h.toString(36)}`;
}

/**
 * Build the indexed isometric heightfield mesh matching vertexToIso() 1:1.
 * Shared vertices across the (size+1)x(size+1) grid yield smooth organic hill shading
 * (1,369 verts & 2,592 tris for a 36x36 map) with zero polygonal facet seams, while
 * carrying rich directional slope lighting and smooth world slope gradients (gx, gy).
 */
export function buildTerrainMeshBuffers(
  heights: number[][],
  rotation: Rotation,
  size: number
): TerrainMeshBuffers {
  const vertsPerSide = size + 1;
  const vertexCount = vertsPerSide * vertsPerSide;
  const positions = new Float32Array(vertexCount * 2);
  const worldCoords = new Float32Array(vertexCount * 2);
  const slopeAndElev = new Float32Array(vertexCount * 2);
  const slopeGrad = new Float32Array(vertexCount * 2);
  const curvature = new Float32Array(vertexCount);

  for (let vy = 0; vy <= size; vy++) {
    for (let vx = 0; vx <= size; vx++) {
      const idx = vy * vertsPerSide + vx;
      const h = heights[vy][vx];
      const pt = vertexToIso(vx, vy, h, rotation, size);
      positions[idx * 2] = pt.sx;
      positions[idx * 2 + 1] = pt.sy;
      worldCoords[idx * 2] = vx;
      worldCoords[idx * 2 + 1] = vy;

      // Smooth central-difference world slope gradient (gx = dh/dx, gy = dh/dy)
      const hW = heights[vy][Math.max(0, vx - 1)];
      const hE = heights[vy][Math.min(size, vx + 1)];
      const hN = heights[Math.max(0, vy - 1)][vx];
      const hS = heights[Math.min(size, vy + 1)][vx];
      const spanX = (vx === 0 || vx === size) ? 1 : 2;
      const spanY = (vy === 0 || vy === size) ? 1 : 2;
      const gx = (hE - hW) / spanX;
      const gy = (hS - hN) / spanY;

      // Rotate gradient into current camera rotated-grid space (grx, gry) matching rotateVertex()
      let grx = gx;
      let gry = gy;
      if (rotation === 1) {
        grx = gy;
        gry = -gx;
      } else if (rotation === 2) {
        grx = -gx;
        gry = -gy;
      } else if (rotation === 3) {
        grx = -gy;
        gry = gx;
      }

      // Upper-left estate sunlight: back-left (+grx) brightest, front-left (-gry) warm lit,
      // back-right (+gry) soft shaded, front-right (-grx) deeply shaded — clear even on 1-step ramps
      const rawShade = grx * 0.88 - gry * 0.54;
      const smoothShade = Math.tanh(rawShade * 1.35);

      // Smooth isotropic 8-neighbor Laplacian curvature: >0 on ridge crests/peaks, <0 at slope bases/valleys
      const vxW = Math.max(0, vx - 1);
      const vxE = Math.min(size, vx + 1);
      const vyN = Math.max(0, vy - 1);
      const vyS = Math.min(size, vy + 1);
      const hAvg =
        (heights[vy][vxW] +
          heights[vy][vxE] +
          heights[vyN][vx] +
          heights[vyS][vx] +
          0.5 *
            (heights[vyN][vxW] +
              heights[vyN][vxE] +
              heights[vyS][vxW] +
              heights[vyS][vxE])) /
        6.0;
      const smoothCurv = Math.tanh((h - hAvg) * 1.65);

      slopeAndElev[idx * 2] = smoothShade;
      slopeAndElev[idx * 2 + 1] = Math.min(1, h / 12);
      slopeGrad[idx * 2] = gx;
      slopeGrad[idx * 2 + 1] = gy;
      curvature[idx] = smoothCurv;
    }
  }

  const indexCount = size * size * 6;
  const indices = new Uint32Array(indexCount);
  let ptr = 0;
  for (let wy = 0; wy < size; wy++) {
    for (let wx = 0; wx < size; wx++) {
      const i0 = wy * vertsPerSide + wx;           // NW
      const i1 = wy * vertsPerSide + (wx + 1);     // NE
      const i2 = (wy + 1) * vertsPerSide + (wx + 1); // SE
      const i3 = (wy + 1) * vertsPerSide + wx;     // SW
      // Choose diagonal with smaller height difference for smooth rounded hills & clean cliffs
      const diag02 = Math.abs(heights[wy][wx] - heights[wy + 1][wx + 1]);
      const diag13 = Math.abs(heights[wy][wx + 1] - heights[wy + 1][wx]);
      if (diag02 <= diag13) {
        indices[ptr++] = i0;
        indices[ptr++] = i1;
        indices[ptr++] = i2;
        indices[ptr++] = i0;
        indices[ptr++] = i2;
        indices[ptr++] = i3;
      } else {
        indices[ptr++] = i0;
        indices[ptr++] = i1;
        indices[ptr++] = i3;
        indices[ptr++] = i1;
        indices[ptr++] = i2;
        indices[ptr++] = i3;
      }
    }
  }

  return {
    positions,
    worldCoords,
    slopeAndElev,
    slopeGrad,
    curvature,
    indices,
    vertexCount,
    indexCount,
  };
}

/**
 * Build the diorama earth skirt mesh along the two front-facing island edges (rx=size and ry=size).
 */
export function buildIslandSkirtBuffers(
  heights: number[][],
  rotation: Rotation,
  size: number,
  skirtDepthPx = 24
): IslandSkirtBuffers {
  // 2 edges * size segments * 4 vertices per segment
  const totalSegs = size * 2;
  const positions = new Float32Array(totalSegs * 4 * 2);
  const uvs = new Float32Array(totalSegs * 4 * 2);
  const sides = new Float32Array(totalSegs * 4);
  const indices = new Uint32Array(totalSegs * 6);

  const unrotVert = (rvx: number, rvy: number): [number, number] => {
    switch (rotation) {
      case 0:
        return [rvx, rvy];
      case 1:
        return [size - rvy, rvx];
      case 2:
        return [size - rvx, size - rvy];
      case 3:
        return [rvy, size - rvx];
    }
  };

  let vPtr = 0;
  let iPtr = 0;

  const pushSegment = (
    rvx0: number,
    rvy0: number,
    rvx1: number,
    rvy1: number,
    u0: number,
    u1: number,
    sideVal: number
  ) => {
    const [wx0, wy0] = unrotVert(rvx0, rvy0);
    const [wx1, wy1] = unrotVert(rvx1, rvy1);
    const h0 = heights[wy0][wx0];
    const h1 = heights[wy1][wx1];
    const p0 = vertexToIso(wx0, wy0, h0, rotation, size);
    const p1 = vertexToIso(wx1, wy1, h1, rotation, size);
    const baseDepth0 = skirtDepthPx + h0 * ELEV_PX * 0.2;
    const baseDepth1 = skirtDepthPx + h1 * ELEV_PX * 0.2;

    const baseV = vPtr;
    // 0: top-left, 1: top-right, 2: bot-right, 3: bot-left
    positions[baseV * 2] = p0.sx;
    positions[baseV * 2 + 1] = p0.sy;
    uvs[baseV * 2] = u0;
    uvs[baseV * 2 + 1] = 0;
    sides[baseV] = sideVal;

    positions[(baseV + 1) * 2] = p1.sx;
    positions[(baseV + 1) * 2 + 1] = p1.sy;
    uvs[(baseV + 1) * 2] = u1;
    uvs[(baseV + 1) * 2 + 1] = 0;
    sides[baseV + 1] = sideVal;

    positions[(baseV + 2) * 2] = p1.sx;
    positions[(baseV + 2) * 2 + 1] = p1.sy + baseDepth1;
    uvs[(baseV + 2) * 2] = u1;
    uvs[(baseV + 2) * 2 + 1] = 1;
    sides[baseV + 2] = sideVal;

    positions[(baseV + 3) * 2] = p0.sx;
    positions[(baseV + 3) * 2 + 1] = p0.sy + baseDepth0;
    uvs[(baseV + 3) * 2] = u0;
    uvs[(baseV + 3) * 2 + 1] = 1;
    sides[baseV + 3] = sideVal;

    indices[iPtr++] = baseV;
    indices[iPtr++] = baseV + 1;
    indices[iPtr++] = baseV + 2;
    indices[iPtr++] = baseV;
    indices[iPtr++] = baseV + 2;
    indices[iPtr++] = baseV + 3;
    vPtr += 4;
  };

  // Front-right edge (rx === size, ry = 0..size)
  for (let ry = 0; ry < size; ry++) {
    pushSegment(size, ry, size, ry + 1, ry, ry + 1, 0);
  }
  // Front-left edge (ry === size, rx = 0..size)
  for (let rx = 0; rx < size; rx++) {
    pushSegment(rx, size, rx + 1, size, rx, rx + 1, 1);
  }

  return { positions, uvs, sides, indices };
}

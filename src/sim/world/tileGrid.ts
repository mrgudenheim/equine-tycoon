import {
  DEFAULT_FEED_PLAN,
  DEFAULT_PRICING,
  MAP_SIZE,
  MAX_ELEVATION,
  MONTHS,
  STARTING_CASH,
} from '../config';
import type { BiomeId, EdgeCoord, EdgeType, TileCoord, WorldState, WorldTile } from '../types';

function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seedOffset = 0): number {
  let n = Math.imul(ix + seedOffset * 17, 374761393) + Math.imul(iy + seedOffset * 31, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise2D(x: number, y: number, scale: number, seedOffset = 0): number {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0, seedOffset);
  const b = hash2D(x0 + 1, y0, seedOffset);
  const c = hash2D(x0, y0 + 1, seedOffset);
  const d = hash2D(x0 + 1, y0 + 1, seedOffset);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Deterministic 2D multi-octave smooth noise in [0..1] for organic meadow grass patches
 * (eliminates linear modulo striping on isometric grids).
 */
export function getGrassPatchFactor(x: number, y: number, seedOffset = 0): number {
  const broad = smoothNoise2D(x + 11, y + 23, 5.5, seedOffset);
  const clump = smoothNoise2D(x + 47, y + 19, 2.4, seedOffset);
  const micro = hash2D(x + 91, y + 37, seedOffset);
  return broad * 0.62 + clump * 0.28 + micro * 0.1;
}

export function isInBounds(x: number, y: number, size: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

export function isEdgeInBounds(edge: EdgeCoord, size: number): boolean {
  if (edge.orientation === 'h') {
    return edge.x >= 0 && edge.x < size && edge.y >= 0 && edge.y <= size;
  }
  return edge.x >= 0 && edge.x <= size && edge.y >= 0 && edge.y < size;
}

export function getEdge(world: WorldState, edge: EdgeCoord): EdgeType {
  if (!isEdgeInBounds(edge, world.size)) return 'none';
  return edge.orientation === 'h'
    ? world.hEdges[edge.y][edge.x]
    : world.vEdges[edge.y][edge.x];
}

export function setEdge(world: WorldState, edge: EdgeCoord, value: EdgeType): void {
  if (!isEdgeInBounds(edge, world.size)) return;
  if (edge.orientation === 'h') {
    world.hEdges[edge.y][edge.x] = value;
    if (world.hEdgeDurability) {
      world.hEdgeDurability[edge.y][edge.x] = value === 'none' ? 100 : 100;
    }
  } else {
    world.vEdges[edge.y][edge.x] = value;
    if (world.vEdgeDurability) {
      world.vEdgeDurability[edge.y][edge.x] = value === 'none' ? 100 : 100;
    }
  }
}

export function getEdgeDurability(world: WorldState, edge: EdgeCoord): number {
  if (!isEdgeInBounds(edge, world.size)) return 100;
  if (edge.orientation === 'h') {
    return world.hEdgeDurability?.[edge.y]?.[edge.x] ?? 100;
  }
  return world.vEdgeDurability?.[edge.y]?.[edge.x] ?? 100;
}

export function setEdgeDurability(world: WorldState, edge: EdgeCoord, value: number): void {
  if (!isEdgeInBounds(edge, world.size)) return;
  const clamped = Math.max(0, Math.min(100, value));
  if (edge.orientation === 'h') {
    if (world.hEdgeDurability) world.hEdgeDurability[edge.y][edge.x] = clamped;
  } else {
    if (world.vEdgeDurability) world.vEdgeDurability[edge.y][edge.x] = clamped;
  }
}

export function getTileCornerHeights(
  heights: number[][],
  x: number,
  y: number
): [number, number, number, number] {
  return [
    heights[y][x],         // NW
    heights[y][x + 1],     // NE
    heights[y + 1][x + 1], // SE
    heights[y + 1][x],     // SW
  ];
}

export function isTileFlat(heights: number[][], x: number, y: number): boolean {
  const [nw, ne, se, sw] = getTileCornerHeights(heights, x, y);
  return nw === ne && ne === se && se === sw;
}

export function getTileMinHeight(heights: number[][], x: number, y: number): number {
  const [nw, ne, se, sw] = getTileCornerHeights(heights, x, y);
  return Math.min(nw, ne, se, sw);
}

export function getTileAvgHeight(heights: number[][], x: number, y: number): number {
  const [nw, ne, se, sw] = getTileCornerHeights(heights, x, y);
  return (nw + ne + se + sw) / 4;
}

/**
 * Returns the vertical elevation span (maxCorner - minCorner) of a tile.
 * 0 = flat, 1 = gentle walkable slope, >= 2 = steep sheer rock cliff face.
 */
export function getTileHeightSpan(heights: number[][], x: number, y: number): number {
  const h0 = heights[y][x];
  const h1 = heights[y][x + 1];
  const h2 = heights[y + 1][x + 1];
  const h3 = heights[y + 1][x];
  const minH = Math.min(h0, h1, h2, h3);
  const maxH = Math.max(h0, h1, h2, h3);
  return maxH - minH;
}

/**
 * Returns true when a tile has a steep elevation drop (>= 2 steps) forming a sheer rock cliff face.
 */
export function isTileCliff(heights: number[][], x: number, y: number): boolean {
  return getTileHeightSpan(heights, x, y) >= 2;
}

/**
 * Returns true when a water tile cascades down a steep cliff face (span >= 2) as a waterfall.
 */
export function isTileWaterfall(
  heights: number[][],
  tile: { x: number; y: number; surface: string }
): boolean {
  return tile.surface === 'water' && getTileHeightSpan(heights, tile.x, tile.y) >= 2;
}

/**
 * Returns true when a water tile flows down a gentle slope (span === 1) as a stream / rapids.
 */
export function isTileStream(
  heights: number[][],
  tile: { x: number; y: number; surface: string }
): boolean {
  return tile.surface === 'water' && getTileHeightSpan(heights, tile.x, tile.y) === 1;
}

export function isBarnEdge(edge: EdgeType): boolean {
  return edge === 'barn_wall' || edge === 'barn_window' || edge === 'barn_door';
}

export function isFenceEdge(edge: EdgeType): boolean {
  return (
    edge === 'fence_wood' ||
    edge === 'fence_white' ||
    edge === 'fence_stone' ||
    edge === 'pasture_gate'
  );
}

export function isArenaEdge(edge: EdgeType): boolean {
  return edge === 'arena_rail' || edge === 'arena_gate';
}

export function isEnclosureBarrier(edge: EdgeType): boolean {
  return isFenceEdge(edge) || isBarnEdge(edge) || isArenaEdge(edge);
}

/**
 * Returns the 4 canonical edge coords surrounding tile (x, y): [N, E, S, W].
 */
export function getTileEdges(x: number, y: number): [EdgeCoord, EdgeCoord, EdgeCoord, EdgeCoord] {
  return [
    { orientation: 'h', x, y },         // North
    { orientation: 'v', x: x + 1, y }, // East
    { orientation: 'h', x, y: y + 1 }, // South
    { orientation: 'v', x, y },         // West
  ];
}

/**
 * Returns tiles adjacent to an edge (1 tile on map border, 2 tiles inside).
 */
export function getAdjacentTilesOfEdge(edge: EdgeCoord, size: number): TileCoord[] {
  const res: TileCoord[] = [];
  if (edge.orientation === 'h') {
    if (edge.y > 0) res.push({ x: edge.x, y: edge.y - 1 });
    if (edge.y < size) res.push({ x: edge.x, y: edge.y });
  } else {
    if (edge.x > 0) res.push({ x: edge.x - 1, y: edge.y });
    if (edge.x < size) res.push({ x: edge.x, y: edge.y });
  }
  return res;
}

/**
 * Enforce max elevation step difference between orthogonal vertices (default 1 for smooth slopes,
 * or 2–3 when carving dramatic mesas, mountain ridges & sea cliffs).
 */
export function relaxHeightsAround(
  heights: number[][],
  seedVertices: [number, number][],
  direction: 'up' | 'down' | 'both',
  maxStep = 1
): void {
  const vSize = heights.length;
  const step = Math.max(1, Math.floor(maxStep));
  const queue: [number, number][] = seedVertices.filter(
    ([vx, vy]) => vx >= 0 && vy >= 0 && vx < vSize && vy < vSize
  );

  while (queue.length > 0) {
    const [vx, vy] = queue.shift()!;
    const h = heights[vy][vx];
    const neighbors: [number, number][] = [
      [vx - 1, vy],
      [vx + 1, vy],
      [vx, vy - 1],
      [vx, vy + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx >= vSize || ny >= vSize) continue;
      const nh = heights[ny][nx];
      if ((direction === 'up' || direction === 'both') && h - nh > step) {
        heights[ny][nx] = Math.min(MAX_ELEVATION, h - step);
        queue.push([nx, ny]);
      } else if ((direction === 'down' || direction === 'both') && nh - h > step) {
        heights[ny][nx] = Math.max(0, h + step);
        queue.push([nx, ny]);
      }
    }
  }
}

/**
 * Create a procedurally generated estate tailored to the chosen biome & seed.
 * Keeps a generous flat, dry central plateau around the entrance gravel path while
 * randomizing hills, steep rock cliffs/mesas/bluffs, ponds/creeks/coasts, and natural groves.
 */
export function createInitialWorld(
  size = MAP_SIZE,
  biome: BiomeId = 'meadow',
  seed?: number
): WorldState {
  const terrainSeed =
    seed !== undefined
      ? (seed >>> 0) || 1
      : (((Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0) || 1);
  const rand = createSeededRng(terrainSeed ^ (biome.charCodeAt(0) * 2654435761));
  const noiseSeed = terrainSeed & 0xffff;
  const randRange = (min: number, max: number) => min + rand() * (max - min);

  const heights: number[][] = Array.from({ length: size + 1 }, () =>
    Array.from({ length: size + 1 }, () => 1)
  );
  const tiles: WorldTile[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const patch = getGrassPatchFactor(x, y, noiseSeed);
      return {
        x,
        y,
        surface: 'grass' as const,
        object: null,
        grassHeight:
          biome === 'desert' || biome === 'iceland'
            ? Math.round(8 + patch * 10)
            : biome === 'bluegrass' || biome === 'sakura'
              ? Math.round(22 + patch * 18)
              : Math.round(14 + patch * 18),
        grazingHealth: biome === 'desert' ? 78 : biome === 'iceland' ? 86 : 100,
        manure: 0,
        footingQuality: 100,
        flowerWater: 100,
        pathCleanliness: 100,
      };
    })
  );
  const hEdges: EdgeType[][] = Array.from({ length: size + 1 }, () =>
    Array.from({ length: size }, () => 'none' as EdgeType)
  );
  const vEdges: EdgeType[][] = Array.from({ length: size }, () =>
    Array.from({ length: size + 1 }, () => 'none' as EdgeType)
  );
  const hEdgeDurability: number[][] = Array.from({ length: size + 1 }, () =>
    Array.from({ length: size }, () => 100)
  );
  const vEdgeDurability: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size + 1 }, () => 100)
  );

  // Guaranteed flat, dry buildable core & entrance corridor
  const midX = Math.floor(size / 2);
  const centerMinX = size >= 30 ? 10 : Math.max(5, Math.floor(size * 0.25));
  const centerMaxX = size >= 30 ? size - 11 : size - Math.max(5, Math.floor(size * 0.2));
  const centerMinY = size >= 30 ? 10 : Math.max(6, Math.floor(size * 0.26));
  const centerMaxY = size >= 30 ? size - 12 : size - Math.max(7, Math.floor(size * 0.28));

  const isProtectedCoreTile = (tx: number, ty: number, pad = 0): boolean => {
    if (
      tx >= centerMinX - pad &&
      tx <= centerMaxX + pad &&
      ty >= centerMinY - pad &&
      ty <= centerMaxY + pad
    ) {
      return true;
    }
    // Protect south entrance gravel avenue & cross-lane
    if (Math.abs(tx - midX) <= 2 + pad && ty >= midX - 3 - pad) return true;
    if (Math.abs(ty - (midX - 2)) <= 1 + pad && Math.abs(tx - midX) <= 5 + pad) return true;
    return false;
  };

  const isProtectedVertex = (vx: number, vy: number): boolean =>
    isProtectedCoreTile(vx, vy, 0) || isProtectedCoreTile(vx - 1, vy - 1, 0);

  // Helper to stamp a randomized organic pond away from the protected core
  const waterCoords: [number, number][] = [];
  const waterSet = new Set<number>();
  const addWaterTile = (px: number, py: number) => {
    if (!isInBounds(px, py, size)) return;
    if (isProtectedCoreTile(px, py, 1)) return;
    const k = py * size + px;
    if (waterSet.has(k)) return;
    waterSet.add(k);
    waterCoords.push([px, py]);
  };

  const carveOrganicPond = (cx: number, cy: number, radiusX: number, radiusY: number) => {
    const rMax = Math.ceil(Math.max(radiusX, radiusY)) + 2;
    for (let dy = -rMax; dy <= rMax; dy++) {
      for (let dx = -rMax; dx <= rMax; dx++) {
        const px = Math.round(cx + dx);
        const py = Math.round(cy + dy);
        if (!isInBounds(px, py, size) || px <= 0 || py <= 0 || px >= size - 1 || py >= size - 1) {
          continue;
        }
        const n = (smoothNoise2D(px, py, 3.2, noiseSeed + 71) - 0.5) * 0.65;
        const dist = Math.hypot(dx / radiusX, dy / radiusY) + n;
        if (dist <= 1.0) addWaterTile(px, py);
      }
    }
  };

  // Sculpt randomized biome-specific landforms, steep cliffs, mesas, bluffs & water features
  const flipX = rand() < 0.5;
  const pickOuterX = (leftBias: boolean, insetMin = 3, insetMax = 8) => {
    const useLeft = flipX ? !leftBias : leftBias;
    return useLeft
      ? randRange(insetMin, Math.min(insetMax, centerMinX - 2))
      : randRange(Math.max(size - insetMax, centerMaxX + 3), size - insetMin);
  };

  if (biome === 'alpine') {
    // Dramatic randomized alpine mountain peaks & granite cliff faces along northern/outer flanks
    const peakCount = 2 + (rand() < 0.55 ? 1 : 0);
    const peaks: { vx: number; vy: number; h: number; r: number }[] = [];
    for (let i = 0; i < peakCount; i++) {
      const bandStart = (i / peakCount) * (size - 6) + 3;
      const bandEnd = ((i + 1) / peakCount) * (size - 6) + 2;
      peaks.push({
        vx: randRange(bandStart, Math.max(bandStart + 1, bandEnd)),
        vy: randRange(1.5, Math.max(2.5, Math.min(5.5, centerMinY - 3))),
        h: i === 0 ? 5 + (rand() < 0.45 ? 1 : 0) : 4 + (rand() < 0.5 ? 1 : 0),
        r: randRange(3.2, 5.2),
      });
    }
    const cliffSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const ridgeNoise = smoothNoise2D(vx, vy, 4.5, noiseSeed + 13) * 1.4;
        let bestH = 1;
        for (const pk of peaks) {
          const d = Math.hypot(vx - pk.vx, (vy - pk.vy) * 1.15) - ridgeNoise;
          if (d < pk.r * 0.52) bestH = Math.max(bestH, pk.h);
          else if (d < pk.r * 0.92) bestH = Math.max(bestH, Math.max(3, pk.h - 2));
          else if (d < pk.r * 1.35 && vy < centerMinY - 1) bestH = Math.max(bestH, 2);
        }
        if (bestH > 1) {
          heights[vy][vx] = Math.min(MAX_ELEVATION, bestH);
          cliffSeeds.push([vx, vy]);
        }
      }
    }
    // Allow 3-step drops so genuine sheer granite cliff faces form around mountain peaks!
    relaxHeightsAround(heights, cliffSeeds, 'both', 3);

    // Randomized glacial alpine tarn in a southern outer quadrant
    const tarnX = pickOuterX(false, 4, 9);
    const tarnY = randRange(Math.max(centerMaxY + 2, size - 11), size - 5);
    carveOrganicPond(tarnX, tarnY, randRange(2.4, 3.3), randRange(2.1, 2.9));
  } else if (biome === 'desert') {
    // 2–3 flat-topped red sandstone mesas with sheer 2–3 step red-rock canyon cliff walls!
    const mesaCandidates: [number, number][] = [
      [randRange(3, Math.max(4, centerMinX - 3)), randRange(2.5, Math.max(3.5, centerMinY - 3))],
      [randRange(Math.min(size - 4, centerMaxX + 4), size - 3.5), randRange(2.5, Math.max(3.5, centerMinY - 3))],
      [pickOuterX(true, 3.5, 7), randRange(Math.max(centerMaxY + 2, size - 10), size - 4.5)],
    ];
    const mesaCount = size >= 30 ? 3 : 2;
    const mesaSeeds: [number, number][] = [];
    for (let m = 0; m < mesaCount; m++) {
      const [mx, my] = mesaCandidates[m];
      const rx = randRange(2.8, 4.4);
      const ry = randRange(2.2, 3.5);
      const mesaTop = m === 0 ? 5 : 4;
      for (let vy = Math.max(0, Math.floor(my - ry - 3)); vy <= Math.min(size, Math.ceil(my + ry + 3)); vy++) {
        for (let vx = Math.max(0, Math.floor(mx - rx - 3)); vx <= Math.min(size, Math.ceil(mx + rx + 3)); vx++) {
          if (isProtectedVertex(vx, vy)) continue;
          const warp = (smoothNoise2D(vx, vy, 3.5, noiseSeed + 29 + m * 11) - 0.5) * 0.45;
          const d = Math.hypot((vx - mx) / rx, (vy - my) / ry) + warp;
          if (d < 0.85) {
            heights[vy][vx] = Math.max(heights[vy][vx], mesaTop);
            mesaSeeds.push([vx, vy]);
          } else if (d < 1.12) {
            heights[vy][vx] = Math.max(heights[vy][vx], mesaTop - 2);
            mesaSeeds.push([vx, vy]);
          }
        }
      }
    }
    relaxHeightsAround(heights, mesaSeeds, 'both', 3);

    // Desert oasis pond in the southern quadrant opposite the 3rd mesa
    const oasisX = pickOuterX(false, 4.5, 9);
    const oasisY = randRange(Math.max(centerMaxY + 2, size - 11), size - 5);
    carveOrganicPond(oasisX, oasisY, randRange(2.2, 3.0), randRange(1.8, 2.5));

    // Organic arid dirt & red-sand patches outside the flat center
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (isProtectedCoreTile(x, y, 0)) continue;
        const n = smoothNoise2D(x, y, 4.2, noiseSeed + 97);
        if (n < 0.34) tiles[y][x].surface = 'dirt';
        else if (n > 0.74) tiles[y][x].surface = 'sand';
      }
    }
  } else if (biome === 'coastal') {
    // Pick ocean corner (SE or SW) and opposite elevated coastal sea-bluff cliffs!
    const oceanOnEast = !flipX;
    const cornerX = oceanOnEast ? size - 1 : 0;
    const cornerY = size - 1;
    const coveRadius = randRange(8.5, 10.8) * (size / 36);
    const beachWidth = randRange(2.0, 2.9);

    for (let py = Math.floor(size * 0.48); py < size; py++) {
      for (let px = 0; px < size; px++) {
        if (isProtectedCoreTile(px, py, 1)) continue;
        const warp = (smoothNoise2D(px, py, 4.5, noiseSeed + 41) - 0.5) * 2.2;
        const distCorner = Math.hypot(px - cornerX, py - cornerY) + warp;
        if (distCorner < coveRadius) {
          addWaterTile(px, py);
        } else if (distCorner < coveRadius + beachWidth) {
          tiles[py][px].surface = 'sand';
        }
      }
    }

    // Elevated coastal sea-bluff plateau with steep 2-step chalk/limestone cliffs opposite the cove
    const bluffX = oceanOnEast
      ? randRange(3, Math.max(4, centerMinX - 2))
      : randRange(Math.min(size - 4, centerMaxX + 3), size - 3);
    const bluffY = randRange(2.5, Math.max(3.5, centerMinY - 2));
    const bluffRx = randRange(4.2, 6.2);
    const bluffRy = randRange(3.2, 4.8);
    const bluffSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 1); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const warp = (smoothNoise2D(vx, vy, 4.0, noiseSeed + 53) - 0.5) * 0.45;
        const d = Math.hypot((vx - bluffX) / bluffRx, (vy - bluffY) / bluffRy) + warp;
        if (d < 0.85) {
          heights[vy][vx] = 3 + (rand() < 0.15 ? 1 : 0);
          bluffSeeds.push([vx, vy]);
        } else if (d < 1.15) {
          heights[vy][vx] = Math.max(heights[vy][vx], 2);
          bluffSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, bluffSeeds, 'both', 2);
  } else if (biome === 'bluegrass') {
    // Wide, gentle rolling bluegrass hills (smooth maxStep = 1, max flat racing room)
    const hillX = pickOuterX(true, 4, 11);
    const hillY = randRange(1.5, Math.max(2.5, centerMinY - 4));
    const hillSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY - 1); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const n = smoothNoise2D(vx, vy, 6.0, noiseSeed + 19);
        const d = Math.hypot((vx - hillX) / 8, (vy - hillY) / 4.5);
        if (d < 0.95 || (vy <= 3 && n > 0.42)) {
          heights[vy][vx] = 2;
          hillSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, hillSeeds, 'both', 1);

    // Randomized winding bluegrass creek along East or West flank
    const creekOnEast = !flipX;
    const baseCx = creekOnEast ? size - Math.round(randRange(4, 6)) : Math.round(randRange(3, 5));
    const startY = Math.max(5, Math.round(randRange(6, 12)));
    const endY = Math.min(size - 4, startY + Math.round(randRange(11, 16)));
    for (let py = startY; py <= endY; py++) {
      const meander = Math.round(Math.sin(py * 0.45 + terrainSeed) * 1.4);
      const cx = Math.max(2, Math.min(size - 3, baseCx + meander));
      addWaterTile(cx, py);
      addWaterTile(cx + 1, py);
    }
  } else if (biome === 'autumn') {
    // 2 forested valley ridges with rocky 2-step valley bluffs + winding autumn pond
    const ridge1X = pickOuterX(true, 3.5, 8);
    const ridge1Y = randRange(2.5, Math.max(3.5, centerMinY - 3));
    const ridge2X = pickOuterX(false, 3.5, 8);
    const ridge2Y = randRange(2.5, Math.max(3.5, centerMinY - 3));
    const ridgeSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 2); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const warp = (smoothNoise2D(vx, vy, 4.0, noiseSeed + 61) - 0.5) * 0.45;
        const d1 = Math.hypot((vx - ridge1X) / 5.2, (vy - ridge1Y) / 4.0) + warp;
        const d2 = Math.hypot((vx - ridge2X) / 4.2, (vy - ridge2Y) / 3.4) + warp;
        if (d1 < 0.72) {
          heights[vy][vx] = 4;
          ridgeSeeds.push([vx, vy]);
        } else if (d1 < 1.1 || d2 < 0.85) {
          heights[vy][vx] = Math.max(heights[vy][vx], 3);
          ridgeSeeds.push([vx, vy]);
        } else if (d1 < 1.45 || d2 < 1.25) {
          heights[vy][vx] = Math.max(heights[vy][vx], 2);
          ridgeSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, ridgeSeeds, 'both', 2);

    const pondX = pickOuterX(false, 4.5, 9);
    const pondY = randRange(Math.max(centerMaxY + 1, size - 12), size - 5);
    carveOrganicPond(pondX, pondY, randRange(2.6, 3.6), randRange(2.2, 3.1));
  } else if (biome === 'tuscany') {
    // Sunlit terraced Tuscan limestone hills (stepped 2-step travertine ledges) + villa spring pond
    const hill1X = pickOuterX(true, 4, 9);
    const hill1Y = randRange(2.5, Math.max(3.5, centerMinY - 3));
    const hill2X = pickOuterX(false, 4, 9);
    const hill2Y = randRange(2.5, Math.max(3.5, centerMinY - 3));
    const terraceSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 2); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const warp = (smoothNoise2D(vx, vy, 4.5, noiseSeed + 73) - 0.5) * 0.35;
        const d1 = Math.hypot((vx - hill1X) / 5.4, (vy - hill1Y) / 3.8) + warp;
        const d2 = Math.hypot((vx - hill2X) / 4.6, (vy - hill2Y) / 3.4) + warp;
        if (d1 < 0.72) {
          heights[vy][vx] = 4;
          terraceSeeds.push([vx, vy]);
        } else if (d1 < 1.18 || d2 < 0.85) {
          heights[vy][vx] = Math.max(heights[vy][vx], 3);
          terraceSeeds.push([vx, vy]);
        } else if (d1 < 1.55 || d2 < 1.3) {
          heights[vy][vx] = Math.max(heights[vy][vx], 2);
          terraceSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, terraceSeeds, 'both', 2);

    const springX = pickOuterX(false, 4.5, 9);
    const springY = randRange(Math.max(centerMaxY + 2, size - 11), size - 5);
    carveOrganicPond(springX, springY, randRange(2.3, 3.2), randRange(1.9, 2.7));

    // Warm sun-baked terracotta dirt sun-patches on outer slopes
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (isProtectedCoreTile(x, y, 0)) continue;
        const n = smoothNoise2D(x, y, 4.6, noiseSeed + 109);
        if (n < 0.22) tiles[y][x].surface = 'dirt';
      }
    }
  } else if (biome === 'highlands') {
    // Sweeping Scottish moorland crags & dark slate bluffs + highland loch
    const crag1X = pickOuterX(true, 3.5, 8.5);
    const crag1Y = randRange(2.2, Math.max(3.2, centerMinY - 3));
    const crag2X = pickOuterX(false, 3.5, 8.5);
    const crag2Y = randRange(2.2, Math.max(3.2, centerMinY - 3));
    const cragSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 2); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const warp = (smoothNoise2D(vx, vy, 4.2, noiseSeed + 83) - 0.5) * 0.5;
        const d1 = Math.hypot((vx - crag1X) / 5.4, (vy - crag1Y) / 4.2) + warp;
        const d2 = Math.hypot((vx - crag2X) / 4.6, (vy - crag2Y) / 3.8) + warp;
        if (d1 < 0.65) {
          heights[vy][vx] = 5;
          cragSeeds.push([vx, vy]);
        } else if (d1 < 1.05 || d2 < 0.8) {
          heights[vy][vx] = Math.max(heights[vy][vx], 3);
          cragSeeds.push([vx, vy]);
        } else if (d1 < 1.48 || d2 < 1.25) {
          heights[vy][vx] = Math.max(heights[vy][vx], 2);
          cragSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, cragSeeds, 'both', 2);

    const lochX = pickOuterX(false, 4.5, 9);
    const lochY = randRange(Math.max(centerMaxY + 1, size - 11), size - 5);
    carveOrganicPond(lochX, lochY, randRange(2.9, 3.9), randRange(2.2, 3.2));
  } else if (biome === 'sakura') {
    // Gentle spring blossom hills + winding jade river perfect for 3D Wood Bridges!
    const knollX = pickOuterX(true, 4, 9);
    const knollY = randRange(2.5, Math.max(3.5, centerMinY - 3));
    const knollSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 1); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const warp = (smoothNoise2D(vx, vy, 5.0, noiseSeed + 89) - 0.5) * 0.4;
        const d = Math.hypot((vx - knollX) / 5.5, (vy - knollY) / 4.2) + warp;
        if (d < 0.72) {
          heights[vy][vx] = 3;
          knollSeeds.push([vx, vy]);
        } else if (d < 1.25) {
          heights[vy][vx] = Math.max(heights[vy][vx], 2);
          knollSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, knollSeeds, 'both', 1);

    // Winding cherry blossom stream along East or West flank + lotus pond
    const riverOnEast = !flipX;
    const baseRx = riverOnEast ? size - Math.round(randRange(4, 6)) : Math.round(randRange(3, 5));
    const startY = Math.max(4, Math.round(randRange(5, 9)));
    const endY = Math.min(size - 4, startY + Math.round(randRange(14, 19)));
    for (let py = startY; py <= endY; py++) {
      const meander = Math.round(Math.sin(py * 0.42 + terrainSeed) * 1.6);
      const cx = Math.max(2, Math.min(size - 3, baseRx + meander));
      addWaterTile(cx, py);
      addWaterTile(cx + 1, py);
    }
    const pondX = pickOuterX(false, 4.5, 9);
    const pondY = randRange(Math.max(centerMaxY + 2, size - 10), size - 5);
    carveOrganicPond(pondX, pondY, randRange(2.3, 3.1), randRange(1.9, 2.7));
  } else if (biome === 'iceland') {
    // Dramatic 3-step volcanic basalt fjord cliffs + steaming turquoise geothermal lagoons + black sand!
    const peakCount = 2 + (rand() < 0.5 ? 1 : 0);
    const peaks: { vx: number; vy: number; h: number; r: number }[] = [];
    for (let i = 0; i < peakCount; i++) {
      const bandStart = (i / peakCount) * (size - 6) + 3;
      const bandEnd = ((i + 1) / peakCount) * (size - 6) + 2;
      peaks.push({
        vx: randRange(bandStart, Math.max(bandStart + 1, bandEnd)),
        vy: randRange(1.5, Math.max(2.5, Math.min(5.5, centerMinY - 3))),
        h: i === 0 ? 5 : 4 + (rand() < 0.45 ? 1 : 0),
        r: randRange(3.4, 5.0),
      });
    }
    const basaltSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 1); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const ridgeNoise = smoothNoise2D(vx, vy, 4.2, noiseSeed + 101) * 1.3;
        let bestH = 1;
        for (const pk of peaks) {
          const d = Math.hypot(vx - pk.vx, (vy - pk.vy) * 1.15) - ridgeNoise;
          if (d < pk.r * 0.55) bestH = Math.max(bestH, pk.h);
          else if (d < pk.r * 0.92) bestH = Math.max(bestH, Math.max(3, pk.h - 2));
          else if (d < pk.r * 1.3 && vy < centerMinY) bestH = Math.max(bestH, 2);
        }
        if (bestH > 1) {
          heights[vy][vx] = Math.min(MAX_ELEVATION, bestH);
          basaltSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, basaltSeeds, 'both', 3);

    // Steaming turquoise geothermal spring lagoon in a southern outer quadrant
    const lagoonX = pickOuterX(false, 4.5, 9);
    const lagoonY = randRange(Math.max(centerMaxY + 2, size - 11), size - 5);
    carveOrganicPond(lagoonX, lagoonY, randRange(2.7, 3.6), randRange(2.2, 3.0));

    // Secondary small geothermal hot spring on opposite flank
    const spring2X = pickOuterX(true, 4, 8);
    const spring2Y = randRange(Math.max(centerMaxY + 2, size - 10), size - 5);
    carveOrganicPond(spring2X, spring2Y, randRange(1.6, 2.2), randRange(1.5, 2.0));

    // Black volcanic ash / basalt sand patches outside central flat meadow
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (isProtectedCoreTile(x, y, 0)) continue;
        const n = smoothNoise2D(x, y, 4.0, noiseSeed + 117);
        if (n < 0.28) tiles[y][x].surface = 'dirt';
      }
    }
  } else {
    // Meadow: randomized rolling countryside hills + occasional rocky crest + meadow pond
    const hillX = pickOuterX(true, 3.5, 9);
    const hillY = randRange(2.5, Math.max(3.5, centerMinY - 3));
    const hillRx = randRange(4.5, 6.5);
    const hillRy = randRange(3.6, 5.2);
    const hillSeeds: [number, number][] = [];
    for (let vy = 0; vy <= Math.min(size, centerMinY + 1); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (isProtectedVertex(vx, vy)) continue;
        const warp = (smoothNoise2D(vx, vy, 4.5, noiseSeed + 37) - 0.5) * 0.45;
        const d = Math.hypot((vx - hillX) / hillRx, (vy - hillY) / hillRy) + warp;
        if (d < 0.65) {
          heights[vy][vx] = 3;
          hillSeeds.push([vx, vy]);
        } else if (d < 1.15) {
          heights[vy][vx] = 2;
          hillSeeds.push([vx, vy]);
        }
      }
    }
    relaxHeightsAround(heights, hillSeeds, 'both', 1);

    const pondX = pickOuterX(false, 4.5, 9);
    const pondY = randRange(Math.max(centerMaxY + 1, size - 11), size - 5);
    carveOrganicPond(pondX, pondY, randRange(2.6, 3.5), randRange(2.1, 3.0));
  }

  // Fallback water guarantee (in case a tiny test grid pushed pond out of bounds)
  if (waterCoords.length === 0) {
    const fx = Math.max(1, size - 3);
    const fy = Math.max(1, size - 3);
    addWaterTile(fx, fy);
    addWaterTile(fx - 1, fy);
    addWaterTile(fx, fy - 1);
  }

  for (const [px, py] of waterCoords) {
    if (isInBounds(px, py, size)) {
      heights[py][px] = 0;
      heights[py][px + 1] = 0;
      heights[py + 1][px] = 0;
      heights[py + 1][px + 1] = 0;
      tiles[py][px].surface = 'water';
    }
  }
  if (waterCoords.length > 0) {
    relaxHeightsAround(heights, waterCoords, 'down', biome === 'coastal' ? 2 : 1);
  }

  // Re-ensure central buildable core & entrance corridor are strictly flat at elevation 1
  const protectedVerts: [number, number][] = [];
  for (let vy = 0; vy <= size; vy++) {
    for (let vx = 0; vx <= size; vx++) {
      if (isProtectedVertex(vx, vy)) {
        heights[vy][vx] = 1;
        protectedVerts.push([vx, vy]);
      }
    }
  }
  const borderMaxStep =
    biome === 'meadow' || biome === 'bluegrass'
      ? 1
      : biome === 'coastal' || biome === 'autumn'
        ? 2
        : 3;
  relaxHeightsAround(heights, protectedVerts, 'down', borderMaxStep);

  // Carve procedural waterfalls (water on steep cliff faces) & meandering downhill streams!
  // Every generated stream & waterfall must start and end on flat (span === 0) calm water,
  // never starting or terminating on a slope or cliff tile.
  const DIRS4: [number, number][] = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];

  const isFlatTile = (tx: number, ty: number): boolean =>
    getTileHeightSpan(heights, tx, ty) === 0;

  /**
   * Trace uphill from a slope/cliff neighbor until reaching a flat (span === 0) highland springhead.
   * Returns the list of tiles from `start` up to (and including) the flat calm springhead, or null.
   */
  const planUphillSpring = (
    startX: number,
    startY: number,
    preVisited: number[] = []
  ): [number, number][] | null => {
    if (tiles[startY][startX].surface === 'water') {
      return isFlatTile(startX, startY) ? [] : null;
    }
    let ux = startX;
    let uy = startY;
    const visited = new Set<number>(preVisited);
    visited.add(uy * size + ux);
    const upPath: [number, number][] = [[ux, uy]];

    for (let step = 0; step < 6; step++) {
      if (isFlatTile(ux, uy)) return upPath;
      const curAvg = getTileAvgHeight(heights, ux, uy);
      let best: { x: number; y: number; score: number } | null = null;
      for (const [dx, dy] of DIRS4) {
        const nx = ux + dx;
        const ny = uy + dy;
        if (nx < 1 || ny < 1 || nx >= size - 1 || ny >= size - 1) continue;
        if (isProtectedCoreTile(nx, ny, 0)) continue;
        if (tiles[ny][nx].surface === 'water') continue;
        const key = ny * size + nx;
        if (visited.has(key)) continue;
        const nAvg = getTileAvgHeight(heights, nx, ny);
        if (nAvg < curAvg + 0.05) continue;
        const nFlat = isFlatTile(nx, ny);
        // Strongly prefer landing immediately on a flat summit/terrace tile
        const score = (nFlat ? 100 : 0) + nAvg * 2.0;
        if (!best || score > best.score) {
          best = { x: nx, y: ny, score };
        }
      }
      if (!best) return null;
      ux = best.x;
      uy = best.y;
      visited.add(uy * size + ux);
      upPath.push([ux, uy]);
    }
    return isFlatTile(ux, uy) ? upPath : null;
  };

  const planDownhillStream = (
    startX: number,
    startY: number,
    maxLen: number,
    targetWater: [number, number] | null,
    preVisited: number[] = []
  ): { path: [number, number][]; hitCalmWater: boolean } | null => {
    if (tiles[startY][startX].surface === 'water') {
      return isFlatTile(startX, startY) ? { path: [], hitCalmWater: true } : null;
    }

    let cx = startX;
    let cy = startY;
    const visited = new Set<number>(preVisited);
    visited.add(cy * size + cx);
    const path: [number, number][] = [[cx, cy]];
    let hitCalmWater = false;

    const hardMaxSteps = maxLen + 16;
    for (let step = 0; step < hardMaxSteps; step++) {
      const curSpan = getTileHeightSpan(heights, cx, cy);
      // Once we have met the target length and are on flat calm ground, stop cleanly!
      if (step >= maxLen && curSpan === 0) break;

      const curAvg = getTileAvgHeight(heights, cx, cy);
      let best: { x: number; y: number; score: number; hitWater: boolean } | null = null;
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx <= 1 || ny <= 1 || nx >= size - 2 || ny >= size - 2) continue;
        if (isProtectedCoreTile(nx, ny, 0)) continue;
        const key = ny * size + nx;
        if (visited.has(key)) continue;

        const nTile = tiles[ny][nx];
        if (nTile.surface === 'water') {
          if (isFlatTile(nx, ny)) {
            // Connect seamlessly into existing calm pond/cove/creek!
            best = { x: nx, y: ny, score: -9999, hitWater: true };
            break;
          }
          continue;
        }
        const nAvg = getTileAvgHeight(heights, nx, ny);
        // Strictly downhill or level — never climb uphill onto a rising slope
        if (nAvg > curAvg + 0.01) continue;
        const nFlat = isFlatTile(nx, ny);
        const distTarget = targetWater
          ? Math.hypot(nx - targetWater[0], ny - targetWater[1]) * 0.22
          : 0;
        // Past maxLen we are only extending off a slope to reach calm flat ground
        const score =
          step >= maxLen
            ? (nFlat ? -50 : 0) + nAvg * 3.0 + distTarget * 0.3
            : nAvg * 1.8 + distTarget + rand() * 0.75;
        if (!best || score < best.score) {
          best = { x: nx, y: ny, score, hitWater: false };
        }
      }
      if (!best) break;
      if (best.hitWater) {
        hitCalmWater = true;
        break;
      }
      cx = best.x;
      cy = best.y;
      visited.add(cy * size + cx);
      path.push([cx, cy]);
    }

    // Guarantee the stream never ends on a sloped tile
    if (!hitCalmWater && !isFlatTile(cx, cy)) {
      const curAvg = getTileAvgHeight(heights, cx, cy);
      let flatExit: [number, number] | null = null;
      let flatExitAvg = Infinity;
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!isInBounds(nx, ny, size) || nx < 1 || ny < 1 || nx >= size - 1 || ny >= size - 1) {
          continue;
        }
        if (isProtectedCoreTile(nx, ny, 0)) continue;
        const key = ny * size + nx;
        if (visited.has(key)) continue;
        if (!isFlatTile(nx, ny)) continue;
        const nAvg = getTileAvgHeight(heights, nx, ny);
        if (nAvg <= curAvg + 0.01 && nAvg < flatExitAvg) {
          flatExitAvg = nAvg;
          flatExit = [nx, ny];
        }
      }
      if (flatExit) {
        if (tiles[flatExit[1]][flatExit[0]].surface === 'water') {
          hitCalmWater = true;
        } else {
          path.push(flatExit);
        }
      } else {
        return null;
      }
    }

    return { path, hitCalmWater };
  };

  const commitPlannedStream = (plan: { path: [number, number][]; hitCalmWater: boolean }) => {
    for (const [px, py] of plan.path) {
      tiles[py][px].surface = 'water';
    }
    if (!plan.hitCalmWater && plan.path.length > 0) {
      const [cx, cy] = plan.path[plan.path.length - 1];
      const termAvg = getTileAvgHeight(heights, cx, cy);
      // Optional 1-tile calm collecting pool at a low flat terminus (must itself be strictly flat!)
      if (termAvg <= 1.5 && isFlatTile(cx, cy)) {
        for (const [dx, dy] of DIRS4) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx <= 1 || ny <= 1 || nx >= size - 2 || ny >= size - 2) continue;
          if (isProtectedCoreTile(nx, ny, 0) || !isFlatTile(nx, ny)) continue;
          if (tiles[ny][nx].surface !== 'water' && getTileAvgHeight(heights, nx, ny) <= termAvg + 0.01) {
            tiles[ny][nx].surface = 'water';
            break;
          }
        }
      }
    }
  };

  const mainWaterTarget: [number, number] | null =
    waterCoords.length > 0 ? waterCoords[Math.floor(waterCoords.length / 2)] : null;

  const wantsWaterfall =
    biome === 'alpine' ||
    biome === 'autumn' ||
    biome === 'coastal' ||
    biome === 'highlands' ||
    biome === 'iceland' ||
    (biome === 'desert' && rand() < 0.45);

  if (wantsWaterfall) {
    interface CliffCandidate {
      x: number;
      y: number;
      upX: number;
      upY: number;
      downX: number;
      downY: number;
      score: number;
    }
    const candidates: CliffCandidate[] = [];
    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        if (tiles[y][x].surface === 'water' || isProtectedCoreTile(x, y, 0)) continue;
        if (!isTileCliff(heights, x, y)) continue;
        const avgH = getTileAvgHeight(heights, x, y);
        let bestUp: { x: number; y: number; h: number } | null = null;
        let bestDown: { x: number; y: number; h: number } | null = null;
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 1 || ny < 1 || nx >= size - 1 || ny >= size - 1) continue;
          const nh = getTileAvgHeight(heights, nx, ny);
          // Uphill neighbor (will trace to a strictly flat highland springhead via planUphillSpring)
          if (
            !isProtectedCoreTile(nx, ny, 0) &&
            nh > avgH + 0.35 &&
            (!bestUp || (isFlatTile(nx, ny) && !isFlatTile(bestUp.x, bestUp.y)) || nh > bestUp.h)
          ) {
            bestUp = { x: nx, y: ny, h: nh };
          }
          if (
            nh < avgH - 0.35 &&
            !isProtectedCoreTile(nx, ny, 0) &&
            (!bestDown || nh < bestDown.h)
          ) {
            bestDown = { x: nx, y: ny, h: nh };
          }
        }
        if (!bestUp || !bestDown) continue;
        // Prefer front-facing slopes (visible right on default camera!) with high drop & flat lip
        const frontFacing =
          heights[y][x] > heights[y + 1][x + 1] || heights[y][x + 1] > heights[y + 1][x] ? 2.5 : 0;
        const spanBonus = getTileHeightSpan(heights, x, y) * 1.4;
        const flatLipBonus = isFlatTile(bestUp.x, bestUp.y) ? 1.5 : 0;
        candidates.push({
          x,
          y,
          upX: bestUp.x,
          upY: bestUp.y,
          downX: bestDown.x,
          downY: bestDown.y,
          score: frontFacing + spanBonus + flatLipBonus + rand() * 2.2,
        });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      // Slight randomized pick among top candidates while falling back if a route cannot start & end flat
      const topOffset = Math.min(candidates.length - 1, Math.floor(rand() * Math.min(4, candidates.length)));
      const ordered = [...candidates.slice(topOffset), ...candidates.slice(0, topOffset)];
      for (const pick of ordered) {
        const upPath = planUphillSpring(pick.upX, pick.upY, [pick.y * size + pick.x]);
        if (!upPath) continue;
        const upKeys = upPath.map(([ux, uy]) => uy * size + ux);
        const plan = planDownhillStream(
          pick.downX,
          pick.downY,
          biome === 'desert' ? 5 : 11,
          mainWaterTarget,
          [...upKeys, pick.y * size + pick.x]
        );
        if (!plan) continue;

        // Highland calm spring pool above the cliff lip (terminates on a strictly flat tile)
        for (const [ux, uy] of upPath) {
          tiles[uy][ux].surface = 'water';
        }
        if (upPath.length > 0) {
          const [springX, springY] = upPath[upPath.length - 1];
          for (const [dx, dy] of DIRS4) {
            const sx = springX + dx;
            const sy = springY + dy;
            if (
              sx >= 1 &&
              sy >= 1 &&
              sx < size - 1 &&
              sy < size - 1 &&
              !isProtectedCoreTile(sx, sy, 0) &&
              tiles[sy][sx].surface !== 'water' &&
              isFlatTile(sx, sy) &&
              getTileMinHeight(heights, sx, sy) >= getTileMinHeight(heights, springX, springY)
            ) {
              tiles[sy][sx].surface = 'water';
              break;
            }
          }
        }
        // Steep waterfall drop tile (preserving cliff elevation!)
        tiles[pick.y][pick.x].surface = 'water';
        // Optional 2nd adjacent cliff tile for a fuller alpine/coastal waterfall,
        // only when it also has flat calm water directly above and below it
        if (biome === 'alpine' || biome === 'coastal' || biome === 'iceland') {
          const upDx = pick.upX - pick.x;
          const upDy = pick.upY - pick.y;
          const downDx = pick.downX - pick.x;
          const downDy = pick.downY - pick.y;
          for (const [dx, dy] of DIRS4) {
            if ((dx === upDx && dy === upDy) || (dx === downDx && dy === downDy)) continue;
            const wx = pick.x + dx;
            const wy = pick.y + dy;
            if (
              wx < 2 ||
              wy < 2 ||
              wx >= size - 2 ||
              wy >= size - 2 ||
              isProtectedCoreTile(wx, wy, 0) ||
              !isTileCliff(heights, wx, wy)
            ) {
              continue;
            }
            const wUpX = wx + upDx;
            const wUpY = wy + upDy;
            const wDownX = wx + downDx;
            const wDownY = wy + downDy;
            const wAvg = getTileAvgHeight(heights, wx, wy);
            if (
              wUpX >= 1 &&
              wUpY >= 1 &&
              wUpX < size - 1 &&
              wUpY < size - 1 &&
              wDownX >= 1 &&
              wDownY >= 1 &&
              wDownX < size - 1 &&
              wDownY < size - 1 &&
              !isProtectedCoreTile(wUpX, wUpY, 0) &&
              !isProtectedCoreTile(wDownX, wDownY, 0) &&
              isFlatTile(wUpX, wUpY) &&
              isFlatTile(wDownX, wDownY) &&
              getTileAvgHeight(heights, wUpX, wUpY) > wAvg + 0.35 &&
              getTileAvgHeight(heights, wDownX, wDownY) < wAvg - 0.35
            ) {
              tiles[wUpY][wUpX].surface = 'water';
              tiles[wy][wx].surface = 'water';
              tiles[wDownY][wDownX].surface = 'water';
              break;
            }
          }
        }
        // Flowing stream & calm plunge pool below the waterfall
        commitPlannedStream(plan);
        break;
      }
    }
  } else if (biome === 'meadow' || biome === 'sakura' || biome === 'tuscany') {
    // Carve a gentle meandering meadow stream flowing from a flat hilltop spring to flat calm water
    interface MeadowSlopeCandidate {
      x: number;
      y: number;
      upX: number;
      upY: number;
      score: number;
    }
    const slopeCandidates: MeadowSlopeCandidate[] = [];
    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        if (tiles[y][x].surface === 'water' || isProtectedCoreTile(x, y, 0)) continue;
        if (getTileHeightSpan(heights, x, y) !== 1 || getTileAvgHeight(heights, x, y) < 1.5) continue;
        const slopeAvg = getTileAvgHeight(heights, x, y);
        let bestUp: { x: number; y: number; h: number } | null = null;
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 1 || ny < 1 || nx >= size - 1 || ny >= size - 1) continue;
          if (tiles[ny][nx].surface === 'water' || isProtectedCoreTile(nx, ny, 0)) continue;
          if (!isFlatTile(nx, ny)) continue;
          const nh = getTileAvgHeight(heights, nx, ny);
          if (nh > slopeAvg + 0.1 && (!bestUp || nh > bestUp.h)) {
            bestUp = { x: nx, y: ny, h: nh };
          }
        }
        if (bestUp) {
          slopeCandidates.push({ x, y, upX: bestUp.x, upY: bestUp.y, score: rand() });
        }
      }
    }
    if (slopeCandidates.length > 0) {
      slopeCandidates.sort((a, b) => b.score - a.score);
      for (const start of slopeCandidates) {
        const plan = planDownhillStream(start.x, start.y, 10, mainWaterTarget, [
          start.upY * size + start.upX,
        ]);
        if (!plan) continue;
        // Flat calm springhead above the hillside slope
        tiles[start.upY][start.upX].surface = 'water';
        commitPlannedStream(plan);
        break;
      }
    }
  }

  // Entrance gravel path leading into the estate from the south edge
  for (let y = size - 1; y >= midX - 2; y--) {
    tiles[y][midX].surface = 'path_gravel';
  }
  for (let x = midX - 5; x <= midX + 5; x++) {
    if (isInBounds(x, midX - 2, size)) {
      tiles[midX - 2][x].surface = 'path_gravel';
    }
  }

  // Scatter biome-appropriate trees & rocks in organic seeded groves (never on cliffs; landscaped flower beds are player-placed!)
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const t = tiles[y][x];
      if (t.surface !== 'grass' && !((biome === 'desert' || biome === 'iceland') && t.surface === 'dirt')) continue;
      if (isProtectedCoreTile(x, y, 0)) continue;
      if (isTileCliff(heights, x, y)) continue;

      // Blend organic grove clustering with per-tile randomness so woods feel natural
      const groveBias = (smoothNoise2D(x, y, 4.8, noiseSeed + 131) - 0.5) * 0.14;
      const r = Math.max(0, Math.min(0.9999, rand() - groveBias));
      const onHill = getTileMinHeight(heights, x, y) >= 2;

      if (biome === 'alpine') {
        if (onHill && r < 0.28) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.4) t.object = { type: r < 0.35 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.445) t.object = { type: 'shrub_meadow', facing: 0 };
        else if (!onHill && r < 0.12) t.object = { type: 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.165) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.205) t.object = { type: r < 0.195 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'desert') {
        if (onHill && r < 0.24) t.object = { type: r < 0.15 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.285) t.object = { type: 'tree_oak', facing: 0 };
        else if (r < 0.085) t.object = { type: r < 0.044 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (r < 0.148) t.object = { type: r < 0.128 ? 'rock_boulder' : 'rock_outcrop', facing: 0 };
        else if (!onHill && r < 0.18) t.object = { type: 'shrub_meadow', facing: 0 };
      } else if (biome === 'autumn') {
        if (onHill && r < 0.3) t.object = { type: 'tree_oak', facing: 0 };
        else if (onHill && r < 0.36) t.object = { type: 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.415) t.object = { type: r < 0.40 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.15) t.object = { type: r < 0.12 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.18) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.225) t.object = { type: r < 0.21 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'bluegrass') {
        if (onHill && r < 0.15) t.object = { type: 'tree_oak', facing: 0 };
        else if (onHill && r < 0.19) t.object = { type: 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.235) t.object = { type: r < 0.22 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.055) t.object = { type: 'tree_oak', facing: 0 };
        else if (!onHill && r < 0.092) t.object = { type: r < 0.078 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'coastal') {
        if (onHill && r < 0.18) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.28) t.object = { type: r < 0.23 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.33) t.object = { type: r < 0.315 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.07) t.object = { type: r < 0.05 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (!onHill && r < 0.115) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.155) t.object = { type: r < 0.142 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'tuscany') {
        // Silvery olive groves (tree_oak), tall Italian cypress accents (tree_pine), shrubs & warm travertine rocks
        if (onHill && r < 0.22) t.object = { type: r < 0.12 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (onHill && r < 0.29) t.object = { type: r < 0.25 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.345) t.object = { type: r < 0.325 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.095) t.object = { type: r < 0.055 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.12) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.165) t.object = { type: r < 0.148 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'highlands') {
        // Wind-swept Scots pines, moorland shrubs & dark basalt crags
        if (onHill && r < 0.16) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.3) t.object = { type: r < 0.23 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.355) t.object = { type: r < 0.342 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.065) t.object = { type: r < 0.05 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (!onHill && r < 0.12) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.16) t.object = { type: r < 0.15 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'sakura') {
        // Lush cherry blossom groves (tree_oak), jade cedars, flowering hedgerow bushes & mossy garden stones
        if (onHill && r < 0.28) t.object = { type: r < 0.2 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (onHill && r < 0.33) t.object = { type: 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.39) t.object = { type: r < 0.36 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.15) t.object = { type: r < 0.12 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.175) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.225) t.object = { type: r < 0.20 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      } else if (biome === 'iceland') {
        // Dramatic volcanic basalt outcrops & boulders, sparse subarctic spruce & hardy heather shrubs
        if (onHill && r < 0.24) t.object = { type: r < 0.15 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.31) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.345) t.object = { type: 'shrub_meadow', facing: 0 };
        else if (!onHill && r < 0.11) t.object = { type: r < 0.06 ? 'rock_boulder' : 'rock_outcrop', facing: 0 };
        else if (!onHill && r < 0.155) t.object = { type: r < 0.14 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (!onHill && r < 0.185) t.object = { type: 'shrub_meadow', facing: 0 };
      } else {
        // Classic meadow: balanced oaks, pines, boulders & natural hedgerow shrubs / flowering bushes
        if (onHill && r < 0.22) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.27) t.object = { type: 'rock_boulder', facing: 0 };
        else if (onHill && r < 0.325) t.object = { type: r < 0.305 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
        else if (!onHill && r < 0.08) t.object = { type: r < 0.045 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.098) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.142) t.object = { type: r < 0.124 ? 'shrub_meadow' : 'shrub_flowering', facing: 0 };
      }
    }
  }

  return {
    version: 2,
    estateName: 'Meadowbrook Equestrian Estate',
    size,
    heights,
    tiles,
    hEdges,
    vEdges,
    hEdgeDurability,
    vEdgeDurability,
    barns: [],
    pastures: [],
    arenas: [],
    trails: [],
    xcCourses: [],
    raceTracks: [],
    testRiders: [],
    horses: [],
    market: [],
    staff: [],
    guests: [],
    boardingContracts: [],
    boardingInquiries: [],
    weather: 'sunny',
    estateOpen: true,
    pricing: { ...DEFAULT_PRICING },
    loanBalance: 0,
    currentLedger: {
      monthLabel: `${MONTHS[3]} Yr 1`,
      income: {
        gateTickets: 0,
        trailTickets: 0,
        lessonFees: 0,
        boardingIncome: 0,
        treatStandSales: 0,
        horseSales: 0,
        eventRevenue: 0,
      },
      expenses: {
        staffWages: 0,
        feedAndTreats: 0,
        vetAndFarrier: 0,
        constructionAndRepairs: 0,
        horsePurchases: 0,
        loanInterest: 0,
        breedingAndEvents: 0,
      },
    },
    ledgerHistory: [],
    studDirectory: [],
    competitionHistory: [],
    foalsBredCount: 0,
    scenarioId: 'riding_school',
    scenarioCompleted: false,
    biome,
    terrainSeed,
    feedInventory: {
      grass_hay: 40,
      alfalfa: 15,
      grain: 15,
      treats: 20,
      autoRestock: true,
    },
    estateDefaultFeedPlan: {
      forage: DEFAULT_FEED_PLAN.forage,
      grain: DEFAULT_FEED_PLAN.grain,
      supplements: [...DEFAULT_FEED_PLAN.supplements],
    },
    totalDaysElapsed: 0,
    lastMarketRefreshDay: 0,
    lastBoardingRefreshDay: 0,
    cash: STARTING_CASH,
    estateRating: 350,
    clock: {
      day: 1,
      month: 4, // April (Spring!)
      year: 1,
      tickInDay: 0,
      speed: 1,
    },
    news: [
      {
        id: 1,
        dayStamp: 'Apr 1, Yr 1',
        text: 'Welcome to Meadowbrook Estate! Build a Barn or Pasture, then visit the Horse Market & Staff Roster.',
        tone: 'info',
      },
    ],
    nextId: 2,
  };
}

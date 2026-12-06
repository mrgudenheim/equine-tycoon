import {
  DEFAULT_FEED_PLAN,
  DEFAULT_PRICING,
  MAP_SIZE,
  MAX_ELEVATION,
  MONTHS,
  STARTING_CASH,
} from '../config';
import type { BiomeId, EdgeCoord, EdgeType, TileCoord, WorldState, WorldTile } from '../types';

function hash2D(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise2D(x: number, y: number, scale: number): number {
  const sx = x / scale;
  const sy = y / scale;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0);
  const b = hash2D(x0 + 1, y0);
  const c = hash2D(x0, y0 + 1);
  const d = hash2D(x0 + 1, y0 + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Deterministic 2D multi-octave smooth noise in [0..1] for organic meadow grass patches
 * (eliminates linear modulo striping on isometric grids).
 */
export function getGrassPatchFactor(x: number, y: number): number {
  const broad = smoothNoise2D(x + 11, y + 23, 5.5);
  const clump = smoothNoise2D(x + 47, y + 19, 2.4);
  const micro = hash2D(x + 91, y + 37);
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
 * Enforce max 1-step height difference between orthogonal vertices (RCT smooth slope constraint).
 */
export function relaxHeightsAround(
  heights: number[][],
  seedVertices: [number, number][],
  direction: 'up' | 'down' | 'both'
): void {
  const vSize = heights.length;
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
      if ((direction === 'up' || direction === 'both') && h - nh > 1) {
        heights[ny][nx] = Math.min(MAX_ELEVATION, h - 1);
        queue.push([nx, ny]);
      } else if ((direction === 'down' || direction === 'both') && nh - h > 1) {
        heights[ny][nx] = Math.max(0, h + 1);
        queue.push([nx, ny]);
      }
    }
  }
}

/**
 * Create a fresh rolling countryside starter estate with a gentle hillside, creek pond,
 * starter gravel lane, and a small example pasture & barn foundation area to explore.
 */
export function createInitialWorld(size = MAP_SIZE, biome: BiomeId = 'meadow'): WorldState {
  const heights: number[][] = Array.from({ length: size + 1 }, () =>
    Array.from({ length: size + 1 }, () => 1)
  );
  const tiles: WorldTile[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const patch = getGrassPatchFactor(x, y);
      return {
        x,
        y,
        surface: 'grass' as const,
        object: null,
        grassHeight:
          biome === 'desert'
            ? Math.round(8 + patch * 10)
            : biome === 'bluegrass'
              ? Math.round(22 + patch * 18)
              : Math.round(14 + patch * 18),
        grazingHealth: biome === 'desert' ? 78 : 100,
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

  // Sculpt biome-specific hills, mesas, bluffs & water features
  const waterCoords: [number, number][] = [];

  if (biome === 'alpine') {
    for (let vy = 0; vy <= Math.min(size, 11); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        const d1 = Math.hypot(vx - 4, vy - 3);
        const d2 = Math.hypot(vx - (size - 6), vy - 3);
        if (d1 < 4.5 || d2 < 3.8) heights[vy][vx] = 4;
        else if (d1 < 7.5 || d2 < 6.8 || vy <= 3) heights[vy][vx] = 3;
        else if (vy <= 6 || vx <= 4) heights[vy][vx] = 2;
      }
    }
    relaxHeightsAround(
      heights,
      Array.from({ length: Math.min(size, 28) }, (_, i) => [i, 6] as [number, number]),
      'both'
    );
    for (let py = 23; py <= 28; py++) {
      for (let px = 25; px <= 30; px++) {
        if (Math.hypot(px - 27.5, py - 25.5) <= 2.9) waterCoords.push([px, py]);
      }
    }
  } else if (biome === 'desert') {
    for (let vy = 0; vy <= Math.min(size, 10); vy++) {
      for (let vx = 0; vx <= Math.min(size, 12); vx++) {
        const d = Math.hypot(vx - 3.5, vy - 3);
        if (d < 4.2) heights[vy][vx] = 4;
        else if (d < 6.5) heights[vy][vx] = 3;
        else if (d < 8.5) heights[vy][vx] = 2;
      }
    }
    for (let vy = 0; vy <= Math.min(size, 8); vy++) {
      for (let vx = Math.max(0, size - 10); vx <= size; vx++) {
        const d = Math.hypot(vx - (size - 3), vy - 3);
        if (d < 3.5) heights[vy][vx] = 3;
        else if (d < 6.0) heights[vy][vx] = 2;
      }
    }
    relaxHeightsAround(
      heights,
      Array.from({ length: Math.min(size, 12) }, (_, i) => [i, 5] as [number, number]),
      'both'
    );
    for (const coord of [
      [26, 25], [27, 25], [28, 25],
      [25, 26], [26, 26], [27, 26], [28, 26],
      [26, 27], [27, 27],
    ] as [number, number][]) {
      waterCoords.push(coord);
    }
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const inCenter = x >= 11 && x <= 24 && y >= 11 && y <= 23;
        if (inCenter) continue;
        const h = (x * 19 + y * 31) % 17;
        if (h < 4) tiles[y][x].surface = 'dirt';
        else if (h === 5 || h === 6) tiles[y][x].surface = 'sand';
      }
    }
  } else if (biome === 'coastal') {
    for (let vy = 0; vy <= Math.min(size, 9); vy++) {
      for (let vx = 0; vx <= Math.min(size, 11); vx++) {
        const d = Math.hypot(vx - 3, vy - 3);
        if (d < 5.5) heights[vy][vx] = 2;
      }
    }
    relaxHeightsAround(
      heights,
      Array.from({ length: Math.min(size, 10) }, (_, i) => [i, 5] as [number, number]),
      'both'
    );
    for (let py = 20; py < size; py++) {
      for (let px = 24; px < size; px++) {
        const distCorner = Math.hypot(px - (size - 1), py - (size - 1));
        if (distCorner < 9.5) {
          waterCoords.push([px, py]);
        } else if (distCorner < 11.8 && isInBounds(px, py, size)) {
          tiles[py][px].surface = 'sand';
        }
      }
    }
  } else if (biome === 'bluegrass') {
    for (let vy = 0; vy <= Math.min(size, 6); vy++) {
      for (let vx = 0; vx <= size; vx++) {
        if (vy <= 3 || Math.hypot(vx - 6, vy - 2) < 6) heights[vy][vx] = 2;
      }
    }
    relaxHeightsAround(
      heights,
      Array.from({ length: Math.min(size, 26) }, (_, i) => [i, 4] as [number, number]),
      'both'
    );
    for (let py = 12; py <= 26; py++) {
      const cx = 30 + (py % 5 < 2 ? 0 : -1);
      waterCoords.push([cx, py], [cx + 1, py]);
    }
  } else if (biome === 'autumn') {
    for (let vy = 0; vy <= Math.min(size, 10); vy++) {
      for (let vx = 0; vx <= Math.min(size, 12); vx++) {
        const d = Math.hypot(vx - 3, vy - 3);
        if (d < 4.2) heights[vy][vx] = 3;
        else if (d < 7.8) heights[vy][vx] = 2;
      }
    }
    relaxHeightsAround(
      heights,
      Array.from({ length: Math.min(size, 12) }, (_, i) => [i, 5] as [number, number]),
      'both'
    );
    for (const coord of [
      [25, 22], [26, 22], [26, 23], [27, 23],
      [27, 24], [28, 24], [28, 25], [29, 25],
      [28, 26], [29, 26], [27, 27], [28, 27],
    ] as [number, number][]) {
      waterCoords.push(coord);
    }
  } else {
    for (let vy = 0; vy <= 9; vy++) {
      for (let vx = 0; vx <= 11; vx++) {
        const dist = Math.hypot(vx - 3, vy - 3);
        if (dist < 4.2) heights[vy][vx] = 3;
        else if (dist < 7.2) heights[vy][vx] = 2;
      }
    }
    relaxHeightsAround(
      heights,
      Array.from({ length: 10 }, (_, i) => [i, 4] as [number, number]),
      'both'
    );
    for (const coord of [
      [26, 24], [27, 24], [28, 24],
      [25, 25], [26, 25], [27, 25], [28, 25], [29, 25],
      [26, 26], [27, 26], [28, 26], [29, 26],
      [27, 27], [28, 27],
    ] as [number, number][]) {
      waterCoords.push(coord);
    }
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
    relaxHeightsAround(heights, waterCoords, 'down');
  }

  // Entrance gravel path leading into the estate from the south edge
  const midX = Math.floor(size / 2);
  for (let y = size - 1; y >= midX - 2; y--) {
    tiles[y][midX].surface = 'path_gravel';
  }
  for (let x = midX - 5; x <= midX + 5; x++) {
    tiles[midX - 2][x].surface = 'path_gravel';
  }

  // Scatter biome-appropriate trees & wildflowers around perimeter and hills (deterministic pseudo-random)
  let seed = 4219 + biome.charCodeAt(0) * 97;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const t = tiles[y][x];
      if (t.surface !== 'grass' && !(biome === 'desert' && t.surface === 'dirt')) continue;
      const inCenter = x >= 10 && x <= 25 && y >= 10 && y <= 24;
      if (inCenter) continue;
      const r = rand();
      const onHill = getTileMinHeight(heights, x, y) >= 2;

      if (biome === 'alpine') {
        if (onHill && r < 0.28) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.39) t.object = { type: r < 0.34 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.11) t.object = { type: 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.15) t.object = { type: 'rock_boulder', facing: 0 };
        else if (r > 0.965) t.object = { type: 'flowers', facing: 0 };
      } else if (biome === 'desert') {
        if (onHill && r < 0.22) t.object = { type: r < 0.14 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (r < 0.085) t.object = { type: r < 0.065 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (r < 0.135) t.object = { type: r < 0.12 ? 'rock_boulder' : 'rock_outcrop', facing: 0 };
        else if (r > 0.975) t.object = { type: 'flowers', facing: 0 };
      } else if (biome === 'autumn') {
        if (onHill && r < 0.3) t.object = { type: 'tree_oak', facing: 0 };
        else if (onHill && r < 0.35) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.15) t.object = { type: r < 0.12 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.175) t.object = { type: 'rock_boulder', facing: 0 };
        else if (r > 0.96) t.object = { type: 'flowers', facing: 0 };
      } else if (biome === 'bluegrass') {
        if (onHill && r < 0.15) t.object = { type: 'tree_oak', facing: 0 };
        else if (onHill && r < 0.19) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.055) t.object = { type: 'tree_oak', facing: 0 };
        else if (r > 0.955) t.object = { type: 'flowers', facing: 0 };
      } else if (biome === 'coastal') {
        if (onHill && r < 0.18) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.27) t.object = { type: r < 0.23 ? 'rock_outcrop' : 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.07) t.object = { type: r < 0.05 ? 'tree_pine' : 'tree_oak', facing: 0 };
        else if (!onHill && r < 0.11) t.object = { type: 'rock_boulder', facing: 0 };
        else if (r > 0.965) t.object = { type: 'flowers', facing: 0 };
      } else {
        if (onHill && r < 0.22) t.object = { type: 'tree_pine', facing: 0 };
        else if (onHill && r < 0.27) t.object = { type: 'rock_boulder', facing: 0 };
        else if (!onHill && r < 0.08) t.object = { type: r < 0.045 ? 'tree_oak' : 'tree_pine', facing: 0 };
        else if (!onHill && r < 0.098) t.object = { type: 'rock_boulder', facing: 0 };
        else if (r > 0.965) t.object = { type: 'flowers', facing: 0 };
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

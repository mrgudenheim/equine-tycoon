import {
  DEFAULT_FEED_PLAN,
  DEFAULT_PRICING,
  MAP_SIZE,
  MAX_ELEVATION,
  MONTHS,
  STARTING_CASH,
} from '../config';
import type { EdgeCoord, EdgeType, TileCoord, WorldState, WorldTile } from '../types';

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
export function createInitialWorld(size = MAP_SIZE): WorldState {
  const heights: number[][] = Array.from({ length: size + 1 }, () =>
    Array.from({ length: size + 1 }, () => 1)
  );
  const tiles: WorldTile[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => ({
      x,
      y,
      surface: 'grass' as const,
      object: null,
      grassHeight: 16 + ((x * 7 + y * 13) % 18),
      grazingHealth: 100,
      manure: 0,
      footingQuality: 100,
      flowerWater: 100,
      pathCleanliness: 100,
    }))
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

  // Add a gentle scenic ridge in the north-west corner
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

  // Carve a picturesque pond in the south-east meadow
  const pondCoords: [number, number][] = [
    [26, 24], [27, 24], [28, 24],
    [25, 25], [26, 25], [27, 25], [28, 25], [29, 25],
    [26, 26], [27, 26], [28, 26], [29, 26],
    [27, 27], [28, 27],
  ];
  for (const [px, py] of pondCoords) {
    if (isInBounds(px, py, size)) {
      heights[py][px] = 0;
      heights[py][px + 1] = 0;
      heights[py + 1][px] = 0;
      heights[py + 1][px + 1] = 0;
      tiles[py][px].surface = 'water';
    }
  }
  relaxHeightsAround(
    heights,
    pondCoords.map(([x, y]) => [x, y]),
    'down'
  );

  // Entrance gravel path leading into the estate from the south edge
  const midX = Math.floor(size / 2);
  for (let y = size - 1; y >= midX - 2; y--) {
    tiles[y][midX].surface = 'path_gravel';
  }
  for (let x = midX - 5; x <= midX + 5; x++) {
    tiles[midX - 2][x].surface = 'path_gravel';
  }

  // Scatter picturesque trees around perimeter and hills (deterministic pseudo-random)
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const t = tiles[y][x];
      if (t.surface !== 'grass') continue;
      // Leave central building meadow mostly open
      const inCenter = x >= 10 && x <= 25 && y >= 10 && y <= 24;
      if (inCenter) continue;
      const r = rand();
      const onHill = getTileMinHeight(heights, x, y) >= 2;
      if (onHill && r < 0.24) {
        t.object = { type: 'tree_pine', facing: 0 };
      } else if (!onHill && r < 0.08) {
        t.object = { type: r < 0.045 ? 'tree_oak' : 'tree_pine', facing: 0 };
      } else if (r > 0.965) {
        t.object = { type: 'flowers', facing: 0 };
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

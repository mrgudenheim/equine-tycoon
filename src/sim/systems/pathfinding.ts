import type { EdgeType, TileCoord, TileObjectType, WorldState } from '../types';
import { getStallAisleOffset, isBarnInteriorObstacle } from '../world/barnBuilder';
import { getRunInEntranceOffset } from '../world/pastureBuilder';
import { isInBounds, isTileCliff } from '../world/tileGrid';

const PATH_BLOCKING_OBJECTS: ReadonlySet<TileObjectType> = new Set([
  'tree_oak',
  'tree_pine',
  'shrub_meadow',
  'shrub_flowering',
  'rock_boulder',
  'rock_outcrop',
  'grandstand',
  'maintenance_shed',
]);

/**
 * Returns true if the placed tile object physically blocks movement & A* pathfinding
 * (trees, shrubs, rocks, and both footprint tiles of 2×1 grandstands).
 */
export function isPathBlockingObject(type: TileObjectType | undefined | null): boolean {
  return Boolean(type && PATH_BLOCKING_OBJECTS.has(type));
}

/**
 * Returns true for pasture fixtures (hay feeders, water troughs, auto-waterers) that can be
 * approached as a pathfinding destination from an adjacent open tile, but never walked through.
 */
export function isPastureFixtureObstacle(type: TileObjectType | undefined | null): boolean {
  return type === 'hay_feeder' || type === 'water_trough' || type === 'auto_waterer';
}

function isEdgePassable(edge: EdgeType): boolean {
  return (
    edge === 'none' ||
    edge === 'pasture_gate' ||
    edge === 'arena_gate' ||
    edge === 'barn_door'
  );
}

function tileMoveCost(surface: string): number {
  if (surface === 'path_cobble') return 0.65;
  if (surface === 'path_gravel' || surface === 'bridle_trail' || surface === 'wood_bridge') {
    return 0.78;
  }
  if (surface === 'barn_floor') return 0.85;
  return 1.0;
}

// Reusable typed-array scratch buffers & binary min-heap for zero-GC A* searches
let scratchCap = 0;
let gScore = new Float32Array(0);
let fScore = new Float32Array(0);
let cameFrom = new Int32Array(0);
let seenStamp = new Uint32Array(0);
let closedStamp = new Uint32Array(0);
let heapKeys = new Int32Array(0);
let heapPos = new Int32Array(0);
let searchStamp = 0;

function ensureScratch(totalCells: number): void {
  if (totalCells <= scratchCap) return;
  scratchCap = totalCells;
  gScore = new Float32Array(totalCells);
  fScore = new Float32Array(totalCells);
  cameFrom = new Int32Array(totalCells);
  seenStamp = new Uint32Array(totalCells);
  closedStamp = new Uint32Array(totalCells);
  heapKeys = new Int32Array(totalCells);
  heapPos = new Int32Array(totalCells);
  searchStamp = 0;
}

function nextSearchStamp(): number {
  searchStamp++;
  if (searchStamp >= 0x7fffffff) {
    seenStamp.fill(0);
    closedStamp.fill(0);
    searchStamp = 1;
  }
  return searchStamp;
}

/**
 * High-speed A* pathfinding using a binary min-heap and reusable typed arrays.
 * Respects fences, barn walls, gates, doors, and water.
 * Returns array of TileCoords from next step to goal (excluding start), or null if unreachable.
 */
export function findPath(
  world: WorldState,
  start: TileCoord,
  goal: TileCoord,
  maxExpanded = 1400
): TileCoord[] | null {
  const { size, heights, tiles, hEdges, vEdges } = world;
  if (!isInBounds(start.x, start.y, size) || !isInBounds(goal.x, goal.y, size)) {
    return null;
  }
  if (start.x === goal.x && start.y === goal.y) return [];
  if (
    tiles[goal.y][goal.x].surface === 'water' ||
    isTileCliff(heights, goal.x, goal.y) ||
    isPathBlockingObject(tiles[goal.y][goal.x].object?.type)
  ) {
    return null;
  }

  const totalCells = size * size;
  ensureScratch(totalCells);
  const stamp = nextSearchStamp();

  const startKey = start.y * size + start.x;
  const goalKey = goal.y * size + goal.x;
  const goalX = goal.x;
  const goalY = goal.y;

  let heapLen = 0;

  const heapSiftUp = (idx: number) => {
    const key = heapKeys[idx];
    const score = fScore[key];
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const parentKey = heapKeys[parentIdx];
      if (score >= fScore[parentKey]) break;
      heapKeys[idx] = parentKey;
      heapPos[parentKey] = idx;
      idx = parentIdx;
    }
    heapKeys[idx] = key;
    heapPos[key] = idx;
  };

  const heapPush = (key: number) => {
    const idx = heapLen++;
    heapKeys[idx] = key;
    heapPos[key] = idx;
    heapSiftUp(idx);
  };

  const heapPop = (): number => {
    const top = heapKeys[0];
    heapPos[top] = -1;
    heapLen--;
    if (heapLen > 0) {
      const last = heapKeys[heapLen];
      const lastScore = fScore[last];
      let idx = 0;
      const half = heapLen >> 1;
      while (idx < half) {
        let childIdx = (idx << 1) + 1;
        let childKey = heapKeys[childIdx];
        let childScore = fScore[childKey];
        const rightIdx = childIdx + 1;
        if (rightIdx < heapLen) {
          const rightKey = heapKeys[rightIdx];
          const rightScore = fScore[rightKey];
          if (rightScore < childScore) {
            childIdx = rightIdx;
            childKey = rightKey;
            childScore = rightScore;
          }
        }
        if (lastScore <= childScore) break;
        heapKeys[idx] = childKey;
        heapPos[childKey] = idx;
        idx = childIdx;
      }
      heapKeys[idx] = last;
      heapPos[last] = idx;
    }
    return top;
  };

  seenStamp[startKey] = stamp;
  gScore[startKey] = 0;
  fScore[startKey] = Math.abs(goalX - start.x) + Math.abs(goalY - start.y);
  cameFrom[startKey] = -1;
  heapPush(startKey);

  let expanded = 0;

  const tryNeighbor = (
    current: number,
    curX: number,
    curY: number,
    curG: number,
    nx: number,
    ny: number,
    edge: EdgeType
  ) => {
    if (!isEdgePassable(edge)) return;
    const nTile = tiles[ny][nx];
    if (nTile.surface === 'water' || isTileCliff(heights, nx, ny)) return;

    const nKey = ny * size + nx;
    if (closedStamp[nKey] === stamp) return;

    // Enforce directional entrance & aisleway rules:
    // - Stalls & run-in shelters can only be entered/exited via their open front (`facing`) and never walked through
    // - Barn fixtures (hay bins, tack racks, wash bays) cannot be walked through as corridors (only as final goal)
    const curObj = tiles[curY][curX].object;
    if (curObj?.type === 'stall') {
      const [adx, ady] = getStallAisleOffset(curObj.facing ?? 0);
      if (nx !== curX + adx || ny !== curY + ady) return;
    } else if (curObj?.type === 'run_in_shed') {
      const [adx, ady] = getRunInEntranceOffset(curObj.facing ?? 0);
      if (nx !== curX + adx || ny !== curY + ady) return;
    }
    const nObj = nTile.object;
    if (isPathBlockingObject(nObj?.type)) return;
    if (nObj?.type === 'run_in_shed') {
      if (nKey !== goalKey) return;
      const [adx, ady] = getRunInEntranceOffset(nObj.facing ?? 0);
      if (curX !== nx + adx || curY !== ny + ady) return;
    }
    if (nObj && (isBarnInteriorObstacle(nObj.type) || isPastureFixtureObstacle(nObj.type))) {
      if (nKey !== goalKey) return;
      if (nObj.type === 'stall') {
        const [adx, ady] = getStallAisleOffset(nObj.facing ?? 0);
        if (curX !== nx + adx || curY !== ny + ady) return;
      }
    }

    const tentativeG = curG + tileMoveCost(nTile.surface);
    if (seenStamp[nKey] !== stamp) {
      seenStamp[nKey] = stamp;
      cameFrom[nKey] = current;
      gScore[nKey] = tentativeG;
      fScore[nKey] = tentativeG + Math.abs(goalX - nx) + Math.abs(goalY - ny);
      heapPush(nKey);
    } else if (tentativeG < gScore[nKey]) {
      cameFrom[nKey] = current;
      gScore[nKey] = tentativeG;
      fScore[nKey] = tentativeG + Math.abs(goalX - nx) + Math.abs(goalY - ny);
      const pos = heapPos[nKey];
      if (pos >= 0) {
        heapSiftUp(pos);
      } else {
        heapPush(nKey);
      }
    }
  };

  while (heapLen > 0 && expanded < maxExpanded) {
    const current = heapPop();
    if (current === goalKey) {
      const path: TileCoord[] = [];
      let cur = current;
      while (cur !== startKey && cur >= 0) {
        const y = Math.floor(cur / size);
        path.push({ x: cur - y * size, y });
        cur = cameFrom[cur];
      }
      path.reverse();
      return path;
    }

    closedStamp[current] = stamp;
    expanded++;

    const cy = Math.floor(current / size);
    const cx = current - cy * size;
    const curG = gScore[current];

    // Direct 4-neighbor expansion (North, East, South, West) without temporary edge objects
    if (cy > 0) tryNeighbor(current, cx, cy, curG, cx, cy - 1, hEdges[cy][cx]);
    if (cx + 1 < size) tryNeighbor(current, cx, cy, curG, cx + 1, cy, vEdges[cy][cx + 1]);
    if (cy + 1 < size) tryNeighbor(current, cx, cy, curG, cx, cy + 1, hEdges[cy + 1][cx]);
    if (cx > 0) tryNeighbor(current, cx, cy, curG, cx - 1, cy, vEdges[cy][cx]);
  }

  return null;
}

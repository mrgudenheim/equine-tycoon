import type { EdgeType, TileCoord, WorldState } from '../types';
import { getEdge, getTileEdges, isInBounds } from '../world/tileGrid';

const DIRS: [number, number, number][] = [
  [0, -1, 0], // North
  [1, 0, 1],  // East
  [0, 1, 2],  // South
  [-1, 0, 3], // West
];

function isEdgePassable(edge: EdgeType): boolean {
  return (
    edge === 'none' ||
    edge === 'pasture_gate' ||
    edge === 'arena_gate' ||
    edge === 'barn_door'
  );
}

function tileMoveCost(world: WorldState, x: number, y: number): number {
  const s = world.tiles[y][x].surface;
  if (s === 'path_cobble') return 0.65;
  if (s === 'path_gravel' || s === 'bridle_trail' || s === 'wood_bridge') return 0.78;
  if (s === 'barn_floor') return 0.85;
  return 1.0;
}

/**
 * A* pathfinding respecting fences, barn walls, gates, doors, and water.
 * Returns array of TileCoords from next step to goal (excluding start), or null if unreachable.
 */
export function findPath(
  world: WorldState,
  start: TileCoord,
  goal: TileCoord,
  maxExpanded = 1400
): TileCoord[] | null {
  const { size, tiles } = world;
  if (!isInBounds(start.x, start.y, size) || !isInBounds(goal.x, goal.y, size)) {
    return null;
  }
  if (start.x === goal.x && start.y === goal.y) return [];

  const key = (x: number, y: number) => y * size + x;
  const startKey = key(start.x, start.y);
  const goalKey = key(goal.x, goal.y);

  const gScore = new Map<number, number>([[startKey, 0]]);
  const fScore = new Map<number, number>([
    [startKey, Math.abs(goal.x - start.x) + Math.abs(goal.y - start.y)],
  ]);
  const cameFrom = new Map<number, number>();
  const openSet: number[] = [startKey];
  const closed = new Set<number>();

  let expanded = 0;

  while (openSet.length > 0 && expanded < maxExpanded) {
    // Pop lowest fScore
    let bestIdx = 0;
    let bestF = fScore.get(openSet[0]) ?? Infinity;
    for (let i = 1; i < openSet.length; i++) {
      const f = fScore.get(openSet[i]) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }
    const current = openSet.splice(bestIdx, 1)[0];
    if (current === goalKey) {
      const path: TileCoord[] = [];
      let cur = current;
      while (cur !== startKey) {
        path.push({ x: cur % size, y: Math.floor(cur / size) });
        const prev = cameFrom.get(cur);
        if (prev === undefined) break;
        cur = prev;
      }
      path.reverse();
      return path;
    }

    closed.add(current);
    expanded++;

    const cx = current % size;
    const cy = Math.floor(current / size);
    const edges = getTileEdges(cx, cy);
    const curG = gScore.get(current) ?? Infinity;

    for (const [dx, dy, eIdx] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isInBounds(nx, ny, size)) continue;
      if (tiles[ny][nx].surface === 'water') continue;
      if (!isEdgePassable(getEdge(world, edges[eIdx]))) continue;

      const nKey = key(nx, ny);
      if (closed.has(nKey)) continue;

      const tentativeG = curG + tileMoveCost(world, nx, ny);
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current);
        gScore.set(nKey, tentativeG);
        fScore.set(nKey, tentativeG + Math.abs(goal.x - nx) + Math.abs(goal.y - ny));
        if (!openSet.includes(nKey)) {
          openSet.push(nKey);
        }
      }
    }
  }

  return null;
}

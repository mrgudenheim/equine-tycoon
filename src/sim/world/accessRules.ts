import type { EdgeCoord, EdgeType, Rotation, TileCoord, WorldState } from '../types';
import { getEdge, isInBounds, isTileCliff } from './tileGrid';

/**
 * Return the secondary partner tile for a 2x1 Spectator Grandstand anchored at (x, y).
 * Facing 0 (South) & 2 (North) run East-West (+x); facing 1 (West) & 3 (East) run North-South (+y).
 */
export function getGrandstandPartnerTile(x: number, y: number, facing: Rotation): TileCoord {
  return facing === 1 || facing === 3 ? { x, y: y + 1 } : { x: x + 1, y };
}

export function getGrandstandFootprint(
  x: number,
  y: number,
  facing: Rotation
): [TileCoord, TileCoord] {
  return [{ x, y }, getGrandstandPartnerTile(x, y, facing)];
}

/**
 * Returns the world-space [dx, dy] offset of a Maintenance Shed's utility door entrance
 * matching `drawTileObject`:
 * 0 = South (+y), 1 = West (-x), 2 = North (-y), 3 = East (+x).
 */
export function getMaintenanceShedEntranceOffset(facing: Rotation): [number, number] {
  if (facing === 0) return [0, 1];
  if (facing === 1) return [-1, 0];
  if (facing === 2) return [0, -1];
  return [1, 0];
}

function getSharedEdgeBetweenCoords(
  ax: number,
  ay: number,
  bx: number,
  by: number
): EdgeCoord | null {
  if (bx === ax + 1 && by === ay) return { orientation: 'v', x: bx, y: ay };
  if (bx === ax - 1 && by === ay) return { orientation: 'v', x: ax, y: ay };
  if (by === ay + 1 && bx === ax) return { orientation: 'h', x: ax, y: by };
  if (by === ay - 1 && bx === ax) return { orientation: 'h', x: ax, y: ay };
  return null;
}

function isOutdoorEdgePassable(edgeVal: EdgeType): boolean {
  return (
    edgeVal === 'none' ||
    edgeVal === 'pasture_gate' ||
    edgeVal === 'arena_gate' ||
    edgeVal === 'barn_door'
  );
}

/**
 * True if outdoor tile (tx, ty) adjacent to (fromX, fromY) is unobstructed and walkable
 * across a passable edge (no fence, wall, water, cliff, barn interior, or blocking prop).
 */
export function isOutdoorAccessTileClear(
  world: WorldState,
  fromX: number,
  fromY: number,
  tx: number,
  ty: number
): boolean {
  if (!isInBounds(tx, ty, world.size)) return false;
  const edge = getSharedEdgeBetweenCoords(fromX, fromY, tx, ty);
  if (edge && !isOutdoorEdgePassable(getEdge(world, edge))) return false;
  if (isTileCliff(world.heights, tx, ty)) return false;
  const tile = world.tiles[ty][tx];
  if (tile.surface === 'water' || tile.surface === 'barn_floor') return false;
  return (
    tile.object === null ||
    tile.object.type === 'flowers' ||
    tile.object.type === 'dressage_letters'
  );
}

/**
 * True if a Maintenance Shed at (x, y) with `facing` has a clear, unobstructed entrance tile
 * directly in front of its utility door for utility tractors & groundskeepers.
 */
export function isMaintenanceShedFrontClear(
  world: WorldState,
  x: number,
  y: number,
  facing: Rotation
): boolean {
  const [dx, dy] = getMaintenanceShedEntranceOffset(facing);
  return isOutdoorAccessTileClear(world, x, y, x + dx, y + dy);
}

export interface GrandstandAccessEntry {
  from: TileCoord;
  tile: TileCoord;
  kind: 'front' | 'side';
  clear: boolean;
}

/**
 * Evaluate front-seating and side-stair access tiles for a 2x1 Spectator Grandstand anchored
 * at (originX, originY) with `facing`. At least one front or side tile must be clear and walkable
 * (the solid wooden rear wall does NOT provide access).
 */
export function getGrandstandAccessStatus(
  world: WorldState,
  originX: number,
  originY: number,
  facing: Rotation
): {
  entries: GrandstandAccessEntry[];
  clearTiles: TileCoord[];
  accessible: boolean;
} {
  const [a, b] = getGrandstandFootprint(originX, originY, facing);
  let raw: { from: TileCoord; tile: TileCoord; kind: 'front' | 'side' }[];
  if (facing === 0) {
    // Runs E-W: a=(x,y), b=(x+1,y), bleachers face South (+y)
    raw = [
      { from: a, tile: { x: a.x, y: a.y + 1 }, kind: 'front' },
      { from: b, tile: { x: b.x, y: b.y + 1 }, kind: 'front' },
      { from: a, tile: { x: a.x - 1, y: a.y }, kind: 'side' },
      { from: b, tile: { x: b.x + 1, y: b.y }, kind: 'side' },
    ];
  } else if (facing === 2) {
    // Runs E-W: a=(x,y), b=(x+1,y), bleachers face North (-y)
    raw = [
      { from: a, tile: { x: a.x, y: a.y - 1 }, kind: 'front' },
      { from: b, tile: { x: b.x, y: b.y - 1 }, kind: 'front' },
      { from: a, tile: { x: a.x - 1, y: a.y }, kind: 'side' },
      { from: b, tile: { x: b.x + 1, y: b.y }, kind: 'side' },
    ];
  } else if (facing === 1) {
    // Runs N-S: a=(x,y), b=(x,y+1), bleachers face West (-x)
    raw = [
      { from: a, tile: { x: a.x - 1, y: a.y }, kind: 'front' },
      { from: b, tile: { x: b.x - 1, y: b.y }, kind: 'front' },
      { from: a, tile: { x: a.x, y: a.y - 1 }, kind: 'side' },
      { from: b, tile: { x: b.x, y: b.y + 1 }, kind: 'side' },
    ];
  } else {
    // facing === 3: Runs N-S: a=(x,y), b=(x,y+1), bleachers face East (+x)
    raw = [
      { from: a, tile: { x: a.x + 1, y: a.y }, kind: 'front' },
      { from: b, tile: { x: b.x + 1, y: b.y }, kind: 'front' },
      { from: a, tile: { x: a.x, y: a.y - 1 }, kind: 'side' },
      { from: b, tile: { x: b.x, y: b.y + 1 }, kind: 'side' },
    ];
  }

  const entries: GrandstandAccessEntry[] = raw.map((e) => ({
    ...e,
    clear: isOutdoorAccessTileClear(world, e.from.x, e.from.y, e.tile.x, e.tile.y),
  }));
  const clearTiles = entries.filter((e) => e.clear).map((e) => e.tile);
  return {
    entries,
    clearTiles,
    accessible: clearTiles.length > 0,
  };
}

export function isGrandstandAccessible(
  world: WorldState,
  originX: number,
  originY: number,
  facing: Rotation
): boolean {
  return getGrandstandAccessStatus(world, originX, originY, facing).accessible;
}

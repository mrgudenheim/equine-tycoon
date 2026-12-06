import type { EdgeCoord, EdgeType, Rotation, TileCoord, WorldState } from '../sim/types';

export const TILE_W = 64;
export const TILE_H = 32;
export const ELEV_PX = 12;

export interface ScreenPoint {
  sx: number;
  sy: number;
}

/**
 * Rotate a vertex coordinate (vx, vy) in [0..size] into rotated grid space.
 */
export function rotateVertex(
  vx: number,
  vy: number,
  rotation: Rotation,
  size: number
): [number, number] {
  switch (rotation) {
    case 0:
      return [vx, vy];
    case 1:
      return [vy, size - vx];
    case 2:
      return [size - vx, size - vy];
    case 3:
      return [size - vy, vx];
  }
}

/**
 * Inverse of rotateVertex: rotated grid space -> world vertex space.
 */
export function unrotateVertex(
  rvx: number,
  rvy: number,
  rotation: Rotation,
  size: number
): [number, number] {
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
}

/**
 * Rotate tile index (x, y) in [0..size-1] into rotated tile index space.
 */
export function rotateTile(
  x: number,
  y: number,
  rotation: Rotation,
  size: number
): [number, number] {
  const maxIdx = size - 1;
  switch (rotation) {
    case 0:
      return [x, y];
    case 1:
      return [y, maxIdx - x];
    case 2:
      return [maxIdx - x, maxIdx - y];
    case 3:
      return [maxIdx - y, x];
  }
}

/**
 * Inverse of rotateTile: rotated tile index -> world tile index.
 */
export function unrotateTile(
  rx: number,
  ry: number,
  rotation: Rotation,
  size: number
): [number, number] {
  const maxIdx = size - 1;
  switch (rotation) {
    case 0:
      return [rx, ry];
    case 1:
      return [maxIdx - ry, rx];
    case 2:
      return [maxIdx - rx, maxIdx - ry];
    case 3:
      return [ry, maxIdx - rx];
  }
}

/**
 * Project a world vertex (vx, vy, z) to isometric world-pixel coordinates (before camera pan/zoom).
 */
export function vertexToIso(
  vx: number,
  vy: number,
  z: number,
  rotation: Rotation,
  size: number
): ScreenPoint {
  const [rvx, rvy] = rotateVertex(vx, vy, rotation, size);
  return {
    sx: (rvx - rvy) * (TILE_W / 2),
    sy: (rvx + rvy) * (TILE_H / 2) - z * ELEV_PX,
  };
}

/**
 * Write the 4 screen points of a tile diamond into `out` in clockwise order starting from
 * the top-most corner in the current rotated view (zero heap allocations for hot render loops).
 */
export function fillTilePolygon(
  x: number,
  y: number,
  heights: number[][],
  rotation: Rotation,
  size: number,
  out: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint]
): void {
  const halfW = TILE_W * 0.5;
  const halfH = TILE_H * 0.5;
  const z0 = heights[y][x];
  const z1 = heights[y][x + 1];
  const z2 = heights[y + 1][x + 1];
  const z3 = heights[y + 1][x];

  let rvx0: number, rvy0: number;
  let rvx1: number, rvy1: number;
  let rvx2: number, rvy2: number;
  let rvx3: number, rvy3: number;

  if (rotation === 0) {
    rvx0 = x; rvy0 = y;
    rvx1 = x + 1; rvy1 = y;
    rvx2 = x + 1; rvy2 = y + 1;
    rvx3 = x; rvy3 = y + 1;
    out[0].sx = (rvx0 - rvy0) * halfW; out[0].sy = (rvx0 + rvy0) * halfH - z0 * ELEV_PX;
    out[1].sx = (rvx1 - rvy1) * halfW; out[1].sy = (rvx1 + rvy1) * halfH - z1 * ELEV_PX;
    out[2].sx = (rvx2 - rvy2) * halfW; out[2].sy = (rvx2 + rvy2) * halfH - z2 * ELEV_PX;
    out[3].sx = (rvx3 - rvy3) * halfW; out[3].sy = (rvx3 + rvy3) * halfH - z3 * ELEV_PX;
  } else if (rotation === 1) {
    rvx0 = y; rvy0 = size - (x + 1);
    rvx1 = y + 1; rvy1 = size - (x + 1);
    rvx2 = y + 1; rvy2 = size - x;
    rvx3 = y; rvy3 = size - x;
    out[0].sx = (rvx0 - rvy0) * halfW; out[0].sy = (rvx0 + rvy0) * halfH - z1 * ELEV_PX;
    out[1].sx = (rvx1 - rvy1) * halfW; out[1].sy = (rvx1 + rvy1) * halfH - z2 * ELEV_PX;
    out[2].sx = (rvx2 - rvy2) * halfW; out[2].sy = (rvx2 + rvy2) * halfH - z3 * ELEV_PX;
    out[3].sx = (rvx3 - rvy3) * halfW; out[3].sy = (rvx3 + rvy3) * halfH - z0 * ELEV_PX;
  } else if (rotation === 2) {
    rvx0 = size - (x + 1); rvy0 = size - (y + 1);
    rvx1 = size - x; rvy1 = size - (y + 1);
    rvx2 = size - x; rvy2 = size - y;
    rvx3 = size - (x + 1); rvy3 = size - y;
    out[0].sx = (rvx0 - rvy0) * halfW; out[0].sy = (rvx0 + rvy0) * halfH - z2 * ELEV_PX;
    out[1].sx = (rvx1 - rvy1) * halfW; out[1].sy = (rvx1 + rvy1) * halfH - z3 * ELEV_PX;
    out[2].sx = (rvx2 - rvy2) * halfW; out[2].sy = (rvx2 + rvy2) * halfH - z0 * ELEV_PX;
    out[3].sx = (rvx3 - rvy3) * halfW; out[3].sy = (rvx3 + rvy3) * halfH - z1 * ELEV_PX;
  } else {
    rvx0 = size - (y + 1); rvy0 = x;
    rvx1 = size - y; rvy1 = x;
    rvx2 = size - y; rvy2 = x + 1;
    rvx3 = size - (y + 1); rvy3 = x + 1;
    out[0].sx = (rvx0 - rvy0) * halfW; out[0].sy = (rvx0 + rvy0) * halfH - z3 * ELEV_PX;
    out[1].sx = (rvx1 - rvy1) * halfW; out[1].sy = (rvx1 + rvy1) * halfH - z0 * ELEV_PX;
    out[2].sx = (rvx2 - rvy2) * halfW; out[2].sy = (rvx2 + rvy2) * halfH - z1 * ELEV_PX;
    out[3].sx = (rvx3 - rvy3) * halfW; out[3].sy = (rvx3 + rvy3) * halfH - z2 * ELEV_PX;
  }
}

/**
 * Return the 4 screen points of a tile diamond in clockwise order starting from its top-most corner in rotated view.
 */
export function getTilePolygon(
  x: number,
  y: number,
  heights: number[][],
  rotation: Rotation,
  size: number
): [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] {
  const out: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] = [
    { sx: 0, sy: 0 },
    { sx: 0, sy: 0 },
    { sx: 0, sy: 0 },
    { sx: 0, sy: 0 },
  ];
  fillTilePolygon(x, y, heights, rotation, size, out);
  return out;
}

/**
 * Standard 2D point-in-polygon check (convex quad).
 */
export function pointInQuad(
  px: number,
  py: number,
  quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint]
): boolean {
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const cross = (b.sx - a.sx) * (py - a.sy) - (b.sy - a.sy) * (px - a.sx);
    if (cross > 0) pos++;
    else if (cross < 0) neg++;
  }
  return pos === 0 || neg === 0;
}

/**
 * Accurate screen-to-tile picking accounting for terrain elevation.
 * Iterates front-to-back in rotated depth order so elevated front tiles win occlusion cleanly.
 */
export function pickTileAtIso(
  isoX: number,
  isoY: number,
  heights: number[][],
  rotation: Rotation,
  size: number
): TileCoord | null {
  // Rough candidate range assuming z in [0..MAX_ELEVATION], iterate front-to-back
  for (let depth = (size - 1) * 2; depth >= 0; depth--) {
    const rxStart = Math.max(0, depth - (size - 1));
    const rxEnd = Math.min(size - 1, depth);
    for (let rx = rxStart; rx <= rxEnd; rx++) {
      const ry = depth - rx;
      const [wx, wy] = unrotateTile(rx, ry, rotation, size);
      const quad = getTilePolygon(wx, wy, heights, rotation, size);
      // Fast bounding-box rejection
      const minX = Math.min(quad[0].sx, quad[1].sx, quad[2].sx, quad[3].sx);
      const maxX = Math.max(quad[0].sx, quad[1].sx, quad[2].sx, quad[3].sx);
      if (isoX < minX || isoX > maxX) continue;
      const minY = Math.min(quad[0].sy, quad[1].sy, quad[2].sy, quad[3].sy);
      const maxY = Math.max(quad[0].sy, quad[1].sy, quad[2].sy, quad[3].sy);
      if (isoY < minY || isoY > maxY) continue;
      if (pointInQuad(isoX, isoY, quad)) {
        return { x: wx, y: wy };
      }
    }
  }
  return null;
}

/**
 * Distance squared from point (px, py) to segment AB.
 */
function distSqToSegment(
  px: number,
  py: number,
  a: ScreenPoint,
  b: ScreenPoint
): number {
  const dx = b.sx - a.sx;
  const dy = b.sy - a.sy;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - a.sx) ** 2 + (py - a.sy) ** 2;
  let t = ((px - a.sx) * dx + (py - a.sy) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = a.sx + t * dx;
  const cy = a.sy + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

/**
 * Pick the nearest canonical tile edge (N/S 'h' or W/E 'v') around the picked tile.
 */
export function pickEdgeAtIso(
  isoX: number,
  isoY: number,
  heights: number[][],
  rotation: Rotation,
  size: number,
  maxDistancePx = 22
): EdgeCoord | null {
  const tile = pickTileAtIso(isoX, isoY, heights, rotation, size);
  if (!tile) return null;

  const { x, y } = tile;
  const candidates: { edge: EdgeCoord; v1: [number, number]; v2: [number, number] }[] = [
    { edge: { orientation: 'h', x, y }, v1: [x, y], v2: [x + 1, y] }, // North
    { edge: { orientation: 'h', x, y: y + 1 }, v1: [x, y + 1], v2: [x + 1, y + 1] }, // South
    { edge: { orientation: 'v', x, y }, v1: [x, y], v2: [x, y + 1] }, // West
    { edge: { orientation: 'v', x: x + 1, y }, v1: [x + 1, y], v2: [x + 1, y + 1] }, // East
  ];

  let best: EdgeCoord | null = null;
  let bestDistSq = maxDistancePx * maxDistancePx;

  for (const c of candidates) {
    const p1 = vertexToIso(c.v1[0], c.v1[1], heights[c.v1[1]][c.v1[0]], rotation, size);
    const p2 = vertexToIso(c.v2[0], c.v2[1], heights[c.v2[1]][c.v2[0]], rotation, size);
    const dSq = distSqToSegment(isoX, isoY, p1, p2);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = c.edge;
    }
  }

  return best;
}

/**
 * Returns the world endpoints (vx1, vy1) and (vx2, vy2) of a canonical edge.
 */
export function getEdgeVertices(edge: EdgeCoord): [[number, number], [number, number]] {
  if (edge.orientation === 'h') {
    return [
      [edge.x, edge.y],
      [edge.x + 1, edge.y],
    ];
  }
  return [
    [edge.x, edge.y],
    [edge.x, edge.y + 1],
  ];
}

export function getEdgeVisualHeight(type: EdgeType): number {
  if (type === 'barn_wall' || type === 'barn_window' || type === 'barn_door') return 30;
  if (type === 'pasture_gate') return 16;
  if (type === 'fence_wood' || type === 'fence_white' || type === 'fence_stone') return 14;
  if (type === 'arena_gate') return 12;
  if (type === 'arena_rail') return 10;
  return 0;
}

/**
 * Hit-test existing vertical edge structures (tall barn walls, doors, windows, fences) directly
 * by testing the extruded 3D wall quad front-to-back in rotated depth order.
 */
export function pickExistingEdgeAtIso(
  isoX: number,
  isoY: number,
  world: WorldState,
  rotation: Rotation
): EdgeCoord | null {
  const { size, heights, hEdges, vEdges } = world;

  interface Candidate {
    edge: EdgeCoord;
    depth: number;
    quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint];
  }

  const hits: Candidate[] = [];

  const testEdge = (edge: EdgeCoord, type: EdgeType) => {
    if (type === 'none') return;
    const h = getEdgeVisualHeight(type);
    const [[vx1, vy1], [vx2, vy2]] = getEdgeVertices(edge);
    const p1 = vertexToIso(vx1, vy1, heights[vy1][vx1], rotation, size);
    const p2 = vertexToIso(vx2, vy2, heights[vy2][vx2], rotation, size);

    // Slight vertical padding so clicking right on the bottom seam also hits cleanly
    const padBottom = 3;
    const quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] = [
      { sx: p1.sx, sy: p1.sy + padBottom },
      { sx: p2.sx, sy: p2.sy + padBottom },
      { sx: p2.sx, sy: p2.sy - h - 2 },
      { sx: p1.sx, sy: p1.sy - h - 2 },
    ];

    const minX = Math.min(p1.sx, p2.sx) - 3;
    const maxX = Math.max(p1.sx, p2.sx) + 3;
    if (isoX < minX || isoX > maxX) return;
    const minY = Math.min(p1.sy, p2.sy) - h - 2;
    const maxY = Math.max(p1.sy, p2.sy) + padBottom;
    if (isoY < minY || isoY > maxY) return;

    if (pointInQuad(isoX, isoY, quad)) {
      const [r1x, r1y] = rotateVertex(vx1, vy1, rotation, size);
      const [r2x, r2y] = rotateVertex(vx2, vy2, rotation, size);
      const depth = (r1x + r1y + r2x + r2y) * 0.5;
      hits.push({ edge, depth, quad });
    }
  };

  for (let y = 0; y <= size; y++) {
    for (let x = 0; x < size; x++) {
      const t = hEdges[y][x];
      if (t !== 'none') testEdge({ orientation: 'h', x, y }, t);
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x <= size; x++) {
      const t = vEdges[y][x];
      if (t !== 'none') testEdge({ orientation: 'v', x, y }, t);
    }
  }

  if (hits.length === 0) return null;
  // Front-most wall (largest depth) wins occlusion
  hits.sort((a, b) => b.depth - a.depth);
  return hits[0].edge;
}

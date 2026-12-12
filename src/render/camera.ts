import type { Rotation } from '../sim/types';
import { ELEV_PX, TILE_H, TILE_W, unrotateVertex, vertexToIso } from './isoMath';

export interface CameraState {
  /** World-iso pixel offset at canvas center */
  x: number;
  y: number;
  zoom: number;
  rotation: Rotation;
}

export const MIN_ZOOM = 0.45;
export const MAX_ZOOM = 2.2;

export function createInitialCamera(mapSize: number): CameraState {
  // Center on the middle of the map
  return {
    x: 0,
    y: (mapSize * TILE_H) / 2,
    zoom: 1.0,
    rotation: 0,
  };
}

export function screenToIso(
  canvasX: number,
  canvasY: number,
  viewportW: number,
  viewportH: number,
  cam: CameraState
): { isoX: number; isoY: number } {
  return {
    isoX: (canvasX - viewportW / 2) / cam.zoom + cam.x,
    isoY: (canvasY - viewportH / 2) / cam.zoom + cam.y,
  };
}

export function isoToScreen(
  isoX: number,
  isoY: number,
  viewportW: number,
  viewportH: number,
  cam: CameraState
): { sx: number; sy: number } {
  return {
    sx: (isoX - cam.x) * cam.zoom + viewportW / 2,
    sy: (isoY - cam.y) * cam.zoom + viewportH / 2,
  };
}

function sampleTerrainHeight(
  heights: number[][] | undefined,
  wx: number,
  wy: number,
  mapSize: number
): number {
  if (!heights || heights.length === 0) return 0;
  const cx = Math.max(0, Math.min(mapSize, wx));
  const cy = Math.max(0, Math.min(mapSize, wy));
  const x0 = Math.min(mapSize - 1, Math.floor(cx));
  const y0 = Math.min(mapSize - 1, Math.floor(cy));
  const fx = cx - x0;
  const fy = cy - y0;
  const h00 = heights[y0]?.[x0] ?? 0;
  const h10 = heights[y0]?.[x0 + 1] ?? h00;
  const h01 = heights[y0 + 1]?.[x0] ?? h00;
  const h11 = heights[y0 + 1]?.[x0 + 1] ?? h00;
  return (
    (h00 * (1 - fx) + h10 * fx) * (1 - fy) +
    (h01 * (1 - fx) + h11 * fx) * fy
  );
}

/**
 * Rotate camera 90 degrees (+1 or -1) around the exact world point currently at the center of the viewport
 * so whatever the player is looking at stays centered after rotation.
 */
export function rotateCamera(
  cam: CameraState,
  delta: 1 | -1,
  mapSize: number,
  heights?: number[][]
): CameraState {
  const nextRot = ((((cam.rotation + delta) % 4) + 4) % 4) as Rotation;
  const halfW = TILE_W / 2;
  const halfH = TILE_H / 2;

  let z = 0;
  let wx = mapSize / 2;
  let wy = mapSize / 2;
  const iters = heights ? 4 : 1;
  for (let i = 0; i < iters; i++) {
    const sum = (cam.y + z * ELEV_PX) / halfH; // rvx + rvy
    const diff = cam.x / halfW;                // rvx - rvy
    const rvx = 0.5 * (sum + diff);
    const rvy = 0.5 * (sum - diff);
    [wx, wy] = unrotateVertex(rvx, rvy, cam.rotation, mapSize);
    if (heights) {
      z = sampleTerrainHeight(heights, wx, wy, mapSize);
    }
  }

  const nextIso = vertexToIso(wx, wy, z, nextRot, mapSize);
  return {
    ...cam,
    rotation: nextRot,
    x: nextIso.sx,
    y: nextIso.sy,
  };
}

export function zoomCameraAt(
  cam: CameraState,
  factor: number,
  canvasX: number,
  canvasY: number,
  viewportW: number,
  viewportH: number
): CameraState {
  const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
  const before = screenToIso(canvasX, canvasY, viewportW, viewportH, cam);
  const afterX = before.isoX - (canvasX - viewportW / 2) / nextZoom;
  const afterY = before.isoY - (canvasY - viewportH / 2) / nextZoom;
  return {
    ...cam,
    zoom: nextZoom,
    x: afterX,
    y: afterY,
  };
}

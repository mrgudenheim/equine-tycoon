import type { Rotation } from '../sim/types';
import { TILE_H, vertexToIso } from './isoMath';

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

/**
 * Rotate camera 90 degrees CW (+1) or CCW (-1) while keeping the map center anchored smoothly.
 */
export function rotateCamera(
  cam: CameraState,
  delta: 1 | -1,
  mapSize: number
): CameraState {
  const nextRot = (((cam.rotation + delta) % 4) + 4) % 4 as Rotation;
  // Re-center around the approximate world center point currently viewed
  const centerOld = vertexToIso(mapSize / 2, mapSize / 2, 0, cam.rotation, mapSize);
  const dx = cam.x - centerOld.sx;
  const dy = cam.y - centerOld.sy;
  // Rotate camera offset in 2D isometric space proportionally
  const nx = delta === 1 ? -dy * 2 : dy * 2;
  const ny = delta === 1 ? dx * 0.5 : -dx * 0.5;
  const centerNew = vertexToIso(mapSize / 2, mapSize / 2, 0, nextRot, mapSize);
  return {
    ...cam,
    rotation: nextRot,
    x: centerNew.sx + nx,
    y: centerNew.sy + ny,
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

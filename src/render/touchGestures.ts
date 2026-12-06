import { zoomCameraAt, type CameraState } from './camera';

export interface TouchPoint {
  x: number;
  y: number;
}

export interface PinchFrame {
  prevMidX: number;
  prevMidY: number;
  currMidX: number;
  currMidY: number;
  deltaX: number;
  deltaY: number;
  scaleFactor: number;
}

/** Movement threshold in CSS pixels before a touch becomes a pan/drag instead of a tap. */
export const TOUCH_DRAG_THRESHOLD_PX = 8;

/** Grace window (ms) in Paint Lock mode so a 2nd finger landing cancels cleanly into pinch/pan. */
export const TOUCH_PAINT_GRACE_MS = 75;

/**
 * Computes midpoint translation and pinch zoom factor between two consecutive two-finger frames.
 * Coordinates are in canvas-local CSS pixels.
 */
export function computePinchFrame(
  p1Prev: TouchPoint,
  p2Prev: TouchPoint,
  p1Curr: TouchPoint,
  p2Curr: TouchPoint
): PinchFrame {
  const prevMidX = (p1Prev.x + p2Prev.x) * 0.5;
  const prevMidY = (p1Prev.y + p2Prev.y) * 0.5;
  const currMidX = (p1Curr.x + p2Curr.x) * 0.5;
  const currMidY = (p1Curr.y + p2Curr.y) * 0.5;

  const prevDist = Math.hypot(p2Prev.x - p1Prev.x, p2Prev.y - p1Prev.y);
  const currDist = Math.hypot(p2Curr.x - p1Curr.x, p2Curr.y - p1Curr.y);

  let scaleFactor = 1;
  if (prevDist >= 10 && currDist >= 10) {
    scaleFactor = Math.max(0.5, Math.min(2.0, currDist / prevDist));
  }

  return {
    prevMidX,
    prevMidY,
    currMidX,
    currMidY,
    deltaX: currMidX - prevMidX,
    deltaY: currMidY - prevMidY,
    scaleFactor,
  };
}

/**
 * Applies simultaneous two-finger pan and focal-point pinch zoom so the world tile
 * under the pinch midpoint remains anchored beneath the user's fingers.
 */
export function applyTwoFingerGesture(
  cam: CameraState,
  viewportW: number,
  viewportH: number,
  p1Prev: TouchPoint,
  p2Prev: TouchPoint,
  p1Curr: TouchPoint,
  p2Curr: TouchPoint
): CameraState {
  const frame = computePinchFrame(p1Prev, p2Prev, p1Curr, p2Curr);

  // First pan camera by midpoint movement
  const panned: CameraState = {
    ...cam,
    x: cam.x - frame.deltaX / cam.zoom,
    y: cam.y - frame.deltaY / cam.zoom,
  };

  if (Math.abs(frame.scaleFactor - 1) < 1e-4) {
    return panned;
  }

  // Then zoom anchored at the current midpoint
  return zoomCameraAt(
    panned,
    frame.scaleFactor,
    frame.currMidX,
    frame.currMidY,
    viewportW,
    viewportH
  );
}

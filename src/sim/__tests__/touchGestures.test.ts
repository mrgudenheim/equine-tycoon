import { describe, expect, it } from 'vitest';
import {
  createInitialCamera,
  MAX_ZOOM,
  MIN_ZOOM,
  screenToIso,
} from '../../render/camera';
import {
  applyTwoFingerGesture,
  computePinchFrame,
} from '../../render/touchGestures';

describe('Multi-touch pinch-to-zoom & two-finger pan math', () => {
  it('translates camera cleanly during pure two-finger pan without changing zoom', () => {
    const cam = createInitialCamera(36);
    cam.zoom = 1.25;

    const next = applyTwoFingerGesture(
      cam,
      390,
      844,
      { x: 100, y: 200 },
      { x: 200, y: 200 },
      { x: 150, y: 240 },
      { x: 250, y: 240 }
    );

    expect(next.zoom).toBeCloseTo(1.25, 5);
    expect(next.x).toBeCloseTo(cam.x - 50 / 1.25, 4);
    expect(next.y).toBeCloseTo(cam.y - 40 / 1.25, 4);
  });

  it('keeps the world point under the pinch midpoint anchored during pinch zoom', () => {
    const cam = createInitialCamera(36);
    const vw = 390;
    const vh = 844;
    const midX = 140;
    const midY = 300;

    const worldBefore = screenToIso(midX, midY, vw, vh, cam);

    // Spread fingers outward around (140, 300): distance doubles from 100px to 200px
    const next = applyTwoFingerGesture(
      cam,
      vw,
      vh,
      { x: midX - 50, y: midY },
      { x: midX + 50, y: midY },
      { x: midX - 100, y: midY },
      { x: midX + 100, y: midY }
    );

    expect(next.zoom).toBeCloseTo(2.0, 4);
    const worldAfter = screenToIso(midX, midY, vw, vh, next);
    expect(worldAfter.isoX).toBeCloseTo(worldBefore.isoX, 3);
    expect(worldAfter.isoY).toBeCloseTo(worldBefore.isoY, 3);
  });

  it('clamps zoom within [MIN_ZOOM, MAX_ZOOM] and avoids NaN on near-zero finger distance', () => {
    const cam = createInitialCamera(36);

    // Near-zero distance fingers should yield safe scaleFactor = 1
    const zeroFrame = computePinchFrame(
      { x: 100, y: 100 },
      { x: 101, y: 100 },
      { x: 102, y: 100 },
      { x: 103, y: 100 }
    );
    expect(zeroFrame.scaleFactor).toBe(1);
    expect(Number.isFinite(zeroFrame.deltaX)).toBe(true);

    // Extreme zoom-in clamps at MAX_ZOOM
    let zoomedIn = { ...cam, zoom: 1.9 };
    zoomedIn = applyTwoFingerGesture(
      zoomedIn,
      390,
      844,
      { x: 150, y: 300 },
      { x: 250, y: 300 },
      { x: 50, y: 300 },
      { x: 350, y: 300 }
    );
    expect(zoomedIn.zoom).toBeLessThanOrEqual(MAX_ZOOM);

    // Extreme zoom-out clamps at MIN_ZOOM
    let zoomedOut = { ...cam, zoom: 0.55 };
    zoomedOut = applyTwoFingerGesture(
      zoomedOut,
      390,
      844,
      { x: 50, y: 300 },
      { x: 350, y: 300 },
      { x: 170, y: 300 },
      { x: 230, y: 300 }
    );
    expect(zoomedOut.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
  });
});

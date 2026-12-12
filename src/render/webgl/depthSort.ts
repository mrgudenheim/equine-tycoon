import type { Rotation } from '../../sim/types';

/**
 * Painter's-order depth layer offsets inside a single isometric tile cell.
 * Preserves exact back-to-front visual ordering across all 4 camera rotations
 * for PixiJS sortableChildren containers in Phases 1–6.
 */
export const DEPTH_LAYER = {
  GROUND_DECAL: 1,
  BACK_EDGE: 10,
  FLOOR_PROP: 25,
  ENTITY_SHADOW: 32,
  TILE_OBJECT: 45,
  ENTITY: 55,
  FRONT_EDGE: 75,
  BRIDGE_FRONT_RAIL: 82,
  ROOF: 95,
} as const;

export type DepthLayerOffset = (typeof DEPTH_LAYER)[keyof typeof DEPTH_LAYER];

/**
 * Convert world tile/entity coordinates (wx, wy) into rotated isometric coordinates (rx, ry).
 */
export function worldToRotatedCoords(
  wx: number,
  wy: number,
  rotation: Rotation,
  size: number
): [number, number] {
  const maxCoord = size - 1;
  switch (rotation) {
    case 0:
      return [wx, wy];
    case 1:
      return [wy, maxCoord - wx];
    case 2:
      return [maxCoord - wx, maxCoord - wy];
    case 3:
      return [maxCoord - wy, wx];
  }
}

/**
 * Compute a monotonic zIndex key for PixiJS depth sorting.
 * Higher values draw in front of lower values.
 */
export function computeIsoDepthKey(
  wx: number,
  wy: number,
  rotation: Rotation,
  size: number,
  layerOffset: number = DEPTH_LAYER.TILE_OBJECT,
  elevation = 0
): number {
  const [rx, ry] = worldToRotatedCoords(wx, wy, rotation, size);
  const depthDiag = rx + ry;
  return depthDiag * 1000 + layerOffset * 10 + elevation * 0.25 + (rx - ry) * 0.001;
}

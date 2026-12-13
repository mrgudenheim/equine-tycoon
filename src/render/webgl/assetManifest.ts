import type { Texture } from 'pixi.js';

export type AtlasTier = '2x' | '1x';

export interface TerrainAtlasManifest {
  version: number;
  cols: number;
  rows: number;
  tiers: Record<
    AtlasTier,
    { file: string; width: number; height: number; tileSize: number; bytes: number }
  >;
  slots: Record<string, { col: number; row: number }>;
}

/**
 * Select the optimal WebP texture tier for the current device.
 * Compact/smartphone viewports or low-memory devices automatically load the 1x tier
 * (4x lower GPU VRAM, ~111 KB terrain atlas vs 565 KB desktop 2x).
 */
export function selectAtlasTier(isCompact: boolean, deviceMemoryGb?: number): AtlasTier {
  if (isCompact) return '1x';
  if (typeof deviceMemoryGb === 'number' && deviceMemoryGb > 0 && deviceMemoryGb <= 4) {
    return '1x';
  }
  return '2x';
}

export function getTerrainAtlasUrl(tier: AtlasTier): string {
  return tier === '1x'
    ? './assets/storybook/terrain_tiles_1x.webp'
    : './assets/storybook/terrain_tiles.webp';
}

/**
 * Generate a fast procedural fallback terrain atlas texture on an offscreen 2D canvas
 * so the WebGL2 renderer never shows a blank/black frame while the WebP atlas loads
 * (or if offline/headless).
 */
export function createFallbackTerrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cols = 4;
  const rows = 2;
  const tileSize = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cols * tileSize;
  canvas.height = rows * tileSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const fills = [
    '#bdd178', // 0: grass
    '#d6cbb8', // 1: cobble
    '#d4b48a', // 2: trail
    '#f2e2c2', // 3: sand
    '#c7a67e', // 4: barn_floor
    '#cfc5b2', // 5: gravel
    '#9ec46a', // 6: track_turf
    '#808080', // 7: paper_noise (neutral mid-value)
  ];

  fills.forEach((hex, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    ctx.fillStyle = hex;
    ctx.fillRect(col * tileSize, row * tileSize, tileSize, tileSize);
  });

  return canvas;
}

const loadedAtlasCache = new Map<AtlasTier, Promise<Texture | null>>();

/**
 * Load the illustrated watercolor terrain atlas for the chosen resolution tier.
 * Returns null safely if running headless or if asset fetch fails (caller keeps fallback).
 */
export function loadTerrainAtlasTexture(tier: AtlasTier): Promise<Texture | null> {
  const existing = loadedAtlasCache.get(tier);
  if (existing) return existing;

  const promise = (async () => {
    if (typeof window === 'undefined') return null;
    try {
      const { Assets } = await import('pixi.js');
      const url = getTerrainAtlasUrl(tier);
      const tex = await Assets.load<Texture>({
        src: url,
        data: {
          scaleMode: 'linear',
          addressMode: 'clamp-to-edge',
          autoGenerateMipmaps: false,
        },
      });
      if (tex && tex.source) {
        tex.source.scaleMode = 'linear';
        tex.source.addressMode = 'clamp-to-edge';
      }
      return tex ?? null;
    } catch (err) {
      console.warn('[webgl/assetManifest] Failed to load terrain atlas, using fallback:', err);
      return null;
    }
  })();

  loadedAtlasCache.set(tier, promise);
  return promise;
}

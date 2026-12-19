import type { BiomeId, Horse, SurfaceType } from '../../sim/types';
import { selectAtlasTier, type AtlasTier } from './assetManifest';
import { hexToRgbVec3 } from './splatData';

export type IllustratedAtlasName =
  | 'foliage_nature'
  | 'fences_fixtures'
  | 'entities_horses'
  | 'entities_people'
  | 'arch_materials'
  | 'architecture_modular';

export type ArchitecturalMaterialName =
  | 'mat_roof_shingles'
  | 'mat_barn_siding'
  | 'mat_stone_masonry'
  | 'mat_timber_planks';

export interface AtlasFrameMeta {
  x: number;
  y: number;
  w: number;
  h: number;
  logicalW: number;
  logicalH: number;
  anchorX: number;
  anchorY: number;
  kind: 'foliage' | 'rock' | 'structure' | 'horse' | 'character';
}

export interface IllustratedAtlasManifest {
  name: IllustratedAtlasName;
  version: number;
  width: number;
  height: number;
  tiers: Record<
    AtlasTier,
    {
      file: string;
      maskFile: string;
      width: number;
      height: number;
      scale: number;
      bytes: number;
    }
  >;
  frames: Record<string, AtlasFrameMeta>;
}

interface LoadedAtlasRecord {
  name: IllustratedAtlasName;
  tier: AtlasTier;
  manifest: IllustratedAtlasManifest;
  albedoCanvas: HTMLCanvasElement;
  albedoCtx: CanvasRenderingContext2D;
  albedoPixels: Uint8ClampedArray;
  albedoWidth: number;
  maskCanvas: HTMLCanvasElement | null;
  maskCtx: CanvasRenderingContext2D | null;
  maskPixels: Uint8ClampedArray | null;
  maskWidth: number;
  scaleRatio: number; // 1.0 for 2x tier (matches manifest coords), 0.5 for 1x mobile tier
}

export interface TintedSpriteEntry {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
  anchorX: number;
  anchorY: number;
}

export interface BiomeFoliageTintProfile {
  foliageRgb: [number, number, number];
  accentRgb: [number, number, number];
  accentMix: number;
  rockRgb: [number, number, number];
  snowBoost: number;
}

/**
 * 10-Biome foliage, blossom, rock & snow tint profiles driving both the GLSL biomeTint shader
 * and the cached illustrated sprite tint pipeline.
 */
export const BIOME_TINT_PROFILES: Record<BiomeId, BiomeFoliageTintProfile> = {
  meadow: {
    foliageRgb: [1.0, 1.0, 1.0],
    accentRgb: [1.0, 0.98, 0.82],
    accentMix: 0.0,
    rockRgb: [1.0, 1.0, 1.0],
    snowBoost: 0.0,
  },
  bluegrass: {
    foliageRgb: [0.92, 1.04, 0.94],
    accentRgb: [0.85, 0.96, 0.88],
    accentMix: 0.08,
    rockRgb: [0.95, 0.96, 0.98],
    snowBoost: 0.0,
  },
  desert: {
    foliageRgb: [1.05, 0.96, 0.78],
    accentRgb: [0.96, 0.78, 0.56],
    accentMix: 0.14,
    rockRgb: [1.14, 0.94, 0.78],
    snowBoost: 0.0,
  },
  alpine: {
    foliageRgb: [0.82, 0.96, 0.90],
    accentRgb: [0.92, 0.96, 1.0],
    accentMix: 0.05,
    rockRgb: [0.88, 0.92, 0.96],
    snowBoost: 0.28,
  },
  coastal: {
    foliageRgb: [0.94, 1.02, 0.92],
    accentRgb: [0.92, 0.96, 0.86],
    accentMix: 0.06,
    rockRgb: [1.04, 1.0, 0.90],
    snowBoost: 0.0,
  },
  autumn: {
    foliageRgb: [1.18, 0.86, 0.56],
    accentRgb: [0.92, 0.42, 0.22],
    accentMix: 0.78,
    rockRgb: [0.98, 0.90, 0.82],
    snowBoost: 0.0,
  },
  tuscany: {
    foliageRgb: [0.98, 1.0, 0.82],
    accentRgb: [0.88, 0.92, 0.74],
    accentMix: 0.22,
    rockRgb: [1.08, 1.02, 0.88],
    snowBoost: 0.0,
  },
  highlands: {
    foliageRgb: [0.86, 0.94, 0.82],
    accentRgb: [0.76, 0.58, 0.80],
    accentMix: 0.20,
    rockRgb: [0.78, 0.80, 0.86],
    snowBoost: 0.0,
  },
  sakura: {
    foliageRgb: [0.96, 1.02, 0.94],
    accentRgb: [0.98, 0.72, 0.80],
    accentMix: 0.86,
    rockRgb: [0.98, 0.96, 0.94],
    snowBoost: 0.0,
  },
  iceland: {
    foliageRgb: [0.86, 0.98, 0.78],
    accentRgb: [0.84, 0.92, 0.96],
    accentMix: 0.10,
    rockRgb: [0.62, 0.64, 0.68],
    snowBoost: 0.22,
  },
};

export interface HorseShaderUniformParams {
  coatRgb: [number, number, number];
  maneRgb: [number, number, number];
  markingRgb: [number, number, number];
  patternMode: number; // 0=solid, 1=dapple, 2=pinto, 3=appaloosa_blanket, 4=appaloosa_leopard, 5=dun_stripe
  hasSocks: boolean;
  hasBlaze: boolean;
  seed: number;
}

/**
 * Map a simulation Horse's appearance & genetics into deterministic shader/tint parameters.
 */
export function computeHorseShaderParams(horse: Horse): HorseShaderUniformParams {
  const app = horse.appearance;
  const coatRgb = hexToRgbVec3(app.bodyHex);
  const maneRgb = hexToRgbVec3(app.maneHex);
  const markingRgb: [number, number, number] = [0.96, 0.94, 0.89];

  let patternMode = 0;
  if (app.hasAppaloosa) {
    patternMode = horse.genetics.leopard?.[0] === 'Lp' && horse.genetics.leopard?.[1] === 'Lp' ? 4 : 3;
  } else if (app.hasPinto) {
    patternMode = 2;
  } else if (app.hasDapples) {
    patternMode = 1;
  } else if (app.hasDun) {
    patternMode = 5;
  }

  let hash = 0;
  for (let i = 0; i < horse.id.length; i++) {
    hash = (Math.imul(hash, 31) + horse.id.charCodeAt(i)) | 0;
  }
  const seed = ((hash >>> 0) % 997) / 997;

  return {
    coatRgb,
    maneRgb,
    markingRgb,
    patternMode,
    hasSocks: app.socks > 0,
    hasBlaze: Boolean(app.hasBlaze),
    seed,
  };
}

const loadedAtlases = new Map<IllustratedAtlasName, LoadedAtlasRecord>();
const loadingPromises = new Map<IllustratedAtlasName, Promise<LoadedAtlasRecord | null>>();
const tintedSpriteCache = new Map<string, TintedSpriteEntry>();
const thumbnailUrlCache = new Map<string, string>();
const MAX_TINT_CACHE_DESKTOP = 1800;
const MAX_TINT_CACHE_MOBILE = 720;
const MAX_COLD_HORSE_BAKES_PER_FRAME = 3;
const atlasReadyListeners = new Set<() => void>();
const lastHorseSpriteById = new Map<string, TintedSpriteEntry>();

let currentTier: AtlasTier = '2x';
let coldHorseBakesThisFrame = 0;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

/** Call once at the start of each rendered frame to reset the per-frame cold horse-coat bake budget. */
export function beginIllustratedFrame(): void {
  coldHorseBakesThisFrame = 0;
}

function getMaxTintCache(): number {
  return currentTier === '1x' ? MAX_TINT_CACHE_MOBILE : MAX_TINT_CACHE_DESKTOP;
}

export function subscribeAtlasReady(cb: () => void): () => void {
  atlasReadyListeners.add(cb);
  return () => atlasReadyListeners.delete(cb);
}

function flushAtlasReady(): void {
  if (notifyTimer !== null) {
    clearTimeout(notifyTimer);
    notifyTimer = null;
  }
  for (const cb of atlasReadyListeners) {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function notifyAtlasReady(immediate = false): void {
  if (immediate || (loadedAtlases.size >= 6 && terrainSwatchCanvas !== null)) {
    flushAtlasReady();
    return;
  }
  if (notifyTimer !== null) return;
  notifyTimer = setTimeout(flushAtlasReady, 60);
}

function loadHtmlImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function imageToCanvas(img: HTMLImageElement): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  return { canvas: c, ctx };
}

async function loadAtlasInternal(
  name: IllustratedAtlasName,
  tier: AtlasTier
): Promise<LoadedAtlasRecord | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const resp = await fetch(`./assets/storybook/${name}.json`);
    if (!resp.ok) return null;
    const manifest = (await resp.json()) as IllustratedAtlasManifest;
    const tierInfo = manifest.tiers[tier] ?? manifest.tiers['2x'];
    const [albedoImg, maskImg] = await Promise.all([
      loadHtmlImage(`./assets/storybook/${tierInfo.file}`),
      tierInfo.maskFile ? loadHtmlImage(`./assets/storybook/${tierInfo.maskFile}`) : Promise.resolve(null),
    ]);
    if (!albedoImg) return null;

    const albedoPack = imageToCanvas(albedoImg);
    if (!albedoPack) return null;
    const maskPack = maskImg ? imageToCanvas(maskImg) : null;
    // Extract raw pixel buffers ONCE on load so runtime tinting never triggers GPU->CPU getImageData readbacks
    const albedoPixels = albedoPack.ctx.getImageData(
      0,
      0,
      albedoPack.canvas.width,
      albedoPack.canvas.height
    ).data;
    const maskPixels = maskPack
      ? maskPack.ctx.getImageData(0, 0, maskPack.canvas.width, maskPack.canvas.height).data
      : null;

    const rec: LoadedAtlasRecord = {
      name,
      tier,
      manifest,
      albedoCanvas: albedoPack.canvas,
      albedoCtx: albedoPack.ctx,
      albedoPixels,
      albedoWidth: albedoPack.canvas.width,
      maskCanvas: maskPack?.canvas ?? null,
      maskCtx: maskPack?.ctx ?? null,
      maskPixels,
      maskWidth: maskPack?.canvas.width ?? 0,
      scaleRatio: tierInfo.scale / 2,
    };
    loadedAtlases.set(name, rec);
    notifyAtlasReady();
    return rec;
  } catch {
    return null;
  }
}

let terrainSwatchCanvas: HTMLCanvasElement | null = null;
let terrainSwatchLoading = false;
const archMaterialCache = new Map<string, HTMLCanvasElement>();

/**
 * Kick off asynchronous dual-tier loading of all illustrated WebP sprite atlases.
 * Safe to call multiple times or in headless Node environments (no-op in Node).
 */
export function preloadIllustratedAtlases(isCompact = false): void {
  if (typeof window === 'undefined') return;
  const deviceMemory =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  currentTier = selectAtlasTier(isCompact, deviceMemory);

  const names: IllustratedAtlasName[] = [
    'foliage_nature',
    'fences_fixtures',
    'entities_horses',
    'entities_people',
    'arch_materials',
    'architecture_modular',
  ];
  for (const name of names) {
    if (loadedAtlases.has(name) || loadingPromises.has(name)) continue;
    const p = loadAtlasInternal(name, currentTier);
    loadingPromises.set(name, p);
  }

  // Also load the compact 1x terrain tiles plate once for illustrated toolbar surface diamond icons
  if (!terrainSwatchCanvas && !terrainSwatchLoading) {
    terrainSwatchLoading = true;
    loadHtmlImage('./assets/storybook/terrain_tiles_1x.webp').then((img) => {
      if (!img) return;
      const pack = imageToCanvas(img);
      if (pack) {
        terrainSwatchCanvas = pack.canvas;
        notifyAtlasReady();
      }
    });
  }
}

export function getLoadedAtlasSummary(): Record<IllustratedAtlasName, boolean> {
  return {
    foliage_nature: loadedAtlases.has('foliage_nature'),
    fences_fixtures: loadedAtlases.has('fences_fixtures'),
    entities_horses: loadedAtlases.has('entities_horses'),
    entities_people: loadedAtlases.has('entities_people'),
    arch_materials: loadedAtlases.has('arch_materials'),
    architecture_modular: loadedAtlases.has('architecture_modular'),
  };
}

/**
 * Return a cached modular illustrated architectural sprite (`fence_*_seg`, `post_*`,
 * `pasture_gate_leaf`, `arena_gate_*`, `barn_*`, `stall_*`) with optional pre-baked
 * warm sepia directional/worn shading applied strictly `source-atop` opaque pixels.
 */
export function getModularArchSprite(
  frameName: string,
  shade: 'none' | 'right' | 'worn' | 'right_worn' = 'none'
): HTMLCanvasElement | null {
  const rec = loadedAtlases.get('architecture_modular');
  if (!rec) return null;
  const key = `mod:${frameName}:${shade}:${rec.tier}`;
  const hit = archMaterialCache.get(key);
  if (hit) return hit;

  const frame = rec.manifest.frames[frameName];
  if (!frame) return null;
  const sx = Math.round(frame.x * rec.scaleRatio);
  const sy = Math.round(frame.y * rec.scaleRatio);
  const sw = Math.max(1, Math.round(frame.w * rec.scaleRatio));
  const sh = Math.max(1, Math.round(frame.h * rec.scaleRatio));

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(rec.albedoCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  if (shade !== 'none') {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    if (shade === 'right') {
      ctx.fillStyle = 'rgba(54, 34, 20, 0.16)';
    } else if (shade === 'worn') {
      ctx.fillStyle = 'rgba(68, 52, 34, 0.16)';
    } else {
      ctx.fillStyle = 'rgba(52, 36, 22, 0.28)';
    }
    ctx.fillRect(0, 0, sw, sh);
    ctx.restore();
  }

  archMaterialCache.set(key, out);
  return out;
}

/**
 * Return a cached illustrated isometric golden-straw stall bedding diamond (`stall_bedding`),
 * subtly darkened in 5 buckets (0..4) as stall cleanliness drops.
 */
export function getModularStallBeddingCanvas(dirtBucket: number): HTMLCanvasElement | null {
  const rec = loadedAtlases.get('architecture_modular');
  if (!rec) return null;
  const b = Math.max(0, Math.min(4, Math.round(dirtBucket)));
  const key = `modbed:${b}:${rec.tier}`;
  const hit = archMaterialCache.get(key);
  if (hit) return hit;

  const base = getModularArchSprite('stall_bedding', 'none');
  if (!base) return null;
  if (b === 0) {
    archMaterialCache.set(key, base);
    return base;
  }

  const out = document.createElement('canvas');
  out.width = base.width;
  out.height = base.height;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(base, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = `rgba(92, 66, 30, ${(b * 0.085).toFixed(2)})`;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.restore();

  archMaterialCache.set(key, out);
  return out;
}

/**
 * Return a cached illustrated stall back wall (`stall_wall_back`), optionally tinting the
 * golden hay inside the left wrought-iron manger basket toward sage-green for Alfalfa hay.
 */
export function getModularStallBackCanvas(
  hayKind: 'grass' | 'mixed' | 'alfalfa',
  shade: 'none' | 'right'
): HTMLCanvasElement | null {
  const rec = loadedAtlases.get('architecture_modular');
  if (!rec) return null;
  const key = `modback:${hayKind}:${shade}:${rec.tier}`;
  const hit = archMaterialCache.get(key);
  if (hit) return hit;

  const base = getModularArchSprite('stall_wall_back', shade);
  if (!base) return null;
  if (hayKind === 'grass') {
    archMaterialCache.set(key, base);
    return base;
  }

  const out = document.createElement('canvas');
  out.width = base.width;
  out.height = base.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(base, 0, 0);

  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const xMax = Math.floor(out.width * 0.44);
  const yMin = Math.floor(out.height * 0.18);
  const yMax = Math.floor(out.height * 0.72);
  const mix = hayKind === 'alfalfa' ? 0.56 : 0.28;
  for (let y = yMin; y < yMax; y++) {
    for (let x = 2; x < xMax; x++) {
      const i = (y * out.width + x) * 4;
      if (d[i + 3] < 40) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      // Golden hay strands inside manger (bright warm yellow, distinct from reddish-brown oak planks & dark iron bars)
      if (r > 155 && g > 130 && r - b > 38 && g - b > 18) {
        const luma = r * 0.299 + g * 0.587 + b * 0.114;
        const tr = luma * 0.74;
        const tg = Math.min(255, luma * 0.98);
        const tb = luma * 0.52;
        d[i] = Math.round(r * (1 - mix) + tr * mix);
        d[i + 1] = Math.round(g * (1 - mix) + tg * mix);
        d[i + 2] = Math.round(b * (1 - mix) + tb * mix);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  archMaterialCache.set(key, out);
  return out;
}

/**
 * Return a cached seamless hand-painted watercolor architectural material tile canvas
 * (`mat_roof_shingles`, `mat_barn_siding`, `mat_stone_masonry`, `mat_timber_planks`)
 * ready for `ctx.createPattern(canvas, 'repeat')`.
 */
export function getArchitecturalMaterialCanvas(
  matName: ArchitecturalMaterialName
): HTMLCanvasElement | null {
  const rec = loadedAtlases.get('arch_materials');
  if (!rec) return null;
  const key = `${matName}:${rec.tier}`;
  const hit = archMaterialCache.get(key);
  if (hit) return hit;

  const frame = rec.manifest.frames[matName];
  if (!frame) return null;
  const sx = Math.round(frame.x * rec.scaleRatio);
  const sy = Math.round(frame.y * rec.scaleRatio);
  const sw = Math.max(1, Math.round(frame.w * rec.scaleRatio));
  const sh = Math.max(1, Math.round(frame.h * rec.scaleRatio));

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(rec.albedoCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  archMaterialCache.set(key, out);
  return out;
}

function putTintCache(key: string, entry: TintedSpriteEntry): void {
  const maxEntries = getMaxTintCache();
  while (tintedSpriteCache.size >= maxEntries) {
    const firstKey = tintedSpriteCache.keys().next().value;
    if (firstKey === undefined) break;
    tintedSpriteCache.delete(firstKey);
  }
  tintedSpriteCache.set(key, entry);
}

/**
 * Return a cached Biome + Snow tinted illustrated sprite (using the atlas's channel-packed mask
 * so sepia #403226 outlines remain razor crisp across all 10 biomes & Winter snow).
 */
export function getBiomeIllustratedSprite(
  atlasName: IllustratedAtlasName,
  frameName: string,
  biome: BiomeId,
  isSnowy: boolean
): TintedSpriteEntry | null {
  const rec = loadedAtlases.get(atlasName);
  if (!rec) return null;
  const frame = rec.manifest.frames[frameName];
  if (!frame) return null;

  const cacheKey = `b:${atlasName}:${frameName}:${biome}:${isSnowy ? 1 : 0}:${rec.tier}`;
  const hit = tintedSpriteCache.get(cacheKey);
  if (hit) return hit;

  const sx = Math.round(frame.x * rec.scaleRatio);
  const sy = Math.round(frame.y * rec.scaleRatio);
  const sw = Math.max(1, Math.round(frame.w * rec.scaleRatio));
  const sh = Math.max(1, Math.round(frame.h * rec.scaleRatio));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw;
  outCanvas.height = sh;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return null;

  const profile = BIOME_TINT_PROFILES[biome] ?? BIOME_TINT_PROFILES.meadow;
  const snowAmt = isSnowy ? 0.88 : profile.snowBoost;
  const isFoliageFrame = frame.kind === 'foliage';
  const isRockFrame = frame.kind === 'rock';
  const needsPixelPass =
    rec.maskPixels !== null &&
    (snowAmt > 0.02 ||
      (isFoliageFrame && (biome !== 'meadow' || profile.accentMix > 0.01)) ||
      (isRockFrame && biome !== 'meadow'));

  if (needsPixelPass && rec.maskPixels) {
    const imgData = outCtx.createImageData(sw, sh);
    const d = imgData.data;
    const srcA = rec.albedoPixels;
    const srcM = rec.maskPixels;
    const aw = rec.albedoWidth;
    const mw = rec.maskWidth;

    // Only apply strong blossom/autumn crown accents to broadleaf oaks (not evergreens/cacti/flowers)
    const accentStrength =
      frameName === 'tree_oak'
        ? profile.accentMix
        : frameName === 'tree_pine'
          ? profile.accentMix * 0.14
          : 0;

    for (let y = 0; y < sh; y++) {
      const aRow = ((sy + y) * aw + sx) * 4;
      const mRow = ((sy + y) * mw + sx) * 4;
      const dRow = y * sw * 4;
      for (let x = 0; x < sw; x++) {
        const i = dRow + x * 4;
        const ai = aRow + x * 4;
        const a = srcA[ai + 3];
        d[i + 3] = a;
        if (a < 10) continue;

        const mi = mRow + x * 4;
        let r = srcA[ai] / 255;
        let g = srcA[ai + 1] / 255;
        let b = srcA[ai + 2] / 255;

        const foliageZone = srcM[mi] / 255;
        const accentZone = srcM[mi + 1] / 255;
        const snowZone = srcM[mi + 2] / 255;
        const baseLuma = r * 0.299 + g * 0.587 + b * 0.114;
        const inkPreserve = Math.max(0, Math.min(1, (0.32 - baseLuma) / 0.20));
        const tintAllow = 1 - inkPreserve * 0.86;

        if (isFoliageFrame && foliageZone > 0.05) {
          const tr = r * profile.foliageRgb[0];
          const tg = g * profile.foliageRgb[1];
          const tb = b * profile.foliageRgb[2];
          const w = foliageZone * tintAllow;
          r = r + (tr - r) * w;
          g = g + (tg - g) * w;
          b = b + (tb - b) * w;

          if (accentStrength > 0.01 && accentZone > 0.05) {
            const luma = r * 0.299 + g * 0.587 + b * 0.114;
            const ar = profile.accentRgb[0] * (0.66 + luma * 0.60);
            const ag = profile.accentRgb[1] * (0.66 + luma * 0.60);
            const ab = profile.accentRgb[2] * (0.66 + luma * 0.60);
            const awgt = Math.min(1, accentZone * accentStrength * 1.15) * tintAllow;
            r = r + (ar - r) * awgt;
            g = g + (ag - g) * awgt;
            b = b + (ab - b) * awgt;
          }
        } else if (isRockFrame) {
          if (foliageZone > 0.1) {
            const w = foliageZone * tintAllow;
            r += (r * profile.foliageRgb[0] - r) * w;
            g += (g * profile.foliageRgb[1] - g) * w;
            b += (b * profile.foliageRgb[2] - b) * w;
          } else if (accentZone > 0.1) {
            const w = accentZone * 0.85 * tintAllow;
            r += (r * profile.rockRgb[0] - r) * w;
            g += (g * profile.rockRgb[1] - g) * w;
            b += (b * profile.rockRgb[2] - b) * w;
          }
        }

        if (snowAmt > 0.02 && snowZone > 0.05) {
          const swgt = Math.min(0.88, snowZone * snowAmt * 0.95) * (1 - inkPreserve * 0.72);
          r = r + (0.95 - r) * swgt;
          g = g + (0.97 - g) * swgt;
          b = b + (0.985 - b) * swgt;
        }

        d[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      }
    }
    outCtx.putImageData(imgData, 0, 0);
  } else {
    outCtx.drawImage(rec.albedoCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }

  const entry: TintedSpriteEntry = {
    canvas: outCanvas,
    logicalW: frame.logicalW,
    logicalH: frame.logicalH,
    anchorX: frame.anchorX,
    anchorY: frame.anchorY,
  };
  putTintCache(cacheKey, entry);
  return entry;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Fast deterministic 32-bit integer hash (10-15x faster than Math.sin in tight pixel loops). */
function hash2D(ix: number, iy: number): number {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Two-octave organic noise with a rotated second octave to prevent axis-aligned lines. */
function organicFbm2D(x: number, y: number): number {
  const n1 = valueNoise2D(x, y);
  const rx = x * 1.6 - y * 1.2;
  const ry = x * 1.2 + y * 1.6;
  const n2 = valueNoise2D(rx, ry);
  return n1 * 0.66 + n2 * 0.34;
}

/** Jittered 2D Voronoi cell query (uses squared distances & single sqrt/hash on winner). */
function jitteredCellSpot(x: number, y: number, seedInt: number): { dist: number; cellHash: number } {
  const gx = Math.floor(x);
  const gy = Math.floor(y);
  let bestDist2 = 9999;
  let bestCx = gx;
  let bestCy = gy;
  const s1 = seedInt * 13;
  const s2 = seedInt * 7;
  const s3 = seedInt * 19;
  for (let oy = -1; oy <= 1; oy++) {
    const cy = gy + oy;
    for (let ox = -1; ox <= 1; ox++) {
      const cx = gx + ox;
      const jx = 0.18 + hash2D(cx + s1, cy - s2) * 0.64;
      const jy = 0.18 + hash2D(cx - s2, cy + s3) * 0.64;
      const dx = cx + jx - x;
      const dy = cy + jy - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestCx = cx;
        bestCy = cy;
      }
    }
  }
  return {
    dist: Math.sqrt(bestDist2),
    cellHash: hash2D(bestCx * 3 + s2, bestCy * 5 - s1),
  };
}

function renderGeneticsHorseFrame(
  frameName: string,
  params: HorseShaderUniformParams,
  cacheKeyPrefix: string,
  fallbackId?: string
): TintedSpriteEntry | null {
  const rec = loadedAtlases.get('entities_horses');
  if (!rec) return null;
  const frame = rec.manifest.frames[frameName];
  if (!frame) return null;

  const cacheKey = `${cacheKeyPrefix}:${rec.tier}`;
  const hit = tintedSpriteCache.get(cacheKey);
  if (hit) {
    // Refresh LRU recency so active 8-frame herd cycles stay hot in cache
    tintedSpriteCache.delete(cacheKey);
    tintedSpriteCache.set(cacheKey, hit);
    if (fallbackId) lastHorseSpriteById.set(fallbackId, hit);
    return hit;
  }

  // Spread cold horse-coat bakes smoothly across frames so startup never stutters on busy estates
  if (fallbackId && coldHorseBakesThisFrame >= MAX_COLD_HORSE_BAKES_PER_FRAME) {
    const prev = lastHorseSpriteById.get(fallbackId);
    if (prev) return prev;
  }
  coldHorseBakesThisFrame++;

  const sx = Math.round(frame.x * rec.scaleRatio);
  const sy = Math.round(frame.y * rec.scaleRatio);
  const sw = Math.max(1, Math.round(frame.w * rec.scaleRatio));
  const sh = Math.max(1, Math.round(frame.h * rec.scaleRatio));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw;
  outCanvas.height = sh;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return null;

  if (rec.maskPixels) {
    const imgData = outCtx.createImageData(sw, sh);
    const d = imgData.data;
    const srcA = rec.albedoPixels;
    const srcM = rec.maskPixels;
    const aw = rec.albedoWidth;
    const mw = rec.maskWidth;
    const [cr, cg, cb] = params.coatRgb;
    const [mr, mg, mb] = params.maneRgb;
    const [wr, wg, wb] = params.markingRgb;
    const seed = params.seed;
    const seedInt = Math.round(seed * 997);

    // For Dun dorsal stripe (mode 5), trace the horse's actual curved topline contour per column
    // so the stripe hugs the croup & back naturally with zero horizontal/vertical box edges.
    let smoothTopY: Float32Array | null = null;
    if (params.patternMode === 5) {
      const rawTopY = new Float32Array(sw);
      rawTopY.fill(-1);
      for (let x = 0; x < sw; x++) {
        for (let y = 0; y < sh; y++) {
          const ai = ((sy + y) * aw + (sx + x)) * 4;
          const mi = ((sy + y) * mw + (sx + x)) * 4;
          if (srcA[ai + 3] > 24 && srcM[mi] > 75) {
            rawTopY[x] = y;
            break;
          }
        }
      }
      smoothTopY = new Float32Array(sw);
      for (let x = 0; x < sw; x++) {
        let sum = 0;
        let cnt = 0;
        for (let k = -3; k <= 3; k++) {
          const nx = x + k;
          if (nx >= 0 && nx < sw && rawTopY[nx] >= 0) {
            sum += rawTopY[nx];
            cnt++;
          }
        }
        smoothTopY[x] = cnt > 0 ? sum / cnt : -1;
      }
    }

    const invSw = 1 / Math.max(1, sw - 1);
    const invSh = 1 / Math.max(1, sh - 1);
    const litR = Math.min(1, cr * 1.18 * 0.86 + 0.14);
    const litG = Math.min(1, cg * 1.18 * 0.86 + 0.137);
    const litB = Math.min(1, cb * 1.18 * 0.86 + 0.13);
    const darkR = cr * 0.56;
    const darkG = cg * 0.52;
    const darkB = cb * 0.50;

    for (let y = 0; y < sh; y++) {
      const v = y * invSh;
      const aRow = ((sy + y) * aw + sx) * 4;
      const mRow = ((sy + y) * mw + sx) * 4;
      const dRow = y * sw * 4;
      for (let x = 0; x < sw; x++) {
        const ai = aRow + x * 4;
        const alpha = srcA[ai + 3];
        const i = dRow + x * 4;
        d[i + 3] = alpha;
        if (alpha < 12) continue;

        const mi = mRow + x * 4;
        const u = x * invSw;
        const br = srcA[ai] * 0.0039215686;
        const bg = srcA[ai + 1] * 0.0039215686;
        const bb = srcA[ai + 2] * 0.0039215686;
        const luma = br * 0.299 + bg * 0.587 + bb * 0.114;

        const coatZone = srcM[mi] * 0.0039215686;
        const maneZone = srcM[mi + 1] * 0.0039215686;
        const whiteZone = srcM[mi + 2] * 0.0039215686;
        const inkPreserve = Math.max(0, Math.min(1, (0.31 - luma) / 0.19));

        const shade = Math.max(0.46, Math.min(1.22, luma / 0.74));
        // 3-stop sunlit/mid/shadow equine coat ramp
        let r = cr;
        let g = cg;
        let b = cb;
        if (shade >= 1.0) {
          const t = Math.min(1, (shade - 1.0) * 2.6);
          r = cr + (litR - cr) * t;
          g = cg + (litG - cg) * t;
          b = cb + (litB - cb) * t;
        } else {
          const t = Math.max(0, (shade - 0.46) / 0.54);
          r = darkR + (cr - darkR) * t;
          g = darkG + (cg - darkG) * t;
          b = darkB + (cb - darkB) * t;
        }

        // Coat genetics patterns locked to local sprite coordinates (100% organic, no box cuts)
        if (coatZone > 0.2) {
          if (params.patternMode === 1) {
            const rx = u * 15.5 - v * 4.2 + seed * 4.3;
            const ry = u * 4.2 + v * 14.5 - seed * 2.7;
            const cell = jitteredCellSpot(rx, ry, seedInt);
            const ring = smoothstep(0.18, 0.38, cell.dist) * (1 - smoothstep(0.42, 0.62, cell.dist));
            const torsoFocus = (1 - smoothstep(0.68, 0.86, u)) * (1 - smoothstep(0.64, 0.84, v));
            const cluster = (0.45 + 0.55 * organicFbm2D(u * 5.0 + seed * 2.1, v * 5.0 + seed * 1.3)) * torsoFocus;
            const k = 0.94 + (1 - ring * cluster) * 0.11;
            r *= k; g *= k; b *= k;
          } else if (params.patternMode === 2) {
            const wu = u * 3.2 + seed * 5.7;
            const wv = v * 2.9 - seed * 3.4;
            const warpX = (organicFbm2D(wu * 1.3 + 4.1, wv * 1.3 - 1.7) - 0.5) * 1.15;
            const warpY = (organicFbm2D(wu * 1.3 - 2.9, wv * 1.3 + 5.3) - 0.5) * 1.15;
            const n = organicFbm2D(wu + warpX, wv + warpY);
            const headKeep = 1 - smoothstep(0.72, 0.88, u) * (1 - smoothstep(0.18, 0.54, v)) * 0.55;
            const pw = smoothstep(0.50, 0.57, n * headKeep);
            if (pw > 0.005) {
              r = r + (wr * shade * 0.96 - r) * pw;
              g = g + (wg * shade * 0.96 - g) * pw;
              b = b + (wb * shade * 0.96 - b) * pw;
            }
          } else if (params.patternMode === 3 || params.patternMode === 4) {
            let blanketW = 1.0;
            if (params.patternMode === 3) {
              const dx = (u - 0.31) / 0.27;
              const dy = (v - 0.42) / 0.25;
              const edgeWarp = (organicFbm2D(u * 7.0 + seed * 4.1, v * 7.0 - seed * 2.9) - 0.5) * 0.44;
              blanketW = 1 - smoothstep(0.76, 1.04, Math.sqrt(dx * dx + dy * dy) + edgeWarp);
            }
            if (blanketW > 0.005) {
              const sx2 = u * 16.5 - v * 3.5 + seed * 5.1;
              const sy2 = u * 3.5 + v * 15.0 + seed * 3.7;
              const cell = jitteredCellSpot(sx2, sy2, seedInt + 37);
              const spotRad = 0.17 + cell.cellHash * 0.13;
              const hasSpot = cell.cellHash > 0.22;
              const spotW = hasSpot ? 1 - smoothstep(spotRad * 0.65, spotRad, cell.dist) : 0;
              const targetR = wr * shade * 0.96 + (darkR - wr * shade * 0.96) * spotW;
              const targetG = wg * shade * 0.96 + (darkG - wg * shade * 0.96) * spotW;
              const targetB = wb * shade * 0.96 + (darkB - wb * shade * 0.96) * spotW;
              const mixW = blanketW * 0.88;
              r = r + (targetR - r) * mixW;
              g = g + (targetG - g) * mixW;
              b = b + (targetB - b) * mixW;
            }
          } else if (params.patternMode === 5 && smoothTopY) {
            const topY = smoothTopY[x];
            if (topY >= 0) {
              const dy = y - topY;
              const wobble = (organicFbm2D(u * 14 + seed * 3.1, 1.7) - 0.5) * 1.6;
              const stripeDepth = Math.max(2.6, sh * 0.048) + wobble;
              if (dy >= -0.5 && dy < stripeDepth) {
                const depthFade = 1 - smoothstep(stripeDepth * 0.32, stripeDepth, dy);
                const backFade = smoothstep(0.15, 0.26, u) * (1 - smoothstep(0.50, 0.62, u));
                const stripeW = depthFade * backFade * 0.48;
                if (stripeW > 0.005) {
                  const dmShade = Math.max(0.55, Math.min(1.12, shade * 0.92));
                  r = r + (mr * dmShade - r) * stripeW;
                  g = g + (mg * dmShade - g) * stripeW;
                  b = b + (mb * dmShade - b) * stripeW;
                }
              }
            }
          }
        }

        let fr = br;
        let fg = bg;
        let fb = bb;
        const coatW = coatZone * (1 - inkPreserve * 0.88);
        if (coatW > 0.01) {
          fr = fr + (r - fr) * coatW;
          fg = fg + (g - fg) * coatW;
          fb = fb + (b - fb) * coatW;
        }
        const maneW = maneZone * (1 - inkPreserve * 0.82);
        if (maneW > 0.01) {
          const mShade = Math.max(0.55, Math.min(1.22, 0.64 + luma * 0.85));
          fr = fr + (mr * mShade - fr) * maneW;
          fg = fg + (mg * mShade - fg) * maneW;
          fb = fb + (mb * mShade - fb) * maneW;
        }
        if (params.hasSocks && v > 0.74 && coatZone > 0.2) {
          const sockLine = 0.77 + (organicFbm2D(u * 11 + seed * 3.3, 2.5) - 0.5) * 0.045;
          const sockW = smoothstep(sockLine, sockLine + 0.045, v) * 0.85 * (1 - inkPreserve * 0.85);
          if (sockW > 0.005) {
            fr = fr + (wr * Math.min(1.04, shade) - fr) * sockW;
            fg = fg + (wg * Math.min(1.04, shade) - fg) * sockW;
            fb = fb + (wb * Math.min(1.04, shade) - fb) * sockW;
          }
        }
        if (params.hasBlaze && whiteZone > 0.2) {
          const bw = whiteZone * 0.9 * (1 - inkPreserve * 0.85);
          fr = fr + (wr - fr) * bw;
          fg = fg + (wg - fg) * bw;
          fb = fb + (wb - fb) * bw;
        }

        d[i] = Math.max(0, Math.min(255, Math.round(fr * 255)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round(fg * 255)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round(fb * 255)));
      }
    }
    outCtx.putImageData(imgData, 0, 0);
  } else {
    outCtx.drawImage(rec.albedoCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }

  const entry: TintedSpriteEntry = {
    canvas: outCanvas,
    logicalW: frame.logicalW,
    logicalH: frame.logicalH,
    anchorX: frame.anchorX,
    anchorY: frame.anchorY,
  };
  putTintCache(cacheKey, entry);
  if (fallbackId) lastHorseSpriteById.set(fallbackId, entry);
  return entry;
}

/**
 * Return a cached coat-genetics tinted illustrated horse frame from `entities_horses`.
 * Applies base coat shading, mane/tail color, dapples, pinto patches, Appaloosa Blanket/Leopard
 * spots, dun dorsal stripe, socks & blaze while preserving crisp sepia anatomy ink.
 */
export function getGeneticsIllustratedHorseSprite(
  frameName: string,
  horse: Horse
): TintedSpriteEntry | null {
  const params = computeHorseShaderParams(horse);
  const key = `h:${frameName}:${horse.appearance.bodyHex}:${horse.appearance.maneHex}:${params.patternMode}:${params.hasSocks ? 1 : 0}:${params.hasBlaze ? 1 : 0}:${Math.round(params.seed * 100)}`;
  return renderGeneticsHorseFrame(frameName, params, key, horse.id);
}

/**
 * Return a cached coat-tinted illustrated horse frame for mounted `TestRider` horses
 * (Dressage, Show Jumping, Trails, Cross-Country, and Derby Racing).
 */
export function getGeneticsIllustratedTestRiderHorseSprite(
  frameName: string,
  coatHex: string,
  maneHex: string,
  isGrayDapple: boolean,
  seed: number
): TintedSpriteEntry | null {
  const params: HorseShaderUniformParams = {
    coatRgb: hexToRgbVec3(coatHex),
    maneRgb: hexToRgbVec3(maneHex),
    markingRgb: [0.96, 0.94, 0.89],
    patternMode: isGrayDapple ? 1 : 0,
    hasSocks: true,
    hasBlaze: true,
    seed,
  };
  const key = `tr:${frameName}:${coatHex}:${maneHex}:${isGrayDapple ? 1 : 0}:${Math.round(seed * 100)}`;
  return renderGeneticsHorseFrame(frameName, params, key);
}

export interface IllustratedPersonOptions {
  facingAway?: boolean;
  clothingHex?: string;
  hairHex?: string;
}

/**
 * Return an illustrated character/vehicle sprite from `entities_people`.
 * Supports optional watercolor jacket/vest re-tinting and synthesized back-3/4 views
 * (hair-covered head + closed coat/vest back) so staff & visitors keep the exact same
 * Storybook Botanical Ligne Claire style from all 4 isometric directions!
 */
export function getIllustratedPersonSprite(
  frameName: string,
  opts?: IllustratedPersonOptions
): TintedSpriteEntry | null {
  const rec = loadedAtlases.get('entities_people');
  if (!rec) return null;
  const frame = rec.manifest.frames[frameName];
  if (!frame) return null;

  const clothingHex = opts?.clothingHex ?? '';
  const cacheKey = `p:${frameName}:${clothingHex}:${rec.tier}`;
  const hit = tintedSpriteCache.get(cacheKey);
  if (hit) return hit;

  const sx = Math.round(frame.x * rec.scaleRatio);
  const sy = Math.round(frame.y * rec.scaleRatio);
  const sw = Math.max(1, Math.round(frame.w * rec.scaleRatio));
  const sh = Math.max(1, Math.round(frame.h * rec.scaleRatio));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw;
  outCanvas.height = sh;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return null;

  // 1. Optional gentle watercolor clothing tint (preserves sepia #403226 ink, skin, hair, pants, boots, saddles)
  const isGuestFrame = frameName === 'guest_visitor' || frameName === 'guest_visitor_back';
  const isGroomFrame = frameName === 'staff_groom' || frameName === 'staff_groom_back';
  const isRiderTintFrame =
    frameName === 'rider_english_front' ||
    frameName === 'rider_english_back' ||
    frameName === 'rider_jockey_front' ||
    frameName === 'rider_jockey_back';

  if (clothingHex && (isGuestFrame || isGroomFrame || isRiderTintFrame)) {
    const [tr, tg, tb] = hexToRgbVec3(clothingHex);
    const imgData = outCtx.createImageData(sw, sh);
    const d = imgData.data;
    const srcA = rec.albedoPixels;
    const aw = rec.albedoWidth;
    for (let y = 0; y < sh; y++) {
      const aRow = ((sy + y) * aw + sx) * 4;
      const dRow = y * sw * 4;
      d.set(srcA.subarray(aRow, aRow + sw * 4), dRow);
      const v = y / Math.max(1, sh - 1);
      if (isRiderTintFrame) {
        if (v < 0.08 || v > 0.62) continue;
      } else if (v < 0.20 || v > 0.57) {
        continue;
      }
      for (let x = 0; x < sw; x++) {
        const u = x / Math.max(1, sw - 1);
        if (isGroomFrame && u > 0.66) continue; // preserve pitchfork & hand
        const i = dRow + x * 4;
        if (d[i + 3] < 40) continue;
        const r = d[i] / 255;
        const g = d[i + 1] / 255;
        const b = d[i + 2] / 255;
        const luma = r * 0.299 + g * 0.587 + b * 0.114;
        if (luma < 0.24) continue; // preserve sepia ink contours

        let match = false;
        if (isGuestFrame) {
          // Warm russet-brown jacket (distinct from skin & blue jeans)
          match = r > b * 1.28 && r > g * 1.05 && luma < 0.72;
        } else if (isGroomFrame) {
          // Olive vest on staff_groom / staff_groom_back
          match = g > b * 1.12 && r > b * 1.04 && luma < 0.66 && u > 0.14 && u < 0.58;
        } else if (isRiderTintFrame) {
          // Muted crimson-red show coat / racing silks (high red vs green & blue; skips white breeches/pad, skin, dark leather saddle)
          const isCrimsonFabric = r > g * 1.26 && r > b * 1.26 && r > 0.42 && luma < 0.76;
          // Exclude head/face on English riders (keep jockey silk helmet tintable!)
          const allowHead =
            frameName === 'rider_jockey_front' || frameName === 'rider_jockey_back' || v > 0.22;
          match = isCrimsonFabric && allowHead;
        }

        if (match) {
          const shade = Math.max(0.55, Math.min(1.24, luma / 0.46));
          const nr = Math.min(1, tr * shade);
          const ng = Math.min(1, tg * shade);
          const nb = Math.min(1, tb * shade);
          d[i] = Math.round((r * 0.16 + nr * 0.84) * 255);
          d[i + 1] = Math.round((g * 0.16 + ng * 0.84) * 255);
          d[i + 2] = Math.round((b * 0.16 + nb * 0.84) * 255);
        }
      }
    }
    outCtx.putImageData(imgData, 0, 0);
  } else {
    outCtx.drawImage(rec.albedoCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }

  const entry: TintedSpriteEntry = {
    canvas: outCanvas,
    logicalW: frame.logicalW,
    logicalH: frame.logicalH,
    anchorX: frame.anchorX,
    anchorY: frame.anchorY,
  };
  putTintCache(cacheKey, entry);
  return entry;
}

function applyWatercolorGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x0 = 0,
  y0 = 0,
  rw = w,
  rh = h,
  strength = 0.08
): void {
  const sx = Math.max(0, Math.floor(x0));
  const sy = Math.max(0, Math.floor(y0));
  const ew = Math.min(w - sx, Math.ceil(rw));
  const eh = Math.min(h - sy, Math.ceil(rh));
  if (ew <= 0 || eh <= 0) return;
  const img = ctx.getImageData(sx, sy, ew, eh);
  const d = img.data;
  for (let y = 0; y < eh; y++) {
    for (let x = 0; x < ew; x++) {
      const i = (y * ew + x) * 4;
      if (d[i + 3] < 20) continue;
      // Deterministic warm paper-grain + watercolor pigment mottling
      const n1 = Math.sin((x + sx) * 0.65 + (y + sy) * 0.42) * Math.cos((x + sx) * 0.37 - (y + sy) * 0.71);
      const n2 = Math.sin((x + sx) * 1.9 + (y + sy) * 1.3) * 0.4;
      const g = 1 + (n1 * 0.7 + n2 * 0.3) * strength;
      d[i] = Math.max(0, Math.min(255, Math.round(d[i] * g)));
      d[i + 1] = Math.max(0, Math.min(255, Math.round(d[i + 1] * g)));
      d[i + 2] = Math.max(0, Math.min(255, Math.round(d[i + 2] * (g * 0.99))));
    }
  }
  ctx.putImageData(img, sx, sy);
}

/**
 * Return a cached seated Groundskeeper sprite combining the real illustrated `staff_groom`
 * watercolor head & olive-vest torso with properly proportioned bent seated thighs, knees,
 * lower legs/boots on the footrest, and a forward steering arm gripping the wheel.
 */
export function getIllustratedSeatedDriverSprite(facingAway: boolean): TintedSpriteEntry | null {
  const base = getIllustratedPersonSprite('staff_groom', {
    facingAway,
    clothingHex: '#587849',
  });
  if (!base) return null;

  const rec = loadedAtlases.get('entities_people');
  const tier = rec?.tier ?? '2x';
  const cacheKey = `drv2:${facingAway ? 'b' : 'f'}:${tier}`;
  const hit = tintedSpriteCache.get(cacheKey);
  if (hit) return hit;

  const sw = base.canvas.width;
  const sh = base.canvas.height;
  const s = sh / 100;
  const ink = '#403226';

  const outW = Math.max(10, Math.round(54 * s));
  const outH = Math.max(10, Math.round(74 * s));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return null;

  const hipX = 20 * s;
  const hipY = 46 * s;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Properly proportioned seated legs: bent upper thighs extending forward to knees, then calves/boots down to footrest!
  if (!facingAway) {
    // Far seated leg (slightly ahead/higher for 3/4 depth)
    const farLegGrad = ctx.createLinearGradient(hipX, hipY - 3 * s, hipX + 16 * s, hipY + 14 * s);
    farLegGrad.addColorStop(0, '#444b43');
    farLegGrad.addColorStop(1, '#313731');
    ctx.fillStyle = farLegGrad;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.8, 1.25 * s);
    ctx.beginPath();
    ctx.moveTo(hipX + 1 * s, hipY - 4 * s);
    ctx.quadraticCurveTo(hipX + 11 * s, hipY - 4.5 * s, hipX + 16.5 * s, hipY - 0.5 * s); // far knee
    ctx.lineTo(hipX + 18.5 * s, hipY + 12.5 * s); // far shin
    ctx.lineTo(hipX + 13.0 * s, hipY + 12.5 * s);
    ctx.lineTo(hipX + 11.5 * s, hipY + 3.0 * s);
    ctx.lineTo(hipX + 0.5 * s, hipY + 1.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Far brown work boot on footrest
    ctx.fillStyle = '#6c492d';
    ctx.beginPath();
    ctx.moveTo(hipX + 13.0 * s, hipY + 10.5 * s);
    ctx.lineTo(hipX + 18.5 * s, hipY + 10.5 * s);
    ctx.lineTo(hipX + 21.5 * s, hipY + 14.5 * s);
    ctx.quadraticCurveTo(hipX + 17.5 * s, hipY + 17.0 * s, hipX + 12.5 * s, hipY + 15.0 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Near seated leg: clear horizontal upper thigh -> bent knee -> lower leg
    const nearLegGrad = ctx.createLinearGradient(hipX - 2 * s, hipY - 4 * s, hipX + 14 * s, hipY + 15 * s);
    nearLegGrad.addColorStop(0, '#5a6358');
    nearLegGrad.addColorStop(0.55, '#474f46');
    nearLegGrad.addColorStop(1, '#363c35');
    ctx.fillStyle = nearLegGrad;
    ctx.beginPath();
    ctx.moveTo(hipX - 4.5 * s, hipY - 3.5 * s);
    ctx.quadraticCurveTo(hipX + 6.5 * s, hipY - 4.0 * s, hipX + 13.5 * s, hipY + 1.0 * s); // distinct bent knee!
    ctx.lineTo(hipX + 14.5 * s, hipY + 15.0 * s); // calf down to boot
    ctx.lineTo(hipX + 8.5 * s, hipY + 15.0 * s);
    ctx.lineTo(hipX + 7.5 * s, hipY + 5.5 * s); // inner knee bend
    ctx.quadraticCurveTo(hipX + 1.5 * s, hipY + 4.8 * s, hipX - 4.5 * s, hipY + 3.2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Near brown leather work boot resting firmly on footrest
    const bootGrad = ctx.createLinearGradient(hipX + 8 * s, hipY + 11 * s, hipX + 18 * s, hipY + 20 * s);
    bootGrad.addColorStop(0, '#855b38');
    bootGrad.addColorStop(1, '#5c3c22');
    ctx.fillStyle = bootGrad;
    ctx.beginPath();
    ctx.moveTo(hipX + 8.4 * s, hipY + 11.5 * s);
    ctx.lineTo(hipX + 14.4 * s, hipY + 11.5 * s);
    ctx.lineTo(hipX + 15.0 * s, hipY + 16.0 * s);
    ctx.lineTo(hipX + 18.5 * s, hipY + 17.5 * s);
    ctx.quadraticCurveTo(hipX + 14.5 * s, hipY + 20.5 * s, hipX + 8.0 * s, hipY + 18.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    applyWatercolorGrain(ctx, outW, outH, hipX - 6 * s, hipY - 6 * s, 30 * s, 28 * s, 0.12);
  }

  // 2. Real illustrated `staff_groom` head & olive-vest torso (trimmed cleanly at waist & arms so proportions match the seat!)
  const cropX = Math.round(5 * s);
  const cropW = Math.min(sw - cropX, Math.round(26 * s));
  const cropH = Math.min(sh, Math.round(49 * s));
  const torsoDrawW = 20.5 * s;
  const torsoDrawH = 40.5 * s;
  ctx.drawImage(
    base.canvas,
    cropX,
    0,
    cropW,
    cropH,
    hipX - torsoDrawW * 0.48,
    hipY - torsoDrawH + 2.0 * s,
    torsoDrawW,
    torsoDrawH
  );

  // Subtle belt line at waist so torso meets seated trousers cleanly (zero blurry alpha gap)
  ctx.strokeStyle = '#583b24';
  ctx.lineWidth = Math.max(0.8, 1.3 * s);
  ctx.beginPath();
  ctx.moveTo(hipX - 6.0 * s, hipY - 0.5 * s);
  ctx.quadraticCurveTo(hipX + 0.5 * s, hipY + 1.0 * s, hipX + 6.5 * s, hipY - 0.5 * s);
  ctx.stroke();

  // 3. Bent khaki sleeve & hand reaching naturally from shoulder to steering wheel
  if (!facingAway) {
    const shX = hipX + 1.5 * s;
    const shY = hipY - 20.5 * s;
    const elbX = hipX + 7.0 * s;
    const elbY = hipY - 12.5 * s;
    const handX = hipX + 15.0 * s;
    const handY = hipY - 16.5 * s;

    ctx.strokeStyle = '#cab791';
    ctx.lineWidth = Math.max(2.2, 4.6 * s);
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.quadraticCurveTo(elbX, elbY, handX, handY);
    ctx.stroke();

    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, 1.15 * s);
    ctx.beginPath();
    ctx.moveTo(shX + 1.2 * s, shY - 1.6 * s);
    ctx.quadraticCurveTo(elbX + 0.4 * s, elbY - 2.0 * s, handX - 0.5 * s, handY - 1.8 * s);
    ctx.moveTo(shX - 1.2 * s, shY + 1.8 * s);
    ctx.quadraticCurveTo(elbX - 0.3 * s, elbY + 2.2 * s, handX + 0.5 * s, handY + 1.8 * s);
    ctx.stroke();

    // Warm illustrated hand gripping steering wheel
    ctx.fillStyle = '#e5be9a';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, 1.1 * s);
    ctx.beginPath();
    ctx.arc(handX + 0.5 * s, handY, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    applyWatercolorGrain(ctx, outW, outH, shX - 3 * s, shY - 4 * s, 22 * s, 16 * s, 0.10);
  }
  ctx.restore();

  const entry: TintedSpriteEntry = {
    canvas: outCanvas,
    logicalW: 24,
    logicalH: 33,
    anchorX: 0.38,
    anchorY: 0.62,
  };
  putTintCache(cacheKey, entry);
  return entry;
}

/**
 * Return a cached seated storybook grandstand spectator (`spectator_seated_front_0/1` or
 * `spectator_seated_back_0/1`) tinted with a muted pastoral wool jacket color matching
 * walking estate guests.
 */
export function getIllustratedSeatedSpectatorSprite(
  variant: 0 | 1,
  facingAway: boolean,
  jacketHex?: string
): TintedSpriteEntry | null {
  const frameName = facingAway
    ? variant === 0
      ? 'spectator_seated_back_0'
      : 'spectator_seated_back_1'
    : variant === 0
      ? 'spectator_seated_front_0'
      : 'spectator_seated_front_1';
  if (!hasIllustratedFrame('entities_people', frameName)) return null;
  return getIllustratedPersonSprite(frameName, {
    clothingHex: jacketHex || undefined,
  });
}

/**
 * Return a cached mounted equestrian sprite combining the real illustrated `guest_visitor`
 * watercolor head & discipline-tinted torso (trimmed to natural 3/4 riding profile proportions)
 * with a properly articulated single near-side riding leg (bent upper thigh, distinct knee,
 * calf & tall boot in stirrup), forward bent rein arm, helmet/cowboy hat & oiled leather saddle.
 */
export function getIllustratedMountedRiderSprite(
  discipline: 'dressage' | 'jumping' | 'racing' | 'trail',
  coatHex: string,
  facingAway: boolean
): TintedSpriteEntry | null {
  // Prefer genuine bespoke hand-illustrated rider+saddle overlay sprites from `entities_people`!
  const directFrame =
    discipline === 'trail'
      ? facingAway
        ? 'rider_western_back'
        : 'rider_western_front'
      : discipline === 'racing'
        ? facingAway
          ? 'rider_jockey_back'
          : 'rider_jockey_front'
        : facingAway
          ? 'rider_english_back'
          : 'rider_english_front';

  if (hasIllustratedFrame('entities_people', directFrame)) {
    const tintCoat = discipline === 'trail' ? undefined : coatHex;
    return getIllustratedPersonSprite(directFrame, { clothingHex: tintCoat });
  }

  const base = getIllustratedPersonSprite('guest_visitor', {
    facingAway,
    clothingHex: coatHex,
  });
  if (!base) return null;

  const rec = loadedAtlases.get('entities_people');
  const tier = rec?.tier ?? '2x';
  const cacheKey = `mr2:${discipline}:${coatHex}:${facingAway ? 'b' : 'f'}:${tier}`;
  const hit = tintedSpriteCache.get(cacheKey);
  if (hit) return hit;

  const sw = base.canvas.width;
  const sh = base.canvas.height;
  const s = sh / 100;
  const isTrail = discipline === 'trail';
  const isRacing = discipline === 'racing';
  const isDressage = discipline === 'dressage';

  const outW = Math.max(12, Math.round(58 * s));
  const outH = Math.max(12, Math.round(86 * s));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return null;

  const ink = '#403226';
  const cx = 25 * s;
  const seatY = 48 * s;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Quilted saddle pad & oiled leather saddle (watercolor-grained to match the illustrated horse!)
  ctx.fillStyle = isTrail ? '#b85b42' : '#efe7d6';
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.85, 1.3 * s);
  ctx.beginPath();
  ctx.moveTo(cx - 13 * s, seatY - 2 * s);
  ctx.quadraticCurveTo(cx, seatY + 2 * s, cx + 13.5 * s, seatY - 3 * s);
  ctx.lineTo(cx + 15.5 * s, seatY + 13 * s);
  ctx.quadraticCurveTo(cx, seatY + 17 * s, cx - 15 * s, seatY + 12 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isTrail) {
    ctx.strokeStyle = '#efe4ce';
    ctx.lineWidth = Math.max(0.9, 1.6 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 12.5 * s, seatY + 9 * s);
    ctx.quadraticCurveTo(cx, seatY + 12.5 * s, cx + 12.5 * s, seatY + 9.5 * s);
    ctx.stroke();
  } else if (isDressage) {
    ctx.strokeStyle = '#c4a45a';
    ctx.lineWidth = Math.max(0.8, 1.2 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 12.5 * s, seatY + 10 * s);
    ctx.quadraticCurveTo(cx, seatY + 13.5 * s, cx + 12.5 * s, seatY + 10.5 * s);
    ctx.stroke();
  }

  // Oiled walnut / tan leather saddle seat & flap
  const sadGrad = ctx.createLinearGradient(cx - 10 * s, seatY - 5 * s, cx + 10 * s, seatY + 12 * s);
  sadGrad.addColorStop(0, isTrail ? '#bc844c' : '#8d5b36');
  sadGrad.addColorStop(0.6, isTrail ? '#9c6838' : '#734727');
  sadGrad.addColorStop(1, isTrail ? '#744b24' : '#523019');
  ctx.fillStyle = sadGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.85, 1.35 * s);
  ctx.beginPath();
  ctx.moveTo(cx - 12 * s, seatY - 4.5 * s);
  ctx.quadraticCurveTo(cx - 0.5 * s, seatY + 1.5 * s, cx + 11 * s, seatY - 4 * s);
  ctx.quadraticCurveTo(cx + 13 * s, seatY + 4.5 * s, cx + 8.5 * s, seatY + 11.5 * s);
  ctx.quadraticCurveTo(cx - 1 * s, seatY + 13.5 * s, cx - 10 * s, seatY + 8.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isTrail) {
    ctx.fillStyle = '#7c4f28';
    ctx.beginPath();
    ctx.ellipse(cx + 9.5 * s, seatY - 5.5 * s, 2.8 * s, 2.0 * s, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 2. Single near-side articulated riding leg (real upper thigh -> bent knee -> calf -> tall boot in stirrup!)
  // (Far leg sits on the opposite side of the horse's barrel, never dangling beside the near leg!)
  const hipX = cx - 2.0 * s;
  const hipY = seatY - 1.5 * s;
  const kneeX = isRacing ? cx + 11.5 * s : discipline === 'jumping' ? cx + 10.5 * s : cx + 9.2 * s;
  const kneeY = isRacing ? seatY + 2.5 * s : discipline === 'jumping' ? seatY + 6.5 * s : seatY + 8.0 * s;
  const ankleX = isRacing ? cx + 2.5 * s : discipline === 'jumping' ? cx + 2.5 * s : cx + 3.8 * s;
  const ankleY = isRacing ? seatY + 15.0 * s : discipline === 'jumping' ? seatY + 22.0 * s : seatY + 25.0 * s;

  // Bent upper thigh (warm ivory breeches or faded Western denim)
  const thighGrad = ctx.createLinearGradient(hipX - 2 * s, hipY - 3 * s, kneeX + 2 * s, kneeY + 4 * s);
  if (isTrail) {
    thighGrad.addColorStop(0, '#6a849c');
    thighGrad.addColorStop(0.6, '#536c84');
    thighGrad.addColorStop(1, '#3f5468');
  } else {
    thighGrad.addColorStop(0, '#f4ede0');
    thighGrad.addColorStop(0.6, '#e6dcc8');
    thighGrad.addColorStop(1, '#cfc2aa');
  }
  ctx.fillStyle = thighGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.85, 1.3 * s);
  ctx.beginPath();
  ctx.moveTo(hipX - 3.5 * s, hipY - 3.0 * s);
  ctx.quadraticCurveTo(hipX + 5.5 * s, hipY - 2.5 * s, kneeX + 2.2 * s, kneeY - 1.5 * s);
  ctx.quadraticCurveTo(kneeX + 3.2 * s, kneeY + 2.5 * s, kneeX - 1.2 * s, kneeY + 4.0 * s);
  ctx.quadraticCurveTo(hipX + 1.5 * s, hipY + 5.5 * s, hipX - 4.5 * s, hipY + 3.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Lower leg & tall riding boot bending cleanly back & down from the knee to the stirrup
  const bootGrad = ctx.createLinearGradient(kneeX - 2 * s, kneeY, ankleX + 3 * s, ankleY + 3 * s);
  if (isTrail) {
    bootGrad.addColorStop(0, '#8b603b');
    bootGrad.addColorStop(0.5, '#6e492a');
    bootGrad.addColorStop(1, '#52341c');
  } else {
    bootGrad.addColorStop(0, '#4f4843');
    bootGrad.addColorStop(0.55, '#37322e');
    bootGrad.addColorStop(1, '#24201e');
  }

  if (isTrail) {
    // Western denim calf down over brown cowboy boot
    ctx.fillStyle = '#536c84';
    ctx.beginPath();
    ctx.moveTo(kneeX + 1.8 * s, kneeY + 0.5 * s);
    ctx.lineTo(ankleX + 2.8 * s, ankleY - 4.0 * s);
    ctx.lineTo(ankleX - 2.6 * s, ankleY - 4.0 * s);
    ctx.lineTo(kneeX - 3.2 * s, kneeY + 2.8 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brown cowboy boot foot
    ctx.fillStyle = bootGrad;
    ctx.beginPath();
    ctx.moveTo(ankleX - 2.4 * s, ankleY - 5.0 * s);
    ctx.lineTo(ankleX + 2.6 * s, ankleY - 5.0 * s);
    ctx.lineTo(ankleX + 3.5 * s, ankleY + 0.5 * s);
    ctx.lineTo(ankleX + 8.5 * s, ankleY + 1.8 * s);
    ctx.quadraticCurveTo(ankleX + 4.5 * s, ankleY + 4.6 * s, ankleX - 2.8 * s, ankleY + 3.2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Tall English / Racing riding boot from just below knee to stirrup
    ctx.fillStyle = bootGrad;
    ctx.beginPath();
    ctx.moveTo(kneeX + 1.5 * s, kneeY + 1.0 * s);
    ctx.lineTo(ankleX + 2.6 * s, ankleY - 0.5 * s);
    ctx.lineTo(ankleX + 8.2 * s, ankleY + 1.2 * s);
    ctx.quadraticCurveTo(ankleX + 4.2 * s, ankleY + 4.2 * s, ankleX - 2.6 * s, ankleY + 2.6 * s);
    ctx.lineTo(kneeX - 3.2 * s, kneeY + 3.2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Stirrup leather & silver stirrup iron beneath boot ball
  ctx.strokeStyle = 'rgba(84, 54, 34, 0.8)';
  ctx.lineWidth = Math.max(0.7, 1.15 * s);
  ctx.beginPath();
  ctx.moveTo(cx + 2.0 * s, seatY + 1.0 * s);
  ctx.lineTo(ankleX + 3.2 * s, ankleY + 1.5 * s);
  ctx.stroke();
  ctx.strokeStyle = '#b4b8bc';
  ctx.lineWidth = Math.max(0.8, 1.35 * s);
  ctx.beginPath();
  ctx.moveTo(ankleX + 1.5 * s, ankleY + 3.4 * s);
  ctx.lineTo(ankleX + 6.8 * s, ankleY + 3.4 * s);
  ctx.stroke();

  applyWatercolorGrain(ctx, outW, outH, cx - 16 * s, seatY - 8 * s, 38 * s, 38 * s, 0.11);

  // 3. Real illustrated `guest_visitor` head & slender 3/4-profile torso (trimmed cleanly—no wide dangling arms or blurry hem!)
  const cropX = Math.round(5.5 * s);
  const cropW = Math.min(sw - cropX, Math.round(23 * s));
  const cropH = Math.min(sh, Math.round(48 * s));
  const torsoW = 18.5 * s;
  const torsoH = 38.5 * s;

  const upper = document.createElement('canvas');
  upper.width = cropW;
  upper.height = cropH;
  const uctx = upper.getContext('2d');
  if (uctx) {
    uctx.drawImage(base.canvas, cropX, 0, cropW, cropH, 0, 0, cropW, cropH);

    // Subtle jockey sash across chest for racing
    if (isRacing) {
      uctx.save();
      uctx.globalCompositeOperation = 'source-atop';
      uctx.strokeStyle = 'rgba(244, 236, 218, 0.88)';
      uctx.lineWidth = Math.max(1.5, 3.0 * s);
      uctx.beginPath();
      uctx.moveTo(3 * s, 22 * s);
      uctx.lineTo(20 * s, 44 * s);
      uctx.stroke();
      uctx.restore();
    }

    const lean = isRacing ? 0.52 : discipline === 'jumping' ? 0.22 : 0.06;
    ctx.save();
    ctx.translate(hipX + 0.5 * s, hipY + 0.5 * s);
    ctx.rotate(lean);

    // Tailored coat tail behind seat for Dressage / English show coat
    if (!isRacing && !isTrail) {
      ctx.fillStyle = coatHex;
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.7, 1.15 * s);
      ctx.beginPath();
      ctx.moveTo(-4.5 * s, -4.0 * s);
      ctx.lineTo(-9.5 * s, 4.5 * s);
      ctx.lineTo(-2.0 * s, 3.0 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.drawImage(upper, -torsoW * 0.5, -torsoH + 2.0 * s, torsoW, torsoH);

    // Crisp jacket hem contour meeting the hip cleanly (zero blurry white fade)
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, 1.1 * s);
    ctx.beginPath();
    ctx.moveTo(-6.2 * s, 0.2 * s);
    ctx.quadraticCurveTo(0, 1.8 * s, 6.2 * s, 0.0 * s);
    ctx.stroke();

    // Forward bent riding arm (matching jacket color + gloved hand reaching toward the reins!)
    const shX = 1.5 * s;
    const shY = -20.5 * s;
    const elbX = 3.5 * s;
    const elbY = -10.5 * s;
    const handX = isRacing ? 12.5 * s : 11.0 * s;
    const handY = isRacing ? -13.0 * s : -10.0 * s;
    ctx.strokeStyle = coatHex;
    ctx.lineWidth = Math.max(2.0, 4.4 * s);
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.quadraticCurveTo(elbX, elbY, handX, handY);
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.7, 1.1 * s);
    ctx.beginPath();
    ctx.moveTo(shX + 1.2 * s, shY - 1.5 * s);
    ctx.quadraticCurveTo(elbX + 1.0 * s, elbY - 1.8 * s, handX, handY - 1.7 * s);
    ctx.moveTo(shX - 1.2 * s, shY + 1.6 * s);
    ctx.quadraticCurveTo(elbX - 0.8 * s, elbY + 2.0 * s, handX, handY + 1.7 * s);
    ctx.stroke();
    // Gloved hand
    ctx.fillStyle = isTrail ? '#e3bb97' : '#38322e';
    ctx.beginPath();
    ctx.arc(handX + 0.5 * s, handY, 2.0 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4. Watercolor-textured equestrian helmet or Western cowboy hat fitted cleanly on the illustrated hair crown
    const headCx = 0.8 * s;
    const headTopY = -torsoH + 5.8 * s;
    if (isTrail) {
      ctx.fillStyle = '#b48a5a';
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.8, 1.2 * s);
      ctx.beginPath();
      ctx.ellipse(headCx, headTopY + 1.2 * s, 10.5 * s, 3.0 * s, -0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const crownGrad = ctx.createLinearGradient(headCx - 5 * s, headTopY - 6 * s, headCx + 5 * s, headTopY + 1 * s);
      crownGrad.addColorStop(0, '#caa171');
      crownGrad.addColorStop(1, '#9a7144');
      ctx.fillStyle = crownGrad;
      ctx.beginPath();
      ctx.roundRect(headCx - 4.8 * s, headTopY - 5.2 * s, 9.6 * s, 6.4 * s, 2.6 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5c3c24';
      ctx.fillRect(headCx - 4.6 * s, headTopY - 0.5 * s, 9.2 * s, 1.5 * s);
    } else {
      const hCol = isRacing ? coatHex : '#3b393f';
      const [hr, hg, hb] = hexToRgbVec3(hCol);
      const hiCol = `rgb(${Math.min(255, Math.round(hr * 255 + 42))},${Math.min(255, Math.round(hg * 255 + 40))},${Math.min(255, Math.round(hb * 255 + 38))})`;
      const loCol = `rgb(${Math.max(0, Math.round(hr * 255 - 28))},${Math.max(0, Math.round(hg * 255 - 28))},${Math.max(0, Math.round(hb * 255 - 26))})`;
      const hGrad = ctx.createRadialGradient(headCx - 1.5 * s, headTopY - 2 * s, 0.8 * s, headCx, headTopY + 1 * s, 7.2 * s);
      hGrad.addColorStop(0, hiCol);
      hGrad.addColorStop(1, loCol);
      ctx.fillStyle = hGrad;
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.8, 1.2 * s);
      ctx.beginPath();
      ctx.arc(headCx, headTopY + 2.4 * s, 6.1 * s, Math.PI * 0.94, Math.PI * 2.06);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Slim visor peak
      ctx.fillStyle = loCol;
      ctx.beginPath();
      ctx.moveTo(headCx + 3.8 * s, headTopY + 1.5 * s);
      ctx.quadraticCurveTo(headCx + 7.8 * s, headTopY + 1.8 * s, headCx + 9.0 * s, headTopY + 3.2 * s);
      ctx.lineTo(headCx + 4.4 * s, headTopY + 2.9 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    applyWatercolorGrain(ctx, outW, outH, 0, 0, outW, Math.round(48 * s), 0.09);
  }
  ctx.restore();

  const entry: TintedSpriteEntry = {
    canvas: outCanvas,
    logicalW: 24,
    logicalH: 36,
    anchorX: 0.43,
    anchorY: 0.56,
  };
  putTintCache(cacheKey, entry);
  return entry;
}

/**
 * Check whether an illustrated frame exists in a loaded atlas manifest (e.g., dedicated
 * hand-illustrated `*_back` or `*_walk_0/1` frames once packed into `entities_people`).
 */
export function hasIllustratedFrame(
  atlasName: IllustratedAtlasName,
  frameName: string
): boolean {
  const rec = loadedAtlases.get(atlasName);
  return Boolean(rec && rec.manifest.frames[frameName]);
}

export type IllustratedCharacterBase =
  | 'staff_groom'
  | 'staff_vet'
  | 'staff_trainer'
  | 'staff_farrier'
  | 'guest_visitor'
  | 'guest_visitor_2';

/**
 * Return a cached 4-phase animated illustrated person sprite (`walkStep`: 0=idle/pass,
 * 1=left-forward stride, 2=pass, 3=right-forward stride).
 * Automatically uses bespoke hand-illustrated `*_back` frames when walking away from the camera,
 * and articulates the illustrated left & right legs cleanly from the hip joints!
 */
export function getIllustratedPersonWalkFrame(
  baseFrameName: IllustratedCharacterBase,
  walking: boolean,
  animPhase: number,
  opts?: IllustratedPersonOptions
): TintedSpriteEntry | null {
  const facingAway = Boolean(opts?.facingAway);
  const step4 = walking
    ? ((Math.floor(((animPhase % (Math.PI * 2)) + Math.PI * 2) / (Math.PI * 0.5)) % 4) + 4) % 4
    : 0;
  const strideIdx = step4 === 1 ? 0 : step4 === 3 ? 1 : -1;

  // Resolve the best hand-illustrated frame for current facing (front vs true back-3/4)
  let resolvedFrame: string = baseFrameName;
  if (facingAway) {
    if (strideIdx >= 0 && hasIllustratedFrame('entities_people', `${baseFrameName}_back_walk_${strideIdx}`)) {
      return getIllustratedPersonSprite(`${baseFrameName}_back_walk_${strideIdx}`, opts);
    }
    if (hasIllustratedFrame('entities_people', `${baseFrameName}_back`)) {
      resolvedFrame = `${baseFrameName}_back`;
    } else if (baseFrameName === 'guest_visitor_2' && hasIllustratedFrame('entities_people', 'guest_visitor_back')) {
      resolvedFrame = 'guest_visitor_back';
    } else if (
      (baseFrameName === 'staff_trainer' || baseFrameName === 'staff_farrier') &&
      hasIllustratedFrame('entities_people', 'staff_groom_back')
    ) {
      resolvedFrame = 'staff_groom_back';
    }
  } else if (strideIdx >= 0 && hasIllustratedFrame('entities_people', `${baseFrameName}_walk_${strideIdx}`)) {
    return getIllustratedPersonSprite(`${baseFrameName}_walk_${strideIdx}`, opts);
  }

  // Resolve base sprite (with optional jacket/vest variety tint)
  const base = getIllustratedPersonSprite(resolvedFrame, opts);
  if (!base) return null;
  if (!walking || step4 === 0 || step4 === 2) {
    return base;
  }

  const rec = loadedAtlases.get('entities_people');
  const tier = rec?.tier ?? '2x';
  const clothingHex = opts?.clothingHex ?? '';
  const cacheKey = `pw2:${resolvedFrame}:${step4}:${clothingHex}:${tier}`;
  const hit = tintedSpriteCache.get(cacheKey);
  if (hit) return hit;

  const sw = base.canvas.width;
  const sh = base.canvas.height;
  const s = sh / 100;
  const padX = Math.round(10 * s);
  const outW = sw + padX * 2;
  const outH = sh + Math.round(4 * s);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return base;

  const isBack = resolvedFrame.endsWith('_back');
  const isVet = resolvedFrame.startsWith('staff_vet');
  const isGroom = resolvedFrame.startsWith('staff_groom');
  const isFarrier = resolvedFrame === 'staff_farrier';

  const hipY = isVet ? Math.round(70 * s) : isFarrier ? Math.round(68 * s) : Math.round(60 * s);
  const legLeftStart = isVet ? Math.round(9 * s) : Math.round(4 * s);
  const legRightEnd = isGroom ? Math.round(sw * 0.66) : sw;
  const legMidX = Math.round((legLeftStart + legRightEnd) * 0.50);

  const swingAmp = isBack ? 0.18 : 0.25;
  const leftForward = step4 === 1;
  const leftAngle = leftForward ? -swingAmp : swingAmp * 0.92;
  const rightAngle = leftForward ? swingAmp * 0.92 : -swingAmp;
  const leftLift = leftForward ? -1.8 * s : -0.8 * s;
  const rightLift = leftForward ? -0.8 * s : -1.8 * s;

  const drawLeg = (
    srcX: number,
    srcW: number,
    pivotLocalX: number,
    angle: number,
    liftY: number
  ) => {
    if (srcW <= 1) return;
    const legH = sh - hipY;
    ctx.save();
    ctx.translate(padX + pivotLocalX, hipY + liftY);
    ctx.rotate(angle);
    ctx.drawImage(
      base.canvas,
      srcX,
      hipY,
      srcW,
      legH,
      srcX - pivotLocalX,
      -1 * s,
      srcW,
      legH
    );
    ctx.restore();
  };

  const leftPivot = (legLeftStart + legMidX) * 0.52;
  const rightPivot = (legMidX + legRightEnd) * 0.48;

  if (leftForward) {
    drawLeg(legMidX, legRightEnd - legMidX, rightPivot, rightAngle, rightLift);
    drawLeg(legLeftStart, legMidX - legLeftStart, leftPivot, leftAngle, leftLift);
  } else {
    drawLeg(legLeftStart, legMidX - legLeftStart, leftPivot, leftAngle, leftLift);
    drawLeg(legMidX, legRightEnd - legMidX, rightPivot, rightAngle, rightLift);
  }

  // Draw crisp illustrated upper body at EXACT integer pixel alignment with ZERO rotation
  // so faces, eyes, hair, and sepia ink contours never blur during walking strides!
  const bodyBobPx = -Math.max(1, Math.round(1.2 * s));
  const upperH = Math.min(sh, hipY + Math.round(2 * s));
  ctx.drawImage(
    base.canvas,
    0,
    0,
    sw,
    upperH,
    padX,
    Math.max(0, bodyBobPx),
    sw,
    upperH
  );
  // Keep full pitchfork shaft/prongs attached to groom's hand on right margin
  if (isGroom && sw > legRightEnd) {
    const pfW = sw - legRightEnd;
    ctx.drawImage(
      base.canvas,
      legRightEnd,
      hipY,
      pfW,
      sh - hipY,
      padX + legRightEnd,
      hipY + bodyBobPx,
      pfW,
      sh - hipY
    );
  }

  // Strictly uniform 1:1 pixel-to-logical scale so walking frames never stretch or squish!
  const pixScale = base.logicalH / Math.max(1, sh);
  const entry: TintedSpriteEntry = {
    canvas: outCanvas,
    logicalW: outW * pixScale,
    logicalH: outH * pixScale,
    anchorX: (padX + sw * base.anchorX) / outW,
    anchorY: (sh * base.anchorY) / outH,
  };
  putTintCache(cacheKey, entry);
  return entry;
}

/**
 * Extract a crisp cropped Data URL from a loaded illustrated atlas for `ToolThumbnail.tsx`.
 */
export function getAtlasThumbnailUrl(
  atlasName: IllustratedAtlasName,
  frameName: string
): string | null {
  const key = `${atlasName}:${frameName}`;
  const cached = thumbnailUrlCache.get(key);
  if (cached) return cached;

  const rec = loadedAtlases.get(atlasName);
  if (!rec) return null;
  const frame = rec.manifest.frames[frameName];
  if (!frame) return null;

  const sx = Math.round(frame.x * rec.scaleRatio);
  const sy = Math.round(frame.y * rec.scaleRatio);
  const sw = Math.max(1, Math.round(frame.w * rec.scaleRatio));
  const sh = Math.max(1, Math.round(frame.h * rec.scaleRatio));

  const thumbW = 96;
  const thumbH = 74;
  const c = document.createElement('canvas');
  c.width = thumbW;
  c.height = thumbH;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const pad = 6;
  const scale = Math.min((thumbW - pad * 2) / sw, (thumbH - pad * 2) / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(rec.albedoCanvas, sx, sy, sw, sh, (thumbW - dw) * 0.5, (thumbH - dh) * 0.5, dw, dh);

  const url = c.toDataURL('image/png');
  thumbnailUrlCache.set(key, url);
  return url;
}

/**
 * Render an illustrated isometric surface diamond thumbnail directly from `terrain_tiles_1x.webp`
 * (or `arch_materials` for `wood_bridge`) for the Build Toolbar surface buttons.
 */
export function getTerrainSurfaceThumbnailUrl(surface: SurfaceType): string | null {
  if (!terrainSwatchCanvas) return null;
  const key = `surf:${surface}`;
  const cached = thumbnailUrlCache.get(key);
  if (cached) return cached;

  // Tile grid indices in terrain_tiles_1x.webp (4 cols x 2 rows of 256x256 tiles)
  const slotMap: Partial<Record<SurfaceType, [number, number, string?]>> = {
    grass: [0, 0],
    path_cobble: [1, 0],
    bridle_trail: [2, 0],
    dirt: [2, 0, 'rgba(130, 92, 54, 0.28)'],
    track_dirt: [2, 0, 'rgba(168, 92, 54, 0.28)'],
    sand: [3, 0],
    fiber_sand: [3, 0, 'rgba(218, 224, 232, 0.34)'],
    barn_floor: [0, 1],
    path_gravel: [1, 1],
    track_turf: [2, 1],
  };

  const slot = slotMap[surface];
  if (!slot && surface !== 'water' && surface !== 'wood_bridge') return null;

  const w = 96;
  const h = 74;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const cx = w * 0.5;
  const cy = h * 0.48;
  const hw = 40;
  const hh = 21;
  const skirt = 7;

  // Isometric side earth/timber bevel under diamond
  const leftSkirt = surface === 'barn_floor' || surface === 'wood_bridge' ? '#8c653e' : '#96724c';
  const rightSkirt = surface === 'barn_floor' || surface === 'wood_bridge' ? '#6d4c2c' : '#735434';

  ctx.beginPath();
  ctx.moveTo(cx - hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx, cy + hh + skirt);
  ctx.lineTo(cx - hw, cy + skirt);
  ctx.closePath();
  ctx.fillStyle = leftSkirt;
  ctx.fill();
  ctx.strokeStyle = '#403226';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy + hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx + hw, cy + skirt);
  ctx.lineTo(cx, cy + hh + skirt);
  ctx.closePath();
  ctx.fillStyle = rightSkirt;
  ctx.fill();
  ctx.stroke();

  // Top isometric diamond filled with the real hand-painted watercolor terrain plate
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
  ctx.clip();

  if (surface === 'water') {
    const wg = ctx.createLinearGradient(cx - hw, cy - hh, cx + hw, cy + hh);
    wg.addColorStop(0, '#9bd7d4');
    wg.addColorStop(0.5, '#72c2c6');
    wg.addColorStop(1, '#58a8b2');
    ctx.fillStyle = wg;
    ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
    ctx.strokeStyle = 'rgba(240, 250, 248, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy - 3);
    ctx.quadraticCurveTo(cx - 4, cy - 7, cx + 10, cy - 2);
    ctx.moveTo(cx - 10, cy + 5);
    ctx.quadraticCurveTo(cx + 4, cy + 2, cx + 18, cy + 6);
    ctx.stroke();
  } else if (surface === 'wood_bridge') {
    const timber = getArchitecturalMaterialCanvas('mat_timber_planks');
    if (timber) {
      ctx.drawImage(timber, 0, 0, timber.width, timber.height, cx - hw, cy - hh, hw * 2, hh * 2);
    } else {
      ctx.fillStyle = '#c2955e';
      ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
    }
  } else if (slot) {
    const tileW = terrainSwatchCanvas.width / 4;
    const tileH = terrainSwatchCanvas.height / 2;
    ctx.drawImage(
      terrainSwatchCanvas,
      slot[0] * tileW,
      slot[1] * tileH,
      tileW,
      tileH,
      cx - hw,
      cy - hh,
      hw * 2,
      hh * 2
    );
    if (slot[2]) {
      ctx.fillStyle = slot[2];
      ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
    }
  }
  ctx.restore();

  // Crisp sepia top diamond contour
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
  ctx.strokeStyle = '#403226';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  const url = c.toDataURL('image/png');
  thumbnailUrlCache.set(key, url);
  return url;
}

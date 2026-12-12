import { STORYBOOK_INK_DETAIL, STORYBOOK_INK_SOFT, STORYBOOK_MATERIALS } from './storybookPalette';

export interface CachedSpriteEntry {
  canvas: HTMLCanvasElement;
  logicalW: number;
  logicalH: number;
  scale: number;
  lastUsed: number;
}

export interface StorybookCacheStats {
  spriteCount: number;
  spriteHits: number;
  spriteMisses: number;
  patternCount: number;
}

const MAX_SPRITE_CACHE = 320;
const SPRITE_SCALE = 2;

const spriteCache = new Map<string, CachedSpriteEntry>();
let spriteUseSeq = 0;
let spriteHits = 0;
let spriteMisses = 0;

/**
 * Create an offscreen 2D canvas safely (returns null in headless Node/Vitest without DOM).
 */
export function createOffscreenCanvas(
  w: number,
  h: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

/** Deterministic PRNG for procedural paper grain, pebbles, and roof shakes */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Retrieve or bake a 2× retina procedural sprite stamp.
 * In headless environments without DOM canvas, returns null so callers can fall back cleanly.
 */
export function getCachedSprite(
  key: string,
  logicalW: number,
  logicalH: number,
  drawFn: (ctx: CanvasRenderingContext2D) => void
): CachedSpriteEntry | null {
  const existing = spriteCache.get(key);
  if (existing) {
    existing.lastUsed = ++spriteUseSeq;
    spriteHits++;
    return existing;
  }

  spriteMisses++;
  const off = createOffscreenCanvas(
    Math.ceil(logicalW * SPRITE_SCALE),
    Math.ceil(logicalH * SPRITE_SCALE)
  );
  if (!off) return null;

  off.ctx.save();
  off.ctx.scale(SPRITE_SCALE, SPRITE_SCALE);
  drawFn(off.ctx);
  off.ctx.restore();

  // LRU eviction if cache exceeds budget
  if (spriteCache.size >= MAX_SPRITE_CACHE) {
    let oldestKey: string | null = null;
    let oldestSeq = Infinity;
    for (const [k, v] of spriteCache.entries()) {
      if (v.lastUsed < oldestSeq) {
        oldestSeq = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) spriteCache.delete(oldestKey);
  }

  const entry: CachedSpriteEntry = {
    canvas: off.canvas,
    logicalW,
    logicalH,
    scale: SPRITE_SCALE,
    lastUsed: ++spriteUseSeq,
  };
  spriteCache.set(key, entry);
  return entry;
}

export function clearStorybookSpriteCache(): void {
  spriteCache.clear();
  spriteHits = 0;
  spriteMisses = 0;
}

/* ---------------- Tileable Offscreen Surface Patterns ---------------- */

const patternCanvasCache = new Map<string, HTMLCanvasElement>();
const ctxPatternMap = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern | null>>();

function getOrCreatePattern(
  ctx: CanvasRenderingContext2D,
  key: string,
  sizeW: number,
  sizeH: number,
  painter: (pctx: CanvasRenderingContext2D, w: number, h: number) => void
): CanvasPattern | null {
  let perCtx = ctxPatternMap.get(ctx);
  if (!perCtx) {
    perCtx = new Map();
    ctxPatternMap.set(ctx, perCtx);
  }
  if (perCtx.has(key)) return perCtx.get(key) ?? null;

  let srcCanvas = patternCanvasCache.get(key);
  if (!srcCanvas) {
    const off = createOffscreenCanvas(sizeW, sizeH);
    if (!off) return null;
    painter(off.ctx, sizeW, sizeH);
    srcCanvas = off.canvas;
    patternCanvasCache.set(key, srcCanvas);
  }

  const pat = ctx.createPattern(srcCanvas, 'repeat');
  perCtx.set(key, pat);
  return pat;
}

/**
 * Seamless 256×256 warm watercolor cold-press paper grain overlay.
 * Blended softly over the rendered world in a single screen-space fillRect pass.
 */
export function getPaperGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  return getOrCreatePattern(ctx, 'paper_grain_256', 256, 256, (pctx, w, h) => {
    const rng = mulberry32(42071);
    pctx.clearRect(0, 0, w, h);

    // Subtle warm/cool cold-press watercolor tooth flecks
    for (let i = 0; i < 2400; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const r = 0.6 + rng() * 1.9;
      const warm = rng() > 0.45;
      pctx.fillStyle = warm
        ? `rgba(255, 246, 224, ${(0.06 + rng() * 0.08).toFixed(3)})`
        : `rgba(88, 68, 46, ${(0.04 + rng() * 0.07).toFixed(3)})`;
      pctx.beginPath();
      pctx.arc(x, y, r, 0, Math.PI * 2);
      pctx.fill();
    }

    // Very delicate horizontal/vertical linen paper fibers
    pctx.lineWidth = 0.7;
    for (let i = 0; i < 160; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const len = 6 + rng() * 16;
      const horiz = rng() > 0.5;
      pctx.strokeStyle =
        rng() > 0.5 ? 'rgba(255, 248, 232, 0.08)' : 'rgba(92, 74, 52, 0.055)';
      pctx.beginPath();
      pctx.moveTo(x, y);
      pctx.lineTo(horiz ? x + len : x + (rng() - 0.5) * 2, horiz ? y + (rng() - 0.5) * 2 : y + len);
      pctx.stroke();
    }
  });
}

/**
 * Seamless 128×128 interlocking hand-inked rounded riverstone cobblestone pattern.
 */
export function getCobblestonePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  return getOrCreatePattern(ctx, 'riverstone_cobble_128', 128, 128, (pctx, w, h) => {
    const rng = mulberry32(918273);
    pctx.fillStyle = STORYBOOK_MATERIALS.cobbleMortar;
    pctx.fillRect(0, 0, w, h);

    const stoneCols = [
      STORYBOOK_MATERIALS.cobbleLight,
      STORYBOOK_MATERIALS.cobbleMid,
      STORYBOOK_MATERIALS.cobbleWarm,
      STORYBOOK_MATERIALS.cobbleCool,
    ];

    const rows = 10;
    const cols = 8;
    const cellW = w / cols;
    const cellH = h / rows;

    const drawStone = (cx: number, cy: number, rx: number, ry: number, rot: number, col: string) => {
      pctx.save();
      pctx.translate(cx, cy);
      pctx.rotate(rot);
      pctx.fillStyle = col;
      pctx.strokeStyle = STORYBOOK_INK_SOFT;
      pctx.lineWidth = 0.85;
      pctx.beginPath();
      pctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      pctx.fill();
      pctx.stroke();

      // Sunlit upper-left pebble highlight
      pctx.fillStyle = 'rgba(255, 250, 238, 0.36)';
      pctx.beginPath();
      pctx.ellipse(-rx * 0.22, -ry * 0.24, rx * 0.45, ry * 0.36, -0.15, 0, Math.PI * 2);
      pctx.fill();
      pctx.restore();
    };

    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * (cellW * 0.5);
      for (let c = 0; c < cols; c++) {
        const jx = (rng() - 0.5) * 2.4;
        const jy = (rng() - 0.5) * 1.8;
        const cx = (c * cellW + stagger + cellW * 0.5 + jx + w) % w;
        const cy = (r * cellH + cellH * 0.5 + jy + h) % h;
        const rx = cellW * (0.38 + rng() * 0.14);
        const ry = cellH * (0.36 + rng() * 0.14);
        const rot = (rng() - 0.5) * 0.35;
        const col = stoneCols[Math.floor(rng() * stoneCols.length)];

        // Draw wrapped copies along edges for seamless tiling
        for (const ox of [-w, 0, w]) {
          for (const oy of [-h, 0, h]) {
            const px = cx + ox;
            const py = cy + oy;
            if (px + rx < -2 || px - rx > w + 2 || py + ry < -2 || py - ry > h + 2) continue;
            drawStone(px, py, rx, ry, rot, col);
          }
        }
      }
    }
  });
}

/**
 * Seamless 128×128 weathered hand-inked cedar wood shingle pattern for gable & gambrel barn roofs.
 */
export function getShinglePattern(
  ctx: CanvasRenderingContext2D,
  shaded: boolean
): CanvasPattern | null {
  const key = shaded ? 'cedar_shingles_shaded_128' : 'cedar_shingles_lit_128';
  return getOrCreatePattern(ctx, key, 128, 128, (pctx, w, h) => {
    const rng = mulberry32(shaded ? 55109 : 33201);
    const palette = shaded
      ? ['#7f6249', '#755941', '#88694f', '#6d523c']
      : ['#a68566', '#9b7b5c', '#b08f6f', '#927254'];

    pctx.fillStyle = palette[0];
    pctx.fillRect(0, 0, w, h);

    const rowH = 8;
    const rows = h / rowH;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      let x = (r % 2) * -6;
      while (x < w) {
        const sw = 9 + Math.floor(rng() * 5);
        const col = palette[Math.floor(rng() * palette.length)];
        pctx.fillStyle = col;
        pctx.fillRect(x, y, sw, rowH);

        // Subtle sunlit top lip & vertical wood grain tick
        pctx.fillStyle = shaded ? 'rgba(255, 240, 220, 0.06)' : 'rgba(255, 244, 224, 0.14)';
        pctx.fillRect(x + 0.5, y + 0.5, sw - 1, 1.4);

        // Fine vertical shake seam
        pctx.strokeStyle = STORYBOOK_INK_DETAIL;
        pctx.lineWidth = 0.75;
        pctx.beginPath();
        pctx.moveTo(x + 0.5, y);
        pctx.lineTo(x + 0.5, y + rowH);
        pctx.stroke();

        x += sw;
      }

      // Horizontal shingle course shadow lip
      pctx.strokeStyle = shaded ? 'rgba(42, 28, 18, 0.42)' : 'rgba(64, 50, 38, 0.36)';
      pctx.lineWidth = 0.9;
      pctx.beginPath();
      pctx.moveTo(0, y + rowH - 0.5);
      pctx.lineTo(w, y + rowH - 0.5);
      pctx.stroke();
    }
  });
}

/**
 * Seamless 128×128 warm sunlit arena sand stipple & soft dragged footing texture.
 */
export function getArenaSandPattern(
  ctx: CanvasRenderingContext2D,
  isFiber: boolean
): CanvasPattern | null {
  const key = isFiber ? 'arena_fiber_sand_128' : 'arena_sand_128';
  return getOrCreatePattern(ctx, key, 128, 128, (pctx, w, h) => {
    const rng = mulberry32(isFiber ? 77421 : 66319);
    pctx.fillStyle = isFiber ? STORYBOOK_MATERIALS.fiberSandBase : STORYBOOK_MATERIALS.sandBase;
    pctx.fillRect(0, 0, w, h);

    // Soft brushed harrow drag lines
    pctx.strokeStyle = isFiber ? 'rgba(255, 252, 244, 0.22)' : 'rgba(182, 146, 98, 0.16)';
    pctx.lineWidth = 0.8;
    for (let y = 3; y < h; y += 6) {
      pctx.beginPath();
      pctx.moveTo(0, y);
      pctx.lineTo(w, y);
      pctx.stroke();
    }

    // Warm mineral sand grains & fiber flecks
    for (let i = 0; i < 420; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const light = rng() > 0.45;
      pctx.fillStyle = light
        ? 'rgba(255, 250, 238, 0.34)'
        : isFiber
          ? 'rgba(176, 152, 118, 0.22)'
          : 'rgba(164, 126, 78, 0.24)';
      pctx.fillRect(x, y, 1.2 + rng() * 0.9, 1.0 + rng() * 0.7);
    }
  });
}

export function getStorybookCacheStats(): StorybookCacheStats {
  return {
    spriteCount: spriteCache.size,
    spriteHits,
    spriteMisses,
    patternCount: patternCanvasCache.size,
  };
}

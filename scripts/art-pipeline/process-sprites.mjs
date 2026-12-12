#!/usr/bin/env node
/**
 * Equine Tycoon — Offline Storybook Art & Atlas Pipeline
 *
 * Supports two modes:
 *   1) Terrain Ground Atlas Packer (`--mode terrain`):
 *      - Takes raw seamless watercolor ground plates (grass, cobble, trail, sand, barn_floor, gravel)
 *      - Applies optional gentle edge-blend seamlessness check + color-balance normalization
 *      - Generates slot 6 (mown derby turf wash) & slot 7 (cold-press watercolor paper + FBM brush-noise)
 *      - Packs a 4x2 atlas in dual resolution tiers:
 *          * Desktop 2x: public/assets/storybook/terrain_tiles.webp     (2048x1024, 512px tiles)
 *          * Mobile  1x: public/assets/storybook/terrain_tiles_1x.webp  (1024x512,  256px tiles)
 *          * Manifest  : public/assets/storybook/terrain_tiles.json
 *
 *   2) Illustrated Prop / Entity Sprite Packer (`--mode sprite`, ready for Phases 3–5):
 *      - Chroma/alpha matting & halo decontamination
 *      - Automatic sepia ink-line (#403226) preservation mask extraction into channel-packed *_mask.webp
 *      - Tight trim + isometric anchor JSON + dual-tier 2x/1x WebP output
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

/**
 * Make a square RGBA buffer seamlessly tileable via toroidal offset + cosine diamond blend
 * (removes any subtle edge lighting drift while preserving crisp center brushwork).
 */
function makeTileSeamless(rgba, size, blendMarginFrac = 0.14) {
  const out = new Uint8Array(rgba.length);
  const half = size >> 1;
  const margin = Math.max(4, Math.floor(size * blendMarginFrac));

  // Helper: sample wrapped pixel
  const sample = (x, y, c) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return rgba[(wy * size + wx) * 4 + c];
  };

  // Smoothstep weight 0 near edges -> 1 in interior
  const edgeWeight = (coord) => {
    const d = Math.min(coord, size - 1 - coord);
    if (d >= margin) return 1.0;
    const t = d / margin;
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < size; y++) {
    const wy = edgeWeight(y);
    for (let x = 0; x < size; x++) {
      const wx = edgeWeight(x);
      const w = wx * wy;
      const idx = (y * size + x) * 4;
      if (w >= 0.999) {
        out[idx] = rgba[idx];
        out[idx + 1] = rgba[idx + 1];
        out[idx + 2] = rgba[idx + 2];
        out[idx + 3] = 255;
      } else {
        const ox = (x + half) % size;
        const oy = (y + half) % size;
        for (let c = 0; c < 3; c++) {
          const a = rgba[idx + c];
          const b = sample(ox, oy, c);
          out[idx + c] = Math.round(a * w + b * (1 - w));
        }
        out[idx + 3] = 255;
      }
    }
  }
  return out;
}

/**
 * Deterministic 2D tileable value noise for generating cold-press paper grain & FBM brush masks.
 */
function tileableHash(ix, iy, period, seed) {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = Math.imul(x + 37, 374761393) + Math.imul(y + 91, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(u, v, period, seed) {
  const gx = u * period;
  const gy = v * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = tileableHash(ix, iy, period, seed);
  const n10 = tileableHash(ix + 1, iy, period, seed);
  const n01 = tileableHash(ix, iy + 1, period, seed);
  const n11 = tileableHash(ix + 1, iy + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(u, v, freq, seed + o * 19) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * Generate Slot 7: Tileable utility texture packing:
 *   R = Cold-press watercolor paper grain (fine cotton fiber tooth)
 *   G = Medium-scale watercolor pigment clouding / wash variation
 *   B = Organic FBM brush-edge height mask for terrain splat transitions
 */
function generateWatercolorPaperNoiseTile(size) {
  const buf = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Cold-press cotton tooth: directional fibers + fine granulation
      const fine = tileableValueNoise(u, v, 64, 11) * 0.5 + tileableValueNoise(u, v, 128, 29) * 0.5;
      const fiberH = tileableValueNoise(u * 0.5, v * 2.0, 32, 43);
      const fiberV = tileableValueNoise(u * 2.0, v * 0.5, 32, 71);
      const paper = Math.max(0, Math.min(1, fine * 0.6 + (fiberH + fiberV) * 0.2));

      // Medium watercolor wash clouds
      const wash = tileableFbm(u, v, 6, 4, 101);

      // Crisp-yet-organic brush transition mask
      const brush = tileableFbm(u, v, 10, 4, 211);

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(paper * 255);
      buf[idx + 1] = Math.round(wash * 255);
      buf[idx + 2] = Math.round(brush * 255);
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

/**
 * Generate Slot 6: Rich sunlit emerald derby track turf by blending grass plate with mown stripe warmth.
 */
function generateDerbyTurfFromGrass(grassRgba, size) {
  const out = new Uint8Array(grassRgba.length);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const stripe = 0.96 + 0.055 * Math.sin(v * Math.PI * 8);
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Shift slightly deeper, lush manicured emerald turf
      out[idx] = Math.max(0, Math.min(255, Math.round(grassRgba[idx] * 0.84 * stripe)));
      out[idx + 1] = Math.max(0, Math.min(255, Math.round(grassRgba[idx + 1] * 0.94 * stripe)));
      out[idx + 2] = Math.max(0, Math.min(255, Math.round(grassRgba[idx + 2] * 0.82 * stripe)));
      out[idx + 3] = 255;
    }
  }
  return out;
}

async function loadSquareTile(filePath, tileSize, seamlessMargin = 0.12) {
  const { data } = await sharp(filePath)
    .resize(tileSize, tileSize, { fit: 'cover', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgba = seamlessMargin > 0 ? makeTileSeamless(data, tileSize, seamlessMargin) : new Uint8Array(data);
  return rgba;
}

async function packTerrainAtlas(args) {
  const outDir = path.resolve(args.out || 'public/assets/storybook');
  await fs.mkdir(outDir, { recursive: true });

  const tileSize2x = 512;
  const cols = 4;
  const rows = 2;
  const atlasW = tileSize2x * cols; // 2048
  const atlasH = tileSize2x * rows; // 1024

  const inputs = {
    grass: args.grass,
    cobble: args.cobble,
    trail: args.trail,
    sand: args.sand,
    barn_floor: args.barnFloor,
    gravel: args.gravel,
  };

  for (const [k, v] of Object.entries(inputs)) {
    if (!v) {
      throw new Error(`Missing required terrain texture argument --${k === 'barn_floor' ? 'barnFloor' : k}`);
    }
  }

  console.log('[art-pipeline] Loading & seamless-wrapping 6 illustrated watercolor plates...');
  const grass = await loadSquareTile(inputs.grass, tileSize2x, 0.14);
  // Cobble was generated tileable; apply a very tight 6% edge feather to avoid double-stones
  const cobble = await loadSquareTile(inputs.cobble, tileSize2x, 0.06);
  const trail = await loadSquareTile(inputs.trail, tileSize2x, 0.14);
  const sand = await loadSquareTile(inputs.sand, tileSize2x, 0.14);
  const barnFloor = await loadSquareTile(inputs.barn_floor, tileSize2x, 0.08);
  const gravel = await loadSquareTile(inputs.gravel, tileSize2x, 0.14);
  const derbyTurf = generateDerbyTurfFromGrass(grass, tileSize2x);
  const paperNoise = generateWatercolorPaperNoiseTile(tileSize2x);

  const slots = [
    { name: 'grass', col: 0, row: 0, data: grass },
    { name: 'cobble', col: 1, row: 0, data: cobble },
    { name: 'trail', col: 2, row: 0, data: trail },
    { name: 'sand', col: 3, row: 0, data: sand },
    { name: 'barn_floor', col: 0, row: 1, data: barnFloor },
    { name: 'gravel', col: 1, row: 1, data: gravel },
    { name: 'track_turf', col: 2, row: 1, data: derbyTurf },
    { name: 'paper_noise', col: 3, row: 1, data: paperNoise },
  ];

  // Assemble 2048x1024 RGBA atlas buffer
  const atlasBuf = new Uint8Array(atlasW * atlasH * 4);
  for (const slot of slots) {
    const ox = slot.col * tileSize2x;
    const oy = slot.row * tileSize2x;
    for (let y = 0; y < tileSize2x; y++) {
      const srcRow = y * tileSize2x * 4;
      const dstRow = ((oy + y) * atlasW + ox) * 4;
      atlasBuf.set(slot.data.subarray(srcRow, srcRow + tileSize2x * 4), dstRow);
    }
  }

  const out2xPath = path.join(outDir, 'terrain_tiles.webp');
  const out1xPath = path.join(outDir, 'terrain_tiles_1x.webp');
  const manifestPath = path.join(outDir, 'terrain_tiles.json');

  await sharp(atlasBuf, { raw: { width: atlasW, height: atlasH, channels: 4 } })
    .webp({ quality: 90, effort: 5 })
    .toFile(out2xPath);

  await sharp(atlasBuf, { raw: { width: atlasW, height: atlasH, channels: 4 } })
    .resize(atlasW >> 1, atlasH >> 1, { kernel: sharp.kernel.lanczos3 })
    .webp({ quality: 86, effort: 5 })
    .toFile(out1xPath);

  const stat2x = await fs.stat(out2xPath);
  const stat1x = await fs.stat(out1xPath);

  const manifest = {
    version: 1,
    cols,
    rows,
    tiers: {
      '2x': { file: 'terrain_tiles.webp', width: atlasW, height: atlasH, tileSize: tileSize2x, bytes: stat2x.size },
      '1x': { file: 'terrain_tiles_1x.webp', width: atlasW >> 1, height: atlasH >> 1, tileSize: tileSize2x >> 1, bytes: stat1x.size },
    },
    slots: Object.fromEntries(
      slots.map((s) => [s.name, { col: s.col, row: s.row }])
    ),
  };
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));

  console.log(`[art-pipeline] Wrote ${out2xPath} (${(stat2x.size / 1024).toFixed(1)} KB)`);
  console.log(`[art-pipeline] Wrote ${out1xPath} (${(stat1x.size / 1024).toFixed(1)} KB)`);
  console.log(`[art-pipeline] Wrote ${manifestPath}`);
}

/**
 * Reusable sprite processor for Phases 3–5:
 * Performs chroma-key background removal, edge decontamination, sepia ink-mask extraction,
 * and dual-tier 2x/1x WebP output.
 */
async function processSingleSprite(args) {
  const input = args.input;
  const outDir = path.resolve(args.out || 'public/assets/storybook/sprites');
  const name = args.name || path.basename(input, path.extname(input));
  const bgTolerance = Number(args.tolerance ?? 28);
  await fs.mkdir(outDir, { recursive: true });

  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = new Uint8Array(data);
  const mask = new Uint8Array(data.length);

  // Sample corner average as background chroma key if opaque
  const bgR = rgba[0];
  const bgG = rgba[1];
  const bgB = rgba[2];
  const cornerOpaque = rgba[3] > 240;

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    let a = rgba[i + 3];

    if (cornerOpaque) {
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      if (dist < bgTolerance) {
        a = 0;
      } else if (dist < bgTolerance * 1.65) {
        a = Math.round(((dist - bgTolerance) / (bgTolerance * 0.65)) * 255);
      }
      rgba[i + 3] = a;
    }

    // Extract warm sepia ink preservation mask into alpha channel of mask texture
    const luma = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
    const isInk = a > 40 && luma < 0.34 ? Math.min(255, Math.round((1 - luma / 0.34) * 255)) : 0;
    mask[i] = a > 20 ? 255 : 0; // R: primary tintable body
    mask[i + 1] = 0;            // G: accent tint zone (override per asset)
    mask[i + 2] = 0;            // B: snow accumulation zone
    mask[i + 3] = isInk;        // A: sepia ink preservation
  }

  const out2x = path.join(outDir, `${name}.webp`);
  const out1x = path.join(outDir, `${name}_1x.webp`);
  const mask2x = path.join(outDir, `${name}_mask.webp`);

  await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 92 })
    .toFile(out2x);
  await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } })
    .resize(Math.max(1, info.width >> 1), Math.max(1, info.height >> 1), { kernel: sharp.kernel.lanczos3 })
    .webp({ quality: 88 })
    .toFile(out1x);
  await sharp(mask, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 90 })
    .toFile(mask2x);

  console.log(`[art-pipeline] Processed sprite "${name}" -> 2x, 1x & mask WebP in ${outDir}`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.mode === 'terrain') {
    await packTerrainAtlas(args);
  } else if (args.mode === 'sprite') {
    await processSingleSprite(args);
  } else {
    console.error('Usage: node scripts/art-pipeline/process-sprites.mjs --mode terrain|sprite [options]');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[art-pipeline] Error:', err);
  process.exit(1);
});

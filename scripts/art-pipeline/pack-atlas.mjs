#!/usr/bin/env node
/**
 * Equine Tycoon — Illustrated Sprite Atlas Packer (`scripts/art-pipeline/pack-atlas.mjs`)
 *
 * Converts raw illustrated plates (isolated on pure white #FFFFFF backgrounds) into:
 *  - Clean alpha-matted transparent sprites via BORDER FLOOD-FILL (preserves interior white
 *    daisies, cream barn trim, white fences, and striped awnings!)
 *  - Edge halo decontamination (removes white fringe on 1px silhouette borders)
 *  - Channel-packed biome/snow/ink masks (*_mask.webp):
 *      R = Primary tintable zone (green foliage / coat body)
 *      G = Secondary accent / bloom / mane zone
 *      B = Top-facing snow accumulation zone
 *      A = Sepia ink-line (#403226) preservation mask
 *  - Dual-tier shelf-packed WebP atlases:
 *      * Desktop 2x: <name>.webp + <name>_mask.webp
 *      * Mobile  1x: <name>_1x.webp + <name>_mask_1x.webp (4x lower GPU VRAM!)
 *      * Metadata  : <name>.json
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

/**
 * Border flood-fill background removal: removes only exterior near-white background connected
 * to the image perimeter, leaving interior whites (daisies, barn trim, white fences) 100% opaque.
 */
function floodFillRemoveWhiteBg(
  rgba,
  w,
  h,
  threshold = 236,
  featherRange = 28,
  removeEnclosedPureWhite = false,
  enclosedThreshold = 243,
  edgeSoftenRadius = 1,
  whiteMatte = false,
  whiteMatteStart = 182,
  enclosedMaxY = 1.0,
  enclosedMinY = 0.0
) {
  const n = w * h;
  const visited = new Uint8Array(n);
  const isBg = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  const isNearWhite = (idx) => {
    const p = idx * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const a = rgba[p + 3];
    if (a < 16) return true;
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    // Bright AND low-saturation (chroma <= 24)
    return minC >= threshold && maxC - minC <= 26;
  };

  const enqueue = (idx) => {
    if (!visited[idx] && isNearWhite(idx)) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    enqueue(y * w);
    enqueue(y * w + (w - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) enqueue(idx - 1);
    if (x < w - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - w);
    if (y < h - 1) enqueue(idx + w);
  }

  // Optional punch-out of enclosed white background pockets (tree branches, tall grass blades,
  // jump poles, hitching posts, pitchfork tines, tractor wheel). Seeds the exact same BFS
  // flood-fill from pure white interior pixels so adjacent near-white fringes clear right up
  // to the sepia ink contour with zero leftover white halo ring!
  if (removeEnclosedPureWhite) {
    const seedChroma = enclosedThreshold >= 250 ? 4 : enclosedThreshold >= 249 ? 6 : enclosedThreshold <= 235 ? 20 : 12;
    const minSeedY = Math.max(0, Math.floor(h * enclosedMinY));
    const maxSeedY = Math.min(h, Math.ceil(h * enclosedMaxY));
    for (let y = minSeedY; y < maxSeedY; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (isBg[i]) continue;
        const p = i * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        const minC = Math.min(r, g, b);
        const maxC = Math.max(r, g, b);
        if (minC >= enclosedThreshold && maxC - minC <= seedChroma) {
          visited[i] = 1;
          isBg[i] = 1;
          queue[tail++] = i;
        }
      }
    }
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0) enqueue(idx - 1);
      if (x < w - 1) enqueue(idx + 1);
      if (y > 0) enqueue(idx - w);
      if (y < h - 1) enqueue(idx + w);
    }
  }

  // Softly feather 1-2px silhouette border pixels adjacent to exterior background & decontaminate white halo
  const out = new Uint8Array(rgba);
  for (let i = 0; i < n; i++) {
    if (isBg[i]) {
      out[i * 4 + 3] = 0;
    }
  }

  // Multi-ring distance-field anti-alias & white-fringe decontamination
  const radius = Math.max(1, Math.min(16, Math.round(edgeSoftenRadius)));
  const dist = new Uint8Array(n);
  dist.fill(255);
  let dHead = 0;
  let dTail = 0;
  const dQueue = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (isBg[i]) {
      dist[i] = 0;
      dQueue[dTail++] = i;
    }
  }
  while (dHead < dTail) {
    const idx = dQueue[dHead++];
    const nextD = dist[idx] + 1;
    if (nextD > radius) continue;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && dist[idx - 1] === 255) {
      dist[idx - 1] = nextD;
      dQueue[dTail++] = idx - 1;
    }
    if (x < w - 1 && dist[idx + 1] === 255) {
      dist[idx + 1] = nextD;
      dQueue[dTail++] = idx + 1;
    }
    if (y > 0 && dist[idx - w] === 255) {
      dist[idx - w] = nextD;
      dQueue[dTail++] = idx - w;
    }
    if (y < h - 1 && dist[idx + w] === 255) {
      dist[idx + w] = nextD;
      dQueue[dTail++] = idx + w;
    }
  }

  for (let i = 0; i < n; i++) {
    const d = dist[i];
    if (d === 0 || d > radius) continue;
    const p = i * 4;
    const r = out[p];
    const g = out[p + 1];
    const b = out[p + 2];
    const luma = r * 0.299 + g * 0.587 + b * 0.114;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const maxChroma = radius > 1 ? 52 : 38;
    if (luma > threshold - featherRange && chroma < maxChroma) {
      const baseT = Math.max(0, Math.min(1, (threshold - luma) / featherRange));
      // At d=1 apply full feather; further rings blend smoothly back toward opaque
      const ringWeight = 1 - (d - 1) / radius;
      const t = 1 - (1 - baseT) * ringWeight;
      out[p + 3] = Math.round(t * 255);
      if (t > 0.05 && t < 0.96) {
        const denom = Math.max(0.22, t);
        out[p] = Math.max(0, Math.min(255, Math.round((r - 255 * (1 - t)) / denom)));
        out[p + 1] = Math.max(0, Math.min(255, Math.round((g - 255 * (1 - t)) / denom)));
        out[p + 2] = Math.max(0, Math.min(255, Math.round((b - 255 * (1 - t)) / denom)));
      }
    }
  }

  // Optional watercolor white-paper un-matting for tufts/piles with no intentional white pigment:
  // converts pale chalky paper washes into smooth translucent pigment strokes that melt into terrain.
  if (whiteMatte) {
    const endLuma = Math.max(whiteMatteStart + 12, threshold);
    const span = endLuma - whiteMatteStart;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const curA = out[p + 3];
      if (curA === 0) continue;
      const r = out[p];
      const g = out[p + 1];
      const b = out[p + 2];
      const luma = r * 0.299 + g * 0.587 + b * 0.114;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (luma > whiteMatteStart && chroma < 56) {
        const a = Math.max(0, Math.min(1, (endLuma - luma) / span));
        if (a < 0.04) {
          out[p + 3] = 0;
        } else {
          out[p + 3] = Math.round((curA / 255) * a * 255);
          const denom = Math.max(0.26, a);
          out[p] = Math.max(0, Math.min(255, Math.round((r - 255 * (1 - a)) / denom)));
          out[p + 1] = Math.max(0, Math.min(255, Math.round((g - 255 * (1 - a)) / denom)));
          out[p + 2] = Math.max(0, Math.min(255, Math.round((b - 255 * (1 - a)) / denom)));
        }
      }
    }
  }
  return out;
}

/**
 * Tightly crop transparent padding around a matted RGBA sprite while preserving 2px margin.
 */
function trimRgba(rgba, w, h, pad = 2) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { rgba, w, h };
  }

  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  const nw = x1 - x0 + 1;
  const nh = y1 - y0 + 1;
  const cropped = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const srcStart = ((y0 + y) * w + x0) * 4;
    cropped.set(rgba.subarray(srcStart, srcStart + nw * 4), y * nw * 4);
  }
  return { rgba: cropped, w: nw, h: nh };
}

/**
 * Build a channel-packed RGBA mask aligned pixel-for-pixel with the sprite:
 *   R = primary biome/foliage/coat tintable zone
 *   G = accent / blossom / mane zone
 *   B = top-facing snow accumulation zone
 *   A = warm sepia ink (#403226) preservation mask
 */
function buildMaskBuffer(rgba, w, h, kind = 'foliage') {
  const mask = new Uint8Array(w * h * 4);

  // Precompute topmost opaque pixel per column so snow settles naturally on upper crowns/roofs!
  const topOpaqueY = new Int32Array(w).fill(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (rgba[(y * w + x) * 4 + 3] > 90) {
        topOpaqueY[x] = y;
        break;
      }
    }
  }

  for (let y = 0; y < h; y++) {
    const relY = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const a = rgba[i + 3];
      if (a < 18) continue;

      const luma = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      // Preserve dark warm-sepia ink outlines
      const inkMask = luma < 0.34 ? Math.min(255, Math.round(((0.34 - luma) / 0.34) * 255)) : 0;

      // Detect foliage green pixels vs wood trunk / stone / blossoms
      const isGreen = g > r * 1.03 && g > b * 1.06 && luma > 0.20;
      const isWarmTrunk = r > g * 1.08 && g > b * 1.08 && relY > 0.52;

      let rChan = 0;
      let gChan = 0;
      let bChan = 0;

      if (kind === 'foliage') {
        rChan = isGreen && !isWarmTrunk ? 255 : 0;
        // Upper crown accent zone (blossoms/autumn highlights)
        gChan = isGreen && relY < 0.62 && luma > 0.42 ? Math.round(((0.65 - relY) / 0.65) * 255) : 0;
        // Snow settles on top edges & upper bough shelves
        const distFromTop = y - topOpaqueY[x];
        if (distFromTop >= 0 && distFromTop < Math.max(8, h * 0.16) && relY < 0.72) {
          bChan = Math.round((1 - distFromTop / Math.max(8, h * 0.16)) * 235);
        }
      } else if (kind === 'rock') {
        // Mossy patches on rocks tint with biome grass (R), snow settles on upper surface (B)
        rChan = isGreen ? 255 : 0;
        gChan = !isGreen && luma > 0.34 ? 180 : 0; // neutral stone body can subtly shift toward biome cliff
        const distFromTop = y - topOpaqueY[x];
        if (distFromTop >= 0 && distFromTop < Math.max(6, h * 0.28)) {
          bChan = Math.round((1 - distFromTop / Math.max(6, h * 0.28)) * 220);
        }
      } else if (kind === 'structure') {
        rChan = 0;
        gChan = 0;
        const distFromTop = y - topOpaqueY[x];
        if (distFromTop >= 0 && distFromTop < Math.max(6, h * 0.22) && relY < 0.55) {
          bChan = Math.round((1 - distFromTop / Math.max(6, h * 0.22)) * 230);
        }
      } else if (kind === 'horse') {
        // Coat-genetics mask for neutral pale-parchment horse plates (no baked white markings):
        // Darker charcoal-brown mane/tail/hooves -> G; ALL body coat pixels -> R; dark sepia ink -> A
        const isManeOrPoint = luma < 0.48 && luma >= 0.18;
        rChan = !isManeOrPoint && inkMask < 150 ? 255 : 0;
        gChan = isManeOrPoint && inkMask < 190 ? 255 : 0;
        bChan = 0;
      }

      mask[i] = rChan;
      mask[i + 1] = gChan;
      mask[i + 2] = bChan;
      // Keep mask alpha strictly 255 on all opaque pixels so browser Canvas premultiplied-alpha
      // never destroys R/G/B mask channels on sunlit (non-ink) pixels!
      mask[i + 3] = 255;
    }
  }
  return mask;
}

/**
 * Simple deterministic shelf bin-packer for compact WebP sprite atlases.
 */
function packShelf(items, maxWidth = 2048, pad = 4) {
  const sorted = [...items].sort((a, b) => b.h - a.h);
  let curX = pad;
  let curY = pad;
  let shelfH = 0;
  let usedW = 0;

  for (const it of sorted) {
    if (curX + it.w + pad > maxWidth) {
      curX = pad;
      curY += shelfH + pad;
      shelfH = 0;
    }
    it.x = curX;
    it.y = curY;
    curX += it.w + pad;
    if (curX > usedW) usedW = curX;
    if (it.h > shelfH) shelfH = it.h;
  }

  const totalH = curY + shelfH + pad;
  // Round up to tidy multiples of 16 (and even for clean 1x halving)
  const atlasW = Math.min(maxWidth, Math.ceil(usedW / 16) * 16);
  const atlasH = Math.ceil(totalH / 16) * 16;
  return { atlasW, atlasH, placed: sorted };
}

async function runRecipe(recipePath) {
  const raw = await fs.readFile(recipePath, 'utf8');
  const recipe = JSON.parse(raw);
  const outDir = path.resolve(recipe.outDir || 'public/assets/storybook');
  await fs.mkdir(outDir, { recursive: true });

  const processedItems = [];

  for (const entry of recipe.sprites) {
    let img = sharp(entry.file);
    const meta = await img.metadata();
    const srcW = meta.width || 1024;
    const srcH = meta.height || 1024;

    if (entry.region) {
      const [rx0, ry0, rx1, ry1] = entry.region;
      const left = Math.max(0, Math.floor(rx0 * srcW));
      const top = Math.max(0, Math.floor(ry0 * srcH));
      const width = Math.max(1, Math.min(srcW - left, Math.floor((rx1 - rx0) * srcW)));
      const height = Math.max(1, Math.min(srcH - top, Math.floor((ry1 - ry0) * srcH)));
      img = img.extract({ left, top, width, height });
    }

    const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const matted = floodFillRemoveWhiteBg(
      data,
      info.width,
      info.height,
      entry.whiteThreshold ?? 234,
      entry.featherRange ?? 30,
      Boolean(entry.removeEnclosedWhite),
      entry.enclosedThreshold ?? 243,
      entry.edgeSoftenRadius ?? 1,
      Boolean(entry.whiteMatte),
      entry.whiteMatteStart ?? 182,
      entry.enclosedMaxY ?? 1.0,
      entry.enclosedMinY ?? 0.0
    );
    const trimmed = trimRgba(matted, info.width, info.height, 2);

    // Resize smoothly to target 2x sprite box (maintaining aspect ratio)
    const targetMaxW = entry.maxW2x ?? 180;
    const targetMaxH = entry.maxH2x ?? 180;
    const resizedRes = await sharp(trimmed.rgba, {
      raw: { width: trimmed.w, height: trimmed.h, channels: 4 },
    })
      .resize(targetMaxW, targetMaxH, { fit: 'inside', kernel: sharp.kernel.lanczos3 })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const finalRgba = new Uint8Array(resizedRes.data);
    const fw = resizedRes.info.width;
    const fh = resizedRes.info.height;
    const maskRgba = buildMaskBuffer(finalRgba, fw, fh, entry.kind || 'foliage');

    processedItems.push({
      name: entry.name,
      w: fw,
      h: fh,
      logicalW: entry.logicalW ?? Math.round(fw / 2),
      logicalH: entry.logicalH ?? Math.round(fh / 2),
      anchorX: entry.anchorX ?? 0.5,
      anchorY: entry.anchorY ?? 0.88,
      kind: entry.kind || 'foliage',
      rgba: finalRgba,
      mask: maskRgba,
      x: 0,
      y: 0,
    });
    console.log(`[pack-atlas] Prepared "${entry.name}" (${fw}x${fh} @ 2x, kind=${entry.kind || 'foliage'})`);
  }

  const { atlasW, atlasH, placed } = packShelf(processedItems, recipe.maxWidth || 1024, 6);
  const albedoBuf = new Uint8Array(atlasW * atlasH * 4);
  const maskBuf = new Uint8Array(atlasW * atlasH * 4);

  for (const item of placed) {
    for (let y = 0; y < item.h; y++) {
      const srcRow = y * item.w * 4;
      const dstRow = ((item.y + y) * atlasW + item.x) * 4;
      albedoBuf.set(item.rgba.subarray(srcRow, srcRow + item.w * 4), dstRow);
      maskBuf.set(item.mask.subarray(srcRow, srcRow + item.w * 4), dstRow);
    }
  }

  const baseName = recipe.name;
  const out2x = path.join(outDir, `${baseName}.webp`);
  const out1x = path.join(outDir, `${baseName}_1x.webp`);
  const mask2x = path.join(outDir, `${baseName}_mask.webp`);
  const mask1x = path.join(outDir, `${baseName}_mask_1x.webp`);
  const jsonPath = path.join(outDir, `${baseName}.json`);

  await sharp(albedoBuf, { raw: { width: atlasW, height: atlasH, channels: 4 } })
    .webp({ quality: 92, alphaQuality: 95, effort: 5 })
    .toFile(out2x);
  await sharp(albedoBuf, { raw: { width: atlasW, height: atlasH, channels: 4 } })
    .resize(Math.max(2, atlasW >> 1), Math.max(2, atlasH >> 1), { kernel: sharp.kernel.lanczos3 })
    .webp({ quality: 88, alphaQuality: 92, effort: 5 })
    .toFile(out1x);

  await sharp(maskBuf, { raw: { width: atlasW, height: atlasH, channels: 4 } })
    .webp({ lossless: false, quality: 90, alphaQuality: 95, effort: 5 })
    .toFile(mask2x);
  await sharp(maskBuf, { raw: { width: atlasW, height: atlasH, channels: 4 } })
    .resize(Math.max(2, atlasW >> 1), Math.max(2, atlasH >> 1), { kernel: sharp.kernel.nearest })
    .webp({ quality: 85, alphaQuality: 92, effort: 5 })
    .toFile(mask1x);

  const s2 = await fs.stat(out2x);
  const s1 = await fs.stat(out1x);
  const m2 = await fs.stat(mask2x);
  const m1 = await fs.stat(mask1x);

  const manifest = {
    name: baseName,
    version: 1,
    width: atlasW,
    height: atlasH,
    tiers: {
      '2x': {
        file: `${baseName}.webp`,
        maskFile: `${baseName}_mask.webp`,
        width: atlasW,
        height: atlasH,
        scale: 2,
        bytes: s2.size + m2.size,
      },
      '1x': {
        file: `${baseName}_1x.webp`,
        maskFile: `${baseName}_mask_1x.webp`,
        width: Math.max(2, atlasW >> 1),
        height: Math.max(2, atlasH >> 1),
        scale: 1,
        bytes: s1.size + m1.size,
      },
    },
    frames: Object.fromEntries(
      placed.map((it) => {
        // Lock logicalW/logicalH strictly to the trimmed pixel aspect ratio so sprites never
        // stretch horizontally or squish vertically at runtime!
        const uniformScale = Math.min(
          it.logicalW / Math.max(1, it.w),
          it.logicalH / Math.max(1, it.h)
        );
        return [
          it.name,
          {
            x: it.x,
            y: it.y,
            w: it.w,
            h: it.h,
            logicalW: Number((it.w * uniformScale).toFixed(2)),
            logicalH: Number((it.h * uniformScale).toFixed(2)),
            anchorX: it.anchorX,
            anchorY: it.anchorY,
            kind: it.kind,
          },
        ];
      })
    ),
  };

  await fs.writeFile(jsonPath, JSON.stringify(manifest, null, 2));
  console.log(
    `[pack-atlas] Packed "${baseName}": 2x=${(s2.size / 1024).toFixed(1)}KB (+mask ${(m2.size / 1024).toFixed(1)}KB), 1x=${(s1.size / 1024).toFixed(1)}KB (+mask ${(m1.size / 1024).toFixed(1)}KB) -> ${jsonPath}`
  );
}

const recipeArg = process.argv[2];
if (!recipeArg) {
  console.error('Usage: node scripts/art-pipeline/pack-atlas.mjs <recipe.json>');
  process.exit(1);
}

runRecipe(recipeArg).catch((err) => {
  console.error('[pack-atlas] Error:', err);
  process.exit(1);
});

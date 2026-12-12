import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

/**
 * Slices the 2x2 architectural material swatch sheet into 4 seamless 256x256 (2x)
 * and 128x128 (1x) watercolor texture tiles (cedar roof shingles, red board-and-batten
 * barn siding, dry-laid fieldstone masonry, honey-oak timber planks).
 */
const SRC_FILE =
  'C:/Users/bgude/.gemini/antigravity/brain/25c79615-1c79-4648-a6e2-fafa54f79aac/storybook_architectural_materials_2x2_1797085356912.jpg';
const OUT_DIR = path.resolve('public/assets/storybook');
const TILE = 256;

const SWATCHES = [
  { name: 'mat_roof_shingles', rx: 0.02, ry: 0.02, rw: 0.46, rh: 0.46, ox: 0, oy: 0 },
  { name: 'mat_barn_siding', rx: 0.52, ry: 0.02, rw: 0.46, rh: 0.46, ox: TILE, oy: 0 },
  { name: 'mat_stone_masonry', rx: 0.02, ry: 0.52, rw: 0.46, rh: 0.46, ox: 0, oy: TILE },
  { name: 'mat_timber_planks', rx: 0.52, ry: 0.52, rw: 0.46, rh: 0.46, ox: TILE, oy: TILE },
];

/**
 * Gently blend opposite borders (over a narrow 20px ribbon) so CanvasPattern tiling
 * has zero visible hard seams while preserving crisp sepia hand-inked lines.
 */
function makeSeamlessTile(buf, w, h, blend = 20) {
  const out = new Uint8Array(buf);
  const half = Math.floor(blend / 2);
  // Horizontal wrap blend
  for (let y = 0; y < h; y++) {
    for (let k = 0; k < half; k++) {
      const t = 0.5 * (1 - k / half);
      const lx = k;
      const rx = w - 1 - k;
      const li = (y * w + lx) * 4;
      const ri = (y * w + rx) * 4;
      for (let c = 0; c < 3; c++) {
        const lv = buf[li + c];
        const rv = buf[ri + c];
        out[li + c] = Math.round(lv * (1 - t) + rv * t);
        out[ri + c] = Math.round(rv * (1 - t) + lv * t);
      }
    }
  }
  const mid = new Uint8Array(out);
  // Vertical wrap blend
  for (let x = 0; x < w; x++) {
    for (let k = 0; k < half; k++) {
      const t = 0.5 * (1 - k / half);
      const ty = k;
      const by = h - 1 - k;
      const ti = (ty * w + x) * 4;
      const bi = (by * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const tv = mid[ti + c];
        const bv = mid[bi + c];
        out[ti + c] = Math.round(tv * (1 - t) + bv * t);
        out[bi + c] = Math.round(bv * (1 - t) + tv * t);
      }
    }
  }
  return Buffer.from(out);
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const meta = await sharp(SRC_FILE).metadata();
  const imgW = meta.width;
  const imgH = meta.height;

  const composites = [];
  const frames = {};

  for (const sw of SWATCHES) {
    const left = Math.round(sw.rx * imgW);
    const top = Math.round(sw.ry * imgH);
    const width = Math.round(sw.rw * imgW);
    const height = Math.round(sw.rh * imgH);

    const { data } = await sharp(SRC_FILE)
      .extract({ left, top, width, height })
      .resize(TILE, TILE, { kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const seamless = makeSeamlessTile(data, TILE, TILE, 22);
    const pngTile = await sharp(seamless, {
      raw: { width: TILE, height: TILE, channels: 4 },
    })
      .png()
      .toBuffer();

    composites.push({ input: pngTile, left: sw.ox, top: sw.oy });
    frames[sw.name] = {
      x: sw.ox,
      y: sw.oy,
      w: TILE,
      h: TILE,
      logicalW: TILE,
      logicalH: TILE,
      anchorX: 0,
      anchorY: 0,
      kind: 'structure',
    };
  }

  const atlas2xPath = path.join(OUT_DIR, 'arch_materials.webp');
  const atlas1xPath = path.join(OUT_DIR, 'arch_materials_1x.webp');

  const composed2x = await sharp({
    create: {
      width: TILE * 2,
      height: TILE * 2,
      channels: 4,
      background: { r: 230, g: 220, b: 205, alpha: 1 },
    },
  })
    .composite(composites)
    .png()
    .toBuffer();

  await sharp(composed2x).webp({ quality: 86 }).toFile(atlas2xPath);
  await sharp(composed2x)
    .resize(TILE, TILE, { kernel: 'lanczos3' })
    .webp({ quality: 84 })
    .toFile(atlas1xPath);

  const bytes2x = fs.statSync(atlas2xPath).size;
  const bytes1x = fs.statSync(atlas1xPath).size;

  const manifest = {
    name: 'arch_materials',
    version: 1,
    width: TILE * 2,
    height: TILE * 2,
    tiers: {
      '2x': {
        file: 'arch_materials.webp',
        maskFile: '',
        width: TILE * 2,
        height: TILE * 2,
        scale: 2,
        bytes: bytes2x,
      },
      '1x': {
        file: 'arch_materials_1x.webp',
        maskFile: '',
        width: TILE,
        height: TILE,
        scale: 1,
        bytes: bytes1x,
      },
    },
    frames,
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'arch_materials.json'),
    JSON.stringify(manifest, null, 2)
  );
  console.log(
    `[pack-arch-materials] Packed arch_materials: 2x=${(bytes2x / 1024).toFixed(1)}KB, 1x=${(bytes1x / 1024).toFixed(1)}KB`
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

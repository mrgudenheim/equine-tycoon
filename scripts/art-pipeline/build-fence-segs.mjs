#!/usr/bin/env node
/**
 * Composes 4 orthographic elevation fence span plates (`fence_wood_seg`, `fence_white_seg`,
 * `fence_stone_seg`, `arena_rail_seg`) directly from the hand-illustrated beams and
 * fieldstone masonry courses on our generated Storybook sheets so every fence rail matches
 * the exact sepia ink weight and watercolor grain of its corresponding posts & gates.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const BRAIN_DIR =
  'C:/Users/bgude/.gemini/antigravity/brain/25c79615-1c79-4648-a6e2-fafa54f79aac';
const OUT_DIR = path.join(BRAIN_DIR, 'scratch', 'fence_segs');

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const gatesFile = path.join(BRAIN_DIR, 'fence_posts_and_gates_sheet_1797098882185.jpg');
  const barnFile = path.join(BRAIN_DIR, 'barn_modular_sheet_1797098878931.jpg');
  const stallFile = path.join(BRAIN_DIR, 'stall_walls_sheet_1797098880180.jpg');

  // 1. fence_wood_seg: 3 clean weathered oak rails (pure rail sections with zero hardware!)
  // Mix weathered rail from pasture_gate_leaf (x=706..888) and honey-oak header from stall_wall_back
  const woodRailA = await sharp(gatesFile)
    .extract({ left: 706, top: 170, width: 184, height: 29 })
    .resize(256, 25, { fit: 'fill' })
    .png()
    .toBuffer();
  const woodRailB = await sharp(gatesFile)
    .extract({ left: 706, top: 355, width: 184, height: 29 })
    .flop()
    .resize(256, 25, { fit: 'fill' })
    .png()
    .toBuffer();
  const woodRailC = await sharp(stallFile)
    .extract({ left: 104, top: 58, width: 430, height: 32 })
    .modulate({ saturation: 0.72, brightness: 0.96 })
    .resize(256, 25, { fit: 'fill' })
    .png()
    .toBuffer();

  await sharp({
    create: { width: 256, height: 112, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([
      { input: woodRailA, left: 0, top: 4 },
      { input: woodRailB, left: 0, top: 43 },
      { input: woodRailC, left: 0, top: 82 },
    ])
    .png()
    .toFile(path.join(OUT_DIR, 'fence_wood_seg.png'));

  // 2. fence_white_seg: 3 crisp painted cream-white wood rails (zero hardware!)
  const whiteRailA = await sharp(gatesFile)
    .extract({ left: 704, top: 681, width: 186, height: 29 })
    .resize(256, 25, { fit: 'fill' })
    .png()
    .toBuffer();
  const whiteRailB = await sharp(barnFile)
    .extract({ left: 56, top: 69, width: 400, height: 34 })
    .resize(256, 25, { fit: 'fill' })
    .png()
    .toBuffer();
  const whiteRailC = await sharp(gatesFile)
    .extract({ left: 704, top: 681, width: 186, height: 29 })
    .flop()
    .resize(256, 25, { fit: 'fill' })
    .png()
    .toBuffer();

  await sharp({
    create: { width: 256, height: 112, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([
      { input: whiteRailA, left: 0, top: 4 },
      { input: whiteRailB, left: 0, top: 43 },
      { input: whiteRailC, left: 0, top: 82 },
    ])
    .png()
    .toFile(path.join(OUT_DIR, 'fence_white_seg.png'));

  // 3. arena_rail_seg: crisp white dressage curbing kickboard + sleek upper cream rail
  const arenaTop = await sharp(gatesFile)
    .extract({ left: 704, top: 681, width: 186, height: 29 })
    .resize(256, 24, { fit: 'fill' })
    .png()
    .toBuffer();
  const arenaKick = await sharp(barnFile)
    .extract({ left: 56, top: 69, width: 400, height: 34 })
    .resize(256, 31, { fit: 'fill' })
    .png()
    .toBuffer();

  await sharp({
    create: { width: 256, height: 96, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([
      { input: arenaTop, left: 0, top: 6 },
      { input: arenaKick, left: 0, top: 62 },
    ])
    .png()
    .toFile(path.join(OUT_DIR, 'arena_rail_seg.png'));

  // 4. fence_stone_seg: seamless 2-band dry-stack fieldstone masonry + clean weathered stone coping
  const stoneLower = await sharp(barnFile)
    .extract({ left: 52, top: 396, width: 408, height: 68 })
    .resize(256, 51, { fit: 'fill' })
    .png()
    .toBuffer();
  const stoneUpper = await sharp(barnFile)
    .extract({ left: 563, top: 396, width: 408, height: 66 })
    .flop()
    .resize(256, 48, { fit: 'fill' })
    .png()
    .toBuffer();
  const stoneCoping = await sharp(barnFile)
    .extract({ left: 168, top: 945, width: 178, height: 19 })
    .resize(256, 17, { fit: 'fill' })
    .png()
    .toBuffer();

  await sharp({
    create: { width: 256, height: 112, channels: 4, background: { r: 108, g: 98, b: 84, alpha: 1 } },
  })
    .composite([
      { input: stoneLower, left: 0, top: 61 },
      { input: stoneUpper, left: 0, top: 15 },
      { input: stoneCoping, left: 0, top: 0 },
    ])
    .png()
    .toFile(path.join(OUT_DIR, 'fence_stone_seg.png'));

  // 5. roof_ridge_cap: single bold row of cedar ridge-cap shingles sliced directly from
  // mat_roof_shingles so the ridge tiles match the main roof shingle scale & brushwork 1:1!
  const archMatFile = path.resolve('public/assets/storybook/arch_materials.webp');
  const ridgeRow = await sharp(archMatFile)
    .extract({ left: 0, top: 44, width: 256, height: 29 })
    .modulate({ brightness: 1.06, saturation: 1.02 })
    .png()
    .toBuffer();
  const ridgeTopLine = await sharp({
    create: { width: 256, height: 2, channels: 4, background: { r: 64, g: 50, b: 38, alpha: 1 } },
  }).png().toBuffer();
  const ridgeSunCrest = await sharp({
    create: { width: 256, height: 3, channels: 4, background: { r: 245, g: 224, b: 186, alpha: 0.32 } },
  }).png().toBuffer();

  await sharp({
    create: { width: 256, height: 33, channels: 4, background: { r: 64, g: 50, b: 38, alpha: 1 } },
  })
    .composite([
      { input: ridgeRow, left: 0, top: 2 },
      { input: ridgeSunCrest, left: 0, top: 2 },
      { input: ridgeTopLine, left: 0, top: 0 },
      { input: ridgeTopLine, left: 0, top: 31 },
    ])
    .png()
    .toFile(path.join(OUT_DIR, 'roof_ridge_cap.png'));

  // 6. barn_door_frame_wide: full-tile-width open barn doorway frame composed directly from
  // barn_modular_sheet's top cream frieze, forged-iron sliding track, cream lintel, cream jambs,
  // and weathered stone threshold sill so the open doorway spans ~88% of the full tile edge!
  const W = 404;
  const H = 405;
  const headerStrip = await sharp(barnFile)
    .extract({ left: 55, top: 561, width: W, height: 74 })
    .png()
    .toBuffer();
  const lintelStrip = await sharp(barnFile)
    .extract({ left: 147, top: 633, width: 220, height: 25 })
    .resize(W, 25, { fit: 'fill' })
    .png()
    .toBuffer();
  const leftJamb = await sharp(barnFile)
    .extract({ left: 149, top: 655, width: 24, height: 286 })
    .png()
    .toBuffer();
  const rightJamb = await sharp(barnFile)
    .extract({ left: 338, top: 655, width: 24, height: 286 })
    .png()
    .toBuffer();
  const stoneThreshold = await sharp(barnFile)
    .extract({ left: 165, top: 937, width: 184, height: 27 })
    .resize(W, 27, { fit: 'fill' })
    .png()
    .toBuffer();

  await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([
      { input: headerStrip, left: 0, top: 0 },
      { input: leftJamb, left: 0, top: 94 },
      { input: rightJamb, left: W - 24, top: 94 },
      { input: lintelStrip, left: 0, top: 73 },
      { input: stoneThreshold, left: 0, top: H - 27 },
    ])
    .png()
    .toFile(path.join(OUT_DIR, 'barn_door_frame_wide.png'));

  console.log('[build-fence-segs] Wrote 6 spotless architectural segment plates ->', OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

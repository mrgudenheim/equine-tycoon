#!/usr/bin/env node
/**
 * Generate mathematically exact 2:1 isometric guide templates (1344x756, 4x2 cells)
 * for guiding all 10 horse locomotion & jumping sprite sheets.
 *
 * Uses bright/pastel cyan (#1db4e6 / #8ee0fa) construction geometry ONLY (zero text)
 * so the generator locks onto the exact +/-26.57 deg (2:1) ground plane, vertical
 * gravity lines, and 3D bounding box without contaminating warm sepia/cream horse art.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const outDir =
  process.argv[2] ||
  'C:/Users/bgude/.gemini/antigravity/brain/25c79615-1c79-4648-a6e2-fafa54f79aac/scratch';
fs.mkdirSync(outDir, { recursive: true });

const W = 1344;
const H = 756;
const COLS = 4;
const ROWS = 2;
const CW = W / COLS; // 336
const CH = H / ROWS; // 378

function isoProject(mode, cx, cy, f, s, z) {
  if (mode === 'front_se') {
    return [cx + f - s, cy + f * 0.5 + s * 0.5 - z];
  }
  // back_ne: travel up-right (+1, -0.5), lateral right-rear (+1, +0.5)
  return [cx + f + s, cy - f * 0.5 + s * 0.5 - z];
}

function pt(p) {
  return `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
}

function drawWireBox(parts, mode, cx, cy, fMin, fMax, sMin, sMax, zMin, zMax, pitchRad = 0) {
  const fMid = (fMin + fMax) * 0.5;
  const zMid = (zMin + zMax) * 0.5;
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const proj = (f, s, z) => {
    const df = f - fMid;
    const dz = z - zMid;
    const rf = fMid + df * cosP - dz * sinP;
    const rz = zMid + df * sinP + dz * cosP;
    return isoProject(mode, cx, cy, rf, s, rz);
  };

  const b00 = proj(fMin, sMin, zMin);
  const b10 = proj(fMax, sMin, zMin);
  const b11 = proj(fMax, sMax, zMin);
  const b01 = proj(fMin, sMax, zMin);

  const t00 = proj(fMin, sMin, zMax);
  const t10 = proj(fMax, sMin, zMax);
  const t11 = proj(fMax, sMax, zMax);
  const t01 = proj(fMin, sMax, zMax);

  parts.push(
    `<polygon points="${pt(b00)} ${pt(b10)} ${pt(b11)} ${pt(b01)}" fill="#ccf4ff" fill-opacity="0.32" stroke="#53ccf4" stroke-width="1.4" stroke-dasharray="5,3"/>`
  );
  parts.push(
    `<polygon points="${pt(t00)} ${pt(t10)} ${pt(t11)} ${pt(t01)}" fill="#e0f8ff" fill-opacity="0.22" stroke="#7dd9f7" stroke-width="1.2" stroke-dasharray="4,4"/>`
  );

  for (const [a, b] of [
    [b00, t00],
    [b10, t10],
    [b11, t11],
    [b01, t01],
  ]) {
    parts.push(
      `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#8ee0fa" stroke-width="1.1"/>`
    );
  }

  const fBot = proj(fMax, 0, zMin);
  const fTop = proj(fMax, 0, zMax);
  const rTop = proj(fMin, 0, zMax);
  parts.push(
    `<line x1="${rTop[0].toFixed(1)}" y1="${rTop[1].toFixed(1)}" x2="${fTop[0].toFixed(1)}" y2="${fTop[1].toFixed(1)}" stroke="#2ebce8" stroke-width="1.8" stroke-dasharray="6,3"/>`
  );
  // Solid dot = rear croup, open ring = front chest/withers
  parts.push(`<circle cx="${rTop[0].toFixed(1)}" cy="${rTop[1].toFixed(1)}" r="3.5" fill="#2ebce8"/>`);
  parts.push(`<circle cx="${fTop[0].toFixed(1)}" cy="${fTop[1].toFixed(1)}" r="4.5" fill="none" stroke="#18a8d8" stroke-width="2"/>`);
  parts.push(`<circle cx="${fBot[0].toFixed(1)}" cy="${fBot[1].toFixed(1)}" r="2.5" fill="#53ccf4"/>`);
}

function drawIsoTileAndArrow(parts, mode, cx, cy, tileHalf = 98, arrowLen = 106) {
  const d0 = isoProject(mode, cx, cy, -tileHalf, -tileHalf * 0.55, 0);
  const d1 = isoProject(mode, cx, cy, tileHalf, -tileHalf * 0.55, 0);
  const d2 = isoProject(mode, cx, cy, tileHalf, tileHalf * 0.55, 0);
  const d3 = isoProject(mode, cx, cy, -tileHalf, tileHalf * 0.55, 0);
  parts.push(
    `<polygon points="${pt(d0)} ${pt(d1)} ${pt(d2)} ${pt(d3)}" fill="none" stroke="#b3ebfc" stroke-width="1.3"/>`
  );

  for (const sOff of [-15, 15]) {
    const a = isoProject(mode, cx, cy, -arrowLen * 0.85, sOff, 0);
    const b = isoProject(mode, cx, cy, arrowLen * 0.85, sOff, 0);
    parts.push(
      `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#84dcf8" stroke-width="1.1" stroke-dasharray="3,4"/>`
    );
  }

  const aStart = isoProject(mode, cx, cy, -arrowLen, 0, 0);
  const aEnd = isoProject(mode, cx, cy, arrowLen, 0, 0);
  parts.push(
    `<line x1="${aStart[0].toFixed(1)}" y1="${aStart[1].toFixed(1)}" x2="${aEnd[0].toFixed(1)}" y2="${aEnd[1].toFixed(1)}" stroke="#1db4e6" stroke-width="2.2"/>`
  );

  const headL = isoProject(mode, cx, cy, arrowLen - 17, -10, 0);
  const headR = isoProject(mode, cx, cy, arrowLen - 17, 10, 0);
  parts.push(`<polygon points="${pt(aEnd)} ${pt(headL)} ${pt(headR)}" fill="#1db4e6"/>`);
}

async function generateLocoGuide(mode, outPath, opts = {}) {
  const { fHalf = 52, sHalf = 16, zHeight = 114, lifts = [0, 0, 0, 0, 0, 0, 0, 0], tileHalf = 98, arrowLen = 106 } = opts;
  const parts = [
    `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
  ];
  for (let i = 0; i < 8; i++) {
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    const cx = c * CW + CW * 0.5;
    const cy = r * CH + CH * 0.72;
    drawIsoTileAndArrow(parts, mode, cx, cy, tileHalf, arrowLen);
    drawWireBox(parts, mode, cx, cy, -fHalf, fHalf, -sHalf, sHalf, lifts[i], lifts[i] + zHeight, 0);
  }
  parts.push('</svg>');
  await sharp(Buffer.from(parts.join(''))).png().toFile(outPath);
  console.log('Wrote', outPath);
}

async function generateJumpGuide(mode, outPath) {
  const stages = [
    { fShift: -12, lift: 0, pitchDeg: 4 },
    { fShift: -6, lift: 8, pitchDeg: 20 },
    { fShift: -2, lift: 22, pitchDeg: 32 },
    { fShift: 0, lift: 34, pitchDeg: 20 },
    { fShift: 2, lift: 40, pitchDeg: 0 },
    { fShift: 6, lift: 28, pitchDeg: -22 },
    { fShift: 10, lift: 10, pitchDeg: -16 },
    { fShift: 12, lift: 0, pitchDeg: -2 },
  ];

  const parts = [
    `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
  ];
  for (let i = 0; i < 8; i++) {
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    const cx = c * CW + CW * 0.5;
    const cy = r * CH + CH * 0.76;
    const st = stages[i];

    drawIsoTileAndArrow(parts, mode, cx, cy, 98, 106);

    const railA = isoProject(mode, cx, cy, 0, -52, 0);
    const railB = isoProject(mode, cx, cy, 0, 52, 0);
    parts.push(
      `<line x1="${railA[0].toFixed(1)}" y1="${railA[1].toFixed(1)}" x2="${railB[0].toFixed(1)}" y2="${railB[1].toFixed(1)}" stroke="#18a8d8" stroke-width="1.6" stroke-dasharray="5,3"/>`
    );

    drawWireBox(
      parts,
      mode,
      cx,
      cy,
      -48 + st.fShift,
      48 + st.fShift,
      -15,
      15,
      st.lift,
      st.lift + 98,
      (st.pitchDeg * Math.PI) / 180
    );
  }
  parts.push('</svg>');
  await sharp(Buffer.from(parts.join(''))).png().toFile(outPath);
  console.log('Wrote', outPath);
}

// Standing/locomotion guides (walk, trot, canter)
await generateLocoGuide('front_se', path.join(outDir, 'iso_guide_front_loco_4x2.png'));
await generateLocoGuide('back_ne', path.join(outDir, 'iso_guide_back_walk_4x2.png'));

// Low-profile stretched Derby gallop guides (flat horizontal racing neck envelope + coiled/extended flight lift)
const gallopLifts = [12, 4, 0, 0, 0, 4, 14, 8];
await generateLocoGuide('front_se', path.join(outDir, 'iso_guide_front_gallop_4x2.png'), {
  fHalf: 62,
  sHalf: 15,
  zHeight: 78,
  lifts: gallopLifts,
  tileHalf: 104,
  arrowLen: 112,
});
await generateLocoGuide('back_ne', path.join(outDir, 'iso_guide_back_gallop_4x2.png'), {
  fHalf: 62,
  sHalf: 15,
  zHeight: 78,
  lifts: gallopLifts,
  tileHalf: 104,
  arrowLen: 112,
});

// 8-stage jumping guides
await generateJumpGuide('front_se', path.join(outDir, 'iso_guide_front_jump_4x2.png'));
await generateJumpGuide('back_ne', path.join(outDir, 'iso_guide_back_jump_4x2.png'));

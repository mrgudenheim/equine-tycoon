import type { ScreenPoint } from './isoMath';
import {
  STORYBOOK_INK_DARK,
  STORYBOOK_INK_PRIMARY,
  STORYBOOK_INK_SOFT,
  STORYBOOK_SHADOW_GRASS,
  STORYBOOK_SHADOW_NEUTRAL,
} from './storybookPalette';

/**
 * Shared Storybook Botanical Ligne Claire / Style A visual grammar constants and helpers.
 * Uses fine warm-sepia ink, hue-shifted painterly cel shading, and soft olive ground shadows.
 */
export const STYLE_A_INK_OUTER = STORYBOOK_INK_PRIMARY;
export const STYLE_A_INK_INNER = STORYBOOK_INK_DARK;
export const STYLE_A_INK_SOFT = STORYBOOK_INK_SOFT;
export const STYLE_A_SHADOW_GRASS = STORYBOOK_SHADOW_GRASS;
export const STYLE_A_SHADOW_NEUTRAL = STORYBOOK_SHADOW_NEUTRAL;

export interface StyleACelRamp {
  hi: string;
  base: string;
  shadow: string;
  deep: string;
}

const celShiftCache = new Map<string, string>();
const celRampCache = new Map<string, StyleACelRamp>();

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/**
 * Hue-shifted cel tinting:
 * - Positive `delta` shifts warm toward golden upper-left sunlight (+R/+G slightly ahead of +B).
 * - Negative `delta` shifts cool/rich toward deep shadow core (-R slightly ahead of -B).
 */
export function celShiftHex(hex: string, delta: number): string {
  const key = `${hex}:${delta}`;
  const cached = celShiftCache.get(key);
  if (cached) return cached;

  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;

  let nr: number;
  let ng: number;
  let nb: number;
  if (delta >= 0) {
    nr = clampByte(r + delta * 1.08);
    ng = clampByte(g + delta * 1.0);
    nb = clampByte(b + delta * 0.72);
  } else {
    nr = clampByte(r + delta * 1.08);
    ng = clampByte(g + delta * 1.02);
    nb = clampByte(b + delta * 0.84);
  }
  const out = `#${((nr << 16) | (ng << 8) | nb).toString(16).padStart(6, '0')}`;
  if (celShiftCache.size < 2048) celShiftCache.set(key, out);
  return out;
}

/**
 * Return a cached 4-step Style A cel ramp (`hi`, `base`, `shadow`, `deep`) for any base hex color.
 */
export function styleACelRamp(baseHex: string): StyleACelRamp {
  const cached = celRampCache.get(baseHex);
  if (cached) return cached;
  const ramp: StyleACelRamp = {
    hi: celShiftHex(baseHex, 24),
    base: baseHex,
    shadow: celShiftHex(baseHex, -22),
    deep: celShiftHex(baseHex, -42),
  };
  if (celRampCache.size < 512) celRampCache.set(baseHex, ramp);
  return ramp;
}

/**
 * Softly fade fine interior crease lines at distant zoom so outer silhouettes stay razor-clean.
 */
export function styleAInnerAlpha(zoom: number): number {
  if (zoom >= 0.95) return 1;
  if (zoom <= 0.55) return 0.35;
  return 0.35 + ((zoom - 0.55) / 0.4) * 0.65;
}

/**
 * Draw a grounded lower-right directional Style A cast shadow ellipse anchored cleanly to a base point.
 */
export function drawStyleAEllipseShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  onGrass = true,
  shiftX = 2.2,
  shiftY = 1.0
): void {
  ctx.save();
  ctx.fillStyle = onGrass ? STYLE_A_SHADOW_GRASS : STYLE_A_SHADOW_NEUTRAL;
  ctx.beginPath();
  ctx.ellipse(cx + shiftX, cy + shiftY, rx, ry, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw a grounded lower-right directional cast shadow polygon projected from a 3D footprint height `castH`.
 */
export function drawStyleAProjectedShadow(
  ctx: CanvasRenderingContext2D,
  baseCorners: ScreenPoint[],
  castH: number,
  onGrass = true
): void {
  if (baseCorners.length < 3 || castH <= 0) return;
  const dx = castH * 0.55;
  const dy = castH * 0.24;
  ctx.save();
  ctx.fillStyle = onGrass ? STYLE_A_SHADOW_GRASS : STYLE_A_SHADOW_NEUTRAL;
  ctx.beginPath();
  // Footprint shifted along lower-right sun vector merged softly around base
  const p0 = baseCorners[0];
  ctx.moveTo(p0.sx + dx, p0.sy + dy);
  for (let i = 1; i < baseCorners.length; i++) {
    ctx.lineTo(baseCorners[i].sx + dx, baseCorners[i].sy + dy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draw a Style A cel-shaded vertical cylinder (e.g., water buckets, troughs, bollards, pillars, barrels)
 * with warm sunlit left side, cool shaded right side, crisp espresso ink contour, and elliptical top rim.
 */
export function drawStyleACylinder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  radiusX: number,
  radiusY: number,
  height: number,
  baseHex: string,
  topHex?: string,
  outlineWidth = 1.3
): void {
  const ramp = styleACelRamp(baseHex);
  const topY = baseY - height;

  // Main cylindrical body with 3-step cel gradient
  const grad = ctx.createLinearGradient(cx - radiusX, topY, cx + radiusX, topY);
  grad.addColorStop(0, ramp.hi);
  grad.addColorStop(0.45, ramp.base);
  grad.addColorStop(0.82, ramp.shadow);
  grad.addColorStop(1, ramp.deep);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - radiusX, topY);
  ctx.lineTo(cx - radiusX, baseY);
  ctx.ellipse(cx, baseY, radiusX, radiusY, 0, Math.PI, 0, true);
  ctx.lineTo(cx + radiusX, topY);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle vertical specular highlight band on upper-left quadrant
  ctx.fillStyle = 'rgba(255, 250, 236, 0.28)';
  ctx.fillRect(cx - radiusX * 0.62, topY + 0.5, Math.max(1.1, radiusX * 0.26), Math.max(1, height - 1));

  // Outer silhouette ink contour along left, bottom arc, and right
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = outlineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - radiusX, topY);
  ctx.lineTo(cx - radiusX, baseY);
  ctx.ellipse(cx, baseY, radiusX, radiusY, 0, Math.PI, 0, true);
  ctx.lineTo(cx + radiusX, topY);
  ctx.stroke();

  // Elliptical top cap
  ctx.beginPath();
  ctx.ellipse(cx, topY, radiusX, radiusY, 0, 0, Math.PI * 2);
  ctx.fillStyle = topHex ?? ramp.hi;
  ctx.fill();
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = outlineWidth * 0.92;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a Style A sculpted cel-shaded foliage puff cluster with warm sunlit crown,
 * cool deep shadow crescent, internal leaf tuck crease, and warm espresso outer ink.
 */
export function drawStyleAFoliagePuff(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  baseHex: string,
  outlineWidth = 1.45
): void {
  const ramp = styleACelRamp(baseHex);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = ramp.base;
  ctx.fill();

  // Clip interior cel shadow & highlight crescents cleanly inside the puff
  ctx.save();
  ctx.clip();

  // Cool core shadow along lower-right underside
  ctx.fillStyle = ramp.shadow;
  ctx.beginPath();
  ctx.ellipse(cx + rx * 0.26, cy + ry * 0.28, rx * 0.96, ry * 0.88, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm sunlit highlight cap on upper-left crown
  ctx.fillStyle = ramp.hi;
  ctx.beginPath();
  ctx.ellipse(cx - rx * 0.24, cy - ry * 0.28, rx * 0.68, ry * 0.56, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Crisp espresso outer contour
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = outlineWidth;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a sculpted Style A tapered limb / capsule with outer espresso ink contour,
 * base fill, and optional sunlit upper highlight (replaces flat stick-stroke limbs!).
 */
export function drawStyleACapsuleLimb(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r0: number,
  r1: number,
  fillHex: string,
  outlineWidth = 1.15
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) return;
  const ang = Math.atan2(dy, dx);
  const nx = -dy / len;
  const ny = dx / len;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0 + nx * r0, y0 + ny * r0);
  ctx.lineTo(x1 + nx * r1, y1 + ny * r1);
  ctx.arc(x1, y1, r1, ang + Math.PI * 0.5, ang - Math.PI * 0.5, true);
  ctx.lineTo(x0 - nx * r0, y0 - ny * r0);
  ctx.arc(x0, y0, r0, ang - Math.PI * 0.5, ang + Math.PI * 0.5, true);
  ctx.closePath();

  ctx.fillStyle = fillHex;
  ctx.fill();
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = outlineWidth;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

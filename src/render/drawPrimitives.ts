import { BIOME_DEFS } from '../sim/config';
import type { BiomeId, EdgeType, Rotation, SurfaceType, TileCoord, TileObjectType } from '../sim/types';
import { getTilePolygon, vertexToIso, type ScreenPoint } from './isoMath';
import {
  STYLE_A_INK_INNER,
  STYLE_A_INK_OUTER,
  STYLE_A_SHADOW_GRASS,
  STYLE_A_SHADOW_NEUTRAL,
  celShiftHex,
  drawStyleACylinder,
  drawStyleAEllipseShadow,
  drawStyleAFoliagePuff,
} from './styleA';

const SHADE_HEX_CACHE = new Map<string, Map<number, string>>();

function shadeHex(hex: string, delta: number): string {
  let byDelta = SHADE_HEX_CACHE.get(hex);
  if (!byDelta) {
    byDelta = new Map<number, string>();
    SHADE_HEX_CACHE.set(hex, byDelta);
  }
  const cached = byDelta.get(delta);
  if (cached !== undefined) return cached;
  const num = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + delta));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + delta));
  const b = Math.max(0, Math.min(255, (num & 255) + delta));
  const res = `rgb(${r}, ${g}, ${b})`;
  byDelta.set(delta, res);
  return res;
}

const TALL_GRASS_TUFTS: readonly [number, number][] = [
  [-9, 0],
  [6, 2],
  [-2, -3],
  [10, -2],
  [-5, 4],
];

const BIOME_TALL_GRASS_PALETTE: Record<
  BiomeId,
  { medium: string; tall: string; oliveTip: string }
> = {
  meadow: { medium: '#437d27', tall: '#2c5c19', oliveTip: '#89964f' },
  bluegrass: { medium: '#357332', tall: '#1e4f21', oliveTip: '#7d9458' },
  alpine: { medium: '#3f7340', tall: '#254f28', oliveTip: '#849464' },
  coastal: { medium: '#457a3c', tall: '#2a5926', oliveTip: '#929e62' },
  autumn: { medium: '#647328', tall: '#4a5219', oliveTip: '#a38948' },
  desert: { medium: '#8a8244', tall: '#695e28', oliveTip: '#bfb06e' },
  tuscany: { medium: '#6e8238', tall: '#4f6124', oliveTip: '#c7b161' },
  highlands: { medium: '#446134', tall: '#2d4521', oliveTip: '#8d5ea8' },
  sakura: { medium: '#438a3b', tall: '#2a6326', oliveTip: '#e8a2bc' },
  iceland: { medium: '#4e7a2b', tall: '#34571a', oliveTip: '#95b557' },
};

/**
 * Draw all visible medium-tall (58..80) and very-tall (>80) grass tufts across the entire viewport
 * in at most 3 batched Canvas 2D stroke calls: sparse short medium V-tufts, denser arching deep-green
 * overgrown blades, and slender flat-cap wispy olive-tan leaning tips (with zoom-based LOD).
 */
export function drawBatchedTallGrass(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  tiers: Uint8Array,
  phases: Uint8Array,
  count: number,
  timeSec: number,
  zoom: number,
  biome: BiomeId = 'meadow'
): void {
  if (count <= 0) return;
  const palette = BIOME_TALL_GRASS_PALETTE[biome] ?? BIOME_TALL_GRASS_PALETTE.meadow;
  const sway0 = Math.sin(timeSec * 2) * 1.15;
  const sway1 = Math.sin(timeSec * 2 + 1.8) * 1.15;

  const medTufts = zoom >= 0.85 ? 3 : 2;
  const tallTufts = zoom >= 0.85 ? 5 : zoom >= 0.58 ? 4 : 3;
  const detailedArch = zoom >= 0.58;

  let hasMedium = false;
  let hasTall = false;
  for (let t = 0; t < count; t++) {
    if (tiers[t] === 1) hasMedium = true;
    else hasTall = true;
    if (hasMedium && hasTall) break;
  }

  // Pass A: Medium tall grass (sparse, tidy-shaggy short green V-tufts)
  if (hasMedium) {
    ctx.strokeStyle = palette.medium;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let t = 0; t < count; t++) {
      if (tiers[t] !== 1) continue;
      const cx = xs[t];
      const cy = ys[t];
      const sway = (phases[t] === 0 ? sway0 : sway1) * 0.65;
      for (let i = 0; i < medTufts; i++) {
        const tuft = TALL_GRASS_TUFTS[i];
        const bx = cx + tuft[0];
        const by = cy + tuft[1];
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - 1.3 + sway, by - 4.4);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 1.3 + sway, by - 3.9);
      }
    }
    ctx.stroke();
  }

  // Pass B & C: Very tall / overgrown wild grass (arching deep-green blades + slender olive-tan tips)
  if (hasTall) {
    ctx.strokeStyle = palette.tall;
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    for (let t = 0; t < count; t++) {
      if (tiers[t] !== 2) continue;
      const cx = xs[t];
      const cy = ys[t];
      const sway = (phases[t] === 0 ? sway0 : sway1) * 1.45;
      for (let i = 0; i < tallTufts; i++) {
        const tuft = TALL_GRASS_TUFTS[i];
        const bx = cx + tuft[0];
        const by = cy + tuft[1];
        if (detailedArch) {
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(bx - 1.4 + sway * 0.4, by - 5.0, bx - 3.2 + sway, by - 8.6);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + sway * 0.8, by - 7.2);
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(bx + 1.4 + sway * 0.4, by - 4.8, bx + 3.1 + sway, by - 8.0);
        } else {
          ctx.moveTo(bx, by);
          ctx.lineTo(bx - 3.0 + sway, by - 8.4);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + 3.0 + sway, by - 7.8);
        }
      }
    }
    ctx.stroke();

    // Slender flat-cap wispy olive-tan blade tips bending gently with the breeze
    ctx.strokeStyle = palette.oliveTip;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    const tipTufts = detailedArch ? tallTufts : 2;
    for (let t = 0; t < count; t++) {
      if (tiers[t] !== 2) continue;
      const cx = xs[t];
      const cy = ys[t];
      const sway = (phases[t] === 0 ? sway0 : sway1) * 1.65;
      for (let i = 0; i < tipTufts; i++) {
        const tuft = TALL_GRASS_TUFTS[i];
        const bx = cx + tuft[0];
        const by = cy + tuft[1];
        const mx = bx + sway * 0.8;
        const my = by - 7.0;
        const bend = i % 2 === 0 ? 2.6 : -2.2;
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + bend + sway * 0.5, my - 3.4);
      }
    }
    ctx.stroke();
  }
}

const SURFACE_BASE_COLORS: Record<SurfaceType, string> = {
  grass: '#68a642',
  dirt: '#9c7750',
  sand: '#dbc186',
  fiber_sand: '#e8dec5',
  bridle_trail: '#94714c',
  wood_bridge: '#9c7042',
  track_dirt: '#b57f4e',
  track_turf: '#469640',
  water: '#3d96c4',
  path_gravel: '#bdb3a1',
  path_cobble: '#9e9c99',
  barn_floor: '#8b7d70',
};

const BIOME_CLIFF_PALETTE: Record<
  BiomeId,
  { base: string; darkStrata: string; lightStrata: string }
> = {
  desert: { base: '#b85c38', darkStrata: '#7d3318', lightStrata: '#de9062' },
  alpine: { base: '#6f7782', darkStrata: '#434b54', lightStrata: '#a2acb8' },
  coastal: { base: '#9e9784', darkStrata: '#6e6756', lightStrata: '#ccc4ae' },
  autumn: { base: '#7d6b59', darkStrata: '#4f4134', lightStrata: '#a8947d' },
  meadow: { base: '#7c7868', darkStrata: '#524e42', lightStrata: '#a6a18f' },
  bluegrass: { base: '#7d8078', darkStrata: '#51544d', lightStrata: '#a9aea3' },
  tuscany: { base: '#baab8c', darkStrata: '#87785c', lightStrata: '#e3d8be' },
  highlands: { base: '#575a63', darkStrata: '#34363d', lightStrata: '#818591' },
  sakura: { base: '#87837a', darkStrata: '#59564f', lightStrata: '#b5b1a8' },
  iceland: { base: '#42464f', darkStrata: '#23262c', lightStrata: '#6e7582' },
};

/**
 * Draw a single isometric ground tile diamond with slope-based sunlit shading & procedural texture details.
 * Steep cliff tiles (heightSpan >= 2) render automatically as biome-styled rock cliffs (or animated
 * waterfalls when surface === 'water'), and gentle sloped water tiles (heightSpan === 1) render as flowing streams.
 */
export function drawGroundTile(
  ctx: CanvasRenderingContext2D,
  quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint],
  surface: SurfaceType,
  wx: number,
  wy: number,
  slopeShade: number,
  showGrid: boolean,
  timeSec: number,
  wear?: { grassHeight?: number; grazingHealth?: number; manure?: number; footingQuality?: number },
  biome: BiomeId = 'meadow',
  isSnowy = false,
  skipTallGrass = false,
  heightSpan = 0,
  waterFlowKind = 0,
  waterInMask = 0,
  waterOutMask = 0,
  cameraRotation: 0 | 1 | 2 | 3 = 0,
  cliffTopSide: 0 | 1 | 2 | 3 = 0,
  bridgeConnMask = 0,
  waterfallNeighborMask = 0,
  surfaceConnMask = 0
): void {
  const bDef = BIOME_DEFS[biome] ?? BIOME_DEFS.meadow;

  // 💦 Animated Waterfall (water cascading down a steep cliff face, heightSpan >= 2)
  if (surface === 'water' && heightSpan >= 2) {
    const cliffPal = BIOME_CLIFF_PALETTE[biome] ?? BIOME_CLIFF_PALETTE.meadow;
    // Wet dark rock backing along the outer flanks of the cascade
    ctx.beginPath();
    ctx.moveTo(quad[0].sx, quad[0].sy);
    ctx.lineTo(quad[1].sx, quad[1].sy);
    ctx.lineTo(quad[2].sx, quad[2].sy);
    ctx.lineTo(quad[3].sx, quad[3].sy);
    ctx.closePath();
    ctx.fillStyle = shadeHex(cliffPal.base, slopeShade - 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(26, 38, 48, 0.42)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // True 3D upper crest edge (cliffTopSide) -> matching lower plunge edge (rotation-invariant, never twists!)
    const topL = quad[cliffTopSide];
    const topR = quad[(cliffTopSide + 1) & 3];
    const botR = quad[(cliffTopSide + 2) & 3];
    const botL = quad[(cliffTopSide + 3) & 3];

    const wfX = (u: number, v: number) =>
      (1 - u) * (1 - v) * topL.sx + u * (1 - v) * topR.sx + u * v * botR.sx + (1 - u) * v * botL.sx;
    const wfY = (u: number, v: number) =>
      (1 - u) * (1 - v) * topL.sy + u * (1 - v) * topR.sy + u * v * botR.sy + (1 - u) * v * botL.sy;

    const wTop = (waterfallNeighborMask & 1) !== 0;
    const wRight = (waterfallNeighborMask & 2) !== 0;
    const wBot = (waterfallNeighborMask & 4) !== 0;
    const wLeft = (waterfallNeighborMask & 8) !== 0;
    const topIsWaterfall = (waterfallNeighborMask & 16) !== 0;
    const botIsWaterfall = (waterfallNeighborMask & 32) !== 0;

    // Detect curved diagonal cliff cascades (e.g. staggered waterfalls stepping sideways across a cliff face)
    const bendMode: 'none' | 'top_to_left' | 'top_to_right' | 'right_to_bot' | 'left_to_bot' =
      wTop && !wBot && wLeft && !wRight
        ? 'top_to_left'
        : wTop && !wBot && wRight && !wLeft
          ? 'top_to_right'
          : !wTop && wBot && wRight && !wLeft
            ? 'right_to_bot'
            : !wTop && wBot && wLeft && !wRight
              ? 'left_to_bot'
              : 'none';

    const seedPhase = (wx * 0.31 + wy * 0.17) % 1;

    if (bendMode !== 'none') {
      // Curved quarter-annulus waterfall connecting crest <-> flank or flank <-> plunge seamlessly!
      const halfPi = Math.PI * 0.5;
      const arcUV = (r: number, theta: number): [number, number] => {
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        if (bendMode === 'top_to_left') return [r * c, r * s];
        if (bendMode === 'top_to_right') return [1 - r * c, r * s];
        if (bendMode === 'right_to_bot') return [1 - r * s, 1 - r * c];
        return [r * s, 1 - r * c];
      };

      const segs = 8;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const [u, v] = arcUV(0.88, (i / segs) * halfPi);
        if (i === 0) ctx.moveTo(wfX(u, v), wfY(u, v));
        else ctx.lineTo(wfX(u, v), wfY(u, v));
      }
      for (let i = segs; i >= 0; i--) {
        const [u, v] = arcUV(0.12, (i / segs) * halfPi);
        ctx.lineTo(wfX(u, v), wfY(u, v));
      }
      ctx.closePath();
      ctx.fillStyle = shadeHex(bDef.waterHex, 16);
      ctx.fill();
      ctx.fillStyle = 'rgba(220, 246, 255, 0.28)';
      ctx.fill();

      // Animated curved whitewater foam streaks sweeping around the diagonal cliff cascade
      ctx.strokeStyle = 'rgba(242, 252, 255, 0.82)';
      ctx.lineWidth = 1.55;
      ctx.beginPath();
      const radii = [0.26, 0.44, 0.62, 0.78];
      for (let i = 0; i < radii.length; i++) {
        const r = radii[i];
        const phase = (timeSec * 2.0 + seedPhase + i * 0.27) % 1;
        for (const ph of [phase, (phase + 0.52) % 1]) {
          const t0 = Math.max(0.03, ph - 0.22);
          const t1 = Math.min(0.97, ph + 0.14);
          if (t1 <= t0 + 0.04) continue;
          const steps = 4;
          for (let s = 0; s <= steps; s++) {
            const [u, v] = arcUV(r, (t0 + ((t1 - t0) * s) / steps) * halfPi);
            if (s === 0) ctx.moveTo(wfX(u, v), wfY(u, v));
            else ctx.lineTo(wfX(u, v), wfY(u, v));
          }
        }
      }
      ctx.stroke();

      // Crest lip only when entering from top edge (not from a side waterfall!)
      if (bendMode === 'top_to_left' || bendMode === 'top_to_right') {
        if (!topIsWaterfall) {
          ctx.strokeStyle = 'rgba(245, 252, 255, 0.88)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(wfX(0.12, 0), wfY(0.12, 0));
          ctx.lineTo(wfX(0.88, 0), wfY(0.88, 0));
          ctx.stroke();
        }
      } else if (!botIsWaterfall) {
        // Bubbling splash mist at the bottom plunge when landing in a pool/stream
        ctx.fillStyle = 'rgba(242, 252, 255, 0.72)';
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const u = 0.26 + i * 0.24;
          const mx = wfX(u, 1);
          const my = wfY(u, 1);
          const pulse = 2.2 + Math.sin(timeSec * 5.2 + i * 2.1 + wx) * 0.9;
          ctx.moveTo(mx + pulse * 1.6, my);
          ctx.ellipse(mx, my - 0.5, pulse * 1.6, pulse * 0.85, 0, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      return;
    }

    // Standard straight or multi-wide rushing water curtain (merges flanks cleanly when waterfalls sit side-by-side!)
    const uMin = wLeft ? 0 : 0.12;
    const uMax = wRight ? 1 : 0.88;

    ctx.beginPath();
    ctx.moveTo(wfX(uMin, 0), wfY(uMin, 0));
    ctx.lineTo(wfX(uMax, 0), wfY(uMax, 0));
    ctx.lineTo(wfX(uMax, 1), wfY(uMax, 1));
    ctx.lineTo(wfX(uMin, 1), wfY(uMin, 1));
    ctx.closePath();
    ctx.fillStyle = shadeHex(bDef.waterHex, 16);
    ctx.fill();
    ctx.fillStyle = 'rgba(220, 246, 255, 0.28)';
    ctx.fill();

    // Animated vertical falling whitewater foam streaks (single batched stroke)
    ctx.strokeStyle = 'rgba(242, 252, 255, 0.82)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const spanU = uMax - uMin;
    for (let i = 0; i < 4; i++) {
      const u = uMin + spanU * (0.14 + i * 0.24);
      const sxTop = wfX(u, 0);
      const syTop = wfY(u, 0);
      const sxBot = wfX(u, 1);
      const syBot = wfY(u, 1);
      const phase = (timeSec * 2.1 + seedPhase + i * 0.29) % 1;
      const p0 = Math.max(0.02, phase - 0.24);
      const p1 = Math.min(0.96, phase + 0.12);
      if (p1 > p0) {
        ctx.moveTo(sxTop + (sxBot - sxTop) * p0, syTop + (syBot - syTop) * p0);
        ctx.lineTo(sxTop + (sxBot - sxTop) * p1, syTop + (syBot - syTop) * p1);
      }
      // Second staggered streak per lane for continuous cascading flow
      const phase2 = (phase + 0.52) % 1;
      const q0 = Math.max(0.02, phase2 - 0.18);
      const q1 = Math.min(0.96, phase2 + 0.1);
      if (q1 > q0) {
        ctx.moveTo(sxTop + (sxBot - sxTop) * q0, syTop + (syBot - syTop) * q0);
        ctx.lineTo(sxTop + (sxBot - sxTop) * q1, syTop + (syBot - syTop) * q1);
      }
    }
    ctx.stroke();

    // Foaming crest lip at the top edge (skipped mid-cascade or when water enters solely from side flanks)
    if (!topIsWaterfall && (wTop || (!wLeft && !wRight))) {
      ctx.strokeStyle = 'rgba(245, 252, 255, 0.88)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(wfX(uMin, 0), wfY(uMin, 0));
      ctx.lineTo(wfX(uMax, 0), wfY(uMax, 0));
      ctx.stroke();
    }

    // Bubbling splash mist along the bottom plunge edge (skipped mid-cascade when plunging into another waterfall)
    if (!botIsWaterfall) {
      ctx.fillStyle = 'rgba(242, 252, 255, 0.72)';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const u = uMin + spanU * (0.2 + i * 0.3);
        const mx = wfX(u, 1);
        const my = wfY(u, 1);
        const pulse = 2.2 + Math.sin(timeSec * 5.2 + i * 2.1 + wx) * 0.9;
        ctx.moveTo(mx + pulse * 1.6, my);
        ctx.ellipse(mx, my - 0.5, pulse * 1.6, pulse * 0.85, 0, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    return;
  }

  if (heightSpan >= 2 && surface !== 'water') {
    const cliffPal = BIOME_CLIFF_PALETTE[biome] ?? BIOME_CLIFF_PALETTE.meadow;
    const checker = (wx + wy) % 2 === 0 ? 3 : -3;
    const rockFill = shadeHex(cliffPal.base, slopeShade + checker);

    ctx.beginPath();
    ctx.moveTo(quad[0].sx, quad[0].sy);
    ctx.lineTo(quad[1].sx, quad[1].sy);
    ctx.lineTo(quad[2].sx, quad[2].sy);
    ctx.lineTo(quad[3].sx, quad[3].sy);
    ctx.closePath();
    ctx.fillStyle = rockFill;
    ctx.fill();

    // Subtle frosted snow dusting on steep rock faces during snowy winter weather
    if (isSnowy) {
      ctx.fillStyle = 'rgba(238, 246, 255, 0.30)';
      ctx.fill();
    }

    // Dark carved cliff outline
    ctx.strokeStyle = 'rgba(36, 26, 18, 0.42)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // True horizontal geological rock strata parallel to the 3D cliff crest (rotation-invariant!)
    const topL = quad[cliffTopSide];
    const topR = quad[(cliffTopSide + 1) & 3];
    const botR = quad[(cliffTopSide + 2) & 3];
    const botL = quad[(cliffTopSide + 3) & 3];
    const jitter = (((wx * 13 + wy * 7) % 5) - 2) * 0.03;
    const t1 = 0.33 + jitter;
    const t2 = 0.67 - jitter * 0.8;
    const ax1 = topL.sx + (botL.sx - topL.sx) * t1;
    const ay1 = topL.sy + (botL.sy - topL.sy) * t1;
    const bx1 = topR.sx + (botR.sx - topR.sx) * t1;
    const by1 = topR.sy + (botR.sy - topR.sy) * t1;
    const ax2 = topL.sx + (botL.sx - topL.sx) * t2;
    const ay2 = topL.sy + (botL.sy - topL.sy) * t2;
    const bx2 = topR.sx + (botR.sx - topR.sx) * t2;
    const by2 = topR.sy + (botR.sy - topR.sy) * t2;

    ctx.strokeStyle = cliffPal.darkStrata;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(ax1, ay1);
    ctx.lineTo((ax1 + bx1) * 0.5, (ay1 + by1) * 0.5 + 1.5);
    ctx.lineTo(bx1, by1);
    ctx.moveTo(ax2, ay2);
    ctx.lineTo((ax2 + bx2) * 0.5, (ay2 + by2) * 0.5 - 1.2);
    ctx.lineTo(bx2, by2);
    ctx.stroke();

    ctx.strokeStyle = cliffPal.lightStrata;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(ax1, ay1 - 1.4);
    ctx.lineTo((ax1 + bx1) * 0.5, (ay1 + by1) * 0.5 + 0.1);
    ctx.lineTo(bx1, by1 - 1.4);
    ctx.stroke();
    return;
  }

  const checker = (wx + wy) % 2 === 0 ? 3 : -3;
  const organicTint = surface === 'grass' ? (((wx * 7 + wy * 13) & 3) - 1.5) * 1.4 : 0;
  const isWaterSurface = surface === 'water' || surface === 'wood_bridge';
  const base =
    surface === 'grass'
      ? bDef.grassHex
      : surface === 'dirt'
        ? bDef.dirtHex
        : isWaterSurface
          ? bDef.waterHex
          : SURFACE_BASE_COLORS[surface];
  const overgrownShade = surface === 'grass' && (wear?.grassHeight ?? 20) > 80 ? -7 : 0;
  const fill = isWaterSurface
    ? shadeHex(
        base,
        (heightSpan === 1 ? 10 : waterFlowKind === 1 ? 5 : 0) +
          Math.round(Math.sin(timeSec * 2 + wx * 0.7 + wy * 0.5) * 7)
      )
    : shadeHex(
        base,
        Math.round(
          slopeShade +
            overgrownShade +
            organicTint +
            (surface === 'grass' ? checker : Math.round(checker * 0.5))
        )
      );

  ctx.beginPath();
  ctx.moveTo(quad[0].sx, quad[0].sy);
  ctx.lineTo(quad[1].sx, quad[1].sy);
  ctx.lineTo(quad[2].sx, quad[2].sy);
  ctx.lineTo(quad[3].sx, quad[3].sy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();

  // Soft frosted winter snow dusting across outdoor grass, dirt & bridle trails
  if (isSnowy && (surface === 'grass' || surface === 'dirt' || surface === 'bridle_trail')) {
    const snowAlpha = surface === 'grass' ? 0.56 : 0.32;
    ctx.fillStyle = `rgba(242, 248, 255, ${snowAlpha})`;
    ctx.fill();
  }

  // Stroke the tile diamond border immediately while the diamond path is active
  // (avoids accidentally re-stroking sub-paths like grass tufts, water waves, or cobble seams!)
  if (surface === 'barn_floor') {
    ctx.strokeStyle = 'rgba(52, 46, 40, 0.38)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (showGrid) {
    ctx.strokeStyle = isWaterSurface ? 'rgba(20, 60, 90, 0.25)' : 'rgba(28, 45, 20, 0.22)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else {
    // Subtle anti-seam stroke matching fill
    ctx.strokeStyle = fill;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  const cx = (quad[0].sx + quad[2].sx) * 0.5;
  const cy = (quad[0].sy + quad[2].sy) * 0.5;

  // Subtle organic turf blade texture on healthy mowed grass (breaks flat checkerboard feel)
  if (surface === 'grass' && !isSnowy && (wear?.grazingHealth ?? 100) >= 62) {
    const hHash = (wx * 19 + wy * 31) & 15;
    if (hHash < 7) {
      const ox = ((wx * 11 + wy * 5) % 15) - 7;
      const oy = ((wx * 7 + wy * 13) % 7) - 3;
      ctx.strokeStyle = hHash < 3 ? 'rgba(255, 255, 220, 0.22)' : 'rgba(26, 62, 18, 0.18)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx + ox, cy + oy + 1);
      ctx.lineTo(cx + ox - 1.3, cy + oy - 1.6);
      ctx.moveTo(cx + ox, cy + oy + 1);
      ctx.lineTo(cx + ox + 1.4, cy + oy - 1.3);
      ctx.stroke();
    }
  }

  // Grass grazing wear, shaggy overgrown tufts & manure spots
  if (surface === 'grass' && wear) {
    const ghHealth = wear.grazingHealth ?? 100;
    if (ghHealth < 62) {
      const wearAlpha = Math.min(0.62, ((62 - ghHealth) / 62) * 0.62);
      ctx.fillStyle = `rgba(145, 112, 72, ${wearAlpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!skipTallGrass) {
      const grassH = wear.grassHeight ?? 20;
      if (grassH > 58) {
        const palette = BIOME_TALL_GRASS_PALETTE[biome] ?? BIOME_TALL_GRASS_PALETTE.meadow;
        const isVeryTall = grassH > 80;
        const sway = Math.sin(timeSec * 2 + wx * 0.9 + wy * 0.7) * (isVeryTall ? 1.5 : 0.8);
        const tuftsToDraw = isVeryTall ? 5 : 3;
        ctx.strokeStyle = isVeryTall ? palette.tall : palette.medium;
        ctx.lineWidth = isVeryTall ? 1.55 : 1.1;
        ctx.beginPath();
        for (let i = 0; i < tuftsToDraw; i++) {
          const dx = TALL_GRASS_TUFTS[i][0];
          const dy = TALL_GRASS_TUFTS[i][1];
          const bx = cx + dx;
          const by = cy + dy;
          if (isVeryTall) {
            ctx.moveTo(bx, by);
            ctx.lineTo(bx - 2.5 + sway, by - 8.2);
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + sway * 1.15, by - 9.4);
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + 2.5 + sway, by - 7.6);
          } else {
            ctx.moveTo(bx, by);
            ctx.lineTo(bx - 1.3 + sway, by - 4.5);
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + 1.3 + sway, by - 4.0);
          }
        }
        ctx.stroke();
      }
    }
    if ((wear.manure ?? 0) > 42) {
      ctx.fillStyle = '#5c4124';
      ctx.beginPath();
      ctx.arc(cx - 5, cy + 2, 2.2, 0, Math.PI * 2);
      ctx.arc(cx - 2, cy + 3, 1.8, 0, Math.PI * 2);
      ctx.arc(cx + 6, cy - 1, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Surface texture accents
  if (surface === 'water') {
    if ((heightSpan === 1 || waterFlowKind === 1) && waterInMask > 0 && waterOutMask > 0) {
      // 🌊 Flowing stream: supports straight channels, 90° concentric bends, T-splits, T-merges & 4-way junctions!
      const isRapids = heightSpan === 1;
      const speed = isRapids ? 1.7 : 1.25;
      ctx.strokeStyle = isRapids ? 'rgba(238, 251, 255, 0.78)' : 'rgba(232, 248, 255, 0.66)';
      ctx.lineWidth = isRapids ? 1.35 : 1.2;
      ctx.beginPath();

      const tileOffset = (wx * 0.23 + wy * 0.19) % 1;
      const halfPi = Math.PI * 0.5;

      // Count how many distinct (in -> out) branches flow across this tile
      let branchCount = 0;
      for (let id = 0; id < 4; id++) {
        if ((waterInMask & (1 << id)) === 0) continue;
        for (let od = 0; od < 4; od++) {
          if (od !== id && (waterOutMask & (1 << od)) !== 0) branchCount++;
        }
      }

      const lanesPerBranch = branchCount <= 1 ? 3 : branchCount === 2 ? 2 : 1;
      const bendRadii =
        lanesPerBranch === 3 ? [0.27, 0.5, 0.73] : lanesPerBranch === 2 ? [0.35, 0.65] : [0.5];
      const straightLats =
        lanesPerBranch === 3 ? [-4.4, 0, 4.4] : lanesPerBranch === 2 ? [-2.8, 2.8] : [0];

      let branchIdx = 0;
      for (let id = 0; id < 4; id++) {
        if ((waterInMask & (1 << id)) === 0) continue;
        for (let od = 0; od < 4; od++) {
          if (od === id || (waterOutMask & (1 << od)) === 0) continue;

          const inSide = (id - cameraRotation + 4) & 3;
          const outSide = (od - cameraRotation + 4) & 3;
          const isBend = ((inSide + 1) & 3) === outSide || ((outSide + 1) & 3) === inSide;
          const branchPhaseOffset = branchIdx * 0.19;
          branchIdx++;

          if (isBend) {
            const innerIdx = ((inSide + 1) & 3) === outSide ? outSide : inSide;
            const inOtherIdx = inSide === innerIdx ? (inSide + 1) & 3 : inSide;
            const outOtherIdx = outSide === innerIdx ? (outSide + 1) & 3 : outSide;
            const outerIdx = (innerIdx + 2) & 3;

            const cIn = quad[innerIdx];
            const cEntry = quad[inOtherIdx];
            const cExit = quad[outOtherIdx];
            const cOut = quad[outerIdx];

            const steps = 5;
            for (let i = 0; i < bendRadii.length; i++) {
              const r = bendRadii[i];
              const phase = (timeSec * speed + tileOffset + branchPhaseOffset + i * 0.41) % 1;
              const t0 = Math.max(0.03, phase - 0.34);
              const t1 = Math.min(0.97, phase + 0.24);
              if (t1 <= t0 + 0.06) continue;
              for (let s = 0; s <= steps; s++) {
                const theta = (t0 + ((t1 - t0) * s) / steps) * halfPi;
                const u = r * Math.cos(theta);
                const v = r * Math.sin(theta);
                const omu = 1 - u;
                const omv = 1 - v;
                const sx =
                  omu * omv * cIn.sx + u * omv * cEntry.sx + omu * v * cExit.sx + u * v * cOut.sx;
                const sy =
                  omu * omv * cIn.sy + u * omv * cEntry.sy + omu * v * cExit.sy + u * v * cOut.sy;
                if (s === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
              }
            }
          } else {
            const inA = quad[inSide];
            const inB = quad[(inSide + 1) & 3];
            const outA = quad[outSide];
            const outB = quad[(outSide + 1) & 3];
            const p0x = (inA.sx + inB.sx) * 0.5;
            const p0y = (inA.sy + inB.sy) * 0.5;
            const p2x = (outA.sx + outB.sx) * 0.5;
            const p2y = (outA.sy + outB.sy) * 0.5;
            const dx = p2x - p0x;
            const dy = p2y - p0y;
            const dLen = Math.hypot(dx, dy) || 1;
            const nx = -dy / dLen;
            const ny = dx / dLen;

            for (let i = 0; i < straightLats.length; i++) {
              const lat = straightLats[i];
              const phase = (timeSec * speed + tileOffset + branchPhaseOffset + i * 0.41) % 1;
              const t0 = Math.max(0.06, phase - 0.24);
              const t1 = Math.min(0.94, phase + 0.16);
              if (t1 <= t0 + 0.04) continue;
              ctx.moveTo(p0x + dx * t0 + nx * lat, p0y + dy * t0 + ny * lat);
              ctx.lineTo(p0x + dx * t1 + nx * lat, p0y + dy * t1 + ny * lat);
            }
          }
        }
      }
      ctx.stroke();
    } else {
      const wave = Math.sin(timeSec * 2.5 + wx + wy * 1.3) * 3;
      ctx.strokeStyle = 'rgba(220, 245, 255, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 10 + wave, cy - 2);
      ctx.quadraticCurveTo(cx + wave, cy - 5, cx + 10 + wave, cy - 2);
      ctx.stroke();
    }
  } else if (surface === 'path_cobble') {
    // Beveled 2:1 isometric cobblestones aligned cleanly along tile quad vectors
    const q0 = quad[0];
    const q1 = quad[1];
    const q2 = quad[2];
    const q3 = quad[3];
    const cX = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
    const cY = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy;

    // 4 staggered stone paver blocks with subtle warm/cool tone & sunlit top-left bevels
    const stones: [number, number, number, number, string][] = [
      [0.06, 0.06, 0.48, 0.46, 'rgba(255, 252, 244, 0.14)'],
      [0.54, 0.06, 0.94, 0.46, 'rgba(62, 58, 52, 0.10)'],
      [0.06, 0.54, 0.42, 0.94, 'rgba(62, 58, 52, 0.09)'],
      [0.48, 0.54, 0.94, 0.94, 'rgba(255, 250, 240, 0.12)'],
    ];
    for (const [u0, v0, u1, v1, tint] of stones) {
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.moveTo(cX(u0, v0), cY(u0, v0));
      ctx.lineTo(cX(u1, v0), cY(u1, v0));
      ctx.lineTo(cX(u1, v1), cY(u1, v1));
      ctx.lineTo(cX(u0, v1), cY(u0, v1));
      ctx.closePath();
      ctx.fill();
    }
    // Mortar seams + subtle sunlit upper bevels
    ctx.strokeStyle = 'rgba(55, 52, 48, 0.36)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(cX(0.5, 0.02), cY(0.5, 0.02));
    ctx.lineTo(cX(0.5, 0.5), cY(0.5, 0.5));
    ctx.moveTo(cX(0.45, 0.5), cY(0.45, 0.5));
    ctx.lineTo(cX(0.45, 0.98), cY(0.45, 0.98));
    ctx.moveTo(cX(0.02, 0.5), cY(0.02, 0.5));
    ctx.lineTo(cX(0.98, 0.5), cY(0.98, 0.5));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 252, 245, 0.28)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(cX(0.08, 0.54), cY(0.08, 0.54));
    ctx.lineTo(cX(0.92, 0.54), cY(0.92, 0.54));
    ctx.stroke();
  } else if (surface === 'path_gravel') {
    // Crushed estate gravel walkway with recessed edge curbs & world-locked multi-tone limestone aggregate
    const q0 = quad[0], q1 = quad[1], q2 = quad[2], q3 = quad[3];
    const gX = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
    const gY = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy;
    const wUV = (wu: number, wv: number): [number, number] =>
      cameraRotation === 0
        ? [wu, wv]
        : cameraRotation === 1
          ? [wv, 1 - wu]
          : cameraRotation === 2
            ? [1 - wu, 1 - wv]
            : [1 - wv, wu];

    // Subtle recessed stone/compacted verge along every open non-path border
    const drawGravelCurb = (side: 0 | 1 | 2 | 3) => {
      const m = 0.085;
      const pts: [number, number][] =
        side === 0
          ? [[0, 0], [1, 0], [1, m], [0, m]]
          : side === 1
            ? [[1 - m, 0], [1, 0], [1, 1], [1 - m, 1]]
            : side === 2
              ? [[0, 1 - m], [1, 1 - m], [1, 1], [0, 1]]
              : [[0, 0], [m, 0], [m, 1], [0, 1]];
      ctx.fillStyle = side === 0 || side === 3 ? 'rgba(84, 74, 58, 0.24)' : 'rgba(66, 58, 46, 0.30)';
      ctx.beginPath();
      ctx.moveTo(gX(pts[0][0], pts[0][1]), gY(pts[0][0], pts[0][1]));
      ctx.lineTo(gX(pts[1][0], pts[1][1]), gY(pts[1][0], pts[1][1]));
      ctx.lineTo(gX(pts[2][0], pts[2][1]), gY(pts[2][0], pts[2][1]));
      ctx.lineTo(gX(pts[3][0], pts[3][1]), gY(pts[3][0], pts[3][1]));
      ctx.closePath();
      ctx.fill();

      // Subtle inner compacted shoulder highlight
      const s0 = pts[side === 0 || side === 3 ? 3 : 0];
      const s1 = pts[side === 0 || side === 3 ? 2 : 1];
      ctx.strokeStyle = 'rgba(248, 243, 232, 0.34)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(gX(s0[0], s0[1]), gY(s0[0], s0[1]));
      ctx.lineTo(gX(s1[0], s1[1]), gY(s1[0], s1[1]));
      ctx.stroke();
    };
    if ((surfaceConnMask & 1) === 0) drawGravelCurb(0);
    if ((surfaceConnMask & 2) === 0) drawGravelCurb(1);
    if ((surfaceConnMask & 4) === 0) drawGravelCurb(2);
    if ((surfaceConnMask & 8) === 0) drawGravelCurb(3);

    // Deterministic world-locked organic gravel tone washes (breaks flat diamond uniformity)
    let h = ((wx * 73856093) ^ (wy * 19349663)) >>> 0;
    const nextR = () => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return (h & 1023) / 1024;
    };

    const [wu1, wv1] = wUV(0.24 + nextR() * 0.25, 0.24 + nextR() * 0.25);
    const [wu2, wv2] = wUV(0.52 + nextR() * 0.24, 0.50 + nextR() * 0.24);
    ctx.fillStyle = 'rgba(246, 240, 226, 0.14)';
    ctx.beginPath();
    ctx.ellipse(gX(wu1, wv1), gY(wu1, wv1), 8.5, 4.0, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(88, 78, 64, 0.11)';
    ctx.beginPath();
    ctx.ellipse(gX(wu2, wv2), gY(wu2, wv2), 7.8, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Fine multi-tone crushed gravel pebbles scattered evenly across the full tile (zero repeating stamps!)
    ctx.fillStyle = 'rgba(78, 70, 58, 0.34)';
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const [u, v] = wUV(0.11 + nextR() * 0.78, 0.11 + nextR() * 0.78);
      const px = gX(u, v), py = gY(u, v);
      const r = 0.85 + nextR() * 0.65;
      ctx.moveTo(px + r, py);
      ctx.ellipse(px, py, r, r * 0.55, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = 'rgba(130, 118, 100, 0.34)';
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const [u, v] = wUV(0.12 + nextR() * 0.76, 0.12 + nextR() * 0.76);
      const px = gX(u, v), py = gY(u, v);
      const r = 1.0 + nextR() * 0.55;
      ctx.moveTo(px + r, py);
      ctx.ellipse(px, py, r, r * 0.52, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = 'rgba(252, 247, 236, 0.48)';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const [u, v] = wUV(0.12 + nextR() * 0.76, 0.12 + nextR() * 0.76);
      const px = gX(u, v), py = gY(u, v);
      const r = 0.75 + nextR() * 0.55;
      ctx.moveTo(px + r, py);
      ctx.ellipse(px, py, r, r * 0.54, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  } else if (surface === 'barn_floor') {
    // Isometric wood/stone barn aisle plank seams
    ctx.strokeStyle = 'rgba(42, 34, 26, 0.24)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (const t of [0.33, 0.67]) {
      ctx.moveTo(quad[0].sx + (quad[3].sx - quad[0].sx) * t, quad[0].sy + (quad[3].sy - quad[0].sy) * t);
      ctx.lineTo(quad[1].sx + (quad[2].sx - quad[1].sx) * t, quad[1].sy + (quad[2].sy - quad[1].sy) * t);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 245, 225, 0.08)';
    ctx.fillRect(cx - 6, cy - 2, 12, 3.5);
  } else if (surface === 'sand' || surface === 'fiber_sand') {
    // Groomed arena harrow lines parallel to the 2:1 isometric axis + fine sand/fiber grain
    const isFiber = surface === 'fiber_sand';
    ctx.strokeStyle = isFiber ? 'rgba(150, 138, 114, 0.22)' : 'rgba(168, 134, 72, 0.26)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (const t of [0.25, 0.5, 0.75]) {
      ctx.moveTo(quad[0].sx + (quad[3].sx - quad[0].sx) * t, quad[0].sy + (quad[3].sy - quad[0].sy) * t);
      ctx.lineTo(quad[1].sx + (quad[2].sx - quad[1].sx) * t, quad[1].sy + (quad[2].sy - quad[1].sy) * t);
    }
    ctx.stroke();
    // Subtle sunlit sand/fiber sparkles
    ctx.fillStyle = isFiber ? 'rgba(255, 255, 255, 0.36)' : 'rgba(255, 244, 210, 0.32)';
    ctx.fillRect(cx - 8, cy - 2, 2.2, 1.2);
    ctx.fillRect(cx + 5, cy + 1.5, 2.2, 1.2);
    ctx.fillRect(cx - 1, cy + 4, 1.8, 1.1);
    if ((wear?.footingQuality ?? 100) < 65) {
      // Visible rutted hoof tracks when arena needs dragging
      ctx.strokeStyle = 'rgba(120, 92, 48, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 2);
      ctx.lineTo(cx + 8, cy + 3);
      ctx.moveTo(cx - 7, cy + 4);
      ctx.lineTo(cx + 9, cy - 2);
      ctx.stroke();
    }
  } else if (surface === 'bridle_trail' || surface === 'dirt') {
    // Organic packed-earth bridle trail & paddock dirt with soft grassy/loam verges, worn tracks & woodchip grain
    const q0 = quad[0], q1 = quad[1], q2 = quad[2], q3 = quad[3];
    const tX = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
    const tY = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy;
    const wUV = (wu: number, wv: number): [number, number] =>
      cameraRotation === 0
        ? [wu, wv]
        : cameraRotation === 1
          ? [wv, 1 - wu]
          : cameraRotation === 2
            ? [1 - wu, 1 - wv]
            : [1 - wv, wu];

    let h = ((wx * 83492791) ^ (wy * 297121507)) >>> 0;
    const nextR = () => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return (h & 1023) / 1024;
    };

    const isTrail = surface === 'bridle_trail';
    const c0 = (surfaceConnMask & 1) !== 0; // TR (v=0)
    const c1 = (surfaceConnMask & 2) !== 0; // BR (u=1)
    const c2 = (surfaceConnMask & 4) !== 0; // BL (v=1)
    const c3 = (surfaceConnMask & 8) !== 0; // TL (u=0)

    // 1. Soft worn earth & grassy verge along every open edge bordering grass/non-trail
    if (isTrail) {
      const grassVergeCol = isSnowy ? 'rgba(235, 244, 252, 0.45)' : 'rgba(84, 126, 48, 0.34)';
      const drawTrailVerge = (side: 0 | 1 | 2 | 3) => {
        const m = 0.11;
        const pts: [number, number][] =
          side === 0
            ? [[0, 0], [1, 0], [1, m], [0, m]]
            : side === 1
              ? [[1 - m, 0], [1, 0], [1, 1], [1 - m, 1]]
              : side === 2
                ? [[0, 1 - m], [1, 1 - m], [1, 1], [0, 1]]
                : [[0, 0], [m, 0], [m, 1], [0, 1]];
        // Darkened damp-earth shoulder
        ctx.fillStyle = 'rgba(64, 44, 24, 0.22)';
        ctx.beginPath();
        ctx.moveTo(tX(pts[0][0], pts[0][1]), tY(pts[0][0], pts[0][1]));
        ctx.lineTo(tX(pts[1][0], pts[1][1]), tY(pts[1][0], pts[1][1]));
        ctx.lineTo(tX(pts[2][0], pts[2][1]), tY(pts[2][0], pts[2][1]));
        ctx.lineTo(tX(pts[3][0], pts[3][1]), tY(pts[3][0], pts[3][1]));
        ctx.closePath();
        ctx.fill();

        // Delicate grass blades peeking slightly onto the trail verge
        ctx.strokeStyle = grassVergeCol;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        for (const f of [0.22, 0.54, 0.82]) {
          const u = side === 0 || side === 2 ? f : side === 1 ? 0.94 : 0.06;
          const v = side === 1 || side === 3 ? f : side === 2 ? 0.94 : 0.06;
          const bx = tX(u, v), by = tY(u, v);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx - 1.2, by - 2.1);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + 1.1, by - 1.8);
        }
        ctx.stroke();
      };
      if (!c0) drawTrailVerge(0);
      if (!c1) drawTrailVerge(1);
      if (!c2) drawTrailVerge(2);
      if (!c3) drawTrailVerge(3);

      // 2. Subtle continuous worn hoof-path crown & twin packed tracks aligned to trail flow
      const alongU = (c1 || c3) && !(c0 && c2);
      const alongV = (c0 || c2) && !(c1 && c3);
      if (alongU && !alongV) {
        // Warm sunlit packed center crown along U
        ctx.fillStyle = 'rgba(206, 170, 122, 0.20)';
        ctx.beginPath();
        ctx.moveTo(tX(0, 0.34), tY(0, 0.34));
        ctx.lineTo(tX(1, 0.34), tY(1, 0.34));
        ctx.lineTo(tX(1, 0.66), tY(1, 0.66));
        ctx.lineTo(tX(0, 0.66), tY(0, 0.66));
        ctx.closePath();
        ctx.fill();
        // Twin subtle packed hoof tracks
        ctx.strokeStyle = 'rgba(72, 48, 24, 0.20)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tX(0, 0.28), tY(0, 0.28));
        ctx.lineTo(tX(1, 0.28), tY(1, 0.28));
        ctx.moveTo(tX(0, 0.72), tY(0, 0.72));
        ctx.lineTo(tX(1, 0.72), tY(1, 0.72));
        ctx.stroke();
      } else if (alongV && !alongU) {
        ctx.fillStyle = 'rgba(206, 170, 122, 0.20)';
        ctx.beginPath();
        ctx.moveTo(tX(0.34, 0), tY(0.34, 0));
        ctx.lineTo(tX(0.66, 0), tY(0.66, 0));
        ctx.lineTo(tX(0.66, 1), tY(0.66, 1));
        ctx.lineTo(tX(0.34, 1), tY(0.34, 1));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(72, 48, 24, 0.20)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tX(0.28, 0), tY(0.28, 0));
        ctx.lineTo(tX(0.28, 1), tY(0.28, 1));
        ctx.moveTo(tX(0.72, 0), tY(0.72, 0));
        ctx.lineTo(tX(0.72, 1), tY(0.72, 1));
        ctx.stroke();
      } else {
        // Junction or turn: soft sunlit central packed earth hub
        ctx.fillStyle = 'rgba(206, 170, 122, 0.18)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 13, 6.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // General Dirt surface: subtle soft loamy tonal mottling
      const [mu1, mv1] = wUV(0.28 + nextR() * 0.26, 0.28 + nextR() * 0.26);
      const [mu2, mv2] = wUV(0.50 + nextR() * 0.24, 0.50 + nextR() * 0.24);
      ctx.fillStyle = 'rgba(218, 182, 132, 0.16)';
      ctx.beginPath();
      ctx.ellipse(tX(mu1, mv1), tY(mu1, mv1), 9.5, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(72, 48, 26, 0.14)';
      ctx.beginPath();
      ctx.ellipse(tX(mu2, mv2), tY(mu2, mv2), 8.2, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. World-locked scattered woodchips, pebbles & soil grain across full tile
    ctx.fillStyle = isTrail ? 'rgba(64, 42, 20, 0.34)' : 'rgba(68, 46, 26, 0.26)';
    ctx.beginPath();
    for (let i = 0; i < (isTrail ? 6 : 5); i++) {
      const [u, v] = wUV(0.14 + nextR() * 0.72, 0.14 + nextR() * 0.72);
      const px = tX(u, v), py = tY(u, v);
      const rx = 0.9 + nextR() * 0.75;
      ctx.moveTo(px + rx, py);
      ctx.ellipse(px, py, rx, rx * 0.5, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = isTrail ? 'rgba(218, 180, 126, 0.40)' : 'rgba(224, 190, 140, 0.30)';
    ctx.beginPath();
    for (let i = 0; i < (isTrail ? 5 : 4); i++) {
      const [u, v] = wUV(0.14 + nextR() * 0.72, 0.14 + nextR() * 0.72);
      const px = tX(u, v), py = tY(u, v);
      const rx = 0.8 + nextR() * 0.65;
      ctx.moveTo(px + rx, py);
      ctx.ellipse(px, py, rx, rx * 0.48, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    if (surface === 'dirt' && (wear?.footingQuality ?? 100) < 65) {
      ctx.strokeStyle = 'rgba(82, 54, 28, 0.42)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(tX(0.2, 0.35), tY(0.2, 0.35));
      ctx.lineTo(tX(0.8, 0.45), tY(0.8, 0.45));
      ctx.moveTo(tX(0.25, 0.68), tY(0.25, 0.68));
      ctx.lineTo(tX(0.82, 0.6), tY(0.82, 0.6));
      ctx.stroke();
    }
  } else if (surface === 'wood_bridge') {
    // 🌉 3D Isometric 4-Side Hub-and-Arm Timber Bridge suspended over live water:
    // Seamlessly handles straight spans, L-corners, T-junctions, 4-way crossings, piers, 2x2 docks,
    // and grounded shoreline ramps on all 4 camera rotations!
    const q0 = quad[0];
    const q1 = quad[1];
    const q2 = quad[2];
    const q3 = quad[3];
    const bX = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
    const bY = (u: number, v: number, z = 0) =>
      (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy - z;

    const s0 = bridgeConnMask & 3;        // Top-Right (v=0, back): 0=water, 1=bridge, 2=land
    const s1 = (bridgeConnMask >> 2) & 3; // Bottom-Right (u=1, front)
    const s2 = (bridgeConnMask >> 4) & 3; // Bottom-Left (v=1, front)
    const s3 = (bridgeConnMask >> 6) & 3; // Top-Left (u=0, back)
    const diag0 = (bridgeConnMask & 256) !== 0;  // (0,0) corner
    const diag1 = (bridgeConnMask & 512) !== 0;  // (1,0) corner
    const diag2 = (bridgeConnMask & 1024) !== 0; // (1,1) corner
    const diag3 = (bridgeConnMask & 2048) !== 0; // (0,1) corner

    const m = 0.18;
    const M = 1 - m;
    const deckZ = 3.6;

    // 1. Subtle animated water ripples peeking out along open water margins
    ctx.strokeStyle = 'rgba(225, 246, 255, 0.5)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    const waveShift = Math.sin(timeSec * 2.2 + wx * 0.9 + wy * 0.7) * 0.06;
    if (s0 === 0) {
      ctx.moveTo(bX(0.24 + waveShift, 0.08), bY(0.24 + waveShift, 0.08));
      ctx.lineTo(bX(0.58 + waveShift, 0.08), bY(0.58 + waveShift, 0.08));
    }
    if (s2 === 0) {
      ctx.moveTo(bX(0.38 - waveShift, 0.92), bY(0.38 - waveShift, 0.92));
      ctx.lineTo(bX(0.74 - waveShift, 0.92), bY(0.74 - waveShift, 0.92));
    }
    if (s3 === 0) {
      ctx.moveTo(bX(0.08, 0.24 + waveShift), bY(0.08, 0.24 + waveShift));
      ctx.lineTo(bX(0.08, 0.58 + waveShift), bY(0.08, 0.58 + waveShift));
    }
    if (s1 === 0) {
      ctx.moveTo(bX(0.92, 0.38 - waveShift), bY(0.92, 0.38 - waveShift));
      ctx.lineTo(bX(0.92, 0.74 - waveShift), bY(0.92, 0.74 - waveShift));
    }
    ctx.stroke();

    // 2. Soft drop shadow cast by the raised deck onto the water below
    const fillShadowQuad = (u0: number, v0: number, u1: number, v1: number) => {
      ctx.moveTo(bX(u0, v0), bY(u0, v0, -1.2));
      ctx.lineTo(bX(u1, v0), bY(u1, v0, -1.2));
      ctx.lineTo(bX(u1, v1), bY(u1, v1, -1.2));
      ctx.lineTo(bX(u0, v1), bY(u0, v1, -1.2));
      ctx.closePath();
    };
    ctx.fillStyle = 'rgba(10, 32, 48, 0.33)';
    ctx.beginPath();
    fillShadowQuad(
      s3 === 1 ? 0 : m,
      s0 === 1 ? 0 : m,
      s1 === 1 ? 1 : Math.min(1, M + 0.08),
      s2 === 1 ? 1 : Math.min(1, M + 0.08)
    );
    ctx.fill();

    // 3. Back wooden railings (sides 0 & 3, plus inner corner 0 if L-bend) — drawn BEFORE deck & entities
    if (s0 === 0) drawBridgeSideRail(ctx, quad, 0, s3, s1, isSnowy, true);
    if (s3 === 0) drawBridgeSideRail(ctx, quad, 3, s0, s2, isSnowy, true);
    if (s3 === 1 && s0 === 1 && !diag0) {
      drawBridgeInnerCornerRail(ctx, quad, 0, isSnowy, true);
    }

    // 4. Front water pilings & 3D fascia beams on open front water sides (side 1 = BR, side 2 = BL)
    const drawFrontEdgeStructure = (side: 1 | 2, leftState: number, rightState: number) => {
      const t0 = leftState === 0 ? m : 0;
      const t1 = rightState === 0 ? M : 1;
      const zAtT = (t: number) => {
        if (leftState === 2 && t < m) return deckZ * Math.max(0, t / m);
        if (rightState === 2 && t > M) return deckZ * Math.max(0, (1 - t) / m);
        return deckZ;
      };
      const uv = (t: number): [number, number] => (side === 1 ? [M, t] : [t, M]);

      // Support pilings dipping into the water
      const pilingTs: number[] = [];
      if (leftState === 0) pilingTs.push(m + 0.04);
      else if (leftState === 1) pilingTs.push(0.18);
      else pilingTs.push(0.28);
      if (rightState === 0) pilingTs.push(M - 0.04);
      else if (rightState === 1) pilingTs.push(0.82);
      else pilingTs.push(0.72);

      ctx.strokeStyle = '#432914';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (const pt of pilingTs) {
        const [pu, pv] = uv(pt);
        ctx.moveTo(bX(pu, pv), bY(pu, pv, zAtT(pt) - 0.5));
        ctx.lineTo(bX(pu, pv), bY(pu, pv, -1.6));
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 248, 255, 0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const pt of pilingTs) {
        const [pu, pv] = uv(pt);
        const px = bX(pu, pv);
        const py = bY(pu, pv, -1.4);
        ctx.moveTo(px - 2.4, py);
        ctx.lineTo(px + 2.4, py);
      }
      ctx.stroke();

      // 3D fascia beam along the exposed edge following any shoreline ramp
      const knots: number[] = [t0];
      if (t0 < m) knots.push(m);
      if (t1 > M) knots.push(M);
      knots.push(t1);

      ctx.fillStyle = shadeHex('#623e20', slopeShade - 4);
      ctx.beginPath();
      for (let i = 0; i < knots.length; i++) {
        const [fu, fv] = uv(knots[i]);
        const z = zAtT(knots[i]);
        if (i === 0) ctx.moveTo(bX(fu, fv), bY(fu, fv, z));
        else ctx.lineTo(bX(fu, fv), bY(fu, fv, z));
      }
      for (let i = knots.length - 1; i >= 0; i--) {
        const [fu, fv] = uv(knots[i]);
        const z = Math.max(0, zAtT(knots[i]) - 3.0);
        ctx.lineTo(bX(fu, fv), bY(fu, fv, z));
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3f2612';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    };
    if (s1 === 0) drawFrontEdgeStructure(1, s0, s2);
    if (s2 === 0) drawFrontEdgeStructure(2, s3, s1);

    // 5. Timber Plank Deck (Central Hub [m..M]x[m..M] + Connected Arms + Solid 2x2 Corner Pockets)
    const deckLight = shadeHex('#b5814e', slopeShade);
    const deckAlt = shadeHex('#a37141', slopeShade);
    const fillDeckQuad = (
      u0: number,
      v0: number,
      z00: number,
      u1: number,
      v1: number,
      z10: number,
      z11: number,
      z01: number,
      color: string
    ) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(bX(u0, v0), bY(u0, v0, z00));
      ctx.lineTo(bX(u1, v0), bY(u1, v0, z10));
      ctx.lineTo(bX(u1, v1), bY(u1, v1, z11));
      ctx.lineTo(bX(u0, v1), bY(u0, v1, z01));
      ctx.closePath();
      ctx.fill();
    };

    // Determine primary plank orientation for the central hub
    const uScore = (s1 > 0 ? 1 : 0) + (s3 > 0 ? 1 : 0) + (s1 === 1 ? 1 : 0) + (s3 === 1 ? 1 : 0);
    const vScore = (s0 > 0 ? 1 : 0) + (s2 > 0 ? 1 : 0) + (s0 === 1 ? 1 : 0) + (s2 === 1 ? 1 : 0);
    const hubAlongU = uScore >= vScore;

    // Draw 4 crisp planks across the flat central hub [m..M] x [m..M]
    const hubPlanks = 4;
    for (let k = 0; k < hubPlanks; k++) {
      const a0 = m + ((M - m) * k) / hubPlanks;
      const a1 = m + ((M - m) * (k + 1)) / hubPlanks;
      const col = k % 2 === 0 ? deckLight : deckAlt;
      if (hubAlongU) {
        fillDeckQuad(a0, m, deckZ, a1, M, deckZ, deckZ, deckZ, col);
      } else {
        fillDeckQuad(m, a0, deckZ, M, a1, deckZ, deckZ, deckZ, col);
      }
    }

    // Fill solid corner pockets ONLY when forming a 2x2 wide bridge/dock (diagonal tile is also bridge)
    if (s3 === 1 && s0 === 1 && diag0) fillDeckQuad(0, 0, deckZ, m, m, deckZ, deckZ, deckZ, deckAlt);
    if (s0 === 1 && s1 === 1 && diag1) fillDeckQuad(M, 0, deckZ, 1, m, deckZ, deckZ, deckZ, deckAlt);
    if (s1 === 1 && s2 === 1 && diag2) fillDeckQuad(M, M, deckZ, 1, 1, deckZ, deckZ, deckZ, deckAlt);
    if (s2 === 1 && s3 === 1 && diag3) fillDeckQuad(0, M, deckZ, m, 1, deckZ, deckZ, deckZ, deckAlt);

    // Draw each connected arm (level at deckZ for Bridge=1, sloped ramp to 0 for Land=2!)
    const drawArm = (side: 0 | 1 | 2 | 3, state: number) => {
      if (state === 0) return;
      const zOuter = state === 2 ? 0 : deckZ;
      if (side === 0) {
        fillDeckQuad(m, 0, zOuter, M, m, zOuter, deckZ, deckZ, deckAlt);
      } else if (side === 1) {
        fillDeckQuad(M, m, deckZ, 1, M, zOuter, zOuter, deckZ, deckLight);
      } else if (side === 2) {
        fillDeckQuad(m, M, deckZ, M, 1, deckZ, zOuter, zOuter, deckLight);
      } else {
        fillDeckQuad(0, m, zOuter, m, M, deckZ, deckZ, zOuter, deckAlt);
      }
      // Grounded dark-timber abutment threshold sill where a land ramp meets dry earth
      if (state === 2) {
        ctx.fillStyle = '#5c3c20';
        ctx.beginPath();
        const sill = 0.045;
        if (side === 0) {
          ctx.moveTo(bX(m - 0.02, -0.02), bY(m - 0.02, -0.02, 0));
          ctx.lineTo(bX(M + 0.02, -0.02), bY(M + 0.02, -0.02, 0));
          ctx.lineTo(bX(M + 0.02, sill), bY(M + 0.02, sill, deckZ * (sill / m)));
          ctx.lineTo(bX(m - 0.02, sill), bY(m - 0.02, sill, deckZ * (sill / m)));
        } else if (side === 1) {
          ctx.moveTo(bX(1.02, m - 0.02), bY(1.02, m - 0.02, 0));
          ctx.lineTo(bX(1.02, M + 0.02), bY(1.02, M + 0.02, 0));
          ctx.lineTo(bX(1 - sill, M + 0.02), bY(1 - sill, M + 0.02, deckZ * (sill / m)));
          ctx.lineTo(bX(1 - sill, m - 0.02), bY(1 - sill, m - 0.02, deckZ * (sill / m)));
        } else if (side === 2) {
          ctx.moveTo(bX(m - 0.02, 1.02), bY(m - 0.02, 1.02, 0));
          ctx.lineTo(bX(M + 0.02, 1.02), bY(M + 0.02, 1.02, 0));
          ctx.lineTo(bX(M + 0.02, 1 - sill), bY(M + 0.02, 1 - sill, deckZ * (sill / m)));
          ctx.lineTo(bX(m - 0.02, 1 - sill), bY(m - 0.02, 1 - sill, deckZ * (sill / m)));
        } else {
          ctx.moveTo(bX(-0.02, m - 0.02), bY(-0.02, m - 0.02, 0));
          ctx.lineTo(bX(-0.02, M + 0.02), bY(-0.02, M + 0.02, 0));
          ctx.lineTo(bX(sill, M + 0.02), bY(sill, M + 0.02, deckZ * (sill / m)));
          ctx.lineTo(bX(sill, m - 0.02), bY(sill, m - 0.02, deckZ * (sill / m)));
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#3b2410';
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }
    };
    drawArm(0, s0);
    drawArm(3, s3);
    drawArm(1, s1);
    drawArm(2, s2);

    // Crisp dark plank seams across the central hub & arm joints
    ctx.strokeStyle = '#58371b';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    for (let k = 1; k < hubPlanks; k++) {
      const a = m + ((M - m) * k) / hubPlanks;
      if (hubAlongU) {
        ctx.moveTo(bX(a, m), bY(a, m, deckZ));
        ctx.lineTo(bX(a, M), bY(a, M, deckZ));
      } else {
        ctx.moveTo(bX(m, a), bY(m, a, deckZ));
        ctx.lineTo(bX(M, a), bY(M, a, deckZ));
      }
    }
    if (s0 > 0) {
      ctx.moveTo(bX(m, m), bY(m, m, deckZ));
      ctx.lineTo(bX(M, m), bY(M, m, deckZ));
    }
    if (s1 > 0) {
      ctx.moveTo(bX(M, m), bY(M, m, deckZ));
      ctx.lineTo(bX(M, M), bY(M, M, deckZ));
    }
    if (s2 > 0) {
      ctx.moveTo(bX(m, M), bY(m, M, deckZ));
      ctx.lineTo(bX(M, M), bY(M, M, deckZ));
    }
    if (s3 > 0) {
      ctx.moveTo(bX(m, m), bY(m, m, deckZ));
      ctx.lineTo(bX(m, M), bY(m, M, deckZ));
    }
    ctx.stroke();

    // Wooden edge curb trim along open water sides
    ctx.strokeStyle = '#754b27';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const traceCurb = (side: 0 | 1 | 2 | 3, leftState: number, rightState: number) => {
      const t0 = leftState === 0 ? m : 0;
      const t1 = rightState === 0 ? M : 1;
      const zAtT = (t: number) => {
        if (leftState === 2 && t < m) return deckZ * Math.max(0, t / m);
        if (rightState === 2 && t > M) return deckZ * Math.max(0, (1 - t) / m);
        return deckZ;
      };
      const uv = (t: number): [number, number] =>
        side === 0 ? [t, m] : side === 1 ? [M, t] : side === 2 ? [t, M] : [m, t];
      const knots: number[] = [t0];
      if (t0 < m) knots.push(m);
      if (t1 > M) knots.push(M);
      knots.push(t1);
      for (let i = 0; i < knots.length; i++) {
        const [cu, cv] = uv(knots[i]);
        if (i === 0) ctx.moveTo(bX(cu, cv), bY(cu, cv, zAtT(knots[i])));
        else ctx.lineTo(bX(cu, cv), bY(cu, cv, zAtT(knots[i])));
      }
    };
    if (s0 === 0) traceCurb(0, s3, s1);
    if (s1 === 0) traceCurb(1, s0, s2);
    if (s2 === 0) traceCurb(2, s3, s1);
    if (s3 === 0) traceCurb(3, s0, s2);
    ctx.stroke();
  } else if (surface === 'track_dirt' || surface === 'track_turf') {
    // Championship Derby Turf & Harrowed Dirt Race Track with manicured mowing/harrow stripes,
    // isometric centerline guides & crisp white inner/outer running-rail curbs!
    const q0 = quad[0], q1 = quad[1], q2 = quad[2], q3 = quad[3];
    const rX = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
    const rY = (u: number, v: number) =>
      (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy;

    const c0 = (surfaceConnMask & 1) !== 0; // TR (v=0)
    const c1 = (surfaceConnMask & 2) !== 0; // BR (u=1)
    const c2 = (surfaceConnMask & 4) !== 0; // BL (v=1)
    const c3 = (surfaceConnMask & 8) !== 0; // TL (u=0)
    const alongU = (c1 || c3) && !(c0 && c2);
    const alongV = (c0 || c2) && !(c1 && c3);
    const isTurf = surface === 'track_turf';

    const fillSubQuad = (u0: number, v0: number, u1: number, v1: number, col: string) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(rX(u0, v0), rY(u0, v0));
      ctx.lineTo(rX(u1, v0), rY(u1, v0));
      ctx.lineTo(rX(u1, v1), rY(u1, v1));
      ctx.lineTo(rX(u0, v1), rY(u0, v1));
      ctx.closePath();
      ctx.fill();
    };

    if (isTurf) {
      // Iconic Ascot / Keeneland alternating manicured velvet lawn-mower stripes!
      const lightBand = isSnowy ? 'rgba(255, 255, 255, 0.16)' : 'rgba(136, 224, 102, 0.24)';
      const darkBand = isSnowy ? 'rgba(95, 138, 105, 0.14)' : 'rgba(22, 82, 30, 0.20)';
      if (alongU && !alongV) {
        // Stripes running lengthwise along U, alternating across V
        fillSubQuad(0, 0.08, 1, 0.30, darkBand);
        fillSubQuad(0, 0.30, 1, 0.50, lightBand);
        fillSubQuad(0, 0.50, 1, 0.70, darkBand);
        fillSubQuad(0, 0.70, 1, 0.92, lightBand);
      } else if (alongV && !alongU) {
        // Stripes running lengthwise along V, alternating across U
        fillSubQuad(0.08, 0, 0.30, 1, darkBand);
        fillSubQuad(0.30, 0, 0.50, 1, lightBand);
        fillSubQuad(0.50, 0, 0.70, 1, darkBand);
        fillSubQuad(0.70, 0, 0.92, 1, lightBand);
      } else {
        // Sweeping bend tile: rich alternating checkered-emerald turf sheen
        fillSubQuad(0.06, 0.06, 0.50, 0.50, lightBand);
        fillSubQuad(0.50, 0.06, 0.94, 0.50, darkBand);
        fillSubQuad(0.06, 0.50, 0.50, 0.94, darkBand);
        fillSubQuad(0.50, 0.50, 0.94, 0.94, lightBand);
      }
    } else {
      // Championship harrowed clay-sand dirt cushion: subtle alternating graded lanes + fine harrow lines
      const hiBand = 'rgba(246, 212, 162, 0.16)';
      const loBand = 'rgba(104, 62, 26, 0.14)';
      if (alongU && !alongV) {
        fillSubQuad(0, 0.12, 1, 0.50, hiBand);
        fillSubQuad(0, 0.50, 1, 0.88, loBand);
      } else if (alongV && !alongU) {
        fillSubQuad(0.12, 0, 0.50, 1, hiBand);
        fillSubQuad(0.50, 0, 0.88, 1, loBand);
      }
      ctx.strokeStyle = 'rgba(112, 68, 30, 0.28)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (const f of [0.22, 0.40, 0.60, 0.78]) {
        if (alongV && !alongU) {
          ctx.moveTo(rX(f, 0.04), rY(f, 0.04));
          ctx.lineTo(rX(f, 0.96), rY(f, 0.96));
        } else {
          ctx.moveTo(rX(0.04, f), rY(0.04, f));
          ctx.lineTo(rX(0.96, f), rY(0.96, f));
        }
      }
      ctx.stroke();
    }

    // Subtle isometric furlong lane guide aligned strictly along the track centerline (NEVER flat screen X!)
    ctx.strokeStyle = isTurf ? 'rgba(255, 255, 255, 0.30)' : 'rgba(252, 238, 210, 0.30)';
    ctx.lineWidth = 1.05;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    if (alongU && !alongV) {
      ctx.moveTo(rX(0.06, 0.5), rY(0.06, 0.5));
      ctx.lineTo(rX(0.94, 0.5), rY(0.94, 0.5));
    } else if (alongV && !alongU) {
      ctx.moveTo(rX(0.5, 0.06), rY(0.5, 0.06));
      ctx.lineTo(rX(0.5, 0.94), rY(0.5, 0.94));
    } else {
      // Corner / bend: gentle inner curve connecting the two active sides
      const e0: [number, number] | null = c0 ? [0.5, 0] : c1 ? [1, 0.5] : c2 ? [0.5, 1] : c3 ? [0, 0.5] : null;
      const e1: [number, number] | null =
        c3 && (!e0 || e0[0] !== 0) ? [0, 0.5] :
        c2 && (!e0 || e0[1] !== 1) ? [0.5, 1] :
        c1 && (!e0 || e0[0] !== 1) ? [1, 0.5] : null;
      if (e0 && e1) {
        ctx.moveTo(rX(e0[0], e0[1]), rY(e0[0], e0[1]));
        ctx.quadraticCurveTo(rX(0.5, 0.5), rY(0.5, 0.5), rX(e1[0], e1[1]), rY(e1[0], e1[1]));
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Crisp white championship running-rail verge + spaced white rail posts along every open track edge!
    const drawTrackRailVerge = (side: 0 | 1 | 2 | 3) => {
      const inset = 0.075;
      const [uA, vA, uB, vB] =
        side === 0
          ? [0.02, inset, 0.98, inset]
          : side === 1
            ? [1 - inset, 0.02, 1 - inset, 0.98]
            : side === 2
              ? [0.02, 1 - inset, 0.98, 1 - inset]
              : [inset, 0.02, inset, 0.98];

      // Soft rail cast shadow on the turf/dirt
      ctx.strokeStyle = isTurf ? 'rgba(18, 52, 22, 0.34)' : 'rgba(68, 40, 18, 0.32)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(rX(uA, vA), rY(uA, vA) + 1.0);
      ctx.lineTo(rX(uB, vB), rY(uB, vB) + 1.0);
      ctx.stroke();

      // Raised crisp white championship running rail (3px lifted above ground)
      const railLift = 3.2;
      ctx.strokeStyle = '#d4d9de';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const f of [0.18, 0.5, 0.82]) {
        const pu = uA + (uB - uA) * f;
        const pv = vA + (vB - vA) * f;
        ctx.moveTo(rX(pu, pv), rY(pu, pv));
        ctx.lineTo(rX(pu, pv), rY(pu, pv) - railLift);
      }
      ctx.stroke();

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.85;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rX(uA, vA), rY(uA, vA) - railLift);
      ctx.lineTo(rX(uB, vB), rY(uB, vB) - railLift);
      ctx.stroke();
      ctx.lineCap = 'butt';
    };
    if (!c0) drawTrackRailVerge(0);
    if (!c3) drawTrackRailVerge(3);
    if (!c1) drawTrackRailVerge(1);
    if (!c2) drawTrackRailVerge(2);

    // Directional hoof divots / churned ruts when track needs maintenance
    if ((wear?.footingQuality ?? 100) < 65) {
      ctx.strokeStyle = isTurf ? 'rgba(72, 54, 28, 0.48)' : 'rgba(82, 48, 22, 0.48)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (alongV && !alongU) {
        ctx.moveTo(rX(0.35, 0.18), rY(0.35, 0.18));
        ctx.lineTo(rX(0.42, 0.78), rY(0.42, 0.78));
        ctx.moveTo(rX(0.65, 0.24), rY(0.65, 0.24));
        ctx.lineTo(rX(0.58, 0.82), rY(0.58, 0.82));
      } else {
        ctx.moveTo(rX(0.18, 0.35), rY(0.18, 0.35));
        ctx.lineTo(rX(0.78, 0.42), rY(0.78, 0.42));
        ctx.moveTo(rX(0.24, 0.65), rY(0.24, 0.65));
        ctx.lineTo(rX(0.82, 0.58), rY(0.82, 0.58));
      }
      ctx.stroke();
    }
  }
}

/**
 * Draw a timber railing strip along one water-facing rotated side (0=TR, 1=BR, 2=BL, 3=TL),
 * joining cleanly at corners, connecting continuously into neighboring bridges, and sloping onto land ramps.
 */
function drawBridgeSideRail(
  ctx: CanvasRenderingContext2D,
  quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint],
  side: 0 | 1 | 2 | 3,
  leftState: number,
  rightState: number,
  isSnowy: boolean,
  isBack: boolean
): void {
  const q0 = quad[0];
  const q1 = quad[1];
  const q2 = quad[2];
  const q3 = quad[3];
  const bX = (u: number, v: number) =>
    (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
  const bY = (u: number, v: number, z: number) =>
    (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy - z;

  const m = 0.18;
  const M = 1 - m;
  const deckZ = 3.6;
  const t0 = leftState === 0 ? m : 0;
  const t1 = rightState === 0 ? M : 1;
  const zAt = (t: number) => {
    if (leftState === 2 && t < m) return deckZ * Math.max(0, t / m);
    if (rightState === 2 && t > M) return deckZ * Math.max(0, (1 - t) / m);
    return deckZ;
  };
  const uv = (t: number): [number, number] =>
    side === 0 ? [t, m] : side === 1 ? [M, t] : side === 2 ? [t, M] : [m, t];

  const knots: number[] = [t0];
  if (t0 < m) knots.push(m);
  if (t1 > M) knots.push(M);
  knots.push(t1);

  const traceRail = (zOffset: number) => {
    for (let i = 0; i < knots.length; i++) {
      const [ru, rv] = uv(knots[i]);
      const z = zAt(knots[i]) + zOffset;
      if (i === 0) ctx.moveTo(bX(ru, rv), bY(ru, rv, z));
      else ctx.lineTo(bX(ru, rv), bY(ru, rv, z));
    }
  };

  // Vertical posts
  const postTs = [
    leftState === 0 ? m : leftState === 2 ? 0.03 : 0.14,
    0.5,
    rightState === 0 ? M : rightState === 2 ? 0.97 : 0.86,
  ];
  ctx.strokeStyle = isBack ? '#57361a' : '#653f20';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  for (const pt of postTs) {
    const [pu, pv] = uv(pt);
    const zBase = zAt(pt);
    const px = bX(pu, pv);
    ctx.moveTo(px, bY(pu, pv, zBase - 0.3));
    ctx.lineTo(px, bY(pu, pv, zBase + 7.8));
  }
  ctx.stroke();

  // Rail underside shadow
  ctx.strokeStyle = '#472b14';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  traceRail(3.8);
  traceRail(7.1);
  ctx.stroke();

  // Sunlit oak rail highlight
  ctx.strokeStyle = isBack ? '#8f6034' : '#a87544';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  traceRail(4.2);
  traceRail(7.5);
  ctx.stroke();

  if (isSnowy) {
    ctx.strokeStyle = 'rgba(240, 248, 255, 0.78)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    traceRail(8.0);
    ctx.stroke();
  }
}

/**
 * Draw a compact inner L-corner railing wrap connecting two perpendicular adjacent bridge rails
 * cleanly around an inner water corner post (0=top, 1=right, 2=bottom, 3=left).
 */
function drawBridgeInnerCornerRail(
  ctx: CanvasRenderingContext2D,
  quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint],
  corner: 0 | 1 | 2 | 3,
  isSnowy: boolean,
  isBack: boolean
): void {
  const q0 = quad[0];
  const q1 = quad[1];
  const q2 = quad[2];
  const q3 = quad[3];
  const bX = (u: number, v: number) =>
    (1 - u) * (1 - v) * q0.sx + u * (1 - v) * q1.sx + u * v * q2.sx + (1 - u) * v * q3.sx;
  const bY = (u: number, v: number, z: number) =>
    (1 - u) * (1 - v) * q0.sy + u * (1 - v) * q1.sy + u * v * q2.sy + (1 - u) * v * q3.sy - z;

  const m = 0.18;
  const M = 1 - m;
  const deckZ = 3.6;
  const pts: [[number, number], [number, number], [number, number]] =
    corner === 0
      ? [[0, m], [m, m], [m, 0]]
      : corner === 1
        ? [[M, 0], [M, m], [1, m]]
        : corner === 2
          ? [[1, M], [M, M], [M, 1]]
          : [[m, 1], [m, M], [0, M]];

  // Corner post
  const [cu, cv] = pts[1];
  ctx.strokeStyle = isBack ? '#57361a' : '#653f20';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(bX(cu, cv), bY(cu, cv, deckZ - 0.3));
  ctx.lineTo(bX(cu, cv), bY(cu, cv, deckZ + 7.8));
  ctx.stroke();

  const traceWrap = (zOff: number) => {
    ctx.moveTo(bX(pts[0][0], pts[0][1]), bY(pts[0][0], pts[0][1], deckZ + zOff));
    ctx.lineTo(bX(pts[1][0], pts[1][1]), bY(pts[1][0], pts[1][1], deckZ + zOff));
    ctx.lineTo(bX(pts[2][0], pts[2][1]), bY(pts[2][0], pts[2][1], deckZ + zOff));
  };
  ctx.strokeStyle = '#472b14';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  traceWrap(3.8);
  traceWrap(7.1);
  ctx.stroke();

  ctx.strokeStyle = isBack ? '#8f6034' : '#a87544';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  traceWrap(4.2);
  traceWrap(7.5);
  ctx.stroke();

  if (isSnowy) {
    ctx.strokeStyle = 'rgba(240, 248, 255, 0.78)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    traceWrap(8.0);
    ctx.stroke();
  }
}

/**
 * Draw the front-facing wooden railings & front inner-corner wraps of a wood_bridge tile in Pass 2
 * so horses, riders, staff, and guests cross cleanly BETWEEN back and front handrails.
 */
export function drawWoodBridgeFrontRail(
  ctx: CanvasRenderingContext2D,
  quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint],
  bridgeConnMask: number,
  isSnowy = false
): void {
  const s0 = bridgeConnMask & 3;
  const s1 = (bridgeConnMask >> 2) & 3;
  const s2 = (bridgeConnMask >> 4) & 3;
  const s3 = (bridgeConnMask >> 6) & 3;
  const diag1 = (bridgeConnMask & 512) !== 0;
  const diag2 = (bridgeConnMask & 1024) !== 0;
  const diag3 = (bridgeConnMask & 2048) !== 0;

  if (s0 === 1 && s1 === 1 && !diag1) drawBridgeInnerCornerRail(ctx, quad, 1, isSnowy, false);
  if (s2 === 1 && s3 === 1 && !diag3) drawBridgeInnerCornerRail(ctx, quad, 3, isSnowy, false);
  if (s1 === 0) drawBridgeSideRail(ctx, quad, 1, s0, s2, isSnowy, false);
  if (s2 === 0) drawBridgeSideRail(ctx, quad, 2, s3, s1, isSnowy, false);
  if (s1 === 1 && s2 === 1 && !diag2) drawBridgeInnerCornerRail(ctx, quad, 2, isSnowy, false);
}

/**
 * Draw RCT-style earthy island cliff walls on the two front-facing borders of the map.
 */
export function drawIslandSkirt(
  ctx: CanvasRenderingContext2D,
  p1: ScreenPoint,
  p2: ScreenPoint,
  depthPx: number,
  isRightSide: boolean,
  biome: BiomeId = 'meadow'
): void {
  const bDef = BIOME_DEFS[biome] ?? BIOME_DEFS.meadow;
  ctx.beginPath();
  ctx.moveTo(p1.sx, p1.sy);
  ctx.lineTo(p2.sx, p2.sy);
  ctx.lineTo(p2.sx, p2.sy + depthPx);
  ctx.lineTo(p1.sx, p1.sy + depthPx);
  ctx.closePath();
  ctx.fillStyle = isRightSide ? bDef.cliffRightHex : bDef.cliffLeftHex;
  ctx.fill();
  ctx.strokeStyle = '#3d2d1f';
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

export interface PortalRenderParams {
  /** Eased open amount in [0, 1] (0 = closed, 1 = fully open). */
  openAmount: number;
  /** Signed 1-tile perpendicular screen vector pointing in the swing/exterior direction. */
  perp: ScreenPoint;
  /** For sliding barn_door: whether co-linear neighbor edges at t < 0 (p1) and t > 1 (p2) are barn walls/windows. */
  hasBarnWallPrev?: boolean;
  hasBarnWallNext?: boolean;
  /** Optional hook so overhanging sliding barn door leaves & rail draw cleanly over the later-drawn neighbor wall. */
  deferToLaterNeighbor?: (side: 'prev' | 'next', drawFn: (ctx: CanvasRenderingContext2D) => void) => void;
}

/**
 * Draw an edge structure (fence, gate, barn wall, barn window, or animated carriage barn door)
 * between two exact projected isometric vertices p1 and p2.
 */
export function drawEdgeStructure(
  ctx: CanvasRenderingContext2D,
  p1: ScreenPoint,
  p2: ScreenPoint,
  type: EdgeType,
  alpha = 1,
  durability = 100,
  portal?: PortalRenderParams,
  edgeSeed = 0
): void {
  if (type === 'none') return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const ux = p2.sx - p1.sx;
  const uy = p2.sy - p1.sy;
  const isRightFacing = ux * uy < 0;
  const isBroken = durability <= 0;
  const isWorn = durability > 0 && durability < 48;
  const openAmt = portal ? Math.max(0, Math.min(1, portal.openAmount)) : 0;
  const perpX = portal?.perp.sx ?? 0;
  const perpY = portal?.perp.sy ?? 0;

  const ptOnEdge = (t: number): ScreenPoint => ({
    sx: p1.sx + ux * t,
    sy: p1.sy + uy * t,
  });

  /** Smoothly shade a vertical leaf panel from its screen-space horizontal vector (dx, dy). */
  const leafShadeDelta = (dx: number, dy: number, range: number): number => {
    const lenSq = dx * dx + dy * dy + 1;
    const norm = (dx * dy) / lenSq; // approx +0.4 sunlit left-facing, -0.4 shaded right-facing
    return Math.max(-1, Math.min(1, norm * 2.4)) * range;
  };

  if (type === 'fence_wood' || type === 'fence_white') {
    const h = 13.5;
    const isWhite = type === 'fence_white';
    const postColor = isWhite ? (isWorn ? '#d6d4c9' : '#f7f7f2') : isWorn ? '#5e4126' : '#7a502c';
    const railColor = isWhite ? (isWorn ? '#e2e0d5' : '#ffffff') : isWorn ? '#7a5430' : '#9c683a';
    const railHi = isWhite ? '#ffffff' : celShiftHex(railColor, 20);
    const stroke = isWhite ? '#4a473e' : STYLE_A_INK_OUTER;

    // Grounded lower-right Style A cast shadow along fence base & post feet
    ctx.save();
    ctx.strokeStyle = STYLE_A_SHADOW_GRASS;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p1.sx + 2.5, p1.sy + 1.1);
    ctx.lineTo(p2.sx + 2.5, p2.sy + 1.1);
    ctx.stroke();
    ctx.restore();

    // Horizontal rails (if broken, omit middle section to clearly show a gap!)
    const railFracs = isWhite ? [0.24, 0.5, 0.74, 0.94] : [0.3, 0.61, 0.9];
    ctx.lineCap = 'round';
    for (let ri = 0; ri < railFracs.length; ri++) {
      const f = railFracs[ri];
      const yOff = h * f;
      if (isBroken) {
        const mx = p1.sx + (p2.sx - p1.sx) * 0.34;
        const my = p1.sy + (p2.sy - p1.sy) * 0.34;
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy - yOff);
        ctx.lineTo(mx, my - yOff + 5);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3.6;
        ctx.stroke();
        ctx.strokeStyle = railColor;
        ctx.lineWidth = 1.9;
        ctx.stroke();
        continue;
      }
      const sag = isWorn && ri === railFracs.length - 1 ? 2.5 : 0;
      const mx = (p1.sx + p2.sx) * 0.5;
      const my = (p1.sy + p2.sy) * 0.5;
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy - yOff);
      ctx.quadraticCurveTo(mx, my - yOff + sag, p2.sx, p2.sy - yOff);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3.8;
      ctx.stroke();
      ctx.strokeStyle = isRightFacing ? celShiftHex(railColor, -12) : railColor;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      // Crisp sunlit upper rail edge highlight
      ctx.strokeStyle = railHi;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy - yOff - 0.55);
      ctx.quadraticCurveTo(mx, my - yOff + sag - 0.55, p2.sx, p2.sy - yOff - 0.55);
      ctx.stroke();
    }

    // Sculpted 3D vertical fence posts with chamfered post caps
    for (const t of isBroken ? [0, 1] : [0, 0.5, 1]) {
      const px = p1.sx + (p2.sx - p1.sx) * t;
      const py = p1.sy + (p2.sy - p1.sy) * t;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - h - 2.2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 4.8;
      ctx.stroke();
      ctx.strokeStyle = isRightFacing ? celShiftHex(postColor, -10) : postColor;
      ctx.lineWidth = 2.7;
      ctx.stroke();
      // Crisp sunlit top post cap diamond
      ctx.fillStyle = isWhite ? '#ffffff' : celShiftHex(postColor, 26);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(px, py - h - 4.0);
      ctx.lineTo(px + 2.2, py - h - 2.8);
      ctx.lineTo(px, py - h - 1.6);
      ctx.lineTo(px - 2.2, py - h - 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (isBroken) {
      const mx = (p1.sx + p2.sx) * 0.5;
      const my = (p1.sy + p2.sy) * 0.5 - h - 6;
      ctx.fillStyle = '#d93838';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', mx, my + 3);
    }
  } else if (type === 'arena_rail') {
    const h = 8;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.lineTo(p1.sx, p1.sy - h);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#9aa39d';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // Crisp top cap rail
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - h);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.strokeStyle = '#dfe6e1';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  } else if (type === 'arena_gate') {
    const h = 11;
    const leafLen = 0.44;
    const theta = openAmt * (Math.PI * 0.5);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const hL = ptOnEdge(0.06);
    const tipL: ScreenPoint = {
      sx: hL.sx + ux * (leafLen * cosT) + perpX * (leafLen * sinT),
      sy: hL.sy + uy * (leafLen * cosT) + perpY * (leafLen * sinT),
    };
    const hR = ptOnEdge(0.94);
    const tipR: ScreenPoint = {
      sx: hR.sx - ux * (leafLen * cosT) + perpX * (leafLen * sinT),
      sy: hR.sy - uy * (leafLen * cosT) + perpY * (leafLen * sinT),
    };

    const drawArenaPost = (pt: ScreenPoint) => {
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt.sx, pt.sy);
      ctx.lineTo(pt.sx, pt.sy - h - 2);
      ctx.strokeStyle = '#7c8680';
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      // Gleaming brass finial cap
      ctx.fillStyle = '#d99f2b';
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy - h - 2.6, 2.0, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawArenaLeaf = (hinge: ScreenPoint, tip: ScreenPoint) => {
      const dx = tip.sx - hinge.sx;
      const dy = tip.sy - hinge.sy;
      if (openAmt > 0.04) {
        ctx.save();
        ctx.strokeStyle = 'rgba(28, 24, 18, 0.22)';
        ctx.lineWidth = 2.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hinge.sx, hinge.sy + 0.6);
        ctx.lineTo(tip.sx, tip.sy + 0.6);
        ctx.stroke();
        ctx.restore();
      }
      const panelFill = shadeHex('#efe8d8', leafShadeDelta(dx, dy, 10));
      ctx.beginPath();
      ctx.moveTo(hinge.sx, hinge.sy - 1.2);
      ctx.lineTo(tip.sx, tip.sy - 1.2);
      ctx.lineTo(tip.sx, tip.sy - h);
      ctx.lineTo(hinge.sx, hinge.sy - h);
      ctx.closePath();
      ctx.fillStyle = panelFill;
      ctx.fill();
      ctx.strokeStyle = '#8b958e';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Mid-height molding rail
      ctx.beginPath();
      ctx.moveTo(hinge.sx, hinge.sy - h * 0.54);
      ctx.lineTo(tip.sx, tip.sy - h * 0.54);
      ctx.strokeStyle = 'rgba(130, 138, 132, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Golden brass top cap rail
      ctx.beginPath();
      ctx.moveTo(hinge.sx, hinge.sy - h);
      ctx.lineTo(tip.sx, tip.sy - h);
      ctx.strokeStyle = '#d99f2b';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Brass latch knob near the meeting tip
      const lx = hinge.sx + dx * 0.86;
      const ly = hinge.sy + dy * 0.86 - h * 0.54;
      ctx.fillStyle = '#c48a1f';
      ctx.beginPath();
      ctx.arc(lx, ly, 1.5, 0, Math.PI * 2);
      ctx.fill();
    };

    const parts: { sy: number; draw: () => void }[] = [
      { sy: p1.sy + (openAmt < 0.02 ? 0.05 : 0), draw: () => drawArenaPost(p1) },
      { sy: p2.sy + (openAmt < 0.02 ? 0.05 : 0), draw: () => drawArenaPost(p2) },
      { sy: (hL.sy + tipL.sy) * 0.5, draw: () => drawArenaLeaf(hL, tipL) },
      { sy: (hR.sy + tipR.sy) * 0.5, draw: () => drawArenaLeaf(hR, tipR) },
    ];
    parts.sort((a, b) => a.sy - b.sy);
    for (const part of parts) part.draw();
  } else if (type === 'fence_stone') {
    const h = 13.5;
    const capBot = 11.2;
    // Exact orthogonal isometric thickness vector pointing toward the back (negative screen Y)
    let tx = ux;
    let ty = -uy;
    if (ty > 0) {
      tx = -tx;
      ty = -ty;
    }
    const thickScale = 0.095; // ~3.0px X, -1.5px Y chunky 3D dry-stack wall thickness
    const halfThick = thickScale * 0.5;
    const offX = tx * thickScale;
    const offY = ty * thickScale;
    // Center the wall cleanly on the tile edge: front face at -0.5*off, back face at +0.5*off
    const fx = (t: number) => p1.sx + ux * t - offX * 0.5;
    const fy = (t: number, z = 0) => p1.sy + uy * t - offY * 0.5 - z;
    const bx = (t: number) => p1.sx + ux * t + offX * 0.5;
    const by = (t: number, z = 0) => p1.sy + uy * t + offY * 0.5 - z;

    const stoneHash = (n: number): number => {
      const s = Math.sin(edgeSeed * 19.37 + n * 73.13 + 4.19) * 43758.5453;
      return s - Math.floor(s);
    };
    const faceShift = isRightFacing ? -13 : 5;
    const endFaceShift = isRightFacing ? 5 : -13;
    const frontEndIsMax = p2.sy >= p1.sy;
    const stonePalette = ['#8f8a7f', '#9a9488', '#837f76', '#9d988d', '#7c7870', '#a39d90'];
    const capPalette = ['#c2bdb0', '#b7b2a5', '#cbc6b8', '#aea99c'];
    const mortarCol = '#47433c';
    const outlineCol = '#34312b';

    const drawWallSection = (
      tStart: number,
      tEnd: number,
      secH: number,
      withCoping: boolean,
      courseCount: number
    ) => {
      const span = tEnd - tStart;
      if (span <= 0.02) return;
      const bodyTop = withCoping ? secH - 2.3 : secH;
      const visEndT = frontEndIsMax ? tEnd : tStart;

      // Ground-contact ambient occlusion strip along the front base & visible end-cap base
      ctx.save();
      ctx.strokeStyle = 'rgba(24, 21, 16, 0.30)';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fx(tStart), fy(tStart, -0.8));
      ctx.lineTo(fx(tEnd), fy(tEnd, -0.8));
      ctx.lineTo(bx(visEndT), by(visEndT, -0.8));
      ctx.stroke();
      ctx.restore();

      // Solid mortar backing quad for the front masonry face
      ctx.beginPath();
      ctx.moveTo(fx(tStart), fy(tStart, 0));
      ctx.lineTo(fx(tEnd), fy(tEnd, 0));
      ctx.lineTo(fx(tEnd), fy(tEnd, bodyTop));
      ctx.lineTo(fx(tStart), fy(tStart, bodyTop));
      ctx.closePath();
      ctx.fillStyle = mortarCol;
      ctx.fill();

      // Staggered running-bond dry-stack fieldstone courses
      const courseH = bodyTop / courseCount;
      for (let c = 0; c < courseCount; c++) {
        const z0 = c * courseH + 0.35;
        const z1 = (c + 1) * courseH - 0.3;
        const baseBlocks = Math.max(1, Math.round((c === 0 ? 3 : c === 1 ? 4 : 3.5) * span));
        const stagger = c % 2 === 1 ? 0.45 / baseBlocks : 0;

        // Build stone joint splits along [tStart, tEnd]
        const joints: number[] = [tStart];
        for (let i = 1; i < baseBlocks; i++) {
          const jitter = (stoneHash(c * 17 + i * 5) - 0.5) * (0.28 / baseBlocks);
          const raw = tStart + span * (i / baseBlocks + stagger * 0.35 + jitter);
          if (raw > joints[joints.length - 1] + 0.07 && raw < tEnd - 0.07) {
            joints.push(raw);
          }
        }
        joints.push(tEnd);

        for (let b = 0; b < joints.length - 1; b++) {
          const a0 = joints[b] + (b === 0 ? 0.008 : 0.014);
          const a1 = joints[b + 1] - (b === joints.length - 2 ? 0.008 : 0.014);
          if (a1 <= a0 + 0.01) continue;
          const pick = Math.floor(stoneHash(c * 31 + b * 11 + 3) * stonePalette.length);
          const courseDarken = c === 0 ? -8 : c === 1 ? 0 : 5;
          const wornShift = isWorn ? -9 : 0;
          const stoneCol = shadeHex(stonePalette[pick], faceShift + courseDarken + wornShift);

          ctx.beginPath();
          ctx.moveTo(fx(a0), fy(a0, z0));
          ctx.lineTo(fx(a1), fy(a1, z0));
          ctx.lineTo(fx(a1), fy(a1, z1));
          ctx.lineTo(fx(a0), fy(a0, z1));
          ctx.closePath();
          ctx.fillStyle = stoneCol;
          ctx.fill();

          // Crisp sunlit bevel highlight along top edge of each fieldstone
          ctx.strokeStyle = isRightFacing
            ? 'rgba(230, 226, 214, 0.22)'
            : 'rgba(248, 244, 232, 0.36)';
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(fx(a0), fy(a0, z1 - 0.25));
          ctx.lineTo(fx(a1), fy(a1, z1 - 0.25));
          ctx.stroke();
        }
      }

      // Outer ink frame for the front masonry wall body
      ctx.strokeStyle = outlineCol;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(fx(tStart), fy(tStart, 0));
      ctx.lineTo(fx(tEnd), fy(tEnd, 0));
      ctx.lineTo(fx(tEnd), fy(tEnd, bodyTop));
      ctx.lineTo(fx(tStart), fy(tStart, bodyTop));
      ctx.closePath();
      ctx.stroke();

      // 3D Vertical End-Cap Masonry Face on the camera-facing end of the stone wall!
      ctx.beginPath();
      ctx.moveTo(fx(visEndT), fy(visEndT, 0));
      ctx.lineTo(bx(visEndT), by(visEndT, 0));
      ctx.lineTo(bx(visEndT), by(visEndT, bodyTop));
      ctx.lineTo(fx(visEndT), fy(visEndT, bodyTop));
      ctx.closePath();
      ctx.fillStyle = mortarCol;
      ctx.fill();

      for (let c = 0; c < courseCount; c++) {
        const z0 = c * courseH + 0.35;
        const z1 = (c + 1) * courseH - 0.3;
        const pick = Math.floor(stoneHash(c * 23 + 7) * stonePalette.length);
        const courseDarken = c === 0 ? -8 : c === 1 ? 0 : 5;
        const wornShift = isWorn ? -9 : 0;
        ctx.beginPath();
        ctx.moveTo(fx(visEndT), fy(visEndT, z0));
        ctx.lineTo(bx(visEndT), by(visEndT, z0));
        ctx.lineTo(bx(visEndT), by(visEndT, z1));
        ctx.lineTo(fx(visEndT), fy(visEndT, z1));
        ctx.closePath();
        ctx.fillStyle = shadeHex(stonePalette[pick], endFaceShift + courseDarken + wornShift);
        ctx.fill();
      }
      ctx.strokeStyle = outlineCol;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(fx(visEndT), fy(visEndT, 0));
      ctx.lineTo(bx(visEndT), by(visEndT, 0));
      ctx.lineTo(bx(visEndT), by(visEndT, bodyTop));
      ctx.lineTo(fx(visEndT), fy(visEndT, bodyTop));
      ctx.closePath();
      ctx.stroke();

      // Subtle olive-moss tuft tucked into a mortar crevice on intact walls
      if (!isBroken && stoneHash(91) > 0.42 && span > 0.35) {
        const mt = tStart + span * (0.28 + stoneHash(97) * 0.44);
        const mz = courseH * (stoneHash(101) > 0.5 ? 1 : 2);
        ctx.fillStyle = 'rgba(98, 126, 62, 0.68)';
        ctx.beginPath();
        ctx.ellipse(fx(mt), fy(mt, mz), 2.3, 1.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (withCoping) {
        // Chunky overhanging 3D weathered limestone coping stones along the wall crest!
        const capCount = Math.max(1, Math.round(3.4 * span));
        const ov = 0.14; // slight overhang beyond front & back wall face
        const ovT = halfThick * ov;
        const capStart = tStart - ovT;
        const capEnd = tEnd + ovT;
        const capSpan = capEnd - capStart;
        const cfx = (t: number) => p1.sx + ux * t - offX * (0.5 + ov);
        const cfy = (t: number, z: number) => p1.sy + uy * t - offY * (0.5 + ov) - z;
        const cbx = (t: number) => p1.sx + ux * t + offX * (0.5 + ov);
        const cby = (t: number, z: number) => p1.sy + uy * t + offY * (0.5 + ov) - z;

        // Soft cast lip shadow directly beneath overhanging coping slabs
        ctx.strokeStyle = 'rgba(28, 25, 20, 0.36)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(fx(tStart), fy(tStart, bodyTop - 0.5));
        ctx.lineTo(fx(tEnd), fy(tEnd, bodyTop - 0.5));
        ctx.stroke();

        for (let i = 0; i < capCount; i++) {
          const a0 = capStart + (capSpan * i) / capCount;
          const a1 = capStart + (capSpan * (i + 1)) / capCount;
          const wornDip = isWorn && i === Math.floor(capCount / 2) ? 1.0 : 0;
          const zTop = secH - wornDip;
          const zBot = bodyTop - 0.1 - wornDip * 0.5;
          const capBase = capPalette[Math.floor(stoneHash(53 + i * 13) * capPalette.length)];
          const topFill = shadeHex(capBase, isWorn ? -6 : 4);
          const lipFill = shadeHex(capBase, faceShift - 18);
          const endLipFill = shadeHex(capBase, endFaceShift - 18);

          // Coping stone front bevel lip
          ctx.beginPath();
          ctx.moveTo(cfx(a0), cfy(a0, zBot));
          ctx.lineTo(cfx(a1), cfy(a1, zBot));
          ctx.lineTo(cfx(a1), cfy(a1, zTop));
          ctx.lineTo(cfx(a0), cfy(a0, zTop));
          ctx.closePath();
          ctx.fillStyle = lipFill;
          ctx.fill();
          ctx.strokeStyle = outlineCol;
          ctx.lineWidth = 0.85;
          ctx.stroke();

          // Coping stone 3D end-cap bevel lip on the camera-facing end slab
          if ((frontEndIsMax && i === capCount - 1) || (!frontEndIsMax && i === 0)) {
            const endCapT = frontEndIsMax ? a1 : a0;
            ctx.beginPath();
            ctx.moveTo(cfx(endCapT), cfy(endCapT, zBot));
            ctx.lineTo(cbx(endCapT), cby(endCapT, zBot));
            ctx.lineTo(cbx(endCapT), cby(endCapT, zTop));
            ctx.lineTo(cfx(endCapT), cfy(endCapT, zTop));
            ctx.closePath();
            ctx.fillStyle = endLipFill;
            ctx.fill();
            ctx.strokeStyle = outlineCol;
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }

          // Coping stone sunlit 3D top face
          ctx.beginPath();
          ctx.moveTo(cfx(a0), cfy(a0, zTop));
          ctx.lineTo(cfx(a1), cfy(a1, zTop));
          ctx.lineTo(cbx(a1), cby(a1, zTop));
          ctx.lineTo(cbx(a0), cby(a0, zTop));
          ctx.closePath();
          ctx.fillStyle = topFill;
          ctx.fill();
          ctx.strokeStyle = outlineCol;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      } else {
        // Broken top rough edge cap
        ctx.beginPath();
        ctx.moveTo(fx(tStart), fy(tStart, bodyTop));
        ctx.lineTo(fx(tEnd), fy(tEnd, bodyTop));
        ctx.lineTo(bx(tEnd), by(tEnd, bodyTop));
        ctx.lineTo(bx(tStart), by(tStart, bodyTop));
        ctx.closePath();
        ctx.fillStyle = shadeHex('#9a9589', -4);
        ctx.fill();
        ctx.strokeStyle = outlineCol;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    };

    if (isBroken) {
      // Crumbled breach in middle of stone wall with intact stepped ends & tumbled rubble
      drawWallSection(-halfThick, 0.3, h, true, 3);
      drawWallSection(0.3, 0.72, 4.4, false, 1);
      drawWallSection(0.72, 1 + halfThick, h, true, 3);
      // Scattered tumbled rubble stones at the breach base
      for (let r = 0; r < 4; r++) {
        const rt = 0.34 + r * 0.11;
        const rx = fx(rt) + (stoneHash(200 + r) - 0.5) * 4;
        const ry = fy(rt, 0.5) + (stoneHash(210 + r) - 0.3) * 3.5;
        ctx.fillStyle = shadeHex('#8f8a7f', faceShift + (r % 2 === 0 ? 6 : -6));
        ctx.strokeStyle = outlineCol;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.ellipse(rx, ry, 2.3, 1.4, (r - 1.5) * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Red maintenance warning badge
      const mx = (p1.sx + p2.sx) * 0.5;
      const my = (p1.sy + p2.sy) * 0.5 - capBot - 6;
      ctx.fillStyle = '#d93838';
      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', mx, my + 3);
    } else {
      drawWallSection(-halfThick, 1 + halfThick, h, true, 3);
    }
  } else if (type === 'pasture_gate') {
    const h = 15;
    const hinge = ptOnEdge(0.05);
    const leafLen = 0.9;
    const effectiveOpen = isBroken ? Math.max(openAmt, 0.18) : openAmt;
    const theta = effectiveOpen * (Math.PI * 0.48);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const tip: ScreenPoint = {
      sx: hinge.sx + ux * (leafLen * cosT) + perpX * (leafLen * sinT),
      sy: hinge.sy + uy * (leafLen * cosT) + perpY * (leafLen * sinT),
    };

    const drawTimberPost = (pt: ScreenPoint, isHingePost: boolean) => {
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt.sx, pt.sy);
      ctx.lineTo(pt.sx, pt.sy - h - 3);
      ctx.strokeStyle = '#332010';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = isWorn ? '#4d321a' : '#5c3a1e';
      ctx.lineWidth = 2.8;
      ctx.stroke();
      // Iron hinge collar / latch plate
      ctx.fillStyle = '#242424';
      if (isHingePost) {
        ctx.fillRect(pt.sx - 2, pt.sy - 5, 4, 1.8);
        ctx.fillRect(pt.sx - 2, pt.sy - h + 1.5, 4, 1.8);
      } else {
        ctx.fillRect(pt.sx - 1.8, pt.sy - h * 0.6, 3.6, 2.2);
      }
    };

    const drawGateLeaf = () => {
      const dx = tip.sx - hinge.sx;
      const dy = tip.sy - hinge.sy;
      const sag = isBroken ? 3.2 : 0;

      if (effectiveOpen > 0.04) {
        ctx.save();
        ctx.strokeStyle = 'rgba(28, 22, 14, 0.24)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hinge.sx, hinge.sy + 0.8);
        ctx.lineTo(tip.sx, tip.sy + 0.8);
        ctx.stroke();
        ctx.restore();
      }

      const oakFill = shadeHex(isWorn ? '#ad7738' : '#c98a42', leafShadeDelta(dx, dy, 12));
      const strokeBar = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        outerW: number,
        innerW: number,
        color = oakFill
      ) => {
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.strokeStyle = '#3b2310';
        ctx.lineWidth = outerW;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = innerW;
        ctx.stroke();
      };

      ctx.lineCap = 'round';
      // Diagonal farm-gate cross brace (hinge bottom -> latch top)
      strokeBar(hinge.sx, hinge.sy - 3, tip.sx, tip.sy - h + 1 + sag, 3.4, 1.9);
      // 3 horizontal oak rails
      strokeBar(hinge.sx, hinge.sy - 3, tip.sx, tip.sy - 3 + sag, 3.6, 2.1);
      strokeBar(hinge.sx, hinge.sy - h * 0.56, tip.sx, tip.sy - h * 0.56 + sag * 0.8, 3.3, 1.8);
      strokeBar(hinge.sx, hinge.sy - h + 1, tip.sx, tip.sy - h + 1 + sag, 3.8, 2.2);
      // Vertical end stiles
      strokeBar(hinge.sx, hinge.sy - 2.4, hinge.sx, hinge.sy - h + 0.5, 3.6, 2.0);
      strokeBar(tip.sx, tip.sy - 2.4 + sag, tip.sx, tip.sy - h + 0.5 + sag, 3.6, 2.0);

      // Dark iron strap hinges near hinge post
      ctx.strokeStyle = '#242424';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(hinge.sx, hinge.sy - 4.2);
      ctx.lineTo(hinge.sx + dx * 0.16, hinge.sy + dy * 0.16 - 4.2);
      ctx.moveTo(hinge.sx, hinge.sy - h + 2.2);
      ctx.lineTo(hinge.sx + dx * 0.16, hinge.sy + dy * 0.16 - h + 2.2);
      ctx.stroke();

      // Iron latch handle near latch end
      const lx = hinge.sx + dx * 0.9;
      const ly = hinge.sy + dy * 0.9 - h * 0.56 + sag * 0.8;
      ctx.fillStyle = '#222222';
      ctx.beginPath();
      ctx.arc(lx, ly, 2.0, 0, Math.PI * 2);
      ctx.fill();
    };

    const parts: { sy: number; draw: () => void }[] = [
      { sy: p1.sy + (effectiveOpen < 0.02 ? 0.05 : 0), draw: () => drawTimberPost(p1, true) },
      { sy: p2.sy + (effectiveOpen < 0.02 ? 0.05 : 0), draw: () => drawTimberPost(p2, false) },
      { sy: (hinge.sy + tip.sy) * 0.5, draw: drawGateLeaf },
    ];
    parts.sort((a, b) => a.sy - b.sy);
    for (const part of parts) part.draw();
  } else if (type === 'barn_wall' || type === 'barn_window') {
    const h = 30;
    const wallFill = isRightFacing ? '#8c2d24' : '#ab3a2f';
    const trimColor = '#f6f1e7';

    // Grounded foundation base shadow strip
    ctx.save();
    ctx.strokeStyle = STYLE_A_SHADOW_NEUTRAL;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy + 0.8);
    ctx.lineTo(p2.sx, p2.sy + 0.8);
    ctx.stroke();
    ctx.restore();

    // Main wall quad
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.lineTo(p1.sx, p1.sy - h);
    ctx.closePath();
    ctx.fillStyle = wallFill;
    ctx.fill();

    // Vertical board-and-batten timber barn siding seams
    ctx.strokeStyle = isRightFacing ? 'rgba(42, 12, 8, 0.34)' : 'rgba(54, 16, 12, 0.26)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      const bx = p1.sx + ux * t;
      const by = p1.sy + uy * t;
      ctx.moveTo(bx, by - 5);
      ctx.lineTo(bx, by - h + 3);
    }
    ctx.stroke();

    // Crisp espresso outer wall contour
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.lineTo(p1.sx, p1.sy - h);
    ctx.closePath();
    ctx.stroke();

    // Dressed stone base plinth with block seams & top cap highlight
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - 5.2);
    ctx.lineTo(p1.sx, p1.sy - 5.2);
    ctx.closePath();
    ctx.fillStyle = isRightFacing ? '#6f6b63' : '#858077';
    ctx.fill();
    ctx.strokeStyle = STYLE_A_INK_INNER;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - 5.2);
    ctx.lineTo(p2.sx, p2.sy - 5.2);
    for (const bt of [0.33, 0.67]) {
      ctx.moveTo(p1.sx + ux * bt, p1.sy + uy * bt);
      ctx.lineTo(p1.sx + ux * bt, p1.sy + uy * bt - 5.2);
    }
    ctx.stroke();

    // White top frieze trim with crisp underside shadow line
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - h + 3.4);
    ctx.lineTo(p2.sx, p2.sy - h + 3.4);
    ctx.strokeStyle = 'rgba(38, 16, 12, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - h + 2);
    ctx.lineTo(p2.sx, p2.sy - h + 2);
    ctx.strokeStyle = trimColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    if (type === 'barn_window') {
      // 4-pane framed Style A barn window with crisp mullions & sill ledge
      const lx1 = p1.sx + ux * 0.24;
      const ly1 = p1.sy + uy * 0.24;
      const lx2 = p1.sx + ux * 0.76;
      const ly2 = p1.sy + uy * 0.76;

      ctx.beginPath();
      ctx.moveTo(lx1, ly1 - 11);
      ctx.lineTo(lx2, ly2 - 11);
      ctx.lineTo(lx2, ly2 - 23);
      ctx.lineTo(lx1, ly1 - 23);
      ctx.closePath();
      ctx.fillStyle = isRightFacing ? '#7eb8cf' : '#9ad6eb';
      ctx.fill();
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 2.0;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Window mullions
      const mx = (lx1 + lx2) * 0.5;
      const my = (ly1 + ly2) * 0.5;
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(mx, my - 11);
      ctx.lineTo(mx, my - 23);
      ctx.moveTo(lx1, ly1 - 17);
      ctx.lineTo(lx2, ly2 - 17);
      ctx.stroke();

      // Protruding white wooden window sill + subtle under-sill shadow
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(lx1 - ux * 0.04, ly1 - uy * 0.04 - 10.3);
      ctx.lineTo(lx2 + ux * 0.04, ly2 + uy * 0.04 - 10.3);
      ctx.stroke();
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  } else if (type === 'barn_door') {
    const h = 30;
    const doorTop = 24;
    const railZ = 25.2;
    const wallFill = isRightFacing ? '#8c2d24' : '#a6382d';
    const plinthFill = isRightFacing ? '#6b6760' : '#7f7b73';
    const trimColor = '#f4efe6';
    const leafFill = isRightFacing ? '#6e221b' : '#852b22';

    const jL = ptOnEdge(0.14);
    const jR = ptOnEdge(0.86);
    const isExteriorView = portal ? perpY >= 0 : true;
    const hasPrev = Boolean(portal?.hasBarnWallPrev);
    const hasNext = Boolean(portal?.hasBarnWallNext);

    const slideL = (hasPrev ? 0.32 : 0.14) * openAmt;
    const slideR = (hasNext ? 0.32 : 0.14) * openAmt;
    const leftT0 = 0.14 - slideL;
    const leftT1 = 0.5 - slideL;
    const rightT0 = 0.5 + slideR;
    const rightT1 = 0.86 + slideR;
    const railStart = hasPrev ? -0.22 : 0.04;
    const railEnd = hasNext ? 1.22 : 0.96;

    const drawWallQuad = (
      targetCtx: CanvasRenderingContext2D,
      a: ScreenPoint,
      b: ScreenPoint,
      zBot: number,
      zTop: number,
      fill: string
    ) => {
      targetCtx.beginPath();
      targetCtx.moveTo(a.sx, a.sy - zBot);
      targetCtx.lineTo(b.sx, b.sy - zBot);
      targetCtx.lineTo(b.sx, b.sy - zTop);
      targetCtx.lineTo(a.sx, a.sy - zTop);
      targetCtx.closePath();
      targetCtx.fillStyle = fill;
      targetCtx.fill();
    };

    const drawBarnDoorFrame = () => {
      // Subtle translucent interior lintel shadow inside the real see-through doorway aperture
      if (openAmt > 0.01) {
        const topShadowAlpha = Math.min(0.36, openAmt * 0.36);
        const grad = ctx.createLinearGradient(
          (jL.sx + jR.sx) * 0.5,
          (jL.sy + jR.sy) * 0.5 - doorTop,
          (jL.sx + jR.sx) * 0.5,
          (jL.sy + jR.sy) * 0.5 - 5
        );
        grad.addColorStop(0, `rgba(28, 12, 8, ${topShadowAlpha.toFixed(2)})`);
        grad.addColorStop(1, 'rgba(28, 12, 8, 0)');
        ctx.beginPath();
        ctx.moveTo(jL.sx, jL.sy - 2);
        ctx.lineTo(jR.sx, jR.sy - 2);
        ctx.lineTo(jR.sx, jR.sy - doorTop);
        ctx.lineTo(jL.sx, jL.sy - doorTop);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Low doorway threshold sill
      drawWallQuad(ctx, jL, jR, 0, 1.8, plinthFill);

      // Left jamb wall, right jamb wall, and top header wall (genuinely open aperture in the middle!)
      drawWallQuad(ctx, p1, jL, 0, h, wallFill);
      drawWallQuad(ctx, jR, p2, 0, h, wallFill);
      drawWallQuad(ctx, p1, p2, doorTop, h, wallFill);

      // Stone base plinth under left and right jambs
      drawWallQuad(ctx, p1, jL, 0, 5, plinthFill);
      drawWallQuad(ctx, jR, p2, 0, 5, plinthFill);

      // Crisp outer barn wall outline (open at the doorway base)
      ctx.strokeStyle = '#4f1812';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p1.sx, p1.sy - h);
      ctx.lineTo(p2.sx, p2.sy - h);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();

      // White top frieze trim
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy - h + 2);
      ctx.lineTo(p2.sx, p2.sy - h + 2);
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // White doorframe jamb & lintel casing
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(jL.sx, jL.sy - 1);
      ctx.lineTo(jL.sx, jL.sy - doorTop);
      ctx.lineTo(jR.sx, jR.sy - doorTop);
      ctx.lineTo(jR.sx, jR.sy - 1);
      ctx.stroke();
    };

    const drawSlidingRailSegment = (
      targetCtx: CanvasRenderingContext2D,
      tA: number,
      tB: number,
      capStart: boolean,
      capEnd: boolean
    ) => {
      const a = ptOnEdge(tA);
      const b = ptOnEdge(tB);
      targetCtx.save();
      targetCtx.lineCap = 'round';
      // Subtle wall shadow directly under the steel rail
      targetCtx.strokeStyle = 'rgba(24, 12, 8, 0.35)';
      targetCtx.lineWidth = 2.6;
      targetCtx.beginPath();
      targetCtx.moveTo(a.sx, a.sy - railZ + 1.2);
      targetCtx.lineTo(b.sx, b.sy - railZ + 1.2);
      targetCtx.stroke();
      // Heavy forged black iron overhead track
      targetCtx.strokeStyle = '#232120';
      targetCtx.lineWidth = 2.1;
      targetCtx.beginPath();
      targetCtx.moveTo(a.sx, a.sy - railZ);
      targetCtx.lineTo(b.sx, b.sy - railZ);
      targetCtx.stroke();
      // Crisp steel rail highlight + end stoppers
      targetCtx.strokeStyle = '#5a5856';
      targetCtx.lineWidth = 0.7;
      targetCtx.beginPath();
      targetCtx.moveTo(a.sx, a.sy - railZ - 0.5);
      targetCtx.lineTo(b.sx, b.sy - railZ - 0.5);
      targetCtx.stroke();
      targetCtx.fillStyle = '#1c1b1a';
      if (capStart) {
        targetCtx.fillRect(a.sx - 1.2, a.sy - railZ - 2, 2.4, 4);
      }
      if (capEnd) {
        targetCtx.fillRect(b.sx - 1.2, b.sy - railZ - 2, 2.4, 4);
      }
      targetCtx.restore();
    };

    const drawSlidingBarnLeaf = (
      targetCtx: CanvasRenderingContext2D,
      t0: number,
      t1: number,
      isLeftLeaf: boolean,
      withExteriorHardware: boolean,
      clipRange?: [number, number]
    ) => {
      const a0 = clipRange ? Math.max(t0, clipRange[0]) : t0;
      const a1 = clipRange ? Math.min(t1, clipRange[1]) : t1;
      if (a1 - a0 <= 0.015) return;

      const pA = ptOnEdge(a0);
      const pB = ptOnEdge(a1);

      targetCtx.save();
      targetCtx.globalAlpha = alpha;

      // Subtle depth shadow behind the door leaf where it hangs proud of the barn wall
      if (withExteriorHardware) {
        const shShiftX = isRightFacing ? -1.4 : 1.4;
        targetCtx.beginPath();
        targetCtx.moveTo(pA.sx + shShiftX, pA.sy - 0.4);
        targetCtx.lineTo(pB.sx + shShiftX, pB.sy - 0.4);
        targetCtx.lineTo(pB.sx + shShiftX, pB.sy - (doorTop - 0.2));
        targetCtx.lineTo(pA.sx + shShiftX, pA.sy - (doorTop - 0.2));
        targetCtx.closePath();
        targetCtx.fillStyle = 'rgba(24, 10, 6, 0.28)';
        targetCtx.fill();
      }

      // Main sliding red-timber door leaf
      drawWallQuad(targetCtx, pA, pB, 1, doorTop - 0.2, leafFill);

      // Subtle vertical plank seam down center of leaf
      const midT = (t0 + t1) * 0.5;
      if (!clipRange || (midT > clipRange[0] + 0.02 && midT < clipRange[1] - 0.02)) {
        const pMid = ptOnEdge(midT);
        targetCtx.strokeStyle = 'rgba(46, 14, 10, 0.45)';
        targetCtx.lineWidth = 0.9;
        targetCtx.beginPath();
        targetCtx.moveTo(pMid.sx, pMid.sy - 1.5);
        targetCtx.lineTo(pMid.sx, pMid.sy - (doorTop - 1.2));
        targetCtx.stroke();
      }

      // Crisp white sliding-door border trim
      targetCtx.strokeStyle = trimColor;
      targetCtx.lineWidth = 1.7;
      targetCtx.beginPath();
      targetCtx.moveTo(pA.sx, pA.sy - 1);
      targetCtx.lineTo(pB.sx, pB.sy - 1);
      targetCtx.lineTo(pB.sx, pB.sy - (doorTop - 0.2));
      targetCtx.lineTo(pA.sx, pA.sy - (doorTop - 0.2));
      targetCtx.closePath();
      targetCtx.stroke();

      // Classic white X-brace on each sliding door leaf (clipped cleanly if viewed from interior)
      targetCtx.lineWidth = 1.3;
      targetCtx.beginPath();
      targetCtx.moveTo(pA.sx, pA.sy - 1.4);
      targetCtx.lineTo(pB.sx, pB.sy - (doorTop - 0.8));
      targetCtx.moveTo(pB.sx, pB.sy - 1.4);
      targetCtx.lineTo(pA.sx, pA.sy - (doorTop - 0.8));
      targetCtx.stroke();

      if (withExteriorHardware) {
        // Twin forged black iron hanger straps & rolling wheels riding on the overhead steel rail!
        const wheelFracs = [0.22, 0.78];
        for (const wf of wheelFracs) {
          const wt = t0 + (t1 - t0) * wf;
          const wp = ptOnEdge(wt);
          // Vertical iron strap bolted onto the top of the door leaf
          targetCtx.strokeStyle = '#1f1e1d';
          targetCtx.lineWidth = 1.9;
          targetCtx.beginPath();
          targetCtx.moveTo(wp.sx, wp.sy - (doorTop - 3.6));
          targetCtx.lineTo(wp.sx, wp.sy - railZ - 0.6);
          targetCtx.stroke();
          // Rolling wheel disc riding on the overhead track
          targetCtx.fillStyle = '#1c1b1a';
          targetCtx.beginPath();
          targetCtx.arc(wp.sx, wp.sy - railZ - 0.4, 1.75, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.fillStyle = '#8b9196';
          targetCtx.beginPath();
          targetCtx.arc(wp.sx, wp.sy - railZ - 0.4, 0.7, 0, Math.PI * 2);
          targetCtx.fill();
        }

        // Vertical black iron pull handle near the meeting stile
        const handleT = isLeftLeaf ? t1 - (t1 - t0) * 0.16 : t0 + (t1 - t0) * 0.16;
        const hp = ptOnEdge(handleT);
        targetCtx.strokeStyle = '#1e1d1c';
        targetCtx.lineWidth = 1.7;
        targetCtx.lineCap = 'round';
        targetCtx.beginPath();
        targetCtx.moveTo(hp.sx, hp.sy - 9.8);
        targetCtx.lineTo(hp.sx, hp.sy - 14.2);
        targetCtx.stroke();
      }

      targetCtx.restore();
    };

    if (!isExteriorView) {
      // Looking from INSIDE the barn: exterior sliding leaves tuck cleanly behind the interior wall jambs!
      drawSlidingBarnLeaf(ctx, leftT0, leftT1, true, false, [0.14, 0.86]);
      drawSlidingBarnLeaf(ctx, rightT0, rightT1, false, false, [0.14, 0.86]);
      drawBarnDoorFrame();
    } else {
      // Looking from OUTSIDE the barn: full rolling steel track + X-braced leaves gliding onto adjacent walls!
      drawBarnDoorFrame();

      const nextIsLater = p2.sy >= p1.sy;
      const canDeferLater =
        Boolean(portal?.deferToLaterNeighbor) &&
        ((nextIsLater && hasNext) || (!nextIsLater && hasPrev));

      if (canDeferLater && portal?.deferToLaterNeighbor) {
        if (nextIsLater) {
          // Draw rail up to t=1 and left leaf immediately (left neighbor wall is already drawn)
          drawSlidingRailSegment(ctx, railStart, 1.0, true, false);
          drawSlidingBarnLeaf(ctx, leftT0, leftT1, true, true);
          // Defer overhanging right rail + right sliding leaf (when overhanging) onto the later right neighbor wall
          if (rightT1 > 1.005) {
            portal.deferToLaterNeighbor('next', (laterCtx) => {
              drawSlidingRailSegment(laterCtx, 0.98, railEnd, false, true);
              drawSlidingBarnLeaf(laterCtx, rightT0, rightT1, false, true);
            });
          } else {
            drawSlidingBarnLeaf(ctx, rightT0, rightT1, false, true);
            portal.deferToLaterNeighbor('next', (laterCtx) => {
              drawSlidingRailSegment(laterCtx, 0.98, railEnd, false, true);
            });
          }
        } else {
          // Draw rail from t=0..railEnd and right leaf immediately (right neighbor wall is already drawn)
          drawSlidingRailSegment(ctx, 0.0, railEnd, false, true);
          drawSlidingBarnLeaf(ctx, rightT0, rightT1, false, true);
          // Defer overhanging left rail + left sliding leaf onto the later left neighbor wall
          if (leftT0 < -0.005) {
            portal.deferToLaterNeighbor('prev', (laterCtx) => {
              drawSlidingRailSegment(laterCtx, railStart, 0.02, true, false);
              drawSlidingBarnLeaf(laterCtx, leftT0, leftT1, true, true);
            });
          } else {
            drawSlidingBarnLeaf(ctx, leftT0, leftT1, true, true);
            portal.deferToLaterNeighbor('prev', (laterCtx) => {
              drawSlidingRailSegment(laterCtx, railStart, 0.02, true, false);
            });
          }
        }
      } else {
        drawSlidingRailSegment(ctx, railStart, railEnd, true, true);
        drawSlidingBarnLeaf(ctx, leftT0, leftT1, true, true);
        drawSlidingBarnLeaf(ctx, rightT0, rightT1, false, true);
      }
    }
  }

  ctx.restore();
}

/**
 * Draw an architectural 3D pitched/shingled barn roof over an enclosed barn.
 * - Rectangular barns get a classic pitched gable barn roof with overhanging eaves,
 *   shingle courses, red timber gable end + hayloft window, white bargeboard trim,
 *   ridge cap beam, and a central cupola with a golden weathervane (on 3x3+ barns).
 * - Irregular (L/T-shaped) barns get a true 3D multi-tier hipped shingled roof.
 */
export function drawBarnRoof(
  ctx: CanvasRenderingContext2D,
  barnTiles: TileCoord[],
  heights: number[][],
  rot: Rotation,
  size: number,
  isSnowy: boolean,
  viewMinX: number,
  viewMaxX: number,
  viewMinY: number,
  viewMaxY: number,
  simTimeSec = 0
): void {
  if (barnTiles.length === 0) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of barnTiles) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }

  const spanX = maxX - minX + 1;
  const spanY = maxY - minY + 1;
  const zBase = heights[minY]?.[minX] ?? 0;

  // Quick bounding-box frustum cull
  const c0 = vertexToIso(minX, minY, zBase, rot, size);
  const c1 = vertexToIso(maxX + 1, minY, zBase, rot, size);
  const c2 = vertexToIso(maxX + 1, maxY + 1, zBase, rot, size);
  const c3 = vertexToIso(minX, maxY + 1, zBase, rot, size);
  const bMinX = Math.min(c0.sx, c1.sx, c2.sx, c3.sx) - 24;
  const bMaxX = Math.max(c0.sx, c1.sx, c2.sx, c3.sx) + 24;
  const bMinY = Math.min(c0.sy, c1.sy, c2.sy, c3.sy) - 72;
  const bMaxY = Math.max(c0.sy, c1.sy, c2.sy, c3.sy) + 12;
  if (bMaxX < viewMinX || bMinX > viewMaxX || bMaxY < viewMinY || bMinY > viewMaxY) {
    return;
  }

  const wallH = 30;
  const isRectangular = barnTiles.length === spanX * spanY;

  if (isRectangular && spanX >= 2 && spanY >= 2) {
    const x0 = minX;
    const x1 = maxX + 1;
    const y0 = minY;
    const y1 = maxY + 1;
    const ridgeAlongX = spanX >= spanY;
    const shortSpan = Math.min(spanX, spanY);
    const longSpan = Math.max(spanX, spanY);
    const ridgeLift = Math.min(26, Math.max(13, Math.round(shortSpan * 5.2)));
    const eaveZ = wallH - 1.6;
    const peakZ = wallH + ridgeLift;
    const ovSide = 0.09;
    const ovEnd = 0.06;

    const pt = (wx: number, wy: number, zOff: number): ScreenPoint => {
      const p = vertexToIso(wx, wy, zBase, rot, size);
      return { sx: p.sx, sy: p.sy - zOff };
    };

    interface RoofSlope {
      e0: ScreenPoint;
      e1: ScreenPoint;
      r1: ScreenPoint;
      r0: ScreenPoint;
      depthY: number;
      sunlit: boolean;
    }
    interface GableEnd {
      a: ScreenPoint;
      b: ScreenPoint;
      peak: ScreenPoint;
      depthY: number;
    }

    let slopes: [RoofSlope, RoofSlope];
    let gables: [GableEnd, GableEnd];
    let rStart: ScreenPoint;
    let rEnd: ScreenPoint;

    if (ridgeAlongX) {
      const midY = (y0 + y1) * 0.5;
      rStart = pt(x0 - ovEnd, midY, peakZ);
      rEnd = pt(x1 + ovEnd, midY, peakZ);

      const nE0 = pt(x0 - ovEnd, y0 - ovSide, eaveZ);
      const nE1 = pt(x1 + ovEnd, y0 - ovSide, eaveZ);
      const sE0 = pt(x0 - ovEnd, y1 + ovSide, eaveZ);
      const sE1 = pt(x1 + ovEnd, y1 + ovSide, eaveZ);

      slopes = [
        { e0: nE0, e1: nE1, r1: rEnd, r0: rStart, depthY: (nE0.sy + nE1.sy) * 0.5, sunlit: false },
        { e0: sE0, e1: sE1, r1: rEnd, r0: rStart, depthY: (sE0.sy + sE1.sy) * 0.5, sunlit: false },
      ];

      const wA = pt(x0, y0, wallH);
      const wB = pt(x0, y1, wallH);
      const wPeak = pt(x0, midY, peakZ - 0.5);
      const eA = pt(x1, y0, wallH);
      const eB = pt(x1, y1, wallH);
      const ePeak = pt(x1, midY, peakZ - 0.5);
      gables = [
        { a: wA, b: wB, peak: wPeak, depthY: (wA.sy + wB.sy) * 0.5 },
        { a: eA, b: eB, peak: ePeak, depthY: (eA.sy + eB.sy) * 0.5 },
      ];
    } else {
      const midX = (x0 + x1) * 0.5;
      rStart = pt(midX, y0 - ovEnd, peakZ);
      rEnd = pt(midX, y1 + ovEnd, peakZ);

      const wE0 = pt(x0 - ovSide, y0 - ovEnd, eaveZ);
      const wE1 = pt(x0 - ovSide, y1 + ovEnd, eaveZ);
      const eE0 = pt(x1 + ovSide, y0 - ovEnd, eaveZ);
      const eE1 = pt(x1 + ovSide, y1 + ovEnd, eaveZ);

      slopes = [
        { e0: wE0, e1: wE1, r1: rEnd, r0: rStart, depthY: (wE0.sy + wE1.sy) * 0.5, sunlit: false },
        { e0: eE0, e1: eE1, r1: rEnd, r0: rStart, depthY: (eE0.sy + eE1.sy) * 0.5, sunlit: false },
      ];

      const nA = pt(x0, y0, wallH);
      const nB = pt(x1, y0, wallH);
      const nPeak = pt(midX, y0, peakZ - 0.5);
      const sA = pt(x0, y1, wallH);
      const sB = pt(x1, y1, wallH);
      const sPeak = pt(midX, y1, peakZ - 0.5);
      gables = [
        { a: nA, b: nB, peak: nPeak, depthY: (nA.sy + nB.sy) * 0.5 },
        { a: sA, b: sB, peak: sPeak, depthY: (sA.sy + sB.sy) * 0.5 },
      ];
    }

    // Light comes from upper-left: whichever slope has smaller average screen X is more sunlit
    const s0MidX = (slopes[0].e0.sx + slopes[0].e1.sx) * 0.5;
    const s1MidX = (slopes[1].e0.sx + slopes[1].e1.sx) * 0.5;
    slopes[0].sunlit = s0MidX < s1MidX;
    slopes[1].sunlit = !slopes[0].sunlit;

    const backSlope = slopes[0].depthY <= slopes[1].depthY ? slopes[0] : slopes[1];
    const frontSlope = backSlope === slopes[0] ? slopes[1] : slopes[0];
    const frontGable = gables[0].depthY >= gables[1].depthY ? gables[0] : gables[1];

    const drawShingledSlope = (sl: RoofSlope) => {
      const bX = (u: number, v: number) =>
        (1 - u) * (1 - v) * sl.r0.sx + u * (1 - v) * sl.r1.sx + u * v * sl.e1.sx + (1 - u) * v * sl.e0.sx;
      const bY = (u: number, v: number) =>
        (1 - u) * (1 - v) * sl.r0.sy + u * (1 - v) * sl.r1.sy + u * v * sl.e1.sy + (1 - u) * v * sl.e0.sy;

      // Base shingled roof plane
      ctx.beginPath();
      ctx.moveTo(sl.r0.sx, sl.r0.sy);
      ctx.lineTo(sl.r1.sx, sl.r1.sy);
      ctx.lineTo(sl.e1.sx, sl.e1.sy);
      ctx.lineTo(sl.e0.sx, sl.e0.sy);
      ctx.closePath();
      if (isSnowy) {
        ctx.fillStyle = sl.sunlit ? '#ecf3fa' : '#cfdeeb';
      } else {
        ctx.fillStyle = sl.sunlit ? '#785039' : '#583928';
      }
      ctx.fill();

      // Overlapping horizontal shingle courses + staggered shingle tab seams (single batched stroke)
      const courses = Math.max(3, Math.min(7, shortSpan + 2));
      const tabs = Math.max(4, longSpan * 2);
      ctx.strokeStyle = isSnowy
        ? 'rgba(130, 155, 178, 0.32)'
        : sl.sunlit
          ? 'rgba(46, 26, 14, 0.36)'
          : 'rgba(32, 18, 10, 0.44)';
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      for (let c = 1; c < courses; c++) {
        const v = c / courses;
        ctx.moveTo(bX(0, v), bY(0, v));
        ctx.lineTo(bX(1, v), bY(1, v));
      }
      if (!isSnowy) {
        for (let c = 0; c < courses; c++) {
          const v0 = c / courses;
          const v1 = (c + 1) / courses;
          const stagger = (c % 2) * 0.5;
          for (let t = 1; t < tabs; t++) {
            const u = (t + stagger) / tabs;
            if (u <= 0.03 || u >= 0.97) continue;
            ctx.moveTo(bX(u, v0), bY(u, v0));
            ctx.lineTo(bX(u, v1), bY(u, v1));
          }
        }
      }
      ctx.stroke();

      // Dark fascia drip-edge outline along eave & rakes
      ctx.strokeStyle = isSnowy ? '#8ea5b8' : '#382215';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sl.r0.sx, sl.r0.sy);
      ctx.lineTo(sl.e0.sx, sl.e0.sy);
      ctx.lineTo(sl.e1.sx, sl.e1.sy);
      ctx.lineTo(sl.r1.sx, sl.r1.sy);
      ctx.stroke();
    };

    // 1. Back roof slope
    drawShingledSlope(backSlope);

    // 2. Front gable end triangle (classic red barn siding + white trim + hayloft shutter!)
    const fgMidX = (frontGable.a.sx + frontGable.b.sx) * 0.5;
    const barnMidX = (rStart.sx + rEnd.sx) * 0.5;
    const gableRightFacing = fgMidX >= barnMidX;
    ctx.beginPath();
    ctx.moveTo(frontGable.a.sx, frontGable.a.sy);
    ctx.lineTo(frontGable.b.sx, frontGable.b.sy);
    ctx.lineTo(frontGable.peak.sx, frontGable.peak.sy);
    ctx.closePath();
    ctx.fillStyle = gableRightFacing ? '#8c2d24' : '#a6382d';
    ctx.fill();

    // Subtle vertical siding boards on gable triangle
    ctx.strokeStyle = 'rgba(56, 16, 12, 0.24)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const bx = frontGable.a.sx + (frontGable.b.sx - frontGable.a.sx) * t;
      const by = frontGable.a.sy + (frontGable.b.sy - frontGable.a.sy) * t;
      const topT = t <= 0.5 ? t * 2 : (1 - t) * 2;
      const tx =
        t <= 0.5
          ? frontGable.a.sx + (frontGable.peak.sx - frontGable.a.sx) * topT
          : frontGable.b.sx + (frontGable.peak.sx - frontGable.b.sx) * topT;
      const ty =
        t <= 0.5
          ? frontGable.a.sy + (frontGable.peak.sy - frontGable.a.sy) * topT
          : frontGable.b.sy + (frontGable.peak.sy - frontGable.b.sy) * topT;
      ctx.moveTo(bx, by);
      ctx.lineTo(tx, ty);
    }
    ctx.stroke();

    // Classic white-framed hayloft door / window in front gable
    if (shortSpan >= 3) {
      const loftBotL_x = frontGable.a.sx + (frontGable.b.sx - frontGable.a.sx) * 0.38;
      const loftBotL_y = frontGable.a.sy + (frontGable.b.sy - frontGable.a.sy) * 0.38 - 1.5;
      const loftBotR_x = frontGable.a.sx + (frontGable.b.sx - frontGable.a.sx) * 0.62;
      const loftBotR_y = frontGable.a.sy + (frontGable.b.sy - frontGable.a.sy) * 0.62 - 1.5;
      const loftH = Math.min(10, ridgeLift * 0.5);
      ctx.fillStyle = '#5e1d16';
      ctx.beginPath();
      ctx.moveTo(loftBotL_x, loftBotL_y);
      ctx.lineTo(loftBotR_x, loftBotR_y);
      ctx.lineTo(loftBotR_x, loftBotR_y - loftH);
      ctx.lineTo(loftBotL_x, loftBotL_y - loftH);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f4efe6';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      // Crisp white X-brace on the hayloft shutter
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(loftBotL_x, loftBotL_y);
      ctx.lineTo(loftBotR_x, loftBotR_y - loftH);
      ctx.moveTo(loftBotR_x, loftBotR_y);
      ctx.lineTo(loftBotL_x, loftBotL_y - loftH);
      ctx.stroke();
    }

    // Crisp white timber horizontal band & gable outline
    ctx.strokeStyle = '#f4efe6';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(frontGable.a.sx, frontGable.a.sy);
    ctx.lineTo(frontGable.b.sx, frontGable.b.sy);
    ctx.stroke();

    // 3. Front roof slope (overhangs cleanly over the front eave & gable!)
    drawShingledSlope(frontSlope);

    // 4. White timber bargeboard trim capping the front gable roof rake
    const frontRakePeak =
      Math.hypot(rStart.sx - frontGable.peak.sx, rStart.sy - frontGable.peak.sy) <
      Math.hypot(rEnd.sx - frontGable.peak.sx, rEnd.sy - frontGable.peak.sy)
        ? rStart
        : rEnd;
    const frontRakeBack = frontRakePeak === rStart ? backSlope.e0 : backSlope.e1;
    const frontRakeFront = frontRakePeak === rStart ? frontSlope.e0 : frontSlope.e1;
    ctx.strokeStyle = '#f4efe6';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(frontRakeBack.sx, frontRakeBack.sy + 1.2);
    ctx.lineTo(frontRakePeak.sx, frontRakePeak.sy + 1.2);
    ctx.lineTo(frontRakeFront.sx, frontRakeFront.sy + 1.2);
    ctx.stroke();

    // 5. Raised timber ridge cap beam running along the peak
    ctx.strokeStyle = isSnowy ? '#a0b5c7' : '#3a2215';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rStart.sx, rStart.sy);
    ctx.lineTo(rEnd.sx, rEnd.sy);
    ctx.stroke();

    ctx.strokeStyle = isSnowy ? '#f7fbff' : '#9c6e50';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rStart.sx, rStart.sy - 0.6);
    ctx.lineTo(rEnd.sx, rEnd.sy - 0.6);
    ctx.stroke();
    ctx.lineCap = 'butt';

    // 6. Classic white timber barn Cupola & golden weathervane centered on the ridge (3x3+ barns)
    if (shortSpan >= 3 && longSpan >= 3) {
      const cx = (rStart.sx + rEnd.sx) * 0.5;
      const cy = (rStart.sy + rEnd.sy) * 0.5;
      // Cupola base (left sunlit face + right shaded face)
      ctx.fillStyle = '#f4efe6';
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 1);
      ctx.lineTo(cx, cy + 2.5);
      ctx.lineTo(cx, cy - 6.5);
      ctx.lineTo(cx - 7, cy - 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d9d0c0';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 2.5);
      ctx.lineTo(cx + 7, cy - 1);
      ctx.lineTo(cx + 7, cy - 10);
      ctx.lineTo(cx, cy - 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5c4a38';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 1);
      ctx.lineTo(cx, cy + 2.5);
      ctx.lineTo(cx + 7, cy - 1);
      ctx.lineTo(cx + 7, cy - 10);
      ctx.lineTo(cx - 7, cy - 10);
      ctx.closePath();
      ctx.stroke();
      // Louvered vent slats on both visible cupola faces
      ctx.strokeStyle = '#523828';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy - 7);
      ctx.lineTo(cx - 2, cy - 5.5);
      ctx.moveTo(cx - 5, cy - 4.5);
      ctx.lineTo(cx - 2, cy - 3);
      ctx.moveTo(cx + 2, cy - 5.5);
      ctx.lineTo(cx + 5, cy - 7);
      ctx.moveTo(cx + 2, cy - 3);
      ctx.lineTo(cx + 5, cy - 4.5);
      ctx.stroke();

      // Pitched pyramidal cupola roof cap
      ctx.fillStyle = isSnowy ? '#eef5fb' : '#63412d';
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 9.5);
      ctx.lineTo(cx, cy - 5.5);
      ctx.lineTo(cx, cy - 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = isSnowy ? '#d3e1ee' : '#4a2f20';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5.5);
      ctx.lineTo(cx + 9, cy - 9.5);
      ctx.lineTo(cx, cy - 16);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isSnowy ? '#8ea5b8' : '#311d12';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 9.5);
      ctx.lineTo(cx, cy - 5.5);
      ctx.lineTo(cx + 9, cy - 9.5);
      ctx.lineTo(cx, cy - 16);
      ctx.closePath();
      ctx.stroke();

      // Animated golden finial spire & gently turning weathervane arrow!
      const vaneYaw = Math.sin(simTimeSec * 0.75 + cx * 0.03) * 0.55;
      const vaneHalfX = Math.cos(vaneYaw) * 5.2;
      const vaneHalfY = Math.sin(vaneYaw) * 1.4;
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 16);
      ctx.lineTo(cx, cy - 23.5);
      ctx.moveTo(cx - vaneHalfX, cy - 20.5 - vaneHalfY);
      ctx.lineTo(cx + vaneHalfX, cy - 20.5 + vaneHalfY);
      ctx.stroke();
      ctx.strokeStyle = '#e8bb3c';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // Golden weathervane arrowhead & orb
      ctx.fillStyle = '#f5d15f';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(cx, cy - 18.2, 1.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    return;
  }

  // Irregular (L-shaped, T-shaped, or custom) barn: true 3D multi-tier hipped shingled roof!
  const tileSet = new Set<number>();
  for (const c of barnTiles) tileSet.add(c.y * size + c.x);
  const hasTile = (tx: number, ty: number) =>
    tx >= 0 && ty >= 0 && tx < size && ty < size && tileSet.has(ty * size + tx);

  const vertLift = (vx: number, vy: number): number => {
    const insideAll4 =
      hasTile(vx - 1, vy - 1) && hasTile(vx, vy - 1) && hasTile(vx - 1, vy) && hasTile(vx, vy);
    if (!insideAll4) return wallH;
    // Check 1 ring further out for a higher second ridge tier on deep irregular barns
    const deep =
      hasTile(vx - 2, vy - 1) &&
      hasTile(vx + 1, vy - 1) &&
      hasTile(vx - 1, vy - 2) &&
      hasTile(vx - 1, vy + 1) &&
      hasTile(vx, vy - 2) &&
      hasTile(vx, vy + 1);
    return deep ? wallH + 20 : wallH + 13;
  };

  const visibleRoofs: {
    cell: TileCoord;
    quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint];
    lifts: [number, number, number, number];
  }[] = [];

  for (const cell of barnTiles) {
    const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
    const l0 = vertLift(cell.x, cell.y);
    const l1 = vertLift(cell.x + 1, cell.y);
    const l2 = vertLift(cell.x + 1, cell.y + 1);
    const l3 = vertLift(cell.x, cell.y + 1);
    let rl: [number, number, number, number];
    if (rot === 0) rl = [l0, l1, l2, l3];
    else if (rot === 1) rl = [l1, l2, l3, l0];
    else if (rot === 2) rl = [l2, l3, l0, l1];
    else rl = [l3, l0, l1, l2];
    visibleRoofs.push({ cell, quad, lifts: rl });
  }
  visibleRoofs.sort((a, b) => a.quad[0].sy - b.quad[0].sy);

  for (const { cell, quad, lifts } of visibleRoofs) {
    const p0x = quad[0].sx, p0y = quad[0].sy - lifts[0];
    const p1x = quad[1].sx, p1y = quad[1].sy - lifts[1];
    const p2x = quad[2].sx, p2y = quad[2].sy - lifts[2];
    const p3x = quad[3].sx, p3y = quad[3].sy - lifts[3];

    // Shade smoothly by 3D roof slope normal (sunlit upper-left vs shaded lower-right)
    const slope = (lifts[0] + lifts[3] - (lifts[1] + lifts[2])) * 0.5;
    const fill = isSnowy
      ? slope >= 0
        ? '#e8f1f8'
        : '#cddce8'
      : shadeHex('#684430', Math.max(-18, Math.min(18, Math.round(slope * 1.1))));

    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.lineTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.lineTo(p3x, p3y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    // Anti-seam fill stroke (eliminates ugly checkerboard grid lines!)
    ctx.strokeStyle = fill;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Subtle shingle course lines inside the sloped tile
    if (!isSnowy) {
      ctx.strokeStyle = 'rgba(40, 22, 12, 0.32)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (const f of [0.33, 0.67]) {
        ctx.moveTo(p0x + (p3x - p0x) * f, p0y + (p3y - p0y) * f);
        ctx.lineTo(p1x + (p2x - p1x) * f, p1y + (p2y - p1y) * f);
      }
      ctx.stroke();
    }

    // Crisp dark eave edge ONLY on outer perimeter boundaries of the barn
    const dxOf = (rs: number) => { const wd = (rs + rot) & 3; return wd === 1 ? 1 : wd === 3 ? -1 : 0; };
    const dyOf = (rs: number) => { const wd = (rs + rot) & 3; return wd === 2 ? 1 : wd === 0 ? -1 : 0; };
    const pts: [number, number][] = [[p0x, p0y], [p1x, p1y], [p2x, p2y], [p3x, p3y]];
    ctx.strokeStyle = isSnowy ? '#8ea5b8' : '#382215';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    for (let s = 0; s < 4; s++) {
      if (!hasTile(cell.x + dxOf(s), cell.y + dyOf(s))) {
        const a = pts[s];
        const b = pts[(s + 1) & 3];
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
    }
    ctx.stroke();
  }
}

export interface HayStockVisual {
  /** 0..1 fill ratio relative to estate hay storage */
  fillRatio: number;
  /** 0..4 bales displayed in a Hay Bin */
  totalBales: number;
  /** Number of golden Grass Hay bales (0..4) */
  grassBales: number;
  /** Number of leafy green Alfalfa bales (0..4) */
  alfalfaBales: number;
  /** Share of Alfalfa in current hay stock (0..1) */
  alfalfaRatio: number;
}

/**
 * Compute deterministic hay bin bale counts and hay feeder fill/forage mix from live feed inventory.
 */
export function computeHayVisualState(
  grassHay: number,
  alfalfa: number,
  storageCapacity = 220
): HayStockVisual {
  const g = Math.max(0, grassHay);
  const a = Math.max(0, alfalfa);
  const total = g + a;
  if (total <= 0) {
    return { fillRatio: 0, totalBales: 0, grassBales: 0, alfalfaBales: 0, alfalfaRatio: 0 };
  }
  const refCap = Math.max(60, storageCapacity * 0.5);
  const fillRatio = Math.min(1, total / refCap);
  const totalBales =
    fillRatio >= 0.78 ? 4 : fillRatio >= 0.45 ? 3 : fillRatio >= 0.2 ? 2 : 1;
  const alfalfaRatio = a / total;

  let alfalfaBales = 0;
  if (a > 0 && g === 0) {
    alfalfaBales = totalBales;
  } else if (a > 0 && g > 0) {
    alfalfaBales =
      totalBales === 1
        ? a > g
          ? 1
          : 0
        : Math.max(1, Math.min(totalBales - 1, Math.round(totalBales * alfalfaRatio)));
  }
  const grassBales = totalBales - alfalfaBales;
  return { fillRatio, totalBales, grassBales, alfalfaBales, alfalfaRatio };
}

/**
 * Draw interior and outdoor tile objects centered at (cx, cy).
 */
export function drawTileObject(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  type: TileObjectType,
  alpha = 1,
  meta?: {
    troughLevel?: number;
    tackCondition?: number;
    cleanliness?: number;
    flowerWater?: number;
    hayStock?: HayStockVisual;
    biome?: BiomeId;
    tileSeed?: number;
    /** Screen-space 4-way orientation (0..3) derived from (object.facing - cameraRotation + 4) & 3 */
    facing?: Rotation;
    /** Rotated screen side (0=back-right, 1=front-right, 2=front-left, 3=back-left) when tucked onto a path curb */
    pathEdgeSide?: 0 | 1 | 2 | 3;
    /** Split rendering for stalls so front Dutch stall doors/rails draw in front of horses standing inside */
    stallLayer?: 'all' | 'back' | 'front';
    /** Eased 0..1 open amount for animated Dutch V-yoke stall half-door */
    stallDoorOpen?: number;
    /** Unified wind sway value in [-1.35, 1.35] for trees, flowers & flags */
    windSway?: number;
  }
): void {
  if (type === 'none') return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const facing: Rotation = meta?.facing ?? 0;

  // When placed on a path, tuck benches, trash bins & hitching posts neatly onto the path curb!
  const edgeSide = meta?.pathEdgeSide;
  if (
    edgeSide !== undefined &&
    (type === 'bench' || type === 'trash_bin' || type === 'hitching_post')
  ) {
    const curbDist = type === 'trash_bin' ? 11.2 : 10.6;
    const offLx = edgeSide === 1 ? curbDist : edgeSide === 3 ? -curbDist : 0;
    const offLy = edgeSide === 2 ? curbDist : edgeSide === 0 ? -curbDist : 0;
    cx = cx + offLx - offLy;
    cy = cy + (offLx + offLy) * 0.5;
  }

  // Raw screen-isometric projection (unrotated screen axes):
  // lx runs NW->SE (+1, +0.5), ly runs NE->SW (-1, +0.5), lz runs straight up (0, -1).
  const rawIx = (lx: number, ly: number) => cx + lx - ly;
  const rawIy = (lx: number, ly: number, lz = 0) => cy + (lx + ly) * 0.5 - lz;

  // 4-way rotated local (ox, oy) -> screen-isometric (lx, ly)
  const rLx = (ox: number, oy: number): number =>
    facing === 0 ? ox : facing === 1 ? -oy : facing === 2 ? -ox : oy;
  const rLy = (ox: number, oy: number): number =>
    facing === 0 ? oy : facing === 1 ? ox : facing === 2 ? -oy : -ox;

  const ix = (ox: number, oy: number) => rawIx(rLx(ox, oy), rLy(ox, oy));
  const iy = (ox: number, oy: number, lz = 0) => rawIy(rLx(ox, oy), rLy(ox, oy), lz);
  const isoDepth = (ox: number, oy: number) => rLx(ox, oy) + rLy(ox, oy);
  // True when an object-local outward face normal (nx, ny) faces the camera (+lx or +ly)
  const isFaceVisible = (nx: number, ny: number) => rLx(nx, ny) > 0 || rLy(nx, ny) > 0;

  const isoBox = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    topCol: string,
    leftCol: string,
    rightCol: string,
    strokeCol = 'rgba(35, 22, 12, 0.78)'
  ) => {
    const aLx = rLx(x0, y0);
    const aLy = rLy(x0, y0);
    const bLx = rLx(x1, y1);
    const bLy = rLy(x1, y1);
    const rx0 = Math.min(aLx, bLx);
    const rx1 = Math.max(aLx, bLx);
    const ry0 = Math.min(aLy, bLy);
    const ry1 = Math.max(aLy, bLy);

    // Front-left face (screen ly = ry1)
    ctx.fillStyle = leftCol;
    ctx.beginPath();
    ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, z0));
    ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, z0));
    ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, z1));
    ctx.lineTo(rawIx(rx0, ry1), rawIy(rx0, ry1, z1));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Front-right face (screen lx = rx1)
    ctx.fillStyle = rightCol;
    ctx.beginPath();
    ctx.moveTo(rawIx(rx1, ry0), rawIy(rx1, ry0, z0));
    ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, z0));
    ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, z1));
    ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, z1));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Top face (z = z1)
    ctx.fillStyle = topCol;
    ctx.beginPath();
    ctx.moveTo(rawIx(rx0, ry0), rawIy(rx0, ry0, z1));
    ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, z1));
    ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, z1));
    ctx.lineTo(rawIx(rx0, ry1), rawIy(rx0, ry1, z1));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  // Raw unrotated box helper for path-curb props that manage their own screen-side orientation
  const rawIsoBox = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    topCol: string,
    leftCol: string,
    rightCol: string,
    strokeCol = 'rgba(35, 22, 12, 0.78)'
  ) => {
    ctx.fillStyle = leftCol;
    ctx.beginPath();
    ctx.moveTo(rawIx(x0, y1), rawIy(x0, y1, z0));
    ctx.lineTo(rawIx(x1, y1), rawIy(x1, y1, z0));
    ctx.lineTo(rawIx(x1, y1), rawIy(x1, y1, z1));
    ctx.lineTo(rawIx(x0, y1), rawIy(x0, y1, z1));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.fillStyle = rightCol;
    ctx.beginPath();
    ctx.moveTo(rawIx(x1, y0), rawIy(x1, y0, z0));
    ctx.lineTo(rawIx(x1, y1), rawIy(x1, y1, z0));
    ctx.lineTo(rawIx(x1, y1), rawIy(x1, y1, z1));
    ctx.lineTo(rawIx(x1, y0), rawIy(x1, y0, z1));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = topCol;
    ctx.beginPath();
    ctx.moveTo(rawIx(x0, y0), rawIy(x0, y0, z1));
    ctx.lineTo(rawIx(x1, y0), rawIy(x1, y0, z1));
    ctx.lineTo(rawIx(x1, y1), rawIy(x1, y1, z1));
    ctx.lineTo(rawIx(x0, y1), rawIy(x0, y1, z1));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  const isoGableRoof = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    eaveZ: number,
    peakZ: number,
    sunSlopeCol: string,
    shadeSlopeCol: string,
    gableCol: string,
    strokeCol = '#2c1c12'
  ) => {
    const aLx = rLx(x0, y0);
    const aLy = rLy(x0, y0);
    const bLx = rLx(x1, y1);
    const bLy = rLy(x1, y1);
    const rx0 = Math.min(aLx, bLx);
    const rx1 = Math.max(aLx, bLx);
    const ry0 = Math.min(aLy, bLy);
    const ry1 = Math.max(aLy, bLy);
    const ridgeAlongLx = facing === 0 || facing === 2;

    if (ridgeAlongLx) {
      const my = (ry0 + ry1) * 0.5;
      // Back slope (ry0 -> my)
      ctx.fillStyle = shadeSlopeCol;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx0, ry0), rawIy(rx0, ry0, eaveZ));
      ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, eaveZ));
      ctx.lineTo(rawIx(rx1, my), rawIy(rx1, my, peakZ));
      ctx.lineTo(rawIx(rx0, my), rawIy(rx0, my, peakZ));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Front-right gable triangle (lx = rx1)
      ctx.fillStyle = gableCol;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx1, ry0), rawIy(rx1, ry0, eaveZ));
      ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, eaveZ));
      ctx.lineTo(rawIx(rx1, my), rawIy(rx1, my, peakZ));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Front-left slope (ry1 -> my, sunlit!)
      ctx.fillStyle = sunSlopeCol;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, eaveZ));
      ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, eaveZ));
      ctx.lineTo(rawIx(rx1, my), rawIy(rx1, my, peakZ));
      ctx.lineTo(rawIx(rx0, my), rawIy(rx0, my, peakZ));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ridge highlight
      ctx.strokeStyle = 'rgba(255, 244, 224, 0.35)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx0, my), rawIy(rx0, my, peakZ));
      ctx.lineTo(rawIx(rx1, my), rawIy(rx1, my, peakZ));
      ctx.stroke();
    } else {
      const mx = (rx0 + rx1) * 0.5;
      // Back-left slope (rx0 -> mx, sunlit!)
      ctx.fillStyle = sunSlopeCol;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx0, ry0), rawIy(rx0, ry0, eaveZ));
      ctx.lineTo(rawIx(rx0, ry1), rawIy(rx0, ry1, eaveZ));
      ctx.lineTo(rawIx(mx, ry1), rawIy(mx, ry1, peakZ));
      ctx.lineTo(rawIx(mx, ry0), rawIy(mx, ry0, peakZ));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Front-left gable triangle (ly = ry1)
      ctx.fillStyle = gableCol;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, eaveZ));
      ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, eaveZ));
      ctx.lineTo(rawIx(mx, ry1), rawIy(mx, ry1, peakZ));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Front-right slope (rx1 -> mx, shaded!)
      ctx.fillStyle = shadeSlopeCol;
      ctx.beginPath();
      ctx.moveTo(rawIx(rx1, ry0), rawIy(rx1, ry0, eaveZ));
      ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, eaveZ));
      ctx.lineTo(rawIx(mx, ry1), rawIy(mx, ry1, peakZ));
      ctx.lineTo(rawIx(mx, ry0), rawIy(mx, ry0, peakZ));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ridge highlight
      ctx.strokeStyle = 'rgba(255, 244, 224, 0.35)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(rawIx(mx, ry0), rawIy(mx, ry0, peakZ));
      ctx.lineTo(rawIx(mx, ry1), rawIy(mx, ry1, peakZ));
      ctx.stroke();
    }
  };

  switch (type) {
    case 'stall': {
      const layer = meta?.stallLayer ?? 'all';
      const drawBack = layer === 'all' || layer === 'back';
      const drawFront = layer === 'all' || layer === 'front';
      const clean = Math.max(0, Math.min(100, meta?.cleanliness ?? 100));
      const dirtFactor = Math.max(0, Math.min(1, (78 - clean) / 78));
      const seed = meta?.tileSeed ?? 0;
      const sh = (n: number): number => {
        const v = Math.sin(seed * 17.3 + n * 61.7 + 2.9) * 43758.5453;
        return v - Math.floor(v);
      };

      const drawBrassPost = (px: number, py: number, postH: number, withFinial: boolean) => {
        isoBox(
          px - 1.15,
          py - 1.15,
          0,
          px + 1.15,
          py + 1.15,
          postH,
          '#8f5f34',
          '#6e4422',
          '#573418',
          '#331e0d'
        );
        if (withFinial) {
          const fx = ix(px, py);
          const fy = iy(px, py, postH + 1.4);
          ctx.fillStyle = '#dba93b';
          ctx.strokeStyle = '#5c4110';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.arc(fx, fy, 1.85, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fff0b3';
          ctx.beginPath();
          ctx.arc(fx - 0.55, fy - 0.55, 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      const drawPlankSeams = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        zBot: number,
        zTop: number,
        count: number
      ) => {
        ctx.strokeStyle = 'rgba(46, 26, 12, 0.42)';
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (let i = 1; i < count; i++) {
          const t = i / count;
          const px = ax + (bx - ax) * t;
          const py = ay + (by - ay) * t;
          ctx.moveTo(ix(px, py), iy(px, py, zBot));
          ctx.lineTo(ix(px, py), iy(px, py, zTop));
        }
        ctx.stroke();
      };

      const drawWallPart = (kind: 'back' | 'left' | 'right' | 'aisle', isFrontSide: boolean) => {
        if (kind === 'back') {
          const wallH = isFrontSide ? 8.6 : 16.2;
          // Thick 3D tongue-and-groove oak back wall (oy = -14..-12.6)
          isoBox(
            -13.8,
            -14.0,
            0,
            13.8,
            -12.5,
            wallH,
            '#9c6b3d',
            '#7e5029',
            '#663f1e',
            '#3b2310'
          );
          // Darker lower kickboard band along the visible face
          const faceY = isFrontSide ? -14.0 : -12.5;
          ctx.beginPath();
          ctx.moveTo(ix(-13.4, faceY), iy(-13.4, faceY, 0.2));
          ctx.lineTo(ix(13.4, faceY), iy(13.4, faceY, 0.2));
          ctx.lineTo(ix(13.4, faceY), iy(13.4, faceY, 3.8));
          ctx.lineTo(ix(-13.4, faceY), iy(-13.4, faceY, 3.8));
          ctx.closePath();
          ctx.fillStyle = 'rgba(54, 30, 12, 0.28)';
          ctx.fill();
          drawPlankSeams(-13.2, faceY, 13.2, faceY, 0.5, wallH - 0.8, 7);
          // Heavy top cap rail
          isoBox(
            -14.1,
            -14.2,
            wallH - 1.1,
            14.1,
            -12.3,
            wallH + 0.4,
            '#a87646',
            '#6b4220',
            '#543217',
            '#331e0d'
          );
          // Back corner posts
          drawBrassPost(-13.4, -13.4, wallH + 0.8, false);
          drawBrassPost(13.4, -13.4, wallH + 0.8, false);
        } else if (kind === 'left' || kind === 'right') {
          const isRight = kind === 'right';
          const x0 = isRight ? 12.5 : -14.0;
          const x1 = isRight ? 14.0 : -12.5;
          const midX = isRight ? 13.25 : -13.25;
          const lowerH = isFrontSide ? 7.8 : 10.2;
          const topH = isFrontSide ? 11.4 : 16.4;
          // Solid oak lower partition wall (tucks cleanly into front & back corner posts)
          isoBox(
            x0,
            -12.8,
            0,
            x1,
            12.8,
            lowerH,
            '#9c6b3d',
            '#8b5b31',
            '#734925',
            '#3b2310'
          );
          const faceX = isRight ? (isFrontSide ? 14.0 : 12.5) : isFrontSide ? -14.0 : -12.5;
          drawPlankSeams(faceX, -12.2, faceX, 12.2, 0.4, lowerH - 0.6, 6);
          // Middle dark steel channel rail
          isoBox(
            x0,
            -12.8,
            lowerH,
            x1,
            12.8,
            lowerH + 0.9,
            '#474c54',
            '#30343a',
            '#25282d',
            '#181a1e'
          );
          // Upper wrought-iron horse grille bars so horses in adjacent stalls can socialize
          ctx.strokeStyle = '#252930';
          ctx.lineWidth = isFrontSide ? 1.05 : 1.25;
          ctx.beginPath();
          for (let i = 1; i <= 5; i++) {
            const gy = -12.4 + (24.8 * i) / 6;
            ctx.moveTo(ix(midX, gy), iy(midX, gy, lowerH + 0.7));
            ctx.lineTo(ix(midX, gy), iy(midX, gy, topH - 0.6));
          }
          ctx.stroke();
          // Top oak-and-iron partition header rail
          isoBox(
            x0 - 0.1,
            -12.9,
            topH - 1.0,
            x1 + 0.1,
            12.9,
            topH + 0.3,
            '#a06e40',
            '#6c4321',
            '#543217',
            '#331e0d'
          );
        } else {
          // Classic Equestrian Dutch Stall Front (oy = +12.6..+14.0) with animated swinging V-yoke half-door!
          const sideH = isFrontSide ? 8.6 : 10.6;
          const yokeH = isFrontSide ? 6.0 : 7.6;
          const doorOpen = Math.max(0, Math.min(1, meta?.stallDoorOpen ?? 0));
          const faceY = isFrontSide ? 14.0 : 12.6;

          // Left & right stationary stall front shoulder panels flanking the Dutch doorway
          isoBox(-12.8, 12.6, 0, -5.2, 14.0, sideH, '#a37142', '#86572e', '#6d4421', STYLE_A_INK_OUTER);
          isoBox(5.2, 12.6, 0, 12.8, 14.0, sideH, '#a37142', '#86572e', '#6d4421', STYLE_A_INK_OUTER);
          drawPlankSeams(-12.4, faceY, -5.5, faceY, 0.4, sideH - 0.4, 3);
          drawPlankSeams(5.5, faceY, 12.4, faceY, 0.4, sideH - 0.4, 3);

          // Center Dutch V-yoke half-door: hinged at (-5.2, 13.3), swings smoothly outward (+y into barn aisle!)
          if (doorOpen <= 0.015) {
            isoBox(-5.3, 12.6, 0, 5.3, 14.0, yokeH, '#9b6a3c', '#82542b', '#69411f', STYLE_A_INK_OUTER);
            drawPlankSeams(-4.8, faceY, 4.8, faceY, 0.4, yokeH - 0.4, 4);

            // Crisp dark steel yoke rim across closed stall front
            ctx.strokeStyle = '#26292e';
            ctx.lineWidth = 1.45;
            ctx.beginPath();
            ctx.moveTo(ix(-12.6, 13.3), iy(-12.6, 13.3, sideH + 0.1));
            ctx.lineTo(ix(-5.3, 13.3), iy(-5.3, 13.3, sideH + 0.1));
            ctx.lineTo(ix(-4.3, 13.3), iy(-4.3, 13.3, yokeH + 0.1));
            ctx.lineTo(ix(4.3, 13.3), iy(4.3, 13.3, yokeH + 0.1));
            ctx.lineTo(ix(5.3, 13.3), iy(5.3, 13.3, sideH + 0.1));
            ctx.lineTo(ix(12.6, 13.3), iy(12.6, 13.3, sideH + 0.1));
            ctx.stroke();
          } else {
            // Stationary shoulder steel caps
            ctx.strokeStyle = '#26292e';
            ctx.lineWidth = 1.45;
            ctx.beginPath();
            ctx.moveTo(ix(-12.6, 13.3), iy(-12.6, 13.3, sideH + 0.1));
            ctx.lineTo(ix(-5.3, 13.3), iy(-5.3, 13.3, sideH + 0.1));
            ctx.moveTo(ix(5.3, 13.3), iy(5.3, 13.3, sideH + 0.1));
            ctx.lineTo(ix(12.6, 13.3), iy(12.6, 13.3, sideH + 0.1));
            ctx.stroke();

            // Swinging Dutch half-door leaf rotating 0° -> 86° outward (+oy into aisle) around hinge (-5.2, 13.3)
            const doorLen = 10.4;
            const theta = doorOpen * (Math.PI * 0.48);
            const hx = -5.2;
            const hy = 13.3;
            const tx = hx + doorLen * Math.cos(theta);
            const ty = hy + doorLen * Math.sin(theta);

            // Ground shadow under swinging Dutch door leaf
            ctx.save();
            ctx.strokeStyle = STYLE_A_SHADOW_NEUTRAL;
            ctx.lineWidth = 2.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(ix(hx, hy), iy(hx, hy, -0.4));
            ctx.lineTo(ix(tx, ty), iy(tx, ty, -0.4));
            ctx.stroke();
            ctx.restore();

            // Swinging oak half-door quad
            ctx.beginPath();
            ctx.moveTo(ix(hx, hy), iy(hx, hy, 0.3));
            ctx.lineTo(ix(tx, ty), iy(tx, ty, 0.3));
            ctx.lineTo(ix(tx, ty), iy(tx, ty, yokeH));
            ctx.lineTo(ix(hx, hy), iy(hx, hy, yokeH));
            ctx.closePath();
            ctx.fillStyle = '#8b5c31';
            ctx.fill();
            ctx.strokeStyle = STYLE_A_INK_OUTER;
            ctx.lineWidth = 1.15;
            ctx.stroke();

            // Vertical oak plank lines on swinging leaf
            drawPlankSeams(hx, hy, tx, ty, 0.5, yokeH - 0.3, 3);

            // Dark steel top yoke cap rail + iron hinge straps on swinging leaf
            ctx.strokeStyle = '#25282d';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(ix(hx, hy), iy(hx, hy, yokeH + 0.1));
            ctx.lineTo(ix(tx, ty), iy(tx, ty, yokeH + 0.1));
            ctx.stroke();
          }

          // Forged iron stall door slide latch on right shoulder + gleaming brass horse nameplate on left shoulder
          ctx.strokeStyle = '#24262a';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(ix(5.4, faceY), iy(5.4, faceY, 5.4));
          ctx.lineTo(ix(8.6, faceY), iy(8.6, faceY, 5.4));
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(ix(-11.4, faceY), iy(-11.4, faceY, 4.8));
          ctx.lineTo(ix(-6.8, faceY), iy(-6.8, faceY, 4.8));
          ctx.lineTo(ix(-6.8, faceY), iy(-6.8, faceY, 6.9));
          ctx.lineTo(ix(-11.4, faceY), iy(-11.4, faceY, 6.9));
          ctx.closePath();
          ctx.fillStyle = '#e5ba4b';
          ctx.fill();
          ctx.strokeStyle = '#5c3f12';
          ctx.lineWidth = 0.75;
          ctx.stroke();
        }
      };

      const aislePosts = [
        { x: -13.4, y: 13.4, d: isoDepth(-13.4, 13.4) },
        { x: 13.4, y: 13.4, d: isoDepth(13.4, 13.4) },
      ].sort((a, b) => a.d - b.d);

      const walls: { kind: 'back' | 'left' | 'right' | 'aisle'; depth: number }[] = [
        { kind: 'back' as const, depth: isoDepth(0, -13.3) },
        { kind: 'left' as const, depth: isoDepth(-13.3, 0) },
        { kind: 'right' as const, depth: isoDepth(13.3, 0) },
        { kind: 'aisle' as const, depth: isoDepth(0, 13.3) },
      ].sort((a, b) => a.depth - b.depth);

      if (drawBack) {
        // 1. Dark rubber stall mat perimeter curb
        ctx.beginPath();
        ctx.moveTo(ix(-14.2, -14.2), iy(-14.2, -14.2));
        ctx.lineTo(ix(14.2, -14.2), iy(14.2, -14.2));
        ctx.lineTo(ix(14.2, 14.2), iy(14.2, 14.2));
        ctx.lineTo(ix(-14.2, 14.2), iy(-14.2, 14.2));
        ctx.closePath();
        ctx.fillStyle = '#47413a';
        ctx.fill();
        ctx.strokeStyle = '#2d2822';
        ctx.lineWidth = 0.9;
        ctx.stroke();

        // 2. Plump layered golden straw bedding (tints smoothly when cleanliness drops!)
        const strawBase = shadeHex('#e6c468', -Math.round(dirtFactor * 42));
        const strawHi = shadeHex('#f3da8a', -Math.round(dirtFactor * 36));
        const strawBank = shadeHex('#cfa446', -Math.round(dirtFactor * 40));

        ctx.beginPath();
        ctx.moveTo(ix(-13.2, -13.2), iy(-13.2, -13.2));
        ctx.lineTo(ix(13.2, -13.2), iy(13.2, -13.2));
        ctx.lineTo(ix(13.2, 13.2), iy(13.2, 13.2));
        ctx.lineTo(ix(-13.2, 13.2), iy(-13.2, 13.2));
        ctx.closePath();
        ctx.fillStyle = strawBase;
        ctx.fill();
        ctx.strokeStyle = strawBank;
        ctx.lineWidth = 1.0;
        ctx.stroke();

        // Raised sunlit center straw cushion
        ctx.beginPath();
        ctx.moveTo(ix(-9.5, -9.5), iy(-9.5, -9.5, 0.5));
        ctx.lineTo(ix(9.5, -9.5), iy(9.5, -9.5, 0.5));
        ctx.lineTo(ix(9.5, 9.5), iy(9.5, 9.5, 0.5));
        ctx.lineTo(ix(-9.5, 9.5), iy(-9.5, 9.5, 0.5));
        ctx.closePath();
        ctx.fillStyle = strawHi;
        ctx.fill();

        // Deterministic fine straw wisps scattered across the bedding
        ctx.lineCap = 'round';
        ctx.lineWidth = 0.95;
        for (let i = 0; i < 14; i++) {
          const sx = (sh(i * 3 + 1) - 0.5) * 21;
          const sy = (sh(i * 3 + 2) - 0.5) * 21;
          const ang = sh(i * 3 + 3) * Math.PI;
          const dx = Math.cos(ang) * 2.4;
          const dy = Math.sin(ang) * 2.4;
          ctx.strokeStyle = i % 2 === 0 ? strawBank : '#faebae';
          ctx.beginPath();
          ctx.moveTo(ix(sx - dx, sy - dy), iy(sx - dx, sy - dy, 0.4));
          ctx.lineTo(ix(sx + dx, sy + dy), iy(sx + dx, sy + dy, 0.4));
          ctx.stroke();
        }

        // Soiled damp bedding patches & realistic manure spots when stall needs mucking
        if (dirtFactor > 0.05) {
          const spotCount = Math.max(1, Math.round(dirtFactor * 5));
          for (let s = 0; s < spotCount; s++) {
            const mx = (sh(70 + s * 2) - 0.5) * 14;
            const my = (sh(71 + s * 2) - 0.5) * 14;
            const px = ix(mx, my);
            const py = iy(mx, my, 0.5);
            ctx.fillStyle = `rgba(82, 54, 24, ${(0.28 + dirtFactor * 0.34).toFixed(2)})`;
            ctx.beginPath();
            ctx.ellipse(px, py, 3.2 + dirtFactor * 1.4, 1.7 + dirtFactor * 0.7, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#4c3217';
            ctx.beginPath();
            ctx.arc(px - 0.8, py - 0.3, 1.1, 0, Math.PI * 2);
            ctx.arc(px + 1.0, py + 0.2, 0.95, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 3. Draw back stall walls (depth <= 0) + back-facing aisle corner posts before interior furnishings & horses
        for (const w of walls) {
          if (w.depth <= 0) drawWallPart(w.kind, false);
        }
        for (const p of aislePosts) {
          if (p.d <= 0) drawBrassPost(p.x, p.y, 14.0, true);
        }

        // 4. 3D Corner Wrought-Iron Hay Manger (reflects live Grass Hay vs Alfalfa stock!)
        const stock = meta?.hayStock;
        const fillRatio = stock ? stock.fillRatio : 1;
        const alfRatio = stock ? stock.alfalfaRatio : 0;
        const hayMain =
          alfRatio > 0.55 ? '#86b35e' : alfRatio > 0.18 ? '#b8ba54' : '#ecc962';
        const hayDark =
          alfRatio > 0.55 ? '#5c843c' : alfRatio > 0.18 ? '#8a913a' : '#c99c35';

        const hx = ix(-8.6, -8.6);
        const hy = iy(-8.6, -8.6, 5.2);
        // Dark wrought-iron manger backplate & basket
        if (fillRatio > 0.02) {
          ctx.fillStyle = hayDark;
          ctx.beginPath();
          ctx.ellipse(hx, hy - 1.2, 5.2, 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = hayMain;
          ctx.beginPath();
          ctx.ellipse(hx - 0.3, hy - 2.3, 4.6, 2.7, 0, 0, Math.PI * 2);
          ctx.fill();
          // Subtle alfalfa blossom specks or golden hay strands
          ctx.fillStyle = alfRatio > 0.45 ? '#b99be0' : '#faea9e';
          ctx.fillRect(hx - 2.2, hy - 3.2, 1.3, 1.1);
          ctx.fillRect(hx + 1.1, hy - 2.4, 1.2, 1.0);
        }
        // Curved wrought-iron manger grate bars in front of the hay
        ctx.strokeStyle = '#25282e';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(hx - 5.0, hy - 2.4);
        ctx.quadraticCurveTo(hx, hy + 2.8, hx + 5.0, hy - 2.4);
        for (let b = -3.2; b <= 3.2; b += 1.6) {
          ctx.moveTo(hx + b, hy - 3.4);
          ctx.lineTo(hx + b * 0.72, hy + 0.9);
        }
        ctx.stroke();

        // 5. 3D Hanging Barn Water Bucket on the back wall
        const bx = ix(7.4, -9.2);
        const by = iy(7.4, -9.2, 5.4);
        // Bucket body (tapered cylinder)
        ctx.beginPath();
        ctx.moveTo(bx - 3.2, by - 4.2);
        ctx.lineTo(bx + 3.2, by - 4.2);
        ctx.lineTo(bx + 2.5, by + 0.8);
        ctx.quadraticCurveTo(bx, by + 2.0, bx - 2.5, by + 0.8);
        ctx.closePath();
        ctx.fillStyle = '#396f9c';
        ctx.fill();
        // Right shaded half for crisp 3D cylindrical volume
        ctx.beginPath();
        ctx.moveTo(bx, by - 4.2);
        ctx.lineTo(bx + 3.2, by - 4.2);
        ctx.lineTo(bx + 2.5, by + 0.8);
        ctx.quadraticCurveTo(bx + 1.2, by + 1.5, bx, by + 1.4);
        ctx.closePath();
        ctx.fillStyle = 'rgba(20, 42, 64, 0.34)';
        ctx.fill();
        ctx.strokeStyle = '#1f3b54';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(bx - 3.2, by - 4.2);
        ctx.lineTo(bx - 2.5, by + 0.8);
        ctx.quadraticCurveTo(bx, by + 2.0, bx + 2.5, by + 0.8);
        ctx.lineTo(bx + 3.2, by - 4.2);
        ctx.stroke();
        // Bucket rim & shimmering water surface
        ctx.fillStyle = '#7ac6e8';
        ctx.strokeStyle = '#c4d8e8';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.ellipse(bx, by - 4.2, 3.3, 1.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Curved wire handle hooked up to the wall
        ctx.strokeStyle = '#5a636e';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(bx - 2.8, by - 4.3);
        ctx.quadraticCurveTo(bx, by - 7.8, bx + 2.8, by - 4.3);
        ctx.stroke();

        // 6. Mineral Salt Lick Block mounted on the back timber wall
        isoBox(
          -1.4,
          -12.2,
          6.8,
          1.4,
          -10.0,
          9.2,
          '#f8e5e0',
          '#eac7be',
          '#d8aca2',
          '#7a564f'
        );
      }

      if (drawFront) {
        // 7. Draw front stall partitions / Dutch V-yoke aisle stall front + front brass-finial corner posts (AFTER horses!)
        for (const w of walls) {
          if (w.depth > 0) drawWallPart(w.kind, true);
        }
        for (const p of aislePosts) {
          if (p.d > 0) drawBrassPost(p.x, p.y, 11.8, true);
        }
      }
      break;
    }

    case 'hay_bin': {
      // Wooden barn hay pallet + dynamic 0-4 stacked bales reflecting live Grass Hay (golden) & Alfalfa (leafy green) stock!
      const stock = meta?.hayStock ?? {
        fillRatio: 1,
        totalBales: 4,
        grassBales: 4,
        alfalfaBales: 0,
        alfalfaRatio: 0,
      };

      // Low slatted timber pallet on the barn floor (always visible when empty or partially stocked!)
      isoBox(-8.5, -7.5, 0, 8.5, 7.5, 1.4, '#9c6e3e', '#7a522b', '#613f1e', '#3d2610');
      ctx.strokeStyle = 'rgba(48, 28, 12, 0.45)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (const sy of [-4, 0, 4]) {
        ctx.moveTo(ix(-8.2, sy), iy(-8.2, sy, 1.45));
        ctx.lineTo(ix(8.2, sy), iy(8.2, sy, 1.45));
      }
      ctx.stroke();

      if (stock.totalBales === 0) {
        // A few stray wisps of hay on the empty wooden pallet
        ctx.strokeStyle = '#d4b255';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(ix(-4, -2), iy(-4, -2, 1.6));
        ctx.lineTo(ix(-1, -1), iy(-1, -1, 1.6));
        ctx.moveTo(ix(2, 2.5), iy(2, 2.5, 1.6));
        ctx.lineTo(ix(5, 1.5), iy(5, 1.5, 1.6));
        ctx.stroke();
        break;
      }

      const drawBale = (bx: number, by: number, bz: number, isAlfalfa: boolean) => {
        if (isAlfalfa) {
          isoBox(bx - 5, by - 3.5, bz, bx + 5, by + 3.5, bz + 6, '#8cb863', '#6b9647', '#517534', '#2d471a');
          ctx.strokeStyle = '#7a5926';
        } else {
          isoBox(bx - 5, by - 3.5, bz, bx + 5, by + 3.5, bz + 6, '#f2d579', '#dfb44b', '#c29732', '#7a5a18');
          ctx.strokeStyle = '#85601a';
        }
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        for (const ox of [-2, 2]) {
          ctx.moveTo(ix(bx + ox, by - 3.5), iy(bx + ox, by - 3.5, bz + 6));
          ctx.lineTo(ix(bx + ox, by + 3.5), iy(bx + ox, by + 3.5, bz + 6));
          if (isFaceVisible(0, 1)) {
            ctx.lineTo(ix(bx + ox, by + 3.5), iy(bx + ox, by + 3.5, bz));
          } else {
            ctx.moveTo(ix(bx + ox, by - 3.5), iy(bx + ox, by - 3.5, bz + 6));
            ctx.lineTo(ix(bx + ox, by - 3.5), iy(bx + ox, by - 3.5, bz));
          }
        }
        ctx.stroke();
        // Subtle clover/blossom flecks on top of lush leafy Alfalfa bales
        if (isAlfalfa) {
          ctx.fillStyle = 'rgba(182, 138, 214, 0.72)';
          ctx.fillRect(ix(bx - 2.2, by - 0.8), iy(bx - 2.2, by - 0.8, bz + 6.2), 1.4, 1.0);
          ctx.fillRect(ix(bx + 1.4, by + 0.9), iy(bx + 1.4, by + 0.9, bz + 6.2), 1.2, 0.9);
        }
      };

      // Assign forage types to the visible bale slots (Alfalfa bales placed prominently on front/top slots!)
      const slotSpecs: { x: number; y: number; z: number }[] = [
        { x: -3, y: -3, z: 1.4 },
        { x: 3.5, y: 2, z: 1.4 },
        { x: -3, y: 4.5, z: 1.4 },
        { x: 0, y: 0.5, z: 7.4 },
      ];
      const activeSlots = slotSpecs.slice(0, stock.totalBales).map((slot, idx) => ({
        ...slot,
        isAlfalfa: idx >= stock.grassBales,
      }));
      // Sort ground-tier bales back-to-front by screen depth, then draw top-tier bale on top
      const groundBales = activeSlots
        .filter((s) => s.z < 5)
        .sort((a, b) => isoDepth(a.x, a.y) - isoDepth(b.x, b.y));
      for (const s of groundBales) drawBale(s.x, s.y, s.z, s.isAlfalfa);
      for (const s of activeSlots) {
        if (s.z >= 5) drawBale(s.x, s.y, s.z, s.isAlfalfa);
      }
      break;
    }

    case 'tack_rack': {
      const tackCond = meta?.tackCondition ?? 100;
      const isDirty = tackCond < 50;
      const ends = [-6.2, 6.2].sort((a, b) => isoDepth(a, 0) - isoDepth(b, 0));
      drawStyleAEllipseShadow(ctx, cx, cy + 0.6, 10.5, 4.8, false, 1.4, 0.8);

      const drawAFrame = (ex: number) => {
        ctx.lineCap = 'round';
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(ix(ex, -3.8), iy(ex, -3.8, 0));
        ctx.lineTo(ix(ex, 0), iy(ex, 0, 11.4));
        ctx.lineTo(ix(ex, 3.8), iy(ex, 3.8, 0));
        ctx.stroke();
        ctx.strokeStyle = '#7a4d28';
        ctx.lineWidth = 1.9;
        ctx.stroke();
      };
      drawAFrame(ends[0]);

      // Heavy timber saddle-horse top beam
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(ix(-8.2, 0), iy(-8.2, 0, 11.4));
      ctx.lineTo(ix(8.2, 0), iy(8.2, 0, 11.4));
      ctx.stroke();
      ctx.strokeStyle = '#996438';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Quilted white saddle pad draped cleanly beneath the leather saddle
      const frontY = isFaceVisible(0, 1) ? 4.8 : -4.8;
      const backY = -frontY;
      ctx.fillStyle = isDirty ? '#cfc6b4' : '#f7f4ec';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ix(-5.8, backY), iy(-5.8, backY, 8.2));
      ctx.lineTo(ix(5.8, backY), iy(5.8, backY, 8.2));
      ctx.lineTo(ix(6.2, 0), iy(6.2, 0, 13.4));
      ctx.lineTo(ix(5.8, frontY), iy(5.8, frontY, 6.2));
      ctx.lineTo(ix(-5.8, frontY), iy(-5.8, frontY, 6.2));
      ctx.lineTo(ix(-6.2, 0), iy(-6.2, 0, 13.4));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sculpted Style A leather English saddle draped over the pad
      const saddleCol = isDirty ? '#7a6856' : '#6e3318';
      const saddleHi = isDirty ? '#998672' : celShiftHex('#6e3318', 24);
      ctx.fillStyle = saddleCol;
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ix(-4.8, backY * 0.85), iy(-4.8, backY * 0.85, 9.2));
      ctx.lineTo(ix(4.8, backY * 0.85), iy(4.8, backY * 0.85, 9.2));
      ctx.lineTo(ix(5.6, 0), iy(5.6, 0, 14.0));
      ctx.lineTo(ix(4.8, frontY * 0.85), iy(4.8, frontY * 0.85, 7.6));
      ctx.lineTo(ix(-4.8, frontY * 0.85), iy(-4.8, frontY * 0.85, 7.6));
      ctx.lineTo(ix(-5.6, 0), iy(-5.6, 0, 14.0));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Shiny steel stirrup iron hanging on front flap
      ctx.strokeStyle = '#adb7bf';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ix(0, frontY * 0.5), iy(0, frontY * 0.5, 11.2));
      ctx.lineTo(ix(0, frontY * 0.85), iy(0, frontY * 0.85, 6.2));
      ctx.stroke();
      ctx.strokeStyle = '#c8d2da';
      ctx.beginPath();
      ctx.arc(ix(0, frontY * 0.85), iy(0, frontY * 0.85, 5.2), 1.4, 0, Math.PI * 2);
      ctx.stroke();

      if (isDirty) {
        ctx.fillStyle = 'rgba(220, 210, 192, 0.78)';
        ctx.fillRect(ix(-1, 0) - 2, iy(-1, 0, 11.4), 2.2, 1.5);
        ctx.fillRect(ix(2, frontY * 0.25), iy(2, frontY * 0.25, 9.8), 2.2, 1.5);
      } else {
        ctx.strokeStyle = saddleHi;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(ix(-3.6, 0), iy(-3.6, 0, 13.0));
        ctx.lineTo(ix(3.6, 0), iy(3.6, 0, 13.0));
        ctx.stroke();
      }
      drawAFrame(ends[1]);
      break;
    }

    case 'wash_bay': {
      // Non-slip dark rubber wash bay mat with wet sheen & stainless drain grate
      ctx.beginPath();
      ctx.moveTo(ix(-11.5, -11.5), iy(-11.5, -11.5));
      ctx.lineTo(ix(11.5, -11.5), iy(11.5, -11.5));
      ctx.lineTo(ix(11.5, 11.5), iy(11.5, 11.5));
      ctx.lineTo(ix(-11.5, 11.5), iy(-11.5, 11.5));
      ctx.closePath();
      ctx.fillStyle = '#53606b';
      ctx.fill();
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Subtle glossy wet water sheen across the wash pad
      ctx.fillStyle = 'rgba(130, 210, 242, 0.22)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 0.5, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Recessed stainless steel center floor drain grate
      ctx.fillStyle = '#8b9ba6';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.moveTo(ix(-4.2, -4.2), iy(-4.2, -4.2));
      ctx.lineTo(ix(4.2, -4.2), iy(4.2, -4.2));
      ctx.lineTo(ix(4.2, 4.2), iy(4.2, 4.2));
      ctx.lineTo(ix(-4.2, 4.2), iy(-4.2, 4.2));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#33404a';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (const s of [-2, 0, 2]) {
        ctx.moveTo(ix(-3.6, s), iy(-3.6, s));
        ctx.lineTo(ix(3.6, s), iy(3.6, s));
      }
      ctx.stroke();

      // Galvanized overhead wash-boom stand + coiled cobalt rubber hose & brass nozzle
      const postX = ix(-6.5, 5.5);
      const postY = iy(-6.5, 5.5);
      const boomTipX = ix(4.5, 5.5);
      const boomTipY = iy(4.5, 5.5, 19);
      ctx.lineCap = 'round';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(postX, postY);
      ctx.lineTo(postX, postY - 19);
      ctx.lineTo(boomTipX, boomTipY);
      ctx.stroke();
      ctx.strokeStyle = '#8a99a6';
      ctx.lineWidth = 2.1;
      ctx.stroke();

      // Coiled cobalt rubber wash hose + brass nozzle hanging from boom
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(postX + 0.5, postY - 10, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#2e8fe0';
      ctx.lineWidth = 1.9;
      ctx.stroke();
      // Hanging hose line & gleaming brass spray nozzle
      ctx.strokeStyle = '#2e8fe0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(boomTipX, boomTipY);
      ctx.quadraticCurveTo(boomTipX + 2, boomTipY + 5, boomTipX - 1.5, boomTipY + 8.5);
      ctx.stroke();
      ctx.fillStyle = '#e5b94c';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(boomTipX - 1.5, boomTipY + 8.8, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'water_trough': {
      // Style A 3D cel-shaded galvanized oval water trough with rolled rim & sparkling water!
      const lvl = meta?.troughLevel ?? 100;
      drawStyleAEllipseShadow(ctx, cx, cy + 0.8, 14.8, 7.2, true, 2.2, 1.0);
      drawStyleACylinder(ctx, cx, cy + 0.4, 13.8, 6.6, 7.6, '#96a5b0', '#c8d4dc', 1.35);

      // Horizontal embossed galvanized ribs
      ctx.strokeStyle = 'rgba(42, 54, 64, 0.36)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 3.2, 13.4, 6.2, 0, 0.15, Math.PI - 0.15);
      ctx.stroke();

      // Inner water surface (turns greenish-pale when low/unscrubbed)
      const waterFill = lvl < 35 ? '#759168' : lvl < 65 ? '#5da7bd' : '#4ec0ed';
      ctx.fillStyle = waterFill;
      ctx.strokeStyle = '#3b4a54';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 7.1, 11.8, 5.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Crisp sunlit water shimmer arc
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(cx - 2.2, cy - 7.8, 5.4, 2.1, -0.1, Math.PI * 1.1, Math.PI * 1.75);
      ctx.stroke();
      break;
    }

    case 'auto_waterer': {
      // Style A heated stainless pasture auto-waterer with rubber base ring, dome bowl & warm LED
      drawStyleAEllipseShadow(ctx, cx, cy + 1.0, 11.4, 5.6, true, 2.0, 1.0);
      drawStyleACylinder(ctx, cx, cy + 0.8, 10.6, 5.1, 2.2, '#47545e', '#5d6d7a', 1.2);
      drawStyleACylinder(ctx, cx, cy - 1.2, 9.6, 4.7, 10.2, '#b6c5d1', '#dce6ee', 1.3);

      // Sparkling heated drinking basin
      ctx.fillStyle = '#42c8f5';
      ctx.strokeStyle = '#2d4a5c';
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 11.4, 7.9, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(cx - 2.2, cy - 11.8, 2.4, Math.PI * 1.1, Math.PI * 1.8);
      ctx.stroke();

      // Warm glowing heater indicator LED with dark bezel
      ctx.fillStyle = '#ff6e2e';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(cx + 5.6, cy - 5.0, 1.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe596';
      ctx.beginPath();
      ctx.arc(cx + 5.1, cy - 5.4, 0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'maintenance_shed': {
      // Isometric ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.moveTo(ix(-12, -10), iy(-12, -10, -1));
      ctx.lineTo(ix(14, -10), iy(14, -10, -1));
      ctx.lineTo(ix(14, 12), iy(14, 12, -1));
      ctx.lineTo(ix(-12, 12), iy(-12, 12, -1));
      ctx.closePath();
      ctx.fill();

      // Main 3D isometric sage-timber garage walls
      isoBox(-11, -9, 0, 11, 9, 17, '#7c8c76', '#74856e', '#586653', '#2d362a');

      // Open tractor bay on front wall (oy = +9) when visible, else neat rear service door on oy = -9!
      if (isFaceVisible(0, 1)) {
        ctx.fillStyle = '#252b23';
        ctx.beginPath();
        ctx.moveTo(ix(-7.5, 9), iy(-7.5, 9, 0));
        ctx.lineTo(ix(6.5, 9), iy(6.5, 9, 0));
        ctx.lineTo(ix(6.5, 9), iy(6.5, 9, 12.5));
        ctx.lineTo(ix(-7.5, 9), iy(-7.5, 9, 12.5));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#e8e3d5';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Small green & yellow utility tractor parked inside the isometric bay
        isoBox(-5, 5.5, 2.5, 4, 9.5, 8, '#44a84c', '#348c3c', '#266b2c', '#18421c');
        ctx.fillStyle = '#f2c938';
        ctx.beginPath();
        ctx.arc(ix(-3, 9.5), iy(-3, 9.5, 2.2), 2.8, 0, Math.PI * 2);
        ctx.arc(ix(3, 9.5), iy(3, 9.5, 2.0), 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Rear timber service door & vent on back wall (oy = -9)
        ctx.fillStyle = '#4e5c4a';
        ctx.beginPath();
        ctx.moveTo(ix(-3.5, -9), iy(-3.5, -9, 0));
        ctx.lineTo(ix(3.5, -9), iy(3.5, -9, 0));
        ctx.lineTo(ix(3.5, -9), iy(3.5, -9, 11.5));
        ctx.lineTo(ix(-3.5, -9), iy(-3.5, -9, 11.5));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#d9d3c3';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Side window on whichever side wall (ox = +11 or ox = -11) faces the camera
      const winX = isFaceVisible(1, 0) ? 11 : -11;
      ctx.fillStyle = '#9dd0e3';
      ctx.beginPath();
      ctx.moveTo(ix(winX, -3.5), iy(winX, -3.5, 7));
      ctx.lineTo(ix(winX, 3.5), iy(winX, 3.5, 7));
      ctx.lineTo(ix(winX, 3.5), iy(winX, 3.5, 13));
      ctx.lineTo(ix(winX, -3.5), iy(winX, -3.5, 13));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#e8e3d5';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Overhanging 3D isometric slate gable roof
      isoGableRoof(-12.5, -10.5, 12.5, 10.5, 16.5, 26.5, '#596670', '#414b52', '#586653', '#22282c');
      break;
    }

    case 'hay_feeder': {
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.moveTo(ix(-9, -6.5), iy(-9, -6.5, -0.5));
      ctx.lineTo(ix(10, -6.5), iy(10, -6.5, -0.5));
      ctx.lineTo(ix(10, 7.5), iy(10, 7.5, -0.5));
      ctx.lineTo(ix(-9, 7.5), iy(-9, 7.5, -0.5));
      ctx.closePath();
      ctx.fill();

      const corners: [number, number][] = [
        [-8, -5.5],
        [8, -5.5],
        [-8, 5.5],
        [8, 5.5],
      ];
      // Back corner posts
      ctx.strokeStyle = '#4f3117';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const [px, py] of corners) {
        if (isoDepth(px, py) <= 0) {
          ctx.moveTo(ix(px, py), iy(px, py, 0));
          ctx.lineTo(ix(px, py), iy(px, py, 13.5));
        }
      }
      ctx.stroke();

      // Isometric wooden hay crib base + dynamic hay mound reflecting Grass Hay (golden), Alfalfa (leafy green), or empty!
      const stock = meta?.hayStock ?? {
        fillRatio: 1,
        totalBales: 4,
        grassBales: 4,
        alfalfaBales: 0,
        alfalfaRatio: 0,
      };
      const cribTopCol = stock.totalBales === 0 ? '#5c3b1e' : stock.alfalfaRatio >= 0.65 ? '#75994d' : '#c7973c';
      isoBox(-8, -5.5, 0, 8, 5.5, 5.5, cribTopCol, '#8c5c30', '#6e4722', '#422911');

      if (stock.fillRatio > 0) {
        const moundTopZ = 5.9 + stock.fillRatio * 4.2;
        if (stock.alfalfaRatio <= 0.02) {
          // Pure golden Grass Hay mound
          isoBox(-6.5, -4, 5, 6.5, 4, moundTopZ, '#f2d372', '#dfb449', '#c2952e', '#8c691c');
        } else if (stock.alfalfaRatio >= 0.98) {
          // Pure leafy green Alfalfa mound + subtle lavender blossom flecks
          isoBox(-6.5, -4, 5, 6.5, 4, moundTopZ, '#8cb863', '#6b9647', '#517534', '#2d471a');
          ctx.fillStyle = 'rgba(182, 138, 214, 0.75)';
          ctx.fillRect(ix(-3, -1), iy(-3, -1, moundTopZ + 0.2), 1.5, 1.1);
          ctx.fillRect(ix(2.5, 1), iy(2.5, 1, moundTopZ + 0.2), 1.4, 1.0);
        } else {
          // Mixed Grass Hay & Alfalfa split proportionally across the crib (depth-sorted!)
          const splitX = -6.5 + 13 * (1 - stock.alfalfaRatio);
          const halves = [
            {
              x0: -6.5,
              x1: splitX,
              isAlfalfa: false,
              depth: isoDepth((-6.5 + splitX) * 0.5, 0),
            },
            {
              x0: splitX,
              x1: 6.5,
              isAlfalfa: true,
              depth: isoDepth((splitX + 6.5) * 0.5, 0),
            },
          ].sort((a, b) => a.depth - b.depth);
          for (const h of halves) {
            if (h.x1 - h.x0 < 0.8) continue;
            if (h.isAlfalfa) {
              isoBox(h.x0, -4, 5, h.x1, 4, moundTopZ, '#8cb863', '#6b9647', '#517534', '#2d471a');
            } else {
              isoBox(h.x0, -4, 5, h.x1, 4, moundTopZ, '#f2d372', '#dfb449', '#c2952e', '#8c691c');
            }
          }
        }
      }

      // Front corner posts & rack bars on the visible long side
      ctx.strokeStyle = '#5c391c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const [px, py] of corners) {
        if (isoDepth(px, py) > 0) {
          ctx.moveTo(ix(px, py), iy(px, py, 0));
          ctx.lineTo(ix(px, py), iy(px, py, 13.5));
        }
      }
      ctx.stroke();
      const barY = isFaceVisible(0, 1) ? 5.5 : -5.5;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      for (const sx of [-4, 0, 4]) {
        ctx.moveTo(ix(sx, barY), iy(sx, barY, 5.2));
        ctx.lineTo(ix(sx, barY), iy(sx, barY, 11.5));
      }
      ctx.stroke();

      // 3D isometric pitched cedar canopy roof
      isoGableRoof(-9.5, -7, 9.5, 7, 13, 20.5, '#824f31', '#633b23', '#6e4328', '#3b2011');
      break;
    }

    case 'run_in_shed': {
      // Isometric ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.moveTo(ix(-12, -9), iy(-12, -9, -1));
      ctx.lineTo(ix(13, -9), iy(13, -9, -1));
      ctx.lineTo(ix(13, 10), iy(13, 10, -1));
      ctx.lineTo(ix(-12, 10), iy(-12, 10, -1));
      ctx.closePath();
      ctx.fill();

      // Shaded interior floor + straw bedding inside the open 3-sided shelter
      ctx.fillStyle = '#b89448';
      ctx.beginPath();
      ctx.moveTo(ix(-11, -8), iy(-11, -8, 0));
      ctx.lineTo(ix(11, -8), iy(11, -8, 0));
      ctx.lineTo(ix(11, 8), iy(11, 8, 0));
      ctx.lineTo(ix(-11, 8), iy(-11, 8, 0));
      ctx.closePath();
      ctx.fill();

      // 4 shelter sides sorted strictly back-to-front by screen depth!
      const sides: { depth: number; draw: () => void }[] = [
        {
          // Solid back wall (oy = -8, height 19)
          depth: isoDepth(0, -8),
          draw: () => {
            const frontFacing = isFaceVisible(0, -1);
            ctx.fillStyle = frontFacing ? '#754927' : '#3b2414';
            ctx.beginPath();
            ctx.moveTo(ix(-11, -8), iy(-11, -8, 0));
            ctx.lineTo(ix(11, -8), iy(11, -8, 0));
            ctx.lineTo(ix(11, -8), iy(11, -8, 19));
            ctx.lineTo(ix(-11, -8), iy(-11, -8, 19));
            ctx.closePath();
            ctx.fill();
            if (frontFacing) {
              ctx.strokeStyle = '#382110';
              ctx.lineWidth = 1.05;
              ctx.stroke();
            }
          },
        },
        {
          // Solid left wall (ox = -11, sloped 19 -> 15)
          depth: isoDepth(-11, 0),
          draw: () => {
            const frontFacing = isFaceVisible(-1, 0);
            ctx.fillStyle = frontFacing ? '#6e4424' : '#4d301a';
            ctx.beginPath();
            ctx.moveTo(ix(-11, -8), iy(-11, -8, 0));
            ctx.lineTo(ix(-11, 8), iy(-11, 8, 0));
            ctx.lineTo(ix(-11, 8), iy(-11, 8, 15));
            ctx.lineTo(ix(-11, -8), iy(-11, -8, 19));
            ctx.closePath();
            ctx.fill();
            if (frontFacing) {
              ctx.strokeStyle = '#382110';
              ctx.lineWidth = 1.05;
              ctx.stroke();
            }
          },
        },
        {
          // Solid right wall (ox = +11, sloped 19 -> 15)
          depth: isoDepth(11, 0),
          draw: () => {
            const frontFacing = isFaceVisible(1, 0);
            ctx.fillStyle = frontFacing ? '#6e4424' : '#4d301a';
            ctx.beginPath();
            ctx.moveTo(ix(11, -8), iy(11, -8, 0));
            ctx.lineTo(ix(11, 8), iy(11, 8, 0));
            ctx.lineTo(ix(11, 8), iy(11, 8, 15));
            ctx.lineTo(ix(11, -8), iy(11, -8, 19));
            ctx.closePath();
            ctx.fill();
            if (frontFacing) {
              ctx.strokeStyle = '#382110';
              ctx.lineWidth = 1.05;
              ctx.stroke();
            }
          },
        },
        {
          // Open bay front timber support posts (oy = +8, height 15)
          depth: isoDepth(0, 8),
          draw: () => {
            ctx.strokeStyle = '#5c381c';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            for (const px of [-10.5, 0, 10.5]) {
              ctx.moveTo(ix(px, 8), iy(px, 8, 0));
              ctx.lineTo(ix(px, 8), iy(px, 8, 15));
            }
            ctx.stroke();
          },
        },
      ];
      sides.sort((a, b) => a.depth - b.depth);
      for (const s of sides) s.draw();

      // Overhanging sloped isometric timber shingle roof (higher at back oy=-9.5, sloping to front oy=9.5)
      ctx.fillStyle = isFaceVisible(0, 1) ? '#634029' : '#533521';
      ctx.beginPath();
      ctx.moveTo(ix(-12.5, -9.5), iy(-12.5, -9.5, 20.5));
      ctx.lineTo(ix(12.5, -9.5), iy(12.5, -9.5, 20.5));
      ctx.lineTo(ix(12.5, 9.5), iy(12.5, 9.5, 14.5));
      ctx.lineTo(ix(-12.5, 9.5), iy(-12.5, 9.5, 14.5));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#361f12';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(35, 18, 9, 0.4)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (const f of [0.33, 0.67]) {
        const ry = -9.5 + 19 * f;
        const rz = 20.5 - 6 * f;
        ctx.moveTo(ix(-12.2, ry), iy(-12.2, ry, rz));
        ctx.lineTo(ix(12.2, ry), iy(12.2, ry, rz));
      }
      ctx.stroke();
      break;
    }

    case 'tree_oak': {
      const b = meta?.biome ?? 'meadow';
      const seed = meta?.tileSeed ?? 0;
      const variant = seed % 3;
      const lean = ((seed % 5) - 2) * 0.6;
      const sway = (meta?.windSway ?? 0) * 1.4;

      // Grounded lower-right Style A directional cast shadow
      drawStyleAEllipseShadow(ctx, cx, cy + 1.4, 17.2, 7.6, true, 5.5, 1.4);
      drawStyleAEllipseShadow(ctx, cx, cy + 1.0, 9.6, 4.4, true, 1.2, 0.5);

      // Sculpted Style A tapered bark trunk with root flare & espresso outer ink
      ctx.fillStyle = '#5e3d21';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 5.4, cy + 1.6);
      ctx.quadraticCurveTo(cx - 3.2, cy - 4, cx - 2.8 + lean * 0.4 + sway * 0.25, cy - 17);
      ctx.lineTo(cx + 2.8 + lean * 0.4 + sway * 0.25, cy - 17);
      ctx.quadraticCurveTo(cx + 3.2, cy - 4, cx + 5.4, cy + 1.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sunlit left bark rim & subtle grain crease
      ctx.fillStyle = '#855a36';
      ctx.beginPath();
      ctx.moveTo(cx - 4.3, cy + 1.0);
      ctx.quadraticCurveTo(cx - 2.5, cy - 4, cx - 2.3 + lean * 0.4 + sway * 0.25, cy - 16.5);
      ctx.lineTo(cx - 0.3 + lean * 0.4 + sway * 0.25, cy - 16.5);
      ctx.lineTo(cx - 1.0, cy + 1.0);
      ctx.closePath();
      ctx.fill();

      // Biome-themed Style A cel-shaded deciduous canopy with gentle wind sway!
      let baseCanopy = '#488d36';
      let midSide = '#38752a';
      let hiCrown = '#6db852';
      if (b === 'autumn') {
        if (variant === 0) {
          baseCanopy = '#cc422a'; midSide = '#a82c1c'; hiCrown = '#eb7238';
        } else if (variant === 1) {
          baseCanopy = '#de7926'; midSide = '#b85719'; hiCrown = '#f5ad42';
        } else {
          baseCanopy = '#d9a628'; midSide = '#b0801a'; hiCrown = '#f5d054';
        }
      } else if (b === 'desert') {
        baseCanopy = '#85a14d'; midSide = '#6b853c'; hiCrown = '#a9c469';
      } else if (b === 'bluegrass') {
        baseCanopy = '#3a8c4c'; midSide = '#2b703a'; hiCrown = '#5cb36d';
      } else if (b === 'tuscany') {
        // Silvery Mediterranean Olive tree canopy
        baseCanopy = '#779458'; midSide = '#5d7845'; hiCrown = '#a8c28a';
      } else if (b === 'highlands') {
        // Deep mossy Scottish highland oak
        baseCanopy = '#427038'; midSide = '#2f5427'; hiCrown = '#619152';
      } else if (b === 'sakura') {
        // Blossoming pink Cherry Blossom (Sakura) canopy!
        if (variant === 0) {
          baseCanopy = '#f5a6c2'; midSide = '#de7c9f'; hiCrown = '#ffd6e6';
        } else if (variant === 1) {
          baseCanopy = '#f28aad'; midSide = '#d4668c'; hiCrown = '#ffc2d9';
        } else {
          baseCanopy = '#fae1eb'; midSide = '#e6b1c6'; hiCrown = '#fff5f9';
        }
      } else if (b === 'iceland') {
        // Subarctic mossy birch canopy
        baseCanopy = '#6d9142'; midSide = '#527030'; hiCrown = '#93b860';
      }

      const cxT = cx + lean + sway;
      // Layered Style A cel-shaded foliage puffs (outer espresso ink + warm sunlit crown + cool shadow crescent)
      drawStyleAFoliagePuff(ctx, cxT + 9.2, cy - 22.0, 9.2, 7.6, midSide, 1.35);
      drawStyleAFoliagePuff(ctx, cxT - 9.2, cy - 22.5, 9.8, 8.0, baseCanopy, 1.35);
      drawStyleAFoliagePuff(ctx, cxT + 2.8, cy - 26.8, 10.6, 8.8, baseCanopy, 1.4);
      drawStyleAFoliagePuff(ctx, cxT - 3.2 + sway * 0.2, cy - 29.8, 11.4, 9.2, hiCrown, 1.4);
      break;
    }

    case 'tree_pine': {
      const b = meta?.biome ?? 'meadow';
      const sway = (meta?.windSway ?? 0) * 1.1;
      // Grounded lower-right Style A directional cast shadow
      drawStyleAEllipseShadow(ctx, cx, cy + 1.4, 13.6, 6.0, true, 4.4, 1.0);

      if (b === 'desert') {
        // Style A 3D Ribbed Western Saguaro Cactus with espresso ink silhouette!
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 9.0;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 1);
        ctx.lineTo(cx, cy - 27);
        ctx.stroke();
        ctx.lineWidth = 7.0;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx - 7.5, cy - 13);
        ctx.lineTo(cx - 7.5, cy - 22.5);
        ctx.moveTo(cx, cy - 9);
        ctx.lineTo(cx + 7.5, cy - 9);
        ctx.lineTo(cx + 7.5, cy - 18.5);
        ctx.stroke();

        // Main green cylindrical fill
        ctx.strokeStyle = '#42823e';
        ctx.lineWidth = 6.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 0.5);
        ctx.lineTo(cx, cy - 27);
        ctx.stroke();
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx - 7.5, cy - 13);
        ctx.lineTo(cx - 7.5, cy - 22.5);
        ctx.moveTo(cx, cy - 9);
        ctx.lineTo(cx + 7.5, cy - 9);
        ctx.lineTo(cx + 7.5, cy - 18.5);
        ctx.stroke();

        // Sunlit left rib highlight
        ctx.strokeStyle = '#73bf67';
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.moveTo(cx - 1.5, cy - 1);
        ctx.lineTo(cx - 1.5, cy - 26);
        ctx.moveTo(cx - 8.3, cy - 14.5);
        ctx.lineTo(cx - 8.3, cy - 22);
        ctx.moveTo(cx + 6.7, cy - 10.5);
        ctx.lineTo(cx + 6.7, cy - 18);
        ctx.stroke();
        break;
      }

      if (b === 'tuscany') {
        // Style A Tall Slender Italian Cypress (sculpted flame column with wind sway & sunlit olive edge!)
        ctx.fillStyle = '#5c3c22';
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(cx - 2.6, cy + 1.0);
        ctx.lineTo(cx - 1.8, cy - 8.5);
        ctx.lineTo(cx + 1.8, cy - 8.5);
        ctx.lineTo(cx + 2.6, cy + 1.0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        const tipX = cx + sway * 1.45;
        const tipY = cy - 45.5;
        const midX = cx + sway * 0.65;
        const traceCypress = () => {
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.bezierCurveTo(midX + 6.4, cy - 33, midX + 7.2, cy - 16, cx + 4.8, cy - 7.5);
          ctx.quadraticCurveTo(cx, cy - 5.2, cx - 4.8, cy - 7.5);
          ctx.bezierCurveTo(midX - 7.2, cy - 16, midX - 6.4, cy - 33, tipX, tipY);
          ctx.closePath();
        };
        traceCypress();
        ctx.fillStyle = '#2d5432';
        ctx.fill();
        // Sunlit warm-olive left half
        ctx.save();
        traceCypress();
        ctx.clip();
        ctx.fillStyle = '#4c7c46';
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(midX + 0.5, cy - 5);
        ctx.lineTo(cx - 10, cy - 5);
        ctx.lineTo(cx - 10, tipY);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#6da15b';
        ctx.beginPath();
        ctx.ellipse(midX - 2.6, cy - 26, 2.0, 9.5, 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        traceCypress();
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 1.3;
        ctx.lineJoin = 'round';
        ctx.stroke();
        break;
      }

      // Tapered 2-tone trunk with espresso outer ink
      ctx.fillStyle = '#57371d';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx - 3.8, cy + 1.2);
      ctx.lineTo(cx - 2.3, cy - 10);
      ctx.lineTo(cx + 2.3, cy - 10);
      ctx.lineTo(cx + 3.8, cy + 1.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7d522f';
      ctx.fillRect(cx - 2.2, cy - 9.5, 1.8, 10.2);

      // 4 Layered 3D Style A Sculpted Bough Tiers with progressive wind sway & crisp espresso ink!
      const leftCols =
        b === 'alpine' || b === 'iceland'
          ? ['#326873', '#3e7b87', '#4c919e', '#5ea6b3']
          : b === 'coastal' || b === 'highlands'
            ? ['#2f6953', '#3b7d64', '#499477', '#5bad8d']
            : b === 'sakura'
              ? ['#2d754c', '#398c5c', '#47a36e', '#5cbd84']
              : ['#316e41', '#3d824f', '#4a995f', '#5db374'];
      const rightCols =
        b === 'alpine' || b === 'iceland'
          ? ['#1e434a', '#26525c', '#2f626e', '#3c7682']
          : b === 'coastal' || b === 'highlands'
            ? ['#1d4536', '#255443', '#2f6652', '#3a7a63']
            : b === 'sakura'
              ? ['#1c4d32', '#245e3d', '#2d734b', '#388a5b']
              : ['#1e4729', '#255733', '#2e693e', '#3a7f4d'];

      const tiers: [number, number, number][] = [
        [cy - 7, 15.5, 13.5],
        [cy - 15.5, 13.0, 12.5],
        [cy - 23.5, 10.2, 11.5],
        [cy - 31.0, 7.2, 11.0],
      ];

      tiers.forEach(([baseY, halfW, h], idx) => {
        const tierSway = sway * (0.25 + idx * 0.35);
        const tipX = cx + tierSway;
        const baseX = cx + tierSway * 0.45;
        const tipY = baseY - h;

        // Full scalloped bough silhouette (shaded right side base)
        ctx.fillStyle = rightCols[idx];
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 1.25;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.quadraticCurveTo(baseX + halfW * 0.55, baseY - h * 0.35, baseX + halfW, baseY);
        ctx.quadraticCurveTo(baseX + halfW * 0.45, baseY + 2.4, baseX, baseY + 1.4);
        ctx.quadraticCurveTo(baseX - halfW * 0.45, baseY + 2.4, baseX - halfW, baseY);
        ctx.quadraticCurveTo(baseX - halfW * 0.55, baseY - h * 0.35, tipX, tipY);
        ctx.closePath();
        ctx.fill();

        // Sunlit left-facing half of the 3D cone
        ctx.fillStyle = leftCols[idx];
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(baseX + 0.8, baseY + 1.4);
        ctx.quadraticCurveTo(baseX - halfW * 0.45, baseY + 2.4, baseX - halfW, baseY);
        ctx.quadraticCurveTo(baseX - halfW * 0.55, baseY - h * 0.35, tipX, tipY);
        ctx.closePath();
        ctx.fill();

        // Crisp espresso outer silhouette contour
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.quadraticCurveTo(baseX + halfW * 0.55, baseY - h * 0.35, baseX + halfW, baseY);
        ctx.quadraticCurveTo(baseX + halfW * 0.45, baseY + 2.4, baseX, baseY + 1.4);
        ctx.quadraticCurveTo(baseX - halfW * 0.45, baseY + 2.4, baseX - halfW, baseY);
        ctx.quadraticCurveTo(baseX - halfW * 0.55, baseY - h * 0.35, tipX, tipY);
        ctx.closePath();
        ctx.stroke();

        // Alpine & Icelandic snow-dusted evergreen tips on upper two tiers
        if ((b === 'alpine' || b === 'iceland') && idx >= 2) {
          const sw = halfW * 0.58;
          const sy = tipY + h * 0.56;
          ctx.fillStyle = 'rgba(244, 250, 255, 0.9)';
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(tipX + sw, sy);
          ctx.quadraticCurveTo(tipX, sy + 1.8, tipX - sw, sy);
          ctx.closePath();
          ctx.fill();
        }
      });
      break;
    }

    case 'rock_boulder': {
      const b = meta?.biome ?? 'meadow';
      const strokeCol =
        b === 'desert' ? '#522210'
          : b === 'iceland' ? '#17181c'
            : b === 'highlands' ? '#25272e'
              : b === 'alpine' ? '#2c353d'
                : b === 'tuscany' ? '#615642'
                  : b === 'coastal' || b === 'bluegrass' ? '#4f4a3f'
                    : '#33302b';
      const dark =
        b === 'desert' ? '#8c4223'
          : b === 'iceland' ? '#2e3138'
            : b === 'highlands' ? '#464952'
              : b === 'alpine' ? '#525c66'
                : b === 'tuscany' ? '#a39579'
                  : b === 'coastal' || b === 'bluegrass' ? '#8c8472'
                    : '#615d56';
      const mid =
        b === 'desert' ? '#ba5e36'
          : b === 'iceland' ? '#464b54'
            : b === 'highlands' ? '#626670'
              : b === 'alpine' ? '#727e8a'
                : b === 'tuscany' ? '#c7baa0'
                  : b === 'coastal' || b === 'bluegrass' ? '#b0a794'
                    : '#858077';
      const light =
        b === 'desert' ? '#d98355'
          : b === 'iceland' ? '#666d78'
            : b === 'highlands' ? '#828794'
              : b === 'alpine' ? '#9ba7b3'
                : b === 'tuscany' ? '#e3d9c3'
                  : b === 'coastal' || b === 'bluegrass' ? '#d1c9b8'
                    : '#aba59a';
      const strataCol = b === 'desert' ? 'rgba(244, 188, 130, 0.52)' : undefined;
      const hasMoss =
        b === 'meadow' ||
        b === 'autumn' ||
        b === 'bluegrass' ||
        b === 'highlands' ||
        b === 'sakura' ||
        b === 'iceland';

      const drawBoulderShadow = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        zTop: number,
        taper: number,
        tiltX: number,
        tiltY: number
      ) => {
        const aLx = rLx(x0, y0), aLy = rLy(x0, y0);
        const bLx = rLx(x1, y1), bLy = rLy(x1, y1);
        const rx0 = Math.min(aLx, bLx), rx1 = Math.max(aLx, bLx);
        const ry0 = Math.min(aLy, bLy), ry1 = Math.max(aLy, bLy);
        const tx1 = rx1 - (rx1 - rx0) * taper;
        const ty0 = ry0 + (ry1 - ry0) * taper;
        const ty1 = ry1 - (ry1 - ry0) * taper;
        const z10 = Math.max(2, zTop - tiltX + tiltY);
        const z11 = Math.max(2, zTop - tiltX - tiltY);

        // True perspective cast shadow anchored 100% flush to exact base corners (rx0,ry1), (rx1,ry1), (rx1,ry0)
        const sFrontLx = Math.max(rx1 + 1.2, tx1 + z11 * 0.34);
        const sFrontLy = ty1 + z11 * 0.05;
        const sRightLx = Math.max(rx1 + 1.2, tx1 + z10 * 0.34);
        const sRightLy = ty0 + z10 * 0.05;

        ctx.beginPath();
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, 0));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0));
        ctx.lineTo(rawIx(sFrontLx, sFrontLy), rawIy(sFrontLx, sFrontLy, 0));
        ctx.lineTo(rawIx(sRightLx, sRightLy), rawIy(sRightLx, sRightLy, 0));
        ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, 0));
        ctx.lineTo(rawIx(rx0, ry0), rawIy(rx0, ry0, 0));
        ctx.closePath();
        ctx.fill();
      };

      const drawIsoBoulder = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        zTop: number,
        taper: number,
        tiltX: number,
        tiltY: number,
        snowCap: boolean
      ) => {
        const aLx = rLx(x0, y0), aLy = rLy(x0, y0);
        const bLx = rLx(x1, y1), bLy = rLy(x1, y1);
        const rx0 = Math.min(aLx, bLx), rx1 = Math.max(aLx, bLx);
        const ry0 = Math.min(aLy, bLy), ry1 = Math.max(aLy, bLy);

        const tx0 = rx0 + (rx1 - rx0) * taper;
        const tx1 = rx1 - (rx1 - rx0) * taper;
        const ty0 = ry0 + (ry1 - ry0) * taper;
        const ty1 = ry1 - (ry1 - ry0) * taper;

        const z00 = Math.max(2, zTop + tiltX + tiltY);
        const z10 = Math.max(2, zTop - tiltX + tiltY);
        const z11 = Math.max(2, zTop - tiltX - tiltY);
        const z01 = Math.max(2, zTop + tiltX - tiltY);

        // Subtle ambient occlusion crease right along the grounded base perimeter
        ctx.strokeStyle = 'rgba(14, 24, 10, 0.28)';
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, 0) + 0.4);
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0) + 0.4);
        ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, 0) + 0.4);
        ctx.stroke();

        // Sunlit front-left face (screen ly = ry1)
        ctx.fillStyle = mid;
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 0.9;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, 0));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0));
        ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11));
        ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Shaded front-right face (screen lx = rx1)
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(rawIx(rx1, ry0), rawIy(rx1, ry0, 0));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0));
        ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11));
        ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (strataCol && zTop >= 6.5) {
          ctx.strokeStyle = strataCol;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          const f = 0.52;
          ctx.moveTo(rawIx(rx0 + (tx0 - rx0) * f, ry1 + (ty1 - ry1) * f), rawIy(rx0 + (tx0 - rx0) * f, ry1 + (ty1 - ry1) * f, z01 * f));
          ctx.lineTo(rawIx(rx1 + (tx1 - rx1) * f, ry1 + (ty1 - ry1) * f), rawIy(rx1 + (tx1 - rx1) * f, ry1 + (ty1 - ry1) * f, z11 * f));
          ctx.lineTo(rawIx(rx1 + (tx1 - rx1) * f, ry0 + (ty0 - ry0) * f), rawIy(rx1 + (tx1 - rx1) * f, ry0 + (ty0 - ry0) * f, z10 * f));
          ctx.stroke();
        }

        // Sunlit sculpted top crown
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00));
        ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10));
        ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11));
        ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 0.85;
        ctx.stroke();

        // Crisp upper-left mineral facet highlight
        ctx.fillStyle = 'rgba(255, 252, 240, 0.18)';
        ctx.beginPath();
        ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00));
        ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10));
        ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01));
        ctx.closePath();
        ctx.fill();

        if (snowCap) {
          ctx.fillStyle = 'rgba(242, 249, 255, 0.88)';
          ctx.beginPath();
          ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00 + 0.3));
          ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10 + 0.3));
          ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11 - 0.6));
          ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01 - 0.4));
          ctx.closePath();
          ctx.fill();
        } else if (hasMoss && zTop >= 9) {
          ctx.fillStyle =
            b === 'autumn'
              ? 'rgba(138, 140, 56, 0.72)'
              : b === 'iceland'
                ? 'rgba(116, 178, 66, 0.78)'
                : 'rgba(72, 134, 54, 0.72)';
          ctx.beginPath();
          ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00 + 0.2));
          ctx.lineTo(rawIx((tx0 + tx1) * 0.55, ty0), rawIy((tx0 + tx1) * 0.55, ty0, (z00 + z10) * 0.5 + 0.2));
          ctx.lineTo(rawIx(tx0 + (tx1 - tx0) * 0.35, ty1), rawIy(tx0 + (tx1 - tx0) * 0.35, ty1, z01 + 0.1));
          ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01 + 0.1));
          ctx.closePath();
          ctx.fill();
        }
      };

      // 3 interlocking 3D isometric boulders sorted strictly back-to-front across all 4 rotations!
      const stones = [
        { x0: -7.5, y0: -6.5, x1: 3.5, y1: 4.5, z: 11.2, taper: 0.22, tx: 1.1, ty: 0.7, snow: b === 'alpine' },
        { x0: 1.8, y0: -1.5, x1: 9.2, y1: 6.2, z: 7.2, taper: 0.24, tx: 0.8, ty: 0.5, snow: b === 'alpine' },
        { x0: -8.2, y0: 3.0, x1: -2.6, y1: 8.2, z: 4.4, taper: 0.26, tx: 0.5, ty: 0.3, snow: false },
      ].sort((a, c) => isoDepth((a.x0 + a.x1) * 0.5, (a.y0 + a.y1) * 0.5) - isoDepth((c.x0 + c.x1) * 0.5, (c.y0 + c.y1) * 0.5));

      // Pass 1: Unified cast shadows grounded flush to every stone's exact base corners
      ctx.fillStyle = 'rgba(14, 24, 10, 0.23)';
      for (const s of stones) {
        drawBoulderShadow(s.x0, s.y0, s.x1, s.y1, s.z, s.taper, s.tx, s.ty);
      }
      // Pass 2: Interlocking 3D faceted stones back-to-front
      for (const s of stones) {
        drawIsoBoulder(s.x0, s.y0, s.x1, s.y1, s.z, s.taper, s.tx, s.ty, s.snow);
      }
      break;
    }

    case 'rock_outcrop': {
      const b = meta?.biome ?? 'meadow';
      const strokeCol =
        b === 'desert' ? '#4a1d0d'
          : b === 'iceland' ? '#14151a'
            : b === 'highlands' ? '#202229'
              : b === 'alpine' ? '#252d36'
                : b === 'tuscany' ? '#594f3d'
                  : b === 'coastal' || b === 'bluegrass' ? '#474238'
                    : '#2e2b26';
      const dark =
        b === 'desert' ? '#7a3519'
          : b === 'iceland' ? '#262930'
            : b === 'highlands' ? '#3d404a'
              : b === 'alpine' ? '#47515c'
                : b === 'tuscany' ? '#998b70'
                  : b === 'coastal' || b === 'bluegrass' ? '#807867'
                    : '#56524b';
      const mid =
        b === 'desert' ? '#b0532c'
          : b === 'iceland' ? '#3f444d'
            : b === 'highlands' ? '#585c66'
              : b === 'alpine' ? '#66727d'
                : b === 'tuscany' ? '#bfb297'
                  : b === 'coastal' || b === 'bluegrass' ? '#a69e8a'
                    : '#78736a';
      const light =
        b === 'desert' ? '#d47949'
          : b === 'iceland' ? '#5c636e'
            : b === 'highlands' ? '#787d8a'
              : b === 'alpine' ? '#8e9ba6'
                : b === 'tuscany' ? '#ddd3bc'
                  : b === 'coastal' || b === 'bluegrass' ? '#c9c1ab'
                    : '#9e988d';
      const strataCol = b === 'desert' ? 'rgba(246, 190, 130, 0.58)' : 'rgba(255, 250, 240, 0.16)';
      const hasMoss =
        b === 'meadow' ||
        b === 'autumn' ||
        b === 'bluegrass' ||
        b === 'highlands' ||
        b === 'sakura' ||
        b === 'iceland';

      const drawCragShadow = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        zTop: number,
        taper: number,
        tiltX: number,
        tiltY: number
      ) => {
        const aLx = rLx(x0, y0), aLy = rLy(x0, y0);
        const bLx = rLx(x1, y1), bLy = rLy(x1, y1);
        const rx0 = Math.min(aLx, bLx), rx1 = Math.max(aLx, bLx);
        const ry0 = Math.min(aLy, bLy), ry1 = Math.max(aLy, bLy);
        const tx1 = rx1 - (rx1 - rx0) * taper;
        const ty0 = ry0 + (ry1 - ry0) * taper;
        const ty1 = ry1 - (ry1 - ry0) * taper;
        const z10 = Math.max(3, zTop - tiltX + tiltY);
        const z11 = Math.max(3, zTop - tiltX - tiltY);

        // True cast shadow anchored 100% flush to exact base corners (rx0,ry1), (rx1,ry1), (rx1,ry0)
        const sFrontLx = Math.max(rx1 + 1.5, tx1 + z11 * 0.34);
        const sFrontLy = ty1 + z11 * 0.05;
        const sRightLx = Math.max(rx1 + 1.5, tx1 + z10 * 0.34);
        const sRightLy = ty0 + z10 * 0.05;

        ctx.beginPath();
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, 0));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0));
        ctx.lineTo(rawIx(sFrontLx, sFrontLy), rawIy(sFrontLx, sFrontLy, 0));
        ctx.lineTo(rawIx(sRightLx, sRightLy), rawIy(sRightLx, sRightLy, 0));
        ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, 0));
        ctx.lineTo(rawIx(rx0, ry0), rawIy(rx0, ry0, 0));
        ctx.closePath();
        ctx.fill();
      };

      const drawIsoCrag = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        zTop: number,
        taper: number,
        tiltX: number,
        tiltY: number,
        snowCap: boolean
      ) => {
        const aLx = rLx(x0, y0), aLy = rLy(x0, y0);
        const bLx = rLx(x1, y1), bLy = rLy(x1, y1);
        const rx0 = Math.min(aLx, bLx), rx1 = Math.max(aLx, bLx);
        const ry0 = Math.min(aLy, bLy), ry1 = Math.max(aLy, bLy);

        const tx0 = rx0 + (rx1 - rx0) * taper;
        const tx1 = rx1 - (rx1 - rx0) * taper;
        const ty0 = ry0 + (ry1 - ry0) * taper;
        const ty1 = ry1 - (ry1 - ry0) * taper;

        const z00 = Math.max(3, zTop + tiltX + tiltY);
        const z10 = Math.max(3, zTop - tiltX + tiltY);
        const z11 = Math.max(3, zTop - tiltX - tiltY);
        const z01 = Math.max(3, zTop + tiltX - tiltY);

        // Subtle ambient occlusion crease right along the grounded base perimeter
        ctx.strokeStyle = 'rgba(12, 20, 8, 0.30)';
        ctx.lineWidth = 1.7;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, 0) + 0.45);
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0) + 0.45);
        ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, 0) + 0.45);
        ctx.stroke();

        // Sunlit front-left cliff face (screen ly = ry1)
        ctx.fillStyle = mid;
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.0;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, 0));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0));
        ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11));
        ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Shaded front-right cliff face (screen lx = rx1)
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(rawIx(rx1, ry0), rawIy(rx1, ry0, 0));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, 0));
        ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11));
        ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Horizontal geological strata bands wrapping continuously around the 3D vertical corner!
        if (zTop >= 11) {
          ctx.strokeStyle = strataCol;
          ctx.lineWidth = b === 'desert' ? 1.55 : 0.95;
          ctx.beginPath();
          for (const f of zTop >= 20 ? [0.34, 0.64] : [0.5]) {
            const lxA = rx0 + (tx0 - rx0) * f, lyA = ry1 + (ty1 - ry1) * f;
            const lxM = rx1 + (tx1 - rx1) * f, lyM = ry1 + (ty1 - ry1) * f;
            const lxB = rx1 + (tx1 - rx1) * f, lyB = ry0 + (ty0 - ry0) * f;
            ctx.moveTo(rawIx(lxA, lyA), rawIy(lxA, lyA, z01 * f));
            ctx.lineTo(rawIx(lxM, lyM), rawIy(lxM, lyM, z11 * f));
            ctx.lineTo(rawIx(lxB, lyB), rawIy(lxB, lyB, z10 * f));
          }
          ctx.stroke();
        }

        // Sculpted sunlit top plateau / crag summit
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00));
        ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10));
        ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11));
        ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 0.95;
        ctx.stroke();

        // Diagonal ridge highlight across sunlit upper half of crown
        ctx.fillStyle = 'rgba(255, 252, 240, 0.2)';
        ctx.beginPath();
        ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00));
        ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10));
        ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01));
        ctx.closePath();
        ctx.fill();

        if (snowCap) {
          ctx.fillStyle = 'rgba(244, 250, 255, 0.92)';
          ctx.beginPath();
          ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00 + 0.4));
          ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10 + 0.4));
          ctx.lineTo(rawIx(tx1, ty1), rawIy(tx1, ty1, z11 - 1.2));
          ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01 - 0.8));
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(150, 175, 198, 0.6)';
          ctx.lineWidth = 0.75;
          ctx.stroke();
        } else if (hasMoss && zTop < 16 && zTop >= 8) {
          // Lush mossy terrace patch resting on the mid/low rock ledge
          ctx.fillStyle =
            b === 'autumn'
              ? 'rgba(142, 144, 58, 0.76)'
              : b === 'iceland'
                ? 'rgba(116, 180, 68, 0.8)'
                : 'rgba(72, 136, 54, 0.76)';
          ctx.beginPath();
          ctx.moveTo(rawIx(tx0, ty0), rawIy(tx0, ty0, z00 + 0.2));
          ctx.lineTo(rawIx(tx1, ty0), rawIy(tx1, ty0, z10 + 0.2));
          ctx.lineTo(rawIx((tx0 + tx1) * 0.5, ty1), rawIy((tx0 + tx1) * 0.5, ty1, (z01 + z11) * 0.5 + 0.1));
          ctx.lineTo(rawIx(tx0, ty1), rawIy(tx0, ty1, z01 + 0.1));
          ctx.closePath();
          ctx.fill();
        }
      };

      // 3 stepped interlocking 3D isometric rock formations (tall crag/butte + shoulder terrace + base talus)
      // sorted strictly back-to-front across all 4 rotations!
      const isDesert = b === 'desert';
      const crags = [
        {
          x0: -7.5, y0: -7.5, x1: 5.5, y1: 4.5,
          z: 25.5, taper: isDesert ? 0.16 : 0.28,
          tx: isDesert ? 0.4 : 2.1, ty: isDesert ? 0.3 : 1.4,
          snow: b === 'alpine',
        },
        {
          x0: 2.2, y0: -2.5, x1: 10.5, y1: 6.5,
          z: 14.5, taper: isDesert ? 0.18 : 0.24,
          tx: isDesert ? 0.3 : 1.2, ty: isDesert ? 0.2 : 0.8,
          snow: b === 'alpine',
        },
        {
          x0: -9.5, y0: 2.2, x1: -1.2, y1: 9.5,
          z: 8.6, taper: 0.22,
          tx: 0.7, ty: 0.5,
          snow: false,
        },
      ].sort((a, c) => isoDepth((a.x0 + a.x1) * 0.5, (a.y0 + a.y1) * 0.5) - isoDepth((c.x0 + c.x1) * 0.5, (c.y0 + c.y1) * 0.5));

      // Pass 1: Unified cast shadows grounded flush to every crag's exact base corners
      ctx.fillStyle = 'rgba(12, 20, 8, 0.24)';
      for (const crag of crags) {
        drawCragShadow(crag.x0, crag.y0, crag.x1, crag.y1, crag.z, crag.taper, crag.tx, crag.ty);
      }
      // Pass 2: Stepped interlocking 3D formations back-to-front
      for (const crag of crags) {
        drawIsoCrag(crag.x0, crag.y0, crag.x1, crag.y1, crag.z, crag.taper, crag.tx, crag.ty, crag.snow);
      }
      break;
    }

    case 'flowers': {
      // Style A sculpted leafy flower bed with biome-themed wind-swayed cel-shaded blossoms
      const b = meta?.biome ?? 'meadow';
      const wilted = (meta?.flowerWater ?? 100) < 40;
      const sway = (meta?.windSway ?? 0) * (wilted ? 0.35 : 1.15);
      const droopY = wilted ? 1.4 : 0;
      const palette: [string, string, string, string, string, string] =
        b === 'highlands'
          ? ['#8b52b8', '#a96fd6', '#c891f2', '#7a42a6', '#b87ee6', '#9d60cc']
          : b === 'tuscany'
            ? ['#9c72d1', '#f2c14e', '#b78ee8', '#e6a835', '#a57cd9', '#f5d26b']
            : b === 'sakura'
              ? ['#f7a8c4', '#ffd6e6', '#ffffff', '#f285ad', '#ffc7db', '#fff5f9']
              : b === 'iceland'
                ? ['#a488db', '#9ee6f2', '#f5e27a', '#f2f7fa', '#b79be8', '#ffffff']
                : ['#f5d742', '#ee6b96', '#ffffff', '#ae79eb', '#f5d742', '#ffffff'];
      const wiltedPalette = ['#a89a5b', '#9c7872', '#bfb9a8', '#85778f', '#a89a5b', '#bfb9a8'];
      const dots: [number, number, string][] = [
        [-8.5, -2.2, wilted ? wiltedPalette[0] : palette[0]],
        [-3.2, 3.0, wilted ? wiltedPalette[1] : palette[1]],
        [4.2, -3.2, wilted ? wiltedPalette[2] : palette[2]],
        [9.0, 1.2, wilted ? wiltedPalette[3] : palette[3]],
        [0.2, 0.8, wilted ? wiltedPalette[4] : palette[4]],
        [-5.2, -4.2, wilted ? wiltedPalette[5] : palette[5]],
      ];
      for (let i = 0; i < dots.length; i++) {
        const [dx, dy, col] = dots[i];
        const bx = cx + dx;
        const by = cy + dy;
        const localSway = sway * (0.75 + (i % 3) * 0.22);
        // Sculpted leafy rosette tuft
        ctx.fillStyle = wilted ? '#697542' : '#3d7d2a';
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.ellipse(bx, by + 1.4, 3.3, 1.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Stem + swaying cel-shaded flower head
        ctx.strokeStyle = wilted ? '#596338' : '#2f6620';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(bx, by + 1.0);
        ctx.lineTo(bx + localSway, by - 1.6 + droopY);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.arc(bx + localSway, by - 2.0 + droopY, 2.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Warm pollen center
        ctx.fillStyle = wilted ? '#7a6838' : '#e08b1b';
        ctx.beginPath();
        ctx.arc(bx + localSway, by - 2.0 + droopY, 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'trash_bin': {
      drawStyleAEllipseShadow(ctx, cx, cy + 0.6, 6.2, 3.0, false, 1.6, 0.8);
      isoBox(-3.5, -3.5, 0, 3.5, 3.5, 9.5, '#8a623c', '#745130', '#5a3e23', STYLE_A_INK_OUTER);
      isoBox(-4.2, -4.2, 9.5, 4.2, 4.2, 11.6, '#566b5a', '#425345', '#313e33', STYLE_A_INK_OUTER);
      break;
    }

    case 'dressage_letters': {
      // Style A 3D white pyramidal dressage marker tower with cast shadow & crisp 'A' plaque
      drawStyleAEllipseShadow(ctx, cx, cy + 1.2, 7.2, 3.4, false, 2.2, 1.0);
      // Left sunlit face
      ctx.fillStyle = '#faf8f2';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(cx - 6.4, cy + 1.4);
      ctx.lineTo(cx, cy + 3.6);
      ctx.lineTo(cx, cy - 12.2);
      ctx.lineTo(cx - 4.2, cy - 13.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Right cool-shaded face
      ctx.fillStyle = '#dde2e6';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 3.6);
      ctx.lineTo(cx + 6.4, cy + 1.4);
      ctx.lineTo(cx + 4.2, cy - 13.4);
      ctx.lineTo(cx, cy - 12.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Top cap diamond
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14.6);
      ctx.lineTo(cx + 4.2, cy - 13.4);
      ctx.lineTo(cx, cy - 12.2);
      ctx.lineTo(cx - 4.2, cy - 13.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Crisp black dressage letter
      ctx.fillStyle = STYLE_A_INK_OUTER;
      ctx.font = 'bold 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('A', cx - 2.4, cy - 2.6);
      break;
    }

    case 'jump_crossrail': {
      // Style A X-foot white standards & espresso-inked wooden crossrail poles!
      ctx.save();
      ctx.strokeStyle = STYLE_A_SHADOW_NEUTRAL;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix(-11, 2.2), iy(-11, 2.2));
      ctx.lineTo(ix(11, 2.2), iy(11, 2.2));
      ctx.stroke();
      ctx.restore();

      const stdXs = [-11, 11].sort((a, b) => isoDepth(a, 0) - isoDepth(b, 0));
      const drawJumpStandard = (sx: number, h: number) => {
        // Crossed X-base feet matching Style A reference sheet!
        isoBox(sx - 3.4, -1.1, 0, sx + 3.4, 1.1, 1.4, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
        isoBox(sx - 1.1, -3.4, 0, sx + 1.1, 3.4, 1.4, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
        isoBox(sx - 1.35, -1.35, 1.2, sx + 1.35, 1.35, h, '#ffffff', '#eef2f5', '#cfd8e0', STYLE_A_INK_OUTER);
      };
      const drawStyleAPole = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: string, stripeCol?: string) => {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(ix(x0, y0), iy(x0, y0, z0));
        ctx.lineTo(ix(x1, y1), iy(x1, y1, z1));
        ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6;
        ctx.stroke();
        if (stripeCol) {
          ctx.strokeStyle = stripeCol;
          ctx.lineWidth = 2.6;
          ctx.setLineDash([4.2, 4.2]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // Crisp sunlit cylindrical top sheen
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(ix(x0, y0), iy(x0, y0, z0 + 0.65));
        ctx.lineTo(ix(x1, y1), iy(x1, y1, z1 + 0.65));
        ctx.stroke();
        ctx.restore();
      };

      drawJumpStandard(stdXs[0], 14.5);
      drawStyleAPole(-10.5, 0, 11.5, 10.5, 0, 2.5, '#e08b36', '#f7f4ec');
      drawStyleAPole(-10.5, 0, 2.5, 10.5, 0, 11.5, '#e08b36', '#f7f4ec');
      drawJumpStandard(stdXs[1], 14.5);
      break;
    }

    case 'jump_vertical': {
      // Style A X-foot show jump vertical modeled directly on the Style A reference sheet!
      ctx.save();
      ctx.strokeStyle = STYLE_A_SHADOW_NEUTRAL;
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix(-12, 2.4), iy(-12, 2.4));
      ctx.lineTo(ix(12, 2.4), iy(12, 2.4));
      ctx.stroke();
      ctx.restore();

      const stdXs = [-11.5, 11.5].sort((a, b) => isoDepth(a, 0) - isoDepth(b, 0));
      const drawJumpStandard = (sx: number) => {
        isoBox(sx - 3.6, -1.1, 0, sx + 3.6, 1.1, 1.4, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
        isoBox(sx - 1.1, -3.6, 0, sx + 1.1, 3.6, 1.4, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
        isoBox(sx - 1.4, -1.5, 1.2, sx + 1.4, 1.5, 17.5, '#ffffff', '#eef2f5', '#cdd6df', STYLE_A_INK_OUTER);
      };
      drawJumpStandard(stdXs[0]);
      for (const pz of [5, 10, 15]) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 4.8;
        ctx.beginPath();
        ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, pz));
        ctx.lineTo(ix(10.5, 0), iy(10.5, 0, pz));
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.strokeStyle = '#d1342c';
        ctx.setLineDash([4.2, 4.2]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(ix(-10.2, 0), iy(-10.2, 0, pz + 0.7));
        ctx.lineTo(ix(10.2, 0), iy(10.2, 0, pz + 0.7));
        ctx.stroke();
        ctx.restore();
      }
      drawJumpStandard(stdXs[1]);
      break;
    }

    case 'jump_oxer': {
      // Style A 3D spread oxer with X-base white standards, cel-shaded blue/white striped poles & flower box
      ctx.save();
      ctx.fillStyle = STYLE_A_SHADOW_NEUTRAL;
      ctx.beginPath();
      ctx.moveTo(ix(-11, -3), iy(-11, -3));
      ctx.lineTo(ix(12.5, -3), iy(12.5, -3));
      ctx.lineTo(ix(12.5, 6.5), iy(12.5, 6.5));
      ctx.lineTo(ix(-11, 6.5), iy(-11, 6.5));
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      const drawRailRow = (ry: number, h: number, rails: [number, string, string][]) => {
        const stdXs = [-11.25, 11.25].sort((a, b) => isoDepth(a, ry) - isoDepth(b, ry));
        const drawStd = (sx: number) => {
          isoBox(sx - 2.8, ry - 0.9, 0, sx + 2.8, ry + 0.9, 1.3, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
          isoBox(sx - 1.25, ry - 1.2, 1.1, sx + 1.25, ry + 1.2, h, '#ffffff', '#eef2f5', '#cdd6e0', STYLE_A_INK_OUTER);
        };
        drawStd(stdXs[0]);
        for (const [pz, col, stripe] of rails) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.strokeStyle = STYLE_A_INK_OUTER;
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.moveTo(ix(-10.5, ry), iy(-10.5, ry, pz));
          ctx.lineTo(ix(10.5, ry), iy(10.5, ry, pz));
          ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.7;
          ctx.stroke();
          ctx.strokeStyle = stripe;
          ctx.setLineDash([4.2, 4.2]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        drawStd(stdXs[1]);
      };

      const oxerLayers: { depth: number; draw: () => void }[] = [
        {
          depth: isoDepth(0, -4),
          draw: () =>
            drawRailRow(-4, 17, [
              [15.5, '#ffffff', '#2d72de'],
              [10.5, '#2d72de', '#ffffff'],
            ]),
        },
        {
          depth: isoDepth(0, 0),
          draw: () => {
            isoBox(-9.5, -2.2, 0, 9.5, 2.2, 4.6, '#479c4c', '#337a3a', '#245c2a', STYLE_A_INK_OUTER);
            for (const fx of [-6, 0, 6]) {
              ctx.fillStyle = '#f7dc4f';
              ctx.strokeStyle = STYLE_A_INK_OUTER;
              ctx.lineWidth = 0.7;
              ctx.beginPath();
              ctx.arc(ix(fx, 0), iy(fx, 0, 5.0), 1.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          },
        },
        {
          depth: isoDepth(0, 4),
          draw: () =>
            drawRailRow(4, 16, [
              [13.5, '#2d72de', '#ffffff'],
              [8.5, '#ffffff', '#2d72de'],
            ]),
        },
      ];
      oxerLayers.sort((a, b) => a.depth - b.depth);
      for (const layer of oxerLayers) layer.draw();
      break;
    }

    case 'jump_water_tray': {
      // Style A sparkling Liverpool water tray + X-foot white standards & gold/blue striped rails
      ctx.fillStyle = '#40c8f5';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(ix(-11.5, -5.5), iy(-11.5, -5.5));
      ctx.lineTo(ix(11.5, -5.5), iy(11.5, -5.5));
      ctx.lineTo(ix(11.5, 5.5), iy(11.5, 5.5));
      ctx.lineTo(ix(-11.5, 5.5), iy(-11.5, 5.5));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(ix(-6.5, 1.2), iy(-6.5, 1.2));
      ctx.lineTo(ix(2.5, 1.2), iy(2.5, 1.2));
      ctx.moveTo(ix(-1.5, -2.0), iy(-1.5, -2.0));
      ctx.lineTo(ix(6.0, -2.0), iy(6.0, -2.0));
      ctx.stroke();
      const stdXs = [-11.5, 11.5].sort((a, b) => isoDepth(a, 0) - isoDepth(b, 0));
      const drawStd = (sx: number) => {
        isoBox(sx - 3.4, -1.1, 0, sx + 3.4, 1.1, 1.4, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
        isoBox(sx - 1.1, -3.4, 0, sx + 1.1, 3.4, 1.4, '#ffffff', '#e6ebf0', '#c7d0d9', STYLE_A_INK_OUTER);
        isoBox(sx - 1.4, -1.5, 1.2, sx + 1.4, 1.5, 17.5, '#ffffff', '#eef2f5', '#cdd6df', STYLE_A_INK_OUTER);
      };
      drawStd(stdXs[0]);
      for (const pz of [9.5, 15]) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 4.8;
        ctx.beginPath();
        ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, pz));
        ctx.lineTo(ix(10.5, 0), iy(10.5, 0, pz));
        ctx.stroke();
        ctx.strokeStyle = '#f0c238';
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.strokeStyle = '#2669c9';
        ctx.setLineDash([4.5, 4.5]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      drawStd(stdXs[1]);
      break;
    }

    case 'trailhead': {
      // Two-step mounting block + rustic trailhead signboard, sorted back-to-front across all 4 rotations!
      const parts: { depth: number; draw: () => void }[] = [
        {
          depth: isoDepth(-5.5, 4.25),
          draw: () => {
            isoBox(-9, 1, 0, -2, 7.5, 4.5, '#b07b47', '#8c5e34', '#6e4724', '#472d14');
            isoBox(-9, 1, 4.5, -5.2, 7.5, 8.2, '#b8834d', '#8c5e34', '#6e4724', '#472d14');
          },
        },
        {
          depth: isoDepth(5.25, -3.9),
          draw: () => {
            isoBox(4, -5, 0, 6.2, -2.8, 21, '#754b27', '#5c3b1e', '#472c14', '#2e1c0c');
            isoBox(0, -4.6, 13, 10.5, -3.2, 20.5, '#f2e4c7', '#e8d7b5', '#cfc09f', '#472d14');
            // Painted forest-green trail lines on whichever board face faces the viewer
            const faceY = isFaceVisible(0, 1) ? -3.2 : -4.6;
            ctx.strokeStyle = '#2d5a3b';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(ix(1.5, faceY), iy(1.5, faceY, 18));
            ctx.lineTo(ix(9, faceY), iy(9, faceY, 18));
            ctx.moveTo(ix(1.5, faceY), iy(1.5, faceY, 15.5));
            ctx.lineTo(ix(7, faceY), iy(7, faceY, 15.5));
            ctx.stroke();
          },
        },
      ];
      parts.sort((a, b) => a.depth - b.depth);
      for (const p of parts) p.draw();
      break;
    }

    case 'xc_start': {
      // Style A Cross-Country Start/Finish gate flags with wind flutter & espresso ink
      const flutter = (meta?.windSway ?? 0) * 1.6;
      const flags = (
        [
          [-10, '#ffffff'],
          [10, '#d93838'],
        ] as [number, string][]
      ).sort((a, b) => isoDepth(a[0], 0) - isoDepth(b[0], 0));
      for (const [fx, col] of flags) {
        const px = ix(fx, 0);
        const py = iy(fx, 0);
        drawStyleAEllipseShadow(ctx, px, py + 0.8, 3.6, 1.7, true, 1.6, 0.7);
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py + 0.8);
        ctx.lineTo(px, py - 21);
        ctx.stroke();
        ctx.strokeStyle = '#704623';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.strokeStyle = STYLE_A_INK_OUTER;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(px, py - 21);
        ctx.quadraticCurveTo(px + 4.8, py - 20.5 + flutter * 0.6, px + 9.2, py - 17.5 + flutter);
        ctx.quadraticCurveTo(px + 4.8, py - 15.0 + flutter * 0.4, px, py - 14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }

    case 'xc_log': {
      // Isometric ground shadow
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix(-10.5, 1.8), iy(-10.5, 1.8));
      ctx.lineTo(ix(10.5, 1.8), iy(10.5, 1.8));
      ctx.stroke();

      const drawXcFlag = (fx: number, col: string) => {
        const px = ix(fx, 0);
        const py = iy(fx, 0);
        ctx.strokeStyle = '#4a2e16';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 14);
        ctx.stroke();
        ctx.fillStyle = col;
        const flagX = fx < 0 ? px - 5 : px;
        ctx.fillRect(flagX, py - 14, 5, 3.6);
        if (col === '#ffffff') {
          ctx.strokeStyle = '#333';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(flagX, py - 14, 5, 3.6);
        }
      };

      const flags = (
        [
          [-12, '#ffffff'],
          [12.5, '#d93838'],
        ] as [number, string][]
      ).sort((a, b) => isoDepth(a[0], 0) - isoDepth(b[0], 0));

      drawXcFlag(flags[0][0], flags[0][1]);

      // True 3D isometric solid timber log aligned along rotated ox axis
      const frontSideY = isFaceVisible(0, 1) ? 3 : -3;
      const backSideY = -frontSideY;
      ctx.fillStyle = '#6e4726';
      ctx.strokeStyle = '#382210';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ix(-10.5, backSideY), iy(-10.5, backSideY, 6.5));
      ctx.lineTo(ix(10.5, backSideY), iy(10.5, backSideY, 6.5));
      ctx.lineTo(ix(10.5, frontSideY), iy(10.5, frontSideY, 2));
      ctx.lineTo(ix(-10.5, frontSideY), iy(-10.5, frontSideY, 2));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sunlit upper bark ridge
      ctx.strokeStyle = '#8f6036';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ix(-10, backSideY * 0.4), iy(-10, backSideY * 0.4, 6));
      ctx.lineTo(ix(9.5, backSideY * 0.4), iy(9.5, backSideY * 0.4, 6));
      ctx.stroke();

      // Pale wood cut end-grain on whichever end faces the camera
      const capX = isoDepth(10.5, 0) >= isoDepth(-10.5, 0) ? 10.5 : -10.5;
      ctx.fillStyle = '#d1a874';
      ctx.beginPath();
      ctx.ellipse(ix(capX, 0), iy(capX, 0, 4.2), 3.2, 4.2, facing === 1 || facing === 3 ? -0.25 : 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#382210';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      drawXcFlag(flags[1][0], flags[1][1]);
      ctx.lineCap = 'butt';
      break;
    }

    case 'xc_brush': {
      const drawBrushFlag = (fx: number, col: string) => {
        const px = ix(fx, 0);
        const py = iy(fx, 0);
        ctx.strokeStyle = '#4a2e16';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 16);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillRect(fx < 0 ? px - 5 : px, py - 16, 5, 3.6);
      };
      const flags = (
        [
          [-12.5, '#ffffff'],
          [12.5, '#d93838'],
        ] as [number, string][]
      ).sort((a, b) => isoDepth(a[0], 0) - isoDepth(b[0], 0));

      drawBrushFlag(flags[0][0], flags[0][1]);

      // Isometric timber brush box aligned along rotated axis
      isoBox(-11, -3.5, 0, 11, 3.5, 7, '#5c3c20', '#754b27', '#59371b', '#382210');

      // Dense evergreen brush hedge sorted back-to-front along rotated axis!
      const puffs = (
        [
          [-8, 5, '#255c2b'],
          [-4, 5.4, '#2f7036'],
          [0, 5.5, '#377d3f'],
          [4, 5.2, '#2d6b34'],
          [8, 4.8, '#235428'],
        ] as [number, number, string][]
      ).sort((a, b) => isoDepth(a[0], 0) - isoDepth(b[0], 0));
      for (const [bx, r, col] of puffs) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(ix(bx, 0), iy(bx, 0, 10), r, 0, Math.PI * 2);
        ctx.fill();
      }
      drawBrushFlag(flags[1][0], flags[1][1]);
      break;
    }

    case 'xc_water_splash': {
      // Stone-rimmed isometric water splash basin
      ctx.fillStyle = '#47b0e0';
      ctx.strokeStyle = '#75726b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ix(-12.5, -8.5), iy(-12.5, -8.5));
      ctx.lineTo(ix(12.5, -8.5), iy(12.5, -8.5));
      ctx.lineTo(ix(12.5, 8.5), iy(12.5, 8.5));
      ctx.lineTo(ix(-12.5, 8.5), iy(-12.5, 8.5));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Isometric timber jump log crossing cleanly through the center
      isoBox(-9.5, -2, 0, 9.5, 2, 5.2, '#966337', '#7a4d2a', '#5e391d', '#382210');
      // Water ripple crests parallel to the basin
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ix(-6, 5), iy(-6, 5));
      ctx.lineTo(ix(5, 5), iy(5, 5));
      ctx.stroke();
      break;
    }

    case 'xc_bank': {
      // True 3D isometric terraced timber & turf drop bank
      isoBox(-11.5, -7, 0, 11.5, 7, 10, '#5fa13b', '#754b27', '#59371b', '#382210');
      // Horizontal timber retaining log lines on whichever 2 faces are visible
      const aLx = rLx(-11.5, -7), aLy = rLy(-11.5, -7);
      const bLx = rLx(11.5, 7), bLy = rLy(11.5, 7);
      const rx0 = Math.min(aLx, bLx), rx1 = Math.max(aLx, bLx);
      const ry0 = Math.min(aLy, bLy), ry1 = Math.max(aLy, bLy);
      ctx.strokeStyle = 'rgba(42, 24, 10, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const lz of [3.5, 7]) {
        ctx.moveTo(rawIx(rx0, ry1), rawIy(rx0, ry1, lz));
        ctx.lineTo(rawIx(rx1, ry1), rawIy(rx1, ry1, lz));
        ctx.lineTo(rawIx(rx1, ry0), rawIy(rx1, ry0, lz));
      }
      ctx.stroke();
      // Red & white XC flags atop the bank, sorted back-to-front
      const flags = (
        [
          [-10.5, '#ffffff'],
          [10.5, '#d93838'],
        ] as [number, string][]
      ).sort((a, b) => isoDepth(a[0], 0) - isoDepth(b[0], 0));
      for (const [fx, col] of flags) {
        const px = ix(fx, 0);
        const py = iy(fx, 0, 10);
        ctx.strokeStyle = '#4a2e16';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 9);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillRect(fx < 0 ? px - 5 : px, py - 9, 5, 3.6);
      }
      break;
    }

    case 'grandstand': {
      // Isometric ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.beginPath();
      ctx.moveTo(ix(-13, -10), iy(-13, -10, -1));
      ctx.lineTo(ix(14, -10), iy(14, -10, -1));
      ctx.lineTo(ix(14, 11), iy(14, 11, -1));
      ctx.lineTo(ix(-13, 11), iy(-13, 11, -1));
      ctx.closePath();
      ctx.fill();

      // 3 tiered isometric wooden bleacher steps sorted strictly back-to-front across all 4 rotations!
      const tiers = [
        { y0: -9, y1: -3, h: 13, top: '#a87442', left: '#8c5c30', right: '#6e4722' },
        { y0: -3, y1: 3, h: 8.5, top: '#996739', left: '#82552c', right: '#66411f' },
        { y0: 3, y1: 9, h: 4, top: '#a87442', left: '#8c5c30', right: '#6e4722' },
      ].sort((a, b) => isoDepth(0, (a.y0 + a.y1) * 0.5) - isoDepth(0, (b.y0 + b.y1) * 0.5));
      for (const t of tiers) {
        isoBox(-12, t.y0, 0, 12, t.y1, t.h, t.top, t.left, t.right, '#452b13');
      }

      // Cream timber roof support posts
      ctx.strokeStyle = '#f5eedb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [px, py, zBase] of [
        [-11.5, -8.5, 13],
        [11.5, -8.5, 13],
        [-11.5, 8.5, 4],
        [11.5, 8.5, 4],
      ] as [number, number, number][]) {
        ctx.moveTo(ix(px, py), iy(px, py, zBase));
        ctx.lineTo(ix(px, py), iy(px, py, py < 0 ? 28 : 24));
      }
      ctx.stroke();

      // Sloped isometric classic green-and-cream striped grandstand canopy
      ctx.fillStyle = '#265c37';
      ctx.beginPath();
      ctx.moveTo(ix(-13.5, -10), iy(-13.5, -10, 29));
      ctx.lineTo(ix(13.5, -10), iy(13.5, -10, 29));
      ctx.lineTo(ix(13.5, 10), iy(13.5, 10, 24));
      ctx.lineTo(ix(-13.5, 10), iy(-13.5, 10, 24));
      ctx.closePath();
      ctx.fill();
      // Cream stripes along isometric canopy
      ctx.fillStyle = '#f5eedb';
      for (const sx of [-9, -1, 7]) {
        ctx.beginPath();
        ctx.moveTo(ix(sx, -9.8), iy(sx, -9.8, 29));
        ctx.lineTo(ix(sx + 3.5, -9.8), iy(sx + 3.5, -9.8, 29));
        ctx.lineTo(ix(sx + 3.5, 9.8), iy(sx + 3.5, 9.8, 24));
        ctx.lineTo(ix(sx, 9.8), iy(sx, 9.8, 24));
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#183d23';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ix(-13.5, -10), iy(-13.5, -10, 29));
      ctx.lineTo(ix(13.5, -10), iy(13.5, -10, 29));
      ctx.lineTo(ix(13.5, 10), iy(13.5, 10, 24));
      ctx.lineTo(ix(-13.5, 10), iy(-13.5, 10, 24));
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 'bench': {
      // Isometric wooden park bench — auto-aligns to path curb when on a path, or uses player-chosen facing off-path!
      const side = meta?.pathEdgeSide ?? facing;
      const alongLy = side === 1 || side === 3;
      const backAtPos = side === 1 || side === 2;

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.beginPath();
      if (!alongLy) {
        ctx.moveTo(rawIx(-9, -3.5), rawIy(-9, -3.5, -0.4));
        ctx.lineTo(rawIx(9, -3.5), rawIy(9, -3.5, -0.4));
        ctx.lineTo(rawIx(9, 3.5), rawIy(9, 3.5, -0.4));
        ctx.lineTo(rawIx(-9, 3.5), rawIy(-9, 3.5, -0.4));
      } else {
        ctx.moveTo(rawIx(-3.5, -9), rawIy(-3.5, -9, -0.4));
        ctx.lineTo(rawIx(3.5, -9), rawIy(3.5, -9, -0.4));
        ctx.lineTo(rawIx(3.5, 9), rawIy(3.5, 9, -0.4));
        ctx.lineTo(rawIx(-3.5, 9), rawIy(-3.5, 9, -0.4));
      }
      ctx.closePath();
      ctx.fill();

      // Cast-iron legs
      ctx.strokeStyle = '#3b3d40';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      if (!alongLy) {
        const backY = backAtPos ? 2.4 : -2.4;
        const frontY = backAtPos ? -2.4 : 2.4;
        for (const bx of [-6.8, 6.8]) {
          ctx.moveTo(rawIx(bx, frontY), rawIy(bx, frontY, 0));
          ctx.lineTo(rawIx(bx, frontY), rawIy(bx, frontY, 4.4));
          ctx.moveTo(rawIx(bx, backY), rawIy(bx, backY, 0));
          ctx.lineTo(rawIx(bx, backY), rawIy(bx, backY, 9.5));
        }
      } else {
        const backX = backAtPos ? 2.4 : -2.4;
        const frontX = backAtPos ? -2.4 : 2.4;
        for (const by of [-6.8, 6.8]) {
          ctx.moveTo(rawIx(frontX, by), rawIy(frontX, by, 0));
          ctx.lineTo(rawIx(frontX, by), rawIy(frontX, by, 4.4));
          ctx.moveTo(rawIx(backX, by), rawIy(backX, by, 0));
          ctx.lineTo(rawIx(backX, by), rawIy(backX, by, 9.5));
        }
      }
      ctx.stroke();

      const drawSeat = () => {
        if (!alongLy) {
          rawIsoBox(-8.2, -2.5, 4, 8.2, 2.5, 5.5, '#b57b42', '#946130', '#784c24', '#4a2e14');
        } else {
          rawIsoBox(-2.5, -8.2, 4, 2.5, 8.2, 5.5, '#b57b42', '#946130', '#784c24', '#4a2e14');
        }
      };
      const drawBackrest = () => {
        if (!alongLy) {
          if (backAtPos) {
            rawIsoBox(-8.2, 1.7, 7.2, 8.2, 3.0, 10.2, '#b57b42', '#946130', '#784c24', '#4a2e14');
          } else {
            rawIsoBox(-8.2, -3.0, 7.2, 8.2, -1.7, 10.2, '#b57b42', '#946130', '#784c24', '#4a2e14');
          }
        } else {
          if (backAtPos) {
            rawIsoBox(1.7, -8.2, 7.2, 3.0, 8.2, 10.2, '#b57b42', '#946130', '#784c24', '#4a2e14');
          } else {
            rawIsoBox(-3.0, -8.2, 7.2, -1.7, 8.2, 10.2, '#b57b42', '#946130', '#784c24', '#4a2e14');
          }
        }
      };

      // Proper back-to-front depth order between backrest and seat
      if (backAtPos) {
        drawSeat();
        drawBackrest();
      } else {
        drawBackrest();
        drawSeat();
      }
      break;
    }

    case 'hitching_post': {
      // Isometric timber hitching rail — auto-aligns to path curb when on a path, or uses player facing off-path!
      const side = meta?.pathEdgeSide ?? facing;
      const alongLy = side === 1 || side === 3;
      ctx.strokeStyle = '#5e3c1f';
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (!alongLy) {
        ctx.moveTo(rawIx(-8.0, 0), rawIy(-8.0, 0, 0));
        ctx.lineTo(rawIx(-8.0, 0), rawIy(-8.0, 0, 12.5));
        ctx.moveTo(rawIx(8.0, 0), rawIy(8.0, 0, 0));
        ctx.lineTo(rawIx(8.0, 0), rawIy(8.0, 0, 12.5));
        ctx.moveTo(rawIx(-9.5, 0), rawIy(-9.5, 0, 11));
        ctx.lineTo(rawIx(9.5, 0), rawIy(9.5, 0, 11));
      } else {
        ctx.moveTo(rawIx(0, -8.0), rawIy(0, -8.0, 0));
        ctx.lineTo(rawIx(0, -8.0), rawIy(0, -8.0, 12.5));
        ctx.moveTo(rawIx(0, 8.0), rawIy(0, 8.0, 0));
        ctx.lineTo(rawIx(0, 8.0), rawIy(0, 8.0, 12.5));
        ctx.moveTo(rawIx(0, -9.5), rawIy(0, -9.5, 11));
        ctx.lineTo(rawIx(0, 9.5), rawIy(0, 9.5, 11));
      }
      ctx.stroke();

      // Iron tie rings
      ctx.strokeStyle = '#2a2a2a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      if (!alongLy) {
        ctx.arc(rawIx(-3.2, 0), rawIy(-3.2, 0, 9), 1.9, 0, Math.PI * 2);
        ctx.arc(rawIx(3.2, 0), rawIy(3.2, 0, 9), 1.9, 0, Math.PI * 2);
      } else {
        ctx.arc(rawIx(0, -3.2), rawIy(0, -3.2, 9), 1.9, 0, Math.PI * 2);
        ctx.arc(rawIx(0, 3.2), rawIy(0, 3.2, 9), 1.9, 0, Math.PI * 2);
      }
      ctx.stroke();
      break;
    }

    case 'treat_stand': {
      // Isometric ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath();
      ctx.moveTo(ix(-8, -5.5), iy(-8, -5.5, -0.5));
      ctx.lineTo(ix(9, -5.5), iy(9, -5.5, -0.5));
      ctx.lineTo(ix(9, 6.5), iy(9, 6.5, -0.5));
      ctx.lineTo(ix(-8, 6.5), iy(-8, 6.5, -0.5));
      ctx.closePath();
      ctx.fill();
      const postCorners: [number, number][] = [
        [-7.5, -4.5],
        [7.5, -4.5],
        [-7.5, 4.5],
        [7.5, 4.5],
      ];
      // Back posts
      ctx.strokeStyle = '#5c3919';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const [px, py] of postCorners) {
        if (isoDepth(px, py) <= 0) {
          ctx.moveTo(ix(px, py), iy(px, py, 8));
          ctx.lineTo(ix(px, py), iy(px, py, 19.5));
        }
      }
      ctx.stroke();
      // Isometric wooden market counter
      isoBox(-7.5, -4.5, 0, 7.5, 4.5, 9, '#b57b42', '#8c5a2b', '#6e451f', '#472b11');
      // Baskets of carrots & apples on top of counter
      ctx.fillStyle = '#f28222';
      ctx.beginPath();
      ctx.arc(ix(-3, 0), iy(-3, 0, 10.2), 2.8, 0, Math.PI * 2);
      ctx.arc(ix(-0.5, 1), iy(-0.5, 1, 10.6), 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d93838';
      ctx.beginPath();
      ctx.arc(ix(3.5, 0), iy(3.5, 0, 10.2), 2.8, 0, Math.PI * 2);
      ctx.fill();
      // Front posts
      ctx.strokeStyle = '#5c3919';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const [px, py] of postCorners) {
        if (isoDepth(px, py) > 0) {
          ctx.moveTo(ix(px, py), iy(px, py, 8));
          ctx.lineTo(ix(px, py), iy(px, py, 19.5));
        }
      }
      ctx.stroke();
      // 3D isometric striped red & cream pitched canopy awning
      isoGableRoof(-9, -6, 9, 6, 19, 25, '#d9483b', '#b03429', '#c43e32', '#6e1d16');
      const stripeY = isFaceVisible(0, 1) ? 5.8 : -5.8;
      ctx.strokeStyle = '#fff5e1';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (const sx of [-4, 4]) {
        ctx.moveTo(ix(sx, 0), iy(sx, 0, 24.8));
        ctx.lineTo(ix(sx, stripeY), iy(sx, stripeY, 19.2));
      }
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

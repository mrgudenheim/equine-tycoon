import { BIOME_DEFS } from '../sim/config';
import type { BiomeId, EdgeType, Rotation, SurfaceType, TileCoord, TileObjectType } from '../sim/types';
import { getTilePolygon, vertexToIso, type ScreenPoint } from './isoMath';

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
  bridle_trail: '#8f6d4a',
  wood_bridge: '#9c7042',
  track_dirt: '#b07b4c',
  track_turf: '#4c9944',
  water: '#3d96c4',
  path_gravel: '#b5ab99',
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
  waterfallNeighborMask = 0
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

  const checker = (wx + wy) % 2 === 0 ? 4 : -4;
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
        slopeShade + overgrownShade + (surface === 'grass' ? checker : Math.round(checker * 0.5))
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
    ctx.strokeStyle = 'rgba(65, 62, 58, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo((quad[0].sx + quad[1].sx) * 0.5, (quad[0].sy + quad[1].sy) * 0.5);
    ctx.lineTo((quad[2].sx + quad[3].sx) * 0.5, (quad[2].sy + quad[3].sy) * 0.5);
    ctx.moveTo((quad[1].sx + quad[2].sx) * 0.5, (quad[1].sy + quad[2].sy) * 0.5);
    ctx.lineTo((quad[3].sx + quad[0].sx) * 0.5, (quad[3].sy + quad[0].sy) * 0.5);
    ctx.stroke();
  } else if (surface === 'path_gravel') {
    ctx.fillStyle = 'rgba(78, 70, 58, 0.25)';
    ctx.fillRect(cx - 8, cy - 3, 2, 2);
    ctx.fillRect(cx + 5, cy + 2, 2, 2);
    ctx.fillRect(cx - 2, cy + 4, 2, 1.5);
  } else if (surface === 'barn_floor') {
    ctx.fillStyle = 'rgba(255, 245, 225, 0.08)';
    ctx.fillRect(cx - 6, cy - 2, 12, 4);
  } else if (surface === 'sand' || surface === 'fiber_sand') {
    ctx.fillStyle = surface === 'fiber_sand' ? 'rgba(170, 158, 130, 0.25)' : 'rgba(180, 148, 86, 0.35)';
    ctx.fillRect(cx - 9, cy - 1, 3, 1.5);
    ctx.fillRect(cx + 4, cy + 2, 3, 1.5);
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
  } else if (surface === 'bridle_trail') {
    ctx.fillStyle = 'rgba(65, 44, 24, 0.35)';
    ctx.fillRect(cx - 9, cy - 2, 3, 2);
    ctx.fillRect(cx + 3, cy + 3, 3, 1.8);
    ctx.fillRect(cx - 1, cy - 4, 2.5, 1.8);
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
    // Racing surface lanes + white rail trim
    ctx.strokeStyle =
      surface === 'track_turf' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(245, 232, 200, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy);
    ctx.lineTo(cx + 12, cy);
    ctx.stroke();
    if ((wear?.footingQuality ?? 100) < 65) {
      ctx.strokeStyle = 'rgba(85, 55, 28, 0.45)';
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 3);
      ctx.lineTo(cx + 9, cy + 3);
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

/**
 * Draw an edge structure (fence, gate, barn wall, barn window, or sliding barn door)
 * between two exact projected isometric vertices p1 and p2.
 */
export function drawEdgeStructure(
  ctx: CanvasRenderingContext2D,
  p1: ScreenPoint,
  p2: ScreenPoint,
  type: EdgeType,
  alpha = 1,
  durability = 100
): void {
  if (type === 'none') return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const isRightFacing = (p2.sx - p1.sx) * (p2.sy - p1.sy) < 0;
  const isBroken = durability <= 0;
  const isWorn = durability > 0 && durability < 48;

  if (type === 'fence_wood' || type === 'fence_white') {
    const h = 13;
    const isWhite = type === 'fence_white';
    const postColor = isWhite ? (isWorn ? '#d6d4c9' : '#f5f6f2') : isWorn ? '#593d24' : '#6e4928';
    const railColor = isWhite ? (isWorn ? '#e0ded3' : '#ffffff') : isWorn ? '#704d2c' : '#8c5e34';
    const stroke = isWhite ? '#8b9487' : '#422914';

    // Horizontal rails (if broken, omit middle section to clearly show a gap!)
    const railFracs = isWhite ? [0.25, 0.5, 0.74, 0.94] : [0.32, 0.62, 0.9];
    ctx.lineCap = 'round';
    for (let ri = 0; ri < railFracs.length; ri++) {
      const f = railFracs[ri];
      const yOff = h * f;
      if (isBroken) {
        // Broken snapped rail stubs leaning down
        const mx = p1.sx + (p2.sx - p1.sx) * 0.34;
        const my = p1.sy + (p2.sy - p1.sy) * 0.34;
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy - yOff);
        ctx.lineTo(mx, my - yOff + 5);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = railColor;
        ctx.lineWidth = 1.6;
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
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.strokeStyle = railColor;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Vertical posts
    for (const t of isBroken ? [0, 1] : [0, 0.5, 1]) {
      const px = p1.sx + (p2.sx - p1.sx) * t;
      const py = p1.sy + (p2.sy - p1.sy) * t;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - h - 2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.strokeStyle = postColor;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    if (isBroken) {
      const mx = (p1.sx + p2.sx) * 0.5;
      const my = (p1.sy + p2.sy) * 0.5 - h - 6;
      ctx.fillStyle = '#d93838';
      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', mx, my + 3);
    }
  } else if (type === 'arena_rail' || type === 'arena_gate') {
    const h = type === 'arena_gate' ? 11 : 8;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.lineTo(p1.sx, p1.sy - h);
    ctx.closePath();
    ctx.fillStyle = type === 'arena_gate' ? '#f5efe1' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#9aa39d';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // Crisp top cap rail
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - h);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.strokeStyle = type === 'arena_gate' ? '#d99f2b' : '#dfe6e1';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    if (type === 'arena_gate') {
      const mx = (p1.sx + p2.sx) * 0.5;
      const my = (p1.sy + p2.sy) * 0.5 - h * 0.5;
      ctx.fillStyle = '#c48a1f';
      ctx.beginPath();
      ctx.arc(mx, my, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (type === 'fence_stone') {
    const h = 12;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.lineTo(p1.sx, p1.sy - h);
    ctx.closePath();
    ctx.fillStyle = isRightFacing ? '#7d7b74' : '#94928a';
    ctx.fill();
    ctx.strokeStyle = '#4e4d47';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Stone course line
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - h * 0.5);
    ctx.lineTo(p2.sx, p2.sy - h * 0.5);
    ctx.strokeStyle = 'rgba(55, 52, 46, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (type === 'pasture_gate') {
    const h = 15;
    // Tall dark timber gateposts
    for (const pt of [p1, p2]) {
      ctx.beginPath();
      ctx.moveTo(pt.sx, pt.sy);
      ctx.lineTo(pt.sx, pt.sy - h - 3);
      ctx.strokeStyle = '#332010';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#5c3a1e';
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }
    // Gate frame + diagonal brace
    ctx.strokeStyle = '#c98a42';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - 3);
    ctx.lineTo(p2.sx, p2.sy - 3);
    ctx.moveTo(p1.sx, p1.sy - h + 1);
    ctx.lineTo(p2.sx, p2.sy - h + 1);
    ctx.moveTo(p1.sx, p1.sy - 3);
    ctx.lineTo(p2.sx, p2.sy - h + 1);
    ctx.stroke();
    // Iron latch dot
    const mx = (p1.sx + p2.sx) * 0.5;
    const my = (p1.sy + p2.sy) * 0.5 - h * 0.55;
    ctx.fillStyle = '#262626';
    ctx.beginPath();
    ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'barn_wall' || type === 'barn_window' || type === 'barn_door') {
    const h = 30;
    const wallFill = isRightFacing ? '#8c2d24' : '#a6382d';
    const trimColor = '#f4efe6';

    // Main wall quad
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - h);
    ctx.lineTo(p1.sx, p1.sy - h);
    ctx.closePath();
    ctx.fillStyle = wallFill;
    ctx.fill();
    ctx.strokeStyle = '#4f1812';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Stone base plinth
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p2.sx, p2.sy - 5);
    ctx.lineTo(p1.sx, p1.sy - 5);
    ctx.closePath();
    ctx.fillStyle = isRightFacing ? '#6b6760' : '#7f7b73';
    ctx.fill();

    // White top frieze trim
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - h + 2);
    ctx.lineTo(p2.sx, p2.sy - h + 2);
    ctx.strokeStyle = trimColor;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    if (type === 'barn_window') {
      // 4-pane framed barn window in center
      const lx1 = p1.sx + (p2.sx - p1.sx) * 0.25;
      const ly1 = p1.sy + (p2.sy - p1.sy) * 0.25;
      const lx2 = p1.sx + (p2.sx - p1.sx) * 0.75;
      const ly2 = p1.sy + (p2.sy - p1.sy) * 0.75;
      ctx.beginPath();
      ctx.moveTo(lx1, ly1 - 11);
      ctx.lineTo(lx2, ly2 - 11);
      ctx.lineTo(lx2, ly2 - 23);
      ctx.lineTo(lx1, ly1 - 23);
      ctx.closePath();
      ctx.fillStyle = '#9dd5e8';
      ctx.fill();
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Window mullions
      const mx = (lx1 + lx2) * 0.5;
      const my = (ly1 + ly2) * 0.5;
      ctx.beginPath();
      ctx.moveTo(mx, my - 11);
      ctx.lineTo(mx, my - 23);
      ctx.moveTo(lx1, ly1 - 17);
      ctx.lineTo(lx2, ly2 - 17);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else if (type === 'barn_door') {
      // Classic white X-braced sliding barn door
      const lx1 = p1.sx + (p2.sx - p1.sx) * 0.14;
      const ly1 = p1.sy + (p2.sy - p1.sy) * 0.14;
      const lx2 = p1.sx + (p2.sx - p1.sx) * 0.86;
      const ly2 = p1.sy + (p2.sy - p1.sy) * 0.86;
      ctx.beginPath();
      ctx.moveTo(lx1, ly1 - 1);
      ctx.lineTo(lx2, ly2 - 1);
      ctx.lineTo(lx2, ly2 - 24);
      ctx.lineTo(lx1, ly1 - 24);
      ctx.closePath();
      ctx.fillStyle = isRightFacing ? '#6e231c' : '#852b22';
      ctx.fill();
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      // X-brace
      ctx.beginPath();
      ctx.moveTo(lx1, ly1 - 1);
      ctx.lineTo(lx2, ly2 - 24);
      ctx.moveTo(lx2, ly2 - 1);
      ctx.lineTo(lx1, ly1 - 24);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Overhead black sliding rail
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy - 25);
      ctx.lineTo(p2.sx, p2.sy - 25);
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 2;
      ctx.stroke();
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
  viewMaxY: number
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

      // Golden finial spire & weathervane arrow
      ctx.strokeStyle = '#d9a834';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 16);
      ctx.lineTo(cx, cy - 23);
      ctx.moveTo(cx - 4.5, cy - 20.5);
      ctx.lineTo(cx + 4.5, cy - 20.5);
      ctx.stroke();
      ctx.fillStyle = '#f2cc59';
      ctx.beginPath();
      ctx.arc(cx, cy - 18.2, 1.5, 0, Math.PI * 2);
      ctx.fill();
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
    flowerWater?: number;
    biome?: BiomeId;
    tileSeed?: number;
  }
): void {
  if (type === 'none') return;
  ctx.save();
  ctx.globalAlpha = alpha;

  // Local 2:1 isometric projection aligned strictly with the 64x32 tile diamond:
  // lx runs NW->SE (+1, +0.5), ly runs NE->SW (-1, +0.5), lz runs straight up (0, -1).
  const ix = (lx: number, ly: number) => cx + lx - ly;
  const iy = (lx: number, ly: number, lz = 0) => cy + (lx + ly) * 0.5 - lz;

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
    // Front-left face (y = y1)
    ctx.fillStyle = leftCol;
    ctx.beginPath();
    ctx.moveTo(ix(x0, y1), iy(x0, y1, z0));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z0));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z1));
    ctx.lineTo(ix(x0, y1), iy(x0, y1, z1));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Front-right face (x = x1)
    ctx.fillStyle = rightCol;
    ctx.beginPath();
    ctx.moveTo(ix(x1, y0), iy(x1, y0, z0));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z0));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z1));
    ctx.lineTo(ix(x1, y0), iy(x1, y0, z1));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Top face (z = z1)
    ctx.fillStyle = topCol;
    ctx.beginPath();
    ctx.moveTo(ix(x0, y0), iy(x0, y0, z1));
    ctx.lineTo(ix(x1, y0), iy(x1, y0, z1));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z1));
    ctx.lineTo(ix(x0, y1), iy(x0, y1, z1));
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
    const my = (y0 + y1) * 0.5;
    // Back slope (y0 -> my)
    ctx.fillStyle = shadeSlopeCol;
    ctx.beginPath();
    ctx.moveTo(ix(x0, y0), iy(x0, y0, eaveZ));
    ctx.lineTo(ix(x1, y0), iy(x1, y0, eaveZ));
    ctx.lineTo(ix(x1, my), iy(x1, my, peakZ));
    ctx.lineTo(ix(x0, my), iy(x0, my, peakZ));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Front-right gable triangle (x = x1)
    ctx.fillStyle = gableCol;
    ctx.beginPath();
    ctx.moveTo(ix(x1, y0), iy(x1, y0, eaveZ));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, eaveZ));
    ctx.lineTo(ix(x1, my), iy(x1, my, peakZ));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Front-left slope (y1 -> my, sunlit!)
    ctx.fillStyle = sunSlopeCol;
    ctx.beginPath();
    ctx.moveTo(ix(x0, y1), iy(x0, y1, eaveZ));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, eaveZ));
    ctx.lineTo(ix(x1, my), iy(x1, my, peakZ));
    ctx.lineTo(ix(x0, my), iy(x0, my, peakZ));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ridge highlight
    ctx.strokeStyle = 'rgba(255, 244, 224, 0.35)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(ix(x0, my), iy(x0, my, peakZ));
    ctx.lineTo(ix(x1, my), iy(x1, my, peakZ));
    ctx.stroke();
  };

  switch (type) {
    case 'stall': {
      // Straw bedding diamond
      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 22, cy);
      ctx.lineTo(cx, cy + 11);
      ctx.lineTo(cx - 22, cy);
      ctx.closePath();
      ctx.fillStyle = '#e0be67';
      ctx.fill();
      ctx.strokeStyle = '#a88435';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Back wooden stall partitions (left & right)
      ctx.beginPath();
      ctx.moveTo(cx - 22, cy);
      ctx.lineTo(cx, cy - 11);
      ctx.lineTo(cx, cy - 26);
      ctx.lineTo(cx - 22, cy - 15);
      ctx.closePath();
      ctx.fillStyle = '#8c5d33';
      ctx.fill();
      ctx.strokeStyle = '#4a2e16';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 22, cy);
      ctx.lineTo(cx + 22, cy - 15);
      ctx.lineTo(cx, cy - 26);
      ctx.closePath();
      ctx.fillStyle = '#754b27';
      ctx.fill();
      ctx.stroke();

      // Metal stall grill bars on top
      ctx.strokeStyle = '#33363b';
      ctx.lineWidth = 1.2;
      for (let i = 1; i <= 3; i++) {
        const t = i / 4;
        const bx = cx - 22 + 22 * t;
        const by = cy - 11 * t;
        ctx.beginPath();
        ctx.moveTo(bx, by - 9);
        ctx.lineTo(bx, by - 15);
        ctx.stroke();
      }

      // Corner hay crib + feed bucket
      ctx.fillStyle = '#d9ae43';
      ctx.beginPath();
      ctx.arc(cx - 4, cy - 8, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4479a6';
      ctx.fillRect(cx + 6, cy - 5, 6, 5);
      break;
    }

    case 'hay_bin': {
      // Stacked 3D isometric golden hay bales with twine ties
      const drawBale = (bx: number, by: number, bz: number) => {
        isoBox(bx - 5, by - 3.5, bz, bx + 5, by + 3.5, bz + 6, '#f0d378', '#dfb44b', '#c29732', '#7a5a18');
        ctx.strokeStyle = '#85601a';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        for (const ox of [-2, 2]) {
          ctx.moveTo(ix(bx + ox, by - 3.5), iy(bx + ox, by - 3.5, bz + 6));
          ctx.lineTo(ix(bx + ox, by + 3.5), iy(bx + ox, by + 3.5, bz + 6));
          ctx.lineTo(ix(bx + ox, by + 3.5), iy(bx + ox, by + 3.5, bz));
        }
        ctx.stroke();
      };
      drawBale(-3, -3, 0);
      drawBale(3.5, 2, 0);
      drawBale(-3, 4.5, 0);
      drawBale(0, 0.5, 6);
      break;
    }

    case 'tack_rack': {
      const tackCond = meta?.tackCondition ?? 100;
      const isDirty = tackCond < 50;
      // Isometric wooden A-frame saddle horse aligned along lx
      ctx.strokeStyle = '#5c391c';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      // Back & front A-legs
      ctx.moveTo(ix(-6, -3.5), iy(-6, -3.5, 0));
      ctx.lineTo(ix(-6, 0), iy(-6, 0, 11));
      ctx.lineTo(ix(-6, 3.5), iy(-6, 3.5, 0));
      ctx.moveTo(ix(6, -3.5), iy(6, -3.5, 0));
      ctx.lineTo(ix(6, 0), iy(6, 0, 11));
      ctx.lineTo(ix(6, 3.5), iy(6, 3.5, 0));
      // Top beam
      ctx.moveTo(ix(-7.5, 0), iy(-7.5, 0, 11));
      ctx.lineTo(ix(7.5, 0), iy(7.5, 0, 11));
      ctx.stroke();
      // Isometric leather saddle draped across the beam
      ctx.fillStyle = isDirty ? '#7a6856' : '#632e16';
      ctx.beginPath();
      ctx.moveTo(ix(-5, -4), iy(-5, -4, 9));
      ctx.lineTo(ix(5, -4), iy(5, -4, 9));
      ctx.lineTo(ix(6, 0), iy(6, 0, 13.5));
      ctx.lineTo(ix(5, 4.5), iy(5, 4.5, 7));
      ctx.lineTo(ix(-5, 4.5), iy(-5, 4.5, 7));
      ctx.lineTo(ix(-6, 0), iy(-6, 0, 13.5));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isDirty ? '#4f4338' : '#331609';
      ctx.lineWidth = 0.95;
      ctx.stroke();
      if (isDirty) {
        ctx.fillStyle = 'rgba(220, 210, 192, 0.75)';
        ctx.fillRect(ix(-1, 0) - 2, iy(-1, 0, 11), 2, 1.5);
        ctx.fillRect(ix(2, 1), iy(2, 1, 9.5), 2, 1.5);
      } else {
        ctx.strokeStyle = 'rgba(255, 224, 182, 0.42)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(ix(-3.5, 0), iy(-3.5, 0, 12.6));
        ctx.lineTo(ix(3.5, 0), iy(3.5, 0, 12.6));
        ctx.stroke();
      }
      break;
    }

    case 'wash_bay': {
      // Drainage grate
      ctx.fillStyle = '#6a7c87';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx + 14, cy);
      ctx.lineTo(cx, cy + 8);
      ctx.lineTo(cx - 14, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3d4c54';
      ctx.stroke();
      // Blue hose post & coil
      ctx.strokeStyle = '#2d8bd6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx - 9, cy - 10, 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#4c575e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 2);
      ctx.lineTo(cx - 9, cy - 18);
      ctx.lineTo(cx + 2, cy - 18);
      ctx.stroke();
      break;
    }

    case 'water_trough': {
      // Galvanized oval water trough (water turns pale/greenish when low)
      const lvl = meta?.troughLevel ?? 100;
      ctx.fillStyle = '#8b99a3';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 14, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a4b2bc';
      ctx.fillRect(cx - 14, cy - 7, 28, 7);
      ctx.strokeStyle = '#4b565e';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 7, 14, 6.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = lvl < 35 ? '#758f69' : lvl < 65 ? '#5da6ba' : '#4ab5e3';
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'auto_waterer': {
      // Heated automatic stainless pasture waterer with warm indicator LED
      ctx.fillStyle = '#53626e';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b9c8d4';
      ctx.fillRect(cx - 10, cy - 11, 20, 12);
      ctx.strokeStyle = '#3b4954';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 10, cy - 11, 20, 12);
      ctx.beginPath();
      ctx.ellipse(cx, cy - 11, 10, 5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#3dc5f2';
      ctx.fill();
      ctx.stroke();
      // Warm heater indicator LED
      ctx.fillStyle = '#ff7033';
      ctx.beginPath();
      ctx.arc(cx + 6, cy - 4, 1.8, 0, Math.PI * 2);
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

      // Recessed isometric open tractor bay on front-left wall (y = 9)
      ctx.fillStyle = '#252b23';
      ctx.beginPath();
      ctx.moveTo(ix(-7.5, 9), iy(-7.5, 9, 0));
      ctx.lineTo(ix(6.5, 9), iy(6.5, 9, 0));
      ctx.lineTo(ix(6.5, 9), iy(6.5, 9, 12.5));
      ctx.lineTo(ix(-7.5, 9), iy(-7.5, 9, 12.5));
      ctx.closePath();
      ctx.fill();
      // White bay doorway trim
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

      // Small side window on front-right wall (x = 11)
      ctx.fillStyle = '#9dd0e3';
      ctx.beginPath();
      ctx.moveTo(ix(11, -3.5), iy(11, -3.5, 7));
      ctx.lineTo(ix(11, 3.5), iy(11, 3.5, 7));
      ctx.lineTo(ix(11, 3.5), iy(11, 3.5, 13));
      ctx.lineTo(ix(11, -3.5), iy(11, -3.5, 13));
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

      // Back corner posts
      ctx.strokeStyle = '#4f3117';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(ix(-8, -5.5), iy(-8, -5.5, 0));
      ctx.lineTo(ix(-8, -5.5), iy(-8, -5.5, 13.5));
      ctx.moveTo(ix(8, -5.5), iy(8, -5.5, 0));
      ctx.lineTo(ix(8, -5.5), iy(8, -5.5, 13.5));
      ctx.stroke();

      // Isometric wooden hay crib base
      isoBox(-8, -5.5, 0, 8, 5.5, 5.5, '#c7973c', '#8c5c30', '#6e4722', '#422911');
      // Golden hay mound inside the crib
      isoBox(-6.5, -4, 5, 6.5, 4, 9.5, '#f2d372', '#dfb449', '#c2952e', '#8c691c');

      // Front wooden rack bars & corner posts
      ctx.strokeStyle = '#5c391c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(ix(-8, 5.5), iy(-8, 5.5, 0));
      ctx.lineTo(ix(-8, 5.5), iy(-8, 5.5, 13.5));
      ctx.moveTo(ix(8, 5.5), iy(8, 5.5, 0));
      ctx.lineTo(ix(8, 5.5), iy(8, 5.5, 13.5));
      ctx.stroke();
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      for (const sx of [-4, 0, 4]) {
        ctx.moveTo(ix(sx, 5.5), iy(sx, 5.5, 5.2));
        ctx.lineTo(ix(sx, 5.5), iy(sx, 5.5, 11.5));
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

      // Dark interior back walls (y = -8 and x = -11)
      ctx.fillStyle = '#3b2414';
      ctx.beginPath();
      ctx.moveTo(ix(-11, -8), iy(-11, -8, 0));
      ctx.lineTo(ix(11, -8), iy(11, -8, 0));
      ctx.lineTo(ix(11, -8), iy(11, -8, 19));
      ctx.lineTo(ix(-11, -8), iy(-11, -8, 19));
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#4d301a';
      ctx.beginPath();
      ctx.moveTo(ix(-11, -8), iy(-11, -8, 0));
      ctx.lineTo(ix(-11, 8), iy(-11, 8, 0));
      ctx.lineTo(ix(-11, 8), iy(-11, 8, 15));
      ctx.lineTo(ix(-11, -8), iy(-11, -8, 19));
      ctx.closePath();
      ctx.fill();

      // Solid outer right timber wall (x = 11, sloped roof height 19 at back -> 15 at front)
      ctx.fillStyle = '#6e4424';
      ctx.beginPath();
      ctx.moveTo(ix(11, -8), iy(11, -8, 0));
      ctx.lineTo(ix(11, 8), iy(11, 8, 0));
      ctx.lineTo(ix(11, 8), iy(11, 8, 15));
      ctx.lineTo(ix(11, -8), iy(11, -8, 19));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#382110';
      ctx.lineWidth = 1.05;
      ctx.stroke();

      // Front open-bay timber support posts (y = 8, open front-left shelter!)
      ctx.strokeStyle = '#5c381c';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (const px of [-10.5, 0, 10.5]) {
        ctx.moveTo(ix(px, 8), iy(px, 8, 0));
        ctx.lineTo(ix(px, 8), iy(px, 8, 15));
      }
      ctx.stroke();

      // Overhanging sloped isometric timber shingle roof (higher at back y=-9.5, sloping down to front y=9.5)
      ctx.fillStyle = '#5e3c26';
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
      // Shingle lines running along the isometric roof slope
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
      // Ground shadow
      ctx.fillStyle = 'rgba(15, 35, 10, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx + 3, cy + 2, 16, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      // Trunk
      ctx.fillStyle = '#634124';
      ctx.fillRect(cx - 3, cy - 16, 6, 17);
      // Biome-themed deciduous canopy (crimson/amber/gold maples in Autumn, sage cottonwoods in Desert!)
      const b = meta?.biome ?? 'meadow';
      const variant = (meta?.tileSeed ?? 0) % 3;
      let c1 = '#3b7a2c';
      let c2 = '#336b25';
      let c3 = '#4c9438';
      let c4 = '#63ad4b';
      if (b === 'autumn') {
        if (variant === 0) {
          c1 = '#a82c1d'; c2 = '#8c2216'; c3 = '#cc4129'; c4 = '#e36334';
        } else if (variant === 1) {
          c1 = '#bf5b1d'; c2 = '#9c4714'; c3 = '#e07a28'; c4 = '#f2a138';
        } else {
          c1 = '#b5841d'; c2 = '#946b14'; c3 = '#d9a529'; c4 = '#f0c748';
        }
      } else if (b === 'desert') {
        c1 = '#738c42'; c2 = '#5e7334'; c3 = '#8ba651'; c4 = '#a6bf65';
      } else if (b === 'bluegrass') {
        c1 = '#2d753d'; c2 = '#235e30'; c3 = '#3d8f4f'; c4 = '#55ab67';
      }
      const puffs: [number, number, number, string][] = [
        [cx - 8, cy - 22, 11, c1],
        [cx + 8, cy - 21, 10, c2],
        [cx, cy - 29, 13, c3],
        [cx - 4, cy - 31, 8, c4],
      ];
      for (const [px, py, r, col] of puffs) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'tree_pine': {
      const b = meta?.biome ?? 'meadow';
      ctx.fillStyle = 'rgba(10, 30, 15, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy + 2, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      if (b === 'desert') {
        // Iconic Western Saguaro Cactus!
        ctx.strokeStyle = '#3f783b';
        ctx.lineCap = 'round';
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 1);
        ctx.lineTo(cx, cy - 27);
        ctx.stroke();
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx - 7, cy - 13);
        ctx.lineTo(cx - 7, cy - 22);
        ctx.moveTo(cx, cy - 9);
        ctx.lineTo(cx + 7, cy - 9);
        ctx.lineTo(cx + 7, cy - 18);
        ctx.stroke();
        ctx.strokeStyle = '#5ca354';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx - 1, cy - 2);
        ctx.lineTo(cx - 1, cy - 25);
        ctx.stroke();
        break;
      }

      ctx.fillStyle = '#573920';
      ctx.fillRect(cx - 2.5, cy - 10, 5, 11);
      const t1 = b === 'alpine' ? '#244a52' : b === 'coastal' ? '#2c5e4b' : '#245232';
      const t2 = b === 'alpine' ? '#2f5f69' : b === 'coastal' ? '#39785f' : '#2d663e';
      const t3 = b === 'alpine' ? '#3d7782' : b === 'coastal' ? '#499173' : '#387d4c';
      const tiers: [number, number, number, string][] = [
        [cy - 8, 15, 14, t1],
        [cy - 18, 12, 13, t2],
        [cy - 28, 9, 13, t3],
      ];
      for (const [baseY, halfW, h, col] of tiers) {
        ctx.beginPath();
        ctx.moveTo(cx - halfW, baseY);
        ctx.lineTo(cx, baseY - h);
        ctx.lineTo(cx + halfW, baseY);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      }
      if (b === 'alpine') {
        // Subtle alpine snow-dusted spruce tip
        ctx.beginPath();
        ctx.moveTo(cx - 4.5, cy - 34);
        ctx.lineTo(cx, cy - 41);
        ctx.lineTo(cx + 4.5, cy - 34);
        ctx.closePath();
        ctx.fillStyle = 'rgba(240, 248, 255, 0.85)';
        ctx.fill();
      }
      break;
    }

    case 'rock_boulder': {
      const b = meta?.biome ?? 'meadow';
      const dark =
        b === 'desert' ? '#8c4223' : b === 'alpine' ? '#525c66' : b === 'coastal' || b === 'bluegrass' ? '#8f8776' : '#635f58';
      const mid =
        b === 'desert' ? '#b85c35' : b === 'alpine' ? '#707b85' : b === 'coastal' || b === 'bluegrass' ? '#b0a794' : '#858077';
      const light =
        b === 'desert' ? '#d47c4e' : b === 'alpine' ? '#95a1ab' : b === 'coastal' || b === 'bluegrass' ? '#cfc7b6' : '#a8a297';

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy + 2, 15, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main left boulder (faceted polygon)
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + 1);
      ctx.lineTo(cx - 10, cy - 9);
      ctx.lineTo(cx - 2, cy - 13);
      ctx.lineTo(cx + 5, cy - 8);
      ctx.lineTo(cx + 6, cy + 1);
      ctx.closePath();
      ctx.fillStyle = mid;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Sunlit top facet
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 9);
      ctx.lineTo(cx - 2, cy - 13);
      ctx.lineTo(cx + 4, cy - 8);
      ctx.lineTo(cx - 3, cy - 5);
      ctx.closePath();
      ctx.fillStyle = light;
      ctx.fill();

      // Companion smaller right stone
      ctx.beginPath();
      ctx.moveTo(cx + 2, cy + 3);
      ctx.lineTo(cx + 4, cy - 5);
      ctx.lineTo(cx + 11, cy - 4);
      ctx.lineTo(cx + 13, cy + 2);
      ctx.closePath();
      ctx.fillStyle = dark;
      ctx.fill();
      ctx.strokeStyle = '#332e28';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Biome detail: moss on meadow/autumn/bluegrass, snow cap on alpine
      if (b === 'alpine') {
        ctx.fillStyle = 'rgba(240, 248, 255, 0.82)';
        ctx.beginPath();
        ctx.ellipse(cx - 3, cy - 10.5, 4.5, 1.8, -0.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (b === 'meadow' || b === 'autumn' || b === 'bluegrass') {
        ctx.fillStyle = b === 'autumn' ? 'rgba(138, 140, 56, 0.72)' : 'rgba(72, 130, 55, 0.72)';
        ctx.beginPath();
        ctx.ellipse(cx - 6, cy - 3, 3.5, 1.8, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'rock_outcrop': {
      const b = meta?.biome ?? 'meadow';
      const dark =
        b === 'desert' ? '#7a3519' : b === 'alpine' ? '#454e57' : b === 'coastal' || b === 'bluegrass' ? '#807968' : '#57534c';
      const mid =
        b === 'desert' ? '#ad512b' : b === 'alpine' ? '#636e78' : b === 'coastal' || b === 'bluegrass' ? '#a69e8a' : '#78736a';
      const light =
        b === 'desert' ? '#cf7344' : b === 'alpine' ? '#8996a1' : b === 'coastal' || b === 'bluegrass' ? '#c7bfa8' : '#9c968b';

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(cx + 3, cy + 3, 18, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tall craggy rock spire / red rock butte
      ctx.beginPath();
      ctx.moveTo(cx - 15, cy + 2);
      ctx.lineTo(cx - 12, cy - 15);
      ctx.lineTo(cx - 4, cy - 28);
      ctx.lineTo(cx + 5, cy - 26);
      ctx.lineTo(cx + 13, cy - 11);
      ctx.lineTo(cx + 15, cy + 2);
      ctx.closePath();
      ctx.fillStyle = mid;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Left sunlit cliff face
      ctx.beginPath();
      ctx.moveTo(cx - 15, cy + 2);
      ctx.lineTo(cx - 12, cy - 15);
      ctx.lineTo(cx - 4, cy - 28);
      ctx.lineTo(cx - 1, cy - 10);
      ctx.lineTo(cx - 3, cy + 2);
      ctx.closePath();
      ctx.fillStyle = light;
      ctx.fill();

      // Right shaded cliff face
      ctx.beginPath();
      ctx.moveTo(cx - 1, cy - 10);
      ctx.lineTo(cx + 5, cy - 26);
      ctx.lineTo(cx + 13, cy - 11);
      ctx.lineTo(cx + 15, cy + 2);
      ctx.lineTo(cx - 3, cy + 2);
      ctx.closePath();
      ctx.fillStyle = dark;
      ctx.fill();

      // Stratified bands in Red Rock Desert, or snow crest in Alpine!
      if (b === 'desert') {
        ctx.strokeStyle = 'rgba(242, 182, 122, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy - 10);
        ctx.lineTo(cx + 11, cy - 10);
        ctx.moveTo(cx - 8, cy - 18);
        ctx.lineTo(cx + 7, cy - 18);
        ctx.stroke();
      } else if (b === 'alpine') {
        ctx.fillStyle = 'rgba(242, 249, 255, 0.9)';
        ctx.beginPath();
        ctx.moveTo(cx - 6, cy - 22);
        ctx.lineTo(cx - 4, cy - 28);
        ctx.lineTo(cx + 5, cy - 26);
        ctx.lineTo(cx + 6, cy - 21);
        ctx.lineTo(cx, cy - 19);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'flowers': {
      const wilted = (meta?.flowerWater ?? 100) < 40;
      const dots: [number, number, string][] = [
        [-8, -2, wilted ? '#a89a5b' : '#f5d742'],
        [-3, 3, wilted ? '#9c7872' : '#e86892'],
        [4, -3, wilted ? '#bfb9a8' : '#ffffff'],
        [9, 1, wilted ? '#85778f' : '#a974e6'],
        [0, 1, wilted ? '#a89a5b' : '#f5d742'],
        [-5, -4, wilted ? '#bfb9a8' : '#ffffff'],
      ];
      for (const [dx, dy, col] of dots) {
        ctx.fillStyle = wilted ? '#616e3b' : '#3b7528';
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy + 1, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'trash_bin': {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(cx + 1, cy + 1, 5.5, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      isoBox(-3.5, -3.5, 0, 3.5, 3.5, 9.5, '#7c5835', '#6b4c2d', '#543a21', '#332110');
      isoBox(-4.2, -4.2, 9.5, 4.2, 4.2, 11.5, '#4b5e4f', '#3b4a3e', '#2d382f', '#1d261f');
      break;
    }

    case 'dressage_letters': {
      // Iconic white dressage letter cone/tower with crisp 'A' marker
      ctx.fillStyle = '#f8f9f5';
      ctx.strokeStyle = '#5c665f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy + 2);
      ctx.lineTo(cx - 4, cy - 13);
      ctx.lineTo(cx + 4, cy - 13);
      ctx.lineTo(cx + 6, cy + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1b1d1c';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('A', cx, cy - 3);
      break;
    }

    case 'jump_crossrail': {
      // Isometric ground shadow
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ix(-11, 1), iy(-11, 1));
      ctx.lineTo(ix(11, 1), iy(11, 1));
      ctx.stroke();
      // Back-left white isometric standard
      isoBox(-12.5, -1.5, 0, -9.5, 1.5, 14, '#ffffff', '#edf0ee', '#cfd6d2', '#525c56');
      // Crossed orange/natural wooden poles aligned cleanly along the isometric lx axis!
      ctx.strokeStyle = '#d98434';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, 11.5));
      ctx.lineTo(ix(10.5, 0), iy(10.5, 0, 2.5));
      ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, 2.5));
      ctx.lineTo(ix(10.5, 0), iy(10.5, 0, 11.5));
      ctx.stroke();
      ctx.lineCap = 'butt';
      // Front-right white isometric standard
      isoBox(9.5, -1.5, 0, 12.5, 1.5, 14, '#ffffff', '#edf0ee', '#cfd6d2', '#525c56');
      break;
    }

    case 'jump_vertical': {
      // Isometric ground shadow
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ix(-12, 1.5), iy(-12, 1.5));
      ctx.lineTo(ix(12, 1.5), iy(12, 1.5));
      ctx.stroke();
      // Back-left standard
      isoBox(-13, -1.8, 0, -10, 1.8, 17, '#ffffff', '#edf0ee', '#cfd6d2', '#474f4a');
      // 3 crisp red-and-white striped rails parallel to the isometric lx axis
      for (const pz of [5, 10, 15]) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.9;
        ctx.beginPath();
        ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, pz));
        ctx.lineTo(ix(10.5, 0), iy(10.5, 0, pz));
        ctx.stroke();
        ctx.strokeStyle = '#cc332b';
        ctx.lineWidth = 2.9;
        ctx.setLineDash([4.2, 4.2]);
        ctx.beginPath();
        ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, pz));
        ctx.lineTo(ix(10.5, 0), iy(10.5, 0, pz));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Front-right standard
      isoBox(10, -1.8, 0, 13, 1.8, 17, '#ffffff', '#edf0ee', '#cfd6d2', '#474f4a');
      break;
    }

    case 'jump_oxer': {
      // True 3D spread oxer: back rail pair (ly=-4), isometric flower box base, front rail pair (ly=+4)
      isoBox(-12.5, -5.2, 0, -10, -2.8, 17, '#ffffff', '#e8edf2', '#c8d2dc', '#2b3d54');
      for (const [pz, col] of [
        [15.5, '#2a6fdb'],
        [10.5, '#ffffff'],
      ] as [number, string][]) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.7;
        ctx.beginPath();
        ctx.moveTo(ix(-10.5, -4), iy(-10.5, -4, pz));
        ctx.lineTo(ix(10.5, -4), iy(10.5, -4, pz));
        ctx.stroke();
      }
      isoBox(10, -5.2, 0, 12.5, -2.8, 17, '#ffffff', '#e8edf2', '#c8d2dc', '#2b3d54');

      // Lush isometric green flower box nestled under the spread
      isoBox(-9.5, -2.2, 0, 9.5, 2.2, 4.5, '#3b8c45', '#2d6e35', '#215427', '#173b1b');
      ctx.fillStyle = '#f5d742';
      for (const fx of [-6, 0, 6]) {
        ctx.beginPath();
        ctx.arc(ix(fx, 0), iy(fx, 0, 4.8), 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Front rail pair (ly=+4)
      isoBox(-12.5, 2.8, 0, -10, 5.2, 16, '#ffffff', '#edf1f5', '#cdd6e0', '#2b3d54');
      for (const [pz, col] of [
        [13.5, '#ffffff'],
        [8.5, '#2a6fdb'],
      ] as [number, string][]) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.7;
        ctx.beginPath();
        ctx.moveTo(ix(-10.5, 4), iy(-10.5, 4, pz));
        ctx.lineTo(ix(10.5, 4), iy(10.5, 4, pz));
        ctx.stroke();
      }
      isoBox(10, 2.8, 0, 12.5, 5.2, 16, '#ffffff', '#edf1f5', '#cdd6e0', '#2b3d54');
      break;
    }

    case 'jump_water_tray': {
      // Isometric sparkling cyan Liverpool water tray aligned strictly to tile axes
      ctx.fillStyle = '#3dc5f2';
      ctx.strokeStyle = '#1b5f80';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(ix(-11.5, -5.5), iy(-11.5, -5.5));
      ctx.lineTo(ix(11.5, -5.5), iy(11.5, -5.5));
      ctx.lineTo(ix(11.5, 5.5), iy(11.5, 5.5));
      ctx.lineTo(ix(-11.5, 5.5), iy(-11.5, 5.5));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Water glints
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ix(-6, 1), iy(-6, 1));
      ctx.lineTo(ix(2, 1), iy(2, 1));
      ctx.stroke();
      // Back-left white standard
      isoBox(-13, -1.8, 0, -10, 1.8, 17.5, '#ffffff', '#edf0ee', '#cfd6d2', '#354a5c');
      // Gold & blue Grand Prix rails aligned along lx
      ctx.strokeStyle = '#e8b931';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, 15));
      ctx.lineTo(ix(10.5, 0), iy(10.5, 0, 15));
      ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, 9.5));
      ctx.lineTo(ix(10.5, 0), iy(10.5, 0, 9.5));
      ctx.stroke();
      // Front-right white standard
      isoBox(10, -1.8, 0, 13, 1.8, 17.5, '#ffffff', '#edf0ee', '#cfd6d2', '#354a5c');
      break;
    }

    case 'trailhead': {
      // Two-step isometric wooden mounting block + angled rustic trailhead signboard
      isoBox(-9, 1, 0, -2, 7.5, 4.5, '#b07b47', '#8c5e34', '#6e4724', '#472d14');
      isoBox(-9, 1, 4.5, -5.2, 7.5, 8.2, '#b8834d', '#8c5e34', '#6e4724', '#472d14');
      // Signpost
      isoBox(4, -5, 0, 6.2, -2.8, 21, '#754b27', '#5c3b1e', '#472c14', '#2e1c0c');
      // Isometric cream wooden signboard panel
      isoBox(0, -4.6, 13, 10.5, -3.2, 20.5, '#f2e4c7', '#e8d7b5', '#cfc09f', '#472d14');
      // Painted forest-green trail lines on board front face
      ctx.strokeStyle = '#2d5a3b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix(1.5, -3.2), iy(1.5, -3.2, 18));
      ctx.lineTo(ix(9, -3.2), iy(9, -3.2, 18));
      ctx.moveTo(ix(1.5, -3.2), iy(1.5, -3.2, 15.5));
      ctx.lineTo(ix(7, -3.2), iy(7, -3.2, 15.5));
      ctx.stroke();
      break;
    }

    case 'xc_start': {
      // Cross-Country Start/Finish gate flags aligned along isometric lx axis
      for (const [fx, col] of [
        [-10, '#ffffff'],
        [10, '#d93838'],
      ] as [number, string][]) {
        const px = ix(fx, 0);
        const py = iy(fx, 0);
        ctx.strokeStyle = '#4a2e16';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py + 1);
        ctx.lineTo(px, py - 21);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(px, py - 21);
        ctx.lineTo(px + 8.5, py - 17.5);
        ctx.lineTo(px, py - 14);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 0.8;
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
      // White flag on left post
      ctx.strokeStyle = '#4a2e16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix(-12, 0), iy(-12, 0, 0));
      ctx.lineTo(ix(-12, 0), iy(-12, 0, 14));
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ix(-12, 0) - 5, iy(-12, 0, 14), 5, 3.6);
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 0.6;
      ctx.strokeRect(ix(-12, 0) - 5, iy(-12, 0, 14), 5, 3.6);

      // True 3D isometric solid timber log aligned along lx
      ctx.fillStyle = '#6e4726';
      ctx.strokeStyle = '#382210';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ix(-10.5, -3), iy(-10.5, -3, 6.5));
      ctx.lineTo(ix(10.5, -3), iy(10.5, -3, 6.5));
      ctx.lineTo(ix(10.5, 3), iy(10.5, 3, 2));
      ctx.lineTo(ix(-10.5, 3), iy(-10.5, 3, 2));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Sunlit upper bark ridge
      ctx.strokeStyle = '#8f6036';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ix(-10, -1.2), iy(-10, -1.2, 6));
      ctx.lineTo(ix(9.5, -1.2), iy(9.5, -1.2, 6));
      ctx.stroke();
      // Pale wood cut end-grain on right end
      ctx.fillStyle = '#d1a874';
      ctx.beginPath();
      ctx.ellipse(ix(10.5, 0), iy(10.5, 0, 4.2), 3.2, 4.2, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#382210';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Red flag on right post
      ctx.strokeStyle = '#4a2e16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix(12.5, 0), iy(12.5, 0, 0));
      ctx.lineTo(ix(12.5, 0), iy(12.5, 0, 14));
      ctx.stroke();
      ctx.fillStyle = '#d93838';
      ctx.fillRect(ix(12.5, 0), iy(12.5, 0, 14), 5, 3.6);
      ctx.lineCap = 'butt';
      break;
    }

    case 'xc_brush': {
      // White left XC flag
      ctx.strokeStyle = '#4a2e16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix(-12.5, 0), iy(-12.5, 0, 0));
      ctx.lineTo(ix(-12.5, 0), iy(-12.5, 0, 16));
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ix(-12.5, 0) - 5, iy(-12.5, 0, 16), 5, 3.6);

      // Isometric timber brush box aligned along lx
      isoBox(-11, -3.5, 0, 11, 3.5, 7, '#5c3c20', '#754b27', '#59371b', '#382210');

      // Dense evergreen brush hedge following the exact isometric lx axis!
      for (const [bx, r, col] of [
        [-8, 5, '#255c2b'],
        [-4, 5.4, '#2f7036'],
        [0, 5.5, '#377d3f'],
        [4, 5.2, '#2d6b34'],
        [8, 4.8, '#235428'],
      ] as [number, number, string][]) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(ix(bx, 0), iy(bx, 0, 10), r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Red right XC flag
      ctx.strokeStyle = '#4a2e16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix(12.5, 0), iy(12.5, 0, 0));
      ctx.lineTo(ix(12.5, 0), iy(12.5, 0, 16));
      ctx.stroke();
      ctx.fillStyle = '#d93838';
      ctx.fillRect(ix(12.5, 0), iy(12.5, 0, 16), 5, 3.6);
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
      // Horizontal timber retaining log lines on front-left & front-right faces
      ctx.strokeStyle = 'rgba(42, 24, 10, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const lz of [3.5, 7]) {
        ctx.moveTo(ix(-11.5, 7), iy(-11.5, 7, lz));
        ctx.lineTo(ix(11.5, 7), iy(11.5, 7, lz));
        ctx.lineTo(ix(11.5, -7), iy(11.5, -7, lz));
      }
      ctx.stroke();
      // Red & white XC flags atop the bank
      ctx.strokeStyle = '#4a2e16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ix(-10.5, 0), iy(-10.5, 0, 10));
      ctx.lineTo(ix(-10.5, 0), iy(-10.5, 0, 19));
      ctx.moveTo(ix(10.5, 0), iy(10.5, 0, 10));
      ctx.lineTo(ix(10.5, 0), iy(10.5, 0, 19));
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ix(-10.5, 0) - 5, iy(-10.5, 0, 19), 5, 3.6);
      ctx.fillStyle = '#d93838';
      ctx.fillRect(ix(10.5, 0), iy(10.5, 0, 19), 5, 3.6);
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

      // 3 tiered isometric wooden bleacher steps rising toward back (y = -9)
      isoBox(-12, -9, 0, 12, -3, 13, '#a87442', '#8c5c30', '#6e4722', '#452b13');
      isoBox(-12, -3, 0, 12, 3, 8.5, '#996739', '#82552c', '#66411f', '#452b13');
      isoBox(-12, 3, 0, 12, 9, 4, '#a87442', '#8c5c30', '#6e4722', '#452b13');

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
      // Isometric wooden park bench aligned along lx
      ctx.strokeStyle = '#3b3d40';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const bx of [-7, 7]) {
        ctx.moveTo(ix(bx, 2.5), iy(bx, 2.5, 0));
        ctx.lineTo(ix(bx, 2.5), iy(bx, 2.5, 4.5));
        ctx.moveTo(ix(bx, -2.5), iy(bx, -2.5, 0));
        ctx.lineTo(ix(bx, -2.5), iy(bx, -2.5, 9.5));
      }
      ctx.stroke();
      isoBox(-8.5, -2.5, 4, 8.5, 2.8, 5.5, '#b57b42', '#946130', '#784c24', '#4a2e14');
      isoBox(-8.5, -3.2, 7.5, 8.5, -1.8, 10.5, '#b57b42', '#946130', '#784c24', '#4a2e14');
      break;
    }

    case 'hitching_post': {
      // Isometric timber hitching rail aligned along lx with iron tie rings
      ctx.strokeStyle = '#5e3c1f';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(ix(-8.5, 0), iy(-8.5, 0, 0));
      ctx.lineTo(ix(-8.5, 0), iy(-8.5, 0, 12.5));
      ctx.moveTo(ix(8.5, 0), iy(8.5, 0, 0));
      ctx.lineTo(ix(8.5, 0), iy(8.5, 0, 12.5));
      ctx.moveTo(ix(-10, 0), iy(-10, 0, 11));
      ctx.lineTo(ix(10, 0), iy(10, 0, 11));
      ctx.stroke();
      ctx.strokeStyle = '#2a2a2a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(ix(-3.5, 0), iy(-3.5, 0, 9), 2, 0, Math.PI * 2);
      ctx.arc(ix(3.5, 0), iy(3.5, 0, 9), 2, 0, Math.PI * 2);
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
      // Back posts
      ctx.strokeStyle = '#5c3919';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(ix(-7.5, -4.5), iy(-7.5, -4.5, 8));
      ctx.lineTo(ix(-7.5, -4.5), iy(-7.5, -4.5, 19.5));
      ctx.moveTo(ix(7.5, -4.5), iy(7.5, -4.5, 8));
      ctx.lineTo(ix(7.5, -4.5), iy(7.5, -4.5, 19.5));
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
      ctx.moveTo(ix(-7.5, 4.5), iy(-7.5, 4.5, 8));
      ctx.lineTo(ix(-7.5, 4.5), iy(-7.5, 4.5, 19.5));
      ctx.moveTo(ix(7.5, 4.5), iy(7.5, 4.5, 8));
      ctx.lineTo(ix(7.5, 4.5), iy(7.5, 4.5, 19.5));
      ctx.stroke();
      // 3D isometric striped red & cream pitched canopy awning
      isoGableRoof(-9, -6, 9, 6, 19, 25, '#d9483b', '#b03429', '#c43e32', '#6e1d16');
      ctx.strokeStyle = '#fff5e1';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (const sx of [-4, 4]) {
        ctx.moveTo(ix(sx, 0), iy(sx, 0, 24.8));
        ctx.lineTo(ix(sx, 5.8), iy(sx, 5.8, 19.2));
      }
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

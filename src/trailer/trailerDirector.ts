import type { CameraState } from '../render/camera';
import { vertexToIso } from '../render/isoMath';
import { renderWorld, type RenderOptions } from '../render/renderer';
import { PixiWorldRenderer, resolveRendererPreference } from '../render/webgl/PixiWorldRenderer';
import { TOOL_DEFS } from '../sim/config';
import { stepSimulation } from '../sim/systems/simulation';
import type {
  BuildTool,
  EdgeCoord,
  FloatingEffect,
  Rotation,
  TileCoord,
  WorldState,
} from '../sim/types';
import { applyEdgeTool, applyTileTool } from '../sim/world/buildActions';
import {
  createBlankBuildWorld,
  createShowcaseEstate,
  type ShowcaseBundle,
} from './showcaseWorld';
import type { TrailerAudioRig } from './trailerMusic';

export const TRAILER_WIDTH = 1280;
export const TRAILER_HEIGHT = 720;
export const TRAILER_DURATION_SEC = 44.5;

interface BuildActionStep {
  atSec: number;
  kind: 'tile' | 'edge' | 'activate_xc';
  tool: BuildTool;
  x: number;
  y: number;
  orientation?: 'h' | 'v';
  callout?: string;
  calloutColor?: string;
}

/**
 * Choreographed live gameplay build sequence (3.8s -> 15.8s) using the REAL builders:
 * 1) 3x3 Timber Barn + walls/window/door (auto-roof!) + 3 stalls + Hay Bin
 * 2) 4x3 White-Fenced Pasture + Gate + Auto-Waterer + Hay Feeder + Treat Stand
 * 3) Hillside Cross-Country Course (Start Box + Log + Brush + Water Splash + Bank + Live Rider!)
 */
function createLiveBuildScript(): BuildActionStep[] {
  const steps: BuildActionStep[] = [];

  // --- PART A: BUILD A 3x3 TIMBER BARN (4.1s -> 8.1s) ---
  let t = 4.15;
  for (let y = 11; y <= 13; y++) {
    for (let x = 12; x <= 14; x++) {
      steps.push({ atSec: t, kind: 'tile', tool: 'barn_floor', x, y });
      t += 0.11;
    }
  }
  // Perimeter walls, windows & sliding barn door
  t = 5.25;
  const barnEdges: Array<{ tool: BuildTool; orientation: 'h' | 'v'; x: number; y: number }> = [
    { tool: 'barn_wall', orientation: 'h', x: 12, y: 11 },
    { tool: 'barn_window', orientation: 'h', x: 13, y: 11 },
    { tool: 'barn_wall', orientation: 'h', x: 14, y: 11 },
    { tool: 'barn_wall', orientation: 'v', x: 15, y: 11 },
    { tool: 'barn_wall', orientation: 'v', x: 15, y: 12 },
    { tool: 'barn_wall', orientation: 'v', x: 15, y: 13 },
    { tool: 'barn_wall', orientation: 'h', x: 14, y: 14 },
    { tool: 'barn_door', orientation: 'h', x: 13, y: 14 },
    { tool: 'barn_wall', orientation: 'h', x: 12, y: 14 },
    { tool: 'barn_wall', orientation: 'v', x: 12, y: 13 },
    { tool: 'barn_window', orientation: 'v', x: 12, y: 12 },
    { tool: 'barn_wall', orientation: 'v', x: 12, y: 11 },
  ];
  barnEdges.forEach((e, idx) => {
    steps.push({
      atSec: t,
      kind: 'edge',
      tool: e.tool,
      orientation: e.orientation,
      x: e.x,
      y: e.y,
      callout: idx === barnEdges.length - 1 ? '🏠 Barn Enclosed — Auto Roof!' : undefined,
      calloutColor: '#52e078',
    });
    t += 0.11;
  });
  // Interior furnishings during roof cutaway (7.05s -> 7.9s)
  steps.push({ atSec: 7.05, kind: 'tile', tool: 'obj_stall', x: 12, y: 11 });
  steps.push({ atSec: 7.28, kind: 'tile', tool: 'obj_stall', x: 13, y: 11 });
  steps.push({ atSec: 7.5, kind: 'tile', tool: 'obj_stall', x: 14, y: 11 });
  steps.push({
    atSec: 7.72,
    kind: 'tile',
    tool: 'obj_hay_bin',
    x: 14,
    y: 13,
    callout: '✓ 3 Stalls + Hay Storage Ready!',
    calloutColor: '#ffd966',
  });

  // --- PART B: FENCE A 4x3 PASTURE (8.6s -> 11.4s) ---
  t = 8.65;
  const pastureEdges: Array<{ tool: BuildTool; orientation: 'h' | 'v'; x: number; y: number }> = [
    { tool: 'fence_white', orientation: 'h', x: 16, y: 11 },
    { tool: 'fence_white', orientation: 'h', x: 17, y: 11 },
    { tool: 'fence_white', orientation: 'h', x: 18, y: 11 },
    { tool: 'fence_white', orientation: 'h', x: 19, y: 11 },
    { tool: 'fence_white', orientation: 'v', x: 20, y: 11 },
    { tool: 'fence_white', orientation: 'v', x: 20, y: 12 },
    { tool: 'fence_white', orientation: 'v', x: 20, y: 13 },
    { tool: 'fence_white', orientation: 'h', x: 19, y: 14 },
    { tool: 'fence_white', orientation: 'h', x: 18, y: 14 },
    { tool: 'pasture_gate', orientation: 'h', x: 17, y: 14 },
    { tool: 'fence_white', orientation: 'h', x: 16, y: 14 },
    { tool: 'fence_white', orientation: 'v', x: 16, y: 13 },
    { tool: 'fence_white', orientation: 'v', x: 16, y: 12 },
    { tool: 'fence_white', orientation: 'v', x: 16, y: 11 },
  ];
  pastureEdges.forEach((e, idx) => {
    steps.push({
      atSec: t,
      kind: 'edge',
      tool: e.tool,
      orientation: e.orientation,
      x: e.x,
      y: e.y,
      callout: idx === pastureEdges.length - 1 ? '🌾 Pasture Enclosed (12 Tiles)!' : undefined,
      calloutColor: '#52e078',
    });
    t += 0.11;
  });
  steps.push({ atSec: 10.45, kind: 'tile', tool: 'obj_auto_waterer', x: 16, y: 11 });
  steps.push({ atSec: 10.75, kind: 'tile', tool: 'obj_hay_feeder', x: 19, y: 11 });
  steps.push({
    atSec: 11.05,
    kind: 'tile',
    tool: 'obj_treat_stand',
    x: 18,
    y: 14,
    callout: '🥕 Auto-Waterer & Treat Stand!',
    calloutColor: '#ffad42',
  });

  // --- PART C: BUILD A CROSS-COUNTRY COURSE (12.1s -> 15.3s) ---
  steps.push({ atSec: 12.15, kind: 'tile', tool: 'obj_xc_start', x: 9, y: 13 });
  steps.push({ atSec: 12.6, kind: 'tile', tool: 'obj_xc_log', x: 8, y: 10 });
  steps.push({ atSec: 13.05, kind: 'tile', tool: 'obj_xc_brush', x: 6, y: 9 });
  steps.push({ atSec: 13.5, kind: 'tile', tool: 'obj_xc_water_splash', x: 5, y: 12 });
  steps.push({
    atSec: 13.95,
    kind: 'tile',
    tool: 'obj_xc_bank',
    x: 7,
    y: 15,
    callout: '🏇 4-Obstacle XC Course Built!',
    calloutColor: '#52e078',
  });
  steps.push({
    atSec: 14.35,
    kind: 'activate_xc',
    tool: 'inspect',
    x: 9,
    y: 13,
    callout: '🏇 Live Test Ride Started!',
    calloutColor: '#7fd1ff',
  });

  return steps;
}

interface ShotKeyframe {
  startSec: number;
  endSec: number;
  worldMode: 'showcase' | 'build';
  fromTile: [number, number];
  toTile: [number, number];
  fromZoom: number;
  toZoom: number;
  rotation: Rotation;
  showGrid?: boolean;
  cutaway?: boolean;
  maintOverlay?: boolean;
  rain?: boolean;
  title?: string;
  subtitle?: string;
  pills?: string[];
  card?: 'opening' | 'breeding' | 'derby' | 'outro';
}

const SHOTS: ShotKeyframe[] = [
  {
    startSec: 0.0,
    endSec: 3.8,
    worldMode: 'showcase',
    fromTile: [16.5, 16.5],
    toTile: [18.5, 14.5],
    fromZoom: 0.66,
    toZoom: 0.82,
    rotation: 0,
    card: 'opening',
  },
  // --- NEW LIVE CONSTRUCTION GAMEPLAY SEQUENCE (3.8s -> 15.8s) ---
  {
    startSec: 3.8,
    endSec: 8.4,
    worldMode: 'build',
    fromTile: [13.5, 12.6],
    toTile: [13.6, 12.5],
    fromZoom: 1.44,
    toZoom: 1.54,
    rotation: 0,
    showGrid: true,
    title: 'LIVE GAMEPLAY · BUILD CUSTOM BARNS',
    subtitle: 'Snap walls, windows & sliding barn doors — line aisles with 4-walled Dutch stalls & hay storage!',
    pills: ['Sliding Barn Doors', 'Aisleway Stalls (T)', 'Auto Shingled Roofs'],
  },
  {
    startSec: 8.4,
    endSec: 11.8,
    worldMode: 'build',
    fromTile: [15.5, 12.6],
    toTile: [17.8, 12.5],
    fromZoom: 1.48,
    toZoom: 1.44,
    rotation: 0,
    showGrid: true,
    title: 'LIVE GAMEPLAY · FENCE CUSTOM PASTURES',
    subtitle: 'Draw any fence shape, add auto-waterers & treat stands, and scale shelters & hay feeders with herd size',
    pills: ['Dynamic Fence Detection', 'Herd-Scaled Shelters & Feeders', 'Carrot Treat Stands'],
  },
  {
    startSec: 11.8,
    endSec: 15.8,
    worldMode: 'build',
    fromTile: [10.0, 12.8],
    toTile: [7.2, 12.2],
    fromZoom: 1.24,
    toZoom: 1.18,
    rotation: 0,
    showGrid: true,
    title: 'LIVE GAMEPLAY · DESIGN CROSS-COUNTRY COURSES',
    subtitle: 'Place Start Boxes, Logs, Brush, Water Splashes & Banks — then launch a live test ride!',
    pills: ['Auto Numbered Route', 'Hillside Obstacles', 'Live Test Riders'],
  },
  // --- GRAND ESTATE SHOWCASE (15.8s -> 44.5s) ---
  {
    startSec: 15.8,
    endSec: 19.8,
    worldMode: 'showcase',
    fromTile: [12.5, 12.8],
    toTile: [18.8, 12.5],
    fromZoom: 1.42,
    toZoom: 1.38,
    rotation: 0,
    cutaway: true,
    title: 'EXPAND INTO A THRIVING ESTATE',
    subtitle: 'Animated sliding doors & swinging gates, dynamic Grass/Alfalfa hay stock & daily turnout',
    pills: ['Roof Cutaway View', 'Sliding Doors & Gates', 'Live Hay Stock Visuals'],
  },
  {
    startSec: 19.8,
    endSec: 25.0,
    worldMode: 'showcase',
    fromTile: [19.5, 12.2],
    toTile: [18.2, 12.6],
    fromZoom: 1.52,
    toZoom: 1.62,
    rotation: 0,
    title: '13 BREEDS, COAT GENETICS & FOALS',
    subtitle: 'Hand-feed treats to build Bond & breed foals with Mendelian coat inheritance',
    pills: ['13 Distinct Breeds', 'Appaloosa · Dun · Pinto', 'Full Pedigrees'],
    card: 'breeding',
  },
  {
    startSec: 25.0,
    endSec: 29.4,
    worldMode: 'showcase',
    fromTile: [12.0, 11.2],
    toTile: [13.5, 9.0],
    fromZoom: 1.24,
    toZoom: 1.32,
    rotation: 0,
    maintOverlay: true,
    title: 'NUTRITION & GROUNDSKEEPING',
    subtitle: 'Seasonal hay & grain markets, 5 supplements, fence repair & tractor grounds crew',
    pills: ['Maintenance Heatmap', '3× Tractor Shed', 'Staff Work Zones'],
  },
  {
    startSec: 29.4,
    endSec: 32.4,
    worldMode: 'showcase',
    fromTile: [19.5, 18.2],
    toTile: [13.5, 18.5],
    fromZoom: 1.28,
    toZoom: 1.18,
    rotation: 0,
    title: 'SHOW JUMPING, DRESSAGE & TRAILS',
    subtitle: 'Rotate jumps & obstacles 90° with aligned jump arcs, swinging arena gates & scenic bridle trails',
    pills: ['Rotatable Jumps (T)', 'Wood Bridges', 'Live Course Ratings'],
  },
  {
    startSec: 32.4,
    endSec: 34.8,
    worldMode: 'showcase',
    fromTile: [17.0, 18.0],
    toTile: [11.0, 14.5],
    fromZoom: 0.96,
    toZoom: 1.1,
    rotation: 1,
    title: '360° ROTATABLE ISOMETRIC VIEW',
    subtitle: 'Rotate your estate & directional objects in 4 directions across dry-stack stone walls & cliffs',
    pills: ['4-Way Camera (Q/E)', 'Rotatable Objects (T)', '3D Stone Walls & Cliffs'],
  },
  {
    startSec: 34.8,
    endSec: 40.0,
    worldMode: 'showcase',
    fromTile: [28.0, 13.5],
    toTile: [27.0, 13.0],
    fromZoom: 1.18,
    toZoom: 1.32,
    rotation: 0,
    rain: true,
    title: 'CUSTOM RACE TRACKS & DERBY DAYS',
    subtitle: 'Snap directional turf or dirt ovals, host grand championships & win ribbons',
    pills: ['Grandstand Revenue', 'Boarders & Guests', 'Dynamic Weather'],
    card: 'derby',
  },
  {
    startSec: 40.0,
    endSec: 44.5,
    worldMode: 'showcase',
    fromTile: [21.0, 15.0],
    toTile: [18.5, 15.5],
    fromZoom: 0.78,
    toZoom: 0.62,
    rotation: 0,
    card: 'outro',
  },
];

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawBevelPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  headerTitle?: string,
  headerColor = '#2d5c3b'
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  drawRoundedRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = '#efe6cf';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, x, y, w, h, 8);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#3b2e1e';
  ctx.stroke();

  if (headerTitle) {
    ctx.save();
    drawRoundedRect(ctx, x + 2, y + 2, w - 4, 34, 6);
    ctx.fillStyle = headerColor;
    ctx.fill();
    ctx.fillStyle = '#fff9eb';
    ctx.font = '700 15px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(headerTitle, x + 14, y + 20);
    ctx.restore();
  }
}

function drawBuildToolHudPill(
  ctx: CanvasRenderingContext2D,
  tool: BuildTool,
  cash: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const def = TOOL_DEFS[tool];
  ctx.save();
  ctx.globalAlpha = alpha;

  const x = TRAILER_WIDTH - 332;
  const y = 36;
  const w = 310;
  const h = 42;
  drawRoundedRect(ctx, x, y, w, h, 7);
  ctx.fillStyle = 'rgba(240, 232, 209, 0.96)';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#3b2e1e';
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#244d30';
  ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`🔨 ${def?.label ?? 'Building'}`, x + 12, y + 21);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#805212';
  ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`$${cash.toLocaleString()}`, x + w - 12, y + 21);

  ctx.restore();
}

function drawTitleOverlay(
  ctx: CanvasRenderingContext2D,
  alpha: number,
  isOutro: boolean
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const grad = ctx.createRadialGradient(
    TRAILER_WIDTH / 2,
    TRAILER_HEIGHT / 2,
    60,
    TRAILER_WIDTH / 2,
    TRAILER_HEIGHT / 2,
    680
  );
  grad.addColorStop(0, 'rgba(18, 36, 22, 0.72)');
  grad.addColorStop(1, 'rgba(10, 20, 13, 0.88)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, TRAILER_WIDTH, TRAILER_HEIGHT);

  const cw = 720;
  const ch = isOutro ? 270 : 230;
  const cx = (TRAILER_WIDTH - cw) / 2;
  const cy = (TRAILER_HEIGHT - ch) / 2;

  drawRoundedRect(ctx, cx, cy, cw, ch, 14);
  ctx.fillStyle = 'rgba(244, 236, 214, 0.96)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#3d2c1a';
  ctx.stroke();

  drawRoundedRect(ctx, cx + 10, cy + 10, cw - 20, ch - 20, 9);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#b99b63';
  ctx.stroke();

  const pillW = 240;
  drawRoundedRect(ctx, TRAILER_WIDTH / 2 - pillW / 2, cy - 18, pillW, 34, 17);
  ctx.fillStyle = '#2d633b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#f2d06b';
  ctx.stroke();
  ctx.fillStyle = '#fff9e6';
  ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    isOutro ? '🏆 PLAY EQUINE TYCOON v1.0' : '🐴 OFFICIAL GAMEPLAY TRAILER',
    TRAILER_WIDTH / 2,
    cy - 1
  );

  ctx.fillStyle = '#233f29';
  ctx.font = '900 62px Georgia, "Times New Roman", serif';
  ctx.fillText('EQUINE TYCOON', TRAILER_WIDTH / 2, cy + 88);

  ctx.fillStyle = '#5c462d';
  ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(
    isOutro
      ? 'Build · Breed · Train · Compete in Your Dream Equestrian Estate'
      : 'Build Your Dream Isometric Equestrian Estate',
    TRAILER_WIDTH / 2,
    cy + 142
  );

  const pills = isOutro
    ? ['10 Playable Biomes', '4 Scenarios & Sandbox', 'Coat Genetics & Foals', 'Custom Race Tracks']
    : ['Barns & Pastures', 'Cross-Country & Arenas', 'Horses & Staff', 'Derby Race Days'];

  ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
  const totalW = pills.length * 154 + (pills.length - 1) * 10;
  let px = TRAILER_WIDTH / 2 - totalW / 2;
  const py = cy + (isOutro ? 186 : 172);
  for (const label of pills) {
    drawRoundedRect(ctx, px, py, 154, 30, 6);
    ctx.fillStyle = '#2b5937';
    ctx.fill();
    ctx.fillStyle = '#fff9e8';
    ctx.fillText(label, px + 77, py + 16);
    px += 164;
  }

  if (isOutro) {
    ctx.fillStyle = '#7a3328';
    ctx.font = '700 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(
      'Start Building Across 10 Biomes — Tuscany · Scottish Highlands · Cherry Blossom · Iceland & More!',
      TRAILER_WIDTH / 2,
      cy + 238
    );
  }

  ctx.restore();
}

function drawLowerThird(
  ctx: CanvasRenderingContext2D,
  shot: ShotKeyframe,
  alpha: number
): void {
  if (!shot.title || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const x = 36;
  const y = TRAILER_HEIGHT - 146;
  const w = 690;
  const h = 104;

  drawRoundedRect(ctx, x, y, w, h, 10);
  const bg = ctx.createLinearGradient(x, y, x + w, y);
  bg.addColorStop(0, 'rgba(26, 56, 34, 0.94)');
  bg.addColorStop(1, 'rgba(42, 78, 50, 0.88)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#e6c873';
  ctx.stroke();

  ctx.fillStyle = '#f0c95c';
  ctx.fillRect(x + 12, y + 14, 5, h - 28);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff9e6';
  ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(shot.title, x + 28, y + 14);

  if (shot.subtitle) {
    ctx.fillStyle = '#dcecd8';
    ctx.font = '500 14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(shot.subtitle, x + 28, y + 44);
  }

  if (shot.pills && shot.pills.length > 0) {
    let px = x + 28;
    const py = y + 70;
    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    for (const p of shot.pills) {
      const tw = ctx.measureText(p).width + 20;
      drawRoundedRect(ctx, px, py, tw, 22, 4);
      ctx.fillStyle = 'rgba(245, 236, 212, 0.95)';
      ctx.fill();
      ctx.fillStyle = '#253d28';
      ctx.fillText(p, px + 10, py + 4);
      px += tw + 8;
    }
  }

  ctx.restore();
}

function drawBreedingShowcaseCard(
  ctx: CanvasRenderingContext2D,
  bundle: ShowcaseBundle,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const x = TRAILER_WIDTH - 365;
  const y = 52;
  const w = 330;
  const h = 235;
  drawBevelPanel(ctx, x, y, w, h, '🧬 Breeding Barn — Mendelian Genetics', '#7b3025');

  const foal = bundle.foal;
  const damName = foal?.damName ?? bundle.featuredHorse?.name ?? 'Clover Belle';
  const sireName = foal?.sireName ?? 'Royal Sovereign';

  ctx.fillStyle = '#2b2218';
  ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${damName} × ${sireName}`, x + 16, y + 58);

  ctx.fillStyle = '#5e4c38';
  ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('Projected Coat Outcomes (E/e · A/a · Cr/cr · To/to)', x + 16, y + 78);

  const coats: [string, number, string][] = [
    ['Bay Pinto', 38, '#7a4526'],
    ['Buckskin Pinto', 25, '#c49852'],
    ['Palomino', 20, '#deb459'],
    ['Chestnut', 17, '#a84f2b'],
  ];

  let ry = y + 96;
  for (const [label, pct, swatch] of coats) {
    ctx.fillStyle = swatch;
    ctx.fillRect(x + 16, ry, 14, 14);
    ctx.strokeStyle = '#3b2d1f';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 16, ry, 14, 14);

    ctx.fillStyle = '#2c2217';
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(label, x + 38, ry + 11);

    ctx.fillStyle = '#d4c6a5';
    ctx.fillRect(x + 150, ry + 3, 120, 8);
    ctx.fillStyle = '#347344';
    ctx.fillRect(x + 150, ry + 3, (120 * pct) / 100, 8);

    ctx.fillStyle = '#2a5634';
    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${pct}%`, x + 312, ry + 11);
    ctx.textAlign = 'left';
    ry += 24;
  }

  drawRoundedRect(ctx, x + 16, y + 196, w - 32, 26, 5);
  ctx.fillStyle = '#d9ecd8';
  ctx.fill();
  ctx.strokeStyle = '#478252';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#1e522b';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('🌾 Alfalfa Gestation Bonus: +4 Foal Potential!', x + 28, y + 213);

  ctx.restore();
}

function drawDerbyPodiumCard(
  ctx: CanvasRenderingContext2D,
  bundle: ShowcaseBundle,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const x = TRAILER_WIDTH - 385;
  const y = 52;
  const w = 350;
  const h = 232;
  drawBevelPanel(ctx, x, y, w, h, '🏆 Derby Race Day — Live Podium', '#8f3024');

  const record = bundle.derbyRecord;
  const entries = record?.entries.slice(0, 4) ?? [
    { horseName: 'Clover Belle', owner: 'Meadowbrook', score: 91.4, place: 1, prize: 750 },
    { horseName: 'Velvet Crown', owner: 'Silverbrook Stud', score: 84.2, place: 2, prize: 380 },
    { horseName: 'Celtic Star', owner: 'Cloverfield Club', score: 79.8, place: 3, prize: 190 },
    { horseName: 'Thunder Bolt', owner: 'Briarwood Downs', score: 74.1, place: 4, prize: 0 },
  ];

  const medals = ['🥇', '🥈', '🥉', '#4'];
  let ry = y + 48;
  entries.forEach((e, idx) => {
    const isOurs = Boolean(e.horseId) || idx === 0;
    drawRoundedRect(ctx, x + 12, ry, w - 24, 34, 5);
    ctx.fillStyle = isOurs ? '#d9f0db' : '#f8f2e2';
    ctx.fill();
    ctx.strokeStyle = isOurs ? '#3c804c' : '#cbbd9f';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#241b12';
    ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${medals[idx]} ${e.horseName}`, x + 22, ry + 15);
    ctx.fillStyle = '#68553f';
    ctx.font = '500 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(e.owner, x + 42, ry + 29);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#1f5e31';
    ctx.font = '800 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(
      `Score ${e.score.toFixed(1)}${e.prize > 0 ? ` · +$${e.prize}` : ''}`,
      x + w - 22,
      ry + 21
    );
    ry += 40;
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#245832';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('🎟️ Grandstands + Ribbons Boost Resale Value (+10%)', x + 18, y + 218);

  ctx.restore();
}

export interface TrailerPlaybackCallbacks {
  onProgress?: (elapsedSec: number, totalSec: number, label: string) => void;
  onFinished?: () => void;
}

export function runTrailerPlayback(
  canvas: HTMLCanvasElement,
  audio: TrailerAudioRig | null,
  callbacks: TrailerPlaybackCallbacks = {}
): { stop: () => void } {
  canvas.width = TRAILER_WIDTH;
  canvas.height = TRAILER_HEIGHT;
  const ctx = canvas.getContext('2d')!;

  const bundle = createShowcaseEstate();
  const showcaseWorld: WorldState = bundle.world;
  const buildWorld: WorldState = createBlankBuildWorld();
  const buildScript = createLiveBuildScript();
  let nextBuildIdx = 0;

  const showcaseEffects: FloatingEffect[] = [];
  const buildEffects: FloatingEffect[] = [];

  let rafId = 0;
  let stopped = false;
  let lastFrameMs = performance.now();
  let simAccumMs = 0;
  let elapsedSec = 0;
  let treatBurst1Fired = false;
  let treatBurst2Fired = false;
  let derbyFanfareFired = false;
  let prevShotIdx = -1;
  let lastBuildTool: BuildTool = 'barn_floor';
  let activeHoverTile: TileCoord | null = null;
  let activeHoverEdge: EdgeCoord | null = null;

  // Offscreen PixiJS WebGL2 renderer so trailer.html renders with the exact GPU Watercolor Terrain & Water!
  let trailerPixi: PixiWorldRenderer | null = null;
  if (resolveRendererPreference() === 'webgl2' && typeof document !== 'undefined') {
    const pixi = new PixiWorldRenderer();
    trailerPixi = pixi;
    void pixi.init(null, false, { width: TRAILER_WIDTH, height: TRAILER_HEIGHT }).then((ok) => {
      if (!ok || stopped) {
        pixi.destroy();
        if (trailerPixi === pixi) trailerPixi = null;
      }
    });
  }

  audio?.startSoundtrack(TRAILER_DURATION_SEC);

  const frame = (nowMs: number) => {
    if (stopped) return;
    const dtMs = Math.min(60, Math.max(8, nowMs - lastFrameMs));
    lastFrameMs = nowMs;
    elapsedSec += dtMs / 1000;

    // Locate current shot
    let shotIdx = SHOTS.findIndex((s) => elapsedSec >= s.startSec && elapsedSec < s.endSec);
    if (shotIdx === -1) shotIdx = SHOTS.length - 1;
    const shot = SHOTS[shotIdx];
    const shotDur = Math.max(0.1, shot.endSec - shot.startSec);
    const localT = Math.max(0, Math.min(1, (elapsedSec - shot.startSec) / shotDur));
    const eased = easeInOutCubic(localT);

    if (shotIdx !== prevShotIdx) {
      if (prevShotIdx !== -1) audio?.playWhoosh();
      prevShotIdx = shotIdx;
    }

    // Execute scheduled live construction actions on buildWorld
    while (nextBuildIdx < buildScript.length && elapsedSec >= buildScript[nextBuildIdx].atSec) {
      const step = buildScript[nextBuildIdx];
      nextBuildIdx++;
      lastBuildTool = step.tool;

      if (step.kind === 'tile') {
        const res = applyTileTool(buildWorld, step.tool, step.x, step.y);
        activeHoverTile = { x: step.x, y: step.y };
        activeHoverEdge = null;
        audio?.playBuildTick(0.95 + (nextBuildIdx % 6) * 0.06);
        if (step.callout) {
          audio?.playTreatChime();
          buildEffects.push({
            id: buildWorld.nextId++,
            x: step.x + 0.5,
            y: step.y + 0.5,
            text: step.callout,
            color: step.calloutColor ?? '#52e078',
            createdAtMs: nowMs,
          });
        } else if (res.ok && res.cost > 0) {
          buildEffects.push({
            id: buildWorld.nextId++,
            x: step.x + 0.5,
            y: step.y + 0.5,
            text: `-$${res.cost}`,
            color: '#ffe27a',
            createdAtMs: nowMs,
          });
        }
      } else if (step.kind === 'edge' && step.orientation) {
        const ec: EdgeCoord = { orientation: step.orientation, x: step.x, y: step.y };
        const res = applyEdgeTool(buildWorld, step.tool, ec);
        activeHoverTile = null;
        activeHoverEdge = ec;
        audio?.playBuildTick(1.0 + (nextBuildIdx % 5) * 0.05);
        if (step.callout) {
          audio?.playTreatChime();
          buildEffects.push({
            id: buildWorld.nextId++,
            x: step.x + 0.2,
            y: step.y + 0.2,
            text: step.callout,
            color: step.calloutColor ?? '#52e078',
            createdAtMs: nowMs,
          });
        } else if (res.ok && res.cost > 0 && nextBuildIdx % 3 === 0) {
          buildEffects.push({
            id: buildWorld.nextId++,
            x: step.x + 0.2,
            y: step.y + 0.2,
            text: `-$${res.cost}`,
            color: '#ffe27a',
            createdAtMs: nowMs,
          });
        }
      } else if (step.kind === 'activate_xc') {
        activeHoverTile = null;
        activeHoverEdge = null;
        for (const xc of buildWorld.xcCourses) {
          xc.testRideActive = true;
        }
        audio?.playFanfare();
        if (step.callout) {
          buildEffects.push({
            id: buildWorld.nextId++,
            x: step.x + 0.5,
            y: step.y + 0.5,
            text: step.callout,
            color: step.calloutColor ?? '#7fd1ff',
            createdAtMs: nowMs,
          });
        }
      }
    }

    // Preview upcoming build piece right before it snaps down (looks like an active mouse cursor!)
    if (shot.worldMode === 'build' && nextBuildIdx < buildScript.length) {
      const upcoming = buildScript[nextBuildIdx];
      if (upcoming.atSec - elapsedSec <= 0.28) {
        lastBuildTool = upcoming.tool;
        if (upcoming.kind === 'tile') {
          activeHoverTile = { x: upcoming.x, y: upcoming.y };
          activeHoverEdge = null;
        } else if (upcoming.kind === 'edge' && upcoming.orientation) {
          activeHoverTile = null;
          activeHoverEdge = {
            orientation: upcoming.orientation,
            x: upcoming.x,
            y: upcoming.y,
          };
        }
      }
    }

    // Step active world simulation cleanly at ~12 Hz
    simAccumMs += dtMs;
    while (simAccumMs >= 80) {
      simAccumMs -= 80;
      if (shot.worldMode === 'build') {
        stepSimulation(buildWorld);
        if (buildWorld.clock.tickInDay > 130) buildWorld.clock.tickInDay = 65;
      } else {
        stepSimulation(showcaseWorld);
        if (showcaseWorld.clock.tickInDay > 130) showcaseWorld.clock.tickInDay = 60;
      }
    }

    // Showcase scripted highlights (treats & Derby fanfare)
    if (elapsedSec >= 20.6 && !treatBurst1Fired) {
      treatBurst1Fired = true;
      audio?.playTreatChime();
      const target = bundle.featuredHorse ?? showcaseWorld.horses[0];
      if (target) {
        showcaseEffects.push({
          id: showcaseWorld.nextId++,
          x: target.x,
          y: target.y,
          text: '🥕 ❤️ +5 Bond!',
          color: '#ff8a2b',
          createdAtMs: nowMs,
        });
      }
    }
    if (elapsedSec >= 22.6 && !treatBurst2Fired) {
      treatBurst2Fired = true;
      audio?.playTreatChime();
      const target = bundle.foal ?? showcaseWorld.horses[1] ?? showcaseWorld.horses[0];
      if (target) {
        showcaseEffects.push({
          id: showcaseWorld.nextId++,
          x: target.x,
          y: target.y,
          text: '🍎 ❤️ Sweet Apple!',
          color: '#e84848',
          createdAtMs: nowMs,
        });
      }
    }
    if (elapsedSec >= 36.8 && !derbyFanfareFired) {
      derbyFanfareFired = true;
      audio?.playFanfare();
    }

    // Dynamic weather on showcase world
    showcaseWorld.weather = shot.rain && elapsedSec < 36.7 ? 'rainy' : 'sunny';

    const activeWorld = shot.worldMode === 'build' ? buildWorld : showcaseWorld;
    const activeEffects = shot.worldMode === 'build' ? buildEffects : showcaseEffects;

    for (let i = activeEffects.length - 1; i >= 0; i--) {
      if (nowMs - activeEffects[i].createdAtMs > 1700) {
        activeEffects.splice(i, 1);
      }
    }

    // Interpolate camera target in world tile coords
    const tx = shot.fromTile[0] + (shot.toTile[0] - shot.fromTile[0]) * eased;
    const ty = shot.fromTile[1] + (shot.toTile[1] - shot.fromTile[1]) * eased;
    const zoom = shot.fromZoom + (shot.toZoom - shot.fromZoom) * eased;
    const iso = vertexToIso(tx, ty, 1, shot.rotation, activeWorld.size);

    const cam: CameraState = {
      x: iso.sx,
      y: iso.sy,
      zoom,
      rotation: shot.rotation,
    };

    // During Barn Build clip, turn Roof Cutaway ON at 6.95s so viewers watch stalls & hay bin drop inside!
    const cutawayActive =
      shot.worldMode === 'build'
        ? elapsedSec >= 6.95 && elapsedSec < 8.4
        : Boolean(shot.cutaway);
    const showMaint = Boolean(shot.maintOverlay && elapsedSec >= 26.1 && elapsedSec <= 28.6);

    const trailerRenderOpts: RenderOptions = {
      showGrid: Boolean(shot.showGrid),
      cutawayRoofs: cutawayActive,
      showFacilityOverlay: true,
      showMaintenanceOverlay: showMaint,
      activeTool: shot.worldMode === 'build' ? lastBuildTool : 'inspect',
      zonePaintStaffId: null,
      hoverTile: shot.worldMode === 'build' ? activeHoverTile : null,
      hoverEdge: shot.worldMode === 'build' ? activeHoverEdge : null,
      hoverCheck: shot.worldMode === 'build' ? { ok: true, cost: 0 } : null,
      selection: null,
      floatingEffects: activeEffects,
      timeSec: elapsedSec,
    };

    const trailerPixiCanvas = trailerPixi?.getCanvas();
    if (trailerPixi && trailerPixi.isReady() && trailerPixiCanvas) {
      trailerPixi.render(TRAILER_WIDTH, TRAILER_HEIGHT, 1, false, activeWorld, cam, trailerRenderOpts);
      ctx.drawImage(trailerPixiCanvas, 0, 0, TRAILER_WIDTH, TRAILER_HEIGHT);
    } else {
      renderWorld(ctx, TRAILER_WIDTH, TRAILER_HEIGHT, activeWorld, cam, trailerRenderOpts);
    }

    // Subtle cinematic letterbox trim
    ctx.fillStyle = 'rgba(18, 34, 22, 0.88)';
    ctx.fillRect(0, 0, TRAILER_WIDTH, 24);
    ctx.fillRect(0, TRAILER_HEIGHT - 24, TRAILER_WIDTH, 24);

    // Top-left watermark during gameplay shots
    if (!shot.card || shot.card === 'breeding' || shot.card === 'derby') {
      ctx.save();
      ctx.fillStyle = 'rgba(239, 230, 207, 0.92)';
      drawRoundedRect(ctx, 20, 34, 178, 30, 6);
      ctx.fill();
      ctx.strokeStyle = '#3b2e1e';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#254a30';
      ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('🐴 EQUINE TYCOON', 32, 49);
      ctx.restore();
    }

    const fadeIn = Math.min(1, (elapsedSec - shot.startSec) / 0.42);
    const fadeOut = Math.min(1, (shot.endSec - elapsedSec) / 0.42);
    const uiAlpha = Math.max(0, Math.min(fadeIn, fadeOut));

    if (shot.worldMode === 'build') {
      drawBuildToolHudPill(ctx, lastBuildTool, buildWorld.cash, uiAlpha);
    }

    drawLowerThird(ctx, shot, uiAlpha);

    if (shot.card === 'opening') {
      const openAlpha =
        elapsedSec < 2.9 ? Math.min(1, elapsedSec / 0.6) : Math.max(0, (3.8 - elapsedSec) / 0.9);
      drawTitleOverlay(ctx, openAlpha, false);
    } else if (shot.card === 'breeding') {
      const cardAlpha = Math.min(1, Math.max(0, (elapsedSec - 20.4) / 0.5)) * fadeOut;
      drawBreedingShowcaseCard(ctx, bundle, cardAlpha);
    } else if (shot.card === 'derby') {
      const cardAlpha = Math.min(1, Math.max(0, (elapsedSec - 36.6) / 0.5)) * fadeOut;
      drawDerbyPodiumCard(ctx, bundle, cardAlpha);
    } else if (shot.card === 'outro') {
      const outroAlpha = Math.min(1, Math.max(0, (elapsedSec - 40.5) / 0.8));
      drawTitleOverlay(ctx, outroAlpha, true);
    }

    // Crisp brief dip-to-dark crossfade between Build Site (15.8s) and Completed Grand Estate
    const dipDist = Math.abs(elapsedSec - 15.8);
    if (dipDist < 0.32) {
      const dipAlpha = 1 - dipDist / 0.32;
      ctx.fillStyle = `rgba(12, 22, 15, ${dipAlpha * 0.85})`;
      ctx.fillRect(0, 0, TRAILER_WIDTH, TRAILER_HEIGHT);
    }

    // Smooth opening fade-in and ending fade-out
    if (elapsedSec < 0.5) {
      ctx.fillStyle = `rgba(12, 22, 15, ${1 - elapsedSec / 0.5})`;
      ctx.fillRect(0, 0, TRAILER_WIDTH, TRAILER_HEIGHT);
    } else if (elapsedSec > TRAILER_DURATION_SEC - 1.0) {
      const fade = Math.min(1, (elapsedSec - (TRAILER_DURATION_SEC - 1.0)) / 1.0);
      ctx.fillStyle = `rgba(12, 22, 15, ${fade})`;
      ctx.fillRect(0, 0, TRAILER_WIDTH, TRAILER_HEIGHT);
    }

    callbacks.onProgress?.(
      Math.min(elapsedSec, TRAILER_DURATION_SEC),
      TRAILER_DURATION_SEC,
      shot.title ?? (shot.card === 'opening' ? 'Opening Title' : 'Finale')
    );

    if (elapsedSec >= TRAILER_DURATION_SEC) {
      stopped = true;
      callbacks.onFinished?.();
      return;
    }

    rafId = requestAnimationFrame(frame);
  };

  rafId = requestAnimationFrame(frame);

  return {
    stop: () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      trailerPixi?.destroy();
      trailerPixi = null;
    },
  };
}

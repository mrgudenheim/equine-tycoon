import { STAFF_ROLE_DEFS } from '../sim/config';
import type {
  Guest,
  Horse,
  HorseBreed,
  Rotation,
  StaffMember,
  TestRider,
  WorldState,
} from '../sim/types';
import { vertexToIso, type ScreenPoint } from './isoMath';
import {
  STYLE_A_INK_INNER,
  STYLE_A_INK_OUTER,
  drawStyleAEllipseShadow,
  styleACelRamp,
} from './styleA';
import { computeHorseTurnPivot } from './animSystem';
import { STORYBOOK_INK_PRIMARY } from './storybookPalette';
import {
  getGeneticsIllustratedHorseSprite,
  getGeneticsIllustratedTestRiderHorseSprite,
  getIllustratedMountedRiderSprite,
  getIllustratedPersonSprite,
  getIllustratedPersonWalkFrame,
  getIllustratedSeatedDriverSprite,
  hasIllustratedFrame,
} from './webgl/illustratedAtlas';

/* ---------------- Style A: Sculpted Cozy Vector Helpers ---------------- */

interface BreedVisualProfile {
  bodyLen: number;
  barrelDepth: number;
  legLen: number;
  neckArch: number;
  tailHigh: number;
  maneFull: number;
  feathering: boolean;
  dishFace: boolean;
  /** Optional overall visual scale modifier (e.g. 1.09 for Clydesdale drafts, 0.93 for compact ponies) */
  scaleMult?: number;
  /** Signature upright cream-and-black two-tone crescent mane (Norwegian Fjord) */
  uprightTwoToneMane?: boolean;
}

const BREED_VISUAL_PROFILES: Record<HorseBreed, BreedVisualProfile> = {
  thoroughbred: {
    bodyLen: 1.07,
    barrelDepth: 0.94,
    legLen: 1.09,
    neckArch: 0.97,
    tailHigh: 0.28,
    maneFull: 0.85,
    feathering: false,
    dishFace: false,
  },
  warmblood: {
    bodyLen: 1.04,
    barrelDepth: 1.02,
    legLen: 1.04,
    neckArch: 1.06,
    tailHigh: 0.22,
    maneFull: 1.0,
    feathering: false,
    dishFace: false,
  },
  quarter_horse: {
    bodyLen: 0.98,
    barrelDepth: 1.11,
    legLen: 0.97,
    neckArch: 0.92,
    tailHigh: 0.16,
    maneFull: 0.95,
    feathering: false,
    dishFace: false,
  },
  arabian: {
    bodyLen: 0.96,
    barrelDepth: 0.93,
    legLen: 1.05,
    neckArch: 1.22,
    tailHigh: 0.95,
    maneFull: 1.05,
    feathering: false,
    dishFace: true,
  },
  friesian: {
    bodyLen: 1.05,
    barrelDepth: 1.09,
    legLen: 1.02,
    neckArch: 1.24,
    tailHigh: 0.32,
    maneFull: 1.55,
    feathering: true,
    dishFace: false,
  },
  connemara: {
    bodyLen: 0.93,
    barrelDepth: 1.07,
    legLen: 0.91,
    neckArch: 0.96,
    tailHigh: 0.24,
    maneFull: 1.22,
    feathering: true,
    dishFace: false,
    scaleMult: 0.95,
  },
  clydesdale: {
    bodyLen: 1.11,
    barrelDepth: 1.18,
    legLen: 1.07,
    neckArch: 1.14,
    tailHigh: 0.26,
    maneFull: 1.25,
    feathering: true,
    dishFace: false,
    scaleMult: 1.09,
  },
  appaloosa: {
    bodyLen: 0.99,
    barrelDepth: 1.05,
    legLen: 1.0,
    neckArch: 0.98,
    tailHigh: 0.24,
    maneFull: 0.88,
    feathering: false,
    dishFace: false,
  },
  andalusian: {
    bodyLen: 1.01,
    barrelDepth: 1.06,
    legLen: 1.01,
    neckArch: 1.28,
    tailHigh: 0.45,
    maneFull: 1.52,
    feathering: false,
    dishFace: false,
  },
  icelandic: {
    bodyLen: 0.91,
    barrelDepth: 1.11,
    legLen: 0.88,
    neckArch: 1.02,
    tailHigh: 0.3,
    maneFull: 1.48,
    feathering: true,
    dishFace: false,
    scaleMult: 0.93,
  },
  irish_sport: {
    bodyLen: 1.05,
    barrelDepth: 1.0,
    legLen: 1.07,
    neckArch: 1.04,
    tailHigh: 0.25,
    maneFull: 0.95,
    feathering: false,
    dishFace: false,
    scaleMult: 1.02,
  },
  fjord: {
    bodyLen: 0.92,
    barrelDepth: 1.14,
    legLen: 0.89,
    neckArch: 1.08,
    tailHigh: 0.24,
    maneFull: 1.15,
    feathering: true,
    dishFace: false,
    scaleMult: 0.93,
    uprightTwoToneMane: true,
  },
  mustang: {
    bodyLen: 0.99,
    barrelDepth: 1.04,
    legLen: 0.99,
    neckArch: 1.03,
    tailHigh: 0.34,
    maneFull: 1.32,
    feathering: false,
    dishFace: false,
    scaleMult: 0.98,
  },
};

/**
 * Map a continuous animation phase (radians) to a smooth modulo frame index in [0..frameCount-1].
 */
function selectCycleFrameIdx(animPhase: number, frameCount: number, cadenceMult = 1): number {
  const twoPi = Math.PI * 2;
  const wrapped = (((animPhase * cadenceMult) % twoPi) + twoPi) % twoPi;
  return Math.floor((wrapped / twoPi) * frameCount) % frameCount;
}

/**
 * Select the illustrated atlas frame name for a horse or mounted test-rider horse across
 * 8-frame front/back walk, trot, 3-beat canter, and 4-beat gallop cycles (Phases 1–2)
 * plus idle, grazing, and jumping.
 */
export function selectHorseLocomotionFrame(
  gait: 'idle' | 'walk' | 'trot' | 'canter' | 'graze' | 'eat_hay' | 'sleep' | 'rest' | 'gallop',
  animPhase: number,
  facingAway: boolean,
  jumpArc = 0
): string {
  // Phase 3: Continuous 8-stage jumping arc mapping (front & back parity)
  if (jumpArc > 0.04 && jumpArc < 0.99) {
    const normArc = Math.max(0, Math.min(0.9999, (jumpArc - 0.04) / 0.94));
    const jumpIdx = Math.min(7, Math.floor(normArc * 8));
    return facingAway ? `horse_back_jump_${jumpIdx}` : `horse_jump_${jumpIdx}`;
  }
  const walkIdx = selectCycleFrameIdx(animPhase, 8, 1.45);
  const trotIdx = selectCycleFrameIdx(animPhase, 8, 1.35);
  const canterIdx = selectCycleFrameIdx(animPhase, 8, 1.35);
  const gallopIdx = selectCycleFrameIdx(animPhase, 8, 1.45);
  const grazeFrontIdx = selectCycleFrameIdx(animPhase, 6, 0.45);
  const grazeBackIdx = selectCycleFrameIdx(animPhase, 4, 0.45);
  const eatHayIdx = selectCycleFrameIdx(animPhase, 4, 0.55);
  const sleepIdx = selectCycleFrameIdx(animPhase, 4, 0.35);
  if (facingAway) {
    if (gait === 'gallop') return `horse_back_gallop_${gallopIdx}`;
    if (gait === 'canter') return `horse_back_canter_${canterIdx}`;
    if (gait === 'trot') return `horse_back_trot_${trotIdx}`;
    if (gait === 'walk') return `horse_back_walk_${walkIdx}`;
    if (gait === 'graze') return `horse_back_graze_${grazeBackIdx}`;
    if (gait === 'eat_hay') return `horse_back_eat_hay_${eatHayIdx}`;
    if (gait === 'sleep') return `horse_back_sleep_${sleepIdx}`;
    return 'horse_back_idle';
  }
  if (gait === 'graze') return `horse_graze_${grazeFrontIdx}`;
  if (gait === 'eat_hay') return `horse_eat_hay_${eatHayIdx}`;
  if (gait === 'sleep') return `horse_sleep_${sleepIdx}`;
  if (gait === 'gallop') return `horse_gallop_${gallopIdx}`;
  if (gait === 'canter') return `horse_canter_${canterIdx}`;
  if (gait === 'trot') return `horse_trot_${trotIdx}`;
  if (gait === 'walk') return `horse_walk_${walkIdx}`;
  return 'horse_idle';
}

/**
 * Per-frame saddle-hollow (seatU, seatV), mouth/bit (bitU, bitV), and optional saddle pitch
 * (tiltRad, + = clockwise lifting back of saddle, - = counter-clockwise dropping back of saddle)
 * calibrated across all 8-frame front & back cycles so saddles sit flush on the horse's spine.
 */
const HORSE_RIDER_FRAME_ANCHORS: Record<
  string,
  { seatU: number; seatV: number; bitU: number; bitV: number; tiltRad?: number }
> = {
  // Front-3/4 8-frame walk cycle (2:1 iso +26.57 deg)
  horse_walk_0: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.40, tiltRad: 0.04 },
  horse_walk_1: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.40, tiltRad: 0.04 },
  horse_walk_2: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.40, tiltRad: 0.04 },
  horse_walk_3: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.41, tiltRad: 0.04 },
  horse_walk_4: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.39, tiltRad: 0.04 },
  horse_walk_5: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.40, tiltRad: 0.04 },
  horse_walk_6: { seatU: 0.44, seatV: 0.18, bitU: 0.89, bitV: 0.41, tiltRad: 0.04 },
  horse_walk_7: { seatU: 0.44, seatV: 0.17, bitU: 0.89, bitV: 0.41, tiltRad: 0.04 },
  // Back-3/4 8-frame walk cycle (2:1 iso -26.57 deg)
  horse_back_walk_0: { seatU: 0.56, seatV: 0.27, bitU: 0.86, bitV: 0.21, tiltRad: 0.14 },
  horse_back_walk_1: { seatU: 0.56, seatV: 0.26, bitU: 0.86, bitV: 0.20, tiltRad: 0.14 },
  horse_back_walk_2: { seatU: 0.56, seatV: 0.26, bitU: 0.86, bitV: 0.20, tiltRad: 0.14 },
  horse_back_walk_3: { seatU: 0.56, seatV: 0.27, bitU: 0.86, bitV: 0.21, tiltRad: 0.14 },
  horse_back_walk_4: { seatU: 0.56, seatV: 0.26, bitU: 0.86, bitV: 0.20, tiltRad: 0.14 },
  horse_back_walk_5: { seatU: 0.56, seatV: 0.26, bitU: 0.86, bitV: 0.20, tiltRad: 0.14 },
  horse_back_walk_6: { seatU: 0.56, seatV: 0.27, bitU: 0.86, bitV: 0.21, tiltRad: 0.14 },
  horse_back_walk_7: { seatU: 0.56, seatV: 0.26, bitU: 0.86, bitV: 0.20, tiltRad: 0.14 },
  // Front-3/4 8-frame trot cycle (2:1 iso +26.57 deg)
  horse_trot_0: { seatU: 0.49, seatV: 0.18, bitU: 0.90, bitV: 0.34, tiltRad: 0.04 },
  horse_trot_1: { seatU: 0.49, seatV: 0.17, bitU: 0.90, bitV: 0.34, tiltRad: 0.04 },
  horse_trot_2: { seatU: 0.49, seatV: 0.17, bitU: 0.90, bitV: 0.33, tiltRad: 0.04 },
  horse_trot_3: { seatU: 0.50, seatV: 0.17, bitU: 0.91, bitV: 0.35, tiltRad: 0.04 },
  horse_trot_4: { seatU: 0.49, seatV: 0.18, bitU: 0.90, bitV: 0.34, tiltRad: 0.04 },
  horse_trot_5: { seatU: 0.49, seatV: 0.17, bitU: 0.90, bitV: 0.34, tiltRad: 0.04 },
  horse_trot_6: { seatU: 0.49, seatV: 0.17, bitU: 0.90, bitV: 0.33, tiltRad: 0.04 },
  horse_trot_7: { seatU: 0.50, seatV: 0.17, bitU: 0.91, bitV: 0.35, tiltRad: 0.04 },
  // Back-3/4 8-frame trot cycle (2:1 iso -26.57 deg)
  horse_back_trot_0: { seatU: 0.58, seatV: 0.30, bitU: 0.85, bitV: 0.23, tiltRad: 0.0 },
  horse_back_trot_1: { seatU: 0.58, seatV: 0.29, bitU: 0.85, bitV: 0.23, tiltRad: 0.0 },
  horse_back_trot_2: { seatU: 0.58, seatV: 0.29, bitU: 0.85, bitV: 0.22, tiltRad: 0.0 },
  horse_back_trot_3: { seatU: 0.59, seatV: 0.31, bitU: 0.85, bitV: 0.24, tiltRad: 0.0 },
  horse_back_trot_4: { seatU: 0.58, seatV: 0.30, bitU: 0.85, bitV: 0.23, tiltRad: 0.0 },
  horse_back_trot_5: { seatU: 0.58, seatV: 0.29, bitU: 0.85, bitV: 0.22, tiltRad: 0.0 },
  horse_back_trot_6: { seatU: 0.58, seatV: 0.29, bitU: 0.85, bitV: 0.23, tiltRad: 0.0 },
  horse_back_trot_7: { seatU: 0.59, seatV: 0.31, bitU: 0.85, bitV: 0.24, tiltRad: 0.0 },
  // Front-3/4 8-frame collected 3-beat canter cycle (2:1 iso +26.57 deg)
  horse_canter_0: { seatU: 0.50, seatV: 0.21, bitU: 0.89, bitV: 0.37, tiltRad: 0.0 },
  horse_canter_1: { seatU: 0.51, seatV: 0.20, bitU: 0.89, bitV: 0.39, tiltRad: 0.0 },
  horse_canter_2: { seatU: 0.51, seatV: 0.18, bitU: 0.89, bitV: 0.40, tiltRad: 0.0 },
  horse_canter_3: { seatU: 0.51, seatV: 0.18, bitU: 0.89, bitV: 0.42, tiltRad: 0.0 },
  horse_canter_4: { seatU: 0.50, seatV: 0.19, bitU: 0.89, bitV: 0.40, tiltRad: 0.0 },
  horse_canter_5: { seatU: 0.51, seatV: 0.20, bitU: 0.89, bitV: 0.39, tiltRad: 0.0 },
  horse_canter_6: { seatU: 0.51, seatV: 0.24, bitU: 0.89, bitV: 0.42, tiltRad: 0.0 },
  horse_canter_7: { seatU: 0.51, seatV: 0.19, bitU: 0.89, bitV: 0.41, tiltRad: 0.0 },
  // Back-3/4 8-frame collected 3-beat canter cycle (2:1 iso -26.57 deg)
  horse_back_canter_0: { seatU: 0.57, seatV: 0.29, bitU: 0.85, bitV: 0.24, tiltRad: 0.02 },
  horse_back_canter_1: { seatU: 0.57, seatV: 0.32, bitU: 0.85, bitV: 0.26, tiltRad: 0.02 },
  horse_back_canter_2: { seatU: 0.57, seatV: 0.30, bitU: 0.85, bitV: 0.24, tiltRad: 0.02 },
  horse_back_canter_3: { seatU: 0.57, seatV: 0.30, bitU: 0.85, bitV: 0.24, tiltRad: 0.02 },
  horse_back_canter_4: { seatU: 0.57, seatV: 0.29, bitU: 0.85, bitV: 0.25, tiltRad: 0.02 },
  horse_back_canter_5: { seatU: 0.57, seatV: 0.33, bitU: 0.85, bitV: 0.26, tiltRad: 0.02 },
  horse_back_canter_6: { seatU: 0.57, seatV: 0.33, bitU: 0.85, bitV: 0.26, tiltRad: 0.02 },
  horse_back_canter_7: { seatU: 0.57, seatV: 0.30, bitU: 0.85, bitV: 0.23, tiltRad: 0.02 },
  // Front-3/4 8-frame 4-beat flat-out low-neck Derby gallop cycle (2:1 iso +26.57 deg)
  horse_gallop_0: { seatU: 0.53, seatV: 0.12, bitU: 0.91, bitV: 0.40, tiltRad: 0.12 },
  horse_gallop_1: { seatU: 0.53, seatV: 0.14, bitU: 0.91, bitV: 0.38, tiltRad: 0.08 },
  horse_gallop_2: { seatU: 0.53, seatV: 0.13, bitU: 0.91, bitV: 0.38, tiltRad: 0.10 },
  horse_gallop_3: { seatU: 0.55, seatV: 0.16, bitU: 0.91, bitV: 0.45, tiltRad: 0.14 },
  horse_gallop_4: { seatU: 0.53, seatV: 0.14, bitU: 0.91, bitV: 0.40, tiltRad: 0.14 },
  horse_gallop_5: { seatU: 0.55, seatV: 0.15, bitU: 0.91, bitV: 0.42, tiltRad: 0.14 },
  horse_gallop_6: { seatU: 0.56, seatV: 0.19, bitU: 0.92, bitV: 0.52, tiltRad: 0.16 },
  horse_gallop_7: { seatU: 0.53, seatV: 0.12, bitU: 0.91, bitV: 0.40, tiltRad: 0.12 },
  // Back-3/4 8-frame 4-beat Derby gallop cycle (2:1 iso -26.57 deg)
  horse_back_gallop_0: { seatU: 0.58, seatV: 0.28, bitU: 0.87, bitV: 0.23, tiltRad: -0.10 },
  horse_back_gallop_1: { seatU: 0.58, seatV: 0.28, bitU: 0.87, bitV: 0.22, tiltRad: -0.10 },
  horse_back_gallop_2: { seatU: 0.58, seatV: 0.28, bitU: 0.87, bitV: 0.23, tiltRad: -0.12 },
  horse_back_gallop_3: { seatU: 0.58, seatV: 0.25, bitU: 0.88, bitV: 0.21, tiltRad: -0.14 },
  horse_back_gallop_4: { seatU: 0.58, seatV: 0.25, bitU: 0.88, bitV: 0.21, tiltRad: -0.16 },
  horse_back_gallop_5: { seatU: 0.56, seatV: 0.27, bitU: 0.85, bitV: 0.22, tiltRad: -0.18 },
  horse_back_gallop_6: { seatU: 0.58, seatV: 0.28, bitU: 0.87, bitV: 0.23, tiltRad: -0.10 },
  horse_back_gallop_7: { seatU: 0.58, seatV: 0.28, bitU: 0.87, bitV: 0.24, tiltRad: -0.08 },
  // Front-3/4 8-stage jumping arc (2:1 iso +26.57 deg)
  horse_jump_0: { seatU: 0.49, seatV: 0.17, bitU: 0.92, bitV: 0.42, tiltRad: 0.04 },
  horse_jump_1: { seatU: 0.49, seatV: 0.25, bitU: 0.92, bitV: 0.34, tiltRad: -0.06 },
  horse_jump_2: { seatU: 0.50, seatV: 0.30, bitU: 0.91, bitV: 0.27, tiltRad: -0.10 },
  horse_jump_3: { seatU: 0.51, seatV: 0.28, bitU: 0.92, bitV: 0.26, tiltRad: -0.08 },
  horse_jump_4: { seatU: 0.51, seatV: 0.21, bitU: 0.93, bitV: 0.41, tiltRad: -0.04 },
  horse_jump_5: { seatU: 0.53, seatV: 0.20, bitU: 0.92, bitV: 0.45, tiltRad: 0.22 },
  horse_jump_6: { seatU: 0.56, seatV: 0.24, bitU: 0.92, bitV: 0.45, tiltRad: 0.24 },
  horse_jump_7: { seatU: 0.50, seatV: 0.18, bitU: 0.92, bitV: 0.38, tiltRad: 0.06 },
  // Back-3/4 8-stage jumping arc (2:1 iso -26.57 deg)
  horse_back_jump_0: { seatU: 0.56, seatV: 0.30, bitU: 0.85, bitV: 0.28, tiltRad: 0.06 },
  horse_back_jump_1: { seatU: 0.56, seatV: 0.31, bitU: 0.86, bitV: 0.25, tiltRad: 0.02 },
  horse_back_jump_2: { seatU: 0.58, seatV: 0.29, bitU: 0.86, bitV: 0.24, tiltRad: -0.10 },
  horse_back_jump_3: { seatU: 0.57, seatV: 0.25, bitU: 0.86, bitV: 0.26, tiltRad: -0.06 },
  horse_back_jump_4: { seatU: 0.58, seatV: 0.18, bitU: 0.87, bitV: 0.39, tiltRad: 0.06 },
  horse_back_jump_5: { seatU: 0.56, seatV: 0.17, bitU: 0.88, bitV: 0.38, tiltRad: 0.18 },
  horse_back_jump_6: { seatU: 0.56, seatV: 0.18, bitU: 0.88, bitV: 0.34, tiltRad: 0.24 },
  horse_back_jump_7: { seatU: 0.56, seatV: 0.28, bitU: 0.86, bitV: 0.25, tiltRad: 0.08 },
};

const HORSE_INK = STORYBOOK_INK_PRIMARY;

function parseRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return [130, 95, 70];
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return [130, 95, 70];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((1 << 24) + (clamp(r) << 16) + (clamp(g) << 8) + clamp(b)).toString(16).slice(1)}`;
}

function shadeHex(hex: string, delta: number): string {
  const [r, g, b] = parseRgb(hex);
  return rgbToHex(r + delta, g + delta, b + delta);
}

/**
 * Painterly Style A hue-shifted cel shading:
 * - Warm sunlit highlights lift red/green slightly more than blue (golden daylight)
 * - Shadows deepen richly without turning muddy gray (warm mahogany for bays/chestnuts, cool slate for grays/blacks)
 */
function celTintHex(hex: string, amount: number): string {
  const [r, g, b] = parseRgb(hex);
  const isWarm = r - b > 18;
  if (amount > 0) {
    return rgbToHex(
      r + amount * (isWarm ? 1.12 : 0.96),
      g + amount * (isWarm ? 1.0 : 0.98),
      b + amount * (isWarm ? 0.74 : 1.04)
    );
  }
  const d = -amount;
  return rgbToHex(
    r - d * (isWarm ? 0.92 : 1.06),
    g - d * (isWarm ? 1.08 : 1.02),
    b - d * (isWarm ? 1.15 : 0.9)
  );
}

/** Sample point & unit tangent on a quadratic Bezier curve at parameter t in [0..1]. */
function sampleQuad(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number
): { x: number; y: number; tx: number; ty: number } {
  const mt = 1 - t;
  const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
  const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
  const dx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
  const dy = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
  const len = Math.hypot(dx, dy) || 1;
  return { x, y, tx: dx / len, ty: dy / len };
}

interface SculptedHorseParams {
  bodyHex: string;
  maneHex: string;
  muzzleHex: string;
  hasBlaze: boolean;
  hasPinto: boolean;
  hasDapples: boolean;
  hasAppaloosa?: 'blanket' | 'leopard' | false;
  hasDun?: boolean;
  socks: number;
  profile: BreedVisualProfile;
  isFoal: boolean;
  gait: 'idle' | 'walk' | 'trot' | 'canter' | 'graze' | 'eat_hay' | 'sleep' | 'rest' | 'gallop';
  animPhase: number;
  facingAway: boolean;
  jumpArc: number; // 0..1 when leaping over jump/XC obstacle
  hasHalter: boolean;
  hasBridle: boolean;
  /** 1.0 = full 3D isometric depth in world, ~0.35 = gentle 3/4 in UI portrait */
  isoDepth?: number;
  /** Head/neck lead-in offset during 4-direction pivot turns */
  headTurnLead?: number;
  riderOverlay?: {
    discipline: 'dressage' | 'jumping' | 'racing' | 'trail';
    jerseyHex: string;
  };
}

/**
 * Draw one anatomically sculpted Style A equine leg with distinct thigh/forearm, angled hock/knee,
 * slender cannon bone, fetlock ankle bulb, angled pastern, optional bay black points & crisp socks,
 * and sculpted trapezoidal horn/slate hoof.
 */
function drawStyleALeg(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  groundY: number,
  isFore: boolean,
  isNear: boolean,
  legLen: number,
  phase: number,
  strideAmp: number,
  jumpTuck: number,
  gait: SculptedHorseParams['gait'],
  midCoat: string,
  hiCoat: string,
  shCoat: string,
  deepFar: string,
  maneHex: string,
  hasDarkPoints: boolean,
  hasSock: boolean,
  feathering: boolean,
  isFoal: boolean
): void {
  const swing = Math.sin(phase) * strideAmp;
  const lift = Math.max(0, Math.cos(phase)) * strideAmp;

  const upperLen = (isFore ? 5.9 : 6.4) * legLen;
  const lowerLen = (isFore ? 6.1 : 5.6) * legLen;

  let kneeX: number;
  let kneeY: number;
  let fetX: number;
  let fetY: number;
  let hoofX: number;
  let hoofY: number;

  if (jumpTuck > 0.02) {
    if (isFore) {
      // Tight jumping foreleg fold right under the chest (Style A Dapple Gray Jumper!)
      kneeX = hipX + 2.8 + jumpTuck * 2.8 + swing * 0.1;
      kneeY = hipY + upperLen * (1 - jumpTuck * 0.52);
      fetX = kneeX - jumpTuck * 4.5 + swing * 0.08;
      fetY = kneeY + lowerLen * (1 - jumpTuck * 0.56);
      hoofX = fetX - jumpTuck * 0.9;
      hoofY = fetY + 1.4;
    } else {
      // Dynamic trailing hind legs pushing off over the fence
      kneeX = hipX - 2.4 - jumpTuck * 2.5 + swing * 0.1;
      kneeY = hipY + upperLen * (1 - jumpTuck * 0.24);
      fetX = kneeX - jumpTuck * 2.6 + swing * 0.1;
      fetY = kneeY + lowerLen * (1 - jumpTuck * 0.26);
      hoofX = fetX - jumpTuck * 0.6;
      hoofY = fetY + 1.5;
    }
  } else if (isFore) {
    const kneeBend = lift * 0.68 + (gait === 'gallop' ? Math.max(0, -swing) * 0.2 : 0);
    kneeX = hipX + swing * 0.55 + kneeBend * 0.85;
    kneeY = hipY + upperLen - lift * 0.52;
    const rawHoofY = Math.min(groundY, hipY + upperLen + lowerLen - lift * 0.95);
    fetX = hipX + swing * 0.88 - kneeBend * 0.28;
    fetY = rawHoofY - 1.55;
    hoofX = fetX + 0.65;
    hoofY = rawHoofY;
  } else {
    // Classic equine hind leg: crisp backward hock angle -> slender cannon -> forward pastern
    const hockBack = 2.0 + lift * 0.45 + (gait === 'gallop' ? 0.5 : 0);
    kneeX = hipX + swing * 0.44 - hockBack;
    kneeY = hipY + upperLen - lift * 0.36;
    const rawHoofY = Math.min(groundY, hipY + upperLen + lowerLen - lift * 0.88);
    fetX = kneeX + 0.75 + swing * 0.42;
    fetY = rawHoofY - 1.55;
    hoofX = fetX + 0.7;
    hoofY = rawHoofY;
  }

  const upperW = (isFoal ? 1.75 : isFore ? 2.25 : 2.95) * (isNear ? 1 : 0.92);
  const kneeW = isFoal ? 0.92 : isFore ? 1.08 : 1.18;
  const cannonW = isFoal ? 0.72 : 0.84;
  const fetW = isFoal ? 0.8 : 0.94;
  const pasternW = isFoal ? 0.68 : 0.78;
  const coronetY = hoofY - 0.85;

  const midUpperX = (hipX + kneeX) * 0.5;
  const midUpperY = (hipY + kneeY) * 0.5;
  const midCannonX = (kneeX + fetX) * 0.5;
  const midCannonY = (kneeY + fetY) * 0.5;

  // Continuous anatomical leg silhouette: muscular thigh/forearm -> knee/hock -> slender cannon -> fetlock bulb -> pastern
  const buildLegPath = () => {
    ctx.beginPath();
    // Smooth hidden upper dome tucking invisibly inside the barrel/croup
    ctx.moveTo(hipX - upperW * 0.95, hipY - 0.4);
    ctx.quadraticCurveTo(hipX, hipY - 2.6, hipX + upperW * 0.95, hipY - 0.2);

    // Front profile: muscular front of forearm/thigh -> knee/hock -> cannon -> pastern
    ctx.quadraticCurveTo(
      midUpperX + upperW * 0.62,
      midUpperY,
      kneeX + kneeW * (isFore ? 1.08 : 0.92),
      kneeY
    );
    ctx.quadraticCurveTo(midCannonX + cannonW, midCannonY, fetX + fetW * 0.88, fetY);
    ctx.lineTo(hoofX + pasternW * 0.9, coronetY);

    // Bottom edge across coronet (covered by hoof)
    ctx.lineTo(hoofX - pasternW * 0.95, coronetY);

    // Rear profile: pastern -> fetlock bulb -> tendon/cannon -> sharp hock/back-of-knee -> muscular gaskin/elbow
    ctx.quadraticCurveTo(fetX - fetW * 1.28, fetY + 0.15, fetX - fetW * 1.05, fetY - 0.35);
    ctx.quadraticCurveTo(
      midCannonX - cannonW * 1.02,
      midCannonY,
      kneeX - kneeW * (isFore ? 0.95 : 1.22),
      kneeY - (isFore ? 0 : 0.3)
    );
    ctx.quadraticCurveTo(
      midUpperX - upperW * (isFore ? 0.7 : 0.95),
      midUpperY - (isFore ? 0 : 0.4),
      hipX - upperW * 0.95,
      hipY - 0.4
    );
    ctx.closePath();
  };

  buildLegPath();
  ctx.fillStyle = isNear ? midCoat : deepFar;
  ctx.fill();

  // Clip crisp Style A cel lighting, bay dark points, and crisp white socks inside the leg!
  ctx.save();
  ctx.clip();

  if (isNear) {
    // Sunlit front muscle ribbon
    ctx.fillStyle = hiCoat;
    ctx.beginPath();
    ctx.moveTo(hipX + upperW * 0.12, hipY - 1.5);
    ctx.lineTo(hipX + upperW + 2, hipY - 1.5);
    ctx.lineTo(kneeX + kneeW + 2, kneeY);
    ctx.lineTo(fetX + fetW + 2, fetY + 1);
    ctx.lineTo(hoofX + pasternW + 2, coronetY + 1);
    ctx.lineTo(hoofX + pasternW * 0.05, coronetY + 1);
    ctx.lineTo(fetX + fetW * 0.08, fetY);
    ctx.lineTo(kneeX + kneeW * 0.12, kneeY);
    ctx.closePath();
    ctx.fill();

    // Rich shaded rear tendon/back-of-leg band
    ctx.fillStyle = shCoat;
    ctx.beginPath();
    ctx.moveTo(hipX - upperW - 2, hipY - 1.5);
    ctx.lineTo(hipX - upperW * 0.25, hipY + 0.8);
    ctx.lineTo(kneeX - kneeW * 0.15, kneeY);
    ctx.lineTo(fetX - fetW * 0.15, fetY);
    ctx.lineTo(hoofX - pasternW * 0.2, coronetY + 1);
    ctx.lineTo(hoofX - pasternW - 3, coronetY + 1);
    ctx.closePath();
    ctx.fill();
  }

  // Iconic Style A bay/buckskin dark points fading smoothly from knee/hock down the cannon!
  if (hasDarkPoints && !isFoal) {
    const ptGrad = ctx.createLinearGradient(0, kneeY - 1.6, 0, fetY + 0.6);
    ptGrad.addColorStop(0, 'rgba(42, 24, 15, 0)');
    ptGrad.addColorStop(0.55, isNear ? 'rgba(48, 28, 18, 0.72)' : 'rgba(28, 17, 11, 0.82)');
    ptGrad.addColorStop(1, isNear ? 'rgba(38, 22, 14, 0.92)' : 'rgba(22, 13, 8, 0.95)');
    ctx.fillStyle = ptGrad;
    ctx.fillRect(
      Math.min(hipX, kneeX, fetX, hoofX) - 5,
      kneeY - 2,
      Math.abs(Math.max(hipX, kneeX, fetX, hoofX) - Math.min(hipX, kneeX, fetX, hoofX)) + 10,
      coronetY - kneeY + 5
    );
  }

  // Crisp Style A white sock clipped seamlessly inside the lower cannon + pastern
  if (hasSock) {
    const sockTopY = kneeY * 0.42 + fetY * 0.58;
    const sockTopX = kneeX * 0.42 + fetX * 0.58;
    ctx.fillStyle = isNear ? '#faf7ef' : '#cfd0c8';
    ctx.beginPath();
    ctx.moveTo(sockTopX - 4, sockTopY);
    ctx.lineTo(sockTopX + 4, sockTopY);
    ctx.lineTo(hoofX + 4, coronetY + 2);
    ctx.lineTo(hoofX - 4, coronetY + 2);
    ctx.closePath();
    ctx.fill();
    if (isNear) {
      // Subtle rear shadow on white sock
      ctx.fillStyle = '#ddd9ce';
      ctx.beginPath();
      ctx.moveTo(sockTopX - 4, sockTopY);
      ctx.lineTo(sockTopX - cannonW * 0.15, sockTopY);
      ctx.lineTo(fetX - fetW * 0.15, fetY);
      ctx.lineTo(hoofX - pasternW * 0.15, coronetY + 2);
      ctx.lineTo(hoofX - 4, coronetY + 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  // Crisp Style A dark espresso outline ONLY along the true exterior edges (zero hip/shoulder cut bar!)
  ctx.strokeStyle = HORSE_INK;
  ctx.lineWidth = isNear ? 0.86 : 0.76;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // For near legs, start stroking BELOW the seamless muscle merge into chest/rump!
  const startFrontT = isNear ? (isFore ? 0.32 : 0.42) : 0.08;
  const startBackT = isNear ? (isFore ? 0.28 : 0.18) : 0.08;

  const frontStart = sampleQuad(
    hipX + upperW * 0.95,
    hipY - 0.2,
    midUpperX + upperW * 0.62,
    midUpperY,
    kneeX + kneeW * (isFore ? 1.08 : 0.92),
    kneeY,
    startFrontT
  );
  const backStart = sampleQuad(
    hipX - upperW * 0.95,
    hipY - 0.4,
    midUpperX - upperW * (isFore ? 0.7 : 0.95),
    midUpperY - (isFore ? 0 : 0.4),
    kneeX - kneeW * (isFore ? 0.95 : 1.22),
    kneeY - (isFore ? 0 : 0.3),
    startBackT
  );

  ctx.beginPath();
  // Front leg contour
  ctx.moveTo(frontStart.x, frontStart.y);
  ctx.quadraticCurveTo(
    (frontStart.x + kneeX + kneeW) * 0.5,
    (frontStart.y + kneeY) * 0.5,
    kneeX + kneeW * (isFore ? 1.08 : 0.92),
    kneeY
  );
  ctx.quadraticCurveTo(midCannonX + cannonW, midCannonY, fetX + fetW * 0.88, fetY);
  ctx.lineTo(hoofX + pasternW * 0.9, coronetY);

  // Back leg contour
  ctx.moveTo(backStart.x, backStart.y);
  ctx.quadraticCurveTo(
    (backStart.x + kneeX - kneeW) * 0.5,
    (backStart.y + kneeY) * 0.5,
    kneeX - kneeW * (isFore ? 0.95 : 1.22),
    kneeY - (isFore ? 0 : 0.3)
  );
  ctx.quadraticCurveTo(midCannonX - cannonW * 1.02, midCannonY, fetX - fetW * 1.05, fetY - 0.35);
  ctx.quadraticCurveTo(fetX - fetW * 1.28, fetY + 0.15, hoofX - pasternW * 0.95, coronetY);
  ctx.stroke();

  // Flowing fetlock feathering for Friesian / Connemara (Style A Black Friesian!)
  if (feathering && !isFoal) {
    ctx.fillStyle = isNear ? maneHex : shadeHex(maneHex, -20);
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(fetX - fetW * 0.6, fetY - 1.4);
    ctx.quadraticCurveTo(fetX - fetW * 2.5, fetY + 0.4, hoofX - pasternW * 2.1, hoofY + 0.35);
    ctx.lineTo(hoofX - pasternW * 0.4, hoofY - 0.1);
    ctx.lineTo(hoofX + pasternW * 0.8, coronetY + 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Sculpted Style A trapezoidal equine hoof (warm horn tan below white socks, dark charcoal on dark legs!)
  const hoofLight = hasSock ? (isNear ? '#c9b490' : '#968468') : isNear ? '#4a3f38' : '#2d2520';
  const hoofDark = hasSock ? (isNear ? '#9b8664' : '#73634c') : isNear ? '#2e2621' : '#1e1815';
  ctx.fillStyle = hoofLight;
  ctx.strokeStyle = HORSE_INK;
  ctx.lineWidth = 0.78;
  ctx.beginPath();
  ctx.moveTo(hoofX - pasternW * 1.05, coronetY - 0.1);
  ctx.lineTo(hoofX + pasternW * 0.95, coronetY - 0.1);
  ctx.lineTo(hoofX + pasternW * 1.58, hoofY + 0.45);
  ctx.quadraticCurveTo(hoofX + pasternW * 0.25, hoofY + 0.78, hoofX - pasternW * 1.05, hoofY + 0.4);
  ctx.closePath();
  ctx.fill();

  // Shaded rear half of hoof for crisp 3D volume
  ctx.save();
  ctx.clip();
  ctx.fillStyle = hoofDark;
  ctx.fillRect(hoofX - pasternW * 1.5, coronetY - 0.3, pasternW * 1.65, 2.5);
  ctx.restore();

  // Re-stroke hoof contour cleanly
  ctx.beginPath();
  ctx.moveTo(hoofX - pasternW * 1.05, coronetY - 0.1);
  ctx.lineTo(hoofX + pasternW * 0.95, coronetY - 0.1);
  ctx.lineTo(hoofX + pasternW * 1.58, hoofY + 0.45);
  ctx.quadraticCurveTo(hoofX + pasternW * 0.25, hoofY + 0.78, hoofX - pasternW * 1.05, hoofY + 0.4);
  ctx.closePath();
  ctx.stroke();
}

/**
 * True Style A (Sculpted Cozy Vector) Isometric Horse & Discipline Rider.
 * Matches the hand-inked vector anatomy of Style A: unified seamless body+neck silhouette,
 * 4-joint sculpted legs with angled hocks & fetlocks, warm painterly 2-tone cel lighting,
 * crisp espresso ink contours + subtle anatomical muscle creases, feathered multi-lock mane & tail,
 * noble wedge-shaped equine head, and disciplined tack & riders.
 */
function drawSculptedHorseAndRider(
  ctx: CanvasRenderingContext2D,
  p: SculptedHorseParams
): void {
  const {
    bodyHex,
    maneHex,
    muzzleHex,
    hasBlaze,
    hasPinto,
    hasDapples,
    hasAppaloosa = false,
    hasDun = false,
    socks,
    profile,
    isFoal,
    gait,
    animPhase,
    facingAway,
    jumpArc,
    hasHalter,
    hasBridle,
    riderOverlay,
  } = p;

  const L = isFoal ? profile.bodyLen * 0.84 : profile.bodyLen;
  const B = isFoal ? profile.barrelDepth * 0.86 : profile.barrelDepth;
  const legLen = isFoal ? profile.legLen * 1.1 : profile.legLen;
  const isoAmt = p.isoDepth ?? 1.0;

  // Painterly Style A hue-shifted cel palette
  const [br, bg, bb] = parseRgb(bodyHex);
  const [mr, mg, mb] = parseRgb(maneHex);
  const avgLum = (br + bg + bb) / 3;
  const maneLum = (mr + mg + mb) / 3;

  // Lift pitch-black coats slightly to velvety Style A slate-charcoal so dark ink lines & mane locks pop!
  const coatMid =
    avgLum < 52 ? rgbToHex(br + 20, bg + 22, bb + 27) : bodyHex;
  const maneMid =
    maneLum < 44 ? rgbToHex(mr + 11, mg + 13, mb + 18) : maneHex;

  // Bay / Buckskin / Dun horses with warm brown coats & dark manes get iconic Style A dark lower-leg points!
  const hasDarkPoints = !hasPinto && !hasDapples && br - bb > 26 && avgLum > 78 && avgLum < 190 && maneLum < 68;

  const hiCoat = celTintHex(coatMid, avgLum < 52 ? 36 : avgLum < 65 ? 44 : avgLum > 195 ? 24 : 38);
  const shCoat = celTintHex(coatMid, avgLum < 52 ? -22 : avgLum < 65 ? -18 : -40);
  const deepFar = celTintHex(coatMid, avgLum < 52 ? -30 : avgLum < 65 ? -26 : -54);
  const hiMane = celTintHex(maneMid, maneLum < 55 ? 36 : 28);
  const shMane = celTintHex(maneMid, -22);

  const grazing = gait === 'graze' || gait === 'eat_hay';
  const resting = gait === 'rest' || gait === 'sleep';
  const jumpTuck = jumpArc > 0 ? Math.sin(jumpArc * Math.PI) : 0;
  const jumpPitch = jumpArc > 0 ? Math.cos(jumpArc * Math.PI) * -0.26 : 0;

  const strideAmp =
    gait === 'gallop'
      ? 4.8
      : gait === 'canter'
        ? 4.3
        : gait === 'trot'
          ? 3.7
          : gait === 'walk'
            ? 2.4
            : 0;

  const bounce =
    jumpArc > 0
      ? Math.sin(jumpArc * Math.PI) * -13.5
      : gait === 'gallop'
        ? Math.abs(Math.sin(animPhase)) * -2.2
        : gait === 'canter'
          ? Math.abs(Math.sin(animPhase)) * -1.9
          : gait === 'trot'
            ? Math.abs(Math.sin(animPhase)) * -1.6
            : gait === 'walk'
              ? Math.abs(Math.sin(animPhase)) * -0.75
              : Math.sin(animPhase) * 0.2;

  // Explicit 2:1 isometric diagonal torso orientation (ZERO 2D shear distortion!)
  const isoY = (facingAway ? -1 : 1) * 2.55 * isoAmt;
  const hx = -7.0 * L;
  const hy = -14.2 * B - isoY;
  const fx = 6.6 * L;
  const fy = -14.2 * B + isoY;

  ctx.save();
  ctx.translate(0, bounce);
  if (jumpPitch !== 0) {
    ctx.rotate(jumpPitch);
  }

  // Subtle turf dust puffs behind hooves when galloping, cantering, or landing
  const isFastGait = gait === 'gallop' || gait === 'canter';
  if (isFastGait || (jumpArc > 0.78 && jumpArc < 0.99)) {
    const puffPhase = (animPhase * 0.5) % 1;
    ctx.fillStyle = 'rgba(222, 208, 174, 0.45)';
    ctx.beginPath();
    ctx.arc(hx - 4 - puffPhase * 5, hy + 13 - puffPhase * 2, 2.2 * (1 - puffPhase * 0.5), 0, Math.PI * 2);
    ctx.arc(hx - 1 - puffPhase * 3, hy + 14 - puffPhase * 1.5, 1.5 * (1 - puffPhase * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }

  // Leg phase offsets (authentic 4-beat walk, 2-beat diagonal trot, 3-beat canter / 4-beat gallop)
  const pFarHind = isFastGait ? animPhase + 0.35 : animPhase + Math.PI;
  const pFarFore = isFastGait ? animPhase + Math.PI + 0.22 : animPhase;
  const pNearHind = isFastGait ? animPhase : animPhase;
  const pNearFore = isFastGait ? animPhase + Math.PI + 0.72 : animPhase + Math.PI;

  // Crisp 3D 4-hoof isometric parallelogram footprint
  const crossX = (facingAway ? -2.0 : 2.0) * isoAmt;
  const crossY = 1.45 * isoAmt;

  const farHindX = hx + crossX * 0.95;
  const farHindHipY = hy + 2.1 * B - crossY * 0.5;
  const farHindGroundY = -isoY - crossY;

  const farForeX = fx + crossX * 0.95;
  const farForeHipY = fy + 2.2 * B - crossY * 0.5;
  const farForeGroundY = isoY - crossY;

  const nearHindX = hx - crossX * 0.75;
  const nearHindHipY = hy + 2.3 * B + crossY * 0.5;
  const nearHindGroundY = -isoY + crossY;

  const nearForeX = fx - crossX * 0.75;
  const nearForeHipY = fy + 2.4 * B + crossY * 0.5;
  const nearForeGroundY = isoY + crossY;

  // 1. Far-side legs (receded & shaded in deepFar for strong 3D depth separation)
  drawStyleALeg(
    ctx,
    farHindX,
    farHindHipY,
    farHindGroundY,
    false,
    false,
    legLen,
    pFarHind,
    strideAmp,
    jumpTuck,
    gait,
    coatMid,
    hiCoat,
    shCoat,
    deepFar,
    maneMid,
    hasDarkPoints,
    socks >= 1,
    profile.feathering,
    isFoal
  );
  drawStyleALeg(
    ctx,
    farForeX,
    farForeHipY,
    farForeGroundY,
    true,
    false,
    legLen,
    pFarFore,
    strideAmp,
    jumpTuck,
    gait,
    coatMid,
    hiCoat,
    shCoat,
    deepFar,
    maneMid,
    hasDarkPoints,
    socks >= 2,
    profile.feathering,
    isFoal
  );

  // Compute neck & head geometry for EVERY pose (standing, walking, trotting, galloping, jumping, grazing, resting)
  const nod =
    gait === 'walk'
      ? Math.sin(animPhase) * 0.5
      : gait === 'trot' || gait === 'gallop'
        ? Math.sin(animPhase) * 0.8
        : 0;

  const withersX = fx - 1.8 * L;
  const withersY = fy - 3.65 * B;
  const chestFrontX = fx + (facingAway ? 3.5 : 4.55) * L;
  const throatBaseX = grazing ? fx + 2.3 * L : fx + (facingAway ? 3.2 : 4.15) * L;
  const throatBaseY = grazing ? fy + 2.6 * B : fy + 0.35 * B;

  let pollX: number;
  let pollY: number;
  let muzzleX: number;
  let muzzleY: number;

  if (grazing) {
    // Graceful sweeping Style A grazing arch (matching Black Friesian in Style A!)
    pollX = fx + 8.0 * L;
    pollY = nearForeGroundY - 5.4 + nod * 0.3;
    muzzleX = pollX + 2.5 * L;
    muzzleY = nearForeGroundY + 0.25;
  } else if (resting) {
    pollX = fx + 5.8 * L;
    pollY = fy - 5.8;
    muzzleX = pollX + 4.5 * (isFoal ? 0.84 : 1);
    muzzleY = pollY + 5.1 * (isFoal ? 0.84 : 1);
  } else {
    const reach = gait === 'gallop' ? 2.1 : jumpTuck * 1.7;
    const archLift = (profile.neckArch - 1) * 2.0;
    const awayPull = facingAway ? -1.4 : 0;
    const gallopDrop = gait === 'gallop' ? 2.1 : jumpTuck * 1.1;
    pollX = fx + (5.0 + reach + awayPull) * L;
    pollY = fy - (9.8 + archLift - gallopDrop - nod) * (isFoal ? 0.88 : 1);
    muzzleX = pollX + (facingAway ? 3.9 : 5.65) * (isFoal ? 0.84 : 1);
    muzzleY = pollY + (gait === 'gallop' ? 3.9 : jumpTuck > 0.2 ? 5.1 : 5.55) * (isFoal ? 0.84 : 1);
  }

  // Apply subtle Head-Lead Pivot Turn offset (neck & head lead into turns without distorting body silhouette)
  const headLead = p.headTurnLead ?? 0;
  if (Math.abs(headLead) > 0.01) {
    pollX += headLead * 0.45;
    muzzleX += headLead * 0.9;
    pollY -= Math.abs(headLead) * 0.25;
  }

  // Perpendicular crest/throat axis for the neck (always true thickness at EVERY angle!)
  const nDx = pollX - (withersX + throatBaseX) * 0.5;
  const nDy = pollY - (withersY + throatBaseY) * 0.5;
  const nLen = Math.hypot(nDx, nDy) || 1;
  const uxN = nDx / nLen;
  const uyN = nDy / nLen;
  const crestNx = uyN;
  const crestNy = -uxN;

  const pollHalfW = (isFoal ? 1.55 : 1.95) * B;
  const crestEndX = pollX + crestNx * pollHalfW;
  const crestEndY = pollY + crestNy * pollHalfW;
  const throatEndX = pollX - crestNx * pollHalfW * 0.92;
  const throatEndY = pollY - crestNy * pollHalfW * 0.92;

  const archAmt = grazing ? 2.8 : 2.35 * profile.neckArch;
  const crestCtrlX = (withersX + crestEndX) * 0.5 + crestNx * archAmt + (grazing ? 1.5 * L : 0);
  const crestCtrlY = (withersY + crestEndY) * 0.5 + crestNy * archAmt - (grazing ? 0.9 * B : 0);
  const throatCtrlX = (throatBaseX + throatEndX) * 0.5 - crestNx * (grazing ? 0.35 : 0.65);
  const throatCtrlY = (throatBaseY + throatEndY) * 0.5 - crestNy * (grazing ? 0.35 : 0.65);

  const bitX = pollX * 0.28 + muzzleX * 0.72 - 0.5;
  const bitY = pollY * 0.28 + muzzleY * 0.72 + 1.0;

  // Flowing multi-tip feathered Style A tail (3 tapered locks + curved hair strand strokes!)
  const drawTail = () => {
    const tailSway = Math.sin(animPhase * 0.75) * (gait === 'gallop' ? 2.5 : 1.3);
    const dockX = hx - 3.3 * L + (facingAway ? 1.3 : 0);
    const dockY = hy - (1.9 + profile.tailHigh * 1.4) * B;
    const streamBack = gait === 'gallop' || jumpTuck > 0.15 ? 4.4 : 0;
    const tailLen = isFoal ? 6.4 : 11.4 * (0.9 + profile.maneFull * 0.12);

    const archX = dockX - 4.8 - profile.tailHigh * 2.4 - streamBack * 0.55;
    const archY = dockY - 1.0 - profile.tailHigh * 3.0;
    const tipMainX = dockX - 4.4 - streamBack + tailSway;
    const tipMainY = dockY + tailLen - profile.tailHigh * 1.5 - streamBack * 0.55;
    const tipOuterX = tipMainX - 1.7;
    const tipOuterY = tipMainY - 1.8;
    const tipInnerX = tipMainX + 1.5;
    const tipInnerY = tipMainY - 1.5;

    ctx.fillStyle = maneMid;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.88;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(dockX + 0.8, dockY - 0.6);
    ctx.quadraticCurveTo(archX - 0.6, archY - 0.4, tipOuterX, tipOuterY);
    ctx.quadraticCurveTo(tipOuterX + 0.9, tipOuterY + 0.7, tipMainX, tipMainY);
    ctx.quadraticCurveTo(tipMainX + 0.9, tipMainY - 0.9, tipInnerX, tipInnerY);
    ctx.quadraticCurveTo(archX + 2.6, archY + tailLen * 0.46, dockX - 0.3, dockY + 2.3);
    ctx.closePath();
    ctx.fill();

    // Inner cel shadow on underside of tail
    ctx.save();
    ctx.clip();
    ctx.fillStyle = shMane;
    ctx.beginPath();
    ctx.moveTo(dockX + 0.2, dockY + 0.6);
    ctx.quadraticCurveTo(archX + 1.5, archY + tailLen * 0.42, tipInnerX + 1, tipInnerY + 1);
    ctx.lineTo(tipMainX + 2, tipMainY + 2);
    ctx.lineTo(dockX + 2, dockY + 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Crisp outer tail ink outline
    ctx.beginPath();
    ctx.moveTo(dockX + 0.8, dockY - 0.6);
    ctx.quadraticCurveTo(archX - 0.6, archY - 0.4, tipOuterX, tipOuterY);
    ctx.quadraticCurveTo(tipOuterX + 0.9, tipOuterY + 0.7, tipMainX, tipMainY);
    ctx.quadraticCurveTo(tipMainX + 0.9, tipMainY - 0.9, tipInnerX, tipInnerY);
    ctx.quadraticCurveTo(archX + 2.6, archY + tailLen * 0.46, dockX - 0.3, dockY + 2.3);
    ctx.closePath();
    ctx.stroke();

    // Crisp glossy hair-strand highlight + dark interior strand line
    ctx.strokeStyle = hiMane;
    ctx.lineWidth = 0.85;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(dockX - 0.4, dockY + 0.1);
    ctx.quadraticCurveTo(archX + 0.6, archY + 1.0, tipMainX + 0.4, tipMainY - 1.8);
    ctx.stroke();

    ctx.strokeStyle = HORSE_INK;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(dockX - 0.9, dockY + 1.0);
    ctx.quadraticCurveTo(archX + 1.4, archY + tailLen * 0.35, tipMainX + 0.9, tipMainY - 1.4);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  // Sculpted Style A Feathered Mane (layered notches along crest + Fjord upright crescent + Friesian cascade!)
  const drawMane = () => {
    if (profile.uprightTwoToneMane) {
      // Iconic Norwegian Fjord upright crescent two-tone mane (cream-ivory outer arch + dark center core!)
      const archThick = grazing ? 2.5 : 3.2;
      const segs = 7;
      const outerPts: { x: number; y: number }[] = [];
      const corePts: { x: number; y: number }[] = [];
      const innerPts: { x: number; y: number }[] = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const s = sampleQuad(withersX, withersY, crestCtrlX, crestCtrlY, crestEndX, crestEndY, t);
        const nx = s.ty;
        const ny = -s.tx;
        const arch = Math.sin(t * Math.PI) * 0.95 + 0.18;
        outerPts.push({ x: s.x + nx * archThick * arch, y: s.y + ny * archThick * arch });
        corePts.push({ x: s.x + nx * archThick * arch * 0.62, y: s.y + ny * archThick * arch * 0.62 });
        innerPts.push({ x: s.x - nx * 0.35, y: s.y - ny * 0.35 });
      }
      // Cream-ivory upright outer crescent
      ctx.beginPath();
      ctx.moveTo(withersX, withersY);
      for (let i = 1; i < outerPts.length; i++) {
        ctx.lineTo(outerPts[i].x, outerPts[i].y);
      }
      for (let i = innerPts.length - 1; i >= 0; i--) {
        ctx.lineTo(innerPts[i].x, innerPts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = '#f3ebd4';
      ctx.fill();
      ctx.strokeStyle = HORSE_INK;
      ctx.lineWidth = 0.72;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Signature black-brown center stripe running through the upright crescent!
      ctx.strokeStyle = '#241e1a';
      ctx.lineWidth = 1.35;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(corePts[0].x, corePts[0].y);
      for (let i = 1; i < corePts.length; i++) {
        ctx.lineTo(corePts[i].x, corePts[i].y);
      }
      ctx.stroke();
      return;
    }

    const maneThick = (grazing ? 1.6 : 1.95) * profile.maneFull;
    const segs = 6;
    const outerPts: { x: number; y: number }[] = [];
    const innerPts: { x: number; y: number }[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const s = sampleQuad(withersX, withersY, crestCtrlX, crestCtrlY, crestEndX, crestEndY, t);
      const nx = s.ty;
      const ny = -s.tx;
      const taper = Math.sin(t * Math.PI) * 0.85 + 0.25;
      const notch = i > 0 && i < segs && i % 2 === 1 ? 1.25 : 0.92;
      outerPts.push({
        x: s.x + nx * maneThick * taper * notch,
        y: s.y + ny * maneThick * taper * notch,
      });
      innerPts.push({
        x: s.x - nx * (0.45 + taper * 0.45),
        y: s.y - ny * (0.45 + taper * 0.45),
      });
    }

    const buildManePath = () => {
      ctx.beginPath();
      ctx.moveTo(withersX, withersY);
      for (let i = 1; i < outerPts.length; i++) {
        const prev = outerPts[i - 1];
        const curr = outerPts[i];
        ctx.quadraticCurveTo(
          (prev.x + curr.x) * 0.5 + crestNx * 0.35,
          (prev.y + curr.y) * 0.5 + crestNy * 0.35,
          curr.x,
          curr.y
        );
      }
      for (let i = innerPts.length - 1; i >= 0; i--) {
        ctx.lineTo(innerPts[i].x, innerPts[i].y);
      }
      ctx.closePath();
    };

    buildManePath();
    ctx.fillStyle = maneMid;
    ctx.fill();
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.72;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Sunlit strand highlight along crest of mane
    ctx.strokeStyle = hiMane;
    ctx.lineWidth = 0.72;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(withersX + uxN * 0.8, withersY + uyN * 0.8);
    ctx.quadraticCurveTo(
      crestCtrlX + crestNx * (maneThick * 0.35),
      crestCtrlY + crestNy * (maneThick * 0.35),
      crestEndX + crestNx * 0.15,
      crestEndY + crestNy * 0.15
    );
    ctx.stroke();

    // Flowing cascading wavy mane for Friesians / Connemaras (looks iconic both standing AND grazing!)
    if (profile.maneFull >= 1.2) {
      const waveLen = profile.maneFull >= 1.4 ? 6.2 : 3.4;
      const locks = profile.maneFull >= 1.4 ? 4 : 2;
      ctx.fillStyle = maneMid;
      ctx.strokeStyle = HORSE_INK;
      ctx.lineWidth = 0.7;
      for (let k = 0; k < locks; k++) {
        const t0 = 0.14 + (k / locks) * 0.68;
        const t1 = t0 + 0.22;
        const p0 = sampleQuad(withersX, withersY, crestCtrlX, crestCtrlY, crestEndX, crestEndY, t0);
        const p1 = sampleQuad(withersX, withersY, crestCtrlX, crestCtrlY, crestEndX, crestEndY, t1);
        const tipX = (p0.x + p1.x) * 0.5 + (grazing ? 0.8 : -1.2);
        const tipY = (p0.y + p1.y) * 0.5 + waveLen * (1 - k * 0.08);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(p0.x + (grazing ? 1.4 : -1.5), (p0.y + tipY) * 0.55, tipX, tipY);
        ctx.quadraticCurveTo(p1.x + (grazing ? 0.6 : -0.4), (p1.y + tipY) * 0.52, p1.x, p1.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glossy vertical strand highlight on cascading lock
        ctx.strokeStyle = hiMane;
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo((p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5 + 0.4);
        ctx.lineTo(tipX, tipY - 1.0);
        ctx.stroke();
        ctx.strokeStyle = HORSE_INK;
        ctx.lineWidth = 0.7;
      }
    }
  };

  // Noble Style A Sculpted Wedge Equine Head (rounded jowl, crisp nasal bridge, small expressive almond eye!)
  const drawHead = () => {
    const earScale = isFoal ? 1.08 : 1.0;

    // Head basis vectors (computed first so ears orient naturally in standing, galloping AND grazing poses!)
    const headDx = muzzleX - pollX;
    const headDy = muzzleY - pollY;
    const headLen = Math.hypot(headDx, headDy) || 1;
    const ux = headDx / headLen;
    const uy = headDy / headLen;
    const bx = uy;
    const by = -ux;

    // Ear direction vector: blends forehead normal (bx, by) with upright (0, -1) so grazing ears angle naturally forward!
    const rawEarX = grazing ? bx * 0.72 + ux * 0.35 : bx * 0.35 + 0.08;
    const rawEarY = grazing ? by * 0.72 + uy * 0.35 - 0.35 : by * 0.35 - 0.88;
    const earNorm = Math.hypot(rawEarX, rawEarY) || 1;
    const eax = rawEarX / earNorm;
    const eay = rawEarY / earNorm;
    const epx = -eay; // perpendicular to ear length
    const epy = eax;

    // 1. Far ear (slightly ahead & shaded deeper)
    const farBaseX = pollX + ux * 1.1 + bx * 0.65;
    const farBaseY = pollY + uy * 1.1 + by * 0.65;
    const farTipX = farBaseX + (eax * 3.3 + ux * 0.45) * earScale;
    const farTipY = farBaseY + (eay * 3.3 + uy * 0.45) * earScale;
    ctx.fillStyle = deepFar;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.76;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(farBaseX - epx * 0.65, farBaseY - epy * 0.65);
    ctx.quadraticCurveTo(
      (farBaseX + farTipX) * 0.5 - epx * 0.6,
      (farBaseY + farTipY) * 0.5 - epy * 0.6,
      farTipX,
      farTipY
    );
    ctx.quadraticCurveTo(
      (farBaseX + farTipX) * 0.5 + epx * 0.9,
      (farBaseY + farTipY) * 0.5 + epy * 0.9,
      farBaseX + epx * 0.85,
      farBaseY + epy * 0.85
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. Sculpted Wedge Head
    const dishOffset = profile.dishFace ? -0.55 : 0.18;

    const browX = pollX + ux * (headLen * 0.26) + bx * 1.85;
    const browY = pollY + uy * (headLen * 0.26) + by * 1.85;
    const bridgeMidX = pollX + ux * (headLen * 0.62) + bx * (1.05 + dishOffset);
    const bridgeMidY = pollY + uy * (headLen * 0.62) + by * (1.05 + dishOffset);
    const noseTopX = muzzleX + bx * 0.92;
    const noseTopY = muzzleY + by * 0.92;
    const noseTipX = muzzleX + ux * 0.85 - bx * 0.15;
    const noseTipY = muzzleY + uy * 0.85 - by * 0.15;
    const chinX = muzzleX - ux * 0.65 - bx * 1.25;
    const chinY = muzzleY - uy * 0.65 - by * 1.25;
    const jowlX = pollX + ux * (headLen * 0.28) - bx * 2.85;
    const jowlY = pollY + uy * (headLen * 0.28) - by * 2.85;
    const pollBackX = pollX - ux * 0.45 - bx * 1.65;
    const pollBackY = pollY - uy * 0.45 - by * 1.65;

    const buildHeadPath = () => {
      ctx.beginPath();
      ctx.moveTo(pollBackX, pollBackY);
      ctx.quadraticCurveTo(pollX + ux * 0.4 + bx * 1.8, pollY + uy * 0.4 + by * 1.8, browX, browY);
      ctx.quadraticCurveTo(bridgeMidX, bridgeMidY, noseTopX, noseTopY);
      ctx.quadraticCurveTo(noseTipX, noseTipY, chinX, chinY);
      ctx.quadraticCurveTo(
        pollX + ux * (headLen * 0.58) - bx * 1.45,
        pollY + uy * (headLen * 0.58) - by * 1.45,
        jowlX,
        jowlY
      );
      ctx.quadraticCurveTo(
        pollX + ux * 0.3 - bx * 2.55,
        pollY + uy * 0.3 - by * 2.55,
        pollBackX,
        pollBackY
      );
      ctx.closePath();
    };

    buildHeadPath();
    ctx.fillStyle = coatMid;
    ctx.fill();

    // Clip crisp Style A facial planes, velvet muzzle & tapered blaze
    ctx.save();
    ctx.clip();

    // Sunlit forehead & nasal bridge plane
    ctx.fillStyle = hiCoat;
    ctx.beginPath();
    ctx.moveTo(pollX + bx * 2.5, pollY + by * 2.5);
    ctx.lineTo(noseTopX + bx * 0.7, noseTopY + by * 0.7);
    ctx.lineTo(muzzleX - ux * 0.5, muzzleY - uy * 0.5);
    ctx.lineTo(pollX + ux * 1.2 + bx * 0.15, pollY + uy * 1.2 + by * 0.15);
    ctx.closePath();
    ctx.fill();

    // Sculpted jaw/cheek underside shadow
    ctx.fillStyle = shCoat;
    ctx.beginPath();
    ctx.moveTo(pollBackX - bx * 0.8, pollBackY - by * 0.8);
    ctx.quadraticCurveTo(jowlX - bx * 0.3, jowlY - by * 0.3, chinX - bx * 0.4, chinY - by * 0.4);
    ctx.lineTo(muzzleX - ux * 1.1 - bx * 0.3, muzzleY - uy * 1.1 - by * 0.3);
    ctx.lineTo(pollX + ux * (headLen * 0.38) - bx * 0.85, pollY + uy * (headLen * 0.38) - by * 0.85);
    ctx.closePath();
    ctx.fill();

    // Soft dark-velvet muzzle tip
    ctx.fillStyle = muzzleHex;
    ctx.globalAlpha = 0.48;
    ctx.beginPath();
    ctx.ellipse(muzzleX - ux * 0.15, muzzleY - uy * 0.15, 2.0, 1.5, Math.atan2(uy, ux), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Tapered Style A white diamond-to-stripe facial blaze
    if (hasBlaze && !facingAway) {
      ctx.fillStyle = '#faf8f2';
      ctx.beginPath();
      ctx.moveTo(pollX + ux * (headLen * 0.18) + bx * 1.35, pollY + uy * (headLen * 0.18) + by * 1.35);
      ctx.lineTo(pollX + ux * (headLen * 0.34) + bx * 1.55, pollY + uy * (headLen * 0.34) + by * 1.55);
      ctx.lineTo(muzzleX - ux * 0.45 + bx * 0.82, muzzleY - uy * 0.45 + by * 0.82);
      ctx.lineTo(muzzleX - ux * 0.6 + bx * 0.25, muzzleY - uy * 0.6 + by * 0.25);
      ctx.lineTo(pollX + ux * (headLen * 0.34) + bx * 0.5, pollY + uy * (headLen * 0.34) + by * 0.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Crisp espresso outer head profile (leaves back of poll merging smoothly into neck!)
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.82;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pollX + ux * 0.3 + bx * 1.55, pollY + uy * 0.3 + by * 1.55);
    ctx.quadraticCurveTo(pollX + ux * 0.8 + bx * 1.85, pollY + uy * 0.8 + by * 1.85, browX, browY);
    ctx.quadraticCurveTo(bridgeMidX, bridgeMidY, noseTopX, noseTopY);
    ctx.quadraticCurveTo(noseTipX, noseTipY, chinX, chinY);
    ctx.quadraticCurveTo(
      pollX + ux * (headLen * 0.58) - bx * 1.45,
      pollY + uy * (headLen * 0.58) - by * 1.45,
      jowlX,
      jowlY
    );
    ctx.quadraticCurveTo(
      pollX + ux * 0.25 - bx * 2.5,
      pollY + uy * 0.25 - by * 2.5,
      pollBackX,
      pollBackY
    );
    ctx.stroke();

    // Subtle noble facial details: small almond eye + subtle brow crease + nostril + mouth line
    if (!facingAway) {
      const eyeX = pollX + ux * (headLen * 0.34) + bx * 0.25;
      const eyeY = pollY + uy * (headLen * 0.34) + by * 0.25;
      const headAng = Math.atan2(uy, ux);

      // Gentle brow shadow ridge above eye
      ctx.strokeStyle = shCoat;
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.moveTo(eyeX - ux * 0.8 + bx * 0.72, eyeY - uy * 0.8 + by * 0.72);
      ctx.quadraticCurveTo(eyeX + bx * 0.85, eyeY + by * 0.85, eyeX + ux * 0.9 + bx * 0.6, eyeY + uy * 0.9 + by * 0.6);
      ctx.stroke();

      // Refined dark almond eye (NOT a cartoon circle!) + crisp tiny catchlight
      ctx.fillStyle = '#19110c';
      ctx.beginPath();
      ctx.ellipse(eyeX, eyeY, 0.82, 0.52, headAng - 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(eyeX + ux * 0.15 + bx * 0.18, eyeY + uy * 0.15 + by * 0.18, 0.22, 0, Math.PI * 2);
      ctx.fill();

      // Nostril & subtle calm mouth line
      ctx.fillStyle = '#1b110c';
      ctx.beginPath();
      ctx.ellipse(
        muzzleX - ux * 0.75 + bx * 0.12,
        muzzleY - uy * 0.75 + by * 0.12,
        0.46,
        0.28,
        headAng + 0.3,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.strokeStyle = HORSE_INK;
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.moveTo(muzzleX - ux * 0.2 - bx * 0.7, muzzleY - uy * 0.2 - by * 0.7);
      ctx.lineTo(muzzleX - ux * 1.45 - bx * 0.78, muzzleY - uy * 1.45 - by * 0.78);
      ctx.stroke();
    }

    // 3. Near Ear (head-aligned so grazing ears angle naturally forward!) + inner ear + feathered forelock
    const nearBaseX = pollX - ux * 0.25 + bx * 0.6;
    const nearBaseY = pollY - uy * 0.25 + by * 0.6;
    const nearTipX = nearBaseX + (eax * 3.55 - ux * 0.15) * earScale;
    const nearTipY = nearBaseY + (eay * 3.55 - uy * 0.15) * earScale;
    ctx.fillStyle = coatMid;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.moveTo(nearBaseX - epx * 0.95, nearBaseY - epy * 0.95);
    ctx.quadraticCurveTo(
      (nearBaseX + nearTipX) * 0.5 - epx * 0.95,
      (nearBaseY + nearTipY) * 0.5 - epy * 0.95,
      nearTipX,
      nearTipY
    );
    ctx.quadraticCurveTo(
      (nearBaseX + nearTipX) * 0.5 + epx * 0.95,
      (nearBaseY + nearTipY) * 0.5 + epy * 0.95,
      nearBaseX + epx * 0.95,
      nearBaseY + epy * 0.95
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!facingAway) {
      ctx.fillStyle = celTintHex(coatMid, -22);
      ctx.beginPath();
      ctx.moveTo(nearBaseX - epx * 0.45 + eax * 0.35, nearBaseY - epy * 0.45 + eay * 0.35);
      ctx.lineTo(nearTipX - eax * 0.85, nearTipY - eay * 0.85);
      ctx.lineTo(nearBaseX + epx * 0.42 + eax * 0.35, nearBaseY + epy * 0.42 + eay * 0.35);
      ctx.closePath();
      ctx.fill();
    }

    // Feathered forelock draping neatly between the ears
    ctx.fillStyle = maneMid;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(pollX + 0.15, pollY - 1.0);
    ctx.quadraticCurveTo(pollX + ux * 2.4 + bx * 2.1, pollY + uy * 2.4 + by * 2.1, pollX + ux * 3.1 + bx * 0.85, pollY + uy * 3.1 + by * 0.85);
    ctx.lineTo(pollX + ux * 1.1 + bx * 0.9, pollY + uy * 1.1 + by * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4. Halter or English Bridle (Style A crisp leather tack!)
    if (hasHalter) {
      ctx.strokeStyle = '#9e2b2b';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pollX + ux * 0.55, pollY + uy * 0.55);
      ctx.lineTo(bitX, bitY);
      ctx.moveTo(noseTopX - ux * 1.25, noseTopY - uy * 1.25);
      ctx.lineTo(bitX, bitY);
      ctx.stroke();
      ctx.fillStyle = '#f2cc59';
      ctx.strokeStyle = HORSE_INK;
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      ctx.arc(bitX, bitY, 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (hasBridle) {
      ctx.strokeStyle = '#331e12';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      // Browband
      ctx.moveTo(pollX + ux * 0.55 + bx * 1.45, pollY + uy * 0.55 + by * 1.45);
      ctx.lineTo(pollX + ux * 0.55 - bx * 1.25, pollY + uy * 0.55 - by * 1.25);
      // Cheekpiece
      ctx.moveTo(pollX + ux * 0.7 + bx * 0.55, pollY + uy * 0.7 + by * 0.55);
      ctx.lineTo(bitX, bitY);
      // Cavesson noseband
      ctx.moveTo(noseTopX - ux * 1.35, noseTopY - uy * 1.35);
      ctx.lineTo(chinX - ux * 0.45, chinY - uy * 0.45);
      ctx.stroke();

      // Steel snaffle bit ring
      ctx.fillStyle = '#e5e7eb';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.arc(bitX, bitY, 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  };

  // Back-3/4 layering: tail goes in front of rump, neck & head sit cleanly behind the far shoulder
  if (!facingAway) {
    drawTail();
  } else {
    // Cel-shaded neck + head behind body when facing away (NE/NW)
    const buildAwayNeckPath = () => {
      ctx.beginPath();
      ctx.moveTo(withersX, withersY);
      ctx.quadraticCurveTo(crestCtrlX, crestCtrlY, crestEndX, crestEndY);
      ctx.lineTo(throatEndX, throatEndY);
      ctx.quadraticCurveTo(throatCtrlX, throatCtrlY, throatBaseX, throatBaseY);
      ctx.lineTo(withersX, withersY);
      ctx.closePath();
    };
    buildAwayNeckPath();
    ctx.fillStyle = celTintHex(coatMid, -8);
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = hiCoat;
    ctx.beginPath();
    ctx.moveTo(withersX, withersY - 0.6);
    ctx.quadraticCurveTo(crestCtrlX + crestNx * 0.8, crestCtrlY + crestNy * 0.8, crestEndX + crestNx * 0.6, crestEndY + crestNy * 0.6);
    ctx.lineTo(pollX - crestNx * 0.1, pollY - crestNy * 0.1);
    ctx.quadraticCurveTo(crestCtrlX - crestNx * 0.9, crestCtrlY - crestNy * 0.9, withersX + 1.0, withersY + 1.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    buildAwayNeckPath();
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.85;
    ctx.stroke();
    drawMane();
    drawHead();
  }

  // 2. UNIFIED SEAMLESS BODY (+ NECK when front-3/4!) — ZERO boxy neck or shoulder cut lines!
  const midBackX = (hx + fx) * 0.5 - 0.3 * L;
  const midBackY = (hy + fy) * 0.5 - 2.35 * B;
  const midBellyX = (hx + fx) * 0.5;
  const midBellyY = (hy + fy) * 0.5 + 4.7 * B;
  const rearBulge = facingAway ? 5.2 : 4.7;

  const buildUnifiedBodyPath = () => {
    ctx.beginPath();
    if (!facingAway) {
      // ONE continuous sweeping Style A silhouette: Poll -> Crest -> Withers -> Saddle Dip -> Croup -> Rump -> Belly -> Proud Chest -> Throat -> Poll!
      ctx.moveTo(crestEndX, crestEndY);
      ctx.quadraticCurveTo(crestCtrlX, crestCtrlY, withersX, withersY);
    } else {
      ctx.moveTo(withersX, withersY);
    }

    // Graceful S-curve saddle dip -> rounded muscular croup
    ctx.bezierCurveTo(
      midBackX + 1.0,
      midBackY + 0.75,
      hx + 2.8 * L,
      hy - 4.15 * B,
      hx - 2.2 * L,
      hy - 2.9 * B
    );

    // Full sculpted hindquarters / buttock curving smoothly down into thigh
    ctx.bezierCurveTo(
      hx - rearBulge * L,
      hy - 1.3 * B,
      hx - (rearBulge - 0.5) * L,
      hy + 3.2 * B,
      hx + 0.5 * L,
      hy + 4.2 * B
    );

    // Tucked athletic flank sweeping forward into deep ribcage / girth
    ctx.bezierCurveTo(
      midBellyX - 2.6 * L,
      midBellyY - 0.35 * B,
      midBellyX + 2.6 * L,
      midBellyY + 0.75 * B,
      fx + 1.3 * L,
      fy + 4.25 * B
    );

    if (!facingAway) {
      // Broad proud Style A chest flowing seamlessly up the throatlatch to the poll!
      ctx.bezierCurveTo(
        chestFrontX + 0.4 * L,
        fy + 3.1 * B,
        chestFrontX + 0.35 * L,
        throatBaseY + 1.4 * B,
        throatBaseX,
        throatBaseY
      );
      ctx.quadraticCurveTo(throatCtrlX, throatCtrlY, throatEndX, throatEndY);
      ctx.lineTo(crestEndX, crestEndY);
    } else {
      ctx.bezierCurveTo(
        fx + 4.3 * L,
        fy + 2.8 * B,
        fx + 3.8 * L,
        fy - 1.8 * B,
        withersX,
        withersY
      );
    }
    ctx.closePath();
  };

  buildUnifiedBodyPath();
  ctx.fillStyle = coatMid;
  ctx.fill();

  // Clip rich painterly Style A 2-tone cel lighting, sculptural planes, pinto & dapples inside unified silhouette!
  ctx.save();
  ctx.clip();

  // Flowing sunlit topline highlight ribbon (croup -> back -> withers -> neck crest!)
  ctx.fillStyle = hiCoat;
  ctx.beginPath();
  ctx.moveTo(hx - 2.8 * L, hy - 3.6 * B);
  ctx.bezierCurveTo(hx + 2.4 * L, hy - 4.4 * B, midBackX + 1.0, midBackY + 0.2, withersX, withersY - 0.5);
  if (!facingAway) {
    ctx.quadraticCurveTo(crestCtrlX + crestNx * 0.8, crestCtrlY + crestNy * 0.8, crestEndX + crestNx * 0.6, crestEndY + crestNy * 0.6);
    ctx.lineTo(pollX - crestNx * 0.25, pollY - crestNy * 0.25);
    ctx.quadraticCurveTo(crestCtrlX - crestNx * 1.1, crestCtrlY - crestNy * 1.1, withersX + 0.2, withersY + 2.3 * B);
  } else {
    ctx.lineTo(withersX + 1.4, withersY + 2.4 * B);
  }
  ctx.bezierCurveTo(
    midBackX + 0.4,
    midBackY + 2.2 * B,
    hx + 1.6 * L,
    hy - 1.3 * B,
    hx - 2.4 * L,
    hy - 0.6 * B
  );
  ctx.closePath();
  ctx.fill();

  // Sculpted front-shoulder sunlit muscle highlight (signature Style A bay warmblood highlight!)
  if (!facingAway) {
    ctx.fillStyle = hiCoat;
    ctx.beginPath();
    ctx.ellipse(fx + 0.8 * L, fy + 0.2 * B, 2.5 * L, 3.2 * B, -0.32, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold warm cel-shadow crescent sweeping across underbelly, elbow hollow, chest underside & lower throat!
  ctx.fillStyle = shCoat;
  ctx.beginPath();
  ctx.moveTo(hx - 6 * L, hy + 0.9 * B);
  ctx.bezierCurveTo(
    hx + 0.5 * L,
    hy + 2.5 * B,
    midBellyX + 1.4 * L,
    midBellyY - 1.8 * B,
    fx + 5.8 * L,
    fy + 1.3 * B
  );
  ctx.lineTo(fx + 6.5 * L, fy + 7.5 * B);
  ctx.lineTo(hx - 6.5 * L, hy + 7.5 * B);
  ctx.closePath();
  ctx.fill();

  // Subtle shaded hollow under the throatlatch & lower neck curve
  if (!facingAway) {
    ctx.fillStyle = shCoat;
    ctx.beginPath();
    ctx.moveTo(throatBaseX + 1.5, throatBaseY + 1.8);
    ctx.quadraticCurveTo(throatCtrlX - crestNx * 1.6, throatCtrlY - crestNy * 1.6, throatEndX - crestNx * 1.5, throatEndY - crestNy * 1.5);
    ctx.lineTo(pollX - crestNx * 0.55, pollY - crestNy * 0.55);
    ctx.quadraticCurveTo(throatCtrlX + crestNx * 0.65, throatCtrlY + crestNy * 0.65, throatBaseX - 1.2 * L, throatBaseY + 0.8 * B);
    ctx.closePath();
    ctx.fill();
  }

  // Pinto organic white patches (with matching cel-shadow across lower belly!)
  if (hasPinto) {
    const px1 = (hx + fx) * 0.5 - 1.8 * L;
    const py1 = (hy + fy) * 0.5 + 0.1 * B;
    ctx.fillStyle = '#faf7ef';
    ctx.beginPath();
    ctx.ellipse(px1, py1, 4.7 * L, 4.0 * B, 0.2, 0, Math.PI * 2);
    ctx.ellipse(fx - 2.4 * L, fy + 1.1 * B, 3.1 * L, 2.6 * B, -0.22, 0, Math.PI * 2);
    ctx.ellipse(hx - 0.5 * L, hy - 0.6 * B, 2.7 * L, 2.3 * B, 0.12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(128, 136, 150, 0.25)';
    ctx.beginPath();
    ctx.moveTo(hx - 6 * L, hy + 1.2 * B);
    ctx.quadraticCurveTo((hx + fx) * 0.5, midBellyY - 1.5 * B, fx + 6 * L, fy + 1.4 * B);
    ctx.lineTo(fx + 6 * L, fy + 7 * B);
    ctx.lineTo(hx - 6 * L, hy + 7 * B);
    ctx.closePath();
    ctx.fill();
  }

  // Soft layered Style A dapple gray ring-spots (just like the Style A Dapple Gray Jumper!)
  if (hasDapples) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    for (const [t, dy, r] of [
      [0.08, -1.2, 1.4],
      [0.18, -0.3, 1.55],
      [0.14, 1.2, 1.3],
      [0.28, -1.4, 1.45],
      [0.32, 0.6, 1.5],
      [0.44, -0.5, 1.4],
      [0.54, 0.7, 1.3],
      [0.64, -0.7, 1.25],
      [0.74, 0.2, 1.2],
    ] as const) {
      const dx = hx + (fx - hx) * t;
      const py = hy + (fy - hy) * t + dy * B;
      ctx.beginPath();
      ctx.arc(dx, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Appaloosa Spotted Blanket (Lp/lp) & Full Leopard Appaloosa (Lp/Lp) coat patterns!
  if (hasAppaloosa === 'blanket' || hasAppaloosa === 'leopard') {
    const spotCol = avgLum < 60 ? '#2b2726' : shCoat;
    if (hasAppaloosa === 'leopard') {
      // Full crisp ivory coat base over body & neck with subtle belly shading
      ctx.fillStyle = '#f6f2e8';
      ctx.fillRect(hx - 14 * L, hy - 18 * B, 36 * L, 32 * B);
      ctx.fillStyle = 'rgba(130, 124, 114, 0.22)';
      ctx.beginPath();
      ctx.moveTo(hx - 6 * L, hy + 1.2 * B);
      ctx.quadraticCurveTo((hx + fx) * 0.5, midBellyY - 1.5 * B, fx + 6 * L, fy + 1.4 * B);
      ctx.lineTo(fx + 6 * L, fy + 7 * B);
      ctx.lineTo(hx - 6 * L, hy + 7 * B);
      ctx.closePath();
      ctx.fill();

      // Bold scattered leopard spots across croup, barrel, shoulder & neck
      ctx.fillStyle = spotCol;
      for (const [t, dy, rx, ry] of [
        [0.06, -1.6, 1.4, 1.1],
        [0.14, 0.5, 1.6, 1.2],
        [0.22, -1.9, 1.2, 1.0],
        [0.27, 1.3, 1.4, 1.0],
        [0.36, -0.4, 1.6, 1.2],
        [0.46, -1.7, 1.2, 1.0],
        [0.52, 1.0, 1.5, 1.1],
        [0.62, -0.6, 1.4, 1.05],
        [0.72, 0.8, 1.3, 0.95],
        [0.82, -1.2, 1.2, 0.95],
        [0.92, -0.2, 1.1, 0.85],
      ] as const) {
        const sxSpot = hx + (fx - hx) * t;
        const sySpot = hy + (fy - hy) * t + dy * B;
        ctx.beginPath();
        ctx.ellipse(sxSpot, sySpot, rx * L, ry * B, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Spotted Blanket draped cleanly across the hindquarters/croup
      ctx.fillStyle = '#f6f2e8';
      ctx.beginPath();
      ctx.ellipse(hx + 0.9 * L, hy - 1.2 * B, 5.2 * L, 4.4 * B, -0.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = spotCol;
      for (const [dxOff, dyOff, r] of [
        [-2.2, -1.8, 1.05],
        [-0.4, -2.5, 0.95],
        [1.5, -1.4, 1.15],
        [-1.3, 0.2, 1.1],
        [0.8, 0.6, 1.0],
        [2.8, -0.2, 0.9],
        [-2.6, 1.2, 0.85],
      ] as const) {
        ctx.beginPath();
        ctx.ellipse(hx + dxOff * L, hy + dyOff * B, r * L, r * 0.82 * B, 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Primitive Dun dorsal stripe along topline (Norwegian Fjord, Dun Icelandic & Dun Appaloosa!)
  if (hasDun && hasAppaloosa !== 'leopard') {
    ctx.strokeStyle = 'rgba(42, 30, 22, 0.68)';
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx - 2.4 * L, hy - 3.3 * B);
    ctx.quadraticCurveTo(midBackX, midBackY - 0.6 * B, withersX - 0.4 * L, withersY + 0.2 * B);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp Style A espresso ink outline around the unified body+neck silhouette
  buildUnifiedBodyPath();
  ctx.strokeStyle = HORSE_INK;
  ctx.lineWidth = 0.92;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 3. Near-side muscular articulated legs (merging seamlessly into shoulder & croup!)
  drawStyleALeg(
    ctx,
    nearHindX,
    nearHindHipY,
    nearHindGroundY,
    false,
    true,
    legLen,
    pNearHind,
    strideAmp,
    jumpTuck,
    gait,
    coatMid,
    hiCoat,
    shCoat,
    deepFar,
    maneMid,
    hasDarkPoints,
    socks >= 3,
    profile.feathering,
    isFoal
  );
  drawStyleALeg(
    ctx,
    nearForeX,
    nearForeHipY,
    nearForeGroundY,
    true,
    true,
    legLen,
    pNearFore,
    strideAmp,
    jumpTuck,
    gait,
    coatMid,
    hiCoat,
    shCoat,
    deepFar,
    maneMid,
    hasDarkPoints,
    socks >= 4,
    profile.feathering,
    isFoal
  );

  // Subtle Style A hand-inked anatomical muscle creases (pectoral V, shoulder line, stifle fold!)
  ctx.strokeStyle = HORSE_INK;
  ctx.lineWidth = 0.64;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.72;
  // Stifle / flank crease curving smoothly above near hind thigh
  ctx.beginPath();
  ctx.moveTo(nearHindX + 2.3 * L, nearHindHipY + 0.5 * B);
  ctx.quadraticCurveTo(nearHindX + 2.8 * L, nearHindHipY - 1.3 * B, nearHindX + 1.5 * L, nearHindHipY - 2.5 * B);
  ctx.stroke();

  // Pectoral / breast V-crease & shoulder elbow accent on front-3/4
  if (!facingAway) {
    ctx.beginPath();
    ctx.moveTo(nearForeX + 1.9 * L, nearForeHipY + 0.9 * B);
    ctx.quadraticCurveTo(nearForeX + 2.8 * L, nearForeHipY - 0.5 * B, nearForeX + 2.4 * L, nearForeHipY - 1.8 * B);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(nearForeX - 1.9 * L, nearForeHipY + 1.1 * B);
    ctx.quadraticCurveTo(nearForeX - 2.3 * L, nearForeHipY - 0.6 * B, nearForeX - 1.2 * L, nearForeHipY - 1.9 * B);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Front-3/4 layering: feathered mane & noble head sit cleanly on top of unified neck/chest;
  // Back-3/4 layering: tail drapes cleanly in front of hindquarters!
  if (facingAway) {
    drawTail();
  } else {
    drawMane();
    drawHead();
  }

  // 4. Un-Sheared 3D Straddling Style A Rider, Sculpted Saddle, Bridle Reins & Boots!
  if (riderOverlay) {
    const { discipline, jerseyHex } = riderOverlay;
    const isRacing = discipline === 'racing';
    const isDressage = discipline === 'dressage';
    const isJumping = discipline === 'jumping';

    // Anchor saddle directly on the sloped 3D back line
    const backT = isRacing ? 0.6 : 0.48;
    const padX = hx + (fx - hx) * backT;
    const padY = hy + (fy - hy) * backT - 2.4 * B;
    const backSlope = Math.atan2(fy - hy, fx - hx) * 0.52;

    // Far-side rider boot subtly peeking past the far side of the barrel (3D straddle cue)
    if (!facingAway) {
      ctx.strokeStyle = '#18181d';
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(padX + 2.1, padY + 4.4);
      ctx.lineTo(padX + 2.4, padY + 7.1);
      ctx.stroke();
    }

    // Shaped Style A quilted saddle pad following the 3D back slope
    ctx.save();
    ctx.translate(padX, padY);
    ctx.rotate(backSlope);
    ctx.fillStyle = isRacing
      ? jerseyHex
      : isDressage || isJumping
        ? '#faf9f5'
        : '#d6c39c';
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.roundRect(-4.6, -0.7, 9.2, 5.8, 1.9);
    ctx.fill();
    ctx.stroke();

    // Inner colored trim border (gold for racing silks, navy piping for show jumping/dressage!)
    ctx.strokeStyle = isRacing ? '#f5cf47' : isJumping ? '#334a6e' : '#64748b';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.roundRect(-3.8, -0.1, 7.6, 4.6, 1.3);
    ctx.stroke();

    // Leather girth strap wrapping cleanly underneath the barrel
    ctx.strokeStyle = '#2d1a10';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(1.2, 4.1);
    ctx.lineTo(1.4, 7.4);
    ctx.stroke();

    // Sculpted 3D Leather Saddle (pommel, deep seat, cantle & knee flap)
    const saddleHex = isDressage ? '#25262b' : '#7b4322';
    ctx.fillStyle = saddleHex;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-4.1, -1.7);
    ctx.quadraticCurveTo(-0.3, 0.45, 3.8, -1.4);
    ctx.quadraticCurveTo(4.4, 1.9, 1.6, 3.1);
    ctx.lineTo(-2.9, 2.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = celTintHex(saddleHex, 30);
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.moveTo(-2.4, -0.45);
    ctx.quadraticCurveTo(0, 0.85, 2.6, -0.35);
    ctx.stroke();
    ctx.restore();

    // Rider seat & posture
    const seatX = padX + (isRacing ? 0.9 : -0.2);
    const seatY = padY - (isRacing ? 2.4 : isJumping ? 1.0 + jumpTuck * 1.5 : 0.65);
    const torsoLean = isRacing
      ? 0.78
      : isJumping
        ? 0.34 + jumpTuck * 0.26
        : isDressage
          ? 0.05
          : 0.14;

    const kneeRx = seatX + (isRacing ? 3.5 : 2.7);
    const kneeRy = seatY + (isRacing ? 1.4 : 3.0);
    const footRx = seatX + (isRacing ? 1.2 : 1.0);
    const footRy = seatY + (isRacing ? 4.4 : 7.1);

    // Sculpted white/tan riding breeches with dark ink contour
    const breechesCol = isDressage || isJumping || isRacing ? '#f8f5ec' : '#637355';
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 4.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(seatX - 0.5, seatY + 0.5);
    ctx.lineTo(kneeRx, kneeRy);
    ctx.stroke();
    ctx.strokeStyle = breechesCol;
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    ctx.moveTo(seatX - 0.5, seatY + 0.5);
    ctx.lineTo(kneeRx, kneeRy);
    ctx.stroke();

    // Glossy tall riding boot + heel + silver stirrup
    const bootCol = discipline === 'trail' ? '#5c3822' : '#1b1c22';
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(kneeRx, kneeRy);
    ctx.lineTo(footRx, footRy);
    ctx.lineTo(footRx + 1.9, footRy + 0.1);
    ctx.stroke();
    ctx.strokeStyle = bootCol;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(kneeRx, kneeRy);
    ctx.lineTo(footRx, footRy);
    ctx.lineTo(footRx + 1.9, footRy + 0.1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(kneeRx + 0.45, kneeRy + 0.5);
    ctx.lineTo(footRx + 0.55, footRy - 0.5);
    ctx.stroke();

    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.moveTo(seatX + 1.0, seatY + 1.0);
    ctx.lineTo(footRx + 0.45, footRy);
    ctx.stroke();

    // Rider upper body & taut leather reins to bit
    const shoulderX = seatX + Math.sin(torsoLean) * 7.6;
    const shoulderY = seatY - Math.cos(torsoLean) * 7.6;
    const handX = shoulderX + (isRacing ? 3.9 : 3.7);
    const handY = shoulderY + (isRacing ? 2.4 : 3.2);

    ctx.strokeStyle = '#331e12';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(bitX, bitY);
    ctx.quadraticCurveTo((bitX + handX) * 0.5, Math.max(bitY, handY) + 0.9, handX, handY);
    ctx.stroke();

    const coatColor = isDressage ? '#21293b' : jerseyHex;
    const coatHi = celTintHex(coatColor, 30);
    const coatSh = celTintHex(coatColor, -32);

    // Far-side sleeve behind torso
    ctx.strokeStyle = coatSh;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shoulderX + 1.3, shoulderY + 0.5);
    ctx.lineTo(handX + 0.6, handY - 0.3);
    ctx.stroke();

    // Sculpted 2-tone cel-shaded jacket / racing silks torso
    ctx.save();
    ctx.translate(seatX, seatY);
    ctx.rotate(torsoLean);
    ctx.fillStyle = coatColor;
    ctx.beginPath();
    ctx.roundRect(-2.85, -8.5, 5.7, 9.0, 2.2);
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = coatHi;
    ctx.fillRect(0.35, -8.6, 2.7, 9.2);
    ctx.fillStyle = coatSh;
    ctx.fillRect(-3.0, -8.6, 2.2, 9.2);
    if (isRacing) {
      ctx.fillStyle = '#f8d24c';
      ctx.fillRect(-2.8, -5.4, 5.6, 1.9);
    } else if (isDressage || isJumping) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0.2, -8.4);
      ctx.lineTo(2.4, -8.4);
      ctx.lineTo(1.4, -5.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.roundRect(-2.85, -8.5, 5.7, 9.0, 2.2);
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.88;
    ctx.stroke();
    ctx.restore();

    // Near arm & gloved hand holding reins (outlined cleanly like Style A!)
    const elbowX = shoulderX + 1.4;
    const elbowY = shoulderY + 3.2;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(shoulderX - 0.25, shoulderY + 0.8);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.strokeStyle = coatHi;
    ctx.lineWidth = 1.95;
    ctx.beginPath();
    ctx.moveTo(shoulderX - 0.25, shoulderY + 0.8);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();

    ctx.fillStyle = isRacing ? '#f6d5b8' : '#241e1b';
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.arc(handX, handY, 0.98, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rider Head & Sleek Style A Riding Helmet / Jockey Silk Cap
    const headX = shoulderX + Math.sin(torsoLean) * 2.55 + 0.35;
    const headY = shoulderY - Math.cos(torsoLean) * 2.55 - 0.55;

    ctx.fillStyle = '#f2caa6';
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.arc(headX + 0.35, headY + 0.55, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hair bun tucked at nape
    ctx.fillStyle = '#5a361e';
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(headX - 1.95, headY + 0.75, 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Sleek riding helmet dome + brim + specular sheen
    const helmCol = isRacing ? jerseyHex : '#1f222b';
    ctx.fillStyle = helmCol;
    ctx.strokeStyle = HORSE_INK;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(headX, headY - 0.3, 2.85, Math.PI * 0.94, Math.PI * 2.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (isRacing) {
      ctx.strokeStyle = '#f8d24c';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(headX, headY - 0.3, 2.15, Math.PI * 1.22, Math.PI * 1.78);
      ctx.stroke();
    }

    ctx.strokeStyle = isRacing ? '#f8d24c' : '#181a22';
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(headX + 1.85, headY - 0.25);
    ctx.lineTo(headX + 4.1, headY + 0.15);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(headX - 0.4, headY - 1.85, 1.2, 0.55, -0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Project a continuous world coordinate (wx, wy) in [0..size] to isometric screen pixels,
 * bilinearly interpolating terrain elevation smoothly across slopes.
 */
export function entityPosToIso(
  wx: number,
  wy: number,
  world: WorldState,
  rotation: Rotation
): ScreenPoint {
  const { size, heights } = world;
  const cx = Math.max(0, Math.min(size - 0.001, wx));
  const cy = Math.max(0, Math.min(size - 0.001, wy));
  const tx = Math.floor(cx);
  const ty = Math.floor(cy);
  const fx = cx - tx;
  const fy = cy - ty;

  const h00 = heights[ty][tx];
  const h10 = heights[ty][tx + 1];
  const h01 = heights[ty + 1][tx];
  const h11 = heights[ty + 1][tx + 1];
  const z =
    h00 * (1 - fx) * (1 - fy) +
    h10 * fx * (1 - fy) +
    h01 * (1 - fx) * fy +
    h11 * fx * fy;

  return vertexToIso(cx, cy, z, rotation, size);
}

/**
 * Draw a crisp Style A (Sculpted Cozy Vector) isometric horse with Mendelian coat genetics,
 * breed silhouette traits, 2-segment articulated legs, 4-way 3/4 poses, and smooth gait animations.
 */
export interface EntityTurnState {
  prevFacing: Rotation;
  turnProgress: number;
  turnDir: number;
}

export function drawHorseSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  horse: Horse,
  cameraRotation: Rotation,
  isSelected: boolean,
  scale = 1,
  renderAnimPhase?: number,
  turnState?: EntityTurnState
): void {
  const { appearance, gait } = horse;
  const animPhase = renderAnimPhase ?? horse.animPhase;
  // 4-Direction with Head-Lead Pivot Turn Transitions (clean 3/4 silhouettes, no foreshortening)
  const pivot =
    turnState && turnState.turnProgress < 0.999
      ? computeHorseTurnPivot(turnState.prevFacing, horse.facing, turnState.turnProgress, cameraRotation)
      : computeHorseTurnPivot(horse.facing, horse.facing, 1, cameraRotation);
  const flipX = pivot.flipX;
  const facingAway = pivot.facingAway;
  const profile = BREED_VISUAL_PROFILES[horse.breed] ?? BREED_VISUAL_PROFILES.warmblood;
  const isFoal = horse.lifeStage === 'foal';

  const isPortrait = scale > 1.1;
  const breedScale = profile.scaleMult ?? 1.0;

  const mounted = !isPortrait ? horse.mountedRider ?? null : null;
  const jumpArc = mounted ? (horse.jumpArc ?? 0) : 0;

  // Frame-by-Frame Illustrated Horse Sprite Sheet (8/8 Walk & Trot + Coat-Genetics Mask Shader!)
  const frameName = selectHorseLocomotionFrame(gait, animPhase, facingAway, jumpArc);
  const illusHorse = getGeneticsIllustratedHorseSprite(frameName, horse);

  // Illustrated horses render at unified 1.0x world scale (~37 px warmblood vs 30.6 px staff & 42 px barn);
  // keep legacy 1.22x boost only for the procedural vector fallback!
  const worldScale = isPortrait
    ? scale * Math.min(1.03, breedScale)
    : illusHorse
      ? scale * breedScale
      : scale * 1.22 * breedScale;
  const effectiveScale = isFoal
    ? worldScale * 0.74
    : horse.lifeStage === 'yearling'
      ? worldScale * 0.87
      : worldScale;

  const isoDepth = isPortrait ? 0.35 : 1.0;
  const shadowAngle = (facingAway ? -0.4636 : 0.4636) * isoDepth;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(effectiveScale, effectiveScale);
  if (Math.abs(pivot.bankAngle) > 0.001) {
    ctx.rotate(pivot.bankAngle);
  }
  ctx.scale(flipX * pivot.pivotScaleX, 1);

  // Directional 2:1 isometric ground shadow & selection ring
  if (isSelected) {
    ctx.strokeStyle = '#f0cf73';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.ellipse(0, 0.8, illusHorse ? 13.0 : 14.5, illusHorse ? 5.6 : 6.4, shadowAngle, 0, Math.PI * 2);
    ctx.stroke();
  }
  const isSleeping = gait === 'sleep';
  ctx.fillStyle = isSleeping ? 'rgba(42, 46, 24, 0.27)' : 'rgba(42, 46, 24, 0.21)';
  ctx.beginPath();
  ctx.ellipse(
    isSleeping ? 0.6 : 1.4,
    isSleeping ? 1.8 : 1.1,
    (illusHorse ? 11.4 : 13.0) * profile.bodyLen * (isSleeping ? 1.18 : 1),
    (illusHorse ? 4.4 : 5.0) * (isSleeping ? 1.32 : 1),
    shadowAngle,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (illusHorse) {
    const jumpSin = jumpArc > 0 ? Math.sin(jumpArc * Math.PI) : 0;
    const isJumpSprite =
      frameName.startsWith('horse_jump_') || frameName.startsWith('horse_back_jump_');
    const jumpLift = jumpSin * (isJumpSprite ? 13.5 : 15.5);
    const jumpPitch =
      jumpArc > 0 ? Math.cos(jumpArc * Math.PI) * (isJumpSprite ? -0.025 : -0.14) : 0;
    // Subtle organic bob — zero bob on sleeping/grazing/hay-eating/jumping so grounded hooves stay rock-steady
    const strideBob =
      jumpArc > 0.05 || gait === 'sleep' || gait === 'graze' || gait === 'eat_hay'
        ? 0
        : gait === 'canter'
          ? Math.abs(Math.sin(animPhase * 2)) * 0.38
          : gait === 'trot'
            ? Math.abs(Math.sin(animPhase * 2)) * 0.45
            : gait === 'walk'
              ? Math.abs(Math.sin(animPhase * 2)) * 0.22
              : Math.sin(animPhase) * 0.2;
    const hw = illusHorse.logicalW * 0.88;
    const hh = illusHorse.logicalH * 0.88;
    const drawX = -hw * illusHorse.anchorX;
    const drawY = -hh * illusHorse.anchorY - strideBob + 2;

    ctx.save();
    if (jumpLift > 0.01) ctx.translate(0, -jumpLift);
    if (Math.abs(jumpPitch) > 0.002) {
      ctx.translate(0, -14);
      ctx.rotate(jumpPitch);
      ctx.translate(0, 14);
    }
    ctx.drawImage(illusHorse.canvas, drawX, drawY, hw, hh);
    if (mounted) {
      const anchors = HORSE_RIDER_FRAME_ANCHORS[frameName] ?? {
        seatU: facingAway ? 0.57 : 0.48,
        seatV: facingAway ? 0.32 : 0.28,
        bitU: facingAway ? 0.86 : 0.9,
        bitV: facingAway ? 0.22 : 0.3,
      };
      drawStorybookRiderOverlay(ctx, {
        seatX: drawX + hw * anchors.seatU,
        seatY: drawY + hh * anchors.seatV,
        bitX: drawX + hw * anchors.bitU,
        bitY: drawY + hh * anchors.bitV,
        tiltRad: anchors.tiltRad,
        discipline: mounted.discipline,
        jerseyHex: mounted.jerseyHex,
        facingAway,
        jumpArc,
        animPhase,
      });
    }
    ctx.restore();
  } else {
    drawSculptedHorseAndRider(ctx, {
      bodyHex: appearance.bodyHex,
      maneHex: appearance.maneHex,
      muzzleHex: appearance.muzzleHex,
      hasBlaze: appearance.hasBlaze,
      hasPinto: appearance.hasPinto,
      hasDapples: appearance.hasDapples,
      hasAppaloosa: appearance.hasAppaloosa,
      hasDun: appearance.hasDun,
      socks: appearance.socks,
      profile,
      isFoal,
      gait,
      animPhase,
      facingAway,
      jumpArc,
      hasHalter: Boolean(horse.leadByStaffId),
      hasBridle: Boolean(mounted),
      isoDepth,
      headTurnLead: pivot.headTurnLead,
      riderOverlay: mounted
        ? {
            discipline: mounted.discipline,
            jerseyHex: mounted.jerseyHex,
          }
        : undefined,
    });
  }

  ctx.restore();

  // Floating Storybook parchment status medallion if horse needs attention or is on stall rest
  if (scale === 1) {
    let alertKind: 'vet' | 'rest' | 'feed' | 'hoof' | null = null;
    if (horse.condition !== 'healthy') alertKind = 'vet';
    else if ((horse.restDaysRemaining ?? 0) > 0) alertKind = 'rest';
    else if (horse.needs.hunger < 32 || horse.needs.thirst < 32) alertKind = 'feed';
    else if (horse.needs.hooves < 32) alertKind = 'hoof';

    if (alertKind) {
      drawStorybookAlertBadge(ctx, sx, sy - 33, alertKind);
    }
  }
}

/**
 * Draw a crisp circular warm-parchment Storybook medallion badge (`#f6eedb` fill, `#403226` sepia
 * border & tailored hand-inked symbol) in place of raw OS emojis above horses and staff.
 */
function drawStorybookAlertBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: 'vet' | 'rest' | 'feed' | 'hoof'
): void {
  const ink = STORYBOOK_INK_PRIMARY;
  ctx.save();
  ctx.translate(x, y);

  // Soft warm shadow + parchment medallion disc
  ctx.fillStyle = 'rgba(42, 32, 22, 0.24)';
  ctx.beginPath();
  ctx.arc(0.6, 1.1, 6.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f6eedb';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.arc(0, 0, 6.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (kind === 'vet') {
    // Classic red veterinary cross
    ctx.fillStyle = '#b93f37';
    ctx.fillRect(-1.4, -3.6, 2.8, 7.2);
    ctx.fillRect(-3.6, -1.4, 7.2, 2.8);
  } else if (kind === 'rest') {
    // Warm amber crescent moon for stall rest
    ctx.fillStyle = '#5a7394';
    ctx.beginPath();
    ctx.arc(-0.4, 0, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f6eedb';
    ctx.beginPath();
    ctx.arc(1.2, -0.8, 2.7, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'feed') {
    // Golden hay/wheat sheaf sprig
    ctx.strokeStyle = '#9c7126';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, 3.6);
    ctx.lineTo(0, -3.4);
    ctx.stroke();
    ctx.fillStyle = '#d4a33d';
    for (const dy of [-2.4, -0.4, 1.4]) {
      ctx.beginPath();
      ctx.ellipse(-1.8, dy, 1.4, 0.85, -0.45, 0, Math.PI * 2);
      ctx.ellipse(1.8, dy, 1.4, 0.85, 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Wrought-iron horseshoe U for farrier attention
    ctx.strokeStyle = '#564c44';
    ctx.lineWidth = 1.75;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0.4, 3.1, Math.PI * 0.82, Math.PI * 2.18, true);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw a braided leather lead rope connecting a Stablehand or Trainer's hand to a horse's halter.
 */
export function drawLeadRope(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  staff: StaffMember,
  horse: Horse,
  rot: Rotation,
  staffPos?: { x: number; y: number },
  horsePos?: { x: number; y: number }
): void {
  const sxWorld = staffPos ? staffPos.x : staff.x;
  const syWorld = staffPos ? staffPos.y : staff.y;
  const hxWorld = horsePos ? horsePos.x : horse.x;
  const hyWorld = horsePos ? horsePos.y : horse.y;
  // Only render the lead rope once the handler is actually beside the horse
  if (Math.hypot(sxWorld - hxWorld, syWorld - hyWorld) > 2.6) return;
  const sPt = entityPosToIso(sxWorld, syWorld, world, rot);
  const hPt = entityPosToIso(hxWorld, hyWorld, world, rot);

  const handX = sPt.sx;
  const handY = sPt.sy - 10;
  const dx = handX - hPt.sx;
  const dy = handY - hPt.sy;
  const dist = Math.hypot(dx, dy) || 1;
  const scale = horse.lifeStage === 'foal' ? 0.72 : 1;
  const halterX = hPt.sx + (dx / dist) * (8 * scale);
  const halterY = hPt.sy - 16.5 * scale;

  const midX = (handX + halterX) / 2;
  const sag = Math.min(7, Math.max(2.5, dist * 0.14));
  const midY = (handY + halterY) / 2 + sag;

  ctx.save();
  ctx.lineCap = 'round';
  // Shadow/dark leather core
  ctx.strokeStyle = '#5c3317';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(handX, handY);
  ctx.quadraticCurveTo(midX, midY, halterX, halterY);
  ctx.stroke();

  // Warm braided highlight
  ctx.strokeStyle = '#d9ad6c';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(handX, handY - 0.4);
  ctx.quadraticCurveTo(midX, midY - 0.4, halterX, halterY - 0.4);
  ctx.stroke();

  // Brass clip at halter
  ctx.fillStyle = '#f2cc59';
  ctx.beginPath();
  ctx.arc(halterX, halterY, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ---------------- Style A: Articulated Staff & Guest Characters ---------------- */

const SKIN_TONES = ['#f3caa6', '#e6b38a', '#c98e63', '#9d6642', '#f7d8bc'];
const HAIR_TONES = ['#3b2416', '#6b4226', '#c28b42', '#1f1c1c', '#8f4726'];

function hashStringId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

const entityLastDirCache = new Map<string, { flipX: number; facingAway: boolean }>();

function getScreenWalkDir(
  curX: number,
  curY: number,
  path: { x: number; y: number }[],
  rot: Rotation,
  entityKey?: string
): { flipX: number; facingAway: boolean } {
  const cacheKey = entityKey ? `${entityKey}:${rot}` : '';
  if (!path || path.length === 0) {
    if (cacheKey) {
      const cached = entityLastDirCache.get(cacheKey);
      if (cached) return cached;
    }
    return { flipX: 1, facingAway: false };
  }
  const wp = path[0];
  const dx = wp.x + 0.5 - curX;
  const dy = wp.y + 0.5 - curY;
  // If we're practically on top of waypoint 0 and there's a next waypoint, look ahead so heading never jitters
  let effDx = dx;
  let effDy = dy;
  if (Math.hypot(dx, dy) < 0.08 && path.length > 1) {
    effDx = path[1].x + 0.5 - curX;
    effDy = path[1].y + 0.5 - curY;
  }
  let facing: Rotation = 1;
  if (Math.abs(effDx) >= Math.abs(effDy)) {
    facing = effDx >= 0 ? 1 : 3;
  } else {
    facing = effDy >= 0 ? 2 : 0;
  }
  const viewFacing = (((facing - rot) % 4) + 4) % 4;
  const dir = {
    flipX: viewFacing === 0 || viewFacing === 1 ? 1 : -1,
    facingAway: viewFacing === 0 || viewFacing === 3,
  };
  if (cacheKey) {
    if (entityLastDirCache.size > 400) entityLastDirCache.clear();
    entityLastDirCache.set(cacheKey, dir);
  }
  return dir;
}

type StyleAPersonTool =
  | 'none'
  | 'pitchfork'
  | 'brush'
  | 'vet_kit'
  | 'hammer'
  | 'watering_can'
  | 'crop'
  | 'treat_bag'
  | 'camera';

interface StyleAPersonOptions {
  id: string;
  shirtHex: string;
  pantsHex: string;
  bootHex: string;
  walking: boolean;
  working?: boolean;
  animPhase: number;
  flipX: number;
  facingAway: boolean;
  headwear: 'cap' | 'helmet' | 'trail_hat' | 'none';
  hatHex: string;
  accent?: 'vet_cross' | 'farrier_apron' | 'trainer_collar' | 'vest' | 'none';
  tool?: StyleAPersonTool;
  seated?: boolean;
}

function drawStyleAPerson(ctx: CanvasRenderingContext2D, opts: StyleAPersonOptions): void {
  const {
    id,
    shirtHex,
    pantsHex,
    bootHex,
    walking,
    working = false,
    animPhase,
    flipX,
    facingAway,
    headwear,
    hatHex,
    accent = 'none',
    tool = 'none',
    seated = false,
  } = opts;

  const h = hashStringId(id);
  const skinHex = SKIN_TONES[h % SKIN_TONES.length];
  const hairHex = HAIR_TONES[(h >> 3) % HAIR_TONES.length];
  const shirtRamp = styleACelRamp(shirtHex);
  const pantsRamp = styleACelRamp(pantsHex);
  const bootRamp = styleACelRamp(bootHex);
  const hatRamp = styleACelRamp(hatHex);

  const stride = walking && !seated ? Math.sin(animPhase) * 3.1 : 0;
  const kneeLiftNear = walking && !seated ? Math.max(0, Math.cos(animPhase)) * 1.1 : 0;
  const kneeLiftFar = walking && !seated ? Math.max(0, -Math.cos(animPhase)) * 1.1 : 0;
  const workWave = working && !seated ? Math.sin(animPhase * 2.2) : 0;
  const armSwing =
    seated
      ? 3.4
      : working
        ? 2.2 + workWave * 2.3
        : walking
          ? Math.sin(animPhase) * 2.5
          : Math.sin(animPhase * 0.5) * 0.25;
  const bob =
    seated
      ? 0
      : walking
        ? Math.abs(Math.sin(animPhase)) * -1.0
        : working
          ? Math.abs(workWave) * -0.55
          : Math.sin(animPhase * 0.55) * 0.16;

  ctx.save();
  // Taller, natural storybook human proportions (~25-26px tall, ~1:6 head-to-body ratio)
  ctx.scale(flipX * (seated ? 1.02 : 1.04), seated ? 1.04 : 1.13);
  ctx.translate(0, bob);

  // Seamless 2-pass continuous arm helper (single outer contour + inner sleeve fill, zero elbow ring!)
  const drawContinuousArm = (
    sx: number,
    sy: number,
    ex: number,
    ey: number,
    hx: number,
    hy: number,
    innerWidth: number,
    sleeveCol: string,
    sleeveHiCol: string | null,
    handCol: string
  ) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Pass 1: single unified fine sepia ink silhouette (~0.48px border per side)
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = innerWidth + 0.95;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    // Pass 2: continuous inner sleeve fill
    ctx.strokeStyle = sleeveCol;
    ctx.lineWidth = innerWidth;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    // Subtle sunlit upper-sleeve highlight (no joint border)
    if (sleeveHiCol) {
      ctx.strokeStyle = sleeveHiCol;
      ctx.lineWidth = innerWidth * 0.45;
      ctx.beginPath();
      ctx.moveTo(sx - 0.35, sy);
      ctx.lineTo(ex - 0.25, ey);
      ctx.stroke();
    }
    // Clean proportional hand
    ctx.fillStyle = handCol;
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.arc(hx, hy, 0.98, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };

  // Seamless 2-pass continuous leg + boot helper (zero knee or ankle border rings!)
  const drawContinuousLeg = (
    hipX: number,
    hipY: number,
    kneeX: number,
    kneeY: number,
    ankleX: number,
    ankleY: number,
    pantsCol: string,
    bootCol: string,
    isNear: boolean
  ) => {
    const toeX = ankleX + 1.65;
    const toeY = ankleY + 0.18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Pass 1: single unified outer silhouette from hip -> knee -> ankle -> toe
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(ankleX, ankleY);
    ctx.lineTo(toeX, toeY);
    ctx.stroke();

    // Pass 2a: inner breeches / trousers fill (hip -> knee)
    ctx.strokeStyle = pantsCol;
    ctx.lineWidth = 2.45;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.stroke();

    // Pass 2b: inner riding/work boot shaft + foot fill (knee -> ankle -> toe)
    const bootTopX = kneeX + (ankleX - kneeX) * 0.08;
    const bootTopY = kneeY + (ankleY - kneeY) * 0.08;
    ctx.strokeStyle = bootCol;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(bootTopX, bootTopY);
    ctx.lineTo(ankleX, ankleY);
    ctx.lineTo(toeX, toeY);
    ctx.stroke();

    // Subtle leather gloss glint on near boot
    if (isNear) {
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.28)';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.moveTo(bootTopX + 0.25, bootTopY + 0.45);
      ctx.lineTo(ankleX + 0.2, ankleY - 0.45);
      ctx.stroke();
    }
  };

  // 1. Far arm (seamless 2-pass continuous arm, shaded deeper for 3D depth)
  const farShoulderX = 2.0;
  const farShoulderY = -15.3;
  const farElbowX = seated ? 3.8 : 2.3 - armSwing * 0.4;
  const farElbowY = seated ? -13.0 : -12.6;
  const farHandX = seated ? 5.6 : 2.6 - armSwing * 0.85;
  const farHandY = seated ? -12.0 : working ? -11.4 - workWave * 0.8 : -10.0;
  drawContinuousArm(
    farShoulderX,
    farShoulderY,
    farElbowX,
    farElbowY,
    farHandX,
    farHandY,
    1.95,
    shirtRamp.shadow,
    null,
    shadeHex(skinHex, -16)
  );

  // 2. Seamless 2-pass Style A legs + tall riding/work boots
  if (!seated) {
    const drawStandingLeg = (hipX: number, swing: number, lift: number, isNear: boolean) => {
      const hipY = -8.5;
      const kneeX = hipX + swing * 0.52 + (swing > 0 ? 0.65 : 0.15);
      const kneeY = -4.5 - lift * 0.5;
      const ankleX = hipX + swing;
      const ankleY = (isNear ? -0.9 : -1.55) - lift;
      drawContinuousLeg(
        hipX,
        hipY,
        kneeX,
        kneeY,
        ankleX,
        ankleY,
        isNear ? pantsRamp.base : pantsRamp.shadow,
        isNear ? bootRamp.base : bootRamp.deep,
        isNear
      );
    };
    drawStandingLeg(1.2, -stride, kneeLiftFar, false);
    drawStandingLeg(-1.15, stride, kneeLiftNear, true);
  } else {
    // Seated breeches + tall boot resting on tractor footplate
    drawContinuousLeg(-0.6, -8.4, 3.3, -7.2, 3.8, -3.7, pantsRamp.base, bootRamp.base, true);
  }

  // 3. Sculpted tapered Style A jacket / shirt torso (bezier contour with waist taper)
  ctx.beginPath();
  ctx.moveTo(-3.8, -15.8);
  ctx.quadraticCurveTo(0, -16.7, 3.6, -15.6);
  ctx.quadraticCurveTo(4.1, -12.0, 3.4, -8.2);
  ctx.quadraticCurveTo(0, -7.5, -3.6, -8.2);
  ctx.quadraticCurveTo(-4.3, -12.0, -3.8, -15.8);
  ctx.closePath();
  ctx.fillStyle = shirtRamp.base;
  ctx.fill();

  // Cel-shaded highlight & shadow bands clipped inside torso
  ctx.save();
  ctx.clip();
  ctx.fillStyle = shirtRamp.hi;
  ctx.beginPath();
  ctx.ellipse(-2.0, -13.2, 2.8, 4.8, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shirtRamp.shadow;
  ctx.beginPath();
  ctx.ellipse(2.8, -11.4, 2.4, 5.2, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp fine warm sepia outer torso contour
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = 0.68;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-3.8, -15.8);
  ctx.quadraticCurveTo(0, -16.7, 3.6, -15.6);
  ctx.quadraticCurveTo(4.1, -12.0, 3.4, -8.2);
  ctx.quadraticCurveTo(0, -7.5, -3.6, -8.2);
  ctx.quadraticCurveTo(-4.3, -12.0, -3.8, -15.8);
  ctx.closePath();
  ctx.stroke();

  // Flowing white Vet lab coat lower skirt hem extending to mid-thigh
  if (accent === 'vet_cross' && !seated) {
    ctx.fillStyle = '#f5f2e9';
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.62;
    ctx.beginPath();
    ctx.moveTo(-3.4, -8.6);
    ctx.lineTo(3.2, -8.6);
    ctx.lineTo(3.8, -5.0);
    ctx.quadraticCurveTo(0, -4.4, -3.9, -5.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Leather belt & brass buckle at waist
  ctx.fillStyle = '#332216';
  ctx.fillRect(-3.3, -9.15, 6.6, 1.25);
  ctx.fillStyle = '#e8c151';
  ctx.fillRect(0.2, -9.05, 1.25, 1.05);

  // Role / archetype tailored accents
  if (accent === 'vet_cross') {
    ctx.fillStyle = '#d93838';
    ctx.fillRect(-0.5, -14.3, 1.7, 4.2);
    ctx.fillRect(-1.75, -13.05, 4.2, 1.7);
    ctx.strokeStyle = '#2d3a47';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0.4, -15.4, 2.15, 0.2, Math.PI - 0.2);
    ctx.stroke();
  } else if (accent === 'farrier_apron') {
    ctx.fillStyle = '#8c5a32';
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.roundRect(-3.0, -13.0, 6.0, 6.5, 1.3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8c151';
    ctx.fillRect(-0.7, -9.15, 1.4, 1.15);
  } else if (accent === 'trainer_collar') {
    // Crisp white show-coat stock tie & lapel crease (matching Style A reference rider)
    ctx.fillStyle = '#fbf8f0';
    ctx.strokeStyle = STYLE_A_INK_INNER;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-0.6, -16.0);
    ctx.lineTo(1.85, -15.9);
    ctx.lineTo(0.75, -12.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (accent === 'vest') {
    ctx.fillStyle = shirtRamp.deep;
    ctx.strokeStyle = STYLE_A_INK_INNER;
    ctx.lineWidth = 0.55;
    ctx.fillRect(-3.3, -15.4, 1.95, 6.4);
    ctx.fillRect(1.45, -15.4, 1.95, 6.4);
    ctx.beginPath();
    ctx.moveTo(-1.35, -15.4);
    ctx.lineTo(-1.35, -9.0);
    ctx.moveTo(1.45, -15.4);
    ctx.lineTo(1.45, -9.0);
    ctx.stroke();
  }

  // 4. Near seamless 2-pass arm + animated handheld role tool
  const nearShoulderX = -2.25;
  const nearShoulderY = -15.15;
  const nearElbowX = seated ? 0.5 : -2.15 + armSwing * 0.5;
  const nearElbowY = seated ? -12.2 : working ? -12.6 - workWave * 0.5 : -12.2;
  const handX = seated ? 3.8 : -1.25 + armSwing;
  const handY = seated ? -11.6 : working ? -11.4 + workWave * 1.4 : -9.6;

  // Draw sleeve without hand yet if holding a tool behind hand, then tool, then hand cleanly on top
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(nearShoulderX, nearShoulderY);
  ctx.lineTo(nearElbowX, nearElbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
  ctx.strokeStyle = shirtRamp.base;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(nearShoulderX, nearShoulderY);
  ctx.lineTo(nearElbowX, nearElbowY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
  ctx.strokeStyle = shirtRamp.hi;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(nearShoulderX - 0.35, nearShoulderY);
  ctx.lineTo(nearElbowX - 0.25, nearElbowY);
  ctx.stroke();

  // Handheld Role Tool attached directly to near hand socket
  if (!seated && tool !== 'none') {
    ctx.save();
    ctx.translate(handX, handY);
    const toolTilt = working ? workWave * 0.45 : walking ? Math.sin(animPhase) * 0.14 : 0;
    ctx.rotate(toolTilt);

    if (tool === 'pitchfork') {
      // Wooden pitchfork shaft + 3 forged iron tines
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.5, -5.5);
      ctx.lineTo(4.2, 6.2);
      ctx.stroke();
      ctx.strokeStyle = '#a87743';
      ctx.lineWidth = 1.05;
      ctx.stroke();
      // Iron tines
      ctx.strokeStyle = '#2d3238';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(2.6, 5.4);
      ctx.lineTo(5.8, 5.4);
      ctx.moveTo(2.8, 5.4);
      ctx.lineTo(3.4, 8.6);
      ctx.moveTo(4.2, 5.4);
      ctx.lineTo(4.8, 8.8);
      ctx.moveTo(5.6, 5.4);
      ctx.lineTo(6.2, 8.6);
      ctx.stroke();
    } else if (tool === 'brush') {
      ctx.fillStyle = '#b57b42';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.ellipse(2.2, 0.2, 2.2, 1.15, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (tool === 'vet_kit') {
      ctx.fillStyle = '#f5f2ea';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.roundRect(-0.8, 0.2, 4.5, 3.5, 0.75);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d93838';
      ctx.fillRect(1.05, 0.85, 0.85, 2.15);
      ctx.fillRect(0.4, 1.5, 2.15, 0.85);
    } else if (tool === 'hammer') {
      ctx.strokeStyle = '#8f5d32';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(0, 1.5);
      ctx.lineTo(3.8, -3.5);
      ctx.stroke();
      ctx.fillStyle = '#3b424a';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.roundRect(2.1, -5.0, 3.3, 1.8, 0.45);
      ctx.fill();
      ctx.stroke();
    } else if (tool === 'watering_can') {
      ctx.fillStyle = '#4f9c5b';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.roundRect(-0.5, 0, 4.1, 3.3, 0.75);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#4f9c5b';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(3.4, 2.3);
      ctx.lineTo(6.0, 0.6);
      ctx.stroke();
    } else if (tool === 'crop') {
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0.5);
      ctx.lineTo(6.0, -3.8);
      ctx.stroke();
    } else if (tool === 'treat_bag') {
      ctx.fillStyle = '#d6a465';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.roundRect(-0.8, 0.2, 3.3, 3.7, 0.65);
      ctx.fill();
      ctx.stroke();
      // Carrot top peeking out
      ctx.fillStyle = '#4e963d';
      ctx.fillRect(0.3, -0.95, 1.25, 1.15);
    } else if (tool === 'camera') {
      ctx.fillStyle = '#2d3138';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.roundRect(-0.2, -0.8, 3.5, 2.3, 0.55);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#92c7e0';
      ctx.beginPath();
      ctx.arc(1.65, 0.35, 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.fillStyle = skinHex;
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.arc(handX, handY, 1.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 5. Sleek Proportional Style A Head, Hair & Headwear
  const headY = -19.8;
  // Back hair bun / volume
  ctx.fillStyle = hairHex;
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.arc(-1.15, headY + 0.35, 2.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm cel-shaded face
  const faceGrad = ctx.createRadialGradient(0.9, headY - 0.7, 0.4, 0.2, headY, 3.2);
  faceGrad.addColorStop(0, shadeHex(skinHex, 15));
  faceGrad.addColorStop(0.7, skinHex);
  faceGrad.addColorStop(1, shadeHex(skinHex, -16));
  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = STYLE_A_INK_OUTER;
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.ellipse(0.25, headY, 2.95, 3.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (facingAway) {
    ctx.fillStyle = hairHex;
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.72;
    ctx.beginPath();
    ctx.arc(0, headY, 2.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Crisp expressive eyes
    ctx.fillStyle = STYLE_A_INK_OUTER;
    ctx.beginPath();
    ctx.arc(1.7, headY - 0.05, 0.42, 0, Math.PI * 2);
    ctx.arc(0.45, headY, 0.38, 0, Math.PI * 2);
    ctx.fill();
  }

  // Style A Headwear with sleek proportional outer contour & highlight sheen
  if (headwear === 'helmet') {
    ctx.fillStyle = hatRamp.base;
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(0.15, headY - 0.6, 3.25, Math.PI * 0.94, Math.PI * 2.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Sculpted visor peak
    ctx.fillStyle = hatRamp.deep;
    ctx.lineWidth = 0.62;
    ctx.beginPath();
    ctx.moveTo(2.0, headY - 0.85);
    ctx.quadraticCurveTo(3.9, headY - 0.6, 4.7, headY + 0.05);
    ctx.lineTo(2.3, headY - 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Crisp glossy helmet specular crescent
    ctx.fillStyle = 'rgba(255, 255, 255, 0.40)';
    ctx.beginPath();
    ctx.ellipse(-0.6, headY - 2.3, 1.3, 0.55, -0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (headwear === 'cap') {
    ctx.fillStyle = hatRamp.base;
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.72;
    ctx.beginPath();
    ctx.arc(0.05, headY - 0.7, 3.15, Math.PI * 0.96, Math.PI * 2.05);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Sleek sculpted cap brim (clean tapered peak, never obscures face)
    ctx.fillStyle = hatRamp.shadow;
    ctx.lineWidth = 0.62;
    ctx.beginPath();
    ctx.moveTo(1.75, headY - 0.95);
    ctx.quadraticCurveTo(3.85, headY - 0.95, 4.65, headY - 0.35);
    ctx.quadraticCurveTo(3.55, headY - 0.1, 1.95, headY - 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (headwear === 'trail_hat') {
    ctx.fillStyle = hatRamp.base;
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.72;
    ctx.beginPath();
    ctx.ellipse(0.1, headY - 1.25, 5.2, 1.55, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hatRamp.hi;
    ctx.lineWidth = 0.68;
    ctx.beginPath();
    ctx.roundRect(-2.4, headY - 4.2, 4.8, 3.1, 1.35);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#4a2e1a';
    ctx.fillRect(-2.35, headY - 1.9, 4.7, 0.85);
  } else {
    ctx.fillStyle = hairHex;
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 0.72;
    ctx.beginPath();
    ctx.arc(-0.05, headY - 0.75, 3.05, Math.PI * 0.9, Math.PI * 2.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw a true 3D isometric utility tractor / ride-on mower (with sunlit top hood,
 * yellow side stripe, front radiator grille & headlights, underslung mower deck,
 * 3D extruded rubber tires with yellow rims, steering wheel, and molded seat)
 * properly layered around the seated Groundskeeper on all 4 isometric headings!
 */
function drawIsometricUtilityTractor(
  ctx: CanvasRenderingContext2D,
  dir: { flipX: number; facingAway: boolean },
  drawDriver: (seatSx: number, seatSy: number, wheelSx: number, wheelSy: number) => void,
  animPhase = 0,
  moving = false
): void {
  const { flipX, facingAway } = dir;
  // Subtle engine idle / driving vibration on chassis & hood
  const engineVib = Math.sin(animPhase * (moving ? 9 : 6)) * (moving ? 0.35 : 0.18);
  const wheelSpin = moving ? animPhase * 2.2 : 0;
  // Exact 2:1 isometric axes in local space (after flipX):
  // +u = forward (nose), +v = near side (toward camera), +z = straight up
  const ux = 0.894;
  const uy = facingAway ? -0.447 : 0.447;
  const vx = facingAway ? 0.894 : -0.894;
  const vy = 0.447;

  const pt = (u: number, v: number, z: number): [number, number] => [
    (u * ux + v * vx) * flipX,
    u * uy + v * vy - z,
  ];

  const drawQuad = (
    p0: [number, number],
    p1: [number, number],
    p2: [number, number],
    p3: [number, number],
    fill: string,
    stroke: string | null = STORYBOOK_INK_PRIMARY,
    lw = 0.72
  ) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  };

  const drawIsoBox = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    z0: number,
    z1: number,
    topCol: string,
    sideCol: string,
    endCol: string
  ) => {
    // End face (front u1 when facing camera, rear u0 when facing away)
    if (!facingAway) {
      drawQuad(pt(u1, v0, z0), pt(u1, v1, z0), pt(u1, v1, z1), pt(u1, v0, z1), endCol);
    } else {
      drawQuad(pt(u0, v0, z0), pt(u0, v1, z0), pt(u0, v1, z1), pt(u0, v0, z1), endCol);
    }
    // Near side face (v = v1)
    drawQuad(pt(u0, v1, z0), pt(u1, v1, z0), pt(u1, v1, z1), pt(u0, v1, z1), sideCol);
    // Sunlit top face (z = z1)
    drawQuad(pt(u0, v0, z1), pt(u1, v0, z1), pt(u1, v1, z1), pt(u0, v1, z1), topCol);
  };

  // True 3D extruded isometric tire (Storybook charcoal-sepia rubber + muted gold rim!)
  const drawIsoWheel = (uCenter: number, vInner: number, vOuter: number, r: number) => {
    const zCenter = r;
    const segs = 12;
    const innerPts: [number, number][] = [];
    const outerPts: [number, number][] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const du = Math.cos(a) * r;
      const dz = Math.sin(a) * r;
      innerPts.push(pt(uCenter + du, vInner, zCenter + dz));
      outerPts.push(pt(uCenter + du, vOuter, zCenter + dz));
    }

    // Back/tread cylinder shell
    ctx.fillStyle = '#3b3733';
    ctx.strokeStyle = STORYBOOK_INK_PRIMARY;
    ctx.lineWidth = 0.55;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      ctx.beginPath();
      ctx.moveTo(innerPts[i][0], innerPts[i][1]);
      ctx.lineTo(innerPts[j][0], innerPts[j][1]);
      ctx.lineTo(outerPts[j][0], outerPts[j][1]);
      ctx.lineTo(outerPts[i][0], outerPts[i][1]);
      ctx.closePath();
      ctx.fill();
    }

    // Outer tire rubber face
    ctx.fillStyle = '#4e4842';
    ctx.beginPath();
    outerPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = STORYBOOK_INK_PRIMARY;
    ctx.lineWidth = 0.65;
    ctx.stroke();

    // Warm storybook golden wheel rim + animated rotating lug spokes
    ctx.fillStyle = '#cfa752';
    ctx.strokeStyle = '#6e5224';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const [x, y] = pt(uCenter + Math.cos(a) * r * 0.54, vOuter + 0.05, zCenter + Math.sin(a) * r * 0.54);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rotating wheel spokes for clear rolling tire animation
    ctx.strokeStyle = '#7c5d2a';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (let s = 0; s < 3; s++) {
      const a = wheelSpin + (s * Math.PI) / 3;
      const [sx0, sy0] = pt(uCenter + Math.cos(a) * r * 0.44, vOuter + 0.08, zCenter + Math.sin(a) * r * 0.44);
      const [sx1, sy1] = pt(uCenter - Math.cos(a) * r * 0.44, vOuter + 0.08, zCenter - Math.sin(a) * r * 0.44);
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
    }
    ctx.stroke();

    // Dark center lug hub
    const [hx, hy] = pt(uCenter, vOuter + 0.1, zCenter);
    ctx.fillStyle = '#4a433d';
    ctx.beginPath();
    ctx.arc(hx, hy, Math.max(0.9, r * 0.2), 0, Math.PI * 2);
    ctx.fill();
  };

  const drawEngineHoodAndSteering = () => {
    ctx.save();
    ctx.translate(0, engineVib);
    // Steering column & angled isometric steering wheel
    const [stBotX, stBotY] = pt(1.5, 0, 7.6);
    const [stTopX, stTopY] = pt(-0.6, 0, 12.6);
    ctx.strokeStyle = '#3d3733';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(stBotX, stBotY);
    ctx.lineTo(stTopX, stTopY);
    ctx.stroke();

    ctx.strokeStyle = '#36312d';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(stTopX, stTopY, 2.7, 1.35, (facingAway ? 0.2 : -0.2) * flipX, 0, Math.PI * 2);
    ctx.stroke();

    // Raised 3D Storybook Moss-Green Engine Hood (matches illustrated utility_tractor palette)
    drawIsoBox(1.4, 10.6, -3.5, 3.5, 5.2, 10.4, '#79a464', '#588247', '#456a37');

    // Warm wheat-gold stripe along near side of hood
    drawQuad(
      pt(2.0, 3.55, 6.9),
      pt(10.0, 3.55, 6.9),
      pt(10.0, 3.55, 8.2),
      pt(2.0, 3.55, 8.2),
      '#e0be68',
      null
    );

    // Front dark slatted radiator grille & twin glowing warm headlights (visible when facing camera)
    if (!facingAway) {
      drawQuad(
        pt(10.66, -2.6, 5.8),
        pt(10.66, 2.6, 5.8),
        pt(10.66, 2.6, 9.7),
        pt(10.66, -2.6, 9.7),
        '#3a3734',
        STORYBOOK_INK_PRIMARY,
        0.5
      );
      ctx.strokeStyle = '#68635e';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      for (const gz of [6.8, 7.8, 8.8]) {
        const [a, b] = pt(10.7, -2.2, gz);
        const [c, d] = pt(10.7, 2.2, gz);
        ctx.moveTo(a, b);
        ctx.lineTo(c, d);
      }
      ctx.stroke();
      for (const hv of [-2.4, 2.4]) {
        const [lx, ly] = pt(10.72, hv, 9.3);
        ctx.fillStyle = '#f8ebc2';
        ctx.strokeStyle = STORYBOOK_INK_PRIMARY;
        ctx.lineWidth = 0.45;
        ctx.beginPath();
        ctx.arc(lx, ly, 1.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Small vertical dark exhaust stack beside hood
    const [exBotX, exBotY] = pt(6.5, -3.5, 9.8);
    const [exTopX, exTopY] = pt(6.5, -3.5, 13.0);
    ctx.strokeStyle = STORYBOOK_INK_PRIMARY;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(exBotX, exBotY);
    ctx.lineTo(exTopX, exTopY);
    ctx.stroke();
    ctx.restore();
  };

  // 1. Soft 3D Isometric Ground Shadow directly under tractor & mower deck
  drawQuad(
    pt(-10.8, -6.4, 0),
    pt(11.6, -6.4, 0),
    pt(11.6, 6.4, 0),
    pt(-10.8, 6.4, 0),
    'rgba(42, 46, 24, 0.22)',
    null
  );

  // 2. Far-side 3D Wheels (behind chassis)
  drawIsoWheel(-6.2, -3.8, -6.0, 4.1);
  drawIsoWheel(7.4, -3.6, -5.4, 2.8);

  // 3. Underslung 3D Warm-Gold Mower Deck (matches illustrated utility_tractor deck)
  drawIsoBox(-2.8, 4.2, -5.8, 5.8, 1.2, 3.6, '#d9b562', '#ba9442', '#997730');

  // 4. If facing AWAY (NE/NW), engine hood & steering wheel are farther back -> draw BEFORE driver!
  if (facingAway) {
    drawEngineHoodAndSteering();
  }

  // 5. Lower 3D Sage-Green Chassis Floorboard + Rear Fenders + Tan Molded Bucket Seat
  drawIsoBox(-9.2, 9.8, -4.1, 4.1, 3.2, 5.6, '#658f52', '#4c733d', '#3e5e31');
  // Rear wheel fenders
  drawIsoBox(-9.4, -3.0, -4.4, -2.4, 5.6, 7.6, '#76a061', '#567f45', '#446736');
  drawIsoBox(-9.4, -3.0, 2.4, 4.4, 5.6, 7.6, '#76a061', '#567f45', '#446736');
  // Warm tan bucket seat cushion (matches illustrated utility_tractor seat)
  drawIsoBox(-7.4, -2.8, -2.5, 2.5, 5.6, 7.4, '#e0b872', '#c29953', '#a37d3e');
  if (!facingAway) {
    drawIsoBox(-7.6, -6.2, -2.4, 2.4, 7.4, 11.0, '#e5bf7a', '#c29953', '#a37d3e');
  }

  // 6. Seated Storybook Groundskeeper placed squarely INSIDE the tractor seat!
  const [seatSx, seatSy] = pt(-4.5, 0, 7.2);
  const [wheelSx, wheelSy] = pt(-0.6, 0, 12.2);
  drawDriver(seatSx, seatSy, wheelSx, wheelSy);

  if (facingAway) {
    // Warm tan seat backrest overlaps cleanly behind driver's lower back when facing away
    drawIsoBox(-7.6, -6.2, -2.4, 2.4, 7.4, 10.6, '#e5bf7a', '#c29953', '#a37d3e');
  }

  // 7. If facing CAMERA (SE/SW), engine hood & steering wheel sit cleanly IN FRONT of driver's knees!
  if (!facingAway) {
    drawEngineHoodAndSteering();
  }

  // 8. Near-side 3D Chunky Rear & Front Tires
  drawIsoWheel(-6.2, 3.8, 6.0, 4.1);
  drawIsoWheel(7.4, 3.6, 5.4, 2.8);
}

/**
 * Draw an isometric Style A staff worker with role uniform, true 3D isometric tractor (when mowing), and live task bar.
 */
export function drawStaffSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  member: StaffMember,
  isSelected: boolean,
  hasTractor = false,
  rot: Rotation = 0,
  renderAnimPhase?: number
): void {
  const def = STAFF_ROLE_DEFS[member.role];
  const walking = member.path.length > 0;
  const dir = getScreenWalkDir(member.x, member.y, member.path, rot, member.id);
  const ridingMower =
    hasTractor &&
    member.role === 'groundskeeper' &&
    member.currentTask &&
    (member.currentTask.kind === 'mow_grass' ||
      member.currentTask.kind === 'harrow_pasture' ||
      member.currentTask.kind === 'drag_footing');

  ctx.save();
  ctx.translate(sx, sy);

  if (isSelected) {
    ctx.strokeStyle = member.zoneColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 1, ridingMower ? 15 : 10, ridingMower ? 7.5 : 4.8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const pantsHex =
    member.role === 'trainer'
      ? '#f4f1e6'
      : member.role === 'vet'
        ? '#394b59'
        : '#3d4c5c';
  const bootHex =
    member.role === 'trainer'
      ? '#1b1b1f'
      : '#573620';
  const headwear: StyleAPersonOptions['headwear'] =
    member.role === 'trainer' ? 'helmet' : 'cap';
  const accent: StyleAPersonOptions['accent'] =
    member.role === 'vet'
      ? 'vet_cross'
      : member.role === 'farrier'
        ? 'farrier_apron'
        : member.role === 'trainer'
          ? 'trainer_collar'
          : member.role === 'groundskeeper'
            ? 'vest'
            : 'none';

  const isWorking =
    Boolean(member.currentTask) &&
    member.currentTask?.kind !== 'patrol' &&
    member.path.length === 0;
  const staffTool: StyleAPersonTool =
    member.currentTask?.kind === 'muck_stall'
      ? 'pitchfork'
      : member.currentTask?.kind === 'groom_horse' ||
          member.currentTask?.kind === 'clean_tack'
        ? 'brush'
        : member.currentTask?.kind === 'water_flowers'
          ? 'watering_can'
          : member.currentTask?.kind === 'repair_edge' || member.role === 'farrier'
            ? 'hammer'
            : member.role === 'vet'
              ? 'vet_kit'
              : member.role === 'trainer'
                ? 'crop'
                : member.role === 'stablehand'
                  ? 'pitchfork'
                  : 'none';

  const personOpts: StyleAPersonOptions = {
    id: member.id,
    shirtHex: def.shirtHex,
    pantsHex,
    bootHex,
    walking,
    working: isWorking,
    animPhase: renderAnimPhase ?? member.animPhase,
    flipX: dir.flipX,
    facingAway: dir.facingAway,
    headwear,
    hatHex: member.role === 'trainer' ? '#1e2028' : def.hatHex,
    accent,
    tool: staffTool,
    seated: Boolean(ridingMower),
  };

  if (ridingMower) {
    const useBackTractor = dir.facingAway && hasIllustratedFrame('entities_people', 'utility_tractor_back');
    const illusTractor = getIllustratedPersonSprite(
      useBackTractor ? 'utility_tractor_back' : 'utility_tractor'
    );
    if (illusTractor) {
      drawStyleAEllipseShadow(ctx, 0, 1.2, 12.8, 6.0, true, 1.6, 0.8);
      const vib = Math.sin(personOpts.animPhase * 4.5) * (walking ? 0.5 : 0.2);
      const tw = illusTractor.logicalW * 0.72;
      const th = illusTractor.logicalH * 0.72;
      const tx = -tw * illusTractor.anchorX;
      const ty = -th * illusTractor.anchorY + vib + 2;
      ctx.save();
      ctx.scale(dir.flipX, 1);
      // Both `utility_tractor` and `utility_tractor_back` now include the bespoke hand-illustrated driver!
      ctx.drawImage(illusTractor.canvas, tx, ty, tw, th);
      ctx.restore();
    } else {
      ctx.save();
      ctx.scale(1.18, 1.18);
      drawIsometricUtilityTractor(
        ctx,
        dir,
        (seatSx, seatSy, wheelSx, wheelSy) => {
          ctx.save();
          ctx.translate(seatSx, seatSy);
          ctx.scale(dir.flipX, 1);
          drawStorybookTractorDriver(
            ctx,
            0,
            0,
            (wheelSx - seatSx) * dir.flipX,
            wheelSy - seatSy,
            dir.facingAway
          );
          ctx.restore();
        },
        personOpts.animPhase,
        walking
      );
      ctx.restore();
    }
  } else {
    // Grounded Style A lower-right cast shadow
    drawStyleAEllipseShadow(ctx, 0, 0.5, 7.2, 3.3, true, 1.8, 0.9);
    const staffFrame =
      member.role === 'vet'
        ? 'staff_vet'
        : member.role === 'trainer' && hasIllustratedFrame('entities_people', 'staff_trainer')
          ? 'staff_trainer'
          : member.role === 'farrier' && hasIllustratedFrame('entities_people', 'staff_farrier')
            ? 'staff_farrier'
            : 'staff_groom';
    const roleVestHex =
      member.role === 'groundskeeper'
        ? '#587849'
        : member.role === 'trainer'
          ? '#42566e'
          : member.role === 'farrier'
            ? '#8a5d3b'
            : undefined;
    const illusStaff = getIllustratedPersonWalkFrame(
      staffFrame,
      walking,
      personOpts.animPhase * 2.1,
      {
        facingAway: dir.facingAway,
        clothingHex: roleVestHex,
      }
    );
    if (illusStaff) {
      const phase = personOpts.animPhase;
      const bob = walking ? Math.abs(Math.sin(phase * 2.1)) * 1.15 : 0;
      const sw = illusStaff.logicalW * 0.90;
      const sh = illusStaff.logicalH * 0.90;
      ctx.save();
      ctx.scale(dir.flipX, 1);
      ctx.drawImage(illusStaff.canvas, -sw * illusStaff.anchorX, -sh * illusStaff.anchorY - bob + 1, sw, sh);
      ctx.restore();
    } else {
      drawStyleAPerson(ctx, personOpts);
    }
  }

  // Resting / injury recovery medallion above staffer recovering from a riding tumble
  if ((member.restDaysRemaining ?? 0) > 0) {
    drawStorybookAlertBadge(ctx, 0, -32, 'vet');
  } else if (
    member.currentTask &&
    member.currentTask.kind !== 'patrol' &&
    member.path.length === 0 &&
    member.currentTask.workTotal > 0
  ) {
    const pct =
      1 - Math.max(0, member.currentTask.workRemaining / member.currentTask.workTotal);
    const barY = ridingMower ? -34 : -31;
    ctx.fillStyle = 'rgba(20, 20, 20, 0.78)';
    ctx.fillRect(-10, barY, 20, 4);
    ctx.fillStyle = '#68e882';
    ctx.fillRect(-9, barY + 1, Math.round(18 * pct), 2);
  }

  ctx.restore();
}

export function drawGuestSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  guest: Guest,
  isSelected: boolean,
  rot: Rotation = 0,
  renderAnimPhase?: number
): void {
  const walking = guest.path.length > 0;
  const dir = getScreenWalkDir(guest.x, guest.y, guest.path, rot, guest.id);

  ctx.save();
  ctx.translate(sx, sy);

  if (isSelected) {
    ctx.strokeStyle = '#ffe552';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 1, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Grounded Style A cast shadow
  drawStyleAEllipseShadow(ctx, 0, 0.5, 6.4, 3.0, true, 1.6, 0.8);

  // Deterministic muted Storybook Botanical jacket & hair variety per guest
  let guestHash = 0;
  for (let i = 0; i < guest.id.length; i++) {
    guestHash = (Math.imul(guestHash, 31) + guest.id.charCodeAt(i)) | 0;
  }
  const STORYBOOK_GUEST_JACKETS = [
    '', // original warm russet-brown jacket
    '#667e5d', // soft sage wool
    '#51727d', // muted coastal teal
    '#9a5850', // warm dusty claret
    '#b2894c', // golden wheat ochre
    '#6d5b72', // soft heather plum
  ];
  const jacketHex = STORYBOOK_GUEST_JACKETS[(guestHash >>> 0) % STORYBOOK_GUEST_JACKETS.length];
  const useSecondGuest =
    ((guestHash >>> 4) & 1) === 1 && hasIllustratedFrame('entities_people', 'guest_visitor_2');
  const guestBaseFrame = useSecondGuest ? 'guest_visitor_2' : 'guest_visitor';

  const phase = renderAnimPhase ?? guest.animPhase;
  const illusGuest = getIllustratedPersonWalkFrame(guestBaseFrame, walking, phase * 2.1, {
    facingAway: dir.facingAway,
    clothingHex: useSecondGuest ? '#51727d' : jacketHex || undefined,
  });
  if (illusGuest) {
    const bob = walking ? Math.abs(Math.sin(phase * 2.1)) * 1.1 : 0;
    const gw = illusGuest.logicalW * 0.86;
    const gh = illusGuest.logicalH * 0.86;
    ctx.save();
    ctx.scale(dir.flipX, 1);
    ctx.drawImage(illusGuest.canvas, -gw * illusGuest.anchorX, -gh * illusGuest.anchorY - bob + 1, gw, gh);
    ctx.restore();
    ctx.restore();
    return;
  }

  const isEquestrianGuest =
    guest.archetype === 'lesson_student' || guest.archetype === 'boarder_visitor';
  const headwear: StyleAPersonOptions['headwear'] = isEquestrianGuest
    ? 'helmet'
    : guest.archetype === 'trail_rider'
      ? 'trail_hat'
      : 'none';
  const guestTool: StyleAPersonTool =
    guest.archetype === 'spectator'
      ? 'camera'
      : guest.archetype === 'boarder_visitor'
        ? 'treat_bag'
        : 'none';

  drawStyleAPerson(ctx, {
    id: guest.id,
    shirtHex: guest.shirtHex,
    pantsHex: isEquestrianGuest ? '#ece7d8' : guest.archetype === 'trail_rider' ? '#435b7a' : '#3a4654',
    bootHex: isEquestrianGuest ? '#1d1e22' : '#5c3b24',
    walking,
    animPhase: renderAnimPhase ?? guest.animPhase,
    flipX: dir.flipX,
    facingAway: dir.facingAway,
    headwear,
    hatHex: isEquestrianGuest ? '#1d1f26' : '#b58852',
    accent: guest.archetype === 'boarder_visitor' ? 'vest' : isEquestrianGuest ? 'trainer_collar' : 'none',
    tool: guestTool,
  });

  ctx.restore();
}

/**
 * Hit-test horses, staff members, and guests near an isometric screen coordinate.
 */
export function pickEntityAtIso(
  isoX: number,
  isoY: number,
  world: WorldState,
  rotation: Rotation,
  hitPadPx = 0
): { kind: 'horse' | 'staff' | 'guest'; id: string } | null {
  let best: { kind: 'horse' | 'staff' | 'guest'; id: string; distSq: number } | null = null;
  const horseRadSq = (18 + hitPadPx) * (18 + hitPadPx);
  const staffRadSq = (15 + hitPadPx) * (15 + hitPadPx);
  const guestRadSq = (14 + hitPadPx) * (14 + hitPadPx);

  for (const h of world.horses) {
    const pt = entityPosToIso(h.x, h.y, world, rotation);
    const dx = isoX - pt.sx;
    const dy = isoY - (pt.sy - 11);
    const dSq = dx * dx + dy * dy;
    if (dSq <= horseRadSq && (!best || dSq < best.distSq)) {
      best = { kind: 'horse', id: h.id, distSq: dSq };
    }
  }

  for (const s of world.staff) {
    const pt = entityPosToIso(s.x, s.y, world, rotation);
    const dx = isoX - pt.sx;
    const dy = isoY - (pt.sy - 11);
    const dSq = dx * dx + dy * dy;
    if (dSq <= staffRadSq && (!best || dSq < best.distSq)) {
      best = { kind: 'staff', id: s.id, distSq: dSq };
    }
  }

  for (const g of world.guests ?? []) {
    const pt = entityPosToIso(g.x, g.y, world, rotation);
    const dx = isoX - pt.sx;
    const dy = isoY - (pt.sy - 10);
    const dSq = dx * dx + dy * dy;
    if (dSq <= guestRadSq && (!best || dSq < best.distSq)) {
      best = { kind: 'guest', id: g.id, distSq: dSq };
    }
  }

  return best ? { kind: best.kind, id: best.id } : null;
}

/**
 * Draw an animated Style A (Sculpted Cozy Vector) mounted equestrian / jockey
 * with discipline-specific saddle, bridle/reins, posture, and dynamic jump pitch!
 */
export function drawTestRiderSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rider: TestRider,
  cameraRotation: Rotation,
  renderAnimPhase?: number,
  turnState?: EntityTurnState
): void {
  const pivot =
    turnState && turnState.turnProgress < 0.999
      ? computeHorseTurnPivot(turnState.prevFacing, rider.facing, turnState.turnProgress, cameraRotation)
      : computeHorseTurnPivot(rider.facing, rider.facing, 1, cameraRotation);
  const flipX = pivot.flipX;
  const facingAway = pivot.facingAway;

  const discipline: 'dressage' | 'jumping' | 'racing' | 'trail' =
    rider.courseKind === 'track'
      ? 'racing'
      : rider.courseKind === 'xc' ||
          (rider.courseKind === 'arena' && rider.waypoints.some((w) => w.isJump))
        ? 'jumping'
        : rider.courseKind === 'arena'
          ? 'dressage'
          : 'trail';

  const profile =
    discipline === 'racing'
      ? BREED_VISUAL_PROFILES.thoroughbred
      : discipline === 'trail'
        ? BREED_VISUAL_PROFILES.quarter_horse
        : BREED_VISUAL_PROFILES.warmblood;

  const isGrayCoat = rider.coatHex.toLowerCase() === '#c5c9cc';
  const gait: 'walk' | 'trot' | 'canter' | 'gallop' =
    discipline === 'racing'
      ? 'gallop'
      : discipline === 'jumping'
        ? 'canter'
        : discipline === 'dressage'
          ? 'trot'
          : 'walk';

  const shadowAngle = facingAway ? -0.4636 : 0.4636;

  const animPhase = renderAnimPhase ?? rider.animPhase;
  let riderSeedHash = 0;
  for (let i = 0; i < rider.id.length; i++) {
    riderSeedHash = (Math.imul(riderSeedHash, 31) + rider.id.charCodeAt(i)) | 0;
  }
  const riderSeed = ((riderSeedHash >>> 0) % 997) / 997;
  const frameName = selectHorseLocomotionFrame(gait, animPhase, facingAway, rider.jumpArc);
  const illusHorse = getGeneticsIllustratedTestRiderHorseSprite(
    frameName,
    rider.coatHex,
    rider.maneHex,
    isGrayCoat,
    riderSeed
  );

  ctx.save();
  ctx.translate(sx, sy);
  // Match unmounted illustrated horses at 1.0x unified world scale; keep 1.22x only for procedural vector fallback!
  if (!illusHorse) {
    ctx.scale(1.22, 1.22);
  }
  if (Math.abs(pivot.bankAngle) > 0.001) {
    ctx.rotate(pivot.bankAngle);
  }
  ctx.scale(flipX * pivot.pivotScaleX, 1);

  // Directional 2:1 ground shadow (stays grounded & subtly shrinks while horse leaps over jumps!)
  const shadowScale = rider.jumpArc > 0 ? 1 - Math.sin(rider.jumpArc * Math.PI) * 0.22 : 1;
  ctx.fillStyle = 'rgba(42, 46, 24, 0.22)';
  ctx.beginPath();
  ctx.ellipse(
    1.4,
    1.1,
    (illusHorse ? 11.6 : 13.4) * shadowScale,
    (illusHorse ? 4.4 : 5.0) * shadowScale,
    shadowAngle,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (illusHorse) {
    const jumpSin = rider.jumpArc > 0 ? Math.sin(rider.jumpArc * Math.PI) : 0;
    const isJumpSprite =
      frameName.startsWith('horse_jump_') || frameName.startsWith('horse_back_jump_');
    const jumpLift = jumpSin * (isJumpSprite ? 13.5 : 15.5);
    const jumpPitch =
      rider.jumpArc > 0
        ? Math.cos(rider.jumpArc * Math.PI) * (isJumpSprite ? -0.025 : -0.14)
        : 0;
    const strideBob =
      rider.jumpArc > 0.05
        ? 0
        : gait === 'gallop'
          ? Math.abs(Math.sin(animPhase * 2)) * 0.42
          : gait === 'canter'
            ? Math.abs(Math.sin(animPhase * 2)) * 0.38
            : gait === 'trot'
              ? Math.abs(Math.sin(animPhase * 2)) * 0.42
              : Math.abs(Math.sin(animPhase * 2)) * 0.22;

    const hw = illusHorse.logicalW * 0.88;
    const hh = illusHorse.logicalH * 0.88;
    const drawX = -hw * illusHorse.anchorX;
    const drawY = -hh * illusHorse.anchorY - strideBob + 2;

    ctx.save();
    ctx.translate(0, -jumpLift);
    if (Math.abs(jumpPitch) > 0.002) {
      ctx.translate(0, -14);
      ctx.rotate(jumpPitch);
      ctx.translate(0, 14);
    }

    ctx.drawImage(illusHorse.canvas, drawX, drawY, hw, hh);

    const anchors = HORSE_RIDER_FRAME_ANCHORS[frameName] ?? {
      seatU: facingAway ? 0.57 : 0.48,
      seatV: facingAway ? 0.32 : 0.28,
      bitU: facingAway ? 0.86 : 0.90,
      bitV: facingAway ? 0.22 : 0.30,
    };

    drawStorybookRiderOverlay(ctx, {
      seatX: drawX + hw * anchors.seatU,
      seatY: drawY + hh * anchors.seatV,
      bitX: drawX + hw * anchors.bitU,
      bitY: drawY + hh * anchors.bitV,
      tiltRad: anchors.tiltRad,
      discipline,
      jerseyHex: rider.jerseyHex,
      facingAway,
      jumpArc: rider.jumpArc,
      animPhase,
    });

    ctx.restore();
  } else {
    drawSculptedHorseAndRider(ctx, {
      bodyHex: rider.coatHex,
      maneHex: rider.maneHex,
      muzzleHex: shadeHex(rider.coatHex, -28),
      hasBlaze: true,
      hasPinto: false,
      hasDapples: isGrayCoat,
      socks: 2,
      profile,
      isFoal: false,
      gait,
      animPhase,
      facingAway,
      jumpArc: rider.jumpArc,
      hasHalter: false,
      hasBridle: true,
      isoDepth: 1.0,
      headTurnLead: pivot.headTurnLead,
      riderOverlay: {
        discipline,
        jerseyHex: rider.jerseyHex,
      },
    });
  }

  ctx.restore();
}

function softWatercolorHex(hex: string, warmthMix = 0.22): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Gently harmonize bright RGB colors toward warm storybook parchment (#dfd1b8)
  const nr = Math.round(r * (1 - warmthMix) + 216 * warmthMix);
  const ng = Math.round(g * (1 - warmthMix) + 201 * warmthMix);
  const nb = Math.round(b * (1 - warmthMix) + 178 * warmthMix);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

/**
 * Compact Storybook Botanical Ligne Claire groundskeeper seated inside the illustrated
 * `utility_tractor` bucket seat so mowing tractors always show a matching storybook driver.
 */
function drawStorybookTractorDriver(
  ctx: CanvasRenderingContext2D,
  seatX: number,
  seatY: number,
  wheelX: number,
  wheelY: number,
  facingAway: boolean
): void {
  const illusDriver = getIllustratedSeatedDriverSprite(facingAway);
  if (illusDriver) {
    const dw = illusDriver.logicalW * 0.80;
    const dh = illusDriver.logicalH * 0.80;
    ctx.drawImage(
      illusDriver.canvas,
      seatX - dw * illusDriver.anchorX,
      seatY - dh * illusDriver.anchorY + (facingAway ? 1.5 : 1.8),
      dw,
      dh
    );
    return;
  }

  const ink = STORYBOOK_INK_PRIMARY;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (!facingAway) {
    // Seated work trousers (thigh & calf reaching down to tractor foot deck)
    ctx.fillStyle = '#4c5952';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.58;
    ctx.beginPath();
    ctx.moveTo(seatX - 1.2, seatY - 0.6);
    ctx.quadraticCurveTo(seatX + 2.4, seatY - 0.4, seatX + 4.4, seatY + 1.8);
    ctx.lineTo(seatX + 4.9, seatY + 5.0);
    ctx.lineTo(seatX + 2.9, seatY + 5.2);
    ctx.lineTo(seatX + 2.2, seatY + 2.1);
    ctx.quadraticCurveTo(seatX + 0.1, seatY + 1.8, seatX - 1.5, seatY + 1.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brown leather work boot on footrest
    ctx.fillStyle = '#6e492c';
    ctx.beginPath();
    ctx.ellipse(seatX + 4.3, seatY + 5.4, 1.8, 0.95, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Olive groundskeeper vest over khaki shirt torso
  const vestGrad = ctx.createLinearGradient(seatX - 3.0, seatY - 8.2, seatX + 3.0, seatY + 1);
  vestGrad.addColorStop(0, '#7d8e58');
  vestGrad.addColorStop(0.6, '#657545');
  vestGrad.addColorStop(1, '#4f5d35');
  ctx.fillStyle = vestGrad;
  ctx.beginPath();
  ctx.roundRect(seatX - 3.0, seatY - 8.0, 6.0, 8.2, 2.2);
  ctx.fill();
  ctx.stroke();

  if (!facingAway) {
    // Khaki shirt collar opening on chest
    ctx.fillStyle = '#d8c59e';
    ctx.beginPath();
    ctx.moveTo(seatX + 0.1, seatY - 7.9);
    ctx.lineTo(seatX + 1.9, seatY - 7.5);
    ctx.lineTo(seatX + 1.0, seatY - 4.5);
    ctx.closePath();
    ctx.fill();
  }

  // Khaki sleeve & hand reaching firmly onto the steering wheel
  ctx.strokeStyle = '#cfbc94';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(seatX + 1.0, seatY - 6.0);
  ctx.quadraticCurveTo((seatX + wheelX) * 0.52, seatY - 4.2, wheelX - 0.3, wheelY + 0.2);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.5;
  ctx.stroke();

  ctx.fillStyle = '#e4bc96';
  ctx.beginPath();
  ctx.arc(wheelX - 0.2, wheelY + 0.2, 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Natural storybook head + warm green work cap
  const hx = seatX + 0.2;
  const hy = seatY - 10.6;
  const faceGrad = ctx.createRadialGradient(hx + 0.6, hy - 0.5, 0.3, hx, hy, 2.8);
  if (facingAway) {
    faceGrad.addColorStop(0, '#7a5436');
    faceGrad.addColorStop(1, '#543822');
  } else {
    faceGrad.addColorStop(0, '#f1cfa9');
    faceGrad.addColorStop(1, '#d7aa84');
  }
  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  ctx.arc(hx, hy, 2.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (!facingAway) {
    // Subtle storybook eyes
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(hx + 1.25, hy + 0.1, 0.34, 0, Math.PI * 2);
    ctx.arc(hx + 0.2, hy + 0.15, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Green cap crown & brim
  ctx.fillStyle = '#5c7544';
  ctx.beginPath();
  ctx.arc(hx, hy - 0.55, 2.7, Math.PI * 0.94, Math.PI * 2.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (!facingAway) {
    ctx.fillStyle = '#4c6337';
    ctx.beginPath();
    ctx.moveTo(hx + 1.2, hy - 0.7);
    ctx.quadraticCurveTo(hx + 3.0, hy - 0.65, hx + 3.9, hy - 0.2);
    ctx.lineTo(hx + 1.6, hy + 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Storybook Botanical Ligne Claire mounted equestrian + saddle + bridle overlay.
 * Uses delicate warm-sepia (#403226) contours, natural slender proportions, and soft watercolor
 * washes so mounted riders blend seamlessly onto the illustrated `entities_horses` sprites.
 */
function drawStorybookRiderOverlay(
  ctx: CanvasRenderingContext2D,
  opts: {
    seatX: number;
    seatY: number;
    bitX: number;
    bitY: number;
    tiltRad?: number;
    discipline: 'dressage' | 'jumping' | 'racing' | 'trail';
    jerseyHex: string;
    facingAway: boolean;
    jumpArc: number;
    animPhase: number;
  }
): void {
  const { seatX, seatY, bitX, bitY, tiltRad, discipline, jerseyHex, facingAway, jumpArc, animPhase } = opts;
  const ink = STORYBOOK_INK_PRIMARY;
  const isJumping = jumpArc > 0.08;
  const isRacing = discipline === 'racing';
  const isTrail = discipline === 'trail';
  const isDressage = discipline === 'dressage';

  const jacketBase = isDressage
    ? '#3a495e'
    : isTrail
      ? softWatercolorHex(jerseyHex, 0.34)
      : softWatercolorHex(jerseyHex, 0.24);

  const illusRider = getIllustratedMountedRiderSprite(discipline, jacketBase, facingAway);
  if (illusRider) {
    const jumpEnvelope =
      jumpArc > 0.04 && jumpArc < 0.99 ? Math.sin(((jumpArc - 0.04) / 0.95) * Math.PI) : 0;
    const postLift =
      jumpEnvelope > 0.01
        ? -0.5 * jumpEnvelope
        : isRacing
          ? -0.35 + Math.sin(animPhase * 2) * 0.3
          : isDressage
            ? Math.sin(animPhase * 2) * 0.35
            : Math.sin(animPhase * 2) * 0.2;
    // Use per-frame spine-matched saddle pitch when calibrated; fall back to smooth jump lean otherwise
    const totalTilt =
      tiltRad !== undefined
        ? tiltRad
        : jumpEnvelope > 0.01
          ? jumpEnvelope * (jumpArc < 0.62 ? 0.24 : 0.16)
          : 0;
    const rw = illusRider.logicalW * 0.82;
    const rh = illusRider.logicalH * 0.82;

    ctx.save();
    ctx.translate(seatX, seatY + postLift);
    if (totalTilt !== 0) ctx.rotate(totalTilt);
    ctx.drawImage(
      illusRider.canvas,
      -rw * illusRider.anchorX,
      -rh * illusRider.anchorY,
      rw,
      rh
    );
    ctx.restore();

    // Delicate warm-leather reins & subtle bridle connecting rider's forward hand to illustrated horse's bit
    const handLocalX = isRacing ? 5.2 : isJumping ? 4.4 + jumpEnvelope * 1.4 : 3.8;
    const handLocalY = -(isRacing ? 2.4 : isTrail ? 3.2 : 3.4 - jumpEnvelope * 0.6);
    const cosT = Math.cos(totalTilt);
    const sinT = Math.sin(totalTilt);
    const handWorldX = seatX + handLocalX * cosT - handLocalY * sinT;
    const handWorldY = seatY + postLift + handLocalX * sinT + handLocalY * cosT;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(74, 48, 30, 0.82)';
    ctx.lineWidth = 0.58;
    ctx.beginPath();
    ctx.moveTo(handWorldX, handWorldY);
    ctx.quadraticCurveTo(
      (handWorldX + bitX) * 0.52,
      Math.max(handWorldY, bitY) + 1.8,
      bitX,
      bitY
    );
    ctx.stroke();

    if (!facingAway) {
      ctx.strokeStyle = 'rgba(74, 48, 30, 0.72)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(bitX - 3.0, bitY - 3.5);
      ctx.lineTo(bitX, bitY);
      ctx.moveTo(bitX - 1.3, bitY - 1.2);
      ctx.lineTo(bitX + 0.9, bitY - 0.2);
      ctx.stroke();
      ctx.fillStyle = '#d8bc78';
      ctx.beginPath();
      ctx.arc(bitX, bitY, 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const jacketHi = shadeHex(jacketBase, 22);
  const jacketShadow = shadeHex(jacketBase, -26);

  const saddleLeather = isTrail ? '#a8703d' : '#7b4c2b';
  const saddleDark = shadeHex(saddleLeather, -24);
  const padColor = isTrail ? '#c65c42' : '#f1eadb';

  // Subtle rider posting / gallop cushion motion
  const postLift = isJumping
    ? -1.6
    : isRacing
      ? -1.2 + Math.sin(animPhase * 2) * 0.5
      : isDressage
        ? Math.sin(animPhase * 2) * 0.55
        : Math.sin(animPhase * 2) * 0.35;

  const torsoLean = isRacing
    ? 0.62
    : isJumping
      ? 0.40
      : discipline === 'jumping'
        ? 0.18
        : isDressage
          ? 0.04
          : 0.08;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Subtle leather girth strap + quilted saddle pad + oiled leather saddle
  ctx.strokeStyle = 'rgba(72, 46, 28, 0.72)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(seatX + 1.0, seatY + 1.2);
  ctx.quadraticCurveTo(seatX + 1.6, seatY + 5.0, seatX + 0.6, seatY + 7.6);
  ctx.stroke();

  // Saddle pad
  ctx.fillStyle = padColor;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(seatX - 4.4, seatY - 0.6);
  ctx.quadraticCurveTo(seatX, seatY + 0.6, seatX + 4.2, seatY - 0.8);
  ctx.lineTo(seatX + 4.7, seatY + 3.6);
  ctx.quadraticCurveTo(seatX, seatY + 4.8, seatX - 4.8, seatY + 3.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isTrail) {
    // Subtle cream woven border on Western saddle blanket
    ctx.strokeStyle = '#efe5cf';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(seatX - 4.1, seatY + 2.4);
    ctx.quadraticCurveTo(seatX, seatY + 3.4, seatX + 4.1, seatY + 2.5);
    ctx.stroke();
  } else if (isDressage) {
    // Gold dressage piping
    ctx.strokeStyle = '#c8a85e';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(seatX - 4.2, seatY + 2.7);
    ctx.quadraticCurveTo(seatX, seatY + 3.9, seatX + 4.2, seatY + 2.9);
    ctx.stroke();
  }

  // Leather saddle seat & flap
  const sadGrad = ctx.createLinearGradient(seatX - 3, seatY - 2, seatX + 3, seatY + 3.5);
  sadGrad.addColorStop(0, shadeHex(saddleLeather, 16));
  sadGrad.addColorStop(0.65, saddleLeather);
  sadGrad.addColorStop(1, saddleDark);
  ctx.fillStyle = sadGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  ctx.moveTo(seatX - 3.9, seatY - 1.4);
  ctx.quadraticCurveTo(seatX - 0.4, seatY + 0.5, seatX + 3.4, seatY - 1.3);
  ctx.quadraticCurveTo(seatX + 4.0, seatY + 1.2, seatX + 2.6, seatY + 3.2);
  ctx.quadraticCurveTo(seatX - 0.5, seatY + 3.8, seatX - 3.3, seatY + 2.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isTrail) {
    // Western saddle horn
    ctx.fillStyle = saddleDark;
    ctx.beginPath();
    ctx.ellipse(seatX + 3.0, seatY - 1.9, 1.0, 0.7, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 2. Rider body anchored cleanly to the saddle
  ctx.save();
  ctx.translate(seatX - 0.3, seatY - 0.6 + postLift);

  const kneeX = isRacing ? 3.0 : isJumping ? 2.8 : 2.3;
  const kneeY = isRacing ? 0.8 : isJumping ? 2.0 : 2.6;
  const bootX = isRacing ? 0.6 : isJumping ? 0.4 : 0.8;
  const bootY = isRacing ? 3.5 : isJumping ? 5.6 : 6.7;

  // Breeches / Denim thigh
  const pantsBase = isTrail ? '#556e86' : '#ece4d2';
  ctx.fillStyle = pantsBase;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  ctx.moveTo(-1.4, -0.8);
  ctx.quadraticCurveTo(1.2, -0.6, kneeX + 0.9, kneeY);
  ctx.quadraticCurveTo(kneeX + 0.1, kneeY + 1.6, -1.6, 1.3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tall riding boot & delicate silver stirrup
  const bootGrad = ctx.createLinearGradient(bootX - 1.2, kneeY, bootX + 1.5, bootY);
  bootGrad.addColorStop(0, isTrail ? '#7a5234' : '#4a433e');
  bootGrad.addColorStop(1, isTrail ? '#54351f' : '#2b2623');
  ctx.fillStyle = bootGrad;
  ctx.beginPath();
  ctx.moveTo(kneeX - 0.8, kneeY + 0.2);
  ctx.lineTo(kneeX + 0.7, kneeY + 0.4);
  ctx.lineTo(bootX + 0.9, bootY - 0.5);
  ctx.lineTo(bootX + 2.4, bootY + 0.2);
  ctx.quadraticCurveTo(bootX + 1.1, bootY + 1.2, bootX - 0.8, bootY + 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Stirrup leather & tiny metallic stirrup iron
  ctx.strokeStyle = 'rgba(84, 54, 34, 0.75)';
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  ctx.moveTo(0.4, 0.2);
  ctx.lineTo(bootX + 0.9, bootY - 0.1);
  ctx.stroke();
  ctx.strokeStyle = '#aeb3b8';
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(bootX + 0.2, bootY + 0.5);
  ctx.lineTo(bootX + 1.8, bootY + 0.5);
  ctx.stroke();

  // 3. Leaning watercolor torso, arm & head
  ctx.save();
  ctx.rotate(torsoLean);

  // Coat tail for Dressage / English show coat
  if (!isRacing && !isTrail) {
    ctx.fillStyle = jacketShadow;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.52;
    ctx.beginPath();
    ctx.moveTo(-2.1, -1.6);
    ctx.lineTo(-3.4, 1.3);
    ctx.lineTo(-1.1, 1.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Slender tapered watercolor torso
  const torsoH = isRacing ? 6.6 : 7.6;
  const torsoGrad = ctx.createLinearGradient(-2.4, -torsoH, 2.4, 0.4);
  torsoGrad.addColorStop(0, jacketHi);
  torsoGrad.addColorStop(0.55, jacketBase);
  torsoGrad.addColorStop(1, jacketShadow);
  ctx.fillStyle = torsoGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-2.0, -0.4);
  ctx.quadraticCurveTo(-2.3, -torsoH * 0.55, -1.6, -torsoH);
  ctx.quadraticCurveTo(0.2, -torsoH - 0.7, 1.9, -torsoH + 0.3);
  ctx.quadraticCurveTo(2.4, -torsoH * 0.45, 1.5, -0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle cream stock tie / jockey sash accent
  if (isRacing) {
    ctx.strokeStyle = '#f3ebd8';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-1.4, -torsoH + 1.0);
    ctx.lineTo(1.5, -1.8);
    ctx.stroke();
  } else if (!facingAway && !isTrail) {
    ctx.fillStyle = '#f3ede0';
    ctx.beginPath();
    ctx.moveTo(0.2, -torsoH + 0.2);
    ctx.lineTo(1.5, -torsoH + 0.6);
    ctx.lineTo(0.8, -torsoH + 2.4);
    ctx.closePath();
    ctx.fill();
  }

  // Gloved hand & bent watercolor arm reaching toward the reins
  const handLocalX = isRacing ? 4.4 : isJumping ? 4.2 : 3.8;
  const handLocalY = isRacing ? -3.4 : isJumping ? -3.0 : -2.6;
  ctx.strokeStyle = jacketBase;
  ctx.lineWidth = 1.85;
  ctx.beginPath();
  ctx.moveTo(0.4, -torsoH + 1.4);
  ctx.quadraticCurveTo(1.8, -torsoH + 3.4, handLocalX, handLocalY);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.48;
  ctx.beginPath();
  ctx.moveTo(0.4, -torsoH + 0.6);
  ctx.quadraticCurveTo(2.2, -torsoH + 2.7, handLocalX, handLocalY - 0.5);
  ctx.stroke();
  ctx.fillStyle = isTrail ? '#e3bb97' : '#3a332f';
  ctx.beginPath();
  ctx.arc(handLocalX, handLocalY, 0.75, 0, Math.PI * 2);
  ctx.fill();

  // Compute world-relative hand position to connect fine leather reins cleanly to the bit
  const cosL = Math.cos(torsoLean);
  const sinL = Math.sin(torsoLean);
  const handWorldX = seatX - 0.3 + (handLocalX * cosL - handLocalY * sinL);
  const handWorldY = seatY - 0.6 + postLift + (handLocalX * sinL + handLocalY * cosL);

  // Natural slender storybook head
  const headX = isRacing ? 1.1 : 0.4;
  const headY = -torsoH - 2.35;
  const hairCol = '#5c4028';
  // Back hair / ponytail tucked beneath helmet or hat
  ctx.fillStyle = hairCol;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.arc(headX - 1.35, headY + 0.5, 1.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Face / back of head
  const faceGrad = ctx.createRadialGradient(headX + 0.6, headY - 0.5, 0.3, headX, headY, 2.5);
  if (facingAway) {
    faceGrad.addColorStop(0, shadeHex(hairCol, 16));
    faceGrad.addColorStop(1, shadeHex(hairCol, -18));
  } else {
    faceGrad.addColorStop(0, '#f3d4b6');
    faceGrad.addColorStop(1, '#d8aa85');
  }
  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.56;
  ctx.beginPath();
  ctx.ellipse(headX, headY, 2.25, 2.35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (!facingAway) {
    // Subtle storybook eye dot
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(headX + 1.1, headY + 0.1, 0.32, 0, Math.PI * 2);
    ctx.fill();
  }

  // Discipline Headwear
  if (isTrail) {
    // Warm felt Western cowboy hat
    ctx.fillStyle = '#b48a5b';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.56;
    ctx.beginPath();
    ctx.ellipse(headX, headY - 1.0, 4.3, 1.25, -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c49b6c';
    ctx.beginPath();
    ctx.roundRect(headX - 1.9, headY - 3.3, 3.8, 2.4, 1.0);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5c3c24';
    ctx.fillRect(headX - 1.85, headY - 1.5, 3.7, 0.6);
  } else {
    // Velvet English helmet or Racing silk helmet
    const helmCol = isRacing ? jacketBase : '#3a383e';
    const helmGrad = ctx.createRadialGradient(headX - 0.6, headY - 1.9, 0.3, headX, headY - 0.6, 2.9);
    helmGrad.addColorStop(0, shadeHex(helmCol, 28));
    helmGrad.addColorStop(1, shadeHex(helmCol, -22));
    ctx.fillStyle = helmGrad;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.58;
    ctx.beginPath();
    ctx.arc(headX, headY - 0.45, 2.55, Math.PI * 0.92, Math.PI * 2.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Slim helmet visor peak
    ctx.fillStyle = shadeHex(helmCol, -18);
    ctx.beginPath();
    ctx.moveTo(headX + 1.5, headY - 0.65);
    ctx.quadraticCurveTo(headX + 3.2, headY - 0.5, headX + 3.7, headY + 0.05);
    ctx.lineTo(headX + 1.8, headY - 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (isRacing && !facingAway) {
      // Tiny racing goggles across brow
      ctx.fillStyle = '#e7edf2';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.ellipse(headX + 1.45, headY - 0.65, 0.85, 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore(); // undo torsoLean
  ctx.restore(); // undo seat translation

  // 4. Delicate warm-leather reins & subtle bridle connecting hand to illustrated horse's bit
  ctx.strokeStyle = 'rgba(74, 48, 30, 0.82)';
  ctx.lineWidth = 0.58;
  ctx.beginPath();
  ctx.moveTo(handWorldX, handWorldY);
  ctx.quadraticCurveTo(
    (handWorldX + bitX) * 0.52,
    Math.max(handWorldY, bitY) + 1.8,
    bitX,
    bitY
  );
  ctx.stroke();

  if (!facingAway) {
    // Delicate cheekpiece & noseband on horse's head
    ctx.strokeStyle = 'rgba(74, 48, 30, 0.72)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(bitX - 3.0, bitY - 3.5);
    ctx.lineTo(bitX, bitY);
    ctx.moveTo(bitX - 1.3, bitY - 1.2);
    ctx.lineTo(bitX + 0.9, bitY - 0.2);
    ctx.stroke();
    // Tiny brass bit ring
    ctx.fillStyle = '#d8bc78';
    ctx.beginPath();
    ctx.arc(bitX, bitY, 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

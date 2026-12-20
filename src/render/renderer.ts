import { BIOME_DEFS, MAX_ELEVATION, TOOL_DEFS } from '../sim/config';
import type {
  ActionResult,
  BuildTool,
  EdgeCoord,
  FloatingEffect,
  RectBuildPlan,
  Rotation,
  SelectionTarget,
  TileCoord,
  TileObjectType,
  WorldState,
} from '../sim/types';
import { canTileGrowGrass, getGroundskeeperTractorSet } from '../sim/systems/maintenance';
import { getFeedStorageCapacity } from '../sim/systems/nutrition';
import {
  getGrandstandAccessStatus,
  getGrandstandPartnerTile,
  getMaintenanceShedEntranceOffset,
  isGrandstandAccessible,
  isMaintenanceShedFrontClear,
} from '../sim/world/accessRules';
import { getJumpClearanceStatus, isAnyJumpObstacle, isArenaJump } from '../sim/world/arenaBuilder';
import { getStallAisleOffset, isStallFrontClear } from '../sim/world/barnBuilder';
import { getRunInEntranceOffset, isRunInFrontClear } from '../sim/world/pastureBuilder';
import {
  getEdge,
  getEdgeDurability,
  getTileHeightSpan,
  isInBounds,
} from '../sim/world/tileGrid';
import { getWaterFlowField } from '../sim/world/waterFlow';
import { getPaperGrainPattern } from './storybookAtlas';
import { beginIllustratedFrame, getBiomeIllustratedSprite } from './webgl/illustratedAtlas';
import type { CameraState } from './camera';
import {
  computeHayVisualState,
  drawBarnRoof,
  drawBatchedTallGrass,
  drawEdgeStructure,
  drawGroundTile,
  drawIslandSkirt,
  drawRaceTrackBackRail,
  drawRaceTrackFrontRail,
  drawTileObject,
  drawWebGLSurfaceDetails,
  drawWoodBridgeFrontRail,
  type PortalRenderParams,
} from './drawPrimitives';
import {
  computePortalSwingSign,
  getPortalOpenAmount,
  isPortalEdgeType,
  portalEdgeKey,
  updateWorldPortalAnimations,
  type PortalAnimStore,
} from './portalAnim';
import {
  getStallDoorOpenAmount,
  sampleWindField,
  updateWorldRenderAnimations,
} from './animSystem';
import { renderWorldParticles, stepWorldParticles } from './particleFx';
import {
  drawGuestSprite,
  drawHorseSprite,
  drawLeadRope,
  drawStaffSprite,
  drawTestRiderSprite,
  entityPosToIso,
} from './entitySprites';
import { getNextTrackCursor } from '../sim/world/raceTrackBuilder';
import {
  ELEV_PX,
  fillTilePolygon,
  getEdgeVertices,
  getEdgeVisualHeight,
  getTilePolygon,
  rotateTile,
  vertexToIso,
  type ScreenPoint,
} from './isoMath';

const INTERIOR_BARN_TOOLS = new Set<BuildTool>([
  'bulldoze',
  'obj_stall',
  'obj_hay_bin',
  'obj_tack_rack',
  'obj_wash_bay',
]);

// Reusable numeric-keyed entity lookup maps (eliminates per-frame Map & `${tx},${ty}` string churn)
const ridersByTile = new Map<number, WorldState['testRiders']>();
const guestsByTile = new Map<number, WorldState['guests']>();
const horsesByTile = new Map<number, WorldState['horses']>();
const staffByTile = new Map<number, WorldState['staff']>();

// Reusable hot-loop scratch buffers (eliminates tens of thousands of per-frame object allocations)
const scratchQuad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] = [
  { sx: 0, sy: 0 },
  { sx: 0, sy: 0 },
  { sx: 0, sy: 0 },
  { sx: 0, sy: 0 },
];
const scratchEdge: EdgeCoord = { orientation: 'h', x: 0, y: 0 };
const scratchPortalParams: PortalRenderParams = {
  openAmount: 0,
  perp: { sx: 0, sy: 0 },
};
const pastureTileKeySet = new Set<number>();
const deferredEdgeOverlays = new Map<number, ((ctx: CanvasRenderingContext2D) => void)[]>();

function isBarnSolidWallEdge(type: string): boolean {
  return type === 'barn_wall' || type === 'barn_window';
}

interface PortalDrawContext {
  store: PortalAnimStore;
  pastureTileKeys: Set<number>;
  hPerp: ScreenPoint;
  vPerp: ScreenPoint;
}

let tallGrassCapacity = 0;
let tallGrassX = new Float32Array(0);
let tallGrassY = new Float32Array(0);
let tallGrassH = new Uint8Array(0);
let tallGrassPhase = new Uint8Array(0);

function ensureTallGrassScratch(maxTiles: number): void {
  if (tallGrassCapacity >= maxTiles) return;
  tallGrassCapacity = maxTiles;
  tallGrassX = new Float32Array(maxTiles);
  tallGrassY = new Float32Array(maxTiles);
  tallGrassH = new Uint8Array(maxTiles);
  tallGrassPhase = new Uint8Array(maxTiles);
}

export interface RenderOptions {
  showGrid: boolean;
  cutawayRoofs: boolean;
  showFacilityOverlay: boolean;
  showMaintenanceOverlay?: boolean;
  activeTool: BuildTool;
  placementFacing?: Rotation;
  zonePaintStaffId: string | null;
  activeTrackBuildId?: string | null;
  hoverTile: TileCoord | null;
  hoverEdge: EdgeCoord | null;
  hoverCheck: ActionResult | null;
  rectPreview?: RectBuildPlan | null;
  zoneRectPreview?: { tiles: TileCoord[]; color: string; mode: 'add' | 'remove' } | null;
  rectAnchor?: TileCoord | null;
  selection: SelectionTarget;
  floatingEffects?: FloatingEffect[];
  timeSec: number;
  /** When true, sky/terrain/water/skirt are rendered underneath by PixiWorldRenderer (WebGL2) */
  skipTerrainAndWater?: boolean;
  /** When true, micro-particles are rendered natively by PixiJS WebGL2 ParticleLayer */
  skipParticles?: boolean;
}

// Smooth per-world roof cutaway cross-fade alpha (1.0 = solid roof, 0.0 = cutaway open)
const worldRoofOpacity = new WeakMap<WorldState, number>();

/**
 * Compute a 6-bit waterfall neighbor mask relative to a cliff waterfall tile's `cliffTopSide` (0..3):
 * - bit 0 (1): water/bridge on top crest side (rel 0)
 * - bit 1 (2): water/bridge on right flank (rel 1)
 * - bit 2 (4): water/bridge on bottom plunge side (rel 2)
 * - bit 3 (8): water/bridge on left flank (rel 3)
 * - bit 4 (16): top neighbor is also a steep waterfall (span >= 2)
 * - bit 5 (32): bottom neighbor is also a steep waterfall (span >= 2)
 */
export function computeWaterfallNeighborMask(
  world: WorldState,
  wx: number,
  wy: number,
  rot: 0 | 1 | 2 | 3,
  cliffTopSide: 0 | 1 | 2 | 3
): number {
  const { size, tiles, heights } = world;
  let mask = 0;
  for (let rel = 0; rel < 4; rel++) {
    const rotSide = (cliffTopSide + rel) & 3;
    const worldDir = (rotSide + rot) & 3;
    const nx = wx + (worldDir === 1 ? 1 : worldDir === 3 ? -1 : 0);
    const ny = wy + (worldDir === 2 ? 1 : worldDir === 0 ? -1 : 0);
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    const ns = tiles[ny][nx].surface;
    if (ns === 'water' || ns === 'wood_bridge') {
      mask |= 1 << rel;
      if (ns === 'water' && getTileHeightSpan(heights, nx, ny) >= 2) {
        if (rel === 0) mask |= 16;
        else if (rel === 2) mask |= 32;
      }
    }
  }
  return mask;
}

/**
 * Return the rotated quad side index (0..3) corresponding to the highest-elevation 3D cliff crest edge.
 * Evaluates strictly in world space first (0=N, 1=E, 2=S, 3=W) and rotates the winner ONCE at the end
 * so waterfalls and rock strata are 100% invariant across all 4 camera rotations — even on corner
 * cliffs where two world edges tie in elevation.
 */
export function computeCliffTopSide(
  heights: number[][],
  wx: number,
  wy: number,
  rotation: 0 | 1 | 2 | 3,
  waterInDir = -1,
  waterOutDir = -1
): 0 | 1 | 2 | 3 {
  const h0 = heights[wy][wx];
  const h1 = heights[wy][wx + 1];
  const h2 = heights[wy + 1][wx + 1];
  const h3 = heights[wy + 1][wx];

  // Prefer cascading cleanly INTO the downstream water neighbor (opposite of waterOutDir),
  // with secondary preference for the upstream water neighbor (waterInDir).
  const crestFromOut = waterOutDir >= 0 ? ((waterOutDir + 2) & 3) : -1;
  const bonus = (worldSide: number) =>
    (crestFromOut === worldSide ? 0.35 : 0) + (waterInDir === worldSide ? 0.2 : 0);

  const s0 = h0 + h1 + bonus(0); // World North
  const s1 = h1 + h2 + bonus(1); // World East
  const s2 = h2 + h3 + bonus(2); // World South
  const s3 = h3 + h0 + bonus(3); // World West

  let bestWorldSide = 0;
  let bestVal = s0;
  if (s1 > bestVal) { bestVal = s1; bestWorldSide = 1; }
  if (s2 > bestVal) { bestVal = s2; bestWorldSide = 2; }
  if (s3 > bestVal) { bestWorldSide = 3; }

  return ((bestWorldSide - rotation + 4) & 3) as 0 | 1 | 2 | 3;
}
function computeSlopeShade(
  heights: number[][],
  wx: number,
  wy: number,
  rotation: 0 | 1 | 2 | 3
): number {
  const h0 = heights[wy][wx];
  const h1 = heights[wy][wx + 1];
  const h2 = heights[wy + 1][wx + 1];
  const h3 = heights[wy + 1][wx];
  let top: number;
  let right: number;
  let bottom: number;
  let left: number;
  if (rotation === 0) {
    top = h0; right = h1; bottom = h2; left = h3;
  } else if (rotation === 1) {
    top = h1; right = h2; bottom = h3; left = h0;
  } else if (rotation === 2) {
    top = h2; right = h3; bottom = h0; left = h1;
  } else {
    top = h3; right = h0; bottom = h1; left = h2;
  }
  // Match WebGL2 upper-left estate sunlight: back-left (+grx) brightest, front-left (-gry) warm lit,
  // back-right (+gry) soft shaded, front-right (-grx) deeply shaded
  const grx = (right - top + (bottom - left)) * 0.5;
  const gry = (left - top + (bottom - right)) * 0.5;
  const facetShade = Math.tanh((grx * 0.68 - gry * 0.42) * 0.92);
  return Math.round(facetShade * 32);
}

/**
 * Fast zero-allocation edge check & draw for a rotated tile side:
 * baseIdx: 0 = backRight, 1 = frontRight, 2 = frontLeft, 3 = backLeft.
 */
const PATHSIDE_EDGE_OBJECTS = new Set<TileObjectType>([
  'bench',
  'trash_bin',
  'hitching_post',
  'trailhead',
]);

function isPathSurfaceForCurb(surface: string): boolean {
  return surface === 'path_gravel' || surface === 'path_cobble' || surface === 'bridle_trail';
}

function isWalkwaySurface(surface: string): boolean {
  return isPathSurfaceForCurb(surface) || surface === 'wood_bridge';
}

/**
 * Determine which rotated screen edge (0=back-right, 1=front-right, 2=front-left, 3=back-left)
 * a pathside prop (bench, trash bin, hitching post) should tuck against so the walkway stays open.
 * Evaluated strictly in world space first so props stay anchored to the exact same curb on Q/E rotation!
 */
export function computePathEdgeSide(
  world: WorldState,
  wx: number,
  wy: number,
  rot: Rotation,
  objType: TileObjectType
): (0 | 1 | 2 | 3) | undefined {
  if (!PATHSIDE_EDGE_OBJECTS.has(objType)) return undefined;
  const tile = world.tiles[wy]?.[wx];
  const allowCurb =
    tile && (isPathSurfaceForCurb(tile.surface) || (objType === 'trailhead' && tile.surface === 'grass'));
  if (!allowCurb) return undefined;

  const { size, tiles, hEdges, vEdges } = world;
  const worldDirs: [number, number][] = [
    [0, -1], // 0: North
    [1, 0],  // 1: East
    [0, 1],  // 2: South
    [-1, 0], // 3: West
  ];
  const worldTieBias = [0.4, 0.1, 0.2, 0.3];

  let bestWorldSide = 0;
  let bestScore = -999;

  for (let ws = 0; ws < 4; ws++) {
    const [dx, dy] = worldDirs[ws];
    const edgeVal =
      ws === 0
        ? hEdges[wy][wx]
        : ws === 1
          ? vEdges[wy][wx + 1]
          : ws === 2
            ? hEdges[wy + 1][wx]
            : vEdges[wy][wx];

    let score = worldTieBias[ws];
    if (edgeVal === 'barn_door' || edgeVal === 'pasture_gate' || edgeVal === 'arena_gate') {
      // Never tuck a bench or bin across a doorway or gate!
      score -= 20;
    } else if (edgeVal !== 'none') {
      // Solid barn wall, window, pasture fence, or arena rail -> ideal backing curb!
      score += 10;
    } else {
      const nx = wx + dx;
      const ny = wy + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) {
        score += 5;
      } else if (!isWalkwaySurface(tiles[ny][nx].surface)) {
        // Non-path neighbor (grass, dirt, sand, barn foundation, water) -> natural path curb!
        score += 6;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestWorldSide = ws;
    }
  }

  return ((bestWorldSide - rot + 4) & 3) as 0 | 1 | 2 | 3;
}

function drawEdgeForRotatedSide(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  wx: number,
  wy: number,
  baseIdx: 0 | 1 | 2 | 3,
  rotation: 0 | 1 | 2 | 3,
  showMaintOverlay: boolean,
  portalCtx?: PortalDrawContext
): void {
  const side = (baseIdx + rotation) & 3;
  if (side === 0) {
    if (world.hEdges[wy][wx] === 'none') return;
    scratchEdge.orientation = 'h';
    scratchEdge.x = wx;
    scratchEdge.y = wy;
  } else if (side === 1) {
    if (world.vEdges[wy][wx + 1] === 'none') return;
    scratchEdge.orientation = 'v';
    scratchEdge.x = wx + 1;
    scratchEdge.y = wy;
  } else if (side === 2) {
    if (world.hEdges[wy + 1][wx] === 'none') return;
    scratchEdge.orientation = 'h';
    scratchEdge.x = wx;
    scratchEdge.y = wy + 1;
  } else {
    if (world.vEdges[wy][wx] === 'none') return;
    scratchEdge.orientation = 'v';
    scratchEdge.x = wx;
    scratchEdge.y = wy;
  }
  drawEdgeCoord(ctx, world, scratchEdge, rotation, 1, showMaintOverlay, portalCtx);
}

function drawEdgeCoord(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  edge: EdgeCoord,
  rotation: 0 | 1 | 2 | 3,
  alpha = 1,
  showMaintOverlay = false,
  portalCtx?: PortalDrawContext
): void {
  const edgeType = getEdge(world, edge);
  if (edgeType === 'none') return;
  const dur = getEdgeDurability(world, edge);
  const [[vx1, vy1], [vx2, vy2]] = getEdgeVertices(edge);
  const p1 = vertexToIso(vx1, vy1, world.heights[vy1][vx1], rotation, world.size);
  const p2 = vertexToIso(vx2, vy2, world.heights[vy2][vx2], rotation, world.size);

  let portalParam: PortalRenderParams | undefined;
  if (portalCtx && isPortalEdgeType(edgeType)) {
    const openAmount = getPortalOpenAmount(portalCtx.store, edge, world.size);
    const isBarnDoor = edgeType === 'barn_door';
    if (isBarnDoor || openAmount > 0.001 || (edgeType === 'pasture_gate' && dur <= 0)) {
      const sign = computePortalSwingSign(world, edge, edgeType, portalCtx.pastureTileKeys);
      const basePerp = edge.orientation === 'h' ? portalCtx.hPerp : portalCtx.vPerp;
      scratchPortalParams.openAmount = openAmount;
      scratchPortalParams.perp.sx = basePerp.sx * sign;
      scratchPortalParams.perp.sy = basePerp.sy * sign;

      if (isBarnDoor) {
        const orient = edge.orientation;
        const ex = edge.x;
        const ey = edge.y;
        const prevEdge: EdgeCoord =
          orient === 'h'
            ? { orientation: 'h', x: ex - 1, y: ey }
            : { orientation: 'v', x: ex, y: ey - 1 };
        const nextEdge: EdgeCoord =
          orient === 'h'
            ? { orientation: 'h', x: ex + 1, y: ey }
            : { orientation: 'v', x: ex, y: ey + 1 };
        scratchPortalParams.hasBarnWallPrev = isBarnSolidWallEdge(getEdge(world, prevEdge));
        scratchPortalParams.hasBarnWallNext = isBarnSolidWallEdge(getEdge(world, nextEdge));
        const worldSize = world.size;
        scratchPortalParams.deferToLaterNeighbor = (side, drawFn) => {
          const target = side === 'prev' ? prevEdge : nextEdge;
          const key = portalEdgeKey(target.orientation, target.x, target.y, worldSize);
          const list = deferredEdgeOverlays.get(key);
          if (list) list.push(drawFn);
          else deferredEdgeOverlays.set(key, [drawFn]);
        };
      } else {
        scratchPortalParams.hasBarnWallPrev = undefined;
        scratchPortalParams.hasBarnWallNext = undefined;
        scratchPortalParams.deferToLaterNeighbor = undefined;
      }
      portalParam = scratchPortalParams;
    }
  }

  const edgeSeed = (edge.orientation === 'h' ? 0 : 10000) + edge.y * 131 + edge.x * 17;
  drawEdgeStructure(ctx, p1, p2, edgeType, alpha, dur, portalParam, edgeSeed);

  if (portalCtx && deferredEdgeOverlays.size > 0) {
    const eKey = portalEdgeKey(edge.orientation, edge.x, edge.y, world.size);
    const queued = deferredEdgeOverlays.get(eKey);
    if (queued) {
      for (let i = 0; i < queued.length; i++) queued[i](ctx);
      deferredEdgeOverlays.delete(eKey);
    }
  }

  if (showMaintOverlay && dur < 58) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy - 2);
    ctx.lineTo(p2.sx, p2.sy - 2);
    ctx.strokeStyle = dur <= 0 ? '#ff2e2e' : '#ffae2b';
    ctx.lineWidth = dur <= 0 ? 5 : 3.5;
    ctx.stroke();
    ctx.restore();
  }
}

function fillQuadOverlay(
  ctx: CanvasRenderingContext2D,
  quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint],
  fill: string,
  stroke?: string,
  lineWidth = 2
): void {
  ctx.beginPath();
  ctx.moveTo(quad[0].sx, quad[0].sy);
  ctx.lineTo(quad[1].sx, quad[1].sy);
  ctx.lineTo(quad[2].sx, quad[2].sy);
  ctx.lineTo(quad[3].sx, quad[3].sy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

export function renderWorld(
  ctx: CanvasRenderingContext2D,
  viewportW: number,
  viewportH: number,
  world: WorldState,
  cam: CameraState,
  opts: RenderOptions
): void {
  beginIllustratedFrame();
  const { size, heights, tiles } = world;
  const rot = cam.rotation;
  const biome = world.biome ?? 'meadow';
  const biomeDef = BIOME_DEFS[biome] ?? BIOME_DEFS.meadow;

  const skipTerrain = Boolean(opts.skipTerrainAndWater);
  if (skipTerrain) {
    ctx.clearRect(0, 0, viewportW, viewportH);
  } else {
    // Sky / backdrop gradient (responds smoothly to both biome & live weather!)
    const bgGrad = ctx.createLinearGradient(0, 0, 0, viewportH);
    const skyStops =
      world.weather === 'snowy'
        ? biomeDef.skySnowy
        : world.weather === 'rainy'
          ? biomeDef.skyRainy
          : world.weather === 'partly_cloudy'
            ? biomeDef.skyCloudy
            : biomeDef.skySunny;
    bgGrad.addColorStop(0, skyStops[0]);
    bgGrad.addColorStop(0.55, skyStops[1]);
    bgGrad.addColorStop(1, skyStops[2]);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, viewportW, viewportH);
  }

  ctx.save();
  ctx.translate(viewportW / 2, viewportH / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  // Viewport frustum bounds in world-iso pixels (with generous margins for tall trees, walls, roofs & skirts)
  const halfViewW = viewportW / (2 * cam.zoom);
  const halfViewH = viewportH / (2 * cam.zoom);
  const viewMinX = cam.x - halfViewW - 96;
  const viewMaxX = cam.x + halfViewW + 96;
  const viewMinY = cam.y - halfViewH - 120;
  const viewMaxY = cam.y + halfViewH + 110;
  const maxElevPx = MAX_ELEVATION * ELEV_PX;
  const isRotatedTileVisible = (rx: number, ry: number): boolean => {
    const approxX = (rx - ry) * 32;
    if (approxX + 32 < viewMinX || approxX - 32 > viewMaxX) return false;
    const approxY = (rx + ry + 1) * 16;
    // Account for max elevation upward shift (MAX_ELEVATION * ELEV_PX)
    return approxY >= viewMinY && approxY - maxElevPx <= viewMaxY;
  };

  // Compute 12-bit 4-side + diagonal connection bitmask for a wood_bridge tile (0=water, 1=bridge, 2=land per rotated side)
  const computeBridgeConnMask = (wx: number, wy: number): number => {
    const dxOf = (rotSide: number) => {
      const wd = (rotSide + rot) & 3;
      return wd === 1 ? 1 : wd === 3 ? -1 : 0;
    };
    const dyOf = (rotSide: number) => {
      const wd = (rotSide + rot) & 3;
      return wd === 2 ? 1 : wd === 0 ? -1 : 0;
    };
    const classify = (nx: number, ny: number): number => {
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) return 0;
      const s = tiles[ny][nx].surface;
      if (s === 'wood_bridge') return 1;
      if (s === 'water') return 0;
      return 2; // dry land / path / trail
    };
    const dx0 = dxOf(0), dy0 = dyOf(0);
    const dx1 = dxOf(1), dy1 = dyOf(1);
    const dx2 = dxOf(2), dy2 = dyOf(2);
    const dx3 = dxOf(3), dy3 = dyOf(3);
    const s0 = classify(wx + dx0, wy + dy0);
    const s1 = classify(wx + dx1, wy + dy1);
    const s2 = classify(wx + dx2, wy + dy2);
    const s3 = classify(wx + dx3, wy + dy3);
    const d0 = classify(wx + dx3 + dx0, wy + dy3 + dy0) === 1 ? 256 : 0;
    const d1 = classify(wx + dx0 + dx1, wy + dy0 + dy1) === 1 ? 512 : 0;
    const d2 = classify(wx + dx1 + dx2, wy + dy1 + dy2) === 1 ? 1024 : 0;
    const d3 = classify(wx + dx2 + dx3, wy + dy2 + dy3) === 1 ? 2048 : 0;
    return s0 | (s1 << 2) | (s2 << 4) | (s3 << 6) | d0 | d1 | d2 | d3;
  };

  // Fast 4-bit rotated-side neighbor connection mask for gravel paths, bridle trails, and derby tracks
  const computeSurfaceConnMask = (wx: number, wy: number, surf: TileCoord extends never ? never : WorldState['tiles'][number][number]['surface']): number => {
    const matches = (nx: number, ny: number): boolean => {
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) return false;
      const ns = tiles[ny][nx].surface;
      if (surf === 'path_gravel' || surf === 'path_cobble') {
        return ns === 'path_gravel' || ns === 'path_cobble' || ns === 'wood_bridge' || ns === 'barn_floor';
      }
      if (surf === 'water') {
        return ns === 'water' || ns === 'wood_bridge';
      }
      if (surf === 'bridle_trail') {
        return ns === 'bridle_trail' || ns === 'wood_bridge' || ns === 'dirt' || ns === 'path_gravel' || ns === 'path_cobble';
      }
      if (surf === 'track_turf' || surf === 'track_dirt') {
        return ns === 'track_turf' || ns === 'track_dirt';
      }
      return ns === surf;
    };
    let mask = 0;
    for (let s = 0; s < 4; s++) {
      const wd = (s + rot) & 3;
      const nx = wx + (wd === 1 ? 1 : wd === 3 ? -1 : 0);
      const ny = wy + (wd === 2 ? 1 : wd === 0 ? -1 : 0);
      if (matches(nx, ny)) mask |= 1 << s;
    }
    return mask;
  };

  // PASS 1: Ground tiles + island skirts (back-to-front by rotated depth, frustum-culled, zero per-tile allocations)
  const maxIdx = size - 1;
  const isSnowy = world.weather === 'snowy';
  const waterFlow = getWaterFlowField(world);
  ensureTallGrassScratch(size * size);
  let tallGrassCount = 0;

  for (let depth = 0; depth <= maxIdx * 2; depth++) {
    const rxStart = Math.max(0, depth - maxIdx);
    const rxEnd = Math.min(maxIdx, depth);
    for (let rx = rxStart; rx <= rxEnd; rx++) {
      const ry = depth - rx;
      if (!isRotatedTileVisible(rx, ry)) continue;
      let wx: number;
      let wy: number;
      if (rot === 0) {
        wx = rx; wy = ry;
      } else if (rot === 1) {
        wx = maxIdx - ry; wy = rx;
      } else if (rot === 2) {
        wx = maxIdx - rx; wy = maxIdx - ry;
      } else {
        wx = ry; wy = maxIdx - rx;
      }
      const tile = tiles[wy][wx];
      const tileSpan = getTileHeightSpan(heights, wx, wy);
      const tileIsCliff = tileSpan >= 2;
      const flowIdx = wy * size + wx;
      const cliffTopSide = tileIsCliff
        ? computeCliffTopSide(
            heights,
            wx,
            wy,
            rot,
            tile.surface === 'water' ? waterFlow.inDir[flowIdx] : -1,
            tile.surface === 'water' ? waterFlow.outDir[flowIdx] : -1
          )
        : 0;
      fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
      const slopeShade = computeSlopeShade(heights, wx, wy, rot);
      const bridgeConnMask = tile.surface === 'wood_bridge' ? computeBridgeConnMask(wx, wy) : 0;
      const surfConnMask =
        tile.surface === 'path_gravel' ||
        tile.surface === 'path_cobble' ||
        tile.surface === 'water' ||
        tile.surface === 'bridle_trail' ||
        tile.surface === 'track_turf' ||
        tile.surface === 'track_dirt'
          ? computeSurfaceConnMask(wx, wy, tile.surface)
          : 0;
      const wfNeighborMask =
        tile.surface === 'water' && tileIsCliff
          ? computeWaterfallNeighborMask(world, wx, wy, rot, cliffTopSide)
          : 0;
      if (skipTerrain) {
        if (tile.surface === 'wood_bridge') {
          drawGroundTile(
            ctx,
            scratchQuad,
            tile.surface,
            wx,
            wy,
            slopeShade,
            false,
            opts.timeSec,
            tile,
            biome,
            isSnowy,
            true,
            tileSpan,
            waterFlow.kind[flowIdx],
            waterFlow.inMask[flowIdx],
            waterFlow.outMask[flowIdx],
            rot,
            cliffTopSide,
            bridgeConnMask,
            wfNeighborMask,
            surfConnMask,
            true
          );
        } else if (
          tile.surface === 'water' ||
          tile.surface === 'sand' ||
          tile.surface === 'fiber_sand' ||
          tile.surface === 'track_turf' ||
          tile.surface === 'track_dirt'
        ) {
          const isW = (tx: number, ty: number) =>
            tx >= 0 &&
            ty >= 0 &&
            tx < size &&
            ty < size &&
            (tiles[ty][tx].surface === 'water' || tiles[ty][tx].surface === 'wood_bridge');
          const isPondBlock =
            tile.surface === 'water' &&
            ((isW(wx - 1, wy - 1) && isW(wx, wy - 1) && isW(wx - 1, wy)) ||
              (isW(wx + 1, wy - 1) && isW(wx, wy - 1) && isW(wx + 1, wy)) ||
              (isW(wx - 1, wy + 1) && isW(wx, wy + 1) && isW(wx - 1, wy)) ||
              (isW(wx + 1, wy + 1) && isW(wx, wy + 1) && isW(wx + 1, wy)));
          drawWebGLSurfaceDetails(
            ctx,
            scratchQuad,
            tile.surface,
            wx,
            wy,
            opts.timeSec,
            biome,
            isSnowy,
            tileSpan,
            surfConnMask,
            tile.footingQuality ?? 100,
            waterFlow.kind[flowIdx],
            waterFlow.inMask[flowIdx],
            waterFlow.outMask[flowIdx],
            rot,
            isPondBlock,
            tile.manure ?? 0,
            cliffTopSide,
            wfNeighborMask
          );
        }
      } else {
        drawGroundTile(
          ctx,
          scratchQuad,
          tile.surface,
          wx,
          wy,
          slopeShade,
          opts.showGrid,
          opts.timeSec,
          tile,
          biome,
          isSnowy,
          true,
          tileSpan,
          waterFlow.kind[flowIdx],
          waterFlow.inMask[flowIdx],
          waterFlow.outMask[flowIdx],
          rot,
          cliffTopSide,
          bridgeConnMask,
          wfNeighborMask,
          surfConnMask,
          false,
          true
        );
      }

      if (!tileIsCliff && canTileGrowGrass(tile) && (tile.grassHeight ?? 20) > 58) {
        tallGrassX[tallGrassCount] = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
        tallGrassY[tallGrassCount] = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
        tallGrassH[tallGrassCount] = (tile.grassHeight ?? 20) > 80 ? 2 : 1;
        tallGrassPhase[tallGrassCount] = (wx + wy) & 1;
        tallGrassCount++;
      }

      // Maintenance Heatmap Overlay highlights overgrown grass, manure, worn turf, dirty stalls & wilted flowers
      if (opts.showMaintenanceOverlay) {
        let severity: 'none' | 'warn' | 'crit' = 'none';
        if (tile.object?.type === 'stall' && (tile.object.cleanliness ?? 100) < 65) {
          severity = (tile.object.cleanliness ?? 100) < 35 ? 'crit' : 'warn';
        } else if (tile.object?.type === 'tack_rack' && (tile.object.tackCondition ?? 100) < 65) {
          severity = (tile.object.tackCondition ?? 100) < 35 ? 'crit' : 'warn';
        } else if (tile.object?.type === 'water_trough' && (tile.object.troughLevel ?? 100) < 48) {
          severity = (tile.object.troughLevel ?? 100) < 20 ? 'crit' : 'warn';
        } else if (tile.object?.type === 'hay_feeder' && (tile.object.hayLevel ?? 100) < 45) {
          severity = (tile.object.hayLevel ?? 100) < 15 ? 'crit' : 'warn';
        } else if (tile.object?.type === 'flowers' && (tile.flowerWater ?? 100) < 48) {
          severity = 'warn';
        } else if (
          tile.surface === 'grass' &&
          ((tile.manure ?? 0) > 42 || (tile.grazingHealth ?? 100) < 52)
        ) {
          severity = (tile.manure ?? 0) > 70 || (tile.grazingHealth ?? 100) < 28 ? 'crit' : 'warn';
        } else if (!tileIsCliff && canTileGrowGrass(tile) && (tile.grassHeight ?? 20) > 65) {
          severity = 'warn';
        } else if (
          (tile.surface === 'sand' ||
            tile.surface === 'fiber_sand' ||
            tile.surface === 'dirt' ||
            tile.surface === 'track_dirt' ||
            tile.surface === 'track_turf') &&
          (tile.footingQuality ?? 100) < 65
        ) {
          severity = 'warn';
        }
        if (severity !== 'none') {
          fillQuadOverlay(
            ctx,
            scratchQuad,
            severity === 'crit' ? 'rgba(255, 55, 45, 0.38)' : 'rgba(255, 185, 45, 0.30)',
            severity === 'crit' ? '#ff3b30' : '#ffb82e',
            1.4
          );
        }
      }

      // Draw diorama earth skirt on the two front-most edges of the island (WebGL2 renders its own skirt mesh)
      if (!skipTerrain) {
        if (rx === maxIdx) {
          drawIslandSkirt(ctx, scratchQuad[1], scratchQuad[2], 24, true, biome);
        }
        if (ry === maxIdx) {
          drawIslandSkirt(ctx, scratchQuad[3], scratchQuad[2], 24, false, biome);
        }
      }
    }
  }

  // PASS 1.1: Batched Tall Grass Tufts across all visible overgrown tiles (medium vs very tall + seed heads)
  if (tallGrassCount > 0) {
    drawBatchedTallGrass(
      ctx,
      tallGrassX,
      tallGrassY,
      tallGrassH,
      tallGrassPhase,
      tallGrassCount,
      opts.timeSec,
      cam.zoom,
      biome
    );
  }

  // PASS 1.5: Selection & Facility Region Highlights on Ground
  if (opts.showFacilityOverlay) {
    for (const p of world.pastures) {
      for (const cell of p.tiles) {
        const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
        fillQuadOverlay(ctx, quad, 'rgba(72, 214, 118, 0.22)');
      }
    }
    for (const b of world.barns) {
      for (const cell of b.tiles) {
        const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
        fillQuadOverlay(
          ctx,
          quad,
          b.enclosed ? 'rgba(245, 185, 66, 0.24)' : 'rgba(235, 110, 66, 0.25)'
        );
      }
    }
    for (const a of world.arenas ?? []) {
      for (const cell of a.tiles) {
        const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
        fillQuadOverlay(
          ctx,
          quad,
          a.kind === 'jumping' ? 'rgba(66, 155, 245, 0.18)' : 'rgba(186, 104, 245, 0.18)'
        );
      }
    }
  }

  if (opts.selection) {
    if (opts.selection.kind === 'tile') {
      const { x, y } = opts.selection;
      if (isInBounds(x, y, size)) {
        const quad = getTilePolygon(x, y, heights, rot, size);
        fillQuadOverlay(ctx, quad, 'rgba(255, 240, 120, 0.26)', '#ffe95c', 2.2);
      }
    } else if (opts.selection.kind === 'barn') {
      const selectedId = opts.selection.id;
      const barn = world.barns.find((b) => b.id === selectedId);
      if (barn) {
        for (const cell of barn.tiles) {
          const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
          fillQuadOverlay(ctx, quad, 'rgba(255, 198, 70, 0.28)', '#ffd24d', 1.6);
        }
      }
    } else if (opts.selection.kind === 'pasture') {
      const selectedId = opts.selection.id;
      const pasture = world.pastures.find((p) => p.id === selectedId);
      if (pasture) {
        for (const cell of pasture.tiles) {
          const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
          fillQuadOverlay(ctx, quad, 'rgba(85, 230, 130, 0.28)', '#62f08d', 1.6);
        }
      }
    } else if (opts.selection.kind === 'arena') {
      const selectedId = opts.selection.id;
      const arena = world.arenas?.find((a) => a.id === selectedId);
      if (arena) {
        for (const cell of arena.tiles) {
          const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
          fillQuadOverlay(ctx, quad, 'rgba(72, 168, 255, 0.25)', '#57b4ff', 1.6);
        }
      }
    } else if (opts.selection.kind === 'trail') {
      const selectedId = opts.selection.id;
      const trail = world.trails?.find((t) => t.id === selectedId);
      if (trail) {
        for (const cell of trail.tiles) {
          const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
          fillQuadOverlay(ctx, quad, 'rgba(140, 224, 96, 0.3)', '#78e05c', 1.6);
        }
      }
    } else if (opts.selection.kind === 'track') {
      const selectedId = opts.selection.id;
      const track = world.raceTracks?.find((t) => t.id === selectedId);
      if (track) {
        for (const p of track.pieces) {
          for (const cell of p.tiles) {
            const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
            fillQuadOverlay(ctx, quad, 'rgba(255, 200, 72, 0.26)', '#ffc947', 1.8);
          }
        }
      }
    }
  }

  // Advance 60 FPS sub-tick entity interpolation, wind field & Dutch stall door animations
  const { store: animStore, dtSec: animDtSec } = updateWorldRenderAnimations(world, opts.timeSec);

  // Group test riders & guests by smoothed integer tile index (ty * size + tx) for clean depth sorting
  ridersByTile.clear();
  for (const r of world.testRiders ?? []) {
    const sm = animStore.entities.get(r.id);
    const rxPos = sm ? sm.renderX : r.x;
    const ryPos = sm ? sm.renderY : r.y;
    const tx = Math.max(0, Math.min(size - 1, Math.floor(rxPos)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(ryPos)));
    const k = ty * size + tx;
    const arr = ridersByTile.get(k);
    if (arr) arr.push(r);
    else ridersByTile.set(k, [r]);
  }
  guestsByTile.clear();
  for (const g of world.guests ?? []) {
    const sm = animStore.entities.get(g.id);
    const gxPos = sm ? sm.renderX : g.x;
    const gyPos = sm ? sm.renderY : g.y;
    const tx = Math.max(0, Math.min(size - 1, Math.floor(gxPos)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(gyPos)));
    const k = ty * size + tx;
    const arr = guestsByTile.get(k);
    if (arr) arr.push(g);
    else guestsByTile.set(k, [g]);
  }

  // Staff Work Zone Overlay (when painting a staff zone or inspecting a staff member)
  const activeZoneStaffId =
    opts.activeTool === 'zone_paint'
      ? opts.zonePaintStaffId
      : opts.selection?.kind === 'staff'
        ? opts.selection.id
        : null;
  if (activeZoneStaffId) {
    const staffer = world.staff.find((s) => s.id === activeZoneStaffId);
    if (staffer) {
      for (const key of staffer.workZone) {
        const [xs, ys] = key.split(',');
        const zx = Number(xs);
        const zy = Number(ys);
        if (!isInBounds(zx, zy, size)) continue;
        const quad = getTilePolygon(zx, zy, heights, rot, size);
        fillQuadOverlay(ctx, quad, `${staffer.zoneColor}44`, staffer.zoneColor, 1.8);
      }
    }
  }

  // Group horses and staff by their current smoothed integer tile index for clean isometric depth sorting
  horsesByTile.clear();
  for (const h of world.horses) {
    const sm = animStore.entities.get(h.id);
    const hxPos = sm ? sm.renderX : h.x;
    const hyPos = sm ? sm.renderY : h.y;
    const tx = Math.max(0, Math.min(size - 1, Math.floor(hxPos)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(hyPos)));
    const k = ty * size + tx;
    const arr = horsesByTile.get(k);
    if (arr) arr.push(h);
    else horsesByTile.set(k, [h]);
  }
  staffByTile.clear();
  for (const s of world.staff) {
    const sm = animStore.entities.get(s.id);
    const sxPos = sm ? sm.renderX : s.x;
    const syPos = sm ? sm.renderY : s.y;
    const tx = Math.max(0, Math.min(size - 1, Math.floor(sxPos)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(syPos)));
    const k = ty * size + tx;
    const arr = staffByTile.get(k);
    if (arr) arr.push(s);
    else staffByTile.set(k, [s]);
  }

  // PASS 2: Back border edges -> Tile objects -> Front edges (exact isometric painter's order!)
  const autoCutaway =
    opts.cutawayRoofs ||
    Boolean(opts.showMaintenanceOverlay) ||
    INTERIOR_BARN_TOOLS.has(opts.activeTool);
  const tractorStaffIds = getGroundskeeperTractorSet(world);
  const particlePool = stepWorldParticles(world, animStore, animDtSec, tractorStaffIds);
  const hayStock = computeHayVisualState(
    world.feedInventory?.grass_hay ?? 0,
    world.feedInventory?.alfalfa ?? 0,
    getFeedStorageCapacity(world)
  );

  // Smooth open/close animations for barn doors, pasture gates, and arena gates
  const portalStore = updateWorldPortalAnimations(world, opts.timeSec);
  deferredEdgeOverlays.clear();
  pastureTileKeySet.clear();
  for (const p of world.pastures) {
    for (const t of p.tiles) {
      pastureTileKeySet.add(t.y * size + t.x);
    }
  }
  const isoOrigin = vertexToIso(0, 0, 0, rot, size);
  const isoPlusY = vertexToIso(0, 1, 0, rot, size);
  const isoPlusX = vertexToIso(1, 0, 0, rot, size);
  const portalCtx: PortalDrawContext = {
    store: portalStore,
    pastureTileKeys: pastureTileKeySet,
    hPerp: { sx: isoPlusY.sx - isoOrigin.sx, sy: isoPlusY.sy - isoOrigin.sy },
    vPerp: { sx: isoPlusX.sx - isoOrigin.sx, sy: isoPlusX.sy - isoOrigin.sy },
  };

  // Compute smooth barn roof opacity BEFORE Pass 2 so roofs depth-sort cleanly inside the painter's loop!
  const targetRoofAlpha = autoCutaway ? 0 : 1;
  const prevRoofAlpha = worldRoofOpacity.get(world) ?? targetRoofAlpha;
  const nextRoofAlpha =
    Math.abs(targetRoofAlpha - prevRoofAlpha) < 0.02
      ? targetRoofAlpha
      : prevRoofAlpha + (targetRoofAlpha - prevRoofAlpha) * 0.24;
  worldRoofOpacity.set(world, nextRoofAlpha);

  interface ScheduledBarnRoof {
    barn: (typeof world.barns)[number];
    minRx: number;
    maxRx: number;
    minRy: number;
    maxRy: number;
    roofDepth: number;
  }

  const activeBarnRoofs: ScheduledBarnRoof[] = [];
  const barnRoofsByDepth = new Map<number, ScheduledBarnRoof[]>();
  const deferredTilesByDepth = new Map<number, [number, number][]>();

  if (nextRoofAlpha > 0.02 && world.barns.length > 0) {
    for (const barn of world.barns) {
      if (!barn.enclosed || barn.tiles.length === 0) continue;
      let minRx = Infinity;
      let maxRx = -Infinity;
      let minRy = Infinity;
      let maxRy = -Infinity;
      for (const c of barn.tiles) {
        let crx: number;
        let cry: number;
        if (rot === 0) {
          crx = c.x; cry = c.y;
        } else if (rot === 1) {
          crx = c.y; cry = maxIdx - c.x;
        } else if (rot === 2) {
          crx = maxIdx - c.x; cry = maxIdx - c.y;
        } else {
          crx = maxIdx - c.y; cry = c.x;
        }
        if (crx < minRx) minRx = crx;
        if (crx > maxRx) maxRx = crx;
        if (cry < minRy) minRy = cry;
        if (cry > maxRy) maxRy = cry;
      }
      activeBarnRoofs.push({
        barn,
        minRx,
        maxRx,
        minRy,
        maxRy,
        roofDepth: maxRx + maxRy,
      });
    }
    // If barn B sits strictly in front of barn A (partially at lower diagonal depth), ensure B's roof waits until A's roof finishes
    for (let pass = 0; pass < 2; pass++) {
      for (const b of activeBarnRoofs) {
        for (const a of activeBarnRoofs) {
          if (a === b) continue;
          const bInFrontOfA =
            (b.maxRx > a.maxRx && b.maxRy >= a.minRy) ||
            (b.maxRy > a.maxRy && b.maxRx >= a.minRx);
          if (bInFrontOfA && b.roofDepth < a.roofDepth) {
            b.roofDepth = a.roofDepth;
          }
        }
      }
    }
    // Sort roofs sharing the same depth back-to-front by their back corner
    activeBarnRoofs.sort((a, b) => a.minRx + a.minRy - (b.minRx + b.minRy));
    for (const entry of activeBarnRoofs) {
      const list = barnRoofsByDepth.get(entry.roofDepth);
      if (list) list.push(entry);
      else barnRoofsByDepth.set(entry.roofDepth, [entry]);
    }
  }

  const showMaint = Boolean(opts.showMaintenanceOverlay);

  const drawPass2Tile = (rx: number, ry: number) => {
    let wx: number;
    let wy: number;
    if (rot === 0) {
      wx = rx; wy = ry;
    } else if (rot === 1) {
      wx = maxIdx - ry; wy = rx;
    } else if (rot === 2) {
      wx = maxIdx - rx; wy = maxIdx - ry;
    } else {
      wx = ry; wy = maxIdx - rx;
    }

    // Far outer border back edges (drawn once before tile interior; zero-alloc skip when empty)
    if (ry === 0) {
      drawEdgeForRotatedSide(ctx, world, wx, wy, 0, rot, showMaint, portalCtx);
    }
    if (rx === 0) {
      drawEdgeForRotatedSide(ctx, world, wx, wy, 3, rot, showMaint, portalCtx);
    }

    // Tile interior object (front-curb pathside props & front stall partitions are drawn after entities on this tile!)
    const tile = tiles[wy][wx];
    // Back race track running rails drawn inside Pass 2 in strict tile depth order
    // (behind objects & galloping horses on this tile, yet properly in front of back-tile front rails!)
    if (tile.surface === 'track_turf' || tile.surface === 'track_dirt') {
      fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
      drawRaceTrackBackRail(ctx, scratchQuad, tile.surface, computeSurfaceConnMask(wx, wy, tile.surface));
    }
    let frontPathObjSide: (0 | 1 | 2 | 3) | undefined = undefined;
    let stallCenterX = 0;
    let stallCenterY = 0;
    let hasStallFront = false;
    if (tile.object) {
      const edgeSide = computePathEdgeSide(world, wx, wy, rot, tile.object.type);
      if (edgeSide === 1 || edgeSide === 2) {
        frontPathObjSide = edgeSide;
      } else {
        let drawCx: number;
        let drawCy: number;
        let skipTileObject = false;
        let tileSeed = ((wx * 1009 + wy * 257) ^ (wx * 37 + wy * 91)) & 0x7fff;
        let objFacing = tile.object.facing ?? 0;

        if (tile.object.type === 'grandstand') {
          const origin = tile.object.partOf ?? { x: wx, y: wy };
          const originObj = isInBounds(origin.x, origin.y, size)
            ? tiles[origin.y][origin.x].object
            : null;
          objFacing = originObj?.facing ?? objFacing;
          const partner = getGrandstandPartnerTile(origin.x, origin.y, objFacing);
          const hasLinkedPartner =
            isInBounds(partner.x, partner.y, size) &&
            tiles[partner.y][partner.x].object?.type === 'grandstand' &&
            tiles[partner.y][partner.x].object?.partOf?.x === origin.x &&
            tiles[partner.y][partner.x].object?.partOf?.y === origin.y;

          if (hasLinkedPartner) {
            const [orx, ory] = rotateTile(origin.x, origin.y, rot, size);
            const [prx, pry] = rotateTile(partner.x, partner.y, rot, size);
            const originDepth = orx + ory;
            const partnerDepth = prx + pry;
            const drawAtOrigin = originDepth >= partnerDepth;
            const isDrawTile = drawAtOrigin
              ? wx === origin.x && wy === origin.y
              : wx === partner.x && wy === partner.y;
            if (!isDrawTile) {
              skipTileObject = true;
            }
            fillTilePolygon(origin.x, origin.y, heights, rot, size, scratchQuad);
            const ocx = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
            const ocy = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
            fillTilePolygon(partner.x, partner.y, heights, rot, size, scratchQuad);
            const pcx = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
            const pcy = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
            drawCx = (ocx + pcx) * 0.5;
            drawCy = (ocy + pcy) * 0.5;
            tileSeed = ((origin.x * 1009 + origin.y * 257) ^ (origin.x * 37 + origin.y * 91)) & 0x7fff;
          } else {
            fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
            drawCx = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
            drawCy = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
          }
        } else {
          fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
          drawCx = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
          drawCy = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
        }

        if (!skipTileObject) {
          const isStall = tile.object.type === 'stall';
          if (isStall) {
            stallCenterX = drawCx;
            stallCenterY = drawCy;
            hasStallFront = true;
          }
          const windSway = sampleWindField(wx, wy, animStore.simTimeSec, world.weather);
          let spectatorCount: number | undefined;
          if (tile.object.type === 'grandstand') {
            const gOrigin = tile.object.partOf ?? { x: wx, y: wy };
            const canEnter = isGrandstandAccessible(world, gOrigin.x, gOrigin.y, objFacing);
            const guestCount = world.guests.length;
            const hasLiveAction = world.testRiders.length > 0;
            if (canEnter && (guestCount > 0 || hasLiveAction)) {
              const baseSeats = Math.max(hasLiveAction ? 3 : 1, Math.ceil(guestCount / 2.5));
              const jitter = guestCount >= 3 && (tileSeed & 1) === 1 ? -1 : 0;
              spectatorCount = Math.max(1, Math.min(6, baseSeats + jitter));
            } else {
              spectatorCount = 0;
            }
          }
          drawTileObject(ctx, drawCx, drawCy, tile.object.type, 1, {
            troughLevel: tile.object.troughLevel,
            tackCondition: tile.object.tackCondition,
            cleanliness: tile.object.cleanliness,
            flowerWater: tile.flowerWater,
            hayStock,
            biome,
            tileSeed,
            facing: (((objFacing ?? 0) - rot + 4) & 3) as Rotation,
            pathEdgeSide: edgeSide,
            stallLayer: isStall ? 'back' : undefined,
            stallDoorOpen: isStall ? getStallDoorOpenAmount(animStore, wx, wy, size) : undefined,
            windSway,
            isSnowy,
            spectatorCount,
          });
        }
      }
    }

    // Horses & Staff standing on this tile (60 FPS smoothed, occluded cleanly behind front fences/walls!)
    const cellKey = wy * size + wx;
    const cellHorses = horsesByTile.get(cellKey);
    if (cellHorses) {
      for (const h of cellHorses) {
        const sm = animStore.entities.get(h.id);
        const pt = entityPosToIso(sm ? sm.renderX : h.x, sm ? sm.renderY : h.y, world, rot);
        const isSel = opts.selection?.kind === 'horse' && opts.selection.id === h.id;
        drawHorseSprite(
          ctx,
          pt.sx,
          pt.sy,
          h,
          rot,
          isSel,
          1,
          sm?.renderPhase,
          sm ? { prevFacing: sm.prevFacing, turnProgress: sm.turnProgress, turnDir: sm.turnDir } : undefined
        );
      }
    }
    const cellStaff = staffByTile.get(cellKey);
    if (cellStaff) {
      for (const s of cellStaff) {
        // Hide dismounted trainer sprite while they are actively mounted on a horse they are schooling
        const isMountedOnHorse =
          s.role === 'trainer' &&
          world.horses.some((h) => h.mountedRider?.staffId === s.id);
        if (isMountedOnHorse) continue;
        const sm = animStore.entities.get(s.id);
        const pt = entityPosToIso(sm ? sm.renderX : s.x, sm ? sm.renderY : s.y, world, rot);
        const isSel = opts.selection?.kind === 'staff' && opts.selection.id === s.id;
        drawStaffSprite(ctx, pt.sx, pt.sy, s, isSel, tractorStaffIds.has(s.id), rot, sm?.renderPhase);
      }
    }
    const cellRiders = ridersByTile.get(cellKey);
    if (cellRiders) {
      for (const r of cellRiders) {
        const sm = animStore.entities.get(r.id);
        const pt = entityPosToIso(sm ? sm.renderX : r.x, sm ? sm.renderY : r.y, world, rot);
        drawTestRiderSprite(
          ctx,
          pt.sx,
          pt.sy,
          r,
          rot,
          sm?.renderPhase,
          sm ? { prevFacing: sm.prevFacing, turnProgress: sm.turnProgress, turnDir: sm.turnDir } : undefined
        );
      }
    }
    const cellGuests = guestsByTile.get(cellKey);
    if (cellGuests) {
      for (const g of cellGuests) {
        // Hide dismounted guest sprite while they are riding an estate horse on a trail or in an arena
        if (g.mountedHorseId && world.horses.some((h) => h.id === g.mountedHorseId && h.mountedRider?.guestId === g.id)) {
          continue;
        }
        const sm = animStore.entities.get(g.id);
        const pt = entityPosToIso(sm ? sm.renderX : g.x, sm ? sm.renderY : g.y, world, rot);
        const isSel = opts.selection?.kind === 'guest' && opts.selection.id === g.id;
        drawGuestSprite(ctx, pt.sx, pt.sy, g, isSel, rot, sm?.renderPhase);
      }
    }

    // Front stall partitions / Dutch V-yoke aisle front (drawn cleanly in front of horses standing in stalls!)
    if (hasStallFront && tile.object) {
      drawTileObject(ctx, stallCenterX, stallCenterY, 'stall', 1, {
        cleanliness: tile.object.cleanliness,
        tileSeed: ((wx * 1009 + wy * 257) ^ (wx * 37 + wy * 91)) & 0x7fff,
        facing: (((tile.object.facing ?? 0) - rot + 4) & 3) as Rotation,
        stallLayer: 'front',
        stallDoorOpen: getStallDoorOpenAmount(animStore, wx, wy, size),
      });
    }

    // Front-curb pathside props (benches, trash bins, hitching posts) drawn cleanly in front of passing entities!
    if (frontPathObjSide !== undefined && tile.object) {
      fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
      const cx = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
      const cy = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
      drawTileObject(ctx, cx, cy, tile.object.type, 1, {
        biome,
        tileSeed: ((wx * 1009 + wy * 257) ^ (wx * 37 + wy * 91)) & 0x7fff,
        facing: (((tile.object.facing ?? 0) - rot + 4) & 3) as Rotation,
        pathEdgeSide: frontPathObjSide,
      });
    }

    // Front timber railings for wood bridges (stands cleanly in front of crossing horses/guests!)
    if (tile.surface === 'wood_bridge') {
      fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
      drawWoodBridgeFrontRail(ctx, scratchQuad, computeBridgeConnMask(wx, wy), isSnowy);
    } else if (tile.surface === 'track_turf' || tile.surface === 'track_dirt') {
      // Front chest-height championship running rail (stands cleanly in front of galloping racehorses!)
      fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
      drawRaceTrackFrontRail(ctx, scratchQuad, tile.surface, computeSurfaceConnMask(wx, wy, tile.surface));
    }

    // Front edges (owned by this tile, standing in front of this tile's object & behind next tiles!)
    drawEdgeForRotatedSide(ctx, world, wx, wy, 1, rot, showMaint, portalCtx);
    drawEdgeForRotatedSide(ctx, world, wx, wy, 2, rot, showMaint, portalCtx);
  };

  for (let depth = 0; depth <= maxIdx * 2; depth++) {
    const rxStart = Math.max(0, depth - maxIdx);
    const rxEnd = Math.min(maxIdx, depth);
    for (let rx = rxStart; rx <= rxEnd; rx++) {
      const ry = depth - rx;
      if (!isRotatedTileVisible(rx, ry)) continue;

      // Defer any tile strictly in front of an enclosed barn's front walls until that barn's roof has drawn
      // so foreground sheds, trees, fences & characters always overlap barn roofs cleanly in all 4 rotations!
      let deferToDepth = -1;
      for (let i = 0; i < activeBarnRoofs.length; i++) {
        const b = activeBarnRoofs[i];
        if (
          depth <= b.roofDepth &&
          ((rx > b.maxRx && ry >= b.minRy) || (ry > b.maxRy && rx >= b.minRx))
        ) {
          if (b.roofDepth > deferToDepth) deferToDepth = b.roofDepth;
        }
      }
      if (deferToDepth >= 0) {
        const list = deferredTilesByDepth.get(deferToDepth);
        if (list) list.push([rx, ry]);
        else deferredTilesByDepth.set(deferToDepth, [[rx, ry]]);
        continue;
      }

      drawPass2Tile(rx, ry);
    }

    // Draw enclosed barn roofs whose footprint just finished at this isometric depth!
    const roofsNow = barnRoofsByDepth.get(depth);
    if (roofsNow) {
      ctx.save();
      ctx.globalAlpha = nextRoofAlpha;
      for (let i = 0; i < roofsNow.length; i++) {
        drawBarnRoof(
          ctx,
          roofsNow[i].barn.tiles,
          heights,
          rot,
          size,
          world.weather === 'snowy',
          viewMinX,
          viewMaxX,
          viewMinY,
          viewMaxY,
          animStore.simTimeSec
        );
      }
      ctx.restore();
    }

    // Now draw any foreground tiles (e.g. maintenance sheds, trees, paths) that sit strictly in front of those roofs!
    const deferredNow = deferredTilesByDepth.get(depth);
    if (deferredNow) {
      for (let i = 0; i < deferredNow.length; i++) {
        drawPass2Tile(deferredNow[i][0], deferredNow[i][1]);
      }
    }
  }

  // Flush any deferred sliding barn door overlays whose neighbor wall was outside the frustum
  if (deferredEdgeOverlays.size > 0) {
    for (const list of deferredEdgeOverlays.values()) {
      for (let i = 0; i < list.length; i++) list[i](ctx);
    }
    deferredEdgeOverlays.clear();
  }

  // Draw lead ropes connecting Stablehands/Trainers to horses they are actively leading or schooling
  for (const h of world.horses) {
    if (!h.leadByStaffId) continue;
    const handler = world.staff.find((s) => s.id === h.leadByStaffId);
    if (handler) {
      const sSm = animStore.entities.get(handler.id);
      const hSm = animStore.entities.get(h.id);
      drawLeadRope(
        ctx,
        world,
        handler,
        h,
        rot,
        sSm ? { x: sSm.renderX, y: sSm.renderY } : undefined,
        hSm ? { x: hSm.renderX, y: hSm.renderY } : undefined
      );
    }
  }

  // PASS 2.5: Style A Micro-Particles (hoof dust, jump puffs, water splashes, straw flecks, sparkles & rain rings)
  if (!opts.skipParticles) {
    renderWorldParticles(ctx, world, particlePool, rot);
  }

  // PASS 4: Live Build Ghost Preview
  const def = TOOL_DEFS[opts.activeTool];
  const valid = opts.hoverCheck?.ok ?? true;
  if (opts.rectPreview) {
    const plan = opts.rectPreview;
    const fillCol = plan.ok ? 'rgba(72, 245, 124, 0.28)' : 'rgba(255, 77, 77, 0.34)';
    const strokeCol = plan.ok ? '#45f57a' : '#ff4d4d';
    for (const c of plan.tiles) {
      if (!isInBounds(c.x, c.y, size)) continue;
      const quad = getTilePolygon(c.x, c.y, heights, rot, size);
      fillQuadOverlay(ctx, quad, fillCol, strokeCol, 1.5);
    }
    // Sort perimeter edges back-to-front by screen Y so 3D walls & fences overlap cleanly
    const sortedEdges = plan.edges
      .map((item) => {
        const [[vx1, vy1], [vx2, vy2]] = getEdgeVertices(item.edge);
        const p1 = vertexToIso(vx1, vy1, heights[vy1][vx1], rot, size);
        const p2 = vertexToIso(vx2, vy2, heights[vy2][vx2], rot, size);
        return { item, p1, p2, midY: (p1.sy + p2.sy) * 0.5 };
      })
      .sort((a, b) => a.midY - b.midY);

    for (const { item, p1, p2 } of sortedEdges) {
      drawEdgeStructure(ctx, p1, p2, item.type, plan.ok ? 0.78 : 0.45);
      // Highlight auto-placed Door / Gate with a bright gold ground seam so it stands out!
      if (
        item.type === 'barn_door' ||
        item.type === 'pasture_gate' ||
        item.type === 'arena_gate'
      ) {
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.strokeStyle = '#ffd966';
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }
    }
    if (plan.objects && plan.objects.length > 0) {
      for (const objItem of plan.objects) {
        if (!isInBounds(objItem.coord.x, objItem.coord.y, size)) continue;
        const q = getTilePolygon(objItem.coord.x, objItem.coord.y, heights, rot, size);
        const ocx = (q[0].sx + q[2].sx) * 0.5;
        const ocy = (q[0].sy + q[2].sy) * 0.5;
        drawTileObject(ctx, ocx, ocy, objItem.type, plan.ok ? 0.72 : 0.42, {
          hayStock,
          biome,
          facing: (((objItem.facing ?? 0) - rot + 4) & 3) as Rotation,
        });
      }
    }
  } else if (opts.zoneRectPreview) {
    const zp = opts.zoneRectPreview;
    const isErase = zp.mode === 'remove';
    const fillCol = isErase ? 'rgba(255, 77, 77, 0.34)' : `${zp.color}66`;
    const strokeCol = isErase ? '#ff5252' : zp.color;
    for (const c of zp.tiles) {
      if (!isInBounds(c.x, c.y, size)) continue;
      const quad = getTilePolygon(c.x, c.y, heights, rot, size);
      fillQuadOverlay(ctx, quad, fillCol, strokeCol, 1.8);
    }
  } else if (opts.rectAnchor && isInBounds(opts.rectAnchor.x, opts.rectAnchor.y, size)) {
    const quad = getTilePolygon(opts.rectAnchor.x, opts.rectAnchor.y, heights, rot, size);
    const pulse = 0.28 + Math.sin(opts.timeSec * 5) * 0.14;
    fillQuadOverlay(ctx, quad, `rgba(255, 217, 102, ${pulse.toFixed(2)})`, '#ffd966', 2.8);
  } else if (opts.activeTool !== 'inspect') {
    if ((def.target === 'edge' || (def.target === 'either' && opts.hoverEdge)) && opts.hoverEdge) {
      const [[vx1, vy1], [vx2, vy2]] = getEdgeVertices(opts.hoverEdge);
      const p1 = vertexToIso(vx1, vy1, heights[vy1][vx1], rot, size);
      const p2 = vertexToIso(vx2, vy2, heights[vy2][vx2], rot, size);

      if (def.edge && valid) {
        drawEdgeStructure(ctx, p1, p2, def.edge, 0.72);
      } else if (opts.activeTool === 'bulldoze' && valid) {
        const existing = getEdge(world, opts.hoverEdge);
        const h = Math.max(12, getEdgeVisualHeight(existing));
        fillQuadOverlay(
          ctx,
          [
            p1,
            p2,
            { sx: p2.sx, sy: p2.sy - h },
            { sx: p1.sx, sy: p1.sy - h },
          ],
          'rgba(255, 77, 77, 0.42)',
          '#ff5252',
          2.2
        );
      }
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.strokeStyle =
        opts.activeTool === 'bulldoze'
          ? valid
            ? '#ff5252'
            : '#ff9e9e'
          : valid
            ? '#45f57a'
            : '#ff4d4d';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (opts.hoverTile && isInBounds(opts.hoverTile.x, opts.hoverTile.y, size)) {
      const { x, y } = opts.hoverTile;
      const quad = getTilePolygon(x, y, heights, rot, size);
      const isBulldozeValid = opts.activeTool === 'bulldoze' && valid;
      const overlayFill = isBulldozeValid
        ? 'rgba(255, 110, 70, 0.38)'
        : valid
          ? 'rgba(72, 245, 124, 0.32)'
          : 'rgba(255, 77, 77, 0.36)';
      const overlayStroke = isBulldozeValid ? '#ff6a45' : valid ? '#45f57a' : '#ff4d4d';
      fillQuadOverlay(ctx, quad, overlayFill, overlayStroke, 2.4);

      // Highlight second footprint tile for 2x1 Grandstand placement or bulldoze!
      let grandstandPartnerQuad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] | null = null;
      if (def.object === 'grandstand') {
        const partner = getGrandstandPartnerTile(x, y, (opts.placementFacing ?? 0) as Rotation);
        if (isInBounds(partner.x, partner.y, size)) {
          grandstandPartnerQuad = getTilePolygon(partner.x, partner.y, heights, rot, size);
          fillQuadOverlay(ctx, grandstandPartnerQuad, overlayFill, overlayStroke, 2.4);
        }
      } else if (isBulldozeValid && tiles[y][x].object?.type === 'grandstand') {
        const gObj = tiles[y][x].object!;
        const origin = gObj.partOf ?? { x, y };
        const originObj = isInBounds(origin.x, origin.y, size) ? tiles[origin.y][origin.x].object : null;
        const partner = getGrandstandPartnerTile(origin.x, origin.y, originObj?.facing ?? gObj.facing);
        const other = x === origin.x && y === origin.y ? partner : origin;
        if (isInBounds(other.x, other.y, size) && tiles[other.y][other.x].object?.type === 'grandstand') {
          fillQuadOverlay(ctx, getTilePolygon(other.x, other.y, heights, rot, size), overlayFill, overlayStroke, 2.4);
        }
      }

      if (def.object && valid) {
        let cx = (quad[0].sx + quad[2].sx) * 0.5;
        let cy = (quad[0].sy + quad[2].sy) * 0.5;
        if (grandstandPartnerQuad) {
          const pcx = (grandstandPartnerQuad[0].sx + grandstandPartnerQuad[2].sx) * 0.5;
          const pcy = (grandstandPartnerQuad[0].sy + grandstandPartnerQuad[2].sy) * 0.5;
          cx = (cx + pcx) * 0.5;
          cy = (cy + pcy) * 0.5;
        }
        const previewEdgeSide = computePathEdgeSide(
          world,
          opts.hoverTile.x,
          opts.hoverTile.y,
          rot,
          def.object
        );
        drawTileObject(ctx, cx, cy, def.object, 0.7, {
          hayStock,
          biome,
          tileSeed: ((opts.hoverTile.x * 1009 + opts.hoverTile.y * 257) ^ (opts.hoverTile.x * 37 + opts.hoverTile.y * 91)) & 0x7fff,
          facing: (((opts.placementFacing ?? 0) - rot + 4) & 3) as Rotation,
          pathEdgeSide: previewEdgeSide,
        });

        // Directional entrance arrow when placing a barn stall, pasture run-in shelter, or maintenance shed
        // (green = clear entrance tile, amber = blocked -> press T to rotate!)
        if (
          def.object === 'stall' ||
          def.object === 'run_in_shed' ||
          def.object === 'maintenance_shed'
        ) {
          const worldFacing = (opts.placementFacing ?? 0) as Rotation;
          const [adx, ady] =
            def.object === 'stall'
              ? getStallAisleOffset(worldFacing)
              : def.object === 'run_in_shed'
                ? getRunInEntranceOffset(worldFacing)
                : getMaintenanceShedEntranceOffset(worldFacing);
          const ax = opts.hoverTile.x + adx;
          const ay = opts.hoverTile.y + ady;
          const frontClear =
            def.object === 'stall'
              ? isStallFrontClear(world, opts.hoverTile.x, opts.hoverTile.y, worldFacing)
              : def.object === 'run_in_shed'
                ? isRunInFrontClear(world, opts.hoverTile.x, opts.hoverTile.y, worldFacing)
                : isMaintenanceShedFrontClear(world, opts.hoverTile.x, opts.hoverTile.y, worldFacing);
          const arrowCol = frontClear ? '#45f57a' : '#ffae33';
          // Project aisle direction from tile center toward the open aisle tile center
          const dirIso = vertexToIso(
            opts.hoverTile.x + 0.5 + adx * 0.68,
            opts.hoverTile.y + 0.5 + ady * 0.68,
            heights[opts.hoverTile.y][opts.hoverTile.x],
            rot,
            size
          );
          if (isInBounds(ax, ay, size)) {
            const frontQuad = getTilePolygon(ax, ay, heights, rot, size);
            fillQuadOverlay(
              ctx,
              frontQuad,
              frontClear ? 'rgba(72, 245, 124, 0.22)' : 'rgba(255, 174, 51, 0.28)',
              arrowCol,
              1.6
            );
          }
          const startX = cx + (dirIso.sx - cx) * 0.42;
          const startY = cy + (dirIso.sy - cy) * 0.42;
          const ang = Math.atan2(dirIso.sy - cy, dirIso.sx - cx);
          ctx.save();
          ctx.strokeStyle = '#1d1a14';
          ctx.lineWidth = 4.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(startX, startY);
          ctx.lineTo(dirIso.sx, dirIso.sy);
          ctx.stroke();
          ctx.strokeStyle = arrowCol;
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.fillStyle = arrowCol;
          ctx.strokeStyle = '#1d1a14';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(dirIso.sx + Math.cos(ang) * 4, dirIso.sy + Math.sin(ang) * 4);
          ctx.lineTo(dirIso.sx + Math.cos(ang + 2.4) * 7, dirIso.sy + Math.sin(ang + 2.4) * 7);
          ctx.lineTo(dirIso.sx + Math.cos(ang - 2.4) * 7, dirIso.sy + Math.sin(ang - 2.4) * 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (def.object === 'grandstand') {
          // Highlight front seating & side stair access tiles (at least one must be clear!) + front-facing arrow
          const worldFacing = (opts.placementFacing ?? 0) as Rotation;
          const access = getGrandstandAccessStatus(
            world,
            opts.hoverTile.x,
            opts.hoverTile.y,
            worldFacing
          );
          for (const entry of access.entries) {
            if (!isInBounds(entry.tile.x, entry.tile.y, size)) continue;
            const aq = getTilePolygon(entry.tile.x, entry.tile.y, heights, rot, size);
            const col = entry.clear ? '#45f57a' : '#ffae33';
            fillQuadOverlay(
              ctx,
              aq,
              entry.clear ? 'rgba(72, 245, 124, 0.20)' : 'rgba(255, 174, 51, 0.22)',
              col,
              1.4
            );
          }
          const [fdx, fdy] = getMaintenanceShedEntranceOffset(worldFacing);
          const partner = getGrandstandPartnerTile(opts.hoverTile.x, opts.hoverTile.y, worldFacing);
          const midWx = (opts.hoverTile.x + partner.x) * 0.5 + 0.5;
          const midWy = (opts.hoverTile.y + partner.y) * 0.5 + 0.5;
          const dirIso = vertexToIso(
            midWx + fdx * 0.82,
            midWy + fdy * 0.82,
            heights[opts.hoverTile.y][opts.hoverTile.x],
            rot,
            size
          );
          const arrowCol = access.accessible ? '#45f57a' : '#ffae33';
          const sX = cx + (dirIso.sx - cx) * 0.36;
          const sY = cy + (dirIso.sy - cy) * 0.36;
          const ang = Math.atan2(dirIso.sy - cy, dirIso.sx - cx);
          ctx.save();
          ctx.strokeStyle = '#1d1a14';
          ctx.lineWidth = 4.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sX, sY);
          ctx.lineTo(dirIso.sx, dirIso.sy);
          ctx.stroke();
          ctx.strokeStyle = arrowCol;
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.fillStyle = arrowCol;
          ctx.strokeStyle = '#1d1a14';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(dirIso.sx + Math.cos(ang) * 4, dirIso.sy + Math.sin(ang) * 4);
          ctx.lineTo(dirIso.sx + Math.cos(ang + 2.4) * 7, dirIso.sy + Math.sin(ang + 2.4) * 7);
          ctx.lineTo(dirIso.sx + Math.cos(ang - 2.4) * 7, dirIso.sy + Math.sin(ang - 2.4) * 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (isAnyJumpObstacle(def.object)) {
          // Highlight BOTH entrance (takeoff) and exit (landing) tiles perpendicular to the jump rail
          const worldFacing = (opts.placementFacing ?? 0) as Rotation;
          const mode = isArenaJump(def.object) ? 'arena' : 'xc';
          const status = getJumpClearanceStatus(
            world,
            opts.hoverTile.x,
            opts.hoverTile.y,
            worldFacing,
            mode
          );
          const sides: [TileCoord, boolean][] = [
            [status.entrance, status.entranceClear],
            [status.exit, status.exitClear],
          ];
          for (const [side, clear] of sides) {
            if (!isInBounds(side.x, side.y, size)) continue;
            const sq = getTilePolygon(side.x, side.y, heights, rot, size);
            const col = clear ? '#45f57a' : '#ffae33';
            fillQuadOverlay(
              ctx,
              sq,
              clear ? 'rgba(72, 245, 124, 0.22)' : 'rgba(255, 174, 51, 0.28)',
              col,
              1.6
            );
          }
          // Draw crisp bidirectional jump-axis arrow across entrance -> jump -> exit
          const bothClear = status.entranceClear && status.exitClear;
          const arrowCol = bothClear ? '#45f57a' : '#ffae33';
          const hZ = heights[opts.hoverTile.y][opts.hoverTile.x];
          const pIn = vertexToIso(status.entrance.x + 0.5, status.entrance.y + 0.5, hZ, rot, size);
          const pOut = vertexToIso(status.exit.x + 0.5, status.exit.y + 0.5, hZ, rot, size);
          const sX = cx + (pIn.sx - cx) * 0.72;
          const sY = cy + (pIn.sy - cy) * 0.72;
          const eX = cx + (pOut.sx - cx) * 0.72;
          const eY = cy + (pOut.sy - cy) * 0.72;
          const angF = Math.atan2(eY - sY, eX - sX);
          const angB = angF + Math.PI;
          ctx.save();
          ctx.strokeStyle = '#1d1a14';
          ctx.lineWidth = 4.0;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sX, sY);
          ctx.lineTo(eX, eY);
          ctx.stroke();
          ctx.strokeStyle = arrowCol;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.fillStyle = arrowCol;
          ctx.strokeStyle = '#1d1a14';
          ctx.lineWidth = 1.1;
          for (const [tx, ty, a] of [
            [eX, eY, angF],
            [sX, sY, angB],
          ] as const) {
            ctx.beginPath();
            ctx.moveTo(tx + Math.cos(a) * 3.5, ty + Math.sin(a) * 3.5);
            ctx.lineTo(tx + Math.cos(a + 2.4) * 6.5, ty + Math.sin(a + 2.4) * 6.5);
            ctx.lineTo(tx + Math.cos(a - 2.4) * 6.5, ty + Math.sin(a - 2.4) * 6.5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }
  } else if (opts.hoverTile && isInBounds(opts.hoverTile.x, opts.hoverTile.y, size)) {
    const quad = getTilePolygon(opts.hoverTile.x, opts.hoverTile.y, heights, rot, size);
    fillQuadOverlay(ctx, quad, 'rgba(255, 255, 255, 0.14)', 'rgba(255,255,255,0.65)', 1.5);
  }

  // Highlight blocked barn stalls/fixtures with an amber '!' badge when Barn Cutaway or Facility Overlay is active
  if (autoCutaway || opts.showFacilityOverlay) {
    for (const b of world.barns) {
      const blocked = b.blockedTiles;
      if (!blocked || blocked.length === 0) continue;
      for (const bt of blocked) {
        if (!isInBounds(bt.x, bt.y, size)) continue;
        const q = getTilePolygon(bt.x, bt.y, heights, rot, size);
        const bx = (q[0].sx + q[2].sx) * 0.5;
        const by = (q[0].sy + q[2].sy) * 0.5 - 20;
        ctx.save();
        ctx.fillStyle = '#e08b1b';
        ctx.strokeStyle = '#382208';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(bx, by, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('!', bx, by + 3.2);
        ctx.restore();
      }
    }
  }

  // Highlight blocked pasture run-in shelters, pasture fixtures, arena / XC jumps,
  // maintenance sheds (blocked door), and grandstands (no clear front or side access) with amber '!' badge
  const blockedStructures: TileCoord[] = [];
  const seenBlockedGrandstands = new Set<string>();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const obj = tiles[y][x].object;
      if (!obj) continue;
      if (obj.type === 'maintenance_shed') {
        if (!isMaintenanceShedFrontClear(world, x, y, (obj.facing ?? 0) as Rotation)) {
          blockedStructures.push({ x, y });
        }
      } else if (obj.type === 'grandstand') {
        const origin = obj.partOf ?? { x, y };
        const gk = `${origin.x},${origin.y}`;
        if (seenBlockedGrandstands.has(gk)) continue;
        seenBlockedGrandstands.add(gk);
        const originObj = tiles[origin.y]?.[origin.x]?.object;
        const gFacing = (originObj?.facing ?? obj.facing ?? 0) as Rotation;
        if (!isGrandstandAccessible(world, origin.x, origin.y, gFacing)) {
          blockedStructures.push(origin);
        }
      }
    }
  }
  const outdoorBlockedLists: (TileCoord[] | undefined)[] = [
    ...world.pastures.map((p) => p.blockedTiles),
    ...(world.arenas ?? []).map((a) => a.blockedTiles),
    ...(world.xcCourses ?? []).map((xc) => xc.blockedTiles),
    blockedStructures,
  ];
  for (const blocked of outdoorBlockedLists) {
    if (!blocked || blocked.length === 0) continue;
    for (const bt of blocked) {
      if (!isInBounds(bt.x, bt.y, size)) continue;
      const q = getTilePolygon(bt.x, bt.y, heights, rot, size);
      const bx = (q[0].sx + q[2].sx) * 0.5;
      const by = (q[0].sy + q[2].sy) * 0.5 - 24;
      ctx.save();
      ctx.fillStyle = '#e08b1b';
      ctx.strokeStyle = '#382208';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', bx, by + 3.2);
      ctx.restore();
    }
  }

  // PASS 5: Floating Facility Labels when Facility Overlay is active
  if (opts.showFacilityOverlay) {
    ctx.textAlign = 'center';
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    for (const b of world.barns) {
      if (b.tiles.length === 0) continue;
      let sx = 0;
      let sy = 0;
      for (const c of b.tiles) {
        const q = getTilePolygon(c.x, c.y, heights, rot, size);
        sx += (q[0].sx + q[2].sx) * 0.5;
        sy += (q[0].sy + q[2].sy) * 0.5;
      }
      sx /= b.tiles.length;
      sy = sy / b.tiles.length - 38;
      drawPillLabel(
        ctx,
        sx,
        sy,
        `${b.name} (${b.stallCount} stalls${b.enclosed ? '' : ' • Open'})`,
        b.enclosed ? '#5e2c15' : '#8a3519'
      );
    }
    for (const p of world.pastures) {
      if (p.tiles.length === 0) continue;
      let sx = 0;
      let sy = 0;
      for (const c of p.tiles) {
        const q = getTilePolygon(c.x, c.y, heights, rot, size);
        sx += (q[0].sx + q[2].sx) * 0.5;
        sy += (q[0].sy + q[2].sy) * 0.5;
      }
      sx /= p.tiles.length;
      sy = sy / p.tiles.length - 16;
      drawPillLabel(
        ctx,
        sx,
        sy,
        `${p.name} (Cap: ${p.capacity}${p.allowGuestTreats ? '' : ' · No Treats'})`,
        '#1f5c30'
      );
    }
    for (const a of world.arenas ?? []) {
      if (a.tiles.length === 0) continue;
      let sx = 0;
      let sy = 0;
      for (const c of a.tiles) {
        const q = getTilePolygon(c.x, c.y, heights, rot, size);
        sx += (q[0].sx + q[2].sx) * 0.5;
        sy += (q[0].sy + q[2].sy) * 0.5;
      }
      sx /= a.tiles.length;
      sy = sy / a.tiles.length - 18;
      drawPillLabel(
        ctx,
        sx,
        sy,
        `${a.name} (Exc ${a.ratings.excitement.toFixed(1)} · Safe ${a.ratings.safety.toFixed(1)})`,
        a.kind === 'jumping' ? '#1f4f82' : '#5c3178'
      );
    }
    for (const tr of world.trails ?? []) {
      const q = getTilePolygon(tr.trailhead.x, tr.trailhead.y, heights, rot, size);
      const sx = (q[0].sx + q[2].sx) * 0.5;
      const sy = (q[0].sy + q[2].sy) * 0.5 - 28;
      drawPillLabel(
        ctx,
        sx,
        sy,
        `${tr.name} (Scenic ${tr.ratings.scenic.toFixed(1)})`,
        '#3d5c26'
      );
    }
    for (const xc of world.xcCourses ?? []) {
      const q = getTilePolygon(xc.startBox.x, xc.startBox.y, heights, rot, size);
      const sx = (q[0].sx + q[2].sx) * 0.5;
      const sy = (q[0].sy + q[2].sy) * 0.5 - 28;
      drawPillLabel(
        ctx,
        sx,
        sy,
        `${xc.name} (${xc.obstacles.length} jumps · Chal ${xc.ratings.challenge.toFixed(1)})`,
        '#783f1a'
      );
    }
    for (const rt of world.raceTracks ?? []) {
      if (rt.pieces.length === 0) continue;
      const p0 = rt.pieces[0];
      const q = getTilePolygon(p0.x, p0.y, heights, rot, size);
      const sx = (q[0].sx + q[2].sx) * 0.5;
      const sy = (q[0].sy + q[2].sy) * 0.5 - 30;
      drawPillLabel(
        ctx,
        sx,
        sy,
        `${rt.name} (${rt.isClosedCircuit ? `Thrill ${rt.ratings.thrill.toFixed(1)}` : 'Building...'})`,
        '#7a2e24'
      );
    }
  }

  // PASS 5.5: Race Track Start/Finish Arches, Live Builder Cursor & Numbered Course Markers
  for (const rt of world.raceTracks ?? []) {
    for (const p of rt.pieces) {
      if (p.type === 'start_gate' || p.type === 'finish_line') {
        const q = getTilePolygon(p.x, p.y, heights, rot, size);
        const rX = (u: number, v: number) =>
          (1 - u) * (1 - v) * q[0].sx + u * (1 - v) * q[1].sx + u * v * q[2].sx + (1 - u) * v * q[3].sx;
        const rY = (u: number, v: number) =>
          (1 - u) * (1 - v) * q[0].sy + u * (1 - v) * q[1].sy + u * v * q[2].sy + (1 - u) * v * q[3].sy;
        // Align arch perpendicular to the rotated track travel direction!
        const relHeading = ((p.heading - rot) % 4 + 4) % 4;
        const travelAlongV = relHeading === 0 || relHeading === 2;
        const pAx = travelAlongV ? rX(0.08, 0.5) : rX(0.5, 0.08);
        const pAy = travelAlongV ? rY(0.08, 0.5) : rY(0.5, 0.08);
        const pBx = travelAlongV ? rX(0.92, 0.5) : rX(0.5, 0.92);
        const pBy = travelAlongV ? rY(0.92, 0.5) : rY(0.5, 0.92);
        const archH = 22;
        const isStart = p.type === 'start_gate';

        ctx.save();
        // Ground chalk/checkered strip right under the arch
        ctx.strokeStyle = isStart ? 'rgba(255, 255, 255, 0.85)' : '#1c1c1c';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(pAx, pAy);
        ctx.lineTo(pBx, pBy);
        ctx.stroke();
        if (!isStart) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.6;
          ctx.setLineDash([3.5, 3.5]);
          ctx.beginPath();
          ctx.moveTo(pAx, pAy);
          ctx.lineTo(pBx, pBy);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Tall storybook arched emerald-and-gold START / FINISH gantry
        const midX = (pAx + pBx) * 0.5;
        const midY = (pAy + pBy) * 0.5;
        const illusStartArch = isStart
          ? getBiomeIllustratedSprite('fences_fixtures', 'race_arch_start', biome, isSnowy)
          : null;
        if (illusStartArch) {
          const aw = illusStartArch.logicalW * 0.92;
          const ah = illusStartArch.logicalH * 0.92;
          ctx.drawImage(
            illusStartArch.canvas,
            midX - aw * illusStartArch.anchorX,
            midY - ah * illusStartArch.anchorY + 6,
            aw,
            ah
          );
          ctx.restore();
          continue;
        }
        const archCrown = archH + 7.5;
        const pillarFill = isStart ? '#2c5a3e' : '#2c3036';
        const trimGold = isStart ? '#d9b55c' : '#f2ead8';

        // Left & right carved timber/emerald piers
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#403226';
        ctx.lineWidth = 5.4;
        ctx.beginPath();
        ctx.moveTo(pAx, pAy);
        ctx.lineTo(pAx, pAy - archH + 2);
        ctx.moveTo(pBx, pBy);
        ctx.lineTo(pBx, pBy - archH + 2);
        ctx.stroke();

        ctx.strokeStyle = pillarFill;
        ctx.lineWidth = 3.6;
        ctx.stroke();

        // Subtle gold inner pillar highlight
        ctx.strokeStyle = trimGold;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(pAx, pAy - 2);
        ctx.lineTo(pAx, pAy - archH + 3);
        ctx.moveTo(pBx, pBy - 2);
        ctx.lineTo(pBx, pBy - archH + 3);
        ctx.stroke();

        // Sweeping curved arch header connecting both piers
        ctx.beginPath();
        ctx.moveTo(pAx, pAy - archH + 3.5);
        ctx.quadraticCurveTo(midX, midY - archCrown + 3.5, pBx, pBy - archH + 3.5);
        ctx.lineTo(pBx, pBy - archH - 4.5);
        ctx.quadraticCurveTo(midX, midY - archCrown - 4.8, pAx, pAy - archH - 4.5);
        ctx.closePath();
        ctx.fillStyle = pillarFill;
        ctx.fill();
        ctx.strokeStyle = '#403226';
        ctx.lineWidth = 1.0;
        ctx.stroke();

        // Inner golden/cream trim ribbon along the arch curve
        ctx.strokeStyle = trimGold;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.moveTo(pAx, pAy - archH + 1.8);
        ctx.quadraticCurveTo(midX, midY - archCrown + 1.8, pBx, pBy - archH + 1.8);
        ctx.moveTo(pAx, pAy - archH - 2.8);
        ctx.quadraticCurveTo(midX, midY - archCrown - 3.0, pBx, pBy - archH - 2.8);
        ctx.stroke();

        let spanAngle = Math.atan2(pBy - pAy, pBx - pAx);
        if (spanAngle > Math.PI * 0.5 || spanAngle < -Math.PI * 0.5) {
          spanAngle += Math.PI;
        }
        ctx.save();
        ctx.translate(midX, midY - archCrown + 2.8);
        ctx.rotate(spanAngle);
        ctx.fillStyle = isStart ? '#f7e19c' : '#ffffff';
        ctx.font = 'bold 6.8px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isStart ? 'START' : 'FINISH', 0, 0.5);
        ctx.restore();
        ctx.restore();
      }
    }

    // Pulsing cursor showing where the next directional Race Track piece snaps!
    if (opts.activeTrackBuildId === rt.id && !rt.isClosedCircuit) {
      const cur = getNextTrackCursor(rt);
      if (isInBounds(cur.x, cur.y, size)) {
        const quad = getTilePolygon(cur.x, cur.y, heights, rot, size);
        const pulse = 0.4 + Math.sin(opts.timeSec * 6) * 0.2;
        fillQuadOverlay(
          ctx,
          quad,
          `rgba(255, 215, 64, ${pulse.toFixed(2)})`,
          '#ffd740',
          2.6
        );
      }
    }
  }

  // Dashed XC route + numbered jump sequence badges when Overlay is ON or Course is selected
  for (const a of world.arenas ?? []) {
    if (a.kind !== 'jumping' || a.jumpSequence.length === 0) continue;
    const showNums = opts.showFacilityOverlay || (opts.selection?.kind === 'arena' && opts.selection.id === a.id);
    if (!showNums) continue;
    a.jumpSequence.forEach((c, idx) => {
      const q = getTilePolygon(c.x, c.y, heights, rot, size);
      const cx = (q[0].sx + q[2].sx) * 0.5;
      const cy = (q[0].sy + q[2].sy) * 0.5 - 22;
      drawNumberBadge(ctx, cx, cy, `${idx + 1}`, '#1f4f82');
    });
  }
  for (const xc of world.xcCourses ?? []) {
    if (xc.obstacles.length === 0) continue;
    const showNums = opts.showFacilityOverlay || (opts.selection?.kind === 'xc' && opts.selection.id === xc.id);
    if (!showNums) continue;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 198, 70, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    xc.route.forEach((c, i) => {
      const q = getTilePolygon(c.x, c.y, heights, rot, size);
      const cx = (q[0].sx + q[2].sx) * 0.5;
      const cy = (q[0].sy + q[2].sy) * 0.5;
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    xc.obstacles.forEach((c, idx) => {
      const q = getTilePolygon(c.x, c.y, heights, rot, size);
      const cx = (q[0].sx + q[2].sx) * 0.5;
      const cy = (q[0].sy + q[2].sy) * 0.5 - 22;
      drawNumberBadge(ctx, cx, cy, `${idx + 1}`, '#8c3b16');
    });
  }

  // PASS 6: Floating Treat / Heart Animations
  if (opts.floatingEffects && opts.floatingEffects.length > 0) {
    const nowMs = opts.timeSec * 1000;
    ctx.textAlign = 'center';
    ctx.font = 'bold 12px "Segoe UI", sans-serif';
    for (const fx of opts.floatingEffects) {
      const age = (nowMs - fx.createdAtMs) / 1800;
      if (age < 0 || age > 1) continue;
      const pt = entityPosToIso(fx.x, fx.y, world, rot);
      const lift = 28 + age * 26;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - age * age);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(28, 20, 14, 0.85)';
      ctx.strokeText(fx.text, pt.sx, pt.sy - lift);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, pt.sx, pt.sy - lift);
      ctx.restore();
    }
  }

  ctx.restore();

  // Screen-space subtle Rain or Snow Weather Effect (batched into 1-2 draw calls)
  if (world.weather === 'rainy') {
    ctx.save();
    ctx.strokeStyle = 'rgba(210, 232, 248, 0.32)';
    ctx.lineWidth = 1.1;
    const dropCount = 75;
    ctx.beginPath();
    for (let i = 0; i < dropCount; i++) {
      const rx = ((i * 197 + opts.timeSec * 140) % (viewportW + 80)) - 40;
      const ry = ((i * 131 + opts.timeSec * 520) % (viewportH + 60)) - 30;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 5, ry + 14);
    }
    ctx.stroke();
    ctx.restore();
  } else if (world.weather === 'snowy') {
    ctx.save();
    const flakeCount = 85;
    for (let parity = 0; parity < 2; parity++) {
      ctx.fillStyle =
        parity === 0 ? 'rgba(255, 255, 255, 0.82)' : 'rgba(224, 240, 255, 0.68)';
      ctx.beginPath();
      for (let i = parity; i < flakeCount; i += 2) {
        const speed = 34 + (i % 4) * 14;
        const radius = 1.3 + (i % 3) * 0.75;
        const sway = Math.sin(opts.timeSec * (1.2 + (i % 5) * 0.25) + i * 1.7) * 18;
        const sx =
          (((i * 173 + opts.timeSec * 16 + sway) % (viewportW + 60)) + (viewportW + 60)) %
            (viewportW + 60) -
          30;
        const sy = ((i * 109 + opts.timeSec * speed) % (viewportH + 40)) - 20;
        ctx.moveTo(sx + radius, sy);
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  // Screen-space subtle watercolor paper-grain wash (WebGL2 applies world-locked paper tooth directly in shader)
  if (!skipTerrain) {
    const paperPat = getPaperGrainPattern(ctx);
    if (paperPat) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = paperPat;
      ctx.fillRect(0, 0, viewportW, viewportH);
      ctx.restore();
    }
  }
}

function drawNumberBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  num: string,
  bg: string
): void {
  ctx.save();
  ctx.fillStyle = bg;
  ctx.strokeStyle = '#fff9eb';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(num, x, y + 3.5);
  ctx.restore();
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string
): void {
  const padX = 7;
  const w = ctx.measureText(text).width + padX * 2;
  const h = 19;
  ctx.fillStyle = bg;
  ctx.strokeStyle = '#f2e8cf';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff9eb';
  ctx.fillText(text, x, y + 4);
}

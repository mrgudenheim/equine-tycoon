import { BIOME_DEFS, MAX_ELEVATION, TOOL_DEFS } from '../sim/config';
import type {
  ActionResult,
  BuildTool,
  EdgeCoord,
  FloatingEffect,
  RectBuildPlan,
  SelectionTarget,
  TileCoord,
  WorldState,
} from '../sim/types';
import { canTileGrowGrass, getGroundskeeperTractorSet } from '../sim/systems/maintenance';
import {
  getEdge,
  getEdgeDurability,
  getTileHeightSpan,
  isInBounds,
} from '../sim/world/tileGrid';
import { getWaterFlowField } from '../sim/world/waterFlow';
import type { CameraState } from './camera';
import {
  drawBatchedTallGrass,
  drawEdgeStructure,
  drawGroundTile,
  drawIslandSkirt,
  drawTileObject,
  drawWoodBridgeFrontRail,
} from './drawPrimitives';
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
  // Light comes from upper-left: higher top/left = sunlit, higher bottom/right = shaded
  const diff = (top - bottom) * 9 + (left - right) * 7;
  return diff < -26 ? -26 : diff > 26 ? 26 : diff;
}

/**
 * Fast zero-allocation edge check & draw for a rotated tile side:
 * baseIdx: 0 = backRight, 1 = frontRight, 2 = frontLeft, 3 = backLeft.
 */
function drawEdgeForRotatedSide(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  wx: number,
  wy: number,
  baseIdx: 0 | 1 | 2 | 3,
  rotation: 0 | 1 | 2 | 3,
  showMaintOverlay: boolean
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
  drawEdgeCoord(ctx, world, scratchEdge, rotation, 1, showMaintOverlay);
}

function drawEdgeCoord(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  edge: EdgeCoord,
  rotation: 0 | 1 | 2 | 3,
  alpha = 1,
  showMaintOverlay = false
): void {
  const edgeType = getEdge(world, edge);
  if (edgeType === 'none') return;
  const dur = getEdgeDurability(world, edge);
  const [[vx1, vy1], [vx2, vy2]] = getEdgeVertices(edge);
  const p1 = vertexToIso(vx1, vy1, world.heights[vy1][vx1], rotation, world.size);
  const p2 = vertexToIso(vx2, vy2, world.heights[vy2][vx2], rotation, world.size);
  drawEdgeStructure(ctx, p1, p2, edgeType, alpha, dur);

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
  const { size, heights, tiles } = world;
  const rot = cam.rotation;
  const biome = world.biome ?? 'meadow';
  const biomeDef = BIOME_DEFS[biome] ?? BIOME_DEFS.meadow;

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

  const isPathOrTrail = (s: string | null) =>
    s === 'bridle_trail' ||
    s === 'path_gravel' ||
    s === 'path_cobble' ||
    s === 'path_dirt' ||
    s === 'track_dirt' ||
    s === 'track_turf';

  const computeBridgeAxis = (wx: number, wy: number): 0 | 1 => {
    const n = wy > 0 ? tiles[wy - 1][wx].surface : null;
    const e = wx + 1 < size ? tiles[wy][wx + 1].surface : null;
    const s = wy + 1 < size ? tiles[wy + 1][wx].surface : null;
    const w = wx > 0 ? tiles[wy][wx - 1].surface : null;
    let ewScore = 0;
    let nsScore = 0;
    for (const nb of [e, w]) {
      if (nb === 'wood_bridge') ewScore += 3;
      else if (isPathOrTrail(nb)) ewScore += 2;
      else if (nb === 'water') nsScore += 2.5;
      else if (nb !== null) ewScore += 0.75;
    }
    for (const nb of [n, s]) {
      if (nb === 'wood_bridge') nsScore += 3;
      else if (isPathOrTrail(nb)) nsScore += 2;
      else if (nb === 'water') ewScore += 2.5;
      else if (nb !== null) nsScore += 0.75;
    }
    return nsScore > ewScore ? 1 : 0;
  };

  const computeBridgeSideMask = (wx: number, wy: number, axis: 0 | 1): number => {
    const screenAxis = (axis + rot) & 1;
    const backWorldDir = ((screenAxis === 0 ? 0 : 3) + rot) & 3;
    const frontWorldDir = ((screenAxis === 0 ? 2 : 1) + rot) & 3;
    const startWorldDir = ((screenAxis === 0 ? 3 : 0) + rot) & 3;
    const endWorldDir = ((screenAxis === 0 ? 1 : 2) + rot) & 3;
    const surfAtDir = (d: number) => {
      const nx = wx + (d === 1 ? 1 : d === 3 ? -1 : 0);
      const ny = wy + (d === 2 ? 1 : d === 0 ? -1 : 0);
      return nx >= 0 && ny >= 0 && nx < size && ny < size ? tiles[ny][nx].surface : null;
    };
    const backS = surfAtDir(backWorldDir);
    const frontS = surfAtDir(frontWorldDir);
    const startS = surfAtDir(startWorldDir);
    const endS = surfAtDir(endWorldDir);
    const isLand = (s: string | null) => s !== null && s !== 'water' && s !== 'wood_bridge';
    return (
      (backS === 'wood_bridge' ? 1 : 0) |
      (frontS === 'wood_bridge' ? 2 : 0) |
      (isLand(startS) ? 4 : 0) |
      (isLand(endS) ? 8 : 0)
    );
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
      const isBridge = tile.surface === 'wood_bridge';
      const bridgeAxis: 0 | 1 = isBridge ? computeBridgeAxis(wx, wy) : 0;
      const bridgeSideMask = isBridge ? computeBridgeSideMask(wx, wy, bridgeAxis) : 0;
      let wfNeighborMask = 0;
      if (tile.surface === 'water' && tileIsCliff) {
        for (let rel = 0; rel < 4; rel++) {
          const rotSide = (cliffTopSide + rel) & 3;
          const worldDir = (rotSide + rot) & 3;
          const nx = wx + (worldDir === 1 ? 1 : worldDir === 3 ? -1 : 0);
          const ny = wy + (worldDir === 2 ? 1 : worldDir === 0 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const ns = tiles[ny][nx].surface;
          if (ns === 'water' || ns === 'wood_bridge') {
            wfNeighborMask |= 1 << rel;
            if (ns === 'water' && getTileHeightSpan(heights, nx, ny) >= 2) {
              if (rel === 0) wfNeighborMask |= 16;
              else if (rel === 2) wfNeighborMask |= 32;
            }
          }
        }
      }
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
        bridgeAxis,
        bridgeSideMask,
        wfNeighborMask
      );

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

      // Draw diorama earth skirt on the two front-most edges of the island
      if (rx === maxIdx) {
        drawIslandSkirt(ctx, scratchQuad[1], scratchQuad[2], 24, true, biome);
      }
      if (ry === maxIdx) {
        drawIslandSkirt(ctx, scratchQuad[3], scratchQuad[2], 24, false, biome);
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

  // Group test riders & guests by integer tile index (ty * size + tx) for clean depth sorting
  ridersByTile.clear();
  for (const r of world.testRiders ?? []) {
    const tx = Math.max(0, Math.min(size - 1, Math.floor(r.x)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(r.y)));
    const k = ty * size + tx;
    const arr = ridersByTile.get(k);
    if (arr) arr.push(r);
    else ridersByTile.set(k, [r]);
  }
  guestsByTile.clear();
  for (const g of world.guests ?? []) {
    const tx = Math.max(0, Math.min(size - 1, Math.floor(g.x)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(g.y)));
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

  // Group horses and staff by their current integer tile index for clean isometric depth sorting
  horsesByTile.clear();
  for (const h of world.horses) {
    const tx = Math.max(0, Math.min(size - 1, Math.floor(h.x)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(h.y)));
    const k = ty * size + tx;
    const arr = horsesByTile.get(k);
    if (arr) arr.push(h);
    else horsesByTile.set(k, [h]);
  }
  staffByTile.clear();
  for (const s of world.staff) {
    const tx = Math.max(0, Math.min(size - 1, Math.floor(s.x)));
    const ty = Math.max(0, Math.min(size - 1, Math.floor(s.y)));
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

  const showMaint = Boolean(opts.showMaintenanceOverlay);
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

      // Far outer border back edges (drawn once before tile interior; zero-alloc skip when empty)
      if (ry === 0) {
        drawEdgeForRotatedSide(ctx, world, wx, wy, 0, rot, showMaint);
      }
      if (rx === 0) {
        drawEdgeForRotatedSide(ctx, world, wx, wy, 3, rot, showMaint);
      }

      // Tile interior object
      const tile = tiles[wy][wx];
      if (tile.object) {
        fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
        const cx = (scratchQuad[0].sx + scratchQuad[2].sx) * 0.5;
        const cy = (scratchQuad[0].sy + scratchQuad[2].sy) * 0.5;
        drawTileObject(ctx, cx, cy, tile.object.type, 1, {
          troughLevel: tile.object.troughLevel,
          tackCondition: tile.object.tackCondition,
          flowerWater: tile.flowerWater,
          biome,
          tileSeed: wx * 13 + wy * 7,
        });
        // Dirty stall bedding tint when cleanliness drops
        if (tile.object.type === 'stall' && (tile.object.cleanliness ?? 100) < 65) {
          const dirtAlpha = Math.min(0.45, ((65 - (tile.object.cleanliness ?? 65)) / 65) * 0.45);
          ctx.fillStyle = `rgba(72, 48, 22, ${dirtAlpha.toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(cx, cy + 1, 14, 7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Horses & Staff standing on this tile (occluded cleanly behind front fences/walls!)
      const cellKey = wy * size + wx;
      const cellHorses = horsesByTile.get(cellKey);
      if (cellHorses) {
        for (const h of cellHorses) {
          const pt = entityPosToIso(h.x, h.y, world, rot);
          const isSel = opts.selection?.kind === 'horse' && opts.selection.id === h.id;
          drawHorseSprite(ctx, pt.sx, pt.sy, h, rot, isSel);
        }
      }
      const cellStaff = staffByTile.get(cellKey);
      if (cellStaff) {
        for (const s of cellStaff) {
          const pt = entityPosToIso(s.x, s.y, world, rot);
          const isSel = opts.selection?.kind === 'staff' && opts.selection.id === s.id;
          drawStaffSprite(ctx, pt.sx, pt.sy, s, isSel, tractorStaffIds.has(s.id));
        }
      }
      const cellRiders = ridersByTile.get(cellKey);
      if (cellRiders) {
        for (const r of cellRiders) {
          const pt = entityPosToIso(r.x, r.y, world, rot);
          drawTestRiderSprite(ctx, pt.sx, pt.sy, r, rot);
        }
      }
      const cellGuests = guestsByTile.get(cellKey);
      if (cellGuests) {
        for (const g of cellGuests) {
          const pt = entityPosToIso(g.x, g.y, world, rot);
          const isSel = opts.selection?.kind === 'guest' && opts.selection.id === g.id;
          drawGuestSprite(ctx, pt.sx, pt.sy, g, isSel);
        }
      }

      // Front timber railing for wood bridges (stands cleanly in front of crossing horses/guests!)
      if (tile.surface === 'wood_bridge') {
        fillTilePolygon(wx, wy, heights, rot, size, scratchQuad);
        const bAxis = computeBridgeAxis(wx, wy);
        const bMask = computeBridgeSideMask(wx, wy, bAxis);
        drawWoodBridgeFrontRail(ctx, scratchQuad, bAxis, rot, bMask, isSnowy);
      }

      // Front edges (owned by this tile, standing in front of this tile's object & behind next tiles!)
      drawEdgeForRotatedSide(ctx, world, wx, wy, 1, rot, showMaint);
      drawEdgeForRotatedSide(ctx, world, wx, wy, 2, rot, showMaint);
    }
  }

  // Draw lead ropes connecting Stablehands/Trainers to horses they are actively leading or schooling
  for (const h of world.horses) {
    if (!h.leadByStaffId) continue;
    const handler = world.staff.find((s) => s.id === h.leadByStaffId);
    if (handler) {
      drawLeadRope(ctx, world, handler, h, rot);
    }
  }

  // PASS 3: Auto-generated Barn Roofs (drawn cleanly over enclosed barns unless Cutaway is active)
  if (!autoCutaway) {
    for (const barn of world.barns) {
      if (!barn.enclosed) continue;
      // Cull offscreen roof tiles first and compute each polygon once before sorting back-to-front
      const visibleRoofs: { cell: TileCoord; quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] }[] = [];
      for (const cell of barn.tiles) {
        const quad = getTilePolygon(cell.x, cell.y, heights, rot, size);
        const cx = (quad[0].sx + quad[2].sx) * 0.5;
        const cy = (quad[0].sy + quad[2].sy) * 0.5;
        if (cx + 36 < viewMinX || cx - 36 > viewMaxX || cy < viewMinY || cy - 40 > viewMaxY) {
          continue;
        }
        visibleRoofs.push({ cell, quad });
      }
      visibleRoofs.sort((a, b) => a.quad[0].sy - b.quad[0].sy);
      for (const { cell, quad } of visibleRoofs) {
        const roofH = 30;
        ctx.beginPath();
        ctx.moveTo(quad[0].sx, quad[0].sy - roofH - 3);
        ctx.lineTo(quad[1].sx, quad[1].sy - roofH - 1);
        ctx.lineTo(quad[2].sx, quad[2].sy - roofH + 1);
        ctx.lineTo(quad[3].sx, quad[3].sy - roofH - 1);
        ctx.closePath();
        ctx.fillStyle = (cell.x + cell.y) % 2 === 0 ? '#5c4131' : '#533a2c';
        ctx.fill();
        if (world.weather === 'snowy') {
          ctx.fillStyle = (cell.x + cell.y) % 2 === 0 ? 'rgba(242, 248, 255, 0.72)' : 'rgba(228, 238, 248, 0.68)';
          ctx.fill();
        }
        ctx.strokeStyle = world.weather === 'snowy' ? '#9cb2c4' : '#38251a';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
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
      if (item.type === 'barn_door' || item.type === 'pasture_gate') {
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.strokeStyle = '#ffd966';
        ctx.lineWidth = 3.5;
        ctx.stroke();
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
      fillQuadOverlay(
        ctx,
        quad,
        isBulldozeValid
          ? 'rgba(255, 110, 70, 0.38)'
          : valid
            ? 'rgba(72, 245, 124, 0.32)'
            : 'rgba(255, 77, 77, 0.36)',
        isBulldozeValid ? '#ff6a45' : valid ? '#45f57a' : '#ff4d4d',
        2.4
      );
      if (def.object && valid) {
        const cx = (quad[0].sx + quad[2].sx) * 0.5;
        const cy = (quad[0].sy + quad[2].sy) * 0.5;
        drawTileObject(ctx, cx, cy, def.object, 0.7);
      }
    }
  } else if (opts.hoverTile && isInBounds(opts.hoverTile.x, opts.hoverTile.y, size)) {
    const quad = getTilePolygon(opts.hoverTile.x, opts.hoverTile.y, heights, rot, size);
    fillQuadOverlay(ctx, quad, 'rgba(255, 255, 255, 0.14)', 'rgba(255,255,255,0.65)', 1.5);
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
        const cx = (q[0].sx + q[2].sx) * 0.5;
        const cy = (q[0].sy + q[2].sy) * 0.5;
        ctx.save();
        ctx.strokeStyle = p.type === 'start_gate' ? '#f5eedb' : '#1c1c1c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - 14, cy);
        ctx.lineTo(cx - 14, cy - 22);
        ctx.lineTo(cx + 14, cy - 22);
        ctx.lineTo(cx + 14, cy);
        ctx.stroke();
        ctx.fillStyle = p.type === 'start_gate' ? '#2c6b3b' : '#ffffff';
        ctx.fillRect(cx - 14, cy - 25, 28, 7);
        ctx.fillStyle = p.type === 'start_gate' ? '#fff' : '#111';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.type === 'start_gate' ? 'START' : 'FINISH', cx, cy - 19);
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

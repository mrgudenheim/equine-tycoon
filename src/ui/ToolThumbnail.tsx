import { useEffect, useMemo, useState } from 'react';
import {
  drawEdgeStructure,
  drawGroundTile,
  drawTileObject,
} from '../render/drawPrimitives';
import type { ScreenPoint } from '../render/isoMath';
import { STYLE_A_INK_OUTER, drawStyleAFoliagePuff } from '../render/styleA';
import {
  getAtlasThumbnailUrl,
  getTerrainSurfaceThumbnailUrl,
  subscribeAtlasReady,
  type IllustratedAtlasName,
} from '../render/webgl/illustratedAtlas';
import { TOOL_DEFS } from '../sim/config';
import type { BiomeId, BuildTool, ToolCategory } from '../sim/types';

const ATLAS_THUMB_MAP: Record<string, [IllustratedAtlasName, string]> = {
  obj_tree_oak: ['foliage_nature', 'tree_oak'],
  obj_tree_pine: ['foliage_nature', 'tree_pine'],
  obj_shrub_meadow: ['foliage_nature', 'shrub_meadow'],
  obj_shrub_flowering: ['foliage_nature', 'shrub_flowering'],
  obj_rock_boulder: ['foliage_nature', 'rock_boulder'],
  obj_rock_outcrop: ['foliage_nature', 'rock_outcrop'],
  obj_flowers: ['foliage_nature', 'flowers'],
  obj_run_in_shed: ['fences_fixtures', 'run_in_shed'],
  obj_hay_feeder: ['fences_fixtures', 'hay_feeder'],
  obj_water_trough: ['fences_fixtures', 'water_trough'],
  obj_auto_waterer: ['fences_fixtures', 'auto_waterer'],
  obj_grandstand: ['fences_fixtures', 'grandstand'],
  obj_treat_stand: ['fences_fixtures', 'treat_stand'],
  obj_trailhead: ['fences_fixtures', 'trailhead'],
  obj_bench: ['fences_fixtures', 'bench'],
  obj_maintenance_shed: ['fences_fixtures', 'maintenance_shed'],
  obj_hay_bin: ['fences_fixtures', 'hay_bin'],
  obj_tack_rack: ['fences_fixtures', 'tack_rack'],
  obj_wash_bay: ['fences_fixtures', 'wash_bay'],
  obj_dressage_letters: ['fences_fixtures', 'dressage_letters'],
  obj_hitching_post: ['fences_fixtures', 'hitching_post'],
  obj_trash_bin: ['fences_fixtures', 'trash_bin'],
  obj_jump_vertical: ['fences_fixtures', 'jump_vertical'],
  obj_jump_oxer: ['fences_fixtures', 'jump_oxer'],
  obj_jump_crossrail: ['fences_fixtures', 'jump_crossrail'],
  obj_jump_water_tray: ['fences_fixtures', 'jump_water_tray'],
  obj_xc_brush: ['fences_fixtures', 'xc_brush'],
  obj_xc_log: ['fences_fixtures', 'xc_log'],
  obj_xc_start: ['fences_fixtures', 'xc_start'],
  obj_xc_water_splash: ['fences_fixtures', 'xc_water_splash'],
  obj_xc_bank: ['fences_fixtures', 'xc_bank'],
  track_start_place: ['fences_fixtures', 'race_arch_start'],
  'cat:pastures': ['fences_fixtures', 'run_in_shed'],
  'cat:courses': ['fences_fixtures', 'jump_oxer'],
  'cat:scenery': ['foliage_nature', 'tree_oak'],
};

const thumbDataUrlCache = new Map<string, string>();

const THUMB_W = 68;
const THUMB_H = 52;

function makeIsoDiamond(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number
): [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] {
  return [
    { sx: cx, sy: cy - halfH },
    { sx: cx + halfW, sy: cy },
    { sx: cx, sy: cy + halfH },
    { sx: cx - halfW, sy: cy },
  ];
}

function drawCustomMiniIcon(
  ctx: CanvasRenderingContext2D,
  key: string,
  cx: number,
  cy: number
): boolean {
  if (key === 'barn_rect' || key === 'cat:barns') {
    // Mini 3D gabled red timber barn with white trim & sliding door
    const s = 0.58;
    ctx.save();
    ctx.translate(cx, cy + 12);
    ctx.scale(s, s);
    const pW = { sx: -24, sy: 0 };
    const pS = { sx: 0, sy: 12 };
    const pE = { sx: 24, sy: 0 };
    drawEdgeStructure(ctx, pW, pS, 'barn_door', 1, 100);
    drawEdgeStructure(ctx, pS, pE, 'barn_window', 1, 100);
    // Crisp pitched shingled roof cap aligned to wallH = 42
    ctx.fillStyle = '#5c4638';
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-26, -40);
    ctx.lineTo(0, -56);
    ctx.lineTo(26, -40);
    ctx.lineTo(0, -28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#755a48';
    ctx.beginPath();
    ctx.moveTo(-26, -40);
    ctx.lineTo(0, -56);
    ctx.lineTo(0, -28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return true;
  }

  if (key === 'pasture_rect' || key === 'cat:pastures') {
    const quad = makeIsoDiamond(cx, cy + 8, 25, 12.5);
    drawGroundTile(ctx, quad, 'grass', 1, 1, 0, false, 0, undefined, 'meadow', false, true);
    drawEdgeStructure(ctx, quad[3], quad[0], 'fence_white', 1, 100);
    drawEdgeStructure(ctx, quad[0], quad[1], 'fence_white', 1, 100);
    drawEdgeStructure(ctx, quad[3], quad[2], 'pasture_gate', 1, 100);
    drawEdgeStructure(ctx, quad[2], quad[1], 'fence_white', 1, 100);
    return true;
  }

  if (key === 'arena_rect') {
    const quad = makeIsoDiamond(cx, cy + 8, 25, 12.5);
    drawGroundTile(ctx, quad, 'sand', 1, 1, 0, false, 0, undefined, 'meadow', false, true);
    drawEdgeStructure(ctx, quad[3], quad[0], 'arena_rail', 1, 100);
    drawEdgeStructure(ctx, quad[0], quad[1], 'arena_rail', 1, 100);
    drawEdgeStructure(ctx, quad[3], quad[2], 'arena_gate', 1, 100);
    drawEdgeStructure(ctx, quad[2], quad[1], 'arena_rail', 1, 100);
    ctx.save();
    ctx.translate(cx, cy + 7);
    ctx.scale(0.55, 0.55);
    drawTileObject(ctx, 0, 0, 'jump_crossrail', 1, { facing: 0 });
    ctx.restore();
    return true;
  }

  if (
    key === 'terrain_raise' ||
    key === 'terrain_lower' ||
    key === 'terrain_flatten' ||
    key === 'cat:terrain'
  ) {
    const isLower = key === 'terrain_lower';
    const isFlat = key === 'terrain_flatten';
    const lift = isFlat ? 0 : isLower ? -7 : 8;
    const quad: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] = [
      { sx: cx, sy: cy - 6 - lift },
      { sx: cx + 24, sy: cy + 6 },
      { sx: cx, sy: cy + 18 },
      { sx: cx - 24, sy: cy + 6 },
    ];
    drawGroundTile(ctx, quad, 'grass', 2, 2, isLower ? -10 : 8, false, 0, undefined, 'meadow', false, true);
    // Earth side skirt
    ctx.fillStyle = '#7d5634';
    ctx.strokeStyle = STYLE_A_INK_OUTER;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(quad[3].sx, quad[3].sy);
    ctx.lineTo(quad[2].sx, quad[2].sy);
    ctx.lineTo(quad[2].sx, quad[2].sy + 5);
    ctx.lineTo(quad[3].sx, quad[3].sy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5e3f24';
    ctx.beginPath();
    ctx.moveTo(quad[2].sx, quad[2].sy);
    ctx.lineTo(quad[1].sx, quad[1].sy);
    ctx.lineTo(quad[1].sx, quad[1].sy + 5);
    ctx.lineTo(quad[2].sx, quad[2].sy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (key !== 'cat:terrain') {
      // Crisp directional Style A chevron indicator
      ctx.save();
      ctx.fillStyle = isLower ? '#f26d52' : isFlat ? '#f5cf47' : '#57e37c';
      ctx.strokeStyle = STYLE_A_INK_OUTER;
      ctx.lineWidth = 1.3;
      if (isFlat) {
        ctx.fillRect(cx - 8, cy - 12, 16, 4);
        ctx.strokeRect(cx - 8, cy - 12, 16, 4);
      } else if (isLower) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 4);
        ctx.lineTo(cx - 7, cy - 13);
        ctx.lineTo(cx + 7, cy - 13);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 22);
        ctx.lineTo(cx - 7, cy - 13);
        ctx.lineTo(cx + 7, cy - 13);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    return true;
  }

  if (key === 'cat:paths') {
    const quad = makeIsoDiamond(cx, cy + 5, 25, 12.5);
    drawGroundTile(ctx, quad, 'path_cobble', 1, 1, 0, false, 0, undefined, 'meadow', false, true);
    return true;
  }

  if (key === 'cat:courses') {
    ctx.save();
    ctx.translate(cx, cy + 12);
    ctx.scale(0.95, 0.95);
    drawTileObject(ctx, 0, 0, 'jump_vertical', 1, { facing: 0 });
    ctx.restore();
    return true;
  }

  if (key === 'cat:scenery') {
    ctx.save();
    ctx.translate(cx, cy + 16);
    ctx.scale(0.82, 0.82);
    drawStyleAFoliagePuff(ctx, -8, -16, 10, 8, '#3d7d2e', 1.4);
    drawStyleAFoliagePuff(ctx, 8, -16, 10, 8, '#357027', 1.4);
    drawStyleAFoliagePuff(ctx, 0, -24, 12, 9.5, '#5ca844', 1.4);
    ctx.restore();
    return true;
  }

  return false;
}

function getToolThumbnailUrl(key: string, biome: BiomeId): string | null {
  const cacheKey = `${key}:${biome}`;
  const cached = thumbDataUrlCache.get(cacheKey);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  const dpr = 2;
  canvas.width = THUMB_W * dpr;
  canvas.height = THUMB_H * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);
  const cx = THUMB_W * 0.5;
  const cy = THUMB_H * 0.56;

  if (!drawCustomMiniIcon(ctx, key, cx, cy)) {
    const def = TOOL_DEFS[key as BuildTool];
    if (!def) return null;

    if (def.object) {
      // Draw a subtle ground pad under the exact Style A tile object!
      const isBarnObj =
        def.object === 'stall' ||
        def.object === 'hay_bin' ||
        def.object === 'tack_rack' ||
        def.object === 'wash_bay';
      const isArenaObj =
        def.object.startsWith('jump_') || def.object === 'dressage_letters';
      const padSurf = isBarnObj ? 'barn_floor' : isArenaObj ? 'sand' : 'grass';
      const tallObj =
        def.object === 'tree_oak' ||
        def.object === 'tree_pine' ||
        def.object === 'rock_outcrop' ||
        def.object === 'grandstand' ||
        def.object === 'run_in_shed' ||
        def.object === 'maintenance_shed' ||
        def.object === 'trailhead';
      const wideObj = def.object === 'grandstand';
      const compactObj =
        def.object === 'auto_waterer' ||
        def.object === 'dressage_letters' ||
        def.object === 'trash_bin' ||
        def.object === 'flowers';
      const sc = wideObj ? 0.50 : tallObj ? 0.72 : compactObj ? 1.18 : 0.96;
      const objY = wideObj ? cy + 12 : tallObj ? cy + 11 : cy + 6;

      ctx.save();
      ctx.translate(cx, objY);
      ctx.scale(sc, sc);
      const quad = makeIsoDiamond(0, 0, 24, 12);
      drawGroundTile(ctx, quad, padSurf, 2, 2, 0, false, 0, undefined, biome, false, true);
      drawTileObject(ctx, 0, 0, def.object, 1, {
        biome,
        tileSeed: 19,
        facing: 0,
        cleanliness: 100,
        troughLevel: 100,
        tackCondition: 100,
        flowerWater: 100,
        hayStock: {
          fillRatio: 0.85,
          totalBales: 4,
          grassBales: 3,
          alfalfaBales: 1,
          alfalfaRatio: 0.28,
        },
      });
      ctx.restore();
    } else if (def.edge) {
      const isTall = def.edge.startsWith('barn_');
      const sc = isTall ? 0.72 : 1.04;
      const baseY = isTall ? cy + 14 : cy + 5;
      ctx.save();
      ctx.translate(cx, baseY);
      ctx.scale(sc, sc);
      drawEdgeStructure(
        ctx,
        { sx: -22, sy: -6 },
        { sx: 22, sy: 12 },
        def.edge,
        1,
        100,
        undefined,
        17
      );
      ctx.restore();
    } else if (def.surface) {
      const quad = makeIsoDiamond(cx, cy + 1, 26, 13);
      drawGroundTile(ctx, quad, def.surface, 2, 2, 0, false, 0, undefined, biome, false, true);
    } else {
      return null;
    }
  }

  const url = canvas.toDataURL('image/png');
  thumbDataUrlCache.set(cacheKey, url);
  return url;
}

export function ToolThumbnail({
  toolId,
  categoryId,
  biome = 'meadow',
  fallback,
  size = 'tool',
}: {
  toolId?: BuildTool;
  categoryId?: ToolCategory;
  biome?: BiomeId;
  fallback: string;
  size?: 'tool' | 'cat';
}) {
  const key = toolId ?? (categoryId ? `cat:${categoryId}` : '');
  const toolDef = TOOL_DEFS[key as BuildTool];
  const needsAtlas = Boolean(
    key &&
      (ATLAS_THUMB_MAP[key] ||
        key === 'obj_tree_oak' ||
        key === 'obj_tree_pine' ||
        key === 'cat:scenery' ||
        key === 'cat:paths' ||
        toolDef?.surface)
  );
  const [atlasVersion, setAtlasVersion] = useState(0);
  useEffect(() => {
    if (!needsAtlas) return;
    return subscribeAtlasReady(() => setAtlasVersion((v) => v + 1));
  }, [needsAtlas]);

  const src = useMemo(() => {
    if (!key) return null;
    let atlasMapping = ATLAS_THUMB_MAP[key];
    if (key === 'obj_tree_oak' && biome === 'desert') {
      atlasMapping = ['foliage_nature', 'tree_mesquite'];
    } else if (key === 'obj_tree_pine' && biome === 'desert') {
      atlasMapping = ['foliage_nature', 'tree_saguaro'];
    } else if (key === 'obj_tree_pine' && biome === 'tuscany') {
      atlasMapping = ['foliage_nature', 'tree_cypress'];
    } else if (key === 'cat:scenery' && biome === 'desert') {
      atlasMapping = ['foliage_nature', 'tree_mesquite'];
    }
    if (atlasMapping) {
      const atlasThumb = getAtlasThumbnailUrl(atlasMapping[0], atlasMapping[1]);
      if (atlasThumb) return atlasThumb;
    }
    if (key === 'cat:paths') {
      const cobbleThumb = getTerrainSurfaceThumbnailUrl('path_cobble');
      if (cobbleThumb) return cobbleThumb;
    }
    if (toolDef?.surface) {
      const surfThumb = getTerrainSurfaceThumbnailUrl(toolDef.surface);
      if (surfThumb) return surfThumb;
    }
    return getToolThumbnailUrl(key, biome);
  }, [key, biome, toolDef, atlasVersion]);

  if (!src) {
    return <span style={{ fontSize: size === 'cat' ? 14 : 15 }}>{fallback}</span>;
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className={size === 'cat' ? 'cat-thumb-img' : 'tool-thumb-img'}
      draggable={false}
    />
  );
}

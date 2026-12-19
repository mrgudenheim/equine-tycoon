import { MAX_REPUTATION, MONTHS, TOOL_DEFS } from '../config';
import type {
  ActionResult,
  BuildTool,
  EdgeCoord,
  EdgeType,
  QuickArenaFooting,
  QuickArenaPreset,
  QuickPastureFence,
  RectBuildPlan,
  Rotation,
  SurfaceType,
  TileCoord,
  TileObjectType,
  WorldState,
} from '../types';
import { validateHorseAssignments } from '../entities/horseSim';
import { recordExpense } from '../systems/economy';
import { invalidateMaintenanceShedCache } from '../systems/maintenance';
import { getGrandstandFootprint, getGrandstandPartnerTile } from './accessRules';
import { isArenaJump, isXcJumpObstacle, recomputeArenas } from './arenaBuilder';
import { recomputeBarns } from './barnBuilder';
import { recomputePastures } from './pastureBuilder';
import { recomputeRaceTrackRatings } from './raceTrackBuilder';
import { canSculptTile, sculptTile } from './terrainTools';
import {
  getAdjacentTilesOfEdge,
  getEdge,
  isBarnEdge,
  isEdgeInBounds,
  isInBounds,
  isTileCliff,
  isTileFlat,
  setEdge,
} from './tileGrid';
import { recomputeCrossCountry, recomputeTrails } from './trailAndXcBuilder';
import { invalidateWaterFlowCache } from './waterFlow';

const BARN_INTERIOR_OBJECTS: Set<TileObjectType> = new Set([
  'stall',
  'hay_bin',
  'tack_rack',
  'wash_bay',
]);

const PASTURE_OBJECTS: Set<TileObjectType> = new Set([
  'water_trough',
  'auto_waterer',
  'hay_feeder',
  'run_in_shed',
]);

const NATURAL_SCENERY_OBJECTS: Set<TileObjectType> = new Set([
  'flowers',
  'tree_oak',
  'tree_pine',
  'shrub_meadow',
  'shrub_flowering',
  'rock_boulder',
  'rock_outcrop',
]);

const BLOCKING_NATURAL_OBJECTS: Set<TileObjectType> = new Set([
  'tree_oak',
  'tree_pine',
  'shrub_meadow',
  'shrub_flowering',
  'rock_boulder',
  'rock_outcrop',
]);

const PATH_SURFACES: Set<SurfaceType> = new Set([
  'path_gravel',
  'path_cobble',
  'bridle_trail',
  'wood_bridge',
]);

export function formatDayStamp(world: WorldState): string {
  const m = MONTHS[(world.clock.month - 1) % 12];
  return `${m} ${world.clock.day}, Yr ${world.clock.year}`;
}

export function pushNews(
  world: WorldState,
  text: string,
  tone: 'info' | 'good' | 'warn' = 'info'
): void {
  world.news.unshift({
    id: world.nextId++,
    dayStamp: formatDayStamp(world),
    text,
    tone,
  });
  if (world.news.length > 30) {
    world.news.length = 30;
  }
}

export function recomputeEstateRating(world: WorldState): number {
  let score = 300;
  for (const b of world.barns) {
    if (b.enclosed && b.doorCount > 0 && b.stallCount > 0) {
      score += 45 + Math.round((b.ratings.comfort + b.ratings.prestige) * 0.35);
    } else {
      score += 8;
    }
  }
  for (const p of world.pastures) {
    if (p.gateCount > 0) {
      score += 35 + Math.round((p.ratings.grassQuality + p.ratings.safety) * 0.3);
    } else {
      score += 10;
    }
  }
  // Scenery & path bonus
  let sceneryCount = 0;
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      const obj = world.tiles[y][x].object;
      if (
        obj &&
        (obj.type === 'flowers' ||
          obj.type === 'bench' ||
          obj.type === 'hitching_post' ||
          obj.type === 'treat_stand' ||
          obj.type === 'trash_bin' ||
          obj.type === 'tree_oak' ||
          obj.type === 'tree_pine' ||
          obj.type === 'shrub_meadow' ||
          obj.type === 'shrub_flowering' ||
          obj.type === 'rock_boulder' ||
          obj.type === 'rock_outcrop')
      ) {
        sceneryCount++;
      }
    }
  }
  score += Math.min(80, Math.floor(sceneryCount * 0.7));

  // Horse welfare & staff coverage contribution
  if (world.horses && world.horses.length > 0) {
    const avgWelfare =
      world.horses.reduce(
        (sum, h) => sum + (h.needs.happiness + h.needs.health) * 0.5,
        0
      ) / world.horses.length;
    score += Math.min(120, world.horses.length * 16) + Math.round((avgWelfare - 65) * 1.4);
  }
  if (world.staff && world.staff.length > 0) {
    score += Math.min(45, world.staff.length * 12);
  }
  // Phase 3 Courses, Arenas, Trails, XC & Race Tracks contribution
  for (const a of world.arenas ?? []) {
    score += Math.round((a.ratings.excitement + a.ratings.safety) * 3.2);
  }
  for (const tr of world.trails ?? []) {
    if (tr.length >= 6) score += Math.round((tr.ratings.scenic + tr.ratings.relaxation) * 2.8);
  }
  for (const xc of world.xcCourses ?? []) {
    if (xc.obstacles.length >= 3) {
      score += Math.round((xc.ratings.challenge + xc.ratings.scenic) * 3.2);
    }
  }
  for (const rt of world.raceTracks ?? []) {
    if (rt.isClosedCircuit) {
      score += Math.round((rt.ratings.thrill + rt.ratings.prestige + rt.ratings.spectatorAppeal) * 3.5);
    }
  }
  if (world.guests && world.guests.length > 0) {
    const avgGuestHappy =
      world.guests.reduce((s, g) => s + g.happiness, 0) / world.guests.length;
    score += Math.round((avgGuestHappy - 60) * 1.4);
  }
  if (world.boardingContracts && world.boardingContracts.length > 0) {
    score += Math.min(200, world.boardingContracts.length * 18);
  }
  const totalRibbons = (world.horses ?? []).reduce((sum, h) => sum + (h.ribbons?.length ?? 0), 0);
  score += totalRibbons * 20;
  score += (world.competitionHistory?.length ?? 0) * 30;
  score += (world.foalsBredCount ?? 0) * 25;
  if (world.permanentPerks?.includes('royal_patronage')) score += 150;
  if (world.permanentPerks?.includes('heritage_pastures')) score += 100;
  score += world.reputationModifier ?? 0;

  world.estateRating = Math.max(0, Math.min(MAX_REPUTATION, Math.round(score)));
  return world.estateRating;
}

export { getGrandstandFootprint, getGrandstandPartnerTile };

function getSharedEdgeBetween(a: TileCoord, b: TileCoord): EdgeCoord | null {
  if (b.x === a.x + 1 && b.y === a.y) return { orientation: 'v', x: b.x, y: a.y };
  if (b.x === a.x - 1 && b.y === a.y) return { orientation: 'v', x: a.x, y: a.y };
  if (b.y === a.y + 1 && b.x === a.x) return { orientation: 'h', x: a.x, y: b.y };
  if (b.y === a.y - 1 && b.x === a.x) return { orientation: 'h', x: a.x, y: a.y };
  return null;
}

export function canApplyTileTool(
  world: WorldState,
  tool: BuildTool,
  x: number,
  y: number,
  facing: Rotation = 0
): ActionResult {
  if (!isInBounds(x, y, world.size)) {
    return { ok: false, cost: 0, reason: 'Out of bounds' };
  }
  const def = TOOL_DEFS[tool];
  const tile = world.tiles[y][x];

  if (tool === 'terrain_raise') return canSculptTile(world, x, y, 'raise');
  if (tool === 'terrain_lower') return canSculptTile(world, x, y, 'lower');
  if (tool === 'terrain_flatten') return canSculptTile(world, x, y, 'flatten');

  if (tool === 'bulldoze') {
    if (tile.object !== null) return { ok: true, cost: def.cost };
    if (tile.surface !== 'grass') return { ok: true, cost: def.cost };
    return { ok: false, cost: 0, reason: 'Nothing to demolish on this tile' };
  }

  if (def.surface) {
    if (tile.surface === def.surface) {
      return { ok: false, cost: 0, reason: 'Already this surface' };
    }
    if (def.surface !== 'water' && def.surface !== 'wood_bridge' && isTileCliff(world.heights, x, y)) {
      return { ok: false, cost: def.cost, reason: 'Too steep — flatten cliff terrain first' };
    }
    // Dragging bridle trails or footpaths over water automatically places a Wood Bridge instead of destroying water
    if (
      def.surface !== 'wood_bridge' &&
      PATH_SURFACES.has(def.surface) &&
      tile.surface === 'water'
    ) {
      const bridgeCost = TOOL_DEFS.surface_wood_bridge.cost;
      if (isTileCliff(world.heights, x, y)) {
        return {
          ok: false,
          cost: bridgeCost,
          reason: 'Cannot bridge across a sheer waterfall',
        };
      }
      if (!isTileFlat(world.heights, x, y)) {
        return {
          ok: false,
          cost: bridgeCost,
          reason: 'Bridge over water requires level banks',
        };
      }
      if (world.cash < bridgeCost) {
        return { ok: false, cost: bridgeCost, reason: 'Insufficient funds' };
      }
      return { ok: true, cost: bridgeCost };
    }
    if (def.surface === 'wood_bridge') {
      if (tile.surface !== 'water') {
        return { ok: false, cost: def.cost, reason: 'Trail Wood Bridge must be placed on Water' };
      }
      if (isTileCliff(world.heights, x, y)) {
        return {
          ok: false,
          cost: def.cost,
          reason: 'Cannot build a Wood Bridge across a sheer waterfall',
        };
      }
      if (!isTileFlat(world.heights, x, y)) {
        return {
          ok: false,
          cost: def.cost,
          reason: 'Wood Bridge requires flat water with level banks',
        };
      }
      if (world.cash < def.cost) return { ok: false, cost: def.cost, reason: 'Insufficient funds' };
      return { ok: true, cost: def.cost };
    }
    if (tile.surface === 'track_dirt' || tile.surface === 'track_turf') {
      return { ok: false, cost: def.cost, reason: 'Use Race Track Builder to edit track pieces' };
    }
    if (def.surface === 'barn_floor' || def.surface === 'fiber_sand') {
      if (!isTileFlat(world.heights, x, y)) {
        return {
          ok: false,
          cost: def.cost,
          reason:
            def.surface === 'barn_floor'
              ? 'Barn floor requires flat terrain'
              : 'Fiber-Sand footing requires flat terrain',
        };
      }
      if (tile.object !== null) {
        return { ok: false, cost: def.cost, reason: 'Clear tile object first' };
      }
    }
    if (def.surface === 'water' && tile.object !== null) {
      return { ok: false, cost: def.cost, reason: 'Clear tile object before adding water' };
    }
    if (tile.surface === 'barn_floor' && tile.object !== null) {
      return { ok: false, cost: def.cost, reason: 'Clear barn interior objects first' };
    }
    if (
      PATH_SURFACES.has(def.surface) &&
      tile.object !== null &&
      BLOCKING_NATURAL_OBJECTS.has(tile.object.type)
    ) {
      return { ok: false, cost: def.cost, reason: 'Clear trees or rocks before laying a path' };
    }
    if (world.cash < def.cost) {
      return { ok: false, cost: def.cost, reason: 'Insufficient funds' };
    }
    return { ok: true, cost: def.cost };
  }

  if (def.object) {
    if (tile.object !== null) {
      return { ok: false, cost: def.cost, reason: 'Tile already occupied' };
    }
    if (tile.surface === 'water') {
      return { ok: false, cost: def.cost, reason: 'Cannot build on water' };
    }
    if (isTileCliff(world.heights, x, y)) {
      return { ok: false, cost: def.cost, reason: 'Too steep — flatten cliff terrain first' };
    }
    if (tile.surface === 'track_dirt' || tile.surface === 'track_turf') {
      return { ok: false, cost: def.cost, reason: 'Cannot place objects on Race Track surface' };
    }
    if (BARN_INTERIOR_OBJECTS.has(def.object)) {
      if (tile.surface !== 'barn_floor') {
        return { ok: false, cost: def.cost, reason: 'Place inside a Barn Foundation' };
      }
    } else if (def.object === 'dressage_letters' || isArenaJump(def.object)) {
      if (tile.surface !== 'sand' && tile.surface !== 'fiber_sand') {
        return { ok: false, cost: def.cost, reason: 'Place on Sand or Fiber-Sand arena footing' };
      }
    } else if (def.object === 'grandstand' || def.object === 'maintenance_shed') {
      if (tile.surface === 'barn_floor') {
        return { ok: false, cost: def.cost, reason: 'Cannot place outdoors structure on barn floor' };
      }
      if (!isTileFlat(world.heights, x, y)) {
        return { ok: false, cost: def.cost, reason: 'Requires flat ground' };
      }
      if (def.object === 'grandstand') {
        const partner = getGrandstandPartnerTile(x, y, facing);
        if (!isInBounds(partner.x, partner.y, world.size)) {
          return { ok: false, cost: def.cost, reason: '2×1 Grandstand needs 2 clear tiles' };
        }
        const pTile = world.tiles[partner.y][partner.x];
        if (pTile.object !== null) {
          return { ok: false, cost: def.cost, reason: 'Second grandstand tile is occupied' };
        }
        if (
          pTile.surface === 'water' ||
          pTile.surface === 'barn_floor' ||
          pTile.surface === 'track_dirt' ||
          pTile.surface === 'track_turf'
        ) {
          return { ok: false, cost: def.cost, reason: 'Second grandstand tile cannot be built here' };
        }
        if (
          !isTileFlat(world.heights, partner.x, partner.y) ||
          world.heights[partner.y][partner.x] !== world.heights[y][x]
        ) {
          return { ok: false, cost: def.cost, reason: '2×1 Grandstand requires 2 level flat tiles' };
        }
        const shared = getSharedEdgeBetween({ x, y }, partner);
        if (shared && getEdge(world, shared) !== 'none') {
          return { ok: false, cost: def.cost, reason: 'Clear wall/fence between the 2 grandstand tiles' };
        }
      }
    } else if (PASTURE_OBJECTS.has(def.object)) {
      if (tile.surface === 'barn_floor' || tile.surface === 'path_gravel' || tile.surface === 'path_cobble') {
        return { ok: false, cost: def.cost, reason: 'Place on grass, dirt, or sand' };
      }
      if (!isTileFlat(world.heights, x, y) && def.object === 'run_in_shed') {
        return { ok: false, cost: def.cost, reason: 'Run-in shelter requires flat ground' };
      }
    } else {
      // Scenery / Trailhead / XC obstacles
      if (tile.surface === 'barn_floor') {
        return { ok: false, cost: def.cost, reason: 'Cannot place outdoor prop on barn floor' };
      }
      if (NATURAL_SCENERY_OBJECTS.has(def.object) && PATH_SURFACES.has(tile.surface)) {
        return {
          ok: false,
          cost: def.cost,
          reason: 'Cannot place flowers, trees, or rocks on paths or bridges',
        };
      }
    }
    if (world.cash < def.cost) {
      return { ok: false, cost: def.cost, reason: 'Insufficient funds' };
    }
    return { ok: true, cost: def.cost };
  }

  return { ok: false, cost: 0, reason: 'Not a tile tool' };
}

export function canApplyEdgeTool(
  world: WorldState,
  tool: BuildTool,
  edge: EdgeCoord
): ActionResult {
  if (!isEdgeInBounds(edge, world.size)) {
    return { ok: false, cost: 0, reason: 'Edge out of bounds' };
  }
  const def = TOOL_DEFS[tool];
  const current = getEdge(world, edge);

  if (tool === 'bulldoze') {
    if (current === 'none') {
      return { ok: false, cost: 0, reason: 'No wall or fence here' };
    }
    return { ok: true, cost: def.cost };
  }

  if (!def.edge) {
    return { ok: false, cost: 0, reason: 'Not an edge tool' };
  }
  if (current === def.edge) {
    return { ok: false, cost: 0, reason: 'Already placed here' };
  }

  const adj = getAdjacentTilesOfEdge(edge, world.size);
  if (isBarnEdge(def.edge)) {
    const touchesBarnFloor = adj.some(
      (t) => world.tiles[t.y][t.x].surface === 'barn_floor'
    );
    if (!touchesBarnFloor) {
      return {
        ok: false,
        cost: def.cost,
        reason: 'Barn walls & doors must border a Barn Foundation',
      };
    }
  } else {
    // Fence or gate cannot be placed in the middle of water
    const allWater = adj.every((t) => world.tiles[t.y][t.x].surface === 'water');
    if (allWater) {
      return { ok: false, cost: def.cost, reason: 'Cannot place fence across open water' };
    }
  }

  if (world.cash < def.cost) {
    return { ok: false, cost: def.cost, reason: 'Insufficient funds' };
  }
  return { ok: true, cost: def.cost };
}

function finalizeFacilityRefresh(
  world: WorldState,
  prevCompletedBarns: number,
  prevCompletedPastures: number
): void {
  const prevArenas = world.arenas?.length ?? 0;
  invalidateMaintenanceShedCache(world);
  invalidateWaterFlowCache(world);
  recomputeBarns(world);
  recomputePastures(world);
  recomputeArenas(world);
  recomputeTrails(world);
  recomputeCrossCountry(world);
  recomputeRaceTrackRatings(world);
  validateHorseAssignments(world);
  recomputeEstateRating(world);

  if ((world.arenas?.length ?? 0) > prevArenas) {
    const newest = world.arenas[world.arenas.length - 1];
    pushNews(
      world,
      `Recognized ${newest.name} (${newest.kind === 'jumping' ? 'Show Jumping' : 'Dressage'}, ${newest.tileCount} tiles)!`,
      'good'
    );
  }

  const nowCompletedBarns = world.barns.filter(
    (b) => b.enclosed && b.doorCount > 0 && b.stallCount > 0
  ).length;
  const nowCompletedPastures = world.pastures.filter((p) => p.gateCount > 0).length;

  if (nowCompletedBarns > prevCompletedBarns) {
    const newest = world.barns.find(
      (b) => b.enclosed && b.doorCount > 0 && b.stallCount > 0
    );
    pushNews(
      world,
      `Completed ${newest?.name ?? 'a Barn'} (${newest?.stallCount ?? 1} stalls) — ready for horses!`,
      'good'
    );
  }
  if (nowCompletedPastures > prevCompletedPastures) {
    const newest = world.pastures[world.pastures.length - 1];
    pushNews(
      world,
      `Enclosed ${newest?.name ?? 'a Pasture'} (${newest?.tileCount ?? 4} tiles, capacity ${newest?.capacity ?? 1} horses)!`,
      'good'
    );
  }
}

export function applyTileTool(
  world: WorldState,
  tool: BuildTool,
  x: number,
  y: number,
  facing: Rotation = 0,
  terrainMaxStep = 1
): ActionResult {
  const prevBarns = world.barns.filter(
    (b) => b.enclosed && b.doorCount > 0 && b.stallCount > 0
  ).length;
  const prevPastures = world.pastures.filter((p) => p.gateCount > 0).length;

  if (tool === 'terrain_raise') return sculptTile(world, x, y, 'raise', terrainMaxStep);
  if (tool === 'terrain_lower') return sculptTile(world, x, y, 'lower', terrainMaxStep);
  if (tool === 'terrain_flatten') return sculptTile(world, x, y, 'flatten', 1);

  const check = canApplyTileTool(world, tool, x, y, facing);
  if (!check.ok) return check;

  const def = TOOL_DEFS[tool];
  const tile = world.tiles[y][x];

  if (tool === 'bulldoze') {
    if (tile.object !== null) {
      if (tile.object.type === 'grandstand') {
        const origin = tile.object.partOf ?? { x, y };
        const originObj = isInBounds(origin.x, origin.y, world.size)
          ? world.tiles[origin.y][origin.x].object
          : null;
        const gFacing = originObj?.facing ?? tile.object.facing;
        const partner = getGrandstandPartnerTile(origin.x, origin.y, gFacing);
        if (isInBounds(origin.x, origin.y, world.size) && world.tiles[origin.y][origin.x].object?.type === 'grandstand') {
          world.tiles[origin.y][origin.x].object = null;
        }
        if (
          isInBounds(partner.x, partner.y, world.size) &&
          world.tiles[partner.y][partner.x].object?.type === 'grandstand' &&
          world.tiles[partner.y][partner.x].object?.partOf?.x === origin.x &&
          world.tiles[partner.y][partner.x].object?.partOf?.y === origin.y
        ) {
          world.tiles[partner.y][partner.x].object = null;
        }
      }
      tile.object = null;
    } else if (tile.surface !== 'grass') {
      tile.surface = 'grass';
    }
    world.cash = Math.max(0, world.cash - check.cost);
    finalizeFacilityRefresh(world, prevBarns, prevPastures);
    return check;
  }

  if (def.surface) {
    const autoBridge =
      def.surface !== 'wood_bridge' &&
      PATH_SURFACES.has(def.surface) &&
      tile.surface === 'water';
    tile.surface = autoBridge ? 'wood_bridge' : def.surface;
    // Automatically clear wildflowers when laying a path or bridge over them
    if (PATH_SURFACES.has(tile.surface) && tile.object?.type === 'flowers') {
      tile.object = null;
      tile.flowerWater = undefined;
    }
    // Preserve sloped & cliff elevations when painting Water so players can craft custom streams & waterfalls!
    world.cash -= check.cost;
    recordExpense(world, 'constructionAndRepairs', check.cost);
    finalizeFacilityRefresh(world, prevBarns, prevPastures);
    return check;
  }

  if (def.object) {
    tile.object = {
      type: def.object,
      facing,
      cleanliness: def.object === 'stall' ? 100 : undefined,
      troughLevel: def.object === 'water_trough' ? 100 : undefined,
      hayLevel: def.object === 'hay_feeder' ? 100 : undefined,
      tackCondition: def.object === 'tack_rack' ? 100 : undefined,
    };
    if (def.object === 'grandstand') {
      const partner = getGrandstandPartnerTile(x, y, facing);
      if (isInBounds(partner.x, partner.y, world.size)) {
        world.tiles[partner.y][partner.x].object = {
          type: 'grandstand',
          facing,
          partOf: { x, y },
        };
        world.tiles[partner.y][partner.x].grassHeight = 20;
      }
    }
    if (def.object === 'flowers') tile.flowerWater = 100;
    if (def.object !== 'none') {
      tile.grassHeight = 20;
    }
    if (def.object === 'trailhead' && tile.surface !== 'wood_bridge') {
      tile.surface = 'bridle_trail';
    }
    world.cash -= check.cost;
    recordExpense(world, 'constructionAndRepairs', check.cost);
    finalizeFacilityRefresh(world, prevBarns, prevPastures);
    return check;
  }

  return { ok: false, cost: 0, reason: 'Unsupported tile action' };
}

export function applyEdgeTool(
  world: WorldState,
  tool: BuildTool,
  edge: EdgeCoord
): ActionResult {
  const prevBarns = world.barns.filter(
    (b) => b.enclosed && b.doorCount > 0 && b.stallCount > 0
  ).length;
  const prevPastures = world.pastures.filter((p) => p.gateCount > 0).length;

  const check = canApplyEdgeTool(world, tool, edge);
  if (!check.ok) return check;

  const def = TOOL_DEFS[tool];
  if (tool === 'bulldoze') {
    setEdge(world, edge, 'none');
    world.cash = Math.max(0, world.cash - check.cost);
    finalizeFacilityRefresh(world, prevBarns, prevPastures);
    return check;
  }

  if (def.edge) {
    setEdge(world, edge, def.edge);
    world.cash -= check.cost;
    recordExpense(world, 'constructionAndRepairs', check.cost);
    finalizeFacilityRefresh(world, prevBarns, prevPastures);
    return check;
  }

  return { ok: false, cost: 0, reason: 'Unsupported edge action' };
}

/**
 * Compute a full rectangular construction plan for Quick Barn (foundation + walls + centered door),
 * Quick Pasture (perimeter fences + centered gate), or Quick Arena (footing + rails + gate + optional preset).
 */
export function planRectBuild(
  world: WorldState,
  tool: 'barn_rect' | 'pasture_rect' | 'arena_rect',
  start: TileCoord,
  end: TileCoord,
  fenceStyle: QuickPastureFence = 'fence_wood',
  cameraRotation: Rotation = 0,
  arenaOpts?: { footing?: QuickArenaFooting; preset?: QuickArenaPreset }
): RectBuildPlan {
  const minX = Math.max(0, Math.min(start.x, end.x));
  const maxX = Math.min(world.size - 1, Math.max(start.x, end.x));
  const minY = Math.max(0, Math.min(start.y, end.y));
  const maxY = Math.min(world.size - 1, Math.max(start.y, end.y));
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;

  const tiles: TileCoord[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      tiles.push({ x, y });
    }
  }

  // Pick entrance edge:
  // 1. Prefer a perimeter edge directly bordering an existing path (closest to the side's center,
  //    checking sides in camera-front-first order).
  // 2. Otherwise fall back to the centered edge on the first open camera-front side.
  const midX = Math.floor((minX + maxX) / 2);
  const midY = Math.floor((minY + maxY) / 2);
  const sideCandidates: { edge: EdgeCoord; outside: TileCoord }[] = [
    { edge: { orientation: 'h', x: midX, y: maxY + 1 }, outside: { x: midX, y: maxY + 1 } }, // South (front in rot 0)
    { edge: { orientation: 'v', x: minX, y: midY }, outside: { x: minX - 1, y: midY } },     // West (front in rot 1)
    { edge: { orientation: 'h', x: midX, y: minY }, outside: { x: midX, y: minY - 1 } },     // North (front in rot 2)
    { edge: { orientation: 'v', x: maxX + 1, y: midY }, outside: { x: maxX + 1, y: midY } }, // East (front in rot 3)
  ];
  const sideOrder = [0, 1, 2, 3].map((i) => (cameraRotation + i) % 4);
  const orderedSides = sideOrder.map((s) => sideCandidates[s]);

  const getEdgesForSide = (sideIdx: number): { edge: EdgeCoord; outside: TileCoord; distFromMid: number }[] => {
    const out: { edge: EdgeCoord; outside: TileCoord; distFromMid: number }[] = [];
    if (sideIdx === 0) {
      // South
      for (let x = minX; x <= maxX; x++) {
        out.push({
          edge: { orientation: 'h', x, y: maxY + 1 },
          outside: { x, y: maxY + 1 },
          distFromMid: Math.abs(x - midX),
        });
      }
    } else if (sideIdx === 1) {
      // West
      for (let y = minY; y <= maxY; y++) {
        out.push({
          edge: { orientation: 'v', x: minX, y },
          outside: { x: minX - 1, y },
          distFromMid: Math.abs(y - midY),
        });
      }
    } else if (sideIdx === 2) {
      // North
      for (let x = minX; x <= maxX; x++) {
        out.push({
          edge: { orientation: 'h', x, y: minY },
          outside: { x, y: minY - 1 },
          distFromMid: Math.abs(x - midX),
        });
      }
    } else {
      // East
      for (let y = minY; y <= maxY; y++) {
        out.push({
          edge: { orientation: 'v', x: maxX + 1, y },
          outside: { x: maxX + 1, y },
          distFromMid: Math.abs(y - midY),
        });
      }
    }
    out.sort((a, b) => a.distFromMid - b.distFromMid);
    return out;
  };

  const pickEntranceEdge = (forBarn: boolean): EdgeCoord => {
    // Pass 1: Attach gate/door directly to a bordering path if one exists
    for (const sideIdx of sideOrder) {
      for (const cand of getEdgesForSide(sideIdx)) {
        if (!isInBounds(cand.outside.x, cand.outside.y, world.size)) continue;
        if (isTileCliff(world.heights, cand.outside.x, cand.outside.y)) continue;
        const outTile = world.tiles[cand.outside.y][cand.outside.x];
        if (!PATH_SURFACES.has(outTile.surface)) continue;
        const curEdge = getEdge(world, cand.edge);
        if (!forBarn && isBarnEdge(curEdge)) continue;
        return cand.edge;
      }
    }

    // Pass 2: Fallback to centered edge on first open camera-front side
    for (const c of orderedSides) {
      if (!isInBounds(c.outside.x, c.outside.y, world.size)) continue;
      const outTile = world.tiles[c.outside.y][c.outside.x];
      if (outTile.surface === 'water') continue;
      const curEdge = getEdge(world, c.edge);
      if (!forBarn && isBarnEdge(curEdge)) continue;
      return c.edge;
    }
    return orderedSides[0].edge;
  };

  const entranceEdge = pickEntranceEdge(tool === 'barn_rect');
  const isEntrance = (e: EdgeCoord) =>
    e.orientation === entranceEdge.orientation &&
    e.x === entranceEdge.x &&
    e.y === entranceEdge.y;

  // Gather perimeter edges
  const perimeter: EdgeCoord[] = [];
  for (let x = minX; x <= maxX; x++) {
    perimeter.push({ orientation: 'h', x, y: minY });
    perimeter.push({ orientation: 'h', x, y: maxY + 1 });
  }
  for (let y = minY; y <= maxY; y++) {
    perimeter.push({ orientation: 'v', x: minX, y });
    perimeter.push({ orientation: 'v', x: maxX + 1, y });
  }

  const edges: { edge: EdgeCoord; type: EdgeType }[] = [];
  const objects: { coord: TileCoord; type: TileObjectType; facing: Rotation }[] = [];
  const arenaFooting: QuickArenaFooting = arenaOpts?.footing ?? 'sand';
  const arenaPreset: QuickArenaPreset = arenaOpts?.preset ?? 'empty';
  let cost = 0;
  let invalidReason: string | undefined;

  if (tool === 'barn_rect') {
    if (width < 2 || height < 2) {
      invalidReason = 'Quick Barn needs at least 2×2 tiles';
    }
    const floorCost = TOOL_DEFS.barn_floor.cost;
    const wallCost = TOOL_DEFS.barn_wall.cost;
    const doorCost = TOOL_DEFS.barn_door.cost;

    for (const c of tiles) {
      const t = world.tiles[c.y][c.x];
      if (t.surface === 'water') {
        invalidReason = invalidReason ?? 'Cannot build barn over water';
      } else if (t.surface === 'track_dirt' || t.surface === 'track_turf') {
        invalidReason = invalidReason ?? 'Cannot build barn over a Race Track';
      } else if (!isTileFlat(world.heights, c.x, c.y)) {
        invalidReason = invalidReason ?? 'Barn requires flat terrain across the whole region';
      } else if (t.surface !== 'barn_floor' && t.object !== null) {
        invalidReason = invalidReason ?? 'Clear trees, rocks or objects inside the region first';
      }
      if (t.surface !== 'barn_floor') {
        cost += floorCost;
      }
    }

    for (const e of perimeter) {
      const cur = getEdge(world, e);
      const desired: EdgeType = isEntrance(e) ? 'barn_door' : 'barn_wall';
      // Preserve existing doors/windows when expanding alongside an existing barn
      if (desired === 'barn_wall' && (cur === 'barn_door' || cur === 'barn_window')) {
        edges.push({ edge: e, type: cur });
        continue;
      }
      edges.push({ edge: e, type: desired });
      if (cur !== desired) {
        cost += desired === 'barn_door' ? doorCost : wallCost;
      }
    }
  } else if (tool === 'pasture_rect') {
    // Quick Pasture
    if (tiles.length < 4) {
      invalidReason = 'Quick Pasture needs at least 4 tiles (e.g. 2×2)';
    }
    const fenceCost = TOOL_DEFS[fenceStyle].cost;
    const gateCost = TOOL_DEFS.pasture_gate.cost;

    for (const c of tiles) {
      const t = world.tiles[c.y][c.x];
      if (t.surface !== 'grass' && t.surface !== 'dirt') {
        invalidReason =
          invalidReason ?? 'Quick Pasture requires grass or dirt tiles (no water, paths, or floors)';
      } else if (isTileCliff(world.heights, c.x, c.y)) {
        invalidReason =
          invalidReason ?? 'Quick Pasture cannot include sheer cliff faces — flatten terrain first';
      }
    }

    for (const e of perimeter) {
      const cur = getEdge(world, e);
      // Keep existing barn walls/doors intact as a natural boundary of the pasture
      if (isBarnEdge(cur)) {
        continue;
      }
      const desired: EdgeType = isEntrance(e) ? 'pasture_gate' : fenceStyle;
      if (desired === fenceStyle && cur === 'pasture_gate') {
        edges.push({ edge: e, type: cur });
        continue;
      }
      edges.push({ edge: e, type: desired });
      if (cur !== desired) {
        cost += desired === 'pasture_gate' ? gateCost : fenceCost;
      }
    }
  } else if (tool === 'arena_rect') {
    // Quick Arena (Sand or Fiber-Sand footing + perimeter Arena Rails + 1 centered Arena Gate + optional preset)
    if (width < 3 || height < 3) {
      invalidReason = 'Quick Arena needs at least 3×3 tiles';
    }
    const footingCost =
      arenaFooting === 'fiber_sand' ? TOOL_DEFS.surface_fiber_sand.cost : TOOL_DEFS.surface_sand.cost;
    const railCost = TOOL_DEFS.arena_rail.cost;
    const gateCost = TOOL_DEFS.arena_gate.cost;

    for (const c of tiles) {
      const t = world.tiles[c.y][c.x];
      if (t.surface === 'water') {
        invalidReason = invalidReason ?? 'Cannot build arena over water';
      } else if (t.surface === 'track_dirt' || t.surface === 'track_turf') {
        invalidReason = invalidReason ?? 'Cannot build arena over a Race Track';
      } else if (t.surface === 'barn_floor') {
        invalidReason = invalidReason ?? 'Cannot build arena over a Barn Floor';
      } else if (!isTileFlat(world.heights, c.x, c.y)) {
        invalidReason = invalidReason ?? 'Quick Arena requires flat terrain across the whole region';
      } else if (t.object !== null && t.object.type !== 'flowers') {
        invalidReason = invalidReason ?? 'Clear trees, rocks or objects inside the arena region first';
      }
      if (t.surface !== arenaFooting) {
        cost += footingCost;
      }
    }

    for (const e of perimeter) {
      const cur = getEdge(world, e);
      if (isBarnEdge(cur)) continue;
      const desired: EdgeType = isEntrance(e) ? 'arena_gate' : 'arena_rail';
      if (desired === 'arena_rail' && cur === 'arena_gate') {
        edges.push({ edge: e, type: cur });
        continue;
      }
      edges.push({ edge: e, type: desired });
      if (cur !== desired) {
        cost += desired === 'arena_gate' ? gateCost : railCost;
      }
    }

    // Optional interior preset (Dressage Letters or Spaced Starter Jumps)
    if (!invalidReason && arenaPreset === 'dressage') {
      const letterCost = TOOL_DEFS.obj_dressage_letters.cost;
      const letterCoords: TileCoord[] = [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: minX, y: maxY },
        { x: maxX, y: maxY },
      ];
      if (width >= 5) {
        letterCoords.push({ x: midX, y: minY }, { x: midX, y: maxY });
      }
      for (const lc of letterCoords) {
        objects.push({ coord: lc, type: 'dressage_letters', facing: 0 });
        cost += letterCost;
      }
    } else if (!invalidReason && arenaPreset === 'jumping') {
      // Place 1–3 spaced jumps strictly inside [minX+1..maxX-1] x [minY+1..maxY-1] so takeoff & landing stay clear
      const interiorW = width - 2;
      const interiorH = height - 2;
      const jumpFacing: Rotation = width >= height ? 1 : 0; // axis perpendicular to longer run
      const jumpSpecs: { coord: TileCoord; type: TileObjectType }[] = [];
      if (interiorW >= 1 && interiorH >= 1) {
        if (width >= 5 && height >= 4) {
          jumpSpecs.push(
            { coord: { x: minX + 1, y: minY + 1 }, type: 'jump_crossrail' },
            { coord: { x: maxX - 1, y: minY + 1 }, type: 'jump_vertical' },
            { coord: { x: midX, y: maxY - 1 }, type: 'jump_oxer' }
          );
        } else if (width >= 5) {
          jumpSpecs.push(
            { coord: { x: minX + 1, y: midY }, type: 'jump_crossrail' },
            { coord: { x: maxX - 1, y: midY }, type: 'jump_vertical' }
          );
        } else if (height >= 5) {
          jumpSpecs.push(
            { coord: { x: midX, y: minY + 1 }, type: 'jump_crossrail' },
            { coord: { x: midX, y: maxY - 1 }, type: 'jump_vertical' }
          );
        } else {
          jumpSpecs.push({ coord: { x: midX, y: midY }, type: 'jump_crossrail' });
        }
      }
      for (const js of jumpSpecs) {
        objects.push({ coord: js.coord, type: js.type, facing: jumpFacing });
        const def =
          js.type === 'jump_crossrail'
            ? TOOL_DEFS.obj_jump_crossrail
            : js.type === 'jump_vertical'
              ? TOOL_DEFS.obj_jump_vertical
              : TOOL_DEFS.obj_jump_oxer;
        cost += def.cost;
      }
    }
  }

  if (!invalidReason && world.cash < cost) {
    invalidReason = `Insufficient funds ($${cost.toLocaleString()} needed)`;
  }

  return {
    tool,
    ok: !invalidReason,
    cost,
    reason: invalidReason,
    minX,
    maxX,
    minY,
    maxY,
    width,
    height,
    tiles,
    edges,
    objects: objects.length > 0 ? objects : undefined,
    arenaFooting: tool === 'arena_rect' ? arenaFooting : undefined,
  };
}

/**
 * Execute a Quick Barn, Quick Pasture, or Quick Arena rectangular build in a single atomic transaction.
 */
export function applyRectBuild(
  world: WorldState,
  tool: 'barn_rect' | 'pasture_rect' | 'arena_rect',
  start: TileCoord,
  end: TileCoord,
  fenceStyle: QuickPastureFence = 'fence_wood',
  cameraRotation: Rotation = 0,
  arenaOpts?: { footing?: QuickArenaFooting; preset?: QuickArenaPreset }
): ActionResult & { plan: RectBuildPlan } {
  const prevBarns = world.barns.filter(
    (b) => b.enclosed && b.doorCount > 0 && b.stallCount > 0
  ).length;
  const prevPastures = world.pastures.filter((p) => p.gateCount > 0).length;

  const plan = planRectBuild(world, tool, start, end, fenceStyle, cameraRotation, arenaOpts);
  if (!plan.ok) {
    return { ok: false, cost: plan.cost, reason: plan.reason, plan };
  }

  if (tool === 'barn_rect') {
    for (const c of plan.tiles) {
      const t = world.tiles[c.y][c.x];
      if (t.surface !== 'barn_floor') {
        t.surface = 'barn_floor';
      }
    }
  } else if (tool === 'arena_rect') {
    const targetSurf = plan.arenaFooting ?? 'sand';
    for (const c of plan.tiles) {
      const t = world.tiles[c.y][c.x];
      t.surface = targetSurf;
      t.footingQuality = 100;
      if (t.object?.type === 'flowers') {
        t.object = null;
        t.flowerWater = undefined;
      }
    }
    if (plan.objects) {
      for (const obj of plan.objects) {
        world.tiles[obj.coord.y][obj.coord.x].object = {
          type: obj.type,
          facing: obj.facing,
        };
      }
    }
  }

  for (const { edge, type } of plan.edges) {
    if (getEdge(world, edge) !== type) {
      setEdge(world, edge, type);
    }
  }

  world.cash -= plan.cost;
  recordExpense(world, 'constructionAndRepairs', plan.cost);
  finalizeFacilityRefresh(world, prevBarns, prevPastures);

  return { ok: true, cost: plan.cost, plan };
}

export const ROTATABLE_OBJECTS: Set<TileObjectType> = new Set([
  'jump_crossrail',
  'jump_vertical',
  'jump_oxer',
  'jump_water_tray',
  'xc_start',
  'xc_log',
  'xc_brush',
  'xc_water_splash',
  'xc_bank',
  'grandstand',
  'run_in_shed',
  'maintenance_shed',
  'hay_feeder',
  'treat_stand',
  'trailhead',
  'stall',
  'hay_bin',
  'tack_rack',
  'wash_bay',
  'bench',
  'hitching_post',
  'rock_boulder',
  'rock_outcrop',
]);

export function isRotatableObject(type: TileObjectType | undefined | null): boolean {
  return Boolean(type && ROTATABLE_OBJECTS.has(type));
}

/**
 * Rotate an already-placed directional tile object by 90° clockwise (delta = 1) or counter-clockwise (delta = -1).
 */
export function rotateTileObject(
  world: WorldState,
  x: number,
  y: number,
  delta: 1 | -1 = 1
): ActionResult {
  if (!isInBounds(x, y, world.size)) {
    return { ok: false, cost: 0, reason: 'Out of bounds' };
  }
  const obj = world.tiles[y][x].object;
  if (!obj) {
    return { ok: false, cost: 0, reason: 'No object on this tile' };
  }
  if (!isRotatableObject(obj.type)) {
    return { ok: false, cost: 0, reason: 'This object cannot be rotated' };
  }
  if (obj.type === 'grandstand') {
    const origin = obj.partOf ?? { x, y };
    if (!isInBounds(origin.x, origin.y, world.size)) {
      return { ok: false, cost: 0, reason: 'Invalid grandstand anchor' };
    }
    const originObj = world.tiles[origin.y][origin.x].object;
    if (!originObj || originObj.type !== 'grandstand') {
      return { ok: false, cost: 0, reason: 'Invalid grandstand anchor' };
    }
    const oldFacing = originObj.facing ?? 0;
    const oldPartner = getGrandstandPartnerTile(origin.x, origin.y, oldFacing);
    const nextFacing = (((oldFacing + delta + 4) & 3) as Rotation);
    const nextPartner = getGrandstandPartnerTile(origin.x, origin.y, nextFacing);
    const samePartner = oldPartner.x === nextPartner.x && oldPartner.y === nextPartner.y;

    if (!samePartner) {
      if (!isInBounds(nextPartner.x, nextPartner.y, world.size)) {
        return { ok: false, cost: 0, reason: 'No room to rotate 2×1 grandstand' };
      }
      const nTile = world.tiles[nextPartner.y][nextPartner.x];
      if (
        nTile.object !== null ||
        nTile.surface === 'water' ||
        nTile.surface === 'barn_floor' ||
        nTile.surface === 'track_dirt' ||
        nTile.surface === 'track_turf' ||
        !isTileFlat(world.heights, nextPartner.x, nextPartner.y) ||
        world.heights[nextPartner.y][nextPartner.x] !== world.heights[origin.y][origin.x]
      ) {
        return { ok: false, cost: 0, reason: 'Clear adjacent flat tile to rotate 2×1 grandstand' };
      }
      const shared = getSharedEdgeBetween(origin, nextPartner);
      if (shared && getEdge(world, shared) !== 'none') {
        return { ok: false, cost: 0, reason: 'Fence/wall blocks rotating 2×1 grandstand' };
      }
      // Clear old partner if it belonged to this grandstand
      if (
        isInBounds(oldPartner.x, oldPartner.y, world.size) &&
        world.tiles[oldPartner.y][oldPartner.x].object?.partOf?.x === origin.x &&
        world.tiles[oldPartner.y][oldPartner.x].object?.partOf?.y === origin.y
      ) {
        world.tiles[oldPartner.y][oldPartner.x].object = null;
      }
      nTile.object = {
        type: 'grandstand',
        facing: nextFacing,
        partOf: { x: origin.x, y: origin.y },
      };
      nTile.grassHeight = 20;
    } else if (
      isInBounds(oldPartner.x, oldPartner.y, world.size) &&
      world.tiles[oldPartner.y][oldPartner.x].object?.type === 'grandstand'
    ) {
      world.tiles[oldPartner.y][oldPartner.x].object!.facing = nextFacing;
    }
    originObj.facing = nextFacing;
    recomputeArenas(world);
    recomputeRaceTrackRatings(world);
    return { ok: true, cost: 0 };
  }

  obj.facing = (((obj.facing ?? 0) + delta + 4) & 3) as Rotation;
  if (obj.type === 'stall') {
    recomputeBarns(world);
  } else if (obj.type === 'run_in_shed') {
    recomputePastures(world);
  } else if (obj.type === 'maintenance_shed') {
    invalidateMaintenanceShedCache(world);
  } else if (isArenaJump(obj.type)) {
    recomputeArenas(world);
  } else if (isXcJumpObstacle(obj.type)) {
    recomputeCrossCountry(world);
  }
  return { ok: true, cost: 0 };
}

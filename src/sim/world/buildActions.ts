import { MONTHS, TOOL_DEFS } from '../config';
import type {
  ActionResult,
  BuildTool,
  EdgeCoord,
  Rotation,
  TileObjectType,
  WorldState,
} from '../types';
import { validateHorseAssignments } from '../entities/horseSim';
import { recordExpense } from '../systems/economy';
import { isArenaJump, recomputeArenas } from './arenaBuilder';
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
  isTileFlat,
  relaxHeightsAround,
  setEdge,
} from './tileGrid';
import { recomputeCrossCountry, recomputeTrails } from './trailAndXcBuilder';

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
    score += Math.min(50, world.boardingContracts.length * 14);
  }

  world.estateRating = Math.max(0, Math.min(999, score));
  return world.estateRating;
}

export function canApplyTileTool(
  world: WorldState,
  tool: BuildTool,
  x: number,
  y: number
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
    if (def.surface === 'wood_bridge') {
      if (tile.surface !== 'water') {
        return { ok: false, cost: def.cost, reason: 'Trail Wood Bridge must be placed on Water' };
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
  facing: Rotation = 0
): ActionResult {
  const prevBarns = world.barns.filter(
    (b) => b.enclosed && b.doorCount > 0 && b.stallCount > 0
  ).length;
  const prevPastures = world.pastures.filter((p) => p.gateCount > 0).length;

  if (tool === 'terrain_raise') return sculptTile(world, x, y, 'raise');
  if (tool === 'terrain_lower') return sculptTile(world, x, y, 'lower');
  if (tool === 'terrain_flatten') return sculptTile(world, x, y, 'flatten');

  const check = canApplyTileTool(world, tool, x, y);
  if (!check.ok) return check;

  const def = TOOL_DEFS[tool];
  const tile = world.tiles[y][x];

  if (tool === 'bulldoze') {
    if (tile.object !== null) {
      tile.object = null;
    } else if (tile.surface !== 'grass') {
      tile.surface = 'grass';
    }
    world.cash = Math.max(0, world.cash - check.cost);
    finalizeFacilityRefresh(world, prevBarns, prevPastures);
    return check;
  }

  if (def.surface) {
    tile.surface = def.surface;
    if (def.surface === 'water') {
      // Flatten tile to its min corner height for clean water basin
      const minH = Math.min(
        world.heights[y][x],
        world.heights[y][x + 1],
        world.heights[y + 1][x + 1],
        world.heights[y + 1][x]
      );
      world.heights[y][x] = minH;
      world.heights[y][x + 1] = minH;
      world.heights[y + 1][x + 1] = minH;
      world.heights[y + 1][x] = minH;
      relaxHeightsAround(
        world.heights,
        [
          [x, y],
          [x + 1, y],
          [x + 1, y + 1],
          [x, y + 1],
        ],
        'both'
      );
    }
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
      tackCondition: def.object === 'tack_rack' ? 100 : undefined,
    };
    if (def.object === 'flowers') tile.flowerWater = 100;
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

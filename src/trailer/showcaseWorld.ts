import { startBreeding, stepBreedingAndAgingDaily } from '../sim/entities/breeding';
import { buyMarketHorse } from '../sim/entities/horseSim';
import { hireStaff } from '../sim/entities/staffSim';
import { createScenarioWorld } from '../sim/persistence/scenarios';
import { hostCompetition } from '../sim/systems/competitions';
import { acceptBoardingInquiry } from '../sim/systems/economy';
import { stepSimulation } from '../sim/systems/simulation';
import type { CompetitionRecord, Horse, WorldState } from '../sim/types';
import { applyEdgeTool, applyTileTool } from '../sim/world/buildActions';
import { addTrackPiece, createRaceTrack } from '../sim/world/raceTrackBuilder';
import { setEdgeDurability } from '../sim/world/tileGrid';

export interface ShowcaseBundle {
  world: WorldState;
  derbyRecord: CompetitionRecord | null;
  featuredHorse: Horse | null;
  foal: Horse | null;
}

function clearArea(world: WorldState, x1: number, y1: number, x2: number, y2: number): void {
  for (let y = y1; y <= y2; y++) {
    for (let x = x1; x <= x2; x++) {
      const tile = world.tiles[y]?.[x];
      if (!tile) continue;
      if (tile.object) {
        applyTileTool(world, 'bulldoze', x, y);
      }
      if (tile.surface === 'water') continue;
      // Flatten gently to height 1 for clean building footprints
      world.heights[y][x] = 1;
      world.heights[y][x + 1] = 1;
      world.heights[y + 1][x] = 1;
      world.heights[y + 1][x + 1] = 1;
    }
  }
}

/**
 * Construct a rich, bustling, 100% genuine Showcase Estate using the real Equine Tycoon builders
 * and pre-warm the simulation so horses, foals, staff, tractor, riders & guests are all active!
 */
export function createShowcaseEstate(): ShowcaseBundle {
  const world = createScenarioWorld('sandbox', 'meadow', 4219);
  world.estateName = 'Meadowbrook Grand Equestrian Estate';
  world.cash = 250000;
  world.estateOpen = true;
  world.weather = 'sunny';

  // Clear build zones cleanly
  clearArea(world, 9, 6, 32, 23);

  // Scenic cobblestone plaza & approach linking entrance path to barn, pastures & arenas
  for (let x = 10; x <= 25; x++) {
    applyTileTool(world, 'path_cobble', x, 15);
  }
  for (let y = 15; y <= 23; y++) {
    applyTileTool(world, 'path_gravel', 16, y);
  }

  // 1. GRAND TIMBER BARN (x: 10..14, y: 11..14) — enclosed 5x4 with 6 stalls, Hay Bin, Tack Rack, Wash Bay
  for (let y = 11; y <= 14; y++) {
    for (let x = 10; x <= 14; x++) {
      applyTileTool(world, 'barn_floor', x, y);
    }
  }
  for (let x = 10; x <= 14; x++) {
    applyEdgeTool(world, x === 11 || x === 13 ? 'barn_window' : 'barn_wall', {
      orientation: 'h',
      x,
      y: 11,
    });
    applyEdgeTool(world, x === 12 ? 'barn_door' : x === 11 || x === 13 ? 'barn_window' : 'barn_wall', {
      orientation: 'h',
      x,
      y: 15,
    });
  }
  for (let y = 11; y <= 14; y++) {
    applyEdgeTool(world, y === 12 ? 'barn_window' : 'barn_wall', { orientation: 'v', x: 10, y });
    applyEdgeTool(world, y === 12 ? 'barn_door' : 'barn_wall', { orientation: 'v', x: 15, y });
  }
  for (const [sx, sy] of [
    [10, 11],
    [11, 11],
    [12, 11],
    [13, 11],
    [14, 11],
    [10, 13],
  ] as const) {
    applyTileTool(world, 'obj_stall', sx, sy);
  }
  applyTileTool(world, 'obj_hay_bin', 14, 13);
  applyTileTool(world, 'obj_tack_rack', 10, 14);
  applyTileTool(world, 'obj_wash_bay', 14, 14);
  if (world.barns[0]) {
    world.barns[0].name = 'Grand Timber Barn';
  }

  // 2. MAINTENANCE SHED + SCENERY near barn
  applyTileTool(world, 'obj_maintenance_shed', 9, 13);
  applyTileTool(world, 'obj_flowers', 9, 14);
  applyTileTool(world, 'obj_flowers', 15, 14);
  applyTileTool(world, 'obj_bench', 15, 15);
  applyTileTool(world, 'obj_trash_bin', 16, 15);

  // 3. LUSH WHITE-FENCED PASTURE #1 (x: 17..22, y: 10..14) — 6x5 = 30 tiles
  for (let x = 17; x <= 22; x++) {
    applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 10 });
    applyEdgeTool(world, x === 19 ? 'pasture_gate' : 'fence_white', { orientation: 'h', x, y: 15 });
  }
  for (let y = 10; y <= 14; y++) {
    applyEdgeTool(world, y === 12 ? 'pasture_gate' : 'fence_white', { orientation: 'v', x: 17, y });
    applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 23, y });
  }
  applyTileTool(world, 'obj_auto_waterer', 17, 10);
  applyTileTool(world, 'obj_hay_feeder', 19, 10);
  applyTileTool(world, 'obj_run_in_shed', 22, 10);
  applyTileTool(world, 'obj_treat_stand', 20, 15);
  applyTileTool(world, 'obj_flowers', 18, 15);

  // 4. STONE & WOOD PADDOCK #2 (x: 10..15, y: 6..9) — 6x4 = 24 tiles
  for (let x = 10; x <= 15; x++) {
    applyEdgeTool(world, 'fence_stone', { orientation: 'h', x, y: 6 });
    applyEdgeTool(world, x === 12 ? 'pasture_gate' : 'fence_wood', { orientation: 'h', x, y: 10 });
  }
  for (let y = 6; y <= 9; y++) {
    applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 10, y });
    applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 16, y });
  }
  applyTileTool(world, 'obj_water_trough', 11, 7);
  applyTileTool(world, 'obj_hay_feeder', 14, 7);
  if (world.pastures[0]) world.pastures[0].name = 'Clover Meadow Pasture';
  if (world.pastures[1]) world.pastures[1].name = 'Stonewall Paddock';

  // 5. SHOW JUMPING ARENA (x: 17..22, y: 16..20) — Fiber-Sand + 4 Numbered Jumps + Grandstand
  for (let y = 16; y <= 20; y++) {
    for (let x = 17; x <= 22; x++) {
      applyTileTool(world, 'surface_fiber_sand', x, y);
    }
  }
  for (let x = 17; x <= 22; x++) {
    applyEdgeTool(world, x === 18 ? 'arena_gate' : 'arena_rail', { orientation: 'h', x, y: 16 });
    applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 21 });
  }
  for (let y = 16; y <= 20; y++) {
    applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 17, y });
    applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 23, y });
  }
  applyTileTool(world, 'obj_jump_crossrail', 18, 17);
  applyTileTool(world, 'obj_jump_vertical', 21, 17);
  applyTileTool(world, 'obj_jump_oxer', 21, 19);
  applyTileTool(world, 'obj_jump_water_tray', 18, 19);
  applyTileTool(world, 'obj_grandstand', 23, 18);

  // 6. DRESSAGE ARENA (x: 10..14, y: 17..20) — Sand + Dressage Letters
  for (let y = 17; y <= 20; y++) {
    for (let x = 10; x <= 14; x++) {
      applyTileTool(world, 'surface_sand', x, y);
    }
  }
  for (let x = 10; x <= 14; x++) {
    applyEdgeTool(world, x === 12 ? 'arena_gate' : 'arena_rail', { orientation: 'h', x, y: 17 });
    applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 21 });
  }
  for (let y = 17; y <= 20; y++) {
    applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 10, y });
    applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 15, y });
  }
  applyTileTool(world, 'obj_dressage_letters', 10, 17);
  applyTileTool(world, 'obj_dressage_letters', 14, 17);
  applyTileTool(world, 'obj_dressage_letters', 10, 20);
  applyTileTool(world, 'obj_dressage_letters', 14, 20);

  // 7. SCENIC BRIDLE TRAIL + WOOD BRIDGES across the SE pond
  for (const [tx, ty] of [
    [22, 22],
    [23, 22],
    [24, 22],
    [25, 22],
    [26, 22],
    [26, 23],
    [26, 28],
    [25, 28],
    [24, 28],
    [23, 28],
    [22, 28],
    [22, 27],
    [22, 26],
    [22, 25],
    [22, 24],
    [22, 23],
  ] as const) {
    if (world.tiles[ty][tx].object) applyTileTool(world, 'bulldoze', tx, ty);
  }
  applyTileTool(world, 'obj_trailhead', 22, 22);
  for (const [tx, ty] of [
    [23, 22],
    [24, 22],
    [25, 22],
    [26, 22],
    [26, 23],
  ] as const) {
    applyTileTool(world, 'surface_bridle_trail', tx, ty);
  }
  // Span the pond with Wood Bridges!
  for (let by = 24; by <= 27; by++) {
    if (world.tiles[by][26].surface === 'water') {
      applyTileTool(world, 'surface_wood_bridge', 26, by);
    } else {
      applyTileTool(world, 'surface_bridle_trail', 26, by);
    }
  }
  for (const [tx, ty] of [
    [26, 28],
    [25, 28],
    [24, 28],
    [23, 28],
    [22, 28],
    [22, 27],
    [22, 26],
    [22, 25],
    [22, 24],
    [22, 23],
  ] as const) {
    applyTileTool(world, 'surface_bridle_trail', tx, ty);
  }

  // 8. CROSS-COUNTRY COURSE over the western meadow/hillside
  for (const [cx, cy] of [
    [7, 13],
    [6, 10],
    [4, 9],
    [4, 13],
    [6, 16],
  ] as const) {
    if (world.tiles[cy][cx].object) applyTileTool(world, 'bulldoze', cx, cy);
  }
  applyTileTool(world, 'obj_xc_start', 7, 13);
  applyTileTool(world, 'obj_xc_log', 6, 10);
  applyTileTool(world, 'obj_xc_brush', 4, 9);
  applyTileTool(world, 'obj_xc_water_splash', 4, 13);
  applyTileTool(world, 'obj_xc_bank', 6, 16);

  // 9. CLOSED EMERALD TURF RACE TRACK (x: 25..31, y: 10..17) + 2 GRANDSTANDS
  const start = createRaceTrack(world, 26, 11, 1, 'turf');
  if (start.result.ok && start.track) {
    const tid = start.track.id;
    const pieces = [
      'straight',
      'straight',
      'curve_sharp_right',
      'straight',
      'straight',
      'straight',
      'curve_sharp_right',
      'straight',
      'straight',
      'straight',
      'curve_sharp_right',
      'straight',
      'straight',
      'straight',
      'curve_sharp_right',
    ] as const;
    for (const p of pieces) {
      addTrackPiece(world, tid, p);
    }
    const tr = world.raceTracks.find((t) => t.id === tid);
    if (tr) {
      tr.name = 'Emerald Downs Derby Track';
      tr.testRideActive = true;
    }
  }
  applyTileTool(world, 'obj_grandstand', 26, 9);
  applyTileTool(world, 'obj_grandstand', 28, 9);
  applyTileTool(world, 'obj_flowers', 25, 10);
  applyTileTool(world, 'obj_flowers', 29, 10);

  // Activate live test rides on ALL arenas, trails & XC courses so the estate is alive!
  for (const a of world.arenas) a.testRideActive = true;
  for (const t of world.trails) t.testRideActive = true;
  for (const c of world.xcCourses) c.testRideActive = true;

  // 10. BUY 5 HORSES (diverse coats/breeds) + BREED A FOAL + ACCEPT 1 BOARDER
  for (let i = 0; i < 5 && world.market.length > 0; i++) {
    buyMarketHorse(world, world.market[0].id);
  }
  // Spread horses across both pastures cleanly
  world.horses.forEach((h, idx) => {
    if (world.pastures.length >= 2) {
      h.assignedPastureId = idx < 3 ? world.pastures[0].id : world.pastures[1].id;
    }
    h.stats.speed = Math.max(h.stats.speed, 76);
    h.stats.stamina = Math.max(h.stats.stamina, 74);
  });

  // Breed a genuine newborn foal into Clover Meadow Pasture!
  const dam = world.horses[0] ?? null;
  let foal: Horse | null = null;
  if (dam && world.studDirectory.length > 0) {
    dam.sex = 'mare';
    dam.ageYears = 5;
    dam.feedPlanOverride = { forage: 'alfalfa', grain: 'light', supplements: ['omega_shine'] };
    const stud = world.studDirectory[0];
    if (startBreeding(world, dam.id, { kind: 'stud', studId: stud.id }).ok) {
      for (let d = 0; d < 10; d++) {
        stepBreedingAndAgingDaily(world);
      }
      foal = world.horses.find((h) => h.ageYears === 0) ?? null;
      if (foal && world.pastures[0]) {
        foal.assignedPastureId = world.pastures[0].id;
      }
    }
  }

  // Accept 1 paying boarder if stall available
  if (world.boardingInquiries.length > 0) {
    acceptBoardingInquiry(world, world.boardingInquiries[0].id);
  }

  // 11. HIRE FULL 5-ROLE STAFF CREW (Stablehand, Vet, Farrier, Groundskeeper w/ tractor, Trainer)
  hireStaff(world, 'stablehand', 3);
  hireStaff(world, 'vet', 3);
  hireStaff(world, 'farrier', 3);
  hireStaff(world, 'groundskeeper', 3);
  hireStaff(world, 'trainer', 3);

  // Make a few grass tiles overgrown & 2 wood fence edges worn so the Groundskeeper tractor & Maintenance Heatmap look lively!
  for (let y = 7; y <= 9; y++) {
    for (let x = 7; x <= 9; x++) {
      if (world.tiles[y]?.[x]?.surface === 'grass') {
        world.tiles[y][x].grassHeight = 82;
      }
    }
  }
  setEdgeDurability(world, { orientation: 'h', x: 11, y: 10 }, 28);
  setEdgeDurability(world, { orientation: 'h', x: 13, y: 10 }, 0);

  // Host a Derby Race Day so we have an authentic podium record (with 4 distinct rival stables!)
  let derbyRecord: CompetitionRecord | null = null;
  const raceTrack = world.raceTracks[0];
  if (raceTrack && dam) {
    dam.stats.speed = 92;
    dam.stats.stamina = 88;
    const comp = hostCompetition(world, 'racing', raceTrack.id, 'regional', [dam.id]);
    if (comp.ok && comp.record) {
      derbyRecord = comp.record;
    }
  }

  // Pre-warm simulation for 90 ticks so guests arrive, horses graze/trot, tractor rolls & riders gallop!
  world.clock.speed = 1;
  world.clock.tickInDay = 65; // Bright sunlit turnout hours
  for (let t = 0; t < 90; t++) {
    stepSimulation(world);
  }
  // Keep weather sunny for the opening scenes (trailerDirector toggles rain dynamically in Scene 5!)
  world.weather = 'sunny';

  return {
    world,
    derbyRecord,
    featuredHorse: dam,
    foal,
  };
}

/**
 * Create a clean open countryside estate ready for live tile-by-tile construction gameplay
 * (Barn, Pasture, and Cross-Country Course build clip in the trailer).
 */
export function createBlankBuildWorld(): WorldState {
  const world = createScenarioWorld('sandbox', 'meadow', 4219);
  world.estateName = 'Meadowbrook Construction Site';
  world.cash = 50000;
  world.weather = 'sunny';
  world.estateOpen = false;
  world.clock.tickInDay = 72;

  // Clear flat sunlit meadow for barn + pasture (x: 11..20, y: 10..15)
  clearArea(world, 11, 10, 20, 15);

  // Clear tree obstacles along the western hillside XC course footprint while preserving gentle hills!
  for (const [cx, cy] of [
    [9, 13],
    [8, 10],
    [6, 9],
    [5, 12],
    [7, 15],
  ] as const) {
    if (world.tiles[cy]?.[cx]?.object) {
      applyTileTool(world, 'bulldoze', cx, cy);
    }
  }

  return world;
}

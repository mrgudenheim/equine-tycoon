import { startBreeding, stepBreedingAndAgingDaily } from '../sim/entities/breeding';
import { buyMarketHorse } from '../sim/entities/horseSim';
import { hireStaff } from '../sim/entities/staffSim';
import { createScenarioWorld } from '../sim/persistence/scenarios';
import { hostCompetition } from '../sim/systems/competitions';
import { acceptBoardingInquiry } from '../sim/systems/economy';
import { stepSimulation } from '../sim/systems/simulation';
import type { CompetitionRecord, Horse, WorldState } from '../sim/types';
import { applyEdgeTool, applyTileTool, pushNews } from '../sim/world/buildActions';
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

  // Clear default starter gravel path so the showcase estate has a 100% connected custom path network
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      if (world.tiles[y][x].surface === 'path_gravel') {
        world.tiles[y][x].surface = 'grass';
      }
    }
  }

  // Clear build zones cleanly
  clearArea(world, 8, 6, 32, 23);

  // Scenic cobblestone plaza & 100% connected paths linking entrance, barn doors, pasture gates, arena gates, XC start & trailhead
  for (let x = 9; x <= 24; x++) {
    applyTileTool(world, 'path_cobble', x, 15);
  }
  // Courtyard link between Barn east door (15,12), Clover Meadow west gate (17,12) & Stonewall Paddock south gate (12,10)
  for (let y = 10; y <= 14; y++) {
    applyTileTool(world, 'path_cobble', 16, y);
  }
  applyTileTool(world, 'path_cobble', 15, 12);
  for (let x = 12; x <= 16; x++) {
    applyTileTool(world, 'path_cobble', x, 10);
  }
  // Dressage Arena north gate link (12,17 -> 12,15)
  applyTileTool(world, 'path_cobble', 12, 16);
  // Continuous gravel entrance avenue from south map edge up to central promenade
  for (let y = 16; y < world.size; y++) {
    if (world.tiles[y][16].surface !== 'water') {
      if (world.tiles[y][16].object) applyTileTool(world, 'bulldoze', 16, y);
      applyTileTool(world, 'path_gravel', 16, y);
    }
  }
  // Gravel spur from entrance road straight to Pine Ridge Bridle Trailhead (22,22)
  for (let x = 17; x <= 21; x++) {
    applyTileTool(world, 'path_gravel', x, 22);
  }
  // Gravel spur from west end of plaza to Cross-Country Start Box (7,13)
  applyTileTool(world, 'path_gravel', 8, 15);
  applyTileTool(world, 'path_gravel', 8, 14);
  applyTileTool(world, 'path_gravel', 8, 13);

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
  for (const [sx, sy, facing] of [
    [10, 11, 0],
    [11, 11, 0],
    [12, 11, 0],
    [13, 11, 0],
    [14, 11, 0],
    [10, 13, 3], // Facing East into the open center aisle!
  ] as const) {
    applyTileTool(world, 'obj_stall', sx, sy, facing);
  }
  applyTileTool(world, 'obj_hay_bin', 14, 13);
  applyTileTool(world, 'obj_tack_rack', 10, 14);
  applyTileTool(world, 'obj_wash_bay', 14, 14);
  if (world.barns[0]) {
    world.barns[0].name = 'Grand Timber Barn';
  }

  // 2. MAINTENANCE SHED + SCENERY near barn (directly on cobblestone plaza!)
  applyTileTool(world, 'obj_maintenance_shed', 9, 14);
  applyTileTool(world, 'obj_flowers', 9, 13);
  applyTileTool(world, 'obj_flowers', 15, 14);
  applyTileTool(world, 'obj_bench', 15, 15);
  applyTileTool(world, 'obj_trash_bin', 14, 15);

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
  applyTileTool(world, 'obj_hay_feeder', 18, 13);
  applyTileTool(world, 'obj_run_in_shed', 22, 10);
  applyTileTool(world, 'obj_run_in_shed', 22, 13);
  applyTileTool(world, 'obj_treat_stand', 20, 15);
  applyTileTool(world, 'obj_flowers', 23, 16);

  // 4. STONE & WOOD PADDOCK #2 (x: 10..15, y: 6..9) — 6x4 fenced paddock following the stream bank
  for (let x = 10; x <= 15; x++) {
    applyEdgeTool(world, 'fence_stone', { orientation: 'h', x, y: 6 });
    applyEdgeTool(world, x === 12 ? 'pasture_gate' : 'fence_wood', { orientation: 'h', x, y: 10 });
  }
  for (let y = 6; y <= 9; y++) {
    applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 10, y });
    applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 16, y });
  }
  // Close any shoreline edges where the stream enters the NE corner of Stonewall Paddock
  for (let y = 6; y <= 9; y++) {
    for (let x = 10; x <= 15; x++) {
      if (world.tiles[y][x].surface === 'water') continue;
      if (y > 6 && world.tiles[y - 1][x].surface === 'water') {
        applyEdgeTool(world, 'fence_stone', { orientation: 'h', x, y });
      }
      if (y < 9 && world.tiles[y + 1][x].surface === 'water') {
        applyEdgeTool(world, 'fence_stone', { orientation: 'h', x, y: y + 1 });
      }
      if (x > 10 && world.tiles[y][x - 1].surface === 'water') {
        applyEdgeTool(world, 'fence_stone', { orientation: 'v', x, y });
      }
      if (x < 15 && world.tiles[y][x + 1].surface === 'water') {
        applyEdgeTool(world, 'fence_stone', { orientation: 'v', x: x + 1, y });
      }
    }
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
  applyTileTool(world, 'obj_jump_crossrail', 18, 17, 1);
  applyTileTool(world, 'obj_jump_vertical', 21, 17, 0);
  applyTileTool(world, 'obj_jump_oxer', 21, 19, 1);
  applyTileTool(world, 'obj_jump_water_tray', 18, 19, 0);
  applyTileTool(world, 'obj_grandstand', 23, 18, 1);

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

  // 7. SCENIC BRIDLE TRAIL + 3D ARCHED WOOD BRIDGE straight across the SE pond
  let pondMinX = 25;
  let pondMaxX = 27;
  let pondMaxY = 27;
  let foundSePond = false;
  for (let py = 23; py < world.size - 2; py++) {
    for (let px = 21; px < world.size - 2; px++) {
      if (world.tiles[py][px].surface === 'water') {
        if (!foundSePond) {
          pondMinX = px;
          pondMaxX = px;
          pondMaxY = py;
          foundSePond = true;
        } else {
          pondMinX = Math.min(pondMinX, px);
          pondMaxX = Math.max(pondMaxX, px);
          pondMaxY = Math.max(pondMaxY, py);
        }
      }
    }
  }
  const bridgeX = Math.max(25, Math.min(world.size - 3, Math.round((pondMinX + pondMaxX) / 2)));
  const loopBottomY = Math.max(28, Math.min(world.size - 2, pondMaxY + 1));

  const trailCoords: [number, number][] = [];
  for (let tx = 22; tx <= bridgeX; tx++) trailCoords.push([tx, 22]);
  for (let ty = 23; ty <= loopBottomY; ty++) trailCoords.push([bridgeX, ty]);
  for (let tx = bridgeX - 1; tx >= 22; tx--) trailCoords.push([tx, loopBottomY]);
  for (let ty = loopBottomY - 1; ty >= 23; ty--) trailCoords.push([22, ty]);

  for (const [tx, ty] of trailCoords) {
    if (world.tiles[ty]?.[tx]?.object) applyTileTool(world, 'bulldoze', tx, ty);
  }
  applyTileTool(world, 'obj_trailhead', 22, 22);
  for (let i = 1; i < trailCoords.length; i++) {
    const [tx, ty] = trailCoords[i];
    if (world.tiles[ty][tx].surface === 'water') {
      applyTileTool(world, 'surface_wood_bridge', tx, ty);
    } else {
      applyTileTool(world, 'surface_bridle_trail', tx, ty);
    }
  }

  // 8. CROSS-COUNTRY COURSE over the western meadow/hillside
  // Clear a clean 3x3 galloping corridor around every XC obstacle so no trees, shrubs, or rocks
  // ever block jump takeoff/landing tiles or visually overlap the fences!
  const xcLayout = [
    { tool: 'obj_xc_start', x: 7, y: 13, facing: 0 },
    { tool: 'obj_xc_log', x: 6, y: 10, facing: 0 },        // Jump N-S heading up from Start Box
    { tool: 'obj_xc_brush', x: 4, y: 9, facing: 1 },       // Jump E-W curving across the upper ridge
    { tool: 'obj_xc_water_splash', x: 4, y: 13, facing: 0 }, // Splash N-S down the western meadow
    { tool: 'obj_xc_bank', x: 6, y: 16, facing: 1 },       // Jump E-W looping back toward Start Box
  ] as const;

  for (const obs of xcLayout) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = obs.x + dx;
        const ty = obs.y + dy;
        const tile = world.tiles[ty]?.[tx];
        if (!tile) continue;
        // Preserve the barn/plaza edge on the east side of the Start Box
        if (tx >= 8) continue;
        if (tile.object) {
          applyTileTool(world, 'bulldoze', tx, ty);
        }
      }
    }
  }
  for (const obs of xcLayout) {
    applyTileTool(world, obs.tool, obs.x, obs.y, obs.facing);
  }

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

  // 10. BUY 6 HORSES (diverse coats/breeds) + BREED A FOAL + ACCEPT 1 BOARDER
  for (let i = 0; i < 6 && world.market.length > 0; i++) {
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
      if (world.tiles[y]?.[x]?.surface === 'grass' && world.tiles[y][x].object === null) {
        world.tiles[y][x].grassHeight = 82;
      }
    }
  }
  setEdgeDurability(world, { orientation: 'h', x: 11, y: 10 }, 52);
  setEdgeDurability(world, { orientation: 'h', x: 13, y: 10 }, 42);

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
  pushNews(
    world,
    'Sunny skies at Meadowbrook Grand Equestrian Estate — arenas, trails & derby track bustling!',
    'good'
  );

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

  // Clear tree/shrub obstacles in a 3x3 corridor around each western hillside XC obstacle while preserving gentle hills!
  for (const [cx, cy] of [
    [9, 13],
    [8, 10],
    [6, 9],
    [5, 12],
    [7, 15],
  ] as const) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (world.tiles[ty]?.[tx]?.object) {
          applyTileTool(world, 'bulldoze', tx, ty);
        }
      }
    }
  }

  return world;
}

/**
 * Deterministic terrain & steep-water test map (`?showcase=waterfall`) with pre-sculpted
 * multi-direction waterfalls, plunge pools, flowing creek bends, wood bridge, and steep/gentle hills
 * so visual verification never has to sculpt terrain from scratch.
 */
export function createWaterfallTestWorld(): WorldState {
  const world = createScenarioWorld('sandbox', 'meadow', 5150);
  world.estateName = 'Cascade Ridge Terrain Test';
  world.cash = 250000;
  world.weather = 'sunny';
  world.estateOpen = false;
  world.clock.tickInDay = 70;

  // Flatten central test arena to height 1 and clear trees/rocks/starter water
  for (let y = 5; y <= 24; y++) {
    for (let x = 5; x <= 25; x++) {
      const tile = world.tiles[y]?.[x];
      if (!tile) continue;
      if (tile.object) applyTileTool(world, 'bulldoze', x, y);
      tile.surface = 'grass';
      tile.grassHeight = 22;
      world.heights[y][x] = 1;
      world.heights[y][x + 1] = 1;
      world.heights[y + 1][x] = 1;
      world.heights[y + 1][x + 1] = 1;
    }
  }

  // 1. Primary 3-tier South-facing cliff plateau (vertices x: 12..16, y: 8..11 -> height 4)
  for (let vy = 8; vy <= 11; vy++) {
    for (let vx = 12; vx <= 16; vx++) {
      world.heights[vy][vx] = 4;
    }
  }
  // Upper pool (14, 9..10) -> 3-tier sheer waterfall drop (14, 11) -> L-shaped plunge pool & creek bend
  const primaryWater: [number, number][] = [
    [14, 9],
    [14, 10], // upper plateau pool
    [14, 11], // 3-tier sheer waterfall (span 3: height 4 -> 1)
    [14, 12],
    [15, 12],
    [14, 13],
    [15, 13], // plunge pool creating an inside corner next to dry cliff tile (13, 11)
    [15, 14],
    [15, 15],
    [16, 15],
    [17, 15],
    [18, 15], // flowing 1-tile creek with 90-degree bend
  ];
  for (const [x, y] of primaryWater) {
    world.tiles[y][x].surface = 'water';
  }
  // Grounded wood bridge across the flat creek
  applyTileTool(world, 'surface_wood_bridge', 16, 15);
  applyTileTool(world, 'path_gravel', 16, 14);
  applyTileTool(world, 'path_gravel', 16, 16);

  // 2. Secondary 2-tier East-facing terraced waterfall (vertices x: 18..20, y: 8..11 -> height 3)
  for (let vy = 8; vy <= 11; vy++) {
    for (let vx = 18; vx <= 20; vx++) {
      world.heights[vy][vx] = 3;
    }
  }
  const eastWater: [number, number][] = [
    [18, 9],
    [19, 9], // upper spring
    [20, 9], // 2-tier East-facing waterfall (span 2: height 3 -> 1)
    [21, 9],
    [22, 9],
    [21, 10],
    [22, 10], // calm 2x2 lower pond
  ];
  for (const [x, y] of eastWater) {
    world.tiles[y][x].surface = 'water';
  }

  // 3. Gentle 2-tier grassy hill (x: 9..11, y: 15..17) beside a steep 4-tier rocky mound (x: 9..11, y: 19..21)
  for (let vy = 16; vy <= 17; vy++) {
    for (let vx = 10; vx <= 11; vx++) {
      world.heights[vy][vx] = 2;
    }
  }
  for (let vy = 20; vy <= 21; vy++) {
    for (let vx = 10; vx <= 11; vx++) {
      world.heights[vy][vx] = 5;
    }
  }

  // 4. Scenic pines, shrubs, boulders & XC jumps nearby for scale/context
  applyTileTool(world, 'obj_tree_pine', 11, 10);
  applyTileTool(world, 'obj_tree_oak', 17, 12);
  applyTileTool(world, 'obj_shrub_flowering', 12, 13);
  applyTileTool(world, 'obj_rock_boulder', 17, 10);
  applyTileTool(world, 'obj_xc_brush', 12, 16, 0);
  applyTileTool(world, 'obj_xc_log', 14, 17, 1);

  return world;
}

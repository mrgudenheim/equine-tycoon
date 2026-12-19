import { describe, expect, it } from 'vitest';
import { startBreeding, stepBreedingAndAgingDaily } from '../entities/breeding';
import {
  buyMarketHorse,
  sellHorse,
  setHorseDesiredShoe,
  vetExamineListing,
} from '../entities/horseSim';
import {
  clearStaffZone,
  hireStaff,
  paintStaffZoneTile,
  setGroundskeeperDuty,
} from '../entities/staffSim';
import { createScenarioWorld, evaluateScenarioProgress } from '../persistence/scenarios';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { hostCompetition } from '../systems/competitions';
import {
  acceptBoardingInquiry,
  borrowLoan,
  cancelBoardingContract,
  repayLoan,
} from '../systems/economy';
import {
  quickRepairPastureFences,
  stepMaintenance,
} from '../systems/maintenance';
import { buyBulkFeed, giveTreatToHorse } from '../systems/nutrition';
import { stepSimulation } from '../systems/simulation';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';
import { addTrackPiece, createRaceTrack } from '../world/raceTrackBuilder';
import { setEdgeDurability } from '../world/tileGrid';

describe('Full Feature Audit (Phases 1–5 + Nutrition + Groundskeeping)', () => {
  it('verifies terrain, barns, pastures, courses, horses, staff, nutrition, maintenance, boarding, breeding, events & save/load round-trip', () => {
    const world = createScenarioWorld('sandbox', 'meadow', 4219);
    expect(world.cash).toBe(100000);

    // 1. Terrain elevation & slope relaxation
    if (world.tiles[2][2].object) applyTileTool(world, 'bulldoze', 2, 2);
    const raiseRes = applyTileTool(world, 'terrain_raise', 2, 2);
    expect(raiseRes.ok).toBe(true);
    expect(world.heights[2][2]).toBeGreaterThanOrEqual(1);

    // 2. Build a complete enclosed 3x3 Timber Barn with Door, Window, 3 Stalls, Hay Bin & Wash Bay
    for (let y = 10; y <= 12; y++) {
      for (let x = 10; x <= 12; x++) {
        expect(applyTileTool(world, 'barn_floor', x, y).ok).toBe(true);
      }
    }
    for (let x = 10; x <= 12; x++) {
      applyEdgeTool(world, x === 11 ? 'barn_window' : 'barn_wall', { orientation: 'h', x, y: 10 });
      applyEdgeTool(world, x === 11 ? 'barn_door' : 'barn_wall', { orientation: 'h', x, y: 13 });
    }
    for (let y = 10; y <= 12; y++) {
      applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 10, y });
      applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 13, y });
    }
    applyTileTool(world, 'obj_stall', 10, 10);
    applyTileTool(world, 'obj_stall', 11, 10);
    applyTileTool(world, 'obj_stall', 12, 10);
    applyTileTool(world, 'obj_hay_bin', 10, 12);
    applyTileTool(world, 'obj_wash_bay', 12, 12);
    expect(world.barns.length).toBe(1);
    expect(world.barns[0].enclosed).toBe(true);
    expect(world.barns[0].stallCount).toBe(3);

    // 3. Build an enclosed 4x4 Pasture with Gate, Heated Auto-Waterer, Hay Feeder & Carrot Treat Stand
    for (let x = 14; x <= 17; x++) {
      applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 10 });
      applyEdgeTool(world, x === 15 ? 'pasture_gate' : 'fence_wood', { orientation: 'h', x, y: 14 });
    }
    for (let y = 10; y <= 13; y++) {
      applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 14, y });
      applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 18, y });
    }
    applyTileTool(world, 'obj_auto_waterer', 14, 10);
    applyTileTool(world, 'obj_hay_feeder', 15, 10);
    applyTileTool(world, 'obj_treat_stand', 15, 14);
    applyTileTool(world, 'obj_maintenance_shed', 10, 14);
    expect(world.pastures.length).toBe(1);
    expect(world.pastures[0].capacity).toBeGreaterThanOrEqual(4);

    // 4. Horse Market: Vet Exam, Buy 2 horses, Nutrition & Treats, Omega Shine sale value parity
    const listing1 = world.market[0];
    expect(vetExamineListing(world, listing1.id).ok).toBe(true);
    expect(listing1.horse.healthTraitRevealed).toBe(true);
    expect(buyMarketHorse(world, listing1.id).ok).toBe(true);
    const horse = world.horses[0];

    expect(buyBulkFeed(world, 'alfalfa', 25).ok).toBe(true);
    expect(giveTreatToHorse(world, horse.id, 'carrot').ok).toBe(true);
    expect(horse.bond).toBeGreaterThan(15);

    const listing2 = world.market[0];
    expect(buyMarketHorse(world, listing2.id).ok).toBe(true);
    const bought = world.horses[1];
    bought.feedPlanOverride = {
      forage: 'alfalfa',
      grain: 'light',
      supplements: ['omega_shine', 'biotin'],
    };
    setHorseDesiredShoe(world, bought.id, 'aluminum_racing');
    stepSimulation(world);
    const displayedVal = bought.marketValue;
    const cashBeforeSell = world.cash;
    expect(sellHorse(world, bought.id).ok).toBe(true);
    expect(world.cash - cashBeforeSell).toBe(displayedVal);

    // 5. All 5 Staff roles + Work Zones + Groundskeeper duties
    const roles = ['stablehand', 'vet', 'farrier', 'groundskeeper', 'trainer'] as const;
    for (const role of roles) {
      expect(hireStaff(world, role, 2).ok).toBe(true);
    }
    const gk = world.staff.find((s) => s.role === 'groundskeeper')!;
    setGroundskeeperDuty(world, gk.id, 'mowGrass', false);
    expect(gk.duties?.mowGrass).toBe(false);
    paintStaffZoneTile(world, gk.id, 10, 10, 'add');
    expect(gk.workZone.length).toBe(1);
    clearStaffZone(world, gk.id);
    expect(gk.workZone.length).toBe(0);

    // 6. Groundskeeping: Grass growth + Fence wear + Quick Repair
    const pasture = world.pastures[0];
    const pTile = pasture.tiles.find(
      (pt) =>
        world.tiles[pt.y][pt.x].object === null &&
        world.tiles[pt.y][pt.x].surface === 'grass' &&
        !world.horses.some((h) => Math.floor(h.x) === pt.x && Math.floor(h.y) === pt.y)
    )!;
    world.tiles[pTile.y][pTile.x].grassHeight = 10;
    stepMaintenance(world, 40);
    expect(world.tiles[pTile.y][pTile.x].grassHeight).toBeGreaterThan(10);

    setEdgeDurability(world, { orientation: 'h', x: 14, y: 10 }, 0);
    expect(quickRepairPastureFences(world, pasture.id).ok).toBe(true);

    // 7. Build Show Jumping Arena (inside clear central meadow x:19..22, y:10..13), Trail, XC Course, and Closed Race Track
    for (let y = 10; y <= 13; y++) {
      for (let x = 19; x <= 22; x++) {
        expect(applyTileTool(world, 'surface_fiber_sand', x, y).ok).toBe(true);
      }
    }
    for (let x = 19; x <= 22; x++) {
      applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 10 });
      applyEdgeTool(world, x === 20 ? 'arena_gate' : 'arena_rail', { orientation: 'h', x, y: 14 });
    }
    for (let y = 10; y <= 13; y++) {
      applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 19, y });
      applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 23, y });
    }
    expect(applyTileTool(world, 'obj_jump_crossrail', 20, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_jump_oxer', 21, 12).ok).toBe(true);
    expect(world.arenas.some((a) => a.kind === 'jumping' && a.jumpSequence.length >= 2)).toBe(true);

    // Bridle Trail (clear any natural trees/water first along x:3..9, y:18)
    for (let x = 3; x <= 9; x++) {
      if (world.tiles[18][x].object) applyTileTool(world, 'bulldoze', x, 18);
      if (world.tiles[18][x].surface === 'water') world.tiles[18][x].surface = 'grass';
    }
    expect(applyTileTool(world, 'obj_trailhead', 3, 18).ok).toBe(true);
    for (let x = 4; x <= 9; x++) expect(applyTileTool(world, 'surface_bridle_trail', x, 18).ok).toBe(true);
    expect(world.trails.length).toBeGreaterThanOrEqual(1);

    // XC Course (bulldoze any trees first at target tiles)
    for (const [cx, cy] of [[10, 20], [13, 20], [16, 20]] as const) {
      if (world.tiles[cy][cx].object) applyTileTool(world, 'bulldoze', cx, cy);
    }
    expect(applyTileTool(world, 'obj_xc_start', 10, 20).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_log', 13, 20).ok).toBe(true);
    expect(applyTileTool(world, 'obj_xc_brush', 16, 20).ok).toBe(true);
    expect(world.xcCourses.some((c) => c.obstacles.length >= 2)).toBe(true);

    // Closed Race Track
    const startRes = createRaceTrack(world, 18, 16, 1, 'turf');
    expect(startRes.result.ok).toBe(true);
    const tid = startRes.track!.id;
    const seq = [
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
      'straight',
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
    ] as const;
    for (const p of seq) {
      expect(addTrackPiece(world, tid, p).ok).toBe(true);
    }
    const track = world.raceTracks.find((t) => t.id === tid)!;
    expect(track.isClosedCircuit).toBe(true);

    // 8. Competitions: verify 4 distinct AI rival stables & event revenue
    const compRes = hostCompetition(world, 'racing', track.id, 'local', [horse.id]);
    expect(compRes.ok).toBe(true);
    const rivalEntries = compRes.record!.entries.filter((e) => !e.horseId);
    const uniqueRivalNames = new Set(rivalEntries.map((e) => e.horseName));
    expect(rivalEntries.length).toBe(4);
    expect(uniqueRivalNames.size).toBe(4);

    // 9. Boarding Contract + Block Selling Boarded Horse + Bank Loans
    const inquiry = world.boardingInquiries[0];
    expect(acceptBoardingInquiry(world, inquiry.id).ok).toBe(true);
    const boardedHorse = world.horses.find((h) => h.isBoarded)!;
    expect(boardedHorse).toBeTruthy();
    expect(sellHorse(world, boardedHorse.id).ok).toBe(false);
    cancelBoardingContract(world, world.boardingContracts[0].id, false);
    expect(world.horses.some((h) => h.id === boardedHorse.id)).toBe(false);

    expect(borrowLoan(world).ok).toBe(true);
    expect(world.loanBalance).toBe(5000);
    expect(repayLoan(world).ok).toBe(true);
    expect(world.loanBalance).toBe(0);

    // 10. Breeding & Alfalfa Foaling
    horse.sex = 'mare';
    horse.ageYears = 5;
    horse.feedPlanOverride = { forage: 'alfalfa', grain: 'none', supplements: [] };
    const stud = world.studDirectory[0];
    expect(startBreeding(world, horse.id, { kind: 'stud', studId: stud.id }).ok).toBe(true);
    for (let d = 0; d < 10; d++) {
      stepBreedingAndAgingDaily(world);
    }
    const foal = world.horses.find((h) => h.ageYears === 0);
    expect(foal).toBeTruthy();
    expect(foal?.damName).toBe(horse.name);
    expect(foal?.sireName).toBe(stud.name);

    // 11. Save / Load Serialization Round-Trip
    const json = serializeWorld(world);
    const restored = deserializeWorld(json);
    expect(restored.barns.length).toBe(world.barns.length);
    expect(restored.pastures.length).toBe(world.pastures.length);
    expect(restored.horses.length).toBe(world.horses.length);
    expect(restored.staff.length).toBe(world.staff.length);
    expect(restored.arenas.length).toBe(world.arenas.length);
    expect(restored.trails.length).toBe(world.trails.length);
    expect(restored.xcCourses.length).toBe(world.xcCourses.length);
    expect(restored.raceTracks.length).toBe(world.raceTracks.length);
    expect(restored.competitionHistory.length).toBe(1);
    expect(restored.foalsBredCount).toBe(1);
    expect(restored.scenarioId).toBe('sandbox');
  });

  it('initializes all 4 playable scenarios cleanly with market, studs, boarding inquiries & valid goals', () => {
    const ids = ['riding_school', 'eventing_estate', 'derby_downs', 'sandbox'] as const;
    for (const id of ids) {
      const w = createScenarioWorld(id);
      expect(w.scenarioId).toBe(id);
      expect(w.market.length).toBe(7);
      expect(w.studDirectory.length).toBeGreaterThanOrEqual(4);
      expect(w.boardingInquiries.length).toBeGreaterThanOrEqual(3);
      const evalRes = evaluateScenarioProgress(w);
      expect(Array.isArray(evalRes.goals)).toBe(true);
    }
  });
});

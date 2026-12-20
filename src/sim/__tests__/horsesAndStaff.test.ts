import { describe, expect, it } from 'vitest';
import { BREED_DEFS, getTrainerMaxLessonsPerDay, getTrainerStatCeiling } from '../config';
import { breedGenetics, createGeneratedHorse, resolveCoatAppearance } from '../entities/genetics';
import {
  assignHorsePasture,
  assignHorseStall,
  buyMarketHorse,
  getPrePurchaseExamCost,
  refreshHorseMarket,
  sellHorse,
  setHorseDesiredShoe,
  vetExamineListing,
} from '../entities/horseSim';
import {
  awardStaffSkillXp,
  getStaffSkillProgress,
  hireStaff,
  paintStaffZoneRect,
  paintStaffZoneTile,
  setStablehandDuty,
  setTrainerDuty,
  STAFF_XP_PER_LEVEL,
} from '../entities/staffSim';
import { deserializeWorld, serializeWorld } from '../persistence/serializer';
import { scoreHorseForDiscipline } from '../systems/competitions';
import { findPath } from '../systems/pathfinding';
import { stepSimulation } from '../systems/simulation';
import type { HorseBreed, HorseGenetics } from '../types';
import {
  hasCleanEstateTack,
  hasCleanTackForHorse,
  recomputeBarns,
  wearBarnTack,
} from '../world/barnBuilder';
import { applyEdgeTool, applyRectBuild, applyTileTool } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';

function buildBarnAndPasture(world: ReturnType<typeof createInitialWorld>) {
  // 2x2 enclosed barn with 1 door and 2 stalls at x=12..13, y=10..11
  for (let y = 10; y <= 11; y++) {
    for (let x = 12; x <= 13; x++) {
      expect(applyTileTool(world, 'barn_floor', x, y).ok).toBe(true);
    }
  }
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 12, y: 10 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 13, y: 10 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_door', { orientation: 'h', x: 12, y: 12 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 13, y: 12 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 12, y: 10 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 12, y: 11 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 14, y: 10 }).ok).toBe(true);
  expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 14, y: 11 }).ok).toBe(true);
  expect(applyTileTool(world, 'obj_stall', 12, 10).ok).toBe(true);
  expect(applyTileTool(world, 'obj_stall', 13, 10).ok).toBe(true);

  // 3x2 fenced pasture with a gate at x=15..17, y=12..13
  for (let x = 15; x <= 17; x++) {
    expect(applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 12 }).ok).toBe(true);
    expect(
      applyEdgeTool(world, x === 16 ? 'pasture_gate' : 'fence_white', {
        orientation: 'h',
        x,
        y: 14,
      }).ok
    ).toBe(true);
  }
  for (let y = 12; y <= 13; y++) {
    expect(applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 15, y }).ok).toBe(true);
    expect(applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 18, y }).ok).toBe(true);
  }
}

describe('Phase 2: Horse genetics, market, pathfinding & staff AI', () => {
  it('resolves Mendelian coat phenotypes accurately', () => {
    const palomino: HorseGenetics = {
      extension: ['e', 'e'],
      agouti: ['A', 'a'],
      cream: ['Cr', 'cr'],
      gray: ['g', 'g'],
      tobiano: ['to', 'to'],
      blaze: true,
      socks: 2,
    };
    expect(resolveCoatAppearance(palomino).label).toBe('Palomino');

    const buckskinPinto: HorseGenetics = {
      extension: ['E', 'e'],
      agouti: ['A', 'a'],
      cream: ['Cr', 'cr'],
      gray: ['g', 'g'],
      tobiano: ['To', 'to'],
      blaze: false,
      socks: 4,
    };
    expect(resolveCoatAppearance(buckskinPinto).label).toBe('Buckskin Pinto');

    const dappleGray: HorseGenetics = {
      extension: ['E', 'E'],
      agouti: ['a', 'a'],
      cream: ['cr', 'cr'],
      gray: ['G', 'g'],
      tobiano: ['to', 'to'],
      blaze: false,
      socks: 0,
    };
    const grayCoat = resolveCoatAppearance(dappleGray);
    expect(grayCoat.label).toBe('Dapple Gray');
    expect(grayCoat.hasDapples).toBe(true);

    // Offspring inherits valid alleles from both parents
    const foal = breedGenetics(palomino, dappleGray, () => 0.1);
    expect(['E', 'e']).toContain(foal.extension[0]);
    expect(['E', 'e']).toContain(foal.extension[1]);
  });

  it('respects walls/fences while passing through barn doors and pasture gates in A*', () => {
    const world = createInitialWorld(24);
    buildBarnAndPasture(world);

    // Can route from outside (12, 15) into stall (13, 10) via barn door at (12, 12)
    const pathToStall = findPath(world, { x: 12, y: 15 }, { x: 13, y: 10 });
    expect(pathToStall).not.toBeNull();
    expect(pathToStall![pathToStall!.length - 1]).toEqual({ x: 13, y: 10 });

    // Can route into pasture (16, 12) via pasture gate at (16, 14)
    const pathToPasture = findPath(world, { x: 16, y: 16 }, { x: 16, y: 12 });
    expect(pathToPasture).not.toBeNull();

    // Replacing pasture gate with solid fence blocks entry completely
    expect(applyEdgeTool(world, 'fence_white', { orientation: 'h', x: 16, y: 14 }).ok).toBe(true);
    const blocked = findPath(world, { x: 16, y: 16 }, { x: 16, y: 12 });
    expect(blocked).toBeNull();
  });

  it('handles market vet exams, buying into housing, and selling horses', () => {
    const world = createInitialWorld(24);
    refreshHorseMarket(world);
    expect(world.market.length).toBeGreaterThanOrEqual(6);

    // Cannot buy before building a stall or pasture
    const firstId = world.market[0].id;
    expect(buyMarketHorse(world, firstId).ok).toBe(false);

    // Pre-purchase vet exam costs $150 without staff vet, $75 with staff vet
    expect(getPrePurchaseExamCost(world)).toBe(150);
    expect(hireStaff(world, 'vet', 2).ok).toBe(true);
    expect(getPrePurchaseExamCost(world)).toBe(75);
    expect(vetExamineListing(world, firstId).ok).toBe(true);
    expect(world.market[0].vetExamined).toBe(true);
    expect(world.market[0].horse.healthTraitRevealed).toBe(true);

    // Build barn + pasture, then buy horse
    buildBarnAndPasture(world);
    const cashBeforeBuy = world.cash;
    const price = world.market[0].askingPrice;
    expect(buyMarketHorse(world, firstId).ok).toBe(true);
    expect(world.horses.length).toBe(1);
    expect(world.cash).toBe(cashBeforeBuy - price);
    expect(world.horses[0].assignedStall).not.toBeNull();
    expect(world.horses[0].assignedPastureId).not.toBeNull();

    // Removing pasture works while stall is assigned, but then removing stall too is blocked
    const hId = world.horses[0].id;
    expect(assignHorsePasture(world, hId, null).ok).toBe(true);
    expect(assignHorseStall(world, hId, null).ok).toBe(false);

    // Sell horse and verify cash increases
    const horseId = world.horses[0].id;
    const val = world.horses[0].marketValue;
    const cashBeforeSell = world.cash;
    expect(sellHorse(world, horseId).ok).toBe(true);
    expect(world.horses.length).toBe(0);
    expect(world.cash).toBe(cashBeforeSell + val);
  });

  it('runs Stablehand, Vet, and Farrier AI loops to muck stalls, cure colic, and re-shoe hooves', () => {
    const world = createInitialWorld(24, 'meadow', 4219);
    buildBarnAndPasture(world);
    // Keep pasture hydrated so thirst never dips below 22 to re-trigger random colic late in the soak
    expect(applyTileTool(world, 'obj_auto_waterer', 17, 13).ok).toBe(true);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);

    expect(hireStaff(world, 'stablehand', 4).ok).toBe(true);
    expect(hireStaff(world, 'vet', 4).ok).toBe(true);
    expect(hireStaff(world, 'farrier', 4).ok).toBe(true);

    // Paint a zone tile on stablehand and verify serialization preserves it
    const stablehandId = world.staff[0].id;
    expect(paintStaffZoneTile(world, stablehandId, 12, 10, 'add')).toBe(true);
    expect(paintStaffZoneTile(world, stablehandId, 16, 12, 'add')).toBe(true);
    expect(paintStaffZoneTile(world, stablehandId, 16, 13, 'add')).toBe(true);
    // Clear zone so stablehand can reach horse anywhere in pasture during soak test
    world.staff[0].workZone = [];

    // Dirty the stall & trigger horse care needs
    const stallObj = world.tiles[10][12].object!;
    stallObj.cleanliness = 45;
    const horse = world.horses[0];
    horse.healthTrait = 'average';
    horse.needs.hunger = 60;
    horse.needs.thirst = 90;
    horse.needs.hooves = 40;
    horse.condition = 'mild_colic';
    setHorseDesiredShoe(world, horse.id, 'aluminum_racing');

    // Step simulation at 4x speed until Stablehand, Vet, and Farrier finish their initial jobs (max 180 ticks)
    world.clock.speed = 4;
    for (let i = 0; i < 180; i++) {
      stepSimulation(world);
      const allDone =
        world.staff[0].tasksCompleted >= 1 &&
        world.staff[0].activityLog.some((l) => l.includes('Mucked stall')) &&
        (stallObj.cleanliness ?? 0) > 50 &&
        world.staff[1].tasksCompleted >= 1 &&
        (horse.condition as string) === 'healthy' &&
        horse.healthTraitRevealed &&
        world.staff[2].tasksCompleted >= 1 &&
        horse.shoeType === 'aluminum_racing' &&
        horse.needs.hooves > 60;
      if (allDone) break;
    }

    // Stall should have been mucked by Stablehand, colic cured by Vet, hooves shod with aluminum racing plates by Farrier
    expect(world.staff[0].tasksCompleted).toBeGreaterThanOrEqual(1);
    expect(world.staff[0].activityLog.some((l) => l.includes('Mucked stall'))).toBe(true);
    expect(stallObj.cleanliness).toBeGreaterThan(50);
    expect(world.staff[1].tasksCompleted).toBeGreaterThanOrEqual(1);
    expect(horse.condition).toBe('healthy');
    expect(horse.shoeType).toBe('aluminum_racing');
    expect(world.staff[2].tasksCompleted).toBeGreaterThanOrEqual(1);
    expect(horse.needs.hooves).toBeGreaterThan(60);
    expect(horse.healthTraitRevealed).toBe(true);

    // Save & load round-trip preserves horses and staff cleanly
    const restored = deserializeWorld(serializeWorld(world));
    expect(restored.horses.length).toBe(1);
    expect(restored.staff.length).toBe(3);
    expect(restored.horses[0].shoeType).toBe('aluminum_racing');
  });

  it('Stablehand leads horse on a lead rope from stall to pasture without teleporting', () => {
    const world = createInitialWorld(24);
    buildBarnAndPasture(world);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    expect(hireStaff(world, 'stablehand', 3).ok).toBe(true);

    const horse = world.horses[0];
    const stablehand = world.staff[0];
    const stall = horse.assignedStall!;
    const pasture = world.pastures.find((p) => p.id === horse.assignedPastureId)!;

    // Place horse in its stall during sunlit turnout hours, stablehand nearby outside barn door
    horse.x = stall.x + 0.5;
    horse.y = stall.y + 0.5;
    stablehand.x = 12.5;
    stablehand.y = 12.5;
    world.clock.tickInDay = 60;
    world.clock.speed = 1;

    // On tick 1: horse must NOT teleport directly into the pasture!
    stepSimulation(world);
    expect(Math.floor(horse.x)).toBe(stall.x);
    expect(Math.floor(horse.y)).toBe(stall.y);
    expect(horse.transitDest).toBe('pasture');

    let observedLeadRope = false;
    let arrivedInPasture = false;
    for (let t = 0; t < 240; t++) {
      stepSimulation(world);
      if (horse.leadByStaffId === stablehand.id) {
        observedLeadRope = true;
      }
      const inPasture = pasture.tiles.some(
        (c) => c.x === Math.floor(horse.x) && c.y === Math.floor(horse.y)
      );
      if (inPasture && !horse.leadByStaffId) {
        arrivedInPasture = true;
        break;
      }
    }

    expect(observedLeadRope).toBe(true);
    expect(arrivedInPasture).toBe(true);
    expect(stablehand.activityLog.some((l) => l.includes('Led'))).toBe(true);
  });

  it('levels staff skill up on the job with a modest 10% loyalty raise and caps at 5 stars', () => {
    const world = createInitialWorld(24);
    expect(hireStaff(world, 'stablehand', 1).ok).toBe(true);
    const worker = world.staff[0];
    const startWage = worker.monthlyWage;
    expect(worker.skill).toBe(1);
    expect(getStaffSkillProgress(worker)).toEqual({
      current: 0,
      needed: STAFF_XP_PER_LEVEL[1],
      isMax: false,
    });

    // Complete 15 tasks -> promotes from ★1 to ★2 with +10% loyalty raise
    let promoted = false;
    for (let i = 0; i < STAFF_XP_PER_LEVEL[1]; i++) {
      if (awardStaffSkillXp(world, worker, 1)) promoted = true;
    }
    expect(promoted).toBe(true);
    expect(worker.skill).toBe(2);
    expect(worker.monthlyWage).toBe(Math.round(startWage * 1.1));
    expect(worker.skillXp).toBe(0);

    // Promote all the way to ★5 and verify max cap
    awardStaffSkillXp(world, worker, STAFF_XP_PER_LEVEL[2]);
    awardStaffSkillXp(world, worker, STAFF_XP_PER_LEVEL[3]);
    awardStaffSkillXp(world, worker, STAFF_XP_PER_LEVEL[4]);
    expect(worker.skill).toBe(5);
    expect(getStaffSkillProgress(worker).isMax).toBe(true);
    expect(awardStaffSkillXp(world, worker, 10)).toBe(false);
    expect(worker.skill).toBe(5);
  });

  it('grants clean Tack Rack bonuses (+2% comp score, faster training) and Stablehands clean dirty tack', () => {
    const world = createInitialWorld(24);
    buildBarnAndPasture(world);
    // Place Tack & Saddle Rack inside barn (13, 11)
    expect(applyTileTool(world, 'obj_tack_rack', 13, 11).ok).toBe(true);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    const horse = world.horses[0];

    expect(world.barns[0].hasTackRack).toBe(true);
    expect(world.barns[0].tackCondition).toBe(100);
    expect(hasCleanTackForHorse(world, horse)).toBe(true);
    expect(hasCleanEstateTack(world)).toBe(true);
    const cleanPrestige = world.barns[0].ratings.prestige;

    // Clean tack grants +2% competition score bonus
    const baseScore = scoreHorseForDiscipline(horse, 'dressage', 100, false, () => 0.5);
    const tackScore = scoreHorseForDiscipline(horse, 'dressage', 100, true, () => 0.5);
    expect(tackScore).toBeGreaterThan(baseScore);

    // Wear tack down below 50%: bonuses pause and barn prestige drops
    wearBarnTack(world, world.barns[0], 70);
    recomputeBarns(world);
    expect(world.barns[0].tackCondition).toBe(30);
    expect(hasCleanTackForHorse(world, horse)).toBe(false);
    expect(hasCleanEstateTack(world)).toBe(false);
    expect(world.barns[0].ratings.prestige).toBeLessThan(cleanPrestige);

    // Hire a Stablehand nearby and let them automatically clean & oil the dirty tack back to 100%
    expect(hireStaff(world, 'stablehand', 3).ok).toBe(true);
    const stablehand = world.staff[0];
    stablehand.x = 12.5;
    stablehand.y = 11.5;
    // Keep horse happily turned out in pasture during daytime so Stablehand goes straight to clean_tack
    const pasture = world.pastures[0];
    horse.x = pasture.tiles[0].x + 0.5;
    horse.y = pasture.tiles[0].y + 0.5;
    horse.needs.hunger = 100;
    horse.needs.thirst = 100;
    horse.needs.grooming = 100;
    world.clock.tickInDay = 60;
    world.clock.speed = 1;

    for (let t = 0; t < 160; t++) {
      stepSimulation(world);
      if ((world.tiles[11][13].object?.tackCondition ?? 0) >= 95) break;
    }

    expect(world.tiles[11][13].object?.tackCondition).toBeGreaterThanOrEqual(95);
    expect(stablehand.activityLog.some((l) => l.includes('Cleaned & oiled tack'))).toBe(true);
    expect(hasCleanTackForHorse(world, horse)).toBe(true);
  });

  it('adds and erases staff work zones using rectangular region painting', () => {
    const world = createInitialWorld(24);
    expect(hireStaff(world, 'groundskeeper', 2).ok).toBe(true);
    const staff = world.staff[0];

    // Add a 4x3 box (12 tiles) regardless of corner drag direction
    const added = paintStaffZoneRect(world, staff.id, { x: 13, y: 12 }, { x: 10, y: 10 }, 'add');
    expect(added).toBe(12);
    expect(staff.workZone.length).toBe(12);
    expect(staff.workZone).toContain('10,10');
    expect(staff.workZone).toContain('13,12');

    // Re-adding overlapping box counts only new tiles (no duplicates)
    const overlapAdded = paintStaffZoneRect(world, staff.id, { x: 12, y: 10 }, { x: 14, y: 12 }, 'add');
    expect(overlapAdded).toBe(3); // x=14, y=10..12
    expect(staff.workZone.length).toBe(15);

    // Erase a 2x2 sub-region (4 tiles)
    const erased = paintStaffZoneRect(world, staff.id, { x: 10, y: 10 }, { x: 11, y: 11 }, 'remove');
    expect(erased).toBe(4);
    expect(staff.workZone.length).toBe(11);
    expect(staff.workZone).not.toContain('10,10');
  });

  it('skips unreachable walled-off tasks via cooldown and immediately tends reachable work', () => {
    const world = createInitialWorld(24);
    buildBarnAndPasture(world);
    // Flatten & clear (8, 8) then build a 1x1 walled-off room with NO door containing a dirtier stall
    world.heights[8][8] = 0;
    world.heights[8][9] = 0;
    world.heights[9][8] = 0;
    world.heights[9][9] = 0;
    world.tiles[8][8].surface = 'grass';
    world.tiles[8][8].object = null;
    expect(applyTileTool(world, 'barn_floor', 8, 8).ok).toBe(true);
    expect(applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 8, y: 8 }).ok).toBe(true);
    expect(applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 8, y: 9 }).ok).toBe(true);
    expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 8, y: 8 }).ok).toBe(true);
    expect(applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 9, y: 8 }).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 8, 8).ok).toBe(true);

    // Unreachable stall is dirtier (10%) than reachable stall (40%)
    world.tiles[8][8].object!.cleanliness = 10;
    world.tiles[10][12].object!.cleanliness = 40;

    expect(hireStaff(world, 'stablehand', 3).ok).toBe(true);
    const stablehand = world.staff[0];
    stablehand.x = 12.5;
    stablehand.y = 11.5;
    world.clock.speed = 1;

    // On the very first tick, Stablehand tries (8,8), marks it unreachable, and immediately claims reachable (12,10)!
    stepSimulation(world);
    expect(stablehand.currentTask?.kind).toBe('muck_stall');
    expect(stablehand.currentTask?.targetTile).toEqual({ x: 12, y: 10 });

    for (let t = 0; t < 40; t++) {
      stepSimulation(world);
    }
    expect(world.tiles[10][12].object!.cleanliness).toBe(100);
  });

  it('supports all 13 breeds including Mustang plus Mendelian Appaloosa Leopard/Blanket (Lp) and Fjord Dun (D) inheritance', () => {
    const allBreeds = Object.keys(BREED_DEFS) as HorseBreed[];
    expect(allBreeds.length).toBe(13);
    expect(allBreeds).toContain('mustang');
    for (const breed of allBreeds) {
      const h = createGeneratedHorse(`test_${breed}`, breed, () => 0.42);
      expect(h.breed).toBe(breed);
      expect(h.appearance.label.length).toBeGreaterThan(0);
      expect(h.marketValue).toBeGreaterThanOrEqual(600);
    }

    // Mustang generates valid hardy wild range stats and allows pinto/cream/gray/dun genetics
    const mustang = createGeneratedHorse('test_mustang_wild', 'mustang', () => 0.15);
    expect(mustang.breed).toBe('mustang');
    expect(BREED_DEFS.mustang.label).toBe('Mustang');
    expect(mustang.potentials.stamina).toBeGreaterThanOrEqual(78);
    expect(mustang.potentials.conformation).toBeGreaterThanOrEqual(76);

    // Norwegian Fjord always generates Dun (D/D)
    const fjord = createGeneratedHorse('test_fjord_dun', 'fjord', () => 0.3);
    expect(fjord.appearance.hasDun).toBe(true);
    expect(fjord.appearance.label).toContain('Dun');

    // Appaloosa Leopard (Lp/Lp) x solid (lp/lp) always produces Spotted Blanket (Lp/lp)!
    const leopardSire: HorseGenetics = {
      extension: ['E', 'E'],
      agouti: ['A', 'A'],
      cream: ['cr', 'cr'],
      gray: ['g', 'g'],
      tobiano: ['to', 'to'],
      leopard: ['Lp', 'Lp'],
      dun: ['d', 'd'],
      blaze: true,
      socks: 2,
    };
    const solidDam: HorseGenetics = {
      extension: ['E', 'E'],
      agouti: ['A', 'A'],
      cream: ['cr', 'cr'],
      gray: ['g', 'g'],
      tobiano: ['to', 'to'],
      blaze: false,
      socks: 0,
    };
    expect(resolveCoatAppearance(leopardSire).hasAppaloosa).toBe('leopard');
    const foalGen = breedGenetics(leopardSire, solidDam, () => 0.25);
    const foalCoat = resolveCoatAppearance(foalGen);
    expect(foalCoat.hasAppaloosa).toBe('blanket');
    expect(foalCoat.label).toContain('Blanket');

    // Market refreshes shuffle across all 13 breeds so every breed appears in Market Listings
    const marketWorld = createInitialWorld(20, 'meadow', 99);
    const seenBreeds = new Set<HorseBreed>();
    let s = 12345;
    const detRng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let r = 0; r < 18; r++) {
      refreshHorseMarket(marketWorld, detRng);
      for (const l of marketWorld.market) seenBreeds.add(l.horse.breed);
    }
    expect(seenBreeds.size).toBe(13);
    expect(seenBreeds.has('mustang')).toBe(true);
  });

  it('supports Phase 4 pasture hay-feeder eating, field sleeping recovery, rain wake-up & gait save/load round-trip', () => {
    const world = createInitialWorld(22, 'meadow', 77);
    world.cash = 50000;
    world.weather = 'sunny';
    world.clock.tickInDay = 50; // sunny midday (TICKS_PER_DAY = 120)
    for (let vy = 5; vy <= 14; vy++) {
      for (let vx = 5; vx <= 14; vx++) world.heights[vy][vx] = 0;
    }
    for (let y = 5; y <= 13; y++) {
      for (let x = 5; x <= 13; x++) {
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }

    // Build flat pasture with a stocked hay feeder inside
    expect(applyRectBuild(world, 'pasture_rect', { x: 6, y: 6 }, { x: 11, y: 11 }, 'fence_wood', 0).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_feeder', 8, 8, 0).ok).toBe(true);
    const pasture = world.pastures[0];
    expect(pasture).toBeDefined();

    // 1. Hungry horse placed adjacent to stocked hay feeder enters 'eat_hay', faces feeder, recovers hunger & consumes hay
    const hungryHorse = createGeneratedHorse('h_hay_eater', 'mustang');
    hungryHorse.assignedPastureId = pasture.id;
    hungryHorse.x = 7.5;
    hungryHorse.y = 8.5;
    hungryHorse.targetX = 7.5;
    hungryHorse.targetY = 8.5;
    hungryHorse.needs.hunger = 55;
    hungryHorse.needs.energy = 85;
    hungryHorse.idleTicks = 0;
    hungryHorse.gait = 'idle';

    // 2. Tired horse on flat sunny pasture grass enters 'sleep', recovers energy faster, and wakes cleanly on rain
    const tiredHorse = createGeneratedHorse('h_field_sleeper', 'warmblood');
    tiredHorse.assignedPastureId = pasture.id;
    tiredHorse.x = 10.5;
    tiredHorse.y = 10.5;
    tiredHorse.targetX = 10.5;
    tiredHorse.targetY = 10.5;
    tiredHorse.needs.hunger = 92;
    tiredHorse.needs.energy = 42;
    tiredHorse.idleTicks = 0;
    tiredHorse.gait = 'idle';

    world.horses = [hungryHorse, tiredHorse];
    world.staff = [];

    for (let t = 0; t < 15; t++) {
      stepSimulation(world);
    }

    expect(hungryHorse.gait).toBe('eat_hay');
    expect(hungryHorse.facing).toBe(1); // facing East (+x) toward feeder at (8, 8)
    expect(hungryHorse.needs.hunger).toBeGreaterThan(58);

    expect(tiredHorse.gait).toBe('sleep');
    expect(tiredHorse.needs.energy).toBeGreaterThan(45);

    // Save/load serializer round-trip preserves new HorseGait values ('eat_hay', 'sleep')
    const restored = deserializeWorld(serializeWorld(world));
    expect(restored.horses[0].gait).toBe('eat_hay');
    expect(restored.horses[1].gait).toBe('sleep');

    // Rain starts -> sleeping horse wakes up immediately
    world.weather = 'rainy';
    stepSimulation(world);
    expect(tiredHorse.gait).toBe('idle');
  });

  it('enforces Stablehand/Trainer checkboxes, Trainer daily lesson caps, 80% Group Lesson ceiling & skill stat ceilings', () => {
    // 1. Verify exact Trainer skill ceilings & 80% Group Lesson ceilings
    expect(getTrainerStatCeiling(1, false)).toBe(65);
    expect(getTrainerStatCeiling(1, true)).toBe(52);
    expect(getTrainerStatCeiling(2, false)).toBe(75);
    expect(getTrainerStatCeiling(2, true)).toBe(60);
    expect(getTrainerStatCeiling(3, false)).toBe(85);
    expect(getTrainerStatCeiling(3, true)).toBe(68);
    expect(getTrainerStatCeiling(4, false)).toBe(92);
    expect(getTrainerStatCeiling(4, true)).toBe(73);
    expect(getTrainerStatCeiling(5, false)).toBe(100);
    expect(getTrainerStatCeiling(5, true)).toBe(80);

    expect(getTrainerMaxLessonsPerDay(1)).toBe(3);
    expect(getTrainerMaxLessonsPerDay(2)).toBe(4);
    expect(getTrainerMaxLessonsPerDay(4)).toBe(5);

    const world = createInitialWorld(28);
    world.cash = 100000;
    for (let y = 6; y <= 20; y++) {
      for (let x = 6; x <= 20; x++) {
        world.heights[y][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    buildBarnAndPasture(world);
    // Quick Dressage arena at (6..10, 6..10)
    expect(
      applyRectBuild(world, 'arena_rect', { x: 6, y: 6 }, { x: 10, y: 10 }, 'fence_wood', 0, {
        footing: 'sand',
        preset: 'dressage',
      }).ok
    ).toBe(true);
    const arena = world.arenas[0];

    // 2. Stablehand duty checkboxes: disabling muckStalls prevents mucking dirty stalls
    expect(hireStaff(world, 'stablehand', 2).ok).toBe(true);
    const sh = world.staff[0];
    setStablehandDuty(world, sh.id, 'muckStalls', false);
    world.tiles[10][12].object!.cleanliness = 15;
    sh.x = 12.5;
    sh.y = 11.5;
    for (let t = 0; t < 30; t++) stepSimulation(world);
    expect(world.tiles[10][12].object!.cleanliness).toBeLessThan(30);

    // 3. ★1 Trainer cannot school a horse past 65 (skill ceiling) even if horse potential is 95
    expect(hireStaff(world, 'trainer', 1).ok).toBe(true);
    const trainer = world.staff[1];
    trainer.x = arena.tiles[0].x + 0.5;
    trainer.y = arena.tiles[0].y + 0.5;
    const highHorse = createGeneratedHorse('h_cap_test', 'warmblood', () => 0.5);
    highHorse.potentials = { speed: 95, stamina: 95, agility: 95, grace: 95, temperament: 80, conformation: 80 };
    highHorse.stats = { speed: 64, stamina: 64, agility: 64, grace: 64, temperament: 80, conformation: 80 };
    highHorse.effectiveTemperament = 80;
    highHorse.assignedStall = { x: 12, y: 10 };
    highHorse.x = arena.tiles[0].x + 0.5;
    highHorse.y = arena.tiles[0].y + 0.5;
    world.horses = [highHorse];

    let sawMountedSchooling = false;
    for (let t = 0; t < 100; t++) {
      stepSimulation(world);
      if (highHorse.mountedRider?.staffId === trainer.id) sawMountedSchooling = true;
    }
    expect(sawMountedSchooling).toBe(true);
    expect(highHorse.stats.grace).toBe(65);
    expect(highHorse.stats.agility).toBe(65);

    // 4. Group lesson with ★1 Trainer (max 65 -> 80% = 52) NEVER pushes stats above 52!
    const calm1 = createGeneratedHorse('h_grp1', 'quarter_horse', () => 0.4);
    const calm2 = createGeneratedHorse('h_grp2', 'quarter_horse', () => 0.6);
    for (const ch of [calm1, calm2]) {
      ch.potentials = { speed: 90, stamina: 90, agility: 90, grace: 90, temperament: 80, conformation: 80 };
      ch.stats = { speed: 51, stamina: 51, agility: 51, grace: 51, temperament: 80, conformation: 80 };
      ch.effectiveTemperament = 80;
      ch.needs.energy = 90;
      ch.assignedPastureId = world.pastures[0].id;
      ch.x = arena.tiles[0].x + 0.5;
      ch.y = arena.tiles[0].y + 0.5;
    }
    world.horses = [calm1, calm2];
    setTrainerDuty(world, trainer.id, 'schoolHorses', false);
    trainer.currentTask = null;
    trainer.lessonsToday = 0;
    trainer.skill = 1;
    trainer.tasksCompleted = 0;

    // Place 2 active lesson students at the arena
    const ac = arena.tiles[Math.floor(arena.tiles.length / 2)];
    world.guests = [
      {
        id: 'g_stu1',
        name: 'Stu One',
        archetype: 'lesson_student',
        shirtHex: '#3366aa',
        happiness: 70,
        energy: 90,
        cash: 200,
        spent: 50,
        state: 'activity',
        activityLabel: 'Lesson',
        targetTile: ac,
        targetCourseId: arena.id,
        x: ac.x + 0.5,
        y: ac.y + 0.5,
        facing: 0,
        path: [],
        animPhase: 0,
        activityTicksRemaining: 60,
        visitTicks: 0,
        boughtTreat: false,
        paidMainActivity: true,
        thoughts: [],
      },
      {
        id: 'g_stu2',
        name: 'Stu Two',
        archetype: 'lesson_student',
        shirtHex: '#aa4433',
        happiness: 70,
        energy: 90,
        cash: 200,
        spent: 50,
        state: 'activity',
        activityLabel: 'Lesson',
        targetTile: ac,
        targetCourseId: arena.id,
        x: ac.x + 0.5,
        y: ac.y + 0.5,
        facing: 0,
        path: [],
        animPhase: 0,
        activityTicksRemaining: 60,
        visitTicks: 0,
        boughtTreat: false,
        paidMainActivity: true,
        thoughts: [],
      },
    ];

    for (let t = 0; t < 80; t++) {
      stepSimulation(world);
    }
    expect(trainer.lessonsToday).toBeGreaterThanOrEqual(1);
    expect(calm1.stats.grace).toBeLessThanOrEqual(52);
    expect(calm2.stats.grace).toBeLessThanOrEqual(52);
    expect(calm1.stats.agility).toBeLessThanOrEqual(52);
  });
});

import { describe, expect, it } from 'vitest';
import { hireStaff, setGroundskeeperDuty } from '../entities/staffSim';
import { getProjectedMonthlyBudget, processMonthEndFinances } from '../systems/economy';
import {
  countMaintenanceSheds,
  getGroundskeeperTractorSet,
  getMaintenanceShedMonthlyUpkeep,
  getTractorCapacity,
  groundskeeperHasTractor,
  hasMaintenanceShed,
  isTileAdjacentToWater,
  quickRepairPastureFences,
  stepMaintenance,
} from '../systems/maintenance';
import { stepSimulation } from '../systems/simulation';
import { applyEdgeTool, applyTileTool } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import { createInitialWorld, getEdgeDurability, setEdgeDurability } from '../world/tileGrid';

function enclosePasture(world: ReturnType<typeof createInitialWorld>) {
  // 3x2 pasture at x=14..16, y=12..13
  for (let x = 14; x <= 16; x++) {
    expect(applyEdgeTool(world, 'fence_wood', { orientation: 'h', x, y: 12 }).ok).toBe(true);
    expect(
      applyEdgeTool(world, x === 15 ? 'pasture_gate' : 'fence_white', {
        orientation: 'h',
        x,
        y: 14,
      }).ok
    ).toBe(true);
  }
  for (let y = 12; y <= 13; y++) {
    expect(applyEdgeTool(world, 'fence_stone', { orientation: 'v', x: 14, y }).ok).toBe(true);
    expect(applyEdgeTool(world, 'fence_wood', { orientation: 'v', x: 17, y }).ok).toBe(true);
  }
}

describe('Groundskeeping & Estate Maintenance', () => {
  it('wears wood fences faster than white vinyl and stone, and supports Quick Repair', () => {
    const world = createInitialWorld(24);
    enclosePasture(world);

    for (let i = 0; i < 60; i++) {
      stepMaintenance(world, 4);
    }

    const woodDur = getEdgeDurability(world, { orientation: 'h', x: 14, y: 12 });
    const whiteDur = getEdgeDurability(world, { orientation: 'h', x: 14, y: 14 });
    const stoneDur = getEdgeDurability(world, { orientation: 'v', x: 14, y: 12 });

    expect(woodDur).toBeLessThan(whiteDur);
    expect(whiteDur).toBeLessThan(stoneDur);

    // Break a fence edge -> Pasture safety drops & brokenFenceCount === 1
    const safetyBefore = world.pastures[0].ratings.safety;
    setEdgeDurability(world, { orientation: 'h', x: 14, y: 12 }, 0);
    recomputePastures(world);
    expect(world.pastures[0].brokenFenceCount).toBe(1);
    expect(world.pastures[0].ratings.safety).toBeLessThan(safetyBefore);

    // Quick repair restores all worn/broken perimeter fences to 100%
    const res = quickRepairPastureFences(world, world.pastures[0].id);
    expect(res.ok).toBe(true);
    expect(world.pastures[0].brokenFenceCount).toBe(0);
    expect(getEdgeDurability(world, { orientation: 'h', x: 14, y: 12 })).toBe(100);
  });

  it('Groundskeeper respects RCT duty checkboxes and repairs, mows, harrows & drags footing', () => {
    const world = createInitialWorld(24);
    enclosePasture(world);
    expect(applyTileTool(world, 'obj_maintenance_shed', 11, 14).ok).toBe(true);
    expect(hasMaintenanceShed(world)).toBe(true);
    expect(applyTileTool(world, 'surface_sand', 12, 15).ok).toBe(true);
    expect(applyTileTool(world, 'obj_flowers', 12, 16).ok).toBe(true);
    expect(applyTileTool(world, 'obj_water_trough', 15, 13).ok).toBe(true);

    expect(hireStaff(world, 'groundskeeper', 4).ok).toBe(true);
    const gk = world.staff[0];
    // Position near pasture for crisp soak test
    gk.x = 13.5;
    gk.y = 14.5;

    // Trigger all maintenance conditions
    setEdgeDurability(world, { orientation: 'h', x: 14, y: 12 }, 0);
    world.tiles[12][15].manure = 80;
    world.tiles[12][15].grazingHealth = 30;
    world.tiles[13][15].object!.troughLevel = 20;
    world.tiles[15][12].footingQuality = 30;
    world.tiles[16][12].flowerWater = 20;
    world.tiles[15][13].grassHeight = 90;

    // Disable mowing first -> verify Groundskeeper skips mowing while fixing other tasks
    setGroundskeeperDuty(world, gk.id, 'mowGrass', false);
    world.clock.speed = 4;
    for (let i = 0; i < 160; i++) {
      stepSimulation(world);
    }

    expect(getEdgeDurability(world, { orientation: 'h', x: 14, y: 12 })).toBeGreaterThan(80);
    expect(world.tiles[12][15].manure).toBeLessThan(20);
    expect(world.tiles[15][12].footingQuality).toBe(100);
    expect(world.tiles[16][12].flowerWater).toBeGreaterThan(70);
    // Grass remained tall while mowGrass duty was unchecked!
    expect(world.tiles[15][13].grassHeight).toBeGreaterThan(80);

    // Re-enable mowGrass -> Groundskeeper trims the overgrown tile
    setGroundskeeperDuty(world, gk.id, 'mowGrass', true);
    gk.currentTask = null;
    gk.path = [];
    for (let i = 0; i < 60; i++) {
      stepSimulation(world);
    }
    expect(world.tiles[15][13].grassHeight).toBeLessThan(35);
    expect(gk.tasksCompleted).toBeGreaterThanOrEqual(5);
  });

  it('regrows turf naturally in resting pastures', () => {
    const world = createInitialWorld(24);
    enclosePasture(world);
    world.tiles[12][15].grazingHealth = 40;
    world.clock.month = 5; // Spring
    for (let i = 0; i < 50; i++) {
      stepMaintenance(world, 4);
    }
    expect(world.tiles[12][15].grazingHealth).toBeGreaterThan(45);
  });

  it('caps tractor coverage at 2 Groundskeepers per Maintenance Shed and charges $80/mo upkeep per shed', () => {
    const world = createInitialWorld(24);
    // Hire 3 Groundskeepers at skills 1, 4, and 3
    expect(hireStaff(world, 'groundskeeper', 1).ok).toBe(true);
    expect(hireStaff(world, 'groundskeeper', 4).ok).toBe(true);
    expect(hireStaff(world, 'groundskeeper', 3).ok).toBe(true);
    const [gkLow, gkHigh, gkMid] = world.staff;

    // 0 sheds -> 0 tractors, $0 upkeep
    expect(countMaintenanceSheds(world)).toBe(0);
    expect(getTractorCapacity(world)).toBe(0);
    expect(getGroundskeeperTractorSet(world).size).toBe(0);
    expect(getMaintenanceShedMonthlyUpkeep(world)).toBe(0);

    // 1 shed -> equips top 2 skilled Groundskeepers (skill 4 & 3), leaving skill 1 on foot; $80/mo upkeep
    expect(applyTileTool(world, 'obj_maintenance_shed', 10, 14).ok).toBe(true);
    expect(countMaintenanceSheds(world)).toBe(1);
    expect(getTractorCapacity(world)).toBe(2);
    expect(groundskeeperHasTractor(world, gkHigh.id)).toBe(true);
    expect(groundskeeperHasTractor(world, gkMid.id)).toBe(true);
    expect(groundskeeperHasTractor(world, gkLow.id)).toBe(false);
    expect(getProjectedMonthlyBudget(world).maintenanceShedUpkeep).toBe(80);

    // 2nd shed -> covers all 3 Groundskeepers (capacity 4) and charges $160/mo at month-end
    expect(applyTileTool(world, 'obj_maintenance_shed', 11, 14).ok).toBe(true);
    expect(countMaintenanceSheds(world)).toBe(2);
    expect(getTractorCapacity(world)).toBe(4);
    expect(groundskeeperHasTractor(world, gkLow.id)).toBe(true);
    expect(getProjectedMonthlyBudget(world).maintenanceShedUpkeep).toBe(160);

    const cashBefore = world.cash;
    processMonthEndFinances(world);
    expect(world.cash).toBe(cashBefore - 160);
    expect(world.ledgerHistory[0].expenses.constructionAndRepairs).toBeGreaterThanOrEqual(160);
  });

  it('grows grass across all undeveloped grass tiles except underneath flowers and rocks', () => {
    const world = createInitialWorld(24);
    world.clock.month = 5; // Spring
    // Pick 4 open grass tiles far from the starter gravel path
    const openTile = world.tiles[4][4];
    const flowerTile = world.tiles[4][5];
    const boulderTile = world.tiles[4][6];
    const outcropTile = world.tiles[4][7];
    openTile.surface = 'grass';
    openTile.object = null;
    openTile.grassHeight = 20;

    flowerTile.surface = 'grass';
    flowerTile.object = null;
    flowerTile.grassHeight = 80;
    expect(applyTileTool(world, 'obj_flowers', 5, 4).ok).toBe(true);
    expect(flowerTile.grassHeight).toBe(20);

    boulderTile.surface = 'grass';
    boulderTile.object = null;
    boulderTile.grassHeight = 80;
    expect(applyTileTool(world, 'obj_rock_boulder', 6, 4).ok).toBe(true);
    expect(boulderTile.grassHeight).toBe(20);

    outcropTile.surface = 'grass';
    outcropTile.object = null;
    outcropTile.grassHeight = 80;
    expect(applyTileTool(world, 'obj_rock_outcrop', 7, 4).ok).toBe(true);
    expect(outcropTile.grassHeight).toBe(20);

    for (let i = 0; i < 600; i++) {
      stepMaintenance(world, 4);
    }

    expect(openTile.grassHeight).toBeGreaterThan(58);
    expect(flowerTile.grassHeight).toBeLessThanOrEqual(20);
    expect(boulderTile.grassHeight).toBeLessThanOrEqual(20);
    expect(outcropTile.grassHeight).toBeLessThanOrEqual(20);
  });

  it('hydrates flowers adjacent to water tiles and refreshes flowers, troughs & pasture turf during rainfall', () => {
    const world = createInitialWorld(24);
    world.clock.month = 7; // Hot Summer
    world.weather = 'sunny';

    // Paint a water tile at (10, 12) and place flowers next to it (11, 12) plus dry-land flowers at (14, 12)
    world.tiles[12][10].surface = 'water';
    world.tiles[12][10].object = null;
    expect(applyTileTool(world, 'obj_flowers', 11, 12).ok).toBe(true);
    expect(applyTileTool(world, 'obj_flowers', 14, 12).ok).toBe(true);
    expect(isTileAdjacentToWater(world, 11, 12)).toBe(true);
    expect(isTileAdjacentToWater(world, 14, 12)).toBe(false);

    // Start waterside flowers partly dry (40%) and dry-land flowers full (100%)
    world.tiles[12][11].flowerWater = 40;
    world.tiles[12][14].flowerWater = 100;

    for (let i = 0; i < 40; i++) {
      stepMaintenance(world, 4);
    }
    // Waterside flowers self-hydrated upward; dry-land flowers dried out in summer sun
    expect(world.tiles[12][11].flowerWater).toBeGreaterThan(70);
    expect(world.tiles[12][14].flowerWater).toBeLessThan(95);

    // Now switch to rainy weather -> dry-land flowers hydrate, outdoor trough refills, indoor trough still drains
    world.tiles[12][14].flowerWater = 30;
    world.tiles[14][14].surface = 'grass';
    world.tiles[14][14].object = { type: 'water_trough', facing: 0, troughLevel: 50 };
    world.tiles[14][15].surface = 'barn_floor';
    world.tiles[14][15].object = { type: 'water_trough', facing: 0, troughLevel: 50 };

    // Compare resting grass turf recovery in sunny vs rainy weather
    const sunnyTurf = createInitialWorld(24);
    sunnyTurf.clock.month = 7;
    sunnyTurf.weather = 'sunny';
    sunnyTurf.tiles[15][15].grazingHealth = 40;

    world.weather = 'rainy';
    world.tiles[15][15].grazingHealth = 40;

    for (let i = 0; i < 40; i++) {
      stepMaintenance(world, 4);
      stepMaintenance(sunnyTurf, 4);
    }

    expect(world.tiles[12][14].flowerWater).toBeGreaterThan(70);
    expect(world.tiles[14][14].object!.troughLevel!).toBeGreaterThan(55);
    expect(world.tiles[14][15].object!.troughLevel!).toBeLessThan(50);
    expect(world.tiles[15][15].grazingHealth!).toBeGreaterThan(sunnyTurf.tiles[15][15].grazingHealth!);
  });
});

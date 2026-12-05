import { describe, expect, it } from 'vitest';
import { hireStaff, setGroundskeeperDuty } from '../entities/staffSim';
import {
  hasMaintenanceShed,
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
});

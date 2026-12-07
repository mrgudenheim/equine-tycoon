import { describe, expect, it } from 'vitest';
import { computeHayVisualState } from '../../render/drawPrimitives';
import { buyMarketHorse, refreshHorseMarket, stepHorses } from '../entities/horseSim';
import {
  buyBulkFeed,
  computeEffectiveTemperament,
  consumeFeedForHorse,
  getFeedStorageCapacity,
  getFeedUnitPrice,
  giveTreatToHorse,
  resolveHorseFeedPlan,
  togglePlanSupplement,
} from '../systems/nutrition';
import { applyTileTool } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';

describe('Nutrition, Feed Plans, Seasonal Pricing & Treats', () => {
  it('applies seasonal pricing and expands storage with Barn Hay Bins', () => {
    const world = createInitialWorld(20);
    const summerHay = getFeedUnitPrice('grass_hay', 7);
    const winterHay = getFeedUnitPrice('grass_hay', 1);
    expect(winterHay).toBeGreaterThan(summerHay);

    const baseCap = getFeedStorageCapacity(world);
    expect(applyTileTool(world, 'barn_floor', 11, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_hay_bin', 11, 11).ok).toBe(true);
    expect(getFeedStorageCapacity(world)).toBe(baseCap + 120);

    // Bulk purchase applies 10% discount on 25+ units
    world.clock.month = 7; // Summer
    const unit = getFeedUnitPrice('alfalfa', 7);
    const expectedBulkCost = Math.round(25 * unit * 0.9);
    const beforeStock = world.feedInventory.alfalfa;
    const res = buyBulkFeed(world, 'alfalfa', 25);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(expectedBulkCost);
    expect(world.feedInventory.alfalfa).toBe(beforeStock + 25);
  });

  it('resolves Barn default plans, per-horse overrides, max 2 supplements & hot-horse temperament', () => {
    const world = createInitialWorld(20);
    expect(applyTileTool(world, 'barn_floor', 11, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 11, 11).ok).toBe(true);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);

    const horse = world.horses[0];
    const barn = world.barns[0];
    barn.defaultFeedPlan = {
      forage: 'alfalfa',
      grain: 'performance',
      supplements: ['joint'],
    };

    // Inherits barn plan by default
    expect(resolveHorseFeedPlan(world, horse).forage).toBe('alfalfa');
    expect(resolveHorseFeedPlan(world, horse).grain).toBe('performance');

    // Hot-horse penalty lowers temperament on idle horse vs calming supplement raising it
    horse.gait = 'idle';
    const hotTemp = computeEffectiveTemperament(horse, barn.defaultFeedPlan);
    const calmedPlan = togglePlanSupplement(barn.defaultFeedPlan, 'calming');
    const calmedTemp = computeEffectiveTemperament(horse, calmedPlan);
    expect(hotTemp).toBeLessThan(horse.stats.temperament);
    expect(calmedTemp).toBeGreaterThan(hotTemp);

    // Max 2 supplements enforced
    const third = togglePlanSupplement(calmedPlan, 'biotin');
    expect(third.supplements.length).toBe(2);
    expect(third.supplements).toEqual(['calming', 'biotin']);

    // Per-horse override wins over barn plan
    horse.feedPlanOverride = { forage: 'grass_hay', grain: 'none', supplements: ['probiotic'] };
    expect(resolveHorseFeedPlan(world, horse).forage).toBe('grass_hay');
  });

  it('handles auto-restock vs manual stockout and Biotin hoof wear protection', () => {
    const world = createInitialWorld(20);
    expect(applyTileTool(world, 'barn_floor', 11, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 11, 11).ok).toBe(true);
    expect(applyTileTool(world, 'barn_floor', 12, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 12, 11).ok).toBe(true);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);

    const h1 = world.horses[0];
    const h2 = world.horses[1];
    h1.healthTrait = 'average';
    h2.healthTrait = 'average';
    h1.needs.hooves = 100;
    h2.needs.hooves = 100;
    h1.feedPlanOverride = { forage: 'grass_hay', grain: 'none', supplements: ['biotin'] };
    h2.feedPlanOverride = { forage: 'grass_hay', grain: 'none', supplements: [] };

    for (let i = 0; i < 40; i++) {
      stepHorses(world, 2);
    }
    expect(h1.needs.hooves).toBeGreaterThan(h2.needs.hooves);

    // Manual stockout blocks feeding when autoRestock is disabled
    h1.feedPlanOverride = { forage: 'alfalfa', grain: 'none', supplements: [] };
    world.feedInventory.alfalfa = 0;
    world.feedInventory.autoRestock = false;
    const failRes = consumeFeedForHorse(world, h1);
    expect(failRes.ok).toBe(false);
    expect(failRes.shortfall).toBe('Alfalfa Hay');

    // Enabling autoRestock buys dynamically
    world.feedInventory.autoRestock = true;
    const okRes = consumeFeedForHorse(world, h1);
    expect(okRes.ok).toBe(true);
  });

  it('hand-feeds treats with bond gain, stock consumption, and cooldown', () => {
    const world = createInitialWorld(20);
    expect(applyTileTool(world, 'barn_floor', 11, 11).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 11, 11).ok).toBe(true);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);

    const horse = world.horses[0];
    const bondBefore = horse.bond;
    const treatsBefore = world.feedInventory.treats;

    const first = giveTreatToHorse(world, horse.id, 'carrot');
    expect(first.ok).toBe(true);
    expect(horse.bond).toBeGreaterThan(bondBefore);
    expect(world.feedInventory.treats).toBe(treatsBefore - 1);

    // Immediate second treat is blocked by cooldown
    const tooSoon = giveTreatToHorse(world, horse.id, 'apple');
    expect(tooSoon.ok).toBe(false);

    // After cooldown ticks pass, another treat succeeds
    world.clock.tickInDay += 30;
    const second = giveTreatToHorse(world, horse.id, 'peppermint');
    expect(second.ok).toBe(true);
  });

  it('maps Grass Hay and Alfalfa inventory stock to dynamic Hay Bin bales and Hay Feeder fill visuals', () => {
    // Empty stock -> 0 bales, empty pallet/crib
    const empty = computeHayVisualState(0, 0, 220);
    expect(empty.totalBales).toBe(0);
    expect(empty.fillRatio).toBe(0);

    // Pure Grass Hay (abundant) -> 4 golden bales, 0 alfalfa
    const pureGrass = computeHayVisualState(100, 0, 220);
    expect(pureGrass.totalBales).toBe(4);
    expect(pureGrass.grassBales).toBe(4);
    expect(pureGrass.alfalfaBales).toBe(0);
    expect(pureGrass.alfalfaRatio).toBe(0);

    // Pure Alfalfa (abundant) -> 4 leafy green alfalfa bales, 0 grass hay
    const pureAlfalfa = computeHayVisualState(0, 100, 220);
    expect(pureAlfalfa.totalBales).toBe(4);
    expect(pureAlfalfa.grassBales).toBe(0);
    expect(pureAlfalfa.alfalfaBales).toBe(4);
    expect(pureAlfalfa.alfalfaRatio).toBe(1);

    // Mixed starter stock (40 Grass Hay + 15 Alfalfa) -> 3 bales with both golden & green represented!
    const mixed = computeHayVisualState(40, 15, 220);
    expect(mixed.totalBales).toBe(3);
    expect(mixed.grassBales).toBe(2);
    expect(mixed.alfalfaBales).toBe(1);
    expect(mixed.alfalfaRatio).toBeCloseTo(15 / 55, 4);

    // Low stock (8 bales) -> 1 bale displayed
    const low = computeHayVisualState(8, 0, 220);
    expect(low.totalBales).toBe(1);
    expect(low.grassBales).toBe(1);
  });
});

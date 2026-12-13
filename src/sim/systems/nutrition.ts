import {
  BASE_TREAT_PRICE,
  BIOME_DEFS,
  DEFAULT_FEED_PLAN,
  FORAGE_DEFS,
  GRAIN_DEFS,
  SUPPLEMENT_DEFS,
  TICKS_PER_DAY,
  TREAT_DEFS,
} from '../config';
import type {
  ActionResult,
  BiomeId,
  FeedPlan,
  Horse,
  SupplementType,
  TreatType,
  WorldState,
} from '../types';
import { findBarnAtTile } from '../world/barnBuilder';
import { pushNews } from '../world/buildActions';
import { recordExpense } from './economy';

export type FeedItemKey = 'grass_hay' | 'alfalfa' | 'grain' | 'treats';

export interface SeasonMarketInfo {
  season: 'Spring' | 'Summer' | 'Autumn' | 'Winter';
  icon: string;
  hayMultiplier: number;
  grainMultiplier: number;
  tip: string;
}

export function getSeasonInfo(month: number): SeasonMarketInfo {
  if (month >= 3 && month <= 5) {
    return {
      season: 'Spring',
      icon: '🌸',
      hayMultiplier: 1.0,
      grainMultiplier: 1.0,
      tip: 'Standard spring feed prices.',
    };
  }
  if (month >= 6 && month <= 8) {
    return {
      season: 'Summer',
      icon: '☀️',
      hayMultiplier: 0.8,
      grainMultiplier: 0.95,
      tip: 'Summer hay harvest — 20% off Grass Hay & Alfalfa!',
    };
  }
  if (month >= 9 && month <= 11) {
    return {
      season: 'Autumn',
      icon: '🍂',
      hayMultiplier: 0.85,
      grainMultiplier: 0.9,
      tip: 'Autumn harvest — stock up before Winter price spikes!',
    };
  }
  return {
    season: 'Winter',
    icon: '❄️',
    hayMultiplier: 1.45,
    grainMultiplier: 1.15,
    tip: 'Winter shortage — Hay & Alfalfa cost +45% more!',
  };
}

export function getFeedUnitPrice(item: FeedItemKey, month: number, biome?: BiomeId): number {
  const s = getSeasonInfo(month);
  const bDef = BIOME_DEFS[biome ?? 'meadow'] ?? BIOME_DEFS.meadow;
  const hayMult =
    s.season === 'Winter'
      ? 1 + (s.hayMultiplier - 1) * bDef.winterHaySpikeMult
      : s.season === 'Autumn' && biome === 'autumn'
        ? s.hayMultiplier * 0.92
        : s.hayMultiplier;
  switch (item) {
    case 'grass_hay':
      return Math.max(2, Math.round(FORAGE_DEFS.grass_hay.baseUnitCost * hayMult));
    case 'alfalfa':
      return Math.max(4, Math.round(FORAGE_DEFS.alfalfa.baseUnitCost * hayMult));
    case 'grain':
      return Math.max(4, Math.round(GRAIN_DEFS.light.baseUnitCost * s.grainMultiplier));
    case 'treats':
      return BASE_TREAT_PRICE;
  }
}

export function countBarnHayBins(world: WorldState): number {
  let count = 0;
  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      if (world.tiles[y][x].object?.type === 'hay_bin') count++;
    }
  }
  return count;
}

export function getFeedStorageCapacity(world: WorldState): number {
  return 100 + countBarnHayBins(world) * 120;
}

export function getUsedFeedStorage(world: WorldState): number {
  const inv = world.feedInventory;
  return inv.grass_hay + inv.alfalfa + inv.grain + inv.treats;
}

export function buyBulkFeed(
  world: WorldState,
  item: FeedItemKey,
  quantity: number
): ActionResult {
  const qty = Math.max(1, Math.floor(quantity));
  const cap = getFeedStorageCapacity(world);
  const used = getUsedFeedStorage(world);
  const space = Math.max(0, cap - used);
  if (space <= 0) {
    return {
      ok: false,
      cost: 0,
      reason: 'Feed storage full! Place more Hay & Feed Bins in your barns.',
    };
  }

  const actualQty = Math.min(qty, space);
  const unitPrice = getFeedUnitPrice(item, world.clock.month, world.biome);
  const bulkDiscount = actualQty >= 25 ? 0.9 : 1.0;
  const cost = Math.max(1, Math.round(actualQty * unitPrice * bulkDiscount));

  if (world.cash < cost) {
    return { ok: false, cost, reason: 'Insufficient funds' };
  }

  world.cash -= cost;
  recordExpense(world, 'feedAndTreats', cost);
  world.feedInventory[item] += actualQty;
  return { ok: true, cost };
}

export function cloneFeedPlan(plan: FeedPlan): FeedPlan {
  return {
    forage: plan.forage,
    grain: plan.grain,
    supplements: [...plan.supplements].slice(0, 2),
  };
}

export function togglePlanSupplement(plan: FeedPlan, sup: SupplementType): FeedPlan {
  const exists = plan.supplements.includes(sup);
  if (exists) {
    return {
      ...plan,
      supplements: plan.supplements.filter((s) => s !== sup),
    };
  }
  const next = [...plan.supplements, sup];
  if (next.length > 2) next.shift();
  return { ...plan, supplements: next };
}

/**
 * Resolve the active FeedPlan for a horse:
 * 1) Per-horse override, else
 * 2) Assigned Barn's defaultFeedPlan, else
 * 3) Estate default feed plan.
 */
export function resolveHorseFeedPlan(world: WorldState, horse: Horse): FeedPlan {
  if (horse.feedPlanOverride) return horse.feedPlanOverride;
  if (horse.assignedStall) {
    const barn = findBarnAtTile(world, horse.assignedStall.x, horse.assignedStall.y);
    if (barn?.defaultFeedPlan) return barn.defaultFeedPlan;
  }
  return world.estateDefaultFeedPlan ?? DEFAULT_FEED_PLAN;
}

export function computeEffectiveTemperament(horse: Horse, plan: FeedPlan): number {
  const forageHot = FORAGE_DEFS[plan.forage].hotnessDelta;
  const grainHot = GRAIN_DEFS[plan.grain].hotnessDelta;
  // Idle/under-exercised horses feel the "hotness" more strongly; active trotters burn it off
  const activityRelief =
    horse.gait === 'canter'
      ? 0.35
      : horse.gait === 'trot'
        ? 0.45
        : horse.gait === 'walk'
          ? 0.75
          : 1.0;
  const hotPenalty = Math.round((forageHot + grainHot) * activityRelief);
  const calmingBonus = plan.supplements.includes('calming') ? 14 : 0;
  return Math.max(10, Math.min(100, horse.stats.temperament + calmingBonus - hotPenalty));
}

export function getPlanDailyCost(plan: FeedPlan, month: number, biome?: BiomeId): number {
  const forageCost = getFeedUnitPrice(plan.forage, month, biome);
  const grainUnits = GRAIN_DEFS[plan.grain].unitsPerFeed;
  const grainCost = grainUnits * getFeedUnitPrice('grain', month, biome);
  const supCost = plan.supplements.reduce((sum, s) => sum + SUPPLEMENT_DEFS[s].dailyCost, 0);
  return forageCost + grainCost + supCost;
}

export function estimateEstateDailyFeedCost(world: WorldState): number {
  return world.horses.reduce((sum, h) => {
    const plan = resolveHorseFeedPlan(world, h);
    return sum + getPlanDailyCost(plan, world.clock.month, world.biome);
  }, 0);
}

/**
 * Consume feed & supplements for a single Stablehand feeding run.
 * Uses stored inventory first; falls back to seasonal auto-restock if enabled.
 */
export function consumeFeedForHorse(
  world: WorldState,
  horse: Horse
): { ok: boolean; cost: number; plan: FeedPlan; shortfall?: string } {
  const plan = resolveHorseFeedPlan(world, horse);
  const inv = world.feedInventory;
  let totalCost = 0;

  // 1. Forage (1 unit)
  if (inv[plan.forage] >= 1) {
    inv[plan.forage] -= 1;
  } else if (inv.autoRestock) {
    const p = getFeedUnitPrice(plan.forage, world.clock.month);
    if (world.cash >= p) {
      world.cash -= p;
      totalCost += p;
    } else {
      return { ok: false, cost: totalCost, plan, shortfall: FORAGE_DEFS[plan.forage].label };
    }
  } else {
    pushNews(
      world,
      `Out of ${FORAGE_DEFS[plan.forage].label}! Restock in the Feed Room or enable Auto-Restock.`,
      'warn'
    );
    return { ok: false, cost: totalCost, plan, shortfall: FORAGE_DEFS[plan.forage].label };
  }

  // 2. Grain (0, 1, or 2 units)
  const grainNeed = GRAIN_DEFS[plan.grain].unitsPerFeed;
  if (grainNeed > 0) {
    if (inv.grain >= grainNeed) {
      inv.grain -= grainNeed;
    } else if (inv.autoRestock) {
      const missing = grainNeed - inv.grain;
      const p = missing * getFeedUnitPrice('grain', world.clock.month);
      if (world.cash >= p) {
        inv.grain = 0;
        world.cash -= p;
        totalCost += p;
      } else {
        // Still allow forage feeding even if grain couldn't be bought
      }
    }
  }

  // 3. Daily supplement cost
  const supCost = plan.supplements.reduce((sum, s) => sum + SUPPLEMENT_DEFS[s].dailyCost, 0);
  if (supCost > 0 && world.cash >= supCost) {
    world.cash -= supCost;
    totalCost += supCost;
  }

  if (totalCost > 0) {
    recordExpense(world, 'feedAndTreats', totalCost);
  }

  return { ok: true, cost: totalCost, plan };
}

export interface TreatResult extends ActionResult {
  effectText?: string;
  effectColor?: string;
  warning?: string;
}

/**
 * Hand-feed a Carrot, Apple, or Peppermint to an owned horse.
 */
export function giveTreatToHorse(
  world: WorldState,
  horseId: string,
  treatType: TreatType
): TreatResult {
  const horse = world.horses.find((h) => h.id === horseId);
  if (!horse) return { ok: false, cost: 0, reason: 'Horse not found' };

  const nowAbsTick = world.totalDaysElapsed * TICKS_PER_DAY + world.clock.tickInDay;
  if (nowAbsTick - horse.lastTreatDayTick < 24) {
    return { ok: false, cost: 0, reason: `${horse.name} is still munching its last treat!` };
  }

  const inv = world.feedInventory;
  let cost = 0;
  if (inv.treats >= 1) {
    inv.treats -= 1;
  } else if (inv.autoRestock) {
    cost = BASE_TREAT_PRICE;
    if (world.cash < cost) {
      return { ok: false, cost, reason: 'Insufficient funds for treats' };
    }
    world.cash -= cost;
  } else {
    return { ok: false, cost: 0, reason: 'Out of treats! Buy more in the Feed Room.' };
  }

  const def = TREAT_DEFS[treatType];
  horse.lastTreatDayTick = nowAbsTick;
  horse.treatsToday += 1;

  let warning: string | undefined;
  if (horse.treatsToday > 3) {
    // Over-treating diminishes happiness gain and risks tummy upset on colic-prone horses
    horse.needs.happiness = Math.min(100, horse.needs.happiness + 2);
    warning = `${horse.name} has had ${horse.treatsToday} treats today — careful not to upset its stomach!`;
    if (horse.healthTrait === 'colic_prone' && horse.condition === 'healthy' && Math.random() < 0.35) {
      horse.condition = 'mild_colic';
      pushNews(world, `${horse.name} got mild colic from too many treats!`, 'warn');
    }
  } else {
    horse.needs.happiness = Math.min(100, horse.needs.happiness + def.happinessBoost);
    horse.bond = Math.min(100, horse.bond + def.bondBoost);
    horse.needs.energy = Math.min(100, horse.needs.energy + def.energyBoost);
    horse.needs.hunger = Math.min(100, horse.needs.hunger + 4);
  }

  return {
    ok: true,
    cost,
    effectText: `${def.icon} ❤️ +${def.bondBoost} Bond`,
    effectColor: def.color,
    warning,
  };
}

export function getVetDietRecommendation(horse: Horse): string | null {
  if (!horse.healthTraitRevealed) return null;
  switch (horse.healthTrait) {
    case 'colic_prone':
      return 'Vet Tip: Feed Grass Hay + No/Light Grain + Gut Probiotic to prevent colic.';
    case 'sensitive_hooves':
      return 'Vet Tip: Add Biotin Hoof Support supplement to protect sensitive hooves.';
    case 'robust':
      return 'Vet Tip: Robust digestion — thrives on Alfalfa & Performance Grain!';
    default:
      return 'Vet Tip: Balanced digestion — any forage or supplement plan fits well.';
  }
}

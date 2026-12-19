import {
  BIOME_DEFS,
  BOARDING_TIER_DEFS,
  getPrestigeTier,
  LOAN_INCREMENT,
  MAX_LOAN_BALANCE,
  MONTHLY_LOAN_INTEREST_RATE,
  MONTHS,
} from '../config';
import {
  findPastureSpawnTile,
  getAvailablePastures,
  getAvailableStalls,
  isStallOccupied,
} from '../entities/horseSim';
import { createGeneratedHorse } from '../entities/genetics';
import type {
  ActionResult,
  BoardingContract,
  BoardingInquiry,
  BoardingTier,
  FinancialLedger,
  Horse,
  WeatherType,
  WorldState,
} from '../types';
import { formatDayStamp, pushNews, recomputeEstateRating } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import { countMaintenanceSheds, getMaintenanceShedMonthlyUpkeep } from './maintenance';
import { estimateEstateDailyFeedCost, getSeasonInfo, resolveHorseFeedPlan } from './nutrition';

const BOARDER_NAMES = [
  'Evelyn Carter', 'Marcus Vance', 'Claire Bennett', 'Julian Mercer',
  'Sophie Morales', 'Arthur Pendelton', 'Naomi Sterling', 'Derrick Hale',
  'Lydia Hawthorne', 'Owen Gallagher', 'Priya Nair', 'Beatrice Holloway',
];

export function createEmptyLedger(month: number, year: number): FinancialLedger {
  const mName = MONTHS[(month - 1) % 12];
  return {
    monthLabel: `${mName} Yr ${year}`,
    income: {
      gateTickets: 0,
      trailTickets: 0,
      lessonFees: 0,
      boardingIncome: 0,
      treatStandSales: 0,
      horseSales: 0,
      eventRevenue: 0,
    },
    expenses: {
      staffWages: 0,
      feedAndTreats: 0,
      vetAndFarrier: 0,
      constructionAndRepairs: 0,
      horsePurchases: 0,
      loanInterest: 0,
      breedingAndEvents: 0,
    },
  };
}

export function recordIncome(
  world: WorldState,
  key: keyof FinancialLedger['income'],
  amount: number
): void {
  if (!world.currentLedger || amount <= 0) return;
  world.currentLedger.income[key] = (world.currentLedger.income[key] ?? 0) + Math.round(amount);
}

export function recordExpense(
  world: WorldState,
  key: keyof FinancialLedger['expenses'],
  amount: number
): void {
  if (!world.currentLedger || amount <= 0) return;
  world.currentLedger.expenses[key] = (world.currentLedger.expenses[key] ?? 0) + Math.round(amount);
}

export interface ProjectedMonthlyBudget {
  boardingIncome: number;
  staffWages: number;
  maintenanceShedCount: number;
  maintenanceShedUpkeep: number;
  loanInterest: number;
  estimatedFeed: number;
  totalRecurringIncome: number;
  totalRecurringExpenses: number;
  projectedNet: number;
}

/**
 * Compute recurring & estimated monthly income vs. expenses so the Finances UI
 * always gives clear monthly visibility before month-end payroll/fees settle.
 */
export function getProjectedMonthlyBudget(world: WorldState): ProjectedMonthlyBudget {
  const boardingIncome = (world.boardingContracts ?? []).reduce((s, c) => s + c.monthlyFee, 0);
  const staffWages = (world.staff ?? []).reduce((s, m) => s + m.monthlyWage, 0);
  const maintenanceShedCount = countMaintenanceSheds(world);
  const maintenanceShedUpkeep = getMaintenanceShedMonthlyUpkeep(world);
  const loanInterest = Math.round((world.loanBalance ?? 0) * MONTHLY_LOAN_INTEREST_RATE);
  const estimatedFeed = Math.round(estimateEstateDailyFeedCost(world) * 10);
  const totalRecurringIncome = boardingIncome;
  const totalRecurringExpenses =
    staffWages + maintenanceShedUpkeep + loanInterest + estimatedFeed;
  return {
    boardingIncome,
    staffWages,
    maintenanceShedCount,
    maintenanceShedUpkeep,
    loanInterest,
    estimatedFeed,
    totalRecurringIncome,
    totalRecurringExpenses,
    projectedNet: totalRecurringIncome - totalRecurringExpenses,
  };
}

export function getLedgerTotals(ledger: FinancialLedger): {
  totalIncome: number;
  totalExpenses: number;
  net: number;
} {
  const totalIncome = Object.values(ledger.income).reduce((a, b) => a + (b ?? 0), 0);
  const totalExpenses = Object.values(ledger.expenses).reduce((a, b) => a + (b ?? 0), 0);
  return { totalIncome, totalExpenses, net: totalIncome - totalExpenses };
}

export function rollDailyWeather(
  world: WorldState,
  rng: () => number = Math.random
): WeatherType {
  const month = world.clock.month;
  const season = getSeasonInfo(month).season;
  const biome = world.biome ?? 'meadow';
  const biomeDef = BIOME_DEFS[biome] ?? BIOME_DEFS.meadow;
  const r = rng();

  // Winter snow chance (plus occasional late-Nov / early-Mar mountain flurries in Alpine Highlands)
  const snowProb =
    season === 'Winter'
      ? biomeDef.winterSnowChance
      : biome === 'alpine' && (month === 11 || month === 3)
        ? 0.22
        : 0;

  const baseRain =
    season === 'Summer' ? 0.12 : season === 'Spring' || season === 'Autumn' ? 0.28 : 0.24;
  const baseCloudy =
    season === 'Summer' ? 0.2 : season === 'Spring' || season === 'Autumn' ? 0.27 : 0.34;
  const rainProb = Math.min(0.65, baseRain * biomeDef.rainChanceMult) * (1 - snowProb * 0.65);
  const cloudyProb = Math.min(0.45, baseCloudy * (biomeDef.rainChanceMult < 0.5 ? 0.6 : 1));

  let next: WeatherType;
  if (r < snowProb) {
    next = 'snowy';
  } else if (r < snowProb + rainProb) {
    next = 'rainy';
  } else if (r < snowProb + rainProb + cloudyProb) {
    next = 'partly_cloudy';
  } else {
    next = 'sunny';
  }

  if (next === 'snowy' && world.weather !== 'snowy') {
    pushNews(
      world,
      'Snowfall has dusted the estate — Heated Auto-Waterers and Run-In Shelters keep horses cozy!',
      'info'
    );
  } else if (next === 'rainy' && world.weather !== 'rainy') {
    pushNews(
      world,
      'Rain showers have moved in — outdoor dirt footing wears faster today!',
      'info'
    );
  }
  world.weather = next;
  return next;
}

export function borrowLoan(world: WorldState): ActionResult {
  if (world.loanBalance + LOAN_INCREMENT > MAX_LOAN_BALANCE) {
    return {
      ok: false,
      cost: 0,
      reason: `Maximum bank loan ($${MAX_LOAN_BALANCE.toLocaleString()}) reached`,
    };
  }
  world.loanBalance += LOAN_INCREMENT;
  world.cash += LOAN_INCREMENT;
  pushNews(
    world,
    `Borrowed $${LOAN_INCREMENT.toLocaleString()} from Meadowbrook Bank (4%/mo interest).`,
    'info'
  );
  return { ok: true, cost: -LOAN_INCREMENT };
}

export function repayLoan(world: WorldState): ActionResult {
  if (world.loanBalance <= 0) {
    return { ok: false, cost: 0, reason: 'No active loan balance' };
  }
  const pay = Math.min(LOAN_INCREMENT, world.loanBalance);
  if (world.cash < pay) {
    return { ok: false, cost: pay, reason: 'Insufficient cash to repay loan installment' };
  }
  world.cash -= pay;
  world.loanBalance -= pay;
  pushNews(
    world,
    `Repaid $${pay.toLocaleString()} of bank loan (Remaining: $${world.loanBalance.toLocaleString()}).`,
    'good'
  );
  return { ok: true, cost: pay };
}

/* ---------------- Horse Boarding Contracts ---------------- */

export const BOARDING_REFRESH_COST = 100;
export const BOARDING_INQUIRY_SIZE = 4;
export const BOARDING_PASSIVE_INTERVAL_DAYS = 3;

export function getDaysUntilBoardingRefresh(world: WorldState): number {
  const elapsed = world.totalDaysElapsed - (world.lastBoardingRefreshDay ?? 0);
  return Math.max(0, BOARDING_PASSIVE_INTERVAL_DAYS - elapsed);
}

function createSingleBoardingInquiry(
  world: WorldState,
  tier: BoardingTier,
  usedOwners: Set<string>,
  rng: () => number
): BoardingInquiry {
  const def = BOARDING_TIER_DEFS[tier];
  // Scale boarding fee by Estate Prestige Tier at contract inquiry time (not raw Reputation directly)
  const prestige = getPrestigeTier(world.estateRating);
  const availableOwners = BOARDER_NAMES.filter((n) => !usedOwners.has(n));
  const ownerPool = availableOwners.length > 0 ? availableOwners : BOARDER_NAMES;
  const ownerName = ownerPool[Math.floor(rng() * ownerPool.length)];
  usedOwners.add(ownerName);

  const horse = createGeneratedHorse(`board_horse_${world.nextId++}`, undefined, rng);
  horse.isBoarded = true;
  horse.ownerName = ownerName;
  const fee =
    Math.round((def.baseMonthlyFee * prestige.boardingFeeMult * (0.95 + rng() * 0.12)) / 10) * 10;
  // Small per-owner variation (-5% to +5%) around the tier's base happiness threshold
  const minHappinessOffset = Math.round((rng() - 0.5) * 10);
  const minHappiness = Math.max(45, Math.min(85, def.minHappiness + minHappinessOffset));

  return {
    id: `inquiry_${world.nextId++}`,
    ownerName,
    horse,
    tier,
    monthlyFee: fee,
    signedPrestigeTier: prestige.id,
    minHappiness,
    wantsAlfalfa: def.wantsAlfalfa,
    wantsTraining: def.wantsTraining,
    notes: def.summary,
  };
}

export function refreshBoardingInquiries(
  world: WorldState,
  rng: () => number = Math.random
): void {
  const tiers: BoardingTier[] = ['basic', 'full_turnout', 'premium_sport'];
  const usedOwners = new Set<string>();
  const inquiries: BoardingInquiry[] = [];

  for (let i = 0; i < BOARDING_INQUIRY_SIZE; i++) {
    const tier = tiers[i % tiers.length];
    inquiries.push(createSingleBoardingInquiry(world, tier, usedOwners, rng));
  }
  world.boardingInquiries = inquiries;
  world.lastBoardingRefreshDay = world.totalDaysElapsed;
}

/**
 * Passively rotate prospective boarding inquiries over time: retires up to 2 oldest
 * inquiries and tops back up to BOARDING_INQUIRY_SIZE with fresh prospective clients.
 */
export function rotateBoardingInquiriesPassive(
  world: WorldState,
  rng: () => number = Math.random
): number {
  const current = world.boardingInquiries ?? [];
  if (current.length === 0) {
    refreshBoardingInquiries(world, rng);
    return world.boardingInquiries.length;
  }
  const retireCount = Math.min(2, current.length);
  const kept = current.slice(retireCount);
  const usedOwners = new Set<string>(kept.map((i) => i.ownerName));
  const tiers: BoardingTier[] = ['basic', 'full_turnout', 'premium_sport'];
  const presentTiers = new Set<BoardingTier>(kept.map((i) => i.tier));
  const missingTiers = tiers.filter((t) => !presentTiers.has(t));

  let added = 0;
  while (kept.length < BOARDING_INQUIRY_SIZE) {
    const tier =
      added < missingTiers.length
        ? missingTiers[added]
        : tiers[Math.floor(rng() * tiers.length)];
    kept.push(createSingleBoardingInquiry(world, tier, usedOwners, rng));
    added++;
  }
  world.boardingInquiries = kept;
  world.lastBoardingRefreshDay = world.totalDaysElapsed;
  return added;
}

export function manualRefreshBoardingInquiries(
  world: WorldState,
  rng: () => number = Math.random
): ActionResult {
  if (world.cash < BOARDING_REFRESH_COST) {
    return {
      ok: false,
      cost: BOARDING_REFRESH_COST,
      reason: `Insufficient funds (requires $${BOARDING_REFRESH_COST} to advertise for boarders)`,
    };
  }
  world.cash -= BOARDING_REFRESH_COST;
  recordExpense(world, 'breedingAndEvents', BOARDING_REFRESH_COST);
  refreshBoardingInquiries(world, rng);
  pushNews(world, 'Local boarding ads brought in 4 fresh prospective boarder inquiries!', 'info');
  return { ok: true, cost: BOARDING_REFRESH_COST };
}

export function acceptBoardingInquiry(
  world: WorldState,
  inquiryId: string
): ActionResult {
  const idx = world.boardingInquiries?.findIndex((i) => i.id === inquiryId) ?? -1;
  if (idx === -1) return { ok: false, cost: 0, reason: 'Inquiry expired' };
  const inq = world.boardingInquiries[idx];
  const tierDef = BOARDING_TIER_DEFS[inq.tier];

  const freeStalls = getAvailableStalls(world);
  if (tierDef.wantsStall && freeStalls.length === 0) {
    return {
      ok: false,
      cost: 0,
      reason: `${tierDef.label} requires an empty Barn Stall!`,
    };
  }
  const freePastures = getAvailablePastures(world);
  if (tierDef.wantsPasture && freePastures.length === 0) {
    return {
      ok: false,
      cost: 0,
      reason: tierDef.wantsStall
        ? `${tierDef.label} requires an open Pasture slot too!`
        : `${tierDef.label} requires an enclosed Pasture with an open slot!`,
    };
  }

  const chosenStall = tierDef.wantsStall ? freeStalls[0] : null;
  const chosenPasture = freePastures.length > 0 ? freePastures[0] : null;
  if (chosenStall && isStallOccupied(world, chosenStall)) {
    return { ok: false, cost: 0, reason: 'Selected stall is occupied' };
  }

  const contractId = `contract_${world.nextId++}`;
  const horse = inq.horse;
  horse.isBoarded = true;
  horse.ownerName = inq.ownerName;
  horse.boardingContractId = contractId;
  horse.assignedStall = chosenStall ? { ...chosenStall } : null;
  horse.assignedPastureId = chosenPasture ? chosenPasture.id : null;
  if (chosenStall) {
    horse.x = chosenStall.x + 0.5;
    horse.y = chosenStall.y + 0.5;
  } else if (chosenPasture) {
    const spawn = findPastureSpawnTile(world, chosenPasture);
    horse.x = spawn.x + 0.5;
    horse.y = spawn.y + 0.5;
  }
  horse.targetX = horse.x;
  horse.targetY = horse.y;

  const contract: BoardingContract = {
    id: contractId,
    ownerName: inq.ownerName,
    horseId: horse.id,
    horseName: horse.name,
    tier: inq.tier,
    monthlyFee: inq.monthlyFee,
    signedPrestigeTier: inq.signedPrestigeTier ?? getPrestigeTier(world.estateRating).id,
    minHappiness: inq.minHappiness ?? tierDef.minHappiness,
    monthsActive: 0,
    unhappyDays: 0,
    wantsAlfalfa: inq.wantsAlfalfa,
    wantsTraining: inq.wantsTraining,
  };

  world.horses.push(horse);
  world.boardingContracts.push(contract);
  world.boardingInquiries.splice(idx, 1);

  // Welcome deposit (half of first month upfront)
  const deposit = Math.round(inq.monthlyFee * 0.5);
  world.cash += deposit;
  recordIncome(world, 'boardingIncome', deposit);
  recomputePastures(world);
  recomputeEstateRating(world);

  pushNews(
    world,
    `Signed ${tierDef.label} with ${inq.ownerName} for ${horse.name} (+$${deposit} deposit, $${inq.monthlyFee}/mo)!`,
    'good'
  );
  return { ok: true, cost: -deposit };
}

function diagnoseBoarderDissatisfaction(
  world: WorldState,
  contract: BoardingContract,
  horse: Horse
): string | null {
  const tierDef = BOARDING_TIER_DEFS[contract.tier];
  const needsRest = horse.condition !== 'healthy' || (horse.restDaysRemaining ?? 0) > 0;
  const hasAnyStall = Boolean(horse.assignedStall || horse.tempRecoveryStall);

  if (needsRest && !hasAnyStall) {
    return `"${horse.name} needed a barn stall to recover, and every stall was full!"`;
  }
  if (horse.condition !== 'healthy') {
    return `"${horse.name}'s ${horse.condition.replace(/_/g, ' ')} went untreated for too long — hire a Veterinarian!"`;
  }
  if (tierDef.wantsStall && !horse.assignedStall) {
    return `"I paid for a private barn stall for ${horse.name}, not just a pasture!"`;
  }
  if (contract.wantsAlfalfa) {
    const plan = resolveHorseFeedPlan(world, horse);
    if (plan.forage !== 'alfalfa') {
      return `"${horse.name} was supposed to be fed Alfalfa Hay on our ${tierDef.label} plan."`;
    }
  }
  if (contract.wantsTraining && !world.staff.some((s) => s.role === 'trainer')) {
    return `"I boarded ${horse.name} for sport training, but there's no Trainer on staff!"`;
  }
  if (horse.needs.happiness < contract.minHappiness - 10) {
    if (horse.needs.thirst < 50) {
      return `"${horse.name} was left thirsty — add waterers or keep troughs filled!"`;
    }
    if (horse.needs.hunger < 50) {
      return `"${horse.name} wasn't getting enough forage or hay!"`;
    }
    if (horse.needs.hooves < 45) {
      return `"${horse.name}'s hooves were neglected — book a Farrier!"`;
    }
    if (horse.needs.grooming < 45) {
      return `"${horse.name}'s coat and stall weren't being kept clean."`;
    }
    return `"${horse.name} just wasn't happy enough here (fell below ${contract.minHappiness}%)."`;
  }
  return null;
}

export function cancelBoardingContract(
  world: WorldState,
  contractId: string,
  byOwner = false,
  departureReason?: string
): ActionResult {
  const idx = world.boardingContracts?.findIndex((c) => c.id === contractId) ?? -1;
  if (idx === -1) return { ok: false, cost: 0, reason: 'Contract not found' };
  const [contract] = world.boardingContracts.splice(idx, 1);
  // Owner takes their boarded horse home
  world.horses = world.horses.filter((h) => h.id !== contract.horseId);

  const repPenalty = byOwner
    ? contract.tier === 'premium_sport'
      ? 40
      : contract.tier === 'full_turnout'
        ? 32
        : 25
    : 15;
  world.reputationModifier = (world.reputationModifier ?? 0) - repPenalty;

  const thought =
    departureReason ??
    contract.lastDissatisfactionReason ??
    (byOwner
      ? `"I pulled ${contract.horseName} out due to declining care standards."`
      : `"The estate ended ${contract.horseName}'s boarding contract early."`);

  if (!Array.isArray(world.recentBoarderDepartures)) {
    world.recentBoarderDepartures = [];
  }
  world.recentBoarderDepartures.unshift({
    id: world.nextId++,
    ownerName: contract.ownerName,
    horseName: contract.horseName,
    tier: contract.tier,
    thought,
    reputationDelta: -repPenalty,
    dayStamp: formatDayStamp(world),
  });
  if (world.recentBoarderDepartures.length > 8) {
    world.recentBoarderDepartures.length = 8;
  }

  recomputePastures(world);
  recomputeEstateRating(world);
  pushNews(
    world,
    byOwner
      ? `🚪 Boarder departed! ${contract.ownerName} took ${contract.horseName} home (-${repPenalty} Reputation): ${thought}`
      : `Ended boarding contract with ${contract.ownerName} (${contract.horseName} departed, -${repPenalty} Reputation).`,
    'warn'
  );
  return { ok: true, cost: 0 };
}

export function stepBoardingContractsDaily(world: WorldState): void {
  const toCancel: { id: string; reason: string }[] = [];
  for (const contract of world.boardingContracts ?? []) {
    const horse = world.horses.find((h) => h.id === contract.horseId);
    if (!horse) {
      toCancel.push({ id: contract.id, reason: `"${contract.horseName} is no longer on the estate."` });
      continue;
    }
    const reason = diagnoseBoarderDissatisfaction(world, contract, horse);
    if (reason) {
      contract.lastDissatisfactionReason = reason;
      const needsRestNoStall =
        (horse.condition !== 'healthy' || (horse.restDaysRemaining ?? 0) > 0) &&
        !horse.assignedStall &&
        !horse.tempRecoveryStall;
      contract.unhappyDays += needsRestNoStall ? 2 : 1;
      if (contract.unhappyDays >= 4) {
        toCancel.push({ id: contract.id, reason });
      }
    } else {
      contract.unhappyDays = Math.max(0, contract.unhappyDays - 1);
      if (contract.unhappyDays === 0) {
        contract.lastDissatisfactionReason = undefined;
      }
    }
  }
  for (const item of toCancel) {
    cancelBoardingContract(world, item.id, true, item.reason);
  }
}

export function processMonthEndFinances(world: WorldState): void {
  // 1. Collect monthly boarding fees
  let boardTotal = 0;
  for (const c of world.boardingContracts ?? []) {
    boardTotal += c.monthlyFee;
    c.monthsActive += 1;
  }
  if (boardTotal > 0) {
    world.cash += boardTotal;
    recordIncome(world, 'boardingIncome', boardTotal);
    pushNews(
      world,
      `Collected monthly boarding fees: +$${boardTotal.toLocaleString()} (${world.boardingContracts.length} boarders).`,
      'good'
    );
  }

  // 2. Pay Maintenance Shed monthly tractor fuel & servicing upkeep
  const shedCount = countMaintenanceSheds(world);
  const shedUpkeep = getMaintenanceShedMonthlyUpkeep(world);
  if (shedUpkeep > 0) {
    world.cash -= shedUpkeep;
    recordExpense(world, 'constructionAndRepairs', shedUpkeep);
    pushNews(
      world,
      `Paid Maintenance Shed upkeep: -$${shedUpkeep.toLocaleString()} (${shedCount} shed${shedCount > 1 ? 's' : ''}).`,
      'info'
    );
  }

  // 3. Pay bank loan interest
  if (world.loanBalance > 0) {
    const interest = Math.round(world.loanBalance * MONTHLY_LOAN_INTEREST_RATE);
    world.cash -= interest;
    recordExpense(world, 'loanInterest', interest);
    pushNews(
      world,
      `Paid monthly bank loan interest: -$${interest.toLocaleString()}.`,
      'warn'
    );
  }

  // 3. Roll ledger history
  if (world.currentLedger) {
    world.ledgerHistory.unshift(world.currentLedger);
    if (world.ledgerHistory.length > 12) {
      world.ledgerHistory.length = 12;
    }
  }
  world.currentLedger = createEmptyLedger(world.clock.month, world.clock.year);
}

import { describe, expect, it } from 'vitest';
import { BOARDING_TIER_DEFS, getPrestigeTier, MAX_REPUTATION, TICKS_PER_DAY } from '../config';
import {
  aggregateGuestThoughts,
  MOBILE_MAX_GUESTS,
  spawnGuest,
  stepGuests,
} from '../entities/guestSim';
import {
  buyMarketHorse,
  getAvailableStalls,
  manualRefreshMarket,
  MARKET_REFRESH_COST,
  refreshHorseMarket,
  sellHorse,
  swapHealthyHorseForRecovery,
} from '../entities/horseSim';
import { hireStaff } from '../entities/staffSim';
import {
  acceptBoardingInquiry,
  BOARDING_REFRESH_COST,
  borrowLoan,
  cancelBoardingContract,
  getLedgerTotals,
  getProjectedMonthlyBudget,
  manualRefreshBoardingInquiries,
  processMonthEndFinances,
  refreshBoardingInquiries,
  repayLoan,
  stepBoardingContractsDaily,
} from '../systems/economy';
import { stepSimulation } from '../systems/simulation';
import { applyEdgeTool, applyTileTool, recomputeEstateRating } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';

function setupFullFacilityEstate(world: ReturnType<typeof createInitialWorld>) {
  // 2x2 Barn with 2 stalls + door at x=12..13, y=10..11
  for (let y = 10; y <= 11; y++) {
    for (let x = 12; x <= 13; x++) {
      expect(applyTileTool(world, 'barn_floor', x, y).ok).toBe(true);
    }
  }
  applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 12, y: 10 });
  applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 13, y: 10 });
  applyEdgeTool(world, 'barn_door', { orientation: 'h', x: 12, y: 12 });
  applyEdgeTool(world, 'barn_wall', { orientation: 'h', x: 13, y: 12 });
  applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 12, y: 10 });
  applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 12, y: 11 });
  applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 14, y: 10 });
  applyEdgeTool(world, 'barn_wall', { orientation: 'v', x: 14, y: 11 });
  expect(applyTileTool(world, 'obj_stall', 12, 10).ok).toBe(true);
  expect(applyTileTool(world, 'obj_stall', 13, 10).ok).toBe(true);

  // 3x3 Pasture with gate at x=16..18, y=9..11 (clear of starter gravel road at y=12 / x=14)
  for (let x = 16; x <= 18; x++) {
    applyEdgeTool(world, 'fence_white', { orientation: 'h', x, y: 9 });
    applyEdgeTool(world, x === 17 ? 'pasture_gate' : 'fence_white', {
      orientation: 'h',
      x,
      y: 12,
    });
  }
  for (let y = 9; y <= 11; y++) {
    applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 16, y });
    applyEdgeTool(world, 'fence_white', { orientation: 'v', x: 19, y });
  }
  expect(world.pastures.length).toBe(1);

  // 3x3 Dressage Arena with gate at x=12..14, y=15..17
  for (let y = 15; y <= 17; y++) {
    for (let x = 12; x <= 14; x++) {
      expect(applyTileTool(world, 'surface_fiber_sand', x, y).ok).toBe(true);
    }
  }
  for (let x = 12; x <= 14; x++) {
    applyEdgeTool(world, 'arena_rail', { orientation: 'h', x, y: 15 });
    applyEdgeTool(world, x === 13 ? 'arena_gate' : 'arena_rail', {
      orientation: 'h',
      x,
      y: 18,
    });
  }
  for (let y = 15; y <= 17; y++) {
    applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 12, y });
    applyEdgeTool(world, 'arena_rail', { orientation: 'v', x: 15, y });
  }
  expect(applyTileTool(world, 'obj_dressage_letters', 12, 15).ok).toBe(true);

  // Trailhead + 6-tile Bridle Trail + Treat Stand
  world.tiles[14][19].object = null;
  expect(applyTileTool(world, 'obj_trailhead', 19, 14).ok).toBe(true);
  for (let x = 20; x <= 24; x++) {
    world.tiles[14][x].object = null;
    expect(applyTileTool(world, 'surface_bridle_trail', x, 14).ok).toBe(true);
  }
  world.tiles[15][18].object = null;
  expect(applyTileTool(world, 'obj_treat_stand', 18, 15).ok).toBe(true);
}

describe('Phase 4: Boarding Contracts, Bank Loans, Trainers & Guest AI', () => {
  it('accepts boarding inquiries, blocks selling boarded horses, pays monthly board & cancels on neglect', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    refreshBoardingInquiries(world);
    expect(world.boardingInquiries.length).toBe(4);

    const basicInq = world.boardingInquiries[0];
    const cashBefore = world.cash;
    const res = acceptBoardingInquiry(world, basicInq.id);
    expect(res.ok).toBe(true);
    expect(world.boardingContracts.length).toBe(1);
    expect(world.horses.length).toBe(1);
    expect(world.horses[0].isBoarded).toBe(true);
    expect(world.cash).toBeGreaterThan(cashBefore);
    expect(world.currentLedger.income.boardingIncome).toBeGreaterThan(0);

    // Cannot sell a boarded horse
    expect(sellHorse(world, world.horses[0].id).ok).toBe(false);

    // Month-end collects full monthly fee and archives ledger
    const fee = world.boardingContracts[0].monthlyFee;
    const beforeMonthEnd = world.cash;
    processMonthEndFinances(world);
    expect(world.cash).toBe(beforeMonthEnd + fee);
    expect(world.ledgerHistory.length).toBe(1);

    // Neglecting the boarded horse for 4 days causes owner to terminate contract
    world.horses[0].needs.happiness = 20;
    for (let d = 0; d < 4; d++) {
      stepBoardingContractsDaily(world);
    }
    expect(world.boardingContracts.length).toBe(0);
    expect(world.horses.length).toBe(0);
  });

  it('handles bank borrowing, repayment, and monthly interest in the ledger', () => {
    const world = createInitialWorld(24);
    const cash0 = world.cash;
    expect(borrowLoan(world).ok).toBe(true);
    expect(world.loanBalance).toBe(5000);
    expect(world.cash).toBe(cash0 + 5000);

    processMonthEndFinances(world);
    expect(world.ledgerHistory[0].expenses.loanInterest).toBe(200); // 4% of 5000

    expect(repayLoan(world).ok).toBe(true);
    expect(world.loanBalance).toBe(0);
  });

  it('Trainer schools estate horses in arenas to raise trained stats', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);

    const horse = world.horses[0];
    horse.stats.grace = 30;
    horse.potentials.grace = 85;
    horse.needs.energy = 95;

    expect(hireStaff(world, 'trainer', 4).ok).toBe(true);
    const trainer = world.staff[0];
    trainer.x = 13.5;
    trainer.y = 18.5;

    world.clock.speed = 4;
    for (let i = 0; i < 120; i++) {
      stepSimulation(world);
    }

    expect(horse.stats.grace).toBeGreaterThan(30);
    expect(trainer.tasksCompleted).toBeGreaterThanOrEqual(1);
  });

  it('spawns equestrian guests, collects revenue, and generates RCT thoughts', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    refreshHorseMarket(world);
    buyMarketHorse(world, world.market[0].id);
    hireStaff(world, 'trainer', 3);

    // Spawn 4 guests and simulate their visits
    for (let i = 0; i < 4; i++) {
      expect(spawnGuest(world)).not.toBeNull();
    }
    expect(world.currentLedger.income.gateTickets).toBeGreaterThan(0);

    for (let i = 0; i < 120; i++) {
      stepGuests(world, 4);
    }

    const totals = getLedgerTotals(world.currentLedger);
    expect(totals.totalIncome).toBeGreaterThan(0);

    // Overpricing gate fee triggers an immediate RCT price complaint thought
    world.pricing.gateEntry = 30;
    world.estateRating = 320;
    const grump = spawnGuest(world);
    expect(grump).not.toBeNull();
    expect(grump!.thoughts.some((t) => t.text.includes('too pricey'))).toBe(true);
    expect(aggregateGuestThoughts(world).length).toBeGreaterThan(0);
  });

  it('computes projected recurring monthly income and expenses accurately', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    refreshBoardingInquiries(world);
    expect(acceptBoardingInquiry(world, world.boardingInquiries[0].id).ok).toBe(true);
    expect(hireStaff(world, 'stablehand', 2).ok).toBe(true);
    expect(borrowLoan(world).ok).toBe(true);

    const budget = getProjectedMonthlyBudget(world);
    expect(budget.boardingIncome).toBe(world.boardingContracts[0].monthlyFee);
    expect(budget.staffWages).toBe(world.staff[0].monthlyWage);
    expect(budget.loanInterest).toBe(200);
    expect(budget.estimatedFeed).toBeGreaterThan(0);
    expect(budget.totalRecurringExpenses).toBe(
      budget.staffWages + budget.loanInterest + budget.estimatedFeed
    );
    expect(budget.projectedNet).toBe(budget.boardingIncome - budget.totalRecurringExpenses);
  });

  it('recovers resting guests so they leave instead of occupying slots forever', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    world.estateOpen = false;
    const guest = spawnGuest(world);
    expect(guest).not.toBeNull();
    guest!.state = 'resting';
    guest!.path = [];
    guest!.activityTicksRemaining = 10;

    for (let i = 0; i < 6; i++) {
      stepGuests(world, 2);
    }
    expect(guest!.state).toBe('leaving');

    for (let i = 0; i < 120; i++) {
      stepGuests(world, 4);
    }
    expect(world.guests.length).toBe(0);
  });

  it('enforces mobile maxGuestsCap while scaling visitor revenue fairly', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    world.estateRating = 950;
    world.estateOpen = true;
    world.pricing.gateEntry = 10;

    // Step enough ticks to hit the mobile guest cap without exceeding it
    for (let i = 0; i < 600; i++) {
      stepGuests(world, 4, MOBILE_MAX_GUESTS);
    }
    expect(world.guests.length).toBeLessThanOrEqual(MOBILE_MAX_GUESTS);

    // Direct revenue scaling check on spawnGuest
    const cashBefore = world.cash;
    const scaled = spawnGuest(world, 1.8);
    expect(scaled).not.toBeNull();
    if (scaled!.archetype !== 'boarder_visitor') {
      expect(world.cash - cashBefore).toBe(18);
    }
  });

  it('Basic Field Board requires a pasture but not a barn stall, while Full Turnout requires both', () => {
    expect(BOARDING_TIER_DEFS.basic.label).toBe('Basic Field Board');
    expect(BOARDING_TIER_DEFS.basic.wantsPasture).toBe(true);
    expect(BOARDING_TIER_DEFS.basic.wantsStall).toBe(false);

    // 1. Barn stall only (no pasture) -> Basic Field Board should be rejected
    const barnOnlyWorld = createInitialWorld(24);
    applyTileTool(barnOnlyWorld, 'barn_floor', 10, 10);
    applyTileTool(barnOnlyWorld, 'barn_floor', 11, 10);
    applyEdgeTool(barnOnlyWorld, 'barn_wall', { orientation: 'h', x: 10, y: 10 });
    applyEdgeTool(barnOnlyWorld, 'barn_wall', { orientation: 'h', x: 11, y: 10 });
    applyEdgeTool(barnOnlyWorld, 'barn_door', { orientation: 'h', x: 10, y: 11 });
    applyEdgeTool(barnOnlyWorld, 'barn_wall', { orientation: 'h', x: 11, y: 11 });
    applyEdgeTool(barnOnlyWorld, 'barn_wall', { orientation: 'v', x: 10, y: 10 });
    applyEdgeTool(barnOnlyWorld, 'barn_wall', { orientation: 'v', x: 12, y: 10 });
    applyTileTool(barnOnlyWorld, 'obj_stall', 10, 10);
    refreshBoardingInquiries(barnOnlyWorld);
    const basicNoPasture = barnOnlyWorld.boardingInquiries.find((i) => i.tier === 'basic')!;
    expect(acceptBoardingInquiry(barnOnlyWorld, basicNoPasture.id).ok).toBe(false);

    // 2. Pasture only (0 barn stalls) -> Basic Field Board succeeds, Full Turnout rejected
    const pastureOnlyWorld = createInitialWorld(24);
    for (let x = 15; x <= 18; x++) {
      applyEdgeTool(pastureOnlyWorld, 'fence_wood', { orientation: 'h', x, y: 13 });
      applyEdgeTool(pastureOnlyWorld, x === 16 ? 'pasture_gate' : 'fence_wood', {
        orientation: 'h',
        x,
        y: 17,
      });
    }
    for (let y = 13; y <= 16; y++) {
      applyEdgeTool(pastureOnlyWorld, 'fence_wood', { orientation: 'v', x: 15, y });
      applyEdgeTool(pastureOnlyWorld, 'fence_wood', { orientation: 'v', x: 19, y });
    }
    expect(pastureOnlyWorld.pastures.length).toBe(1);
    expect(getAvailableStalls(pastureOnlyWorld).length).toBe(0);
    refreshBoardingInquiries(pastureOnlyWorld);

    const basicInq = pastureOnlyWorld.boardingInquiries.find((i) => i.tier === 'basic')!;
    const fullTurnoutInq = pastureOnlyWorld.boardingInquiries.find(
      (i) => i.tier === 'full_turnout'
    )!;
    expect(acceptBoardingInquiry(pastureOnlyWorld, fullTurnoutInq.id).ok).toBe(false);
    expect(acceptBoardingInquiry(pastureOnlyWorld, basicInq.id).ok).toBe(true);
    const boarded = pastureOnlyWorld.horses[0];
    expect(boarded.assignedStall).toBeNull();
    expect(boarded.assignedPastureId).toBe(pastureOnlyWorld.pastures[0].id);
    expect(
      pastureOnlyWorld.pastures[0].tiles.some(
        (t) => t.x === Math.floor(boarded.x) && t.y === Math.floor(boarded.y)
      )
    ).toBe(true);

    // 3. Estate with both barn stalls and pastures -> Basic Field Board does not consume a stall
    const fullWorld = createInitialWorld(28);
    setupFullFacilityEstate(fullWorld);
    const freeStallsBefore = getAvailableStalls(fullWorld).length;
    refreshBoardingInquiries(fullWorld);
    const basicFull = fullWorld.boardingInquiries.find((i) => i.tier === 'basic')!;
    expect(acceptBoardingInquiry(fullWorld, basicFull.id).ok).toBe(true);
    expect(getAvailableStalls(fullWorld).length).toBe(freeStallsBefore);
    expect(fullWorld.horses[0].assignedStall).toBeNull();
    expect(fullWorld.horses[0].assignedPastureId).not.toBeNull();
  });

  it('gives each boarder a small variation in happiness threshold that governs when they leave', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);

    // Sample several refreshes with deterministic RNG to confirm ±5% variation around tier base
    let seed = 17;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const basicThresholds = new Set<number>();
    for (let r = 0; r < 12; r++) {
      refreshBoardingInquiries(world, seededRng);
      for (const inq of world.boardingInquiries) {
        const base = BOARDING_TIER_DEFS[inq.tier].minHappiness;
        expect(inq.minHappiness).toBeGreaterThanOrEqual(base - 5);
        expect(inq.minHappiness).toBeLessThanOrEqual(base + 5);
        if (inq.tier === 'basic') basicThresholds.add(inq.minHappiness);
      }
    }
    expect(basicThresholds.size).toBeGreaterThanOrEqual(3);

    // Accept two Basic Field Board inquiries with distinct thresholds (50% vs 60%)
    refreshBoardingInquiries(world, seededRng);
    const basics = world.boardingInquiries.filter((i) => i.tier === 'basic');
    expect(basics.length).toBeGreaterThanOrEqual(2);
    basics[0].minHappiness = 50; // easygoing: leaves below 40%
    basics[1].minHappiness = 60; // particular: leaves below 50%

    expect(acceptBoardingInquiry(world, basics[0].id).ok).toBe(true);
    expect(acceptBoardingInquiry(world, basics[1].id).ok).toBe(true);
    expect(world.boardingContracts[0].minHappiness).toBe(50);
    expect(world.boardingContracts[1].minHappiness).toBe(60);

    // At 45% happiness, the particular owner (60% min) leaves after 4 days while the easygoing owner (50% min) stays!
    for (const h of world.horses) {
      h.needs.happiness = 45;
      h.condition = 'healthy';
    }
    for (let d = 0; d < 4; d++) {
      stepBoardingContractsDaily(world);
    }
    expect(world.boardingContracts.length).toBe(1);
    expect(world.boardingContracts[0].minHappiness).toBe(50);
  });

  it('passively rotates Horse Market (every 2d) and Boarding Inquiries (every 3d) and charges for immediate refresh', () => {
    const world = createInitialWorld(24, 'meadow', 321);
    refreshHorseMarket(world);
    refreshBoardingInquiries(world);
    const initialMarketIds = world.market.map((l) => l.id);
    const initialInquiryIds = world.boardingInquiries.map((i) => i.id);

    // Advance 2 full in-game days -> Horse Market passively rotates 2 oldest listings, Boarding stays unchanged
    world.clock.speed = 4;
    const ticksPerDayAt4x = Math.ceil(TICKS_PER_DAY / 4);
    for (let t = 0; t < ticksPerDayAt4x * 2; t++) {
      stepSimulation(world);
    }
    expect(world.totalDaysElapsed).toBe(2);
    expect(world.market.length).toBe(7);
    expect(world.market.map((l) => l.id)).not.toEqual(initialMarketIds);
    // Newer 5 listings preserved while 2 oldest rotated out
    expect(world.market.slice(0, 5).map((l) => l.id)).toEqual(initialMarketIds.slice(2));
    expect(world.boardingInquiries.map((i) => i.id)).toEqual(initialInquiryIds);

    // Advance 1 more day (day 3) -> Prospective Boarding Inquiries passively rotate!
    for (let t = 0; t < ticksPerDayAt4x; t++) {
      stepSimulation(world);
    }
    expect(world.totalDaysElapsed).toBe(3);
    expect(world.boardingInquiries.length).toBe(4);
    expect(world.boardingInquiries.map((i) => i.id)).not.toEqual(initialInquiryIds);
    expect(world.boardingInquiries.slice(0, 2).map((i) => i.id)).toEqual(initialInquiryIds.slice(2));

    // Paid immediate refreshes charge exact fees and replace all listings/inquiries immediately
    const cashBeforeMarket = world.cash;
    const prevMarketIds = new Set(world.market.map((l) => l.id));
    expect(manualRefreshMarket(world).ok).toBe(true);
    expect(world.cash).toBe(cashBeforeMarket - MARKET_REFRESH_COST);
    expect(world.market.every((l) => !prevMarketIds.has(l.id))).toBe(true);

    const cashBeforeBoarding = world.cash;
    const prevInquiryIds = new Set(world.boardingInquiries.map((i) => i.id));
    expect(manualRefreshBoardingInquiries(world).ok).toBe(true);
    expect(world.cash).toBe(cashBeforeBoarding - BOARDING_REFRESH_COST);
    expect(world.boardingInquiries.every((i) => !prevInquiryIds.has(i.id))).toBe(true);

    // Insufficient funds blocks paid refreshes cleanly
    world.cash = 50;
    expect(manualRefreshMarket(world).ok).toBe(false);
    expect(manualRefreshBoardingInquiries(world).ok).toBe(false);
  });

  it('scales Reputation up to 999,999 with Prestige Tiers and locks boarding fees by Prestige Tier', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);

    expect(getPrestigeTier(200).id).toBe('local');
    expect(getPrestigeTier(750).id).toBe('established');
    expect(getPrestigeTier(1200).id).toBe('renowned');
    expect(getPrestigeTier(1800).id).toBe('premier');
    expect(getPrestigeTier(5000).id).toBe('legendary');

    // Reputation can rise well past 999 up to MAX_REPUTATION (999,999)
    world.reputationModifier = 2000;
    const highRep = recomputeEstateRating(world);
    expect(highRep).toBeGreaterThan(2000);
    expect(highRep).toBeLessThanOrEqual(MAX_REPUTATION);

    world.reputationModifier = 2_000_000;
    expect(recomputeEstateRating(world)).toBe(MAX_REPUTATION);

    // Boarding fee scales by Prestige Tier at inquiry time
    world.reputationModifier = -300;
    recomputeEstateRating(world);
    const localFeeRng = () => 0.5;
    refreshBoardingInquiries(world, localFeeRng);
    const localBasic = world.boardingInquiries.find((i) => i.tier === 'basic')!;
    expect(localBasic.signedPrestigeTier).toBe('local');

    world.reputationModifier = 3000;
    recomputeEstateRating(world);
    refreshBoardingInquiries(world, localFeeRng);
    const legendaryBasic = world.boardingInquiries.find((i) => i.tier === 'basic')!;
    expect(legendaryBasic.signedPrestigeTier).toBe('legendary');
    expect(legendaryBasic.monthlyFee).toBeGreaterThan(localBasic.monthlyFee * 1.8);
  });

  it('records parting thought & reputation loss on boarder neglect or early cancel, and handles 25% pasture stall-rest triage', () => {
    const world = createInitialWorld(28);
    setupFullFacilityEstate(world);
    refreshBoardingInquiries(world, () => 0.5);

    // 1. Accept a Full Turnout boarder and cancel early -> -15 Reputation & departure recorded
    const ftInq = world.boardingInquiries.find((i) => i.tier === 'full_turnout')!;
    expect(acceptBoardingInquiry(world, ftInq.id).ok).toBe(true);
    const repBeforeCancel = world.estateRating;
    const contractId = world.boardingContracts[0].id;
    expect(cancelBoardingContract(world, contractId, false).ok).toBe(true);
    expect(world.reputationModifier).toBe(-15);
    expect(world.estateRating).toBeLessThan(repBeforeCancel);
    expect(world.recentBoarderDepartures?.length).toBe(1);

    // 2. Accept a Premium Sport boarder without Alfalfa -> owner departs with Alfalfa parting thought & -40 Rep
    const psInq = world.boardingInquiries.find((i) => i.tier === 'premium_sport')!;
    expect(acceptBoardingInquiry(world, psInq.id).ok).toBe(true);
    const psHorse = world.horses.find((h) => h.id === world.boardingContracts[0].horseId)!;
    psHorse.feedPlanOverride = { forage: 'grass_hay', grain: 'none', supplements: [] };
    psHorse.needs.happiness = 90;
    for (let d = 0; d < 4; d++) {
      stepBoardingContractsDaily(world);
    }
    expect(world.boardingContracts.length).toBe(0);
    expect(world.recentBoarderDepartures?.[0]?.reputationDelta).toBe(-40);
    expect(world.recentBoarderDepartures?.[0]?.thought.toLowerCase()).toContain('alfalfa');

    // 3. Owned pasture-only horse needing stall rest when ALL stalls are full recovers at 25% speed (4 days per 1 rest day)
    refreshHorseMarket(world);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    expect(getAvailableStalls(world).length).toBe(0);
    // Keep one stalled horse stall-only so the pasture has an open slot for a 3rd pasture-only horse
    world.horses[0].assignedPastureId = null;

    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    const fieldHorse = world.horses.find((h) => h.assignedStall === null)!;
    fieldHorse.restDaysRemaining = 2;
    fieldHorse.condition = 'healthy';
    fieldHorse.stallRestProgress = 0;

    // Advance 3 days -> 3 * 0.25 = 0.75 progress -> still 2 rest days remaining!
    world.clock.speed = 4;
    const ticksPerDay = Math.ceil(TICKS_PER_DAY / 4);
    for (let d = 0; d < 3; d++) {
      for (let t = 0; t < ticksPerDay; t++) stepSimulation(world);
    }
    expect(fieldHorse.restDaysRemaining).toBe(2);

    // Day 4 completes 1.00 progress -> drops to 1 rest day!
    for (let t = 0; t < ticksPerDay; t++) stepSimulation(world);
    expect(fieldHorse.restDaysRemaining).toBe(1);

    // 1-click Swap Healthy Horse to Pasture gives fieldHorse a tempRecoveryStall for full 100% recovery speed!
    expect(swapHealthyHorseForRecovery(world, fieldHorse.id).ok).toBe(true);
    expect(fieldHorse.tempRecoveryStall).not.toBeNull();
    for (let t = 0; t < ticksPerDay; t++) stepSimulation(world);
    expect(fieldHorse.restDaysRemaining).toBe(0);
    expect(fieldHorse.tempRecoveryStall).toBeNull();
  });
});

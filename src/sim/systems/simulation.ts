import { TICKS_PER_DAY } from '../config';
import { createDefaultStudDirectory, stepBreedingAndAgingDaily } from '../entities/breeding';
import { stepGuests } from '../entities/guestSim';
import { refreshHorseMarket, stepHorses } from '../entities/horseSim';
import { processMonthlyPayroll, stepStaff } from '../entities/staffSim';
import { evaluateScenarioProgress } from '../persistence/scenarios';
import type { WorldState } from '../types';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import {
  processMonthEndFinances,
  refreshBoardingInquiries,
  rollDailyWeather,
  stepBoardingContractsDaily,
} from './economy';
import { stepMaintenance } from './maintenance';
import { stepTestRiders } from './testRiders';

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export interface StepSimulationOptions {
  maxGuestsCap?: number;
}

/**
 * Advance the deterministic simulation by 1 tick (10 Hz base rate).
 */
export function stepSimulation(world: WorldState, opts?: StepSimulationOptions): void {
  // Ensure market & boarding inquiries are always populated on fresh worlds
  if (world.market.length === 0) {
    refreshHorseMarket(world);
  }
  if (!world.boardingInquiries || world.boardingInquiries.length === 0) {
    refreshBoardingInquiries(world);
  }
  if (!world.studDirectory || world.studDirectory.length === 0) {
    world.studDirectory = createDefaultStudDirectory();
  }

  if (world.clock.speed === 0) return;

  // Sub-step 8x as two 4x passes so path-following entities move smoothly at true 8x speed
  const subSteps = world.clock.speed > 4 ? Math.ceil(world.clock.speed / 4) : 1;
  const stepFactor = world.clock.speed / subSteps;

  for (let sub = 0; sub < subSteps; sub++) {
    stepMaintenance(world, stepFactor);
    stepHorses(world, stepFactor);
    stepStaff(world, stepFactor);
    stepTestRiders(world, stepFactor);
    stepGuests(world, stepFactor, opts?.maxGuestsCap);

    world.clock.tickInDay += stepFactor;
    if (world.clock.tickInDay >= TICKS_PER_DAY) {
      world.clock.tickInDay -= TICKS_PER_DAY;
      world.clock.day += 1;
      world.totalDaysElapsed += 1;
      // Reset daily treat counter, tick stall rest & rider recovery, roll daily weather & evaluate boarding contracts
      for (const h of world.horses) {
        h.treatsToday = 0;
        if ((h.restDaysRemaining ?? 0) > 0 && h.condition === 'healthy') {
          h.restDaysRemaining = Math.max(0, (h.restDaysRemaining ?? 0) - 1);
          if (h.restDaysRemaining === 0) {
            pushNews(
              world,
              `✅ ${h.name} completed stall rest and is cleared to return to work!`,
              'good'
            );
          }
        }
      }
      for (const s of world.staff) {
        if ((s.restDaysRemaining ?? 0) > 0) {
          s.restDaysRemaining = Math.max(0, (s.restDaysRemaining ?? 0) - 1);
          if (s.restDaysRemaining === 0) {
            pushNews(world, `✅ ${s.name} has recovered from their tumble and is back on duty!`, 'good');
          }
        }
      }
      rollDailyWeather(world);
      stepBoardingContractsDaily(world);
      stepBreedingAndAgingDaily(world);
      evaluateScenarioProgress(world);

      // Weekly horse market & boarding inquiry rotation
      if (world.totalDaysElapsed - world.lastMarketRefreshDay >= 7) {
        refreshHorseMarket(world);
        refreshBoardingInquiries(world);
        pushNews(world, 'Weekly Horse Market & Boarding Inquiries refreshed.', 'info');
      }

      const maxDays = DAYS_IN_MONTH[(world.clock.month - 1) % 12];
      if (world.clock.day > maxDays) {
        world.clock.day = 1;
        world.clock.month += 1;
        if (world.clock.month > 12) {
          world.clock.month = 1;
          world.clock.year += 1;
        }
        processMonthlyPayroll(world);
        processMonthEndFinances(world);
      }

      recomputeEstateRating(world);
    }
  }
}

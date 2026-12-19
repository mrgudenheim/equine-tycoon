import { getTrainerMaxLessonsPerDay, TICKS_PER_DAY } from '../config';
import {
  createDefaultStudDirectory,
  stepBreedingAndAgingDaily,
  stepPastureHerdDynamicsDaily,
} from '../entities/breeding';
import { stepGuests } from '../entities/guestSim';
import {
  MARKET_PASSIVE_INTERVAL_DAYS,
  refreshHorseMarket,
  rotateHorseMarketPassive,
  stepHorses,
} from '../entities/horseSim';
import { processMonthlyPayroll, stepStaff } from '../entities/staffSim';
import { evaluateScenarioProgress } from '../persistence/scenarios';
import type { WorldState } from '../types';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import {
  BOARDING_PASSIVE_INTERVAL_DAYS,
  processMonthEndFinances,
  refreshBoardingInquiries,
  rollDailyWeather,
  rotateBoardingInquiriesPassive,
  stepBoardingContractsDaily,
} from './economy';
import { stepMaintenance } from './maintenance';
import { stepTestRiders } from './testRiders';
import { stepWorldEventsDaily } from './worldEvents';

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
          const hasStallForRest = Boolean(h.assignedStall || h.tempRecoveryStall);
          if (hasStallForRest) {
            h.restDaysRemaining = Math.max(0, (h.restDaysRemaining ?? 0) - 1);
            h.stallRestProgress = 0;
          } else {
            // Field-boarded / full-stalls triage: recovery proceeds at 25% speed without a stall
            const prog = (h.stallRestProgress ?? 0) + 0.25;
            if (prog >= 1) {
              h.restDaysRemaining = Math.max(0, (h.restDaysRemaining ?? 0) - 1);
              h.stallRestProgress = prog - 1;
            } else {
              h.stallRestProgress = prog;
            }
          }
          if (h.restDaysRemaining === 0) {
            h.tempRecoveryStall = null;
            h.stallRestProgress = 0;
            pushNews(
              world,
              `✅ ${h.name} completed stall rest and is cleared to return to work!`,
              'good'
            );
          }
        } else if (h.condition === 'healthy' && (h.restDaysRemaining ?? 0) === 0) {
          if (h.tempRecoveryStall) h.tempRecoveryStall = null;
          if (h.stallRestProgress) h.stallRestProgress = 0;
        }
      }
      for (const s of world.staff) {
        if (s.role === 'trainer') {
          s.lessonsToday = 0;
          s.maxLessonsPerDay = getTrainerMaxLessonsPerDay(s.skill);
        }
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
      stepPastureHerdDynamicsDaily(world);
      stepWorldEventsDaily(world);
      evaluateScenarioProgress(world);

      // Passive horse market rotation (every 2 days) & boarding inquiry rotation (every 3 days)
      if (world.totalDaysElapsed - world.lastMarketRefreshDay >= MARKET_PASSIVE_INTERVAL_DAYS) {
        const added = rotateHorseMarketPassive(world);
        pushNews(
          world,
          `${added} fresh horse${added === 1 ? '' : 's'} arrived at the regional Horse Market.`,
          'info'
        );
      }
      if (
        world.totalDaysElapsed - (world.lastBoardingRefreshDay ?? 0) >=
        BOARDING_PASSIVE_INTERVAL_DAYS
      ) {
        const added = rotateBoardingInquiriesPassive(world);
        pushNews(
          world,
          `${added} new prospective boarding inquir${added === 1 ? 'y' : 'ies'} arrived at the office.`,
          'info'
        );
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

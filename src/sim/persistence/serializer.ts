import {
  BOARDING_TIER_DEFS,
  DEFAULT_FEED_PLAN,
  DEFAULT_GROUNDSKEEPER_DUTIES,
  DEFAULT_PRICING,
} from '../config';
import { createDefaultStudDirectory } from '../entities/breeding';
import { refreshHorseMarket, validateHorseAssignments } from '../entities/horseSim';
import { createEmptyLedger, refreshBoardingInquiries } from '../systems/economy';
import type { WorldState } from '../types';
import { recomputeArenas } from '../world/arenaBuilder';
import { recomputeBarns } from '../world/barnBuilder';
import { recomputeEstateRating } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import { recomputeRaceTrackRatings } from '../world/raceTrackBuilder';
import { recomputeCrossCountry, recomputeTrails } from '../world/trailAndXcBuilder';

export const SAVE_STORAGE_KEY = 'equine_tycoon_save_v1';

export function serializeWorld(world: WorldState): string {
  return JSON.stringify(world);
}

export function deserializeWorld(json: string): WorldState {
  const parsed = JSON.parse(json) as WorldState;
  if (
    !parsed ||
    typeof parsed.size !== 'number' ||
    !Array.isArray(parsed.tiles) ||
    !Array.isArray(parsed.heights) ||
    !Array.isArray(parsed.hEdges) ||
    !Array.isArray(parsed.vEdges)
  ) {
    throw new Error('Invalid Equine Tycoon save data');
  }
  // Backward-compatible hydration for Phase 1/2 saves
  if (!Array.isArray(parsed.horses)) parsed.horses = [];
  if (!Array.isArray(parsed.market)) parsed.market = [];
  if (!Array.isArray(parsed.staff)) parsed.staff = [];
  if (!Array.isArray(parsed.arenas)) parsed.arenas = [];
  if (!Array.isArray(parsed.trails)) parsed.trails = [];
  if (!Array.isArray(parsed.xcCourses)) parsed.xcCourses = [];
  if (!Array.isArray(parsed.raceTracks)) parsed.raceTracks = [];
  if (!Array.isArray(parsed.testRiders)) parsed.testRiders = [];
  if (!Array.isArray(parsed.guests)) parsed.guests = [];
  if (!Array.isArray(parsed.boardingContracts)) parsed.boardingContracts = [];
  if (!Array.isArray(parsed.boardingInquiries)) {
    parsed.boardingInquiries = [];
    refreshBoardingInquiries(parsed);
  } else {
    for (const inq of parsed.boardingInquiries) {
      if (inq.tier === 'basic' && typeof inq.notes === 'string' && inq.notes.includes('bedded stall')) {
        inq.notes = BOARDING_TIER_DEFS.basic.summary;
      }
      if (typeof inq.minHappiness !== 'number') {
        inq.minHappiness = BOARDING_TIER_DEFS[inq.tier]?.minHappiness ?? 55;
      }
    }
  }
  if (!parsed.weather) parsed.weather = 'sunny';
  if (typeof parsed.estateOpen !== 'boolean') parsed.estateOpen = true;
  if (!parsed.pricing) parsed.pricing = { ...DEFAULT_PRICING };
  if (typeof parsed.loanBalance !== 'number') parsed.loanBalance = 0;
  if (!parsed.currentLedger) {
    parsed.currentLedger = createEmptyLedger(parsed.clock.month, parsed.clock.year);
  }
  if (!Array.isArray(parsed.ledgerHistory)) parsed.ledgerHistory = [];
  if (!Array.isArray(parsed.studDirectory) || parsed.studDirectory.length === 0) {
    parsed.studDirectory = createDefaultStudDirectory();
  }
  if (!Array.isArray(parsed.competitionHistory)) parsed.competitionHistory = [];
  if (typeof parsed.foalsBredCount !== 'number') parsed.foalsBredCount = 0;
  if (!parsed.scenarioId) parsed.scenarioId = 'riding_school';
  if (typeof parsed.scenarioCompleted !== 'boolean') parsed.scenarioCompleted = false;
  if (!parsed.biome) parsed.biome = 'meadow';
  if (!Array.isArray(parsed.hEdgeDurability)) {
    parsed.hEdgeDurability = Array.from({ length: parsed.size + 1 }, () =>
      Array.from({ length: parsed.size }, () => 100)
    );
  }
  if (!Array.isArray(parsed.vEdgeDurability)) {
    parsed.vEdgeDurability = Array.from({ length: parsed.size }, () =>
      Array.from({ length: parsed.size + 1 }, () => 100)
    );
  }
  for (const s of parsed.staff) {
    if ((s.role as string) === 'caretaker') {
      s.role = 'stablehand';
    }
    if (s.role === 'groundskeeper' && !s.duties) {
      s.duties = { ...DEFAULT_GROUNDSKEEPER_DUTIES };
    }
  }
  if (!parsed.feedInventory) {
    parsed.feedInventory = {
      grass_hay: 40,
      alfalfa: 15,
      grain: 15,
      treats: 20,
      autoRestock: true,
    };
  }
  if (!parsed.estateDefaultFeedPlan) {
    parsed.estateDefaultFeedPlan = {
      forage: DEFAULT_FEED_PLAN.forage,
      grain: DEFAULT_FEED_PLAN.grain,
      supplements: [...DEFAULT_FEED_PLAN.supplements],
    };
  }
  for (const h of parsed.horses) {
    if (h.feedPlanOverride === undefined) h.feedPlanOverride = null;
    if (typeof h.bond !== 'number') h.bond = 15;
    if (typeof h.effectiveTemperament !== 'number') h.effectiveTemperament = h.stats.temperament;
    if (typeof h.treatsToday !== 'number') h.treatsToday = 0;
    if (typeof h.lastTreatDayTick !== 'number') h.lastTreatDayTick = -999;
    if (!Array.isArray(h.ribbons)) h.ribbons = [];
    if (h.leadByStaffId && !parsed.staff.some((s) => s.id === h.leadByStaffId)) {
      h.leadByStaffId = null;
    }
  }
  if (typeof parsed.totalDaysElapsed !== 'number') parsed.totalDaysElapsed = 0;
  if (typeof parsed.lastMarketRefreshDay !== 'number') parsed.lastMarketRefreshDay = 0;
  if (typeof parsed.lastBoardingRefreshDay !== 'number') {
    parsed.lastBoardingRefreshDay = parsed.lastMarketRefreshDay;
  }
  if (parsed.market.length === 0) refreshHorseMarket(parsed);

  // Re-verify derived facility caches on load
  recomputeBarns(parsed);
  recomputePastures(parsed);
  recomputeArenas(parsed);
  recomputeTrails(parsed);
  recomputeCrossCountry(parsed);
  recomputeRaceTrackRatings(parsed);
  validateHorseAssignments(parsed);
  recomputeEstateRating(parsed);
  return parsed;
}

export function saveWorldToLocalStorage(world: WorldState): boolean {
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, serializeWorld(world));
    return true;
  } catch {
    return false;
  }
}

export function loadWorldFromLocalStorage(): WorldState | null {
  try {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return deserializeWorld(raw);
  } catch {
    return null;
  }
}

export function hasSavedWorld(): boolean {
  try {
    return localStorage.getItem(SAVE_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

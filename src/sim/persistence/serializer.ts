import {
  BOARDING_TIER_DEFS,
  DEFAULT_FEED_PLAN,
  DEFAULT_GROUNDSKEEPER_DUTIES,
  DEFAULT_PRICING,
  DEFAULT_STABLEHAND_DUTIES,
  DEFAULT_TRAINER_DUTIES,
  getTrainerMaxLessonsPerDay,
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
const SAVE_SLOT_INDEX_KEY = 'equine_tycoon_save_slots_v2';
const SAVE_SLOT_DATA_PREFIX = 'equine_tycoon_slot_data_';

export type SaveSlotId = 'autosave' | 'slot_1' | 'slot_2' | 'slot_3' | 'slot_4' | 'slot_5';

export const MANUAL_SAVE_SLOT_IDS: SaveSlotId[] = [
  'slot_1',
  'slot_2',
  'slot_3',
  'slot_4',
  'slot_5',
];

export interface SaveSlotMeta {
  id: SaveSlotId;
  name: string;
  estateName?: string;
  savedAt: number;
  biome: string;
  scenarioId: string;
  dateLabel: string;
  cash: number;
  horseCount: number;
  reputation: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function readSlotIndex(): Partial<Record<SaveSlotId, SaveSlotMeta>> {
  try {
    const raw = localStorage.getItem(SAVE_SLOT_INDEX_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<SaveSlotId, SaveSlotMeta>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSlotIndex(index: Partial<Record<SaveSlotId, SaveSlotMeta>>): void {
  try {
    localStorage.setItem(SAVE_SLOT_INDEX_KEY, JSON.stringify(index));
  } catch {
    // Ignore storage quota errors
  }
}

function buildSlotMeta(slotId: SaveSlotId, world: WorldState, customName?: string): SaveSlotMeta {
  const m = SHORT_MONTHS[((world.clock?.month ?? 1) - 1) % 12];
  const defaultName =
    slotId === 'autosave'
      ? 'Autosave'
      : `Estate Slot ${slotId.replace('slot_', '')}`;
  return {
    id: slotId,
    name: (customName && customName.trim()) || defaultName,
    estateName: world.estateName ?? 'Equine Estate',
    savedAt: Date.now(),
    biome: world.biome ?? 'meadow',
    scenarioId: world.scenarioId ?? 'riding_school',
    dateLabel: `${m} ${world.clock?.day ?? 1}, Yr ${world.clock?.year ?? 1}`,
    cash: Math.round(world.cash ?? 0),
    horseCount: world.horses?.length ?? 0,
    reputation: Math.round(world.estateRating ?? 0),
  };
}

/** One-time transparent migration of legacy single-key saves into slot_1. */
function migrateLegacySaveIfNeeded(): void {
  try {
    const legacy = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!legacy) return;
    const index = readSlotIndex();
    if (index.slot_1 || localStorage.getItem(`${SAVE_SLOT_DATA_PREFIX}slot_1`)) return;
    const w = deserializeWorld(legacy);
    localStorage.setItem(`${SAVE_SLOT_DATA_PREFIX}slot_1`, legacy);
    index.slot_1 = buildSlotMeta('slot_1', w, 'Estate Slot 1');
    writeSlotIndex(index);
  } catch {
    // Ignore malformed legacy save
  }
}

export function listSaveSlots(): SaveSlotMeta[] {
  migrateLegacySaveIfNeeded();
  const index = readSlotIndex();
  const ordered: SaveSlotId[] = ['autosave', ...MANUAL_SAVE_SLOT_IDS];
  const result: SaveSlotMeta[] = [];
  for (const id of ordered) {
    const meta = index[id];
    if (meta) result.push(meta);
  }
  return result;
}

export function saveWorldToSlot(
  slotId: SaveSlotId,
  world: WorldState,
  customName?: string
): boolean {
  try {
    const data = serializeWorld(world);
    localStorage.setItem(`${SAVE_SLOT_DATA_PREFIX}${slotId}`, data);
    const index = readSlotIndex();
    const existingName = index[slotId]?.name;
    index[slotId] = buildSlotMeta(
      slotId,
      world,
      customName ?? (slotId === 'autosave' ? 'Autosave' : existingName)
    );
    writeSlotIndex(index);
    // Keep legacy key synced for backward compatibility
    localStorage.setItem(SAVE_STORAGE_KEY, data);
    return true;
  } catch {
    return false;
  }
}

export function loadWorldFromSlot(slotId: SaveSlotId): WorldState | null {
  try {
    migrateLegacySaveIfNeeded();
    const raw = localStorage.getItem(`${SAVE_SLOT_DATA_PREFIX}${slotId}`);
    if (!raw) return null;
    return deserializeWorld(raw);
  } catch {
    return null;
  }
}

export function deleteSaveSlot(slotId: SaveSlotId): void {
  try {
    localStorage.removeItem(`${SAVE_SLOT_DATA_PREFIX}${slotId}`);
    const index = readSlotIndex();
    delete index[slotId];
    writeSlotIndex(index);
  } catch {
    // Ignore storage errors
  }
}

export function renameSaveSlot(slotId: SaveSlotId, name: string): void {
  if (slotId === 'autosave') return;
  const trimmed = name.trim().slice(0, 32);
  if (!trimmed) return;
  const index = readSlotIndex();
  if (!index[slotId]) return;
  index[slotId] = { ...index[slotId]!, name: trimmed };
  writeSlotIndex(index);
}

export function loadMostRecentWorldWithSlot(): { world: WorldState; slotId: SaveSlotId } | null {
  migrateLegacySaveIfNeeded();
  const slots = listSaveSlots();
  if (slots.length > 0) {
    slots.sort((a, b) => b.savedAt - a.savedAt);
    for (const s of slots) {
      const w = loadWorldFromSlot(s.id);
      if (w) return { world: w, slotId: s.id };
    }
  }
  const legacy = loadWorldFromLocalStorage();
  return legacy ? { world: legacy, slotId: 'slot_1' } : null;
}

export function loadMostRecentWorld(): WorldState | null {
  return loadMostRecentWorldWithSlot()?.world ?? null;
}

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
    if (s.role === 'stablehand' && !s.stablehandDuties) {
      s.stablehandDuties = { ...DEFAULT_STABLEHAND_DUTIES };
    }
    if (s.role === 'trainer') {
      if (!s.trainerDuties) s.trainerDuties = { ...DEFAULT_TRAINER_DUTIES };
      if (typeof s.lessonsToday !== 'number') s.lessonsToday = 0;
      s.maxLessonsPerDay = getTrainerMaxLessonsPerDay(s.skill);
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
  if (typeof parsed.reputationModifier !== 'number') parsed.reputationModifier = 0;
  if (!Array.isArray(parsed.recentBoarderDepartures)) parsed.recentBoarderDepartures = [];
  if (!Array.isArray(parsed.activeBuffs)) parsed.activeBuffs = [];
  if (!Array.isArray(parsed.permanentPerks)) parsed.permanentPerks = [];
  if (typeof parsed.lastWorldEventDay !== 'number') parsed.lastWorldEventDay = 0;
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
    return listSaveSlots().length > 0 || localStorage.getItem(SAVE_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

import {
  DEFAULT_GROUNDSKEEPER_DUTIES,
  FORAGE_DEFS,
  GRAIN_DEFS,
  SHOE_DEFS,
  STAFF_ROLE_DEFS,
  STAFF_ZONE_PALETTE,
  TICKS_PER_DAY,
} from '../config';
import type {
  ActionResult,
  EdgeCoord,
  GroundskeeperDuties,
  Horse,
  Rotation,
  StaffMember,
  StaffRole,
  StaffTask,
  TileCoord,
  WorldState,
} from '../types';
import { recordExpense } from '../systems/economy';
import { canTileGrowGrass, groundskeeperHasTractor } from '../systems/maintenance';
import { consumeFeedForHorse, resolveHorseFeedPlan } from '../systems/nutrition';
import { findPath, isPathBlockingObject } from '../systems/pathfinding';
import { recomputeArenas } from '../world/arenaBuilder';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import {
  findBarnAtTile,
  hasCleanEstateTack,
  hasCleanTackForHorse,
  recomputeBarns,
  wearBarnTack,
} from '../world/barnBuilder';
import { recomputePastures } from '../world/pastureBuilder';
import { recomputeRaceTrackRatings } from '../world/raceTrackBuilder';
import {
  getAdjacentTilesOfEdge,
  getEdgeDurability,
  isInBounds,
  isTileCliff,
  setEdgeDurability,
} from '../world/tileGrid';

const STAFF_FIRST_NAMES = [
  'Clara', 'owen', 'Hannah', 'Liam', 'Nora', 'Caleb', 'Tessa', 'Miles',
  'Maren', 'Sam', 'Elena', 'Wyatt', 'Freya', 'Isaac', 'Rowan', 'Maeve',
].map((n) => n[0].toUpperCase() + n.slice(1));

const STAFF_LAST_NAMES = [
  'Brooks', 'Halloway', 'Reed', 'Mercer', 'Sutton', 'Whitaker',
  'Callahan', 'Alder', 'Foster', 'Bramwell', 'Vance', 'Harlow',
];

function generateStaffName(world: WorldState): string {
  const f = STAFF_FIRST_NAMES[(world.nextId * 7 + world.staff.length * 3) % STAFF_FIRST_NAMES.length];
  const l = STAFF_LAST_NAMES[(world.nextId * 11 + world.staff.length * 5) % STAFF_LAST_NAMES.length];
  return `${f} ${l}`;
}

export function hireStaff(
  world: WorldState,
  role: StaffRole,
  skill = 2
): ActionResult {
  const def = STAFF_ROLE_DEFS[role];
  const clampedSkill = Math.max(1, Math.min(5, Math.round(skill)));
  const cost = Math.round(def.hireCost * (0.75 + clampedSkill * 0.25));
  if (world.cash < cost) {
    return { ok: false, cost, reason: 'Insufficient funds' };
  }

  world.cash -= cost;
  const midX = Math.floor(world.size / 2);
  const spawnY = Math.max(1, world.size - 3);
  const wage = Math.round(def.baseMonthlyWage * (0.8 + clampedSkill * 0.2));
  const zoneColor = STAFF_ZONE_PALETTE[world.staff.length % STAFF_ZONE_PALETTE.length];

  const member: StaffMember = {
    id: `staff_${world.nextId++}`,
    name: generateStaffName(world),
    role,
    skill: clampedSkill,
    monthlyWage: wage,
    energy: 100,
    x: midX + 0.5,
    y: spawnY + 0.5,
    facing: 0,
    path: [],
    currentTask: null,
    tasksCompleted: 0,
    workZone: [],
    zoneColor,
    animPhase: 0,
    activityLog: [`Hired as ${def.label} (Skill ${clampedSkill})`],
    duties: role === 'groundskeeper' ? { ...DEFAULT_GROUNDSKEEPER_DUTIES } : undefined,
  };

  world.staff.push(member);
  recomputeEstateRating(world);
  pushNews(
    world,
    `Hired ${member.name} (${def.label}, Skill ${clampedSkill}) for $${cost}.`,
    'good'
  );
  return { ok: true, cost };
}

export function fireStaff(world: WorldState, staffId: string): ActionResult {
  const idx = world.staff.findIndex((s) => s.id === staffId);
  if (idx === -1) return { ok: false, cost: 0, reason: 'Staff member not found' };
  const [removed] = world.staff.splice(idx, 1);
  // Release any horse currently being led by this staff member
  for (const h of world.horses) {
    if (h.leadByStaffId === staffId) {
      h.leadByStaffId = null;
    }
  }
  recomputeEstateRating(world);
  pushNews(world, `${removed.name} left your employ.`, 'info');
  return { ok: true, cost: 0 };
}

export function paintStaffZoneTile(
  world: WorldState,
  staffId: string,
  x: number,
  y: number,
  mode: 'add' | 'remove' = 'add'
): boolean {
  if (!isInBounds(x, y, world.size)) return false;
  const member = world.staff.find((s) => s.id === staffId);
  if (!member) return false;
  const key = `${x},${y}`;
  const has = member.workZone.includes(key);
  if (mode === 'add' && !has) {
    member.workZone.push(key);
    return true;
  }
  if (mode === 'remove' && has) {
    member.workZone = member.workZone.filter((k) => k !== key);
    return true;
  }
  return false;
}

export function paintStaffZoneRect(
  world: WorldState,
  staffId: string,
  start: TileCoord,
  end: TileCoord,
  mode: 'add' | 'remove' = 'add'
): number {
  const member = world.staff.find((s) => s.id === staffId);
  if (!member) return 0;
  const minX = Math.max(0, Math.min(start.x, end.x));
  const maxX = Math.min(world.size - 1, Math.max(start.x, end.x));
  const minY = Math.max(0, Math.min(start.y, end.y));
  const maxY = Math.min(world.size - 1, Math.max(start.y, end.y));

  const zoneSet = new Set(member.workZone);
  let changed = 0;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const key = `${x},${y}`;
      if (mode === 'add') {
        if (!zoneSet.has(key)) {
          zoneSet.add(key);
          changed++;
        }
      } else if (zoneSet.has(key)) {
        zoneSet.delete(key);
        changed++;
      }
    }
  }

  if (changed > 0) {
    member.workZone = Array.from(zoneSet);
  }
  return changed;
}

export function clearStaffZone(world: WorldState, staffId: string): void {
  const member = world.staff.find((s) => s.id === staffId);
  if (member) member.workZone = [];
}

export function setGroundskeeperDuty(
  world: WorldState,
  staffId: string,
  duty: keyof GroundskeeperDuties,
  enabled: boolean
): void {
  const member = world.staff.find((s) => s.id === staffId);
  if (!member || member.role !== 'groundskeeper') return;
  if (!member.duties) member.duties = { ...DEFAULT_GROUNDSKEEPER_DUTIES };
  member.duties[duty] = enabled;
}

export const STAFF_XP_PER_LEVEL: Record<number, number> = {
  1: 15,
  2: 25,
  3: 40,
  4: 60,
};

export function getStaffSkillProgress(member: StaffMember): {
  current: number;
  needed: number;
  isMax: boolean;
} {
  if (member.skill >= 5) {
    return { current: 0, needed: 0, isMax: true };
  }
  const needed = STAFF_XP_PER_LEVEL[member.skill] ?? 60;
  return {
    current: member.skillXp ?? 0,
    needed,
    isMax: false,
  };
}

/**
 * Grant on-the-job skill XP after completing a real task and promote up to ★5
 * with a modest 10% loyalty raise (cheaper than hiring a brand-new higher tier!).
 */
export function awardStaffSkillXp(world: WorldState, member: StaffMember, xp = 1): boolean {
  if (member.skill >= 5) return false;
  member.skillXp = (member.skillXp ?? 0) + xp;
  const needed = STAFF_XP_PER_LEVEL[member.skill] ?? 60;
  if (member.skillXp >= needed) {
    member.skillXp -= needed;
    member.skill = Math.min(5, member.skill + 1);
    member.monthlyWage = Math.round(member.monthlyWage * 1.1);
    const def = STAFF_ROLE_DEFS[member.role];
    logStaffActivity(
      member,
      `Promoted to ★${member.skill} Skill! (Loyalty wage: $${member.monthlyWage}/mo)`
    );
    pushNews(
      world,
      `⭐ ${member.name} (${def.label}) leveled up to ★${member.skill} Skill!`,
      'good'
    );
    recomputeEstateRating(world);
    return true;
  }
  return false;
}

function logStaffActivity(member: StaffMember, entry: string): void {
  member.activityLog.unshift(entry);
  if (member.activityLog.length > 10) {
    member.activityLog.length = 10;
  }
}

function directionToFacing(dx: number, dy: number): Rotation {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 1 : 3;
  return dy >= 0 ? 2 : 0;
}

// Transient per-world unreachable-target cooldown cache so staff never spin on A* every tick
const UNREACHABLE_COOLDOWN_TICKS = 45;
const STAFF_IDLE_BACKOFF_TICKS = 8;
const unreachableCache = new WeakMap<WorldState, Map<string, number>>();
const staffBackoffCache = new WeakMap<WorldState, Map<string, number>>();

function getWorldAbsTick(world: WorldState): number {
  return world.totalDaysElapsed * TICKS_PER_DAY + world.clock.tickInDay;
}

function getUnreachableMap(world: WorldState): Map<string, number> {
  let map = unreachableCache.get(world);
  if (!map) {
    map = new Map<string, number>();
    unreachableCache.set(world, map);
  }
  return map;
}

function markTargetUnreachable(world: WorldState, staffId: string, tile: TileCoord): void {
  const map = getUnreachableMap(world);
  const now = getWorldAbsTick(world);
  map.set(`${staffId}:${tile.x},${tile.y}`, now + UNREACHABLE_COOLDOWN_TICKS);
  // Periodically prune expired entries to keep memory tiny
  if (map.size > 160) {
    for (const [k, exp] of map.entries()) {
      if (exp <= now) map.delete(k);
    }
  }
}

function isTargetUnreachable(world: WorldState, staffId: string, tile: TileCoord): boolean {
  const map = unreachableCache.get(world);
  if (!map) return false;
  const key = `${staffId}:${tile.x},${tile.y}`;
  const exp = map.get(key);
  if (exp === undefined) return false;
  if (getWorldAbsTick(world) >= exp) {
    map.delete(key);
    return false;
  }
  return true;
}

function isTargetClaimed(
  world: WorldState,
  selfId: string,
  kind: StaffTask['kind'],
  tile: TileCoord,
  horseId?: string
): boolean {
  if (isTargetUnreachable(world, selfId, tile)) return true;
  return world.staff.some((other) => {
    if (other.id === selfId || !other.currentTask) return false;
    if (other.currentTask.kind !== kind) return false;
    if (horseId && other.currentTask.targetHorseId === horseId) return true;
    return (
      other.currentTask.targetTile.x === tile.x &&
      other.currentTask.targetTile.y === tile.y
    );
  });
}

function pickNextTask(world: WorldState, member: StaffMember): StaffTask | null {
  const baseWork = Math.max(8, 22 - member.skill * 3);
  const startTile: TileCoord = { x: Math.floor(member.x), y: Math.floor(member.y) };
  const zoneSet = member.workZone.length > 0 ? new Set(member.workZone) : null;
  const inZone = (tile: TileCoord): boolean => !zoneSet || zoneSet.has(`${tile.x},${tile.y}`);

  const horseTile = (h: Horse): TileCoord => ({
    x: Math.max(0, Math.min(world.size - 1, Math.floor(h.x))),
    y: Math.max(0, Math.min(world.size - 1, Math.floor(h.y))),
  });

  const findEscortTask = (competitionOnly = false): StaffTask | null => {
    // Prioritize competition escorts ahead of routine turnout/stall bring-ins
    const ordered = [...world.horses].sort((a, b) => {
      const pa = a.transitDest === 'competition' ? 0 : 1;
      const pb = b.transitDest === 'competition' ? 0 : 1;
      return pa - pb;
    });
    for (const h of ordered) {
      if (!h.transitDest || !h.transitDestTile || h.leadByStaffId) continue;
      if (competitionOnly && h.transitDest !== 'competition') continue;
      const ht = horseTile(h);
      if (!inZone(ht)) continue;
      if (isTargetClaimed(world, member.id, 'lead_horse', ht, h.id)) continue;
      // Ensure a door/gate path actually exists from horse to destination
      if (findPath(world, ht, h.transitDestTile) === null) {
        markTargetUnreachable(world, member.id, ht);
        continue;
      }
      const destLabel =
        h.transitDest === 'competition'
          ? (h.transitVenueName ?? 'competition')
          : h.transitDest === 'pasture'
            ? 'turnout'
            : 'stall';
      return {
        kind: 'lead_horse',
        targetTile: ht,
        targetHorseId: h.id,
        escortPhase: 'pickup',
        escortDestTile: { ...h.transitDestTile },
        escortDestKind: h.transitDest,
        escortVenueName: h.transitVenueName ?? undefined,
        label: `Fetching ${h.name} for ${destLabel}`,
        workRemaining: 2,
        workTotal: 2,
      };
    }
    return null;
  };

  // Replace O(N) isTileInZone calls inside pickNextTask with O(1) zoneSet lookup
  function isTileInZone(_m: StaffMember, tile: TileCoord): boolean {
    return inZone(tile);
  }

  if (member.role === 'stablehand') {
    // 0. Lead horses between stalls & pastures for turnout / bedtime
    const escort = findEscortTask();
    if (escort) return escort;

    // 1. Dirty stalls
    let dirtiest: { tile: TileCoord; clean: number } | null = null;
    for (let y = 0; y < world.size; y++) {
      for (let x = 0; x < world.size; x++) {
        const obj = world.tiles[y][x].object;
        if (obj?.type !== 'stall') continue;
        const clean = obj.cleanliness ?? 100;
        const coord = { x, y };
        if (clean < 75 && isTileInZone(member, coord)) {
          if (isTargetClaimed(world, member.id, 'muck_stall', coord)) continue;
          if (!dirtiest || clean < dirtiest.clean) {
            dirtiest = { tile: coord, clean };
          }
        }
      }
    }
    if (dirtiest) {
      return {
        kind: 'muck_stall',
        targetTile: dirtiest.tile,
        label: `Mucking stall (${dirtiest.tile.x}, ${dirtiest.tile.y})`,
        workRemaining: baseWork,
        workTotal: baseWork,
      };
    }

    // 2. Hungry, thirsty, or ungroomed horses
    let bestHorseTask: { score: number; task: StaffTask } | null = null;
    for (const h of world.horses) {
      const ht = horseTile(h);
      if (!isTileInZone(member, ht)) continue;

      if (h.needs.hunger < 68 && !isTargetClaimed(world, member.id, 'feed_horse', ht, h.id)) {
        const score = 100 - h.needs.hunger + 15;
        const barn = h.assignedStall ? findBarnAtTile(world, h.assignedStall.x, h.assignedStall.y) : null;
        const feedWork = barn?.hasHayBin ? Math.max(5, Math.round(baseWork * 0.7)) : baseWork;
        if (!bestHorseTask || score > bestHorseTask.score) {
          bestHorseTask = {
            score,
            task: {
              kind: 'feed_horse',
              targetTile: ht,
              targetHorseId: h.id,
              label: `Feeding ${h.name}`,
              workRemaining: feedWork,
              workTotal: feedWork,
            },
          };
        }
      }
      if (h.needs.thirst < 68 && !isTargetClaimed(world, member.id, 'water_horse', ht, h.id)) {
        const score = 100 - h.needs.thirst + 18;
        if (!bestHorseTask || score > bestHorseTask.score) {
          bestHorseTask = {
            score,
            task: {
              kind: 'water_horse',
              targetTile: ht,
              targetHorseId: h.id,
              label: `Watering ${h.name}`,
              workRemaining: baseWork,
              workTotal: baseWork,
            },
          };
        }
      }
      if (h.needs.grooming < 64 && !isTargetClaimed(world, member.id, 'groom_horse', ht, h.id)) {
        const score = 100 - h.needs.grooming;
        if (!bestHorseTask || score > bestHorseTask.score) {
          bestHorseTask = {
            score,
            task: {
              kind: 'groom_horse',
              targetTile: ht,
              targetHorseId: h.id,
              label: `Grooming ${h.name}`,
              workRemaining: baseWork,
              workTotal: baseWork,
            },
          };
        }
      }
    }
    if (bestHorseTask) return bestHorseTask.task;

    // 3. Clean & oil worn/dirty barn Tack & Saddle Racks (< 68%)
    let dirtiestTack: { tile: TileCoord; cond: number } | null = null;
    for (let y = 0; y < world.size; y++) {
      for (let x = 0; x < world.size; x++) {
        const obj = world.tiles[y][x].object;
        if (obj?.type !== 'tack_rack') continue;
        const cond = obj.tackCondition ?? 100;
        const coord = { x, y };
        if (cond < 68 && isTileInZone(member, coord)) {
          if (isTargetClaimed(world, member.id, 'clean_tack', coord)) continue;
          if (!dirtiestTack || cond < dirtiestTack.cond) {
            dirtiestTack = { tile: coord, cond };
          }
        }
      }
    }
    if (dirtiestTack) {
      return {
        kind: 'clean_tack',
        targetTile: dirtiestTack.tile,
        label: `Cleaning & oiling tack (${dirtiestTack.tile.x}, ${dirtiestTack.tile.y})`,
        workRemaining: baseWork,
        workTotal: baseWork,
      };
    }
  } else if (member.role === 'vet') {
    // 1. Sick or strained horses
    for (const h of world.horses) {
      const ht = horseTile(h);
      if (!isTileInZone(member, ht)) continue;
      if (
        (h.condition === 'mild_colic' || h.condition === 'minor_strain') &&
        !isTargetClaimed(world, member.id, 'treat_horse', ht, h.id)
      ) {
        return {
          kind: 'treat_horse',
          targetTile: ht,
          targetHorseId: h.id,
          label: `Treating ${h.name} (${h.condition.replace('_', ' ')})`,
          workRemaining: baseWork + 6,
          workTotal: baseWork + 6,
        };
      }
    }
    // 2. Routine wellness check / reveal hidden health traits
    for (const h of world.horses) {
      const ht = horseTile(h);
      if (!isTileInZone(member, ht)) continue;
      if (
        (!h.healthTraitRevealed || h.needs.health < 78) &&
        !isTargetClaimed(world, member.id, 'wellness_check', ht, h.id)
      ) {
        return {
          kind: 'wellness_check',
          targetTile: ht,
          targetHorseId: h.id,
          label: `Wellness exam on ${h.name}`,
          workRemaining: baseWork,
          workTotal: baseWork,
        };
      }
    }
  } else if (member.role === 'farrier') {
    // 1. Sore hooves, worn hooves (< 70), or requested shoe change
    let urgent: { score: number; task: StaffTask } | null = null;
    for (const h of world.horses) {
      const ht = horseTile(h);
      if (!isTileInZone(member, ht)) continue;
      const needsShoeChange = h.shoeType !== h.desiredShoeType;
      const needsTrim = h.condition === 'sore_hooves' || h.needs.hooves < 70;
      if ((needsTrim || needsShoeChange) && !isTargetClaimed(world, member.id, 'shoe_horse', ht, h.id)) {
        const score =
          (h.condition === 'sore_hooves' ? 120 : 0) +
          (100 - h.needs.hooves) +
          (needsShoeChange ? 35 : 0);
        if (!urgent || score > urgent.score) {
          urgent = {
            score,
            task: {
              kind: 'shoe_horse',
              targetTile: ht,
              targetHorseId: h.id,
              label: `Trimming & shoeing ${h.name}`,
              workRemaining: baseWork + 4,
              workTotal: baseWork + 4,
            },
          };
        }
      }
    }
    if (urgent) return urgent.task;
  } else if (member.role === 'groundskeeper') {
    const duties = member.duties ?? DEFAULT_GROUNDSKEEPER_DUTIES;
    const shedSpeedup = groundskeeperHasTractor(world, member.id) ? 0.35 : 1.0;
    const eqWork = Math.max(4, Math.round(baseWork * shedSpeedup));

    // 1. Repair broken (0%) or worn (< 58%) fences, gates & barn walls
    if (duties.repairFences) {
      let worstEdge: { edge: EdgeCoord; tile: TileCoord; dur: number } | null = null;
      const checkEdge = (edge: EdgeCoord) => {
        const dur = getEdgeDurability(world, edge);
        if (dur >= 58) return;
        const adj = getAdjacentTilesOfEdge(edge, world.size).filter(
          (t) => world.tiles[t.y][t.x].surface !== 'water' && isTileInZone(member, t)
        );
        if (adj.length === 0) return;
        const targetTile = adj[0];
        if (isTargetClaimed(world, member.id, 'repair_edge', targetTile)) return;
        if (!worstEdge || dur < worstEdge.dur) {
          worstEdge = { edge, tile: targetTile, dur };
        }
      };
      for (let y = 0; y <= world.size; y++) {
        for (let x = 0; x < world.size; x++) {
          if (world.hEdges[y][x] !== 'none') checkEdge({ orientation: 'h', x, y });
        }
      }
      for (let y = 0; y < world.size; y++) {
        for (let x = 0; x <= world.size; x++) {
          if (world.vEdges[y][x] !== 'none') checkEdge({ orientation: 'v', x, y });
        }
      }
      if (worstEdge) {
        const found = worstEdge as { edge: EdgeCoord; tile: TileCoord; dur: number };
        return {
          kind: 'repair_edge',
          targetTile: found.tile,
          targetEdge: found.edge,
          label: found.dur <= 0 ? 'Repairing broken fence!' : 'Repairing worn fence/wall',
          workRemaining: baseWork,
          workTotal: baseWork,
        };
      }
    }

    // 2. Harrow pasture manure, reseed worn turf, scrub low troughs & drag sand footing
    if (duties.harrowAndFooting) {
      let bestTileTask: { score: number; task: StaffTask } | null = null;
      for (let y = 0; y < world.size; y++) {
        for (let x = 0; x < world.size; x++) {
          const coord = { x, y };
          if (!isTileInZone(member, coord)) continue;
          const t = world.tiles[y][x];
          if (t.object?.type === 'water_trough' && (t.object.troughLevel ?? 100) < 48) {
            if (!isTargetClaimed(world, member.id, 'scrub_trough', coord)) {
              const score = 110 - (t.object.troughLevel ?? 100);
              if (!bestTileTask || score > bestTileTask.score) {
                bestTileTask = {
                  score,
                  task: {
                    kind: 'scrub_trough',
                    targetTile: coord,
                    label: `Scrubbing & refilling trough (${x}, ${y})`,
                    workRemaining: baseWork,
                    workTotal: baseWork,
                  },
                };
              }
            }
          }
          if (
            t.surface === 'grass' &&
            !isPathBlockingObject(t.object?.type) &&
            ((t.manure ?? 0) > 42 || (t.grazingHealth ?? 100) < 52)
          ) {
            if (!isTargetClaimed(world, member.id, 'harrow_pasture', coord)) {
              const score = (t.manure ?? 0) + (100 - (t.grazingHealth ?? 100));
              if (!bestTileTask || score > bestTileTask.score) {
                bestTileTask = {
                  score,
                  task: {
                    kind: 'harrow_pasture',
                    targetTile: coord,
                    label: `Harrowing & reseeding pasture (${x}, ${y})`,
                    workRemaining: eqWork,
                    workTotal: eqWork,
                  },
                };
              }
            }
          }
          if (
            (t.surface === 'sand' ||
              t.surface === 'fiber_sand' ||
              t.surface === 'dirt' ||
              t.surface === 'track_dirt' ||
              t.surface === 'track_turf') &&
            (t.footingQuality ?? 100) < 65
          ) {
            if (!isTargetClaimed(world, member.id, 'drag_footing', coord)) {
              const score = 100 - (t.footingQuality ?? 100);
              if (!bestTileTask || score > bestTileTask.score) {
                bestTileTask = {
                  score,
                  task: {
                    kind: 'drag_footing',
                    targetTile: coord,
                    label: `Dragging footing (${x}, ${y})`,
                    workRemaining: eqWork,
                    workTotal: eqWork,
                  },
                };
              }
            }
          }
        }
      }
      if (bestTileTask) return bestTileTask.task;
    }

    // 3. Water wilting flowers & sweep footpaths
    if (duties.pathsAndFlowers) {
      for (let y = 0; y < world.size; y++) {
        for (let x = 0; x < world.size; x++) {
          const coord = { x, y };
          if (!isTileInZone(member, coord)) continue;
          const t = world.tiles[y][x];
          if (t.object?.type === 'flowers' && (t.flowerWater ?? 100) < 48) {
            if (!isTargetClaimed(world, member.id, 'water_flowers', coord)) {
              return {
                kind: 'water_flowers',
                targetTile: coord,
                label: `Watering flowers (${x}, ${y})`,
                workRemaining: Math.max(5, Math.round(baseWork * 0.7)),
                workTotal: Math.max(5, Math.round(baseWork * 0.7)),
              };
            }
          }
          if (
            (t.surface === 'path_gravel' || t.surface === 'path_cobble') &&
            (t.pathCleanliness ?? 100) < 65
          ) {
            if (!isTargetClaimed(world, member.id, 'sweep_path', coord)) {
              return {
                kind: 'sweep_path',
                targetTile: coord,
                label: `Sweeping footpath (${x}, ${y})`,
                workRemaining: Math.max(5, Math.round(baseWork * 0.7)),
                workTotal: Math.max(5, Math.round(baseWork * 0.7)),
              };
            }
          }
        }
      }
    }

    // 4. Mow overgrown grass (> 65 height)
    if (duties.mowGrass) {
      let tallest: { tile: TileCoord; h: number } | null = null;
      for (let y = 0; y < world.size; y++) {
        for (let x = 0; x < world.size; x++) {
          const coord = { x, y };
          if (!isTileInZone(member, coord)) continue;
          const t = world.tiles[y][x];
          if (!canTileGrowGrass(t) || isTileCliff(world.heights, x, y)) continue;
          const gh = t.grassHeight ?? 20;
          if (gh > 65 && !isTargetClaimed(world, member.id, 'mow_grass', coord)) {
            if (!tallest || gh > tallest.h) {
              tallest = { tile: coord, h: gh };
            }
          }
        }
      }
      if (tallest) {
        return {
          kind: 'mow_grass',
          targetTile: tallest.tile,
          label: `Mowing grass (${tallest.tile.x}, ${tallest.tile.y})`,
          workRemaining: eqWork,
          workTotal: eqWork,
        };
      }
    }
  } else if (member.role === 'trainer') {
    // 0. Priority: lead entered horses to hosted competitions!
    const compEscort = findEscortTask(true);
    if (compEscort) return compEscort;

    // 1. Coach any lesson student currently at an arena
    for (const g of world.guests ?? []) {
      if (g.archetype !== 'lesson_student' || g.state !== 'activity') continue;
      const gt = {
        x: Math.max(0, Math.min(world.size - 1, Math.floor(g.x))),
        y: Math.max(0, Math.min(world.size - 1, Math.floor(g.y))),
      };
      if (!isTileInZone(member, gt)) continue;
      if (isTargetClaimed(world, member.id, 'teach_lesson', gt)) continue;
      // Well-kept barn tack speeds up lesson prep by 20%
      const lessonWork = hasCleanEstateTack(world)
        ? Math.max(4, Math.round(baseWork * 0.8))
        : baseWork;
      return {
        kind: 'teach_lesson',
        targetTile: gt,
        targetGuestId: g.id,
        label: `Coaching lesson for ${g.name}`,
        workRemaining: lessonWork,
        workTotal: lessonWork,
      };
    }

    // 2. School a healthy horse whose trained stats can still grow toward genetic potential
    const arenas = world.arenas ?? [];
    if (arenas.length > 0) {
      const trainable = world.horses.find(
        (h) =>
          h.condition === 'healthy' &&
          (h.restDaysRemaining ?? 0) === 0 &&
          !h.leadByStaffId &&
          h.needs.energy > 42 &&
          (h.stats.grace < h.potentials.grace ||
            h.stats.agility < h.potentials.agility ||
            h.stats.speed < h.potentials.speed ||
            h.stats.stamina < h.potentials.stamina) &&
          !isTargetClaimed(world, member.id, 'school_horse', horseTile(h), h.id)
      );
      if (trainable) {
        const arena = arenas[0];
        const arenaCenter = arena.tiles[Math.floor(arena.tiles.length / 2)];
        if (isTileInZone(member, arenaCenter)) {
          const ht = horseTile(trainable);
          const canEscort = findPath(world, ht, arenaCenter) !== null;
          // Clean, oiled tack in the horse's barn speeds up Trainer schooling by 20%
          const schoolWork = hasCleanTackForHorse(world, trainable)
            ? Math.max(5, Math.round((baseWork + 6) * 0.8))
            : baseWork + 6;
          if (canEscort) {
            return {
              kind: 'school_horse',
              targetTile: ht,
              targetHorseId: trainable.id,
              escortPhase: 'pickup',
              escortDestTile: { ...arenaCenter },
              escortDestKind: 'arena',
              escortVenueName: arena.name,
              label: `Fetching ${trainable.name} for schooling`,
              workRemaining: schoolWork,
              workTotal: schoolWork,
            };
          }
          return {
            kind: 'school_horse',
            targetTile: arenaCenter,
            targetHorseId: trainable.id,
            escortPhase: 'work',
            escortVenueName: arena.name,
            label: `Schooling ${trainable.name} in ${arena.name}`,
            workRemaining: schoolWork,
            workTotal: schoolWork,
          };
        }
      }
    }

    // 3. Help lead horses for turnout / bring-in when idle
    const escort = findEscortTask();
    if (escort) return escort;
  }

  // Fallback: patrol a random walkable tile inside work zone (or near estate paths)
  const candidates: TileCoord[] = [];
  if (member.workZone.length > 0) {
    for (const k of member.workZone) {
      const [xs, ys] = k.split(',');
      const x = Number(xs);
      const y = Number(ys);
      if (isInBounds(x, y, world.size) && world.tiles[y][x].surface !== 'water') {
        candidates.push({ x, y });
      }
    }
  } else {
    for (let i = 0; i < 14; i++) {
      const rx = Math.max(2, Math.min(world.size - 3, startTile.x + Math.floor(Math.random() * 13) - 6));
      const ry = Math.max(2, Math.min(world.size - 3, startTile.y + Math.floor(Math.random() * 13) - 6));
      if (world.tiles[ry][rx].surface !== 'water') {
        candidates.push({ x: rx, y: ry });
      }
    }
  }
  if (candidates.length === 0) return null;
  const dest = candidates[Math.floor(Math.random() * candidates.length)];
  return {
    kind: 'patrol',
    targetTile: dest,
    label: 'Patrolling estate',
    workRemaining: 12,
    workTotal: 12,
  };
}

function completeTask(world: WorldState, member: StaffMember, task: StaffTask): void {
  const beforeTasks = member.tasksCompleted;
  const horse = task.targetHorseId
    ? world.horses.find((h) => h.id === task.targetHorseId)
    : undefined;

  switch (task.kind) {
    case 'muck_stall': {
      const obj = world.tiles[task.targetTile.y]?.[task.targetTile.x]?.object;
      if (obj && obj.type === 'stall') {
        obj.cleanliness = 100;
        recomputeBarns(world);
        logStaffActivity(member, `Mucked stall (${task.targetTile.x}, ${task.targetTile.y})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'clean_tack': {
      const obj = world.tiles[task.targetTile.y]?.[task.targetTile.x]?.object;
      if (obj && obj.type === 'tack_rack') {
        obj.tackCondition = 100;
        recomputeBarns(world);
        recomputeEstateRating(world);
        logStaffActivity(
          member,
          `Cleaned & oiled tack (${task.targetTile.x}, ${task.targetTile.y})`
        );
        member.tasksCompleted++;
      }
      break;
    }
    case 'feed_horse': {
      if (horse) {
        const res = consumeFeedForHorse(world, horse);
        if (res.ok) {
          horse.needs.hunger = 100;
          if (res.plan.forage === 'alfalfa' || res.plan.grain !== 'none') {
            horse.needs.energy = Math.min(100, horse.needs.energy + 12);
          }
          const forageLbl = FORAGE_DEFS[res.plan.forage].label;
          const grainLbl =
            res.plan.grain !== 'none' ? ` + ${GRAIN_DEFS[res.plan.grain].label}` : '';
          logStaffActivity(member, `Fed ${horse.name} (${forageLbl}${grainLbl})`);
          member.tasksCompleted++;
        } else {
          logStaffActivity(member, `Out of ${res.shortfall ?? 'feed'} for ${horse.name}!`);
        }
      }
      break;
    }
    case 'water_horse': {
      if (horse) {
        horse.needs.thirst = 100;
        logStaffActivity(member, `Watered ${horse.name}`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'groom_horse': {
      if (horse) {
        horse.needs.grooming = 100;
        horse.needs.happiness = Math.min(100, horse.needs.happiness + 8);
        logStaffActivity(member, `Groomed ${horse.name}`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'treat_horse': {
      if (horse) {
        const medCost = 35;
        world.cash = Math.max(0, world.cash - medCost);
        recordExpense(world, 'vetAndFarrier', medCost);
        const wasStrain = horse.condition === 'minor_strain';
        const hasJoint = resolveHorseFeedPlan(world, horse).supplements.includes('joint');
        const restDays = wasStrain ? (hasJoint ? 1 : 2) : 1;
        horse.condition = 'healthy';
        horse.restDaysRemaining = Math.max(horse.restDaysRemaining ?? 0, restDays);
        horse.needs.health = Math.min(100, horse.needs.health + 35);
        horse.healthTraitRevealed = true;
        logStaffActivity(
          member,
          `Treated ${horse.name} (-$${medCost} supplies · ${horse.restDaysRemaining}d stall rest)`
        );
        pushNews(
          world,
          `${member.name} treated ${horse.name}! Needs ${horse.restDaysRemaining}d stall rest to recover.`,
          'good'
        );
        member.tasksCompleted++;
      }
      break;
    }
    case 'wellness_check': {
      if (horse) {
        horse.healthTraitRevealed = true;
        horse.needs.health = Math.min(100, horse.needs.health + 20);
        logStaffActivity(
          member,
          `Examined ${horse.name}: ${horse.healthTrait.replace('_', ' ')}`
        );
        member.tasksCompleted++;
      }
      break;
    }
    case 'shoe_horse': {
      if (horse) {
        const shoe = horse.desiredShoeType;
        const supplyCost = SHOE_DEFS[shoe].cost;
        world.cash = Math.max(0, world.cash - supplyCost);
        recordExpense(world, 'vetAndFarrier', supplyCost);
        horse.shoeType = shoe;
        horse.needs.hooves = 100;
        if (horse.condition === 'sore_hooves') {
          horse.condition = 'healthy';
          horse.restDaysRemaining = Math.max(horse.restDaysRemaining ?? 0, 1);
          pushNews(
            world,
            `${member.name} cured ${horse.name}'s sore hooves (1d stall rest).`,
            'good'
          );
        }
        logStaffActivity(
          member,
          `Fitted ${SHOE_DEFS[shoe].label} on ${horse.name} (-$${supplyCost})`
        );
        member.tasksCompleted++;
      }
      break;
    }
    case 'mow_grass': {
      const tile = world.tiles[task.targetTile.y]?.[task.targetTile.x];
      if (tile && tile.surface === 'grass') {
        tile.grassHeight = 12;
        logStaffActivity(member, `Mowed grass (${task.targetTile.x}, ${task.targetTile.y})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'repair_edge': {
      if (task.targetEdge) {
        const repairCost = 8;
        world.cash = Math.max(0, world.cash - repairCost);
        recordExpense(world, 'constructionAndRepairs', repairCost);
        setEdgeDurability(world, task.targetEdge, 100);
        recomputePastures(world);
        recomputeEstateRating(world);
        logStaffActivity(member, `Repaired fence/wall (-$${repairCost})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'harrow_pasture': {
      const tile = world.tiles[task.targetTile.y]?.[task.targetTile.x];
      if (tile) {
        tile.manure = 0;
        tile.grazingHealth = 100;
        recomputePastures(world);
        logStaffActivity(member, `Harrowed & reseeded (${task.targetTile.x}, ${task.targetTile.y})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'scrub_trough': {
      const obj = world.tiles[task.targetTile.y]?.[task.targetTile.x]?.object;
      if (obj && obj.type === 'water_trough') {
        obj.troughLevel = 100;
        logStaffActivity(member, `Scrubbed & refilled water trough`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'drag_footing': {
      const tile = world.tiles[task.targetTile.y]?.[task.targetTile.x];
      if (tile) {
        tile.footingQuality = 100;
        recomputeArenas(world);
        recomputeRaceTrackRatings(world);
        logStaffActivity(member, `Dragged arena/track footing (${task.targetTile.x}, ${task.targetTile.y})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'water_flowers': {
      const tile = world.tiles[task.targetTile.y]?.[task.targetTile.x];
      if (tile) {
        tile.flowerWater = 100;
        logStaffActivity(member, `Watered flower bed (${task.targetTile.x}, ${task.targetTile.y})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'sweep_path': {
      const tile = world.tiles[task.targetTile.y]?.[task.targetTile.x];
      if (tile) {
        tile.pathCleanliness = 100;
        logStaffActivity(member, `Swept footpath (${task.targetTile.x}, ${task.targetTile.y})`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'teach_lesson': {
      const guest = world.guests?.find((g) => g.id === task.targetGuestId);
      if (guest) {
        guest.happiness = Math.min(100, guest.happiness + 6 + member.skill * 2);
      }
      wearBarnTack(world, null, 7);
      logStaffActivity(member, `Coached riding lesson`);
      member.tasksCompleted++;
      break;
    }
    case 'school_horse': {
      if (horse) {
        const gain = Math.max(1, Math.round(1 + member.skill * 0.6));
        horse.stats.grace = Math.min(horse.potentials.grace, horse.stats.grace + gain);
        horse.stats.agility = Math.min(horse.potentials.agility, horse.stats.agility + gain);
        horse.stats.stamina = Math.min(horse.potentials.stamina, horse.stats.stamina + Math.ceil(gain * 0.7));
        horse.stats.speed = Math.min(horse.potentials.speed, horse.stats.speed + Math.ceil(gain * 0.7));
        const energyBefore = horse.needs.energy;
        horse.needs.energy = Math.max(15, horse.needs.energy - 14);
        if (horse.leadByStaffId === member.id) {
          horse.leadByStaffId = null;
        }

        // Preventable strain / rider tumble check on rutted footing, unsafe arenas, or hot/tired mounts
        const arena = (world.arenas ?? []).find((a) => a.name === task.escortVenueName) ?? world.arenas?.[0];
        let strainRisk = 0;
        if (arena && arena.avgFootingQuality < 55) strainRisk += 0.1;
        if (arena && arena.ratings.safety < 5.5) strainRisk += 0.08;
        if (energyBefore < 35) strainRisk += 0.1;
        if (strainRisk > 0) {
          const hasJoint = resolveHorseFeedPlan(world, horse).supplements.includes('joint');
          if (hasJoint) strainRisk *= 0.45;
          if (Math.random() < strainRisk) {
            const restDays = hasJoint ? 1 : 2;
            horse.condition = 'minor_strain';
            horse.restDaysRemaining = restDays;
            pushNews(
              world,
              `🩹 ${horse.name} pulled a minor strain during schooling — drag arena footing and call a Vet!`,
              'warn'
            );
          }
        }

        const riderRisk =
          (horse.effectiveTemperament < 38 ? 0.07 : 0) +
          (arena && arena.ratings.safety < 5.0 ? 0.06 : 0);
        if (riderRisk > 0 && Math.random() < riderRisk) {
          member.restDaysRemaining = 2;
          logStaffActivity(member, `Took a minor tumble schooling ${horse.name} (2d rest)`);
          pushNews(
            world,
            `🩹 Trainer ${member.name} took a minor tumble schooling ${horse.name} and needs 2 days of rest!`,
            'warn'
          );
        }

        const horseBarn = horse.assignedStall
          ? findBarnAtTile(world, horse.assignedStall.x, horse.assignedStall.y)
          : null;
        wearBarnTack(world, horseBarn, 7);
        logStaffActivity(member, `Schooled ${horse.name} (+${gain} stats)`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'lead_horse': {
      if (horse) {
        if (task.escortDestTile) {
          horse.x = task.escortDestTile.x + 0.5;
          horse.y = task.escortDestTile.y + 0.5;
          horse.targetX = horse.x;
          horse.targetY = horse.y;
        }
        horse.leadByStaffId = null;
        horse.transitDest = null;
        horse.transitDestTile = null;
        horse.transitPath = undefined;
        horse.transitWaitTicks = 0;
        if (task.escortDestKind === 'competition') {
          horse.competitionHoldTicks = Math.max(horse.competitionHoldTicks ?? 0, 30);
        }
        const destWord =
          task.escortDestKind === 'competition'
            ? (task.escortVenueName ?? 'competition')
            : task.escortDestKind === 'pasture'
              ? 'pasture'
              : 'stall';
        logStaffActivity(member, `Led ${horse.name} to ${destWord}`);
        member.tasksCompleted++;
      }
      break;
    }
    case 'patrol':
      break;
  }

  if (member.tasksCompleted > beforeTasks) {
    awardStaffSkillXp(world, member, 1);
  }
}

export function stepStaff(world: WorldState, stepFactor: number): void {
  for (const member of world.staff) {
    // Staff recovering from a riding tumble rest off-duty until cleared
    if ((member.restDaysRemaining ?? 0) > 0) {
      if (member.currentTask) {
        for (const h of world.horses) {
          if (h.leadByStaffId === member.id) h.leadByStaffId = null;
        }
        member.currentTask = null;
        member.path = [];
      }
      member.animPhase += 0.04 * stepFactor;
      continue;
    }

    if (!member.currentTask) {
      const nowTick = getWorldAbsTick(world);
      const backoffMap = staffBackoffCache.get(world);
      const retryAt = backoffMap?.get(member.id) ?? 0;
      if (nowTick < retryAt) {
        member.animPhase += 0.04 * stepFactor;
        continue;
      }

      const start = { x: Math.floor(member.x), y: Math.floor(member.y) };
      let assigned = false;
      // Try up to 3 candidate tasks so a single unreachable tile never stalls the staffer
      for (let attempt = 0; attempt < 3; attempt++) {
        const next = pickNextTask(world, member);
        if (!next) break;
        const path = findPath(world, start, next.targetTile);
        if (path === null) {
          markTargetUnreachable(world, member.id, next.targetTile);
          continue;
        }
        member.currentTask = next;
        member.path = path;
        assigned = true;
        break;
      }
      if (!assigned) {
        let bMap = staffBackoffCache.get(world);
        if (!bMap) {
          bMap = new Map<string, number>();
          staffBackoffCache.set(world, bMap);
        }
        bMap.set(member.id, nowTick + STAFF_IDLE_BACKOFF_TICKS);
        continue;
      }
    }

    const task = member.currentTask;
    if (!task) continue;

    const escortedHorse =
      task.targetHorseId && (task.kind === 'lead_horse' || task.kind === 'school_horse')
        ? world.horses.find((h) => h.id === task.targetHorseId) ?? null
        : null;

    // While walking along A* path
    if (member.path.length > 0) {
      const waypoint = member.path[0];
      const tx = waypoint.x + 0.5;
      const ty = waypoint.y + 0.5;
      const dx = tx - member.x;
      const dy = ty - member.y;
      const dist = Math.hypot(dx, dy);
      const baseSpeed =
        task.escortPhase === 'escort'
          ? 0.095 + member.skill * 0.01
          : 0.11 + member.skill * 0.015;
      const speed = baseSpeed * stepFactor;
      if (dist <= speed) {
        member.x = tx;
        member.y = ty;
        member.path.shift();
      } else {
        member.x += (dx / dist) * speed;
        member.y += (dy / dist) * speed;
        member.facing = directionToFacing(dx, dy);
      }
      member.animPhase += 0.36 * stepFactor;

      // Pull escorted horse smoothly behind the handler on its lead rope!
      if (task.escortPhase === 'escort' && escortedHorse && escortedHorse.leadByStaffId === member.id) {
        const hdx = member.x - escortedHorse.x;
        const hdy = member.y - escortedHorse.y;
        const hDist = Math.hypot(hdx, hdy);
        const leadGap = 0.58;
        if (hDist > leadGap) {
          const pull = Math.min(hDist - leadGap, speed * 1.15);
          escortedHorse.x += (hdx / hDist) * pull;
          escortedHorse.y += (hdy / hDist) * pull;
          escortedHorse.facing = directionToFacing(hdx, hdy);
        }
        escortedHorse.targetX = escortedHorse.x;
        escortedHorse.targetY = escortedHorse.y;
        escortedHorse.gait = 'walk';
        escortedHorse.animPhase += 0.32 * stepFactor;
      }
    } else {
      // Reached current path target! Handle multi-phase horse escort transitions
      if (task.escortPhase === 'pickup') {
        if (
          !escortedHorse ||
          !task.escortDestTile ||
          (escortedHorse.leadByStaffId && escortedHorse.leadByStaffId !== member.id)
        ) {
          member.currentTask = null;
          continue;
        }
        const curTile = {
          x: Math.max(0, Math.min(world.size - 1, Math.floor(member.x))),
          y: Math.max(0, Math.min(world.size - 1, Math.floor(member.y))),
        };
        const escortPath = findPath(world, curTile, task.escortDestTile);
        if (escortPath === null) {
          member.currentTask = null;
          continue;
        }
        // Clip lead rope & begin leading horse to destination!
        escortedHorse.leadByStaffId = member.id;
        escortedHorse.transitPath = undefined;
        escortedHorse.transitWaitTicks = 0;
        task.escortPhase = 'escort';
        task.targetTile = { ...task.escortDestTile };
        task.label =
          task.escortDestKind === 'competition'
            ? `Leading ${escortedHorse.name} to ${task.escortVenueName ?? 'competition'}`
            : task.escortDestKind === 'arena'
              ? `Leading ${escortedHorse.name} to ${task.escortVenueName ?? 'arena'}`
              : task.escortDestKind === 'pasture'
                ? `Leading ${escortedHorse.name} to pasture`
                : `Leading ${escortedHorse.name} to stall`;
        member.path = escortPath;
        continue;
      }

      if (task.escortPhase === 'escort') {
        if (task.kind === 'lead_horse') {
          completeTask(world, member, task);
          member.currentTask = null;
          continue;
        }
        if (task.kind === 'school_horse') {
          task.escortPhase = 'work';
          task.label = `Schooling ${escortedHorse?.name ?? 'horse'} in ${task.escortVenueName ?? 'arena'}`;
        }
      }

      // Arrived at target -> perform work
      member.animPhase += 0.16 * stepFactor;
      if (
        task.kind === 'school_horse' &&
        escortedHorse &&
        escortedHorse.leadByStaffId === member.id
      ) {
        // Animate the horse schooling in a smooth lunge/riding circle around the Trainer!
        const angle = member.animPhase * 0.45;
        const nextX = member.x + Math.cos(angle) * 0.72;
        const nextY = member.y + Math.sin(angle) * 0.72;
        escortedHorse.facing = directionToFacing(nextX - escortedHorse.x, nextY - escortedHorse.y);
        escortedHorse.x = Math.max(0.5, Math.min(world.size - 0.5, nextX));
        escortedHorse.y = Math.max(0.5, Math.min(world.size - 0.5, nextY));
        escortedHorse.gait = 'trot';
        escortedHorse.animPhase += 0.42 * stepFactor;
      }

      task.workRemaining -= stepFactor;
      if (task.workRemaining <= 0) {
        completeTask(world, member, task);
        member.currentTask = null;
      }
    }
  }
}

export function processMonthlyPayroll(world: WorldState): void {
  if (world.staff.length === 0) return;
  const totalWages = world.staff.reduce((sum, s) => sum + s.monthlyWage, 0);
  world.cash -= totalWages;
  recordExpense(world, 'staffWages', totalWages);
  pushNews(
    world,
    `Monthly staff payroll paid: -$${totalWages.toLocaleString()} (${world.staff.length} staff).`,
    world.cash < 0 ? 'warn' : 'info'
  );
}

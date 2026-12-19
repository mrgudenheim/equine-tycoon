import { BREED_DEFS } from '../config';
import { recordExpense } from '../systems/economy';
import { resolveHorseFeedPlan } from '../systems/nutrition';
import type {
  ActionResult,
  Horse,
  HorseBreed,
  HorseGenetics,
  HorseStatBlock,
  StudListing,
  WorldState,
} from '../types';
import { pushNews, recomputeEstateRating } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import { getEdge, getEdgeDurability, getTileEdges, isFenceEdge, setEdgeDurability } from '../world/tileGrid';
import {
  breedGenetics,
  computeHorseMarketValue,
  generateHorseName,
  resolveCoatAppearance,
} from './genetics';
import { getAvailablePastures, getAvailableStalls } from './horseSim';

export const GESTATION_DAYS = 10;
export const GELDING_COST = 120;

/**
 * Veterinary gelding procedure for an owned adult Stallion ($120):
 * converts sex to 'gelding', calms temperament (+6), and eliminates mixed-pasture stallion risks!
 */
export function geldStallion(world: WorldState, horseId: string): ActionResult {
  const horse = world.horses.find((h) => h.id === horseId);
  if (!horse) return { ok: false, cost: 0, reason: 'Horse not found' };
  if (horse.isBoarded) return { ok: false, cost: 0, reason: 'Cannot geld a client-owned boarded horse' };
  if (horse.sex !== 'stallion') return { ok: false, cost: 0, reason: 'Only Stallions can be gelded' };
  if (horse.ageYears < 2) return { ok: false, cost: 0, reason: 'Horse is too young for gelding' };
  if (world.cash < GELDING_COST) {
    return { ok: false, cost: GELDING_COST, reason: `Insufficient funds ($${GELDING_COST} required)` };
  }

  world.cash -= GELDING_COST;
  recordExpense(world, 'vetAndFarrier', GELDING_COST);
  horse.sex = 'gelding';
  horse.stats.temperament = Math.min(100, horse.stats.temperament + 6);
  horse.potentials.temperament = Math.min(100, horse.potentials.temperament + 6);
  horse.effectiveTemperament = Math.min(100, horse.effectiveTemperament + 6);
  horse.restDaysRemaining = Math.max(horse.restDaysRemaining ?? 0, 1);
  recomputePastures(world);
  pushNews(
    world,
    `🩺 ${horse.name} was gelded (-$${GELDING_COST}). Temperament calmed (+6) and safe to turn out with mares after 1d rest!`,
    'info'
  );
  return { ok: true, cost: GELDING_COST };
}

/**
 * Daily emergent pasture herd dynamics:
 * 1. Mixed adult Stallion + Mare in the same pasture -> accidental breeding (~6%/day + $85 vet bill),
 *    3x elevated scuffle/injury risk for all horses in that pasture, and extra fence wear.
 * 2. Bad-temperament / hot horses (< 42 effectiveTemperament) -> higher self-injury risk (~4%/day)
 *    plus secondary injury contagion (~35% of risk) to pasture mates!
 */
export function stepPastureHerdDynamicsDaily(
  world: WorldState,
  rng: () => number = Math.random
): void {
  for (const pasture of world.pastures ?? []) {
    const herd = world.horses.filter((h) => h.assignedPastureId === pasture.id);
    if (herd.length === 0) continue;

    const stallions = herd.filter((h) => h.sex === 'stallion' && h.ageYears >= 3 && h.condition === 'healthy');
    const mares = herd.filter((h) => h.sex === 'mare' && h.ageYears >= 3);
    const isMixedStallionMare = stallions.length > 0 && mares.length > 0;

    if (isMixedStallionMare) {
      const sire = stallions[0];
      // 1a. Accidental breeding risk (~6% per unpregnant mare per day + unplanned $85 vet checkup)
      for (const mare of mares) {
        if (!mare.pregnancy && !mare.isBoarded && mare.condition === 'healthy' && rng() < 0.06) {
          mare.pregnancy = {
            sireName: sire.name,
            sireBreed: sire.breed,
            sireGenetics: sire.genetics,
            sirePotentials: sire.potentials,
            daysRemaining: GESTATION_DAYS,
            alfalfaBonusDays: 0,
          };
          const vetFee = 85;
          world.cash = Math.max(0, world.cash - vetFee);
          recordExpense(world, 'vetAndFarrier', vetFee);
          pushNews(
            world,
            `⚠️ Unplanned pasture breeding in ${pasture.name}! ${mare.name} is expecting a foal by ${sire.name} (-$${vetFee} vet exam). Separate stallions & mares or geld stallions!`,
            'warn'
          );
        }
      }

      // 1b. Extra fence wear from stallion/mare commotion
      for (const tile of pasture.tiles) {
        const edges = getTileEdges(tile.x, tile.y);
        for (const ec of edges) {
          if (isFenceEdge(getEdge(world, ec)) && rng() < 0.14) {
            const cur = getEdgeDurability(world, ec);
            setEdgeDurability(world, ec, Math.max(0, cur - 10));
          }
        }
      }
    }

    const hotHorses = herd.filter((h) => h.effectiveTemperament < 42);
    const hasHotPastureMate = hotHorses.length > 0;

    for (const h of herd) {
      if (h.condition !== 'healthy' || (h.restDaysRemaining ?? 0) > 0) continue;
      let injuryRisk = 0;
      let reason = '';

      if (isMixedStallionMare) {
        injuryRisk += 0.045; // 3x elevated mixed-pasture scuffle risk
        reason = 'a mixed Stallion/Mare pasture scuffle';
      }
      if (h.effectiveTemperament < 42) {
        injuryRisk += 0.04;
        reason = reason || 'acting up from hot temperament';
      } else if (hasHotPastureMate) {
        // Secondary contagion (~35% of hot-horse risk) to pasture mates
        injuryRisk += 0.014;
        reason = reason || 'a hot-tempered pasture mate';
      }

      if (injuryRisk > 0) {
        const plan = resolveHorseFeedPlan(world, h);
        if (plan.supplements.includes('joint')) injuryRisk *= 0.55;
        if (h.shoeType === 'therapeutic_bar') injuryRisk *= 0.7;
        injuryRisk *= 1 - ((h.bond ?? 0) / 100) * 0.25;
        if (rng() < injuryRisk) {
          h.condition = 'minor_strain';
          h.restDaysRemaining = plan.supplements.includes('joint') || h.shoeType === 'therapeutic_bar' ? 1 : 2;
          pushNews(
            world,
            `🩹 ${h.name} suffered a minor strain in ${pasture.name} from ${reason} — call a Vet!`,
            'warn'
          );
        }
      }
    }
  }
}

export function createDefaultStudDirectory(): StudListing[] {
  const mkStud = (
    id: string,
    name: string,
    breed: HorseBreed,
    studFee: number,
    genetics: HorseGenetics,
    potentials: HorseStatBlock,
    accolade: string
  ): StudListing => ({
    id,
    name,
    breed,
    studFee,
    genetics,
    appearance: resolveCoatAppearance(genetics),
    potentials,
    accolade,
  });

  return [
    mkStud(
      'stud_derby',
      'Royal Sovereign',
      'thoroughbred',
      850,
      {
        extension: ['E', 'e'],
        agouti: ['A', 'A'],
        cream: ['cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['to', 'to'],
        blaze: true,
        socks: 2,
      },
      { speed: 96, stamina: 88, agility: 78, grace: 68, temperament: 65, conformation: 86 },
      'Triple Derby Champion'
    ),
    mkStud(
      'stud_warmblood',
      'Sterling Valour',
      'warmblood',
      900,
      {
        extension: ['E', 'e'],
        agouti: ['A', 'a'],
        cream: ['cr', 'cr'],
        gray: ['G', 'g'],
        tobiano: ['to', 'to'],
        blaze: true,
        socks: 4,
      },
      { speed: 76, stamina: 82, agility: 95, grace: 94, temperament: 80, conformation: 90 },
      'Grand Prix Jumping & Dressage Sire'
    ),
    mkStud(
      'stud_palomino',
      'Sunburst Gold',
      'quarter_horse',
      550,
      {
        extension: ['e', 'e'],
        agouti: ['A', 'a'],
        cream: ['Cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['To', 'to'],
        blaze: true,
        socks: 4,
      },
      { speed: 88, stamina: 78, agility: 82, grace: 72, temperament: 92, conformation: 88 },
      'Palomino Pinto All-Around Champion'
    ),
    mkStud(
      'stud_friesian',
      'Midnight Monarch',
      'friesian',
      800,
      {
        extension: ['E', 'E'],
        agouti: ['a', 'a'],
        cream: ['cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['to', 'to'],
        blaze: false,
        socks: 0,
      },
      { speed: 70, stamina: 80, agility: 76, grace: 97, temperament: 88, conformation: 86 },
      'Royal Dressage Gold Medalist'
    ),
    mkStud(
      'stud_clydesdale',
      'Highland Titan',
      'clydesdale',
      700,
      {
        extension: ['E', 'E'],
        agouti: ['A', 'A'],
        cream: ['cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['to', 'to'],
        blaze: true,
        socks: 4,
      },
      { speed: 64, stamina: 90, agility: 68, grace: 80, temperament: 96, conformation: 94 },
      'Scottish Championship Heavy Draft Sire'
    ),
    mkStud(
      'stud_appaloosa',
      'Painted Canyon',
      'appaloosa',
      650,
      {
        extension: ['E', 'e'],
        agouti: ['A', 'a'],
        cream: ['cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['to', 'to'],
        leopard: ['Lp', 'Lp'],
        dun: ['d', 'd'],
        blaze: true,
        socks: 2,
      },
      { speed: 84, stamina: 88, agility: 92, grace: 76, temperament: 86, conformation: 88 },
      'Leopard Appaloosa Trail & Agility Champion'
    ),
    mkStud(
      'stud_andalusian',
      'Solstice Duke',
      'andalusian',
      950,
      {
        extension: ['E', 'e'],
        agouti: ['A', 'a'],
        cream: ['cr', 'cr'],
        gray: ['G', 'g'],
        tobiano: ['to', 'to'],
        blaze: true,
        socks: 2,
      },
      { speed: 74, stamina: 84, agility: 88, grace: 98, temperament: 86, conformation: 94 },
      'Classical Baroque Dressage Master'
    ),
    mkStud(
      'stud_icelandic',
      'Bifrost Storm',
      'icelandic',
      580,
      {
        extension: ['E', 'e'],
        agouti: ['A', 'A'],
        cream: ['Cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['To', 'to'],
        dun: ['D', 'd'],
        blaze: false,
        socks: 2,
      },
      { speed: 76, stamina: 94, agility: 84, grace: 78, temperament: 94, conformation: 90 },
      'Nordic Fjord Endurance Champion'
    ),
    mkStud(
      'stud_mustang',
      'Canyon Spirit',
      'mustang',
      540,
      {
        extension: ['E', 'e'],
        agouti: ['A', 'a'],
        cream: ['Cr', 'cr'],
        gray: ['g', 'g'],
        tobiano: ['To', 'to'],
        dun: ['D', 'd'],
        blaze: true,
        socks: 2,
      },
      { speed: 86, stamina: 96, agility: 92, grace: 74, temperament: 76, conformation: 94 },
      'Wild Range Endurance & Trail Legend'
    ),
  ];
}

export interface BreedingPreview {
  possibleCoats: { label: string; pct: number }[];
  expectedRange: {
    speed: [number, number];
    stamina: [number, number];
    agility: [number, number];
    grace: [number, number];
  };
}

export function previewBreedingOutcomes(
  dam: Horse,
  sireGenetics: HorseGenetics,
  sirePotentials: HorseStatBlock
): BreedingPreview {
  // Deterministic 40-sample Monte Carlo coat preview
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const counts = new Map<string, number>();
  const samples = 40;
  for (let i = 0; i < samples; i++) {
    const g = breedGenetics(sireGenetics, dam.genetics, rng);
    const label = resolveCoatAppearance(g).label;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const possibleCoats = Array.from(counts.entries())
    .map(([label, c]) => ({ label, pct: Math.round((c / samples) * 100) }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 4);

  const range = (a: number, b: number): [number, number] => {
    const mid = Math.round((a + b) / 2);
    return [Math.max(25, mid - 6), Math.min(100, mid + 8)];
  };

  return {
    possibleCoats,
    expectedRange: {
      speed: range(dam.potentials.speed, sirePotentials.speed),
      stamina: range(dam.potentials.stamina, sirePotentials.stamina),
      agility: range(dam.potentials.agility, sirePotentials.agility),
      grace: range(dam.potentials.grace, sirePotentials.grace),
    },
  };
}

export function startBreeding(
  world: WorldState,
  damId: string,
  sireChoice: { kind: 'owned'; horseId: string } | { kind: 'stud'; studId: string }
): ActionResult {
  const dam = world.horses.find((h) => h.id === damId);
  if (!dam) return { ok: false, cost: 0, reason: 'Mare not found' };
  if (dam.isBoarded) return { ok: false, cost: 0, reason: 'Cannot breed a boarded horse' };
  if (dam.sex !== 'mare') return { ok: false, cost: 0, reason: 'Dam must be a Mare' };
  if (dam.ageYears < 3) return { ok: false, cost: 0, reason: 'Mare must be an adult (3+ yrs)' };
  if (dam.pregnancy) return { ok: false, cost: 0, reason: `${dam.name} is already expecting a foal!` };
  if (dam.condition !== 'healthy' || (dam.restDaysRemaining ?? 0) > 0) {
    return { ok: false, cost: 0, reason: 'Mare must be healthy and cleared from stall rest to breed' };
  }

  let sireName = '';
  let sireBreed: HorseBreed = dam.breed;
  let sireGenetics: HorseGenetics;
  let sirePotentials: HorseStatBlock;
  let fee = 0;

  if (sireChoice.kind === 'owned') {
    const sire = world.horses.find((h) => h.id === sireChoice.horseId);
    if (!sire || sire.sex !== 'stallion' || sire.ageYears < 3) {
      return { ok: false, cost: 0, reason: 'Select an adult Stallion' };
    }
    sireName = sire.name;
    sireBreed = sire.breed;
    sireGenetics = sire.genetics;
    sirePotentials = sire.potentials;
    fee = 0;
  } else {
    const stud = (world.studDirectory ?? []).find((s) => s.id === sireChoice.studId);
    if (!stud) return { ok: false, cost: 0, reason: 'Stud listing not found' };
    if (world.cash < stud.studFee) {
      return { ok: false, cost: stud.studFee, reason: 'Insufficient funds for stud fee' };
    }
    sireName = stud.name;
    sireBreed = stud.breed;
    sireGenetics = stud.genetics;
    sirePotentials = stud.potentials;
    fee = stud.studFee;
    world.cash -= fee;
    recordExpense(world, 'breedingAndEvents', fee);
  }

  dam.pregnancy = {
    sireName,
    sireBreed,
    sireGenetics,
    sirePotentials,
    daysRemaining: GESTATION_DAYS,
    alfalfaBonusDays: 0,
  };

  pushNews(
    world,
    `Bred ${dam.name} with ${sireName}! Foal expected in ${GESTATION_DAYS} days (feed Alfalfa for a stat potential bonus!).`,
    'good'
  );
  return { ok: true, cost: fee };
}

function clampStat(v: number): number {
  return Math.max(20, Math.min(100, Math.round(v)));
}

/**
 * Advance mare pregnancies, birth foals on day 0, and smoothly mature foals -> yearlings -> adults!
 */
export function stepBreedingAndAgingDaily(world: WorldState): { foalBorn: Horse | null } {
  let foalBorn: Horse | null = null;

  for (const horse of [...world.horses]) {
    // 1. Foal / Yearling maturation (10 days -> Yearling, 20 days -> Adult 3 yrs)
    if (horse.lifeStage === 'foal' || horse.lifeStage === 'yearling') {
      horse.ageDaysProgress = (horse.ageDaysProgress ?? 0) + 1;
      if (horse.lifeStage === 'foal' && horse.ageDaysProgress >= 10) {
        horse.lifeStage = 'yearling';
        horse.ageYears = 1;
        pushNews(world, `${horse.name} has grown into a healthy Yearling!`, 'info');
      } else if (horse.lifeStage === 'yearling' && horse.ageDaysProgress >= 20) {
        horse.lifeStage = 'adult';
        horse.ageYears = 3;
        horse.marketValue = computeHorseMarketValue(horse);
        pushNews(
          world,
          `${horse.name} reached Adult age (3 yrs) and is ready for training & competitions!`,
          'good'
        );
      }
    }

    // 2. Gestation countdown
    if (horse.pregnancy) {
      const plan = resolveHorseFeedPlan(world, horse);
      if (plan.forage === 'alfalfa') {
        horse.pregnancy.alfalfaBonusDays += 1;
      }
      horse.pregnancy.daysRemaining -= 1;

      if (horse.pregnancy.daysRemaining <= 0) {
        const preg = horse.pregnancy;
        horse.pregnancy = null;

        const foalGen = breedGenetics(preg.sireGenetics, horse.genetics);
        const appearance = resolveCoatAppearance(foalGen);
        const alfalfaBonus = preg.alfalfaBonusDays >= 4 ? 5 : 0;
        const ribbonBonus = Math.min(6, (horse.ribbons?.length ?? 0) * 2);

        const blend = (a: number, b: number) =>
          clampStat((a + b) / 2 + (Math.random() * 10 - 3) + alfalfaBonus + ribbonBonus);

        const potentials: HorseStatBlock = {
          speed: blend(horse.potentials.speed, preg.sirePotentials.speed),
          stamina: blend(horse.potentials.stamina, preg.sirePotentials.stamina),
          agility: blend(horse.potentials.agility, preg.sirePotentials.agility),
          grace: blend(horse.potentials.grace, preg.sirePotentials.grace),
          temperament: blend(horse.potentials.temperament, preg.sirePotentials.temperament),
          conformation: blend(horse.potentials.conformation, preg.sirePotentials.conformation),
        };

        const stats: HorseStatBlock = {
          speed: clampStat(potentials.speed * 0.35),
          stamina: clampStat(potentials.stamina * 0.35),
          agility: clampStat(potentials.agility * 0.35),
          grace: clampStat(potentials.grace * 0.35),
          temperament: clampStat(potentials.temperament * 0.65),
          conformation: potentials.conformation,
        };

        const foalBreed = Math.random() < 0.5 ? horse.breed : preg.sireBreed;
        const freeStalls = getAvailableStalls(world);
        const freePastures = getAvailablePastures(world);
        const assignedStall = freeStalls.length > 0 ? { ...freeStalls[0] } : null;
        const assignedPastureId =
          horse.assignedPastureId ?? (freePastures.length > 0 ? freePastures[0].id : null);

        const foal: Horse = {
          id: `horse_${world.nextId++}`,
          name: generateHorseName(),
          breed: foalBreed,
          sex: Math.random() < 0.5 ? 'mare' : 'stallion',
          ageYears: 0,
          lifeStage: 'foal',
          ageDaysProgress: 0,
          genetics: foalGen,
          appearance,
          stats,
          potentials,
          needs: {
            hunger: 95,
            thirst: 95,
            energy: 95,
            hooves: 100,
            grooming: 100,
            happiness: 95,
            health: 100,
          },
          healthTrait: 'robust',
          healthTraitRevealed: true,
          condition: 'healthy',
          shoeType: 'barefoot',
          desiredShoeType: 'barefoot',
          feedPlanOverride: null,
          bond: 35,
          effectiveTemperament: stats.temperament,
          treatsToday: 0,
          lastTreatDayTick: -999,
          assignedStall,
          assignedPastureId,
          x: horse.x,
          y: horse.y,
          targetX: horse.x,
          targetY: horse.y,
          facing: 1,
          gait: 'idle',
          animPhase: 0,
          idleTicks: 10,
          purchasePrice: 0,
          marketValue: 0,
          sireName: preg.sireName,
          damName: horse.name,
          sireBreed: preg.sireBreed,
          damBreed: horse.breed,
          ribbons: [],
        };
        foal.marketValue = computeHorseMarketValue(foal);

        world.horses.push(foal);
        world.foalsBredCount = (world.foalsBredCount ?? 0) + 1;
        foalBorn = foal;
        recomputePastures(world);
        recomputeEstateRating(world);

        const breedLbl = BREED_DEFS[foal.breed].label;
        pushNews(
          world,
          `🎉 Foal born! ${horse.name} × ${preg.sireName} welcomed ${foal.name} (${foal.appearance.label} ${breedLbl})${alfalfaBonus > 0 ? ' with +5 Alfalfa bonus!' : '!'}`,
          'good'
        );
      }
    }
  }

  return { foalBorn };
}

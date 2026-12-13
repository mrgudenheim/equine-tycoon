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
import {
  breedGenetics,
  computeHorseMarketValue,
  generateHorseName,
  resolveCoatAppearance,
} from './genetics';
import { getAvailablePastures, getAvailableStalls } from './horseSim';

export const GESTATION_DAYS = 10;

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

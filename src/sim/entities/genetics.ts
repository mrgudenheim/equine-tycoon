import { BREED_DEFS } from '../config';
import type {
  CoatAppearance,
  HealthTrait,
  Horse,
  HorseBreed,
  HorseGenetics,
  HorseSex,
  HorseStatBlock,
} from '../types';

const HORSE_NAME_PREFIXES = [
  'Willow', 'Copper', 'Meadow', 'Silver', 'Golden', 'Shadow', 'Clover', 'Amber',
  'Storm', 'Autumn', 'Velvet', 'Bramble', 'Maple', 'Cinder', 'Starlight', 'Juniper',
  'Saffron', 'River', 'Heather', 'Thistle', 'Cobalt', 'Apollo', 'Duchess', 'Biscuit',
];

const HORSE_NAME_SUFFIXES = [
  'Breeze', 'Runner', 'Crown', 'Echo', 'Spirit', 'Dancer', 'Blaze', 'Star',
  'Whisper', 'Stride', 'Charm', 'Brook', 'Crest', 'Song', 'Mist', 'Fury',
  'Belle', 'Duke', 'Arrow', 'Grace', '', '', '', '',
];

function clampStat(v: number): number {
  return Math.max(15, Math.min(100, Math.round(v)));
}

/**
 * Resolve visual coat phenotype (label + RGB palette) from Mendelian equine coat loci.
 */
export function resolveCoatAppearance(g: HorseGenetics): CoatAppearance {
  const hasE = g.extension[0] === 'E' || g.extension[1] === 'E';
  const hasA = g.agouti[0] === 'A' || g.agouti[1] === 'A';
  const creamCount = (g.cream[0] === 'Cr' ? 1 : 0) + (g.cream[1] === 'Cr' ? 1 : 0);
  const isGray = g.gray[0] === 'G' || g.gray[1] === 'G';
  const hasPinto = g.tobiano[0] === 'To' || g.tobiano[1] === 'To';

  let label = 'Bay';
  let bodyHex = '#8c4b27';
  let maneHex = '#1f1916';
  let muzzleHex = '#4a2c1c';
  let hasDapples = false;

  if (isGray) {
    label = creamCount > 0 ? 'Flea-Bitten Gray' : 'Dapple Gray';
    bodyHex = '#c5c9cc';
    maneHex = '#7c8287';
    muzzleHex = '#595f63';
    hasDapples = true;
  } else if (creamCount === 2) {
    label = hasE ? 'Perlino' : 'Cremello';
    bodyHex = '#efe3c6';
    maneHex = '#f7f1e1';
    muzzleHex = '#d9bfa3';
  } else if (!hasE) {
    // Chestnut / Palomino
    if (creamCount === 1) {
      label = 'Palomino';
      bodyHex = '#d6a44b';
      maneHex = '#f7f0d6';
      muzzleHex = '#a67d38';
    } else {
      label = 'Chestnut';
      bodyHex = '#a84f24';
      maneHex = '#7d3414';
      muzzleHex = '#6e3116';
    }
  } else if (hasA) {
    // Bay / Buckskin
    if (creamCount === 1) {
      label = 'Buckskin';
      bodyHex = '#c99c55';
      maneHex = '#241e1b';
      muzzleHex = '#3d3024';
    } else {
      label = 'Bay';
      bodyHex = '#854322';
      maneHex = '#1c1715';
      muzzleHex = '#472515';
    }
  } else {
    // Black / Smoky Black
    label = creamCount === 1 ? 'Smoky Black' : 'Jet Black';
    bodyHex = '#2a2829';
    maneHex = '#141314';
    muzzleHex = '#1c1a1c';
  }

  if (hasPinto) {
    label = `${label} Pinto`;
  }

  return {
    label,
    bodyHex,
    maneHex,
    muzzleHex,
    hasPinto,
    hasDapples,
    hasBlaze: g.blaze,
    socks: g.socks,
  };
}

/**
 * Blend two parent genotypes using Mendelian allele selection (ready for Phase 5 Breeding too!).
 */
export function breedGenetics(
  sire: HorseGenetics,
  dam: HorseGenetics,
  rng: () => number = Math.random
): HorseGenetics {
  const pick = <T,>(pair: [T, T]): T => (rng() < 0.5 ? pair[0] : pair[1]);
  return {
    extension: [pick(sire.extension), pick(dam.extension)],
    agouti: [pick(sire.agouti), pick(dam.agouti)],
    cream: [pick(sire.cream), pick(dam.cream)],
    gray: [pick(sire.gray), pick(dam.gray)],
    tobiano: [pick(sire.tobiano), pick(dam.tobiano)],
    blaze: (sire.blaze || dam.blaze) ? rng() < 0.65 : rng() < 0.18,
    socks: Math.max(0, Math.min(4, Math.round((sire.socks + dam.socks) / 2 + (rng() * 2 - 1)))),
  };
}

export function generateRandomGenetics(
  breed: HorseBreed,
  rng: () => number = Math.random
): HorseGenetics {
  const def = BREED_DEFS[breed];
  if (def.usuallyBlack) {
    return {
      extension: ['E', 'E'],
      agouti: ['a', 'a'],
      cream: ['cr', 'cr'],
      gray: ['g', 'g'],
      tobiano: ['to', 'to'],
      blaze: rng() < 0.12,
      socks: 0,
    };
  }
  const allele = <T,>(a: T, b: T, pA: number): [T, T] => [
    rng() < pA ? a : b,
    rng() < pA ? a : b,
  ];
  return {
    extension: allele('E', 'e', 0.65),
    agouti: allele('A', 'a', 0.62),
    cream: def.allowsCream ? allele('Cr', 'cr', 0.25) : ['cr', 'cr'],
    gray: def.allowsGray ? allele('G', 'g', 0.18) : ['g', 'g'],
    tobiano: def.allowsPinto ? allele('To', 'to', 0.22) : ['to', 'to'],
    blaze: rng() < 0.42,
    socks: rng() < 0.55 ? Math.floor(rng() * 4) + 1 : 0,
  };
}

export function generateHorseName(rng: () => number = Math.random): string {
  const pre = HORSE_NAME_PREFIXES[Math.floor(rng() * HORSE_NAME_PREFIXES.length)];
  const suf = HORSE_NAME_SUFFIXES[Math.floor(rng() * HORSE_NAME_SUFFIXES.length)];
  return suf ? `${pre} ${suf}` : pre;
}

export function computeHorseMarketValue(
  horse: Pick<
    Horse,
    | 'breed'
    | 'ageYears'
    | 'stats'
    | 'potentials'
    | 'needs'
    | 'condition'
    | 'healthTrait'
    | 'healthTraitRevealed'
  > & { bond?: number; hasOmegaShine?: boolean }
): number {
  const def = BREED_DEFS[horse.breed];
  const avgPotential =
    (horse.potentials.speed +
      horse.potentials.stamina +
      horse.potentials.agility +
      horse.potentials.grace +
      horse.potentials.temperament +
      horse.potentials.conformation) /
    6;
  const avgStat =
    (horse.stats.speed +
      horse.stats.stamina +
      horse.stats.agility +
      horse.stats.grace +
      horse.stats.temperament +
      horse.stats.conformation) /
    6;

  // Prime value ages 4-10, slightly lower when older
  const ageFactor = horse.ageYears <= 10 ? 1.0 : Math.max(0.55, 1.0 - (horse.ageYears - 10) * 0.06);
  const potentialFactor = 0.65 + (avgPotential / 100) * 0.75;
  const trainingFactor = 0.75 + (avgStat / 100) * 0.65;
  const welfareFactor = 0.7 + (horse.needs.health / 100) * 0.3;
  const condFactor = horse.condition === 'healthy' ? 1.0 : 0.78;
  const traitFactor =
    horse.healthTraitRevealed && horse.healthTrait === 'robust'
      ? 1.1
      : horse.healthTraitRevealed && horse.healthTrait !== 'average'
        ? 0.88
        : 1.0;
  const bondFactor = 1.0 + ((horse.bond ?? 0) / 100) * 0.06;
  const coatFactor = horse.hasOmegaShine ? 1.08 : 1.0;
  const ribbonCount = (horse as Partial<Horse>).ribbons?.length ?? 0;
  const ribbonFactor = 1.0 + Math.min(0.6, ribbonCount * 0.1);

  return Math.max(
    600,
    Math.round(
      (def.basePrice *
        potentialFactor *
        trainingFactor *
        ageFactor *
        welfareFactor *
        condFactor *
        traitFactor *
        bondFactor *
        coatFactor *
        ribbonFactor) /
        50
    ) * 50
  );
}

export function createGeneratedHorse(
  id: string,
  breed?: HorseBreed,
  rng: () => number = Math.random
): Horse {
  const breeds = Object.keys(BREED_DEFS) as HorseBreed[];
  const chosenBreed = breed ?? breeds[Math.floor(rng() * breeds.length)];
  const def = BREED_DEFS[chosenBreed];
  const genetics = generateRandomGenetics(chosenBreed, rng);
  const appearance = resolveCoatAppearance(genetics);

  const vary = (base: number) => clampStat(base + (rng() * 24 - 12));
  const potentials: HorseStatBlock = {
    speed: vary(def.basePotentials.speed),
    stamina: vary(def.basePotentials.stamina),
    agility: vary(def.basePotentials.agility),
    grace: vary(def.basePotentials.grace),
    temperament: vary(def.basePotentials.temperament),
    conformation: vary(def.basePotentials.conformation),
  };

  const ageYears = 3 + Math.floor(rng() * 9); // 3 to 11 yrs
  const trainedRatio = 0.45 + Math.min(0.42, (ageYears - 3) * 0.05) + rng() * 0.1;
  const stats: HorseStatBlock = {
    speed: clampStat(potentials.speed * trainedRatio),
    stamina: clampStat(potentials.stamina * trainedRatio),
    agility: clampStat(potentials.agility * trainedRatio),
    grace: clampStat(potentials.grace * trainedRatio),
    temperament: clampStat(potentials.temperament * (0.65 + rng() * 0.3)),
    conformation: potentials.conformation,
  };

  const sexRoll = rng();
  const sex: HorseSex = sexRoll < 0.48 ? 'mare' : sexRoll < 0.78 ? 'gelding' : 'stallion';

  const traitRoll = rng();
  const healthTrait: HealthTrait =
    traitRoll < 0.25
      ? 'robust'
      : traitRoll < 0.75
        ? 'average'
        : traitRoll < 0.89
          ? 'sensitive_hooves'
          : 'colic_prone';

  const horse: Horse = {
    id,
    name: generateHorseName(rng),
    breed: chosenBreed,
    sex,
    ageYears,
    lifeStage: ageYears >= 15 ? 'senior' : 'adult',
    genetics,
    appearance,
    stats,
    potentials,
    needs: {
      hunger: 78 + Math.floor(rng() * 18),
      thirst: 78 + Math.floor(rng() * 18),
      energy: 82 + Math.floor(rng() * 16),
      hooves: 75 + Math.floor(rng() * 22),
      grooming: 74 + Math.floor(rng() * 22),
      happiness: 80,
      health: 95,
    },
    healthTrait,
    healthTraitRevealed: false,
    condition: 'healthy',
    shoeType: 'steel',
    desiredShoeType: 'steel',
    feedPlanOverride: null,
    bond: 15,
    effectiveTemperament: stats.temperament,
    treatsToday: 0,
    lastTreatDayTick: -999,
    assignedStall: null,
    assignedPastureId: null,
    x: 18,
    y: 18,
    targetX: 18,
    targetY: 18,
    facing: 1,
    gait: 'idle',
    animPhase: rng() * Math.PI * 2,
    idleTicks: 10,
    purchasePrice: 0,
    marketValue: 0,
  };

  horse.marketValue = computeHorseMarketValue(horse);
  horse.purchasePrice = horse.marketValue;
  return horse;
}

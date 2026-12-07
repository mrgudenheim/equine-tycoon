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

const STANDALONE_HORSE_NAMES = [
  // Warm & Spirited
  'Amigo', 'Tango', 'Bandit', 'Cisco', 'Zorro', 'Rumba', 'Salsa', 'Fiesta',
  'Rio', 'Chico', 'Vegas', 'Bravo', 'Samba', 'Mambo',
  // Western & Trail Classics
  'Ranger', 'Dakota', 'Cheyenne', 'Canyon', 'Sierra', 'Maverick', 'Outlaw', 'Trigger',
  'Laredo', 'Wyatt', 'Sedona', 'Mesa', 'Colt', 'Buck', 'Cody', 'Custer', 'Tex',
  // Calm & Graceful
  'Haven', 'Solace', 'Harbor', 'Shiloh', 'Kestrel', 'Sienna', 'Savannah', 'Eden',
  'Skye', 'Aspen', 'Lark', 'Vesper', 'Aria', 'Nova',
  // Classic Barn Favorites
  'Scout', 'Nutmeg', 'Pippin', 'Cinnamon', 'Pepper', 'Winnie', 'Tucker', 'Brandy',
  'Daisy', 'Sundance', 'Rocco', 'Milo', 'Rusty', 'Barnaby', 'Mocha', 'Freckles',
  'Truffle', 'Pebble', 'Nala', 'Bluebell', 'Otis',
];

const HORSE_NAME_PREFIXES = [
  'Willow', 'Copper', 'Meadow', 'Silver', 'Golden', 'Shadow', 'Clover', 'Amber',
  'Storm', 'Autumn', 'Velvet', 'Bramble', 'Maple', 'Cinder', 'Starlight', 'Juniper',
  'Saffron', 'River', 'Heather', 'Thistle', 'Cobalt', 'Apollo', 'Duchess', 'Biscuit',
  'Cedar', 'Briar', 'Hazel', 'Alder', 'Sorrel', 'Ivy', 'Fern', 'Oak',
  'Rowan', 'Sage', 'Laurel', 'Linden', 'Birch', 'Acorn', 'Dandelion', 'Gorse',
  'Crimson', 'Ivory', 'Obsidian', 'Sapphire', 'Emerald', 'Frost', 'Solstice', 'Horizon',
  'Dusk', 'Dawn', 'Zephyr', 'Tempest', 'Eclipse', 'Aurora', 'Onyx', 'Pearl',
  'Highland', 'Sovereign', 'Noble', 'Baron', 'Celtic', 'Gaelic', 'Avalon', 'Pegasus',
  'Athena', 'Orion', 'Valkyrie', 'Phoenix', 'Sable', 'Regal',
];

const HORSE_NAME_SUFFIXES = [
  'Breeze', 'Runner', 'Crown', 'Echo', 'Spirit', 'Dancer', 'Blaze', 'Star',
  'Whisper', 'Stride', 'Charm', 'Brook', 'Crest', 'Song', 'Mist', 'Fury',
  'Belle', 'Duke', 'Arrow', 'Grace', 'Comet', 'Gale', 'Dream', 'Valor',
  'Knight', 'Flame', 'Drift', 'Cloud', 'Pride', 'Sigh', 'Lark', 'Fable',
  'Quest', 'Flash', 'Heart', 'Rhythm', 'Wing', 'Spark', 'Glory', 'Voyage',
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
  const lpPair = g.leopard ?? ['lp', 'lp'];
  const lpCount = (lpPair[0] === 'Lp' ? 1 : 0) + (lpPair[1] === 'Lp' ? 1 : 0);
  const dunPair = g.dun ?? ['d', 'd'];
  const hasDun = dunPair[0] === 'D' || dunPair[1] === 'D';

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
  } else if (hasDun) {
    if (!hasE) {
      label = creamCount === 1 ? 'Dunalino' : 'Red Dun';
      bodyHex = creamCount === 1 ? '#e2c588' : '#d19a64';
      maneHex = creamCount === 1 ? '#f5edd6' : '#854524';
      muzzleHex = '#8a5934';
    } else if (hasA) {
      label = creamCount === 1 ? 'White Dun' : 'Brown Dun';
      bodyHex = creamCount === 1 ? '#dfd0a8' : '#cfa974';
      maneHex = '#2b2420';
      muzzleHex = '#4f3f30';
    } else {
      label = 'Grullo Dun';
      bodyHex = '#969087';
      maneHex = '#1f1d1c';
      muzzleHex = '#383431';
    }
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

  const hasAppaloosa: 'blanket' | 'leopard' | false =
    lpCount >= 2 ? 'leopard' : lpCount === 1 ? 'blanket' : false;

  if (hasAppaloosa === 'leopard') {
    label = `${label} Leopard`;
  } else if (hasAppaloosa === 'blanket') {
    label = `${label} Blanket`;
  } else if (hasPinto) {
    label = `${label} Pinto`;
  }

  return {
    label,
    bodyHex,
    maneHex,
    muzzleHex,
    hasPinto: hasAppaloosa ? false : hasPinto,
    hasDapples,
    hasAppaloosa,
    hasDun: hasDun && !isGray && creamCount < 2,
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
  const sireLp: ['Lp' | 'lp', 'Lp' | 'lp'] = sire.leopard ?? ['lp', 'lp'];
  const damLp: ['Lp' | 'lp', 'Lp' | 'lp'] = dam.leopard ?? ['lp', 'lp'];
  const sireDun: ['D' | 'd', 'D' | 'd'] = sire.dun ?? ['d', 'd'];
  const damDun: ['D' | 'd', 'D' | 'd'] = dam.dun ?? ['d', 'd'];
  return {
    extension: [pick(sire.extension), pick(dam.extension)],
    agouti: [pick(sire.agouti), pick(dam.agouti)],
    cream: [pick(sire.cream), pick(dam.cream)],
    gray: [pick(sire.gray), pick(dam.gray)],
    tobiano: [pick(sire.tobiano), pick(dam.tobiano)],
    leopard: [pick(sireLp), pick(damLp)],
    dun: [pick(sireDun), pick(damDun)],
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
      leopard: ['lp', 'lp'],
      dun: ['d', 'd'],
      blaze: rng() < 0.12,
      socks: 0,
    };
  }
  const allele = <T,>(a: T, b: T, pA: number): [T, T] => [
    rng() < pA ? a : b,
    rng() < pA ? a : b,
  ];
  if (def.usuallyDun) {
    return {
      extension: allele('E', 'e', 0.78),
      agouti: allele('A', 'a', 0.82),
      cream: allele('Cr', 'cr', 0.16),
      gray: ['g', 'g'],
      tobiano: ['to', 'to'],
      leopard: ['lp', 'lp'],
      dun: ['D', 'D'],
      blaze: rng() < 0.18,
      socks: rng() < 0.2 ? 2 : 0,
    };
  }
  return {
    extension: allele('E', 'e', def.preferDraftMarkings ? 0.72 : 0.65),
    agouti: allele('A', 'a', def.preferDraftMarkings ? 0.78 : 0.62),
    cream: def.allowsCream ? allele('Cr', 'cr', 0.25) : ['cr', 'cr'],
    gray: def.allowsGray ? allele('G', 'g', def.preferGray ? 0.42 : 0.18) : ['g', 'g'],
    tobiano: def.allowsPinto ? allele('To', 'to', 0.22) : ['to', 'to'],
    leopard: def.allowsAppaloosa ? allele('Lp', 'lp', 0.62) : ['lp', 'lp'],
    dun: def.allowsDun ? allele('D', 'd', 0.28) : ['d', 'd'],
    blaze: rng() < (def.preferDraftMarkings ? 0.9 : 0.42),
    socks: def.preferDraftMarkings
      ? rng() < 0.92
        ? 4
        : 2
      : rng() < 0.55
        ? Math.floor(rng() * 4) + 1
        : 0,
  };
}

export function generateHorseName(rng: () => number = Math.random): string {
  // ~32% chance for a classic standalone single-word barn name (Amigo, Tango, Ranger, Haven, etc.)
  if (rng() < 0.32) {
    return STANDALONE_HORSE_NAMES[Math.floor(rng() * STANDALONE_HORSE_NAMES.length)];
  }
  const pre = HORSE_NAME_PREFIXES[Math.floor(rng() * HORSE_NAME_PREFIXES.length)];
  // ~10% chance of a standalone prefix (e.g., Willow, Juniper, Zephyr)
  if (rng() < 0.1) {
    return pre;
  }
  let suf = HORSE_NAME_SUFFIXES[Math.floor(rng() * HORSE_NAME_SUFFIXES.length)];
  if (suf === pre) {
    suf = HORSE_NAME_SUFFIXES[(HORSE_NAME_SUFFIXES.indexOf(suf) + 1) % HORSE_NAME_SUFFIXES.length];
  }
  return `${pre} ${suf}`;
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

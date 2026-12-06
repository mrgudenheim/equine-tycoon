import { BIOME_DEFS, MAP_SIZE, SCENARIO_DEFS } from '../config';
import { createDefaultStudDirectory } from '../entities/breeding';
import { refreshHorseMarket } from '../entities/horseSim';
import type {
  BiomeId,
  ScenarioGoalStatus,
  ScenarioId,
  ScenarioProgress,
  WorldState,
} from '../types';
import { pushNews } from '../world/buildActions';
import { createInitialWorld } from '../world/tileGrid';
import { refreshBoardingInquiries } from '../systems/economy';

export function createScenarioWorld(
  scenarioId: ScenarioId,
  biomeOverride?: BiomeId,
  seed?: number
): WorldState {
  const def = SCENARIO_DEFS[scenarioId];
  const biome: BiomeId = biomeOverride ?? def.defaultBiome ?? 'meadow';
  const biomeDef = BIOME_DEFS[biome];
  const world = createInitialWorld(MAP_SIZE, biome, seed);
  world.scenarioId = scenarioId;
  world.scenarioCompleted = false;
  world.biome = biome;
  world.estateName = def.title;
  world.cash = def.startingCash;
  world.studDirectory = createDefaultStudDirectory();
  refreshHorseMarket(world);
  refreshBoardingInquiries(world);
  world.news = [
    {
      id: world.nextId++,
      dayStamp: 'Apr 1, Yr 1',
      text: `Started ${def.title} in ${biomeDef.icon} ${biomeDef.label} ($${def.startingCash.toLocaleString()}) — ${def.description}`,
      tone: 'info',
    },
  ];
  return world;
}

export function evaluateScenarioProgress(world: WorldState): ScenarioProgress {
  const id = world.scenarioId ?? 'sandbox';
  const def = SCENARIO_DEFS[id];
  const goals: ScenarioGoalStatus[] = [];

  const totalRibbons = world.horses.reduce((s, h) => s + (h.ribbons?.length ?? 0), 0);
  const hasRaceWin = (world.competitionHistory ?? []).some(
    (c) => c.discipline === 'racing' && c.entries[0]?.horseId !== undefined
  );
  const serviceIncome =
    (world.currentLedger?.income.lessonFees ?? 0) +
    (world.currentLedger?.income.trailTickets ?? 0) +
    (world.currentLedger?.income.boardingIncome ?? 0) +
    (world.ledgerHistory ?? []).reduce(
      (s, l) =>
        s + l.income.lessonFees + l.income.trailTickets + l.income.boardingIncome,
      0
    );

  if (id === 'riding_school') {
    goals.push(
      {
        label: 'Reach Estate Rating 550',
        currentText: `${world.estateRating} / 550`,
        completed: world.estateRating >= 550,
      },
      {
        label: 'Care for 3+ Horses',
        currentText: `${world.horses.length} / 3`,
        completed: world.horses.length >= 3,
      },
      {
        label: 'Build a Dressage or Jumping Arena',
        currentText: `${world.arenas?.length ?? 0} / 1`,
        completed: (world.arenas?.length ?? 0) >= 1,
      },
      {
        label: 'Hire a Trainer',
        currentText: `${world.staff.filter((s) => s.role === 'trainer').length} / 1`,
        completed: world.staff.some((s) => s.role === 'trainer'),
      },
      {
        label: 'Earn $1,000+ in Lessons, Trails & Boarding',
        currentText: `$${serviceIncome.toLocaleString()} / $1,000`,
        completed: serviceIncome >= 1000,
      }
    );
  } else if (id === 'eventing_estate') {
    const hasDressage = (world.arenas ?? []).some((a) => a.kind === 'dressage');
    const hasJumping = (world.arenas ?? []).some(
      (a) => a.kind === 'jumping' && a.jumpSequence.length >= 2
    );
    const hasXc = (world.xcCourses ?? []).some((c) => c.obstacles.length >= 3);
    goals.push(
      {
        label: 'Build a Dressage Arena',
        currentText: hasDressage ? 'Done' : '0 / 1',
        completed: hasDressage,
      },
      {
        label: 'Build a Show Jumping Arena (2+ jumps)',
        currentText: hasJumping ? 'Done' : '0 / 1',
        completed: hasJumping,
      },
      {
        label: 'Build a Cross-Country Course (3+ jumps)',
        currentText: hasXc ? 'Done' : '0 / 1',
        completed: hasXc,
      },
      {
        label: 'Win a Competition Ribbon',
        currentText: `${totalRibbons} / 1`,
        completed: totalRibbons >= 1,
      }
    );
  } else if (id === 'derby_downs') {
    const topTrack = (world.raceTracks ?? []).find(
      (t) => t.isClosedCircuit && t.ratings.thrill >= 5.5 && t.linkedGrandstands >= 1
    );
    goals.push(
      {
        label: 'Build a Closed Race Track (Thrill 5.5+) with a Grandstand',
        currentText: topTrack ? 'Done' : 'Not yet',
        completed: Boolean(topTrack),
      },
      {
        label: 'Breed a Homegrown Foal',
        currentText: `${world.foalsBredCount ?? 0} / 1`,
        completed: (world.foalsBredCount ?? 0) >= 1,
      },
      {
        label: 'Win 1st Place at a Derby Race Day',
        currentText: hasRaceWin ? 'Champion!' : '0 / 1',
        completed: hasRaceWin,
      }
    );
  }

  const allCompleted = goals.length > 0 && goals.every((g) => g.completed);
  if (allCompleted && !world.scenarioCompleted) {
    world.scenarioCompleted = true;
    pushNews(
      world,
      `🏆 SCENARIO COMPLETE! You mastered ${def.title}! Keep expanding in endless mode!`,
      'good'
    );
  }

  return {
    scenarioId: id,
    title: def.title,
    description: def.description,
    goals,
    allCompleted,
  };
}

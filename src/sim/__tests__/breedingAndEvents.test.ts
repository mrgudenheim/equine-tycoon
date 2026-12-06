import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../config';
import {
  GESTATION_DAYS,
  previewBreedingOutcomes,
  startBreeding,
  stepBreedingAndAgingDaily,
} from '../entities/breeding';
import { buyMarketHorse } from '../entities/horseSim';
import { hireStaff } from '../entities/staffSim';
import { createScenarioWorld, evaluateScenarioProgress } from '../persistence/scenarios';
import {
  computeCompetitionStrainRisk,
  getEligibleCourses,
  hostCompetition,
} from '../systems/competitions';
import { stepSimulation } from '../systems/simulation';
import { applyTileTool } from '../world/buildActions';
import { addTrackPiece, createRaceTrack } from '../world/raceTrackBuilder';

describe('Phase 5: Breeding, Pedigrees, Competitions & Scenarios', () => {
  it('breeds a mare with an external stud, births a foal with pedigree, and matures foal to adult', () => {
    const world = createScenarioWorld('derby_downs');
    expect(world.cash).toBe(40000);

    // Build 2 stalls
    expect(applyTileTool(world, 'barn_floor', 12, 12).ok).toBe(true);
    expect(applyTileTool(world, 'barn_floor', 13, 12).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 12, 12).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 13, 12).ok).toBe(true);

    // Buy a mare (ensure first listing is mare for deterministic test)
    world.market[0].horse.sex = 'mare';
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    const dam = world.horses[0];
    dam.feedPlanOverride = { forage: 'alfalfa', grain: 'none', supplements: [] };

    const stud = world.studDirectory[0];
    const preview = previewBreedingOutcomes(dam, stud.genetics, stud.potentials);
    expect(preview.possibleCoats.length).toBeGreaterThan(0);

    const cashBefore = world.cash;
    expect(startBreeding(world, dam.id, { kind: 'stud', studId: stud.id }).ok).toBe(true);
    expect(world.cash).toBe(cashBefore - stud.studFee);
    expect(dam.pregnancy?.daysRemaining).toBe(GESTATION_DAYS);

    // Advance gestation days until foal is born
    let born = null;
    for (let d = 0; d < GESTATION_DAYS; d++) {
      const r = stepBreedingAndAgingDaily(world);
      if (r.foalBorn) born = r.foalBorn;
    }

    expect(born).not.toBeNull();
    expect(world.foalsBredCount).toBe(1);
    expect(born!.lifeStage).toBe('foal');
    expect(born!.damName).toBe(dam.name);
    expect(born!.sireName).toBe(stud.name);

    // Advance 20 days -> foal matures through yearling into adult (age 3)
    for (let d = 0; d < 20; d++) {
      stepBreedingAndAgingDaily(world);
    }
    expect(born!.lifeStage).toBe('adult');
    expect(born!.ageYears).toBe(3);
  });

  it('hosts a Derby Race Day on a closed track, awards ribbons & updates scenario objectives', () => {
    const world = createScenarioWorld('derby_downs');
    // Build a closed 10-piece oval + Grandstand
    const created = createRaceTrack(world, 14, 12, 1, 'turf');
    expect(created.result.ok).toBe(true);
    const tid = created.track!.id;
    const seq = [
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
      'finish_line',
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
    ] as const;
    for (const p of seq) {
      expect(addTrackPiece(world, tid, p).ok).toBe(true);
    }
    expect(applyTileTool(world, 'obj_grandstand', 15, 11).ok).toBe(true);

    const eligible = getEligibleCourses(world, 'racing');
    expect(eligible.length).toBe(1);

    // Buy a top-speed horse with aluminum racing plates to guarantee a strong podium finish
    expect(applyTileTool(world, 'barn_floor', 11, 16).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 11, 16).ok).toBe(true);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    const champ = world.horses[0];
    champ.stats.speed = 98;
    champ.stats.stamina = 96;
    champ.shoeType = 'aluminum_racing';
    champ.needs.energy = 100;
    champ.needs.happiness = 100;

    const valBefore = champ.marketValue;
    const res = hostCompetition(world, 'racing', tid, 'local', [champ.id]);
    expect(res.ok).toBe(true);
    expect(res.record).toBeDefined();
    expect(res.record!.entries[0].horseId).toBe(champ.id);
    expect(champ.ribbons?.length).toBe(1);
    expect(champ.marketValue).toBeGreaterThanOrEqual(valBefore);
    expect(world.competitionHistory.length).toBe(1);

    // Verify scenario tracker marks Race Track + Race Win complete (only Foal remaining)
    const prog = evaluateScenarioProgress(world);
    expect(prog.goals[0].completed).toBe(true);
    expect(prog.goals[2].completed).toBe(true);
    expect(prog.allCompleted).toBe(false);

    // Mark foal bred -> Scenario completes!
    world.foalsBredCount = 1;
    const progDone = evaluateScenarioProgress(world);
    expect(progDone.allCompleted).toBe(true);
    expect(world.scenarioCompleted).toBe(true);
  });

  it('initializes Sandbox mode with $100,000 and open-ended goals', () => {
    const sandbox = createScenarioWorld('sandbox');
    expect(sandbox.cash).toBe(100000);
    const prog = evaluateScenarioProgress(sandbox);
    expect(prog.goals.length).toBe(0);
  });

  it('Trainer leads entered horses to the competition venue on a lead rope and returns them afterward', () => {
    const world = createScenarioWorld('derby_downs');
    // Build a closed 10-piece turf track starting at (14, 12)
    const created = createRaceTrack(world, 14, 12, 1, 'turf');
    expect(created.result.ok).toBe(true);
    const tid = created.track!.id;
    const seq = [
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
      'finish_line',
      'straight',
      'curve_sharp_right',
      'straight',
      'curve_sharp_right',
    ] as const;
    for (const p of seq) {
      expect(addTrackPiece(world, tid, p).ok).toBe(true);
    }

    // Build a stall nearby at (11, 16) and hire a Trainer nearby
    expect(applyTileTool(world, 'barn_floor', 11, 16).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 11, 16).ok).toBe(true);
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    expect(hireStaff(world, 'trainer', 3).ok).toBe(true);

    const horse = world.horses[0];
    const trainer = world.staff[0];
    trainer.x = 12.5;
    trainer.y = 16.5;

    expect(hostCompetition(world, 'racing', tid, 'local', [horse.id]).ok).toBe(true);
    expect(horse.transitDest).toBe('competition');
    expect(horse.transitDestTile).toEqual({ x: 14, y: 12 });

    world.clock.speed = 1;
    let observedLead = false;
    let reachedStartGate = false;
    let returnedToStall = false;

    for (let t = 0; t < 420; t++) {
      stepSimulation(world);
      if (horse.leadByStaffId === trainer.id) observedLead = true;
      if (Math.floor(horse.x) === 14 && Math.floor(horse.y) === 12) {
        reachedStartGate = true;
      }
      if (
        reachedStartGate &&
        Math.floor(horse.x) === 11 &&
        Math.floor(horse.y) === 16 &&
        !horse.leadByStaffId
      ) {
        returnedToStall = true;
        break;
      }
    }

    expect(observedLead).toBe(true);
    expect(reachedStartGate).toBe(true);
    expect(returnedToStall).toBe(true);
    expect(trainer.activityLog.some((l) => l.includes('Emerald Turf Track'))).toBe(true);
  });

  it('computes preventable strain risk, enforces stall rest & clears horse and trainer recovery daily', () => {
    const world = createScenarioWorld('derby_downs');
    expect(applyTileTool(world, 'barn_floor', 11, 16).ok).toBe(true);
    expect(applyTileTool(world, 'obj_stall', 11, 16).ok).toBe(true);
    world.market[0].horse.sex = 'mare';
    expect(buyMarketHorse(world, world.market[0].id).ok).toBe(true);
    expect(hireStaff(world, 'trainer', 3).ok).toBe(true);

    const horse = world.horses[0];
    const trainer = world.staff[0];

    // Safe footing + rested horse = 0% injury risk
    expect(computeCompetitionStrainRisk(world, horse, 'jumping', 95, 8.5, 90)).toBe(0);

    // Poor footing + low safety + tired horse creates real risk, reduced by Joint Glucosamine
    const riskNoSupp = computeCompetitionStrainRisk(world, horse, 'jumping', 35, 5.0, 35);
    expect(riskNoSupp).toBeGreaterThan(0.2);
    horse.feedPlanOverride = { forage: 'grass_hay', grain: 'none', supplements: ['joint'] };
    const riskWithJoint = computeCompetitionStrainRisk(world, horse, 'jumping', 35, 5.0, 35);
    expect(riskWithJoint).toBeLessThan(riskNoSupp);

    // Horse on stall rest is blocked from breeding; Trainer resting takes no tasks
    horse.condition = 'healthy';
    horse.restDaysRemaining = 2;
    trainer.restDaysRemaining = 1;
    expect(startBreeding(world, horse.id, { kind: 'stud', studId: world.studDirectory[0].id }).ok).toBe(false);

    // Advance 1 full day -> Trainer recovers to 0d rest, Horse ticks from 2d -> 1d
    world.clock.speed = 1;
    world.clock.tickInDay = TICKS_PER_DAY - 1;
    stepSimulation(world);
    expect(trainer.restDaysRemaining).toBe(0);
    expect(horse.restDaysRemaining).toBe(1);

    // Advance 1 more day -> Horse clears stall rest completely!
    world.clock.tickInDay = TICKS_PER_DAY - 1;
    stepSimulation(world);
    expect(horse.restDaysRemaining).toBe(0);
  });
});

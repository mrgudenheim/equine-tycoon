import { describe, expect, it } from 'vitest';
import { SHOE_DEFS, TICKS_PER_DAY } from '../config';
import {
  geldStallion,
  GELDING_COST,
  GESTATION_DAYS,
  previewBreedingOutcomes,
  startBreeding,
  stepBreedingAndAgingDaily,
  stepPastureHerdDynamicsDaily,
} from '../entities/breeding';
import { createGeneratedHorse } from '../entities/genetics';
import { buyMarketHorse } from '../entities/horseSim';
import { hireStaff } from '../entities/staffSim';
import { createScenarioWorld, evaluateScenarioProgress } from '../persistence/scenarios';
import {
  computeCompetitionStrainRisk,
  getEligibleCourses,
  hostCompetition,
  scoreHorseForDiscipline,
} from '../systems/competitions';
import {
  hasActiveBuff,
  hasPermanentPerk,
  maybeTriggerWorldEvent,
  resolveWorldEventChoice,
  stepWorldEventsDaily,
} from '../systems/worldEvents';
import { stepSimulation } from '../systems/simulation';
import { applyRectBuild, applyTileTool } from '../world/buildActions';
import { recomputePastures } from '../world/pastureBuilder';
import { createInitialWorld } from '../world/tileGrid';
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

  it('drains & refills hay feeders, seeks rain shelters, models mixed Stallion/Mare pasture risks & gelding, and applies Glue-On/Therapeutic shoes & Bond', () => {
    const world = createInitialWorld(24, 'meadow', 555);
    world.cash = 50000;
    for (let y = 6; y <= 14; y++) {
      for (let x = 6; x <= 14; x++) {
        world.heights[y][x] = 0;
        world.heights[y][x + 1] = 0;
        world.heights[y + 1][x] = 0;
        world.heights[y + 1][x + 1] = 0;
        world.tiles[y][x].surface = 'grass';
        world.tiles[y][x].object = null;
      }
    }
    expect(applyRectBuild(world, 'pasture_rect', { x: 7, y: 7 }, { x: 12, y: 11 }, 'fence_wood', 0).ok).toBe(true);
    const pasture = world.pastures[0];
    expect(applyTileTool(world, 'obj_hay_feeder', 10, 9).ok).toBe(true);
    expect(applyTileTool(world, 'obj_run_in_shed', 8, 8, 0).ok).toBe(true); // entrance at (8, 9)
    expect(world.tiles[9][10].object?.hayLevel).toBe(100);

    // 1. Horse eating from hay feeder drains hayLevel, and Stablehand refills depleted feeder from feedInventory
    const mare = createGeneratedHorse('h_mare_p5', 'warmblood', () => 0.5);
    mare.sex = 'mare';
    mare.ageYears = 5;
    mare.assignedPastureId = pasture.id;
    mare.assignedStall = null;
    mare.x = 9.5;
    mare.y = 9.5;
    mare.targetX = 9.5;
    mare.targetY = 9.5;
    mare.needs.hunger = 50;
    mare.gait = 'eat_hay';
    mare.idleTicks = 30;
    world.horses = [mare];
    world.weather = 'sunny';
    world.clock.speed = 1;
    world.clock.tickInDay = 50;

    for (let t = 0; t < 15; t++) stepSimulation(world);
    expect(world.tiles[9][10].object!.hayLevel!).toBeLessThan(100);

    // Deplete feeder below 45% -> Stablehand refills it back to 100% and deducts from feedInventory
    world.tiles[9][10].object!.hayLevel = 20;
    const hayBefore = world.feedInventory.grass_hay;
    expect(hireStaff(world, 'stablehand', 3).ok).toBe(true);
    const sh = world.staff[0];
    sh.x = 9.5;
    sh.y = 9.5;
    mare.needs.hunger = 95;
    mare.needs.thirst = 95;
    mare.needs.grooming = 95;
    for (let t = 0; t < 50; t++) {
      stepSimulation(world);
      if ((world.tiles[9][10].object?.hayLevel ?? 0) >= 99) break;
    }
    expect(world.tiles[9][10].object!.hayLevel).toBe(100);
    expect(world.feedInventory.grass_hay).toBeLessThan(hayBefore);

    // 2. Rain causes pasture horse to seek the Run-In Shelter entrance at (8, 9)
    world.weather = 'rainy';
    mare.x = 11.5;
    mare.y = 10.5;
    mare.targetX = 11.5;
    mare.targetY = 10.5;
    mare.gait = 'idle';
    mare.idleTicks = 0;
    stepSimulation(world);
    expect(Math.floor(mare.targetX)).toBe(8);
    expect(Math.floor(mare.targetY)).toBe(9);

    // 3. Mixed adult Stallion + Mare in same pasture triggers warning, accidental breeding & gelding resolves it
    const stallion = createGeneratedHorse('h_stal_p5', 'mustang', () => 0.4);
    stallion.sex = 'stallion';
    stallion.ageYears = 5;
    stallion.assignedPastureId = pasture.id;
    stallion.assignedStall = null;
    stallion.effectiveTemperament = 70;
    world.horses.push(stallion);
    recomputePastures(world);
    expect(world.pastures[0].warnings.some((w) => w.includes('Stallion & Mare'))).toBe(true);

    // Deterministic low RNG triggers accidental breeding + vet bill
    stepPastureHerdDynamicsDaily(world, () => 0.01);
    expect(mare.pregnancy).not.toBeNull();
    expect(mare.pregnancy?.sireName).toBe(stallion.name);

    // Geld Stallion ($120) converts sex to 'gelding', boosts temperament +6 & removes mixed pasture warning!
    const cashBeforeGeld = world.cash;
    const tempBefore = stallion.stats.temperament;
    expect(geldStallion(world, stallion.id).ok).toBe(true);
    expect(world.cash).toBe(cashBeforeGeld - GELDING_COST);
    expect(stallion.sex).toBe('gelding');
    expect(stallion.stats.temperament).toBe(Math.min(100, tempBefore + 6));
    expect(world.pastures[0].warnings.some((w) => w.includes('Stallion & Mare'))).toBe(false);

    // 4. Glue-On & Therapeutic Egg-Bar shoes + meaningful Bond competition/strain payoff
    expect(SHOE_DEFS.glue_on.cost).toBe(145);
    expect(SHOE_DEFS.therapeutic_bar.cost).toBe(130);
    stallion.shoeType = 'barefoot';
    stallion.bond = 0;
    const riskBase = computeCompetitionStrainRisk(world, stallion, 'jumping', 50, 5.0, 40);
    stallion.shoeType = 'therapeutic_bar';
    stallion.bond = 100;
    const riskProtected = computeCompetitionStrainRisk(world, stallion, 'jumping', 50, 5.0, 40);
    expect(riskProtected).toBeLessThan(riskBase * 0.6);

    stallion.bond = 0;
    const scoreLowBond = scoreHorseForDiscipline(stallion, 'dressage', 90, false, () => 0.5);
    stallion.bond = 100;
    const scoreHighBond = scoreHorseForDiscipline(stallion, 'dressage', 90, false, () => 0.5);
    expect(scoreHighBond - scoreLowBond).toBeGreaterThanOrEqual(5.5);
  });

  it('triggers Global Choice Events, applies timed Clinic Buffs (with expiry), and unlocks rare Permanent Estate Perks', () => {
    const world = createInitialWorld(24, 'meadow', 606);
    world.cash = 50000;
    world.totalDaysElapsed = 15;
    world.lastWorldEventDay = 0;

    // 1. Trigger Visiting Vet Clinic (first pool item when rng = 0.01 and rep < 500)
    world.estateRating = 400;
    const ev = maybeTriggerWorldEvent(world, () => 0.01);
    expect(ev).not.toBeNull();
    expect(ev?.kind).toBe('vet_clinic');
    expect(resolveWorldEventChoice(world, 'attend').ok).toBe(true);
    expect(world.pendingWorldEvent).toBeNull();
    expect(hasActiveBuff(world, 'vet_clinic')).toBe(true);

    // Tick 28 days -> timed Vet Clinic buff expires cleanly
    world.lastWorldEventDay = 9999; // suppress new event during countdown
    for (let d = 0; d < 28; d++) {
      stepWorldEventsDaily(world);
    }
    expect(hasActiveBuff(world, 'vet_clinic')).toBe(false);

    // 2. Milestone Permanent Estate Charter unlocks once Reputation >= 500
    world.estateRating = 750;
    world.totalDaysElapsed = 45;
    world.lastWorldEventDay = 10;
    const perkEv = maybeTriggerWorldEvent(world, () => 0.1);
    expect(perkEv).not.toBeNull();
    expect(perkEv?.kind).toBe('milestone_perk');
    expect(perkEv?.perkId).toBeDefined();
    const perkId = perkEv!.perkId!;
    expect(resolveWorldEventChoice(world, 'claim_perk').ok).toBe(true);
    expect(hasPermanentPerk(world, perkId)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  GESTATION_DAYS,
  previewBreedingOutcomes,
  startBreeding,
  stepBreedingAndAgingDaily,
} from '../entities/breeding';
import { buyMarketHorse } from '../entities/horseSim';
import { createScenarioWorld, evaluateScenarioProgress } from '../persistence/scenarios';
import { getEligibleCourses, hostCompetition } from '../systems/competitions';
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
});

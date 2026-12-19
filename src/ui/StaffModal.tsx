import { useState } from 'react';
import {
  DEFAULT_GROUNDSKEEPER_DUTIES,
  DEFAULT_STABLEHAND_DUTIES,
  DEFAULT_TRAINER_DUTIES,
  getTrainerMaxLessonsPerDay,
  getTrainerStatCeiling,
  STAFF_ROLE_DEFS,
} from '../sim/config';
import { getStaffSkillProgress } from '../sim/entities/staffSim';
import {
  countMaintenanceSheds,
  getGroundskeeperTractorSet,
  getMaintenanceShedMonthlyUpkeep,
  getTractorCapacity,
} from '../sim/systems/maintenance';
import type {
  GroundskeeperDuties,
  StablehandDuties,
  StaffRole,
  TrainerDuties,
  WorldState,
} from '../sim/types';

interface StaffModalProps {
  world: WorldState;
  onHireStaff: (role: StaffRole, skill: number) => void;
  onFireStaff: (staffId: string) => void;
  onSetGroundskeeperDuty: (
    staffId: string,
    duty: keyof GroundskeeperDuties,
    enabled: boolean
  ) => void;
  onSetStablehandDuty: (
    staffId: string,
    duty: keyof StablehandDuties,
    enabled: boolean
  ) => void;
  onSetTrainerDuty: (
    staffId: string,
    duty: keyof TrainerDuties,
    enabled: boolean
  ) => void;
  onStartZonePaint: (staffId: string) => void;
  onClearZone: (staffId: string) => void;
  onInspectStaff: (staffId: string) => void;
  onClose: () => void;
}

const ROLES: StaffRole[] = ['stablehand', 'groundskeeper', 'trainer', 'vet', 'farrier'];

const DUTY_ITEMS: { key: keyof GroundskeeperDuties; label: string }[] = [
  { key: 'mowGrass', label: 'Mow Grass' },
  { key: 'repairFences', label: 'Repair Fences' },
  { key: 'harrowAndFooting', label: 'Harrow & Footing' },
  { key: 'pathsAndFlowers', label: 'Paths & Flowers' },
];

const STABLEHAND_DUTY_ITEMS: { key: keyof StablehandDuties; label: string }[] = [
  { key: 'muckStalls', label: 'Muck Stalls' },
  { key: 'feedAndWater', label: 'Feed & Water' },
  { key: 'groomHorses', label: 'Groom Horses' },
  { key: 'leadTurnout', label: 'Lead Turnout' },
  { key: 'cleanTack', label: 'Clean Tack' },
  { key: 'refillFeeders', label: 'Refill Feeders' },
];

const TRAINER_DUTY_ITEMS: { key: keyof TrainerDuties; label: string }[] = [
  { key: 'singleLessons', label: 'Private Lessons' },
  { key: 'groupLessons', label: 'Group Lessons (80% Cap)' },
  { key: 'schoolHorses', label: 'School Horses' },
  { key: 'competitionEscort', label: 'Show Escort' },
];

export function StaffModal({
  world,
  onHireStaff,
  onFireStaff,
  onSetGroundskeeperDuty,
  onSetStablehandDuty,
  onSetTrainerDuty,
  onStartZonePaint,
  onClearZone,
  onInspectStaff,
  onClose,
}: StaffModalProps) {
  const [hireSkill, setHireSkill] = useState(2);
  const monthlyTotal = world.staff.reduce((sum, s) => sum + s.monthlyWage, 0);
  const shedCount = countMaintenanceSheds(world);
  const tractorCap = getTractorCapacity(world);
  const shedUpkeep = getMaintenanceShedMonthlyUpkeep(world);
  const tractorStaffIds = getGroundskeeperTractorSet(world);
  const groundskeeperCount = world.staff.filter((s) => s.role === 'groundskeeper').length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar">
          <span>👷 Estate Staff &amp; Work Zones</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Staff Manager">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group" style={{ fontSize: 12 }}>
            <strong>Hire Skill Tier:</strong>
            {[1, 2, 3, 4, 5].map((lvl) => (
              <button
                key={lvl}
                className={`rct-btn ${hireSkill === lvl ? 'active-accent' : ''}`}
                onClick={() => setHireSkill(lvl)}
                style={{ padding: '2px 7px' }}
              >
                ★ {lvl}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: '#5a4e3f' }}>
            {shedCount > 0 ? (
              <span
                style={{
                  color: groundskeeperCount > tractorCap ? '#9c5a14' : '#246b34',
                  fontWeight: 700,
                  marginRight: 10,
                }}
              >
                🚜 Tractors: {Math.min(groundskeeperCount, tractorCap)}/{groundskeeperCount} covered
                ({shedCount} shed{shedCount > 1 ? 's' : ''} · ${shedUpkeep}/mo)
              </span>
            ) : (
              <span style={{ marginRight: 10 }}>
                Tip: Build a Maintenance Shed ($80/mo) for 3× tractor speed (2 Groundskeepers/shed)
              </span>
            )}
            Monthly Payroll: <strong>${monthlyTotal.toLocaleString()}/mo</strong>
          </div>
        </div>

        <div className="modal-body">
          {(() => {
            const workTicks = Math.max(8, 22 - hireSkill * 3);
            const workSpeedMult = (19 / workTicks).toFixed(1);
            const walkBoostPct = Math.round(((0.11 + hireSkill * 0.015) / 0.125 - 1) * 100);
            const trainerStatGain = Math.max(1, Math.round(1 + hireSkill * 0.6));
            const trainerLessonBonus = hireSkill * 11;
            const trainerHappyBonus = 6 + hireSkill * 2;
            const trainerMaxCap = getTrainerStatCeiling(hireSkill, false);
            const trainerGroupCap = getTrainerStatCeiling(hireSkill, true);
            const trainerDailyCap = getTrainerMaxLessonsPerDay(hireSkill);
            return (
              <div
                className="vet-tip-box"
                style={{
                  marginBottom: 10,
                  background: '#efe7d2',
                  borderColor: '#b59d6b',
                  color: '#3b2e18',
                  fontSize: 11.5,
                }}
              >
                <strong>★ Skill {hireSkill} Benefits:</strong>{' '}
                <strong>{workSpeedMult}×</strong> faster task completion ·{' '}
                <strong>+{walkBoostPct}%</strong> walking speed · Trainers teach up to{' '}
                <strong>{trainerDailyCap} lessons/day</strong>, train stats up to{' '}
                <strong>{trainerMaxCap}</strong> (Group cap: <strong>{trainerGroupCap}</strong>),
                add <strong>+${trainerLessonBonus}</strong> lesson value,{' '}
                <strong>+{trainerStatGain}</strong>/schooling &amp;{' '}
                <strong>+{trainerHappyBonus}</strong> student happiness.{' '}
                <span style={{ color: '#6b5a3e' }}>
                  (Staff also level up on the job to ★5 with a modest 10% loyalty raise!)
                </span>
              </div>
            );
          })()}

          <div className="hire-grid">
            {ROLES.map((role) => {
              const def = STAFF_ROLE_DEFS[role];
              const hireCost = Math.round(def.hireCost * (0.75 + hireSkill * 0.25));
              const wage = Math.round(def.baseMonthlyWage * (0.8 + hireSkill * 0.2));
              return (
                <div key={role} className="entity-card">
                  <div className="entity-card-title">
                    {def.icon} {def.label} (Skill {hireSkill})
                  </div>
                  <div className="entity-card-sub" style={{ marginTop: 4 }}>
                    {def.description}
                  </div>
                  <div className="entity-card-sub" style={{ marginTop: 6 }}>
                    Hire Fee: <strong>${hireCost}</strong> · Wage:{' '}
                    <strong>${wage}/mo</strong>
                  </div>
                  <div className="entity-card-actions" style={{ marginTop: 8 }}>
                    <button
                      className="rct-btn active-accent"
                      onClick={() => onHireStaff(role, hireSkill)}
                      disabled={world.cash < hireCost}
                    >
                      Hire {def.label}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ fontWeight: 700, margin: '14px 0 8px', fontSize: 13 }}>
            Active Roster ({world.staff.length})
          </div>

          {world.staff.length === 0 ? (
            <div className="empty-state">
              No staff hired yet. Hire a <strong>Stablehand</strong> to muck stalls and feed
              horses, a <strong>Farrier</strong> for hooves, and a <strong>Veterinarian</strong>{' '}
              for health checks!
            </div>
          ) : (
            <div className="listing-grid">
              {world.staff.map((s) => {
                const def = STAFF_ROLE_DEFS[s.role];
                return (
                  <div key={s.id} className="entity-card">
                    <div className="entity-card-head" style={{ alignItems: 'center' }}>
                      <span
                        className="zone-swatch"
                        style={{ background: s.zoneColor }}
                        title="Staff Work Zone Color"
                      />
                      <div style={{ flex: 1 }}>
                        <div className="entity-card-title">
                          {def.icon} {s.name}
                        </div>
                        <div className="entity-card-sub">
                          {def.label} · {'★'.repeat(s.skill)} · ${s.monthlyWage}/mo
                          {s.role === 'groundskeeper' && (
                            <span
                              style={{
                                marginLeft: 6,
                                fontWeight: 700,
                                color: tractorStaffIds.has(s.id) ? '#246b34' : '#85653b',
                              }}
                            >
                              · {tractorStaffIds.has(s.id) ? '🚜 Tractor (3×)' : '🚶 On Foot'}
                            </span>
                          )}
                        </div>
                      </div>
                      <span style={{ fontSize: 11, color: '#5a4e3f' }}>
                        Tasks: <strong>{s.tasksCompleted}</strong>
                        {(() => {
                          const prog = getStaffSkillProgress(s);
                          return prog.isMax
                            ? ' · ★5 Max'
                            : ` · ★${s.skill + 1}: ${prog.current}/${prog.needed}`;
                        })()}
                      </span>
                    </div>

                    <div className="entity-card-sub" style={{ marginTop: 5 }}>
                      Status:{' '}
                      <strong
                        style={{ color: (s.restDaysRemaining ?? 0) > 0 ? '#a6382d' : undefined }}
                      >
                        {(s.restDaysRemaining ?? 0) > 0
                          ? `🩹 Recovering from tumble (${s.restDaysRemaining}d rest)`
                          : s.currentTask
                            ? s.currentTask.label
                            : 'Looking for work'}
                      </strong>
                    </div>
                    <div className="entity-card-sub">
                      Work Zone:{' '}
                      <strong>
                        {s.workZone.length === 0
                          ? 'Whole Estate'
                          : `${s.workZone.length} assigned tiles`}
                      </strong>
                    </div>

                    {s.role === 'trainer' && (
                      <div className="entity-card-sub">
                        Lessons Today:{' '}
                        <strong>
                          {s.lessonsToday ?? 0} / {getTrainerMaxLessonsPerDay(s.skill)}
                        </strong>{' '}
                        · Stat Cap: <strong>{getTrainerStatCeiling(s.skill, false)}</strong> (Group:{' '}
                        <strong>{getTrainerStatCeiling(s.skill, true)}</strong>)
                      </div>
                    )}

                    {s.role === 'groundskeeper' && (
                      <div className="duty-grid">
                        {DUTY_ITEMS.map((d) => {
                          const duties = s.duties ?? DEFAULT_GROUNDSKEEPER_DUTIES;
                          return (
                            <label key={d.key} className="duty-checkbox">
                              <input
                                type="checkbox"
                                checked={duties[d.key]}
                                onChange={(e) =>
                                  onSetGroundskeeperDuty(s.id, d.key, e.target.checked)
                                }
                              />
                              <span>{d.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {s.role === 'stablehand' && (
                      <div className="duty-grid">
                        {STABLEHAND_DUTY_ITEMS.map((d) => {
                          const duties = s.stablehandDuties ?? DEFAULT_STABLEHAND_DUTIES;
                          return (
                            <label key={d.key} className="duty-checkbox">
                              <input
                                type="checkbox"
                                checked={duties[d.key]}
                                onChange={(e) =>
                                  onSetStablehandDuty(s.id, d.key, e.target.checked)
                                }
                              />
                              <span>{d.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {s.role === 'trainer' && (
                      <div className="duty-grid">
                        {TRAINER_DUTY_ITEMS.map((d) => {
                          const duties = s.trainerDuties ?? DEFAULT_TRAINER_DUTIES;
                          return (
                            <label key={d.key} className="duty-checkbox">
                              <input
                                type="checkbox"
                                checked={duties[d.key]}
                                onChange={(e) =>
                                  onSetTrainerDuty(s.id, d.key, e.target.checked)
                                }
                              />
                              <span>{d.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    <div className="entity-card-actions">
                      <button
                        className="rct-btn active-accent"
                        onClick={() => {
                          onStartZonePaint(s.id);
                          onClose();
                        }}
                      >
                        🗺️ Paint Zone
                      </button>
                      {s.workZone.length > 0 && (
                        <button className="rct-btn" onClick={() => onClearZone(s.id)}>
                          Clear Zone
                        </button>
                      )}
                      <button
                        className="rct-btn"
                        onClick={() => {
                          onInspectStaff(s.id);
                          onClose();
                        }}
                      >
                        Inspect
                      </button>
                      <button
                        className="rct-btn danger"
                        onClick={() => onFireStaff(s.id)}
                      >
                        Fire
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { BREED_DEFS, COMPETITION_TIER_DEFS, DISCIPLINE_LABELS } from '../sim/config';
import { getEligibleCourses } from '../sim/systems/competitions';
import type {
  CompetitionDiscipline,
  CompetitionRecord,
  CompetitionTier,
  WorldState,
} from '../sim/types';

interface EventsModalProps {
  world: WorldState;
  lastRecord: CompetitionRecord | null;
  onHostEvent: (
    discipline: CompetitionDiscipline,
    courseId: string,
    tier: CompetitionTier,
    enteredHorseIds: string[]
  ) => void;
  onClose: () => void;
}

const DISCIPLINES: CompetitionDiscipline[] = ['dressage', 'jumping', 'xc', 'racing'];
const TIERS: CompetitionTier[] = ['local', 'regional', 'championship'];

export function EventsModal({
  world,
  lastRecord,
  onHostEvent,
  onClose,
}: EventsModalProps) {
  const [discipline, setDiscipline] = useState<CompetitionDiscipline>('racing');
  const [tier, setTier] = useState<CompetitionTier>('local');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [enteredIds, setEnteredIds] = useState<string[]>([]);

  const courses = getEligibleCourses(world, discipline);
  const activeCourseId = courses.some((c) => c.id === selectedCourseId)
    ? selectedCourseId
    : (courses[0]?.id ?? '');
  const activeCourse = courses.find((c) => c.id === activeCourseId) ?? null;
  const tierDef = COMPETITION_TIER_DEFS[tier];

  const eligibleHorses = world.horses.filter(
    (h) => h.ageYears >= 3 && h.condition === 'healthy' && (h.restDaysRemaining ?? 0) === 0
  );

  const toggleHorse = (id: string) => {
    setEnteredIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const estRevenue = activeCourse
    ? tierDef.entryFeeRevenue + activeCourse.linkedGrandstands * tierDef.spectatorBonusPerStand
    : tierDef.entryFeeRevenue;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar barn">
          <span>🏆 Competitions &amp; Race Days</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Events Modal">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group">
            {DISCIPLINES.map((d) => {
              const info = DISCIPLINE_LABELS[d];
              return (
                <button
                  key={d}
                  className={`rct-btn ${discipline === d ? 'active-accent' : ''}`}
                  onClick={() => setDiscipline(d)}
                >
                  {info.icon} {info.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="modal-body">
          <div className="ledger-columns">
            <div className="entity-card">
              <div className="entity-card-title" style={{ marginBottom: 8 }}>
                1. Select Venue &amp; Event Tier
              </div>
              {courses.length === 0 ? (
                <div className="empty-state" style={{ padding: 14 }}>
                  No eligible {DISCIPLINE_LABELS[discipline].label} course built yet!
                  <div style={{ marginTop: 4 }}>
                    {discipline === 'dressage' &&
                      'Build a fenced Fiber-Sand/Sand Dressage Arena with Dressage Letters.'}
                    {discipline === 'jumping' &&
                      'Build an enclosed Show Jumping Arena with 2+ jumps.'}
                    {discipline === 'xc' &&
                      'Place an XC Start Box with 2+ Cross-Country obstacles.'}
                    {discipline === 'racing' &&
                      'Complete a closed circuit in the Race Track Builder.'}
                  </div>
                </div>
              ) : (
                <>
                  <div className="inspector-field" style={{ marginTop: 0 }}>
                    <label>Course Venue</label>
                    <select
                      value={activeCourseId}
                      onChange={(e) => setSelectedCourseId(e.target.value)}
                    >
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.ratingSummary})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ marginTop: 10 }}>
                    <div className="feed-plan-label">Competition Tier</div>
                    <div className="pill-row">
                      {TIERS.map((t) => (
                        <button
                          key={t}
                          className={`pill-chip ${tier === t ? 'active' : ''}`}
                          onClick={() => setTier(t)}
                        >
                          {COMPETITION_TIER_DEFS[t].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="kv-grid" style={{ marginTop: 10 }}>
                    <span className="kv-label">Hosting Cost</span>
                    <span className="kv-value">${tierDef.hostCost}</span>
                    <span className="kv-label">Est. Entry &amp; Stands</span>
                    <span className="kv-value" style={{ color: '#246b34' }}>
                      +${estRevenue}
                    </span>
                    <span className="kv-label">1st / 2nd / 3rd Purse</span>
                    <span className="kv-value">
                      ${tierDef.firstPrize} / ${tierDef.secondPrize} / ${tierDef.thirdPrize}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="entity-card">
              <div className="entity-card-title" style={{ marginBottom: 8 }}>
                2. Enter Your Horses (up to 2)
              </div>
              {eligibleHorses.length === 0 ? (
                <div className="empty-state" style={{ padding: 14 }}>
                  No healthy adult horses to enter — you can still host the event for visitor
                  entry fees &amp; grandstand ticket revenue!
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 165, overflowY: 'auto' }}>
                  {eligibleHorses.map((h) => {
                    const checked = enteredIds.includes(h.id);
                    const keyStat =
                      discipline === 'dressage'
                        ? `Grace ${h.stats.grace}`
                        : discipline === 'jumping'
                          ? `Agility ${h.stats.agility}`
                          : discipline === 'xc'
                            ? `Sta ${h.stats.stamina} / Agi ${h.stats.agility}`
                            : `Speed ${h.stats.speed} / Sta ${h.stats.stamina}`;
                    return (
                      <label key={h.id} className="facility-list-item" style={{ marginBottom: 0 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleHorse(h.id)}
                          />
                          <strong>{h.name}</strong> ({BREED_DEFS[h.breed].label})
                        </span>
                        <span style={{ fontSize: 11, color: '#246b34' }}>{keyStat}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              <button
                className="rct-btn active-accent"
                style={{ width: '100%', marginTop: 10, padding: '7px 10px' }}
                disabled={!activeCourse || world.cash < tierDef.hostCost}
                onClick={() => {
                  if (!activeCourse) return;
                  onHostEvent(discipline, activeCourse.id, tier, enteredIds);
                }}
              >
                🏆 Host {tierDef.label} (-${tierDef.hostCost})
              </button>
            </div>
          </div>

          {lastRecord && (
            <div className="entity-card" style={{ marginTop: 12, borderColor: '#2d5a3b' }}>
              <div className="entity-card-title" style={{ marginBottom: 6 }}>
                🎉 Results: {lastRecord.name} at {lastRecord.courseName}
              </div>
              <div style={{ fontSize: 11, color: '#5a4e3f', marginBottom: 6 }}>
                Gate &amp; Entry Revenue: <strong>+${lastRecord.eventRevenue}</strong> · Estate
                Purses Won: <strong>+${lastRecord.prizePayout}</strong>
              </div>
              <div className="podium-list">
                {lastRecord.entries.map((e) => (
                  <div
                    key={`${e.place}-${e.horseName}`}
                    className={`podium-row ${e.horseId ? 'estate-entry' : ''}`}
                  >
                    <span>
                      {e.place === 1
                        ? '🥇'
                        : e.place === 2
                          ? '🥈'
                          : e.place === 3
                            ? '🥉'
                            : `#${e.place}`}{' '}
                      <strong>{e.horseName}</strong> ({e.owner})
                      {e.injured && (
                        <span style={{ marginLeft: 6, color: '#a6382d', fontWeight: 700, fontSize: 11 }}>
                          🩹 Minor Strain
                        </span>
                      )}
                    </span>
                    <span>
                      Score <strong>{e.score.toFixed(1)}</strong>
                      {e.prize > 0 ? ` · +$${e.prize}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(world.competitionHistory?.length ?? 0) > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 5 }}>
                Recent Estate Events ({world.competitionHistory.length})
              </div>
              <ul className="activity-log" style={{ maxHeight: 110 }}>
                {world.competitionHistory.map((ev) => (
                  <li key={ev.id}>
                    • [{ev.dayStamp}] <strong>{ev.name}</strong> at {ev.courseName} — Winner:{' '}
                    {ev.entries[0]?.horseName} (+${ev.eventRevenue + ev.prizePayout})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

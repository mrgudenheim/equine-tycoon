import { SCENARIO_DEFS } from '../sim/config';
import { evaluateScenarioProgress } from '../sim/persistence/scenarios';
import type { ScenarioId, WorldState } from '../sim/types';

interface ScenariosModalProps {
  world: WorldState;
  onStartScenario: (id: ScenarioId) => void;
  onClose: () => void;
}

const SCENARIO_ORDER: ScenarioId[] = [
  'riding_school',
  'eventing_estate',
  'derby_downs',
  'sandbox',
];

export function ScenariosModal({
  world,
  onStartScenario,
  onClose,
}: ScenariosModalProps) {
  const progress = evaluateScenarioProgress(world);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar">
          <span>🎯 Scenario Objectives &amp; New Estate Modes</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Scenarios">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="entity-card" style={{ marginBottom: 14 }}>
            <div className="entity-card-title" style={{ marginBottom: 4 }}>
              Current Mode: {SCENARIO_DEFS[progress.scenarioId].icon} {progress.title}
              {progress.allCompleted && (
                <span style={{ color: '#246b34', marginLeft: 8 }}>🏆 COMPLETED!</span>
              )}
            </div>
            <div className="entity-card-sub" style={{ marginBottom: 8 }}>
              {progress.description}
            </div>

            {progress.goals.length === 0 ? (
              <div style={{ fontSize: 12, color: '#246b34', fontWeight: 600 }}>
                🎨 Freeform Sandbox — Build and expand at your own pace with no deadlines!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {progress.goals.map((g, i) => (
                  <div key={i} className={`podium-row ${g.completed ? 'estate-entry' : ''}`}>
                    <span>
                      {g.completed ? '✅' : '⬜'} <strong>{g.label}</strong>
                    </span>
                    <span style={{ fontWeight: 700 }}>{g.currentText}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
            Start a New Scenario or Sandbox Estate
          </div>
          <div className="listing-grid">
            {SCENARIO_ORDER.map((id) => {
              const def = SCENARIO_DEFS[id];
              const isCurrent = world.scenarioId === id;
              return (
                <div key={id} className="entity-card">
                  <div className="entity-card-head" style={{ alignItems: 'center' }}>
                    <div style={{ flex: 1 }}>
                      <div className="entity-card-title">
                        {def.icon} {def.title}
                      </div>
                      <div className="entity-card-sub">
                        Difficulty: <strong>{def.difficulty}</strong> · Starting Cash:{' '}
                        <strong>${def.startingCash.toLocaleString()}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="entity-card-sub" style={{ marginTop: 6 }}>
                    {def.description}
                  </div>
                  <div className="entity-card-actions">
                    <button
                      className={`rct-btn ${isCurrent ? '' : 'active-accent'}`}
                      onClick={() => {
                        onStartScenario(id);
                        onClose();
                      }}
                    >
                      {isCurrent ? 'Restart Scenario' : 'Start This Mode'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { BIOME_DEFS, BIOME_ORDER, SCENARIO_DEFS } from '../sim/config';
import { evaluateScenarioProgress } from '../sim/persistence/scenarios';
import type { BiomeId, ScenarioId, WorldState } from '../sim/types';

interface ScenariosModalProps {
  world: WorldState;
  onStartScenario: (id: ScenarioId, biome?: BiomeId) => void;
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
  const currentBiomeDef = BIOME_DEFS[world.biome ?? 'meadow'] ?? BIOME_DEFS.meadow;
  const [selectedBiome, setSelectedBiome] = useState<BiomeId | 'default'>('default');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar">
          <span>🎯 Scenario Objectives, Biomes &amp; New Estate Modes</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Scenarios">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="entity-card" style={{ marginBottom: 14 }}>
            <div className="entity-card-title" style={{ marginBottom: 4 }}>
              Current Mode: {SCENARIO_DEFS[progress.scenarioId].icon} {progress.title} ·{' '}
              <span style={{ fontWeight: 600, fontSize: 12, color: '#3b5740' }}>
                {currentBiomeDef.icon} {currentBiomeDef.label}
              </span>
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

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
              marginBottom: 8,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 13 }}>
              1. Choose Estate Biome (Optional Override)
            </div>
            <button
              className={`rct-btn ${selectedBiome === 'default' ? 'active-accent' : ''}`}
              style={{ padding: '2px 8px', fontSize: 11 }}
              onClick={() => setSelectedBiome('default')}
            >
              Use Each Mode's Signature Biome
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 160px), 1fr))',
              gap: 8,
              marginBottom: 14,
            }}
          >
            {BIOME_ORDER.map((bid) => {
              const b = BIOME_DEFS[bid];
              const active = selectedBiome === bid;
              return (
                <button
                  key={bid}
                  className="entity-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: active ? '#2d633b' : undefined,
                    background: active ? '#e3f0e5' : undefined,
                    padding: '8px 10px',
                  }}
                  onClick={() => setSelectedBiome(active ? 'default' : bid)}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 3,
                    }}
                  >
                    <strong style={{ fontSize: 12.5 }}>
                      {b.icon} {b.label}
                    </strong>
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        background: b.grassHex,
                        border: '1px solid #3b2e1e',
                        display: 'inline-block',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: '#5a4e3f', marginBottom: 4 }}>{b.tagline}</div>
                  <div style={{ fontSize: 10.5, color: '#245230', fontWeight: 600 }}>
                    {b.perks.join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>

          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
            2. Start a New Scenario or Sandbox Estate
          </div>
          <div className="listing-grid">
            {SCENARIO_ORDER.map((id) => {
              const def = SCENARIO_DEFS[id];
              const targetBiome = selectedBiome === 'default' ? def.defaultBiome : selectedBiome;
              const targetBiomeDef = BIOME_DEFS[targetBiome];
              const isCurrent = world.scenarioId === id && (world.biome ?? 'meadow') === targetBiome;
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
                      <div className="entity-card-sub">
                        Biome:{' '}
                        <strong>
                          {targetBiomeDef.icon} {targetBiomeDef.label}
                        </strong>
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
                        onStartScenario(id, targetBiome);
                        onClose();
                      }}
                    >
                      {isCurrent ? 'Restart Scenario' : `Start in ${targetBiomeDef.label}`}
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

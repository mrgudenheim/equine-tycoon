import { useState } from 'react';
import { BREED_DEFS } from '../sim/config';
import { previewBreedingOutcomes } from '../sim/entities/breeding';
import {
  getAvailablePastures,
  getAvailableStalls,
  getDaysUntilMarketRefresh,
  getPrePurchaseExamCost,
  MARKET_PASSIVE_INTERVAL_DAYS,
  MARKET_REFRESH_COST,
} from '../sim/entities/horseSim';
import type { WorldState } from '../sim/types';
import { HorsePortrait } from './HorsePortrait';

interface HorseMarketModalProps {
  world: WorldState;
  initialTab?: 'market' | 'herd' | 'breeding';
  onBuyHorse: (listingId: string) => void;
  onVetExam: (listingId: string) => void;
  onRefreshMarket: () => void;
  onSellHorse: (horseId: string) => void;
  onInspectHorse: (horseId: string) => void;
  onBreedHorse: (
    damId: string,
    sireChoice: { kind: 'owned'; horseId: string } | { kind: 'stud'; studId: string }
  ) => void;
  onOpenBoarding: () => void;
  onClose: () => void;
}

function formatTrait(trait: string): string {
  return trait.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function HorseMarketModal({
  world,
  initialTab = 'market',
  onBuyHorse,
  onVetExam,
  onRefreshMarket,
  onSellHorse,
  onInspectHorse,
  onBreedHorse,
  onOpenBoarding,
  onClose,
}: HorseMarketModalProps) {
  const [tab, setTab] = useState<'market' | 'herd' | 'breeding'>(initialTab);
  const [selectedDamId, setSelectedDamId] = useState<string>('');
  const [selectedSireKey, setSelectedSireKey] = useState<string>('');

  const eligibleMares = world.horses.filter(
    (h) =>
      !h.isBoarded &&
      h.sex === 'mare' &&
      h.ageYears >= 3 &&
      !h.pregnancy &&
      h.condition === 'healthy' &&
      (h.restDaysRemaining ?? 0) === 0
  );
  const ownedStallions = world.horses.filter(
    (h) => !h.isBoarded && h.sex === 'stallion' && h.ageYears >= 3 && h.condition === 'healthy'
  );
  const pregnantMares = world.horses.filter((h) => Boolean(h.pregnancy));

  const activeDam =
    eligibleMares.find((m) => m.id === selectedDamId) ?? eligibleMares[0] ?? null;
  const studOptions = [
    ...ownedStallions.map((s) => ({
      key: `owned:${s.id}`,
      label: `${s.name} (Owned ${BREED_DEFS[s.breed].label} — Free!)`,
      fee: 0,
      genetics: s.genetics,
      potentials: s.potentials,
      choice: { kind: 'owned' as const, horseId: s.id },
    })),
    ...(world.studDirectory ?? []).map((st) => ({
      key: `stud:${st.id}`,
      label: `${st.name} (${st.appearance.label} ${BREED_DEFS[st.breed].label} — $${st.studFee})`,
      fee: st.studFee,
      genetics: st.genetics,
      potentials: st.potentials,
      choice: { kind: 'stud' as const, studId: st.id },
    })),
  ];
  const activeSire =
    studOptions.find((o) => o.key === selectedSireKey) ?? studOptions[0] ?? null;
  const preview =
    activeDam && activeSire
      ? previewBreedingOutcomes(activeDam, activeSire.genetics, activeSire.potentials)
      : null;
  const freeStalls = getAvailableStalls(world).length;
  const freePastureSlots = getAvailablePastures(world).reduce(
    (sum, p) => sum + Math.max(0, p.capacity - world.horses.filter((h) => h.assignedPastureId === p.id).length),
    0
  );
  const hasHousing = freeStalls > 0 || freePastureSlots > 0;
  const examCost = getPrePurchaseExamCost(world);
  const daysUntilMarket = getDaysUntilMarketRefresh(world);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar barn">
          <span>🐴 Horse Market &amp; Estate Herd</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Horse Market">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group">
            <button
              className={`rct-btn ${tab === 'market' ? 'active-accent' : ''}`}
              onClick={() => setTab('market')}
            >
              🛒 Market Listings ({world.market.length})
            </button>
            <button
              className={`rct-btn ${tab === 'herd' ? 'active-accent' : ''}`}
              onClick={() => setTab('herd')}
            >
              🐎 My Herd ({world.horses.length})
            </button>
            <button
              className={`rct-btn ${tab === 'breeding' ? 'active-accent' : ''}`}
              onClick={() => setTab('breeding')}
            >
              💕 Breeding Barn
            </button>
            <button
              className="rct-btn"
              onClick={onOpenBoarding}
              title="Open Horse Boarding Contracts & Prospective Inquiries"
            >
              🤝 Boarders ({world.boardingContracts?.length ?? 0})
            </button>
          </div>

          <div className="top-group" style={{ fontSize: 11, color: '#5a4e3f' }}>
            <span>
              Open Housing: <strong>{freeStalls} stalls</strong> ·{' '}
              <strong>{freePastureSlots} pasture slots</strong>
            </span>
            {tab === 'market' && (
              <>
                <span
                  style={{ fontSize: 11, color: '#3b5c43', fontWeight: 600 }}
                  title={`2 listings passively rotate out for new arrivals every ${MARKET_PASSIVE_INTERVAL_DAYS} days`}
                >
                  New arrivals in {daysUntilMarket <= 1 ? '1d' : `${daysUntilMarket}d`}
                </span>
                <button
                  className="rct-btn"
                  onClick={onRefreshMarket}
                  disabled={world.cash < MARKET_REFRESH_COST}
                  title={`Pay $${MARKET_REFRESH_COST} to immediately refresh all 7 market listings`}
                >
                  🔄 Refresh All (${MARKET_REFRESH_COST})
                </button>
              </>
            )}
          </div>
        </div>

        {!hasHousing && tab === 'market' && (
          <div className="modal-alert">
            ⚠ Build at least one <strong>Barn Stall</strong> or enclose a{' '}
            <strong>Pasture</strong> (4+ tiles) before purchasing a horse.
          </div>
        )}

        <div className="modal-body">
          {tab === 'market' ? (
            <div className="listing-grid">
              {world.market.map((listing) => {
                const h = listing.horse;
                const breed = BREED_DEFS[h.breed];
                const canAfford = world.cash >= listing.askingPrice;
                return (
                  <div key={listing.id} className="entity-card">
                    <div className="entity-card-head">
                      <HorsePortrait horse={h} />
                      <div style={{ flex: 1 }}>
                        <div className="entity-card-title">{h.name}</div>
                        <div className="entity-card-sub">
                          {breed.label} · {h.ageYears} yr {h.sex}
                        </div>
                        <div className="entity-card-sub">
                          Coat: <strong>{h.appearance.label}</strong>
                        </div>
                      </div>
                      <div className="price-badge">${listing.askingPrice.toLocaleString()}</div>
                    </div>

                    <div className="mini-stats">
                      <span>SPD {h.stats.speed}/{h.potentials.speed}</span>
                      <span>STA {h.stats.stamina}/{h.potentials.stamina}</span>
                      <span>AGI {h.stats.agility}/{h.potentials.agility}</span>
                      <span>GRC {h.stats.grace}/{h.potentials.grace}</span>
                      <span>TMP {h.stats.temperament}</span>
                      <span>
                        Health:{' '}
                        {listing.vetExamined ? (
                          <strong>{formatTrait(h.healthTrait)}</strong>
                        ) : (
                          <em>Unchecked</em>
                        )}
                      </span>
                    </div>

                    <div className="entity-card-actions">
                      {!listing.vetExamined && (
                        <button
                          className="rct-btn"
                          onClick={() => onVetExam(listing.id)}
                          disabled={world.cash < examCost}
                          title="Have a veterinarian reveal hidden health traits before buying"
                        >
                          🩺 Vet Exam (${examCost})
                        </button>
                      )}
                      <button
                        className="rct-btn active-accent"
                        onClick={() => onBuyHorse(listing.id)}
                        disabled={!canAfford || !hasHousing}
                      >
                        Buy Horse
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : tab === 'breeding' ? (
            <div>
              {pregnantMares.length > 0 && (
                <div className="entity-card" style={{ marginBottom: 12, borderColor: '#2d5a3b' }}>
                  <div className="entity-card-title" style={{ marginBottom: 6 }}>
                    🤰 Expecting Mares ({pregnantMares.length})
                  </div>
                  {pregnantMares.map((m) => (
                    <div key={m.id} className="podium-row estate-entry" style={{ marginBottom: 4 }}>
                      <span>
                        <strong>{m.name}</strong> × {m.pregnancy?.sireName}
                      </span>
                      <span>
                        <strong>{m.pregnancy?.daysRemaining} days</strong> until foaling
                        {(m.pregnancy?.alfalfaBonusDays ?? 0) >= 4 ? ' · 🌿 Alfalfa Bonus Active!' : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {eligibleMares.length === 0 ? (
                <div className="empty-state">
                  Buy an adult healthy <strong>Mare</strong> in Market Listings to start breeding
                  homegrown foals with inherited coat genetics &amp; pedigrees!
                </div>
              ) : (
                <div className="ledger-columns">
                  <div className="entity-card">
                    <div className="entity-card-title" style={{ marginBottom: 8 }}>
                      1. Select Dam (Mare) &amp; Sire (Stallion / External Stud)
                    </div>
                    <div className="inspector-field" style={{ marginTop: 0 }}>
                      <label>Mare (Dam)</label>
                      <select
                        value={activeDam?.id ?? ''}
                        onChange={(e) => setSelectedDamId(e.target.value)}
                      >
                        {eligibleMares.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.appearance.label} {BREED_DEFS[m.breed].label})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="inspector-field">
                      <label>Sire (Owned Stallion or Champion Stud Directory)</label>
                      <select
                        value={activeSire?.key ?? ''}
                        onChange={(e) => setSelectedSireKey(e.target.value)}
                      >
                        {studOptions.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="entity-card-sub" style={{ marginTop: 8 }}>
                      Tip: Feeding a pregnant mare <strong>🌿 Alfalfa Hay</strong> during gestation
                      grants her foal a <strong>+5 genetic stat potential bonus</strong>!
                    </div>
                    <button
                      className="rct-btn active-accent"
                      style={{ width: '100%', marginTop: 10, padding: '7px 10px' }}
                      disabled={!activeDam || !activeSire || world.cash < (activeSire?.fee ?? 0)}
                      onClick={() => {
                        if (!activeDam || !activeSire) return;
                        onBreedHorse(activeDam.id, activeSire.choice);
                      }}
                    >
                      💕 Breed {activeDam?.name}{' '}
                      {activeSire && activeSire.fee > 0 ? `(-$${activeSire.fee} Stud Fee)` : '(Free)'}
                    </button>
                  </div>

                  {preview && (
                    <div className="entity-card">
                      <div className="entity-card-title" style={{ marginBottom: 8 }}>
                        2. Genetic Coat &amp; Potential Forecast
                      </div>
                      <div className="feed-plan-label">Likely Coat Colors</div>
                      <div className="pill-row" style={{ marginBottom: 10 }}>
                        {preview.possibleCoats.map((c) => (
                          <span key={c.label} className="pill-chip">
                            {c.label} ({c.pct}%)
                          </span>
                        ))}
                      </div>
                      <div className="feed-plan-label">Expected Foal Stat Potentials</div>
                      <div className="kv-grid" style={{ marginBottom: 0 }}>
                        <span className="kv-label">Speed</span>
                        <span className="kv-value">
                          {preview.expectedRange.speed[0]} – {preview.expectedRange.speed[1]}
                        </span>
                        <span className="kv-label">Stamina</span>
                        <span className="kv-value">
                          {preview.expectedRange.stamina[0]} – {preview.expectedRange.stamina[1]}
                        </span>
                        <span className="kv-label">Agility (Jumping)</span>
                        <span className="kv-value">
                          {preview.expectedRange.agility[0]} – {preview.expectedRange.agility[1]}
                        </span>
                        <span className="kv-label">Grace (Dressage)</span>
                        <span className="kv-value">
                          {preview.expectedRange.grace[0]} – {preview.expectedRange.grace[1]}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : world.horses.length === 0 ? (
            <div className="empty-state">
              You don't own any horses yet! Switch to <strong>Market Listings</strong> to buy
              your first horse.
            </div>
          ) : (
            <div className="listing-grid">
              {world.horses.map((h) => {
                const breed = BREED_DEFS[h.breed];
                return (
                  <div key={h.id} className="entity-card">
                    <div className="entity-card-head">
                      <HorsePortrait horse={h} />
                      <div style={{ flex: 1 }}>
                        <div className="entity-card-title">
                          {h.name}
                          {h.isBoarded && (
                            <span
                              style={{
                                marginLeft: 6,
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: 3,
                                background: '#e7dcc2',
                                border: '1px solid #9e8a62',
                                color: '#5c4623',
                              }}
                            >
                              🤝 Boarded
                            </span>
                          )}
                        </div>
                        <div className="entity-card-sub">
                          {breed.label} · {h.appearance.label}
                          {h.isBoarded && h.ownerName ? ` · Owner: ${h.ownerName}` : ''}
                        </div>
                        <div className="entity-card-sub">
                          Status:{' '}
                          <strong
                            style={{
                              color: h.condition === 'healthy' ? '#246b34' : '#a6382d',
                            }}
                          >
                            {formatTrait(h.condition)}
                          </strong>
                          {(h.restDaysRemaining ?? 0) > 0 && (
                            <span style={{ color: '#9c4d14', fontWeight: 700 }}>
                              {' '}· 🛌 {h.restDaysRemaining}d Rest
                            </span>
                          )}{' '}
                          · Happy {Math.round(h.needs.happiness)}%
                        </div>
                      </div>
                      {h.isBoarded ? (
                        <div
                          className="price-badge"
                          style={{ background: '#4b6575' }}
                          title="Owned by a paying boarding client"
                        >
                          Boarded
                        </div>
                      ) : (
                        <div className="price-badge">${h.marketValue.toLocaleString()}</div>
                      )}
                    </div>

                    <div className="mini-stats">
                      <span>Hunger {Math.round(h.needs.hunger)}%</span>
                      <span>Thirst {Math.round(h.needs.thirst)}%</span>
                      <span>Hooves {Math.round(h.needs.hooves)}%</span>
                      <span>Groom {Math.round(h.needs.grooming)}%</span>
                      <span>Health {Math.round(h.needs.health)}%</span>
                      <span>Energy {Math.round(h.needs.energy)}%</span>
                    </div>

                    <div className="entity-card-actions">
                      <button
                        className="rct-btn"
                        onClick={() => {
                          onInspectHorse(h.id);
                          onClose();
                        }}
                      >
                        🔍 Inspect &amp; Assign
                      </button>
                      {h.isBoarded ? (
                        <span
                          style={{
                            fontSize: 11,
                            color: '#5a4e3f',
                            alignSelf: 'center',
                            fontStyle: 'italic',
                          }}
                          title="Manage or cancel boarding contracts in Board → Boarding"
                        >
                          Client-owned (manage in Board)
                        </span>
                      ) : (
                        <button
                          className="rct-btn danger"
                          onClick={() => onSellHorse(h.id)}
                        >
                          Sell (${h.marketValue.toLocaleString()})
                        </button>
                      )}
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

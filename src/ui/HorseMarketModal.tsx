import { useState } from 'react';
import { BOARDING_TIER_DEFS, BREED_DEFS, getPrestigeTier, PRESTIGE_TIERS } from '../sim/config';
import { previewBreedingOutcomes } from '../sim/entities/breeding';
import {
  getAvailablePastures,
  getAvailableStalls,
  getDaysUntilMarketRefresh,
  getPastureHorseCount,
  getPrePurchaseExamCost,
  MARKET_PASSIVE_INTERVAL_DAYS,
  MARKET_REFRESH_COST,
} from '../sim/entities/horseSim';
import {
  BOARDING_PASSIVE_INTERVAL_DAYS,
  BOARDING_REFRESH_COST,
  getDaysUntilBoardingRefresh,
} from '../sim/systems/economy';
import type { WorldState } from '../sim/types';
import { HorsePortrait } from './HorsePortrait';

export type HorseModalTab = 'herd' | 'boarding' | 'market' | 'breeding';

interface HorseMarketModalProps {
  world: WorldState;
  initialTab?: HorseModalTab;
  onBuyHorse: (listingId: string) => void;
  onVetExam: (listingId: string) => void;
  onRefreshMarket: () => void;
  onSellHorse: (horseId: string) => void;
  onInspectHorse: (horseId: string) => void;
  onBreedHorse: (
    damId: string,
    sireChoice: { kind: 'owned'; horseId: string } | { kind: 'stud'; studId: string }
  ) => void;
  onAcceptBoarding: (inquiryId: string) => void;
  onCancelBoarding: (contractId: string) => void;
  onRefreshInquiries: () => void;
  onClose: () => void;
}

function formatTrait(trait: string): string {
  return trait.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function HorseMarketModal({
  world,
  initialTab = 'herd',
  onBuyHorse,
  onVetExam,
  onRefreshMarket,
  onSellHorse,
  onInspectHorse,
  onBreedHorse,
  onAcceptBoarding,
  onCancelBoarding,
  onRefreshInquiries,
  onClose,
}: HorseMarketModalProps) {
  const [tab, setTab] = useState<HorseModalTab>(initialTab);
  const [herdFilter, setHerdFilter] = useState<'all' | 'owned' | 'boarded'>('all');
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [selectedDamId, setSelectedDamId] = useState<string>('');
  const [selectedSireKey, setSelectedSireKey] = useState<string>('');
  const currentPrestige = getPrestigeTier(world.estateRating);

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
          <span>🐴 Horses, Boarders &amp; Breeding</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Horse Market">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group">
            <button
              className={`rct-btn ${tab === 'herd' ? 'active-accent' : ''}`}
              onClick={() => setTab('herd')}
            >
              🐎 My Herd ({world.horses.length})
            </button>
            <button
              className={`rct-btn ${tab === 'boarding' ? 'active-accent' : ''}`}
              onClick={() => setTab('boarding')}
              title="Active Boarding Contracts & Prospective Inquiries"
            >
              🤝 Boarders ({world.boardingContracts?.length ?? 0})
            </button>
            <button
              className={`rct-btn ${tab === 'market' ? 'active-accent' : ''}`}
              onClick={() => setTab('market')}
            >
              🛒 Market ({world.market.length})
            </button>
            <button
              className={`rct-btn ${tab === 'breeding' ? 'active-accent' : ''}`}
              onClick={() => setTab('breeding')}
            >
              💕 Breeding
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
          ) : tab === 'boarding' ? (
            <div>
              {(() => {
                const freePastureBoarding = getAvailablePastures(world).reduce(
                  (sum, p) => sum + Math.max(0, p.capacity - getPastureHorseCount(world, p.id)),
                  0
                );
                return (
                  <div
                    className={freePastureBoarding === 0 ? 'modal-alert' : 'vet-tip-box'}
                    style={{ marginBottom: 10, borderRadius: 3 }}
                  >
                    <strong>Available Boarding Capacity:</strong>{' '}
                    <strong>{freePastureBoarding}</strong> open pasture slot
                    {freePastureBoarding === 1 ? '' : 's'} ·{' '}
                    <strong>{freeStalls}</strong> open barn stall{freeStalls === 1 ? '' : 's'} ·{' '}
                    <span>
                      Estate Prestige: <strong>{currentPrestige.label}</strong> (
                      {currentPrestige.boardingFeeMult.toFixed(2)}× new contract fees)
                    </span>
                    {freePastureBoarding === 0
                      ? ' — enclose a Pasture (or add capacity) to accept boarders!'
                      : freeStalls === 0
                        ? ' — Basic Field Board available now; build Barn Stalls for Full Turnout & Premium Sport!'
                        : ''}
                  </div>
                );
              })()}

              <div style={{ fontWeight: 700, marginBottom: 8 }}>
                Active Boarding Contracts ({world.boardingContracts?.length ?? 0})
              </div>

              {(world.boardingContracts?.length ?? 0) === 0 ? (
                <div className="empty-state" style={{ marginBottom: 14 }}>
                  No boarded horses yet. Accept an inquiry below to earn recurring monthly stall &amp;
                  pasture boarding income!
                </div>
              ) : (
                <div className="listing-grid" style={{ marginBottom: 14 }}>
                  {world.boardingContracts.map((c) => {
                    const horse = world.horses.find((h) => h.id === c.horseId);
                    const def = BOARDING_TIER_DEFS[c.tier];
                    const signedTier = PRESTIGE_TIERS.find((t) => t.id === c.signedPrestigeTier);
                    const confirming = confirmCancelId === c.id;
                    return (
                      <div key={c.id} className="entity-card">
                        <div className="entity-card-head">
                          {horse && <HorsePortrait horse={horse} width={58} height={42} />}
                          <div style={{ flex: 1 }}>
                            <div className="entity-card-title">
                              {c.horseName} (Owner: {c.ownerName})
                            </div>
                            <div className="entity-card-sub">
                              {def.label}
                              {signedTier ? ` · ${signedTier.label} Rate` : ''}
                            </div>
                            <div className="entity-card-sub">
                              Happiness: <strong>{Math.round(horse?.needs.happiness ?? 0)}%</strong>{' '}
                              (min {c.minHappiness}%) · Active {c.monthsActive} mo
                              {c.unhappyDays > 0 && (
                                <span style={{ color: '#c43e2f', fontWeight: 700 }}>
                                  {' '}· ⚠️ Unhappy {c.unhappyDays}/4d
                                </span>
                              )}
                            </div>
                            {c.lastDissatisfactionReason && (
                              <div
                                className="entity-card-sub"
                                style={{ color: '#9e2e24', fontStyle: 'italic', marginTop: 2 }}
                              >
                                {c.lastDissatisfactionReason}
                              </div>
                            )}
                          </div>
                          <div className="price-badge">${c.monthlyFee}/mo</div>
                        </div>
                        <div className="entity-card-actions">
                          {horse && (
                            <button
                              className="rct-btn"
                              onClick={() => {
                                onInspectHorse(horse.id);
                                onClose();
                              }}
                            >
                              🔍 Inspect &amp; Assign
                            </button>
                          )}
                          {confirming ? (
                            <>
                              <button
                                className="rct-btn danger"
                                onClick={() => {
                                  setConfirmCancelId(null);
                                  onCancelBoarding(c.id);
                                }}
                              >
                                Confirm End (-15 Rep)
                              </button>
                              <button
                                className="rct-btn"
                                onClick={() => setConfirmCancelId(null)}
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <button
                              className="rct-btn danger"
                              onClick={() => setConfirmCancelId(c.id)}
                              title="Ending a boarding contract early reduces Estate Reputation by 15"
                            >
                              End Contract (-15 Rep)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {(world.recentBoarderDepartures?.length ?? 0) > 0 && (
                <div className="entity-card" style={{ marginBottom: 14, borderColor: '#b85a4a', background: '#fbf0ec' }}>
                  <div className="entity-card-title" style={{ color: '#8f2c20', marginBottom: 6 }}>
                    🚪 Recent Boarder Departures
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {world.recentBoarderDepartures!.slice(0, 4).map((dep) => (
                      <div key={dep.id} style={{ fontSize: 11.5, color: '#5c2c23' }}>
                        <strong>[{dep.dayStamp}] {dep.ownerName}</strong> ({dep.horseName},{' '}
                        <strong>{dep.reputationDelta} Rep</strong>): <em>{dep.thought}</em>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <strong>
                  Prospective Boarder Inquiries ({world.boardingInquiries?.length ?? 0})
                </strong>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span
                    style={{ fontSize: 11, color: '#3b5c43', fontWeight: 600 }}
                    title={`Prospective boarder inquiries passively rotate every ${BOARDING_PASSIVE_INTERVAL_DAYS} days`}
                  >
                    New inquiries in{' '}
                    {getDaysUntilBoardingRefresh(world) <= 1
                      ? '1d'
                      : `${getDaysUntilBoardingRefresh(world)}d`}
                  </span>
                  <button
                    className="rct-btn"
                    onClick={onRefreshInquiries}
                    disabled={world.cash < BOARDING_REFRESH_COST}
                    title={`Pay $${BOARDING_REFRESH_COST} to advertise locally and immediately refresh all boarder inquiries`}
                  >
                    🔄 Refresh All (${BOARDING_REFRESH_COST})
                  </button>
                </div>
              </div>
              <div className="listing-grid">
                {(world.boardingInquiries ?? []).map((inq) => {
                  const def = BOARDING_TIER_DEFS[inq.tier];
                  const minHappy = inq.minHappiness ?? def.minHappiness;
                  const temperamentTag =
                    minHappy <= def.minHappiness - 3
                      ? ' · Easygoing'
                      : minHappy >= def.minHappiness + 3
                        ? ' · Particular'
                        : '';
                  return (
                    <div key={inq.id} className="entity-card">
                      <div className="entity-card-head">
                        <HorsePortrait horse={inq.horse} width={60} height={44} />
                        <div style={{ flex: 1 }}>
                          <div className="entity-card-title">{inq.ownerName}</div>
                          <div className="entity-card-sub">
                            Horse: <strong>{inq.horse.name}</strong> ({inq.horse.appearance.label})
                          </div>
                          <div className="entity-card-sub">
                            <strong>{def.label}</strong> ({def.wantsStall ? 'Stall + Pasture' : 'Pasture Only'}) — {inq.notes}
                          </div>
                          <div className="entity-card-sub">
                            Min Happiness: <strong>{minHappy}%</strong>
                            {temperamentTag}
                          </div>
                        </div>
                        <div className="price-badge">${inq.monthlyFee}/mo</div>
                      </div>
                      <div className="entity-card-actions">
                        <button
                          className="rct-btn active-accent"
                          onClick={() => onAcceptBoarding(inq.id)}
                        >
                          Accept Boarder (+${Math.round(inq.monthlyFee * 0.5)} deposit)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : world.horses.length === 0 ? (
            <div className="empty-state">
              You don't have any horses yet! Switch to <strong>Market</strong> to buy your first
              horse, or accept a client in <strong>Boarders</strong>.
            </div>
          ) : (
            <div>
              <div className="pill-row" style={{ marginBottom: 10 }}>
                <button
                  className={`pill-chip ${herdFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setHerdFilter('all')}
                >
                  All ({world.horses.length})
                </button>
                <button
                  className={`pill-chip ${herdFilter === 'owned' ? 'active' : ''}`}
                  onClick={() => setHerdFilter('owned')}
                >
                  Owned ({world.horses.filter((h) => !h.isBoarded).length})
                </button>
                <button
                  className={`pill-chip ${herdFilter === 'boarded' ? 'active' : ''}`}
                  onClick={() => setHerdFilter('boarded')}
                >
                  🤝 Boarded ({world.horses.filter((h) => h.isBoarded).length})
                </button>
              </div>
              <div className="listing-grid">
                {world.horses
                  .filter((h) =>
                    herdFilter === 'owned'
                      ? !h.isBoarded
                      : herdFilter === 'boarded'
                        ? Boolean(h.isBoarded)
                        : true
                  )
                  .map((h) => {
                    const breed = BREED_DEFS[h.breed];
                    const contract = h.isBoarded
                      ? world.boardingContracts?.find((c) => c.horseId === h.id)
                      : undefined;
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
                              title="Monthly boarding fee paid by this client"
                            >
                              {contract ? `$${contract.monthlyFee}/mo` : 'Boarded'}
                            </div>
                          ) : (
                            <div className="price-badge">${h.marketValue.toLocaleString()}</div>
                          )}
                        </div>

                        <div className="mini-stats">
                          <span title="Fullness: restored by grazing in healthy pasture, hay feeders, and barn meals.">
                            Hunger {Math.round(h.needs.hunger)}%
                          </span>
                          <span title="Hydration: restored by water troughs and heated auto-waterers.">
                            Thirst {Math.round(h.needs.thirst)}%
                          </span>
                          <span title="Hoof condition: wears during activity; trimmed & shod by a Farrier.">
                            Hooves {Math.round(h.needs.hooves)}%
                          </span>
                          <span title="Coat cleanliness: improved by Stablehands grooming & wash bays.">
                            Groom {Math.round(h.needs.grooming)}%
                          </span>
                          <span title="Overall wellness: protected by clean stalls, good nutrition, and Veterinarians.">
                            Health {Math.round(h.needs.health)}%
                          </span>
                          <span title="Stamina for lessons, trails & shows: restored by rest, Alfalfa, and grain.">
                            Energy {Math.round(h.needs.energy)}%
                          </span>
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
                            contract ? (
                              confirmCancelId === contract.id ? (
                                <>
                                  <button
                                    className="rct-btn danger"
                                    onClick={() => {
                                      setConfirmCancelId(null);
                                      onCancelBoarding(contract.id);
                                    }}
                                  >
                                    Confirm End (-15 Rep)
                                  </button>
                                  <button
                                    className="rct-btn"
                                    onClick={() => setConfirmCancelId(null)}
                                  >
                                    Keep
                                  </button>
                                </>
                              ) : (
                                <button
                                  className="rct-btn danger"
                                  onClick={() => setConfirmCancelId(contract.id)}
                                  title="Ending a boarding contract early reduces Estate Reputation by 15"
                                >
                                  End Contract (-15 Rep)
                                </button>
                              )
                            ) : (
                              <button
                                className="rct-btn"
                                onClick={() => setTab('boarding')}
                              >
                                Manage Boarding
                              </button>
                            )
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

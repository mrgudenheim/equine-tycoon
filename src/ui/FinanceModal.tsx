import { useState } from 'react';
import {
  BOARDING_TIER_DEFS,
  LOAN_INCREMENT,
  MAX_LOAN_BALANCE,
} from '../sim/config';
import { aggregateGuestThoughts } from '../sim/entities/guestSim';
import { getAvailablePastures, getAvailableStalls, getPastureHorseCount } from '../sim/entities/horseSim';
import {
  BOARDING_PASSIVE_INTERVAL_DAYS,
  BOARDING_REFRESH_COST,
  getDaysUntilBoardingRefresh,
  getLedgerTotals,
  getProjectedMonthlyBudget,
} from '../sim/systems/economy';
import type { EstatePricing, WorldState } from '../sim/types';
import { HorsePortrait } from './HorsePortrait';

interface FinanceModalProps {
  world: WorldState;
  initialTab?: 'ledger' | 'pricing' | 'boarding';
  onUpdatePricing: (next: EstatePricing) => void;
  onToggleEstateOpen: () => void;
  onBorrowLoan: () => void;
  onRepayLoan: () => void;
  onAcceptBoarding: (inquiryId: string) => void;
  onCancelBoarding: (contractId: string) => void;
  onRefreshInquiries: () => void;
  onOpenBoarders?: () => void;
  onClose: () => void;
}

export function FinanceModal({
  world,
  initialTab = 'ledger',
  onUpdatePricing,
  onToggleEstateOpen,
  onBorrowLoan,
  onRepayLoan,
  onAcceptBoarding,
  onCancelBoarding,
  onRefreshInquiries,
  onOpenBoarders,
  onClose,
}: FinanceModalProps) {
  const [tab, setTab] = useState<'ledger' | 'pricing' | 'boarding'>(
    initialTab === 'boarding' ? 'ledger' : initialTab
  );
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number>(-1); // -1 = current month, 0..N = ledgerHistory index
  const history = world.ledgerHistory ?? [];
  const activeLedger =
    selectedMonthIdx >= 0 && selectedMonthIdx < history.length
      ? history[selectedMonthIdx]
      : world.currentLedger;
  const totals = getLedgerTotals(activeLedger);
  const curTotals = getLedgerTotals(world.currentLedger);
  const projected = getProjectedMonthlyBudget(world);
  const thoughts = aggregateGuestThoughts(world);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar">
          <span>💰 Estate Finances, Bank &amp; Guest Pricing</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Finance Window">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group">
            <button
              className={`rct-btn ${tab === 'ledger' ? 'active-accent' : ''}`}
              onClick={() => setTab('ledger')}
            >
              📊 Ledger &amp; Bank
            </button>
            <button
              className={`rct-btn ${tab === 'pricing' ? 'active-accent' : ''}`}
              onClick={() => setTab('pricing')}
            >
              🏷️ Pricing &amp; Thoughts ({world.guests?.length ?? 0} Guests)
            </button>
            {onOpenBoarders && (
              <button
                className="rct-btn"
                onClick={onOpenBoarders}
                title="Manage Boarding Contracts & Inquiries in Horses → Boarders"
              >
                🤝 Boarders ({world.boardingContracts?.length ?? 0}) →
              </button>
            )}
          </div>
          <button
            className={`rct-btn ${world.estateOpen ? 'active-accent' : 'danger'}`}
            onClick={onToggleEstateOpen}
          >
            {world.estateOpen ? '🟢 Estate Open' : '🔴 Estate Closed'}
          </button>
        </div>

        <div className="modal-body">
          {tab === 'ledger' && (
            <div>
              {/* Projected Recurring Monthly Budget */}
              <div className="entity-card" style={{ marginBottom: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <div className="entity-card-title">
                    📅 Recurring Monthly Budget (Projected)
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    Fixed Monthly Net:{' '}
                    <span
                      style={{ color: projected.projectedNet >= 0 ? '#246b34' : '#a6382d' }}
                    >
                      {projected.projectedNet >= 0 ? '+' : '-'}$
                      {Math.abs(projected.projectedNet).toLocaleString()}/mo
                    </span>
                  </div>
                </div>
                <div className="ledger-columns">
                  <div className="kv-grid" style={{ marginBottom: 0 }}>
                    <span className="kv-label">
                      Boarding Contracts ({world.boardingContracts?.length ?? 0})
                    </span>
                    <span className="kv-value" style={{ color: '#246b34' }}>
                      +${projected.boardingIncome.toLocaleString()}/mo
                    </span>
                    <span className="kv-label">Variable Guest &amp; Event Income</span>
                    <span className="kv-value" style={{ color: '#5a4e3f', fontWeight: 500 }}>
                      +${(
                        world.currentLedger.income.gateTickets +
                        world.currentLedger.income.trailTickets +
                        world.currentLedger.income.lessonFees +
                        world.currentLedger.income.treatStandSales +
                        (world.currentLedger.income.eventRevenue ?? 0)
                      ).toLocaleString()}{' '}
                      this mo
                    </span>
                  </div>
                  <div className="kv-grid" style={{ marginBottom: 0 }}>
                    <span className="kv-label">
                      Staff Payroll ({world.staff.length} staff)
                    </span>
                    <span className="kv-value" style={{ color: '#a6382d' }}>
                      -${projected.staffWages.toLocaleString()}/mo
                    </span>
                    <span className="kv-label">
                      Est. Feed &amp; Supplements ({world.horses.length} horses)
                    </span>
                    <span className="kv-value" style={{ color: '#a6382d' }}>
                      ~-${projected.estimatedFeed.toLocaleString()}/mo
                    </span>
                    <span className="kv-label">
                      Maintenance Sheds ({projected.maintenanceShedCount} × $80)
                    </span>
                    <span className="kv-value" style={{ color: '#a6382d' }}>
                      -${projected.maintenanceShedUpkeep.toLocaleString()}/mo
                    </span>
                    <span className="kv-label">Bank Loan Interest (4%)</span>
                    <span className="kv-value" style={{ color: '#a6382d' }}>
                      -${projected.loanInterest.toLocaleString()}/mo
                    </span>
                  </div>
                </div>
              </div>

              {/* Month Selector for Itemized Ledger */}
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
                <div style={{ fontWeight: 700, fontSize: 13 }}>
                  Itemized Monthly Statement — {activeLedger.monthLabel}
                  {selectedMonthIdx === -1 ? ' (In Progress)' : ' (Closed)'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <label htmlFor="ledger-month-select">View Month:</label>
                  <select
                    id="ledger-month-select"
                    value={selectedMonthIdx}
                    onChange={(e) => setSelectedMonthIdx(Number(e.target.value))}
                    style={{ padding: '3px 6px', fontSize: 12 }}
                  >
                    <option value={-1}>
                      {world.currentLedger.monthLabel} (Current)
                    </option>
                    {history.map((h, idx) => (
                      <option key={`${h.monthLabel}_${idx}`} value={idx}>
                        {h.monthLabel}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="ledger-columns">
                <div className="entity-card">
                  <div className="entity-card-title" style={{ color: '#246b34', marginBottom: 6 }}>
                    📈 Income — {activeLedger.monthLabel}
                  </div>
                  <div className="kv-grid" style={{ marginBottom: 0 }}>
                    <span className="kv-label">Gate Admission</span>
                    <span className="kv-value">${activeLedger.income.gateTickets.toLocaleString()}</span>
                    <span className="kv-label">Trail Ride Tickets</span>
                    <span className="kv-value">${activeLedger.income.trailTickets.toLocaleString()}</span>
                    <span className="kv-label">Riding Lessons</span>
                    <span className="kv-value">${activeLedger.income.lessonFees.toLocaleString()}</span>
                    <span className="kv-label">Horse Boarding</span>
                    <span className="kv-value">${activeLedger.income.boardingIncome.toLocaleString()}</span>
                    <span className="kv-label">Treat Stand Sales</span>
                    <span className="kv-value">${activeLedger.income.treatStandSales.toLocaleString()}</span>
                    <span className="kv-label">Horse Sales</span>
                    <span className="kv-value">${activeLedger.income.horseSales.toLocaleString()}</span>
                    <span className="kv-label">Competitions &amp; Purses</span>
                    <span className="kv-value">${(activeLedger.income.eventRevenue ?? 0).toLocaleString()}</span>
                    <span className="kv-label"><strong>Total Income</strong></span>
                    <span className="kv-value" style={{ color: '#246b34' }}>
                      +${totals.totalIncome.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="entity-card">
                  <div className="entity-card-title" style={{ color: '#a6382d', marginBottom: 6 }}>
                    📉 Expenses — {activeLedger.monthLabel}
                  </div>
                  <div className="kv-grid" style={{ marginBottom: 0 }}>
                    <span className="kv-label">Staff Wages</span>
                    <span className="kv-value">${activeLedger.expenses.staffWages.toLocaleString()}</span>
                    <span className="kv-label">Feed &amp; Treats</span>
                    <span className="kv-value">${activeLedger.expenses.feedAndTreats.toLocaleString()}</span>
                    <span className="kv-label">Vet &amp; Farrier</span>
                    <span className="kv-value">${activeLedger.expenses.vetAndFarrier.toLocaleString()}</span>
                    <span className="kv-label">Build &amp; Repairs</span>
                    <span className="kv-value">
                      ${activeLedger.expenses.constructionAndRepairs.toLocaleString()}
                    </span>
                    <span className="kv-label">Horse Purchases</span>
                    <span className="kv-value">
                      ${activeLedger.expenses.horsePurchases.toLocaleString()}
                    </span>
                    <span className="kv-label">Loan Interest</span>
                    <span className="kv-value">${activeLedger.expenses.loanInterest.toLocaleString()}</span>
                    <span className="kv-label">Breeding &amp; Events</span>
                    <span className="kv-value">
                      ${(activeLedger.expenses.breedingAndEvents ?? 0).toLocaleString()}
                    </span>
                    <span className="kv-label"><strong>Total Expenses</strong></span>
                    <span className="kv-value" style={{ color: '#a6382d' }}>
                      -${totals.totalExpenses.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Monthly History Summary */}
              {history.length > 0 && (
                <div className="entity-card" style={{ marginTop: 10 }}>
                  <div className="entity-card-title" style={{ marginBottom: 6 }}>
                    🗂️ Past Monthly Statements (Click a month to inspect)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {history.map((m, idx) => {
                      const mt = getLedgerTotals(m);
                      const isSel = selectedMonthIdx === idx;
                      return (
                        <button
                          key={`${m.monthLabel}_${idx}`}
                          className="facility-list-item"
                          style={{
                            marginBottom: 0,
                            flexWrap: 'wrap',
                            gap: '4px 10px',
                            borderColor: isSel ? '#2d5c3b' : undefined,
                            background: isSel ? '#e4f0e4' : undefined,
                          }}
                          onClick={() => setSelectedMonthIdx(idx)}
                        >
                          <strong>{m.monthLabel}</strong>
                          <span style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 12 }}>
                            <span style={{ color: '#246b34' }}>
                              In: +${mt.totalIncome.toLocaleString()}
                            </span>
                            <span style={{ color: '#a6382d' }}>
                              Out: -${mt.totalExpenses.toLocaleString()}
                            </span>
                            <strong style={{ color: mt.net >= 0 ? '#246b34' : '#a6382d' }}>
                              Net: {mt.net >= 0 ? '+' : '-'}${Math.abs(mt.net).toLocaleString()}
                            </strong>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="entity-card" style={{ marginTop: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div className="entity-card-title">
                      🏦 Meadowbrook Bank Loan — Balance: ${world.loanBalance.toLocaleString()} / $
                      {MAX_LOAN_BALANCE.toLocaleString()}
                    </div>
                    <div className="entity-card-sub">
                      Net This Month ({world.currentLedger.monthLabel}):{' '}
                      <strong style={{ color: curTotals.net >= 0 ? '#246b34' : '#a6382d' }}>
                        {curTotals.net >= 0 ? '+' : '-'}${Math.abs(curTotals.net).toLocaleString()}
                      </strong>{' '}
                      · Monthly Interest: 4% (${projected.loanInterest.toLocaleString()}/mo)
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="rct-btn active-accent"
                      disabled={world.loanBalance + LOAN_INCREMENT > MAX_LOAN_BALANCE}
                      onClick={onBorrowLoan}
                    >
                      Borrow +${LOAN_INCREMENT.toLocaleString()}
                    </button>
                    <button
                      className="rct-btn"
                      disabled={world.loanBalance <= 0 || world.cash < Math.min(LOAN_INCREMENT, world.loanBalance)}
                      onClick={onRepayLoan}
                    >
                      Repay ${Math.min(LOAN_INCREMENT, world.loanBalance || LOAN_INCREMENT).toLocaleString()}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'pricing' && (
            <div className="ledger-columns">
              <div className="entity-card">
                <div className="entity-card-title" style={{ marginBottom: 8 }}>
                  🏷️ Estate Admission &amp; Service Pricing
                </div>
                <div className="pricing-slider-row">
                  <label>
                    Gate Entry Fee: <strong>${world.pricing.gateEntry}</strong>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    value={world.pricing.gateEntry}
                    onChange={(e) =>
                      onUpdatePricing({ ...world.pricing, gateEntry: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="pricing-slider-row">
                  <label>
                    Casual Trail Ride Ticket: <strong>${world.pricing.trailTicket}</strong>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    step={5}
                    value={world.pricing.trailTicket}
                    onChange={(e) =>
                      onUpdatePricing({ ...world.pricing, trailTicket: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="pricing-slider-row">
                  <label>
                    Riding Lesson Fee: <strong>${world.pricing.lessonFee}</strong>
                  </label>
                  <input
                    type="range"
                    min={25}
                    max={160}
                    step={5}
                    value={world.pricing.lessonFee}
                    onChange={(e) =>
                      onUpdatePricing({ ...world.pricing, lessonFee: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="pricing-slider-row">
                  <label>
                    Carrot Treat Cup Price: <strong>${world.pricing.treatCupPrice}</strong>
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    value={world.pricing.treatCupPrice}
                    onChange={(e) =>
                      onUpdatePricing({ ...world.pricing, treatCupPrice: Number(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="entity-card">
                <div className="entity-card-title" style={{ marginBottom: 8 }}>
                  💬 Recent Equestrian Guest Thoughts
                </div>
                {thoughts.length === 0 ? (
                  <div className="empty-state">
                    No guest thoughts yet. Open the estate with Barns, Pastures, Trails, Arenas, or
                    Race Tracks to attract visitors!
                  </div>
                ) : (
                  <ul className="thought-summary-list">
                    {thoughts.map((th, i) => (
                      <li key={i} className={`thought-row ${th.tone}`}>
                        <span>"{th.text}"</span>
                        <span className="thought-count">×{th.count}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {tab === 'boarding' && (
            <div>
              {(() => {
                const freeStalls = getAvailableStalls(world).length;
                const freePastureSlots = getAvailablePastures(world).reduce(
                  (sum, p) => sum + Math.max(0, p.capacity - getPastureHorseCount(world, p.id)),
                  0
                );
                return (
                  <div
                    className={freePastureSlots === 0 ? 'modal-alert' : 'vet-tip-box'}
                    style={{ marginBottom: 10, borderRadius: 3 }}
                  >
                    <strong>Available Boarding Capacity:</strong>{' '}
                    <strong>{freePastureSlots}</strong> open pasture slot
                    {freePastureSlots === 1 ? '' : 's'} ·{' '}
                    <strong>{freeStalls}</strong> open barn stall{freeStalls === 1 ? '' : 's'}
                    {freePastureSlots === 0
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
                    return (
                      <div key={c.id} className="entity-card">
                        <div className="entity-card-head">
                          {horse && <HorsePortrait horse={horse} width={58} height={42} />}
                          <div style={{ flex: 1 }}>
                            <div className="entity-card-title">
                              {c.horseName} (Owner: {c.ownerName})
                            </div>
                            <div className="entity-card-sub">{def.label}</div>
                            <div className="entity-card-sub">
                              Happiness: <strong>{Math.round(horse?.needs.happiness ?? 0)}%</strong>{' '}
                              (min {c.minHappiness}%) · Active {c.monthsActive} mo
                              {c.unhappyDays > 0 && (
                                <span style={{ color: '#c43e2f', fontWeight: 700 }}>
                                  {' '}· ⚠️ Unhappy {c.unhappyDays}/4d
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="price-badge">${c.monthlyFee}/mo</div>
                        </div>
                        <div className="entity-card-actions">
                          <button
                            className="rct-btn danger"
                            onClick={() => onCancelBoarding(c.id)}
                          >
                            End Contract
                          </button>
                        </div>
                      </div>
                    );
                  })}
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
          )}
        </div>
      </div>
    </div>
  );
}

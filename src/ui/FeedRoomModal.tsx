import {
  countBarnHayBins,
  estimateEstateDailyFeedCost,
  getFeedStorageCapacity,
  getFeedUnitPrice,
  getSeasonInfo,
  getUsedFeedStorage,
  type FeedItemKey,
} from '../sim/systems/nutrition';
import type { FeedPlan, WorldState } from '../sim/types';
import { FeedPlanEditor } from './FeedPlanEditor';

interface FeedRoomModalProps {
  world: WorldState;
  onBuyFeed: (item: FeedItemKey, qty: number) => void;
  onToggleAutoRestock: (enabled: boolean) => void;
  onChangeEstateDefaultPlan: (plan: FeedPlan) => void;
  onClose: () => void;
}

const FEED_ITEMS: { key: FeedItemKey; label: string; icon: string; desc: string }[] = [
  {
    key: 'grass_hay',
    label: 'Grass Hay',
    icon: '🌾',
    desc: 'Safe everyday Timothy/Orchard forage for all breeds and sensitive stomachs.',
  },
  {
    key: 'alfalfa',
    label: 'Alfalfa Hay',
    icon: '🌿',
    desc: 'High-protein rich forage for faster energy recovery & athletic stamina.',
  },
  {
    key: 'grain',
    label: 'Grain & Concentrates',
    icon: '🥣',
    desc: 'Oats & performance pellets for active mounts; watch out for hot idle horses!',
  },
  {
    key: 'treats',
    label: 'Treats (Carrots/Apples/Mints)',
    icon: '🥕',
    desc: 'Hand-feed horses in the Inspector to build Bond & Happiness!',
  },
];

export function FeedRoomModal({
  world,
  onBuyFeed,
  onToggleAutoRestock,
  onChangeEstateDefaultPlan,
  onClose,
}: FeedRoomModalProps) {
  const season = getSeasonInfo(world.clock.month);
  const cap = getFeedStorageCapacity(world);
  const used = getUsedFeedStorage(world);
  const freeSpace = Math.max(0, cap - used);
  const fillPct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const hayBins = countBarnHayBins(world);
  const dailyEst = estimateEstateDailyFeedCost(world);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="rct-window modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="rct-titlebar">
          <span>🌾 Feed Room &amp; Nutrition Supply</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Feed Room">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group" style={{ fontSize: 12 }}>
            <span>
              <strong>
                {season.icon} {season.season} Market:
              </strong>{' '}
              {season.tip}
            </span>
          </div>
          <div className="top-group" style={{ fontSize: 12 }}>
            <span>
              Total Capacity:{' '}
              <strong>
                {used} / {cap}
              </strong>{' '}
              units
            </span>
            <span>·</span>
            <span>
              Est. Herd Spend: <strong>${dailyEst}/day</strong>
            </span>
          </div>
        </div>

        <div className="modal-body">
          <div
            className="feed-restock-bar"
            style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, marginBottom: 8 }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 8,
                flexWrap: 'wrap',
                fontSize: 12,
              }}
            >
              <span>
                <strong>📦 Feed Storage Capacity:</strong>{' '}
                <strong>
                  {used} / {cap} units
                </strong>{' '}
                <span style={{ color: freeSpace === 0 ? '#a82f25' : '#2f6d3b', fontWeight: 600 }}>
                  ({freeSpace === 0 ? 'Full' : `${freeSpace} free`})
                </span>
              </span>
              <span style={{ fontSize: 11, color: '#5a4e3f' }}>
                100 base + {hayBins * 120} from {hayBins} Hay Storage{' '}
                {hayBins === 1 ? 'unit' : 'units'} (+120 each)
              </span>
            </div>
            <div
              style={{
                height: 8,
                background: '#d6ccb8',
                border: '1px solid #8a7c65',
                borderRadius: 4,
                overflow: 'hidden',
              }}
              aria-label={`Feed storage ${used} of ${cap} units (${fillPct}%)`}
            >
              <div
                style={{
                  width: `${fillPct}%`,
                  height: '100%',
                  background: fillPct >= 95 ? '#c74636' : fillPct >= 75 ? '#d49a2a' : '#4d8b47',
                  transition: 'width 0.2s ease',
                }}
              />
            </div>
          </div>

          <div className="feed-restock-bar">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={world.feedInventory.autoRestock}
                onChange={(e) => onToggleAutoRestock(e.target.checked)}
              />
              <strong>Auto-Restock when empty</strong>
              <span style={{ fontSize: 11, color: '#5a4e3f' }}>
                (Convenient at market price; uncheck &amp; bulk-buy in Summer/Autumn to beat
                Winter spikes!)
              </span>
            </label>
          </div>

          <div className="listing-grid" style={{ marginTop: 10 }}>
            {FEED_ITEMS.map((item) => {
              const unitPrice = getFeedUnitPrice(item.key, world.clock.month, world.biome);
              const stock = world.feedInventory[item.key];
              const cost10 = unitPrice * 10;
              const cost25 = Math.round(unitPrice * 25 * 0.9);
              const full = used >= cap;
              return (
                <div key={item.key} className="entity-card">
                  <div className="entity-card-head" style={{ alignItems: 'center' }}>
                    <div style={{ flex: 1 }}>
                      <div className="entity-card-title">
                        {item.icon} {item.label}
                      </div>
                      <div className="entity-card-sub">{item.desc}</div>
                    </div>
                    <div className="price-badge">Stock: {stock}</div>
                  </div>
                  <div
                    className="entity-card-actions"
                    style={{ justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span style={{ fontSize: 11, color: '#5a4e3f' }}>
                      Market: <strong>${unitPrice}/unit</strong>
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="rct-btn"
                        disabled={full || world.cash < cost10}
                        onClick={() => onBuyFeed(item.key, 10)}
                      >
                        +10 (${cost10})
                      </button>
                      <button
                        className="rct-btn active-accent"
                        disabled={full || world.cash < cost25}
                        onClick={() => onBuyFeed(item.key, 25)}
                        title="Includes 10% bulk harvest discount!"
                      >
                        +25 Bulk (${cost25})
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ fontWeight: 700, margin: '14px 0 6px', fontSize: 13 }}>
            Estate Default Feed Plan (used by pasture-only horses &amp; new barns)
          </div>
          <FeedPlanEditor
            plan={world.estateDefaultFeedPlan}
            month={world.clock.month}
            onChange={onChangeEstateDefaultPlan}
          />
        </div>
      </div>
    </div>
  );
}

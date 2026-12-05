import { FORAGE_DEFS, GRAIN_DEFS, SUPPLEMENT_DEFS } from '../sim/config';
import { getPlanDailyCost, togglePlanSupplement } from '../sim/systems/nutrition';
import type { FeedPlan, ForageType, GrainLevel, SupplementType } from '../sim/types';

interface FeedPlanEditorProps {
  plan: FeedPlan;
  month: number;
  onChange: (next: FeedPlan) => void;
  compact?: boolean;
}

const FORAGES: ForageType[] = ['grass_hay', 'alfalfa'];
const GRAINS: GrainLevel[] = ['none', 'light', 'performance'];
const SUPPLEMENTS: SupplementType[] = [
  'biotin',
  'joint',
  'calming',
  'probiotic',
  'omega_shine',
];

export function FeedPlanEditor({
  plan,
  month,
  onChange,
  compact = false,
}: FeedPlanEditorProps) {
  const dailyCost = getPlanDailyCost(plan, month);

  return (
    <div className={`feed-plan-box ${compact ? 'compact' : ''}`}>
      <div className="feed-plan-row">
        <span className="feed-plan-label">Forage</span>
        <div className="pill-row">
          {FORAGES.map((f) => {
            const def = FORAGE_DEFS[f];
            return (
              <button
                key={f}
                type="button"
                className={`pill-chip ${plan.forage === f ? 'active' : ''}`}
                onClick={() => onChange({ ...plan, forage: f })}
                title={def.description}
              >
                {def.icon} {def.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="feed-plan-row">
        <span className="feed-plan-label">Grain</span>
        <div className="pill-row">
          {GRAINS.map((g) => {
            const def = GRAIN_DEFS[g];
            return (
              <button
                key={g}
                type="button"
                className={`pill-chip ${plan.grain === g ? 'active' : ''}`}
                onClick={() => onChange({ ...plan, grain: g })}
                title={def.description}
              >
                {def.icon} {g === 'none' ? 'None' : g === 'light' ? 'Light' : 'Perf.'}
              </button>
            );
          })}
        </div>
      </div>

      <div className="feed-plan-row">
        <span className="feed-plan-label">Supplements (max 2)</span>
        <div className="pill-row">
          {SUPPLEMENTS.map((s) => {
            const def = SUPPLEMENT_DEFS[s];
            const active = plan.supplements.includes(s);
            return (
              <button
                key={s}
                type="button"
                className={`pill-chip ${active ? 'active-sup' : ''}`}
                onClick={() => onChange(togglePlanSupplement(plan, s))}
                title={`${def.label} ($${def.dailyCost}/day) — ${def.summary}`}
              >
                {def.icon} {def.label.split(' ')[0]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="feed-plan-footer">
        Est. diet cost: <strong>${dailyCost}/feeding</strong>
      </div>
    </div>
  );
}

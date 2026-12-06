import { TOOL_CATEGORIES, TOOL_DEFS } from '../sim/config';
import type { BuildTool, ToolCategory } from '../sim/types';

interface BuildToolbarProps {
  activeCategory: ToolCategory;
  activeTool: BuildTool;
  isCompact?: boolean;
  onSelectCategory: (cat: ToolCategory) => void;
  onSelectTool: (tool: BuildTool) => void;
  onOpenTrackBuilder: () => void;
  onCloseDrawer?: () => void;
}

export function BuildToolbar({
  activeCategory,
  activeTool,
  isCompact = false,
  onSelectCategory,
  onSelectTool,
  onOpenTrackBuilder,
  onCloseDrawer,
}: BuildToolbarProps) {
  const toolsInCategory = Object.values(TOOL_DEFS).filter(
    (t) =>
      t.category === activeCategory &&
      t.id !== 'zone_paint' &&
      t.id !== 'track_start_place'
  );
  const currentDef = TOOL_DEFS[activeTool];

  return (
    <aside className={`rct-window build-dock ${isCompact ? 'build-dock-mobile' : ''}`}>
      <div className="rct-titlebar">
        <span>🔨 Estate Construction</span>
        {isCompact && onCloseDrawer ? (
          <button
            className="rct-close-btn"
            onClick={onCloseDrawer}
            aria-label="Close Build Tools"
          >
            ✕
          </button>
        ) : (
          <span style={{ fontSize: 10, opacity: 0.9 }}>v1.0</span>
        )}
      </div>

      <div className="category-tabs">
        {TOOL_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            className={`category-tab ${activeCategory === cat.id ? 'active' : ''}`}
            onClick={() => onSelectCategory(cat.id)}
          >
            <span style={{ fontSize: 14 }}>{cat.icon}</span>
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      <div className="tool-grid">
        {activeCategory === 'courses' && (
          <button
            className="rct-btn active-accent"
            style={{ gridColumn: '1 / -1', padding: '7px 8px', marginBottom: 2 }}
            onClick={onOpenTrackBuilder}
          >
            🏁 Open Race Track Builder
          </button>
        )}
        {toolsInCategory.map((t) => (
          <button
            key={t.id}
            className={`tool-card ${activeTool === t.id ? 'selected' : ''}`}
            onClick={() => onSelectTool(t.id)}
            title={t.description}
          >
            <div className="tool-card-top">
              <span>{t.icon}</span>
              <span className="tool-cost">{t.cost > 0 ? `$${t.cost}` : 'Free'}</span>
            </div>
            <span className="tool-name">{t.shortLabel}</span>
          </button>
        ))}
      </div>

      <div className="tool-hint-box">
        <strong>{currentDef.label}</strong>
        {currentDef.cost > 0 ? ` — $${currentDef.cost}` : ''}
        <div style={{ marginTop: 3 }}>{currentDef.description}</div>
        {currentDef.target === 'edge' && (
          <div style={{ marginTop: 4, color: '#2b5936', fontWeight: 600 }}>
            Tip: {isCompact ? 'Tap (or enable Paint to drag)' : 'Click or drag'} along tile borders
            to place {currentDef.shortLabel}.
          </div>
        )}
      </div>
    </aside>
  );
}

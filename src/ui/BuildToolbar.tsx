import { TOOL_CATEGORIES, TOOL_DEFS } from '../sim/config';
import type { BiomeId, BuildTool, QuickPastureFence, Rotation, ToolCategory } from '../sim/types';
import { isRotatableObject } from '../sim/world/buildActions';
import { ToolThumbnail } from './ToolThumbnail';

const FACING_LABELS: Record<Rotation, string> = {
  0: '0° (SE)',
  1: '90° (SW)',
  2: '180° (NW)',
  3: '270° (NE)',
};

interface BuildToolbarProps {
  activeCategory: ToolCategory;
  activeTool: BuildTool;
  biome?: BiomeId;
  placementFacing: Rotation;
  quickPastureFence: QuickPastureFence;
  terrainCliffMode: boolean;
  isCompact?: boolean;
  onSelectCategory: (cat: ToolCategory) => void;
  onSelectTool: (tool: BuildTool) => void;
  onRotatePlacement: () => void;
  onChangeQuickPastureFence: (fence: QuickPastureFence) => void;
  onChangeTerrainCliffMode: (cliffMode: boolean) => void;
  onOpenTrackBuilder: () => void;
  onCloseDrawer?: () => void;
}

const FENCE_STYLES: { id: QuickPastureFence; label: string; icon: string; cost: number }[] = [
  { id: 'fence_wood', label: 'Wood', icon: '🪵', cost: 18 },
  { id: 'fence_white', label: 'White', icon: '⬜', cost: 28 },
  { id: 'fence_stone', label: 'Stone', icon: '🪨', cost: 36 },
];

export function BuildToolbar({
  activeCategory,
  activeTool,
  biome = 'meadow',
  placementFacing,
  quickPastureFence,
  terrainCliffMode,
  isCompact = false,
  onSelectCategory,
  onSelectTool,
  onRotatePlacement,
  onChangeQuickPastureFence,
  onChangeTerrainCliffMode,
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
            <ToolThumbnail categoryId={cat.id} biome={biome} fallback={cat.icon} size="cat" />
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
              <ToolThumbnail toolId={t.id} biome={biome} fallback={t.icon} size="tool" />
              <span className="tool-cost">
                {t.target === 'rect' ? 'Drag' : t.cost > 0 ? `$${t.cost}` : 'Free'}
              </span>
            </div>
            <span className="tool-name">{t.shortLabel}</span>
          </button>
        ))}
      </div>

      <div className="tool-hint-box">
        <strong>{currentDef.label}</strong>
        {currentDef.cost > 0 ? ` — $${currentDef.cost}` : ''}
        <div style={{ marginTop: 3 }}>{currentDef.description}</div>
        {(activeTool === 'terrain_raise' || activeTool === 'terrain_lower') && (
          <div style={{ marginTop: 6 }}>
            <div style={{ fontSize: 10, fontWeight: 700, marginBottom: 4, color: '#2b5936' }}>
              Slope Style:
            </div>
            <div className="pill-row">
              <button
                className={`pill-chip ${!terrainCliffMode ? 'active' : ''}`}
                onClick={() => onChangeTerrainCliffMode(false)}
                title="Smooth 1-step rolling hills and walkable slopes"
              >
                ⛰️ Smooth
              </button>
              <button
                className={`pill-chip ${terrainCliffMode ? 'active' : ''}`}
                onClick={() => onChangeTerrainCliffMode(true)}
                title="Allow steep 2–3 step sheer rock cliffs & mesas"
              >
                🪨 Sheer Cliff
              </button>
            </div>
            {terrainCliffMode && (
              <div style={{ marginTop: 4, color: '#2b5936', fontWeight: 600 }}>
                Tip: {activeTool === 'terrain_raise' ? 'Raise 2–3× to form sheer rock cliffs (paint Water on cliff faces for custom waterfalls!).' : 'Carve steep canyon walls & drop-offs.'}
              </div>
            )}
          </div>
        )}
        {activeTool === 'pasture_rect' && (
          <div style={{ marginTop: 6 }}>
            <div style={{ fontSize: 10, fontWeight: 700, marginBottom: 4, color: '#2b5936' }}>
              Fence Style (per edge):
            </div>
            <div className="pill-row">
              {FENCE_STYLES.map((fs) => (
                <button
                  key={fs.id}
                  className={`pill-chip ${quickPastureFence === fs.id ? 'active' : ''}`}
                  onClick={() => onChangeQuickPastureFence(fs.id)}
                >
                  {fs.icon} {fs.label} (${fs.cost})
                </button>
              ))}
            </div>
          </div>
        )}
        {isRotatableObject(currentDef.object) && (
          <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              className="rct-btn"
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={onRotatePlacement}
              title="Rotate object 90° clockwise before placing (Shortcut: T)"
            >
              ↻ Rotate 90° {!isCompact ? '(T)' : ''}
            </button>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#2b5936' }}>
              {FACING_LABELS[placementFacing]}
            </span>
          </div>
        )}
        {currentDef.target === 'rect' && (
          <div style={{ marginTop: 4, color: '#2b5936', fontWeight: 600 }}>
            Tip:{' '}
            {isCompact
              ? 'Tap Corner 1, then tap Corner 2 (or enable Paint to drag).'
              : 'Click & drag corner-to-corner (Right-click or Esc cancels).'}
          </div>
        )}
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

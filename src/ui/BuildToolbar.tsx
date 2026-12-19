import { useState } from 'react';
import { TOOL_CATEGORIES, TOOL_DEFS } from '../sim/config';
import type {
  BiomeId,
  BuildTool,
  QuickArenaFooting,
  QuickArenaPreset,
  QuickPastureFence,
  Rotation,
  ToolCategory,
} from '../sim/types';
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
  quickArenaFooting: QuickArenaFooting;
  quickArenaPreset: QuickArenaPreset;
  terrainCliffMode: boolean;
  isCompact?: boolean;
  onSelectCategory: (cat: ToolCategory) => void;
  onSelectTool: (tool: BuildTool) => void;
  onRotatePlacement: () => void;
  onChangeQuickPastureFence: (fence: QuickPastureFence) => void;
  onChangeQuickArenaFooting: (footing: QuickArenaFooting) => void;
  onChangeQuickArenaPreset: (preset: QuickArenaPreset) => void;
  onChangeTerrainCliffMode: (cliffMode: boolean) => void;
  onOpenTrackBuilder: () => void;
  onCloseDrawer?: () => void;
}

const FENCE_STYLES: { id: QuickPastureFence; label: string; icon: string; cost: number }[] = [
  { id: 'fence_wood', label: 'Wood', icon: '🪵', cost: 18 },
  { id: 'fence_white', label: 'Cream', icon: '⬜', cost: 28 },
  { id: 'fence_stone', label: 'Stone', icon: '🪨', cost: 36 },
];

const ARENA_FOOTINGS: { id: QuickArenaFooting; label: string; icon: string }[] = [
  { id: 'sand', label: 'Sand ($16)', icon: '🏜️' },
  { id: 'fiber_sand', label: 'Fiber-Sand ($32)', icon: '✨' },
];

const ARENA_PRESETS: { id: QuickArenaPreset; label: string; icon: string }[] = [
  { id: 'empty', label: 'Empty', icon: '⬜' },
  { id: 'dressage', label: 'Dressage', icon: '🔤' },
  { id: 'jumping', label: 'Jumping', icon: '🚧' },
];

function getBiomeToolLabels(
  t: { id: BuildTool; label: string; shortLabel: string },
  biome: BiomeId
): { label: string; shortLabel: string } {
  if (biome === 'desert') {
    if (t.id === 'obj_tree_oak') return { label: 'Desert Mesquite', shortLabel: 'Mesquite' };
    if (t.id === 'obj_tree_pine') return { label: 'Saguaro Cactus', shortLabel: 'Saguaro' };
  } else if (biome === 'tuscany') {
    if (t.id === 'obj_tree_pine') return { label: 'Italian Cypress', shortLabel: 'Cypress' };
  }
  return { label: t.label, shortLabel: t.shortLabel };
}

export function BuildToolbar({
  activeCategory,
  activeTool,
  biome = 'meadow',
  placementFacing,
  quickPastureFence,
  quickArenaFooting,
  quickArenaPreset,
  terrainCliffMode,
  isCompact = false,
  onSelectCategory,
  onSelectTool,
  onRotatePlacement,
  onChangeQuickPastureFence,
  onChangeQuickArenaFooting,
  onChangeQuickArenaPreset,
  onChangeTerrainCliffMode,
  onOpenTrackBuilder,
  onCloseDrawer,
}: BuildToolbarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const toolsInCategory = Object.values(TOOL_DEFS).filter(
    (t) =>
      t.category === activeCategory &&
      t.id !== 'zone_paint' &&
      t.id !== 'track_start_place'
  );
  const currentDef = TOOL_DEFS[activeTool];

  // Compact mobile drawer retains full touch-friendly grid layout
  if (isCompact) {
    return (
      <aside className="rct-window build-dock build-dock-mobile">
        <div className="rct-titlebar">
          <span>Estate Construction</span>
          {onCloseDrawer && (
            <button
              className="rct-close-btn"
              onClick={onCloseDrawer}
              aria-label="Close Build Tools"
            >
              ✕
            </button>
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
          {toolsInCategory.map((t) => {
            const labels = getBiomeToolLabels(t, biome);
            return (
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
              <span className="tool-name">{labels.shortLabel}</span>
            </button>
            );
          })}
        </div>

        <div className="tool-hint-box">
          <strong>{currentDef.label}</strong>
          {currentDef.cost > 0 ? ` — $${currentDef.cost}` : ''}
          <div style={{ marginTop: 3 }}>{currentDef.description}</div>
          {(activeTool === 'terrain_raise' || activeTool === 'terrain_lower') && (
            <div style={{ marginTop: 6 }}>
              <div className="pill-row">
                <button
                  className={`pill-chip ${!terrainCliffMode ? 'active' : ''}`}
                  onClick={() => onChangeTerrainCliffMode(false)}
                >
                  ⛰️ Smooth
                </button>
                <button
                  className={`pill-chip ${terrainCliffMode ? 'active' : ''}`}
                  onClick={() => onChangeTerrainCliffMode(true)}
                >
                  🪨 Sheer Cliff
                </button>
              </div>
            </div>
          )}
          {activeTool === 'pasture_rect' && (
            <div style={{ marginTop: 6 }}>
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
          {activeTool === 'arena_rect' && (
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div className="pill-row">
                {ARENA_FOOTINGS.map((af) => (
                  <button
                    key={af.id}
                    className={`pill-chip ${quickArenaFooting === af.id ? 'active' : ''}`}
                    onClick={() => onChangeQuickArenaFooting(af.id)}
                  >
                    {af.icon} {af.label}
                  </button>
                ))}
              </div>
              <div className="pill-row">
                {ARENA_PRESETS.map((ap) => (
                  <button
                    key={ap.id}
                    className={`pill-chip ${quickArenaPreset === ap.id ? 'active' : ''}`}
                    onClick={() => onChangeQuickArenaPreset(ap.id)}
                  >
                    {ap.icon} {ap.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {isRotatableObject(currentDef.object) && (
            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="rct-btn"
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={onRotatePlacement}
              >
                ↻ Rotate 90°
              </button>
              <span style={{ fontSize: 10, fontWeight: 700, color: '#2b5936' }}>
                {FACING_LABELS[placementFacing]}
              </span>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // Desktop: Slim Collapsible Floating Single-Column Storybook Parchment Dock
  const hasContextControls =
    activeTool !== 'inspect' &&
    activeTool !== 'bulldoze' &&
    activeTool !== 'zone_paint' &&
    (activeTool === 'terrain_raise' ||
      activeTool === 'terrain_lower' ||
      activeTool === 'pasture_rect' ||
      isRotatableObject(currentDef.object) ||
      activeCategory === 'courses' ||
      currentDef.target === 'rect' ||
      currentDef.target === 'edge');

  return (
    <div className="storybook-dock-shell">
      {collapsed ? (
        <button
          className="storybook-pill storybook-dock-collapsed"
          onClick={() => setCollapsed(false)}
          title="Expand Estate Construction Palette"
          aria-label="Expand Estate Construction Palette"
        >
          <span className="storybook-dock-collapsed-arrow">›</span>
          <span className="storybook-dock-collapsed-text">BUILD</span>
        </button>
      ) : (
        <aside className="storybook-pill storybook-dock" aria-label="Estate Construction">
          <div className="storybook-dock-header">
            <span className="storybook-dock-title">
              ESTATE
              <br />
              CONSTRUCTION
            </span>
            <button
              className="storybook-dock-collapse"
              onClick={() => setCollapsed(true)}
              title="Collapse Build Palette"
              aria-label="Collapse Build Palette"
            >
              ‹
            </button>
          </div>

          {/* Compact 2-column category icon selector strip */}
          <div className="storybook-cat-strip" role="tablist" aria-label="Build Categories">
            {TOOL_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                role="tab"
                aria-selected={activeCategory === cat.id}
                className={`storybook-cat-btn ${activeCategory === cat.id ? 'active' : ''}`}
                onClick={() => onSelectCategory(cat.id)}
                title={cat.label}
              >
                <ToolThumbnail categoryId={cat.id} biome={biome} fallback={cat.icon} size="cat" />
              </button>
            ))}
          </div>

          {/* Single-column vertical stack of borderless illustrated 2× tool cards */}
          <div className="storybook-tool-stack">
            {activeCategory === 'courses' && (
              <button
                className="storybook-track-btn"
                onClick={onOpenTrackBuilder}
                title="Open Custom Race Track Builder"
              >
                🏁 Track
              </button>
            )}
            {toolsInCategory.map((t) => {
              const labels = getBiomeToolLabels(t, biome);
              return (
              <button
                key={t.id}
                className={`storybook-tool-item ${activeTool === t.id ? 'selected' : ''}`}
                onClick={() => onSelectTool(t.id)}
                title={`${labels.label}${t.cost > 0 ? ` ($${t.cost})` : ''} — ${t.description}`}
              >
                <ToolThumbnail toolId={t.id} biome={biome} fallback={t.icon} size="tool" />
                <span className="storybook-tool-label">{labels.shortLabel}</span>
                {t.cost > 0 && <span className="storybook-tool-cost">${t.cost}</span>}
              </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* Compact contextual options flyout pill right beside the slim dock when actively building */}
      {!collapsed && hasContextControls && (
        <div className="storybook-pill storybook-context-pill">
          <div className="storybook-context-head">
            <strong>{currentDef.label}</strong>
            {currentDef.cost > 0 && <span className="storybook-context-price">${currentDef.cost}</span>}
          </div>
          <div className="storybook-context-desc">{currentDef.description}</div>

          {(activeTool === 'terrain_raise' || activeTool === 'terrain_lower') && (
            <div className="pill-row" style={{ marginTop: 6 }}>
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
          )}

          {activeTool === 'pasture_rect' && (
            <div className="pill-row" style={{ marginTop: 6 }}>
              {FENCE_STYLES.map((fs) => (
                <button
                  key={fs.id}
                  className={`pill-chip ${quickPastureFence === fs.id ? 'active' : ''}`}
                  onClick={() => onChangeQuickPastureFence(fs.id)}
                >
                  {fs.icon} {fs.label}
                </button>
              ))}
            </div>
          )}

          {activeTool === 'arena_rect' && (
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div className="pill-row">
                {ARENA_FOOTINGS.map((af) => (
                  <button
                    key={af.id}
                    className={`pill-chip ${quickArenaFooting === af.id ? 'active' : ''}`}
                    onClick={() => onChangeQuickArenaFooting(af.id)}
                  >
                    {af.icon} {af.label}
                  </button>
                ))}
              </div>
              <div className="pill-row">
                {ARENA_PRESETS.map((ap) => (
                  <button
                    key={ap.id}
                    className={`pill-chip ${quickArenaPreset === ap.id ? 'active' : ''}`}
                    onClick={() => onChangeQuickArenaPreset(ap.id)}
                  >
                    {ap.icon} {ap.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isRotatableObject(currentDef.object) && (
            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="rct-btn"
                style={{ padding: '2px 7px', fontSize: 10.5 }}
                onClick={onRotatePlacement}
                title="Rotate object 90° clockwise before placing (Shortcut: T)"
              >
                ↻ Rotate (T)
              </button>
              <span style={{ fontSize: 10, fontWeight: 700, color: '#335e3b' }}>
                {FACING_LABELS[placementFacing]}
              </span>
            </div>
          )}

          {activeCategory === 'courses' && (
            <button
              className="rct-btn active-accent"
              style={{ marginTop: 6, width: '100%', padding: '4px 8px', fontSize: 11 }}
              onClick={onOpenTrackBuilder}
            >
              🏁 Open Race Track Builder
            </button>
          )}
        </div>
      )}
    </div>
  );
}

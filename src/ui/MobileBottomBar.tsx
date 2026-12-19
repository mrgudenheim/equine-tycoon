import { TOOL_DEFS } from '../sim/config';
import type {
  BuildTool,
  QuickArenaFooting,
  QuickArenaPreset,
  QuickPastureFence,
  WorldState,
} from '../sim/types';

export type MobileDrawerKind = 'none' | 'build' | 'manage' | 'menu';

interface MobileBottomBarProps {
  world: WorldState;
  activeTool: BuildTool;
  activeDrawer: MobileDrawerKind;
  canUndo: boolean;
  touchPaintLock: boolean;
  quickPastureFence: QuickPastureFence;
  quickArenaFooting: QuickArenaFooting;
  quickArenaPreset: QuickArenaPreset;
  terrainCliffMode: boolean;
  hasRectAnchor: boolean;
  cutawayRoofs: boolean;
  showFacilityOverlay: boolean;
  showMaintenanceOverlay: boolean;
  showGrid: boolean;
  audioMuted: boolean;
  hasSave: boolean;
  onToggleDrawer: (drawer: MobileDrawerKind) => void;
  onSelectInspect: () => void;
  onToggleBulldoze: () => void;
  onUndo: () => void;
  onTogglePaintLock: () => void;
  onCycleQuickPastureFence: () => void;
  onCycleQuickArenaFooting: () => void;
  onCycleQuickArenaPreset: () => void;
  onToggleTerrainCliffMode: () => void;
  onCancelRectAnchor: () => void;
  onRotateCamera: (delta: -1 | 1) => void;
  onToggleCutaway: () => void;
  onToggleOverlay: () => void;
  onToggleMaintenance: () => void;
  onToggleGrid: () => void;
  onToggleAudio: () => void;
  onOpenOverview: () => void;
  onOpenHorseMarket: () => void;
  onOpenBoarders: () => void;
  onOpenStaffModal: () => void;
  onOpenFeedRoom: () => void;
  onOpenFinanceModal: (tab?: 'ledger' | 'pricing' | 'boarding') => void;
  onOpenEventsModal: () => void;
  onOpenNewsModal: () => void;
  onOpenScenariosModal: () => void;
  onOpenSaveSlots: () => void;
  onSave: () => void;
  onLoad: () => void;
  onReset: () => void;
}

export function MobileBottomBar({
  world,
  activeTool,
  activeDrawer,
  canUndo,
  touchPaintLock,
  quickPastureFence,
  quickArenaFooting,
  quickArenaPreset,
  terrainCliffMode,
  hasRectAnchor,
  cutawayRoofs,
  showFacilityOverlay,
  showMaintenanceOverlay,
  showGrid,
  audioMuted,
  hasSave,
  onToggleDrawer,
  onSelectInspect,
  onToggleBulldoze,
  onUndo,
  onTogglePaintLock,
  onCycleQuickPastureFence,
  onCycleQuickArenaFooting,
  onCycleQuickArenaPreset,
  onToggleTerrainCliffMode,
  onCancelRectAnchor,
  onRotateCamera,
  onToggleCutaway,
  onToggleOverlay,
  onToggleMaintenance,
  onToggleGrid,
  onToggleAudio,
  onOpenOverview,
  onOpenHorseMarket,
  onOpenBoarders,
  onOpenStaffModal,
  onOpenFeedRoom,
  onOpenFinanceModal,
  onOpenEventsModal,
  onOpenNewsModal,
  onOpenScenariosModal,
  onOpenSaveSlots,
  onSave,
  onLoad,
  onReset,
}: MobileBottomBarProps) {
  const isBuildTool =
    activeTool !== 'inspect' &&
    activeTool !== 'bulldoze' &&
    activeTool !== 'zone_paint' &&
    activeTool !== 'track_start_place';
  const currentDef = TOOL_DEFS[activeTool];
  const supportsDragPaint =
    activeTool !== 'inspect' &&
    activeTool !== 'terrain_raise' &&
    activeTool !== 'terrain_lower' &&
    activeTool !== 'track_start_place';

  const facilityCount =
    world.barns.length +
    world.pastures.length +
    (world.arenas?.length ?? 0) +
    (world.trails?.length ?? 0) +
    (world.xcCourses?.length ?? 0) +
    (world.raceTracks?.length ?? 0);

  return (
    <>
      {/* Floating Top-Right Compact Camera Controls (Rotate + Roof Cutaway) */}
      <div className="mobile-camera-pill">
        <button
          className="rct-btn mobile-cam-btn"
          onClick={() => onRotateCamera(-1)}
          aria-label="Rotate Camera Left"
          title="Rotate Left"
        >
          ↺
        </button>
        <button
          className="rct-btn mobile-cam-btn"
          onClick={() => onRotateCamera(1)}
          aria-label="Rotate Camera Right"
          title="Rotate Right"
        >
          ↻
        </button>
        <button
          className={`rct-btn mobile-cam-btn ${cutawayRoofs ? 'active-accent' : ''}`}
          onClick={onToggleCutaway}
          aria-label="Toggle Barn Roof Cutaway"
          title="Roof Cutaway"
        >
          🏠
        </button>
      </div>

      {/* Floating Active Tool Pill when a Build/Bulldoze tool is active & Build Drawer is collapsed */}
      {activeTool !== 'inspect' &&
        activeTool !== 'zone_paint' &&
        activeTool !== 'track_start_place' &&
        activeDrawer === 'none' && (
          <div className="rct-window mobile-active-tool-pill">
            <div className="mobile-active-tool-info">
              <span className="mobile-active-tool-icon">{currentDef.icon}</span>
              <span className="mobile-active-tool-label">
                {hasRectAnchor
                  ? 'Tap 2nd corner'
                  : `${currentDef.shortLabel}${currentDef.cost > 0 ? ` ($${currentDef.cost})` : ''}`}
              </span>
            </div>
            <div className="mobile-active-tool-actions">
              {hasRectAnchor && (
                <button className="rct-btn danger" onClick={onCancelRectAnchor}>
                  Cancel
                </button>
              )}
              {(activeTool === 'terrain_raise' || activeTool === 'terrain_lower') && (
                <button
                  className={`rct-btn ${terrainCliffMode ? 'active-accent' : ''}`}
                  onClick={onToggleTerrainCliffMode}
                  title="Switch between smooth 1-step slopes and sheer 3-step rock cliffs"
                >
                  {terrainCliffMode ? '🪨 Cliff' : '⛰️ Smooth'}
                </button>
              )}
              {activeTool === 'pasture_rect' && (
                <button
                  className="rct-btn"
                  onClick={onCycleQuickPastureFence}
                  title="Tap to switch Quick Pasture fence style"
                >
                  {quickPastureFence === 'fence_white'
                    ? '⬜ White'
                    : quickPastureFence === 'fence_stone'
                      ? '🪨 Stone'
                      : '🪵 Wood'}
                </button>
              )}
              {activeTool === 'arena_rect' && (
                <>
                  <button
                    className="rct-btn"
                    onClick={onCycleQuickArenaFooting}
                    title="Tap to switch Arena footing"
                  >
                    {quickArenaFooting === 'fiber_sand' ? '✨ Fiber' : '🏜️ Sand'}
                  </button>
                  <button
                    className="rct-btn"
                    onClick={onCycleQuickArenaPreset}
                    title="Tap to cycle Arena preset"
                  >
                    {quickArenaPreset === 'dressage'
                      ? '🔤 Dressage'
                      : quickArenaPreset === 'jumping'
                        ? '🚧 Jumping'
                        : '⬜ Empty'}
                  </button>
                </>
              )}
              {supportsDragPaint && (
                <button
                  className={`rct-btn ${touchPaintLock ? 'active-accent' : ''}`}
                  onClick={onTogglePaintLock}
                  title="Lock 1-finger drag to continuously paint instead of panning"
                >
                  {touchPaintLock ? '🖌️ Paint ON' : '✋ Pan'}
                </button>
              )}
              {activeTool !== 'bulldoze' && (
                <button className="rct-btn" onClick={() => onToggleDrawer('build')}>
                  Tools
                </button>
              )}
              <button className="rct-btn active-accent" onClick={onSelectInspect}>
                Done
              </button>
            </div>
          </div>
        )}

      {/* Slide-Up Estate Management Quick Grid (Horses, Staff, Feed, Board, Events, Goals, Overview) */}
      {activeDrawer === 'manage' && (
        <div className="rct-window mobile-sheet-drawer">
          <div className="rct-titlebar">
            <span>📋 Estate Management</span>
            <button
              className="rct-close-btn"
              onClick={() => onToggleDrawer('none')}
              aria-label="Close Management Sheet"
            >
              ✕
            </button>
          </div>
          <div className="mobile-manage-grid">
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenHorseMarket();
              }}
            >
              <span className="mobile-manage-icon">🐴</span>
              <span>Horses ({world.horses.length})</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenStaffModal();
              }}
            >
              <span className="mobile-manage-icon">👷</span>
              <span>Staff ({world.staff.length})</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenFeedRoom();
              }}
            >
              <span className="mobile-manage-icon">🌾</span>
              <span>Feed Room</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenBoarders();
              }}
            >
              <span className="mobile-manage-icon">🤝</span>
              <span>Boarders ({world.boardingContracts?.length ?? 0})</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenFinanceModal('ledger');
              }}
            >
              <span className="mobile-manage-icon">💰</span>
              <span>Finances</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenEventsModal();
              }}
            >
              <span className="mobile-manage-icon">🎗️</span>
              <span>Events</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenNewsModal();
              }}
            >
              <span className="mobile-manage-icon">📰</span>
              <span>News ({world.news.length})</span>
            </button>
            <button
              className={`rct-btn mobile-manage-card ${world.scenarioCompleted ? 'active-accent' : ''}`}
              onClick={() => {
                onToggleDrawer('none');
                onOpenScenariosModal();
              }}
            >
              <span className="mobile-manage-icon">🎯</span>
              <span>Goals &amp; Biomes</span>
            </button>
            <button
              className="rct-btn mobile-manage-card"
              onClick={() => {
                onToggleDrawer('none');
                onOpenOverview();
              }}
            >
              <span className="mobile-manage-icon">🏠</span>
              <span>Facilities ({facilityCount})</span>
            </button>
          </div>
        </div>
      )}

      {/* Slide-Up View, Save & Settings Menu Drawer */}
      {activeDrawer === 'menu' && (
        <div className="rct-window mobile-sheet-drawer">
          <div className="rct-titlebar slate">
            <span>☰ View &amp; Estate Options</span>
            <button
              className="rct-close-btn"
              onClick={() => onToggleDrawer('none')}
              aria-label="Close Menu"
            >
              ✕
            </button>
          </div>
          <div className="mobile-menu-body">
            <div className="mobile-menu-section-label">Map Overlays &amp; View</div>
            <div className="mobile-menu-grid">
              <button
                className={`rct-btn ${cutawayRoofs ? 'active-accent' : ''}`}
                onClick={onToggleCutaway}
              >
                🏠 Roof Cutaway
              </button>
              <button
                className={`rct-btn ${showFacilityOverlay ? 'active-accent' : ''}`}
                onClick={onToggleOverlay}
              >
                🗺️ Zone Overlay
              </button>
              <button
                className={`rct-btn ${showMaintenanceOverlay ? 'danger' : ''}`}
                onClick={onToggleMaintenance}
              >
                🔧 Maint. Map
              </button>
              <button
                className={`rct-btn ${showGrid ? 'active-accent' : ''}`}
                onClick={onToggleGrid}
              >
                ▦ Tile Grid
              </button>
            </div>

            <div className="mobile-menu-section-label">Estate &amp; Audio</div>
            <div className="mobile-menu-grid">
              <button className="rct-btn" onClick={onToggleAudio}>
                {audioMuted ? '🔇 Sound Off' : '🔊 Sound On'}
              </button>
              <button
                className="rct-btn"
                onClick={() => {
                  onSave();
                  onToggleDrawer('none');
                }}
              >
                💾 Quick Save
              </button>
              <button
                className="rct-btn"
                onClick={() => {
                  onToggleDrawer('none');
                  onOpenSaveSlots();
                }}
              >
                📂 Save Slots
              </button>
              {hasSave && (
                <button
                  className="rct-btn"
                  onClick={() => {
                    onLoad();
                    onToggleDrawer('none');
                  }}
                >
                  ↺ Load Latest
                </button>
              )}
              <button
                className="rct-btn danger"
                onClick={() => {
                  onToggleDrawer('none');
                  onReset();
                }}
              >
                🌱 New / Biomes
              </button>
              <a
                className="rct-btn"
                href="./manual.html"
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: 'none' }}
              >
                📖 Player Manual
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Primary Thumb-Reachable Bottom Action Dock */}
      <nav className="rct-window mobile-bottom-dock" aria-label="Mobile actions">
        <button
          className={`mobile-dock-btn ${activeDrawer === 'build' || isBuildTool ? 'active' : ''}`}
          onClick={() => onToggleDrawer(activeDrawer === 'build' ? 'none' : 'build')}
        >
          <span className="mobile-dock-icon">🔨</span>
          <span>Build</span>
        </button>
        <button
          className={`mobile-dock-btn ${activeTool === 'inspect' && activeDrawer === 'none' ? 'active' : ''}`}
          onClick={onSelectInspect}
        >
          <span className="mobile-dock-icon">🔍</span>
          <span>Inspect</span>
        </button>
        <button
          className={`mobile-dock-btn ${activeTool === 'bulldoze' ? 'danger' : ''}`}
          onClick={onToggleBulldoze}
        >
          <span className="mobile-dock-icon">🪓</span>
          <span>Demo</span>
        </button>
        <button
          className="mobile-dock-btn"
          onClick={onUndo}
          disabled={!canUndo}
          style={{ opacity: canUndo ? 1 : 0.45 }}
        >
          <span className="mobile-dock-icon">↶</span>
          <span>Undo</span>
        </button>
        <button
          className={`mobile-dock-btn ${activeDrawer === 'manage' ? 'active' : ''}`}
          onClick={() => onToggleDrawer(activeDrawer === 'manage' ? 'none' : 'manage')}
        >
          <span className="mobile-dock-icon">📋</span>
          <span>Manage</span>
        </button>
      </nav>
    </>
  );
}

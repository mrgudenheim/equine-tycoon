import { MONTHS } from '../sim/config';
import type { SimSpeed, WorldState } from '../sim/types';

interface TopBarProps {
  world: WorldState;
  isInspectActive: boolean;
  isBulldozeActive: boolean;
  canUndo: boolean;
  showGrid: boolean;
  cutawayRoofs: boolean;
  showFacilityOverlay: boolean;
  showMaintenanceOverlay: boolean;
  audioMuted: boolean;
  hasSave: boolean;
  isCompact?: boolean;
  isMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
  onSetSpeed: (speed: SimSpeed) => void;
  onSelectInspect: () => void;
  onToggleBulldoze: () => void;
  onUndo: () => void;
  onOpenHorseMarket: () => void;
  onOpenStaffModal: () => void;
  onOpenFeedRoom: () => void;
  onOpenFinanceModal: (tab?: 'ledger' | 'pricing' | 'boarding') => void;
  onOpenEventsModal: () => void;
  onOpenScenariosModal: () => void;
  onToggleAudio: () => void;
  onRotateCamera: (delta: -1 | 1) => void;
  onZoomCamera: (factor: number) => void;
  onToggleGrid: () => void;
  onToggleCutaway: () => void;
  onToggleOverlay: () => void;
  onToggleMaintenance: () => void;
  onOpenOverview: () => void;
  onSave: () => void;
  onLoad: () => void;
  onReset: () => void;
}

export function TopBar({
  world,
  isInspectActive,
  isBulldozeActive,
  canUndo,
  showGrid,
  cutawayRoofs,
  showFacilityOverlay,
  showMaintenanceOverlay,
  audioMuted,
  hasSave,
  isCompact = false,
  isMenuOpen = false,
  onToggleMobileMenu,
  onSetSpeed,
  onSelectInspect,
  onToggleBulldoze,
  onUndo,
  onOpenHorseMarket,
  onOpenStaffModal,
  onOpenFeedRoom,
  onOpenFinanceModal,
  onOpenEventsModal,
  onOpenScenariosModal,
  onToggleAudio,
  onRotateCamera,
  onZoomCamera,
  onToggleGrid,
  onToggleCutaway,
  onToggleOverlay,
  onToggleMaintenance,
  onOpenOverview,
  onSave,
  onLoad,
  onReset,
}: TopBarProps) {
  const monthName = MONTHS[(world.clock.month - 1) % 12];
  const dateStr = `${monthName} ${world.clock.day}, Yr ${world.clock.year}`;
  const shortDateStr = `${monthName} ${world.clock.day}`;
  const weatherIcon =
    world.weather === 'snowy'
      ? '❄️'
      : world.weather === 'rainy'
        ? '🌧️'
        : world.weather === 'partly_cloudy'
          ? '⛅'
          : '☀️';

  if (isCompact) {
    const nextSpeed: Record<SimSpeed, SimSpeed> = { 0: 1, 1: 2, 2: 4, 4: 8, 8: 0 };
    return (
      <header className="rct-window top-bar top-bar-compact">
        <div className="top-compact-stats">
          <button
            className="stat-pill cash"
            style={{ cursor: 'pointer' }}
            onClick={() => onOpenFinanceModal('ledger')}
            title="Open Finances"
          >
            💰${world.cash.toLocaleString()}
          </button>
          <div className="stat-pill rating" title="Estate Rating">
            ⭐{world.estateRating}
          </div>
          <div className="stat-pill" title={`${dateStr} (${world.weather})`}>
            {weatherIcon} {shortDateStr}
          </div>
          <button
            className="stat-pill"
            style={{ cursor: 'pointer' }}
            onClick={() => onOpenFinanceModal('pricing')}
            title="Guests & Thoughts"
          >
            🚶{world.guests?.length ?? 0}
          </button>
        </div>

        <div className="top-compact-controls">
          <button
            className={`rct-btn ${world.clock.speed === 0 ? 'danger' : 'active-accent'}`}
            onClick={() => onSetSpeed(nextSpeed[world.clock.speed])}
            title="Tap to cycle simulation speed (Pause / 1x / 2x / 4x / 8x)"
            aria-label="Cycle simulation speed"
          >
            {world.clock.speed === 0 ? '⏸' : `${world.clock.speed}x`}
          </button>
          <button
            className={`rct-btn ${isMenuOpen ? 'active-accent' : ''}`}
            onClick={onToggleMobileMenu}
            aria-label="Open View and Estate Menu"
            title="View, Save & Options"
          >
            ☰
          </button>
        </div>
      </header>
    );
  }

  return (
    <header className="rct-window top-bar">
      <div className="top-group">
        <div className="estate-brand">
          <span>🐎</span>
          <span>Equine Tycoon</span>
        </div>

        <button
          className="stat-pill cash"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenFinanceModal('ledger')}
          title="Open Financial Ledger, Loans & Pricing"
        >
          💰 ${world.cash.toLocaleString()}
        </button>
        <div className="stat-pill rating" title="Estate Rating (0-999)">
          ⭐ {world.estateRating}
        </div>
        <div className="stat-pill" title={`Current Date & Weather (${world.weather})`}>
          {weatherIcon} {dateStr}
        </div>
        <button
          className="stat-pill"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenFinanceModal('pricing')}
          title="Active Equestrian Guests & Thoughts"
        >
          🚶 {world.guests?.length ?? 0}
        </button>

        <div className="speed-group" aria-label="Simulation speed">
          {([0, 1, 2, 4, 8] as const).map((spd) => (
            <button
              key={spd}
              className={`rct-btn ${world.clock.speed === spd ? 'active-accent' : ''}`}
              onClick={() => onSetSpeed(spd)}
              title={spd === 0 ? 'Pause' : `${spd}x Speed`}
            >
              {spd === 0 ? '⏸' : `${spd}x`}
            </button>
          ))}
        </div>
      </div>

      <div className="top-group">
        <button
          className="rct-btn"
          onClick={onOpenHorseMarket}
          title="Open Horse Market & Estate Herd"
        >
          🐴 Horses ({world.horses.length})
        </button>
        <button
          className="rct-btn"
          onClick={onOpenStaffModal}
          title="Hire Stablehands, Vets & Farriers and assign Work Zones"
        >
          👷 Staff ({world.staff.length})
        </button>
        <button
          className="rct-btn"
          onClick={onOpenFeedRoom}
          title="Manage Hay, Alfalfa, Grain, Treats & Default Feed Plans"
        >
          🌾 Feed
        </button>
        <button
          className="rct-btn"
          onClick={() => onOpenFinanceModal('boarding')}
          title="Finances, Pricing, Guest Thoughts & Horse Boarding Contracts"
        >
          🤝 Board ({world.boardingContracts?.length ?? 0})
        </button>
        <button
          className="rct-btn"
          onClick={onOpenEventsModal}
          title="Host Dressage, Show Jumping, Cross-Country & Derby Race Days"
        >
          🏆 Events
        </button>
        <button
          className={`rct-btn ${world.scenarioCompleted ? 'active-accent' : ''}`}
          onClick={onOpenScenariosModal}
          title="Scenario Goals & Switch Game Modes / Sandbox"
        >
          🎯 Goals
        </button>

        <button
          className={`rct-btn ${isInspectActive ? 'active-accent' : ''}`}
          onClick={onSelectInspect}
          title="Inspect horses, staff, barns, pastures & tiles (Esc)"
        >
          🔍 Inspect
        </button>
        <button
          className={`rct-btn ${isBulldozeActive ? 'danger' : ''}`}
          onClick={onToggleBulldoze}
          title="Bulldoze walls, fences, objects & floors (X)"
        >
          🪓 Bulldoze
        </button>
        <button
          className="rct-btn"
          onClick={onUndo}
          disabled={!canUndo}
          style={{ opacity: canUndo ? 1 : 0.5, cursor: canUndo ? 'pointer' : 'not-allowed' }}
          title="Undo last build or demolish action (Ctrl+Z)"
        >
          ↶ Undo
        </button>

        <button className="rct-btn" onClick={onOpenOverview} title="View all Barns, Pastures & Courses">
          🏠 {world.barns.length} · 🌾 {world.pastures.length} · 🏇{' '}
          {(world.arenas?.length ?? 0) +
            (world.trails?.length ?? 0) +
            (world.xcCourses?.length ?? 0) +
            (world.raceTracks?.length ?? 0)}
        </button>

        <button
          className={`rct-btn ${cutawayRoofs ? 'active-accent' : ''}`}
          onClick={onToggleCutaway}
          title="Toggle Cutaway Barn Roofs (R)"
        >
          Roof Cutaway
        </button>
        <button
          className={`rct-btn ${showFacilityOverlay ? 'active-accent' : ''}`}
          onClick={onToggleOverlay}
          title="Highlight Recognized Barns & Pastures (O)"
        >
          Overlay
        </button>
        <button
          className={`rct-btn ${showMaintenanceOverlay ? 'danger' : ''}`}
          onClick={onToggleMaintenance}
          title="Maintenance Heatmap: worn fences, overgrown grass, manure & dirty stalls (M)"
        >
          🔧 Maint.
        </button>
        <button
          className={`rct-btn ${showGrid ? 'active-accent' : ''}`}
          onClick={onToggleGrid}
          title="Toggle Tile Grid (G)"
        >
          Grid
        </button>

        <div className="speed-group">
          <button className="rct-btn" onClick={() => onRotateCamera(-1)} title="Rotate Left (Q)">
            ↺
          </button>
          <button className="rct-btn" onClick={() => onRotateCamera(1)} title="Rotate Right (E)">
            ↻
          </button>
          <button className="rct-btn" onClick={() => onZoomCamera(1.18)} title="Zoom In">
            +
          </button>
          <button className="rct-btn" onClick={() => onZoomCamera(0.85)} title="Zoom Out">
            −
          </button>
        </div>

        <div className="speed-group">
          <button
            className="rct-btn"
            onClick={onToggleAudio}
            title={audioMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
          >
            {audioMuted ? '🔇' : '🔊'}
          </button>
          <button className="rct-btn" onClick={onSave} title="Save Estate to Browser">
            💾 Save
          </button>
          {hasSave && (
            <button className="rct-btn" onClick={onLoad} title="Load Saved Estate">
              📂 Load
            </button>
          )}
          <button className="rct-btn danger" onClick={onReset} title="Start a Fresh Estate / Scenario">
            New
          </button>
          <a
            className="rct-btn"
            href="./manual.html"
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: 'none' }}
            title="Open Owner's Brochure & Player Manual (new tab)"
          >
            📖 Manual
          </a>
        </div>
      </div>
    </header>
  );
}

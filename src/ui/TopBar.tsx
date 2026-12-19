import { useState } from 'react';
import { getPrestigeTier, MONTHS } from '../sim/config';
import type { SimSpeed, WorldState } from '../sim/types';
import {
  CalendarMiniIcon,
  GuestsMiniIcon,
  HeraldicCrestIcon,
  RibbonBulldozeIcon,
  RibbonEventsIcon,
  RibbonFeedIcon,
  RibbonFinanceIcon,
  RibbonGoalsIcon,
  RibbonHorsesIcon,
  RibbonInspectIcon,
  RibbonNewsIcon,
  RibbonRoofCutawayIcon,
  RibbonStaffIcon,
  StarRatingIcon,
} from './HudIcons';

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
  onOpenNewsModal: () => void;
  onOpenScenariosModal: () => void;
  onOpenSaveSlots: () => void;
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
  onOpenNewsModal,
  onOpenScenariosModal,
  onOpenSaveSlots,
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
  const [utilMenuOpen, setUtilMenuOpen] = useState(false);

  const monthName = MONTHS[(world.clock.month - 1) % 12];
  const dateStr = `${monthName} ${world.clock.day}, Yr ${world.clock.year}`;
  const shortDateStr = `${monthName} ${world.clock.day}`;
  const prestigeTier = getPrestigeTier(world.estateRating);
  const reputationTitle = `Estate Reputation: ${world.estateRating.toLocaleString()} (${prestigeTier.label} Tier · ${prestigeTier.boardingFeeMult.toFixed(2)}× Boarding Fees)`;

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
            ${world.cash.toLocaleString()}
          </button>
          <div className="stat-pill rating" title={reputationTitle} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <StarRatingIcon />
            <span>{world.estateRating.toLocaleString()}</span>
          </div>
          <div className="stat-pill" title={`${dateStr} (${world.weather})`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <CalendarMiniIcon />
            <span>{shortDateStr}</span>
          </div>
          <button
            className="stat-pill"
            style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
            onClick={() => onOpenFinanceModal('pricing')}
            title="Guests & Thoughts"
          >
            <GuestsMiniIcon />
            <span>{world.guests?.length ?? 0}</span>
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

  const courseCount =
    (world.arenas?.length ?? 0) +
    (world.trails?.length ?? 0) +
    (world.xcCourses?.length ?? 0) +
    (world.raceTracks?.length ?? 0);

  return (
    <header className="hud-top-row">
      {/* Top-Left Floating Parchment Banner + Overlapping Heraldic Horseshoe-Shield Crest */}
      <div className="hud-brand-wrap">
        <button
          className="hud-crest-btn"
          onClick={onOpenOverview}
          title={`Estate Overview (${world.barns.length} Barns · ${world.pastures.length} Pastures · ${courseCount} Courses)`}
          aria-label="Open Estate Overview"
        >
          <HeraldicCrestIcon />
        </button>

        <div className="storybook-pill hud-brand-pill">
          <div className="hud-brand-top">
            <span className="hud-brand-title">EQUINE TYCOON</span>
            <span className="hud-dot">·</span>
            <button
              className="hud-inline-stat hud-cash"
              onClick={() => onOpenFinanceModal('ledger')}
              title="Open Financial Ledger, Loans & Pricing"
            >
              ${world.cash.toLocaleString()}
            </button>
            <span className="hud-dot">·</span>
            <span className="hud-inline-stat hud-rating" title={reputationTitle}>
              <StarRatingIcon />
              <span>{world.estateRating.toLocaleString()}</span>
              <span
                style={{
                  marginLeft: 3,
                  fontSize: 9.5,
                  fontWeight: 700,
                  padding: '0 4px',
                  borderRadius: 3,
                  background: prestigeTier.badgeColor,
                  color: '#fff9eb',
                  letterSpacing: '0.02em',
                }}
              >
                {prestigeTier.label}
              </span>
            </span>
          </div>

          <div className="hud-brand-bottom">
            <span className="hud-meta-item" title={`Current Date & Weather (${world.weather})`}>
              <CalendarMiniIcon />
              <span>{dateStr}</span>
            </span>
            <span className="hud-vsep" />
            <button
              className="hud-meta-btn"
              onClick={() => onOpenFinanceModal('pricing')}
              title="Active Equestrian Guests & Thoughts"
            >
              <GuestsMiniIcon />
              <span>Guests: {world.guests?.length ?? 0}</span>
            </button>
            <span className="hud-vsep" />
            <div className="hud-speed-strip" aria-label="Simulation speed">
              {([0, 1, 2, 4, 8] as const).map((spd) => (
                <button
                  key={spd}
                  className={`hud-speed-btn ${world.clock.speed === spd ? 'active' : ''}`}
                  onClick={() => onSetSpeed(spd)}
                  title={spd === 0 ? 'Pause' : `${spd}x Speed`}
                >
                  {spd === 0 ? '⏸' : `${spd}x`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Top-Right Floating 9-Icon Illustrated Parchment Ribbon + Secondary Utilities Popover */}
      <div className="hud-ribbon-wrap">
        <nav className="storybook-pill hud-action-ribbon" aria-label="Estate Controls">
          <button
            className="hud-ribbon-btn"
            onClick={onOpenHorseMarket}
            title="Open My Herd, Boarders, Horse Market & Breeding Barn"
          >
            <span className="hud-ribbon-icon">
              <RibbonHorsesIcon />
              {world.horses.length > 0 && <em className="hud-count-badge">{world.horses.length}</em>}
            </span>
            <span className="hud-ribbon-label">HORSES</span>
          </button>

          <button
            className="hud-ribbon-btn"
            onClick={onOpenStaffModal}
            title="Hire Stablehands, Vets & Farriers and assign Work Zones"
          >
            <span className="hud-ribbon-icon">
              <RibbonStaffIcon />
              {world.staff.length > 0 && <em className="hud-count-badge">{world.staff.length}</em>}
            </span>
            <span className="hud-ribbon-label">STAFF</span>
          </button>

          <button
            className="hud-ribbon-btn"
            onClick={onOpenFeedRoom}
            title="Manage Hay, Alfalfa, Grain, Treats & Default Feed Plans"
          >
            <span className="hud-ribbon-icon">
              <RibbonFeedIcon />
            </span>
            <span className="hud-ribbon-label">FEED</span>
          </button>

          <button
            className="hud-ribbon-btn"
            onClick={() => onOpenFinanceModal('ledger')}
            title="Financial Ledger, Bank Loans, Admission Pricing & Guest Thoughts"
          >
            <span className="hud-ribbon-icon">
              <RibbonFinanceIcon />
            </span>
            <span className="hud-ribbon-label">FINANCES</span>
          </button>

          <button
            className="hud-ribbon-btn"
            onClick={onOpenEventsModal}
            title="Host Dressage, Show Jumping, Cross-Country & Derby Race Days"
          >
            <span className="hud-ribbon-icon">
              <RibbonEventsIcon />
            </span>
            <span className="hud-ribbon-label">EVENTS</span>
          </button>

          <button
            className="hud-ribbon-btn"
            onClick={onOpenNewsModal}
            title="Open Estate Gazette & Activity Log"
          >
            <span className="hud-ribbon-icon">
              <RibbonNewsIcon />
              {world.news.some((n) => n.tone === 'warn') && (
                <em className="hud-count-badge" style={{ background: '#b83d2e' }}>
                  !
                </em>
              )}
            </span>
            <span className="hud-ribbon-label">NEWS</span>
          </button>

          <button
            className={`hud-ribbon-btn ${world.scenarioCompleted ? 'active' : ''}`}
            onClick={onOpenScenariosModal}
            title="Scenario Goals & Switch Game Modes / Sandbox"
          >
            <span className="hud-ribbon-icon">
              <RibbonGoalsIcon />
            </span>
            <span className="hud-ribbon-label">GOALS</span>
          </button>

          <button
            className={`hud-ribbon-btn ${isInspectActive ? 'active' : ''}`}
            onClick={onSelectInspect}
            title="Inspect horses, staff, barns, pastures & tiles (Esc)"
          >
            <span className="hud-ribbon-icon">
              <RibbonInspectIcon />
            </span>
            <span className="hud-ribbon-label">INSPECT</span>
          </button>

          <button
            className={`hud-ribbon-btn ${isBulldozeActive ? 'danger' : ''}`}
            onClick={onToggleBulldoze}
            title="Bulldoze walls, fences, objects & floors (X)"
          >
            <span className="hud-ribbon-icon">
              <RibbonBulldozeIcon />
            </span>
            <span className="hud-ribbon-label">BULLDOZE</span>
          </button>

          <button
            className={`hud-ribbon-btn ${cutawayRoofs ? 'active' : ''}`}
            onClick={onToggleCutaway}
            title="Toggle Cutaway Barn Roofs (R)"
          >
            <span className="hud-ribbon-icon">
              <RibbonRoofCutawayIcon />
            </span>
            <span className="hud-ribbon-label">ROOF CUTAWAY</span>
          </button>

          <span className="hud-ribbon-divider" />

          <button
            className={`hud-util-toggle ${utilMenuOpen ? 'active' : ''}`}
            onClick={() => setUtilMenuOpen((v) => !v)}
            title="View, Camera, Undo, Save/Load & Manual"
            aria-label="Open Estate Utilities Menu"
            aria-expanded={utilMenuOpen}
          >
            <span>⋮</span>
          </button>
        </nav>

        {utilMenuOpen && (
          <div className="storybook-pill hud-util-popover">
            <div className="hud-util-row">
              <button
                className="rct-btn"
                onClick={onUndo}
                disabled={!canUndo}
                style={{ opacity: canUndo ? 1 : 0.48, cursor: canUndo ? 'pointer' : 'not-allowed' }}
                title="Undo last build or demolish action (Ctrl+Z)"
              >
                ↶ Undo
              </button>
              <button
                className="rct-btn"
                onClick={() => {
                  setUtilMenuOpen(false);
                  onOpenOverview();
                }}
                title="View all Barns, Pastures & Courses"
              >
                🏠 {world.barns.length} · 🌾 {world.pastures.length} · 🏇 {courseCount}
              </button>
            </div>

            <div className="hud-util-row">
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
                title="Maintenance Heatmap (M)"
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
            </div>

            <div className="hud-util-row">
              <button className="rct-btn" onClick={() => onRotateCamera(-1)} title="Rotate Left (Q)">
                ↺ Q
              </button>
              <button className="rct-btn" onClick={() => onRotateCamera(1)} title="Rotate Right (E)">
                ↻ E
              </button>
              <button className="rct-btn" onClick={() => onZoomCamera(1.18)} title="Zoom In">
                +
              </button>
              <button className="rct-btn" onClick={() => onZoomCamera(0.85)} title="Zoom Out">
                −
              </button>
              <button
                className="rct-btn"
                onClick={onToggleAudio}
                title={audioMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
              >
                {audioMuted ? '🔇' : '🔊'}
              </button>
            </div>

            <div className="hud-util-row">
              <button
                className="rct-btn"
                onClick={() => {
                  onSave();
                  setUtilMenuOpen(false);
                }}
                title="Quick Save Estate to Active Slot"
              >
                💾 Quick Save
              </button>
              <button
                className="rct-btn"
                onClick={() => {
                  setUtilMenuOpen(false);
                  onOpenSaveSlots();
                }}
                title="Manage Multiple Save Slots & Autosave"
              >
                📂 Saves
              </button>
              {hasSave && (
                <button
                  className="rct-btn"
                  onClick={() => {
                    onLoad();
                    setUtilMenuOpen(false);
                  }}
                  title="Load Most Recent Saved Estate"
                >
                  ↺ Load
                </button>
              )}
              <button
                className="rct-btn danger"
                onClick={() => {
                  setUtilMenuOpen(false);
                  onReset();
                }}
                title="Start a Fresh Estate / Scenario"
              >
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
        )}
      </div>
    </header>
  );
}

import {
  canAddTrackPiece,
  TRACK_PIECE_DEFS,
} from '../sim/world/raceTrackBuilder';
import type { RaceTrackCourse, Rotation, TrackPieceType, WorldState } from '../sim/types';

interface TrackBuilderPanelProps {
  world: WorldState;
  activeTrack: RaceTrackCourse | null;
  footing: 'dirt' | 'turf';
  startHeading: Rotation;
  isCompact?: boolean;
  onChangeFooting: (f: 'dirt' | 'turf') => void;
  onChangeStartHeading: (h: Rotation) => void;
  onAddPiece: (piece: TrackPieceType) => void;
  onUndoPiece: () => void;
  onToggleTestRide: () => void;
  onDeleteTrack: () => void;
  onClose: () => void;
}

const HEADING_LABELS: [Rotation, string][] = [
  [0, 'N ↖'],
  [1, 'E ↗'],
  [2, 'S ↘'],
  [3, 'W ↙'],
];

const PIECE_BUTTONS: TrackPieceType[] = [
  'curve_gentle_left',
  'straight',
  'curve_gentle_right',
  'curve_sharp_left',
  'finish_line',
  'curve_sharp_right',
];

export function TrackBuilderPanel({
  world,
  activeTrack,
  footing,
  startHeading,
  isCompact = false,
  onChangeFooting,
  onChangeStartHeading,
  onAddPiece,
  onUndoPiece,
  onToggleTestRide,
  onDeleteTrack,
  onClose,
}: TrackBuilderPanelProps) {
  return (
    <div className={`rct-window track-builder-panel ${isCompact ? 'track-builder-mobile' : ''}`}>
      <div className="rct-titlebar barn">
        <span>
          🏁 Race Track Builder {activeTrack ? `— ${activeTrack.name}` : '— Place Starting Gate'}
        </span>
        <button className="rct-close-btn" onClick={onClose} aria-label="Close Track Builder">
          ✕
        </button>
      </div>

      <div className="track-builder-body">
        {!activeTrack ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12 }}>
              Choose surface &amp; direction, then{' '}
              <strong>{isCompact ? 'tap any flat open tile' : 'click any flat open tile'}</strong>{' '}
              on the map to place the Starting Gate (<strong>$220</strong>):
            </div>
            <div className="top-group" style={{ justifyContent: 'space-between' }}>
              <div className="top-group">
                <span style={{ fontSize: 11, fontWeight: 700 }}>Footing:</span>
                <button
                  className={`rct-btn ${footing === 'dirt' ? 'active-accent' : ''}`}
                  onClick={() => onChangeFooting('dirt')}
                >
                  🟫 Dirt Track
                </button>
                <button
                  className={`rct-btn ${footing === 'turf' ? 'active-accent' : ''}`}
                  onClick={() => onChangeFooting('turf')}
                >
                  🌿 Turf Track
                </button>
              </div>
              <div className="top-group">
                <span style={{ fontSize: 11, fontWeight: 700 }}>Direction:</span>
                {HEADING_LABELS.map(([h, lbl]) => (
                  <button
                    key={h}
                    className={`rct-btn ${startHeading === h ? 'active-accent' : ''}`}
                    style={{ padding: '3px 7px', fontSize: 11 }}
                    onClick={() => onChangeStartHeading(h)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="track-status-row">
              <span>
                <strong>{activeTrack.pieces.length} pieces</strong> ·{' '}
                {activeTrack.footing === 'turf' ? 'Turf' : 'Dirt'} ·{' '}
                <strong style={{ color: activeTrack.isClosedCircuit ? '#246b34' : '#a6382d' }}>
                  {activeTrack.isClosedCircuit ? '✓ Closed Circuit!' : 'Open — Loop back to Start'}
                </strong>
              </span>
              <span style={{ fontSize: 11 }}>
                Thrill <strong>{activeTrack.ratings.thrill.toFixed(1)}</strong> · Safety{' '}
                <strong>{activeTrack.ratings.safety.toFixed(1)}</strong> · Prestige{' '}
                <strong>{activeTrack.ratings.prestige.toFixed(1)}</strong>
              </span>
            </div>

            <div className="track-piece-grid">
              {PIECE_BUTTONS.map((pt) => {
                const def = TRACK_PIECE_DEFS[pt];
                const check = canAddTrackPiece(world, activeTrack.id, pt);
                return (
                  <button
                    key={pt}
                    className="rct-btn track-piece-btn"
                    disabled={!check.ok}
                    onClick={() => onAddPiece(pt)}
                    title={check.ok ? def.desc : (check.reason ?? def.desc)}
                  >
                    <span>
                      {def.icon} {def.label}
                    </span>
                    <span className="tool-cost">${def.cost}</span>
                  </button>
                );
              })}
            </div>

            <div className="track-action-row">
              <button
                className="rct-btn"
                disabled={activeTrack.pieces.length <= 1}
                onClick={onUndoPiece}
              >
                ↶ Undo Last Piece
              </button>
              {activeTrack.isClosedCircuit && (
                <button
                  className={`rct-btn ${activeTrack.testRideActive ? 'active-accent' : ''}`}
                  onClick={onToggleTestRide}
                >
                  {activeTrack.testRideActive ? '⏹ Stop Test Gallop' : '🏇 Start Test Gallop'}
                </button>
              )}
              <button className="rct-btn danger" onClick={onDeleteTrack}>
                🗑️ Delete Track
              </button>
              <button className="rct-btn active-accent" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

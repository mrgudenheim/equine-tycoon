import {
  BIOME_DEFS,
  BREED_DEFS,
  DEFAULT_GROUNDSKEEPER_DUTIES,
  DEFAULT_STABLEHAND_DUTIES,
  DEFAULT_TRAINER_DUTIES,
  getObjectDisplayName,
  getTrainerMaxLessonsPerDay,
  getTrainerStatCeiling,
  GUEST_ARCHETYPE_DEFS,
  SHOE_DEFS,
  STAFF_ROLE_DEFS,
  TREAT_DEFS,
} from '../sim/config';
import { getAllStallTiles, getPastureHorseCount, isStallOccupied } from '../sim/entities/horseSim';
import { getStaffSkillProgress } from '../sim/entities/staffSim';
import { canTileGrowGrass, groundskeeperHasTractor, isTileAdjacentToWater } from '../sim/systems/maintenance';
import {
  cloneFeedPlan,
  getVetDietRecommendation,
  resolveHorseFeedPlan,
} from '../sim/systems/nutrition';
import type {
  ArenaFacility,
  BarnFacility,
  CrossCountryCourse,
  FeedPlan,
  GroundskeeperDuties,
  Guest,
  Horse,
  PastureFacility,
  RaceTrackCourse,
  SelectionTarget,
  ShoeType,
  StablehandDuties,
  StaffMember,
  TileCoord,
  TrailCourse,
  TrainerDuties,
  TreatType,
  WorldState,
} from '../sim/types';
import { getTileAvgHeight, isTileCliff, isTileFlat } from '../sim/world/tileGrid';
import { getStallFacingLabel, isStallAccessible } from '../sim/world/barnBuilder';
import {
  HORSES_PER_HAY_FEEDER,
  getRequiredPastureHayFeeders,
  getRequiredPastureShelters,
} from '../sim/world/pastureBuilder';
import { isRotatableObject } from '../sim/world/buildActions';
import { PERMANENT_PERK_DEFS } from '../sim/systems/worldEvents';
import { isFlowingStreamTile } from '../sim/world/waterFlow';
import { FeedPlanEditor } from './FeedPlanEditor';
import { HorsePortrait } from './HorsePortrait';

interface InspectorWindowProps {
  world: WorldState;
  selection: SelectionTarget;
  inspectedObjectTile: TileCoord | null;
  showOverview: boolean;
  isCompact?: boolean;
  onSelect: (sel: SelectionTarget) => void;
  onRotateTileObject: (x: number, y: number) => void;
  onRenameBarn: (id: string, name: string) => void;
  onChangeBarnFeedPlan: (id: string, plan: FeedPlan) => void;
  onQuickRepairBarn: (id: string) => void;
  onRenamePasture: (id: string, name: string) => void;
  onTogglePastureTreats: (id: string) => void;
  onQuickRepairPasture: (id: string) => void;
  onRenameCourse: (kind: 'arena' | 'trail' | 'xc' | 'track', id: string, name: string) => void;
  onToggleTestRide: (kind: 'arena' | 'trail' | 'xc' | 'track', id: string) => void;
  onEditRaceTrack: (trackId: string) => void;
  onDeleteRaceTrack: (trackId: string) => void;
  onRenameHorse: (id: string, name: string) => void;
  onAssignHorseStall: (horseId: string, stall: TileCoord | null) => void;
  onAssignHorsePasture: (horseId: string, pastureId: string | null) => void;
  onSetHorseShoe: (horseId: string, shoe: ShoeType) => void;
  onSetHorseFeedPlan: (horseId: string, plan: FeedPlan | null) => void;
  onGiveTreat: (horseId: string, treat: TreatType) => void;
  onSwapHorseForRecovery?: (horseId: string) => void;
  onGeldStallion?: (horseId: string) => void;
  onSellHorse: (horseId: string) => void;
  onSetGroundskeeperDuty: (
    staffId: string,
    duty: keyof GroundskeeperDuties,
    enabled: boolean
  ) => void;
  onSetStablehandDuty?: (
    staffId: string,
    duty: keyof StablehandDuties,
    enabled: boolean
  ) => void;
  onSetTrainerDuty?: (
    staffId: string,
    duty: keyof TrainerDuties,
    enabled: boolean
  ) => void;
  onStartZonePaint: (staffId: string) => void;
  onClearStaffZone: (staffId: string) => void;
  onFireStaff: (staffId: string) => void;
  onShowOverview: () => void;
  onOpenHerd: () => void;
  onOpenStaffRoster: () => void;
  onClose: () => void;
}

const HORSE_NEED_TOOLTIPS = {
  hunger:
    'Fullness (0–100): Drains gradually over time. Keep full with healthy pasture grass, filled Hay Feeders, and Barn Stall feed plans (Grass Hay or Alfalfa). Low hunger lowers Happiness & Health.',
  thirst:
    'Hydration (0–100): Drains faster in warm weather and during work. Keep full with Water Troughs (refilled by Stablehands) or Heated Auto-Waterers (never freeze in Winter).',
  hooves:
    'Hoof Condition (0–100): Wears down during exercise, lessons, and rocky terrain. Hire a Farrier to trim and shoe horses; below 35% risks Sore Hooves.',
  grooming:
    'Coat & Hygiene (0–100): Drops in muddy pastures or dirty stalls. Improved by Stablehands grooming (faster with Wash Bays) and keeping stalls & pastures clean.',
  energy:
    'Stamina (0–100): Spent during schooling, lessons, trail rides, and shows. Restores faster while resting in clean stalls, on Alfalfa Hay, or with Light/Performance Grain.',
  health:
    'Overall Wellness (0–100): Drops from illness, injury, dirty stalls, or unmet needs. Hire a Veterinarian to treat conditions and assign clean stalls for stall rest.',
  happiness:
    'Contentment (0–100): Driven by all needs, shelter in rain/snow, clean surroundings, and treats. Keeps boarded horses satisfied and boosts training & show scores.',
  bond:
    'Trust & Partnership (0–100): Grows from hand-feeding treats, grooming, schooling, lessons, and trail rides. High Bond reduces spook/injury risk, speeds training, and boosts show composure & value.',
} as const;

function RatingBar({
  label,
  value,
  tooltip,
}: {
  label: string;
  value: number;
  tooltip?: string;
}) {
  const v = Math.round(value);
  return (
    <div
      className={`rating-row ${tooltip ? 'has-tooltip' : ''}`}
      title={tooltip}
      style={tooltip ? { cursor: 'help' } : undefined}
    >
      <div className="rating-header">
        <span>
          {label}
          {tooltip && (
            <span
              style={{
                marginLeft: 4,
                fontSize: 10,
                opacity: 0.65,
                fontWeight: 600,
              }}
              aria-hidden="true"
            >
              ⓘ
            </span>
          )}
        </span>
        <span>{v}/100</span>
      </div>
      <div className="rating-track">
        <div
          className={`rating-fill ${v < 50 ? 'warn' : ''}`}
          style={{ width: `${Math.max(4, Math.min(100, v))}%` }}
        />
      </div>
    </div>
  );
}

function CourseRatingBar({ label, value }: { label: string; value: number }) {
  const pct = Math.max(5, Math.min(100, Math.round(value * 10)));
  return (
    <div className="rating-row">
      <div className="rating-header">
        <span>{label}</span>
        <span>{value.toFixed(1)} / 10</span>
      </div>
      <div className="rating-track">
        <div className={`rating-fill ${value < 4.5 ? 'warn' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ArenaInspector({
  arena,
  onRename,
  onToggleTestRide,
}: {
  arena: ArenaFacility;
  onRename: (name: string) => void;
  onToggleTestRide: () => void;
}) {
  return (
    <>
      <input
        className="inspector-name-input"
        value={arena.name}
        onChange={(e) => onRename(e.target.value)}
        aria-label="Arena Name"
      />
      <div className="kv-grid">
        <span className="kv-label">Discipline</span>
        <span className="kv-value">
          {arena.kind === 'jumping' ? 'Show Jumping' : 'Dressage'}
        </span>
        <span className="kv-label">Size</span>
        <span className="kv-value">
          {arena.width}×{arena.height} ({arena.tileCount} tiles)
        </span>
        <span className="kv-label">Footing</span>
        <span className="kv-value">
          {arena.hasFiberSand ? 'Fiber-Sand' : 'Sand'} ({arena.avgFootingQuality}%)
        </span>
        <span className="kv-label">
          {arena.kind === 'jumping' ? 'Jump Course' : 'Dressage Letters'}
        </span>
        <span className="kv-value">
          {arena.kind === 'jumping'
            ? `${arena.jumpSequence.length} numbered jumps`
            : `${arena.letterCount} markers`}
        </span>
        <span className="kv-label">Grandstands</span>
        <span className="kv-value">{arena.linkedGrandstands}</span>
      </div>

      <CourseRatingBar label={arena.kind === 'jumping' ? 'Difficulty' : 'Accuracy'} value={arena.ratings.difficulty} />
      <CourseRatingBar label="Flow" value={arena.ratings.flow} />
      <CourseRatingBar label="Excitement" value={arena.ratings.excitement} />
      <CourseRatingBar label="Safety" value={arena.ratings.safety} />

      <button
        className={`rct-btn ${arena.testRideActive ? 'active-accent' : ''}`}
        style={{ width: '100%', marginTop: 8 }}
        onClick={onToggleTestRide}
      >
        {arena.testRideActive ? '⏹ Stop Test Ride' : '🏇 Start Live Test Ride'}
      </button>

      {arena.warnings.length > 0 && (
        <ul className="warning-list">
          {arena.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function TrailInspector({
  trail,
  onRename,
  onToggleTestRide,
}: {
  trail: TrailCourse;
  onRename: (name: string) => void;
  onToggleTestRide: () => void;
}) {
  return (
    <>
      <input
        className="inspector-name-input"
        value={trail.name}
        onChange={(e) => onRename(e.target.value)}
        aria-label="Trail Name"
      />
      <div className="kv-grid">
        <span className="kv-label">Route Type</span>
        <span className="kv-value">{trail.isLoop ? '✓ Scenic Loop' : 'Out & Back'}</span>
        <span className="kv-label">Length</span>
        <span className="kv-value">{trail.length} tiles</span>
        <span className="kv-label">Water Bridges</span>
        <span className="kv-value">{trail.bridgeCount}</span>
        <span className="kv-label">Elevation Gain</span>
        <span className="kv-value">{trail.elevationGain} levels</span>
      </div>

      <CourseRatingBar label="Scenic Beauty" value={trail.ratings.scenic} />
      <CourseRatingBar label="Relaxation" value={trail.ratings.relaxation} />
      <CourseRatingBar label="Length" value={trail.ratings.length} />
      <CourseRatingBar label="Safety" value={trail.ratings.safety} />

      <button
        className={`rct-btn ${trail.testRideActive ? 'active-accent' : ''}`}
        style={{ width: '100%', marginTop: 8 }}
        disabled={trail.length < 2}
        onClick={onToggleTestRide}
      >
        {trail.testRideActive ? '⏹ Stop Trail Ride' : '🏇 Preview Trail Ride'}
      </button>

      {trail.warnings.length > 0 && (
        <ul className="warning-list">
          {trail.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function XcInspector({
  xc,
  onRename,
  onToggleTestRide,
}: {
  xc: CrossCountryCourse;
  onRename: (name: string) => void;
  onToggleTestRide: () => void;
}) {
  return (
    <>
      <input
        className="inspector-name-input"
        value={xc.name}
        onChange={(e) => onRename(e.target.value)}
        aria-label="XC Course Name"
      />
      <div className="kv-grid">
        <span className="kv-label">XC Obstacles</span>
        <span className="kv-value">{xc.obstacles.length} jumps</span>
        <span className="kv-label">Water Splash</span>
        <span className="kv-value">{xc.hasWaterSplash ? '✓ Yes' : 'None'}</span>
        <span className="kv-label">Elevation Gain</span>
        <span className="kv-value">{xc.elevationGain} levels</span>
      </div>

      <CourseRatingBar label="Challenge" value={xc.ratings.challenge} />
      <CourseRatingBar label="Scenic Value" value={xc.ratings.scenic} />
      <CourseRatingBar label="Stamina Demand" value={xc.ratings.stamina} />
      <CourseRatingBar label="Safety" value={xc.ratings.safety} />

      <button
        className={`rct-btn ${xc.testRideActive ? 'active-accent' : ''}`}
        style={{ width: '100%', marginTop: 8 }}
        disabled={xc.obstacles.length === 0}
        onClick={onToggleTestRide}
      >
        {xc.testRideActive ? '⏹ Stop XC Run' : '🏇 Preview XC Run'}
      </button>

      {xc.warnings.length > 0 && (
        <ul className="warning-list">
          {xc.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function RaceTrackInspector({
  track,
  onRename,
  onToggleTestRide,
  onEditPieces,
  onDelete,
}: {
  track: RaceTrackCourse;
  onRename: (name: string) => void;
  onToggleTestRide: () => void;
  onEditPieces: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <input
        className="inspector-name-input"
        value={track.name}
        onChange={(e) => onRename(e.target.value)}
        aria-label="Race Track Name"
      />
      <div className="kv-grid">
        <span className="kv-label">Status</span>
        <span
          className="kv-value"
          style={{ color: track.isClosedCircuit ? '#246b34' : '#a6382d' }}
        >
          {track.isClosedCircuit ? '✓ Closed Circuit' : 'Incomplete'}
        </span>
        <span className="kv-label">Surface</span>
        <span className="kv-value">
          {track.footing === 'turf' ? 'Turf' : 'Dirt'} ({track.avgFootingQuality}%)
        </span>
        <span className="kv-label">Track Pieces</span>
        <span className="kv-value">{track.pieces.length}</span>
        <span className="kv-label">Grandstands</span>
        <span className="kv-value">{track.linkedGrandstands}</span>
      </div>

      <CourseRatingBar label="Speed / Thrill" value={track.ratings.thrill} />
      <CourseRatingBar label="Prestige" value={track.ratings.prestige} />
      <CourseRatingBar label="Spectator Appeal" value={track.ratings.spectatorAppeal} />
      <CourseRatingBar label="Safety" value={track.ratings.safety} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
        <button className="rct-btn active-accent" onClick={onEditPieces}>
          🏁 Open Track Piece Builder
        </button>
        {track.isClosedCircuit && (
          <button
            className={`rct-btn ${track.testRideActive ? 'active-accent' : ''}`}
            onClick={onToggleTestRide}
          >
            {track.testRideActive ? '⏹ Stop Test Gallop' : '🏇 Start Test Gallop'}
          </button>
        )}
        <button className="rct-btn danger" onClick={onDelete}>
          🗑️ Delete Race Track
        </button>
      </div>

      {track.warnings.length > 0 && (
        <ul className="warning-list">
          {track.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function BarnInspector({
  world,
  barn,
  onRename,
  onChangeFeedPlan,
  onQuickRepair,
}: {
  world: WorldState;
  barn: BarnFacility;
  onRename: (name: string) => void;
  onChangeFeedPlan: (plan: FeedPlan) => void;
  onQuickRepair: () => void;
}) {
  const blockedStalls = barn.blockedStallCount ?? 0;
  const accessibleStalls = barn.accessibleStallCount ?? barn.stallCount;
  const ready = barn.enclosed && barn.doorCount > 0 && barn.stallCount > 0 && accessibleStalls > 0;
  return (
    <>
      <input
        className="inspector-name-input"
        value={barn.name}
        onChange={(e) => onRename(e.target.value)}
        aria-label="Barn Name"
      />
      <div className="kv-grid">
        <span className="kv-label">Status</span>
        <span
          className="kv-value"
          style={{
            color: ready ? (blockedStalls > 0 ? '#b06512' : '#246b34') : '#a6382d',
          }}
        >
          {ready
            ? blockedStalls > 0
              ? '⚠ Partially Blocked'
              : '✓ Operational'
            : barn.enclosed
              ? barn.stallCount > 0 && barn.doorCount > 0
                ? 'Blocked Aisle'
                : 'Needs Door/Stalls'
              : 'Unenclosed'}
        </span>
        <span className="kv-label">Floor Area</span>
        <span className="kv-value">{barn.tiles.length} tiles</span>
        <span className="kv-label">Horse Stalls</span>
        <span
          className="kv-value"
          style={{ color: blockedStalls > 0 ? '#b06512' : undefined }}
        >
          {blockedStalls > 0
            ? `${accessibleStalls} / ${barn.stallCount} aisle-accessible`
            : barn.stallCount}
        </span>
        <span className="kv-label">Doors / Windows</span>
        <span className="kv-value">
          {barn.doorCount} / {barn.windowCount}
        </span>
        <span className="kv-label">Amenities</span>
        <span className="kv-value">
          {[
            barn.hasHayBin && 'Hay',
            barn.hasTackRack && 'Tack',
            barn.hasWashBay && 'Wash',
          ]
            .filter(Boolean)
            .join(', ') || 'None yet'}
        </span>
      </div>

      <RatingBar label="Comfort" value={barn.ratings.comfort} />
      <RatingBar label="Cleanliness" value={barn.ratings.cleanliness} />
      <RatingBar label="Prestige" value={barn.ratings.prestige} />
      {barn.hasTackRack && (
        <>
          <RatingBar label="🪑 Tack Care" value={barn.tackCondition ?? 100} />
          <div
            style={{
              fontSize: 11,
              marginBottom: 6,
              color: (barn.tackCondition ?? 100) >= 50 ? '#246b34' : '#a6382d',
              fontWeight: 600,
            }}
          >
            {(barn.tackCondition ?? 100) >= 50
              ? '✓ Clean tack: +20% training speed · +$8 lesson value · +2% comp. score'
              : '⚠ Dirty tack (<50%): bonuses paused until a Stablehand cleans & oils it'}
          </div>
        </>
      )}

      <button className="rct-btn" style={{ width: '100%', marginTop: 4 }} onClick={onQuickRepair}>
        🔧 Quick Repair Worn Walls
      </button>

      <div className="inspector-section-title">🌾 Barn Default Feed Plan</div>
      <FeedPlanEditor
        plan={barn.defaultFeedPlan}
        month={world.clock.month}
        onChange={onChangeFeedPlan}
        compact
      />

      {barn.warnings.length > 0 && (
        <ul className="warning-list">
          {barn.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function PastureInspector({
  world,
  pasture,
  onRename,
  onToggleTreats,
  onQuickRepair,
}: {
  world: WorldState;
  pasture: PastureFacility;
  onRename: (name: string) => void;
  onToggleTreats: () => void;
  onQuickRepair: () => void;
}) {
  const occupancy = getPastureHorseCount(world, pasture.id);
  const reqShelters = getRequiredPastureShelters(occupancy);
  const reqFeeders = getRequiredPastureHayFeeders(occupancy);
  return (
    <>
      <input
        className="inspector-name-input"
        value={pasture.name}
        onChange={(e) => onRename(e.target.value)}
        aria-label="Pasture Name"
      />
      <div className="kv-grid">
        <span className="kv-label">Area</span>
        <span className="kv-value">{pasture.tileCount} tiles</span>
        <span className="kv-label">Horses</span>
        <span className="kv-value">
          {occupancy} / {pasture.capacity}
        </span>
        <span className="kv-label">Gates</span>
        <span className="kv-value">{pasture.gateCount}</span>
        <span className="kv-label">Water Sources</span>
        <span className="kv-value">{pasture.waterTroughCount}</span>
        <span className="kv-label">Shelters</span>
        <span
          className="kv-value"
          style={{
            color:
              pasture.shelterCount === 0
                ? '#b86c1c'
                : pasture.shelterCount < reqShelters
                  ? '#b86c1c'
                  : '#246b34',
          }}
        >
          {pasture.shelterCount} / {reqShelters} needed
        </span>
        <span className="kv-label">Hay Feeders</span>
        <span
          className="kv-value"
          style={{
            color:
              pasture.hayFeederCount < reqFeeders
                ? occupancy > HORSES_PER_HAY_FEEDER
                  ? '#b86c1c'
                  : '#5a4e3f'
                : '#246b34',
          }}
        >
          {pasture.hayFeederCount} / {reqFeeders} needed
        </span>
        <span className="kv-label">Fence Integrity</span>
        <span
          className="kv-value"
          style={{
            color:
              pasture.brokenFenceCount > 0
                ? '#a6382d'
                : pasture.avgFenceIntegrity < 65
                  ? '#b86c1c'
                  : '#246b34',
          }}
        >
          {pasture.avgFenceIntegrity}%
          {pasture.brokenFenceCount > 0 ? ` (${pasture.brokenFenceCount} broken!)` : ''}
        </span>
        <span className="kv-label">Manure Level</span>
        <span className="kv-value">{pasture.avgManure}%</span>
      </div>

      <RatingBar label="Grass Quality" value={pasture.ratings.grassQuality} />
      <RatingBar label="Space" value={pasture.ratings.space} />
      <RatingBar label="Safety" value={pasture.ratings.safety} />

      {(pasture.brokenFenceCount > 0 || pasture.avgFenceIntegrity < 85) && (
        <button
          className={`rct-btn ${pasture.brokenFenceCount > 0 ? 'danger' : ''}`}
          style={{ width: '100%', marginTop: 6 }}
          onClick={onQuickRepair}
        >
          🔧 Quick Repair Fences ($15/section)
        </button>
      )}

      <div style={{ marginTop: 8 }}>
        <button
          className={`rct-btn ${pasture.allowGuestTreats ? 'active-accent' : ''}`}
          style={{ width: '100%' }}
          onClick={onToggleTreats}
          title="Controls whether visiting guests can feed treats over this pasture's fence"
        >
          {pasture.allowGuestTreats
            ? '🥕 Guest Treats Allowed (Click for No-Feeding Sign)'
            : '🚫 No Guest Feeding Sign Active (Strict Diet)'}
        </button>
      </div>

      {pasture.warnings.length > 0 && (
        <ul className="warning-list">
          {pasture.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function HorseInspector({
  world,
  horse,
  onRename,
  onAssignStall,
  onAssignPasture,
  onSetShoe,
  onSetFeedPlan,
  onGiveTreat,
  onSwapForRecovery,
  onGeldStallion,
  onSell,
  onOpenHerd,
  onShowOverview,
}: {
  world: WorldState;
  horse: Horse;
  onRename: (name: string) => void;
  onAssignStall: (stall: TileCoord | null) => void;
  onAssignPasture: (pastureId: string | null) => void;
  onSetShoe: (shoe: ShoeType) => void;
  onSetFeedPlan: (plan: FeedPlan | null) => void;
  onGiveTreat: (treat: TreatType) => void;
  onSwapForRecovery?: () => void;
  onGeldStallion?: () => void;
  onSell: () => void;
  onOpenHerd: () => void;
  onShowOverview: () => void;
}) {
  const breed = BREED_DEFS[horse.breed];
  const allStalls = getAllStallTiles(world);
  const currentStallVal = horse.assignedStall
    ? `${horse.assignedStall.x},${horse.assignedStall.y}`
    : '';
  const activePlan = resolveHorseFeedPlan(world, horse);
  const vetTip = getVetDietRecommendation(horse);
  const tempDiff = horse.effectiveTemperament - horse.stats.temperament;

  return (
    <>
      <div className="inspector-quick-nav">
        <button className="rct-btn" onClick={onOpenHerd}>
          ← 🐴 My Herd
        </button>
        <button className="rct-btn" onClick={onShowOverview}>
          📋 Overview
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <HorsePortrait horse={horse} width={68} height={48} />
        <div style={{ flex: 1 }}>
          <input
            className="inspector-name-input"
            style={{ marginBottom: 3 }}
            value={horse.name}
            onChange={(e) => onRename(e.target.value)}
            aria-label="Horse Name"
          />
          <div style={{ fontSize: 11, color: '#5a4e3f' }}>
            {breed.label} · {horse.ageYears}yr {horse.sex}
          </div>
          <div style={{ fontSize: 11, fontWeight: 700 }}>{horse.appearance.label}</div>
        </div>
      </div>

      <div className="kv-grid">
        <span className="kv-label">Condition</span>
        <span
          className="kv-value"
          style={{ color: horse.condition === 'healthy' ? '#246b34' : '#a6382d' }}
        >
          {horse.condition.replace(/_/g, ' ')}
        </span>
        <span className="kv-label">Health Trait</span>
        <span className="kv-value">
          {horse.healthTraitRevealed ? horse.healthTrait.replace(/_/g, ' ') : 'Needs Vet Check'}
        </span>
        <span className="kv-label">Temperament</span>
        <span
          className="kv-value"
          style={{ color: tempDiff < -4 ? '#b85a1c' : tempDiff > 4 ? '#246b34' : undefined }}
        >
          {horse.effectiveTemperament}
          {tempDiff < -4 ? ' (Hot!)' : tempDiff > 4 ? ' (Calmed)' : ''}
        </span>
        <span className="kv-label">Current Shoes</span>
        <span className="kv-value">{SHOE_DEFS[horse.shoeType].label}</span>
        <span className="kv-label">Est. Value</span>
        <span className="kv-value">${horse.marketValue.toLocaleString()}</span>
      </div>

      {vetTip && <div className="vet-tip-box">🩺 {vetTip}</div>}

      {((horse.restDaysRemaining ?? 0) > 0 || horse.condition !== 'healthy') && (
        <div
          className="vet-tip-box"
          style={{ background: '#f8e6d4', borderColor: '#b8622a', color: '#6b2c0c' }}
        >
          {(horse.restDaysRemaining ?? 0) > 0 && (
            <div>
              🛌 <strong>Stall Rest Recovery:</strong> {horse.restDaysRemaining}{' '}
              {horse.restDaysRemaining === 1 ? 'day' : 'days'} remaining
              {horse.condition !== 'healthy'
                ? ' (needs Vet/Farrier treatment first)'
                : ' (cleared to work once rested)'}
            </div>
          )}
          {horse.tempRecoveryStall && !horse.assignedStall && (
            <div style={{ marginTop: 4, color: '#21542c', fontWeight: 600 }}>
              🏥 Temporarily borrowing an open recovery stall (100% speed).
            </div>
          )}
          {!horse.assignedStall && !horse.tempRecoveryStall && (
            <div style={{ marginTop: 4 }}>
              <div style={{ color: '#9e2a1e', fontWeight: 700 }}>
                ⚠ All stalls full — recovering in pasture at 25% speed!
              </div>
              {onSwapForRecovery && (
                <button
                  className="rct-btn active-accent"
                  style={{ marginTop: 5, width: '100%', fontSize: 11 }}
                  onClick={onSwapForRecovery}
                >
                  🔄 Swap Healthy Horse to Pasture
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {(() => {
        const handler = horse.leadByStaffId
          ? world.staff.find((s) => s.id === horse.leadByStaffId)
          : null;
        if (handler) {
          return (
            <div className="vet-tip-box" style={{ background: '#e3f0e5', borderColor: '#3a7a47', color: '#1d4d27' }}>
              🪢 Being led by <strong>{handler.name}</strong>
              {handler.currentTask ? ` (${handler.currentTask.label})` : ''}
            </div>
          );
        }
        if (horse.transitDest === 'competition') {
          return (
            <div className="vet-tip-box" style={{ background: '#f7ecd1', borderColor: '#b58724', color: '#4f3a10' }}>
              🏆 Heading to <strong>{horse.transitVenueName ?? 'competition'}</strong>
            </div>
          );
        }
        if ((horse.competitionHoldTicks ?? 0) > 0) {
          return (
            <div className="vet-tip-box" style={{ background: '#f7ecd1', borderColor: '#b58724', color: '#4f3a10' }}>
              🏆 Competing at <strong>{horse.transitVenueName ?? 'competition'}</strong>
            </div>
          );
        }
        if (horse.transitDest) {
          return (
            <div className="vet-tip-box" style={{ background: '#efe8d5', borderColor: '#9c8659', color: '#4f3f1e' }}>
              🚶 Heading to {horse.transitDest === 'pasture' ? 'pasture for turnout' : 'stall for rest'}
            </div>
          );
        }
        return null;
      })()}

      {horse.pregnancy && (
        <div className="vet-tip-box" style={{ background: '#f5e1ee', borderColor: '#b36b99', color: '#63264d' }}>
          🤰 Expecting foal by <strong>{horse.pregnancy.sireName}</strong> ({horse.pregnancy.daysRemaining} days left)
        </div>
      )}

      {(horse.sireName || horse.damName) && (
        <div className="kv-grid" style={{ marginBottom: 6, fontSize: 11 }}>
          <span className="kv-label">Pedigree</span>
          <span className="kv-value">
            {horse.damName ?? '?'} × {horse.sireName ?? '?'}
          </span>
        </div>
      )}

      {horse.ribbons && horse.ribbons.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div className="inspector-section-title">🏆 Ribbons ({horse.ribbons.length})</div>
          <div className="pill-row">
            {horse.ribbons.slice(0, 6).map((r) => (
              <span key={r.id} className="pill-chip" title={`${r.eventName} (${r.dayStamp})`}>
                {r.place === 1 ? '🥇' : r.place === 2 ? '🥈' : '🥉'} {r.discipline}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="inspector-section-title">
        🥕 Hand-Feed Treat (Stock: {world.feedInventory.treats})
      </div>
      <div className="treat-row">
        {(['carrot', 'apple', 'peppermint'] as TreatType[]).map((tt) => {
          const td = TREAT_DEFS[tt];
          return (
            <button
              key={tt}
              className="rct-btn"
              style={{ flex: 1, fontSize: 11, padding: '4px 4px' }}
              onClick={() => onGiveTreat(tt)}
              title={`${td.label}: +${td.happinessBoost} Happy, +${td.bondBoost} Bond`}
            >
              {td.icon} {tt === 'peppermint' ? 'Mint' : tt[0].toUpperCase() + tt.slice(1)}
            </button>
          );
        })}
      </div>

      <RatingBar label="Hunger" value={horse.needs.hunger} tooltip={HORSE_NEED_TOOLTIPS.hunger} />
      <RatingBar label="Thirst" value={horse.needs.thirst} tooltip={HORSE_NEED_TOOLTIPS.thirst} />
      <RatingBar label="Hooves" value={horse.needs.hooves} tooltip={HORSE_NEED_TOOLTIPS.hooves} />
      <RatingBar label="Grooming" value={horse.needs.grooming} tooltip={HORSE_NEED_TOOLTIPS.grooming} />
      <RatingBar label="Energy" value={horse.needs.energy} tooltip={HORSE_NEED_TOOLTIPS.energy} />
      <RatingBar label="Health" value={horse.needs.health} tooltip={HORSE_NEED_TOOLTIPS.health} />
      <RatingBar label="Happiness" value={horse.needs.happiness} tooltip={HORSE_NEED_TOOLTIPS.happiness} />
      <RatingBar label="Bond" value={horse.bond} tooltip={HORSE_NEED_TOOLTIPS.bond} />

      <div className="inspector-section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>🌾 Diet Plan</span>
        <button
          className="rct-btn"
          style={{ padding: '2px 6px', fontSize: 10 }}
          onClick={() =>
            onSetFeedPlan(horse.feedPlanOverride ? null : cloneFeedPlan(activePlan))
          }
        >
          {horse.feedPlanOverride ? 'Use Barn Default' : 'Customize Diet'}
        </button>
      </div>
      {horse.feedPlanOverride ? (
        <FeedPlanEditor
          plan={horse.feedPlanOverride}
          month={world.clock.month}
          onChange={(next) => onSetFeedPlan(next)}
          compact
        />
      ) : (
        <div className="kv-grid" style={{ marginBottom: 6, fontSize: 11 }}>
          <span className="kv-label">Following</span>
          <span className="kv-value">
            {horse.assignedStall ? 'Barn Plan' : 'Estate Default'}
          </span>
          <span className="kv-label">Active Diet</span>
          <span className="kv-value">
            {activePlan.forage === 'alfalfa' ? 'Alfalfa' : 'Grass Hay'}
            {activePlan.grain !== 'none' ? ` + ${activePlan.grain} grain` : ''}
            {activePlan.supplements.length > 0 ? ` + ${activePlan.supplements.length} sup.` : ''}
          </span>
        </div>
      )}

      <div className="inspector-field">
        <label>Assigned Stall</label>
        <select
          value={currentStallVal}
          onChange={(e) => {
            if (!e.target.value) onAssignStall(null);
            else {
              const [xs, ys] = e.target.value.split(',');
              onAssignStall({ x: Number(xs), y: Number(ys) });
            }
          }}
        >
          <option value="" disabled={!horse.assignedPastureId}>
            {horse.assignedPastureId ? 'None (Pasture Only)' : 'None (Assign a pasture first)'}
          </option>
          {allStalls.map((s) => {
            const occupied = isStallOccupied(world, s, horse.id);
            return (
              <option key={`${s.x},${s.y}`} value={`${s.x},${s.y}`} disabled={occupied}>
                Stall ({s.x}, {s.y}) {occupied ? '(Occupied)' : ''}
              </option>
            );
          })}
        </select>
      </div>

      <div className="inspector-field">
        <label>Assigned Pasture</label>
        <select
          value={horse.assignedPastureId ?? ''}
          onChange={(e) => onAssignPasture(e.target.value || null)}
        >
          <option value="" disabled={!horse.assignedStall}>
            {horse.assignedStall ? 'None (Stall Only)' : 'None (Assign a stall first)'}
          </option>
          {world.pastures.map((p) => {
            const count = getPastureHorseCount(world, p.id, horse.id);
            const full = count >= p.capacity;
            return (
              <option key={p.id} value={p.id} disabled={full}>
                {p.name} ({count}/{p.capacity})
              </option>
            );
          })}
        </select>
      </div>

      <div className="inspector-field">
        <label>Farrier Shoe Request</label>
        <select
          value={horse.desiredShoeType}
          onChange={(e) => onSetShoe(e.target.value as ShoeType)}
        >
          {(Object.keys(SHOE_DEFS) as ShoeType[]).map((st) => (
            <option key={st} value={st}>
              {SHOE_DEFS[st].label} (${SHOE_DEFS[st].cost})
            </option>
          ))}
        </select>
      </div>

      <div className="mini-stats" style={{ marginTop: 8 }}>
        <span>SPD {horse.stats.speed}/{horse.potentials.speed}</span>
        <span>STA {horse.stats.stamina}/{horse.potentials.stamina}</span>
        <span>AGI {horse.stats.agility}/{horse.potentials.agility}</span>
        <span>GRC {horse.stats.grace}/{horse.potentials.grace}</span>
        <span>TMP {horse.stats.temperament}</span>
        <span>CNF {horse.stats.conformation}</span>
      </div>

      {!horse.isBoarded && horse.sex === 'stallion' && horse.ageYears >= 2 && onGeldStallion && (
        <button
          className="rct-btn"
          style={{ width: '100%', marginTop: 8 }}
          onClick={onGeldStallion}
          title="Veterinary gelding ($120): converts Stallion to Gelding (+6 Temperament) and allows safe mixed pasture turnout with Mares"
        >
          🩺 Geld Stallion ($120 · +6 Temperament)
        </button>
      )}

      {horse.isBoarded ? (
        <div className="vet-tip-box" style={{ marginTop: 10 }}>
          🤝 Boarded horse owned by <strong>{horse.ownerName}</strong> (manage contract in 🐴 Horses → Boarders).
        </div>
      ) : (
        <button
          className="rct-btn danger"
          style={{ width: '100%', marginTop: 10 }}
          onClick={onSell}
        >
          Sell Horse (${horse.marketValue.toLocaleString()})
        </button>
      )}
    </>
  );
}

function GuestInspector({ guest }: { guest: Guest }) {
  const def = GUEST_ARCHETYPE_DEFS[guest.archetype];
  return (
    <>
      <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 2 }}>
        {def.icon} {guest.name}
      </div>
      <div style={{ fontSize: 11, color: '#5a4e3f', marginBottom: 8 }}>{def.label}</div>

      <div className="kv-grid">
        <span className="kv-label">Current Goal</span>
        <span className="kv-value">{guest.activityLabel}</span>
        <span className="kv-label">Cash Left</span>
        <span className="kv-value">${guest.cash}</span>
        <span className="kv-label">Spent Here</span>
        <span className="kv-value">${guest.spent}</span>
      </div>

      <RatingBar label="Happiness" value={guest.happiness} />

      <div className="inspector-section-title">💬 Guest Thoughts</div>
      {guest.thoughts.length === 0 ? (
        <div style={{ fontSize: 11, color: '#6b5e4d' }}>Just arrived — exploring the estate!</div>
      ) : (
        <ul className="activity-log">
          {guest.thoughts.map((th, i) => (
            <li
              key={i}
              style={{
                color:
                  th.tone === 'good'
                    ? '#1f662f'
                    : th.tone === 'warn'
                      ? '#9e322a'
                      : undefined,
              }}
            >
              • "{th.text}"
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function StaffInspector({
  member,
  hasTractor,
  onSetDuty,
  onSetStablehandDuty,
  onSetTrainerDuty,
  onStartZonePaint,
  onClearZone,
  onFire,
  onOpenStaffRoster,
}: {
  member: StaffMember;
  hasTractor: boolean;
  onSetDuty: (duty: keyof GroundskeeperDuties, enabled: boolean) => void;
  onSetStablehandDuty?: (duty: keyof StablehandDuties, enabled: boolean) => void;
  onSetTrainerDuty?: (duty: keyof TrainerDuties, enabled: boolean) => void;
  onStartZonePaint: () => void;
  onClearZone: () => void;
  onFire: () => void;
  onOpenStaffRoster: () => void;
}) {
  const def = STAFF_ROLE_DEFS[member.role];
  const skillProg = getStaffSkillProgress(member);
  const duties = member.duties ?? DEFAULT_GROUNDSKEEPER_DUTIES;
  const sDuties = member.stablehandDuties ?? DEFAULT_STABLEHAND_DUTIES;
  const tDuties = member.trainerDuties ?? DEFAULT_TRAINER_DUTIES;
  const dutyLabels: { key: keyof GroundskeeperDuties; label: string }[] = [
    { key: 'mowGrass', label: 'Mow Overgrown Grass' },
    { key: 'repairFences', label: 'Repair Fences & Walls' },
    { key: 'harrowAndFooting', label: 'Harrow, Troughs & Footing' },
    { key: 'pathsAndFlowers', label: 'Water Flowers & Paths' },
  ];
  const stablehandLabels: { key: keyof StablehandDuties; label: string }[] = [
    { key: 'muckStalls', label: 'Muck Stalls' },
    { key: 'feedAndWater', label: 'Feed & Water' },
    { key: 'groomHorses', label: 'Groom Horses' },
    { key: 'leadTurnout', label: 'Lead Turnout' },
    { key: 'cleanTack', label: 'Clean Tack' },
    { key: 'refillFeeders', label: 'Refill Feeders' },
  ];
  const trainerLabels: { key: keyof TrainerDuties; label: string }[] = [
    { key: 'singleLessons', label: 'Private Lessons' },
    { key: 'groupLessons', label: 'Group Lessons (80% Cap)' },
    { key: 'schoolHorses', label: 'School Horses' },
    { key: 'competitionEscort', label: 'Show Escort' },
  ];

  return (
    <>
      <div className="inspector-quick-nav">
        <button className="rct-btn" onClick={onOpenStaffRoster}>
          ← 👷 Staff Roster
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span className="zone-swatch" style={{ background: member.zoneColor }} />
        <div>
          <div style={{ fontWeight: 800, fontSize: 13 }}>
            {def.icon} {member.name}
          </div>
          <div style={{ fontSize: 11, color: '#5a4e3f' }}>
            {def.label} · {'★'.repeat(member.skill)} · ${member.monthlyWage}/mo
          </div>
        </div>
      </div>

      <div className="kv-grid">
        <span className="kv-label">Activity</span>
        <span
          className="kv-value"
          style={{ color: (member.restDaysRemaining ?? 0) > 0 ? '#a6382d' : undefined }}
        >
          {(member.restDaysRemaining ?? 0) > 0
            ? `🩹 Recovering from tumble (${member.restDaysRemaining}d rest)`
            : member.currentTask
              ? member.currentTask.label
              : 'Idle'}
        </span>
        <span className="kv-label">Tasks Done</span>
        <span className="kv-value">{member.tasksCompleted}</span>
        {member.role === 'groundskeeper' && (
          <>
            <span className="kv-label">Equipment</span>
            <span
              className="kv-value"
              style={{ color: hasTractor ? '#246b34' : '#85653b' }}
            >
              {hasTractor ? '🚜 Utility Tractor (3× speed)' : '🚶 On Foot (build Maint. Shed)'}
            </span>
          </>
        )}
        {member.role === 'trainer' && (
          <>
            <span className="kv-label">Lessons Today</span>
            <span className="kv-value">
              {member.lessonsToday ?? 0} / {getTrainerMaxLessonsPerDay(member.skill)}
            </span>
            <span className="kv-label">Training Ceiling</span>
            <span className="kv-value">
              {getTrainerStatCeiling(member.skill, false)} (Group:{' '}
              {getTrainerStatCeiling(member.skill, true)})
            </span>
          </>
        )}
        <span className="kv-label">Skill Progress</span>
        <span className="kv-value">
          {skillProg.isMax
            ? '★★★★★ Max Skill'
            : `${skillProg.current} / ${skillProg.needed} tasks → ★${member.skill + 1}`}
        </span>
        <span className="kv-label">Work Zone</span>
        <span className="kv-value">
          {member.workZone.length === 0 ? 'Whole Estate' : `${member.workZone.length} tiles`}
        </span>
      </div>

      {member.role === 'groundskeeper' && (
        <div style={{ marginBottom: 10 }}>
          <div className="inspector-section-title">Assigned Duties</div>
          <div className="duty-grid">
            {dutyLabels.map((d) => (
              <label key={d.key} className="duty-checkbox">
                <input
                  type="checkbox"
                  checked={duties[d.key]}
                  onChange={(e) => onSetDuty(d.key, e.target.checked)}
                />
                <span>{d.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {member.role === 'stablehand' && onSetStablehandDuty && (
        <div style={{ marginBottom: 10 }}>
          <div className="inspector-section-title">Assigned Duties</div>
          <div className="duty-grid">
            {stablehandLabels.map((d) => (
              <label key={d.key} className="duty-checkbox">
                <input
                  type="checkbox"
                  checked={sDuties[d.key]}
                  onChange={(e) => onSetStablehandDuty(d.key, e.target.checked)}
                />
                <span>{d.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {member.role === 'trainer' && onSetTrainerDuty && (
        <div style={{ marginBottom: 10 }}>
          <div className="inspector-section-title">Assigned Duties</div>
          <div className="duty-grid">
            {trainerLabels.map((d) => (
              <label key={d.key} className="duty-checkbox">
                <input
                  type="checkbox"
                  checked={tDuties[d.key]}
                  onChange={(e) => onSetTrainerDuty(d.key, e.target.checked)}
                />
                <span>{d.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        <button className="rct-btn active-accent" style={{ flex: 1 }} onClick={onStartZonePaint}>
          🗺️ Paint Zone
        </button>
        {member.workZone.length > 0 && (
          <button className="rct-btn" onClick={onClearZone}>
            Clear
          </button>
        )}
        <button className="rct-btn danger" onClick={onFire}>
          Fire
        </button>
      </div>

      <div style={{ fontWeight: 700, fontSize: 11, marginBottom: 4 }}>Recent Activity</div>
      <ul className="activity-log">
        {member.activityLog.map((entry, i) => (
          <li key={i}>• {entry}</li>
        ))}
      </ul>
    </>
  );
}

export function InspectorWindow({
  world,
  selection,
  inspectedObjectTile,
  showOverview,
  isCompact = false,
  onSelect,
  onRotateTileObject,
  onRenameBarn,
  onChangeBarnFeedPlan,
  onQuickRepairBarn,
  onRenamePasture,
  onTogglePastureTreats,
  onQuickRepairPasture,
  onRenameCourse,
  onToggleTestRide,
  onEditRaceTrack,
  onDeleteRaceTrack,
  onRenameHorse,
  onAssignHorseStall,
  onAssignHorsePasture,
  onSetHorseShoe,
  onSetHorseFeedPlan,
  onGiveTreat,
  onSwapHorseForRecovery,
  onGeldStallion,
  onSellHorse,
  onSetGroundskeeperDuty,
  onSetStablehandDuty,
  onSetTrainerDuty,
  onStartZonePaint,
  onClearStaffZone,
  onFireStaff,
  onShowOverview,
  onOpenHerd,
  onOpenStaffRoster,
  onClose,
}: InspectorWindowProps) {
  if (!selection && !showOverview) return null;

  let title = 'Estate Facilities Overview';
  let headerClass = 'slate';
  let content: React.ReactNode = null;

  if (selection?.kind === 'horse') {
    const horse = world.horses.find((h) => h.id === selection.id);
    if (horse) {
      title = '🐴 Horse Inspector';
      headerClass = 'barn';
      content = (
        <HorseInspector
          world={world}
          horse={horse}
          onRename={(name) => onRenameHorse(horse.id, name)}
          onAssignStall={(stall) => onAssignHorseStall(horse.id, stall)}
          onAssignPasture={(pid) => onAssignHorsePasture(horse.id, pid)}
          onSetShoe={(shoe) => onSetHorseShoe(horse.id, shoe)}
          onSetFeedPlan={(plan) => onSetHorseFeedPlan(horse.id, plan)}
          onGiveTreat={(treat) => onGiveTreat(horse.id, treat)}
          onSwapForRecovery={
            onSwapHorseForRecovery ? () => onSwapHorseForRecovery(horse.id) : undefined
          }
          onGeldStallion={onGeldStallion ? () => onGeldStallion(horse.id) : undefined}
          onSell={() => onSellHorse(horse.id)}
          onOpenHerd={onOpenHerd}
          onShowOverview={onShowOverview}
        />
      );
    }
  } else if (selection?.kind === 'staff') {
    const member = world.staff.find((s) => s.id === selection.id);
    if (member) {
      title = '👷 Staff Inspector';
      headerClass = '';
      content = (
        <StaffInspector
          member={member}
          hasTractor={groundskeeperHasTractor(world, member.id)}
          onSetDuty={(duty, en) => onSetGroundskeeperDuty(member.id, duty, en)}
          onSetStablehandDuty={
            onSetStablehandDuty ? (duty, en) => onSetStablehandDuty(member.id, duty, en) : undefined
          }
          onSetTrainerDuty={
            onSetTrainerDuty ? (duty, en) => onSetTrainerDuty(member.id, duty, en) : undefined
          }
          onStartZonePaint={() => onStartZonePaint(member.id)}
          onClearZone={() => onClearStaffZone(member.id)}
          onFire={() => onFireStaff(member.id)}
          onOpenStaffRoster={onOpenStaffRoster}
        />
      );
    }
  } else if (selection?.kind === 'barn') {
    const barn = world.barns.find((b) => b.id === selection.id);
    if (barn) {
      title = '🏠 Barn Inspector';
      headerClass = 'barn';
      content = (
        <BarnInspector
          world={world}
          barn={barn}
          onRename={(name) => onRenameBarn(barn.id, name)}
          onChangeFeedPlan={(plan) => onChangeBarnFeedPlan(barn.id, plan)}
          onQuickRepair={() => onQuickRepairBarn(barn.id)}
        />
      );
    }
  } else if (selection?.kind === 'pasture') {
    const pasture = world.pastures.find((p) => p.id === selection.id);
    if (pasture) {
      title = '🌾 Pasture Inspector';
      headerClass = '';
      content = (
        <PastureInspector
          world={world}
          pasture={pasture}
          onRename={(name) => onRenamePasture(pasture.id, name)}
          onToggleTreats={() => onTogglePastureTreats(pasture.id)}
          onQuickRepair={() => onQuickRepairPasture(pasture.id)}
        />
      );
    }
  } else if (selection?.kind === 'arena') {
    const arena = world.arenas?.find((a) => a.id === selection.id);
    if (arena) {
      title = arena.kind === 'jumping' ? '🏅 Show Jumping Arena' : '🔤 Dressage Arena';
      headerClass = 'slate';
      content = (
        <ArenaInspector
          arena={arena}
          onRename={(n) => onRenameCourse('arena', arena.id, n)}
          onToggleTestRide={() => onToggleTestRide('arena', arena.id)}
        />
      );
    }
  } else if (selection?.kind === 'trail') {
    const trail = world.trails?.find((t) => t.id === selection.id);
    if (trail) {
      title = '🌲 Trail Ride Course';
      headerClass = '';
      content = (
        <TrailInspector
          trail={trail}
          onRename={(n) => onRenameCourse('trail', trail.id, n)}
          onToggleTestRide={() => onToggleTestRide('trail', trail.id)}
        />
      );
    }
  } else if (selection?.kind === 'xc') {
    const xc = world.xcCourses?.find((c) => c.id === selection.id);
    if (xc) {
      title = '🚩 Cross-Country Course';
      headerClass = 'barn';
      content = (
        <XcInspector
          xc={xc}
          onRename={(n) => onRenameCourse('xc', xc.id, n)}
          onToggleTestRide={() => onToggleTestRide('xc', xc.id)}
        />
      );
    }
  } else if (selection?.kind === 'track') {
    const track = world.raceTracks?.find((t) => t.id === selection.id);
    if (track) {
      title = '🏁 Race Track Inspector';
      headerClass = 'barn';
      content = (
        <RaceTrackInspector
          track={track}
          onRename={(n) => onRenameCourse('track', track.id, n)}
          onToggleTestRide={() => onToggleTestRide('track', track.id)}
          onEditPieces={() => onEditRaceTrack(track.id)}
          onDelete={() => onDeleteRaceTrack(track.id)}
        />
      );
    }
  } else if (selection?.kind === 'guest') {
    const guest = world.guests?.find((g) => g.id === selection.id);
    if (guest) {
      title = '🚶 Equestrian Guest';
      headerClass = 'slate';
      content = <GuestInspector guest={guest} />;
    }
  } else if (selection?.kind === 'tile') {
    const tile = world.tiles[selection.y]?.[selection.x];
    if (tile) {
      title = `📍 Tile (${tile.x}, ${tile.y})`;
      headerClass = 'slate';
      const flat = isTileFlat(world.heights, tile.x, tile.y);
      const cliff = isTileCliff(world.heights, tile.x, tile.y);
      const isWaterfall = tile.surface === 'water' && cliff;
      const isStream = tile.surface === 'water' && !isWaterfall && isFlowingStreamTile(world, tile.x, tile.y);
      const avgElev = getTileAvgHeight(world.heights, tile.x, tile.y);
      content = (
        <>
          <div className="kv-grid">
            <span className="kv-label">Surface</span>
            <span className="kv-value">
              {isWaterfall
                ? '💦 Waterfall'
                : isStream
                  ? '🌊 Flowing Stream'
                  : cliff
                    ? '⛰️ Sheer Rock Cliff'
                    : tile.surface.replace('_', ' ')}
            </span>
            <span className="kv-label">Elevation</span>
            <span className="kv-value">
              {avgElev.toFixed(1)} {flat ? '(Flat)' : cliff ? '(Sheer Drop)' : '(Sloped)'}
            </span>
            <span className="kv-label">Object</span>
            <span className="kv-value">
              {tile.object ? getObjectDisplayName(tile.object.type) : 'Empty'}
            </span>
            {tile.surface === 'grass' && !cliff && (
              <>
                {canTileGrowGrass(tile) && (
                  <>
                    <span className="kv-label">Grass Height</span>
                    <span className="kv-value">
                      {Math.round(tile.grassHeight ?? 20)}%
                      {(tile.grassHeight ?? 20) > 65 ? ' (Needs Mowing)' : ''}
                    </span>
                  </>
                )}
                <span className="kv-label">Turf Health</span>
                <span className="kv-value">{Math.round(tile.grazingHealth ?? 100)}%</span>
                <span className="kv-label">Manure</span>
                <span className="kv-value">{Math.round(tile.manure ?? 0)}%</span>
              </>
            )}
          {(tile.surface === 'sand' || tile.surface === 'dirt') && (
            <>
              <span className="kv-label">Footing Quality</span>
              <span className="kv-value">{Math.round(tile.footingQuality ?? 100)}%</span>
            </>
          )}
          {tile.object?.type === 'stall' && (() => {
            const stallOk = isStallAccessible(world, tile.x, tile.y);
            return (
              <>
                <span className="kv-label">Stall Cleanliness</span>
                <span className="kv-value">{Math.round(tile.object.cleanliness ?? 100)}%</span>
                <span className="kv-label">Door Faces</span>
                <span className="kv-value">
                  {getStallFacingLabel(tile.object.facing ?? 0)}
                </span>
                <span className="kv-label">Aisle Access</span>
                <span
                  className="kv-value"
                  style={{ color: stallOk ? '#246b34' : '#b06512', fontWeight: 700 }}
                >
                  {stallOk ? '✓ Open Aisle' : '⚠ Blocked (press T)'}
                </span>
              </>
            );
          })()}
          {tile.object?.type === 'water_trough' && (
            <>
              <span className="kv-label">Water Level</span>
              <span className="kv-value">
                {Math.round(tile.object.troughLevel ?? 100)}%
                {world.weather === 'rainy' && tile.surface !== 'barn_floor' ? ' 🌧️' : ''}
              </span>
            </>
          )}
          {tile.object?.type === 'hay_feeder' && (
            <>
              <span className="kv-label">Hay Level</span>
              <span className="kv-value">
                {Math.round(tile.object.hayLevel ?? 100)}%
                {(tile.object.hayLevel ?? 100) < 45 ? ' (Needs Refill)' : ''}
              </span>
            </>
          )}
          {tile.object?.type === 'flowers' && (() => {
            const nearWater = isTileAdjacentToWater(world, tile.x, tile.y);
            const rainy = world.weather === 'rainy';
            const tag =
              nearWater && rainy
                ? ' (Rain & Waterside)'
                : rainy
                  ? ' (Rain)'
                  : nearWater
                    ? ' (Waterside)'
                    : '';
            return (
              <>
                <span className="kv-label">Flower Hydration</span>
                <span className="kv-value">
                  {Math.round(tile.flowerWater ?? 100)}%{tag}
                </span>
              </>
            );
          })()}
          </div>
          {tile.object && isRotatableObject(tile.object.type) && (
            <button
              className="rct-btn"
              style={{ width: '100%', marginTop: 8 }}
              onClick={() => onRotateTileObject(tile.x, tile.y)}
              title="Rotate this object 90° clockwise (Shortcut: T)"
            >
              ↻ Rotate {getObjectDisplayName(tile.object.type)} 90° {!isCompact ? '(T)' : ''}
            </button>
          )}
          {isWaterfall && (
            <div className="vet-tip-box" style={{ marginTop: 8 }}>
              💦 Scenic waterfall! Routing Bridle Trails or Cross-Country courses nearby earns a scenic bonus.
            </div>
          )}
          {isStream && (
            <div className="vet-tip-box" style={{ marginTop: 8 }}>
              🌊 Flowing hillside stream — span it with a <strong>Trail Wood Bridge</strong> to cross!
            </div>
          )}
          {cliff && tile.surface !== 'water' && (
            <div className="vet-tip-box" style={{ marginTop: 8 }}>
              ⛰️ Too steep to walk or build on. Use <strong>Lower</strong> or <strong>Flatten Terrain</strong> to carve a passable ramp, or paint <strong>Water</strong> to make a waterfall!
            </div>
          )}
        </>
      );
    }
  }

  if (!content) {
    const biomeDef = BIOME_DEFS[world.biome ?? 'meadow'] ?? BIOME_DEFS.meadow;
    content = (
      <div>
        <div
          style={{
            fontSize: 11,
            padding: '4px 7px',
            marginBottom: 8,
            borderRadius: 3,
            background: '#efe7d2',
            border: '1px solid #b5a37e',
            color: '#3b2e18',
          }}
          title={biomeDef.perks.join(' · ')}
        >
          <strong>
            {biomeDef.icon} {biomeDef.label}
          </strong>{' '}
          <span style={{ color: '#5c4d35' }}>· {biomeDef.perks[0]}</span>
        </div>
        {((world.activeBuffs?.length ?? 0) > 0 || (world.permanentPerks?.length ?? 0) > 0) && (
          <div
            className="vet-tip-box"
            style={{
              marginBottom: 8,
              background: '#eef5ec',
              borderColor: '#5d8f62',
              color: '#1e4225',
              fontSize: 11,
            }}
          >
            {(world.permanentPerks ?? []).map((pid) => {
              const pDef = PERMANENT_PERK_DEFS[pid];
              return (
                <div key={pid} title={pDef.description}>
                  <strong>
                    {pDef.icon} {pDef.label}
                  </strong>{' '}
                  <span style={{ opacity: 0.85 }}>(Permanent)</span>
                </div>
              );
            })}
            {(world.activeBuffs ?? []).map((b) => (
              <div key={b.id} title={b.description}>
                <strong>✨ {b.label}</strong> ({b.daysRemaining}d left)
              </div>
            ))}
          </div>
        )}
        <div style={{ fontWeight: 700, marginBottom: 6 }}>
          🏠 Barns ({world.barns.length})
        </div>
        {world.barns.length === 0 ? (
          <div style={{ color: '#6b5e4d', fontSize: 11, marginBottom: 10 }}>
            No barns yet. Lay <strong>Barn Foundation</strong> tiles, enclose with{' '}
            <strong>Barn Walls &amp; a Sliding Door</strong>, and place{' '}
            <strong>Stalls</strong> inside.
          </div>
        ) : (
          world.barns.map((b) => (
            <button
              key={b.id}
              className="facility-list-item"
              onClick={() => onSelect({ kind: 'barn', id: b.id })}
            >
              <span>
                <strong>{b.name}</strong> ({b.stallCount} stalls)
              </span>
              <span style={{ fontSize: 11, color: b.enclosed ? '#246b34' : '#a6382d' }}>
                {b.enclosed ? 'Enclosed' : 'Open'}
              </span>
            </button>
          ))
        )}

        <div style={{ fontWeight: 700, margin: '10px 0 6px' }}>
          🌾 Pastures ({world.pastures.length})
        </div>
        {world.pastures.length === 0 ? (
          <div style={{ color: '#6b5e4d', fontSize: 11, marginBottom: 10 }}>
            No fenced pastures yet. Draw a closed loop (4+ tiles) with{' '}
            <strong>Fences</strong> and a <strong>Pasture Gate</strong>.
          </div>
        ) : (
          world.pastures.map((p) => (
            <button
              key={p.id}
              className="facility-list-item"
              onClick={() => onSelect({ kind: 'pasture', id: p.id })}
            >
              <span>
                <strong>{p.name}</strong> ({p.tileCount} tiles)
              </span>
              <span style={{ fontSize: 11, color: '#246b34' }}>
                {getPastureHorseCount(world, p.id)}/{p.capacity} horses
              </span>
            </button>
          ))
        )}

        <div style={{ fontWeight: 700, margin: '10px 0 6px' }}>
          🏇 Arenas, Trails &amp; Tracks (
          {(world.arenas?.length ?? 0) +
            (world.trails?.length ?? 0) +
            (world.xcCourses?.length ?? 0) +
            (world.raceTracks?.length ?? 0)}
          )
        </div>
        {(world.arenas?.length ?? 0) +
          (world.trails?.length ?? 0) +
          (world.xcCourses?.length ?? 0) +
          (world.raceTracks?.length ?? 0) ===
        0 ? (
          <div style={{ color: '#6b5e4d', fontSize: 11, marginBottom: 10 }}>
            Open the <strong>🏇 Arenas &amp; Tracks</strong> tab to build Dressage/Jumping
            Arenas, Bridle Trails, Cross-Country Courses, or a Custom Race Track!
          </div>
        ) : (
          <>
            {(world.arenas ?? []).map((a) => (
              <button
                key={a.id}
                className="facility-list-item"
                onClick={() => onSelect({ kind: 'arena', id: a.id })}
              >
                <span>
                  {a.kind === 'jumping' ? '🏅' : '🔤'} <strong>{a.name}</strong>
                </span>
                <span style={{ fontSize: 11, color: '#1f4f82' }}>
                  Exc {a.ratings.excitement.toFixed(1)}
                </span>
              </button>
            ))}
            {(world.trails ?? []).map((tr) => (
              <button
                key={tr.id}
                className="facility-list-item"
                onClick={() => onSelect({ kind: 'trail', id: tr.id })}
              >
                <span>
                  🌲 <strong>{tr.name}</strong>
                </span>
                <span style={{ fontSize: 11, color: '#246b34' }}>
                  Scenic {tr.ratings.scenic.toFixed(1)}
                </span>
              </button>
            ))}
            {(world.xcCourses ?? []).map((xc) => (
              <button
                key={xc.id}
                className="facility-list-item"
                onClick={() => onSelect({ kind: 'xc', id: xc.id })}
              >
                <span>
                  🚩 <strong>{xc.name}</strong>
                </span>
                <span style={{ fontSize: 11, color: '#8c3b16' }}>
                  Chal {xc.ratings.challenge.toFixed(1)}
                </span>
              </button>
            ))}
            {(world.raceTracks ?? []).map((rt) => (
              <button
                key={rt.id}
                className="facility-list-item"
                onClick={() => onSelect({ kind: 'track', id: rt.id })}
              >
                <span>
                  🏁 <strong>{rt.name}</strong>
                </span>
                <span style={{ fontSize: 11, color: rt.isClosedCircuit ? '#246b34' : '#a6382d' }}>
                  {rt.isClosedCircuit ? `Thrill ${rt.ratings.thrill.toFixed(1)}` : 'Building'}
                </span>
              </button>
            ))}
          </>
        )}

        <div style={{ fontWeight: 700, margin: '10px 0 6px' }}>
          🐴 Horses ({world.horses.length})
        </div>
        {world.horses.length === 0 ? (
          <div style={{ color: '#6b5e4d', fontSize: 11, marginBottom: 10 }}>
            Click <strong>🐴 Horses</strong> in the top bar to buy from the Horse Market!
          </div>
        ) : (
          world.horses.map((h) => (
            <button
              key={h.id}
              className="facility-list-item"
              onClick={() => onSelect({ kind: 'horse', id: h.id })}
            >
              <span>
                <strong>{h.name}</strong> ({h.appearance.label})
              </span>
              <span
                style={{
                  fontSize: 11,
                  color: h.condition === 'healthy' ? '#246b34' : '#a6382d',
                }}
              >
                {h.condition === 'healthy' ? `${Math.round(h.needs.happiness)}%` : '🩹'}
              </span>
            </button>
          ))
        )}

        <div style={{ fontWeight: 700, margin: '10px 0 6px' }}>
          👷 Staff ({world.staff.length})
        </div>
        {world.staff.length === 0 ? (
          <div style={{ color: '#6b5e4d', fontSize: 11 }}>
            Click <strong>👷 Staff</strong> in the top bar to hire Stablehands, Vets &amp; Farriers.
          </div>
        ) : (
          world.staff.map((s) => (
            <button
              key={s.id}
              className="facility-list-item"
              onClick={() => onSelect({ kind: 'staff', id: s.id })}
            >
              <span>
                {STAFF_ROLE_DEFS[s.role].icon} <strong>{s.name}</strong>
              </span>
              <span style={{ fontSize: 11, color: '#5a4e3f' }}>
                {s.tasksCompleted} done
              </span>
            </button>
          ))
        )}
      </div>
    );
  }

  const isShowingItem = title !== 'Estate Facilities Overview';
  const contextObjTile =
    selection && selection.kind !== 'tile' && inspectedObjectTile
      ? world.tiles[inspectedObjectTile.y]?.[inspectedObjectTile.x]
      : null;
  const contextRotatableObj =
    contextObjTile?.object && isRotatableObject(contextObjTile.object.type)
      ? contextObjTile.object
      : null;

  return (
    <aside className={`rct-window inspector-dock ${isCompact ? 'inspector-dock-mobile' : ''}`}>
      <div className={`rct-titlebar ${headerClass}`}>
        <span>{title}</span>
        <div className="rct-titlebar-actions">
          {isShowingItem && (
            <button
              className="rct-titlebar-back"
              onClick={onShowOverview}
              title="Back to Estate Facilities Overview"
              aria-label="Back to Estate Facilities Overview"
            >
              ← Overview
            </button>
          )}
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Inspector">
            ✕
          </button>
        </div>
      </div>
      <div className="inspector-body">
        {contextRotatableObj && contextObjTile && (
          <button
            className="rct-btn"
            style={{ width: '100%', marginBottom: 8 }}
            onClick={() => onRotateTileObject(contextObjTile.x, contextObjTile.y)}
            title="Rotate the clicked object 90° clockwise (Shortcut: T)"
          >
            ↻ Rotate {getObjectDisplayName(contextRotatableObj.type)} 90° {!isCompact ? '(T)' : ''}
          </button>
        )}
        {content}
      </div>
    </aside>
  );
}

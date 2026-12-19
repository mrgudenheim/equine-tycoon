export type Rotation = 0 | 1 | 2 | 3;

export type SurfaceType =
  | 'grass'
  | 'dirt'
  | 'sand'
  | 'fiber_sand'
  | 'bridle_trail'
  | 'wood_bridge'
  | 'track_dirt'
  | 'track_turf'
  | 'water'
  | 'path_gravel'
  | 'path_cobble'
  | 'barn_floor';

export type EdgeOrientation = 'h' | 'v';

export type EdgeType =
  | 'none'
  | 'fence_wood'
  | 'fence_white'
  | 'fence_stone'
  | 'pasture_gate'
  | 'arena_rail'
  | 'arena_gate'
  | 'barn_wall'
  | 'barn_window'
  | 'barn_door';

export type TileObjectType =
  | 'none'
  | 'stall'
  | 'hay_bin'
  | 'tack_rack'
  | 'wash_bay'
  | 'water_trough'
  | 'auto_waterer'
  | 'hay_feeder'
  | 'run_in_shed'
  | 'maintenance_shed'
  | 'dressage_letters'
  | 'jump_crossrail'
  | 'jump_vertical'
  | 'jump_oxer'
  | 'jump_water_tray'
  | 'trailhead'
  | 'xc_start'
  | 'xc_log'
  | 'xc_brush'
  | 'xc_water_splash'
  | 'xc_bank'
  | 'grandstand'
  | 'tree_oak'
  | 'tree_pine'
  | 'shrub_meadow'
  | 'shrub_flowering'
  | 'rock_boulder'
  | 'rock_outcrop'
  | 'flowers'
  | 'bench'
  | 'hitching_post'
  | 'treat_stand'
  | 'trash_bin';

export interface EdgeCoord {
  orientation: EdgeOrientation;
  x: number;
  y: number;
}

export interface TileCoord {
  x: number;
  y: number;
}

export interface TileObject {
  type: TileObjectType;
  facing: Rotation;
  cleanliness?: number; // 0-100 for stalls
  troughLevel?: number; // 0-100 for water troughs
  hayLevel?: number; // 0-100 for pasture hay feeders
  tackCondition?: number; // 0-100 for tack & saddle racks
  /** For multi-tile structures (e.g. 2x1 grandstand), links secondary footprint tiles back to the origin tile */
  partOf?: TileCoord;
}

export interface WorldTile {
  x: number;
  y: number;
  surface: SurfaceType;
  object: TileObject | null;
  /** 0-100: >55 becomes overgrown shaggy grass needing mowing */
  grassHeight?: number;
  /** 0-100: drops under heavy grazing, recovers when rested or harrowed */
  grazingHealth?: number;
  /** 0-100: manure accumulation in pastures needing harrowing/picking */
  manure?: number;
  /** 0-100: sand/dirt footing quality for arenas & tracks (Phase 3 ready!) */
  footingQuality?: number;
  /** 0-100: flower hydration (wilts below 35) */
  flowerWater?: number;
  /** 0-100: footpath cleanliness (100 = spotless) */
  pathCleanliness?: number;
}

export interface BarnFacility {
  id: string;
  name: string;
  tiles: TileCoord[];
  enclosed: boolean;
  stallCount: number;
  /** Number of stalls whose Dutch front door opens onto a clear aisleway reachable from a barn door. */
  accessibleStallCount?: number;
  /** Number of stalls blocked from the aisleway (facing a wall/object or cut off from barn doors). */
  blockedStallCount?: number;
  /** Number of barn fixtures (hay bin, tack rack, wash bay) with no adjacent reachable aisle tile. */
  blockedFixtureCount?: number;
  /** Coordinates of stalls/fixtures currently blocked from barn door aisleways. */
  blockedTiles?: TileCoord[];
  doorCount: number;
  windowCount: number;
  hasHayBin: boolean;
  hasTackRack: boolean;
  tackCondition?: number; // 0-100 average across barn tack racks
  hasWashBay: boolean;
  ratings: {
    comfort: number;
    cleanliness: number;
    prestige: number;
  };
  defaultFeedPlan: FeedPlan;
  warnings: string[];
}

export interface PastureFacility {
  id: string;
  name: string;
  tiles: TileCoord[];
  tileCount: number;
  capacity: number;
  gateCount: number;
  waterTroughCount: number;
  hayFeederCount: number;
  shelterCount: number;
  /** Number of run-in shelters whose open front entrance is blocked by a fence, wall, cliff, water, or object. */
  blockedShelterCount?: number;
  /** Number of pasture fixtures (hay feeders, water troughs, auto-waterers) with no adjacent reachable open tile. */
  blockedFixtureCount?: number;
  /** Coordinates of blocked run-in shelters and unreachable fixtures inside this pasture. */
  blockedTiles?: TileCoord[];
  grassRatio: number;
  brokenFenceCount: number;
  avgFenceIntegrity: number; // 0-100
  avgManure: number;         // 0-100
  allowGuestTreats: boolean;
  ratings: {
    grassQuality: number;
    space: number;
    safety: number;
  };
  warnings: string[];
}

/* ---------------- Phase 3: Arenas, Trails, XC & Race Tracks ---------------- */

export type ArenaKind = 'dressage' | 'jumping';

export interface ArenaFacility {
  id: string;
  name: string;
  kind: ArenaKind;
  tiles: TileCoord[];
  tileCount: number;
  width: number;
  height: number;
  gateCount: number;
  letterCount: number;
  jumpSequence: TileCoord[];
  /** Number of arena jumps lacking clear takeoff and landing tiles inside the arena. */
  blockedJumpCount?: number;
  /** Coordinates of arena jumps currently blocked on their takeoff or landing side. */
  blockedTiles?: TileCoord[];
  avgFootingQuality: number; // 0-100
  hasFiberSand: boolean;
  linkedGrandstands: number;
  /** RCT-style 0.0 - 10.0 ratings */
  ratings: {
    difficulty: number;
    flow: number;
    excitement: number;
    safety: number;
  };
  testRideActive: boolean;
  warnings: string[];
}

export interface TrailCourse {
  id: string;
  name: string;
  trailhead: TileCoord;
  tiles: TileCoord[];
  route: TileCoord[];
  length: number;
  isLoop: boolean;
  bridgeCount: number;
  elevationGain: number;
  ratings: {
    scenic: number;
    relaxation: number;
    length: number;
    safety: number;
  };
  testRideActive: boolean;
  warnings: string[];
}

export interface CrossCountryCourse {
  id: string;
  name: string;
  startBox: TileCoord;
  obstacles: TileCoord[];
  /** Number of XC obstacles lacking clear takeoff and landing tiles. */
  blockedJumpCount?: number;
  /** Coordinates of XC obstacles currently blocked on their takeoff or landing side. */
  blockedTiles?: TileCoord[];
  route: TileCoord[];
  elevationGain: number;
  hasWaterSplash: boolean;
  ratings: {
    challenge: number;
    scenic: number;
    stamina: number;
    safety: number;
  };
  testRideActive: boolean;
  warnings: string[];
}

export type TrackPieceType =
  | 'start_gate'
  | 'straight'
  | 'curve_gentle_left'
  | 'curve_gentle_right'
  | 'curve_sharp_left'
  | 'curve_sharp_right'
  | 'finish_line';

export interface PlacedTrackPiece {
  type: TrackPieceType;
  /** Entry tile & heading (0=N, 1=E, 2=S, 3=W) */
  x: number;
  y: number;
  heading: Rotation;
  exitX: number;
  exitY: number;
  exitHeading: Rotation;
  tiles: TileCoord[];
}

export interface RaceTrackCourse {
  id: string;
  name: string;
  footing: 'dirt' | 'turf';
  pieces: PlacedTrackPiece[];
  isClosedCircuit: boolean;
  hasFinishLine: boolean;
  linkedGrandstands: number;
  avgFootingQuality: number;
  ratings: {
    thrill: number;
    prestige: number;
    spectatorAppeal: number;
    safety: number;
  };
  testRideActive: boolean;
  warnings: string[];
}

export interface TestRider {
  id: string;
  courseKind: 'arena' | 'trail' | 'xc' | 'track';
  courseId: string;
  waypoints: { x: number; y: number; isJump?: boolean }[];
  waypointIndex: number;
  x: number;
  y: number;
  facing: Rotation;
  animPhase: number;
  jumpArc: number; // 0..1 when leaping over jump/XC obstacle
  coatHex: string;
  maneHex: string;
  jerseyHex: string;
}

/* ---------------- Nutrition & Treats ---------------- */

export type ForageType = 'grass_hay' | 'alfalfa';
export type GrainLevel = 'none' | 'light' | 'performance';
export type SupplementType =
  | 'biotin'
  | 'joint'
  | 'calming'
  | 'probiotic'
  | 'omega_shine';
export type TreatType = 'carrot' | 'apple' | 'peppermint';

export interface FeedPlan {
  forage: ForageType;
  grain: GrainLevel;
  supplements: SupplementType[]; // up to 2
}

export interface FeedInventory {
  grass_hay: number;
  alfalfa: number;
  grain: number;
  treats: number;
  autoRestock: boolean;
}

export interface FloatingEffect {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  createdAtMs: number;
}

/* ---------------- Phase 2: Horses, Genetics & Staff ---------------- */

export type HorseBreed =
  | 'thoroughbred'
  | 'warmblood'
  | 'quarter_horse'
  | 'arabian'
  | 'friesian'
  | 'connemara'
  | 'clydesdale'
  | 'appaloosa'
  | 'andalusian'
  | 'icelandic'
  | 'irish_sport'
  | 'fjord'
  | 'mustang';

export type HorseSex = 'mare' | 'stallion' | 'gelding';
export type HorseLifeStage = 'foal' | 'yearling' | 'adult' | 'senior';
export type HorseCondition = 'healthy' | 'sore_hooves' | 'mild_colic' | 'minor_strain';
export type ShoeType =
  | 'barefoot'
  | 'steel'
  | 'aluminum_racing'
  | 'studded_jump'
  | 'glue_on'
  | 'therapeutic_bar';
export type HealthTrait = 'robust' | 'average' | 'sensitive_hooves' | 'colic_prone';
export type HorseGait = 'idle' | 'walk' | 'trot' | 'canter' | 'graze' | 'eat_hay' | 'sleep' | 'rest';

export interface HorseStatBlock {
  speed: number;
  stamina: number;
  agility: number;
  grace: number;
  temperament: number;
  conformation: number;
}

export interface HorseGenetics {
  /** Extension locus: E = black pigment possible, e = chestnut/red */
  extension: ['E' | 'e', 'E' | 'e'];
  /** Agouti locus: A = restricts black to points (bay), a = uniform black */
  agouti: ['A' | 'a', 'A' | 'a'];
  /** Cream dilution: Cr dilutes red/bay to palomino/buckskin/cremello */
  cream: ['Cr' | 'cr', 'Cr' | 'cr'];
  /** Gray modifier: G turns coat gray/dapple gray */
  gray: ['G' | 'g', 'G' | 'g'];
  /** Tobiano pinto patches */
  tobiano: ['To' | 'to', 'To' | 'to'];
  /** Appaloosa Leopard Complex: Lp/lp = spotted blanket, Lp/Lp = full leopard spots */
  leopard?: ['Lp' | 'lp', 'Lp' | 'lp'];
  /** Dun dilution: D = primitive golden-buff/grullo dun coat + dorsal stripe */
  dun?: ['D' | 'd', 'D' | 'd'];
  blaze: boolean;
  socks: number; // 0-4
}

export interface CoatAppearance {
  label: string;
  bodyHex: string;
  maneHex: string;
  muzzleHex: string;
  hasPinto: boolean;
  hasDapples: boolean;
  hasAppaloosa?: 'blanket' | 'leopard' | false;
  hasDun?: boolean;
  hasBlaze: boolean;
  socks: number;
}

export interface HorseNeeds {
  hunger: number;    // 0-100 (100 = well fed)
  thirst: number;    // 0-100 (100 = hydrated)
  energy: number;    // 0-100 (100 = rested)
  hooves: number;    // 0-100 (100 = freshly trimmed/shod)
  grooming: number;  // 0-100 (100 = spotless)
  happiness: number; // 0-100
  health: number;    // 0-100
}

export interface HorseRibbon {
  id: string;
  eventName: string;
  discipline: CompetitionDiscipline;
  place: 1 | 2 | 3;
  dayStamp: string;
}

export interface HorsePregnancy {
  sireName: string;
  sireBreed: HorseBreed;
  sireGenetics: HorseGenetics;
  sirePotentials: HorseStatBlock;
  daysRemaining: number;
  alfalfaBonusDays: number;
}

export interface Horse {
  id: string;
  name: string;
  breed: HorseBreed;
  sex: HorseSex;
  ageYears: number;
  lifeStage: HorseLifeStage;
  /** Days elapsed as foal/yearling for smooth maturation */
  ageDaysProgress?: number;
  genetics: HorseGenetics;
  appearance: CoatAppearance;
  stats: HorseStatBlock;
  potentials: HorseStatBlock;
  needs: HorseNeeds;
  healthTrait: HealthTrait;
  healthTraitRevealed: boolean;
  condition: HorseCondition;
  shoeType: ShoeType;
  desiredShoeType: ShoeType;
  feedPlanOverride: FeedPlan | null;
  bond: number; // 0-100 from treats & gentle care
  effectiveTemperament: number; // live temperament adjusted by grain/alfalfa/calming
  treatsToday: number;
  lastTreatDayTick: number;
  assignedStall: TileCoord | null;
  assignedPastureId: string | null;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facing: Rotation;
  gait: HorseGait;
  animPhase: number;
  idleTicks: number;
  purchasePrice: number;
  marketValue: number;
  /** True when owned by a paying Boarder rather than the estate */
  isBoarded?: boolean;
  ownerName?: string;
  boardingContractId?: string;
  sireName?: string;
  damName?: string;
  sireBreed?: HorseBreed;
  damBreed?: HorseBreed;
  pregnancy?: HorsePregnancy | null;
  ribbons?: HorseRibbon[];
  /** Active destination when walking/being led between stall, pasture, or competition */
  transitDest?: 'stall' | 'pasture' | 'competition' | null;
  transitDestTile?: TileCoord | null;
  transitVenueName?: string | null;
  transitPath?: TileCoord[];
  transitWaitTicks?: number;
  /** Brief showcase pause at a competition venue before returning to stall/pasture */
  competitionHoldTicks?: number;
  /** Mandatory stall-rest recovery days after injury/illness treatment */
  restDaysRemaining?: number;
  /** Temporary vacant stall borrowed while a field-boarded horse recovers */
  tempRecoveryStall?: TileCoord | null;
  /** Fractional daily recovery progress (0..1) when recovering in pasture at 25% speed */
  stallRestProgress?: number;
  /** Last simulation day this horse received trainer schooling or a lesson */
  lastSchooledDay?: number;
  /** Staff ID currently leading this horse on a lead rope */
  leadByStaffId?: string | null;
  /** Active mounted rider (Trainer schooling, Lesson student, or Trail rider) */
  mountedRider?: {
    discipline: 'dressage' | 'jumping' | 'trail';
    jerseyHex: string;
    riderName?: string;
    guestId?: string;
    staffId?: string;
    courseId?: string;
  } | null;
  /** Waypoints followed while actively ridden in an arena or on a bridle trail */
  rideRoute?: { x: number; y: number; isJump?: boolean }[];
  rideRouteIndex?: number;
  rideTicksRemaining?: number;
  /** Jump elevation progress (0..1) while clearing an arena jump */
  jumpArc?: number;
}

export interface StudListing {
  id: string;
  name: string;
  breed: HorseBreed;
  studFee: number;
  genetics: HorseGenetics;
  appearance: CoatAppearance;
  potentials: HorseStatBlock;
  accolade: string;
}

/* ---------------- Phase 5: Competitions & Scenarios ---------------- */

export type CompetitionDiscipline = 'dressage' | 'jumping' | 'xc' | 'racing';
export type CompetitionTier = 'local' | 'regional' | 'championship';

export interface CompetitionResultEntry {
  horseName: string;
  horseId?: string;
  owner: string;
  score: number;
  place: number;
  prize: number;
  injured?: boolean;
}

export interface CompetitionRecord {
  id: string;
  name: string;
  discipline: CompetitionDiscipline;
  tier: CompetitionTier;
  courseName: string;
  dayStamp: string;
  entries: CompetitionResultEntry[];
  eventRevenue: number;
  prizePayout: number;
}

export type ScenarioId = 'sandbox' | 'riding_school' | 'eventing_estate' | 'derby_downs';
export type BiomeId =
  | 'meadow'
  | 'bluegrass'
  | 'desert'
  | 'alpine'
  | 'coastal'
  | 'autumn'
  | 'tuscany'
  | 'highlands'
  | 'sakura'
  | 'iceland';

export interface ScenarioGoalStatus {
  label: string;
  currentText: string;
  completed: boolean;
}

export interface ScenarioProgress {
  scenarioId: ScenarioId;
  title: string;
  description: string;
  goals: ScenarioGoalStatus[];
  allCompleted: boolean;
}

export interface MarketListing {
  id: string;
  horse: Horse;
  askingPrice: number;
  vetExamined: boolean;
  listedDay: number;
}

export type StaffRole = 'stablehand' | 'vet' | 'farrier' | 'groundskeeper' | 'trainer';

export interface GroundskeeperDuties {
  mowGrass: boolean;
  repairFences: boolean;
  harrowAndFooting: boolean;
  pathsAndFlowers: boolean;
}

export interface StablehandDuties {
  muckStalls: boolean;
  feedAndWater: boolean;
  groomHorses: boolean;
  leadTurnout: boolean;
  cleanTack: boolean;
  refillFeeders: boolean;
}

export interface TrainerDuties {
  singleLessons: boolean;
  groupLessons: boolean;
  schoolHorses: boolean;
  competitionEscort: boolean;
}

export type StaffTaskKind =
  | 'muck_stall'
  | 'clean_tack'
  | 'feed_horse'
  | 'water_horse'
  | 'groom_horse'
  | 'refill_feeder'
  | 'treat_horse'
  | 'wellness_check'
  | 'shoe_horse'
  | 'mow_grass'
  | 'repair_edge'
  | 'harrow_pasture'
  | 'scrub_trough'
  | 'drag_footing'
  | 'water_flowers'
  | 'sweep_path'
  | 'teach_lesson'
  | 'school_horse'
  | 'lead_horse'
  | 'patrol';

export interface StaffTask {
  kind: StaffTaskKind;
  targetTile: TileCoord;
  targetEdge?: EdgeCoord;
  targetHorseId?: string;
  targetGuestId?: string;
  /** Group lesson metadata (2-4 students & horses sharing one Trainer lesson slot) */
  isGroupLesson?: boolean;
  participantGuestIds?: string[];
  participantHorseIds?: string[];
  label: string;
  workRemaining: number; // ticks remaining once arrived
  workTotal: number;
  /** Multi-phase horse escort state (pickup horse -> lead to destination -> optional work) */
  escortPhase?: 'pickup' | 'escort' | 'work';
  escortDestTile?: TileCoord;
  escortDestKind?: 'stall' | 'pasture' | 'arena' | 'competition';
  escortVenueName?: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  skill: number; // 1-5
  monthlyWage: number;
  energy: number; // 0-100
  x: number;
  y: number;
  facing: Rotation;
  path: TileCoord[];
  currentTask: StaffTask | null;
  tasksCompleted: number;
  /** Completed tasks accumulated toward the next skill star */
  skillXp?: number;
  /** Tile keys "x,y" restricting this staff member's zone; empty = whole estate */
  workZone: string[];
  zoneColor: string;
  animPhase: number;
  activityLog: string[];
  /** Recovery rest days after a minor riding tumble/bump */
  restDaysRemaining?: number;
  duties?: GroundskeeperDuties;
  stablehandDuties?: StablehandDuties;
  trainerDuties?: TrainerDuties;
  /** Lessons taught today (Trainers only; resets daily) */
  lessonsToday?: number;
  /** Max lessons per day based on Trainer skill */
  maxLessonsPerDay?: number;
}

export type ToolCategory =
  | 'inspect'
  | 'terrain'
  | 'paths'
  | 'barn'
  | 'pasture'
  | 'courses'
  | 'scenery';

export type BuildTool =
  | 'inspect'
  | 'bulldoze'
  | 'zone_paint'
  | 'track_start_place'
  // Terrain
  | 'terrain_raise'
  | 'terrain_lower'
  | 'terrain_flatten'
  | 'surface_grass'
  | 'surface_dirt'
  | 'surface_sand'
  | 'surface_fiber_sand'
  | 'surface_water'
  // Paths
  | 'path_gravel'
  | 'path_cobble'
  | 'surface_bridle_trail'
  | 'surface_wood_bridge'
  // Barn
  | 'barn_rect'
  | 'barn_floor'
  | 'barn_wall'
  | 'barn_window'
  | 'barn_door'
  | 'obj_stall'
  | 'obj_hay_bin'
  | 'obj_tack_rack'
  | 'obj_wash_bay'
  // Pasture
  | 'pasture_rect'
  | 'fence_wood'
  | 'fence_white'
  | 'fence_stone'
  | 'pasture_gate'
  | 'obj_water_trough'
  | 'obj_auto_waterer'
  | 'obj_hay_feeder'
  | 'obj_run_in_shed'
  | 'obj_maintenance_shed'
  // Courses & Arenas
  | 'arena_rect'
  | 'arena_rail'
  | 'arena_gate'
  | 'obj_dressage_letters'
  | 'obj_jump_crossrail'
  | 'obj_jump_vertical'
  | 'obj_jump_oxer'
  | 'obj_jump_water_tray'
  | 'obj_trailhead'
  | 'obj_xc_start'
  | 'obj_xc_log'
  | 'obj_xc_brush'
  | 'obj_xc_water_splash'
  | 'obj_xc_bank'
  | 'obj_grandstand'
  // Scenery
  | 'obj_tree_oak'
  | 'obj_tree_pine'
  | 'obj_shrub_meadow'
  | 'obj_shrub_flowering'
  | 'obj_rock_boulder'
  | 'obj_rock_outcrop'
  | 'obj_flowers'
  | 'obj_bench'
  | 'obj_hitching_post'
  | 'obj_treat_stand'
  | 'obj_trash_bin';

/* ---------------- Phase 4: Guests, Boarding, Weather & Economy ---------------- */

export type GuestArchetype =
  | 'trail_rider'
  | 'lesson_student'
  | 'boarder_visitor'
  | 'spectator';

export type GuestActivityState = 'arriving' | 'walking' | 'activity' | 'resting' | 'leaving';

export interface GuestThought {
  text: string;
  tone: 'good' | 'neutral' | 'warn';
  dayStamp: string;
}

export interface Guest {
  id: string;
  name: string;
  archetype: GuestArchetype;
  shirtHex: string;
  happiness: number; // 0-100
  energy: number;    // 0-100
  cash: number;
  spent: number;
  state: GuestActivityState;
  activityLabel: string;
  targetTile: TileCoord | null;
  targetCourseId?: string;
  targetHorseId?: string;
  /** Set while this guest is actively riding an estate horse on a trail or in an arena */
  mountedHorseId?: string | null;
  x: number;
  y: number;
  facing: Rotation;
  path: TileCoord[];
  animPhase: number;
  activityTicksRemaining: number;
  visitTicks: number;
  boughtTreat: boolean;
  paidMainActivity: boolean;
  thoughts: GuestThought[];
}

export type PrestigeTierId = 'local' | 'established' | 'renowned' | 'premier' | 'legendary';

export interface PrestigeTierDef {
  id: PrestigeTierId;
  label: string;
  minReputation: number;
  boardingFeeMult: number;
  badgeColor: string;
}

export interface BoarderDepartureEvent {
  id: number;
  ownerName: string;
  horseName: string;
  tier: BoardingTier;
  thought: string;
  reputationDelta: number;
  dayStamp: string;
}

export type BoardingTier = 'basic' | 'full_turnout' | 'premium_sport';

export interface BoardingContract {
  id: string;
  ownerName: string;
  horseId: string;
  horseName: string;
  tier: BoardingTier;
  monthlyFee: number;
  signedPrestigeTier?: PrestigeTierId;
  minHappiness: number;
  monthsActive: number;
  unhappyDays: number;
  lastDissatisfactionReason?: string;
  wantsAlfalfa: boolean;
  wantsTraining: boolean;
}

export interface BoardingInquiry {
  id: string;
  ownerName: string;
  horse: Horse;
  tier: BoardingTier;
  monthlyFee: number;
  signedPrestigeTier?: PrestigeTierId;
  minHappiness: number;
  wantsAlfalfa: boolean;
  wantsTraining: boolean;
  notes: string;
}

export type WeatherType = 'sunny' | 'partly_cloudy' | 'rainy' | 'snowy';

export interface EstatePricing {
  gateEntry: number;
  trailTicket: number;
  lessonFee: number;
  treatCupPrice: number;
}

export interface FinancialLedger {
  monthLabel: string;
  income: {
    gateTickets: number;
    trailTickets: number;
    lessonFees: number;
    boardingIncome: number;
    treatStandSales: number;
    horseSales: number;
    eventRevenue?: number;
  };
  expenses: {
    staffWages: number;
    feedAndTreats: number;
    vetAndFarrier: number;
    constructionAndRepairs: number;
    horsePurchases: number;
    loanInterest: number;
    breedingAndEvents?: number;
  };
}

export type SelectionTarget =
  | { kind: 'tile'; x: number; y: number }
  | { kind: 'barn'; id: string }
  | { kind: 'pasture'; id: string }
  | { kind: 'arena'; id: string }
  | { kind: 'trail'; id: string }
  | { kind: 'xc'; id: string }
  | { kind: 'track'; id: string }
  | { kind: 'horse'; id: string }
  | { kind: 'staff'; id: string }
  | { kind: 'guest'; id: string }
  | null;

export type SimSpeed = 0 | 1 | 2 | 4 | 8;

export interface GameClock {
  day: number;
  month: number; // 1-12
  year: number;
  tickInDay: number;
  speed: SimSpeed;
}

export interface NewsEntry {
  id: number;
  dayStamp: string;
  text: string;
  tone: 'info' | 'good' | 'warn';
}

export type EstateBuffKind = 'vet_clinic' | 'training_clinic' | 'guest_buzz' | 'hay_discount';

export interface EstateBuff {
  id: string;
  kind: EstateBuffKind;
  label: string;
  description: string;
  daysRemaining: number;
}

export type EstatePerkId =
  | 'master_horsemanship'
  | 'veterinary_charter'
  | 'heritage_pastures'
  | 'royal_patronage';

export interface WorldEventChoice {
  id: string;
  label: string;
  cost?: number;
  summary: string;
}

export interface PendingWorldEvent {
  id: string;
  kind:
    | 'away_invitational'
    | 'charity_exhibition'
    | 'rare_horse_offer'
    | 'elite_staff_offer'
    | 'vet_clinic'
    | 'training_clinic'
    | 'milestone_perk';
  title: string;
  icon: string;
  description: string;
  choices: WorldEventChoice[];
  offeredDay: number;
  perkId?: EstatePerkId;
  staffRole?: StaffRole;
}

export interface WorldState {
  version: number;
  estateName: string;
  size: number;
  heights: number[][];
  tiles: WorldTile[][];
  hEdges: EdgeType[][];
  vEdges: EdgeType[][];
  /** Durability (0-100) parallel to hEdges and vEdges; 0 = broken fence/wall */
  hEdgeDurability: number[][];
  vEdgeDurability: number[][];
  barns: BarnFacility[];
  pastures: PastureFacility[];
  arenas: ArenaFacility[];
  trails: TrailCourse[];
  xcCourses: CrossCountryCourse[];
  raceTracks: RaceTrackCourse[];
  testRiders: TestRider[];
  horses: Horse[];
  market: MarketListing[];
  staff: StaffMember[];
  guests: Guest[];
  boardingContracts: BoardingContract[];
  boardingInquiries: BoardingInquiry[];
  weather: WeatherType;
  estateOpen: boolean;
  pricing: EstatePricing;
  loanBalance: number;
  currentLedger: FinancialLedger;
  ledgerHistory: FinancialLedger[];
  studDirectory: StudListing[];
  competitionHistory: CompetitionRecord[];
  foalsBredCount: number;
  scenarioId: ScenarioId;
  scenarioCompleted: boolean;
  biome?: BiomeId;
  terrainSeed?: number;
  feedInventory: FeedInventory;
  estateDefaultFeedPlan: FeedPlan;
  totalDaysElapsed: number;
  lastMarketRefreshDay: number;
  lastBoardingRefreshDay?: number;
  cash: number;
  /** Estate Reputation (0–999,999; internal field name preserved for save compatibility) */
  estateRating: number;
  /** Persisted event/boarding/show Reputation modifier */
  reputationModifier?: number;
  /** Recent boarder departures with owner parting thoughts */
  recentBoarderDepartures?: BoarderDepartureEvent[];
  /** Active timed clinic/event buffs */
  activeBuffs?: EstateBuff[];
  /** Rare permanent estate perks unlocked via milestone events */
  permanentPerks?: EstatePerkId[];
  /** Active global choice event awaiting player decision */
  pendingWorldEvent?: PendingWorldEvent | null;
  lastWorldEventDay?: number;
  clock: GameClock;
  news: NewsEntry[];
  nextId: number;
}

export type QuickPastureFence = 'fence_wood' | 'fence_white' | 'fence_stone';

export type QuickArenaFooting = 'sand' | 'fiber_sand';
export type QuickArenaPreset = 'empty' | 'dressage' | 'jumping';

export interface RectBuildPlan {
  tool: 'barn_rect' | 'pasture_rect' | 'arena_rect';
  ok: boolean;
  cost: number;
  reason?: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  tiles: TileCoord[];
  edges: { edge: EdgeCoord; type: EdgeType }[];
  objects?: { coord: TileCoord; type: TileObjectType; facing: Rotation }[];
  arenaFooting?: QuickArenaFooting;
}

export interface ActionResult {
  ok: boolean;
  cost: number;
  reason?: string;
}

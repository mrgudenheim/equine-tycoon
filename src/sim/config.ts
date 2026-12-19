import type {
  BiomeId,
  BoardingTier,
  BuildTool,
  CompetitionDiscipline,
  CompetitionTier,
  EdgeType,
  EstatePricing,
  FeedPlan,
  ForageType,
  GrainLevel,
  GuestArchetype,
  HorseBreed,
  HorseStatBlock,
  PrestigeTierDef,
  ScenarioId,
  ShoeType,
  StablehandDuties,
  StaffRole,
  SupplementType,
  SurfaceType,
  TileObjectType,
  ToolCategory,
  TrainerDuties,
  TreatType,
} from './types';

export const MAP_SIZE = 36;
export const MAX_ELEVATION = 12;
export const STARTING_CASH = 25000;
export const TICKS_PER_DAY = 120; // 12 seconds per day at 10 Hz (1x)
export const MAINTENANCE_SHED_CAPACITY = 2; // Groundskeepers equipped with tractors per shed
export const MAINTENANCE_SHED_MONTHLY_UPKEEP = 80; // Monthly fuel & servicing cost per shed

export interface ToolDefinition {
  id: BuildTool;
  label: string;
  shortLabel: string;
  category: ToolCategory;
  cost: number;
  target: 'tile' | 'edge' | 'either' | 'rect';
  description: string;
  icon: string;
  surface?: SurfaceType;
  edge?: EdgeType;
  object?: TileObjectType;
}

export const TOOL_DEFS: Record<BuildTool, ToolDefinition> = {
  inspect: {
    id: 'inspect',
    label: 'Inspect / Select',
    shortLabel: 'Inspect',
    category: 'inspect',
    cost: 0,
    target: 'tile',
    description: 'Click any horse, staff member, barn, pasture, or tile to inspect.',
    icon: '🔍',
  },
  bulldoze: {
    id: 'bulldoze',
    label: 'Bulldoze / Demolish',
    shortLabel: 'Bulldoze',
    category: 'inspect',
    cost: 5,
    target: 'either',
    description: 'Remove fences, walls, objects, or clear barn floors & paths.',
    icon: '🪓',
  },
  zone_paint: {
    id: 'zone_paint',
    label: 'Paint Staff Work Zone',
    shortLabel: 'Work Zone',
    category: 'inspect',
    cost: 0,
    target: 'tile',
    description: 'Click or drag tiles to assign patrol & care zones for the selected staff member.',
    icon: '🗺️',
  },
  track_start_place: {
    id: 'track_start_place',
    label: 'Place Race Track Start Gate',
    shortLabel: 'Start Gate',
    category: 'courses',
    cost: 220,
    target: 'tile',
    description: 'Click flat ground to anchor a new directional Race Track!',
    icon: '🏁',
  },
  // Terrain
  terrain_raise: {
    id: 'terrain_raise',
    label: 'Raise Terrain',
    shortLabel: 'Raise',
    category: 'terrain',
    cost: 20,
    target: 'tile',
    description: 'Raise tile elevation with automatic smooth terraced slopes.',
    icon: '⛰️',
  },
  terrain_lower: {
    id: 'terrain_lower',
    label: 'Lower Terrain',
    shortLabel: 'Lower',
    category: 'terrain',
    cost: 20,
    target: 'tile',
    description: 'Lower tile elevation to carve valleys or ponds.',
    icon: '🕳️',
  },
  terrain_flatten: {
    id: 'terrain_flatten',
    label: 'Flatten Tile',
    shortLabel: 'Flatten',
    category: 'terrain',
    cost: 15,
    target: 'tile',
    description: 'Level a sloped tile flat for barn or stall construction.',
    icon: '📐',
  },
  surface_grass: {
    id: 'surface_grass',
    label: 'Meadow Grass',
    shortLabel: 'Grass',
    category: 'terrain',
    cost: 10,
    target: 'tile',
    description: 'Lush pasture grass for grazing horses.',
    icon: '🌿',
    surface: 'grass',
  },
  surface_dirt: {
    id: 'surface_dirt',
    label: 'Packed Dirt',
    shortLabel: 'Dirt',
    category: 'terrain',
    cost: 8,
    target: 'tile',
    description: 'Natural dirt paddock or turnout ground.',
    icon: '🟫',
    surface: 'dirt',
  },
  surface_sand: {
    id: 'surface_sand',
    label: 'Arena Sand',
    shortLabel: 'Sand',
    category: 'terrain',
    cost: 18,
    target: 'tile',
    description: 'Cushioned sand footing suitable for schooling & jumping arenas.',
    icon: '🟨',
    surface: 'sand',
  },
  surface_fiber_sand: {
    id: 'surface_fiber_sand',
    label: 'Fiber-Sand Footing',
    shortLabel: 'Fiber Sand',
    category: 'courses',
    cost: 28,
    target: 'tile',
    description: 'Pro-grade dust-free Dressage & Show Jumping footing (boosts safety & ratings!).',
    icon: '✨',
    surface: 'fiber_sand',
  },
  surface_water: {
    id: 'surface_water',
    label: 'Pond / Water',
    shortLabel: 'Water',
    category: 'terrain',
    cost: 35,
    target: 'tile',
    description: 'Natural pond or creek tile. Flattens terrain automatically.',
    icon: '💧',
    surface: 'water',
  },
  // Paths & Trails
  path_gravel: {
    id: 'path_gravel',
    label: 'Gravel Footpath',
    shortLabel: 'Gravel',
    category: 'paths',
    cost: 15,
    target: 'tile',
    description: 'Clean rustic walkway connecting your barns and pastures.',
    icon: '🪨',
    surface: 'path_gravel',
  },
  path_cobble: {
    id: 'path_cobble',
    label: 'Cobblestone Path',
    shortLabel: 'Cobble',
    category: 'paths',
    cost: 30,
    target: 'tile',
    description: 'Upscale estate cobblestone path that boosts prestige.',
    icon: '🧱',
    surface: 'path_cobble',
  },
  surface_bridle_trail: {
    id: 'surface_bridle_trail',
    label: 'Bridle Trail Path',
    shortLabel: 'Bridle Trail',
    category: 'paths',
    cost: 14,
    target: 'tile',
    description: 'Woodchip & dirt riding trail for Casual Trail Rides and Cross-Country routes (works on slopes!).',
    icon: '🌲',
    surface: 'bridle_trail',
  },
  surface_wood_bridge: {
    id: 'surface_wood_bridge',
    label: 'Trail Wood Bridge',
    shortLabel: 'Bridge',
    category: 'paths',
    cost: 45,
    target: 'tile',
    description: 'Place over Water tiles so riding trails can cross ponds and streams!',
    icon: '🌉',
    surface: 'wood_bridge',
  },
  obj_trailhead: {
    id: 'obj_trailhead',
    label: 'Trailhead Mount Block',
    shortLabel: 'Trailhead',
    category: 'paths',
    cost: 150,
    target: 'tile',
    description: 'Place on a Bridle Trail to anchor a rated Casual Trail Ride route!',
    icon: '🪧',
    object: 'trailhead',
  },
  // Barn
  barn_rect: {
    id: 'barn_rect',
    label: 'Quick Barn (Drag Region)',
    shortLabel: 'Quick Barn',
    category: 'barn',
    cost: 0,
    target: 'rect',
    description:
      'Drag a flat region (min 2×2) to build Barn Foundation, perimeter Barn Walls & 1 centered Sliding Door in one step.',
    icon: '🏗️',
  },
  barn_floor: {
    id: 'barn_floor',
    label: 'Barn Foundation',
    shortLabel: 'Floor',
    category: 'barn',
    cost: 35,
    target: 'tile',
    description: 'Rubber-matted concrete barn floor (requires flat tile).',
    icon: '⬜',
    surface: 'barn_floor',
  },
  barn_wall: {
    id: 'barn_wall',
    label: 'Barn Wall',
    shortLabel: 'Wall',
    category: 'barn',
    cost: 40,
    target: 'edge',
    description: 'Timber barn exterior/interior wall placed along tile edges.',
    icon: '🟥',
    edge: 'barn_wall',
  },
  barn_window: {
    id: 'barn_window',
    label: 'Window Wall',
    shortLabel: 'Window',
    category: 'barn',
    cost: 55,
    target: 'edge',
    description: 'Ventilated barn wall with window — boosts horse comfort.',
    icon: '🪟',
    edge: 'barn_window',
  },
  barn_door: {
    id: 'barn_door',
    label: 'Sliding Barn Door',
    shortLabel: 'Door',
    category: 'barn',
    cost: 75,
    target: 'edge',
    description: 'Double sliding barn entrance. Required to complete a barn.',
    icon: '🚪',
    edge: 'barn_door',
  },
  obj_stall: {
    id: 'obj_stall',
    label: 'Horse Stall Box',
    shortLabel: 'Stall',
    category: 'barn',
    cost: 220,
    target: 'tile',
    description: 'Individual bedded horse stall (place on Barn Foundation).',
    icon: '🐴',
    object: 'stall',
  },
  obj_hay_bin: {
    id: 'obj_hay_bin',
    label: 'Hay Storage',
    shortLabel: 'Hay Storage',
    category: 'barn',
    cost: 90,
    target: 'tile',
    description:
      'Stores fresh hay inside a barn (+120 estate feed storage capacity per unit, plus +12 Barn Comfort & 30% faster feeding).',
    icon: '🌾',
    object: 'hay_bin',
  },
  obj_tack_rack: {
    id: 'obj_tack_rack',
    label: 'Tack & Saddle Rack',
    shortLabel: 'Tack',
    category: 'barn',
    cost: 120,
    target: 'tile',
    description:
      'Saddles & bridles (+14 Barn Prestige, +20% Trainer schooling/lesson speed, +$8 lesson value & +2% competition score while clean — Stablehands oil & clean tack).',
    icon: '🪑',
    object: 'tack_rack',
  },
  obj_wash_bay: {
    id: 'obj_wash_bay',
    label: 'Horse Wash Bay',
    shortLabel: 'Wash Bay',
    category: 'barn',
    cost: 160,
    target: 'tile',
    description: 'Indoor grooming and wash bay — boosts barn comfort & prestige.',
    icon: '🚿',
    object: 'wash_bay',
  },
  // Pasture
  pasture_rect: {
    id: 'pasture_rect',
    label: 'Quick Pasture (Drag Region)',
    shortLabel: 'Quick Pasture',
    category: 'pasture',
    cost: 0,
    target: 'rect',
    description:
      'Drag a grass/dirt region (min 4 tiles) to build perimeter Fencing & 1 centered Pasture Gate in one step.',
    icon: '📐',
  },
  fence_wood: {
    id: 'fence_wood',
    label: 'Wood Post & Rail',
    shortLabel: 'Wood Fence',
    category: 'pasture',
    cost: 18,
    target: 'edge',
    description: 'Classic three-rail timber pasture fence.',
    icon: '🪵',
    edge: 'fence_wood',
  },
  fence_white: {
    id: 'fence_white',
    label: 'White Estate Fence',
    shortLabel: 'White Fence',
    category: 'pasture',
    cost: 28,
    target: 'edge',
    description: 'Crisp white vinyl four-rail fence for high-safety pastures.',
    icon: '⬜',
    edge: 'fence_white',
  },
  fence_stone: {
    id: 'fence_stone',
    label: 'Stone Pasture Wall',
    shortLabel: 'Stone Wall',
    category: 'pasture',
    cost: 36,
    target: 'edge',
    description: 'Durable scenic dry-stone wall for rustic countryside pastures.',
    icon: '🪨',
    edge: 'fence_stone',
  },
  pasture_gate: {
    id: 'pasture_gate',
    label: 'Pasture Gate',
    shortLabel: 'Gate',
    category: 'pasture',
    cost: 45,
    target: 'edge',
    description: 'Swinging gate allowing horses & staff into enclosed pastures.',
    icon: '🚧',
    edge: 'pasture_gate',
  },
  obj_water_trough: {
    id: 'obj_water_trough',
    label: 'Water Trough',
    shortLabel: 'Trough',
    category: 'pasture',
    cost: 85,
    target: 'tile',
    description: 'Fresh drinking water for grazing horses; needs occasional refilling & scrubbing.',
    icon: '🪣',
    object: 'water_trough',
  },
  obj_auto_waterer: {
    id: 'obj_auto_waterer',
    label: 'Heated Auto-Waterer',
    shortLabel: 'Auto-Water',
    category: 'pasture',
    cost: 210,
    target: 'tile',
    description: 'Self-filling heated pasture waterer — never runs low or freezes in Winter!',
    icon: '🚰',
    object: 'auto_waterer',
  },
  obj_hay_feeder: {
    id: 'obj_hay_feeder',
    label: 'Covered Hay Feeder',
    shortLabel: 'Hay Feeder',
    category: 'pasture',
    cost: 110,
    target: 'tile',
    description:
      'Supplemental hay rack for turnout pastures (+15 Grass Quality & faster grazing; 1 covers up to 4 horses).',
    icon: '🌿',
    object: 'hay_feeder',
  },
  obj_run_in_shed: {
    id: 'obj_run_in_shed',
    label: 'Run-In Shelter',
    shortLabel: 'Shelter',
    category: 'pasture',
    cost: 260,
    target: 'tile',
    description:
      'Three-sided shelter protecting pastured horses from sun, rain & snow (+10 Safety & faster rest; 1 covers up to 3 horses). Leave an open pasture tile in front of the entrance (press T to rotate).',
    icon: '🏚️',
    object: 'run_in_shed',
  },
  obj_maintenance_shed: {
    id: 'obj_maintenance_shed',
    label: 'Maintenance Shed',
    shortLabel: 'Maint. Shed',
    category: 'barn',
    cost: 450,
    target: 'tile',
    description:
      'Houses utility tractors & drag harrows ($80/mo upkeep) — each shed equips up to 2 Groundskeepers with 3× mowing, harrowing & dragging speed.',
    icon: '🚜',
    object: 'maintenance_shed',
  },
  // Scenery
  obj_tree_oak: {
    id: 'obj_tree_oak',
    label: 'Oak Tree',
    shortLabel: 'Oak',
    category: 'scenery',
    cost: 30,
    target: 'tile',
    description: 'Broad shade tree that elevates estate scenery.',
    icon: '🌳',
    object: 'tree_oak',
  },
  obj_tree_pine: {
    id: 'obj_tree_pine',
    label: 'Pine Tree',
    shortLabel: 'Pine',
    category: 'scenery',
    cost: 25,
    target: 'tile',
    description: 'Tall evergreen pine great for wooded trails and windbreaks.',
    icon: '🌲',
    object: 'tree_pine',
  },
  obj_shrub_meadow: {
    id: 'obj_shrub_meadow',
    label: 'Wild Shrub',
    shortLabel: 'Shrub',
    category: 'scenery',
    cost: 14,
    target: 'tile',
    description: 'Lush leafy hedgerow shrub that softens fence lines, boulders, and trails.',
    icon: '🌿',
    object: 'shrub_meadow',
  },
  obj_shrub_flowering: {
    id: 'obj_shrub_flowering',
    label: 'Flowering Bush',
    shortLabel: 'Flowering',
    category: 'scenery',
    cost: 18,
    target: 'tile',
    description: 'Cottage wild-rose bush bursting with rose and cream blooms.',
    icon: '🌺',
    object: 'shrub_flowering',
  },
  obj_rock_boulder: {
    id: 'obj_rock_boulder',
    label: 'Boulder Cluster',
    shortLabel: 'Boulders',
    category: 'scenery',
    cost: 28,
    target: 'tile',
    description: 'Natural biome-styled boulders that boost scenery and rustic trail character.',
    icon: '🪨',
    object: 'rock_boulder',
  },
  obj_rock_outcrop: {
    id: 'obj_rock_outcrop',
    label: 'Rock Outcrop',
    shortLabel: 'Outcrop',
    category: 'scenery',
    cost: 52,
    target: 'tile',
    description: 'Dramatic rocky outcrop styled to your estate biome — red sandstone, alpine granite, coastal limestone, or mossy crags.',
    icon: '🏔️',
    object: 'rock_outcrop',
  },
  obj_flowers: {
    id: 'obj_flowers',
    label: 'Flower Bed',
    shortLabel: 'Flowers',
    category: 'scenery',
    cost: 15,
    target: 'tile',
    description: 'Colorful wildflowers and manicured blooms.',
    icon: '🌼',
    object: 'flowers',
  },
  obj_bench: {
    id: 'obj_bench',
    label: 'Viewing Bench',
    shortLabel: 'Bench',
    category: 'scenery',
    cost: 35,
    target: 'tile',
    description: 'Place near paths or pastures for visitors to rest and watch.',
    icon: '🪑',
    object: 'bench',
  },
  obj_hitching_post: {
    id: 'obj_hitching_post',
    label: 'Hitching Post',
    shortLabel: 'Hitch Post',
    category: 'scenery',
    cost: 40,
    target: 'tile',
    description: 'Handy tie-up rail near barns and footpaths.',
    icon: '🐎',
    object: 'hitching_post',
  },
  obj_treat_stand: {
    id: 'obj_treat_stand',
    label: 'Carrot Treat Stand',
    shortLabel: 'Treat Stand',
    category: 'pasture',
    cost: 120,
    target: 'tile',
    description: 'Place beside pastures so guests can buy carrot cups to feed horses!',
    icon: '🥕',
    object: 'treat_stand',
  },
  obj_trash_bin: {
    id: 'obj_trash_bin',
    label: 'Estate Trash Bin',
    shortLabel: 'Trash Bin',
    category: 'scenery',
    cost: 35,
    target: 'tile',
    description: 'Keeps footpaths tidy and reduces litter along visitor walkways.',
    icon: '🗑️',
    object: 'trash_bin',
  },
  // Courses & Arenas
  arena_rect: {
    id: 'arena_rect',
    label: 'Quick Arena (Drag Region)',
    shortLabel: 'Quick Arena',
    category: 'courses',
    cost: 0,
    target: 'rect',
    description:
      'Drag a flat region (min 3×3) to build Arena Footing, Perimeter Rails, an Arena Gate, and optional Dressage Letters or Starter Jumps in one step.',
    icon: '📐',
  },
  arena_rail: {
    id: 'arena_rail',
    label: 'Arena Perimeter Rail',
    shortLabel: 'Arena Rail',
    category: 'courses',
    cost: 22,
    target: 'edge',
    description: 'Crisp low white rail enclosing Sand or Fiber-Sand into a Dressage/Jumping Arena.',
    icon: '⬜',
    edge: 'arena_rail',
  },
  arena_gate: {
    id: 'arena_gate',
    label: 'Arena Entry Gate',
    shortLabel: 'Arena Gate',
    category: 'courses',
    cost: 40,
    target: 'edge',
    description: 'Entry gate for horses, riders, and groundskeepers to enter an arena.',
    icon: '🚪',
    edge: 'arena_gate',
  },
  obj_dressage_letters: {
    id: 'obj_dressage_letters',
    label: 'Dressage Letters',
    shortLabel: 'Letters',
    category: 'courses',
    cost: 45,
    target: 'tile',
    description: 'Place inside a flat arena (A-K-E-H-C-M-B-F) to create a Dressage Arena!',
    icon: '🔤',
    object: 'dressage_letters',
  },
  obj_jump_crossrail: {
    id: 'obj_jump_crossrail',
    label: 'Cross-Rail Jump',
    shortLabel: 'Cross-Rail',
    category: 'courses',
    cost: 75,
    target: 'tile',
    description: 'Beginner-friendly arena jump (Low difficulty, high safety).',
    icon: '✖️',
    object: 'jump_crossrail',
  },
  obj_jump_vertical: {
    id: 'obj_jump_vertical',
    label: 'Show Vertical Jump',
    shortLabel: 'Vertical',
    category: 'courses',
    cost: 110,
    target: 'tile',
    description: 'Classic striped show-jumping vertical obstacle.',
    icon: '🚧',
    object: 'jump_vertical',
  },
  obj_jump_oxer: {
    id: 'obj_jump_oxer',
    label: 'Spread Oxer Jump',
    shortLabel: 'Oxer',
    category: 'courses',
    cost: 160,
    target: 'tile',
    description: 'Wide double-pole competition oxer (High excitement & difficulty).',
    icon: '🏅',
    object: 'jump_oxer',
  },
  obj_jump_water_tray: {
    id: 'obj_jump_water_tray',
    label: 'Liverpool Water Jump',
    shortLabel: 'Water Jump',
    category: 'courses',
    cost: 210,
    target: 'tile',
    description: 'Grand Prix water-tray jump for top Show Jumping prestige!',
    icon: '💦',
    object: 'jump_water_tray',
  },
  obj_xc_start: {
    id: 'obj_xc_start',
    label: 'XC Start / Finish Box',
    shortLabel: 'XC Start',
    category: 'courses',
    cost: 180,
    target: 'tile',
    description: 'Anchors an outdoor Cross-Country course linking nearby XC jumps & trails!',
    icon: '🚩',
    object: 'xc_start',
  },
  obj_xc_log: {
    id: 'obj_xc_log',
    label: 'XC Timber Log',
    shortLabel: 'XC Log',
    category: 'courses',
    cost: 95,
    target: 'tile',
    description: 'Rustic natural fallen-timber cross-country obstacle.',
    icon: '🪵',
    object: 'xc_log',
  },
  obj_xc_brush: {
    id: 'obj_xc_brush',
    label: 'XC Brush Box',
    shortLabel: 'XC Brush',
    category: 'courses',
    cost: 135,
    target: 'tile',
    description: 'Classic steeplechase hedge & timber brush fence.',
    icon: '🌿',
    object: 'xc_brush',
  },
  obj_xc_water_splash: {
    id: 'obj_xc_water_splash',
    label: 'XC Water Splash',
    shortLabel: 'XC Splash',
    category: 'courses',
    cost: 190,
    target: 'tile',
    description: 'Thrilling water-crossing jump that boosts XC Challenge & Scenic value!',
    icon: '🌊',
    object: 'xc_water_splash',
  },
  obj_xc_bank: {
    id: 'obj_xc_bank',
    label: 'XC Drop Bank',
    shortLabel: 'XC Bank',
    category: 'courses',
    cost: 175,
    target: 'tile',
    description: 'Steep terraced bank jump for advanced Cross-Country courses.',
    icon: '⛰️',
    object: 'xc_bank',
  },
  obj_grandstand: {
    id: 'obj_grandstand',
    label: 'Spectator Grandstand',
    shortLabel: 'Grandstand',
    category: 'courses',
    cost: 420,
    target: 'tile',
    description: '2×1 covered bleachers — place near Race Tracks or Arenas to boost Spectator Appeal!',
    icon: '🏟️',
    object: 'grandstand',
  },
};

export const TOOL_CATEGORIES: { id: ToolCategory; label: string; icon: string }[] = [
  { id: 'terrain', label: 'Terrain', icon: '⛰️' },
  { id: 'paths', label: 'Paths & Trails', icon: '🛤️' },
  { id: 'barn', label: 'Barns & Stables', icon: '🏠' },
  { id: 'pasture', label: 'Pastures', icon: '🌾' },
  { id: 'courses', label: 'Arenas & Tracks', icon: '🏇' },
  { id: 'scenery', label: 'Scenery', icon: '🌳' },
];

export const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/* ---------------- Breed, Shoe & Staff Definitions ---------------- */

export interface BreedDefinition {
  id: HorseBreed;
  label: string;
  specialty: string;
  basePrice: number;
  basePotentials: HorseStatBlock;
  /** Preferential genetics weights */
  usuallyBlack?: boolean;
  usuallyDun?: boolean;
  preferGray?: boolean;
  preferDraftMarkings?: boolean;
  allowsPinto?: boolean;
  allowsCream?: boolean;
  allowsGray?: boolean;
  allowsAppaloosa?: boolean;
  allowsDun?: boolean;
}

export const BREED_DEFS: Record<HorseBreed, BreedDefinition> = {
  thoroughbred: {
    id: 'thoroughbred',
    label: 'Thoroughbred',
    specialty: 'Racing & Cross-Country',
    basePrice: 3200,
    basePotentials: { speed: 88, stamina: 78, agility: 72, grace: 60, temperament: 54, conformation: 72 },
    allowsGray: true,
  },
  warmblood: {
    id: 'warmblood',
    label: 'Dutch Warmblood',
    specialty: 'Dressage & Show Jumping',
    basePrice: 3600,
    basePotentials: { speed: 68, stamina: 74, agility: 86, grace: 86, temperament: 72, conformation: 80 },
    allowsGray: true,
    allowsPinto: true,
  },
  quarter_horse: {
    id: 'quarter_horse',
    label: 'Quarter Horse',
    specialty: 'Trails, Sprints & Lessons',
    basePrice: 2400,
    basePotentials: { speed: 82, stamina: 70, agility: 74, grace: 62, temperament: 85, conformation: 82 },
    allowsCream: true,
    allowsPinto: true,
  },
  arabian: {
    id: 'arabian',
    label: 'Arabian',
    specialty: 'Endurance & Scenic Trails',
    basePrice: 3000,
    basePotentials: { speed: 78, stamina: 92, agility: 72, grace: 80, temperament: 66, conformation: 78 },
    allowsGray: true,
  },
  friesian: {
    id: 'friesian',
    label: 'Friesian',
    specialty: 'Dressage & Prestige',
    basePrice: 3800,
    basePotentials: { speed: 64, stamina: 74, agility: 70, grace: 92, temperament: 82, conformation: 76 },
    usuallyBlack: true,
  },
  connemara: {
    id: 'connemara',
    label: 'Connemara Pony',
    specialty: 'Beginner Lessons & Jumping',
    basePrice: 1950,
    basePotentials: { speed: 62, stamina: 76, agility: 80, grace: 72, temperament: 92, conformation: 86 },
    allowsGray: true,
    allowsCream: true,
  },
  clydesdale: {
    id: 'clydesdale',
    label: 'Clydesdale',
    specialty: 'Heavy Draft, Trails & Prestige',
    basePrice: 3400,
    basePotentials: { speed: 58, stamina: 84, agility: 62, grace: 74, temperament: 90, conformation: 88 },
    preferDraftMarkings: true,
  },
  appaloosa: {
    id: 'appaloosa',
    label: 'Appaloosa',
    specialty: 'Western Trails, Agility & All-Around',
    basePrice: 2750,
    basePotentials: { speed: 78, stamina: 82, agility: 84, grace: 70, temperament: 80, conformation: 82 },
    allowsAppaloosa: true,
    allowsCream: true,
    allowsDun: true,
  },
  andalusian: {
    id: 'andalusian',
    label: 'Andalusian',
    specialty: 'Classical Dressage & Show Prestige',
    basePrice: 3900,
    basePotentials: { speed: 68, stamina: 78, agility: 82, grace: 94, temperament: 80, conformation: 88 },
    allowsGray: true,
    preferGray: true,
    allowsCream: true,
  },
  icelandic: {
    id: 'icelandic',
    label: 'Icelandic Horse',
    specialty: 'Cold-Climate Trails & Endurance',
    basePrice: 2550,
    basePotentials: { speed: 70, stamina: 88, agility: 78, grace: 72, temperament: 88, conformation: 86 },
    allowsCream: true,
    allowsGray: true,
    allowsPinto: true,
    allowsDun: true,
  },
  irish_sport: {
    id: 'irish_sport',
    label: 'Irish Sport Horse',
    specialty: 'Eventing, Cross-Country & Jumping',
    basePrice: 3500,
    basePotentials: { speed: 80, stamina: 86, agility: 88, grace: 78, temperament: 76, conformation: 84 },
    allowsGray: true,
    allowsPinto: true,
  },
  fjord: {
    id: 'fjord',
    label: 'Norwegian Fjord',
    specialty: 'Lessons, Trails & Family Driving',
    basePrice: 2300,
    basePotentials: { speed: 62, stamina: 84, agility: 74, grace: 74, temperament: 94, conformation: 88 },
    usuallyDun: true,
    allowsDun: true,
    allowsCream: true,
  },
  mustang: {
    id: 'mustang',
    label: 'Mustang',
    specialty: 'Endurance, Rugged Trails & Agility',
    basePrice: 2200,
    basePotentials: { speed: 80, stamina: 90, agility: 86, grace: 68, temperament: 68, conformation: 88 },
    allowsPinto: true,
    allowsCream: true,
    allowsGray: true,
    allowsDun: true,
  },
};

export const SHOE_DEFS: Record<
  ShoeType,
  { label: string; cost: number; wearMultiplier: number; note: string }
> = {
  barefoot: {
    label: 'Barefoot Trim',
    cost: 35,
    wearMultiplier: 1.0,
    note: 'Natural pasture trim — lowest cost',
  },
  steel: {
    label: 'Steel All-Purpose',
    cost: 70,
    wearMultiplier: 0.65,
    note: 'Durable shoes reducing hoof wear by 35%',
  },
  aluminum_racing: {
    label: 'Aluminum Racing Plates',
    cost: 115,
    wearMultiplier: 0.85,
    note: 'Lightweight plates for speed & racing',
  },
  studded_jump: {
    label: 'Studded Jump/XC Shoes',
    cost: 120,
    wearMultiplier: 0.72,
    note: 'Extra traction for jumping & cross-country',
  },
  glue_on: {
    label: 'Glue-On Composite Shoes',
    cost: 145,
    wearMultiplier: 0.58,
    note: 'Nail-free shock-absorbing composite — cuts sore-hooves risk by 50%',
  },
  therapeutic_bar: {
    label: 'Therapeutic Egg-Bar Shoes',
    cost: 130,
    wearMultiplier: 0.68,
    note: 'Orthopedic heel support — reduces strain risk & cuts strain stall rest by 1 day',
  },
};

export interface StaffRoleDefinition {
  role: StaffRole;
  label: string;
  icon: string;
  hireCost: number;
  baseMonthlyWage: number;
  shirtHex: string;
  hatHex: string;
  description: string;
}

export const STAFF_ROLE_DEFS: Record<StaffRole, StaffRoleDefinition> = {
  stablehand: {
    role: 'stablehand',
    label: 'Stablehand',
    icon: '🧹',
    hireCost: 300,
    baseMonthlyWage: 480,
    shirtHex: '#2f7a44',
    hatHex: '#b89456',
    description: 'Mucks stalls, feeds & waters horses, grooms coats, and manages daily turnout.',
  },
  vet: {
    role: 'vet',
    label: 'Veterinarian',
    icon: '🩺',
    hireCost: 650,
    baseMonthlyWage: 860,
    shirtHex: '#f0f5f7',
    hatHex: '#2c6f8c',
    description: 'Treats colic & strains, runs wellness checks, and reduces pre-purchase exam fees.',
  },
  farrier: {
    role: 'farrier',
    label: 'Farrier',
    icon: '🔨',
    hireCost: 480,
    baseMonthlyWage: 640,
    shirtHex: '#5c4033',
    hatHex: '#332924',
    description: 'Trims hooves, cures sore hooves, and fits discipline-specific horseshoes.',
  },
  groundskeeper: {
    role: 'groundskeeper',
    label: 'Groundskeeper',
    icon: '🚜',
    hireCost: 380,
    baseMonthlyWage: 540,
    shirtHex: '#4f6d8a',
    hatHex: '#3c5439',
    description: 'Mows overgrown grass, repairs worn/broken fences, harrows pastures, drags footing, and waters flowers.',
  },
  trainer: {
    role: 'trainer',
    label: 'Trainer',
    icon: '🎓',
    hireCost: 550,
    baseMonthlyWage: 720,
    shirtHex: '#25395c',
    hatHex: '#181a1f',
    description: 'Teaches paid riding lessons in arenas and schools estate/boarded horses to raise their stats & value.',
  },
};

export const DEFAULT_PRICING: EstatePricing = {
  gateEntry: 10,
  trailTicket: 35,
  lessonFee: 65,
  treatCupPrice: 5,
};

export const MAX_LOAN_BALANCE = 30000;
export const LOAN_INCREMENT = 5000;
export const MONTHLY_LOAN_INTEREST_RATE = 0.04;

export const BOARDING_TIER_DEFS: Record<
  BoardingTier,
  {
    label: string;
    baseMonthlyFee: number;
    minHappiness: number;
    wantsStall: boolean;
    wantsPasture: boolean;
    wantsAlfalfa: boolean;
    wantsTraining: boolean;
    summary: string;
  }
> = {
  basic: {
    label: 'Basic Field Board',
    baseMonthlyFee: 440,
    minHappiness: 55,
    wantsStall: false,
    wantsPasture: true,
    wantsAlfalfa: false,
    wantsTraining: false,
    summary: 'Safe fenced Pasture + water & everyday Grass Hay (no barn stall required).',
  },
  full_turnout: {
    label: 'Full Turnout Board',
    baseMonthlyFee: 660,
    minHappiness: 65,
    wantsStall: true,
    wantsPasture: true,
    wantsAlfalfa: false,
    wantsTraining: false,
    summary: 'Clean stall + daily pasture turnout + safe fencing.',
  },
  premium_sport: {
    label: 'Premium Sport & Training',
    baseMonthlyFee: 980,
    minHappiness: 72,
    wantsStall: true,
    wantsPasture: true,
    wantsAlfalfa: true,
    wantsTraining: true,
    summary: 'Full care + stall & turnout + Alfalfa/supplements + Trainer schooling in Arenas!',
  },
};

export const GUEST_ARCHETYPE_DEFS: Record<
  GuestArchetype,
  { label: string; icon: string; colors: string[] }
> = {
  trail_rider: {
    label: 'Trail Rider',
    icon: '🌲',
    colors: ['#3b8751', '#c46c2d', '#5d7c3f'],
  },
  lesson_student: {
    label: 'Lesson Student',
    icon: '🎓',
    colors: ['#2b66ad', '#7a45a8', '#2a808f'],
  },
  boarder_visitor: {
    label: 'Horse Boarder',
    icon: '🐴',
    colors: ['#7d2c36', '#4a5c78', '#8f5f24'],
  },
  spectator: {
    label: 'Spectator',
    icon: '🎟️',
    colors: ['#d45746', '#d99c26', '#4d82b8', '#b8548c'],
  },
};

/* ---------------- Phase 5: Competitions & Scenarios Config ---------------- */

export const COMPETITION_TIER_DEFS: Record<
  CompetitionTier,
  {
    label: string;
    hostCost: number;
    firstPrize: number;
    secondPrize: number;
    thirdPrize: number;
    entryFeeRevenue: number;
    spectatorBonusPerStand: number;
    aiSkillBase: number;
  }
> = {
  local: {
    label: 'Local Club Show',
    hostCost: 120,
    firstPrize: 350,
    secondPrize: 180,
    thirdPrize: 90,
    entryFeeRevenue: 240,
    spectatorBonusPerStand: 120,
    aiSkillBase: 54,
  },
  regional: {
    label: 'Regional Classic',
    hostCost: 280,
    firstPrize: 950,
    secondPrize: 480,
    thirdPrize: 240,
    entryFeeRevenue: 540,
    spectatorBonusPerStand: 260,
    aiSkillBase: 68,
  },
  championship: {
    label: 'Grand Championship',
    hostCost: 600,
    firstPrize: 2400,
    secondPrize: 1200,
    thirdPrize: 600,
    entryFeeRevenue: 1150,
    spectatorBonusPerStand: 520,
    aiSkillBase: 80,
  },
};

export const DISCIPLINE_LABELS: Record<CompetitionDiscipline, { label: string; icon: string }> = {
  dressage: { label: 'Dressage Classic', icon: '🔤' },
  jumping: { label: 'Show Jumping Grand Prix', icon: '🏅' },
  xc: { label: 'Cross-Country Trial', icon: '🚩' },
  racing: { label: 'Derby Race Day', icon: '🏁' },
};

export interface ScenarioDefinition {
  id: ScenarioId;
  title: string;
  icon: string;
  difficulty: string;
  startingCash: number;
  defaultBiome: BiomeId;
  description: string;
}

export const SCENARIO_DEFS: Record<ScenarioId, ScenarioDefinition> = {
  riding_school: {
    id: 'riding_school',
    title: 'Meadowbrook Riding School',
    icon: '🌱',
    difficulty: 'Starter',
    startingCash: 25000,
    defaultBiome: 'meadow',
    description:
      'Grow a welcoming countryside riding school: build an arena, care for 3 horses, hire a Trainer, and reach Estate Rating 550.',
  },
  eventing_estate: {
    id: 'eventing_estate',
    title: 'Emerald Eventing Estate',
    icon: '🚩',
    difficulty: 'Intermediate',
    startingCash: 32000,
    defaultBiome: 'alpine',
    description:
      'Create a three-day eventing destination with Dressage, Show Jumping, and Cross-Country courses and win a Competition Ribbon.',
  },
  derby_downs: {
    id: 'derby_downs',
    title: 'Grand Derby Downs',
    icon: '🏁',
    difficulty: 'Challenging',
    startingCash: 40000,
    defaultBiome: 'bluegrass',
    description:
      'Construct a thrilling Race Track with Grandstands, breed a homegrown foal, and win a Derby Race Day!',
  },
  sandbox: {
    id: 'sandbox',
    title: 'Freeform Sandbox',
    icon: '🎨',
    difficulty: 'Relaxed',
    startingCash: 100000,
    defaultBiome: 'meadow',
    description:
      'Generous $100,000 treasury and open rolling hills to design your dream equestrian estate with no pressure.',
  },
};

export interface BiomeDefinition {
  id: BiomeId;
  label: string;
  icon: string;
  tagline: string;
  perks: string[];
  /** Visual palette overrides */
  grassHex: string;
  dirtHex: string;
  waterHex: string;
  cliffLeftHex: string;
  cliffRightHex: string;
  skySunny: [string, string, string];
  skyCloudy: [string, string, string];
  skyRainy: [string, string, string];
  skySnowy: [string, string, string];
  /** Gameplay modifiers */
  grassGrowthMult: number;
  grazingRecoveryMult: number;
  thirstDecayMult: number;
  hoofWearMult: number;
  woodFenceWearMult: number;
  rainChanceMult: number;
  winterSnowChance: number;
  winterHaySpikeMult: number;
  scenicTrailBonus: number;
}

export const BIOME_DEFS: Record<BiomeId, BiomeDefinition> = {
  meadow: {
    id: 'meadow',
    label: 'Countryside Meadow',
    icon: '🌿',
    tagline: 'Balanced rolling green hills, oak groves & spring pond.',
    perks: ['Balanced 4-season weather', 'All-around estate terrain'],
    grassHex: '#b2c76b',
    dirtHex: '#c2a077',
    waterHex: '#7cc2cc',
    cliffLeftHex: '#94836c',
    cliffRightHex: '#786956',
    skySunny: ['#8ab4cf', '#cde0df', '#8ba382'],
    skyCloudy: ['#81a4bd', '#bed2d9', '#7d9378'],
    skyRainy: ['#6c8396', '#95a7b3', '#6b7a6f'],
    skySnowy: ['#95abc0', '#d8e4ed', '#b4c4cc'],
    grassGrowthMult: 1.0,
    grazingRecoveryMult: 1.0,
    thirstDecayMult: 1.0,
    hoofWearMult: 1.0,
    woodFenceWearMult: 1.0,
    rainChanceMult: 1.0,
    winterSnowChance: 0.42,
    winterHaySpikeMult: 1.0,
    scenicTrailBonus: 0,
  },
  bluegrass: {
    id: 'bluegrass',
    label: 'Kentucky Bluegrass',
    icon: '🌾',
    tagline: 'Deep emerald horse country with wide valleys ideal for Turf Race Tracks.',
    perks: ['+40% lush pasture regrowth', 'Wide flat racing terrain', 'Fast grass mowing growth'],
    grassHex: '#86ba78',
    dirtHex: '#b4926c',
    waterHex: '#70b8c9',
    cliffLeftHex: '#928d7f',
    cliffRightHex: '#767166',
    skySunny: ['#7db0d4', '#c2dce6', '#7ba188'],
    skyCloudy: ['#7b9eb8', '#b5cdd9', '#71917d'],
    skyRainy: ['#667f91', '#8ea3b0', '#61786b'],
    skySnowy: ['#90a8bd', '#d4e1eb', '#aec0cc'],
    grassGrowthMult: 1.45,
    grazingRecoveryMult: 1.4,
    thirstDecayMult: 1.0,
    hoofWearMult: 0.95,
    woodFenceWearMult: 1.0,
    rainChanceMult: 1.0,
    winterSnowChance: 0.34,
    winterHaySpikeMult: 0.95,
    scenicTrailBonus: 0.3,
  },
  desert: {
    id: 'desert',
    label: 'Red Rock Ranch',
    icon: '🌵',
    tagline: 'Sun-baked western canyon mesas, oasis spring & saguaro silhouettes.',
    perks: ['Mostly sunny (rare rain)', 'Higher thirst — use Auto-Waterers', 'Slow grass regrowth'],
    grassHex: '#d4be7d',
    dirtHex: '#d49566',
    waterHex: '#6dc4c9',
    cliffLeftHex: '#be7552',
    cliffRightHex: '#995b3d',
    skySunny: ['#82b8de', '#f0d7b0', '#ba926a'],
    skyCloudy: ['#91afc4', '#decbb1', '#a38263'],
    skyRainy: ['#7c8c96', '#a8a69d', '#877561'],
    skySnowy: ['#9cb0c2', '#dfe3e6', '#bfb6ab'],
    grassGrowthMult: 0.45,
    grazingRecoveryMult: 0.5,
    thirstDecayMult: 1.35,
    hoofWearMult: 1.1,
    woodFenceWearMult: 0.85,
    rainChanceMult: 0.2,
    winterSnowChance: 0.06,
    winterHaySpikeMult: 0.9,
    scenicTrailBonus: 0.4,
  },
  alpine: {
    id: 'alpine',
    label: 'Alpine Highlands',
    icon: '🏔️',
    tagline: 'Dramatic mountain ridges, snow-dusted spruces & glacial lake.',
    perks: ['+0.7 Scenic & XC terrain bonus', 'Rocky ground (+25% hoof wear)', 'Harsher Winter hay spikes'],
    grassHex: '#90b87c',
    dirtHex: '#a69a8c',
    waterHex: '#6cb0cf',
    cliffLeftHex: '#8a939c',
    cliffRightHex: '#6b737a',
    skySunny: ['#7ba8cf', '#c9dfe8', '#7d948d'],
    skyCloudy: ['#7c96ad', '#b8cbd4', '#728582'],
    skyRainy: ['#637787', '#8b9da8', '#5c6e6d'],
    skySnowy: ['#88a0b8', '#dae8f2', '#b3c6d4'],
    grassGrowthMult: 0.7,
    grazingRecoveryMult: 0.85,
    thirstDecayMult: 0.95,
    hoofWearMult: 1.25,
    woodFenceWearMult: 1.0,
    rainChanceMult: 1.35,
    winterSnowChance: 0.65,
    winterHaySpikeMult: 1.2,
    scenicTrailBonus: 0.7,
  },
  coastal: {
    id: 'coastal',
    label: 'Coastal Cliffs',
    icon: '🌊',
    tagline: 'Breezy seaside bluffs, sandy beach cove & turquoise ocean bay.',
    perks: ['+0.8 Scenic Trail appeal', 'Mild Winters (cheaper Winter hay)', 'Salty air wears Wood fences'],
    grassHex: '#9ac284',
    dirtHex: '#cfb88e',
    waterHex: '#6ec7d1',
    cliffLeftHex: '#bfb091',
    cliffRightHex: '#9c8e73',
    skySunny: ['#78b8db', '#c6e8ed', '#84b0a4'],
    skyCloudy: ['#7ca6bf', '#b8d4de', '#7a9e97'],
    skyRainy: ['#678496', '#90aab8', '#68827e'],
    skySnowy: ['#90a8bd', '#d4e4ed', '#abc2cb'],
    grassGrowthMult: 0.9,
    grazingRecoveryMult: 0.95,
    thirstDecayMult: 1.0,
    hoofWearMult: 0.95,
    woodFenceWearMult: 1.45,
    rainChanceMult: 1.3,
    winterSnowChance: 0.12,
    winterHaySpikeMult: 0.78,
    scenicTrailBonus: 0.8,
  },
  autumn: {
    id: 'autumn',
    label: 'Autumn Maple Hollow',
    icon: '🍂',
    tagline: 'Crimson & gold maple woodland with a meandering forest brook.',
    perks: ['+0.9 Scenic Bridle Trail bonus', 'Generous harvest hay savings', 'Dense timber to sculpt around'],
    grassHex: '#b6ba6e',
    dirtHex: '#b58d68',
    waterHex: '#73adc7',
    cliffLeftHex: '#8c6f58',
    cliffRightHex: '#705642',
    skySunny: ['#90aec9', '#e8d0ad', '#94966e'],
    skyCloudy: ['#889eb3', '#cfc1ad', '#85876b'],
    skyRainy: ['#6f7e8c', '#9ea19e', '#707360'],
    skySnowy: ['#94a6b8', '#d6e0e8', '#b2bfc9'],
    grassGrowthMult: 0.85,
    grazingRecoveryMult: 1.0,
    thirstDecayMult: 1.0,
    hoofWearMult: 1.0,
    woodFenceWearMult: 1.0,
    rainChanceMult: 1.05,
    winterSnowChance: 0.45,
    winterHaySpikeMult: 0.88,
    scenicTrailBonus: 0.9,
  },
  tuscany: {
    id: 'tuscany',
    label: 'Tuscan Olive Hills',
    icon: '🫒',
    tagline: 'Sun-drenched golden terraced hills, cypress rows & limestone bluffs.',
    perks: ['Snow-free mild Winters (-25% hay spike)', '+0.7 Scenic hillside appeal', 'Warm dry summers (+20% thirst)'],
    grassHex: '#bdca7a',
    dirtHex: '#d4ab7f',
    waterHex: '#76becf',
    cliffLeftHex: '#ccb999',
    cliffRightHex: '#a89678',
    skySunny: ['#7bb4de', '#ede0be', '#9eab7c'],
    skyCloudy: ['#88abc4', '#ded4bc', '#8f9c76'],
    skyRainy: ['#738899', '#a8a79c', '#768067'],
    skySnowy: ['#95abc0', '#e0e3e8', '#b5bfb9'],
    grassGrowthMult: 0.72,
    grazingRecoveryMult: 0.78,
    thirstDecayMult: 1.2,
    hoofWearMult: 1.05,
    woodFenceWearMult: 0.9,
    rainChanceMult: 0.55,
    winterSnowChance: 0.0,
    winterHaySpikeMult: 0.75,
    scenicTrailBonus: 0.7,
  },
  highlands: {
    id: 'highlands',
    label: 'Scottish Heather Moorland',
    icon: '🟣',
    tagline: 'Misty purple heather moors, dark slate crags & highland waterfall burns.',
    perks: ['+25% lush misty turf recovery', '+0.8 Scenic & XC moors', 'Damp weather wears Wood fences (+30%)'],
    grassHex: '#8fa36d',
    dirtHex: '#8e7765',
    waterHex: '#679eb5',
    cliffLeftHex: '#797b82',
    cliffRightHex: '#5d5f66',
    skySunny: ['#82a3bd', '#c7d4db', '#7c8f7d'],
    skyCloudy: ['#788c9e', '#b1bec7', '#718073'],
    skyRainy: ['#5e6e7d', '#87959e', '#5d6b63'],
    skySnowy: ['#869bb0', '#d2dee8', '#a6b6bf'],
    grassGrowthMult: 0.85,
    grazingRecoveryMult: 1.25,
    thirstDecayMult: 0.9,
    hoofWearMult: 1.15,
    woodFenceWearMult: 1.3,
    rainChanceMult: 1.6,
    winterSnowChance: 0.48,
    winterHaySpikeMult: 1.05,
    scenicTrailBonus: 0.8,
  },
  sakura: {
    id: 'sakura',
    label: 'Cherry Blossom Valley',
    icon: '🌸',
    tagline: 'Spring jade river valley beneath drifting pink sakura canopies.',
    perks: ['+1.0 Peak Scenic Trail appeal', '+20% lush spring growth', 'Winding streams ideal for Wood Bridges'],
    grassHex: '#a3c97b',
    dirtHex: '#bfa082',
    waterHex: '#7ac4dc',
    cliffLeftHex: '#a6a197',
    cliffRightHex: '#858077',
    skySunny: ['#89bee6', '#f7e6ec', '#94b391'],
    skyCloudy: ['#92b0c9', '#e3d9de', '#849c85'],
    skyRainy: ['#72889c', '#a6b0ba', '#6e8273'],
    skySnowy: ['#99b0c4', '#e8eef5', '#bcc9d1'],
    grassGrowthMult: 1.2,
    grazingRecoveryMult: 1.15,
    thirstDecayMult: 0.95,
    hoofWearMult: 0.95,
    woodFenceWearMult: 1.0,
    rainChanceMult: 1.1,
    winterSnowChance: 0.18,
    winterHaySpikeMult: 0.92,
    scenicTrailBonus: 1.0,
  },
  iceland: {
    id: 'iceland',
    label: 'Icelandic Volcanic Fjords',
    icon: '🌋',
    tagline: 'Charcoal basalt cliffs, emerald moss flats & steaming turquoise hot springs.',
    perks: ['+1.0 Adventure Trail & XC bonus', 'Volcanic ground (+35% hoof wear)', 'Harsh Winter snow & hay spikes — warm springs!'],
    grassHex: '#9ec267',
    dirtHex: '#5d5a61',
    waterHex: '#75d6db',
    cliffLeftHex: '#61656e',
    cliffRightHex: '#45484f',
    skySunny: ['#74a2c9', '#c4dfe6', '#728f82'],
    skyCloudy: ['#6e88a1', '#b0c4cf', '#687d76'],
    skyRainy: ['#576a7a', '#8395a1', '#566663'],
    skySnowy: ['#829cb5', '#d8e8f2', '#a8bccb'],
    grassGrowthMult: 0.55,
    grazingRecoveryMult: 0.7,
    thirstDecayMult: 0.9,
    hoofWearMult: 1.35,
    woodFenceWearMult: 1.05,
    rainChanceMult: 1.25,
    winterSnowChance: 0.85,
    winterHaySpikeMult: 1.35,
    scenicTrailBonus: 1.0,
  },
};

export const BIOME_ORDER: BiomeId[] = [
  'meadow',
  'bluegrass',
  'desert',
  'alpine',
  'coastal',
  'autumn',
  'tuscany',
  'highlands',
  'sakura',
  'iceland',
];

export const EDGE_WEAR_RATES: Record<EdgeType, number> = {
  none: 0,
  fence_wood: 0.016,
  pasture_gate: 0.014,
  fence_white: 0.008,
  fence_stone: 0.002,
  arena_rail: 0.007,
  arena_gate: 0.01,
  barn_wall: 0.004,
  barn_window: 0.005,
  barn_door: 0.007,
};

export const DEFAULT_GROUNDSKEEPER_DUTIES = {
  mowGrass: true,
  repairFences: true,
  harrowAndFooting: true,
  pathsAndFlowers: true,
};

export const STAFF_ZONE_PALETTE = [
  '#3898ff',
  '#f0a224',
  '#c45cff',
  '#2ecc71',
  '#ff5c7a',
  '#26c6da',
];

/* ---------------- Nutrition, Feed, Supplements & Treats ---------------- */

export const DEFAULT_FEED_PLAN: FeedPlan = {
  forage: 'grass_hay',
  grain: 'none',
  supplements: [],
};

export interface ForageDefinition {
  id: ForageType;
  label: string;
  icon: string;
  baseUnitCost: number; // per ration
  energyBoost: number;
  hotnessDelta: number; // positive = makes idle horses slightly hotter
  colicFactor: number;  // multiplier on colic risk
  description: string;
}

export const FORAGE_DEFS: Record<ForageType, ForageDefinition> = {
  grass_hay: {
    id: 'grass_hay',
    label: 'Grass Hay',
    icon: '🌾',
    baseUnitCost: 6,
    energyBoost: 1.0,
    hotnessDelta: 0,
    colicFactor: 0.75,
    description: 'Safe daily Timothy/Orchard forage — gentle on every stomach.',
  },
  alfalfa: {
    id: 'alfalfa',
    label: 'Alfalfa Hay',
    icon: '🌿',
    baseUnitCost: 11,
    energyBoost: 1.35,
    hotnessDelta: 6,
    colicFactor: 1.15,
    description: 'Rich protein forage — boosts energy recovery, stamina & foal growth.',
  },
};

export interface GrainDefinition {
  id: GrainLevel;
  label: string;
  icon: string;
  unitsPerFeed: number;
  baseUnitCost: number;
  energyBoost: number;
  hotnessDelta: number;
  colicFactor: number;
  description: string;
}

export const GRAIN_DEFS: Record<GrainLevel, GrainDefinition> = {
  none: {
    id: 'none',
    label: 'No Grain',
    icon: '🚫',
    unitsPerFeed: 0,
    baseUnitCost: 9,
    energyBoost: 1.0,
    hotnessDelta: 0,
    colicFactor: 0.85,
    description: 'Forage-only diet — calm temperament, lowest colic risk.',
  },
  light: {
    id: 'light',
    label: 'Light Grain',
    icon: '🥣',
    unitsPerFeed: 1,
    baseUnitCost: 9,
    energyBoost: 1.25,
    hotnessDelta: 5,
    colicFactor: 1.05,
    description: 'Balanced oats & pellets for active lesson and trail horses.',
  },
  performance: {
    id: 'performance',
    label: 'Performance Grain',
    icon: '⚡',
    unitsPerFeed: 2,
    baseUnitCost: 9,
    energyBoost: 1.55,
    hotnessDelta: 13,
    colicFactor: 1.35,
    description: 'High-energy concentrate for training & competition; makes idle horses hot!',
  },
};

export interface SupplementDefinition {
  id: SupplementType;
  label: string;
  icon: string;
  dailyCost: number;
  summary: string;
}

export const SUPPLEMENT_DEFS: Record<SupplementType, SupplementDefinition> = {
  biotin: {
    id: 'biotin',
    label: 'Biotin Hoof Support',
    icon: '🦶',
    dailyCost: 7,
    summary: 'Slows hoof wear by 35% — ideal for Sensitive Hooves.',
  },
  joint: {
    id: 'joint',
    label: 'Joint Glucosamine',
    icon: '🦴',
    dailyCost: 9,
    summary: 'Protects joints, slows wear & boosts health recovery.',
  },
  calming: {
    id: 'calming',
    label: 'Magnesium Calming',
    icon: '🧘',
    dailyCost: 8,
    summary: '+14 effective Temperament — steadies hot or energetic mounts.',
  },
  probiotic: {
    id: 'probiotic',
    label: 'Gut Probiotic',
    icon: '🦠',
    dailyCost: 8,
    summary: 'Cuts colic risk by 65% — great for Colic Prone horses.',
  },
  omega_shine: {
    id: 'omega_shine',
    label: 'Omega Coat Shine',
    icon: '✨',
    dailyCost: 6,
    summary: 'Slows grooming decay by 40% & raises market/prestige value (+8%).',
  },
};

export interface TreatDefinition {
  id: TreatType;
  label: string;
  icon: string;
  happinessBoost: number;
  bondBoost: number;
  energyBoost: number;
  color: string;
}

export const TREAT_DEFS: Record<TreatType, TreatDefinition> = {
  carrot: {
    id: 'carrot',
    label: 'Crunchy Carrot',
    icon: '🥕',
    happinessBoost: 9,
    bondBoost: 5,
    energyBoost: 3,
    color: '#ff8a2b',
  },
  apple: {
    id: 'apple',
    label: 'Sweet Apple',
    icon: '🍎',
    happinessBoost: 11,
    bondBoost: 6,
    energyBoost: 5,
    color: '#e84848',
  },
  peppermint: {
    id: 'peppermint',
    label: 'Peppermint',
    icon: '🍬',
    happinessBoost: 8,
    bondBoost: 7,
    energyBoost: 2,
    color: '#52d6b3',
  },
};

export const BASE_TREAT_PRICE = 3; // per treat ration in Feed Room

const OBJECT_DISPLAY_NAMES: Partial<Record<TileObjectType, string>> = {
  hay_bin: 'Hay Storage',
  run_in_shed: 'Run-In Shelter',
  auto_waterer: 'Heated Auto-Waterer',
  hay_feeder: 'Covered Hay Feeder',
  tack_rack: 'Tack & Saddle Rack',
  wash_bay: 'Horse Wash Bay',
  water_trough: 'Water Trough',
  maintenance_shed: 'Maintenance Shed',
  treat_stand: 'Carrot Treat Stand',
  hitching_post: 'Hitching Post',
  trash_bin: 'Estate Trash Bin',
  dressage_letters: 'Dressage Letters',
  jump_crossrail: 'Crossrail Jump',
  jump_vertical: 'Vertical Jump',
  jump_oxer: 'Spread Oxer Jump',
  jump_water_tray: 'Water Tray Jump',
  xc_log: 'XC Timber Log',
  xc_brush: 'XC Brush Fence',
  xc_water_splash: 'XC Water Splash',
  tree_oak: 'Oak Tree',
  tree_pine: 'Pine Tree',
  shrub_meadow: 'Wild Shrub',
  shrub_flowering: 'Flowering Bush',
  rock_boulder: 'Mossy Boulder',
  rock_outcrop: 'Rock Outcrop',
  flowers: 'Landscaped Flower Bed',
};

export const DEFAULT_STABLEHAND_DUTIES: StablehandDuties = {
  muckStalls: true,
  feedAndWater: true,
  groomHorses: true,
  leadTurnout: true,
  cleanTack: true,
  refillFeeders: true,
};

export const DEFAULT_TRAINER_DUTIES: TrainerDuties = {
  singleLessons: true,
  groupLessons: true,
  schoolHorses: true,
  competitionEscort: true,
};

/** Max horse stat achievable via a Trainer of a given skill star (★1..★5). */
export const TRAINER_MAX_STAT_BY_SKILL: Record<number, number> = {
  1: 65,
  2: 75,
  3: 85,
  4: 92,
  5: 100,
};

export function getTrainerMaxLessonsPerDay(skill: number): number {
  const s = Math.max(1, Math.min(5, Math.round(skill)));
  return 3 + Math.floor(s / 2); // ★1: 3, ★2-3: 4, ★4-5: 5
}

/**
 * Max stat level a Trainer can train a horse up to.
 * Group lessons are capped at 80% of the Trainer's max trained stat level.
 */
export function getTrainerStatCeiling(skill: number, isGroupLesson = false): number {
  const s = Math.max(1, Math.min(5, Math.round(skill)));
  const maxStat = TRAINER_MAX_STAT_BY_SKILL[s] ?? 65;
  return isGroupLesson ? Math.floor(maxStat * 0.8) : maxStat;
}

export const MAX_REPUTATION = 999999;

export const PRESTIGE_TIERS: PrestigeTierDef[] = [
  { id: 'local', label: 'Local', minReputation: 0, boardingFeeMult: 0.95, badgeColor: '#6f6658' },
  {
    id: 'established',
    label: 'Established',
    minReputation: 500,
    boardingFeeMult: 1.15,
    badgeColor: '#3f7848',
  },
  {
    id: 'renowned',
    label: 'Renowned',
    minReputation: 1000,
    boardingFeeMult: 1.35,
    badgeColor: '#2f659c',
  },
  {
    id: 'premier',
    label: 'Premier',
    minReputation: 1500,
    boardingFeeMult: 1.6,
    badgeColor: '#7b4c9e',
  },
  {
    id: 'legendary',
    label: 'Legendary',
    minReputation: 2500,
    boardingFeeMult: 1.9,
    badgeColor: '#b58420',
  },
];

export function getPrestigeTier(reputation: number): PrestigeTierDef {
  let chosen = PRESTIGE_TIERS[0];
  for (const tier of PRESTIGE_TIERS) {
    if (reputation >= tier.minReputation) {
      chosen = tier;
    }
  }
  return chosen;
}

/** User-facing display label for any TileObjectType (maps internal `hay_bin` -> `Hay Storage`). */
export function getObjectDisplayName(type: TileObjectType): string {
  const mapped = OBJECT_DISPLAY_NAMES[type];
  if (mapped) return mapped;
  return type
    .split('_')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}



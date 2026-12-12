# Equine Tycoon

**Equine Tycoon** is a browser-based isometric equestrian center builder and management simulation built with TypeScript, HTML5 Canvas 2D, React 19, and procedural Web Audio. Design custom barns, pastures, arenas, woodland bridle trails, cross-country courses, and directional race tracks—then buy, breed, feed, train, and race horses while managing staff, groundskeeping, boarders, and visitors.

![Equine Tycoon gameplay screenshot](docs/screenshot.png)

---

## Features

### Custom Isometric Construction & 10 Playable Biomes
- **10 Playable Biomes & Randomized Terrain**: Start any scenario or sandbox in **Countryside Meadow**, **Kentucky Bluegrass** (+40% pasture regrowth), **Red Rock Ranch** (sunny skies, higher thirst), **Alpine Highlands** (scenic mountain peaks, rockier hooves), **Coastal Cliffs** (mild winters, salty wood fence wear), **Autumn Maple Hollow** (+0.9 scenic trails & harvest discounts), **Tuscan Olive Hills** (cypresses & olive groves, snow-free mild winters), **Scottish Heather Moorland** (purple heather moors, frequent misty rain & +25% turf recovery), **Cherry Blossom Valley** (drifting pink sakura petals, +1.0 scenic valley streams for Wood Bridges), or **Icelandic Volcanic Fjords** (charcoal basalt cliffs, harsh winters & frost-free steaming turquoise geothermal springs)—each generating fresh seeded terrain, biome-styled rock cliffs, natural streams, and gameplay modifiers.
- **4-Way Rotatable Terrain, Rotatable Objects (`T`), Sheer Cliffs, Waterfalls & 3D Bridges**: Sculpt hills up to 12 elevation tiers with **Smooth** or **Sheer Cliff** raise/lower slope modes, paint custom **Waterfalls & Flowing Streams** (complete with curved bends, T-splits/merges, and scenic bonuses for nearby Bridle Trails & Cross-Country courses), lay gravel, cobblestone, and **Paths & Trails** (`Bridle Trail`, auto-orienting **3D Wood Bridges**, and **Trailhead Mount Blocks**), rotate stalls, jumps, obstacles, grandstands, shelters, boulders, and props 90° (`T`), and tuck benches, trash bins, and hitching posts neatly along path curbs (laying paths automatically clears wildflowers while keeping trees and rocks clear of pavement).
- **Piece-by-Piece Timber Barns, Adaptive Gable/Gambrel Roofs & Aisleway Rules**: Lay barn foundations, dusty-crimson board-and-batten walls, flower-boxed 4-pane windows, and **animated bi-parting sliding barn doors**—enclosed rooms automatically generate cedar-shingled **pitched gable roofs** (compact barns ≤ 3 tiles wide) or **grand Dutch-barn gambrel roofs** (4+ tiles wide) crowned with a louvered cupola and wind-turning golden trotting-horse weathervane, plus a **Roof Cutaway (`R`)** toggle to place 4-walled Dutch V-yoke stalls (with wrought-iron grilles, **animated swinging Dutch stall half-doors**, hay mangers, water buckets & salt licks), hay bins, tack racks, and wash bays inside. Horses and staff route along clear barn aisleways and enter stalls through their rotated front door (with directional placement arrows and Inspector warnings).
- **Dynamic Fenced Pastures, Herd-Scaled Fixtures & Animated Gates**: Enclose any 4+ tile meadow with warm-sepia-inked Wood, Cream Estate, or **Irregular Hand-Inked Fieldstone Walls** plus **animated swinging Pasture Gates**, galvanized Water Troughs, Heated Auto-Waterers, **Covered Hay Feeders** (1 covers up to 4 horses), **Run-In Shelters** (1 covers up to 3 horses), and Carrot Treat Stands—with live crowding warnings and herd coverage readouts in the Pasture Inspector.
- **Storybook Botanical Ligne Claire Art, 2× Procedural Cache & Floating Parchment HUD**: Cohesive warm-sepia-inked watercolor-and-ink isometric art with a single-pass cold-press paper-grain finish, 2× offscreen cached scalloped botanical trees & tile textures, organic lily-pad streams & arched footbridges, 4-direction **head-lead pivot horse turn animations**, taller natural storybook people, a floating **Heraldic Crest Top-Left Banner**, **9-Icon Illustrated Top-Right Ribbon**, and a slim collapsible single-column `ESTATE CONSTRUCTION` parchment dock with 2× miniature vector tool thumbnails—backed by 60 FPS sub-tick interpolation, unified wind sway, and zero-GC micro-particles.
- **Bulldoze (`X`) & 40-Step Undo (`Ctrl+Z`)**: Full-height wall/fence removal and snapshot undo.

### Horses, Coat Genetics & Breeding Barn
- **12 Breeds & Mendelian Coat Genetics**: Thoroughbred, Dutch Warmblood, Quarter Horse, Arabian, Friesian, Connemara Pony, **Clydesdale** (heavy draft), **Appaloosa**, **Andalusian**, **Icelandic Horse**, **Irish Sport Horse**, and **Norwegian Fjord**—with real coat loci (`E/e`, `A/a`, `Cr/cr`, `G/g`, `To/to`, `Lp/lp` Leopard/Blanket spots, `D/d` primitive Dun + dorsal stripe & Fjord upright two-tone mane, blaze, socks) producing Bay, Chestnut, Palomino, Buckskin, Cremello, Jet Black, Dapple Gray, Pinto, Spotted Blanket, Leopard Appaloosa, and Dun coats.
- **Horse Market & Pre-Purchase Vet Exams**: Rotating 7-horse market with live miniature coat portraits and optional vet exams to reveal hidden health traits (`Robust`, `Average`, `Sensitive Hooves`, `Colic Prone`).
- **Health, Injuries & Stall Rest**: Manage colic, sore hooves, and exertion-based `Minor Strain` injuries (reduced by well-maintained footing and Joint Glucosamine) with Vet/Farrier treatment and multi-day stall rest recovery.
- **Breeding Barn & Pedigrees**: Pair eligible mares with stallions, preview inherited coat probabilities and projected stat ranges, earn an **Alfalfa gestation bonus** (+5 foal potential), watch miniature foals mature (`Foal → Yearling → Adult`), and inspect full sire/dam pedigrees.

### Nutrition, Feed Room & Hand-Fed Treats
- **Forage, Grain & Supplements**: Balance **Grass Hay** vs. **Alfalfa**, choose `None`, `Light`, or `Performance` grain (managing the authentic energetic/"hot horse" tradeoff), and equip up to 2 of 5 supplements (`Biotin Hoof Support`, `Joint Glucosamine`, `Magnesium Calming`, `Gut Probiotic`, `Omega Coat Shine`).
- **Seasonal Commodity Market, Feed Capacity & Live Hay Visuals**: Summer/Autumn harvest discounts, Winter hay spikes, bulk 25-unit savings, a live **Feed Storage Capacity** bar (`100 base + 120 per Barn Hay Bin`), Auto-Restock toggle, per-barn or per-horse diet plans with Vet Diet Tips, and **live stock-driven graphics**—Barn Hay Bins, Pasture Hay Feeders, and Stall Hay Mangers dynamically show golden Grass Hay vs. leafy sage-green Alfalfa fill levels and mixes.
- **Treats & Bond**: Hand-feed **Carrots**, **Apples**, and **Peppermints** to raise Bond and happiness with floating heart animations, or place **Carrot Treat Stands** beside pastures with per-pasture guest-feeding signs.

### Groundskeeping & Staff AI
- **5 Staff Roles with Skill Tiers (`1★–5★`) & A\* Pathfinding**: Hire **Stablehands**, **Veterinarians**, **Farriers** (with 4 shoe types), **Groundskeepers**, and **Trainers** (who teach paid lessons and school horses). Staff work faster, walk quicker, and deliver stronger training at higher star tiers—and **level up on the job** up to `5★` as they complete tasks.
- **Escorted Horse Leading & Rider Safety**: Stablehands and Trainers fetch and lead horses on a braided leather lead rope between stalls, pastures, arenas, and competition venues; hot mounts or rutted footing can cause minor riding tumbles requiring recovery rest.
- **Work Zones & Duty Checkboxes**: Paint custom colored Work Zones on the map and toggle per-groundskeeper duties (`Mow Grass`, `Repair Fences`, `Harrow & Footing`, `Paths & Flowers`).
- **Estate Maintenance, Natural Hydration & Tractor Shed**: Map-wide organic patch grass growth, grazing wear and pasture rotation, **waterside & rainfall hydration** (flowers beside water stay irrigated, and rain hydrates flowers, refills outdoor troughs & boosts resting turf recovery), manure harrowing, material-based fence durability and breakage, Quick Repair actions, **Maintenance Sheds** ($80/mo upkeep, equipping 2 Groundskeepers per shed with a 3×-speed ride-on utility tractor), and a **Maintenance Heatmap Overlay (`M`)**.

### Arenas, Trails, Cross-Country & Race Tracks
- **Dressage & Show Jumping Arenas**: Enclose Sand or Fiber-Sand with Arena Rails and **animated double-leaf Arena Gates**, then add Dressage Letters or 4-way rotatable Cross-Rail, Vertical, Oxer, and Water Jumps with orientation-aware jump approaches, takeoff-to-landing arcs, auto-numbered course ordering, and live `0.0–10.0` ratings.
- **Bridle Trails & Cross-Country Courses**: Build scenic woodland twin-track bridle trails with Wood Bridges over water, and hillside Cross-Country courses (`Start Box`, `Logs`, `Brush`, `Water Splash`, `Drop Banks`).
- **Directional Race Track Builder**: Snap harrowed Dirt or Ascot-striped Turf track pieces (`Straight`, `Wide/Sharp Curves`, `Finish Arch`) with raised running rails and overhead `START`/`FINISH` arches into closed circuits linked to **Spectator Grandstands**, and toggle **Live Test Rides / Gallops** on any venue.

### Guests, Boarding, Economy, Competitions & Scenarios
- **Visitors, Boarding & Finances**: 4 visitor archetypes (`Trail Rider`, `Lesson Student`, `Horse Boarder`, `Spectator`) with live Visitor Thoughts, tiered monthly boarding contracts, dynamic weather (`Sunny`, `Partly Cloudy`, `Rainy`, `Snowy` in Winter), pricing sliders, bank loans, a **Projected Recurring Monthly Budget**, and browseable **Past Monthly Statements**.
- **Competitions & Race Days**: Host Dressage Classics, Show Jumping Grand Prix, Cross-Country Trials, and Derby Race Days across 3 tiers to earn purses, spectator revenue, and permanent **Competition Ribbons** (+10% market value each).
- **4 Playable Modes × 10 Biomes & Mobile Touch Support**: `Meadowbrook Riding School`, `Emerald Eventing Estate`, `Grand Derby Downs`, and `Freeform Sandbox` in any of the 10 biomes, `1× / 2× / 4× / 8×` simulation speeds, responsive smartphone/tablet touch controls (pinch-zoom, drag-pan, compact drawers), procedural Web Audio SFX, and browser `localStorage` Save/Load.

---

## Controls & Shortcuts

| Input | Action |
| --- | --- |
| `Right-drag` or `W A S D` | Pan camera |
| `Mouse Wheel` | Zoom in / out |
| `Q` / `E` | Rotate camera 90° |
| `T` | Rotate placement preview or selected object 90° (stalls, jumps, grandstands, props) |
| `R` | Toggle Barn Roof Cutaway |
| `M` | Toggle Maintenance Heatmap Overlay |
| `X` | Toggle Bulldoze tool |
| `Ctrl + Z` | Undo last construction action |
| `Alt + Drag` *(Work Zone mode)* | Erase staff work zone tiles |

---

## Getting Started

Requires **Node.js 18+**.

```bash
# Install dependencies
npm install

# Start the local development server (http://127.0.0.1:5173/)
npm run dev

# Run TypeScript typechecking
npm run typecheck

# Run the Vitest unit & integration test suite (78 tests across 12 suites)
npm run test

# Build the static production bundle into dist/
npm run build

# Preview the production build locally
npm run preview
```

### Live Gameplay Trailer &amp; Player Manual
- **Owner's Brochure Manual**: Open `/manual.html` (e.g., `http://127.0.0.1:5173/manual.html`) for a printable, tri-fold brochure guide covering every mechanic, breed, feed plan, staff role, course type, shortcut, and a **Scenic Biomes & Estate Gallery**.
- **Live Gameplay Trailer**: Open `/trailer.html` (e.g., `http://127.0.0.1:5173/trailer.html`) to watch a live 44.5-second engine-rendered gameplay trailer with synthesized audio, or click **Record Video** to export a local `.mp4`/`.webm` copy.

---

## Project Structure

```text
├── index.html                   # Main game entry point
├── manual.html                  # Printable brochure-style player manual
├── trailer.html                 # Live engine-rendered gameplay trailer player
├── vite.config.ts               # Multi-page Vite config (base: './' for static hosting)
└── src/
    ├── App.tsx                  # Main game shell, input handling & modal orchestration
    ├── render/                  # Isometric math, camera, 2D canvas primitives, sprites & Web Audio SFX
    ├── sim/
    │   ├── config.ts            # Breeds, tools, feed, supplements, staff, pricing & scenarios
    │   ├── types.ts             # Core simulation & world state interfaces
    │   ├── world/               # Tile grid, terrain slopes, barn/pasture/arena/trail/XC/track builders
    │   ├── entities/            # Coat genetics, horse AI, breeding/foals, staff AI & guest simulation
    │   ├── systems/             # Pathfinding, nutrition, groundskeeping, economy, competitions & test riders
    │   ├── persistence/         # Save/load serializer & scenario definitions
    │   └── __tests__/           # Vitest unit & full-feature integration tests
    ├── trailer/                 # Showcase estate, procedural soundtrack & trailer director
    └── ui/                      # HUD, BuildToolbar, Inspector, Track Builder, Modals & CSS theme
```

---

## License

Licensed under the [MIT-0 (MIT No Attribution)](LICENSE) license.

## AI Disclosure

This project is AI generated

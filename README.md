# Equine Tycoon

**Equine Tycoon** is a browser-based isometric equestrian center builder and management simulation built with TypeScript, PixiJS v8 (WebGL2 with Canvas 2D fallback), React 19, and procedural Web Audio. Design custom barns, pastures, arenas, woodland bridle trails, cross-country courses, and directional race tracks—then buy, breed, feed, train, and race horses while managing staff, groundskeeping, boarders, visitors, and estate-wide choice events.

![Equine Tycoon gameplay screenshot](docs/screenshot.png)

---

## Features

### Custom Isometric Construction & 10 Playable Biomes
- **10 Playable Biomes & Randomized Terrain**: Start any scenario or sandbox in **Countryside Meadow**, **Kentucky Bluegrass** (+40% pasture regrowth), **Red Rock Ranch** (sunny skies, desert mesquite & saguaro cacti, higher thirst), **Alpine Highlands** (scenic mountain peaks, rockier hooves), **Coastal Cliffs** (mild winters, salty wood fence wear), **Autumn Maple Hollow** (+0.9 scenic trails & harvest discounts), **Tuscan Olive Hills** (cypresses & olive groves, snow-free mild winters), **Scottish Heather Moorland** (purple heather moors, frequent misty rain & +25% turf recovery), **Cherry Blossom Valley** (drifting pink sakura petals, +1.0 scenic valley streams for Wood Bridges), or **Icelandic Volcanic Fjords** (charcoal basalt cliffs, harsh winters & frost-free steaming turquoise geothermal springs)—each generating fresh seeded terrain, biome-styled rock cliffs, natural streams, and gameplay modifiers.
- **Quick-Build Drag Regions (Path-Aware Gates)**: Drag out a **Quick Barn**, **Quick Pasture** (Wood, Cream, or Stone), or **Quick Arena** (`Sand` or `Fiber-Sand` footing with `Empty`, `Dressage`, or `Jumping` presets) in one stroke—doors and gates automatically attach to any bordering path (`Gravel`, `Cobble`, `Bridle Trail`, or `Wood Bridge`).
- **4-Way Rotatable Terrain, Rotatable Objects (`T`), Auto-Bridges & Waterfalls**: Sculpt hills up to 12 elevation tiers with **Smooth** or **Sheer Cliff** slope modes and curvature-shaded slopes; paint custom **Waterfalls & Flowing Streams**; drag **Bridle Trails** or visitor paths across flat water to **automatically place 3D Wood Bridges**; rotate stalls, jumps, obstacles, grandstands, shelters, boulders, and props 90° (`T`); and tuck benches, trash bins, and hitching posts along path curbs.
- **Piece-by-Piece Timber Barns, Adaptive Roofs & Aisleway Rules**: Lay barn foundations, board-and-batten walls, windows, and **animated sliding barn doors**—enclosed rooms auto-generate shingled **gable** or **gambrel** roofs with weathervane cupolas, plus a **Roof Cutaway (`R`)** toggle to place Dutch V-yoke stalls, **Hay Storage**, tack racks, and wash bays along clear aisleways.
- **Dynamic Fenced Pastures, Herd-Scaled Fixtures & Rain Shelters**: Enclose any 4+ tile meadow with Wood, Cream Estate, or Fieldstone walls plus animated **Pasture Gates**, Water Troughs, Heated Auto-Waterers, **Covered Hay Feeders** (1 per 4 horses; drain as horses eat and get refilled by Stablehands), **Run-In Shelters** (1 per 3 horses; horses actively shelter inside during rain & snow), and Carrot Treat Stands.
- **Storybook Botanical Ligne Claire Art & WebGL2 Renderer**: Warm-sepia-inked watercolor-and-ink isometric art with camera-upright grass UVs, 108-frame 2:1 isometric horse animation sheets (walk, trot, canter, gallop, jump, ground grazing, hay-feeder eating, and field sleeping), mounted English/Western/Jockey riders on real estate horses, a floating **Heraldic Crest Top-Left Banner** with Reputation & Prestige Tier badge, and an illustrated Top-Right Ribbon (`HORSES`, `STAFF`, `FEED`, `FINANCES`, prize-ribbon `EVENTS`, `NEWS` Estate Gazette, `GOALS`, `INSPECT`, `BULLDOZE`, `ROOF CUTAWAY`).
- **Bulldoze (`X`) & 40-Step Undo (`Ctrl+Z`)**: Full-height wall/fence removal and snapshot undo.

### Horses, Coat Genetics, Breeding & Pasture Dynamics
- **13 Breeds & Mendelian Coat Genetics**: Thoroughbred, Dutch Warmblood, Quarter Horse, Arabian, Friesian, Connemara Pony, Clydesdale, Appaloosa, Andalusian, Icelandic Horse, Irish Sport Horse, Norwegian Fjord, and **Mustang**—with real coat loci (`E/e`, `A/a`, `Cr/cr`, `G/g`, `To/to`, `Lp/lp`, `D/d`, blaze, socks) producing Bay, Chestnut, Palomino, Buckskin, Cremello, Jet Black, Dapple Gray, Pinto, Spotted Blanket, Leopard Appaloosa, and Dun coats.
- **Consolidated Horses & Boarders UI + Need Tooltips**: Manage your owned herd, boarded horses, active boarding contracts, prospective inquiries, rotating 7-horse **Market** (with optional pre-purchase Vet Exams), and **Breeding Barn** in one tabbed window, with hover tooltips explaining all 8 horse need & Bond bars in the Inspector.
- **Breeding Barn, Mixed-Pasture Risks & Gelding**: Pair healthy adult mares with an owned stallion (free) or an external champion stud (stud fee), preview coat probabilities and stat ranges, and earn an **Alfalfa gestation bonus** (+5 foal potential). Turning out adult **Stallions and Mares together** risks accidental breeding (`$85` vet bill), 3× scuffle injuries, and fence wear—separate pastures or use the `$120` **Geld Stallion** vet action (`+6` Temperament). Hot-tempered horses (`< 42`) also increase injury risk for pasture mates.
- **Health, Field-Board Stall-Rest Triage & 6 Farrier Shoe Types**: Treat colic, sore hooves, and minor strains with Vet/Farrier care plus stall rest. If a pasture-only horse needs stall rest, it auto-borrows any vacant stall; if all stalls are full, recovery slows to **25% speed** with a 1-click **Swap Healthy Horse to Pasture** triage button. Choose from 6 shoeing options: `Barefoot Trim`, `Steel All-Purpose`, `Aluminum Racing`, `Studded Jump/XC`, **Glue-On Composite** (`-50%` sore-hooves risk), and **Therapeutic Egg-Bar** (`-1d` strain rest & lower strain risk).
- **Meaningful Bond (`0–100`)**: Bond grows organically from hand-fed treats, grooming, schooling, lessons, and trail rides, granting up to **`-25%`** spook/injury/tumble risk, **`+20%`** training bonus at `75+` Bond, **`+6`** competition composure, and **`+10%`** resale value.

### Nutrition, Feed Room & Hand-Fed Treats
- **Forage, Grain & Supplements**: Balance **Grass Hay** vs. **Alfalfa**, choose `None`, `Light`, or `Performance` grain (managing the energetic/"hot horse" tradeoff), and equip up to 2 of 5 supplements (`Biotin Hoof Support`, `Joint Glucosamine`, `Magnesium Calming`, `Gut Probiotic`, `Omega Coat Shine`).
- **Seasonal Market, Feed Storage Capacity & Live Hay Visuals**: Summer/Autumn harvest discounts, Winter hay spikes, bulk 25-unit savings, a live **Feed Storage Capacity** bar (`100 base + 120 per Barn Hay Storage`), Auto-Restock toggle, and live stock-driven graphics across Hay Storage, Pasture Hay Feeders, and Stall Hay Mangers.

### Groundskeeping & Staff AI
- **5 Staff Roles with Skill Tiers (`1★–5★`), Work Zones & Duty Checkboxes**: Hire **Stablehands**, **Veterinarians**, **Farriers**, **Groundskeepers**, and **Trainers**. Staff level up on the job up to `5★`, follow custom painted Work Zones, and support granular **duty checkboxes** for Groundskeepers (4 duties), **Stablehands** (6 duties including *Refill Feeders*), and **Trainers** (4 duties including *Private Lessons* vs. *Group Lessons*).
- **Trainer Daily Caps, Group Lessons (80% Ceiling) & Skill Stat Caps**: Trainers teach `3–5` lessons/day based on skill (`3 + floor(skill/2)`) and train horse stats up to a skill-based ceiling (`★1: 65`, `★2: 75`, `★3: 85`, `★4: 92`, `★5: 100`). **Private Lessons** deliver higher stat & Bond growth; **Group Lessons** (2–4 students on calm horses) earn multi-student tuition on 1 slot and are capped at **80%** of the Trainer's max trained stat level (`52 / 60 / 68 / 73 / 80`).
- **Live Mounted Horses in Arenas & Trails**: Real estate horses visibly mount English riders during Trainer schooling and lessons (clearing arena jumps) and Western riders along Bridle Trails, spending real energy/hooves and building Bond.
- **Estate Maintenance & Tractor Shed**: Organic grass growth, grazing wear and pasture rotation, waterside & rainfall hydration, manure harrowing, fence durability & Quick Repair, **Maintenance Sheds** (`$80/mo`, 2 tractor-equipped Groundskeepers per shed at 3× speed), and a **Maintenance Heatmap (`M`)**.

### Reputation, Boarding, Global Choice Events & Multi-Slot Saves
- **Estate Reputation (`0–999,999`) & 5 Prestige Tiers**: Grow Reputation through facilities, welfare, breeding, and show ribbons across 5 named tiers—*Local* (`0.95×`), *Established* (`1.15×`), *Renowned* (`1.35×`), *Premier* (`1.60×`), and *Legendary* (`1.90×`). Boarding contract fees lock to your Prestige Tier when signed.
- **Boarder Accountability & Estate Gazette**: Neglected boarders depart with a specific parting thought explaining why and a `-25` to `-40` Reputation penalty; early player cancellation applies `-15` Reputation (with confirmation). Browse every headline and alert in the filterable **Estate Gazette (`NEWS`)** modal.
- **Global Choice Events, Timed Clinic Buffs & Permanent Estate Charters**: Periodic decision popups offer Away Competition Invitationals, Charity Exhibitions, Rare Mustang Adoptions, discounted `★4` Staff, **25–28 day Vet & Training Clinic buffs**, and rare milestone **Permanent Estate Charters** (visible in the Estate Overview).
- **Competitions, 4 Scenarios × 10 Biomes & 5 Save Slots + Autosave**: Host competitions across 4 disciplines and 3 tiers, play 4 modes across 10 biomes with mobile touch controls, and persist estates across **5 named save slots** plus a dedicated **2-minute Autosave** that auto-loads your most recent estate on startup.

---

## Controls & Shortcuts

| Input | Action |
| --- | --- |
| `Right-drag` or `W A S D` | Pan camera |
| `Mouse Wheel` | Zoom in / out |
| `Q` / `E` | Rotate camera 90° around screen center |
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

# Run the Vitest unit & integration test suite (104 tests across 13 suites)
npm run test

# Build the static production bundle into dist/
npm run build

# Preview the production build locally
npm run preview
```

### Live Gameplay Trailer & Player Manual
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
    ├── render/                  # Isometric math, camera, WebGL2/PixiJS renderer, sprites & Web Audio SFX
    ├── sim/
    │   ├── config.ts            # Breeds, tools, Prestige Tiers, shoes, feed, staff, pricing & scenarios
    │   ├── types.ts             # Core simulation & world state interfaces
    │   ├── world/               # Tile grid, terrain slopes, barn/pasture/arena/trail/XC/track builders
    │   ├── entities/            # Coat genetics, horse AI, breeding/pasture dynamics, staff AI & guests
    │   ├── systems/             # Pathfinding, nutrition, maintenance, economy, competitions & worldEvents
    │   ├── persistence/         # Multi-slot save/load serializer & scenario definitions
    │   └── __tests__/           # Vitest unit & full-feature integration tests (104 tests)
    ├── trailer/                 # Showcase estate, procedural soundtrack & trailer director
    └── ui/                      # HUD, BuildToolbar, Inspector, News Gazette, Save Slots, World Events & Modals
```

---

## License

Licensed under the [MIT-0 (MIT No Attribution)](LICENSE) license.

## AI Disclosure

This project is AI generated

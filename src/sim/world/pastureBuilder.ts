import type { EdgeType, PastureFacility, Rotation, TileCoord, WorldState } from '../types';
import {
  getEdge,
  getEdgeDurability,
  getTileEdges,
  isEnclosureBarrier,
  isInBounds,
  isTileCliff,
} from './tileGrid';

const DIRS: [number, number, number][] = [
  [0, -1, 0], // North
  [1, 0, 1],  // East
  [0, 1, 2],  // South
  [-1, 0, 3], // West
];

/**
 * Returns the world-space [dx, dy] offset of a run-in shelter's open front bay
 * matching `drawTileObject` (`run_in_shed` / `run_in_shed_back`) and barn stalls:
 * 0 = South (+y), 1 = West (-x), 2 = North (-y), 3 = East (+x).
 */
export function getRunInEntranceOffset(facing: Rotation): [number, number] {
  if (facing === 0) return [0, 1];
  if (facing === 1) return [-1, 0];
  if (facing === 2) return [0, -1];
  return [1, 0];
}

function runInEntranceEdgeIdx(facing: Rotation): number {
  if (facing === 0) return 2; // South
  if (facing === 1) return 3; // West
  if (facing === 2) return 0; // North
  return 1; // East
}

function isRunInEntranceEdgePassable(edgeVal: EdgeType): boolean {
  return (
    edgeVal === 'none' ||
    edgeVal === 'pasture_gate' ||
    edgeVal === 'arena_gate' ||
    edgeVal === 'barn_door'
  );
}

/**
 * True if a run-in shelter at (x, y) with `facing` opens directly onto an unobstructed
 * outdoor tile across a passable edge (used for placement preview arrows & shelter validation).
 */
export function isRunInFrontClear(
  world: WorldState,
  x: number,
  y: number,
  facing: Rotation
): boolean {
  const [dx, dy] = getRunInEntranceOffset(facing);
  const ax = x + dx;
  const ay = y + dy;
  if (!isInBounds(ax, ay, world.size)) return false;
  const edges = getTileEdges(x, y);
  const frontEdge = getEdge(world, edges[runInEntranceEdgeIdx(facing)]);
  if (!isRunInEntranceEdgePassable(frontEdge)) return false;
  if (isTileCliff(world.heights, ax, ay)) return false;
  const frontTile = world.tiles[ay][ax];
  if (frontTile.surface === 'water' || frontTile.surface === 'barn_floor') return false;
  return frontTile.object === null || frontTile.object.type === 'flowers';
}

const MIN_PASTURE_TILES = 4;

/** Each Run-In Shelter comfortably covers up to 3 pastured horses. */
export const HORSES_PER_SHELTER = 3;

/** Each Hay Feeder comfortably serves up to 4 pastured horses without crowding. */
export const HORSES_PER_HAY_FEEDER = 4;

export function getRequiredPastureShelters(horseCount: number): number {
  return Math.max(1, Math.ceil(Math.max(1, horseCount) / HORSES_PER_SHELTER));
}

export function getRequiredPastureHayFeeders(horseCount: number): number {
  return Math.max(1, Math.ceil(Math.max(1, horseCount) / HORSES_PER_HAY_FEEDER));
}

export function getPastureShelterCoverage(shelterCount: number, horseCount: number): number {
  if (shelterCount <= 0) return 0;
  return Math.min(1, shelterCount / getRequiredPastureShelters(horseCount));
}

export function getPastureHayFeederCoverage(hayFeederCount: number, horseCount: number): number {
  if (hayFeederCount <= 0) return 0;
  return Math.min(1, hayFeederCount / getRequiredPastureHayFeeders(horseCount));
}

function isGrazableSurface(surface: string): boolean {
  return surface === 'grass' || surface === 'dirt';
}

/**
 * Flood-fill the tile grid blocked by fence/gate/barn-wall edges.
 * Any enclosed region (>= 4 tiles) that does not leak to the map border becomes a PastureFacility.
 */
export function recomputePastures(world: WorldState): PastureFacility[] {
  const { size, tiles } = world;
  const visited: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false)
  );
  const prevPastures = world.pastures;
  const usedPrevIds = new Set<string>();
  const detected: PastureFacility[] = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (visited[y][x] || !isGrazableSurface(tiles[y][x].surface)) continue;

      const comp: TileCoord[] = [];
      const compSet = new Set<string>();
      const queue: TileCoord[] = [{ x, y }];
      visited[y][x] = true;
      let touchesOpenBorder = false;

      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        compSet.add(`${cur.x},${cur.y}`);

        const edges = getTileEdges(cur.x, cur.y);
        for (const [dx, dy, eIdx] of DIRS) {
          const edgeVal = getEdge(world, edges[eIdx]);
          // Blocked by a fence, gate, or barn wall -> enclosure stays sealed on this side
          if (isEnclosureBarrier(edgeVal)) continue;

          const nx = cur.x + dx;
          const ny = cur.y + dy;
          if (!isInBounds(nx, ny, size)) {
            touchesOpenBorder = true;
            continue;
          }

          const neighborSurface = tiles[ny][nx].surface;
          // Water acts as a natural impassable boundary; paths/open barn floors leak out
          if (neighborSurface === 'water') {
            continue;
          }
          if (!isGrazableSurface(neighborSurface)) {
            touchesOpenBorder = true;
            continue;
          }

          if (!visited[ny][nx]) {
            visited[ny][nx] = true;
            queue.push({ x: nx, y: ny });
          }
        }
      }

      if (touchesOpenBorder || comp.length < MIN_PASTURE_TILES) continue;

      // Inspect perimeter fences/gates and interior pasture amenities
      let gateCount = 0;
      let waterTroughCount = 0;
      let autoWatererCount = 0;
      let hayFeederCount = 0;
      let shelterCount = 0;
      let blockedShelterCount = 0;
      let blockedFixtureCount = 0;
      const blockedTiles: TileCoord[] = [];
      let grassTiles = 0;
      let grazingHealthSum = 0;
      let manureSum = 0;
      let premiumFenceEdges = 0;
      let totalFenceEdges = 0;
      let brokenFenceCount = 0;
      let fenceIntegritySum = 0;
      const seenEdges = new Set<string>();
      const gateEntryTiles: TileCoord[] = [];
      const allOpenWalkableTiles: TileCoord[] = [];

      const isWalkablePastureTile = (tx: number, ty: number): boolean => {
        if (!compSet.has(`${tx},${ty}`)) return false;
        if (isTileCliff(world.heights, tx, ty)) return false;
        const t = tiles[ty][tx];
        if (t.surface === 'water') return false;
        return t.object === null || t.object.type === 'flowers';
      };

      for (const cell of comp) {
        const tile = tiles[cell.y][cell.x];
        if (tile.surface === 'grass') {
          grassTiles++;
          grazingHealthSum += tile.grazingHealth ?? 100;
        }
        manureSum += tile.manure ?? 0;

        const walkable = isWalkablePastureTile(cell.x, cell.y);
        if (walkable) allOpenWalkableTiles.push(cell);

        const edges = getTileEdges(cell.x, cell.y);
        let touchesGate = false;
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          const isExternal = !isInBounds(nx, ny, size) || !compSet.has(`${nx},${ny}`);
          if (!isExternal) continue;

          const ec = edges[eIdx];
          const key = `${ec.orientation}:${ec.x},${ec.y}`;
          const eVal: EdgeType = getEdge(world, ec);
          if (eVal === 'pasture_gate') touchesGate = true;
          if (seenEdges.has(key)) continue;
          seenEdges.add(key);

          if (
            eVal === 'pasture_gate' ||
            eVal === 'fence_white' ||
            eVal === 'fence_stone' ||
            eVal === 'fence_wood'
          ) {
            const dur = getEdgeDurability(world, ec);
            fenceIntegritySum += dur;
            if (dur <= 0) brokenFenceCount++;
          }
          if (eVal === 'pasture_gate') {
            gateCount++;
            totalFenceEdges++;
          } else if (eVal === 'fence_white' || eVal === 'fence_stone') {
            premiumFenceEdges++;
            totalFenceEdges++;
          } else if (eVal === 'fence_wood') {
            totalFenceEdges++;
          }
        }
        if (touchesGate && walkable) {
          gateEntryTiles.push(cell);
        }
      }

      // Require at least some actual fencing around it (not purely encircled by ponds)
      if (totalFenceEdges === 0) continue;

      // Flood-fill open walkable pasture tiles reachable from Pasture Gates (or open interior if no gate yet)
      const reachableOpenKeys = new Set<string>();
      const openQueue: TileCoord[] = [];
      const seedTiles =
        gateCount > 0
          ? gateEntryTiles
          : allOpenWalkableTiles.length > 0
            ? [allOpenWalkableTiles[0]]
            : [];
      for (const s of seedTiles) {
        const k = `${s.x},${s.y}`;
        if (!reachableOpenKeys.has(k)) {
          reachableOpenKeys.add(k);
          openQueue.push(s);
        }
      }
      while (openQueue.length > 0) {
        const cur = openQueue.shift()!;
        const edges = getTileEdges(cur.x, cur.y);
        for (const [dx, dy, eIdx] of DIRS) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          const nk = `${nx},${ny}`;
          if (reachableOpenKeys.has(nk) || !isWalkablePastureTile(nx, ny)) continue;
          if (!isRunInEntranceEdgePassable(getEdge(world, edges[eIdx]))) continue;
          reachableOpenKeys.add(nk);
          openQueue.push({ x: nx, y: ny });
        }
      }

      // Evaluate reachability for pasture amenities:
      // - Hay feeders, water troughs, and auto-waterers require at least 1 adjacent reachable empty tile
      // - Run-in shelters require their open directional front tile to be empty and reachable
      for (const cell of comp) {
        const obj = tiles[cell.y][cell.x].object;
        if (!obj) continue;
        if (
          obj.type === 'water_trough' ||
          obj.type === 'auto_waterer' ||
          obj.type === 'hay_feeder'
        ) {
          const edges = getTileEdges(cell.x, cell.y);
          let hasAdjOpen = false;
          for (const [dx, dy, eIdx] of DIRS) {
            const nx = cell.x + dx;
            const ny = cell.y + dy;
            if (
              isRunInEntranceEdgePassable(getEdge(world, edges[eIdx])) &&
              reachableOpenKeys.has(`${nx},${ny}`)
            ) {
              hasAdjOpen = true;
              break;
            }
          }
          if (hasAdjOpen) {
            if (obj.type === 'water_trough') waterTroughCount++;
            else if (obj.type === 'auto_waterer') {
              waterTroughCount++;
              autoWatererCount++;
            } else if (obj.type === 'hay_feeder') hayFeederCount++;
          } else {
            blockedFixtureCount++;
            blockedTiles.push({ x: cell.x, y: cell.y });
          }
        } else if (obj.type === 'run_in_shed') {
          const sFacing = (obj.facing ?? 0) as Rotation;
          const [sdx, sdy] = getRunInEntranceOffset(sFacing);
          const fx = cell.x + sdx;
          const fy = cell.y + sdy;
          if (
            reachableOpenKeys.has(`${fx},${fy}`) &&
            isRunInFrontClear(world, cell.x, cell.y, sFacing)
          ) {
            shelterCount++;
          } else {
            blockedShelterCount++;
            blockedTiles.push({ x: cell.x, y: cell.y });
          }
        }
      }

      const tileCount = comp.length;
      const grassRatio = grassTiles / tileCount;
      const avgGrazingHealth = grassTiles > 0 ? grazingHealthSum / grassTiles : 60;
      const avgManure = Math.round(manureSum / tileCount);
      const avgFenceIntegrity = Math.round(fenceIntegritySum / totalFenceEdges);
      const capacity = Math.max(1, Math.floor(tileCount / 4));
      const fenceBonus =
        totalFenceEdges > 0 && premiumFenceEdges / totalFenceEdges >= 0.5 ? 10 : 5;

      let matchedPrev: PastureFacility | undefined;
      for (const prev of prevPastures) {
        if (usedPrevIds.has(prev.id)) continue;
        if (prev.tiles.some((pt) => compSet.has(`${pt.x},${pt.y}`))) {
          matchedPrev = prev;
          usedPrevIds.add(prev.id);
          break;
        }
      }

      const id = matchedPrev ? matchedPrev.id : `pasture_${world.nextId++}`;
      const name = matchedPrev
        ? matchedPrev.name
        : `Meadow Pasture #${detected.length + 1}`;

      const assignedHorses = (world.horses ?? []).filter(
        (h) => h.assignedPastureId === id
      ).length;
      const requiredShelters = getRequiredPastureShelters(assignedHorses);
      const requiredFeeders = getRequiredPastureHayFeeders(assignedHorses);
      const shelterCoverage = getPastureShelterCoverage(shelterCount, assignedHorses);
      const feederCoverage = getPastureHayFeederCoverage(hayFeederCount, assignedHorses);

      const grassQuality = Math.max(
        5,
        Math.min(
          100,
          Math.round(
            grassRatio * (avgGrazingHealth * 0.85) +
              Math.round(15 * feederCoverage) -
              avgManure * 0.35
          )
        )
      );
      const space = Math.min(100, Math.round(30 + tileCount * 3.5));
      const safety = Math.max(
        5,
        Math.min(
          100,
          60 +
            fenceBonus +
            (waterTroughCount > 0 ? 15 : 0) +
            (autoWatererCount > 0 ? 5 : 0) +
            Math.round(10 * shelterCoverage) -
            (gateCount === 0 ? 20 : 0) -
            brokenFenceCount * 28 -
            (avgFenceIntegrity < 50 ? 12 : 0)
        )
      );

      const warnings: string[] = [];
      if (brokenFenceCount > 0) {
        warnings.push(
          `${brokenFenceCount} broken fence(s)! Send a Groundskeeper or click Quick Repair.`
        );
      } else if (avgFenceIntegrity < 55) {
        warnings.push('Fences are wearing down — assign a Groundskeeper to maintain them.');
      }
      if (gateCount === 0) {
        warnings.push('Add a Pasture Gate so horses and staff can enter.');
      }
      if (waterTroughCount === 0) {
        warnings.push('Place a Water Trough or Heated Auto-Waterer inside.');
      }
      if (avgManure > 45) {
        warnings.push('Manure buildup — send a Groundskeeper to harrow this pasture.');
      }
      if (avgGrazingHealth < 55) {
        warnings.push('Heavily grazed turf — rest this pasture or harrow to regrow grass.');
      }
      if (blockedShelterCount > 0) {
        warnings.push(
          `${blockedShelterCount} run-in shelter${blockedShelterCount > 1 ? 's' : ''} blocked — leave an open pasture tile in front of each shelter entrance (press T to rotate).`
        );
      }
      if (blockedFixtureCount > 0) {
        warnings.push(
          `${blockedFixtureCount} pasture fixture${blockedFixtureCount > 1 ? 's' : ''} blocked — leave at least one empty reachable tile next to each hay feeder or waterer.`
        );
      }
      if (shelterCount === 0) {
        warnings.push(
          `Tip: Add a Run-In Shelter for shade and rain protection (1 per ${HORSES_PER_SHELTER} horses).`
        );
      } else if (assignedHorses > 0 && shelterCount < requiredShelters) {
        const missing = requiredShelters - shelterCount;
        warnings.push(
          `Crowded shelter (${assignedHorses} horses): add ${missing} more Run-In Shelter${missing === 1 ? '' : 's'} (1 per ${HORSES_PER_SHELTER} horses).`
        );
      }
      if (assignedHorses > HORSES_PER_HAY_FEEDER && hayFeederCount < requiredFeeders) {
        const missing = requiredFeeders - hayFeederCount;
        warnings.push(
          hayFeederCount === 0
            ? `Large herd (${assignedHorses} horses): add ${requiredFeeders} Hay Feeders (1 per ${HORSES_PER_HAY_FEEDER} horses) for full forage coverage.`
            : `Crowded hay feeder (${assignedHorses} horses): add ${missing} more Hay Feeder${missing === 1 ? '' : 's'} (1 per ${HORSES_PER_HAY_FEEDER} horses).`
        );
      }

      const pastureHorses = (world.horses ?? []).filter((h) => h.assignedPastureId === id);
      const hasAdultStallion = pastureHorses.some((h) => h.sex === 'stallion' && h.ageYears >= 3);
      const hasAdultMare = pastureHorses.some((h) => h.sex === 'mare' && h.ageYears >= 3);
      if (hasAdultStallion && hasAdultMare) {
        warnings.push(
          '⚠️ Stallion & Mare sharing pasture! High risk of accidental breeding, vet bills, scuffle injuries & fence damage — separate or geld the stallion.'
        );
      }
      const hotCount = pastureHorses.filter((h) => h.effectiveTemperament < 42).length;
      if (hotCount > 0 && pastureHorses.length > 1) {
        warnings.push(
          `⚠️ ${hotCount} hot-tempered horse${hotCount > 1 ? 's' : ''} in this pasture increases injury risk for pasture mates — reduce grain or add Calming supplement.`
        );
      }

      detected.push({
        id,
        name,
        tiles: comp,
        tileCount,
        capacity,
        gateCount,
        waterTroughCount,
        hayFeederCount,
        shelterCount,
        blockedShelterCount,
        blockedFixtureCount,
        blockedTiles,
        grassRatio,
        brokenFenceCount,
        avgFenceIntegrity,
        avgManure,
        allowGuestTreats: matchedPrev ? matchedPrev.allowGuestTreats : true,
        ratings: { grassQuality, space, safety },
        warnings,
      });
    }
  }

  world.pastures = detected;
  return detected;
}

export function findPastureAtTile(
  world: WorldState,
  x: number,
  y: number
): PastureFacility | null {
  for (const pasture of world.pastures) {
    if (pasture.tiles.some((t) => t.x === x && t.y === y)) return pasture;
  }
  return null;
}

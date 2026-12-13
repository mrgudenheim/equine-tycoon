import type {
  ActionResult,
  PlacedTrackPiece,
  RaceTrackCourse,
  Rotation,
  TileCoord,
  TrackPieceType,
  WorldState,
} from '../types';
import { isGrandstandAccessible } from './accessRules';
import { pushNews, recomputeEstateRating } from './buildActions';
import { isInBounds, isTileFlat } from './tileGrid';

/** Heading vectors: 0=North(0,-1), 1=East(+1,0), 2=South(0,+1), 3=West(-1,0) */
export const HEADING_VEC: Record<Rotation, [number, number]> = {
  0: [0, -1],
  1: [1, 0],
  2: [0, 1],
  3: [-1, 0],
};

export const TRACK_PIECE_DEFS: Record<
  TrackPieceType,
  { label: string; icon: string; cost: number; desc: string }
> = {
  start_gate: {
    label: 'Starting Gate',
    icon: '🚦',
    cost: 220,
    desc: 'Mechanical racing starting stalls anchoring the track.',
  },
  straight: {
    label: 'Straight',
    icon: '⬆️',
    cost: 70,
    desc: '1-tile straightaway for top gallop speeds.',
  },
  curve_gentle_left: {
    label: 'Wide Left',
    icon: '↖️',
    cost: 120,
    desc: 'Sweeping 2-tile left turn — preserves speed & high safety!',
  },
  curve_gentle_right: {
    label: 'Wide Right',
    icon: '↗️',
    cost: 120,
    desc: 'Sweeping 2-tile right turn — preserves speed & high safety!',
  },
  curve_sharp_left: {
    label: 'Sharp Left',
    icon: '↩️',
    cost: 90,
    desc: 'Compact 1-tile 90° left turn — saves space, lowers safety slightly.',
  },
  curve_sharp_right: {
    label: 'Sharp Right',
    icon: '↪️',
    cost: 90,
    desc: 'Compact 1-tile 90° right turn — saves space, lowers safety slightly.',
  },
  finish_line: {
    label: 'Finish Arch',
    icon: '🏁',
    cost: 130,
    desc: 'Checkered photo-finish straightaway — boosts Prestige!',
  },
};

function round1(v: number): number {
  return Math.max(0.5, Math.min(10, Math.round(v * 10) / 10));
}

/**
 * Compute occupied tiles, exit tile, and exit heading for placing `type` at `(x, y, heading)`.
 */
export function computeTrackPieceGeometry(
  type: TrackPieceType,
  x: number,
  y: number,
  heading: Rotation
): PlacedTrackPiece {
  const [dx, dy] = HEADING_VEC[heading];
  if (type === 'start_gate' || type === 'straight' || type === 'finish_line') {
    return {
      type,
      x,
      y,
      heading,
      exitX: x + dx,
      exitY: y + dy,
      exitHeading: heading,
      tiles: [{ x, y }],
    };
  }
  if (type === 'curve_sharp_right' || type === 'curve_sharp_left') {
    const exitHeading = ((heading + (type === 'curve_sharp_right' ? 1 : 3)) % 4) as Rotation;
    const [ex, ey] = HEADING_VEC[exitHeading];
    return {
      type,
      x,
      y,
      heading,
      exitX: x + ex,
      exitY: y + ey,
      exitHeading,
      tiles: [{ x, y }],
    };
  }

  // Sweeping 2x2 corner elbow (occupies entry tile, corner tile, and exit-bend tile)
  const exitHeading = ((heading + (type === 'curve_gentle_right' ? 1 : 3)) % 4) as Rotation;
  const [ex, ey] = HEADING_VEC[exitHeading];
  const t0: TileCoord = { x, y };
  const t1: TileCoord = { x: x + dx, y: y + dy };
  const t2: TileCoord = { x: x + dx + ex, y: y + dy + ey };
  return {
    type,
    x,
    y,
    heading,
    exitX: t2.x + ex,
    exitY: t2.y + ey,
    exitHeading,
    tiles: [t0, t1, t2],
  };
}

export function getNextTrackCursor(track: RaceTrackCourse): {
  x: number;
  y: number;
  heading: Rotation;
} {
  const last = track.pieces[track.pieces.length - 1];
  return { x: last.exitX, y: last.exitY, heading: last.exitHeading };
}

function tileOccupiedByAnyTrack(
  world: WorldState,
  x: number,
  y: number,
  allowStartOfTrackId?: string
): boolean {
  for (const track of world.raceTracks ?? []) {
    for (let i = 0; i < track.pieces.length; i++) {
      const p = track.pieces[i];
      if (allowStartOfTrackId === track.id && i === 0) continue;
      if (p.tiles.some((t) => t.x === x && t.y === y)) return true;
    }
  }
  return false;
}

export function canPlaceTrackStart(world: WorldState, x: number, y: number): ActionResult {
  const cost = TRACK_PIECE_DEFS.start_gate.cost;
  if (!isInBounds(x, y, world.size)) return { ok: false, cost, reason: 'Out of bounds' };
  const tile = world.tiles[y][x];
  if (tile.surface === 'water' || tile.surface === 'barn_floor' || tile.object !== null) {
    return { ok: false, cost, reason: 'Needs open ground for Starting Gate' };
  }
  if (!isTileFlat(world.heights, x, y)) {
    return { ok: false, cost, reason: 'Race Track requires flat terrain' };
  }
  if (tileOccupiedByAnyTrack(world, x, y)) {
    return { ok: false, cost, reason: 'Tile already part of a Race Track' };
  }
  if (world.cash < cost) return { ok: false, cost, reason: 'Insufficient funds' };
  return { ok: true, cost };
}

export function createRaceTrack(
  world: WorldState,
  x: number,
  y: number,
  heading: Rotation,
  footing: 'dirt' | 'turf'
): { result: ActionResult; track?: RaceTrackCourse } {
  const check = canPlaceTrackStart(world, x, y);
  if (!check.ok) return { result: check };

  world.cash -= check.cost;
  const startPiece = computeTrackPieceGeometry('start_gate', x, y, heading);
  const surface = footing === 'turf' ? 'track_turf' : 'track_dirt';
  world.tiles[y][x].surface = surface;
  world.tiles[y][x].footingQuality = 100;

  const track: RaceTrackCourse = {
    id: `track_${world.nextId++}`,
    name: `${footing === 'turf' ? 'Emerald Turf' : 'Derby Downs'} Track #${(world.raceTracks?.length ?? 0) + 1}`,
    footing,
    pieces: [startPiece],
    isClosedCircuit: false,
    hasFinishLine: false,
    linkedGrandstands: 0,
    avgFootingQuality: 100,
    ratings: { thrill: 1.5, prestige: 2.0, spectatorAppeal: 1.5, safety: 8.0 },
    testRideActive: false,
    warnings: ['Add track pieces and loop back into the Starting Gate to complete the circuit!'],
  };

  if (!world.raceTracks) world.raceTracks = [];
  world.raceTracks.push(track);
  recomputeRaceTrackRatings(world);
  pushNews(world, `Started constructing ${track.name}!`, 'info');
  return { result: check, track };
}

export function canAddTrackPiece(
  world: WorldState,
  trackId: string,
  pieceType: TrackPieceType
): ActionResult {
  const track = world.raceTracks?.find((t) => t.id === trackId);
  if (!track) return { ok: false, cost: 0, reason: 'Track not found' };
  if (track.isClosedCircuit) {
    return { ok: false, cost: 0, reason: 'Circuit is already complete!' };
  }
  if (pieceType === 'start_gate') {
    return { ok: false, cost: 0, reason: 'Track already has a Starting Gate' };
  }

  const cost = TRACK_PIECE_DEFS[pieceType].cost;
  if (world.cash < cost) return { ok: false, cost, reason: 'Insufficient funds' };

  const cursor = getNextTrackCursor(track);
  const geom = computeTrackPieceGeometry(pieceType, cursor.x, cursor.y, cursor.heading);
  const start = track.pieces[0];

  for (const c of geom.tiles) {
    if (!isInBounds(c.x, c.y, world.size)) {
      return { ok: false, cost, reason: 'Track piece goes out of bounds' };
    }
    // Cannot overlap start_gate tile itself — the piece BEFORE start_gate exits into start_gate!
    if (c.x === start.x && c.y === start.y) {
      return { ok: false, cost, reason: 'Cannot overlap Starting Gate tile' };
    }
    const tile = world.tiles[c.y][c.x];
    if (tile.surface === 'water' || tile.surface === 'barn_floor' || tile.object !== null) {
      return { ok: false, cost, reason: 'Blocked by water, barn, or obstacle' };
    }
    if (!isTileFlat(world.heights, c.x, c.y)) {
      return { ok: false, cost, reason: 'Track piece requires flat ground' };
    }
    if (tileOccupiedByAnyTrack(world, c.x, c.y)) {
      return { ok: false, cost, reason: 'Track piece intersects existing track' };
    }
  }

  return { ok: true, cost };
}

export function addTrackPiece(
  world: WorldState,
  trackId: string,
  pieceType: TrackPieceType
): ActionResult {
  const check = canAddTrackPiece(world, trackId, pieceType);
  if (!check.ok) return check;
  const track = world.raceTracks.find((t) => t.id === trackId)!;
  const cursor = getNextTrackCursor(track);
  const geom = computeTrackPieceGeometry(pieceType, cursor.x, cursor.y, cursor.heading);
  const surface = track.footing === 'turf' ? 'track_turf' : 'track_dirt';

  world.cash -= check.cost;
  for (const c of geom.tiles) {
    world.tiles[c.y][c.x].surface = surface;
    world.tiles[c.y][c.x].footingQuality = 100;
  }
  track.pieces.push(geom);

  // Check if the exit seamlessly connects back into the Starting Gate with matching heading!
  const start = track.pieces[0];
  if (
    track.pieces.length >= 4 &&
    geom.exitX === start.x &&
    geom.exitY === start.y &&
    geom.exitHeading === start.heading
  ) {
    track.isClosedCircuit = true;
    track.testRideActive = true; // Auto-launch thrilling test gallop on completion!
    pushNews(
      world,
      `Completed closed circuit ${track.name} (${track.pieces.length} pieces)! Test gallop started!`,
      'good'
    );
  }

  recomputeRaceTrackRatings(world);
  recomputeEstateRating(world);
  return check;
}

export function undoLastTrackPiece(world: WorldState, trackId: string): ActionResult {
  const track = world.raceTracks?.find((t) => t.id === trackId);
  if (!track) return { ok: false, cost: 0, reason: 'Track not found' };
  if (track.pieces.length <= 1) {
    return { ok: false, cost: 0, reason: 'Use Delete Track to remove the Starting Gate' };
  }
  const popped = track.pieces.pop()!;
  for (const c of popped.tiles) {
    world.tiles[c.y][c.x].surface = 'grass';
  }
  const refund = Math.round(TRACK_PIECE_DEFS[popped.type].cost * 0.8);
  world.cash += refund;
  track.isClosedCircuit = false;
  track.testRideActive = false;
  recomputeRaceTrackRatings(world);
  recomputeEstateRating(world);
  return { ok: true, cost: -refund };
}

export function deleteRaceTrack(world: WorldState, trackId: string): ActionResult {
  const idx = world.raceTracks?.findIndex((t) => t.id === trackId) ?? -1;
  if (idx === -1) return { ok: false, cost: 0, reason: 'Track not found' };
  const [removed] = world.raceTracks.splice(idx, 1);
  let refund = 0;
  for (const p of removed.pieces) {
    refund += Math.round(TRACK_PIECE_DEFS[p.type].cost * 0.65);
    for (const c of p.tiles) {
      if (isInBounds(c.x, c.y, world.size)) {
        world.tiles[c.y][c.x].surface = 'grass';
      }
    }
  }
  world.cash += refund;
  recomputeEstateRating(world);
  pushNews(world, `Demolished ${removed.name} (+$${refund} salvage).`, 'info');
  return { ok: true, cost: -refund };
}

export function recomputeRaceTrackRatings(world: WorldState): void {
  for (const track of world.raceTracks ?? []) {
    const allTiles: TileCoord[] = [];
    let straightCount = 0;
    let wideCurveCount = 0;
    let sharpCurveCount = 0;
    let hasFinishLine = false;
    let footingSum = 0;

    for (const p of track.pieces) {
      if (p.type === 'straight' || p.type === 'finish_line' || p.type === 'start_gate') {
        straightCount++;
      }
      if (p.type === 'curve_gentle_left' || p.type === 'curve_gentle_right') {
        wideCurveCount++;
      }
      if (p.type === 'curve_sharp_left' || p.type === 'curve_sharp_right') {
        sharpCurveCount++;
      }
      if (p.type === 'finish_line') hasFinishLine = true;
      for (const c of p.tiles) {
        allTiles.push(c);
        footingSum += world.tiles[c.y]?.[c.x]?.footingQuality ?? 100;
      }
    }

    // Count nearby accessible Grandstands within 4 tiles (deduplicating 2x1 partner tiles by origin)
    let grandstands = 0;
    const seenGrandstands = new Set<string>();
    for (let y = 0; y < world.size; y++) {
      for (let x = 0; x < world.size; x++) {
        const obj = world.tiles[y][x].object;
        if (obj?.type !== 'grandstand') continue;
        const origin = obj.partOf ?? { x, y };
        const key = `${origin.x},${origin.y}`;
        if (seenGrandstands.has(key)) continue;
        const originObj = world.tiles[origin.y]?.[origin.x]?.object;
        const gFacing = (originObj?.facing ?? obj.facing ?? 0) as Rotation;
        if (!isGrandstandAccessible(world, origin.x, origin.y, gFacing)) continue;
        if (allTiles.some((t) => Math.abs(t.x - x) + Math.abs(t.y - y) <= 4)) {
          seenGrandstands.add(key);
          grandstands++;
        }
      }
    }

    const avgFooting = allTiles.length > 0 ? Math.round(footingSum / allTiles.length) : 100;
    track.hasFinishLine = hasFinishLine;
    track.linkedGrandstands = grandstands;
    track.avgFootingQuality = avgFooting;

    const totalLen = allTiles.length;
    const thrill = round1(
      (track.isClosedCircuit ? 3.5 : 1.5) +
        Math.min(3.0, straightCount * 0.28) +
        Math.min(2.0, wideCurveCount * 0.5) +
        Math.min(1.5, totalLen * 0.06)
    );
    const prestige = round1(
      2.8 +
        (track.isClosedCircuit ? 2.2 : 0) +
        (hasFinishLine ? 1.4 : 0) +
        (track.footing === 'turf' ? 1.0 : 0.6) +
        Math.min(2.0, grandstands * 0.85)
    );
    const spectatorAppeal = round1(
      2.2 +
        Math.min(4.8, grandstands * 1.65) +
        (hasFinishLine ? 1.0 : 0) +
        (track.isClosedCircuit ? 1.4 : 0)
    );
    const safety = round1(
      7.4 +
        (avgFooting / 100) * 1.5 +
        Math.min(1.0, wideCurveCount * 0.25) -
        sharpCurveCount * 0.75 -
        (track.isClosedCircuit ? 0 : 1.5)
    );

    const warnings: string[] = [];
    if (!track.isClosedCircuit) {
      warnings.push('Connect pieces back to the Starting Gate (matching entry direction) to complete the oval!');
    }
    if (!hasFinishLine) {
      warnings.push('Tip: Include a Finish Arch piece for +1.4 Prestige!');
    }
    if (grandstands === 0) {
      warnings.push('Place Spectator Grandstands beside the track to boost Spectator Appeal!');
    }
    if (sharpCurveCount >= 3) {
      warnings.push('Many sharp turns reduce safety — use Wide Left/Right turns for safer high-speed gallops.');
    }
    if (avgFooting < 65) {
      warnings.push('Track footing is rutted — assign a Groundskeeper to drag the track!');
    }

    track.ratings = { thrill, prestige, spectatorAppeal, safety };
    track.warnings = warnings;
  }
}

export function findRaceTrackAtTile(world: WorldState, x: number, y: number): RaceTrackCourse | null {
  for (const track of world.raceTracks ?? []) {
    if (track.pieces.some((p) => p.tiles.some((c) => c.x === x && c.y === y))) {
      return track;
    }
  }
  return null;
}

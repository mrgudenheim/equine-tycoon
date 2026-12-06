import { STAFF_ROLE_DEFS } from '../sim/config';
import type { Guest, Horse, Rotation, StaffMember, TestRider, WorldState } from '../sim/types';
import { vertexToIso, type ScreenPoint } from './isoMath';

/**
 * Project a continuous world coordinate (wx, wy) in [0..size] to isometric screen pixels,
 * bilinearly interpolating terrain elevation smoothly across slopes.
 */
export function entityPosToIso(
  wx: number,
  wy: number,
  world: WorldState,
  rotation: Rotation
): ScreenPoint {
  const { size, heights } = world;
  const cx = Math.max(0, Math.min(size - 0.001, wx));
  const cy = Math.max(0, Math.min(size - 0.001, wy));
  const tx = Math.floor(cx);
  const ty = Math.floor(cy);
  const fx = cx - tx;
  const fy = cy - ty;

  const h00 = heights[ty][tx];
  const h10 = heights[ty][tx + 1];
  const h01 = heights[ty + 1][tx];
  const h11 = heights[ty + 1][tx + 1];
  const z =
    h00 * (1 - fx) * (1 - fy) +
    h10 * fx * (1 - fy) +
    h01 * (1 - fx) * fy +
    h11 * fx * fy;

  return vertexToIso(cx, cy, z, rotation, size);
}

/**
 * Draw a crisp procedural isometric horse with genetics (coat color, mane/tail, dapples,
 * pinto patches, facial blaze, socks) and smooth gait/grazing animations.
 */
export function drawHorseSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  horse: Horse,
  cameraRotation: Rotation,
  isSelected: boolean,
  scale = 1
): void {
  const { appearance, gait, animPhase } = horse;
  // Screen-relative facing: right (+1) or left (-1)
  const viewFacing = ((horse.facing - cameraRotation) % 4 + 4) % 4;
  const flipX = viewFacing === 3 || viewFacing === 0 ? -1 : 1;

  const stride =
    gait === 'trot'
      ? Math.sin(animPhase) * 4.5
      : gait === 'walk'
        ? Math.sin(animPhase) * 2.8
        : 0;
  const bounce =
    gait === 'trot'
      ? Math.abs(Math.sin(animPhase)) * -2.2
      : gait === 'walk'
        ? Math.abs(Math.sin(animPhase)) * -1.0
        : Math.sin(animPhase) * 0.35;
  const grazing = gait === 'graze';

  const effectiveScale =
    horse.lifeStage === 'foal'
      ? scale * 0.72
      : horse.lifeStage === 'yearling'
        ? scale * 0.86
        : scale;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(effectiveScale, effectiveScale);

  // Selection ring
  if (isSelected) {
    ctx.strokeStyle = '#ffe552';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 1, 14, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(15, 25, 10, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 1, 11, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(flipX, 1);
  ctx.translate(0, bounce);

  // Legs (back pair darker, front pair bodyHex, optional white socks!)
  const legDefs: [number, number, boolean][] = [
    [-7, -stride, false],
    [5, stride, false],
    [-4, stride, true],
    [7, -stride, true],
  ];
  legDefs.forEach(([lx, swing, isNear], idx) => {
    const hasSock = idx < appearance.socks;
    ctx.strokeStyle = isNear ? appearance.bodyHex : appearance.muzzleHex;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx, -10);
    ctx.lineTo(lx + swing * 0.65, -1);
    ctx.stroke();

    if (hasSock) {
      ctx.strokeStyle = '#f5f5f2';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(lx + swing * 0.4, -4.5);
      ctx.lineTo(lx + swing * 0.65, -1);
      ctx.stroke();
    }
    // Hoof
    ctx.fillStyle = '#241e1b';
    ctx.fillRect(lx + swing * 0.65 - 1.5, -1.5, 3, 2);
  });

  // Flowing tail
  const tailSway = Math.sin(animPhase * 0.7) * 1.6;
  ctx.strokeStyle = appearance.maneHex;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, -14);
  ctx.quadraticCurveTo(-15, -11, -14 + tailSway, -4);
  ctx.stroke();

  // Barrel / body
  ctx.fillStyle = appearance.bodyHex;
  ctx.beginPath();
  ctx.ellipse(0, -13, 10.5, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 14, 10, 0.45)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Pinto white patches
  if (appearance.hasPinto) {
    ctx.fillStyle = '#f7f6f2';
    ctx.beginPath();
    ctx.ellipse(-2, -13, 4.5, 4.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(4.5, -11, 2.8, 2.4, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dapples for gray horses
  if (appearance.hasDapples) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.arc(-4, -14, 1.8, 0, Math.PI * 2);
    ctx.arc(0, -12, 1.5, 0, Math.PI * 2);
    ctx.arc(-7, -12, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Neck & Head (lowered smoothly when grazing!)
  const neckTipX = grazing ? 15 : 11;
  const neckTipY = grazing ? -5 : -22;
  const headTipX = grazing ? 18 : 16.5;
  const headTipY = grazing ? -1 : -19.5;

  // Neck
  ctx.strokeStyle = appearance.bodyHex;
  ctx.lineWidth = 5.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6.5, -14);
  ctx.lineTo(neckTipX, neckTipY);
  ctx.stroke();

  // Mane along crest of neck
  ctx.strokeStyle = appearance.maneHex;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(5.5, -16.5);
  ctx.lineTo(neckTipX - 1.5, neckTipY - 1.5);
  ctx.stroke();

  // Head & muzzle
  ctx.strokeStyle = appearance.bodyHex;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(neckTipX, neckTipY);
  ctx.lineTo(headTipX, headTipY);
  ctx.stroke();

  // Facial blaze
  if (appearance.hasBlaze) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(neckTipX + 1.2, neckTipY + 0.2);
    ctx.lineTo(headTipX - 0.4, headTipY - 0.2);
    ctx.stroke();
  }

  // Ears
  ctx.fillStyle = appearance.bodyHex;
  ctx.beginPath();
  ctx.moveTo(neckTipX - 1.5, neckTipY - 1);
  ctx.lineTo(neckTipX - 0.5, neckTipY - 5);
  ctx.lineTo(neckTipX + 1.2, neckTipY - 1.5);
  ctx.closePath();
  ctx.fill();

  // Eye dot
  ctx.fillStyle = '#141210';
  ctx.beginPath();
  ctx.arc(neckTipX + 1.6, neckTipY - 0.3, 0.9, 0, Math.PI * 2);
  ctx.fill();

  // Halter & brass snap ring when being led by a Stablehand or Trainer
  if (horse.leadByStaffId) {
    ctx.strokeStyle = '#9e2b2b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(neckTipX + 0.5, neckTipY - 1.5);
    ctx.lineTo(headTipX - 0.6, headTipY + 0.4);
    ctx.moveTo(headTipX - 1.6, headTipY - 1.2);
    ctx.lineTo(headTipX - 0.5, headTipY + 1.8);
    ctx.stroke();

    ctx.fillStyle = '#f2cc59';
    ctx.beginPath();
    ctx.arc(headTipX - 0.5, headTipY + 1.8, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Floating status alert icon if horse needs attention or is on stall rest (unflipped!)
  if (scale === 1) {
    let alertIcon: string | null = null;
    if (horse.condition !== 'healthy') alertIcon = '🩹';
    else if ((horse.restDaysRemaining ?? 0) > 0) alertIcon = '🛌';
    else if (horse.needs.hunger < 32 || horse.needs.thirst < 32) alertIcon = '🌾';
    else if (horse.needs.hooves < 32) alertIcon = '🔨';

    if (alertIcon) {
      ctx.save();
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(alertIcon, sx, sy - 29);
      ctx.restore();
    }
  }
}

/**
 * Draw a braided leather lead rope connecting a Stablehand or Trainer's hand to a horse's halter.
 */
export function drawLeadRope(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  staff: StaffMember,
  horse: Horse,
  rot: Rotation
): void {
  const sPt = entityPosToIso(staff.x, staff.y, world, rot);
  const hPt = entityPosToIso(horse.x, horse.y, world, rot);

  const handX = sPt.sx;
  const handY = sPt.sy - 10;
  const dx = handX - hPt.sx;
  const dy = handY - hPt.sy;
  const dist = Math.hypot(dx, dy) || 1;
  const scale = horse.lifeStage === 'foal' ? 0.72 : 1;
  const halterX = hPt.sx + (dx / dist) * (8 * scale);
  const halterY = hPt.sy - 16.5 * scale;

  const midX = (handX + halterX) / 2;
  const sag = Math.min(7, Math.max(2.5, dist * 0.14));
  const midY = (handY + halterY) / 2 + sag;

  ctx.save();
  ctx.lineCap = 'round';
  // Shadow/dark leather core
  ctx.strokeStyle = '#5c3317';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(handX, handY);
  ctx.quadraticCurveTo(midX, midY, halterX, halterY);
  ctx.stroke();

  // Warm braided highlight
  ctx.strokeStyle = '#d9ad6c';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(handX, handY - 0.4);
  ctx.quadraticCurveTo(midX, midY - 0.4, halterX, halterY - 0.4);
  ctx.stroke();

  // Brass clip at halter
  ctx.fillStyle = '#f2cc59';
  ctx.beginPath();
  ctx.arc(halterX, halterY, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw an isometric staff worker with role uniform and live task progress bar.
 */
export function drawStaffSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  member: StaffMember,
  isSelected: boolean,
  hasTractor = false
): void {
  const def = STAFF_ROLE_DEFS[member.role];
  const walking = member.path.length > 0;
  const stride = walking ? Math.sin(member.animPhase) * 2.6 : 0;
  const ridingMower =
    hasTractor &&
    member.role === 'groundskeeper' &&
    member.currentTask &&
    (member.currentTask.kind === 'mow_grass' ||
      member.currentTask.kind === 'harrow_pasture' ||
      member.currentTask.kind === 'drag_footing');

  ctx.save();
  ctx.translate(sx, sy);

  if (isSelected) {
    ctx.strokeStyle = member.zoneColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 1, 10, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 1, ridingMower ? 11 : 7, ridingMower ? 5 : 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (ridingMower) {
    // Mini green utility tractor / mower chassis underneath groundskeeper!
    ctx.fillStyle = '#2f8a39';
    ctx.strokeStyle = '#19451e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-9, -9, 18, 8, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f2c938';
    ctx.beginPath();
    ctx.arc(-6, -1, 3, 0, Math.PI * 2);
    ctx.arc(6, -1, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(0, -5);
  }

  // Legs
  ctx.strokeStyle = '#333b45';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2, -7);
  ctx.lineTo(-2 - stride, -1);
  ctx.moveTo(2, -7);
  ctx.lineTo(2 + stride, -1);
  ctx.stroke();

  // Torso / role uniform
  ctx.fillStyle = def.shirtHex;
  ctx.strokeStyle = '#1f1f1f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-4.5, -16, 9, 9.5, 2);
  ctx.fill();
  ctx.stroke();

  // Role emblem accent (vet cross / farrier apron)
  if (member.role === 'vet') {
    ctx.fillStyle = '#d93838';
    ctx.fillRect(-1, -14, 2, 5);
    ctx.fillRect(-2.5, -12.5, 5, 2);
  } else if (member.role === 'farrier') {
    ctx.fillStyle = '#8c5a32';
    ctx.fillRect(-3.5, -11, 7, 5);
  }

  // Head
  ctx.fillStyle = '#f2caa7';
  ctx.beginPath();
  ctx.arc(0, -19.5, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3d2a1c';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Cap / Hat
  ctx.fillStyle = def.hatHex;
  ctx.beginPath();
  ctx.ellipse(0, -22, 4.8, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -22, 3.3, Math.PI, 0);
  ctx.fill();

  // Resting / injury recovery icon above staffer recovering from a riding tumble
  if ((member.restDaysRemaining ?? 0) > 0) {
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🩹', 0, -28);
  } else if (
    member.currentTask &&
    member.currentTask.kind !== 'patrol' &&
    member.path.length === 0 &&
    member.currentTask.workTotal > 0
  ) {
    const pct =
      1 - Math.max(0, member.currentTask.workRemaining / member.currentTask.workTotal);
    ctx.fillStyle = 'rgba(20, 20, 20, 0.75)';
    ctx.fillRect(-10, -30, 20, 4);
    ctx.fillStyle = '#68e882';
    ctx.fillRect(-9, -29, Math.round(18 * pct), 2);
  }

  ctx.restore();
}

export function drawGuestSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  guest: Guest,
  isSelected: boolean
): void {
  const walking = guest.path.length > 0;
  const stride = walking ? Math.sin(guest.animPhase) * 2.4 : 0;

  ctx.save();
  ctx.translate(sx, sy);

  if (isSelected) {
    ctx.strokeStyle = '#ffe552';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 1, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 1, 6, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs
  ctx.strokeStyle = '#384452';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1.8, -7);
  ctx.lineTo(-1.8 - stride, -1);
  ctx.moveTo(1.8, -7);
  ctx.lineTo(1.8 + stride, -1);
  ctx.stroke();

  // Jacket / Shirt
  ctx.fillStyle = guest.shirtHex;
  ctx.strokeStyle = '#1f1f1f';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.roundRect(-4, -15.5, 8, 9, 2);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#f2caa7';
  ctx.beginPath();
  ctx.arc(0, -18.5, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Archetype headwear (helmet for students/boarders, sun hat for trail riders)
  if (guest.archetype === 'lesson_student' || guest.archetype === 'boarder_visitor') {
    ctx.fillStyle = '#1d1f24';
    ctx.beginPath();
    ctx.arc(0, -19.5, 3.3, Math.PI, 0);
    ctx.fill();
  } else if (guest.archetype === 'trail_rider') {
    ctx.fillStyle = '#a87d48';
    ctx.beginPath();
    ctx.ellipse(0, -20.5, 5, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Hit-test horses, staff members, and guests near an isometric screen coordinate.
 */
export function pickEntityAtIso(
  isoX: number,
  isoY: number,
  world: WorldState,
  rotation: Rotation,
  hitPadPx = 0
): { kind: 'horse' | 'staff' | 'guest'; id: string } | null {
  let best: { kind: 'horse' | 'staff' | 'guest'; id: string; distSq: number } | null = null;
  const horseRadSq = (18 + hitPadPx) * (18 + hitPadPx);
  const staffRadSq = (15 + hitPadPx) * (15 + hitPadPx);
  const guestRadSq = (14 + hitPadPx) * (14 + hitPadPx);

  for (const h of world.horses) {
    const pt = entityPosToIso(h.x, h.y, world, rotation);
    const dx = isoX - pt.sx;
    const dy = isoY - (pt.sy - 11);
    const dSq = dx * dx + dy * dy;
    if (dSq <= horseRadSq && (!best || dSq < best.distSq)) {
      best = { kind: 'horse', id: h.id, distSq: dSq };
    }
  }

  for (const s of world.staff) {
    const pt = entityPosToIso(s.x, s.y, world, rotation);
    const dx = isoX - pt.sx;
    const dy = isoY - (pt.sy - 11);
    const dSq = dx * dx + dy * dy;
    if (dSq <= staffRadSq && (!best || dSq < best.distSq)) {
      best = { kind: 'staff', id: s.id, distSq: dSq };
    }
  }

  for (const g of world.guests ?? []) {
    const pt = entityPosToIso(g.x, g.y, world, rotation);
    const dx = isoX - pt.sx;
    const dy = isoY - (pt.sy - 10);
    const dSq = dx * dx + dy * dy;
    if (dSq <= guestRadSq && (!best || dSq < best.distSq)) {
      best = { kind: 'guest', id: g.id, distSq: dSq };
    }
  }

  return best ? { kind: best.kind, id: best.id } : null;
}

/**
 * Draw an animated mounted equestrian / jockey riding an arena, trail, XC course, or race track!
 */
export function drawTestRiderSprite(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rider: TestRider,
  cameraRotation: Rotation
): void {
  const viewFacing = (((rider.facing - cameraRotation) % 4) + 4) % 4;
  const flipX = viewFacing === 3 || viewFacing === 0 ? -1 : 1;
  const stride = Math.sin(rider.animPhase) * 5;
  const leapY = rider.jumpArc > 0 ? Math.sin(rider.jumpArc * Math.PI) * -14 : 0;
  const bounce = Math.abs(Math.sin(rider.animPhase)) * -2.2 + leapY;

  ctx.save();
  ctx.translate(sx, sy);

  // Ground shadow (stays grounded while horse leaps over jumps!)
  ctx.fillStyle = 'rgba(15, 25, 10, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 1, 12, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(flipX, 1);
  ctx.translate(0, bounce);

  // Galloping legs
  ctx.strokeStyle = rider.coatHex;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (const [lx, sw] of [
    [-7, -stride],
    [6, stride],
    [-4, stride],
    [8, -stride],
  ] as [number, number][]) {
    ctx.beginPath();
    ctx.moveTo(lx, -10);
    ctx.lineTo(lx + sw * 0.7, -1);
    ctx.stroke();
  }

  // Tail
  ctx.strokeStyle = rider.maneHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-10, -14);
  ctx.quadraticCurveTo(-16, -13, -16, -6);
  ctx.stroke();

  // Body
  ctx.fillStyle = rider.coatHex;
  ctx.beginPath();
  ctx.ellipse(0, -13, 11, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Neck & Head
  ctx.strokeStyle = rider.coatHex;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(7, -14);
  ctx.lineTo(13, -21);
  ctx.lineTo(18, -19);
  ctx.stroke();
  ctx.strokeStyle = rider.maneHex;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(6, -16.5);
  ctx.lineTo(12, -22.5);
  ctx.stroke();

  // Saddle pad & Mounted Rider (colored silks + riding helmet!)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-4, -18, 8, 4);
  ctx.fillStyle = rider.jerseyHex;
  ctx.beginPath();
  ctx.roundRect(-3.5, -26, 7, 9, 2);
  ctx.fill();
  ctx.strokeStyle = '#1f1f1f';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Rider helmet
  ctx.fillStyle = '#1c1d21';
  ctx.beginPath();
  ctx.arc(1, -28.5, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

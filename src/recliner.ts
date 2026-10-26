/**
 * Mission recliner, rev 6: one side lever drives the back and the footrest through a solved steel linkage.
 * World: mm, +Y up, +Z toward the feet, +X sitter's right. Every moving part rides a frame that rotates about X,
 * solved from ONE input, the lever angle φ (see src/mechanism.ts). Steel bars are 25 × 6 flat bar, stacked in
 * parallel planes 8 mm apart (6 mm bar + 2 mm washer).
 */
import { Q_ID, add as add3, qAxisAngle, qMul, qRotate, v3, type Quat, type Vec3 } from './geom3';
import { designLengths, dist, solveMech, type MechParams, type MechPose } from './mechanism';
import { MECH } from './mechParams';
import { exactClearance } from './clearance';
import type { YZ } from './geom3';

export type MaterialName = 'oak' | 'steel' | 'pad' | 'leather';
export type FrameId = 'back' | 'board' | 'crank' | 'drive' | 'S' | 'R' | 'C' | 'U' | 'backLink' | 'gasBody' | 'gasRod' | 'pawl' | 'shield';

export interface PartDef {
  id: string;
  name: string;
  kind: 'box' | 'cylinder';
  material: MaterialName;
  shade?: 'dark';
  size: Vec3;
  position: Vec3;
  rotation: Quat;
  parent?: FrameId;
  /** Primitives sharing a body are one piece of steel (welded/cut from one plate). */
  body?: string;
}
export interface PivotInfo { id: string; label: string; y: number; z: number }
export interface PosedPart {
  id: string;
  name: string;
  kind: 'box' | 'cylinder';
  material: MaterialName;
  shade?: 'dark';
  size: Vec3;
  position: Vec3;
  rotation: Quat;
  body?: string;
}
export interface ReclinePose {
  /** Lever travel fraction 0 (upright) … 1 (full recline). */
  t: number;
  /** Lever angle, degrees pulled back from upright. */
  leverDeg: number;
  backAngle: number;
  /** Footrest board angle (rad): +90° stowed vertical, 0 level. */
  footAngle: number;
  mech: MechPose;
  parts: PosedPart[];
  pivots: PivotInfo[];
  cushionTop: number;
  apronFrontZ: number;
  apronBottomY: number;
}
export type AllowedContact = { a: string; b: string; reason: string };

const DEG = Math.PI / 180;
const AXIS_X = v3(1, 0, 0);
const PIN_ROT = qAxisAngle(v3(0, 0, 1), -Math.PI / 2);

// ——— Oak frame (mm) ———
const POST = 48;
const POST_X = 366;
const FRONT_Z = 270;
const REAR_Z = -270;
export const FRONT_FACE_Z = FRONT_Z + POST / 2; // 294
const POST_H = 620;
const ARM_T = 28;
const ARM_W = 92;
const ARM_X = POST_X - 4;
const ARM_FRONT = FRONT_FACE_Z + 16;
const ARM_REAR = -540;
const RAIL_T = 32;
/** Front seat rail (apron): 330–380. */
const APRON_Y0 = 330, APRON_Y1 = 380;
/** Side seat rails deepened to carry the mechanism plates: 270–380. */
const SIDE_RAIL_Y0 = 270, SIDE_RAIL_Y1 = 380;
/** Rear seat rail dropped below the back arm and back link: 250–300. */
const REAR_RAIL_Y0 = 200, REAR_RAIL_Y1 = 250;
const SEAT_BOARD_T = 18;
const SEAT_BOARD_BOT = 380;
const SEAT_BOARD_TOP = SEAT_BOARD_BOT + SEAT_BOARD_T;
const SEAT_FRONT = FRONT_FACE_Z + 28; // 322
const SEAT_REAR = -225; // stops short of the steel back arms
const SEAT_W = POST_X * 2 - POST - 12; // 672
const CLEAT = { x0: 318, x1: 350, y0: 362, y1: 380 };
const PAD_T = 40;
export const CUSHION_TOP = SEAT_BOARD_TOP + PAD_T; // 438
const STRETCHER_Y = 78;
const SPAN = FRONT_Z - REAR_Z - POST; // 492

// ——— Back ———
const STILE_X = 290;
const STILE_W = 34;
const STILE_T = 28;
export const BACK_SLAT_COUNT = 5;
const SLAT_W = 64;
const SLAT_T = 12;
const CORBEL_W = 28;
const CORBEL_UPPER = { len: 140, h: 40 };
const CORBEL_LOWER = { len: 70, h: 50 };

// ——— Footrest board ———
/** Width follows the steel stack: the board edge is the footrest bracket's inner face (rev 5: 592; rev 5.1: 522). */
export const BOARD = { width: 592, depth: 240, thick: 18, padW: 552, padD: 210, pad: 30 };

// ——— Steel stack (right side; left is mirrored) ———
export const BAR_W = 25;
/** rev 7: SendCutSend stock — every 6 mm plate is now .250" (6.35 mm) A36 HRP&O; 8 mm parts are .313" (7.95 mm). */
export const BAR_T = 6.35;
export const PLATE313 = 7.95;
export const PIN_R = 5; // Ø10 shoulder bolts
/** rev 6: the four highly loaded footrest pins are Ø12 class 12.9 shoulder bolts in hardened Ø12/16 sleeves, with R15 eyes. */
/** rev 7 (300 lb review): G1 and P → Ø12, N, V and Q → Ø16 ISO 7379 shoulder screws; E1 and W stay Ø12. All in hardened sleeves (bore = d + 4). */
export const PIN_D: Record<string, number> = { g1: 12, p: 12, e1: 12, w: 12, n: 16, v: 16, q: 16 };
export const BIG_PIN_JOINTS = new Set(Object.keys(PIN_D));
export const PIN_LAYOUT = { big: BIG_PIN_JOINTS as Set<string> };
/** rev 7: joints whose layer gap is closed by a clamped hardened spacer (Ø d+8), so the bolt is not a cantilever across the gap. */
export const SPACER_JOINTS = new Set(['p']);
export const pinR = (joint: string) => (PIN_D[joint] ?? 2 * PIN_R) / 2;
/** rev 6.1: joints whose eyes must stay R12.5 (swing-R G2 eye passes 3 mm from the back-link K eye at full) — they take a thin-wall 10/12 PTFE-lined wrapped bushing so the Ø12 bore keeps a 6.5 mm web. */
export const THIN_BUSH = new Set(['g2', 'k']);
export const eyeR = (joint: string) => (PIN_LAYOUT.big.has(joint) ? pinR(joint) + 2 + 7 : BAR_W / 2 + 1); // sleeve bore d + 4 keeps a 7 mm web (≥ .250" plate); // R13.25 lollipop eye: Ø14 bushing bore keeps a 6.25 mm web (≥ 6 mm plate)
/** Spacer sleeve where a pin bridges a layer: Ø12 × 1 wall on the Ø10 pins; the Ø12 bolts bridge on a long Ø12 shoulder (no sleeve wall, keeps 3.5 mm to the passing coupler). */
const sleeveR = (joint: string) => (PIN_LAYOUT.big.has(joint) ? pinR(joint) : pinR(joint) + 1);
type Layer = 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
/** Rev 5 layer centres (L1 outermost was 4 mm off the front post's inner face, x 342). */
/** rev 7: pitch = BAR_T + 3 mm thrust gap (9.35 with .250" plate), so stacked bars stay exactly 3 mm apart. */
const LAYER_PITCH = BAR_T + 3.01; // +0.01 so float rounding never reads the 3 mm gap as 2.9999
const LAYER_BASE: Record<Layer, number> = { L1: 335, L2: 335 - LAYER_PITCH, L3: 335 - 2 * LAYER_PITCH, L4: 335 - 3 * LAYER_PITCH, L5: 335 - 4 * LAYER_PITCH };
/** rev 5.1: the whole steel stack moves 35 mm inboard so no steel that crosses a leg's side-view footprint is within 12 mm (actually 39 mm) of the leg. */
export const DEFAULT_STEEL_SHIFT = -35;
export const STEEL_LAYOUT = { shift: DEFAULT_STEEL_SHIFT };
/** Layer centre x (6 mm bar ± 3): 9 mm pitch = 6 mm bar + 3 mm thrust washer. */
export const LAYER_X: Record<Layer, number> = { ...LAYER_BASE };
export const MEMBER_LAYER: Record<string, Layer> = {
  drive: 'L1', S: 'L2', R: 'L2', backLink: 'L2', crank: 'L3', C: 'L3', U: 'L4', BB: 'L5',
};
/** Side plate: 3 mm washer outboard of L1, on an oak spacer block glued + bolted to the deep side rail (inner face x 350). (Rev 5: plate directly on the rail, 344–350.) */
const PLATE_X = { x0: 344, x1: 350 };
const RAIL_INNER_X = POST_X - RAIL_T / 2; // 350
const POST_BRACKET_X = { x0: 342 - BAR_T, x1: 342 }; // bracket on the front-post inner face (342)
const BACK_ARM_X = 307 + BAR_T / 2; // 307–313 on the stile outer face
const TUBE_R = 16;
let TUBE_HALF = 340.5; // torque tube ends at the crank outer faces
const SHAFT_R = 10;
const LEVER_X = 393 + BAR_T / 2; // 393–399, outside the right side rail and posts
/** rev 5.1 had 260: the knob then swung to 5 mm under the arm (knob top 615 vs arm underside 620 at lever 15°). 230 keeps it 35 mm below. */
export const DEFAULT_LEVER_LEN = 230;
export let LEVER_LEN = DEFAULT_LEVER_LEN;
/** Lever direction at φ = 0, degrees forward of vertical. */
export const LEVER0_DEG = 15;
/**
 * Lever lock (rev 6, auto-ratchet — no second control). A ratchet sector welded to the lever hub turns with the shaft; a
 * spring-loaded pawl on a fixed bracket (rail outer face) clicks into its teeth as the lever goes toward recline and blocks
 * the return. Past the last tooth a lost-motion cam plate ("shield") is dragged under the pawl's follower pin and holds the
 * pawl off, so the chair can return; at upright the shield is dragged back clear and the pawl drops in again.
 * Angles: degrees from +Y toward +Z about the shaft O. Sector feature at local angle `contactDeg + u` reaches the pawl at lever u.
 */
export const LOCK = {
  x0: 393 - PLATE313, x1: 393, // ratchet sector 8 mm S355, welded to the lever hub's inner face; 3 mm off the rail outer face (382)
  contactDeg: -120, // pawl tip position (behind and below the shaft, inside the rail's height)
  rim: 124, root: 116, teeth: 5, // tooth tips / roots; holding stations at 0, pitch, … (pitch below)
  delta: 8, // shield lost-motion stroke (lever degrees): dragged over the last 8° to full, and back over the first 8° to upright
  shieldX0: LEVER_X + BAR_T / 2 + 3.5, shieldX1: LEVER_X + BAR_T / 2 + 3.5 + BAR_T, // 6 mm cam plate on a bronze bush on the shaft end, 3.5 mm outboard of the lever bar
  cover: { toe: -115, ramp: -110, end: -98, r0: 113, r: 134.5 }, // shield-local cam lobe: ramp toe → flat top (radius 129.5)
  pawl: { len: 50, out: 26, w: 16, pinBack: 14, pinR: 4 }, // pivot = tip + 50 along the tooth line + 26 radially out
  driveR: 60, // drive pin on the lever bar, rides in the shield's arc slot
  housingR: 18, // Ø36 × 5 tube (4 mm under the seat cleat)
};
export const lockPitch = () => (LEVER_MAX_DEG - LOCK.delta - 0.4) / (LOCK.teeth - 1);
/** Lever angles at which the pawl seats at a tooth root (holding positions). */
export const lockStations = () => Array.from({ length: LOCK.teeth }, (_, i) => i * lockPitch());
/** du/dr of the pawl tip corner along its arc (deg per mm, < 0): the drawn tooth face follows it so the pawl drops cleanly. */
let faceK: number | null = null;
/** Ratchet rim radius under the pawl when the sector feature `u` (lever degrees) is at the contact line. */
export function ratchetR(u: number): number {
  const P = lockPitch(), last = (LOCK.teeth - 1) * P;
  const h = LOCK.rim - LOCK.root, K = faceK ?? -0.25;
  // step faces (just before each station, on the tip's arc) — the real face is radial, which blocks (self-engaging pawl)
  for (let i = 0; i < LOCK.teeth; i++) { const s0 = i * P; if (u >= s0 + K * h && u < s0) return Math.min(LOCK.rim, LOCK.root + (u - s0) / K); }
  if (u < 0 || u >= last + P) return LOCK.rim;
  const k = u - Math.floor(u / P) * P;
  return LOCK.root + (h * k) / P;
}
/** Shield cam radius at shield-local angle b (deg); body radius 112 elsewhere in the pawl's sector. */
export function shieldR(b: number): number {
  const c = LOCK.cover;
  if (b < c.toe || b > c.end) return 112;
  if (b < c.ramp) return c.r0 + ((c.r - c.r0) * (b - c.toe)) / (c.ramp - c.toe);
  return c.r;
}
/** Shield angle σ (lever degrees) after the lever moves to φ from state σprev: the drive pin drags it at either end of its slot. */
export const shieldStep = (sigmaPrev: number, phi: number) => Math.min(LOCK.delta, Math.max(0, Math.min(phi, Math.max(sigmaPrev, phi - (LEVER_MAX_DEG - LOCK.delta)))));
/** The editor's / renderer's lever with its ratchet: engaged → can't go back past the tooth it sits in; held off → free. */
export class RatchetLever {
  phi = 0; sigma = 0;
  /** Try to move the lever to `target`; returns the angle actually reached. */
  move(target: number): number {
    let t = Math.min(LEVER_MAX_DEG, Math.max(0, target));
    if (t < this.phi && !pawlHeldOff(this.phi, this.sigma)) {
      const st = lockStations().filter((s) => s <= this.phi + 1e-9);
      t = Math.max(t, st.length ? st[st.length - 1] : 0); // the pawl stops it at the tooth it is in
    }
    // step in small increments so the slot drag (hysteresis) is integrated along the path
    const n = Math.max(1, Math.ceil(Math.abs(t - this.phi) / 0.25));
    for (let i = 1; i <= n; i++) this.sigma = shieldStep(this.sigma, this.phi + ((t - this.phi) * i) / n);
    this.phi = t;
    return t;
  }
  get state(): 'engaged' | 'held-off' { return pawlHeldOff(this.phi, this.sigma) ? 'held-off' : 'engaged'; }
}
/** Shield angle for the outward stroke from upright (σ = 0 until the slot end is reached near full). */
export const sigmaOut = (phi: number) => Math.max(0, phi - (LEVER_MAX_DEG - LOCK.delta));
/** Shield angle on the return stroke from full (σ = δ until the drive pin reaches the other slot end near upright). */
export const sigmaBack = (phi: number) => Math.min(LOCK.delta, Math.max(0, phi));
const pawlGeom = () => {
  const O = mech.O, c = LOCK.contactDeg * DEG, dir = { y: Math.cos(c), z: Math.sin(c) }, tan = { y: -Math.sin(c), z: Math.cos(c) };
  const T0 = { y: O.y + 120 * dir.y, z: O.z + 120 * dir.z };
  const Pv = { y: T0.y + LOCK.pawl.len * tan.y + LOCK.pawl.out * dir.y, z: T0.z + LOCK.pawl.len * tan.z + LOCK.pawl.out * dir.z };
  const ax = { y: T0.y - Pv.y, z: T0.z - Pv.z }, L = Math.hypot(ax.y, ax.z), u = { y: ax.y / L, z: ax.z / L };
  // inner corner of the tip face (the point that seats against the tooth face): perpendicular toward the shaft
  let n = { y: -u.z, z: u.y };
  if (n.y * (O.y - T0.y) + n.z * (O.z - T0.z) < 0) n = { y: -n.y, z: -n.z };
  const corner = { y: T0.y + (LOCK.pawl.w / 2) * n.y, z: T0.z + (LOCK.pawl.w / 2) * n.z };
  const pin = { y: T0.y - LOCK.pawl.pinBack * u.y, z: T0.z - LOCK.pawl.pinBack * u.z };
  return { O, Pv, T0, L, u, corner, pin };
};
const rotAbout = (p: YZ, c: YZ, a: number): YZ => ({ y: c.y + (p.y - c.y) * Math.cos(a) - (p.z - c.z) * Math.sin(a), z: c.z + (p.y - c.y) * Math.sin(a) + (p.z - c.z) * Math.cos(a) });
const polar = (p: YZ, O: YZ) => ({ r: Math.hypot(p.y - O.y, p.z - O.z), deg: Math.atan2(p.z - O.z, p.y - O.y) / DEG });
/** Pawl angle ψ (rad, about its pivot) for lever φ and shield σ: the spring pushes it in until the tip corner sits on the
 *  ratchet rim and the follower pin sits on the shield, whichever stops it first. Also returns tip and pin radii. */
export function pawlPose(phi: number, sigma: number) {
  const g = pawlGeom();
  let seatOffset = 0;
  const at = (psi: number) => {
    const c = polar(rotAbout(g.corner, g.Pv, psi), g.O), q = polar(rotAbout(g.pin, g.Pv, psi), g.O);
    const half = (LOCK.pawl.pinR / q.r) / DEG;
    let sh = 0;
    for (let k = -4; k <= 4; k++) sh = Math.max(sh, shieldR(q.deg + (half * k) / 4 + sigma));
    return { tipR: c.r, tipU: c.deg - LOCK.contactDeg + phi - seatOffset, pinR: q.r, shieldTop: sh };
  };
  // which way is "out": the sign of ψ that increases the tip radius
  const sgn = at(0.01).tipR > at(0).tipR ? 1 : -1;
  if (faceK === null) { faceK = -0.25; const a0 = at(0), a1 = at(sgn * 0.02); faceK = (a1.tipU - a0.tipU) / (a1.tipR - a0.tipR); }
  // calibrate u so the pawl seats at the root exactly at u = 0 (the tip corner's angle when it is at root radius)
  { let a = -0.35, b = 0.35; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (at(sgn * m).tipR >= LOCK.root) b = m; else a = m; } seatOffset = at(sgn * b).tipU - phi; }
  let lo = -0.35, hi = 0.35; // search ψ·sgn from deep-in to far-out for the first feasible angle
  const ok = (x: number) => { const s = at(sgn * x); return s.tipR >= ratchetR(s.tipU) - 1e-6 && s.pinR - LOCK.pawl.pinR >= s.shieldTop - 1e-6; };
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
  const psi = sgn * hi, s = at(psi);
  return { psi, ...s, heldOff: s.tipR >= LOCK.rim + 2, seated: Math.abs(s.tipR - LOCK.root) < 0.5 };
}
/** True once the shield has moved far enough to carry the pawl clear of the teeth. */
export const pawlHeldOff = (phi: number, sigma: number) => pawlPose(phi, sigma).heldOff;
export const lockGeom = () => { const g = pawlGeom(), O = g.O;
  const P = (deg: number, r: number): YZ => ({ y: O.y + r * Math.cos(deg * DEG), z: O.z + r * Math.sin(deg * DEG) });
  return { ...g, S1: P(-80, 150), S2: { y: O.y - 40, z: O.z - 185 } };
};
/** Gas return spring (rev 6), centred under the seat: arm welded to the torque tube, anchor on the apron's rear face. */
export const GAS = { armR: 70, armDeg: 180, B: { y: 352, z: 224 }, F1: 450, progression: 1.3, Lext: 200, stroke: 75, neck: 26, body: 80, rod: 96, bodyR: 11, rodR: 4 };
export const gasA = (leverDeg: number): YZ => { const a = (GAS.armDeg - leverDeg) * DEG; return { y: mech.O.y + GAS.armR * Math.cos(a), z: mech.O.z + GAS.armR * Math.sin(a) }; };
/** Back pivot plate (rev 6): fixed 6 mm plate on two Ø18 stand-offs through-bolted to the rear post; the steel back bracket turns on a Ø16 shoulder bolt in it. */
const BACK_PLATE_X = { x0: BACK_ARM_X + BAR_T / 2 + 3, x1: BACK_ARM_X + BAR_T / 2 + 3 + BAR_T }; // rev 7: 3 mm thrust gap to the .250" bracket
/** Back pivot bolt head faced so it stays exactly 12 mm off the rear post's inner face (leg rule). */
const BACK_HEAD_T = 342 - 12 - (BACK_ARM_X + BAR_T / 2 + 3 + BAR_T);
const BACK_BRACKET_UP = 170; // bracket leg up the stile, mm from H
/** G1 goes on the side plate if its hole keeps ≥ 15 mm (1.5 d) edge distance to the plate front (z 246, against the post). */
const PLATE_FRONT_Z = FRONT_Z - POST / 2 - 4; // 4 mm short of the front post / apron
export const PLATE_G1_MAXZ = PLATE_FRONT_Z - 15;

export let mech: MechParams = MECH;
export let LEVER_MAX_DEG = MECH.phiMax;
const lx = (m: string) => LAYER_X[MEMBER_LAYER[m]];
function applyLayout(): void {
  for (const k of Object.keys(LAYER_BASE) as Layer[]) LAYER_X[k] = LAYER_BASE[k] + STEEL_LAYOUT.shift;
  PLATE_X.x0 = STEEL_LAYOUT.shift === 0 ? 344 : LAYER_X.L1 + BAR_T / 2 + 3;
  PLATE_X.x1 = PLATE_X.x0 + BAR_T;
  TUBE_HALF = STEEL_LAYOUT.shift === 0 ? 340.5 : LAYER_X[MEMBER_LAYER.crank] + BAR_T / 2;
  BOARD.width = 2 * (LAYER_X[MEMBER_LAYER.BB] - BAR_T / 2); // edge = bracket inner face (rev 5: 592)
  BOARD.padW = BOARD.width - 40;
}
applyLayout();
const hasPlateBlock = () => PLATE_X.x1 < RAIL_INNER_X - 1;
const blockTop = () => SEAT_BOARD_BOT;
/** Side-plate x extent and spacer-block thickness (for drawings / notes). */
export const plateX = () => ({ ...PLATE_X, block: hasPlateBlock() ? RAIL_INNER_X - PLATE_X.x1 : 0 });

function box(id: string, name: string, material: MaterialName, size: Vec3, position: Vec3, extra?: { parent?: FrameId; shade?: 'dark'; rotation?: Quat; body?: string }): PartDef {
  return { id, name, kind: 'box', material, shade: extra?.shade, size, position, rotation: extra?.rotation ?? Q_ID, parent: extra?.parent, body: extra?.body };
}
function pinX(id: string, name: string, material: MaterialName, r: number, x0: number, x1: number, y: number, z: number, parent?: FrameId, body?: string): PartDef {
  return { id, name, kind: 'cylinder', material, size: v3(r, x1 - x0, 0), position: v3((x0 + x1) / 2, y, z), rotation: PIN_ROT, parent, body };
}
function mirror(part: PartDef): PartDef {
  const id = part.id.endsWith('-r') ? part.id.slice(0, -2) + '-l' : part.id + '-l';
  const body = part.body ? (part.body.endsWith('-r') ? part.body.slice(0, -2) + '-l' : part.body + '-l') : undefined;
  return { ...part, id, body, position: { ...part.position, x: -part.position.x } };
}
const alignY = (dy: number, dz: number): Quat => qAxisAngle(AXIS_X, Math.atan2(dz, dy));

/** A steel bar between two local points of a frame, with round bosses at both ends (one body). */
function bar(parts: PartDef[], id: string, name: string, frame: FrameId | undefined, a: YZ, b: YZ, x: number, body: string, w = BAR_W) {
  const L = dist(a, b);
  parts.push(box(id, name, 'steel', v3(BAR_T, L, w), v3(x, (a.y + b.y) / 2, (a.z + b.z) / 2), { parent: frame, rotation: alignY(b.y - a.y, b.z - a.z), body }));
}
function boss(parts: PartDef[], id: string, name: string, frame: FrameId | undefined, at: YZ, x: number, body: string, r = BAR_W / 2 + 1) { // rev 7: R13.5 lollipop eyes so a Ø14 bushing bore keeps a 6.5 mm web (≥ .250" plate) (≥ 6 mm plate)
  parts.push(pinX(id, name, 'steel', r, x - BAR_T / 2, x + BAR_T / 2, at.y, at.z, frame, body));
}

export interface JointDef { id: string; label: string; a: string; b: string; ax0: number; ax1: number; bx0: number; bx1: number }
/** Pin joints (right side) with the x extents of the two members they join. */
export const JOINTS: JointDef[] = [];

function build(): { parts: PartDef[] } {
  const parts: PartDef[] = [];
  const addPair = (right: PartDef) => parts.push(right, mirror(right));
  const P = mech;

  // ——— Oak frame ———
  addPair(box('front-post-r', 'Front post', 'oak', v3(POST, POST_H, POST), v3(POST_X, POST_H / 2, FRONT_Z)));
  addPair(box('rear-post-r', 'Rear post', 'oak', v3(POST, POST_H, POST), v3(POST_X, POST_H / 2, REAR_Z)));
  addPair(box('arm-r', 'Arm', 'oak', v3(ARM_W, ARM_T, ARM_FRONT - ARM_REAR), v3(ARM_X, POST_H + ARM_T / 2, (ARM_FRONT + ARM_REAR) / 2)));
  const postRear = REAR_Z - POST / 2;
  addPair(box('corbel-upper-r', 'Arm corbel (upper)', 'oak', v3(CORBEL_W, CORBEL_UPPER.h, CORBEL_UPPER.len), v3(POST_X, POST_H - CORBEL_UPPER.h / 2, postRear - CORBEL_UPPER.len / 2)));
  addPair(box('corbel-lower-r', 'Arm corbel (lower)', 'oak', v3(CORBEL_W, CORBEL_LOWER.h, CORBEL_LOWER.len), v3(POST_X, POST_H - CORBEL_UPPER.h - CORBEL_LOWER.h / 2, postRear - CORBEL_LOWER.len / 2)));
  addPair(box('side-stretcher-r', 'Side stretcher', 'oak', v3(28, 48, SPAN), v3(POST_X, STRETCHER_Y, 0)));
  parts.push(
    box('front-stretcher', 'Front stretcher', 'oak', v3(POST_X * 2 - POST, 36, 28), v3(0, 42, FRONT_Z)),
    box('rear-stretcher', 'Rear stretcher', 'oak', v3(POST_X * 2 - POST, 36, 28), v3(0, 42, REAR_Z)),
  );
  addPair(box('seat-rail-side-r', 'Side seat rail (deep)', 'oak', v3(RAIL_T, SIDE_RAIL_Y1 - SIDE_RAIL_Y0, SPAN), v3(POST_X, (SIDE_RAIL_Y0 + SIDE_RAIL_Y1) / 2, 0)));
  { const z0 = -(SPAN - 8) / 2, z1 = hasPlateBlock() ? plateGeom().z0 : (SPAN - 8) / 2; // rev 6: the cleat stops at the spacer block, which now carries the seat board over its length
    addPair(box('seat-cleat-r', 'Seat cleat', 'oak', v3(CLEAT.x1 - CLEAT.x0, CLEAT.y1 - CLEAT.y0, z1 - z0), v3((CLEAT.x0 + CLEAT.x1) / 2, (CLEAT.y0 + CLEAT.y1) / 2, (z0 + z1) / 2))); }
  if (hasPlateBlock()) {
    // Oak spacer block carrying the side plate inboard of the rail: plate → block → rail, through-bolted with 4 × M8.
    const pl = plateGeom(), yTop = blockTop(); // rev 6: up to the seat board (the Ø36 housing bore and the upper plate bolts need the height)
    addPair(box('plate-block-r', 'Plate spacer block', 'oak', v3(RAIL_INNER_X - PLATE_X.x1, yTop - pl.y0, pl.z1 - pl.z0), v3((PLATE_X.x1 + RAIL_INNER_X) / 2, (pl.y0 + yTop) / 2, (pl.z0 + pl.z1) / 2)));
  }
  parts.push(
    box('seat-rail-front', 'Front seat rail (apron)', 'oak', v3(POST_X * 2 - POST, APRON_Y1 - APRON_Y0, POST), v3(0, (APRON_Y0 + APRON_Y1) / 2, FRONT_Z)),
    box('seat-rail-rear', 'Rear seat rail (dropped)', 'oak', v3(POST_X * 2 - POST, REAR_RAIL_Y1 - REAR_RAIL_Y0, POST), v3(0, (REAR_RAIL_Y0 + REAR_RAIL_Y1) / 2, REAR_Z)),
    box('seat-board', 'Seat board', 'oak', v3(SEAT_W, SEAT_BOARD_T, SEAT_FRONT - SEAT_REAR), v3(0, SEAT_BOARD_BOT + SEAT_BOARD_T / 2, (SEAT_FRONT + SEAT_REAR) / 2)),
    box('seat-pad', 'Seat cushion', 'pad', v3(644, PAD_T, 318 + 206), v3(0, SEAT_BOARD_TOP + PAD_T / 2, (318 - 206) / 2)),
  );
  // rev 7: side-rail tenons are glued and drawbored — 2 × Ø9.5 riven-oak pegs across each post through the 28 mm tenon (hole offset 1.5 mm toward the shoulder)
  for (const z of [FRONT_Z, REAR_Z]) for (const [i, y] of (z > 0 ? [SIDE_RAIL_Y0 + 15, APRON_Y0 - 15] : [SIDE_RAIL_Y0 + 30, SIDE_RAIL_Y1 - 30]).entries()) { // front: both pegs below the apron tenon (y ≥ 330)
    const zp = z - Math.sign(z) * (POST / 2 - 14); // 14 mm into the post from the rail shoulder
    addPair({ ...pinX(`drawbore-${z > 0 ? 'f' : 'b'}-${i}-r`, 'Drawbore peg Ø9.5 (riven oak)', 'oak', 4.75, POST_X - POST / 2, POST_X + POST / 2, y, zp), shade: 'dark' });
  }
  const railMid = { front: (APRON_Y0 + APRON_Y1) / 2, rear: (REAR_RAIL_Y0 + REAR_RAIL_Y1) / 2 };
  for (const x of [POST_X, -POST_X]) {
    for (const z of [FRONT_Z, REAR_Z]) {
      const ys = [STRETCHER_Y, z > 0 ? railMid.front : railMid.rear, POST_H - 14];
      for (const y of ys) {
        const side = x > 0 ? 'r' : 'l';
        const end = z > 0 ? 'f' : 'b';
        // through-tenon end: from the post inner face out 12 mm past the outer face
        parts.push(box(`peg-${side}-${end}-${y}`, 'Through tenon', 'oak', v3(POST + 12, 14, 14), v3(x + Math.sign(x) * 6, y, z), { shade: 'dark' }));
      }
    }
  }

  // ——— Back (frame 'back', origin at the pivot H) ———
  const back: FrameId = 'back';
  const H = P.back.H;
  const railLen = (STILE_X - STILE_W / 2) * 2 + 32;
  const oy = 430 - H.y; // keep the rev-4 back geometry relative to a pivot at y 430
  addPair(box('back-stile-r', 'Back stile', 'oak', v3(STILE_W, 720, STILE_T), v3(STILE_X, 340 + oy, 0), { parent: back }));
  parts.push(
    box('back-rail-bottom', 'Back rail', 'oak', v3(railLen, 50, 20), v3(0, 60 + oy, 2), { parent: back }),
    box('back-rail-top', 'Back rail', 'oak', v3(railLen, 60, 20), v3(0, 660 + oy, 2), { parent: back }),
  );
  const clearW = (STILE_X - STILE_W / 2) * 2;
  const slatGap = (clearW - BACK_SLAT_COUNT * SLAT_W) / (BACK_SLAT_COUNT + 1);
  const slatBot = 85 - 16, slatTop = 630 + 16;
  for (let i = 0; i < BACK_SLAT_COUNT; i++) {
    const x = -clearW / 2 + slatGap * (i + 1) + SLAT_W * (i + 0.5);
    parts.push(box(`back-slat-${i}`, 'Back slat', 'oak', v3(SLAT_W, slatTop - slatBot, SLAT_T), v3(x, (slatTop + slatBot) / 2 + oy, 4), { parent: back }));
  }
  parts.push(box('back-pad', 'Back cushion', 'pad', v3(520, 520, 60), v3(0, 260 + oy, 44), { parent: back }));
  // rev 6 back mechanism: a steel back bracket (6 mm plate) is bolted along the stile's outer face (3 × M8 countersunk, flush) and runs
  // down past the pivot H to the back-link pin P. It turns on a Ø16 shoulder bolt in a fixed steel back-pivot plate, which stands
  // on two Ø18 stand-offs through-bolted (M10) to the rear post's inner face. The back link from the crank pushes P.
  const Pl: YZ = { y: P.back.rb * Math.cos(P.back.alpha * DEG), z: P.back.rb * Math.sin(P.back.alpha * DEG) };
  const up: YZ = { y: BACK_BRACKET_UP, z: 0 };
  // (rev ≤ 5.1 built this bracket on the right only — the left back link ended in mid-air at P. Both sides now.)
  const bk: PartDef[] = [];
  bar(bk, 'back-arm-r', 'Back bracket (steel)', back, { y: 0, z: 0 }, Pl, BACK_ARM_X, 'back-arm-r');
  bar(bk, 'back-arm-up-r', 'Back bracket (steel)', back, { y: 0, z: 0 }, up, BACK_ARM_X, 'back-arm-r');
  boss(bk, 'back-arm-boss-p-r', 'Back bracket eye', back, Pl, BACK_ARM_X, 'back-arm-r', eyeR('p'));
  boss(bk, 'back-arm-boss-h-r', 'Back bracket eye', back, { y: 0, z: 0 }, BACK_ARM_X, 'back-arm-r', 18);
  boss(bk, 'back-arm-boss-u-r', 'Back bracket end', back, up, BACK_ARM_X, 'back-arm-r');
  bk.forEach(addPair);
  for (const [i, d] of [55, 110, 160].entries()) addPair({ ...pinX(`back-arm-bolt-${i}-r`, 'Back bracket bolt head (M8 csk, flush)', 'steel', 7, BACK_ARM_X + 1, BACK_ARM_X + BAR_T / 2, d, 0, back, 'back-arm-r'), shade: 'dark' });
  // fixed back-pivot plate + stand-offs (through the rear post) + Ø16 shoulder bolt with its head, thrust washer
  const bp = backPlateGeom();
  addPair(box('back-pivot-plate-r', 'Back pivot plate', 'steel', v3(BACK_PLATE_X.x1 - BACK_PLATE_X.x0, bp.y1 - bp.y0, bp.z1 - bp.z0), v3((BACK_PLATE_X.x0 + BACK_PLATE_X.x1) / 2, (bp.y0 + bp.y1) / 2, (bp.z0 + bp.z1) / 2), { body: 'back-pivot-plate-r' }));
  for (const [i, y] of bp.standoffs.entries()) {
    addPair(pinX(`back-standoff-${i}-r`, 'Back plate stand-off Ø18', 'steel', 9, BACK_PLATE_X.x1, POST_X - POST / 2, y, H.z, undefined, 'back-pivot-plate-r'));
    addPair({ ...pinX(`back-standoff-nut-${i}-r`, 'Stand-off bolt nut M10 (rear post outer face)', 'steel', 9, POST_X + POST / 2, POST_X + POST / 2 + 8, y, H.z), shade: 'dark' });
  }
  addPair(pinX('pin-back-r', 'Back pivot shoulder bolt Ø16', 'steel', 8, STILE_X + 4, BACK_PLATE_X.x1, H.y, H.z));
  addPair({ ...pinX('pin-back-head-r', `Back pivot bolt head (low head, faced to ${BACK_HEAD_T.toFixed(1)} mm)`, 'steel', 13, BACK_PLATE_X.x1, BACK_PLATE_X.x1 + BACK_HEAD_T, H.y, H.z), shade: 'dark' });
  addPair(pinX('back-washer-r', 'Back pivot thrust washer', 'steel', 15, BACK_ARM_X + BAR_T / 2, BACK_PLATE_X.x0, H.y, H.z));

  // ——— Shaft, torque tube, lever ———
  const O = P.O;
  parts.push(pinX('torque-tube', 'Torque tube Ø32', 'steel', TUBE_R, -TUBE_HALF, TUBE_HALF, 0, 0, 'crank', 'torque-tube'));
  parts.push(pinX('shaft', 'Cross-shaft Ø20', 'steel', SHAFT_R, hasPlateBlock() ? -(PLATE_X.x1 + 10) : -PLATE_X.x1 + 4, LOCK.shieldX1 + 0.5, 0, 0, 'crank', 'torque-tube')); // right end carries the lock shield on a bronze bush // left end: 10 mm into a blind bore in the left spacer block
  const lv = { y: Math.cos(LEVER0_DEG * DEG), z: Math.sin(LEVER0_DEG * DEG) };
  const lvEnd = { y: lv.y * LEVER_LEN, z: lv.z * LEVER_LEN };
  bar(parts, 'lever', 'Recline lever', 'crank', { y: 0, z: 0 }, lvEnd, LEVER_X, 'lever');
  boss(parts, 'lever-hub', 'Lever hub', 'crank', { y: 0, z: 0 }, LEVER_X, 'lever', 18);
  boss(parts, 'lever-tip', 'Lever tip', 'crank', lvEnd, LEVER_X, 'lever');
  parts.push(pinX('lever-knob', 'Lever knob (oak)', 'oak', 15, LEVER_X + 3, LEVER_X + 45, lvEnd.y, lvEnd.z, 'crank'));
  // ——— Lever lock: ratchet sector on the lever hub, spring pawl on a fixed bracket, lost-motion shield on the shaft end ———
  {
    const xm = (LOCK.x0 + LOCK.x1) / 2, t = LOCK.x1 - LOCK.x0, C = LOCK.contactDeg, P = lockPitch();
    const at = (deg: number, r: number) => ({ y: r * Math.cos(deg * DEG), z: r * Math.sin(deg * DEG) });
    const rot = (deg: number) => qAxisAngle(AXIS_X, deg * DEG);
    const u0 = -6, u1 = (LOCK.teeth - 1) * P + P + 4; // sector covers the pawl over the whole travel
    const nStrip = 12;
    for (let i = 0; i < nStrip; i++) { // web: radial strips out to the tooth roots
      const a = C + u0 + ((u1 - u0) * (i + 0.5)) / nStrip, w = 2 * LOCK.root * Math.tan(((u1 - u0) / nStrip / 2) * DEG) + 2, c = at(a, (LOCK.root + SHAFT_R) / 2);
      parts.push(box(`lock-sector-web-${i}`, 'Ratchet sector (8 mm plate)', 'steel', v3(t, LOCK.root - SHAFT_R, w), v3(xm, c.y, c.z), { parent: 'crank', rotation: rot(a), body: 'lock-sector' }));
    }
    parts.push(pinX('lock-sector-hub', 'Ratchet sector hub', 'steel', 22, LOCK.x0, LOCK.x1, 0, 0, 'crank', 'lock-sector'));
    // teeth: each ramp drawn as 4 steps (the cut profile in recliner-parts.ts is the exact sawtooth)
    let k = 0;
    const tooth = (ua: number, ub: number, top: number) => {
      const a = C + (ua + ub) / 2, w = 2 * top * Math.sin(((ub - ua) / 2) * DEG) + 0.6, c = at(a, (LOCK.root - 1 + top) / 2);
      parts.push({ ...box(`lock-sector-tooth-${k++}`, 'Ratchet tooth', 'steel', v3(t, top - LOCK.root + 1, w), v3(xm, c.y, c.z), { parent: 'crank', rotation: rot(a), body: 'lock-sector' }), shade: 'dark' });
    };
    tooth(u0, 0, LOCK.rim);
    for (let i = 0; i < LOCK.teeth; i++) for (let j = 0; j < 4; j++) tooth(i * P + (j * P) / 4, i * P + ((j + 1) * P) / 4, LOCK.root + ((LOCK.rim - LOCK.root) * (j + 1)) / 4);
    tooth(LOCK.teeth * P, u1, LOCK.rim);
    parts.push(pinX('lock-housing', 'Shaft housing tube Ø36 × 5 (welded to the right plate)', 'steel', LOCK.housingR, PLATE_X.x1, RAIL_INNER_X + RAIL_T, O.y, O.z));
    // pawl (frame 'pawl' = its pivot), 8 mm, same layer as the sector
    const g = lockGeom(), rel = (p: YZ) => ({ y: p.y - g.Pv.y, z: p.z - g.Pv.z });
    const mid = rel({ y: (g.Pv.y + g.T0.y) / 2, z: (g.Pv.z + g.T0.z) / 2 }), axDeg = Math.atan2(g.u.z, g.u.y) / DEG;
    parts.push({ ...box('lock-pawl', 'Pawl (8 mm, tip hardened)', 'steel', v3(t, g.L, LOCK.pawl.w), v3(xm, mid.y, mid.z), { parent: 'pawl', rotation: rot(axDeg), body: 'lock-pawl' }), shade: 'dark' });
    parts.push(pinX('lock-pawl-boss', 'Pawl pivot boss', 'steel', 15, LOCK.x0, LOCK.x1, 0, 0, 'pawl', 'lock-pawl'));
    const pn = rel(g.pin);
    parts.push(pinX('lock-pawl-eye', 'Pawl follower eye (R12.5 ≥ 1.5 × Ø8 edge distance)', 'steel', 12.5, LOCK.x0, LOCK.x1, pn.y, pn.z, 'pawl', 'lock-pawl'));
    parts.push(pinX('lock-follower', 'Pawl follower pin Ø8 (pressed in)', 'steel', LOCK.pawl.pinR, LOCK.x1 + 1, LOCK.shieldX1, pn.y, pn.z, 'pawl'));
    parts.push(pinX('lock-pawl-pin', 'Pawl pivot shoulder bolt Ø10 (class 12.9)', 'steel', 5, RAIL_INNER_X + 6, LOCK.shieldX1 + 1, g.Pv.y, g.Pv.z));
    parts.push(pinX('lock-pawl-pin-head', 'Pawl pivot bolt head', 'steel', 8, LOCK.shieldX1 + 1, LOCK.shieldX1 + 7, g.Pv.y, g.Pv.z));
    parts.push(pinX('lock-pawl-spring', 'Pawl torsion spring (Ø1.6 wire, ≈ 0.6 N·m)', 'steel', 9, LOCK.x1 + 1, LOCK.shieldX0 - 1, g.Pv.y, g.Pv.z));
    // fixed pawl bracket (6 mm, shield layer) on two stand-offs to the rail
    const bx = (LOCK.shieldX0 + LOCK.shieldX1) / 2;
    for (const [id, c, r] of [['pv', g.Pv, 15], ['s1', g.S1, 14], ['s2', g.S2, 14]] as const) parts.push(pinX(`lock-bracket-boss-${id}`, 'Pawl bracket boss', 'steel', r, LOCK.shieldX0, LOCK.shieldX1, c.y, c.z, undefined, 'lock-bracket'));
    for (const [id, a, b] of [['1', g.Pv, g.S1], ['2', g.Pv, g.S2]] as const) {
      const d = { y: b.y - a.y, z: b.z - a.z }, L = Math.hypot(d.y, d.z);
      parts.push(box(`lock-bracket-web-${id}`, 'Pawl bracket (6 mm plate)', 'steel', v3(LOCK.shieldX1 - LOCK.shieldX0, L, 20), v3(bx, (a.y + b.y) / 2, (a.z + b.z) / 2), { rotation: rot(Math.atan2(d.z, d.y) / DEG), body: 'lock-bracket' }));
    }
    for (const [i, c] of [g.S1, g.S2].entries()) {
      parts.push(pinX(`lock-standoff-${i}`, 'Stand-off tube Ø16 × 3', 'steel', 8, RAIL_INNER_X + RAIL_T, LOCK.shieldX0, c.y, c.z));
      parts.push(pinX(`lock-standoff-bolt-${i}`, 'Stand-off bolt M8 (into a threaded insert in the rail)', 'steel', 4, RAIL_INNER_X + 6, LOCK.shieldX1 + 1, c.y, c.z));
      parts.push(pinX(`lock-standoff-bolt-head-${i}`, 'Stand-off bolt head', 'steel', 6.5, LOCK.shieldX1 + 1, LOCK.shieldX1 + 6, c.y, c.z));
    }
    // shield (frame 'shield' = shaft centre, turns by σ): hub, slot for the drive pin, arm out to the cam lobe
    const sx = LOCK.shieldX0, sX = LOCK.shieldX1, sm = (sx + sX) / 2, st = sX - sx;
    const strip = (id: string, r0: number, r1: number, b0: number, b1: number, n: number, top?: (b: number) => number) => {
      for (let i = 0; i < n; i++) {
        const ba = b0 + ((b1 - b0) * i) / n, bb = b0 + ((b1 - b0) * (i + 1)) / n, b = (ba + bb) / 2;
        const ro = top ? Math.max(top(ba), top(bb)) : r1, w = 2 * ro * Math.sin(((bb - ba) / 2) * DEG) + 0.6, c = at(b, (r0 + ro) / 2);
        parts.push(box(`lock-shield-${id}-${i}`, 'Lock shield / cam plate (6 mm)', 'steel', v3(st, ro - r0, w), v3(sm, c.y, c.z), { parent: 'shield', rotation: rot(b), body: 'lock-shield' }));
      }
    };
    parts.push(pinX('lock-shield-hub', 'Lock shield hub', 'steel', 32, sx, sX, 0, 0, 'shield', 'lock-shield'));
    const pinHalf = ((LOCK.pawl.pinR + 0.5) / LOCK.driveR) / DEG, slot0 = LEVER0_DEG - (LEVER_MAX_DEG - LOCK.delta) - pinHalf, slot1 = LEVER0_DEG + pinHalf;
    strip('in', LOCK.driveR - 14, LOCK.driveR - 4.5, slot0 - 6, slot1 + 6, 10);
    strip('out', LOCK.driveR + 4.5, LOCK.driveR + 14, slot0 - 6, slot1 + 6, 10);
    strip('end0', LOCK.driveR - 5, LOCK.driveR + 5, slot0 - 6, slot0, 1);
    strip('end1', LOCK.driveR - 5, LOCK.driveR + 5, slot1, slot1 + 6, 1);
    strip('spoke', 28, LOCK.driveR - 13, -14, -2, 1);
    strip('arm', 28, 112, LOCK.cover.toe + 2, LOCK.cover.end, 3);
    strip('cam', 106, 0, LOCK.cover.toe, LOCK.cover.end, 8, shieldR);
    parts.push(pinX('lock-drive-pin', 'Shield drive pin Ø8 (pressed into the lever)', 'steel', 4, LEVER_X - BAR_T / 2, LOCK.shieldX1, lv.y * LOCK.driveR, lv.z * LOCK.driveR, 'crank'));
    parts.push(pinX('shaft-thread', 'Cross-shaft turned end Ø16 × M16 × 1.5 (shoulder 0.5 mm proud of the shield)', 'steel', 8, LOCK.shieldX1 + 0.5, LOCK.shieldX1 + 16, 0, 0, 'crank', 'torque-tube'));
    parts.push(pinX('lock-shaft-nut', 'Shaft end nyloc nut M16 × 1.5 + Ø16/30 thrust washer (clamps on the Ø20→Ø16 shoulder; shield turns free)', 'steel', 13, LOCK.shieldX1 + 0.5, LOCK.shieldX1 + 14, 0, 0, 'crank'));
  }
  // ——— Gas return spring at the chair's centre ———
  {
    const aL: YZ = { y: GAS.armR * Math.cos(GAS.armDeg * DEG), z: GAS.armR * Math.sin(GAS.armDeg * DEG) };
    const r0: YZ = { y: (TUBE_R + 2) * Math.cos(GAS.armDeg * DEG), z: (TUBE_R + 2) * Math.sin(GAS.armDeg * DEG) };
    for (const [k, x] of [['a', 11.25], ['b', -11.25]] as const) {
      bar(parts, `gas-arm-${k}`, 'Spring arm (6 mm plate, welded to tube)', 'crank', r0, aL, x, 'gas-arm');
      boss(parts, `gas-arm-eye-${k}`, 'Spring arm eye', 'crank', aL, x, 'gas-arm');
    }
    parts.push(pinX('gas-pin-a', 'Spring pin A (M8 shoulder)', 'steel', 4, -14, 14, aL.y, aL.z, 'crank'));
    const B = GAS.B;
    parts.push(box('gas-anchor-base', 'Spring anchor base plate', 'steel', v3(60, 46, BAR_T), v3(0, APRON_Y0 + 23, FRONT_Z - POST / 2 - BAR_T / 2), { body: 'gas-anchor' }));
    for (const [k, x] of [['a', 11.25], ['b', -11.25]] as const) parts.push(box(`gas-anchor-cheek-${k}`, 'Spring anchor cheek', 'steel', v3(BAR_T, 26, FRONT_Z - POST / 2 - BAR_T - (B.z - 13)), v3(x, B.y, (FRONT_Z - POST / 2 - BAR_T + B.z - 13) / 2), { body: 'gas-anchor' })); // 13 mm = 1.57 d edge round the Ø8.3 pin hole
    parts.push(pinX('gas-pin-b', 'Spring pin B (M8 shoulder)', 'steel', 4, -14, 14, B.y, B.z));
    // body (frame gasBody: origin B, +Y toward A) and rod (frame gasRod: origin A, +Y toward B)
    parts.push(pinX('gas-eye-b', 'Gas spring end eye', 'steel', 9, -5, 5, 0, 0, 'gasBody', 'gas-body'));
    parts.push(box('gas-neck-b', 'Gas spring end fitting', 'steel', v3(10, GAS.neck - 9, 10), v3(0, (GAS.neck + 9) / 2, 0), { parent: 'gasBody', body: 'gas-body' }));
    parts.push({ id: 'gas-body', name: `Gas spring body Ø${2 * GAS.bodyR}`, kind: 'cylinder', material: 'steel', shade: 'dark', size: v3(GAS.bodyR, GAS.body, 0), position: v3(0, GAS.neck + GAS.body / 2, 0), rotation: Q_ID, parent: 'gasBody', body: 'gas-body' });
    parts.push(pinX('gas-eye-a', 'Gas spring rod eye', 'steel', 8, -5, 5, 0, 0, 'gasRod', 'gas-rod'));
    parts.push({ id: 'gas-rod', name: `Gas spring rod Ø${2 * GAS.rodR}`, kind: 'cylinder', material: 'steel', size: v3(GAS.rodR, GAS.rod - 8, 0), position: v3(0, 8 + (GAS.rod - 8) / 2, 0), rotation: Q_ID, parent: 'gasRod', body: 'gas-rod' });
  }

  // ——— Per-side steel (right; mirrored to the left) ———
  const side: PartDef[] = [];
  const S0 = { y: 0, z: 0 };
  const Nl = { y: P.rc * Math.cos(P.gN * DEG), z: P.rc * Math.sin(P.gN * DEG) };
  const Kl = { y: P.back.r2 * Math.cos(P.back.g2 * DEG), z: P.back.r2 * Math.sin(P.back.g2 * DEG) };
  // side plate (fixed) — bolted through the deep side rail
  const pl = plateGeom();
  side.push(box('plate-r', 'Side plate', 'steel', v3(PLATE_X.x1 - PLATE_X.x0, pl.y1 - pl.y0, pl.z1 - pl.z0), v3((PLATE_X.x0 + PLATE_X.x1) / 2, (pl.y0 + pl.y1) / 2, (pl.z0 + pl.z1) / 2), { body: 'plate-r' }));
  const g1OnPost = P.G1.z > PLATE_G1_MAXZ;
  if (g1OnPost) {
    const b = postBracketGeom();
    side.push(box('post-bracket-r', 'Front-post bracket', 'steel', v3(POST_BRACKET_X.x1 - POST_BRACKET_X.x0, b.y1 - b.y0, b.z1 - b.z0), v3((POST_BRACKET_X.x0 + POST_BRACKET_X.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2), { body: 'post-bracket-r' }));
  }
  // crank (L3) on the torque tube
  const xc = lx('crank');
  bar(side, 'crank-n-r', 'Crank arm (drive)', 'crank', S0, Nl, xc, 'crank-r');
  bar(side, 'crank-k-r', 'Crank arm (back)', 'crank', S0, Kl, xc, 'crank-r');
  boss(side, 'crank-hub-r', 'Crank hub', 'crank', S0, xc, 'crank-r', 26); // R26: 9.75 mm wall round the Ø32.5 tube socket
  boss(side, 'crank-eye-n-r', 'Crank eye N', 'crank', Nl, xc, 'crank-r', eyeR('n'));
  boss(side, 'crank-eye-k-r', 'Crank eye K', 'crank', Kl, xc, 'crank-r');
  // drive link N→J (L1), frame 'drive' at N, +Y toward J
  const xd = lx('drive');
  bar(side, 'drive-link-r', 'Drive link', 'drive', S0, { y: P.d, z: 0 }, xd, 'drive-r');
  boss(side, 'drive-eye-n-r', 'Drive link eye', 'drive', S0, xd, 'drive-r', eyeR('n'));
  boss(side, 'drive-eye-j-r', 'Drive link eye', 'drive', { y: P.d, z: 0 }, xd, 'drive-r');
  // swing link S (L2), frame at G1
  const xs = lx('S');
  const E1l = { y: P.sE, z: 0 };
  bar(side, 'swing-s-main-r', 'Swing link S', 'S', S0, E1l, xs, 'swing-s-r');
  bar(side, 'swing-s-gj-r', 'Swing link S web', 'S', S0, P.J, xs, 'swing-s-r');
  bar(side, 'swing-s-je-r', 'Swing link S web', 'S', P.J, E1l, xs, 'swing-s-r');
  bar(side, 'swing-s-gv-r', 'Swing link S web', 'S', S0, P.V, xs, 'swing-s-r');
  bar(side, 'swing-s-ve-r', 'Swing link S web', 'S', P.V, E1l, xs, 'swing-s-r');
  for (const [k, at] of [['g1', S0], ['j', P.J], ['e1', E1l], ['v', P.V]] as [string, YZ][]) boss(side, `swing-s-eye-${k}-r`, 'Swing link S eye', 'S', at, xs, 'swing-s-r', eyeR(k));
  // swing link R (L2), frame at G2
  const xr = lx('R');
  bar(side, 'swing-r-r', 'Swing link R', 'R', S0, { y: P.r, z: 0 }, xr, 'swing-r-r');
  boss(side, 'swing-r-eye-g2-r', 'Swing link R eye', 'R', S0, xr, 'swing-r-r', BAR_W / 2);
  boss(side, 'swing-r-eye-f-r', 'Swing link R eye', 'R', { y: P.r, z: 0 }, xr, 'swing-r-r');
  // coupler (L3), frame at E1
  const xcp = lx('C');
  bar(side, 'coupler-ef-r', 'Coupler', 'C', S0, P.eF, xcp, 'coupler-r', 21); // rev 7: the Ø16 V shoulder sweeps inside the coupler window
  bar(side, 'coupler-eq-r', 'Coupler', 'C', S0, P.eQ, xcp, 'coupler-r', 21); // rev 7: 21 wide so the Ø16 V shoulder passes ≥ 3 mm clear
  bar(side, 'coupler-fq-r', 'Coupler', 'C', P.eF, P.eQ, xcp, 'coupler-r', 21); // rev 7: clears the Ø16 V shoulder
  for (const [k, at] of [['e1', S0], ['f', P.eF], ['q', P.eQ]] as [string, YZ][]) boss(side, `coupler-eye-${k}-r`, 'Coupler eye', 'C', at, xcp, 'coupler-r', eyeR(k));
  // fold link (L4), frame at V
  const xu = lx('U');
  bar(side, 'fold-link-r', 'Fold link', 'U', S0, { y: P.u, z: 0 }, xu, 'fold-r');
  boss(side, 'fold-eye-v-r', 'Fold link eye', 'U', S0, xu, 'fold-r', eyeR('v'));
  boss(side, 'fold-eye-w-r', 'Fold link eye', 'U', { y: P.u, z: 0 }, xu, 'fold-r', eyeR('w'));
  // board bracket (L5), rigid with the board, bolted to its edge
  const xb = lx('BB');
  bar(side, 'board-bracket-qw-r', 'Footrest bracket', 'board', P.q, P.w, xb, 'board-bracket-r');
  boss(side, 'board-bracket-eye-q-r', 'Footrest bracket eye', 'board', P.q, xb, 'board-bracket-r', eyeR('q'));
  boss(side, 'board-bracket-eye-w-r', 'Footrest bracket eye', 'board', P.w, xb, 'board-bracket-r', eyeR('w'));
  const stripY = BOARD.thick / 2, stripH = BOARD.thick; // bracket strip bolted to the board edge (board width follows the L5 layer)
  side.push(box('board-bracket-strip-r', 'Footrest bracket strip', 'steel', v3(BAR_T, stripH, BOARD.depth - 40), v3(xb, stripY, 0), { parent: 'board', body: 'board-bracket-r' }));
  bar(side, 'board-bracket-qs-r', 'Footrest bracket web', 'board', P.q, { y: stripY, z: P.q.z + 30 }, xb, 'board-bracket-r');
  bar(side, 'board-bracket-ws-r', 'Footrest bracket web', 'board', P.w, { y: stripY, z: P.w.z + 120 }, xb, 'board-bracket-r');
  // back link K→P (L2), frame at K
  const xbl = lx('backLink');
  bar(side, 'back-link-r', 'Back link', 'backLink', S0, { y: P.back.db, z: 0 }, xbl, 'back-link-r');
  boss(side, 'back-link-eye-k-r', 'Back link eye', 'backLink', S0, xbl, 'back-link-r', BAR_W / 2);
  boss(side, 'back-link-eye-p-r', 'Back link eye', 'backLink', { y: P.back.db, z: 0 }, xbl, 'back-link-r', eyeR('p'));

  // ——— Pins (Ø10 shoulder bolts) and spacer sleeves ———
  const face = (x: number) => [x - BAR_T / 2, x + BAR_T / 2] as const;
  const joint = (id: string, label: string, a: string, ax: readonly [number, number], b: string, bx: readonly [number, number], frame: FrameId | undefined, at: YZ) => {
    JOINTS.push({ id, label, a, b, ax0: ax[0], ax1: ax[1], bx0: bx[0], bx1: bx[1] });
    const x0 = Math.min(ax[0], bx[0]), x1 = Math.max(ax[1], bx[1]); // flush countersunk shoulder bolts / riveted pins
    side.push(pinX(`pin-${id}-r`, `Pivot bolt ${label} Ø${2 * pinR(id)}`, 'steel', pinR(id), x0, x1, at.y, at.z, frame, `pin-${id}-r`));
    const g0 = Math.min(ax[1], bx[1]), g1 = Math.max(ax[0], bx[0]);
    if (SPACER_JOINTS.has(id)) side.push(pinX(`sleeve-${id}-r`, `Clamped hardened spacer ${label} Ø${2 * pinR(id) + 8}/${2 * pinR(id)}`, 'steel', pinR(id) + 4, g0, g1, at.y, at.z, frame, `pin-${id}-r`));
    else if (g1 - g0 > 3.5) side.push(pinX(`sleeve-${id}-r`, `Spacer sleeve ${label}`, 'steel', sleeveR(id), g0, g1, at.y, at.z, frame, `pin-${id}-r`));
    // rev 6: back-link ends carry visible M10 hex heads + nyloc nuts
    if (id === 'k' || id === 'p') {
      side.push({ ...pinX(`pin-${id}-head-r`, `Pivot ${label} bolt head (M10 hex)`, 'steel', 9, x0 - 6, x0, at.y, at.z, frame, `pin-${id}-r`), shade: 'dark' });
      side.push({ ...pinX(`pin-${id}-nut-r`, `Pivot ${label} nyloc nut (M10)`, 'steel', 9, x1, x1 + 8, at.y, at.z, frame, `pin-${id}-r`), shade: 'dark' });
    }
  };
  const g1Ground = g1OnPost ? ([POST_BRACKET_X.x0, POST_BRACKET_X.x1] as const) : ([PLATE_X.x0, PLATE_X.x1] as const);
  joint('g1', 'G1', g1OnPost ? 'post-bracket' : 'plate', g1Ground, 'swing-s', face(xs), 'S', S0);
  joint('g2', 'G2', 'plate', [PLATE_X.x0, PLATE_X.x1], 'swing-r', face(xr), 'R', S0);
  joint('n', 'N', 'crank', face(xc), 'drive', face(xd), 'drive', S0);
  joint('j', 'J', 'drive', face(xd), 'swing-s', face(xs), 'S', P.J);
  joint('e1', 'E1', 'swing-s', face(xs), 'coupler', face(xcp), 'C', S0);
  joint('v', 'V', 'swing-s', face(xs), 'fold', face(xu), 'U', S0);
  joint('f', 'F', 'swing-r', face(xr), 'coupler', face(xcp), 'C', P.eF);
  joint('q', 'Q', 'coupler', face(xcp), 'board-bracket', face(xb), 'C', P.eQ);
  joint('w', 'W', 'fold', face(xu), 'board-bracket', face(xb), 'board', P.w);
  joint('k', 'K', 'crank', face(xc), 'back-link', face(xbl), 'backLink', S0);
  joint('p', 'P', 'back-link', face(xbl), 'back-arm', face(BACK_ARM_X), 'back', Pl);
  side.forEach(addPair);

  // ——— Footrest board (frame 'board', origin at the underside centre) ———
  parts.push(
    box('footboard', 'Footrest board', 'oak', v3(BOARD.width, BOARD.thick, BOARD.depth), v3(0, BOARD.thick / 2, 0), { parent: 'board' }),
    box('foot-leather', 'Footrest pad', 'leather', v3(BOARD.padW, BOARD.pad, BOARD.padD), v3(0, BOARD.thick + BOARD.pad / 2, 0), { parent: 'board' }),
  );
  return { parts };
}

/** Back pivot plate outline (fixed, around H) and its two stand-off bolt heights. */
export function backPlateGeom() {
  const H = mech.back.H;
  return { y0: H.y - 26, y1: H.y + 112, z0: H.z - 26, z1: H.z + 26, standoffs: [H.y + 52, H.y + 92] };
}
/** Side plate outline (y/z extents) from the pivots it carries, 16 mm edge margin around Ø10/Ø20 holes. */
export function plateGeom() {
  const P = mech;
  const holes = [P.O, P.G2, ...(P.G1.z <= PLATE_G1_MAXZ ? [P.G1] : [])];
  const m = 26;
  return {
    y0: Math.min(...holes.map((h) => h.y)) - m,
    y1: Math.min(SIDE_RAIL_Y1 - 8, Math.max(P.O.y + 14 + 18, ...holes.map((h) => h.y + m))), // ≥ 18 mm ligament over the Ø28 shaft bore; top 8 mm under the seat board
    z0: Math.min(...holes.map((h) => h.z)) - m - 20,
    z1: Math.min(PLATE_FRONT_Z, Math.max(...holes.map((h) => h.z)) + m + 20),
  };
}
/** 4 × M8 rail bolts through the side plate: countersunk flush on the plate's inner face (the links pass over it), nut in a counterbore on the rail's outer face (the lever sweeps that face). Corners 14 mm in from the plate edges; the fourth bolt sits on the top edge midway along the free span, clear of the pivot holes. */
export function plateBolts(): YZ[] {
  const pl = plateGeom(), e = 14;
  const holes = [mech.O, mech.G2, ...(mech.G1.z <= PLATE_G1_MAXZ ? [mech.G1] : [])];
  const cands: YZ[] = [];
  for (let z = pl.z0 + e; z <= pl.z1 - e + 1e-9; z += 2) for (const y of [pl.y0 + e, pl.y1 - e]) cands.push({ y, z });
  const room = (c: YZ) => Math.min(...holes.map((h, i) => dist(c, h) - (i === 0 ? 14 : 5)));
  const pick = [cands[0], cands[1], cands[cands.length - 2], cands[cands.length - 1]].filter((c) => room(c) > 12);
  // fill to four with the candidate farthest from the pivot holes and from bolts already chosen
  while (pick.length < 4) {
    let best = cands[0], bs = -Infinity;
    for (const c of cands) { const sc = Math.min(room(c), ...pick.map((b) => dist(b, c) - 9)); if (sc > bs) { bs = sc; best = c; } }
    pick.push(best);
  }
  return pick;
}
export function postBracketGeom() {
  const G = mech.G1;
  return { y0: G.y - 40, y1: Math.min(APRON_Y0 - 4, G.y + 16), z0: Math.min(G.z - 16, FRONT_Z - POST / 2 - 30), z1: FRONT_Z + POST / 2 - 4 };
}

export const missionChair = { parts: build().parts, cushionTop: CUSHION_TOP, apronFrontZ: FRONT_FACE_Z, apronBottomY: APRON_Y0 };
/** Rebuild the chair for other mechanism parameters (used by the check's deliberately-bad variant). */
export interface ChairLayout { shift: number; leverLen?: number; pinsAll10?: boolean; lockRim?: number; lockDelta?: number; gasF1?: number }
export function useMech(p: MechParams, layout: ChairLayout = { shift: DEFAULT_STEEL_SHIFT }): void {
  mech = p;
  PIN_LAYOUT.big = layout.pinsAll10 ? new Set() : BIG_PIN_JOINTS;
  LOCK.rim = layout.lockRim ?? 124;
  LOCK.delta = layout.lockDelta ?? 8;
  faceK = null;
  GAS.F1 = layout.gasF1 ?? 450;
  STEEL_LAYOUT.shift = layout.shift;
  LEVER_LEN = layout.leverLen ?? DEFAULT_LEVER_LEN;
  applyLayout();
  LEVER_MAX_DEG = p.phiMax;
  JOINTS.length = 0;
  missionChair.parts = build().parts;
}

interface Frame { pos: Vec3; quat: Quat }

/** Pose the chair for a lever angle φ in degrees (0 = upright, LEVER_MAX_DEG = full recline). */
export function poseLever(leverDegIn: number, lock?: { sigma?: number }): ReclinePose {
  const leverDeg = Math.min(LEVER_MAX_DEG, Math.max(0, leverDegIn));
  const m = solveMech(mech, leverDeg);
  if (!m) throw new Error(`mechanism did not assemble at φ = ${leverDeg}`);
  const P = mech;
  const fx = (pos: YZ, a: number): Frame => ({ pos: v3(0, pos.y, pos.z), quat: qAxisAngle(AXIS_X, a) });
  const gA = gasA(leverDeg);
  const sigma = Math.min(LOCK.delta, Math.max(0, lock?.sigma ?? sigmaOut(leverDeg)));
  const pp = pawlPose(leverDeg, sigma), lg = lockGeom();
  const frames: Record<FrameId, Frame> = {
    pawl: fx(lg.Pv, pp.psi),
    shield: fx(P.O, -sigma * DEG),
    back: fx(P.back.H, m.rot.back),
    board: fx(m.boardOrigin, m.boardAngle),
    crank: fx(P.O, m.rot.crank),
    drive: fx(m.N, m.rot.drive),
    S: fx(P.G1, m.rot.S),
    R: fx(P.G2, m.rot.R),
    C: fx(m.E1, m.rot.C),
    U: fx(m.V, m.rot.U),
    backLink: fx(m.K, m.rot.backLink),
    gasBody: { pos: v3(0, GAS.B.y, GAS.B.z), quat: alignY(gA.y - GAS.B.y, gA.z - GAS.B.z) },
    gasRod: { pos: v3(0, gA.y, gA.z), quat: alignY(GAS.B.y - gA.y, GAS.B.z - gA.z) },
  };
  const parts: PosedPart[] = missionChair.parts.map((part) => {
    let position = part.position, rotation = part.rotation;
    if (part.parent) {
      const f = frames[part.parent];
      position = add3(f.pos, qRotate(f.quat, part.position));
      rotation = qMul(f.quat, part.rotation);
    }
    return { id: part.id, name: part.name, kind: part.kind, material: part.material, shade: part.shade, size: part.size, position, rotation, body: part.body };
  });
  const pv = (id: string, label: string, p: YZ): PivotInfo => ({ id, label, y: p.y, z: p.z });
  const pivots: PivotInfo[] = [
    pv('O', 'Cross-shaft O (lever + crank)', P.O),
    pv('N', 'Crank pin N (drive link)', m.N),
    pv('K', 'Crank pin K (back link)', m.K),
    pv('G1', 'Ground pivot G1 (swing link S)', P.G1),
    pv('G2', 'Ground pivot G2 (swing link R)', P.G2),
    pv('J', 'Drive pin J on S', m.J),
    pv('E1', 'Coupler pin E1 (S)', m.E1),
    pv('F', 'Coupler pin F (R)', m.F),
    pv('V', 'Fold pin V on S', m.V),
    pv('Q', 'Footrest hinge Q', m.Q),
    pv('W', 'Footrest fold pin W', m.W),
    pv('P', 'Back arm pin P', m.P),
    pv('H', 'Back pivot H', P.back.H),
  ];
  return {
    t: leverDeg / LEVER_MAX_DEG,
    leverDeg,
    backAngle: m.backAngle,
    footAngle: m.boardAngle,
    mech: m,
    parts,
    pivots,
    cushionTop: CUSHION_TOP,
    apronFrontZ: FRONT_FACE_Z,
    apronBottomY: APRON_Y0,
  };
}
/** Pose by lever travel fraction t ∈ [0, 1]. */
export function poseRecliner(t: number): ReclinePose {
  return poseLever(Math.min(1, Math.max(0, t)) * LEVER_MAX_DEG);
}

export function partSizeText(part: Pick<PosedPart, 'name' | 'kind' | 'size'>): string {
  const n = (v: number) => { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
  if (part.kind === 'cylinder') return `${part.name} · Ø ${n(part.size.x * 2)} × ${n(part.size.y)} mm`;
  return `${part.name} · ${n(part.size.x)} × ${n(part.size.y)} × ${n(part.size.z)} mm`;
}

/** Joints that may touch; every other pair needs ≥ 3 mm clearance. */
export function allowedContacts(): AllowedContact[] {
  const pairs: AllowedContact[] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string, reason: string) => {
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(k)) return;
    seen.add(k);
    pairs.push(a < b ? { a, b, reason } : { a: b, b: a, reason });
  };
  const parts = missionChair.parts;
  const ids = new Set(parts.map((p) => p.id));
  // One-piece steel: primitives of the same body (bar + its eyes, a welded plate) are one part.
  const byBody = new Map<string, string[]>();
  for (const p of parts) if (p.body) byBody.set(p.body, [...(byBody.get(p.body) ?? []), p.id]);
  for (const [body, members] of byBody) for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) add(members[i], members[j], `one piece (${body})`);

  for (const p of parts) {
    if (!p.id.startsWith('peg-')) continue;
    const side = p.id.startsWith('peg-r') ? 'r' : 'l';
    const end = p.id.includes('-f-') ? 'front' : 'rear';
    add(p.id, `${end}-post-${side}`, 'through-tenon in post mortise');
    const y = Number(p.id.split('-').pop());
    if (y === STRETCHER_Y) { add(p.id, `side-stretcher-${side}`, 'peg pins stretcher tenon'); add(p.id, `${end}-stretcher`, 'peg at end stretcher'); }
    else if (y === POST_H - 14) add(p.id, `arm-${side}`, 'peg at arm / post joint');
    else { add(p.id, `seat-rail-side-${side}`, 'peg pins side rail tenon'); add(p.id, `seat-rail-${end}`, 'peg at end rail'); }
  }
  for (const side of ['r', 'l']) {
    for (const end of ['front', 'rear']) {
      add(`seat-rail-side-${side}`, `${end}-post-${side}`, 'side rail tenon into post');
      add(`side-stretcher-${side}`, `${end}-post-${side}`, 'stretcher tenon into post');
      add(`arm-${side}`, `${end}-post-${side}`, 'arm seated on post tenon');
      add(`seat-rail-${end}`, `${end}-post-${side}`, 'end rail tenon into post');
      add(`${end}-stretcher`, `${end}-post-${side}`, 'end stretcher tenon');
    }
    add(`seat-cleat-${side}`, `seat-rail-side-${side}`, 'cleat glued + screwed to side rail inner face');
    add(`plate-block-${side}`, `seat-rail-side-${side}`, 'oak spacer block glued + through-bolted to the deep side rail');
    add(`plate-block-${side}`, `plate-${side}`, 'side plate through-bolted to the oak spacer block (load path into the rail)');
    add('shaft', `plate-block-${side}`, 'cross-shaft passes through a clearance bore in the spacer block');
    add(`plate-block-${side}`, `seat-cleat-${side}`, 'seat cleat butts the rear end of the spacer block (glued)');
    add(`plate-block-${side}`, 'seat-board', 'seat board screwed down onto the spacer block top');
    for (const g of ['g1', 'g2']) for (const k of ['pin', 'sleeve']) add(`${k}-${g}-${side}`, `plate-block-${side}`, `${g.toUpperCase()} bolt head recessed in a counterbore in the spacer block behind the plate`);
    add(`seat-cleat-${side}`, 'seat-board', 'seat board rests on cleat');
    add(`pin-back-${side}`, `back-stile-${side}`, 'back pivot shoulder bolt end in a bronze bushing in the stile');
    const bracket = parts.filter((p) => p.body === `back-arm-${side}`).map((p) => p.id);
    for (const id of bracket) {
      add(`pin-back-${side}`, id, 'back pivot shoulder bolt through the steel back-bracket eye');
      add(`back-washer-${side}`, id, 'thrust washer between back bracket and pivot plate');
      add(id, `back-stile-${side}`, 'steel back bracket bolted to the stile outer face (3 × M8 countersunk)');
    }
    for (const id of parts.filter((p) => p.body === `back-pivot-plate-${side}`).map((p) => p.id)) {
      add(`pin-back-${side}`, id, 'back pivot shoulder bolt clamped in the fixed pivot plate');
      add(`pin-back-head-${side}`, id, 'bolt head bears on the pivot plate');
      add(`back-washer-${side}`, id, 'thrust washer between back bracket and pivot plate');
      add(id, `rear-post-${side}`, 'stand-offs bear on / through-bolted to the rear post');
      for (const i of [0, 1]) add(id, `back-standoff-nut-${i}-${side}`, 'M10 stand-off bolt and nut');
    }
    for (const i of [0, 1]) add(`back-standoff-nut-${i}-${side}`, `rear-post-${side}`, 'nut + washer on the rear post outer face');
    add(`pin-back-head-${side}`, `pin-back-${side}`, 'one bolt');
    add(`back-washer-${side}`, `pin-back-${side}`, 'washer on the shoulder bolt');
    add('back-rail-bottom', `back-stile-${side}`, 'back mortise & tenon');
    add('back-rail-top', `back-stile-${side}`, 'back mortise & tenon');
    add(`corbel-upper-${side}`, `arm-${side}`, 'corbel glued under arm');
    add(`corbel-upper-${side}`, `rear-post-${side}`, 'corbel glued/screwed to rear post');
    add(`corbel-lower-${side}`, `rear-post-${side}`, 'corbel glued/screwed to rear post');
    add(`corbel-lower-${side}`, `corbel-upper-${side}`, 'stepped corbel laminations glued');
    add(`plate-${side}`, `seat-rail-side-${side}`, 'side plate through-bolted to deep side rail (load path into oak)');
    if (ids.has(`post-bracket-${side}`)) add(`post-bracket-${side}`, `front-post-${side}`, 'bracket lag-screwed to front-post inner face');
    // Crank welded to the torque tube.
    for (const id of parts.filter((p) => p.body === `crank-${side}`).map((p) => p.id)) add(id, 'torque-tube', 'crank welded to torque tube');
    add('shaft', `plate-${side}`, 'shaft runs in bronze bushing in side plate');
    // Board bracket bolted to the board edge.
    for (const id of parts.filter((p) => p.body === `board-bracket-${side}`).map((p) => p.id)) add(id, 'footboard', 'footrest bracket bolted to board edge');
  }
  add('shaft', 'seat-rail-side-r', 'shaft through flanged bushing in right side rail');
  for (const id of ['lever', 'lever-hub', 'lever-tip']) add(id, 'shaft', 'lever keyed + nutted on shaft');
  add('lever-knob', 'lever-tip', 'oak knob on lever tip stud');
  add('lever-knob', 'lever', 'oak knob on lever tip stud');
  // lever lock
  const sector = parts.filter((p) => p.body === 'lock-sector').map((p) => p.id);
  for (const id of sector) for (const o of ['lever', 'lever-hub', 'shaft', ...sector]) if (o !== id) add(id, o, o === 'shaft' ? 'sector keyed on the shaft' : sector.includes(o) ? 'one sector plate' : 'sector welded to the lever hub');
  const pawl = parts.filter((p) => p.body === 'lock-pawl').map((p) => p.id);
  const bracket = parts.filter((p) => p.body === 'lock-bracket').map((p) => p.id);
  const shield = parts.filter((p) => p.body === 'lock-shield').map((p) => p.id);
  for (const id of pawl) {
    for (const sct of sector) add(id, sct, 'pawl tip rides on / seats in the ratchet teeth');
    for (const o of ['lock-pawl-pin', 'lock-pawl-spring', 'lock-follower']) add(id, o, o === 'lock-follower' ? 'follower pin pressed into the pawl' : o === 'lock-pawl-spring' ? 'torsion spring leg bears on the pawl' : 'pawl turns on its Ø10 shoulder bolt');
    for (const sp of [...pawl]) if (sp !== id) add(id, sp, 'one pawl plate');
  }
  for (const sct of sector) add('lock-follower', sct, 'follower pin passes 1 mm outboard of the sector face (pawl side)');
  for (const sh of shield) {
    add('lock-follower', sh, 'follower pin rides on the shield cam when held off');
    add('lock-drive-pin', sh, 'drive pin runs in the shield slot and drags it at each slot end');
    for (const o of ['shaft', 'shaft-thread', 'lock-shaft-nut', ...shield]) if (o !== sh) add(sh, o, o === 'shaft' ? 'shield turns on a bronze bush on the shaft end' : o === 'shaft-thread' ? 'shaft shoulder 0.5 mm proud of the shield face (nut clamps the shaft, shield turns free)' : o === 'lock-shaft-nut' ? 'thrust washer under the shaft nut' : 'one shield plate');
  }
  for (const b of bracket) {
    for (const o of ['lock-pawl-pin', 'lock-pawl-pin-head', 'lock-standoff-bolt-0', 'lock-standoff-bolt-1', 'lock-standoff-bolt-head-0', 'lock-standoff-bolt-head-1', 'lock-standoff-0', 'lock-standoff-1', 'lock-pawl-spring', ...bracket]) if (o !== b) add(b, o, 'pawl bracket: welded plate, bolted on two stand-offs, holds the pawl pivot');
  }
  for (const o of ['lock-pawl-pin', 'lock-standoff-bolt-0', 'lock-standoff-bolt-1', 'lock-standoff-0', 'lock-standoff-1']) add(o, 'seat-rail-side-r', 'into a threaded insert / onto the rail outer face');
  for (const i of [0, 1]) { add(`lock-standoff-bolt-${i}`, `lock-standoff-${i}`, 'bolt through its stand-off tube'); add(`lock-standoff-bolt-head-${i}`, `lock-standoff-bolt-${i}`, 'bolt head'); }
  add('lock-pawl-pin-head', 'lock-pawl-pin', 'bolt head');
  add('lock-pawl-spring', 'lock-pawl-pin', 'torsion spring coiled on the pivot bolt');
  for (const o of ['lever', 'lever-hub', 'lever-tip']) add('lock-drive-pin', o, 'drive pin pressed into the lever bar');
  for (const o of ['shaft', 'lever-hub', 'lever']) add('lock-shaft-nut', o, 'shaft end nut');
  for (const o of ['shaft', 'lock-shaft-nut', 'lever-hub', 'lever']) add('shaft-thread', o, 'turned M16 end of the cross-shaft');
  for (const side of ['r', 'l']) for (const e of ['f', 'b']) for (const i of [0, 1]) { const id = `drawbore-${e}-${i}-${side}`; add(id, `${e === 'f' ? 'front' : 'rear'}-post-${side}`, 'drawbore peg through the post'); add(id, `seat-rail-side-${side}`, 'drawbore peg through the side-rail tenon'); }
  for (const o of ['plate-r', 'plate-block-r', 'seat-rail-side-r', 'shaft']) add('lock-housing', o, o === 'plate-r' ? 'housing tube welded into the right side plate' : o === 'shaft' ? 'shaft runs in two bronze bushings inside the housing' : 'housing passes through a Ø36 bore');
  // gas spring
  const arm = parts.filter((p) => p.body === 'gas-arm').map((p) => p.id);
  for (const id of arm) { add(id, 'torque-tube', 'spring arm welded to the torque tube'); add(id, 'gas-pin-a', 'pin A through the arm clevis'); add(id, 'shaft', 'shaft inside the torque tube'); }
  add('gas-pin-a', 'gas-eye-a', 'pin A through the rod eye');
  for (const id of parts.filter((p) => p.body === 'gas-anchor').map((p) => p.id)) { add(id, 'gas-pin-b', 'pin B through the anchor clevis'); add(id, 'seat-rail-front', 'anchor base plate screwed to the apron rear face'); }
  add('gas-pin-b', 'gas-eye-b', 'pin B through the body eye');
  for (const a of ['gas-rod', 'gas-eye-a']) for (const b of ['gas-body', 'gas-neck-b']) add(a, b, 'gas spring rod telescopes in its body');
  // Pins: each bolt bears in the two members it joins (and its ground plate/bracket).
  const memberParts = (prefix: string, side: string) => {
    const bodyOf: Record<string, string> = {
      plate: `plate-${side}`, 'post-bracket': `post-bracket-${side}`, crank: `crank-${side}`, drive: `drive-${side}`, 'swing-s': `swing-s-${side}`,
      'swing-r': `swing-r-${side}`, coupler: `coupler-${side}`, fold: `fold-${side}`, 'board-bracket': `board-bracket-${side}`, 'back-link': `back-link-${side}`, 'back-arm': `back-arm-${side}`,
    };
    const body = bodyOf[prefix];
    return parts.filter((p) => p.body === body).map((p) => p.id);
  };
  for (const side of ['r', 'l']) {
    for (const j of JOINTS) {
      for (const id of [`pin-${j.id}-${side}`, `sleeve-${j.id}-${side}`, `pin-${j.id}-head-${side}`, `pin-${j.id}-nut-${side}`]) {
        if (!ids.has(id)) continue;
        for (const m of [...memberParts(j.a, side), ...memberParts(j.b, side)]) add(id, m, `pivot ${j.label}: bolt/sleeve bears in its eye (washer stack)`);
      }
    }
    add(`pin-g2-${side}`, `seat-rail-side-${side}`, 'G2 bolt nut recessed in the rail inner face behind the plate');
    if (!ids.has(`post-bracket-${side}`)) add(`pin-g1-${side}`, `seat-rail-side-${side}`, 'G1 bolt nut recessed in the rail behind the plate');
  }
  add('seat-pad', 'seat-board', 'cushion rests on seat board');
  add('seat-board', 'seat-rail-front', 'seat board rests on apron');
  for (const side of ['r', 'l']) {
    for (const id of parts.filter((p) => p.body === `crank-${side}`).map((p) => p.id)) add(id, 'shaft', 'shaft passes through the crank hub inside the tube');
  }
  for (let i = 0; i < BACK_SLAT_COUNT; i++) {
    add('back-pad', `back-slat-${i}`, 'back cushion against slats');
    add(`back-slat-${i}`, 'back-rail-bottom', 'slat tenon into bottom rail');
    add(`back-slat-${i}`, 'back-rail-top', 'slat tenon into top rail');
  }
  add('back-pad', 'back-rail-bottom', 'back cushion against rail');
  add('back-pad', 'back-rail-top', 'back cushion against rail');
  add('foot-leather', 'footboard', 'pad on footrest board');
  // Keep only pairs that really touch somewhere: rigid / concentric joints touch everywhere, the lock's sliding contacts
  // (pawl on teeth, follower on the shield, drive pin in its slot) only at some poses — sample the same 201 steps as the check, both ways.
  const ds = Array.from({ length: 201 }, (_, i) => (LEVER_MAX_DEG * i) / 200);
  const poses = [...ds.map((d) => poseLever(d)), ...ds.map((d) => poseLever(d, { sigma: sigmaBack(d) }))].map((p) => new Map(p.parts.map((q) => [q.id, q])));
  return pairs.filter((c) => ids.has(c.a) && ids.has(c.b) && poses.some((m) => exactClearance(m.get(c.a)!, m.get(c.b)!, 3) < 3));
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Oak cut list (finished sizes, tenons included in L). */
export function oakCutList(): { name: string; qty: number; L: number; W: number; T: number; tenonMm: number; note: string }[] {
  const railLen = (STILE_X - STILE_W / 2) * 2 + 32;
  return [
    { name: 'Front post', qty: 2, L: POST_H, W: POST, T: POST, tenonMm: 0, note: 'continuous floor to arm; 4 × M6 inserts on inner face for G1 bracket' },
    { name: 'Rear post', qty: 2, L: POST_H, W: POST, T: POST, tenonMm: 0, note: `no pivot bore (rev 6): 2 × Ø11 cross-bores at ${r1(backPlateGeom().standoffs[0])} and ${r1(backPlateGeom().standoffs[1])} from floor for the back-pivot-plate stand-off bolts (M10, washers + nyloc on the outer face)` },
    { name: 'Arm', qty: 2, L: ARM_FRONT - ARM_REAR, W: ARM_W, T: ARM_T, tenonMm: 0, note: 'flat Mission arm, through-tenon on posts' },
    { name: 'Side seat rail (deep)', qty: 2, L: SPAN + 56, W: SIDE_RAIL_Y1 - SIDE_RAIL_Y0, T: RAIL_T, tenonMm: 28, note: 'tenons glued (Titebond III) and drawbored with 2 × Ø9.5 oak pegs each; carries the steel side plate (through-bolted); right rail bored Ø36 for the shaft housing tube; 3 × M8/M10 threaded inserts on the outer face for the pawl bracket' },
    { name: 'Seat cleat', qty: 2, L: Math.round(hasPlateBlock() ? plateGeom().z0 + (SPAN - 8) / 2 : SPAN - 8), W: CLEAT.y1 - CLEAT.y0, T: CLEAT.x1 - CLEAT.x0, tenonMm: 0, note: 'glued + screwed to side rail inner face behind the spacer block; carries the rear of the seat board' },
    ...(hasPlateBlock() ? [{ name: 'Plate spacer block', qty: 2, L: Math.round(plateGeom().z1 - plateGeom().z0), W: Math.round(blockTop() - plateGeom().y0), T: RAIL_INNER_X - PLATE_X.x1, tenonMm: 0, note: `glued + through-bolted (4 × M8) to the deep side rail inner face; carries the side plate ${RAIL_INNER_X - PLATE_X.x1} mm inboard of the rail so all steel stays ≥ 29 mm inside the legs; runs up to the seat board (carries it in place of the cleat); right block: Ø36.5 bore for the shaft housing tube (22 mm below the top); left block: Ø22 blind bore for the shaft end` }] : []),
    { name: 'Front seat rail (apron)', qty: 1, L: POST_X * 2 - POST + 56, W: APRON_Y1 - APRON_Y0, T: POST, tenonMm: 28, note: '' },
    { name: 'Rear seat rail (dropped)', qty: 1, L: POST_X * 2 - POST + 56, W: REAR_RAIL_Y1 - REAR_RAIL_Y0, T: POST, tenonMm: 28, note: `at ${REAR_RAIL_Y0}–${REAR_RAIL_Y1} from floor, below the back arms and back links` },
    { name: 'Side stretcher', qty: 2, L: SPAN + 56, W: 48, T: 28, tenonMm: 28, note: '' },
    { name: 'Front stretcher', qty: 1, L: POST_X * 2 - POST + 56, W: 36, T: 28, tenonMm: 28, note: '' },
    { name: 'Rear stretcher', qty: 1, L: POST_X * 2 - POST + 56, W: 36, T: 28, tenonMm: 28, note: '' },
    { name: 'Seat board', qty: 1, L: SEAT_FRONT - SEAT_REAR, W: SEAT_W, T: SEAT_BOARD_T, tenonMm: 0, note: 'rests on seat cleats + apron; rear edge clear of back arms' },
    { name: 'Back stile', qty: 2, L: 720, W: STILE_W, T: STILE_T, tenonMm: 0, note: `Ø16 bronze bushing for the back pivot shoulder-bolt end; steel back bracket bolted to the outer face (3 × M8 countersunk at ${[55, 110, 160].join(' / ')} mm above the pivot)` },
    { name: 'Back rail', qty: 2, L: railLen, W: 60, T: 20, tenonMm: 16, note: `bottom rail ripped to 50; ${BACK_SLAT_COUNT} slat mortises each` },
    { name: 'Back slat (vertical)', qty: BACK_SLAT_COUNT, L: 630 + 16 - (85 - 16), W: SLAT_W, T: SLAT_T, tenonMm: 16, note: `${Math.round(((STILE_X - STILE_W / 2) * 2 - BACK_SLAT_COUNT * SLAT_W) / (BACK_SLAT_COUNT + 1))} mm gaps; stub tenons into both rails` },
    { name: 'Arm corbel, upper', qty: 2, L: CORBEL_UPPER.len, W: CORBEL_UPPER.h, T: CORBEL_W, tenonMm: 0, note: 'glued + 2 screws into rear post rear face; top glued under arm' },
    { name: 'Arm corbel, lower', qty: 2, L: CORBEL_LOWER.len, W: CORBEL_LOWER.h, T: CORBEL_W, tenonMm: 0, note: 'stepped below upper corbel' },
    { name: 'Footrest board', qty: 1, L: BOARD.depth, W: BOARD.width, T: BOARD.thick, tenonMm: 0, note: `steel brackets bolted to both edges; pad ${BOARD.padW} × ${BOARD.padD} × ${BOARD.pad} leather over foam` },
    { name: 'Lever knob', qty: 1, L: 42, W: 30, T: 30, tenonMm: 0, note: 'turned oak, Ø30, on M8 stud' },
    { name: 'Through tenon peg', qty: 12, L: 72, W: 14, T: 14, tenonMm: 0, note: '' },
    { name: 'Drawbore peg (side-rail tenons)', qty: 8, L: 60, W: 10, T: 10, tenonMm: 0, note: 'riven white oak, shaved to Ø9.5; 2 per side-rail tenon, holes drawbored 1.5 mm toward the shoulder; + 4 spares' },
  ];
}

export interface HardwareRow { name: string; qty: number; section: string; holes: string; spec: string }
/** Steel hardware generated from the mechanism parameters. Hole spacings are pin-centre distances in mm. */
export function hardwareList(): HardwareRow[] {
  const P = mech;
  const L = designLengths(P);
  const f = (v: number) => r1(v).toFixed(1);
  const Nl = { y: P.rc * Math.cos(P.gN * DEG), z: P.rc * Math.sin(P.gN * DEG) };
  const Kl = { y: P.back.r2 * Math.cos(P.back.g2 * DEG), z: P.back.r2 * Math.sin(P.back.g2 * DEG) };
  const pl = plateGeom();
  const plateHoles = [['O (shaft Ø20 bushing, Ø28 bore)', P.O], ['G2 (Ø10)', P.G2], ...(P.G1.z <= PLATE_G1_MAXZ ? [[`G1 (Ø${2 * pinR('g1')})`, P.G1]] : [])] as [string, YZ][];
  const plateTable = plateHoles.map(([n, h]) => `${n}: ${f(h.z - pl.z0)} from rear edge, ${f(h.y - pl.y0)} from bottom edge`).join('; ')
    + '; ' + plateBolts().map((b, i) => `B${i + 1} (Ø9 csk, M8): ${f(b.z - pl.z0)} from rear edge, ${f(b.y - pl.y0)} from bottom edge`).join('; ');
  const rows: HardwareRow[] = [
    { name: 'Side plate', qty: 2, section: `.250" (6.35 mm) A36 HRP&O plate ${f(pl.z1 - pl.z0)} × ${f(pl.y1 - pl.y0)}`, holes: plateTable, spec: `${hasPlateBlock() ? `on a ${RAIL_INNER_X - PLATE_X.x1} mm oak spacer block on the deep side rail inner face, through-bolted with 4 × M8 countersunk bolts (flush inside; nuts counterbored into the rail outer face)` : 'bolted to deep side rail inner face with 4 × M8 countersunk bolts'}; inner face x ${f(PLATE_X.x0)}; lower edge ${f(pl.y0)} above floor, rear edge ${f(FRONT_FACE_Z - pl.z0)} behind front-leg face` },
    { name: 'Crank', qty: 2, section: '.250" A36 plate, 25-wide arms, Ø36 hub', holes: `O–N ${f(L['O–N crank'])}, O–K ${f(L['O–K crank'])}, N–K ${f(L['N–K crank'])} (included angle ${f(Math.abs(((Math.atan2(Nl.z, Nl.y) - Math.atan2(Kl.z, Kl.y)) / DEG + 540) % 360 - 180))}°)`, spec: 'welded to torque tube ends, inboard of each side plate' },
    { name: 'Drive link', qty: 2, section: '25 wide, .250" A36 plate', holes: `N–J ${f(P.d)}`, spec: `overall ${f(P.d + BAR_W)} with R12.5 ends; Ø10 holes with oilite bushings` },
    { name: 'Swing link S (4-hole plate)', qty: 2, section: '.250" A36 plate, 25-wide webs', holes: `G1–E1 ${f(P.sE)}, G1–J ${f(L['G1–J swing S'])}, J–E1 ${f(L['J–E1 swing S'])}, G1–V ${f(L['G1–V swing S'])}, V–E1 ${f(dist(P.V, { y: P.sE, z: 0 }))}`, spec: 'cut from plate (laser/plasma) as one piece' },
    { name: 'Swing link R', qty: 2, section: '25 wide, .250" A36 plate', holes: `G2–F ${f(P.r)}`, spec: `overall ${f(P.r + BAR_W)}` },
    { name: 'Coupler (3-hole plate)', qty: 2, section: '.250" A36 plate, 25-wide webs', holes: `E1–F ${f(L['E1–F coupler'])}, E1–Q ${f(L['E1–Q coupler'])}, F–Q ${f(L['F–Q coupler'])}`, spec: 'one piece' },
    { name: 'Fold link', qty: 2, section: '25 wide, .250" A36 plate', holes: `V–W ${f(P.u)}`, spec: `overall ${f(P.u + BAR_W)}` },
    { name: 'Footrest bracket', qty: 2, section: '.250" A36 plate', holes: `Q–W ${f(L['Q–W board bracket'])}; Q at ${f(P.q.y)} / ${f(P.q.z)} and W at ${f(P.w.y)} / ${f(P.w.z)} (mm below underside / from board centre toward near edge −)`, spec: 'strip bolted to board edge with 3 × M6 into threaded inserts' },
    { name: 'Back link', qty: 2, section: '25 wide, .250" A36 plate', holes: `K–P ${f(P.back.db)}`, spec: `overall ${f(P.back.db + BAR_W)}; compression strut when the sitter leans back (see hand check for buckling)` },
    { name: 'Back bracket', qty: 2, section: '.250" A36 plate, 25-wide legs, Ø36 boss at H', holes: `H–P ${f(P.back.rb)} (${f(P.back.alpha - 180)}° off the stile line), H–top ${BACK_BRACKET_UP}; Ø16 at H, Ø10 at P, 3 × Ø9 csk at 55 / 110 / 160 up the stile leg`, spec: 'L-shaped plate bolted along the stile outer face (3 × M8 countersunk, flush), turns on the Ø16 shoulder bolt in the back pivot plate; the back link pushes P' },
    { name: 'Back pivot plate', qty: 2, section: `.250" A36 plate ${f(backPlateGeom().z1 - backPlateGeom().z0)} × ${f(backPlateGeom().y1 - backPlateGeom().y0)}`, holes: `Ø16 (H) 26 from bottom; 2 × Ø11 at ${f(backPlateGeom().standoffs[0] - backPlateGeom().y0)} / ${f(backPlateGeom().standoffs[1] - backPlateGeom().y0)} from bottom, centred`, spec: `fixed, x ${BACK_PLATE_X.x0}–${BACK_PLATE_X.x1}; stands on 2 × Ø18 × ${POST_X - POST / 2 - BACK_PLATE_X.x1} steel stand-offs, through-bolted M10 × 90 to the rear post` },
    { name: 'Back pivot shoulder bolt', qty: 2, section: `Ø16 × 28 ISO 7379 shoulder screw, M12, head faced to ${BACK_HEAD_T.toFixed(1)} mm`, holes: '', spec: 'head on the pivot plate outer face (visible), shoulder through plate, 3 mm thrust washer and bracket eye, end in a bronze bushing in the stile; nyloc nut' },
    { name: 'Ratchet sector', qty: 1, section: `${LOCK.x1 - LOCK.x0} mm (.313") A36 plate, R${LOCK.rim} sawtooth`, holes: `${LOCK.teeth} teeth, pitch ${f(lockPitch())}° (${f(lockPitch() * DEG * LOCK.root)} mm at the root), ${LOCK.rim - LOCK.root} deep; holds at ${lockStations().map((d) => f(d)).join(' / ')}° of lever; Ø20 keyed bore`, spec: 'welded to the lever hub, keyed on the cross-shaft; tooth faces induction-hardened' },
    { name: 'Pawl', qty: 1, section: `.313" (7.95 mm) A36 plate, ${LOCK.pawl.w} wide, ${f(lockGeom().L)} pivot → tip, R15 pivot boss`, holes: 'Ø10 H8 pivot, Ø8 press hole for the follower pin', spec: 'A36 .313", tip case-hardened (Kasenit) and crowned R60 after reaming; turns on a Ø10 class 12.9 shoulder bolt; torsion spring ≈ 0.6 N·m pushes it into the teeth' },
    { name: 'Pawl bracket', qty: 1, section: '.250" A36 plate, 3 bosses + 2 webs', holes: 'Ø10 H8 (pawl bolt), 2 × Ø9 (stand-off bolts)', spec: 'on 2 × Ø16 stand-off tubes and M8 bolts into threaded inserts in the right rail; carries the pawl bolt in double support with the rail' },
    { name: 'Lock shield (cam plate)', qty: 1, section: `.250" A36 plate: hub, arc slot, cam lobe R${LOCK.cover.r}`, holes: `Ø26 for a Ø20/26 bronze bush; arc slot ${f(LEVER_MAX_DEG - LOCK.delta)}° (lost motion) for the drive pin`, spec: `free on the shaft end outboard of the lever; dragged ${LOCK.delta}° at each end of the travel; 0.5 mm detent dip in the cam flat` },
    { name: 'Lock pins', qty: 3, section: 'Ø8 follower pin, Ø8 drive pin (pressed), Ø10 × 50 ISO 7379 shoulder screw (McMaster 92981A307, 140 ksi)', holes: '', spec: 'drive pin pressed into the lever bar at R60' },
    { name: 'Pawl torsion spring', qty: 1, section: 'Ø1.6 music wire, 6 turns, Ø15 mean', holes: '', spec: '≈ 0.6 N·m at the engaged angle (≈ 11 N at the tip)' },
    { name: 'Shaft housing tube', qty: 1, section: `Ø${2 * LOCK.housingR} × 5 tube, ${f(RAIL_INNER_X + RAIL_T - PLATE_X.x1)} long`, holes: '', spec: 'welded into the right side plate, out through the spacer block and the rail; two Ø20 bronze bushings carry the shaft' },
    { name: 'Gas return spring', qty: 1, section: `${GAS.F1} N (F1), Ø${2 * GAS.bodyR} body / Ø${2 * GAS.rodR} rod, ${GAS.Lext} eye-to-eye, ${GAS.stroke} stroke, progression ${GAS.progression}`, holes: 'Ø8 eyes', spec: `centred under the seat: from a clevis arm on the torque tube (R ${GAS.armR}) to a clevis on the apron rear face; pushes the shaft toward upright` },
    { name: 'Spring arm (clevis)', qty: 2, section: '.250" A36 plate, 25 wide', holes: `tube → pin A ${GAS.armR}`, spec: 'pair welded to the torque tube at the centre, 22.5 mm apart' },
    { name: 'Spring anchor', qty: 1, section: '.250" A36 base plate 60 × 46 + two .250" cheeks', holes: 'Ø8 pin B; 4 × Ø7 screws', spec: 'screwed to the apron rear face (4 × M6 into inserts)' },
    { name: 'Torque tube', qty: 1, section: 'Ø32 × 3 tube', holes: '', spec: `${f(TUBE_HALF * 2)} long between the crank outer faces (cranks welded to its ends), axis ${f(P.O.y)} above floor, ${f(FRONT_FACE_Z - P.O.z)} behind front-leg face` },
    { name: 'Cross-shaft', qty: 1, section: 'Ø20 h7 ground bar, right end turned Ø16 × 16 and threaded M16 × 1.5', holes: '', spec: `Ø20→Ø16 shoulder sits 0.5 mm proud of the lock shield; M16 × 1.5 nyloc nut + Ø16/30 washer clamp on that shoulder so the shield turns free; ${f(LEVER_X + 7 + (hasPlateBlock() ? PLATE_X.x1 + 10 : PLATE_X.x1 - 4))} long; runs in a Ø20 bronze bushing in the left plate and two in the right housing tube; keyed to the lever + lock sector` },
    { name: 'Lever', qty: 1, section: '25 wide, .250" A36 plate', holes: `shaft–knob ${LEVER_LEN}`, spec: `outside right rail at x ${f(LEVER_X - BAR_T / 2)}–${f(LEVER_X + BAR_T / 2)}; ${LEVER0_DEG}° forward of vertical when upright, pulled back ${f(P.phiMax)}° for full recline` },
  ];
  if (P.G1.z > PLATE_G1_MAXZ) rows.splice(1, 0, { name: 'Front-post bracket (G1)', qty: 2, section: '.250" A36 plate', holes: `G1 Ø${2 * pinR('g1')} at ${f(P.G1.y)} above floor, ${f(FRONT_FACE_Z - P.G1.z)} behind front-leg face`, spec: 'lag-screwed to front-post inner face (4 × M6 inserts)' });
  const joints = JOINTS.map((j) => {
    const x0 = Math.min(j.ax0, j.bx0), x1 = Math.max(j.ax1, j.bx1);
    const gap = Math.max(j.ax0, j.bx0) - Math.min(j.ax1, j.bx1);
    const d = 2 * pinR(j.id), big = PIN_LAYOUT.big.has(j.id), hd = j.id === 'k' || j.id === 'p';
    return { name: `Pivot ${j.label}`, qty: 2, section: `Ø${d} ISO 7379 shoulder screw, alloy steel 140 ksi (McMaster 92981A)`, holes: '', spec: `grip ${f(x1 - x0)} mm, ${j.a} ↔ ${j.b}; ${big ? `2 × hardened steel Ø${d}/${d + 4} sleeves in R${eyeR(j.id)} eyes (Ø${d + 4} reamed)` : (THIN_BUSH.has(j.id) ? `2 × PTFE-lined wrapped bushings Ø${d}/12 × 10 (thin wall keeps a 6.5 mm web in the R12.5 eye)` : `2 × oilite Ø${d}/14 flanged bushings`)}, ${gap > 3.5 ? (big ? `long Ø${d} shoulder bridging the ${f(gap)} mm layer gap (washers each side)` : `Ø${2 * sleeveR(j.id)} × 1 wall spacer sleeve ${f(gap)} long (stands in for the washers)`) : `${f(gap)} mm thrust washer`}; ${hd ? 'M10 hex head + nyloc nut (modelled)' : 'flush countersunk / riveted ends'}` };
  });
  rows.push(...joints);
  rows.push({ name: 'Plate bolts', qty: 8, section: `M8 × ${hasPlateBlock() ? 80 : 45} countersunk + nyloc + washer`, holes: '', spec: `4 per plate through ${hasPlateBlock() ? `the plate, the ${RAIL_INNER_X - PLATE_X.x1} mm spacer block and ` : ''}the 32 mm deep side rail; head flush in the plate inner face; nut in Ø24 × 10 counterbore on the rail outer face (lever side)` });
  rows.push({ name: 'Clamped spacer P', qty: 2, section: `hardened steel Ø${2 * pinR('p') + 8}/${2 * pinR('p')}, ${f(Math.max(...JOINTS.filter((j) => j.id === 'p').map((j) => Math.max(j.ax0, j.bx0) - Math.min(j.ax1, j.bx1))))} long`, holes: '', spec: 'closes the back-link ↔ back-bracket layer gap at P: clamped between the bracket eye and the link sleeve flange, so the Ø12 bolt is not a cantilever' });
  rows.push({ name: 'Drawbore pegs (side-rail tenons)', qty: 8, section: 'Ø9.5 (3/8") riven white oak, 60 long (trim flush)', holes: '', spec: '2 per side-rail tenon, through the post; peg hole in the tenon offset 1.5 mm toward the shoulder; glue joint with Titebond III; + 4 spares' });
  return rows;
}

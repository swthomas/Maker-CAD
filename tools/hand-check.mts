/**
 * Hand check of the recliner linkage, from the model: free-body statics of each link at a pose
 * (two-force members: drive link, swing link R, fold link, back link), cross-checked against virtual work on the cross-shaft.
 * Imported by tools/write-design-notes.mts; run directly to print the numbers.
 */
import { LEVER_LEN, LEVER_MAX_DEG, mech, poseLever } from '../src/recliner';
import { solveMech, type MechPose } from '../src/mechanism';
import type { YZ } from '../src/geom3';

const cr = (a: YZ, b: YZ) => a.y * b.z - a.z * b.y;
const sub = (a: YZ, b: YZ): YZ => ({ y: a.y - b.y, z: a.z - b.z });
const add = (a: YZ, b: YZ): YZ => ({ y: a.y + b.y, z: a.z + b.z });
const mul = (a: YZ, k: number): YZ => ({ y: a.y * k, z: a.z * k });
const unit = (a: YZ): YZ => mul(a, 1 / Math.hypot(a.y, a.z));
const mag = (a: YZ) => Math.hypot(a.y, a.z);
const BOARD_DEPTH = 240; // footrest board depth (z extent in its own frame)

/** Far edge of the footrest board (top surface) in world YZ for a mechanism pose. */
function boardTip(m: MechPose): YZ {
  const a = m.boardAngle; // board frame: origin at underside centre, +Z toward far edge after rotation
  const local = { y: 48, z: BOARD_DEPTH / 2 }; // top of pad, far edge
  return add(m.boardOrigin, { y: local.y * Math.cos(a) - local.z * Math.sin(a), z: local.y * Math.sin(a) + local.z * Math.cos(a) });
}

export interface Statics {
  leverDeg: number;
  footLoadN: number; backMomentNm: number;
  T: { drive: number; R: number; fold: number; backLink: number };
  pin: Record<string, number>;
  shaftTorqueNm: number; shaftTorqueVirtualNm: number; leverForceN: number;
}

/** Positive T = tension. footLoad acts straight down at the pad far edge; backMoment acts in the recline sense about H. */
export function statics(leverDeg: number, footLoadN: number, backMomentNm: number): Statics {
  const P = mech;
  const m = solveMech(P, leverDeg)!;
  // ——— footrest board: load at tip, fold link at W, hinge at Q ———
  const tip = boardTip(m);
  const L = { y: -footLoadN, z: 0 };
  const uVW = unit(sub(m.W, m.V));
  const Tfold = cr(sub(tip, m.Q), L) / cr(sub(m.W, m.Q), uVW); // force on board at W = −T·uVW
  const RQ = sub(mul(uVW, Tfold), L); // force from coupler on board at Q
  // ——— coupler: −RQ at Q, R link at F, S at E1 ———
  const uR = unit(sub(m.F, P.G2));
  const TR = cr(sub(m.Q, m.E1), mul(RQ, -1)) / cr(sub(m.F, m.E1), uR); // force on coupler at F = −TR·uR
  const RE = add(RQ, mul(uR, TR)); // force from S on coupler at E1
  // ——— swing link S: −RE at E1, +Tfold·uVW at V, drive at J, ground G1 ———
  const uNJ = unit(sub(m.J, m.N));
  const Td = (cr(sub(m.E1, P.G1), mul(RE, -1)) + cr(sub(m.V, P.G1), mul(uVW, Tfold))) / cr(sub(m.J, P.G1), uNJ);
  const RG1 = mul(add(add(mul(RE, -1), mul(uVW, Tfold)), mul(uNJ, -Td)), -1);
  // ——— back: moment about H in the recline sense, back link K→P ———
  const dphi = 1e-4;
  const m2 = solveMech(P, leverDeg + dphi)!;
  const reclineSign = Math.sign(m2.rot.back - m.rot.back);
  const uKP = unit(sub(m.P, m.K));
  const Mb = backMomentNm * 1000 * reclineSign; // N·mm in rot sense
  const Tb = Mb / cr(sub(m.P, P.back.H), uKP); // force on back arm at P = −Tb·uKP
  // ——— crank: drive link at N, back link at K ———
  const torque = cr(sub(m.N, P.O), mul(uNJ, Td)) + cr(sub(m.K, P.O), mul(uKP, Tb)); // N·mm applied to the crank by the links
  // virtual work cross-check: torque the loads apply to the shaft = −dW/dφ (per rad of crank rotation in rot.crank sense)
  const tip2 = boardTip(m2);
  const dW = L.y * (tip2.y - tip.y) + L.z * (tip2.z - tip.z) + Mb * (m2.rot.back - m.rot.back);
  const dCrank = m2.rot.crank - m.rot.crank;
  const torqueVW = dW / dCrank;
  return {
    leverDeg, footLoadN, backMomentNm,
    T: { drive: Td, R: TR, fold: Tfold, backLink: Tb },
    pin: { N: Math.abs(Td), J: Math.abs(Td), F: Math.abs(TR), G2: Math.abs(TR), V: Math.abs(Tfold), W: Math.abs(Tfold), Q: mag(RQ), E1: mag(RE), G1: mag(RG1), K: Math.abs(Tb), P: Math.abs(Tb) },
    shaftTorqueNm: torque / 1000, shaftTorqueVirtualNm: torqueVW / 1000, leverForceN: Math.abs(torque) / LEVER_LEN,
  };
}

export const MAT = { fy: 250, E: 200000, barW: 25, barT: BAR_T, pinD: 10, bushOD: 14, gap: 3 };
export function memberChecks(F: number, lengthMm: number, compression: boolean) {
  const net = (MAT.barW - MAT.bushOD) * MAT.barT;
  const I = (MAT.barW * MAT.barT ** 3) / 12;
  const Pcr = (Math.PI ** 2 * MAT.E * I) / lengthMm ** 2;
  return { netStress: F / net, Pcr, bucklingSF: compression ? Pcr / F : Infinity };
}
export function pinChecks(F: number) {
  const A = (Math.PI * MAT.pinD ** 2) / 4;
  const Zp = (Math.PI * MAT.pinD ** 3) / 32;
  return { shear: F / A, bearing: F / (MAT.pinD * MAT.barT), bending: (F * (MAT.barT + MAT.gap)) / Zp };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const deg of [0, LEVER_MAX_DEG / 2, LEVER_MAX_DEG]) console.log('back 280 N·m', JSON.stringify(statics(deg, 0, 280), (_k, v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v)));
  for (const deg of [LEVER_MAX_DEG / 2, LEVER_MAX_DEG]) console.log('foot 400 N', JSON.stringify(statics(deg, 400, 0), (_k, v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v)));
  const pz = poseLever(LEVER_MAX_DEG);
  const tip = boardTip(pz.mech);
  console.log('tip at full', tip, 'expected pad top 438 / far edge z', 294 + 418);
}

// ——————————————————— rev 6: per-joint pins, lever lock, gas return spring ———————————————————
import { BAR_T, SPACER_JOINTS, GAS, JOINTS, LOCK, gasA, lockGeom, lockPitch, lockStations, pinR, PIN_LAYOUT, missionChair } from '../src/recliner';
export const LOADS = { serviceFoot: 400, serviceBack: 280, abuseFoot: 1000 };
/** Class 12.9 shoulder bolts: yield ≈ 1080 MPa. Limits: service bending FoS ≥ 3, abuse bending FoS ≥ 1.5; bearing ≤ 100 MPa in oilite (Ø10), ≤ 150 MPa in hardened sleeves (Ø12). */
/** rev 7: derated to McMaster's listing for ISO 7379 alloy shoulder screws (92981A): 140 ksi = 965 MPa tensile; yield taken as 0.9 × 965 = 869 MPa (the 12.9 yield/tensile ratio). */
export const SHOULDER_SCREW = { tensileMPa: 965, yieldMPa: 869, source: 'McMaster-Carr 92981A ISO 7379, 140,000 psi' };
export const PIN_LIMITS = { fy129: SHOULDER_SCREW.yieldMPa, serviceFoS: 3, abuseFoS: 1.5, oilite: 100, hardened: 150 };
const travel = (n = 40) => Array.from({ length: n + 1 }, (_, i) => (LEVER_MAX_DEG * i) / n);
export function jointPinChecks() {
  const service: Record<string, number> = {}, abuse: Record<string, number> = {};
  for (const d of travel()) {
    for (const [foot, back, tgt] of [[LOADS.serviceFoot, 0, service], [0, LOADS.serviceBack, service], [LOADS.serviceFoot, LOADS.serviceBack, service], [LOADS.abuseFoot, 0, abuse], [LOADS.abuseFoot, LOADS.serviceBack, abuse]] as const) {
      const s = statics(d, foot / 2, back / 2); // per side
      for (const [k, v] of Object.entries(s.pin)) tgt[k] = Math.max(tgt[k] ?? 0, v);
    }
  }
  return JOINTS.map((j) => {
    const key = j.label; // N, J, F, G2, V, W, Q, E1, G1, K, P
    const d = 2 * pinR(j.id), gap = SPACER_JOINTS.has(j.id) ? 0 : Math.max(j.ax0, j.bx0) - Math.min(j.ax1, j.bx1); // rev 7: a clamped spacer carries the bolt across the gap
    const Z = (Math.PI * d ** 3) / 32, A = (Math.PI * d * d) / 4;
    const Fs = service[key] ?? 0, Fa = abuse[key] ?? 0;
    const bendS = (Fs * (MAT.barT + gap)) / Z, bendA = (Fa * (MAT.barT + gap)) / Z, bearA = Fa / (d * MAT.barT), shearA = Fa / A;
    const big = PIN_LAYOUT.big.has(j.id), bearLim = big ? PIN_LIMITS.hardened : PIN_LIMITS.oilite;
    const ok = bendS <= PIN_LIMITS.fy129 / PIN_LIMITS.serviceFoS && bendA <= PIN_LIMITS.fy129 / PIN_LIMITS.abuseFoS && bearA <= bearLim;
    return { joint: key, id: j.id, d, gap, Fs, Fa, bendS, bendA, bearA, shearA, bearLim, ok };
  });
}

/** Shaft torque (N·m) the loads put on the lock at a lever angle; worst sign-independent magnitude over the load combinations. */
/**
 * Shaft torque at each lever angle, in LEVER sense (+ = the load drives the chair toward recline, − = toward upright).
 * The crank frame turns at −φ, so lever-sense torque = −(crank-sense torque from statics()).
 */
export function leverTorques(d: number) {
  const L = (f: number, b: number) => -statics(d, f, b).shaftTorqueNm;
  const service = { back: L(0, LOADS.serviceBack), foot: L(LOADS.serviceFoot, 0), both: L(LOADS.serviceFoot, LOADS.serviceBack) };
  const abuse = { foot: L(LOADS.abuseFoot, 0), both: L(LOADS.abuseFoot, LOADS.serviceBack) };
  const all = [...Object.values(service)], allA = [...Object.values(abuse)];
  return { d, service, abuse, holdService: Math.max(0, ...all.map((x) => -x)), holdAbuse: Math.max(0, ...allA.map((x) => -x)), towardRecline: Math.max(0, ...all) };
}
/** The ratchet holds the return (toward-upright) direction only, at the tooth stations. */
export function lockTorques() {
  return lockStations().map((d) => { const t = leverTorques(d); return { d, service: t.holdService, abuse: t.holdAbuse, towardRecline: t.towardRecline, signed: t.service }; });
}
/** Ratchet + pawl sizing: 8 mm S355 sector, 8 mm 42CrMo4 QT pawl (tip hardened, crowned R50), Ø10 class 12.9 pivot. */
export const LOCK_MAT = { sectorFy: 250, pawlFy: 250, pinFy: SHOULDER_SCREW.yieldMPa, hertzLimit: 1500, tipCrownR: 60, E: 200000, nu: 0.3, oakEmbed: 30, springNm: 0.6 };
export function lockSizing() {
  const t = LOCK.x1 - LOCK.x0, R = (LOCK.rim + LOCK.root) / 2, h = LOCK.rim - LOCK.root, contact = h - 1;
  const g = lockGeom(), pitchDeg = lockPitch(), base = pitchDeg * (Math.PI / 180) * LOCK.root;
  const tq = lockTorques();
  const Ts = Math.max(...tq.map((x) => x.service)), Ta = Math.max(...tq.map((x) => x.abuse));
  const a = LOCK.x0 + t / 2 - 382, b = LOCK.shieldX0 + 3 - (LOCK.x0 + t / 2); // pawl → rail face, pawl → bracket mid
  const Estar = LOCK_MAT.E / (2 * (1 - LOCK_MAT.nu ** 2));
  const Apin = (Math.PI * 10 ** 2) / 4, Zpin = (Math.PI * 10 ** 3) / 32;
  const at = (T: number) => {
    const F = (T * 1000) / R;
    return {
      T, F,
      toothBearing: F / (contact * t), toothShear: F / (base * t), toothBend: (F * h * 6) / (t * base ** 2),
      pawlCompression: F / (LOCK.pawl.w * t),
      pinShear: F / (2 * Apin), pinBend: (F * ((a * b) / (a + b))) / Zpin, pinBearing: F / (10 * t),
      tipHertz: Math.sqrt((F * Estar) / (Math.PI * t * LOCK_MAT.tipCrownR)),
      railEmbed: (F * (b / (a + b))) / (10 * 26),
    };
  };
  const s = at(Ts), A = at(Ta);
  const fos = (x: ReturnType<typeof at>) => ({
    toothBearing: LOCK_MAT.sectorFy / x.toothBearing, toothShear: (0.58 * LOCK_MAT.sectorFy) / x.toothShear, toothBend: LOCK_MAT.sectorFy / x.toothBend,
    pawlCompression: LOCK_MAT.pawlFy / x.pawlCompression, pinShear: (0.58 * LOCK_MAT.pinFy) / x.pinShear, pinBend: LOCK_MAT.pinFy / x.pinBend,
    pinBearing: LOCK_MAT.pawlFy / x.pinBearing, tipHertz: LOCK_MAT.hertzLimit / x.tipHertz, railEmbed: LOCK_MAT.oakEmbed / x.railEmbed,
  });
  const I = (LOCK.pawl.w * t ** 3) / 12, Pcr = (Math.PI ** 2 * LOCK_MAT.E * I) / g.L ** 2;
  const springTipN = LOCK_MAT.springNm / (g.L / 1000);
  return { R, t, h, contact, base, pitchDeg, a, b, stations: tq, service: s, abuse: A, fosService: fos(s), fosAbuse: fos(A), pawlBucklingFoS: Pcr / A.F, springTipN, pawlLen: g.L };
}

/** Empty-chair potential energy (J) from the posed part volumes: oak 700, steel 7850, foam pad 80, leather pad 300 kg/m³. */
const RHO: Record<string, number> = { oak: 700e-9, steel: 7850e-9, pad: 80e-9, leather: 300e-9 };
const vol = (p: { kind: string; size: { x: number; y: number; z: number } }) => (p.kind === 'cylinder' ? Math.PI * p.size.x ** 2 * p.size.y : p.size.x * p.size.y * p.size.z);
function potential(d: number): number {
  let u = 0;
  for (const q of poseLever(d).parts) if (!q.id.startsWith('gas-')) u += RHO[q.material] * vol(q) * 9.81 * (q.position.y / 1000);
  return u;
}
/** dU/dφ in N·m per rad of lever travel: > 0 = gravity pushes the empty chair back towards upright. */
export function gravityReturn(d: number): number {
  const h = 0.05, a = Math.max(0, d - h), b = Math.min(LEVER_MAX_DEG, d + h);
  return (potential(b) - potential(a)) / ((b - a) * (Math.PI / 180));
}
export const gasLength = (d: number) => { const A = gasA(d); return Math.hypot(A.y - GAS.B.y, A.z - GAS.B.z); };
export function gasForce(d: number, F1 = GAS.F1): number {
  const s = GAS.Lext - gasLength(d);
  return F1 * (1 + ((GAS.progression - 1) * s) / GAS.stroke);
}
/** Spring torque on the shaft, N·m, > 0 = towards upright (a gas spring pushes its eyes apart; L shrinks as the lever is pulled). */
export function gasTorque(d: number, F1 = GAS.F1): number {
  const h = 0.01, a = Math.max(0, d - h), b = Math.min(LEVER_MAX_DEG, d + h);
  const dLdphi = (gasLength(b) - gasLength(a)) / ((b - a) * (Math.PI / 180)); // mm / rad
  return (gasForce(d, F1) * -dLdphi) / 1000;
}
export function springCurve(F1 = GAS.F1, n = 40) {
  return travel(n).map((d) => {
    const g = gravityReturn(d), s = gasTorque(d, F1);
    return { d, L: gasLength(d), F: gasForce(d, F1), spring: s, gravity: g, net: s + g, knobN: ((s + g) * 1000) / LEVER_LEN };
  });
}
export const RETURN_MIN_NM = 8; // net empty-chair return torque at every pose (beats pivot friction)
export const chairMassKg = () => missionChair.parts.reduce((m, q) => m + RHO[q.material] * vol(q), 0);

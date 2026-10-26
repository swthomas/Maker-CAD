/**
 * Recliner kinematics + clearance check (rev 5, one lever).
 *  · ≥ 101 lever steps from upright to full; every loop re-solved, joint length error < 0.01 mm
 *  · back and footrest monotonic and smooth (no reversals, humps or branch jumps)
 *  · stowed / full footrest targets, floor clearance
 *  · all-pairs ≥ 3 mm (exact for X-prisms) except an explicit, justified allowed-contacts list
 *  · proves it can fail: (a) footrest pivots moved 40 mm along the board must be caught by the clearance test,
 *    (b) G1 raised 40 mm must be rejected (does not assemble); then the design is restored and re-checked
 *  · legs: no steel within 3 mm (3D) of a front or rear leg at any pose (only the back pivot bolt passes through the rear post,
 *    by design), and steel that crosses a leg's side-view (YZ) footprint must sit ≥ 12 mm inboard of it in X;
 *    proven by rebuilding the rev 5 steel X layout, which must fail
 *  · lever vs frame: every lever part (rod, hub, tip boss, knob) ≥ 3 mm from every other part except the shaft it is keyed to,
 *    ≥ 10 mm from any oak / upholstery, and the knob ≥ 30 mm from any oak / upholstery (hand clearance); proven by the rev 5.1 260 mm lever
 *  · lever: the modelled lever (arm, tip, knob) turns with the cross-shaft through the full travel (tip arc asserted)
 *  · writes media/recliner-check.json (summary used by tools/write-design-notes.mts)
 */
import { writeFileSync } from 'node:fs';
import { jointPinChecks, lockSizing, springCurve, RETURN_MIN_NM, PIN_LIMITS } from '../tools/hand-check.mts';
import { GAS, LOCK, lockStations, pawlPose, ratchetR, RatchetLever, sigmaBack, type ChairLayout, allowedContacts, missionChair, mech, poseLever, useMech, DEFAULT_STEEL_SHIFT, LEVER_LEN, LEVER0_DEG, LEVER_MAX_DEG, CUSHION_TOP, FRONT_FACE_Z, BACK_SLAT_COUNT, type PosedPart, type ReclinePose } from '../src/recliner';
import { MECH } from '../src/mechParams';
import { axesOf, exactClearance, halfExtents, xPrism } from './lib/obb';

const STEPS = 200;
const CLEAR_MM = 3;
const DEG = Math.PI / 180;
const deg = (r: number) => r / DEG;

class CheckFail extends Error {}
/** When collecting (bad-variant runs), clearance failures are recorded instead of thrown so we can see them all. */
let collecting: string[] | null = null;
const fail = (msg: string): never => { throw new CheckFail(msg); };
const softFail = (msg: string) => { if (collecting) collecting.push(msg); else fail(msg); };

function corners(part: PosedPart, axis: 'y' | 'z', pick: (a: number, b: number) => number, init: number): number {
  if (part.kind === 'cylinder') return pick(pick(init, part.position[axis] + part.size.x), part.position[axis] - part.size.x);
  let m = init;
  const h = halfExtents(part), ax = axesOf(part.rotation);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) m = pick(m, part.position[axis] + ax[0][axis] * sx * h.x + ax[1][axis] * sy * h.y + ax[2][axis] * sz * h.z);
  return m;
}
const maxY = (p: PosedPart) => corners(p, 'y', Math.max, -Infinity);
const minY = (p: PosedPart) => corners(p, 'y', Math.min, Infinity);
const maxZ = (p: PosedPart) => corners(p, 'z', Math.max, -Infinity);

/** Parts that move with the footrest linkage (board, pad, all footrest steel and its pins). */
const FOOT_IDS = /^(footboard|foot-leather|board-bracket|coupler|fold|swing-s|swing-r|drive|pin-(e1|f|q|w|v|j)|sleeve-(e1|f|q|w|v|j))/;

// ——— Legs ———
const LEG_IDS = ['front-post-r', 'front-post-l', 'rear-post-r', 'rear-post-l'];
const LEG_X_GAP_MM = 12;
/** The only steel allowed to touch a leg: the Ø16 back pivot bolt is meant to pass through the rear post. */
const LEG_EXEMPT: Record<string, string> = {
  // rev 6: the back pivot bolt no longer enters the post (steel-on-steel pivot plate). The only steel touching a leg is the
  // fixed fastening of that plate: two Ø18 stand-offs bearing on the rear post's inner face and their M10 nuts on its outer face.
};
for (const side of ['r', 'l']) for (const i of [0, 1]) {
  LEG_EXEMPT[`back-standoff-${i}-${side}|rear-post-${side}`] = 'fixed stand-off of the back pivot plate, through-bolted to the rear post (designed joint, does not move)';
  LEG_EXEMPT[`back-standoff-nut-${i}-${side}|rear-post-${side}`] = 'M10 nut + washer of the stand-off bolt on the rear post outer face (designed joint, does not move)';
}
interface LegStat { min3d: number; min3dPart: string; min3dAt: string; xGap: number; xGapPart: string; xGapAt: string; nearestInboard: number; nearestInboardPart: string }
function legCheck(poses: ReclinePose[], label: string): Record<string, LegStat> {
  const st: Record<string, LegStat> = {};
  for (const id of LEG_IDS) st[id] = { min3d: Infinity, min3dPart: '', min3dAt: '', xGap: Infinity, xGapPart: '', xGapAt: '', nearestInboard: Infinity, nearestInboardPart: '' };
  const yzOnly = (q: PosedPart): PosedPart => ({ ...q, position: { ...q.position, x: 0 } });
  for (const p of poses) {
    const at = `lever ${p.leverDeg.toFixed(2)}°`;
    for (const legId of LEG_IDS) {
      const leg = p.parts.find((q) => q.id === legId);
      if (!leg) fail(`${label}: leg ${legId} missing from the posed model`);
      const lp = xPrism(leg!)!;
      const inner = legId.endsWith('-r') ? lp.x0 : lp.x1; // leg face toward the chair centre
      const s = st[legId];
      for (const q of p.parts) {
        if (q.material !== 'steel' || LEG_EXEMPT[`${q.id}|${legId}`]) continue;
        const qp = xPrism(q)!;
        const c = exactClearance(q, leg!, 60);
        if (c < s.min3d) Object.assign(s, { min3d: c, min3dPart: q.id, min3dAt: at });
        if (c < CLEAR_MM) softFail(`${label}: leg clearance ${c.toFixed(2)} mm < ${CLEAR_MM} mm: ${q.id} vs ${legId} at ${at}`);
        const gapX = legId.endsWith('-r') ? inner - qp.x1 : qp.x0 - inner; // + = steel inboard of the leg
        const sameSide = legId.endsWith('-r') ? qp.x0 > 0 : qp.x1 < 0;
        if (sameSide && gapX > 0 && gapX < s.nearestInboard) Object.assign(s, { nearestInboard: gapX, nearestInboardPart: q.id });
        // side-view footprint: steel whose YZ outline comes within 3 mm of the leg's YZ outline must be ≥ 12 mm inboard
        if (exactClearance(yzOnly(q), yzOnly(leg!), 10) < CLEAR_MM) {
          const xg = Math.max(lp.x0 - qp.x1, qp.x0 - lp.x1);
          if (xg < s.xGap) Object.assign(s, { xGap: xg, xGapPart: q.id, xGapAt: at });
          if (xg < LEG_X_GAP_MM) softFail(`${label}: leg side-view overlap with only ${xg.toFixed(2)} mm X gap (< ${LEG_X_GAP_MM}): ${q.id} vs ${legId} at ${at}`);
        }
      }
    }
  }
  return st;
}

// ——— Lever vs frame ———
const LEVER_PARTS = ['lever', 'lever-hub', 'lever-tip', 'lever-knob', 'lock-drive-pin'];
const LEVER_OAK_MM = 10, KNOB_HAND_MM = 30;
const LEVER_KEYED = new Set(['shaft']); // lever is keyed + nutted on the cross-shaft
interface LeverStat { any: { c: number; pair: string }; oak: { c: number; pair: string }; knob: { c: number; pair: string } }
function leverFrameCheck(poses: ReclinePose[], label: string): LeverStat {
  const st: LeverStat = { any: { c: Infinity, pair: '' }, oak: { c: Infinity, pair: '' }, knob: { c: Infinity, pair: '' } };
  const wood = (q: PosedPart) => q.material !== 'steel';
  for (const p of poses) {
    const at = `lever ${p.leverDeg.toFixed(2)}°`;
    for (const lid of LEVER_PARTS) {
      const l = p.parts.find((q) => q.id === lid);
      if (!l) fail(`${label}: ${lid} missing`);
      for (const q of p.parts) {
        if (LEVER_PARTS.includes(q.id) || LEVER_KEYED.has(q.id) || q.body === 'lock-sector' || q.id === 'lock-shaft-nut' || (lid === 'lock-drive-pin' && q.body === 'lock-shield')) continue; // sector welded to the lever hub; drive pin runs in the shield slot
        const c = exactClearance(l!, q, 80);
        const pair = `${lid} ↔ ${q.id} @ ${at}`;
        if (c < st.any.c) st.any = { c, pair };
        if (c < CLEAR_MM) softFail(`${label}: lever clearance ${c.toFixed(2)} mm < ${CLEAR_MM} mm: ${pair}`);
        if (!wood(q)) continue;
        if (c < st.oak.c) st.oak = { c, pair };
        if (c < LEVER_OAK_MM) softFail(`${label}: lever-to-oak ${c.toFixed(2)} mm < ${LEVER_OAK_MM} mm: ${pair}`);
        if (lid === 'lever-knob') {
          if (c < st.knob.c) st.knob = { c, pair };
          if (c < KNOB_HAND_MM) softFail(`${label}: knob hand clearance ${c.toFixed(2)} mm < ${KNOB_HAND_MM} mm: ${pair}`);
        }
      }
    }
  }
  return st;
}

// ——— rev 6 mechanism rules: lock, pins, return spring, steel back pivot ———
const LOCK_FOS = { service: 3, abuse: 1.5 };
function mechanismRules(poses: ReclinePose[], label: string, verbose: boolean) {
  // auto-ratchet: teeth face the right way, the pawl seats at every station, and the state machine works out and back
  const st = lockStations();
  if (st.length < 4) softFail(`${label}: lock has only ${st.length} positions`);
  for (const d of st) {
    const pp = pawlPose(d, 0);
    if (!pp.seated) softFail(`${label}: lock state: pawl not seated at the tooth root at lever ${d.toFixed(2)}° (tip radius ${pp.tipR.toFixed(2)}, root ${LOCK.root})`);
    if (!(ratchetR(d - 3) >= LOCK.rim - 0.5 && ratchetR(d + 0.3) < LOCK.rim - 0.5)) softFail(`${label}: lock state: tooth at ${d.toFixed(2)}° does not block return / free recline`);
  }
  const rl = new RatchetLever();
  let outEngagedTo = 0, heldOffBackTo = LEVER_MAX_DEG, blockedAt = NaN;
  for (let d = 0; d <= LEVER_MAX_DEG + 0.25; d += 0.25) { rl.move(Math.min(d, LEVER_MAX_DEG)); if (rl.state === 'engaged') outEngagedTo = rl.phi; }
  const lastTooth = st[st.length - 1];
  if (outEngagedTo < lastTooth + 0.5) softFail(`${label}: lock state: pawl leaves the teeth at ${outEngagedTo.toFixed(2)}° on the way out, before the last tooth (${lastTooth.toFixed(2)}°)`);
  if (rl.state !== 'held-off' || !pawlPose(rl.phi, rl.sigma).heldOff) softFail(`${label}: lock state: pawl not held off at full recline (σ ${rl.sigma.toFixed(2)}°) — the chair could never return`);
  for (let d = LEVER_MAX_DEG; d >= -0.25; d -= 0.25) { rl.move(Math.max(d, 0)); if (rl.state === 'held-off') heldOffBackTo = rl.phi; }
  if (heldOffBackTo > 6) softFail(`${label}: lock state: pawl drops back in at ${heldOffBackTo.toFixed(2)}° on the way back (must stay off until ≤ 6°, i.e. reset only near upright)`);
  if (rl.state !== 'engaged' || !pawlPose(0, rl.sigma).seated) softFail(`${label}: lock state: pawl not reset into the first tooth at upright`);
  { const t = new RatchetLever(); for (let d = 0; d <= 30; d += 0.25) t.move(d); blockedAt = t.move(5); if (Math.abs(blockedAt - st.filter((x) => x <= 30).pop()!) > 1e-9) softFail(`${label}: lock state: lever at 30° pushed back reached ${blockedAt.toFixed(2)}°, not held at the tooth`); }
  // the load the ratchet blocks must be the toward-upright one; toward-recline is the free (body-weight) direction
  const lk = lockSizing();
  for (const [k, v] of Object.entries(lk.fosService)) if (v < LOCK_FOS.service) softFail(`${label}: lock ${k} service FoS ${v.toFixed(2)} < ${LOCK_FOS.service}`);
  for (const [k, v] of Object.entries(lk.fosAbuse)) if (v < LOCK_FOS.abuse) softFail(`${label}: lock ${k} abuse FoS ${v.toFixed(2)} < ${LOCK_FOS.abuse}`);
  if (lk.springTipN < 5) softFail(`${label}: pawl spring only ${lk.springTipN.toFixed(1)} N at the tip`);
  // pins (per-joint diameter and real layer gap)
  const pins = jointPinChecks();
  for (const r of pins) if (!r.ok) softFail(`${label}: pin ${r.joint} Ø${r.d} fails (service bending ${r.bendS.toFixed(0)} / abuse bending ${r.bendA.toFixed(0)} MPa, limits ${(PIN_LIMITS.fy129 / PIN_LIMITS.serviceFoS).toFixed(0)} / ${(PIN_LIMITS.fy129 / PIN_LIMITS.abuseFoS).toFixed(0)}; abuse bearing ${r.bearA.toFixed(0)} MPa, limit ${r.bearLim})`);
  // return spring: empty chair returns from every pose; gas spring stays inside its stroke
  const sc = springCurve(GAS.F1, 50);
  const minNet = sc.reduce((m, r) => (r.net < m.net ? r : m));
  if (minNet.net < RETURN_MIN_NM) softFail(`${label}: spring return torque ${minNet.net.toFixed(1)} N·m < ${RETURN_MIN_NM} at lever ${minNet.d.toFixed(1)}° (empty chair would not return)`);
  const Lmin = Math.min(...sc.map((r) => r.L)), Lmax = Math.max(...sc.map((r) => r.L));
  if (Lmax > GAS.Lext || Lmin < GAS.Lext - GAS.stroke + 2) softFail(`${label}: gas spring length ${Lmin.toFixed(1)}–${Lmax.toFixed(1)} outside its ${GAS.Lext - GAS.stroke}–${GAS.Lext} stroke (2 mm margin)`);
  // back pivot is steel-on-steel: the shoulder bolt stays inside the fixed pivot plate and never enters the rear post
  const p0 = poses[0].parts, g = (id: string) => xPrism(p0.find((x) => x.id === id)!)!;
  for (const side of ['r', 'l']) {
    const pin = g(`pin-back-${side}`), post = g(`rear-post-${side}`), plate = g(`back-pivot-plate-${side}`), br = g(`back-arm-boss-h-${side}`);
    if (Math.min(pin.x1, post.x1) - Math.max(pin.x0, post.x0) > -3) softFail(`${label}: back pivot bolt within 3 mm of the oak rear post (${side})`);
    if (Math.min(pin.x1, br.x1) - Math.max(pin.x0, br.x0) <= 0 || Math.min(pin.x1, plate.x1) - Math.max(pin.x0, plate.x0) <= 0) softFail(`${label}: back pivot bolt does not pass through both the bracket eye and the pivot plate (${side})`);
  }
  if (verbose) {
    console.log(`lock: auto-ratchet, ${st.length} teeth (${st.map((d) => d.toFixed(1)).join(', ')}°); out: engaged to ${outEngagedTo.toFixed(2)}°, held off at full; back: held off down to ${heldOffBackTo.toFixed(2)}°, reset + seated at 0; pushed back from 30° stops at ${blockedAt.toFixed(2)}°; hold (toward upright) service ${lk.service.T.toFixed(0)} N·m → ${lk.service.F.toFixed(0)} N on the tooth, abuse ${lk.abuse.T.toFixed(0)} N·m → ${lk.abuse.F.toFixed(0)} N; min FoS service ${Math.min(...Object.values(lk.fosService)).toFixed(2)}, abuse ${Math.min(...Object.values(lk.fosAbuse)).toFixed(2)}`);
    console.log(`pins: ${pins.map((r) => `${r.joint} Ø${r.d} ${r.bendA.toFixed(0)}/${r.bearA.toFixed(0)}`).join(' · ')} (abuse bending / bearing MPa)`);
    console.log(`spring: gas ${GAS.F1} N, length ${Lmax.toFixed(1)} → ${Lmin.toFixed(1)} (stroke ${GAS.stroke}); empty-chair return torque ${minNet.net.toFixed(1)} N·m min (at ${minNet.d.toFixed(1)}°) ≥ ${RETURN_MIN_NM}`);
  }
  return { lock: lk, lockState: { outEngagedTo, heldOffBackTo, blockedAt }, pins, spring: { minNet: minNet.net, minAt: minNet.d, Lmin, Lmax } };
}

interface Result { mechRules: ReturnType<typeof mechanismRules>; lever: LeverStat; legs: Record<string, LegStat>; atMin: Set<string>; minClear: number; minPair: string; minPlanar: number; minPlanarPair: string; pairs: number; poses: ReclinePose[]; usedAllowed: Set<string>; allowedCount: number }

function run(label: string, verbose: boolean): Result {
  let allowedList: ReturnType<typeof allowedContacts> = [];
  try { allowedList = allowedContacts(); } catch (e) { fail(`${label}: ${(e as Error).message}`); }
  for (const c of allowedList) if (!c.reason || c.reason.length < 6) fail(`allowed contact ${c.a}|${c.b} has no justification`);
  const allowed = new Set(allowedList.map((c) => `${c.a}|${c.b}`));
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const usedAllowed = new Set<string>();
  const poses: ReclinePose[] = [];
  for (let i = 0; i <= STEPS; i++) {
    let p: ReclinePose;
    try { p = poseLever((LEVER_MAX_DEG * i) / STEPS); } catch (e) { fail(`${label}: ${(e as Error).message}`); }
    poses.push(p!);
  }
  let isBack = new Set<ReclinePose>();
  const L = (p: ReclinePose) => `lever ${p.leverDeg.toFixed(2)}°${isBack.has(p) ? ' (return, pawl held off)' : ''}`;
  // ——— kinematics ———
  if (LEVER_MAX_DEG < 40 || LEVER_MAX_DEG > 60) fail(`lever travel ${LEVER_MAX_DEG.toFixed(1)}° outside 40–60°`);
  let maxErr = 0, maxJump = 0;
  const dBack: number[] = [], dFoot: number[] = [];
  poses.forEach((p, i) => {
    for (const part of p.parts) if (![part.position.x, part.position.y, part.position.z].every(Number.isFinite)) fail(`NaN in ${part.id} at ${L(p)}`);
    maxErr = Math.max(maxErr, ...p.mech.jointErrors);
    if (i) {
      const q = poses[i - 1];
      dBack.push(p.backAngle - q.backAngle);
      dFoot.push(p.footAngle - q.footAngle);
      for (const k of ['N', 'J', 'E1', 'F', 'Q', 'V', 'W', 'K', 'P'] as const) maxJump = Math.max(maxJump, Math.hypot(p.mech[k].y - q.mech[k].y, p.mech[k].z - q.mech[k].z));
    }
  });
  if (maxErr >= 0.01) fail(`joint length error ${maxErr} ≥ 0.01 mm`);
  if (dBack.some((d) => d <= 0)) fail('back angle not strictly increasing with lever');
  if (dFoot.some((d) => d >= 0)) fail('footrest angle not strictly decreasing (toward level) with lever');
  // smoothness: step-to-step change of each increment stays small (no humps / kinks / branch flips)
  const kink = (ds: number[]) => Math.max(...ds.slice(1).map((d, i) => Math.abs(d - ds[i]) / Math.max(Math.abs(ds[i]), 1e-9)));
  const kb = kink(dBack), kf = kink(dFoot);
  if (kb > 0.25 || kf > 0.25) fail(`output not smooth (max relative increment change back ${kb.toFixed(2)}, foot ${kf.toFixed(2)})`);
  const stepLen = 3 * Math.max(...poses.slice(1).map((p, i) => Math.hypot(p.mech.N.y - poses[i].mech.N.y, p.mech.N.z - poses[i].mech.N.z)));
  if (maxJump > Math.max(8, 6 * stepLen)) fail(`pin jumped ${maxJump.toFixed(1)} mm in one step (branch flip?)`);
  const p0 = poses[0], p1 = poses[STEPS];
  if (Math.abs(deg(p0.backAngle) - 15) > 0.5) fail(`upright back ${deg(p0.backAngle).toFixed(2)}° (want 15°)`);
  if (deg(p1.backAngle) < 40 || deg(p1.backAngle) > 45) fail(`full back ${deg(p1.backAngle).toFixed(2)}° (want 40–45°)`);
  // ——— footrest targets ———
  const footParts = (p: ReclinePose) => p.parts.filter((x) => FOOT_IDS.test(x.id));
  const board = (p: ReclinePose) => p.parts.filter((x) => x.id === 'footboard' || x.id === 'foot-leather');
  const zFront0 = Math.max(...footParts(p0).map(maxZ));
  if (zFront0 > FRONT_FACE_Z) softFail(`stowed: footrest part ${zFront0.toFixed(1)} forward of the front-leg face ${FRONT_FACE_Z}`);
  const boardTop0 = Math.max(...board(p0).map(maxY));
  if (boardTop0 > missionChair.apronBottomY) softFail(`stowed: footrest board top ${boardTop0.toFixed(1)} above the seat rail bottom ${missionChair.apronBottomY}`);
  const steelTop0 = Math.max(...footParts(p0).map(maxY));
  if (steelTop0 > 380) softFail(`stowed: footrest steel ${steelTop0.toFixed(1)} above the seat rail top 380`);
  const padTop = Math.max(...board(p1).map(maxY));
  if (Math.abs(padTop - CUSHION_TOP) > 10) softFail(`full: pad top ${padTop.toFixed(1)} not within 10 mm of cushion ${CUSHION_TOP}`);
  if (Math.abs(deg(p1.footAngle)) > 3) softFail(`full: footrest tilt ${deg(p1.footAngle).toFixed(2)}° > 3°`);
  const reach = Math.max(...board(p1).map(maxZ)) - FRONT_FACE_Z;
  if (reach < 400) softFail(`full: reach ${reach.toFixed(1)} < 400 mm in front of the leg face`);
  let floorMin = Infinity;
  for (const p of poses) floorMin = Math.min(floorMin, ...footParts(p).map(minY));
  if (floorMin < 30) softFail(`footrest ${floorMin.toFixed(1)} mm above floor (< 30)`);
  // ——— all pairs ———
  let minClear = Infinity, minPair = '', pairs = 0, minPlanar = Infinity, minPlanarPair = '';
  const atMin = new Set<string>();
  const pA = poses[0].parts, pB = poses[STEPS].parts;
  const moves = new Set(pA.filter((a, i) => Math.hypot(a.position.y - pB[i].position.y, a.position.z - pB[i].position.z) > 1e-6 || Math.abs(a.rotation.w - pB[i].rotation.w) > 1e-9).map((a) => a.id));
  // second sweep: the return stroke with the pawl held off by the shield (σ from sigmaBack)
  const back = poses.map((p) => poseLever(p.leverDeg, { sigma: sigmaBack(p.leverDeg) }));
  isBack = new Set(back);
  for (const p of [...poses, ...back]) {
    const parts = p.parts;
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j];
      const k = key(a.id, b.id);
      if (allowed.has(k)) { if (exactClearance(a, b, CLEAR_MM) < CLEAR_MM) usedAllowed.add(k); continue; }
      pairs++;
      const c = exactClearance(a, b, 60);
      if (c < CLEAR_MM) { softFail(`${label}: clearance ${c.toFixed(2)} mm < ${CLEAR_MM} mm: ${a.id} vs ${b.id} at ${L(p)}`); continue; }
      if (c < CLEAR_MM + 0.01) atMin.add(k);
      if (c < minClear) { minClear = c; minPair = `${a.id} ↔ ${b.id} @ ${L(p)}`; }
      if (c < minPlanar && (moves.has(a.id) || moves.has(b.id))) {
        const A = xPrism(a)!, B = xPrism(b)!;
        const overlapX = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) > 0;
        if (overlapX) { minPlanar = c; minPlanarPair = `${a.id} ↔ ${b.id} @ ${L(p)}`; }
      }
    }
  }
  if (verbose) {
    const mid = poses[STEPS / 2];
    const footTxt = (p: ReclinePose) => { const top = Math.max(...board(p).map(maxY)), far = Math.max(...board(p).map(maxZ)); return `board ${deg(p.footAngle).toFixed(1)}°, pad top ${top.toFixed(1)}, far edge ${(far - FRONT_FACE_Z).toFixed(1)} from leg face`; };
    console.log(`lever travel 0 → ${LEVER_MAX_DEG.toFixed(2)}° in ${STEPS} steps (${STEPS + 1} poses); max joint length error ${maxErr.toExponential(2)} mm; max pin step ${maxJump.toFixed(2)} mm`);
    for (const [n, p] of [['upright', p0], ['mid', mid], ['full', p1]] as const) console.log(`  ${n.padEnd(7)} lever ${p.leverDeg.toFixed(2)}° · back ${deg(p.backAngle).toFixed(2)}° · ${footTxt(p)}`);
    console.log(`stowed: foremost footrest part z ${zFront0.toFixed(1)} (leg face ${FRONT_FACE_Z}); board top ${boardTop0.toFixed(1)} (seat rail bottom ${missionChair.apronBottomY}); footrest steel top ${steelTop0.toFixed(1)}`);
    console.log(`full: pad top ${padTop.toFixed(1)} (cushion ${CUSHION_TOP}), tilt ${deg(p1.footAngle).toFixed(2)}°, reach ${reach.toFixed(1)} mm; lowest footrest point over travel ${floorMin.toFixed(1)} mm`);
    console.log(`smoothness: max relative change of step increment back ${kb.toFixed(3)}, foot ${kf.toFixed(3)}`);
  }
  // ——— lever: arm, tip and knob turn with the shaft through the whole travel ———
  {
    const tip = (p: ReclinePose, id: string) => { const q = p.parts.find((x) => x.id === id); if (!q) fail(`${label}: ${id} missing`); return q!.position; };
    const O = mech.O;
    for (const p of poses) {
      const t = tip(p, 'lever-tip');
      const ang = Math.atan2(t.z - O.z, t.y - O.y) / DEG; // degrees forward of vertical
      if (Math.abs(ang - (LEVER0_DEG - p.leverDeg)) > 1e-6) fail(`${label}: lever tip at ${ang.toFixed(3)}° but lever is ${p.leverDeg.toFixed(3)}° (expected ${(LEVER0_DEG - p.leverDeg).toFixed(3)}°)`);
      if (Math.abs(Math.hypot(t.y - O.y, t.z - O.z) - LEVER_LEN) > 1e-6) fail(`${label}: lever tip not on the ${LEVER_LEN} mm radius`);
    }
    const a = tip(poses[0], 'lever-tip'), b = tip(poses[STEPS], 'lever-tip');
    const ka = tip(poses[0], 'lever-knob'), kb2 = tip(poses[STEPS], 'lever-knob');
    const chord = Math.hypot(b.y - a.y, b.z - a.z), want = 2 * LEVER_LEN * Math.sin((LEVER_MAX_DEG * DEG) / 2);
    if (Math.abs(chord - want) > 0.01) fail(`${label}: lever tip moved ${chord.toFixed(2)} mm, expected chord ${want.toFixed(2)} mm`);
    if (Math.abs(Math.hypot(kb2.y - ka.y, kb2.z - ka.z) - want) > 0.01) fail(`${label}: lever knob does not follow the lever tip`);
    if (verbose) console.log(`lever: tip swings ${LEVER0_DEG.toFixed(1)}° → ${(LEVER0_DEG - LEVER_MAX_DEG).toFixed(1)}° from vertical; arc ${(LEVER_LEN * LEVER_MAX_DEG * DEG).toFixed(1)} mm, chord ${chord.toFixed(2)} mm (expected ${want.toFixed(2)}); knob follows`);
  }
  const lever = leverFrameCheck(poses, label);
  if (verbose) console.log(`lever vs frame: min to anything (except its shaft) ${lever.any.c.toFixed(2)} mm (${lever.any.pair}); lever/knob to oak or upholstery ${lever.oak.c.toFixed(2)} mm (${lever.oak.pair}) [≥ ${LEVER_OAK_MM}]; knob to oak ${lever.knob.c.toFixed(2)} mm (${lever.knob.pair}) [≥ ${KNOB_HAND_MM}]`);
  const legs = legCheck(poses, label);
  if (verbose) for (const [id, s] of Object.entries(legs)) console.log(`leg ${id}: min 3D ${s.min3d.toFixed(2)} mm (${s.min3dPart} @ ${s.min3dAt}); min X gap for steel crossing its side-view footprint ${Number.isFinite(s.xGap) ? `${s.xGap.toFixed(2)} mm (${s.xGapPart} @ ${s.xGapAt})` : 'none crosses'}; nearest inboard steel in X ${s.nearestInboard.toFixed(2)} mm (${s.nearestInboardPart})`);
  const mechRules = mechanismRules(poses, label, verbose);
  return { mechRules, lever, legs, atMin, minClear, minPair, minPlanar, minPlanarPair, pairs, poses, usedAllowed, allowedCount: allowedList.length };
}

const good = run('design', true);
{
  const p0 = good.poses[0];
  const slats = p0.parts.filter((p) => p.id.startsWith('back-slat-'));
  if (slats.length !== BACK_SLAT_COUNT) fail(`expected ${BACK_SLAT_COUNT} slats`);
  for (const id of ['front-post-r', 'rear-post-l', 'arm-r', 'corbel-upper-l', 'lever', 'lever-knob', 'plate-r', 'plate-l', 'torque-tube']) if (!p0.parts.some((p) => p.id === id)) fail(`missing ${id}`);
  if (p0.parts.some((p) => /rod|notch/.test(p.id) && !p.id.startsWith('gas-'))) fail('rod-and-notch recline parts still present');
}
console.log(`all-pairs: ${good.pairs} non-joint pair tests over ${good.poses.length} lever poses · ${good.allowedCount} allowed contacts (${good.usedAllowed.size} actually within 3 mm somewhere in travel)`);
console.log(`min clearance ${good.minClear.toFixed(2)} mm (first pair found at that value: ${good.minPair}); 3.00 is the designed thrust-washer gap between adjacent stacked bars and the frame fit gaps`);
console.log(`${good.atMin.size} distinct non-allowed pairs sit within 3.00–3.01 mm somewhere in travel (designed washer / fit gaps)`);
console.log(`min in-plane clearance involving a moving part (parts overlapping in x, i.e. not a stacking gap) ${good.minPlanar.toFixed(2)} mm (${good.minPlanarPair})`);

const unused = allowedContacts().filter((c) => !good.usedAllowed.has(`${c.a}|${c.b}`));
if (unused.length) fail(`${unused.length} allowed contacts never touch (list must be tight): ${unused.slice(0, 5).map((c) => `${c.a}|${c.b}`).join(', ')}`);

// ——— the check must be able to fail ———
const variantLog: { name: string; violations: number; clearanceViolations: number; error: string }[] = [];
function expectRejected(name: string, variant: typeof MECH, needClearance: boolean, layout: ChairLayout = { shift: DEFAULT_STEEL_SHIFT }, mustMatch = /clearance/): void {
  useMech(variant, layout);
  collecting = [];
  let thrown = '';
  try { run(name, false); } catch (e) { if (!(e instanceof CheckFail)) throw e; thrown = e.message; }
  const found = collecting;
  collecting = null;
  useMech(MECH);
  const clash = found.filter((m) => mustMatch.test(m));
  if (!thrown && !found.length) { console.error(`FAIL: deliberately bad variant passed: ${name}`); process.exit(1); }
  if (needClearance && !clash.length) { console.error(`FAIL: ${name} was not caught by the clearance test (${thrown || found[0]})`); process.exit(1); }
  variantLog.push({ name, violations: found.length, clearanceViolations: clash.length, error: thrown });
  console.log(`bad variant rejected as expected — ${name}: ${found.length} violation(s)${thrown ? ` + ${thrown}` : ''}`);
  for (const m of [...found.filter((x) => !/clearance|leg side-view/.test(x)).slice(0, 4), ...clash.slice(0, 4)]) console.log(`    ${m}`);
  if (clash.length > 4) console.log(`    … ${clash.length - 4} more ${mustMatch.source} violations`);
}
// (a) footrest board mounted 40 mm higher on its brackets when stowed (bracket pivots Q, W moved 40 mm along the
//     board): the linkage still assembles, so the clearance test itself must catch it.
expectRejected('footrest pivots moved 40 mm along the board (stowed board 40 mm higher)', { ...MECH, q: { y: MECH.q.y, z: MECH.q.z + 40 }, w: { y: MECH.w.y, z: MECH.w.z + 40 } }, true);
// (b) footrest ground pivot G1 raised 40 mm: linkage no longer closes.
expectRejected('footrest ground pivot G1 raised 40 mm', { ...MECH, G1: { y: MECH.G1.y + 40, z: MECH.G1.z } }, false);
// (c) rev 5 steel X layout (whole stack 35 mm outboard, drive link L1 at x 332–338, 4 mm inside the front post's inner face):
//     the leg rule must catch it.
expectRejected('rev 5 steel X layout (L1 4 mm inboard of the front posts)', MECH, true, { shift: 0 }, /leg side-view/);
// (d) rev 5.1 lever (260 mm): the knob swings to 5 mm under the right arm — the lever-to-oak and knob hand-clearance rules must catch it.
expectRejected('rev 5.1 lever length 260 mm (knob 5 mm under the arm)', MECH, true, { shift: DEFAULT_STEEL_SHIFT, leverLen: 260 }, /lever-to-oak|knob hand/);
// (e) rev 5.1 pins (all Ø10): the per-joint pin check must catch the footrest pins.
expectRejected('all pivot pins Ø10 (rev 5.1 pin sizes)', MECH, true, { shift: DEFAULT_STEEL_SHIFT, pinsAll10: true }, /pin /);
// (f) gas spring too weak (200 N): the empty chair no longer returns upright.
expectRejected('gas spring 200 N instead of 450 N', MECH, true, { shift: DEFAULT_STEEL_SHIFT, gasF1: 200 }, /spring return/);
// (g) shield stroke too short: the pawl is never held off at full, so the chair could not return — the lock state test must catch it.
expectRejected('lock shield lost motion 3° instead of 8° (cam never gets under the pawl)', MECH, true, { shift: DEFAULT_STEEL_SHIFT, lockDelta: 3 }, /lock state/);
// (h) teeth only 2 mm deep (rim 118): tooth bearing / shear must fail.
expectRejected('ratchet teeth 2 mm deep (rim 118 instead of 124)', MECH, true, { shift: DEFAULT_STEEL_SHIFT, lockRim: 118 }, /lock .*FoS/);
if (mech !== MECH) { console.error('FAIL: design not restored'); process.exit(1); }
useMech(MECH);
const again = run('restored design', false);
console.log(`design restored and re-checked: min clearance ${again.minClear.toFixed(2)} mm`);
{
  const r1 = (v: number) => Math.round(v * 100) / 100;
  const pose = (p: ReclinePose) => ({ leverDeg: r1(p.leverDeg), backDeg: r1(deg(p.backAngle)), footDeg: r1(deg(p.footAngle)) });
  const reasons: Record<string, number> = {};
  for (const c of allowedContacts()) reasons[c.reason] = (reasons[c.reason] ?? 0) + 1;
  writeFileSync(new URL('../media/recliner-check.json', import.meta.url), JSON.stringify({
    generatedBy: 'scripts/check-recliner.ts', steps: STEPS, poses: good.poses.length, pairTests: good.pairs, allowedContacts: good.allowedCount, allowedUsed: good.usedAllowed.size,
    allowedByReason: reasons, minClearanceMm: r1(good.minClear), minPair: good.minPair, pairsAtMin: good.atMin.size, minInPlaneMovingMm: r1(good.minPlanar), minInPlanePair: good.minPlanarPair,
    lock: { kind: 'auto-ratchet (pawl + lost-motion shield)', state: good.mechRules.lockState, stations: lockStations().map(r1), service: { T: r1(good.mechRules.lock.service.T), F: r1(good.mechRules.lock.service.F) }, abuse: { T: r1(good.mechRules.lock.abuse.T), F: r1(good.mechRules.lock.abuse.F) }, fosService: Object.fromEntries(Object.entries(good.mechRules.lock.fosService).map(([k, v]) => [k, r1(v)])), fosAbuse: Object.fromEntries(Object.entries(good.mechRules.lock.fosAbuse).map(([k, v]) => [k, r1(v)])) },
    pins: good.mechRules.pins.map((r) => ({ joint: r.joint, d: r.d, gap: r1(r.gap), bendA: r1(r.bendA), bearA: r1(r.bearA), ok: r.ok })),
    spring: { F1: GAS.F1, minReturnNm: r1(good.mechRules.spring.minNet), at: r1(good.mechRules.spring.minAt), Lmin: r1(good.mechRules.spring.Lmin), Lmax: r1(good.mechRules.spring.Lmax) },
    lever: { anyMm: r1(good.lever.any.c), anyPair: good.lever.any.pair, oakMm: r1(good.lever.oak.c), oakPair: good.lever.oak.pair, knobMm: r1(good.lever.knob.c), knobPair: good.lever.knob.pair, leverLen: LEVER_LEN, rules: { any: CLEAR_MM, oak: LEVER_OAK_MM, knob: KNOB_HAND_MM } },
    legs: Object.fromEntries(Object.entries(good.legs).map(([k, v]) => [k, { ...v, min3d: r1(v.min3d), xGap: Number.isFinite(v.xGap) ? r1(v.xGap) : null, nearestInboard: r1(v.nearestInboard) }])), legExempt: LEG_EXEMPT, upright: pose(good.poses[0]), mid: pose(good.poses[STEPS / 2]), full: pose(good.poses[STEPS]), badVariants: variantLog,
  }, null, 2) + '\n');
}
console.log('kinematics + clearance check passed');

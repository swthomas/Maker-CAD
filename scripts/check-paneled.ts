/**
 * Clearance + rules check for the PANELED variant (rev 7-P). Rev 7 itself is checked by scripts/check-recliner.ts (unchanged).
 *  · 201 lever poses × both pawl states (engaged on the way out, held off on the way back)
 *  · all-pairs ≥ 3 mm on the collision set (rev 7 parts + side screens, slate/backer/escutcheon strip covers, skirt,
 *    stub, knob), exact for X-prisms, except a justified allowed-contacts list (every entry must actually touch)
 *  · lever rules carried over from rev 7 and extended to the stub/knob: ≥ 3 mm from everything, ≥ 10 mm from oak/stone,
 *    knob ≥ 30 mm from oak/stone (hand); stub through the slot: reports its margin to the escutcheon, slate and backer
 *  · every sculpted (render-only) shape lies inside its collision envelope
 *  · side screens hide the side plates, lock and gas spring in side view (YZ cover) at every pose
 *  · proves it can fail: a narrow slot and a tall skirt must both be rejected
 *  · writes media/paneled/check.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { LEVER_MAX_DEG, sigmaBack, sigmaOut, type PosedPart, type ReclinePose } from '../src/recliner';
import { exactClearance, xPrism } from '../src/clearance';
import { decoInsideEnvelope, type DecoPart } from '../src/decoGeometry';
import { collisionParts, groupOf, paneledAllowedContacts, paneledWeights, posePaneled, resetPaneledCache, SCREEN, SKIRT, SLOT, STUB, KNOB, STONE, OPENING } from '../src/recliner-paneled';

const STEPS = 200, CLEAR = 3, LEVER_OAK = 10, KNOB_HAND = 30;
const LEVER_PARTS = new Set(['lever', 'lever-hub', 'lever-tip', 'lock-drive-pin', 'lever-stub', 'lever-knob-p']);
const LEVER_SKIP = (lid: string, q: PosedPart) => LEVER_PARTS.has(q.id) || q.id === 'shaft' || q.body === 'lock-sector' || q.id === 'lock-shaft-nut' || (lid === 'lock-drive-pin' && q.body === 'lock-shield');
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
type Box2 = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
function aabb(p: PosedPart): Box2 {
  const X = xPrism(p);
  if (!X) throw new Error(`${p.id} is not an X-prism`);
  const ys = X.poly ? X.poly.map((q) => q.y) : [X.circle!.c.y - X.circle!.r, X.circle!.c.y + X.circle!.r];
  const zs = X.poly ? X.poly.map((q) => q.z) : [X.circle!.c.z - X.circle!.r, X.circle!.c.z + X.circle!.r];
  return { x0: X.x0, x1: X.x1, y0: Math.min(...ys), y1: Math.max(...ys), z0: Math.min(...zs), z1: Math.max(...zs) };
}
const boxGap = (a: Box2, b: Box2) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1));
const wood = (p: PosedPart) => p.material !== 'steel';

function poses(): ReclinePose[] {
  const out: ReclinePose[] = [];
  for (let i = 0; i <= STEPS; i++) { const d = (LEVER_MAX_DEG * i) / STEPS; out.push(posePaneled(d, { sigma: sigmaOut(d) })); }
  for (let i = 0; i <= STEPS; i++) { const d = (LEVER_MAX_DEG * i) / STEPS; out.push(posePaneled(d, { sigma: sigmaBack(d) })); }
  return out;
}

function run(label: string, verbose: boolean) {
  const fails: string[] = [];
  const P = poses();
  const n = P.length;
  const at = (i: number) => `lever ${P[i].leverDeg.toFixed(2)}° ${i <= STEPS ? 'out/engaged' : 'back/held-off'}`;
  const parts0 = collisionParts(P[0]);
  const groups = new Set(parts0.map(groupOf));
  const allowedList = paneledAllowedContacts(groups);
  for (const c of allowedList) if (!c.reason || c.reason.length < 6) fails.push(`allowed ${c.a}|${c.b} unjustified`);
  const allowed = new Set(allowedList.map((c) => key(c.a, c.b)));
  // moving parts
  const last = collisionParts(P[STEPS]), lastById = new Map(last.map((p) => [p.id, p]));
  const backMid = collisionParts(P[STEPS + STEPS / 2]), backById = new Map(backMid.map((p) => [p.id, p]));
  const moves = new Set(parts0.filter((a) => { const b = lastById.get(a.id)!, c = backById.get(a.id)!; return [b, c].some((q) => Math.hypot(a.position.y - q.position.y, a.position.z - q.position.z) > 1e-6 || Math.abs(a.rotation.w - q.rotation.w) > 1e-9 || Math.abs(a.rotation.x - q.rotation.x) > 1e-9); }).map((p) => p.id));
  let pairs = 0, minClear = Infinity, minPair = '';
  const used = new Set<string>();
  const check = (a: PosedPart, b: PosedPart, ba: Box2, bb: Box2, i: number) => {
    const ga = groupOf(a), gb = groupOf(b);
    if (ga === gb) return; // strip cells of one panel
    const k = key(ga, gb);
    if (allowed.has(k)) { if (boxGap(ba, bb) < CLEAR && exactClearance(a, b, CLEAR) < CLEAR) used.add(k); return; }
    if (boxGap(ba, bb) >= CLEAR + 0.5) return; // AABB gap is a lower bound on the exact gap
    pairs++;
    const c = exactClearance(a, b, 60);
    if (c < CLEAR) fails.push(`${label}: clearance ${c.toFixed(2)} mm: ${a.id} vs ${b.id} at ${at(i)}`);
    else if (c < minClear) { minClear = c; minPair = `${a.id} ↔ ${b.id} @ ${at(i)}`; }
  };
  // static × static once (pose 0); anything × moving at every pose
  {
    const st = parts0.filter((p) => !moves.has(p.id)), bx = st.map(aabb);
    for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) check(st[i], st[j], bx[i], bx[j], 0);
  }
  const lever = { any: { c: Infinity, pair: '' }, oak: { c: Infinity, pair: '' }, knob: { c: Infinity, pair: '' } };
  const slot = { esc: Infinity, stone: Infinity, backer: Infinity, escAt: '', stoneAt: '' };
  const hidden: string[] = [];
  const foot = { skirt: Infinity, skirtPair: '', panels: Infinity, panelsPair: '' };
  for (let i = 0; i < n; i++) {
    const parts = collisionParts(P[i]), bx = parts.map(aabb);
    const mv = parts.map((p) => moves.has(p.id));
    for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) if (mv[a] || mv[b]) check(parts[a], parts[b], bx[a], bx[b], i);
    // lever rules
    for (let a = 0; a < parts.length; a++) {
      const L = parts[a];
      if (!LEVER_PARTS.has(L.id)) continue;
      for (let b = 0; b < parts.length; b++) {
        const q = parts[b];
        if (LEVER_SKIP(L.id, q)) continue;
        if (boxGap(bx[a], bx[b]) >= 80) continue;
        const c = exactClearance(L, q, 80), pair = `${L.id} ↔ ${q.id} @ ${at(i)}`;
        if (c < lever.any.c) lever.any = { c, pair };
        if (/^lever-escutcheon/.test(q.id) && L.id === 'lever-stub') { if (c < slot.esc) { slot.esc = c; slot.escAt = at(i); } }
        if (/^side-stone-r/.test(q.id) && L.id === 'lever-stub') { if (c < slot.stone) { slot.stone = c; slot.stoneAt = at(i); } }
        if (/^side-backer-r/.test(q.id) && L.id === 'lever-stub') slot.backer = Math.min(slot.backer, c);
        if (!wood(q)) continue;
        if (c < lever.oak.c) lever.oak = { c, pair };
        if (c < LEVER_OAK) fails.push(`${label}: lever-to-oak/stone ${c.toFixed(2)} mm: ${pair}`);
        if (L.id === 'lever-knob-p') { if (c < lever.knob.c) lever.knob = { c, pair }; if (c < KNOB_HAND) fails.push(`${label}: knob hand clearance ${c.toFixed(2)} mm: ${pair}`); }
      }
    }
    // footrest margins to the skirt and the screens
    for (let a = 0; a < parts.length; a++) {
      if (!/^(footboard|foot-leather|board-bracket|coupler|fold|swing-s|swing-r|drive)/.test(parts[a].id)) continue;
      for (let b = 0; b < parts.length; b++) {
        const q = parts[b];
        const isSkirt = q.id === 'front-skirt', isPanel = /^(side-(stone|backer)|screen-)/.test(q.id);
        if (!isSkirt && !isPanel) continue;
        if (boxGap(bx[a], bx[b]) >= 200) continue;
        const c = exactClearance(parts[a], q, 200);
        if (isSkirt && c < foot.skirt) { foot.skirt = c; foot.skirtPair = `${parts[a].id} ↔ ${q.id} @ ${at(i)}`; }
        if (isPanel && c < foot.panels) { foot.panels = c; foot.panelsPair = `${parts[a].id} ↔ ${q.id} @ ${at(i)}`; }
      }
    }
    // hidden in side view: side-plate, lock and gas-spring steel within the screen's YZ window (frame + slate)
    if (i % 10 === 0) for (let a = 0; a < parts.length; a++) {
      const p = parts[a];
      if (p.material !== 'steel' || LEVER_PARTS.has(p.id) || /^lever-escutcheon/.test(p.id)) continue;
      if (!/^(plate-|lock-|gas-|shaft|crank|pin-k|pin-n|pin-g)/.test(p.id)) continue; // back-link + P joint excluded: back mechanism behind the rear leg (peeks ≤ 2 mm past the leg line)
      const B = bx[a];
      if (B.x1 < 300 && B.x0 > -300) continue;
      if (B.y0 < SCREEN.y0 || B.y1 > SCREEN.y1 || B.z0 < -SCREEN.stileZ[1] || B.z1 > SCREEN.stileZ[1]) hidden.push(`${p.id} @ ${at(i)}`);
    }
  }
  for (const k of allowed) if (!used.has(k)) fails.push(`${label}: allowed contact never touches: ${k}`);
  // envelopes
  let worstEnv = 0, envN = 0;
  for (const p of P[0].parts as DecoPart[]) if (p.deco) { envN++; const r = decoInsideEnvelope(p, 1e-6); worstEnv = Math.max(worstEnv, r.worst); if (!r.ok && p.collide !== false) fails.push(`${label}: sculpted ${p.id} pokes ${r.worst.toFixed(3)} mm outside its envelope`); }
  if (hidden.length) fails.push(`${label}: ${hidden.length} mechanism parts visible past the side screens, e.g. ${hidden.slice(0, 3).join(', ')}`);
  if (verbose) {
    console.log(`${label}: ${n} poses (201 × engaged-out + held-off-back), ${parts0.length} collision parts (${moves.size} moving), ${pairs} exact pair tests, ${allowedList.length} allowed contacts`);
    console.log(`  min clearance ${minClear.toFixed(2)} mm (${minPair})`);
    console.log(`  lever: any ${lever.any.c.toFixed(2)} mm (${lever.any.pair}); oak/stone ${lever.oak.c.toFixed(2)} mm (${lever.oak.pair}); knob ${lever.knob.c.toFixed(2)} mm (${lever.knob.pair})`);
    console.log(`  slot: stub ↔ escutcheon ${slot.esc.toFixed(2)} mm (${slot.escAt}); ↔ slate ${slot.stone.toFixed(2)} mm (${slot.stoneAt}); ↔ backer ${slot.backer.toFixed(2)} mm`);
    console.log(`  footrest: ↔ skirt ${foot.skirt.toFixed(2)} mm (${foot.skirtPair}); ↔ side screens ${foot.panels.toFixed(2)} mm (${foot.panelsPair})`);
    console.log(`  sculpted shapes inside envelopes: ${envN} parts, worst ${worstEnv.toExponential(1)} mm; side-view hiding: ${hidden.length ? hidden.length + ' FAIL' : 'all side-plate / lock / spring steel behind the screens'}`);
  }
  return { fails, minClear, minPair, lever, slot, foot, pairs, nPoses: n, nParts: parts0.length, nMoving: moves.size, allowed: allowedList.length, envN, worstEnv };
}

const good = run('rev 7-P', true);
if (good.fails.length) { console.error(good.fails.slice(0, 25).join('\n')); console.error(`FAIL: ${good.fails.length} problems`); process.exit(1); }
// bad variants must be rejected
function expectRejected(name: string, mutate: () => () => void) {
  const undo = mutate(); resetPaneledCache();
  const r = run(name, false);
  undo(); resetPaneledCache();
  if (!r.fails.length) { console.error(`FAIL: bad variant "${name}" was not rejected`); process.exit(1); }
  console.log(`bad variant rejected: ${name} → ${r.fails[0]}`);
}
expectRejected('slot 4 mm narrower (escutcheon 2 mm off the stub)', () => { const o = SLOT.escHW; SLOT.escHW = STUB.r + 2; return () => { SLOT.escHW = o; }; });
expectRejected('front skirt 10 mm tall on the stretcher (footboard sweep)', () => { const o = { ...SKIRT }; SKIRT.enabled = true; SKIRT.h = 10; return () => { Object.assign(SKIRT, o); }; });
expectRejected('backer 2 mm further inboard (onto the turned shaft end)', () => { const o = SCREEN.backer; (SCREEN as any).backer = [o[0] - 2, o[1]]; return () => { (SCREEN as any).backer = o; }; });
const w = paneledWeights();
mkdirSync('media/paneled', { recursive: true });
const r1 = (x: number) => Math.round(x * 100) / 100;
writeFileSync('media/paneled/check.json', JSON.stringify({ generatedBy: 'scripts/check-paneled.ts', poses: good.nPoses, collisionParts: good.nParts, moving: good.nMoving, pairTests: good.pairs, allowedContacts: good.allowed,
  minClearanceMm: r1(good.minClear), minPair: good.minPair, lever: { anyMm: r1(good.lever.any.c), anyPair: good.lever.any.pair, oakMm: r1(good.lever.oak.c), oakPair: good.lever.oak.pair, knobMm: r1(good.lever.knob.c), knobPair: good.lever.knob.pair },
  slot: { escutcheonMm: r1(good.slot.esc), slateMm: r1(good.slot.stone), backerMm: r1(good.slot.backer), slotWidthEsc: 2 * SLOT.escHW, slotWidthStone: 2 * SLOT.stoneHW, radius: STUB.R },
  footrest: { skirtMm: r1(good.foot.skirt), skirtPair: good.foot.skirtPair, screensMm: r1(good.foot.panels) },
  sculpted: { parts: good.envN, worstOutsideMm: good.worstEnv }, weightsKg: Object.fromEntries(Object.entries(w).map(([k, v]) => [k, r1(v)])),
  stone: { name: STONE.name, t: STONE.t, w: STONE.w, h: STONE.h }, screen: SCREEN, opening: OPENING, knob: KNOB, skirt: SKIRT }, null, 2));
console.log(`weights (kg): ${JSON.stringify(Object.fromEntries(Object.entries(w).map(([k, v]) => [k, r1(v)])))}`);
console.log('rev 7-P paneled check passed');

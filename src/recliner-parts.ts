/**
 * Flat steel parts of the Mission recliner (rev 6), as 2D cut profiles for laser / waterjet / plasma, derived from the
 * model itself (src/recliner.ts) so the DXFs can never disagree with what the clearance check verified.
 *
 * For every steel body whose primitives are X-prisms sharing one x-interval (a plate or flat bar cut from one sheet):
 *   outline  = union of its primitives' YZ sections at the upright pose (boxes → rectangles, bosses → circles), via manifold-3d
 *   holes    = true circles: every pin / bolt / shaft / tube crossing that x-interval inside the outline, plus the plate-bolt,
 *              bracket-bolt and stand-off patterns, each with its finished diameter and role (bushed, keyed, clamped, csk bolt, weld).
 * 2D frame: x = along the chair (world z, + toward the feet), y = up (world y), mm, translated so the outline's min corner is (0, 0)
 * (the spring anchor base plate, which lies across X, uses x = world x, y = world y);
 * `origin` gives the world (y, z) of that corner. Right-hand parts are returned (`qty` counts the mirrored left one).
 *
 * Needs the CSG engine: call `await initCSGNode()` (node) or wait for `onCSGReady` (browser) first.
 */
import { csg, type Pt } from './csg';
import { xPrism } from './clearance';
import { backPlateGeom, LOCK, lockGeom, lockPitch, mech, missionChair, pinR, THIN_BUSH, PIN_LAYOUT, plateBolts, poseLever, type PosedPart } from './recliner';

export type HoleRole = 'bushed-pivot' | 'sleeved-pivot' | 'shoulder-clamped' | 'keyed-shaft' | 'shaft-bushing' | 'weld-socket' | 'csk-bolt' | 'bolt';
export interface FlatHole { c: Pt; d: number; role: HoleRole; note: string }
export interface FlatSteelPart {
  key: string; // body id (right-hand), e.g. 'swing-s-r'
  name: string;
  qty: number;
  thicknessMm: number;
  material: string;
  process: 'laser';
  /** Outer cut loop (CCW) and any internal cut-outs (CW), in the part's 2D frame. */
  outline: { outer: Pt[]; inner: Pt[][] };
  holes: FlatHole[];
  /** World position of the 2D origin and the plate's x-interval at the upright pose (for traceability). */
  origin: { y: number; z: number; x0: number; x1: number };
  sources: string[];
}

const DEG = Math.PI / 180;
const NAMES: Record<string, string> = {
  'plate-r': 'Side plate', 'crank-r': 'Crank', 'drive-r': 'Drive link', 'swing-s-r': 'Swing link S (4-hole plate)', 'swing-r-r': 'Swing link R',
  'coupler-r': 'Coupler (3-hole plate)', 'fold-r': 'Fold link', 'board-bracket-r': 'Footrest bracket', 'back-link-r': 'Back link',
  'back-arm-r': 'Back bracket', 'back-pivot-plate-r': 'Back pivot plate', lever: 'Recline lever', 'lock-sector': 'Lock sector',
  'gas-arm': 'Spring arm', 'gas-anchor': 'Spring anchor cheek', 'lock-pawl': 'Pawl', 'lock-bracket': 'Pawl bracket', 'lock-shield': 'Lock shield (cam plate)', 'post-bracket-r': 'Front-post bracket',
};
const MATERIAL: Record<string, string> = { 'lock-sector': 'A36 steel plate .313"', 'lock-pawl': 'A36 steel plate .313", tip case-hardened after reaming' };
const SEG = 72;

function section(p: PosedPart): [number, number][] {
  const pr = xPrism(p)!;
  if (pr.poly) return pr.poly.map((q) => [q.z, q.y]);
  const out: [number, number][] = [];
  for (let i = 0; i < SEG; i++) { const a = (i / SEG) * 2 * Math.PI; out.push([pr.circle!.c.z + pr.circle!.r * Math.cos(a), pr.circle!.c.y + pr.circle!.r * Math.sin(a)]); }
  return out;
}
const area = (l: [number, number][]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function inside(pt: [number, number], loop: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Which bodies are flat steel parts, and which primitives of them to cut (round stock and fasteners excluded). */
function flatGroups(parts: PosedPart[]) {
  const byBody = new Map<string, PosedPart[]>();
  for (const p of parts) {
    if (p.material !== 'steel' || !p.body) continue;
    if (/^pin-|^torque-tube$|^gas-(body|rod)$|^lock-sector$/.test(p.body)) continue;
    if (p.body.endsWith('-l')) continue; // right-hand only; the left is the mirror image
    if (/bolt head|stand-off|nut/i.test(p.name)) continue; // fasteners / round stock on the body are holes, not outline
    byBody.set(p.body, [...(byBody.get(p.body) ?? []), p]);
  }
  const groups: { key: string; x0: number; x1: number; prims: PosedPart[] }[] = [];
  for (const [body, ps] of byBody) {
    const byX = new Map<string, PosedPart[]>();
    for (const p of ps) { const pr = xPrism(p); if (!pr) continue; const k = `${pr.x0.toFixed(3)}|${pr.x1.toFixed(3)}`; byX.set(k, [...(byX.get(k) ?? []), p]); }
    const sets = [...byX.entries()];
    sets.forEach(([k, prims], i) => {
      const [x0, x1] = k.split('|').map(Number);
      if (prims.length === 1 && prims[0].kind === 'cylinder') return; // a lone round = bar stock, not a profile
      groups.push({ key: sets.length > 1 ? `${body}#${i}` : body, x0, x1, prims });
    });
  }
  return groups;
}

function holeRule(pin: PosedPart, key: string): { d: number; role: HoleRole; note: string } {
  const d = 2 * pin.size.x;
  if (pin.id === 'lock-pawl-pin') return { d: 10, role: 'shoulder-clamped', note: 'Ø10 H8 — pawl pivot, class 12.9 shoulder bolt' };
  if (pin.id === 'lock-follower' || pin.id === 'lock-drive-pin') return { d: 8, role: 'bolt', note: 'Ø8 press fit for the follower / drive pin' };
  if (/^lock-standoff-bolt-/.test(pin.id)) return { d: 9, role: 'bolt', note: 'Ø9 for the M8 stand-off bolt' };
  if (/^pin-back-[rl]$/.test(pin.id)) return key.startsWith('back-pivot-plate') ? { d: 16, role: 'shoulder-clamped', note: 'Ø16 H8 — shoulder bolt clamped in the plate' } : { d: 16, role: 'bushed-pivot', note: 'Ø16 H8 — turns on the Ø16 shoulder' };
  if (/^pin-/.test(pin.id) || /^gas-pin/.test(pin.id)) {
    const j = pin.id.replace(/^pin-/, '').replace(/-[rl]$/, '');
    if (/^gas-pin/.test(pin.id)) return { d: d + 0.3, role: 'bushed-pivot', note: `Ø${d + 0.3} for the M8 shoulder pin` };
    if (/^(plate|post-bracket)-[rl]$/.test(key)) return { d, role: 'shoulder-clamped', note: `Ø${d} H8 — ground pivot: shoulder bolt clamped in the plate, the link turns on it` };
    if (PIN_LAYOUT.big.has(j)) return { d: 2 * pinR(j) + 4, role: 'sleeved-pivot', note: `Ø${2 * pinR(j) + 4} H7 for a pressed hardened Ø${2 * pinR(j)}/${2 * pinR(j) + 4} sleeve (class 12.9 shoulder bolt)` };
    if (THIN_BUSH.has(j)) return { d: d + 2, role: 'bushed-pivot', note: `Ø${d + 2} H7 for a pressed PTFE-lined wrapped bushing Ø${d}/${d + 2} × 10` };
    return { d: d + 4, role: 'bushed-pivot', note: `Ø${d + 4} H7 for a pressed oilite Ø${d}/${d + 4} flanged bushing` };
  }
  if (pin.id === 'shaft' && key === 'lock-shield') return { d: 26, role: 'shaft-bushing', note: 'Ø26 for a Ø20/26 bronze bush on the shaft end (shield turns freely)' };
  if (pin.id === 'shaft') return key === 'plate-r' || key === 'plate-l' ? { d: 28, role: 'shaft-bushing', note: 'Ø28 for the Ø20 bronze bushing (left plate)' } : { d: 20, role: 'keyed-shaft', note: 'Ø20 H7 + 6 mm keyway (keyed to the shaft)' };
  if (pin.id === 'torque-tube') return { d: d + 0.5, role: 'weld-socket', note: `Ø${d + 0.5} — slip over the Ø${d} tube and weld` };
  if (pin.id === 'lock-housing') return { d: d + 0.5, role: 'weld-socket', note: `Ø${d + 0.5} — housing tube welded in` };
  return { d: d + 0.5, role: 'bolt', note: `Ø${d + 0.5} clearance` };
}

/** All flat steel parts with outline loops and hole circles. */
export function flatSteelParts(): FlatSteelPart[] {
  const wasm = csg();
  const pose = poseLever(0), parts = pose.parts;
  const crossers = parts.filter((p) => p.kind === 'cylinder' && xPrism(p)?.circle && (/^pin-(?!.*-(head|nut)-)|^shaft$|^torque-tube$|^lock-housing$|^gas-pin|^lock-pawl-pin$|^lock-follower$|^lock-drive-pin$|^lock-standoff-bolt-/.test(p.id)));
  const out: FlatSteelPart[] = [];
  for (const g of flatGroups(parts)) {
    const base = g.key.split('#')[0];
    const cs = wasm.CrossSection.union(g.prims.map((p) => { const l = section(p); return new wasm.CrossSection([area(l) < 0 ? [...l].reverse() : l]); }));
    const loops = cs.toPolygons().map((l) => l.map((v) => [v[0], v[1]] as [number, number]));
    cs.delete();
    const outerW = loops.reduce((m, l) => (area(l) > area(m) ? l : m), loops[0]);
    const minX = Math.min(...outerW.map((p) => p[0])), minY = Math.min(...outerW.map((p) => p[1]));
    const to = (p: [number, number]): Pt => ({ x: p[0] - minX, y: p[1] - minY });
    const holes: FlatHole[] = [];
    const seen = new Set<string>();
    const addHole = (z: number, y: number, h: { d: number; role: HoleRole; note: string }) => {
      if (!inside([z, y], outerW)) return;
      // a pin of another layer that passes through a cut-out window is clearance, not a hole (it would cut as an island)
      if (loops.some((l) => l !== outerW && inside([z, y], l))) return;
      const k = `${z.toFixed(1)}|${y.toFixed(1)}`;
      if (seen.has(k)) return;
      seen.add(k);
      holes.push({ c: to([z, y]), ...h });
    };
    for (const pin of crossers) {
      const pr = xPrism(pin)!;
      if (Math.min(pr.x1, g.x1) - Math.max(pr.x0, g.x0) <= 1e-6) continue;
      if (pin.body && pin.body === base) continue;
      addHole(pr.circle!.c.z, pr.circle!.c.y, holeRule(pin, base));
    }
    if (base === 'plate-r') for (const b of plateBolts()) addHole(b.z, b.y, { d: 9, role: 'csk-bolt', note: 'Ø9, 90° countersink on the inner face (M8 plate bolt)' });
    if (base === 'plate-r') for (const h of holes) if (h.role === 'shaft-bushing') Object.assign(h, { d: 2 * LOCK.housingR + 0.5, role: 'weld-socket', note: `right plate: Ø${2 * LOCK.housingR + 0.5} for the welded shaft housing tube — the LEFT plate is identical except this hole is Ø28 for a Ø20 bronze bushing` });
    if (base === 'back-arm-r') for (const p of parts.filter((q) => /^back-arm-bolt-\d-r$/.test(q.id))) addHole(p.position.z, p.position.y, { d: 9, role: 'csk-bolt', note: 'Ø9, countersunk on the outer face (M8 into the stile)' });
    if (base === 'lever') {
      const k = parts.find((q) => q.id === 'lever-knob')!;
      addHole(k.position.z, k.position.y, { d: 8.5, role: 'bolt', note: 'Ø8.5 for the M8 knob stud' });
    }
    if (base === 'lock-pawl') { const f = parts.find((q) => q.id === 'lock-follower')!; addHole(f.position.z, f.position.y, { d: 8, role: 'bolt', note: 'Ø8 press fit for the follower pin (stands 1 mm proud of the sector face, outboard)' }); }
    if (base === 'lock-bracket') {
      const g = lockGeom();
      addHole(g.Pv.z, g.Pv.y, { d: 10, role: 'shoulder-clamped', note: 'Ø10 H8 — pawl pivot bolt clamped in the bracket' });
      for (const c of [g.S1, g.S2]) addHole(c.z, c.y, { d: 9, role: 'bolt', note: 'Ø9 for the M8 stand-off bolt into a threaded insert in the rail' });
    }
    if (base === 'back-pivot-plate-r') for (const y of backPlateGeom().standoffs) addHole(mechHz(parts), y, { d: 11, role: 'bolt', note: 'Ø11 for the M10 stand-off bolt' });
    if (g.x1 - g.x0 > 30) continue; // not a YZ profile (the spring anchor base plate lies across X; listed below)
    const inner = loops.filter((l) => l !== outerW).map((l) => (area(l) > 0 ? [...l].reverse() : l).map(to));
    const outer = (area(outerW) < 0 ? [...outerW].reverse() : outerW).map(to);
    out.push({
      key: g.key, name: NAMES[base] ?? g.prims[0].name, qty: /-r$/.test(base) ? 2 : 1,
      thicknessMm: Math.round((g.x1 - g.x0) * 100) / 100, material: MATERIAL[base] ?? 'A36 steel plate .250"', process: 'laser',
      outline: { outer, inner }, holes, origin: { y: minY, z: minX, x0: g.x0, x1: g.x1 }, sources: g.prims.map((p) => p.id),
    });
  }
  // identical profiles of one body (the two spring-arm plates, the two anchor cheeks) → one part, qty summed
  const merged: FlatSteelPart[] = [];
  const sig = (p: FlatSteelPart) => `${p.name}|${p.thicknessMm}|${p.outline.outer.length}|${p.holes.map((h) => `${h.d}@${h.c.x.toFixed(1)},${h.c.y.toFixed(1)}`).join(';')}|${Math.max(...p.outline.outer.map((q) => q.x)).toFixed(1)}`;
  for (const p of out) {
    const m = merged.find((q) => sig(q) === sig(p));
    if (m) { m.qty += p.qty; m.sources.push(...p.sources); } else merged.push({ ...p, key: p.key.split('#')[0] });
  }
  // ratchet sector: exact sawtooth (radial step faces, straight ramps) + R22 hub, in the upright pose (sector frame = world)
  {
    const O = mech.O, C = LOCK.contactDeg, P = lockPitch(), u0 = -6, u1 = LOCK.teeth * P + 4;
    const pt = (u: number, r: number): [number, number] => [O.z + r * Math.sin((C + u) * DEG), O.y + r * Math.cos((C + u) * DEG)];
    const prof: [number, number][] = [pt(u0, LOCK.rim)];
    for (let i = 0; i < LOCK.teeth; i++) prof.push(pt(i * P, LOCK.rim), pt(i * P, LOCK.root));
    for (let u = LOCK.teeth * P; u <= u1 + 1e-9; u += (u1 - LOCK.teeth * P) / 3) prof.push(pt(u, LOCK.rim));
    const fan = [[O.z, O.y] as [number, number], ...prof];
    const hub: [number, number][] = Array.from({ length: 72 }, (_, i) => [O.z + 22 * Math.cos((i / 72) * 2 * Math.PI), O.y + 22 * Math.sin((i / 72) * 2 * Math.PI)]);
    const cs = wasm.CrossSection.union([new wasm.CrossSection([area(fan) < 0 ? [...fan].reverse() : fan]), new wasm.CrossSection([area(hub) < 0 ? [...hub].reverse() : hub])]);
    const loop = cs.toPolygons().map((l) => l.map((v) => [v[0], v[1]] as [number, number])).reduce((m, l) => (Math.abs(area(l)) > Math.abs(area(m)) ? l : m));
    cs.delete();
    const minX = Math.min(...loop.map((q) => q[0])), minY = Math.min(...loop.map((q) => q[1]));
    merged.push({
      key: 'lock-sector', name: 'Ratchet sector', qty: 1, thicknessMm: LOCK.x1 - LOCK.x0, material: 'A36 steel plate .313"', process: 'laser',
      outline: { outer: (area(loop) < 0 ? [...loop].reverse() : loop).map((q) => ({ x: q[0] - minX, y: q[1] - minY })), inner: [] },
      holes: [{ c: { x: O.z - minX, y: O.y - minY }, d: 20, role: 'keyed-shaft', note: `Ø20 H7 + 6 mm keyway (keyed to the shaft); ${LOCK.teeth} teeth, radial faces, induction-harden the tooth faces` }],
      origin: { y: minY, z: minX, x0: LOCK.x0, x1: LOCK.x1 }, sources: missionChair.parts.filter((q) => q.body === 'lock-sector').map((q) => q.id),
    });
  }
  // spring anchor base plate (6 mm, lies across X on the apron's rear face): 60 × 46, 4 × Ø7 at 10.5 mm (1.5 d) from the edges, outboard of the cheeks
  const bp = parts.find((p) => p.id === 'gas-anchor-base')!;
  const W = bp.size.x, H = bp.size.y, e = 10.5;
  merged.push({
    key: 'gas-anchor-base', name: 'Spring anchor base plate', qty: 1, thicknessMm: bp.size.z, material: 'A36 steel plate .250"', process: 'laser',
    outline: { outer: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], inner: [] },
    holes: [[e, e], [W - e, e], [e, H - e], [W - e, H - e]].map(([x, y]) => ({ c: { x, y }, d: 7, role: 'bolt' as const, note: 'Ø7 for M6 screws into inserts in the apron' })),
    origin: { y: bp.position.y - H / 2, z: bp.position.z, x0: bp.position.x - W / 2, x1: bp.position.x + W / 2 }, sources: ['gas-anchor-base'],
  });
  return merged;
}

const mechHz = (parts: PosedPart[]) => parts.find((p) => p.id === 'pin-back-r')!.position.z;

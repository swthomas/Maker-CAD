/** Phase 2: B-rep timeline features on replicad/OpenCascade (node). Volumes are checked against closed forms. */
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';
import { evalNum } from '../src/features/expr';
import type { Feature, Timeline } from '../src/features/types';
import type { Shape } from '../src/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, extra = '') => { if (cond) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const near = (a: number, b: number, rel = 2e-3) => Math.abs(a - b) <= rel * Math.max(1, Math.abs(b));
const rc = await loadKernelNode();
const PI = Math.PI;
const rect = (id: string, x: number, y: number, w: number, h: number): Shape => ({ id, kind: 'rect', x, y, w, h });
const circ = (id: string, cx: number, cy: number, r: number): Shape => ({ id, kind: 'circle', cx, cy, r });
const line = (id: string, ax: number, ay: number, bx: number, by: number): Shape => ({ id, kind: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by } });
const T = (features: Feature[], params: Record<string, number> = {}, rollback: number | null = null): Timeline => ({ features, params, rollback });
const run = (shapes: Shape[], tl: Timeline) => evaluateTimeline(rc, shapes, tl);
const vol = (r: ReturnType<typeof run>, i = 0) => (r.bodies[i] ? rc.measureVolume(r.bodies[i].shape) : NaN);
const err = (r: ReturnType<typeof run>) => r.status.find((s) => s.state === 'error')?.message ?? '';
const E = (id: string, profile: string, depth: number | string, op: 'new' | 'join' | 'cut' | 'intersect' = 'new', extra: object = {}): Feature => ({ id, name: id, type: 'extrude', profile, depth, op, ...extra }) as Feature;
const plate = [rect('r', 0, 0, 100, 60)];

// ——— expressions ———
ok('expr: params and precedence', evalNum('t*2 + (3 - 1)/2', { t: 9 }) === 19);
let bad = ''; try { evalNum('t*', { t: 1 }); } catch (e) { bad = (e as Error).message; }
ok('expr: plain-language error', /expected a number/.test(bad), bad);

// ——— extrude new / join / cut / intersect ———
{
  const r = run(plate, T([E('e1', 'r', 'thick')], { thick: 18 }));
  ok('extrude new (param depth)', near(vol(r), 100 * 60 * 18), String(vol(r)));
  const s = [...plate, rect('r2', 80, 20, 40, 20)];
  ok('extrude join', near(vol(run(s, T([E('e1', 'r', 18), E('e2', 'r2', 18, 'join')]))), 100 * 60 * 18 + 20 * 20 * 18));
  const c = [...plate, circ('c', 50, 30, 10)];
  ok('extrude cut', near(vol(run(c, T([E('e1', 'r', 18), E('e2', 'c', 30, 'cut', { start: -5 })]))), 100 * 60 * 18 - PI * 100 * 18));
  const x = [...plate, circ('c', 100, 30, 20)];
  const ri = run(x, T([E('e1', 'r', 10), E('e2', 'c', 10, 'intersect')]));
  ok('extrude intersect (half disc)', near(vol(ri), (PI * 400 * 10) / 2), String(vol(ri)));
  const nested = [...plate, circ('h', 30, 30, 8)];
  ok('extrude with inner profile → through-hole', near(vol(run(nested, T([E('e1', 'r', 10)]))), 6000 * 10 - PI * 64 * 10));
  ok('cut with no body explains itself', /no body yet/.test(err(run(plate, T([E('e1', 'r', 5, 'cut')])))));
  ok('symmetric extrude centred on the sketch', (() => { const r2 = run(plate, T([E('e1', 'r', 20, 'new', { symmetric: true })])); const b = r2.bodies[0].shape.boundingBox.bounds; return near(b[0][2], -10) && near(b[1][2], 10); })());
}
// ——— closed chain with an arc ———
{
  const chain: Shape[] = [line('a', 0, 0, 100, 0), line('b', 100, 0, 100, 50), { id: 'arc', kind: 'arc', cx: 50, cy: 50, r: 50, a0: 0, a1: PI }, line('d', 0, 50, 0, 0)];
  const r = run(chain, T([E('e1', 'b', 10)]));
  ok('extrude a line+arc chain (exact arc)', near(vol(r), (100 * 50 + (PI * 2500) / 2) * 10), String(vol(r)));
}
// ——— revolve ———
{
  const s = [rect('p', 10, 0, 20, 40), line('ax', 0, 0, 0, 10)];
  const r = run(s, T([{ id: 'rv', name: 'rv', type: 'revolve', profile: 'p', axis: 'ax', angle: 360, op: 'new' }]));
  ok('revolve 360° (tube)', near(vol(r), PI * (900 - 100) * 40), String(vol(r)));
  const h = run(s, T([{ id: 'rv', name: 'rv', type: 'revolve', profile: 'p', axis: 'ax', angle: 90, op: 'new' }]));
  ok('revolve 90°', near(vol(h), (PI * 800 * 40) / 4), String(vol(h)));
}
// ——— fillet / chamfer ———
{
  const base = E('e1', 'r', 20);
  const f = run(plate, T([base, { id: 'f', name: 'f', type: 'fillet', radius: 5, edges: 'vertical' }]));
  ok('fillet vertical edges (r5)', near(vol(f), (6000 - 4 * (25 - (PI * 25) / 4)) * 20), String(vol(f)));
  ok('fillet adds faces', f.bodies[0].shape.faces.length === 10);
  const c = run(plate, T([base, { id: 'c', name: 'c', type: 'chamfer', distance: 4, edges: 'vertical' }]));
  ok('chamfer vertical edges (4)', near(vol(c), (6000 - 4 * 8) * 20));
  const t = run(plate, T([base, { id: 'f', name: 'f', type: 'fillet', radius: 3, edges: 'top' }]));
  ok('fillet top edges', vol(t) < 120000 && vol(t) > 119000 && t.bodies[0].shape.faces.length > 6);
  const big = run(plate, T([base, { id: 'f', name: 'f', type: 'fillet', radius: 40, edges: 'all' }]));
  ok('impossible fillet → plain message, body kept', /couldn’t fillet|smaller radius/.test(err(big)) && near(vol(big), 120000), err(big));
}
// ——— holes ———
{
  const base = E('e1', 'r', 20);
  const H = (extra: object) => run(plate, T([base, { id: 'h', name: 'h', type: 'hole', points: [{ x: 50, y: 30 }], diameter: 6, depth: 'through', ...extra } as Feature]));
  ok('hole: simple through', near(vol(H({ kind: 'simple' })), 120000 - PI * 9 * 20));
  ok('hole: simple blind 8 deep', near(vol(H({ kind: 'simple', depth: 8 })), 120000 - PI * 9 * 8));
  ok('hole: counterbore Ø11 × 6', near(vol(H({ kind: 'counterbore', cbDiameter: 11, cbDepth: 6 })), 120000 - PI * 9 * 14 - PI * 30.25 * 6));
  const cs = vol(H({ kind: 'countersink', csDiameter: 12, csAngle: 90 }));
  const coneH = 3; // (6 - 3)/tan 45°
  const coneV = (PI * coneH * (36 + 18 + 9)) / 3;
  ok('hole: countersink Ø12 × 90°', near(cs, 120000 - coneV - PI * 9 * (20 - coneH)), `${cs}`);
  const tp = H({ kind: 'tapped', thread: 'M6', depth: 12 });
  ok('hole: tapped M6 drills Ø5 and adds a thread note', near(vol(tp), 120000 - PI * 6.25 * 12) && /M6 × 1 tapped 12 deep · tap drill Ø5/.test(tp.notes[0]?.text ?? ''), tp.notes[0]?.text);
  ok('hole: cosmetic thread data (major Ø, depth)', tp.notes[0]?.thread?.r === 3 && tp.notes[0]?.thread?.depth === 12);
  const multi = run(plate, T([base, { id: 'h', name: 'h', type: 'hole', kind: 'simple', points: [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 'cx', y: 40 }], diameter: 4, depth: 'through' }], { cx: 50 }));
  ok('hole: several positions (one by parameter)', near(vol(multi), 120000 - 3 * PI * 4 * 20));
}
// ——— mirror / pattern ———
{
  const s = [rect('r', 10, 0, 20, 10)];
  const m = run(s, T([E('e1', 'r', 5), { id: 'm', name: 'm', type: 'mirror', plane: 'YZ', offset: 0, merge: false }]));
  ok('mirror → new body on the other side', m.bodies.length === 2 && near(m.bodies[1].shape.boundingBox.bounds[0][0], -30));
  const mm = run(s, T([E('e1', 'r', 5), { id: 'm', name: 'm', type: 'mirror', plane: 'YZ', offset: 10, merge: true }]));
  ok('mirror merged (touching faces fuse)', mm.bodies.length === 1 && near(vol(mm), 2000));
  const p = run([circ('c', 0, 0, 5)], T([E('e1', 'c', 10), { id: 'p', name: 'p', type: 'pattern', kind: 'rect', nx: 3, ny: 2, dx: 20, dy: 20, merge: false }]));
  ok('rect pattern 3×2 → 6 bodies', p.bodies.length === 6);
  const pc = run([circ('c', 50, 0, 5)], T([E('e1', 'c', 10), { id: 'p', name: 'p', type: 'pattern', kind: 'circular', count: 6, cx: 0, cy: 0, totalDeg: 360, merge: true }]));
  ok('circular pattern ×6 merged', pc.bodies.length === 1 && near(vol(pc), 6 * PI * 25 * 10));
}
// ——— combine / split ———
{
  const s = [rect('a', 0, 0, 40, 40), rect('b', 20, 20, 40, 40)];
  const two = [E('e1', 'a', 10), E('e2', 'b', 10)];
  ok('combine join', (() => { const r = run(s, T([...two, { id: 'k', name: 'k', type: 'combine', target: 'e1', tools: ['e2'], op: 'join' }])); return r.bodies.length === 1 && near(vol(r), (1600 * 2 - 400) * 10); })());
  ok('combine cut', near(vol(run(s, T([...two, { id: 'k', name: 'k', type: 'combine', target: 'e1', tools: ['e2'], op: 'cut' }]))), 1200 * 10));
  ok('combine intersect (keep tools)', (() => { const r = run(s, T([...two, { id: 'k', name: 'k', type: 'combine', target: 'e1', tools: ['e2'], op: 'intersect', keepTools: true }])); return r.bodies.length === 2 && near(vol(r), 4000); })());
  const sp = run([rect('a', 0, 0, 100, 20)], T([E('e1', 'a', 10), { id: 's', name: 's', type: 'split', plane: 'YZ', offset: 30 }]));
  ok('split → two bodies 30 / 70', sp.bodies.length === 2 && near(vol(sp, 0) + vol(sp, 1), 20000) && [vol(sp, 0), vol(sp, 1)].some((v) => near(v, 6000)));
  ok('split plane outside → message', /doesn’t cross/.test(err(run([rect('a', 0, 0, 100, 20)], T([E('e1', 'a', 10), { id: 's', name: 's', type: 'split', plane: 'YZ', offset: 300 }])))));
}
// ——— shell ———
{
  const r = run(plate, T([E('e1', 'r', 30), { id: 'sh', name: 'sh', type: 'shell', thickness: 2, openFace: 'top' }]));
  ok('shell open top, 2 mm walls', near(vol(r), 100 * 60 * 30 - 96 * 56 * 28, 5e-3), String(vol(r)));
}
// ——— timeline semantics: suppress, rollback, re-edit ———
{
  const s = [...plate, circ('c', 50, 30, 10)];
  const feats: Feature[] = [E('e1', 'r', 18), E('e2', 'c', 30, 'cut', { start: -5 }), { id: 'f', name: 'f', type: 'fillet', radius: 3, edges: 'vertical' }];
  const full = run(s, T(feats));
  const supp = run(s, T(feats.map((f) => (f.id === 'e2' ? { ...f, suppressed: true } : f))));
  ok('suppress skips a feature, later ones still run', supp.status.find((x) => x.id === 'e2')!.state === 'suppressed' && supp.status.find((x) => x.id === 'f')!.state === 'ok' && vol(supp) > vol(full));
  const rb = run(s, T(feats, {}, 1));
  ok('rollback: only features before the bar run', near(vol(rb), 108000 - PI * 100 * 18) && rb.status.filter((x) => x.state === 'rolledback').length === 2);
  const moved = s.map((x) => (x.id === 'c' ? { ...x, r: 5 } : x));
  ok('re-edit the sketch → timeline rebuilds', near(vol(run(moved, T(feats.slice(0, 2)))), 108000 - PI * 25 * 18));
  ok('re-edit a parameter → timeline rebuilds', near(vol(run(plate, T([E('e1', 'r', 'thick')], { thick: 25 }))), 150000));
  const gone = run(plate, T([E('e1', 'nope', 5)]));
  ok('missing profile → plain message', /isn’t a closed shape/.test(err(gone)), err(gone));
}
// ——— mesh + STEP ———
{
  const s = [...plate, circ('c', 50, 30, 10)];
  const r = run(s, T([E('e1', 'r', 18), { id: 'f', name: 'f', type: 'fillet', radius: 5, edges: 'vertical' }, { id: 'h', name: 'h', type: 'hole', kind: 'counterbore', points: [{ x: 20, y: 20 }], diameter: 6, cbDiameter: 11, cbDepth: 5, depth: 'through' }]));
  const m = meshResult(rc, r);
  ok('mesh: triangles, normals and edges for the view', m.bodies[0].index.length > 300 && m.bodies[0].normal.length === m.bodies[0].position.length && m.bodies[0].edges.length > 100);
  const step = await stepOf(rc, r).text();
  ok('solid STEP: B-rep with cylindrical faces', /MANIFOLD_SOLID_BREP/.test(step) && /CYLINDRICAL_SURFACE/.test(step) && /AUTOMOTIVE_DESIGN|AP214|CONFIG_CONTROL|AP242/i.test(step));
  ok('STEP names the body', /Body 1/.test(step));
}
console.log(`\nkernel features: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

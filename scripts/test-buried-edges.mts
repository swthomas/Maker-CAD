/**
 * Gauge r18b item 4: the dotted line down the rb1 sleeve corners was the wood end block's corner edge, 0.35 mm under
 * the sleeve's rounded outer corner (a 1-px line at a convex corner pokes through the receding faces beside it).
 * src/buriedEdges.ts leaves out edge segments lying strictly inside another part's solid. Checked on Gauge's r17 rb1
 * build (gauge-r18b/qa-rb1-sleeve) with the viewport's own edge geometry (EdgesGeometry 25° of parts3d.viewGeometry).
 * r18c: widened to Gauge's r17 bed and sofa and the mitre table, each dropped segment re-checked along its whole length
 * against a real part mesh (so seams, sleeve laps, mitres and slat edges stay), and the set of inner parts that get
 * the depth offset (src/innerParts.ts; the offset itself is rendered in scripts/test-gl-view.mts).
 * r18d: a rendered check in real WebGL2 (the app's ExtrudeView through headless-gl, scripts/lib/glView.ts): in Gauge's
 * key views of the rb1 and the bed, the dropped segments drawn with the view's depth would show, and the view's own
 * edge lines leave those pixels dark.
 * r18f: the kept-edge show-through detector (glView.edgeShow) proven on a positive control (an rb1 leg sleeve and end
 * block with the buried edges kept) and run on the key views.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import type { PartDef } from '../src/importFormat/types';
import { partMatrix, viewGeometry } from '../src/parts3d';
import { BURIED_EPS_MM, dropBuried, solidOf, type Solid } from '../src/buriedEdges';
import { geometryDistance } from '../src/sceneClip';
import { innerBoxParts } from '../src/innerParts';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();
function edgesOf(p: PartDef): number[] {
  const e = new THREE.EdgesGeometry(viewGeometry(p, { pockets: false, edges: true }), 25), pos = e.getAttribute('position'), m = partMatrix(p), v = new THREE.Vector3(), out: number[] = [];
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); out.push(v.x, v.y, v.z); }
  return out;
}
function load(f: string): PartDef[] { const r = readImport(readFileSync(f, 'utf8')); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return sd.state.parts as PartDef[]; }
const parts = load('scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json');
const solids = parts.map((p) => solidOf(p)).filter((x): x is Solid => !!x);
const res = new Map(parts.map((p) => { const e = edgesOf(p); return [p.id, { total: e.length / 6, ...dropBuried(e, p.id, solids) }]; }));
for (const leg of ['front-l', 'front-r', 'back-l', 'back-r']) {
  const end = res.get(`leg-${leg}-end`)!, sl = res.get(`leg-${leg.replace('-', '-sleeve-')}`)!;
  const keptVert: number[] = []; for (let i = 0; i < end.kept.length; i += 6) if (Math.abs(end.kept[i + 1] - end.kept[i + 4]) > 1) keptVert.push(i);
  ok(end.dropped === 4 && keptVert.length === 0 && end.kept.length / 6 === 8 && sl.dropped === 0, `leg ${leg}: the end block's 4 vertical corner edges (inside the sleeve wall) dropped, its 8 rim edges kept; the sleeve keeps all ${sl.total} of its own edges`);
}
const all = [...res.values()].reduce((s, r) => s + r.dropped, 0), tot = [...res.values()].reduce((s, r) => s + r.total, 0);
const by = [...res].filter(([, r]) => r.dropped).map(([id, r]) => `${id} ${r.dropped}`);
ok(all > 0 && all < tot, `rb1: ${all} of ${tot} edge segments buried (${by.slice(0, 40).join(', ')}${by.length > 40 ? ' …' : ''})`);
// visible edges never dropped: a part edge exactly on another part's face (a shared surface) is not strictly inside
{
  const a = { id: 'a', name: 'a', kind: 'box', dimensions: { width: 100, height: 100, depth: 100 }, transform: { position: { x: 0, y: 50, z: 0 } } } as unknown as PartDef;
  const b = { id: 'b', name: 'b', kind: 'box', dimensions: { width: 100, height: 20, depth: 100 }, transform: { position: { x: 0, y: 110, z: 0 } } } as unknown as PartDef;
  const c = { id: 'c', name: 'c', kind: 'box', dimensions: { width: 40, height: 40, depth: 40 }, transform: { position: { x: 0, y: 50, z: 0 } } } as unknown as PartDef;
  const S = [a, b, c].map((p) => solidOf(p)!), rb = dropBuried(edgesOf(b), 'b', S), rc = dropBuried(edgesOf(c), 'c', S);
  ok(rb.dropped === 0 && rc.dropped === 12, `stacked boxes keep their touching edges (${rb.dropped} dropped); a box wholly inside another loses all 12 (${rc.dropped})`);
}
// r18g: the union rule (`union` = true), on a segment along x through the middle of two 100 mm cubes side by side
{
  const box = (id: string, x0: number, x1: number) => solidOf({ id, name: id, kind: 'box', dimensions: { width: x1 - x0, height: 100, depth: 100 }, transform: { position: { x: (x0 + x1) / 2, y: 50, z: 0 } } } as unknown as PartDef)!;
  const seg = (x0: number, x1: number) => [x0, 50, 0, x1, 50, 0];
  const run = (A: [number, number], B: [number, number], s = seg(-90, 90), union = true) => dropBuried(s, 'seg', [box('a', ...A), box('b', ...B)], union);
  const lap = run([-100, 5], [-5, 100]);
  ok(lap.dropped === 1 && lap.kept.length === 0, `union: a segment under two overlapping slabs, in neither alone, goes (dropped ${lap.dropped}, kept ${lap.kept.length / 6})`);
  const off = run([-100, 5], [-5, 100], seg(-90, 90), false);
  ok(off.dropped === 0 && off.kept.length === 6, `without union the same segment stays whole (dropped ${off.dropped}, kept ${off.kept.length / 6}): innerBoxParts' one-solid question is unchanged`);
  const gap = run([-100, -2], [2, 100]);
  ok(gap.dropped === 0 && gap.trimmed === 1 && gap.kept.length === 6 && gap.kept[0] <= -2 && gap.kept[0] >= -2 - 1.6 - 0.5 && gap.kept[3] >= 2 && gap.kept[3] <= 2 + 1.6 + 0.5,
    `union: a 4 mm gap between the two slabs is kept as a cut piece (${gap.kept[0]?.toFixed(2)} … ${gap.kept[3]?.toFixed(2)}), the rest goes`);
  const half = run([-100, -30], [30, 100]);
  ok(half.dropped === 0 && half.trimmed === 0 && half.kept.length === 6 && half.kept[0] === -90 && half.kept[3] === 90, `union: a segment buried along only 80 % or less (here 60 mm uncovered of 180) stays whole (kept ${half.kept.length / 6}, trimmed ${half.trimmed})`);
  const edge = run([-100, 60], [-50, 50]);
  ok(edge.dropped === 0 && edge.trimmed === 1 && edge.kept[0] <= 60 && edge.kept[0] >= 60 - 2 && edge.kept[3] === 90, `union: a stretch uncovered at the end of the segment is cut back to it and ends at the segment's own end (${edge.kept[0]?.toFixed(1)} … ${edge.kept[3]})`);
  const lone = dropBuried(seg(-90, 90), 'seg', [box('a', -100, 100)], true);
  ok(lone.dropped === 1, 'union: one solid alone still drops what it holds, as before');
  const start = run([-70, 100], [-50, 100]);
  ok(start.dropped === 0 && start.trimmed === 1 && start.kept[0] === -90 && start.kept[3] >= -70 && start.kept[3] <= -68, `union: a stretch uncovered at the start of the segment is cut back to it from the segment's own start (${start.kept[0]} … ${start.kept[3]?.toFixed(1)})`);
  const two = dropBuried(seg(-90, 90), 'seg', [box('seg', -100, 100), box('a', -100, -60)], true);
  ok(two.dropped === 0 && two.kept.length === 6, 'union: the part itself is never one of the solids that hold it');
}
// Gauge r18c: the same culling on the bed, the sofa and the mitre table (the viewport's edge geometry), each dropped
// segment re-checked against the real mesh of a part that holds it (41 points along it, ray parity, ≥ BURIED_EPS_MM from
// that mesh's surface), so no edge that can be seen (seams, sleeve laps, mitres, slat edges) is ever dropped. Gauge's
// own counts on these builds (qa/r18c, qa-scratch/buried-list.mts): rb1 304, bed 236, sofa 0, mitre table 0.
const DENSE = Array.from({ length: 41 }, (_, i) => i / 40);
const meshCache = new Map<string, THREE.Mesh>();
function meshOfPart(p: PartDef): THREE.Mesh {
  let m = meshCache.get(p.id);
  if (!m) { m = new THREE.Mesh(viewGeometry(p, { pockets: true, edges: true }), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.matrixAutoUpdate = false; m.matrix.copy(partMatrix(p)); m.updateMatrixWorld(true); meshCache.set(p.id, m); }
  return m;
}
const rc = new THREE.Raycaster(), dirs = [new THREE.Vector3(1, 0.0123, 0.0071), new THREE.Vector3(-0.0093, 1, 0.0157), new THREE.Vector3(0.0111, -0.0061, 1)].map((d) => d.normalize());
/** strictly inside the part's real mesh: odd crossings on 2 of 3 rays and ≥ eps from its surface */
function insideMesh(m: THREE.Mesh, q: THREE.Vector3): boolean {
  let odd = 0;
  for (const d of dirs) { rc.set(q, d); const hits = rc.intersectObject(m, false).map((h) => h.distance).sort((x, y) => x - y).filter((x, i, a) => !i || x - a[i - 1] > 1e-6); if (hits.length % 2) odd++; }
  return odd >= 2 && geometryDistance(m.geometry, m.matrixWorld, q) >= BURIED_EPS_MM * 0.99;
}
/** distance from a point to the nearest of the segments (flat xyz pairs) */
function distToSegs(segs: number[], w: THREE.Vector3): number {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), cl = new THREE.Vector3(), ln = new THREE.Line3(); let d = Infinity;
  for (let i = 0; i < segs.length; i += 6) { ln.set(a.fromArray(segs, i), b.fromArray(segs, i + 3)); ln.closestPointToPoint(w, true, cl); d = Math.min(d, cl.distanceTo(w)); }
  return d;
}
/** r18g: `trimmed` = segments held by the union of the solids for 80 %+ of their length, cut back to the pieces that are not */
function audit(name: string, file: string, gauge: number, trimmedWant?: number) {
  const ps = load(file), S = ps.map((p) => solidOf(p)).filter((x): x is Solid => !!x), byId = new Map(ps.map((p) => [p.id, p]));
  let total = 0, dropped = 0, trimmed = 0, bad = 0, undrawn = 0; const where = new Map<string, number>();
  for (const p of ps) {
    const e = edgesOf(p), r = dropBuried(e, p.id, S, true); total += e.length / 6; dropped += r.dropped; trimmed += r.trimmed;
    if (!r.dropped && !r.trimmed) continue;
    where.set(p.id, r.dropped + r.trimmed);
    const keptSet = new Set<string>(); for (let i = 0; i < r.kept.length; i += 6) keptSet.add(r.kept.slice(i, i + 6).join(','));
    const a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < e.length; i += 6) {
      if (keptSet.has(e.slice(i, i + 6).join(','))) continue;
      a.fromArray(e, i); b.fromArray(e, i + 3);
      // every one of 39 interior points that the view does not draw (no kept piece within 0.1 mm) must lie inside the real
      // mesh of some other part
      for (const t of DENSE.slice(1, -1)) {
        q.lerpVectors(a, b, t); const w = q.clone();
        if (distToSegs(r.kept, w) <= 0.1) continue;
        undrawn++;
        if (!S.some((x) => x.id !== p.id && x.inside(w) && insideMesh(meshOfPart(byId.get(x.id)!), w))) { bad++; if (process.env.BADLOG) console.log('BAD', p.id, a.toArray().map((n) => n.toFixed(1)).join(','), b.toArray().map((n) => n.toFixed(1)).join(','), t); }
      }
    }
  }
  const list = [...where].map(([id, n]) => `${id} ${n}`);
  ok(bad === 0 && dropped === gauge && (trimmedWant === undefined || trimmed === trimmedWant), `${name}: ${dropped} of ${total} edge segments dropped (Gauge: ${gauge}) and ${trimmed} cut back${trimmedWant === undefined ? '' : ` (expected ${trimmedWant})`}; every point of them the view leaves undrawn (${undrawn} checked) lies inside a part's real mesh (${bad} not) — ${list.slice(0, 12).join(', ')}${list.length > 12 ? ` … (${list.length} parts)` : ''}`);
  return { ps, S };
}
audit('rb1 (gauge-r18b/qa-rb1-sleeve)', 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json', 304, 80);
const bedA = audit('bed (gauge-r18c/qa-bed-r17)', 'scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json', 444, 144);
const sofaA = audit('sofa (gauge-r18c/qa-sofa-r17)', 'scripts/fixtures/design-json/gauge-r18c/qa-sofa-r17.tcf.json', 0);
audit('mitre table (bench-1b2 table-stone-accent)', 'scripts/fixtures/design-json/bench-1b2/exports/table-stone-accent.tcf.json', 0);
// seams, slat edges and the sofa's raked panel: named parts keep every edge
for (const [name, A, ids] of [['bed', bedA, ['head-stone', 'side-stone-l', 'side-top-rail-l', 'deck-1', 'deck-seam-rail-1', 'foot-stile-l', 'leg-foot-l-face-xo']], ['sofa', sofaA, ['stone-panel-l', 'back-slats-1', 'back-slats-3', 'crest']]] as const) {
  const have = ids.filter((id) => A.ps.some((p) => p.id === id));
  const lost = have.filter((id) => dropBuried(edgesOf(A.ps.find((p) => p.id === id)!), id, A.S).dropped > 0);
  ok(have.length > 0 && lost.length === 0, `${name}: ${have.join(', ')} keep all their edges${lost.length ? ` (lost: ${lost.join(', ')})` : ''}`);
}
// r18c: the sleeve-corner dots in beauty renders were the end block's corner winning MSAA samples 0.35 mm under the
// sleeve's round-over (src/innerParts.ts); box parts with a buried edge are drawn with a slope-scaled depth offset
{
  const ps = load('scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json'), inner = innerBoxParts(ps);
  const ends = ['front-l', 'front-r', 'back-l', 'back-r'].map((l) => `leg-${l}-end`);
  ok(ends.every((e) => inner.has(e)) && ![...inner].some((id) => /sleeve|top-stone|apron|rail/.test(id)) && inner.size === 20, `rb1 inner parts (drawn with the depth offset): ${inner.size} — the 4 end blocks and 16 leg caps; no sleeve, top or rail`);
  for (const [name, f] of [['sofa', 'gauge-r18c/qa-sofa-r17'], ['mitre table', 'bench-1b2/exports/table-stone-accent']]) { const n = innerBoxParts(load(`scripts/fixtures/design-json/${f}.tcf.json`)).size; ok(n === 0, `${name}: ${n} inner parts`); }
}
// r18d: rendered. The view's own frame (ExtrudeView in real WebGL2, parts flat black with their depth state, its edge
// lines white) against the same frame with the dropped segments added in red: the red pixels that survive the depth test
// are where a buried line would show (the r18b dots); the view's own lines must leave them dark
{
  const { openView, pose, edgePass } = await import('./lib/glView');
  const V = await openView();
  for (const [name, file, P] of [
    ['rb1', 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json', { pos: [-3423.988, 2123.249, 2494.244], target: [-68.201, 506.051, -158.661], fov: 42.974 }],
    ['bed', 'scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json', { pos: [4306.192, 881.281, 4892.306], target: [-26.0477, 687.2905, 3.1705], fov: 43.779 }],
  ] as const) {
    const ps = load(file), S = ps.map((p) => solidOf(p)).filter((x): x is Solid => !!x), dropped: number[] = []; let gone = 0;
    for (const p of ps) {
      const e = edgesOf(p), r = dropBuried(e, p.id, S, true), keptSet = new Set<string>();
      for (let i = 0; i < r.kept.length; i += 6) keptSet.add(r.kept.slice(i, i + 6).join(','));
      // dropped = every segment the view changed: gone entirely, or cut back (drawn whole here, so the pieces it keeps count as shared)
      for (let i = 0; i < e.length; i += 6) if (!keptSet.has(e.slice(i, i + 6).join(','))) { dropped.push(...e.slice(i, i + 6)); if (dropBuried(e.slice(i, i + 6), p.id, S, true).dropped) gone++; }
    }
    const sd = new SketchDoc(); const r0 = readImport(readFileSync(file, 'utf8')); sd.load({ ...emptyDocument(), parts: r0.parts, piece: r0.piece });
    V.v.setParts(sd.state.parts, sd.state.piece); pose(V, [...P.pos], [...P.target], P.fov);
    const own = edgePass(V), withDropped = edgePass(V, dropped);
    let shared = 0, show = 0; for (let i = 0; i < own.px.length; i += 4) { if (withDropped.px[i] > 200 && withDropped.px[i + 1] < 50) { if (own.px[i] > 200) shared++; else show++; } }
    ok(V.v.buriedEdges === gone && gone > 0 && show > 0, `${name} key view, rendered (884 × 1152): the view drops ${V.v.buriedEdges} segments and cuts back ${dropped.length / 6 - gone}; drawn with the view's depth they would light ${show} px the view's own edge frame leaves dark (the dots; ${shared} more px fall on edges the view draws anyway; ${own.white} edge px in all)`);
  }
}
// r18f: Gauge's kept-edge detector was unproven. glView.edgeShow draws the view's own edge lines in their part's ID
// colour with the view's depth state and finds lit pixels whose owner line sits ≥ 0.3 mm behind a surface along the
// pixel's ray (and with no other drawn, visible edge within 1 px). Positive control: one rb1 leg sleeve and its end
// block (fixtures/gl-view/edge-show-control) drawn with ExtrudeView.keepBuriedEdges, i.e. the r18b regression: the end
// block's corners 0.35 mm under the sleeve's round-over light pixels; with the buried edges dropped, none
{
  const { openView, pose, edgeShow } = await import('./lib/glView');
  const V = await openView();
  const sd = new SketchDoc(); const r0 = readImport(readFileSync('scripts/fixtures/gl-view/edge-show-control.tcf.json', 'utf8')); sd.load({ ...emptyDocument(), parts: r0.parts, piece: r0.piece });
  const c = [-1124, 62.5, 535], views = [[1500, 20, 35, 40], [3000, 25, 30, 43]];
  const run = (keep: boolean) => { V.v.keepBuriedEdges = keep; V.v.setParts(sd.state.parts, sd.state.piece); return views.map(([d, el, az, fov]) => { const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180; pose(V, [c[0] + d * Math.cos(e) * Math.sin(a), c[1] + d * Math.sin(e), c[2] + d * Math.cos(e) * Math.cos(a)], c, fov); return edgeShow(V); }); };
  const kept = run(true), dropped = run(false); V.v.keepBuriedEdges = false;
  ok(kept.every((x) => x.behind >= 10 && Object.keys(x.byPart).join() === 'leg-front-l-end') && dropped.every((x) => x.behind === 0), `show-through control (rb1 leg sleeve + end block, 1.5 m and 3 m): with the buried corner edges kept the detector finds ${kept.map((x) => x.behind).join(' / ')} px of the end block's lines behind the sleeve (≤ ${Math.max(...kept.map((x) => x.maxBehind)).toFixed(2)} mm); with them dropped (the app) ${dropped.map((x) => x.behind).join(' / ')}`);
  for (const [name, file, P, max] of [
    ['rb1', 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json', { pos: [-3423.988, 2123.249, 2494.244], target: [-68.201, 506.051, -158.661], fov: 42.974 }, 24],
    ['bed', 'scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json', { pos: [4306.192, 881.281, 4892.306], target: [-26.0477, 687.2905, 3.1705], fov: 43.779 }, 2],
  ] as const) {
    const sd2 = new SketchDoc(); const r1 = readImport(readFileSync(file, 'utf8')); sd2.load({ ...emptyDocument(), parts: r1.parts, piece: r1.piece });
    V.v.setParts(sd2.state.parts, sd2.state.piece); pose(V, [...P.pos], [...P.target], P.fov);
    const e = edgeShow(V);
    // the residue (checked against the beauty frame, r18f): single pixels beside a drawn seam or silhouette within a
    // pixel, e.g. the rb1 corner core's edge 1.5 mm (0.5 px) in from the veneer end the view draws, a leg block's
    // bottom edge on the stone's silhouette; no dot shows. The control's lines are a run of them along a lit face
    // r18g: what is left is one thing: a leg box's top rim 15-37 mm under the table top, lit at the top's silhouette
    // (a 1 px leak where the top's lower edge meets the leg block); nothing else is flagged, and the dotted corner line is gone
    const rest = e.detail.filter((d) => !(/^leg-(front|back)-[lr]$/.test(d.owner) && d.by === 'top'));
    ok(rest.length === 0, `${name} key view: every flagged px is a leg box rim under the top (${rest.length} others${rest.length ? ': ' + [...new Set(rest.map((d) => `${d.owner} by ${d.by}`))].join(', ') : ''})`);
    ok(e.behind <= max, `${name} key view: ${e.behind} of ${e.lit} edge px flagged (≤ ${max}; single px at seams / silhouettes, ≤ ${e.maxBehind.toFixed(1)} mm behind, at ${(2 * Math.hypot(P.pos[0] - P.target[0], P.pos[1] - P.target[1], P.pos[2] - P.target[2]) * Math.tan((P.fov * Math.PI) / 360) / 1152).toFixed(1)} mm/px)`);
  }
}
console.log(`\nburied-edges: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

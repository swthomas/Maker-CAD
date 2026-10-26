/** Phase 4 screenshots (no browser): real kernel bodies, real measure / section / mass / interference maths, drawn by
 * the software rasteriser. Writes media-dev/phase4/ only. */
import * as THREE from 'three';
import Module from 'manifold-3d';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, type BodyMesh, type KernelOut } from '../src/kernel/mesh';
import { faceTriangles, edgePolylines } from '../src/inspect/pick';
import { edgeInfo, faceInfo, measure, type Pick, type V3, type Measurement } from '../src/inspect/measure';
import { sectionBody, type SectionMesh, type SectionPlane } from '../src/inspect/section';
import { bodyMass, fmtMass, totalMass } from '../src/inspect/massProps';
import { materialById } from '../src/inspect/materials';
import { InterferenceChecker } from '../src/assembly/interference';
import type { Shape } from '../src/types';
import { render } from './lib-softRender.mts';

const out = 'media-dev/phase4';
const M = await Module(); M.setup();
const rc = await loadKernelNode();
// A small bracket: base plate with a fillet + hole, an upright, and a pin
const shapes: Shape[] = [
  { id: 'base', kind: 'rect', x: 0, y: 0, w: 160, h: 80 },
  { id: 'up', kind: 'rect', x: 300, y: 0, w: 20, h: 80 },
  { id: 'pin', kind: 'circle', cx: 500, cy: 40, r: 12 } as Shape,
];
const tl = { features: [
  { id: 'eb', name: 'Base', type: 'extrude', profile: 'base', depth: 16, op: 'new' },
  { id: 'fb', name: 'Fillet', type: 'fillet', radius: 6, edges: 'vertical' },
  { id: 'eu', name: 'Upright', type: 'extrude', profile: 'up', depth: 90, op: 'new' },
  { id: 'ep', name: 'Pin', type: 'extrude', profile: 'pin', depth: 60, op: 'new' },
], params: {}, rollback: null } as never;
const ko = meshResult(rc, evaluateTimeline(rc, shapes, tl));
const [base, up, pin] = ko.bodies;
const move = (b: BodyMesh, d: V3, id = b.id, name = b.name): BodyMesh => { const p = new Float32Array(b.position), e = new Float32Array(b.edges); for (const a of [p, e]) for (let i = 0; i < a.length; i += 3) { a[i] += d[0]; a[i + 1] += d[1]; a[i + 2] += d[2]; } return { ...b, id, name, position: p, edges: e, bbox: [b.bbox[0] + d[0], b.bbox[1] + d[1], b.bbox[2] + d[2], b.bbox[3] + d[0], b.bbox[4] + d[1], b.bbox[5] + d[2]] }; };
// arranged: upright standing on the base's right end, pin through the upright
const U = move(up, [-160, 0, 16]), Pn = move(pin, [-400, 0, 16]);
const scene: KernelOut = { bodies: [base, U, Pn], status: [], notes: [] };
const tlEmpty = { features: [], params: {}, rollback: null } as never;
const PAL = [[0.72, 0.64, 0.5], [0.62, 0.66, 0.72], [0.86, 0.62, 0.33], [0.55, 0.8, 0.55]];

const face = (b: BodyMesh, t: (f: ReturnType<typeof faceInfo>) => boolean): Extract<Pick, { kind: 'face' }> => { for (let k = 0; k < b.faceGroups!.length; k += 3) { const { tri, nrm } = faceTriangles(b, b.faceGroups![k + 2]); if (t(faceInfo(tri, nrm))) return { kind: 'face', body: b.id, face: b.faceGroups![k + 2], tri, nrm, p: tri[0] }; } throw new Error('face'); };
const panel = (ctx: SKRSContext2D, W: number, H: number, head: string, lines: [string, string?][]) => {
  const h = 30 + lines.length * 18;
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(W - 330, 120, 320, h);
  ctx.strokeStyle = '#333c47'; ctx.strokeRect(W - 329.5, 120.5, 319, h - 1);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 11px sans-serif'; ctx.fillText(head, W - 318, 138);
  lines.forEach(([t, c], k) => { ctx.fillStyle = c ?? '#dfe6ee'; ctx.font = '12px sans-serif'; ctx.fillText(t.slice(0, 48), W - 318, 158 + k * 18); });
};
const strip = (text: string) => (ctx: SKRSContext2D, W: number, H: number) => { ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 50, W - 16, 42); ctx.fillStyle = '#9aa6b4'; ctx.font = '12px sans-serif'; ctx.fillText(text.slice(0, 150), 18, H - 24); };
const drawMeasure = (m: Measurement, picks: Pick[]) => (ctx: SKRSContext2D, P: (p: number[]) => number[]) => {
  for (const k of picks) {
    if (k.kind === 'face') { ctx.fillStyle = 'rgba(74,163,255,0.45)'; for (let i = 0; i < k.tri.length; i += 3) { ctx.beginPath(); [0, 1, 2].forEach((j) => { const q = P(k.tri[i + j]); if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.fill(); } }
    if (k.kind === 'edge') { ctx.strokeStyle = '#4aa3ff'; ctx.lineWidth = 3; ctx.beginPath(); k.pts.forEach((p, j) => { const q = P(p); if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.stroke(); }
  }
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]);
  for (const [a, b] of m.segments) { const p = P(a), q = P(b); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
  ctx.setLineDash([]); ctx.fillStyle = '#ffd166';
  for (const p of m.points) { const q = P(p); ctx.beginPath(); ctx.arc(q[0], q[1], 4, 0, 7); ctx.fill(); }
  if (m.segments[0]) { const p = P(m.segments[0][0]), q = P(m.segments[0][1]); const r = m.readings.find((x) => /distance|separation|Radius/i.test(x.label)); if (r) { ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#111'; const tx = (p[0] + q[0]) / 2 + 8, ty = (p[1] + q[1]) / 2; ctx.fillRect(tx - 3, ty - 13, ctx.measureText(r.text).width + 6, 18); ctx.fillStyle = '#ffd166'; ctx.fillText(r.text, tx, ty); } }
};

// 01 face ↔ face: base top vs pin top (parallel planes) + angle base top vs upright face
const baseTop = face(base, (f) => !!f.plane && f.plane.n[2] > 0.99);
const upFace = face(Pn, (f) => !!f.plane && f.plane.n[2] > 0.99);
const m1 = measure(baseTop, upFace);
render(scene, '01-measure-face-face', `Measure — base top ↔ pin top: ${m1.readings.map((r) => r.text).join(' · ')}`, tlEmpty, { out, el: 28, az: -30, colors: PAL, overlay: drawMeasure(m1, [baseTop, upFace]), strip: (ctx, W, H) => { panel(ctx, W, H, 'INSPECT · MEASURE', [['1: Planar face · 2: Planar face'], ...m1.readings.map((r) => [r.text, '#ffd166'] as [string, string])]); strip('Click a vertex, edge or face; a second pick gives distance and angle. Any / Point / Edge / Face filters; Esc clears.')(ctx, W, H); } });
// 02 radius + edge length: pin rim arc and a base edge
const rimE = [...edgePolylines(Pn).entries()].find(([, p]) => { const e = edgeInfo(p); return e.circle && Math.abs(p[0][2] - 76) < 1e-3; })!;
const rim: Pick = { kind: 'edge', body: Pn.id, edge: rimE[0], pts: rimE[1], p: rimE[1][0] };
const m2 = measure(rim);
const longE = [...edgePolylines(base).entries()].map(([id, p]) => ({ id, p, e: edgeInfo(p) })).find((x) => x.e.line && Math.abs(x.e.length - 148) < 0.5 && x.p[0][2] > 15)!;
const lp: Pick = { kind: 'edge', body: base.id, edge: longE.id, pts: longE.p, p: longE.p[0] };
const m2b = measure(lp), m2c = measure(rim, lp);
render(scene, '02-measure-radius-edge', `Measure — pin rim ${m2.readings.slice(1).map((r) => r.text).join(', ')} · base edge ${m2b.readings[0].text}`, tlEmpty, { out, el: 34, az: -30, colors: PAL, overlay: drawMeasure({ ...m2c, segments: [...m2.segments, ...m2c.segments], points: [...m2.points, ...m2c.points] }, [rim, lp]), strip: (ctx, W, H) => { panel(ctx, W, H, 'INSPECT · MEASURE', [['Arc edge'], ...m2.readings.map((r) => [r.text, '#ffd166'] as [string, string]), ['Straight edge'], [m2b.readings[0].text, '#ffd166'], ['Between them'], ...m2c.readings.map((r) => [r.text, '#ffd166'] as [string, string])]); strip('Arcs and circles report radius and diameter (3-point fit, checked against every sample); straight edges their length.')(ctx, W, H); } });

// sections → coloured bodies: the cap triangles as their own "body" so they render orange
const split = (s: SectionMesh, cap: boolean): BodyMesh => {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let t = 0; t < s.index.length; t += 3) {
    if (!!s.cap[t / 3] !== cap) continue;
    const v = [0, 1, 2].map((j) => [s.position[s.index[t + j] * 3], s.position[s.index[t + j] * 3 + 1], s.position[s.index[t + j] * 3 + 2]]);
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...v[1]).sub(new THREE.Vector3(...v[0])), new THREE.Vector3(...v[2]).sub(new THREE.Vector3(...v[0]))).normalize();
    for (const p of v) { idx.push(pos.length / 3); pos.push(...p); nrm.push(n.x, n.y, n.z); }
  }
  return { id: s.id + (cap ? ':cap' : ''), name: s.id, feature: '', position: new Float32Array(pos), normal: new Float32Array(nrm), index: new Uint32Array(idx), edges: new Float32Array(), volume: 0, bbox: [], faces: 0 };
};
function sectionShot(name: string, plane: SectionPlane, az: number, el: number) {
  const secs = scene.bodies.map((b) => sectionBody(M, b, plane)!).filter((s) => s.index.length);
  const parts = secs.flatMap((s) => [split(s, false), split(s, true)]);
  const area = secs.reduce((a, s) => a + s.capArea, 0);
  render({ bodies: parts, status: [], notes: [] }, name, `Section — ${plane.axis} plane at ${plane.offset} mm${plane.flip ? ' (flipped)' : ''}: cut faces capped (orange), cut area ${(area / 100).toFixed(2)} cm²`, tlEmpty, {
    out, az, el, noEdges: parts.map(() => true), colors: parts.map((p, i) => (p.id.endsWith(':cap') ? [0.95, 0.53, 0.29] : PAL[Math.floor(i / 2) % PAL.length])),
    strip: (ctx, W, H) => { panel(ctx, W, H, 'INSPECT · SECTION', [['[x] Section   ' + plane.axis + ' plane   ' + (plane.flip ? '[x]' : '[ ]') + ' Flip'], [`Offset ${plane.offset} mm  (slider + number)`], [`Cut area ${(area / 100).toFixed(2)} cm² across ${secs.filter((s) => s.capArea > 0).length} bodies`, '#f2864a']]); strip('manifold trimByPlane keeps a closed solid, so every cut is capped; the plane slides live and the bodies return when Section is off.')(ctx, W, H); },
  });
}
sectionShot('03-section-y', { axis: 'Y', offset: 40, flip: false }, 150, 26);
sectionShot('04-section-x-flip', { axis: 'X', offset: 140, flip: true }, -60, 30);

// 05 mass properties
const mats = ['white-oak', 'aluminium-6061', 'mild-steel'];
const mp = scene.bodies.map((b, i) => bodyMass(b, mats[i])), T = totalMass(mp);
render(scene, '05-mass-properties', `Mass properties — total ${fmtMass(T.mass)}, CoG (${T.cog.map((v) => v.toFixed(1)).join(', ')}) mm, box ${[0, 1, 2].map((k) => (T.bbox[k + 3] - T.bbox[k]).toFixed(1)).join(' × ')} mm`, tlEmpty, {
  out, el: 26, az: -32, colors: PAL,
  overlay: (ctx, P) => {
    const b = T.bbox, c = [[b[0], b[1], b[2]], [b[3], b[1], b[2]], [b[3], b[4], b[2]], [b[0], b[4], b[2]], [b[0], b[1], b[5]], [b[3], b[1], b[5]], [b[3], b[4], b[5]], [b[0], b[4], b[5]]];
    ctx.strokeStyle = '#9fe0b0'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
    for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) { const p = P(c[i]), q = P(c[j]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
    ctx.setLineDash([]);
    const g = P(T.cog); ctx.strokeStyle = '#ff4fa3'; ctx.lineWidth = 2;
    for (const d of [[18, 0, 0], [0, 18, 0], [0, 0, 18]]) { const a = P([T.cog[0] - d[0], T.cog[1] - d[1], T.cog[2] - d[2]]), z = P([T.cog[0] + d[0], T.cog[1] + d[1], T.cog[2] + d[2]]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(z[0], z[1]); ctx.stroke(); }
    ctx.fillStyle = '#ff4fa3'; ctx.beginPath(); ctx.arc(g[0], g[1], 6, 0, 7); ctx.fill(); ctx.font = 'bold 12px sans-serif'; ctx.fillText('CoG', g[0] + 9, g[1] - 8);
  },
  strip: (ctx, W, H) => { panel(ctx, W, H, 'INSPECT · MASS', [...mp.map((m) => [`${m.name}: ${materialById(m.material).name} · ${(m.volume / 1000).toFixed(1)} cm³ · ${fmtMass(m.mass)}`] as [string]), [`Total ${fmtMass(T.mass)} · ${(T.volume / 1000).toFixed(1)} cm³`, '#9fe0b0'], [`CoG (${T.cog.map((v) => v.toFixed(2)).join(', ')}) mm`, '#ff4fa3'], ['[x] Show CoG   [x] Show box']]); strip('Densities (kg/m³): red/white/European oak, hard/soft maple, black walnut, mild & stainless steel, aluminium 6061, slate. Exact B-rep volumes.')(ctx, W, H); },
});

// 06 interference across bodies: the pin moved so it clips the base, plus a second upright overlapping the first
const Pc = move(pin, [-400, 0, 4], 'pin2', 'Pin'), U2 = move(up, [-175, 10, 16], 'up2', 'Upright 2');
const clashScene: KernelOut = { bodies: [base, U, Pc, U2], status: [], notes: [] };
const chk = new InterferenceChecker(M), cl = chk.bodyClashes(clashScene.bodies); chk.reset();
const hit = new Set(cl.flatMap((c) => [c.a, c.b]));
const solids: BodyMesh[] = cl.map((c, i) => { const s = { id: `x${i}`, position: c.position, index: c.index, cap: new Uint8Array(c.index.length / 3), capArea: 0 }; return { ...split(s, false), id: `x${i}` }; });
const nm = (id: string) => clashScene.bodies.find((b) => b.id === id)!.name;
void solids;
const everything: KernelOut = clashScene;
render(everything, '06-interference-all-bodies', `Interference — ${cl.length} clash${cl.length === 1 ? '' : 'es'} across ${clashScene.bodies.length} bodies: ${cl.map((c) => `${nm(c.a)} ↔ ${nm(c.b)} ${(c.volume / 1000).toFixed(2)} cm³`).join(' · ')}`, tlEmpty, {
  out, el: 30, az: -38,
  overlay: (ctx, P) => { ctx.fillStyle = 'rgba(255,48,40,0.8)'; for (const c of cl) for (let t = 0; t < c.index.length; t += 3) { ctx.beginPath(); [0, 1, 2].forEach((j) => { const v = c.index[t + j] * 3, q = P([c.position[v], c.position[v + 1], c.position[v + 2]]); if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fill(); } },
  colors: everything.bodies.map((b, i) => (b.id.startsWith('x') ? [1, 0.18, 0.15] : hit.has(b.id) ? [0.78, 0.55, 0.5] : PAL[i % PAL.length])),
  strip: (ctx, W, H) => { panel(ctx, W, H, 'INSPECT · INTERFERENCE', [['[Check all bodies]'], ...cl.map((c) => [`⚠ ${nm(c.a)} ↔ ${nm(c.b)} · ${(c.volume / 1000).toFixed(2)} cm³`, '#ff9a8a'] as [string, string])]); strip('Exact manifold boolean between every pair of bodies on screen (timeline bodies and assembly instances); overlap solids drawn red.')(ctx, W, H); },
});

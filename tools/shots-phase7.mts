/** Phase 7 screenshots (no browser): a STEP file imported into B-rep (then drilled + filleted on the timeline), an STL
 * imported as a mesh body, a DXF imported into the sketch, the tutorial's finished part, and a version compare
 * sample. Writes only media-dev/phase7/. The dock / tutorial UI itself needs the Chrome check. */
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from './lib-softRender.mts';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, stepOf } from '../src/kernel/mesh';
import { meshBodyFromSTL, meshBodyMesh, openEdges } from '../src/importers/stlMesh';
import { dxfToSketch } from '../src/importers/dxfSketch';
import { compareDocs } from '../src/versions';
import { emptyDocument } from '../src/project';
import { binarySTL, dxf } from '../scripts/lib/meshFixtures';
import type { Shape } from '../src/types';

const out = 'media-dev/phase7';
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) rmSync(join(out, f));
const rc = await loadKernelNode();
const strip = (title: string, lines: string[]) => (ctx: any, W: number, H: number) => {
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 84, W - 16, 76);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 10px sans-serif'; ctx.fillText(title, 18, H - 66);
  ctx.fillStyle = '#dfe6ee'; ctx.font = '12px sans-serif';
  lines.forEach((l, i) => ctx.fillText(l.slice(0, 140), 18, H - 46 + i * 17));
};

// 1 · STEP → B-rep. The "vendor" file: an L bracket with a boss, exported to STEP by the kernel, then imported.
{
  const shapes = [{ id: 'base', kind: 'rect', x: 0, y: 0, w: 120, h: 70 }, { id: 'boss', kind: 'circle', cx: 95, cy: 35, r: 14 }] as Shape[];
  const vendor = evaluateTimeline(rc, shapes, { features: [{ id: 'a', name: 'Base', type: 'extrude', profile: 'base', depth: 12, op: 'new' }, { id: 'b', name: 'Boss', type: 'extrude', profile: 'boss', depth: 30, op: 'join', target: 'a' }], params: {}, rollback: null } as never);
  const step = await stepOf(rc, vendor).text();
  writeFileSync(join(out, 'vendor-bracket.step'), step);
  const tl = { features: [
    { id: 'imp', name: 'vendor-bracket', type: 'import', format: 'step', file: 'vendor-bracket.step', data: step },
    { id: 'h', name: 'Holes', type: 'hole', kind: 'counterbore', points: [{ x: 20, y: 20 }, { x: 20, y: 50 }], diameter: 6.5, depth: 'through', cbDiameter: 11, cbDepth: 5, target: 'imp' },
    { id: 'f', name: 'Fillet', type: 'fillet', radius: 6, edges: 'vertical', target: 'imp' },
  ], params: {}, rollback: null } as never;
  const r = evaluateTimeline(rc, [], tl), m = meshResult(rc, r);
  render(m, '01-step-import-brep', `STEP import → B-rep (OpenCascade STEPControl_Reader) · then Hole + Fillet on the imported body`, tl, { out, az: -35, el: 32 });
  console.log('step:', r.status.map((s) => `${s.id}:${s.state}`).join(' '), m.bodies.map((b) => `${b.name} ${b.faces} faces ${(b.volume / 1000).toFixed(1)} cm³`).join(', '));
}

// 2 · STL → mesh body (an icosphere-ish "scan" + a box), feature edges only
{
  const tris: number[] = [];
  const R = 30, nu = 24, nv = 12, P = (u: number, v: number) => { const th = (u / nu) * 2 * Math.PI, ph = (v / nv) * Math.PI; return [R * Math.sin(ph) * Math.cos(th), R * Math.sin(ph) * Math.sin(th), 40 + R * Math.cos(ph)]; };
  for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) { const a = P(u, v), b = P(u + 1, v), c = P(u + 1, v + 1), d = P(u, v + 1); if (v > 0) tris.push(...a, ...d, ...b); if (v < nv - 1) tris.push(...b, ...d, ...c); }
  const quads = [[[0,0,0],[0,1,0],[1,1,0],[1,0,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[0,1,1],[1,1,1],[1,1,0]],[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]]];
  for (const q of quads) { const [a, b, c, e] = q.map((p) => [-40 + p[0] * 80, -40 + p[1] * 80, p[2] * 10]); tris.push(...a, ...b, ...c, ...a, ...c, ...e); }
  const bytes = binarySTL(Float32Array.from(tris));
  writeFileSync(join(out, 'scan.stl'), bytes);
  const mb = meshBodyFromSTL(bytes, 'scan', 'mm', 'mesh_scan'), body = meshBodyMesh(mb);
  render({ bodies: [body], status: [], notes: [] } as never, '02-stl-mesh-body', 'STL import → mesh body (flat-shaded, crease edges > 25°) · measure / section / mass work on it', { features: [], params: {}, rollback: null } as never,
    { out, az: -30, el: 28, strip: strip('MESH BODY', [`${mb.tris} triangles · ${(body.bbox[3] - body.bbox[0]).toFixed(1)} × ${(body.bbox[4] - body.bbox[1]).toFixed(1)} × ${(body.bbox[5] - body.bbox[2]).toFixed(1)} mm · volume ${(body.volume / 1000).toFixed(2)} cm³`, `${openEdges(mb)} open edges (${openEdges(mb) ? 'not watertight' : 'watertight'}) · saved in the project as base64 float32 triangles`]) });
}

// 3 · DXF → sketch, plotted
{
  const text = dxf([
    [0, 'LWPOLYLINE', 8, 'CUT', 90, 6, 70, 1, 10, 0, 20, 0, 10, 160, 20, 0, 10, 160, 20, 60, 42, 1, 10, 160, 20, 100, 10, 0, 20, 100, 10, 0, 20, 0],
    [0, 'CIRCLE', 8, 'CUT', 10, 25, 20, 25, 40, 6], [0, 'CIRCLE', 8, 'CUT', 10, 25, 20, 75, 40, 6],
    [0, 'ARC', 8, 'CUT', 10, 100, 20, 50, 40, 22, 50, 30, 51, 330],
    [0, 'LINE', 8, 'CUT', 10, 60, 20, 20, 11, 60, 21, 80],
    [0, 'SPLINE', 8, 'CUT'], [0, 'TEXT', 8, 'NOTES', 1, 'PLATE'],
  ], 4);
  writeFileSync(join(out, 'plate.dxf'), text);
  const r = dxfToSketch(text, { idPrefix: 'p' });
  const W = 960, H = 600, cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.fillStyle = '#1a1d21'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#2a2f36'; for (let x = 0; x < W; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = 0; y < H; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  const s = 4, ox = 160, oy = 500, X = (x: number) => ox + x * s, Y = (y: number) => oy - y * s;
  ctx.lineWidth = 2;
  for (const sh of r.shapes) {
    ctx.strokeStyle = sh.kind === 'arc' ? '#f2b45a' : sh.kind === 'circle' ? '#7fd18b' : '#5fb3ff';
    ctx.beginPath();
    if (sh.kind === 'line') { ctx.moveTo(X(sh.a.x), Y(sh.a.y)); ctx.lineTo(X(sh.b.x), Y(sh.b.y)); }
    else if (sh.kind === 'circle') ctx.arc(X(sh.cx), Y(sh.cy), sh.r * s, 0, 2 * Math.PI);
    else if (sh.kind === 'arc') ctx.arc(X(sh.cx), Y(sh.cy), sh.r * s, -sh.a0, -sh.a1, true);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(10,12,16,0.9)'; ctx.fillRect(0, 0, W, 26); ctx.fillStyle = '#e6edf3'; ctx.font = '13px sans-serif';
  ctx.fillText('DXF import → sketch: LWPOLYLINE (with a bulge = semicircle), CIRCLE, ARC, LINE · blue lines · orange arcs · green circles', 10, 18);
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 60, W - 16, 52); ctx.fillStyle = '#dfe6ee'; ctx.font = '12px sans-serif';
  ctx.fillText(`${Object.entries(r.counts).map(([t, c]) => `${c} ${t}`).join(', ')} → ${r.shapes.length} sketch curves · units ${r.units}`, 18, H - 38);
  ctx.fillText(`skipped (reported, not lost silently): ${Object.entries(r.skipped).map(([t, c]) => `${c} ${t}`).join(', ')}`, 18, H - 20);
  writeFileSync(join(out, '03-dxf-import-sketch.png'), cv.toBuffer('image/png'));
}

// 4 · the tutorial's part (rect 120 × 80 → dimension → extrude 20 → fillet 6 vertical)
{
  const shapes = [{ id: 't', kind: 'rect', x: 0, y: 0, w: 120, h: 80 }] as Shape[];
  const tl = { features: [{ id: 'e', name: 'Extrude 1', type: 'extrude', profile: 't', depth: 20, op: 'new' }, { id: 'f', name: 'Fillet 1', type: 'fillet', radius: 6, edges: 'vertical' }], params: {}, rollback: null } as never;
  render(meshResult(rc, evaluateTimeline(rc, shapes, tl)), '04-tutorial-result', 'Tutorial result: sketch → constrain → extrude → fillet (the drawing step projects this into a sheet)', tl, { out, az: -35, el: 30 });
}

// 5 · version compare sample
{
  const a = emptyDocument();
  const b = { ...emptyDocument(), shapes: [{ id: 't', kind: 'rect', x: 0, y: 0, w: 120, h: 80 }] as Shape[], timeline: { features: [{ id: 'e', name: 'Extrude 1', type: 'extrude', profile: 't', depth: 20, op: 'new' }, { id: 'f', name: 'Fillet 1', type: 'fillet', radius: 6, edges: 'vertical' }], params: { thick: 20 }, rollback: null } as never, materials: { e: 'white-oak' } };
  writeFileSync(join(out, 'version-compare.txt'), `Compare “empty” → “tutorial done”\n${compareDocs(a, b).map((l) => `${l.change === 'added' ? '+' : l.change === 'removed' ? '-' : '~'} [${l.area}] ${l.text}`).join('\n')}\n`);
}
console.log(readdirSync(out).join('\n'));

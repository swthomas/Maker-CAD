/**
 * Bench r5 wrapped edges: a rounded metal band around a radiused core comes as
 *  (a) one ring extrusion (outer R + bt, hole R) with a bt/2 roundover on its top edge (profile.shape on), or
 *  (b) four straight strips plus four quarter-ring corner extrusions (outer R + bt / inner R), each with the bt/2
 *      roundover on its outer top edge (shapes off).
 * Both must import and draw within ±0.5 mm (band extents, ring / corner radii), the roundover sits on the outer top
 * edge only (a ring's hole wall and a corner's inner arc meet the core flush; a corner's ends butt the strips), and the
 * dim-audit passes — including the covered-edge-profile check (4 edge profiles visible). Fixture: Bench's rb1 r5
 * export (scripts/fixtures/design-json/bench-r5/qa-rb1-r5.tcf.json, copied from /workspace/qa/b5/json).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { openTempDir } from './lib/sanityOut';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import type { PartDef } from '../src/importFormat/types';
import { bandOuterArc, partMatrix, viewGeometry } from '../src/parts3d';
import { measureExtrusionEdgesOn } from '../src/edgeMeasure';
import { arcSegments } from '../src/tess';
import { auditFile } from './dim-audit.mts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let passes = 0, fails = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
await initCSGNode();
type Obj = Record<string, any>;
const FIX = resolve(repo, 'scripts/fixtures/design-json/bench-r5/qa-rb1-r5.tcf.json');
const src = JSON.parse(readFileSync(FIX, 'utf8')) as Obj;
const ring = src.parts.find((p: Obj) => p.id === 'top-band');
const W = ring.profile.shape.width as number, D = ring.profile.shape.height as number, R = ring.profile.shape.holes[0].radius as number, T = (W - ring.profile.shape.holes[0].width) / 2, H = ring.dimensions.depth as number, Y = ring.transform.position.y as number;
const worldBox = (p: PartDef) => { const g = viewGeometry(p, { edges: true }); g.applyMatrix4(partMatrix(p)); g.computeBoundingBox(); return g.boundingBox!; };
const near = (a: number, b: number, t = 0.5) => Math.abs(a - b) <= t;

// ——— (a) the ring ———
{
  const r = readImport(JSON.stringify(src));
  ok(r.ok && r.warnings.length === 0, `ring file reads (${r.warnings.slice(0, 2)})`);
  const p = r.parts!.find((x) => x.id === 'top-band') as Extract<PartDef, { kind: 'extrusion' }>;
  const b = worldBox(p);
  ok(near(b.max.x - b.min.x, W) && near(b.max.z - b.min.z, D) && near(b.max.y - b.min.y, H) && near((b.max.y + b.min.y) / 2, Y), `ring band drawn ${(b.max.x - b.min.x).toFixed(2)} × ${(b.max.z - b.min.z).toFixed(2)} × ${(b.max.y - b.min.y).toFixed(2)} (JSON ${W} × ${D} × ${H}, bt ${T}, R ${R} / ${R + T})`);
  const m = measureExtrusionEdgesOn(p, viewGeometry(p, { edges: true }));
  ok(m.length >= 8 && m.every(([, j, v]) => near(j, v)), `ring top-edge roundover r${T / 2} on all four sides: ${m.map(([f, , v]) => `${f.replace(/edge roundover | \(cap z.\)/g, '')} ${v.toFixed(2)}`).join(', ')}`);
  // the hole wall stays straight (flush with the core): every vertex at the hole is at full height
  const g = viewGeometry(p, { edges: true }), pos = g.getAttribute('position');
  let holeTop = -Infinity, holeIn = Infinity;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); if (Math.abs(x) <= W / 2 - T - R + 0.01 && Math.abs(y) < D / 2 - T + 0.01 && Math.abs(y) > D / 2 - T - 0.01) { holeTop = Math.max(holeTop, Math.abs(z)); holeIn = Math.min(holeIn, Math.abs(z)); } }
  ok(near(holeTop, H / 2, 0.01), `hole wall reaches the cap (|z| ${holeTop.toFixed(3)} of ${H / 2}): no roundover on the inner edge`);
  const a = await auditFile(FIX, 'qa-rb1-r5');
  const mc = a.mm.filter((x) => x.side === 'maker-cad');
  ok(mc.length === 0 && a.checks['4 edge profiles']?.bad === 0 && (a.checks['4 edge profiles visible']?.n ?? 0) >= 4 && a.checks['4 edge profiles visible'].bad === 0, `dim-audit on the ring: 0 Maker CAD-side, edge profiles ${a.checks['4 edge profiles']?.n} ok, covered-edge check ${a.checks['4 edge profiles visible']?.n} ok`);
}

// ——— (b) strips + quarter-ring corners (shapes off) ———
const strips = structuredClone(src) as Obj;
{
  const i = strips.parts.findIndex((p: Obj) => p.id === 'top-band');
  const base = strips.parts[i];
  strips.parts.splice(i, 1);
  const n = arcSegments(R + T, Math.PI / 2, 8), r3 = (v: number) => Math.round(v * 1000) / 1000, ease = Math.round((T / 2) * 10) / 10;
  const common = (id: string, name: string) => ({ id, name, group: base.group, materialId: base.materialId, estimated: true });
  const strip = (id: string, w: number, d: number, x: number, z: number, side: string) => ({ ...common(id, `Top band ${side}`), kind: 'box', dimensions: { width: w, height: H, depth: d }, transform: { position: { x, y: Y, z }, rotation: { x: 0, y: 0, z: 0 } }, edges: [{ type: 'roundover', radius: ease, edges: `top-${side}` }] });
  strips.parts.push(strip('top-band-front', W - 2 * (R + T), T, 0, D / 2 - T / 2, 'front'), strip('top-band-back', W - 2 * (R + T), T, 0, -(D / 2 - T / 2), 'back'), strip('top-band-left', T, D - 2 * (R + T), -(W / 2 - T / 2), 0, 'left'), strip('top-band-right', T, D - 2 * (R + T), W / 2 - T / 2, 0, 'right'));
  for (const [k, sx, sz, a0] of [['fr', 1, 1, 0], ['fl', -1, 1, Math.PI / 2], ['bl', -1, -1, Math.PI], ['br', 1, -1, 1.5 * Math.PI]] as [string, number, number, number][]) {
    const arc = (r: number, rev: boolean) => { const pts: [number, number][] = []; for (let j = 0; j <= n; j++) { const t = a0 + (Math.PI / 2) * (rev ? n - j : j) / n; pts.push([r3(r * Math.cos(t)), r3(r * Math.sin(t))]); } return pts; };
    strips.parts.push({ ...common(`top-band-corner-${k}`, `Top band corner ${k}`), kind: 'extrusion', dimensions: { depth: H }, profile: { outer: [...arc(R + T, false), ...arc(R, true)] }, transform: { position: { x: sx * (W / 2 - R - T), y: Y, z: sz * (D / 2 - R - T) }, rotation: { x: 90, y: 0, z: 0 } }, edges: [{ type: 'roundover', radius: ease, edges: 'top' }] });
  }
  delete strips.tcf.parts['top-band'];
  for (const p of strips.parts.filter((q: Obj) => String(q.id).startsWith('top-band-'))) strips.tcf.parts[p.id] = { role: 'edge-band', assembly: 'piece', slot: 'metal', precision: 'estimated' };
  for (const j of strips.tcf.manufacturing?.joints ?? []) for (const x of j.parts ?? []) if (x.part === 'top-band') x.part = 'top-band-front';
  for (const r of strips.tcf.manufacturing?.cutList ?? []) if ((r.parts ?? []).includes('top-band')) { r.parts = strips.parts.filter((q: Obj) => String(q.id).startsWith('top-band-')).map((q: Obj) => q.id); r.qty = r.parts.length; }
  for (const p of strips.parts) if (Array.isArray(p.joinery)) p.joinery = p.joinery.filter((j: Obj) => j.with !== 'top-band');
}
{
  const r = readImport(JSON.stringify(strips));
  ok(r.ok, `strips + corners variant reads (${r.warnings.length} warnings${r.warnings.length ? `: ${r.warnings.slice(0, 2)}` : ''})`);
  const bands = r.parts!.filter((p) => p.id.startsWith('top-band-'));
  const u = new THREE.Box3(); for (const p of bands) u.union(worldBox(p));
  ok(bands.length === 8 && near(u.max.x - u.min.x, W) && near(u.max.z - u.min.z, D) && near(u.max.y - u.min.y, H), `8 band parts drawn, together ${(u.max.x - u.min.x).toFixed(2)} × ${(u.max.z - u.min.z).toFixed(2)} × ${(u.max.y - u.min.y).toFixed(2)} (JSON ${W} × ${D} × ${H})`);
  for (const p of bands.filter((q) => q.kind === 'extrusion') as Extract<PartDef, { kind: 'extrusion' }>[]) {
    const O = p.profile.outer as [number, number][], arc = bandOuterArc(O);
    const g = viewGeometry(p, { edges: true }), pos = g.getAttribute('position');
    // rotation x 90: local −z is the world top cap (eased), +z the bottom (square)
    let rMin = Infinity, rMax = -Infinity, capMax = -Infinity, capMin = Infinity, botMax = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), rr = Math.hypot(x, y);
      rMin = Math.min(rMin, rr); rMax = Math.max(rMax, rr);
      if (Math.abs(z + H / 2) < 1e-3) { capMax = Math.max(capMax, rr); capMin = Math.min(capMin, rr); }
      if (Math.abs(z - H / 2) < 1e-3) botMax = Math.max(botMax, rr);
    }
    const m = measureExtrusionEdgesOn(p, g);
    ok(!!arc && arc.size === O.length / 2 && near(rMin, R, 0.05) && near(rMax, R + T, 0.05) && near(capMax, R + T - T / 2, 0.05) && near(capMin, R, 0.05) && near(botMax, R + T, 0.05) && m.length >= 4 && m.every(([, j, v]) => near(j, v)),
      `${p.id}: R ${rMin.toFixed(2)} / ${rMax.toFixed(2)} (JSON ${R} / ${R + T}); caps reach R ${capMin.toFixed(2)}…${capMax.toFixed(2)} (outer arc eased ${T / 2}, inner arc flush; bottom cap to ${botMax.toFixed(2)}); roundover ${m.map(([f, , v]) => `${f.replace(/edge roundover | \(cap z.\)/g, '')} ${v.toFixed(2)}`).join(', ')}`);
  }
  const f = join(openTempDir('maker-cad-wrap-').dir, 'qa-rb1-strips.tcf.json'); writeFileSync(f, JSON.stringify(strips, null, 1));
  const a = await auditFile(f, 'qa-rb1 strips + corners');
  const mc = a.mm.filter((x) => x.side === 'maker-cad');
  ok(mc.length === 0 && a.checks['4 edge profiles']?.bad === 0 && (a.checks['4 edge profiles visible']?.n ?? 0) >= 8 && a.checks['4 edge profiles visible'].bad === 0, `dim-audit on strips + corners: 0 Maker CAD-side (${mc.slice(0, 2).map((x) => `${x.part} ${x.field}`)}), edge profiles ${a.checks['4 edge profiles']?.n} ok, covered-edge check ${a.checks['4 edge profiles visible']?.n} ok`);
}
console.log(`\nwrapped-edges: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

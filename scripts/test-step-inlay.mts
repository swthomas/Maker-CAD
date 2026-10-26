/**
 * Gauge r18g (M63g): the STEP export's coordinates. The view biases a flush inlay (flushInlays / flushInlayNudge, 0.3 mm
 * toward the host's face) and shifts it for the eye; the STEP file and the cut-list model must carry the declared box,
 * in place. Gauge's M63g (the STEP solid nudged by the inlay offset) passed every test. For the rb1 (the r18b fixture
 * with flush stripes and inner parts) and the r20c rb1: each part's STEP solid (sceneStepSolids: three.js Y-up → Z-up,
 * (x, y, z) → (x, −z, y)) has the bounding box of the part's declared box (importFormat worldBox), to 0.002 mm; the
 * pinstripes' centre is exactly the declared one (r18b: three z 608.5 for the front stripe); the solids are closed;
 * and the written STEP file reads back in OpenCascade with one mesh per solid.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { initCSGNode } = await import('../src/csgNode'); await initCSGNode();
const { readImport } = await import('../src/importFormat');
const { worldBox, flushInlays } = await import('../src/importFormat/shape');
const { sceneSTEP, sceneStepSolids } = await import('../src/stepScene');
const { edgeManifold, meshBBox } = await import('../src/csg');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const occt = await createRequire(import.meta.url)('occt-import-js')();
const TOL = 0.002;

for (const [label, file, stripe] of [
  ['rb1 r18b', 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json', 'apron-front-pinstripe'],
  ['rb1 r20c', 'scripts/fixtures/design-json/gauge-r22/qa-rb1-r20c.tcf.json', ''],
] as const) {
  const parts = readImport(readFileSync(file, 'utf8'), { name: label }).parts as any[];
  const solids = sceneStepSolids([], null, parts), byName = new Map(solids.map((s) => [s.name, s]));
  const inlays = flushInlays(parts);
  let boxes = 0; const off: string[] = []; let open = 0;
  for (const p of parts) {
    const s = byName.get(p.name || p.id); if (!s || p.kind !== 'box' || p.ext?.recess?.length || p.ext?.edges?.length) continue;
    const bb = meshBBox(s.mesh), w = worldBox(p), want = { min: [w.min[0], -w.max[2], w.min[1]], max: [w.max[0], -w.min[2], w.max[1]] };
    boxes++;
    // a rotated box's mesh and worldBox agree too (both its corners); a bevelled or pocketed part is left to its own tests
    const d = Math.max(...[0, 1, 2].flatMap((i) => [Math.abs(bb.min[i] - want.min[i]), Math.abs(bb.max[i] - want.max[i])]));
    if (d > TOL) off.push(`${p.id} ${d.toFixed(3)}`);
    if (inlays.has(p.id)) { try { edgeManifold(s.mesh); } catch { open++; } }
  }
  ok(boxes > 20 && off.length === 0, `${label}: ${boxes} box parts' STEP solids have their declared box to ${TOL} mm (${inlays.size} are flush inlays the view biases)${off.length ? `; off: ${off.slice(0, 5).join(', ')}` : ''}`);
  ok(open === 0, `${label}: the flush inlays' STEP solids are closed (${open} open)`);
  if (stripe) {
    const p = parts.find((q) => q.id === stripe), bb = meshBBox(byName.get(p.name || p.id)!.mesh);
    ok(Math.abs(-(bb.min[1] + bb.max[1]) / 2 - p.transform.position.z) < TOL && Math.abs(p.transform.position.z - 608.5) < 1e-6, `${label}: ${stripe} centre in STEP y = −z: ${(-(bb.min[1] + bb.max[1]) / 2).toFixed(3)} = its declared z ${p.transform.position.z} (608.5, no 0.3 mm nudge)`);
  }
  const st = sceneSTEP([], null, 'qa', parts), res = occt.ReadStepFile(new TextEncoder().encode(st.text), null);
  ok(res.success && res.meshes.length === st.solids, `${label}: the STEP file (${st.solids} solids, ${(st.text.length / 1e6).toFixed(1)} MB) reads back in OpenCascade: ${res.meshes.length} meshes`);
}
console.log(`\nstep-inlay: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

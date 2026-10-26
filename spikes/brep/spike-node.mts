/**
 * Kernel feasibility spike (node): replicad + OpenCascade.js (B-rep) and planegcs (2D constraint solver).
 * Not wired into the app. Run: npx tsx spikes/brep/spike-node.mts  → prints timings, writes spikes/brep/out/.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import occtimportjs from 'occt-import-js';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, 'out');
mkdirSync(out, { recursive: true });
const require = createRequire(import.meta.url);
const ms = (t: number) => +(performance.now() - t).toFixed(1);
const R: Record<string, unknown> = {};

// ——— B-rep: replicad on OpenCascade.js ———
const wasmPath = require.resolve('replicad-opencascadejs/wasm');
R.ocWasmMB = +(statSync(wasmPath).size / 1e6).toFixed(1);
let t = performance.now();
const { default: opencascade } = await import('replicad-opencascadejs');
const OC = await (opencascade as unknown as (o: object) => Promise<unknown>)({ wasmBinary: readFileSync(wasmPath) });
R.ocInitMs = ms(t);
const replicad = await import('replicad');
replicad.setOC(OC as never);

t = performance.now();
const plate = replicad.drawRectangle(300, 200).sketchOnPlane('XY').extrude(19) as import('replicad').Solid;
R.extrudeMs = ms(t);
t = performance.now();
const filleted = plate.fillet(6, (e) => e.inDirection('Z'));
R.filletMs = ms(t);
t = performance.now();
const hole = replicad.makeCylinder(15, 40, [60, 40, -10]);
const pocket = replicad.drawRectangle(80, 40).sketchOnPlane('XY', [-60, -30, 13]).extrude(10);
const part = filleted.cut(hole).cut(pocket as import('replicad').Shape3D);
R.booleanCutMs = ms(t);
t = performance.now();
const chamfered = part.chamfer(1.5, (e) => e.inPlane('XY', 19));
R.chamferMs = ms(t);
R.faces = chamfered.faces.length;
R.edges = chamfered.edges.length;
const vp = replicad.measureVolume(chamfered);
R.volumeMm3 = +vp.toFixed(1);
t = performance.now();
const blob = chamfered.blobSTEP();
const step = Buffer.from(await blob.arrayBuffer());
R.stepExportMs = ms(t);
R.stepKB = +(step.length / 1024).toFixed(1);
writeFileSync(resolve(out, 'spike-plate.step'), step);
const text = step.toString('utf8');
R.stepHasCylinder = /CYLINDRICAL_SURFACE/.test(text);
R.stepHasFilletSurface = /CYLINDRICAL_SURFACE|TOROIDAL_SURFACE/.test(text);
R.stepSchema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(text)?.[1];
R.stepManifoldBreps = (text.match(/MANIFOLD_SOLID_BREP/g) ?? []).length;
t = performance.now();
const mesh = chamfered.mesh({ tolerance: 0.1, angularTolerance: 15 });
R.meshMs = ms(t);
R.meshTriangles = mesh.triangles.length / 3;
const stl = Buffer.from(await chamfered.blobSTL({ tolerance: 0.1 }).arrayBuffer());
writeFileSync(resolve(out, 'spike-plate.stl'), stl);

// Parse back with occt-import-js (independent reader).
const occt = await occtimportjs();
const r = occt.ReadStepFile(new Uint8Array(step), null);
const xs: number[] = [], ys: number[] = [], zs: number[] = [];
for (const m of r.meshes) { const a = m.attributes.position.array; for (let i = 0; i < a.length; i += 3) { xs.push(a[i]); ys.push(a[i + 1]); zs.push(a[i + 2]); } }
R.occtRead = { success: r.success, solids: r.meshes.length, brepFaces: r.meshes.reduce((s: number, m: { brep_faces?: unknown[] }) => s + (m.brep_faces?.length ?? 0), 0), bbox: [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)].map((v) => +v.toFixed(2)) };

// ——— 2D solver: planegcs ———
t = performance.now();
const { make_gcs_wrapper, Algorithm, SolveStatus } = await import('@salusoft89/planegcs');
const gcs = await make_gcs_wrapper(require.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'));
R.gcsInitMs = ms(t);
R.gcsWasmKB = +(statSync(require.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm')).size / 1024).toFixed(0);
// A sloppy quadrilateral → constrain to a 300 × 200 rectangle with the first corner fixed at the origin.
const P = (id: string, x: number, y: number, fixed = false) => ({ id, type: 'point' as const, x, y, fixed });
const L = (id: string, a: string, b: string) => ({ id, type: 'line' as const, p1_id: a, p2_id: b });
t = performance.now();
gcs.push_primitives_and_params([
  P('a', 0, 0, true), P('b', 290, 12), P('c', 310, 190), P('d', -8, 215),
  L('ab', 'a', 'b'), L('bc', 'b', 'c'), L('cd', 'c', 'd'), L('da', 'd', 'a'),
  { id: 'h1', type: 'horizontal_l', l_id: 'ab' }, { id: 'h2', type: 'horizontal_l', l_id: 'cd' },
  { id: 'v1', type: 'vertical_l', l_id: 'bc' }, { id: 'v2', type: 'vertical_l', l_id: 'da' },
  { id: 'w', type: 'p2p_distance', p1_id: 'a', p2_id: 'b', distance: 300 },
  { id: 'hgt', type: 'p2p_distance', p1_id: 'a', p2_id: 'd', distance: 200 },
] as never);
const status = gcs.solve(Algorithm.DogLeg);
gcs.apply_solution();
R.gcsSolveMs = ms(t);
const pts = Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => { const p = gcs.sketch_index.get_primitive(id) as { x: number; y: number }; return [id, [+p.x.toFixed(6), +p.y.toFixed(6)]]; }));
R.gcs = { status: status, statusName: (SolveStatus as Record<number, string>)[status] ?? String(status), points: pts, conflicting: gcs.get_gcs_conflicting_constraints(), redundant: gcs.get_gcs_redundant_constraints() };
// Over-constrain: a conflicting width must be reported, not silently solved.
gcs.push_primitive({ id: 'w2', type: 'p2p_distance', p1_id: 'c', p2_id: 'd', distance: 250 } as never);
const st2 = gcs.solve(Algorithm.DogLeg);
R.gcsConflict = { status: st2, conflicting: gcs.get_gcs_conflicting_constraints(), redundant: gcs.get_gcs_redundant_constraints() };
// Scale: 200 lines chained with H/V + lengths.
gcs.clear_data();
const prims: object[] = [P('p0', 0, 0, true)];
for (let i = 1; i <= 200; i++) {
  prims.push(P(`p${i}`, i * 10 + Math.sin(i) * 3, (i % 2) * 7 + Math.cos(i) * 3), L(`l${i}`, `p${i - 1}`, `p${i}`));
  prims.push({ id: `c${i}`, type: i % 2 ? 'horizontal_l' : 'vertical_l', l_id: `l${i}` }, { id: `d${i}`, type: 'p2p_distance', p1_id: `p${i - 1}`, p2_id: `p${i}`, distance: 10 });
}
t = performance.now();
gcs.push_primitives_and_params(prims as never);
const st3 = gcs.solve(Algorithm.DogLeg);
R.gcs200 = { status: st3, ms: ms(t) };

writeFileSync(resolve(out, 'spike-node.json'), JSON.stringify(R, null, 2));
console.log(JSON.stringify(R, null, 2));

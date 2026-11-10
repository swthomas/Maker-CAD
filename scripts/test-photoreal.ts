/** Photoreal pipeline (node): appearance library, grain frame + box UVs, glTF (.glb) export with recline animation,
 * render settings + Cycles progress parsing, the job queue (fake Blender), the /__render HTTP endpoints, and — when
 * Blender is installed — a 1-sample smoke render of the paneled recliner. */
import * as THREE from 'three';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { openTempDir } from './lib/sanityOut';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { APPEARANCES, appearanceById, appearanceForPart, appearanceForDensity, checkAppearanceMap, srgbToLinear, APPEARANCE_IDS } from '../src/render/materials';
import { grainFrame, prepareItem, chairItems, partMatrixOf, itemsBox, type PosedLike } from '../src/render/renderScene';
import { writeGLB, readGLB, accessorData, gltfMaterial } from '../src/render/gltf';
import { checkSettings, parseProgress, DEFAULT_SETTINGS, jobSpec, LIGHTING, CAMERA_PRESETS } from '../src/render/job';
import { RenderQueue, findBlender } from './lib/renderJobs';
import { handleRender } from './lib/renderServer';
import { posePaneled, renderParts } from '../src/recliner-paneled';
import { LEVER_MAX_DEG } from '../src/recliner';
import { partGeometry } from '../src/exportMesh';
import { MATERIALS } from '../src/inspect/materials';

let passes = 0, fails = 0;
const ok = (c: unknown, m: string) => { if (c) { passes++; console.log(`ok   ${m}`); } else { fails++; console.log(`FAIL ${m}`); } };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;
const err = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };

// ——— appearance library ———
{
  const need = ['white-oak-qs', 'walnut', 'maple', 'cherry', 'leather-brown', 'fabric-linen', 'slate', 'stone-limestone', 'steel-blackened', 'steel-brushed', 'steel-powder', 'brass', 'copper'];
  ok(need.every((id) => APPEARANCE_IDS.includes(id)), `library has oak (quartersawn), walnut, maple, cherry, leather, fabric, slate, stone, blackened / brushed / powder-coated steel, brass, copper (${APPEARANCES.length} total)`);
  ok(new Set(APPEARANCE_IDS).size === APPEARANCE_IDS.length, 'appearance ids are unique');
  ok(APPEARANCES.every((a) => /^#[0-9a-f]{6}$/i.test(a.color) && a.roughness >= 0 && a.roughness <= 1 && a.metallic >= 0 && a.metallic <= 1), 'every appearance has an sRGB colour and roughness / metallic in 0–1');
  ok(APPEARANCES.filter((a) => a.kind === 'wood').every((a) => a.wood && a.wood.ringMm > 0), 'every wood carries procedural grain parameters');
  const qs = appearanceById('white-oak-qs').wood!;
  ok(qs.quartersawn && (qs.fleckAmount ?? 0) > 0, 'white oak is quartersawn with ray fleck');
  ok(appearanceById('steel-brushed').anisotropy! > 0 && appearanceById('fabric-linen').sheen! > 0, 'brushed steel is anisotropic, fabric has sheen');
  const [r, g, b] = srgbToLinear('#808080');
  ok(near(r, 0.2158605, 1e-6) && r === g && g === b && srgbToLinear('#ffffff')[0] === 1, 'sRGB → linear (0.5 → 0.2159)');
  ok(appearanceById('nope').id === 'clay', 'unknown id falls back to clay');
  ok(MATERIALS.every((m) => APPEARANCE_IDS.includes(appearanceForDensity(m.id))), 'every mass-properties material has a matching look');
  ok(/unknown appearance/.test(err(() => checkAppearanceMap({ a: 'unobtanium' }))) && checkAppearanceMap(undefined) && JSON.stringify(checkAppearanceMap({ b1: 'walnut' })) === '{"b1":"walnut"}', 'project appearance maps are validated');
}

// ——— recliner parts → appearances ———
const parts = renderParts(posePaneled(0)) as unknown as PosedLike[];
{
  const look = new Map(parts.map((p) => [p.id, appearanceForPart(p)]));
  ok(look.get('side-stone-r') === 'slate' && look.get('lever-escutcheon') === 'copper' && look.get('arm-r') === 'white-oak-qs' && look.get('seat-pad') === 'leather-brown', 'paneled recliner: slate panels, copper escutcheon, quartersawn oak arms, leather cushions');
  ok(look.get('lever-brush-in') === 'fabric-charcoal' && [...look.values()].every((v) => APPEARANCE_IDS.includes(v)), 'every one of the 346 parts gets a library look');
}

// ——— grain frame + box UVs ———
{
  const g = new THREE.BoxGeometry(30, 500, 10); // long axis along Y, thin along Z
  const { R, extent } = grainFrame(g);
  ok(extent.join() === '500,30,10' && near(R.determinant(), 1), `grain frame: length 500 → X, width 30 → Y, thickness 10 → Z (det ${R.determinant()})`);
  const it = prepareItem({ id: 'stile', name: 'stile', geometry: g, matrix: new THREE.Matrix4().makeRotationX(0.3).setPosition(10, 20, 30), appearance: 'white-oak-qs' });
  it.geometry.computeBoundingBox();
  const s = it.geometry.boundingBox!.getSize(new THREE.Vector3());
  ok(near(s.x, 500) && near(s.y, 30) && near(s.z, 10), 'prepared geometry runs along local X');
  const before = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(new THREE.Matrix4().makeRotationX(0.3).setPosition(10, 20, 30));
  const after = itemsBox([it]);
  ok(before.min.distanceTo(after.min) < 1e-6 && before.max.distanceTo(after.max) < 1e-6, 'world position unchanged (node matrix carries R⁻¹)');
  const uv = it.geometry.getAttribute('uv'), nor = it.geometry.getAttribute('normal');
  let uSpan = 0;
  for (let i = 0; i < uv.count; i++) if (Math.abs(nor.getZ(i)) > 0.9) uSpan = Math.max(uSpan, Math.abs(uv.getX(i)));
  ok(near(uSpan, 0.25, 1e-6), `UVs in metres, u along the grain on the wide face (half length ${uSpan} m)`);
}

// ——— glTF export ———
const photoTmp = openTempDir('maker-render-');
{
  const items = chairItems(parts, (p) => partGeometry(p as never)).map(prepareItem);
  const frames = [0, 0.5, 1].map((t) => new Map((renderParts(posePaneled(LEVER_MAX_DEG * t)) as unknown as PosedLike[]).map((p) => [p.id, partMatrixOf(p)])));
  const glb = writeGLB(items, { scene: '7-P', animation: { name: 'recline', fps: 24, frames } });
  const g = readGLB(glb);
  ok(g.json.asset.version === '2.0' && g.json.nodes.length === 346 && g.json.meshes.length === 346, `GLB: 346 nodes / meshes (${(glb.byteLength / 1e6).toFixed(1)} MB)`);
  const mats = g.json.materials.map((m: any) => m.name);
  ok(['white-oak-qs', 'slate', 'copper', 'leather-brown', 'steel-blackened'].every((m) => mats.includes(m)), `materials: ${mats.join(', ')}`);
  const oak = g.json.materials.find((m: any) => m.name === 'white-oak-qs');
  ok(oak.extras.maker.wood.quartersawn === true && oak.pbrMetallicRoughness.roughnessFactor === appearanceById('white-oak-qs').roughness, 'material extras carry the full appearance (Blender rebuilds it procedurally)');
  ok(gltfMaterial('steel-brushed').extensions && (gltfMaterial('steel-brushed').extensions as any).KHR_materials_anisotropy.anisotropyStrength > 0 && g.json.extensionsUsed.includes('KHR_materials_clearcoat'), 'KHR clearcoat / anisotropy / sheen extensions declared');
  // a vertex: node TRS · local (m) = original world (mm) × 0.001
  const k = g.json.nodes.findIndex((n: any) => n.name === 'arm-r');
  const n = g.json.nodes[k], prim = g.json.meshes[n.mesh].primitives[0];
  const P = accessorData(g, prim.attributes.POSITION);
  const M = new THREE.Matrix4().compose(new THREE.Vector3(...n.translation), new THREE.Quaternion(...n.rotation), new THREE.Vector3(1, 1, 1));
  const v = new THREE.Vector3(P[0], P[1], P[2]).applyMatrix4(M).multiplyScalar(1000);
  const src = items.find((x) => x.id === 'arm-r')!;
  const w = new THREE.Vector3().fromBufferAttribute(src.geometry.getAttribute('position') as THREE.BufferAttribute, 0).applyMatrix4(src.matrix);
  ok(v.distanceTo(w) < 1e-3, `metres + node transform reproduce the world position (${v.toArray().map((x) => x.toFixed(2)).join(', ')} mm)`);
  const acc = g.json.accessors[prim.attributes.POSITION];
  ok(acc.min.length === 3 && acc.max[0] >= acc.min[0] && n.extras.maker.appearance === 'white-oak-qs' && n.extras.maker.extentMm[0] === 870, 'POSITION min/max, node extras (appearance, grain extent 870 mm for the arm)');
  const anim = g.json.animations?.[0];
  const animated = new Set(anim.channels.map((c: any) => g.json.nodes[c.target.node].name));
  ok(anim.name === 'recline' && animated.has('back-slat-0') && !animated.has('front-post-r'), `recline animation moves the back (${animated.size} parts animated) but not the frame posts`);
  const times = accessorData(g, anim.samplers[0].input);
  ok(times.length === 3 && near(times[2], 2 / 24), 'keyframe times at 24 fps');
  const qi = anim.samplers.find((_s: any, i: number) => anim.channels[i].target.path === 'rotation');
  const Q = accessorData(g, qi.output);
  ok(Q[0] * Q[4] + Q[1] * Q[5] + Q[2] * Q[6] + Q[3] * Q[7] >= 0, 'rotation keys stay on one hemisphere (no flips)');
  writeFileSync(join(photoTmp.dir, 'maker-7p-test.glb'), glb);
}

// ——— settings + progress ———
{
  const s = checkSettings({ width: 99999, samples: 0, name: '../evil name' });
  ok(s.width === 3840 && s.samples === 1 && s.name === 'evil-name', `settings clamp sizes / samples and sanitise the name (“${s.name}”)`);
  ok(/Unknown camera/.test(err(() => checkSettings({ camera: 'fisheye' as never }))) && /current view/.test(err(() => checkSettings({ camera: 'current' }))), 'bad camera presets are refused in plain words');
  ok(DEFAULT_SETTINGS.denoise && LIGHTING.length >= 4 && CAMERA_PRESETS.some((c) => c.id === 'closeup'), 'defaults: denoise on, studio + room presets, close-up camera');
  ok(jobSpec(s, '/h').appearances.length === APPEARANCES.length, 'the job spec ships the whole material library to Blender');
  const p = parseProgress('Fra:12 Mem:345.1M (Peak 400M) | Time:00:10.52 | Remaining:01:02.30 | Mem:200M, Peak:230M | Scene, ViewLayer | Sample 40/128');
  ok(p?.frame === 12 && p.sample === 40 && p.samples === 128 && near(p.remaining!, 62300), 'Cycles progress line → frame, sample 40/128, 62.3 s remaining');
  ok(parseProgress('MAKER frame-done 3 of 24')?.phase === 'frame' && parseProgress('hello') === null, 'MAKER lines and noise');
}

// ——— job queue with a fake Blender ———
const dir = photoTmp.dir;
const fake = join(dir, 'fake-blender.sh');
writeFileSync(fake, `#!/bin/sh
out=""; while [ $# -gt 0 ]; do [ "$1" = "--out" ] && out="$2"; shift; done
echo "MAKER setup"; echo "MAKER render-start 1 1 samples 4"
for s in 1 2 3 4; do echo "Fra:1 Mem:1M | Time:00:00.10 | Remaining:00:00.30 | Scene | Sample $s/4"; done
grep -q '"name": "boom"' "$out/job.json" && { echo "Error: boom"; exit 3; }
printf 'PNG' > "$out/$(grep -o '"name": "[^"]*"' "$out/job.json" | head -1 | cut -d'"' -f4).png"
echo '{"seconds": 0.4, "frameSeconds": [0.3], "samples": 4, "width": 64, "height": 64, "frames": 1, "blender": "fake", "threads": 1}' > "$out/timing.json"
echo "MAKER done"
`);
chmodSync(fake, 0o755);
const glb = readFileSync(join(photoTmp.dir, 'maker-7p-test.glb'));
{
  const q = new RenderQueue({ dir: join(dir, 'jobs'), blender: () => fake });
  const a = q.submit(glb, { name: 'still-a', samples: 4 }), b = q.submit(glb, { name: 'boom' });
  ok(a.state === 'running' && q.get(b.id)!.state === 'queued', 'one Blender at a time: the second job queues');
  const ra = await q.wait(a.id, 20), rb = await q.wait(b.id, 20);
  ok(ra.state === 'done' && ra.progress === 1 && ra.samples === 4 && ra.outputs[0] === 'still-a.png' && ra.timing?.samples === 4, `job done: progress 100 %, outputs ${ra.outputs}`);
  ok(rb.state === 'error' && /code 3/.test(rb.error ?? '') && /boom/.test(rb.error ?? ''), `a failing Blender run reports its error (“${rb.error}”)`);
  const log = readFileSync(join(dir, 'jobs/render-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  ok(log.length === 2 && log[0].samples === 4 && typeof log[0].totalSeconds === 'number' && /GB/.test(log[0].machine), 'render times are logged (render-log.jsonl: samples, seconds, machine)');
  const q2 = new RenderQueue({ dir: join(dir, 'jobs'), blender: () => fake });
  ok(q2.list().length === 2 && q2.get(a.id)!.state === 'done', 'jobs survive a server restart (status.json)');
  {
    const live = (id: string, owner: number) => { mkdirSync(join(dir, 'jobs', id), { recursive: true }); writeFileSync(join(dir, 'jobs', id, 'status.json'), JSON.stringify({ ...ra, id, name: id, state: 'running', owner, createdAt: new Date().toISOString() })); };
    live('cli-live', process.ppid); live('cli-dead', 2 ** 22 + 12345);
    const q3 = new RenderQueue({ dir: join(dir, 'jobs'), blender: () => fake });
    ok(q3.get('cli-live')?.state === 'running' && q3.get('cli-dead')?.state === 'error' && /Interrupted/.test(q3.get('cli-dead')?.error ?? ''), 'after a restart, a job still running in another process (CLI) stays live; one whose process died is “interrupted”');
    writeFileSync(join(dir, 'jobs', 'cli-live', 'status.json'), JSON.stringify({ ...ra, id: 'cli-live', state: 'done', owner: process.ppid }));
    live('cli-new', process.ppid);
    ok(q3.get('cli-live')?.state === 'done' && q3.list().some((j) => j.id === 'cli-new'), 'the server follows another process’s job from its status.json and picks up new ones');
  }
  ok(/bad job id/.test(err(() => q.jobDir('../x'))), 'job ids cannot escape the jobs folder');
  const nb = new RenderQueue({ dir: join(dir, 'jobs2'), blender: () => null });
  const r = await nb.wait(nb.submit(glb, {}).id, 20);
  ok(r.state === 'error' && /not installed/.test(r.error ?? ''), 'no Blender → a plain message');
  ok(/not a glTF/.test(err(() => q.submit(new Uint8Array(10), {}))), 'a bad upload is refused');
  // HTTP endpoints
  const srv = createServer((req, res) => handleRender(req, res, q)).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const port = (srv.address() as { port: number }).port, base = `http://127.0.0.1:${port}/__render`;
  const post = await fetch(`${base}/jobs?settings=${encodeURIComponent(JSON.stringify({ name: 'http', samples: 4 }))}`, { method: 'POST', body: glb });
  const pj = await post.json();
  ok(post.status === 202 && pj.id, 'POST /__render/jobs queues a job');
  let st: any; for (let i = 0; i < 100; i++) { st = await (await fetch(`${base}/jobs/${pj.id}`)).json(); if (st.state === 'done') break; await new Promise((r) => setTimeout(r, 30)); }
  ok(st.state === 'done', 'GET /__render/jobs/<id> reports progress until done');
  const png = await fetch(`${base}/jobs/${pj.id}/out/http.png`);
  ok(png.status === 200 && png.headers.get('content-type') === 'image/png' && (await png.text()) === 'PNG', 'GET …/out/http.png serves the result');
  ok((await fetch(`${base}/jobs/${pj.id}/out/..%2F..%2Fetc%2Fpasswd`)).status === 404, 'outputs cannot escape the job folder');
  const list = await (await fetch(`${base}/jobs`)).json();
  ok(Array.isArray(list) && list.length >= 3 && !('log' in list[0]), 'GET /__render/jobs lists recent jobs');
  const bad = await fetch(`${base}/jobs?settings=${encodeURIComponent('{"camera":"fisheye"}')}`, { method: 'POST', body: glb });
  ok(bad.status === 400 && /Unknown camera/.test((await bad.json()).error), 'bad settings → 400 with the reason');
  srv.close();
}

// ——— real Blender smoke test (skipped when Blender isn't installed) ———
{
  const bl = findBlender();
  if (!bl) console.log('skip Blender smoke test (Blender not installed)');
  else {
    const q = new RenderQueue({ dir: join(dir, 'real') });
    const j = await q.wait(q.submit(glb, { name: 'smoke', samples: 1, width: 96, height: 64, denoise: false }).id, 200);
    const log = existsSync(join(q.jobDir(j.id), 'blender.log')) ? readFileSync(join(q.jobDir(j.id), 'blender.log'), 'utf8') : '';
    ok(j.state === 'done' && existsSync(join(q.jobDir(j.id), 'smoke.png')) && /MAKER imported 346 objects/.test(log) && /MAKER materials/.test(log), `Blender ${j.timing?.blender} renders the paneled recliner (346 objects, procedural materials) in ${(j.elapsedMs / 1000).toFixed(1)} s`);
    ok(readFileSync(join(q.jobDir(j.id), 'smoke.png')).subarray(1, 4).toString() === 'PNG', 'the result is a PNG');
  }
}

console.log(`photoreal: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

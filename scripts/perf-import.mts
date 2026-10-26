/**
 * NOTE (Oct 18): drives headless Chrome with WebGL. That is not an allowed check here; do not run it. Real-browser checks go through the parent.
 * Manual perf check of imported-piece rendering (needs the dev server on :5173 and google-chrome): writes a
 * Bench-like stress piece (hundreds of slats and spindles, arched rails as 1.2 `arc` shapes, through-tenons, a ring
 * band) to public/examples/perf-slats-1.2.json, opens it headless (SwiftShader: CPU GL, so absolute ms are slow),
 * and reports parts / shared geometries / materials / draw calls / frame time with the PBR looks on and `?looks=flat`.
 *   npx tsx scripts/perf-import.mts [slats=240]
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error ws ships no types here (dev-only script)
import WebSocket from 'ws';
import { shapeHolePolygons, shapePolygon } from '../src/importFormat/shape';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const N = Number(process.argv[2] ?? 240);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const parts: Obj[] = [];
const box = (id: string, m: string, w: number, h: number, d: number, x: number, y: number, z: number) => parts.push({ id, name: id, kind: 'box', materialId: m, dimensions: { width: w, height: h, depth: d }, transform: { position: { x, y, z } } });
const shaped = (id: string, m: string, shape: Obj, depth: number, x: number, y: number, z: number, rx = 0) => parts.push({ id, name: id, kind: 'extrusion', materialId: m, dimensions: { depth }, transform: { position: { x, y, z }, rotation: { x: rx, y: 0, z: 0 } }, profile: { shape, outer: shapePolygon(shape as never).map(([a, b]) => [r3(a), r3(b)]), ...(shapeHolePolygons(shape as never).length ? { holes: shapeHolePolygons(shape as never).map((h) => h.map(([a, b]) => [r3(a), r3(b)])) } : {}) } });
// a long slatted daybed / sofa frame: back + seat slats, spindles, arched rails, through-tenons, posts, a ring medallion
const L = 2300;
for (let i = 0; i < N; i++) box(`slat-${i}`, i % 2 ? 'cherry' : 'oak', 18, 520, 9, -L / 2 + 40 + (i * (L - 80)) / N, 700, -380);
for (let i = 0; i < N / 2; i++) box(`seat-slat-${i}`, 'oak', 860, 19, 28, 0, 420, -420 + (i * 840) / (N / 2));
for (let i = 0; i < N / 4; i++) parts.push({ id: `spindle-${i}`, name: 'spindle', kind: 'cylinder', materialId: 'walnut', dimensions: { diameter: 19, length: 300, axis: 'y' }, transform: { position: { x: -L / 2 + 10, y: 560, z: -400 + (i * 800) / (N / 4) } } });
for (let i = 0; i < 24; i++) shaped(`arched-rail-${i}`, 'walnut', { kind: 'arc', width: 900, rise: 60 + i, thickness: 70 }, 22, -L / 2 + 450 + (i % 2) * 1400, 300 + Math.floor(i / 2) * 40, -440 + (i % 3) * 10);
for (let i = 0; i < 48; i++) box(`tenon-${i}`, 'walnut', 12, 40, 60, -L / 2 + (i % 2 ? L : 0), 420 + Math.floor(i / 2) * 18, -360);
for (const [i, x] of [-L / 2, L / 2].entries()) for (const z of [-440, 440]) box(`post-${i}-${z}`, 'walnut', 70, 900, 70, x, 450, z);
box('cushion', 'leather', 2200, 120, 820, 0, 500, 0);
box('stone-shelf', 'calacatta', 2200, 20, 400, 0, 120, -200);
shaped('medallion', 'copper', { kind: 'ring', width: 240, height: 240, thickness: 30 }, 6, 0, 900, -372);
box('foot-rail', 'brass', 2200, 25, 25, 0, 80, 380);
const file = {
  format: 'maker-cad.import', formatVersion: '1.2', units: 'mm', piece: { id: 'perf-slats', title: `Perf: ${parts.length} parts (slats, spindles, arched rails, tenons)` },
  materials: [
    { id: 'oak', name: 'White oak (plain-sawn)', kind: 'wood', species: 'Quercus alba' }, { id: 'cherry', name: 'Cherry', kind: 'wood', species: 'Prunus serotina' },
    { id: 'walnut', name: 'Black walnut', kind: 'wood', species: 'Juglans nigra' }, { id: 'leather', name: 'Saddle tan leather', kind: 'upholstery', color: '#a0683c' },
    { id: 'calacatta', name: 'Calacatta marble', kind: 'stone' }, { id: 'copper', name: 'Copper sheet', kind: 'metal' }, { id: 'brass', name: 'Brass', kind: 'metal' },
  ],
  parts,
};
writeFileSync(resolve(repo, 'public/examples/perf-slats-1.2.json'), JSON.stringify(file));
console.log(`wrote public/examples/perf-slats-1.2.json: ${parts.length} parts`);

async function measure(query: string): Promise<Obj> {
  const port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--remote-debugging-port=${port}`, '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
  try {
    let tabs: Obj[] = [];
    for (let i = 0; i < 50 && !tabs.length; i++) { await new Promise((r) => setTimeout(r, 200)); try { tabs = (await (await fetch(`http://127.0.0.1:${port}/json`)).json() as Obj[]).filter((t) => t.type === 'page'); } catch { /* starting */ } }
    const ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
    await new Promise((r) => ws.once('open', r));
    let id = 0; const pending = new Map<number, (v: Obj) => void>();
    ws.on('message', (d: unknown) => { const m = JSON.parse(String(d)); if (m.id && pending.has(m.id)) { pending.get(m.id)!(m); pending.delete(m.id); } });
    const send = (method: string, params: Obj = {}) => new Promise<Obj>((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
    const ev = async (expr: string) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const t0 = Date.now();
    await send('Page.navigate', { url: `http://127.0.0.1:5173/?import=/examples/perf-slats-1.2.json${query}` });
    let st: Obj | undefined;
    for (let i = 0; i < 300; i++) { await new Promise((r) => setTimeout(r, 100)); st = await ev('(() => { const v = window.__maker?.view3d; return v && v.partStats().parts ? v.partStats() : undefined })()'); if (st) break; }
    const loadMs = Date.now() - t0;
    const fr = await ev(`new Promise((res) => { const v = window.__maker.view3d; const r = v.renderer; let n = 0, t0 = 0; const ts = []; const f = (t) => { if (!t0) t0 = t; ts.push(t); if (++n < 90) requestAnimationFrame(f); else { const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b); res({ calls: r.info.render.calls, triangles: r.info.render.triangles, textures: r.info.memory.textures, gpuGeometries: r.info.memory.geometries, medianFrameMs: d[d.length >> 1], p90FrameMs: d[Math.floor(d.length * 0.9)], lite: v.liteOn, toneMapping: r.toneMapping, env: !!v.scene.environment }); } }; requestAnimationFrame(f); })`);
    // selection: an instanced slat and a single post highlight; picking maps instanceId → part id
    const sel = await ev(`(() => { const v = window.__maker.view3d; const L = v.partsLast; v.setParts(L.parts, L.piece, ['slat-3', 'post-0--440']); const im = v.partMeshes.get('slat-3'); const hidden = im.instanceMatrix.array[v.partIndex.get('slat-3') * 16 + 15] === 0; const post = v.partMeshes.get('post-0--440'); const r = { overlays: v.selRoot.children.map((o) => o.userData.partId), slatHidden: hidden, postHighlighted: post.material !== post.userData.unselMat }; v.setParts(L.parts, L.piece, []); r.cleared = v.selRoot.children.length === 0 && im.instanceMatrix.array[v.partIndex.get('slat-3') * 16 + 15] !== 0; const items = v.renderItems().filter((x) => x.id.startsWith('part:')); r.renderItems = items.length; return r; })()`);
    ws.close();
    return { query: query || '(looks on)', loadMs, ...st, ...fr, sel };
  } finally { chrome.kill('SIGKILL'); }
}
let bad = 0;
for (const q of ['', '&looks=flat']) {
  const m = await measure(q); console.log(JSON.stringify(m));
  const okk = m.parts === parts.length && m.calls < 60 && m.sel?.slatHidden && m.sel.postHighlighted && m.sel.cleared && m.sel.overlays?.includes('slat-3') && m.sel.renderItems === parts.length && (q ? !m.lite : m.lite && m.env && m.toneMapping === 4);
  console.log(`${okk ? 'ok  ' : 'FAIL'} ${m.query}: ${m.parts} parts in ${m.meshes} meshes (${m.instanced} instanced), ${m.calls} draw calls, selection + picking map + photoreal items ${m.sel?.renderItems}`); if (!okk) bad++;
}
process.exit(bad ? 1 : 0);

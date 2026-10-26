/**
 * Gauge r18f: the depth rule and the scene checks on SwiftShader, the CPU rasteriser Chrome draws WebGL with when it has no
 * GPU (Gauge's headless runs). headless-gl's ANGLE on its Vulkan back end, with SwiftShader's library taken from an
 * installed Chrome / Chromium (scripts/lib/glBackend.ts; no browser process is run). Without one on the machine this
 * script says so and passes: the rule is then calibrated on ANGLE (scripts/test-gl-view.mts) plus Gauge's r18f
 * SwiftShader numbers.
 *
 * SwiftShader snaps vertices to 1/16 px, so a triangle's whole depth plane moves by up to slope × px / 16 between two
 * surfaces; resolvableSeparation's px · tan θ / 8 term covers it (src/clipPlanes.ts). Checked here:
 *  1 · the rule on Gauge's 17 depthstep configurations × 7 tilt bins to 85° (≤ 1.5 %), and that both weakened forms
 *      fail somewhere (no snap term: Gauge's r18f sofa h5 / graze floor / near 360 failures; no slope term);
 *  2 · the real scenes: Gauge's sofa h5 and front6 poses and the three key views against the exact slice reference;
 *  3 · inner parts (end blocks, caps): no pixel and no MSAA sample in Gauge's 33 rb1 inner views (r18f: 199 px before
 *      the buried faces were trimmed);
 *  4 · inlays: the biased pinstripe shows everywhere it would with its rail hidden, at 35° and 60° (r18f M43: inlay
 *      offset factor 0 lost 617 k stripe px here, while ANGLE showed none).
 */
import { readFileSync } from 'node:fs';
import { swiftShaderAvailable } from './lib/glBackend';

if (!swiftShaderAvailable()) {
  console.log('gl-swiftshader: no Chrome / Chromium with libvk_swiftshader.so on this machine (set SWIFTSHADER_DIR): skipped; the depth rule stands on ANGLE (test-gl-view) plus Gauge\'s r18f SwiftShader numbers');
  process.exit(0);
}
process.env.GL_BACKEND = 'swiftshader';
const { openView, pose, idPass, diff, markPass, coincidentPixels, shownVsAlone, GRID_ID } = await import('./lib/glView');
const { APP_PANE } = await import('./lib/appPane');
const V = await openView(APP_PANE);
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const { initCSGNode } = await import('../src/csgNode'); await initCSGNode();
const { readImport } = await import('../src/importFormat');
const { emptyDocument } = await import('../src/project');
const { SketchDoc } = await import('../src/sketchDoc');
const { DEPTH_RESOLVE_K, NEAR_HARD_MIN_MM, SNAP_PX } = await import('../src/clipPlanes');
const { DEPTH_BINS, DEPTH_CONFIGS, DEPTH_SEEDS, sweep, top } = await import('./lib/depthRule');
type Pose = { name: string; pos: number[]; target: number[]; fov: number };
const show = (f: string) => { const r = readImport(readFileSync(f, 'utf8'), { name: f }); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); V.v.setParts(sd.state.parts, sd.state.piece); };
// headless-gl reports only "ANGLE" (no WEBGL_debug_renderer_info); the back end is the cached copy with SwiftShader's ICD,
// and part 1 fingerprints it (without the snap term the rule fails here and holds on ANGLE's default back end)
const { backend } = await import('./lib/glBackend');
ok(backend() === 'swiftshader' && process.env.ANGLE_DEFAULT_PLATFORM === 'swiftshader', `ANGLE on SwiftShader (glBackend: ${backend()}, ANGLE_DEFAULT_PLATFORM=${process.env.ANGLE_DEFAULT_PLATFORM})`);

// 1 · the depth rule
{
  const rule = sweep(V, 'rule'), nosnap = sweep(V, 'nosnap'), flat = sweep(V, 'flat', DEPTH_BINS.filter((b) => b[0] >= 70));
  ok(rule.every((x) => x.w <= 0.015), `faces resolvableSeparation(z, near, θ, px) = ${DEPTH_RESOLVE_K} · z² / (near · 2^24) / √cos θ + px · tan θ / ${1 / SNAP_PX} apart resolve: ≤ 1.5 % of samples fight in all ${rule.length} configuration × tilt bins up to 85° (${DEPTH_CONFIGS.length} configurations, worst of ${DEPTH_SEEDS.length} seeds; worst: ${top(rule)})`);
  const ns = nosnap.filter((x) => x.w > 0.015);
  ok(ns.length > 0, `the snap term is needed here: without it ${ns.length} of ${nosnap.length} bins fight on > 1.5 % (worst: ${top(nosnap)}; Gauge r18f: sofa h5 8.4 / 13.4 %, graze floor 3.0 / 6.9 %, near 360 2.2 / 4.8 %)`);
  ok(flat.some((x) => x.w > 0.015), `the slope term is needed: without either term ${flat.filter((x) => x.w > 0.015).length} of the ${flat.length} bins at 70–85° fight on > 1.5 % (worst: ${top(flat)})`);
}

// 2 · the real scenes against the exact slice reference (ties < 0.01 mm, geometry within 1 mm of the eye at the 1 mm
// floor and grid lines (SwiftShader rasterises a slice-clipped line differently) left out; ≤ 32 px of noise per view)
const POSES = JSON.parse(readFileSync('scripts/fixtures/gl-view/r18d-poses.json', 'utf8'));
const KEY = POSES.key as Record<string, Pose>;
const scene = (label: string, list: Pose[], noise = 32) => {
  for (const P of list) {
    pose(V, P.pos, P.target, P.fov);
    // two references (slice ratio 8, Gauge's, and 7): a pixel is wrong only if it differs from both. r18g: on the rb1 key view the
    // ratio-8 / 4 / 16 references move 43 boundary pixels by one that ratios 5, 7, 9, 10, 11, 12 and 6 leave alone (the app
    // frame matches those exactly, the pinstripe included), so those 43 are the reference's own jitter, not the app's
    const p8 = idPass(V), p7 = idPass(V, 7), p = { ...p8, ref: p8.ref.map((r, i) => (p8.app[i] === p7.ref[i] ? p7.ref[i] : r)) as typeof p8.ref }, only8 = diff(p8).wrong, d = diff(p), atFloor = p.clip.near <= NEAR_HARD_MIN_MM + 1e-9, tie = d.wrong ? coincidentPixels(V, p) : 0;
    let grid = 0; for (let i = 0; i < p.app.length; i++) if (p.app[i] !== p.ref[i] && (p.app[i] === GRID_ID || p.ref[i] === GRID_ID)) grid++;
    const bad = d.wrong - tie - grid - (atFloor ? d.wrongNear : 0), name = (x: number) => (x === 0 ? 'background' : x === GRID_ID ? 'grid' : V.ids[x]);
    const pairs = new Map<string, number>(); for (let i = 0; i < p.app.length; i++) if (p.app[i] !== p.ref[i] && p.app[i] !== GRID_ID && p.ref[i] !== GRID_ID) { const k = `${name(p.app[i])} for ${name(p.ref[i])}`; pairs.set(k, (pairs.get(k) ?? 0) + 1); }
    const tp = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${n} ${k}`).join(', ');
    ok(d.refDrawn > 0 && bad <= noise, `${label} ${P.name}: wrong ${d.wrong} of ${d.refDrawn} px (${only8} against the ratio-8 reference alone; ${tie} ties, ${grid} grid line${atFloor ? `, ${d.wrongNear} within 1 mm at the floor` : ''}) → ${bad}${tp ? ` [${tp}]` : ''}`);
  }
};
show('scripts/fixtures/design-json/gauge-r18c/qa-sofa-r17.tcf.json');
scene('sofa', [...POSES.sofaH5, ...(POSES.sofaFront6 as Pose[]).filter((P) => !/ n\+/.test(P.name)), KEY.sofa]);
show('scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json');
scene('bed', [KEY.bed]);

// 3 · inner parts, 4 · inlays (the rb1)
show('scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json');
// the rb1 key view. r18g: Gauge's r18f allowance of 48 px (16 on the 3 mm front pinstripe, "SwiftShader's 1/16-px vertex snap
// takes coverage") hid 43 px that were all one-pixel boundary shifts against the ratio-8 reference alone (16 pinstripe / top
// rail, 9 background / top, 4 + 4 rail / top, 3 top / top stone, 7 on the leg faces) and that none of ratios 5-7 and 9-12 shows.
// So the allowance is 0 here, and the check is per part: every part draws the same number of px in the app frame as in the
// reference, and the pinstripe, the one part that was short, is checked by name.
scene('rb1', [KEY.rb1], 0);
{
  pose(V, KEY.rb1.pos, KEY.rb1.target, KEY.rb1.fov);
  const a = idPass(V), r7 = idPass(V, 7), count = (x: Uint32Array) => { const c = new Map<string, number>(); for (const id of x) if (id && id !== GRID_ID) c.set(V.ids[id], (c.get(V.ids[id]) ?? 0) + 1); return c; };
  const A = count(a.app), R = count(r7.ref), off = [...new Set([...A.keys(), ...R.keys()])].filter((k) => (A.get(k) ?? 0) !== (R.get(k) ?? 0)).map((k) => `${k} ${A.get(k) ?? 0} / ${R.get(k) ?? 0}`);
  const sp = 'apron-front-pinstripe';
  ok(off.length === 0 && (A.get(sp) ?? 0) > 300 && A.get(sp) === R.get(sp), `rb1 key view, per part: all ${A.size} parts draw as many px as the reference (${off.length} differ${off.length ? ': ' + off.join(', ') : ''}); the pinstripe ${A.get(sp)} / ${R.get(sp)} px`);
}
{
  const POSES_E = JSON.parse(readFileSync('scripts/fixtures/gl-view/r18e-poses.json', 'utf8'));
  const VIEWS: Pose[] = [KEY.rb1, ...POSES.rb1Sleeve, ...POSES_E.rb1Inner];
  let single = 0, msaa = 0; const hit: string[] = [];
  for (const P of VIEWS) {
    pose(V, P.pos, P.target, P.fov);
    const a = idPass(V); let n = 0; for (const x of a.app) if (V.v.innerIds.has(V.ids[x])) n++;
    const m = markPass(V, (id) => V.v.innerIds.has(id), 4);
    single += n; msaa += m.marked; if (n || m.marked) hit.push(`${P.name} ${n} / ${m.marked}`);
  }
  ok(single === 0 && msaa === 0, `rb1, ${VIEWS.length} of Gauge's inner views: inner parts win ${single} px single-sampled and ${msaa} MSAA ×4 samples (must be 0; 199 before r18f's face trim)${hit.length ? `: ${hit.join(', ')}` : ''}`);
  const c = [300, 931.5, 610], rows: string[] = []; let lost = 0, seen = 0;
  for (const [az, el, d] of [[35, 15, 700], [60, 10, 700], [82, 5, 700]]) {
    const A = (az * Math.PI) / 180, E = (el * Math.PI) / 180;
    pose(V, [c[0] + d * Math.cos(E) * Math.sin(A), c[1] + d * Math.sin(E), c[2] + d * Math.cos(E) * Math.cos(A)], c, 30);
    const s = shownVsAlone(V, ['apron-front-pinstripe'], ['apron-front-top-rail']); lost += s.alone - s.shown; seen += s.alone; rows.push(`${az}°: ${s.shown} / ${s.alone}`);
  }
  ok(seen > 10000 && lost === 0, `rb1 front pinstripe at 35° / 60° / 82° from facing, 700 mm: shown with its rail / with the rail hidden ${rows.join(', ')} px (must match; r18f M43, offset factor 0: 5520 / 7873 at 35°)`);
}
console.log(`\ngl-swiftshader: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

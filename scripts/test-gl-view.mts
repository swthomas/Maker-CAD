/**
 * The app's real 3D view in real WebGL2 (Gauge r18d / r18e): src/extrudeView.ts ExtrudeView in node with jsdom, its
 * canvas drawn by headless-gl (the `gl` package, ANGLE in-process; no browser), via scripts/lib/glView.ts. ExtrudeView's
 * own buildParts (materials, instancing, inlay / inner-part polygon offsets, edge lines, the grid) and
 * scene.onBeforeRender → syncClip run unchanged; the passes below only swap each material for a flat ID colour that
 * keeps its depth state (polygon offset, side, depth test / write), into a 24-bit depth target. r18e: at the app's own
 * size and pane, Gauge's 884 × 1152 canvas with the timeline strip, so the view's inset provider gives the camera the
 * app's 35.5 px view offset (scripts/lib/appPane.ts; r18d drew at half size with a centred frustum).
 *
 * A · clip planes: the view's own frame of each pose against a reference drawn without syncClip in depth slices
 *   (far/near 8 each, depth cleared between: no clip, no precision loss), the floor grid rasterised in both. Wrong pixels
 *   beyond GL_NOISE_PX (grid-line rasterisation where the near plane differs) fail, except geometry within 1 mm of the
 *   eye when the 1 mm floor applies. Gauge's eye-in-the-end-block poses S1 / S2 / S2b / S4, his front6 poses, the r18c
 *   sofa h5 poses, the key (fitted) views of the rb1, sofa and bed, and a low view over the grid; and S1 / S2 / front6
 *   again with the panels at their 60 % cap (the widest frustum). The near the view sets for S1 is the one the docs quote.
 * B · depth precision: the real step of this pipeline's 24-bit depth (Gauge's depthstep method, counting only the
 *   pixels the nearer face covers) on 11 configurations in 7 tilt bins up to 85°: src/clipPlanes.ts states the formula
 *   step is the typical step and that faces resolvableSeparation(z, near, θ) = 3 · z² / (near · 2^24) / √cos θ apart
 *   resolve: checked as stated, and that the slope term is needed.
 * C · polygon offsets, rendered: the inner parts' materials carry the stated offset; the depth state of the materials
 *   the view built (inner parts: the rb1 end blocks and caps; flush inlays: the pinstripes) on a face coplanar with its
 *   host's, both the same quad and a different, smaller one in the same plane (its own vertices, so its interpolated
 *   depth differs by rounding: what the slope-scaled offset factor is for), facing to 89°; and the inner parts' samples
 *   in Gauge's rb1 key, sleeve, ring and sleeve-corner views (single-sampled and MSAA ×4).
 * D · inlays: pocketHoldsInlay on the rb1 and on made-up pockets (the depth counts); the rb1 copper pinstripes keep
 *   their bias and hold still under 0.05 mm camera jitters in Gauge's apron-leg-joint views; and a biased stripe shows no
 *   pixel outside its own flush face (Gauge r18e: a ~2 px rim of its top face above it in close views).
 */
import { readFileSync } from 'node:fs';
import { openView, pose, idPass, diff, markPass, fartherWins, coincidentPixels, GRID_ID } from './lib/glView';
import { APP_PANE, PANES_CAP, paneCosEdge, paneInsets } from './lib/appPane';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const fmt = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toPrecision(2));
const GL_NOISE_PX = 32;
const V = await openView(APP_PANE), { W, H } = V;
const THREE = V.THREE;
const { initCSGNode } = await import('../src/csgNode'); await initCSGNode();
const { readImport } = await import('../src/importFormat');
const { emptyDocument } = await import('../src/project');
const { SketchDoc } = await import('../src/sketchDoc');
const { DEPTH_RESOLVE_K, NEAR_BACKOFF, NEAR_HARD_MIN_MM, SNAP_PX, resolvableSeparation } = await import('../src/clipPlanes');
const { DEPTH_CONFIGS, DEPTH_SEEDS, DEPTH_FOV, DEPTH_BINS, sweep, top } = await import('./lib/depthRule');
const { frustumCosEdge } = await import('../src/sceneClip');
const { pocketHoldsInlay } = await import('../src/parts3d');
const { INNER_OFFSET, INLAY_OFFSET } = await import('../src/innerParts');
const { prepareItem } = await import('../src/render/renderScene');
const { writeGLB, readGLB, accessorData } = await import('../src/render/gltf');
const { flushInlayNudge } = await import('../src/importFormat/shape');
type Pose = { name: string; pos: number[]; target: number[]; fov: number };
type PartDef = import('../src/importFormat/types').PartDef;
function load(f: string) {
  const r = readImport(readFileSync(f, 'utf8'), { name: f }); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  return { parts: sd.state.parts as PartDef[], piece: sd.state.piece };
}
function show(f: string) { const L = load(f); V.v.setParts(L.parts, L.piece); return L; }
const nameOf = (x: number) => (x === 0 ? 'background' : x === GRID_ID ? 'grid' : V.ids[x]);
const nearOf = new Map<string, number>();
function clipCheck(label: string, list: Pose[]) {
  for (const P of list) {
    pose(V, P.pos, P.target, P.fov);
    const p = idPass(V), d = diff(p), atFloor = p.clip.near <= NEAR_HARD_MIN_MM + 1e-9, tie = d.wrong ? coincidentPixels(V, p) : 0, bad = d.wrong - tie - (atFloor ? d.wrongNear : 0);
    nearOf.set(`${label} ${P.name}`, p.clip.near);
    const pairs = new Map<string, number>(); for (let i = 0; i < p.app.length; i++) if (p.app[i] !== p.ref[i]) { const k = `${nameOf(p.app[i])} for ${nameOf(p.ref[i])}`; pairs.set(k, (pairs.get(k) ?? 0) + 1); }
    const top = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, n]) => `${n} ${k}`).join(', ');
    ok(d.refDrawn > 0 && bad <= GL_NOISE_PX, `${label} ${P.name}: near ${fmt(p.clip.near)} · far ${fmt(p.clip.far)} · drawn ${d.drawn} / reference ${d.refDrawn} px (grid ${d.gridRef}) · wrong ${d.wrong}${d.wrongNear ? ` (${d.wrongNear} geometry within 1 mm of the eye${atFloor ? ', the 1 mm floor' : ''})` : ''}${tie ? ` (${tie} where two parts' faces coincide, < 0.01 mm apart: a depth tie)` : ''}${top ? ` [${top}]` : ''}`);
  }
}
const rb1File = 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json';
const sofaFile = 'scripts/fixtures/design-json/gauge-r18c/qa-sofa-r17.tcf.json';
const bedFile = 'scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json';
const POSES = JSON.parse(readFileSync('scripts/fixtures/gl-view/r18d-poses.json', 'utf8'));
const POSES_E = JSON.parse(readFileSync('scripts/fixtures/gl-view/r18e-poses.json', 'utf8'));
const KEY = POSES.key as Record<string, Pose>;
const special: Pose[] = POSES.rb1Special, front6: Pose[] = POSES.rb1Front6, JOINT: Pose[] = POSES.rb1Joint, SLEEVE: Pose[] = POSES.rb1Sleeve;
const gl = V.v.renderer.getContext() as WebGL2RenderingContext;
{
  const rt = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: true, stencilBuffer: false }); V.v.renderer.setRenderTarget(rt); V.v.renderer.clear();
  const bits = gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.FRAMEBUFFER_ATTACHMENT_DEPTH_SIZE); V.v.renderer.setRenderTarget(null); rt.dispose();
  ok(V.v.renderer.capabilities.isWebGL2 && bits === 24 && V.v.importLooks, `real WebGL2 (headless-gl ${gl.getParameter(gl.RENDERER)}), ExtrudeView with looks on, 24-bit depth target (${bits})`);
  pose(V, special[1].pos, special[1].target, 50);
  const view = V.v.camera.view, c = frustumCosEdge(V.v.camera), want = paneCosEdge(APP_PANE, 50);
  ok(W === 884 && H === 1152 && view?.enabled && view.offsetX === 0 && view.offsetY === 35.5 && Math.abs(c - want) < 1e-9, `the app's pane: ${W} × ${H}, insets ${JSON.stringify(paneInsets(APP_PANE))} → the view's own refreshInsets sets view offset (${view?.offsetX}, ${view?.offsetY}) px; at fov 50 cosE = ${c.toFixed(4)} (independently ${want.toFixed(4)}; a centred frustum: 0.8621)`);
}

// A · clip planes in the real view
const rb1 = show(rb1File);
clipCheck('rb1', [...special, ...front6, KEY.rb1, ...JOINT]);
{ // the numbers the docs quote, as the app sets them: S1 6.40 mm from the sleeve wall → near 0.9 · cosE · 6.40
  const cosE = paneCosEdge(APP_PANE, 50), s1 = nearOf.get(`rb1 ${special[1].name}`)!, f6 = front6.map((P) => nearOf.get(`rb1 ${P.name}`)!).filter((x) => x < 5);
  ok(Math.abs(s1 - 4.916) < 0.002 && Math.abs(s1 - NEAR_BACKOFF * cosE * 6.4) < 0.01 && Math.abs(5 / (NEAR_BACKOFF * cosE) - 6.51) < 0.005 && f6.length && Math.min(...f6) >= 4.6 && Math.max(...f6) <= 4.73,
    `the app's near, as src/clipPlanes.ts quotes it: S1 ${s1.toFixed(3)} (0.9 · ${cosE.toFixed(4)} · 6.40 = ${(NEAR_BACKOFF * cosE * 6.4).toFixed(3)}; Gauge r18e in the app: 4.916), near ≥ 5 from d = ${(5 / (NEAR_BACKOFF * cosE)).toFixed(2)} mm (stated 6.51), rb1 front6 under 5: ${f6.map((x) => x.toFixed(2)).join(' / ')} (stated 4.61–4.72)`);
}
{ // the widest frustum the app can have: the panels at their 60 % cap (view offset 265.2, 345.6 px)
  V.v.setInsetProvider(() => paneInsets(PANES_CAP));
  clipCheck('rb1 (panels at the cap)', [special[1], special[3], ...front6.slice(1, 4)]);
  const cosE = paneCosEdge(PANES_CAP, 50), s1 = nearOf.get(`rb1 (panels at the cap) ${special[1].name}`)!;
  ok(Math.abs(s1 - NEAR_BACKOFF * cosE * 6.4) < 0.01 && Math.abs(5 / (NEAR_BACKOFF * cosE) - 7.63) < 0.01, `panels at the cap: cosE ${cosE.toFixed(4)}, S1 near ${s1.toFixed(3)} (0.9 · cosE · 6.40 = ${(NEAR_BACKOFF * cosE * 6.4).toFixed(3)}), near ≥ 5 from d = ${(5 / (NEAR_BACKOFF * cosE)).toFixed(2)} mm (stated 7.63)`);
  V.v.setInsetProvider(() => paneInsets(APP_PANE));
}
show(sofaFile);
clipCheck('sofa', [...POSES.sofaH5, ...(POSES.sofaFront6 as Pose[]).filter((P) => !/ n\+/.test(P.name)), KEY.sofa, // (front6 n+ looks away from the panel at nothing)
  // low over the floor in front of the sofa: the grid is the nearest geometry (40 mm under the eye), so near must come
  // from it (Gauge r18d M7: the grid left out of the clip cuts the floor in front of the camera)
  { name: 'low over the grid, 40 mm above the floor', pos: [0, 40, 900], target: [0, 200, 0], fov: 50 }]);
show(bedFile);
clipCheck('bed', [KEY.bed, { name: 'h1-eye-in-backer-stone1mm~t3000 (the 1 mm floor)', pos: [0, 1100, -1269], target: [0, 1100, 1731], fov: 60 }]);

// B · the real depth step of this pipeline: Gauge's r18d–r18f depthstep configurations, 7 tilt bins up to 85°
{
  const typical: number[] = [];
  for (const [n, f, z] of DEPTH_CONFIGS.slice(0, 11)) typical.push(Math.max(...DEPTH_SEEDS.map((sd) => fartherWins(V, n, f, z, (z * z * (f - n)) / (f * n * 2 ** 24), DEPTH_FOV, [0, (26 * Math.PI) / 180], sd))));
  ok(typical.every((x) => x >= 0.1 && x <= 0.7), `the formula step is the typical step, not a bound: faces 1 formula step apart (0–26° tilt) fight on 10–70 % of samples in 11 configurations (${typical.map((x) => (100 * x).toFixed(0)).join(' / ')} %)`);
  const rule = sweep(V, 'rule'), flat = sweep(V, 'flat', DEPTH_BINS.filter((b) => b[0] >= 70));
  ok(rule.every((x) => x.w <= 0.015), `faces resolvableSeparation(z, near, θ, px) = ${DEPTH_RESOLVE_K} · z² / (near · 2^24) / √cos θ + px · tan θ / ${1 / SNAP_PX} apart resolve: ≤ 1.5 % of samples fight in all ${rule.length} configuration × tilt bins up to 85° (${DEPTH_CONFIGS.length} configurations, worst of ${DEPTH_SEEDS.length} seeds; worst: ${top(rule)}; SwiftShader: scripts/test-gl-swiftshader.mts)`);
  ok(flat.some((x) => x.w > 0.015), `the slope term is needed: without it (${DEPTH_RESOLVE_K} · z² / (near · 2^24) at every tilt) ${flat.filter((x) => x.w > 0.015).length} of the ${flat.length} bins at 70–85° fight on > 1.5 % (worst: ${top(flat)})`);
  // the consequences src/clipPlanes.ts states for the app's pane (fov 50, 1152 px, near 5): the farthest depth at which
  // 0.06 / 0.18 / 0.6 mm resolves, facing, at 45° and at 80° (the formula itself, so a changed term shows here too)
  const { pixelMm } = await import('../src/clipPlanes');
  const reach = (gap: number, deg: number) => { let lo = 1, hi = 20000; for (let k = 0; k < 60; k++) { const z = (lo + hi) / 2; if (resolvableSeparation(z, 5, (deg * Math.PI) / 180, pixelMm(z, 50, 1152)) <= gap) lo = z; else hi = z; } return lo; };
  const stated: [number, number, number][] = [[0.06, 0, 1295], [0.18, 0, 2243], [0.6, 0, 4096], [0.06, 45, 491], [0.18, 45, 1187], [0.6, 45, 2750], [0.06, 80, 103], [0.18, 80, 300], [0.6, 80, 919]];
  const got = stated.map(([g, d, want]) => ({ g, d, want, z: reach(g, d) }));
  ok(got.every((x) => Math.abs(x.z / x.want - 1) < 0.01), `the stated reach in the app's pane (near 5, fov 50): ${got.map((x) => `${x.g} mm at ${x.d}° → ${x.z.toFixed(0)} mm (stated ${x.want})`).join('; ')}`);
  // the stated consequence: near ≥ 5 mm resolves the rb1's 0.6 mm sleeve wall out to 4.1 m (facing)
  const w = Math.max(...DEPTH_SEEDS.map((sd) => fartherWins(V, 5, 4200, 4096, 0.6, DEPTH_FOV, [0, (26 * Math.PI) / 180], sd)));
  ok(Math.abs(resolvableSeparation(4096, 5) - 0.6) < 1e-3 && w <= 0.015, `near 5 mm, far 4200: the 0.6 mm sleeve wall at 4.1 m resolves (${(100 * w).toFixed(2)} % of samples fight)`);
}

// C · polygon offsets, rendered with the depth state of the materials the view built
show(rb1File);
{
  const matOf = (id: string): any => { let m: any = null; V.v.partsRoot.traverse((o: any) => { if (!m && o.isMesh && (o.userData.partId === id || o.userData.partIds?.includes(id))) m = o.material; }); return m; };
  const inner = matOf('leg-front-l-end'), sleeve = matOf('leg-front-sleeve-l'), stripe = matOf('apron-front-pinstripe'), rail = matOf('apron-front-top-rail');
  ok(V.v.innerIds.has('leg-front-l-end') && inner?.polygonOffset && sleeve && !sleeve.polygonOffset, `rb1: the end block is an inner part (offset ${inner?.polygonOffsetFactor} / ${inner?.polygonOffsetUnits}); the sleeve has none`);
  // the stated offset on every inner part (Gauge r18e M23: factor 0 / units 1 brought the sleeve-corner dots back on
  // SwiftShader, 94–96 px, while ANGLE showed none in the scene): factor and units both ≥ 1, as innerParts.ts states
  const innerMats = [...V.v.innerIds].map((id: string) => ({ id, m: matOf(id) }));
  ok(innerMats.length >= 20 && INNER_OFFSET.factor >= 1 && INNER_OFFSET.units >= 1 && innerMats.every((x) => x.m?.polygonOffset && x.m.polygonOffsetFactor === INNER_OFFSET.factor && x.m.polygonOffsetUnits === INNER_OFFSET.units),
    `the ${innerMats.length} inner parts (end blocks, caps) are drawn with polygon offset factor ${INNER_OFFSET.factor} / units ${INNER_OFFSET.units} (both must be ≥ 1: the slope-scaled factor is what keeps a buried face behind a steep one)`);
  /** fraction of the second face's pixels that win over the first, both drawn with these materials' depth state in one
   * plane tilted `tiltDeg` from facing: `same` = the same quad (identical vertices: identical depths), else the second is
   * a smaller quad of its own vertices (rotated, offset, 3 × 3 segments) so its interpolated depth differs by rounding */
  const coplanar = (first: any, second: any, tiltDeg: number, same: boolean, z = 1500, near = 100, far = 4000): number => {
    const r = V.v.renderer, cam = new THREE.PerspectiveCamera(30, W / H, near, far); cam.lookAt(0, 0, -1); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const sc = new THREE.Scene(), grp = new THREE.Group(); grp.position.set(0, 0, -z); grp.rotation.x = -(tiltDeg * Math.PI) / 180; sc.add(grp);
    const ga = new THREE.PlaneGeometry(z * 0.4, z * 0.4), gb = same ? ga : new THREE.PlaneGeometry(z * 0.2, z * 0.2, 3, 3);
    if (!same) { gb.rotateZ(0.3); gb.translate(z * 0.016, -z * 0.0075, 0); }
    const flat = (g: any, m: any, c: number, order: number) => { const x = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, toneMapped: false, side: THREE.DoubleSide, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits })); x.renderOrder = order; grp.add(x); };
    flat(ga, first, 0xff0000, 0); flat(gb, second, 0x00ff00, 1);
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false }); r.setRenderTarget(rt); r.setClearColor(0, 1); r.clear(); r.render(sc, cam);
    const px = new Uint8Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, px); r.setRenderTarget(null); rt.dispose(); ga.dispose(); if (gb !== ga) gb.dispose();
    // second's own pixels: render it alone
    let green = 0; for (let i = 0; i < W * H; i++) if (px[4 * i + 1] > 200 && px[4 * i] < 50) green++;
    sc.traverse((o: any) => { if (o.isMesh && o.renderOrder === 0) o.visible = false; });
    const rt2 = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, stencilBuffer: false }); r.setRenderTarget(rt2); r.clear(); r.render(sc, cam); r.readRenderTargetPixels(rt2, 0, 0, W, H, px); r.setRenderTarget(null); rt2.dispose();
    let own = 0; for (let i = 0; i < W * H; i++) if (px[4 * i + 1] > 200) own++;
    sc.traverse((o: any) => o.material?.dispose?.());
    return green / Math.max(1, own);
  };
  for (const tilt of [0, 69]) {
    const a = coplanar(sleeve, inner, tilt, true), b = coplanar(rail, stripe, tilt, true), c = coplanar(stripe, rail, tilt, true);
    ok(a === 0, `inner offset, same quad, ${tilt ? `${tilt}° tilt` : 'facing'}: the end block's material drawn after the sleeve's on the same face wins ${(100 * a).toFixed(1)} % of its pixels (must be 0: it is pushed back)`);
    ok(b === 1 && c === 0, `inlay bias, same quad, ${tilt ? `${tilt}° tilt` : 'facing'}: the pinstripe's material on the rail's face wins ${(100 * b).toFixed(1)} % drawn after the rail and the rail wins ${(100 * c).toFixed(1)} % drawn after the stripe (must be 100 / 0: pulled forward)`);
  }
  // near-coplanar: the inner face is a different, smaller quad in the sleeve's plane, out to 89° (grazing), at a far
  // view (z 1.5 m, near 100) and a close one (z 300, near 5: Gauge's close sleeve views)
  const TILTS = [0, 45, 70, 80, 85, 88, 89];
  for (const [z, n, f] of [[1500, 100, 4000], [300, 5, 2400]]) {
    const wins = TILTS.map((t) => coplanar(sleeve, inner, t, false, z, n, f)), lose = TILTS.map((t) => coplanar(rail, stripe, t, false, z, n, f)), lose2 = TILTS.map((t) => coplanar(stripe, rail, t, false, z, n, f));
    ok(wins.every((x) => x === 0), `inner offset, own vertices in the same plane, z ${z} near ${n}, tilts ${TILTS.join(' / ')}°: the end block's material wins ${wins.map((x) => (100 * x).toFixed(2)).join(' / ')} % of its pixels (must be 0 at every tilt; Gauge r18e M23, factor 0 / units 1, wins here from 45°)`);
    ok(lose.every((x) => x === 1) && lose2.every((x) => x === 0), `inlay bias, own vertices in the same plane, z ${z} near ${n}, tilts ${TILTS.join(' / ')}°: the stripe wins ${lose.map((x) => (100 * x).toFixed(1)).join(' / ')} % of its pixels drawn after the rail, the rail ${lose2.map((x) => (100 * x).toFixed(1)).join(' / ')} % drawn after the stripe`);
  }
  // in the scene: Gauge's rb1 key, sleeve, ring and sleeve-corner views, single-sampled and MSAA ×4 (on this ANGLE the
  // dots of a weakened offset do not show in these views (r18d M9, r18e M23); the checks above catch those)
  let single = 0, msaa = 0; const hit: string[] = [];
  const VIEWS: Pose[] = [KEY.rb1, ...SLEEVE, ...POSES_E.rb1Inner];
  for (const P of VIEWS) {
    pose(V, P.pos, P.target, P.fov);
    const a = idPass(V); let n = 0; for (const x of a.app) if (V.v.innerIds.has(V.ids[x])) n++;
    const m = markPass(V, (id) => V.v.innerIds.has(id), 4);
    single += n; msaa += m.marked; if (n || m.marked) hit.push(`${P.name} ${n} / ${m.marked}`);
  }
  ok(single === 0 && msaa === 0, `rb1, ${VIEWS.length} of Gauge's views (key, close sleeve, ring ×16, sleeve-corner ×8, sleeve-top ×4): inner parts (end blocks, caps) win ${single} px single-sampled and ${msaa} px of MSAA ×4 samples (must be 0)${hit.length ? `: ${hit.join(', ')}` : ''}`);
}

// D · inlays
{
  const by = new Map(rb1.parts.map((p) => [p.id, p]));
  const holds = rb1.parts.flatMap((p) => (p.ext?.recess ?? []).map((r) => ({ host: p.id, inlay: r.inlay, holds: pocketHoldsInlay(p, by.get(r.inlay)!, r) })));
  const stripes = holds.filter((h) => /pinstripe/.test(h.inlay));
  ok(stripes.length === 4 && stripes.every((h) => !h.holds) && holds.find((h) => h.inlay === 'top-stone')?.holds === true, `rb1 pockets: the 4 pinstripe pockets miss their stripes (front rail pocket centred at y ≈ 923.5, stripe at 930–933; end rails' 3 × 920 outline across the rail); the top's stone pocket holds the stone`);
  // made-up pockets: a 100 × 50 × 20 host with a 60 × 20 pocket 4 mm deep in its +z face; the inlay must fit all three ways
  const host: PartDef = { id: 'h', kind: 'box', dimensions: { width: 100, height: 50, depth: 20 }, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } } as PartDef;
  const inl = (w: number, h: number, d: number, z: number): PartDef => ({ id: 'i', kind: 'box', dimensions: { width: w, height: h, depth: d }, transform: { position: { x: 0, y: 0, z }, rotation: { x: 0, y: 0, z: 0 } } } as PartDef);
  const R = { face: '+z', depth: 4, outline: { width: 60, height: 20, cx: 0, cy: 0 } };
  const cases = { fits: pocketHoldsInlay(host, inl(60, 20, 4, 8), R), deeper: pocketHoldsInlay(host, inl(60, 20, 6, 7), R), proud: pocketHoldsInlay(host, inl(60, 20, 4, 9), R), wider: pocketHoldsInlay(host, inl(64, 20, 4, 8), R), shallower: pocketHoldsInlay(host, inl(60, 20, 2, 9), R) };
  ok(cases.fits && !cases.deeper && !cases.proud && !cases.wider && cases.shallower, `pocketHoldsInlay on made-up pockets: a 60 × 20 × 4 inlay in a 60 × 20 × 4 pocket holds (${cases.fits}); 6 mm deep, sunk past the pocket's floor: no (${cases.deeper}); 1 mm proud: no (${cases.proud}); 64 wide: no (${cases.wider}); a 2 mm one flush at the face: yes (${cases.shallower})`);
  ok(stripes.every((h) => V.v.inlayIds.get(h.inlay) === h.host), `the view keeps the inlay bias on all 4 stripes (inlays: ${[...V.v.inlayIds.keys()].join(', ')})`);
  const J = [[0, 0, 0], [0.05, 0.02, 0], [-0.03, 0, 0.05], [0, 0.05, -0.02], [0.02, -0.04, 0.03], [-0.05, 0.01, -0.01], [0.01, 0.03, 0.04]];
  for (const P of JOINT) {
    const frames = J.map((j) => { pose(V, P.pos.map((x, i) => x + j[i]), P.target.map((x, i) => x + j[i]), P.fov); return idPass(V).app; });
    const isStripe = (x: number) => /pinstripe|top-rail/.test(nameOf(x));
    let flips = 0, stripe = 0; const f0 = frames[0];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, c = f0[i];
      if (!isStripe(c)) continue;
      if (/pinstripe/.test(nameOf(c))) stripe++;
      // interior pixels only (a 0.05 mm move shifts silhouettes by a fraction of a pixel)
      if (f0[i - 1] !== c || f0[i + 1] !== c || f0[i - W] !== c || f0[i + W] !== c) continue;
      if (frames.some((f) => f[i] !== c)) flips++;
    }
    ok(stripe > 0 && flips === 0, `rb1 ${P.name}, 7 camera jitters ≤ 0.05 mm: ${stripe} pinstripe px, ${flips} interior stripe / rail px flip (Gauge r18d before: 2.5–5.2 k)`);
  }
  // the stripe's rim (Gauge r18e): in his close views of the front stripe, every pixel the view labels as the stripe
  // must be on its flush face, the rail's front plane z = 610 within y 930–933 (± 1.5 px of footprint); before r18e its
  // top face, buried in the rail, was pulled past the rail's face by the slope-scaled bias: a bright row above it
  const sp = by.get('apron-front-pinstripe')!, sd = sp.dimensions as { height: number; depth: number }, zf = sp.transform.position.z + sd.depth / 2, y0 = sp.transform.position.y - sd.height / 2, y1 = y0 + sd.height;
  const faces = V.v.inlayFaces.get('apron-front-pinstripe');
  const rows: string[] = []; let rim = 0;
  const rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
  for (const P of (POSES_E.rb1Stripe as Pose[]).filter((x) => x.name.startsWith('apron-front-pinstripe'))) {
    pose(V, P.pos, P.target, P.fov);
    const a = idPass(V); let n = 0, out = 0;
    for (let i = 0; i < a.app.length; i++) {
      if (V.ids[a.app[i]] !== 'apron-front-pinstripe') continue; n++;
      const x = i % W, y = Math.floor(i / W); ndc.set(((x + 0.5) / W) * 2 - 1, ((y + 0.5) / H) * 2 - 1); rc.setFromCamera(ndc, V.v.camera);
      const t = (zf - rc.ray.origin.z) / rc.ray.direction.z, yy = rc.ray.origin.y + t * rc.ray.direction.y, px = (2 * Math.tan((P.fov * Math.PI) / 360) * t) / H;
      if (yy > y1 + 1.5 * px || yy < y0 - 1.5 * px) out++;
    }
    rim += out; rows.push(`${P.name}: ${n} stripe px, ${out} off its face`);
  }
  const ends = ['apron-end-pinstripe-l', 'apron-end-pinstripe-r'].map((id) => V.v.inlayFaces.get(id) ?? 'all');
  ok(faces === '110010' && rim === 0 && ends.every((x) => x === 'all'), `rb1 front pinstripe (biased, no real pocket): the view draws its flush face and its ends only (faces +x −x +y −y +z −z: ${faces}); in Gauge's close views no stripe pixel lies off its flush face (${rows.join('; ')}); the end stripes, which the end rails' misplaced pockets cut into, draw every face (${ends.join(', ')})`);
}

// E · Gauge r18f: the inlay offset stated, the photoreal export of trimmed parts, the trims with the eye inside a host
{
  const by = new Map(rb1.parts.map((p) => [p.id, p]));
  const meshOf = (id: string): any => V.v.partMeshes.get(id);
  // M43 (inlay polygonOffsetFactor 0) lost 617 k stripe px across 161 of Gauge's 235 rb1 poses on SwiftShader and none
  // on this ANGLE; the stated offset, both terms ≤ −1, on every inlay (rendered at a tilt: test-gl-swiftshader part 4)
  const inl = [...V.v.inlayIds.keys()].map((id: string) => ({ id, m: meshOf(id)?.material }));
  ok(INLAY_OFFSET.factor <= -1 && INLAY_OFFSET.units <= -1 && inl.length >= 4 && inl.every((x) => x.m?.polygonOffset && x.m.polygonOffsetFactor === INLAY_OFFSET.factor && x.m.polygonOffsetUnits === INLAY_OFFSET.units),
    `the ${inl.length} inlays are drawn with polygon offset factor ${INLAY_OFFSET.factor} / units ${INLAY_OFFSET.units} (innerParts.INLAY_OFFSET; both must be ≤ −1: the slope-scaled factor is what pulls a tilted stripe past its host on SwiftShader)`);
  // which faces each trimmed part draws (+x −x +y −y +z −z)
  const masks = { 'apron-front-pinstripe': V.v.inlayFaces.get('apron-front-pinstripe'), 'leg-front-l-end': V.v.innerFaces.get('leg-front-l-end'), 'leg-front-l-top-cap-1': V.v.innerFaces.get('leg-front-l-top-cap-1'), 'leg-front-l-top-cap-2': V.v.innerFaces.get('leg-front-l-top-cap-2'), 'leg-front-l-foot-cap-2': V.v.innerFaces.get('leg-front-l-foot-cap-2') };
  ok(JSON.stringify(Object.values(masks)) === JSON.stringify(['110010', '000100', '000000', '000111', '000011']), `trimmed faces (+x −x +y −y +z −z): ${Object.entries(masks).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  // M37 (export from the trimmed geometry: the stripe exported 6 triangles, not 12) and M44 (export without its +0.3 mm
  // nudge): renderItems → prepareItem → writeGLB → readGLB, the photoreal (Blender) path. The STEP export writes the parts'
  // true solids (src/step.ts), with no nudge by design: the nudge is for Cycles, which has no depth bias
  pose(V, KEY.rb1.pos, KEY.rb1.target, KEY.rb1.fov);
  const items = V.v.renderItems(), want = ['apron-front-pinstripe', 'leg-front-l-end', 'leg-front-l-top-cap-1', 'leg-front-l-top-cap-2'];
  const prepared = items.filter((it: any) => want.some((w) => it.id === `part:${w}`)).map(prepareItem), glb = readGLB(writeGLB(prepared));
  const nudge = flushInlayNudge(rb1.parts, V.v.inlayIds), rows: string[] = []; let good = 0;
  for (const id of want) {
    const ni = glb.json.nodes.findIndex((n: any) => n.name === `part:${id}`), node = glb.json.nodes[ni];
    if (ni < 0) { rows.push(`${id} missing`); continue; }
    const P = accessorData(glb, glb.json.meshes[node.mesh].primitives[0].attributes.POSITION), tris = P.length / 9;
    const M = new THREE.Matrix4().compose(new THREE.Vector3(...node.translation), new THREE.Quaternion(...node.rotation), new THREE.Vector3(...(node.scale ?? [1, 1, 1])));
    const b = new THREE.Box3(), v = new THREE.Vector3(); for (let i = 0; i < P.length; i += 3) b.expandByPoint(v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(M).multiplyScalar(1000));
    const p = by.get(id)!, d = p.dimensions as { width: number; height: number; depth: number }, c = p.transform.position, n = nudge.get(id) ?? [0, 0, 0];
    const size = b.getSize(new THREE.Vector3()), ctr = b.getCenter(new THREE.Vector3());
    const full = Math.abs(size.x - d.width) < 0.01 && Math.abs(size.y - d.height) < 0.01 && Math.abs(size.z - d.depth) < 0.01;
    const at = Math.abs(ctr.x - c.x - n[0]) < 0.01 && Math.abs(ctr.y - c.y - n[1]) < 0.01 && Math.abs(ctr.z - c.z - n[2]) < 0.01;
    if (tris === 12 && full && at) good++;
    rows.push(`${id} ${tris} triangles, ${size.toArray().map((x) => +x.toFixed(2)).join(' × ')}, centre z ${ctr.z.toFixed(2)}`);
  }
  const sn = nudge.get('apron-front-pinstripe');
  ok(good === want.length && sn && sn[2] === 0.3 && sn[0] === 0 && sn[1] === 0, `photoreal export (GLB) of the trimmed stripe and inner parts: their whole boxes, 12 triangles each, the stripe 0.3 mm proud of the rail (608.5 → 608.8): ${rows.join('; ')}`);
  // the trims with the eye inside a host's box (Gauge r18f: holes in trimmed faces seen from inside, the dining-chair
  // graze, the lounge at d 120): syncTrims swaps such a part to its whole box; a frame from inside the front top rail
  // then matches the frame with every trim off
  const inside = { name: 'inside the front top rail, over the stripe', pos: [300, 934.5, 590], target: [340, 931.5, 608.5], fov: 50 };
  const outside = KEY.rb1, frame = (P: Pose) => { pose(V, P.pos, P.target, P.fov); return idPass(V).app; };
  const aIn = frame(inside), eyeIn = V.v.trimEye; frame(outside); const eyeOut = V.v.trimEye;
  const trims = (V.v as any).trims as { mesh: any; full: any; trim: any }[], sync = (V.v as any).syncTrims;
  (V.v as any).syncTrims = function () { for (const t of trims) t.mesh.geometry = t.full; };
  const fIn = frame(inside);
  (V.v as any).syncTrims = function () { for (const t of trims) t.mesh.geometry = t.trim; };
  const tIn = frame(inside); (V.v as any).syncTrims = sync;
  let differ = 0, holes = 0; for (let i = 0; i < aIn.length; i++) { if (aIn[i] !== fIn[i]) differ++; if (tIn[i] !== fIn[i]) holes++; }
  ok(/1/.test(eyeIn) && !/1/.test(eyeOut) && differ === 0 && holes > 0, `eye inside the front top rail, looking down at the stripe's buried top face: ${[...eyeIn].filter((x) => x === '1').length} of ${trims.length} trimmed parts drawn whole (the key view: ${[...eyeOut].filter((x) => x === '1').length}); its frame differs from the all-whole frame on ${differ} px (with the trims kept: ${holes} px of holes)`);
}
console.log(`\ngl-view: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

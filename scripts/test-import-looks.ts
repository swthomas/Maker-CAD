/**
 * Slot → look mapping for imported pieces (src/render/importLooks.ts): every material Bench sells maps to a realistic
 * appearance by catalog id / name / keyword, with a sensible fallback per kind; metals are true metals, marbles have
 * veins, woods have grain, leathers have a grain bump. Also the texture content (veins are visible, not a flat strip).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readImport } from '../src/importFormat';
import type { MaterialDef } from '../src/importFormat/types';
import type { MaterialExt } from '../src/importFormat/model';
import { appearanceForImport, fallbackLook, pickImportLook } from '../src/render/importLooks';
import { APPEARANCES, appearanceById, lookMeanLinear, srgbToLinear } from '../src/render/materials';
import { textureSet, veinStrength } from '../src/render/threeMaterials';
import { veinFields } from '../src/render/texGen';
import { metalEnvBoost } from '../src/render/liteLights';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const mat = (kind: MaterialDef['kind'], name: string, catalogId?: string, more: Partial<MaterialDef> = {}, x: Partial<MaterialExt> = {}): [MaterialDef, MaterialExt] => [{ id: 'slot', kind, name, ...more }, { catalogId, ...x }];

// the looks Seth listed, from Bench's catalog ids and names
const cases: [string, [MaterialDef, MaterialExt], string][] = [
  ['saddle tan leather', mat('upholstery', 'Saddle tan leather', 'leather:saddle-tan.full-grain-semi', { color: '#a0683c' }, { subkind: 'leather' }), 'leather-saddle-tan'],
  ['cognac leather', mat('upholstery', 'Cognac leather', 'leather:cognac.full-grain-semi', { color: '#9a4f24' }, { subkind: 'leather' }), 'leather-cognac'],
  ['black leather', mat('upholstery', 'Black full-grain leather', 'leather:black-full-grain'), 'leather-black'],
  ['cherry', mat('wood', 'Cherry (plain-sawn)', 'wood:cherry.flat', { species: 'Prunus serotina' }), 'cherry'],
  ['quartersawn oak', mat('wood', 'Quartersawn white oak', 'wood:qs-white-oak', { species: 'Quercus alba' }), 'white-oak-qs'],
  ['plain-sawn oak', mat('wood', 'White oak (plain-sawn)', 'wood:white-oak.flat', { species: 'Quercus alba' }), 'white-oak-flat'],
  ['walnut', mat('wood', 'Black walnut (plain-sawn)', 'wood:walnut.flat', { species: 'Juglans nigra' }), 'walnut'],
  ['maple', mat('wood', 'Hard maple', 'wood:hard-maple.flat-select'), 'maple'],
  ['hickory', mat('wood', 'Hickory (rift-sawn)', 'wood:hickory.rift', { species: 'Carya spp.' }), 'white-oak-flat'],
  ['plywood substrate', mat('wood', 'Baltic birch plywood 2 × 15 mm', 'wood:baltic-birch-15'), 'plywood'],
  ['Calacatta', mat('stone', 'ThinSlabz Calacatta Gold 8 mm', 'stone:thinslabz.stone-calacatta-gold', { color: '#f3ebdd' }, { vendor: { id: 'thinslabz', productId: 'stone-calacatta-gold' } }), 'marble-calacatta'],
  ['Carrara', mat('stone', 'Carrara Marble', 'stone:thinslabz.stone-carrara'), 'marble-carrara'],
  ['Nero Marquina', mat('stone', 'Nero Marquina marble (ThinSlabz 8 mm)', 'stone:thinslabz.stone-nero'), 'marble-nero'],
  ['slate', mat('stone', 'Honed slate', 'stone:slate.honed'), 'slate'],
  ['dark quartzite', mat('stone', 'Dark quartzite (ThinSlabz 8 mm)', 'stone:thinslabz.stone-quartzite-dark'), 'slate'],
  ['light quartzite (Gauge r36 #13: was Carrara)', mat('stone', 'Light quartzite (ThinSlabz 8 mm)', 'stone:thinslabz.stone-quartzite-light', { color: '#cacbc6' }), 'quartzite-light'],
  ['quartzite_light slot id', mat('stone', 'Stone', 'stone:quartzite_light'), 'quartzite-light'],
  ['quartzite_dark slot id', mat('stone', 'Stone', 'stone:quartzite_dark', { color: '#3b3c3f' }), 'slate'],
  ['copper (Vivid Copper)', mat('metal', 'Copper sheet', 'metal:vivid-copper.cu-raw.copper-bright', {}, { vendor: { id: 'vivid-copper', productId: 'cu-raw' } }), 'copper'],
  ['copper bar', mat('metal', 'Copper, bright (solid)', 'metal:shop.copper-bar.copper-bright'), 'copper'],
  ['verdigris', mat('metal', 'Verdigris / aged copper', 'metal:vivid-copper.cu-verde'), 'copper-verdigris'],
  ['aged copper', mat('metal', 'Aged copper', 'metal:vivid-copper.cu-antique'), 'copper-aged'],
  ['brass', mat('metal', 'Brass, hand-rubbed', 'metal:hardware-vendor.brass.hand-rubbed'), 'brass'],
  ['bronze', mat('metal', 'Silicon bronze', 'metal:hardware-vendor.silicon-bronze.hand-rubbed'), 'bronze'],
  ['stainless', mat('metal', 'PVD stainless', 'metal:panel.ss_pvd'), 'steel-brushed'],
  ['blackened steel', mat('metal', 'Blackened steel', undefined, { finish: 'Black oxide', color: '#2b2d30' }), 'steel-blackened'],
  ['blackened steel on a copper catalog bar (Gauge r9: dumped as copper~tint)', mat('metal', 'Blackened steel', 'metal:shop.copper-bar.copper-brown', { finish: 'Black oxide', color: '#2b2d30' }), 'steel-blackened'],
  ['brown-patina copper bar', mat('metal', 'Copper, brown patina (solid)', 'metal:shop.copper-bar.copper-brown', { finish: 'copper_brown', color: '#7d4a2a' }), 'copper-aged'],
  ['linen', mat('upholstery', 'Linen, sand (performance)', 'fabric:linen-sand.performance'), 'fabric-linen'],
  ['boucle', mat('upholstery', 'Wool bouclé, cream', 'fabric:wool-boucle-cream.performance'), 'fabric-linen'],
];
for (const [what, [m, x], want] of cases) { const p = pickImportLook(m, x); ok(p.id === want, `${what} → ${p.id} (${p.why})${p.id === want ? '' : ` — wanted ${want}`}`); }

// fallbacks per kind (no keyword): by colour lightness
ok(fallbackLook('wood', '#3a2416') === 'walnut' && fallbackLook('wood', '#e0c8a0') === 'maple' && fallbackLook('wood', '#b08d5e') === 'white-oak-flat', 'wood fallback: dark → walnut, light → maple, mid → oak');
ok(fallbackLook('stone', '#202020') === 'slate' && fallbackLook('stone', '#f0eee8') === 'marble-carrara' && fallbackLook('stone', '#bfb39a') === 'stone-limestone', 'stone fallback: dark → slate, white → marble, else limestone');
ok(fallbackLook('metal', '#c0c0c0') === 'steel-brushed' && fallbackLook('metal', '#1a1a1a') === 'steel-blackened', 'metal fallback: brushed steel (a true metal), dark → blackened');
ok(appearanceForImport({ id: 'x', kind: 'other', name: 'Mystery' }) === 'clay' && appearanceForImport(undefined) === 'clay', 'unknown kind / no material → clay');
ok(appearanceForImport({ id: 'x', kind: 'other', name: 'Brass escutcheon' }) === 'brass', 'kind “other” still matched by name (brass)');
ok(appearanceForImport(...mat('stone', 'Calacatta', undefined, {}, { appearance: 'slate' })) === 'slate', 'the source’s own appearance hint wins');

// what the looks are
const metals = ['copper', 'brass', 'bronze', 'steel-brushed', 'copper-aged'];
ok(metals.every((id) => appearanceById(id).metallic === 1 && appearanceById(id).roughness <= 0.45), `copper / brass / bronze / steel are true metals (metallic 1, roughness ≤ 0.45): ${metals.map((id) => `${id} ${appearanceById(id).roughness}`).join(', ')}`);
ok(['marble-calacatta', 'marble-carrara', 'marble-nero'].every((id) => !!appearanceById(id).vein), 'marbles carry veining');
ok(['walnut', 'cherry', 'maple', 'white-oak-qs', 'white-oak-flat'].every((id) => !!appearanceById(id).wood), 'woods carry grain');
ok(['leather-saddle-tan', 'leather-cognac', 'leather-black'].every((id) => (appearanceById(id).bump ?? 0) > 0.2), 'leathers carry a grain bump');
const cal = appearanceById('marble-calacatta');
let veined = 0; for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) if (veinStrength(cal.vein!, i / 128, j / 128, cal.tileM!) > 0.35) veined++;
ok(veined / 128 / 128 > 0.015 && veined / 128 / 128 < 0.25, `Calacatta: a few bold veins cover ${(veined / 1.28 / 128).toFixed(1)} % of the tile (not a flat strip, not a mess)`);
// light quartzite: soft linear clouds — most of the tile lightly clouded, nothing as dark as a Carrara vein core, and
// the cloud lines straight (their direction varies little across the tile)
{
  const q = appearanceById('quartzite-light'), N = 256, fl = veinFields();
  const V = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) V[j * N + i] = veinStrength(q.vein!, i / N, j / N, q.tileM!, fl);
  const soft = V.filter((v) => v > 0.1).length / N / N, hard = V.filter((v) => v > 0.6).length / N / N;
  // coherence of the whole tile's structure tensor: 1 = every cloud runs one way, a wavy (Carrara) figure much lower
  let xx = 0, yy = 0, xy = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const gx = V[j * N + ((i + 1) % N)] - V[j * N + ((i + N - 1) % N)], gy = V[((j + 1) % N) * N + i] - V[((j + N - 1) % N) * N + i];
    xx += gx * gx; yy += gy * gy; xy += gx * gy;
  }
  const coh = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy) / (xx + yy);
  const car = appearanceById('marble-carrara'); let cx = 0, cy = 0, cxy = 0; const W = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) W[j * N + i] = veinStrength(car.vein!, i / N, j / N, car.tileM!, fl);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const gx = W[j * N + ((i + 1) % N)] - W[j * N + ((i + N - 1) % N)], gy = W[((j + 1) % N) * N + i] - W[((j + N - 1) % N) * N + i]; cx += gx * gx; cy += gy * gy; cxy += gx * gy; }
  const cohC = Math.sqrt((cx - cy) ** 2 + 4 * cxy * cxy) / (cx + cy);
  ok(soft > 0.12 && hard < 0.02 && coh > 0.8 && coh > cohC + 0.1, `light quartzite: soft clouds over ${(100 * soft).toFixed(0)} % of the tile, hard vein cores ${(100 * hard).toFixed(1)} %, linear (coherence ${coh.toFixed(2)} vs Carrara ${cohC.toFixed(2)})`);
}
const tx = textureSet(cal, 128, 128); let lo = 255, hi = 0; for (let k = 0; k < tx.color.length; k += 4) { const l = (tx.color[k] + tx.color[k + 1] + tx.color[k + 2]) / 3; lo = Math.min(lo, l); hi = Math.max(hi, l); }
ok(hi - lo > 80, `Calacatta texture contrast ${Math.round(hi - lo)} (white field, darker veins)`);
// Nero Marquina: sparse thin fracture veins — little coverage, and locally straight (structure-tensor coherence of the
// vein field in 16 × 16 px blocks: a straight crack ≈ 1, a squiggly noise loop much lower)
{
  // 512 px over the 1.6 m tile (3 mm/px): coarser grids alias the 1.4 mm veins into dots
  const nero = appearanceById('marble-nero'), N = 512, V = new Float32Array(N * N), fl = veinFields();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) V[j * N + i] = veinStrength(nero.vein!, i / N, j / N, nero.tileM!, fl);
  const cover = V.filter((v) => v > 0.35).length / (N * N);
  let cs = 0, cn = 0;
  for (let by = 0; by < N; by += 16) for (let bx = 0; bx < N; bx += 16) {
    let xx = 0, yy = 0, xy = 0, mass = 0;
    for (let j = by; j < by + 16; j++) for (let i = bx; i < bx + 16; i++) {
      const gx = V[j * N + ((i + 1) % N)] - V[j * N + ((i + N - 1) % N)], gy = V[((j + 1) % N) * N + i] - V[((j + N - 1) % N) * N + i];
      xx += gx * gx; yy += gy * gy; xy += gx * gy; mass += V[j * N + i] > 0.35 ? 1 : 0;
    }
    if (mass < 6) continue;
    const tr = xx + yy, det = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy);
    cs += tr > 0 ? det / tr : 0; cn++;
  }
  const coh = cs / Math.max(1, cn);
  ok(cover > 0.003 && cover < 0.05 && coh > 0.55, `Nero Marquina: a few long thin veins cover ${(cover * 100).toFixed(1)} % (sparse) and run straight (coherence ${coh.toFixed(2)} over ${cn} blocks)`);
}
const wal = textureSet(appearanceById('walnut'), 256, 64); let wlo = 255, whi = 0; for (let k = 0; k < wal.color.length; k += 4) { const l = wal.color[k]; wlo = Math.min(wlo, l); whi = Math.max(whi, l); }
ok(whi - wlo > 30, `walnut texture shows grain (red channel range ${whi - wlo})`);
ok(new Set(APPEARANCES.map((a) => a.id)).size === APPEARANCES.length, 'appearance ids are unique');

// every slot in the saved Bench fixtures gets a non-default look
const FX = resolve(repo, 'scripts/fixtures/design-json');
const files = ['bench-1b2', 'bench-1b2/exports', 'bench-1b', 'bench-draft'].flatMap((d) => readdirSync(`${FX}/${d}`).filter((f) => f.endsWith('.tcf.json')).map((f) => `${FX}/${d}/${f}`));
const slots = new Map<string, string>();
for (const f of files) { const r = readImport(readFileSync(f, 'utf8')); for (const m of r.piece?.materials ?? []) slots.set(`${m.kind}:${m.name}`, appearanceForImport(m, r.piece?.ext?.materials?.[m.id])); }
ok(slots.size > 5 && [...slots.values()].every((id) => id !== 'clay'), `all ${slots.size} slots in Bench's fixtures get a real look: ${[...slots].map(([k, v]) => `${k} → ${v}`).join('; ')}`);

// default-view metal / leather parameters (Seth's browser check, Oct 18): copper is a real metal, leather has a sheen lobe
{
  const { physicalMaterial } = await import('../src/render/threeMaterials');
  const lounge = { id: 'metal-solid', name: 'Copper (solid)', kind: 'metal', finish: 'copper_bright', color: '#c97a40' } as MaterialDef;
  const cu = appearanceById(appearanceForImport(lounge, { catalogId: 'metal:shop.copper-bar.copper-bright' } as MaterialExt));
  ok(cu.id === 'copper' && cu.metallic === 1 && cu.roughness >= 0.15 && cu.roughness <= 0.3, `lounge "Copper (solid)" → ${cu.id}, metalness ${cu.metallic}, roughness ${cu.roughness}`);
  const pm = physicalMaterial('copper');
  ok(pm.metalness === 1 && pm.bumpScale <= 0.1, `copper material: metalness ${pm.metalness}, bump ${pm.bumpScale} (smooth bar)`);
  for (const id of ['leather-cognac', 'leather-saddle-tan']) { const m = physicalMaterial(id); ok(m.clearcoat >= 0.25 && m.clearcoat <= 0.45 && m.sheen > 0 && m.sheen <= 0.25 && m.clearcoatRoughness <= 0.35 && m.sheenColor.getHexString() === new (m.color.constructor as any)().setRGB(...srgbToLinear(appearanceById(id)!.color)).getHexString(), `${id}: clearcoat ${m.clearcoat} @ ${m.clearcoatRoughness}, sheen ${m.sheen} in its own colour (no pale coat over the JSON hex)`); }
}
{
  const L = await import('../src/render/liteLights');
  ok(L.bevelRadius({ width: 32, height: 240, depth: 32 }) === 3.2 && L.bevelRadius({ width: 2, height: 50, depth: 50 }) === 0 && L.bevelRadius({ width: 900, height: 60, depth: 400 }) === 4, 'bevelRadius: 10 % of the thinnest side, ≤ 4 mm, none under 3 mm');
  ok(['Google SwiftShader', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)'].every(L.isSoftwareRenderer) && !L.isSoftwareRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'), 'software renderers detected (SwiftShader, llvmpipe), GPUs not');
  // the metal studio: high contrast, directional (azimuth φ relative to the default view; 0 = towards the camera)
  const at = (e: number, phi: number) => { const az = ((phi + L.METAL_STUDIO_VIEW_AZ) * Math.PI) / 180, r = (e * Math.PI) / 180; return L.metalStudioRadiance([Math.cos(r) * Math.cos(az), Math.sin(r), Math.cos(r) * Math.sin(az)]); };
  // Oct 19 (Gauge r8): the studio had near-black regions, so faces mirroring them (the front band #542903, the shaded
  // back leg) read walnut-brown. Now every direction from the floor's edge to well above the horizon reflects a bright,
  // near-neutral surround, still structured (a key lobe, four large panels, a vertical gradient) so parts grade
  let lo = Infinity, hi = 0; for (let e = -40; e <= 30; e += 2) for (let p = -180; p < 180; p += 2) { const v = at(e, p); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const ring = [...Array(180)].map((_, i) => at(-12, -180 + 2 * i)), rlo = Math.min(...ring), rhi = Math.max(...ring);
  ok(lo >= 0.3 && rlo >= 0.45 && rhi >= 3 * rlo && hi <= 2.5 && at(-70, 0) < 0.2 && at(85, 0) > 4 * at(20, 34), `metal studio: no dark region (min ${lo.toFixed(2)} from −40° to +30°, ${rlo.toFixed(2)} round the side-face ring), structured (ring ${rlo.toFixed(2)}–${rhi.toFixed(2)}), dark floor ${at(-70, 0).toFixed(2)}, overhead softbox ${at(85, 0).toFixed(2)}`);
  // the finite studio sphere: one flat face seen in ortho (one mirror direction) still sweeps through it along its length
  const sph = L.metalStudioSphere([-1219, 0, -535], [1219, 762, 535]), hd = Math.hypot(2438, 762, 1070) / 2;
  const dl = L.metalStudioProject([-1200, 740, 535], [0, 0, 1], sph), dr = L.metalStudioProject([1200, 740, 535], [0, 0, 1], sph), dc = L.metalStudioProject([sph[0], sph[1], sph[2]], [0, 0, 1], sph);
  const sweep = (Math.acos(dl[0] * dr[0] + dl[1] * dr[1] + dl[2] * dr[2]) * 180) / Math.PI;
  ok(sph[3] > hd && sweep >= 60 && Math.abs(dc[2] - 1) < 1e-9, `metal studio sphere: radius ${sph[3].toFixed(0)} mm (> the model's half-diagonal ${hd.toFixed(0)}); a 2.4 m front band in front ortho sweeps ${sweep.toFixed(0)}° of it; from the centre a reflection is unchanged`);
  {
    const aged = appearanceById('copper-aged~tint=#7d4a2a'), bright = appearanceById('copper~tint=#c97a40'), steel = appearanceById('steel-blackened~tint=#2b2d30');
    // Gauge r9: one common hex gain for every warm finish (the F0 keeps the JSON hexes' ratios: patina stays darker
    // than bright copper), the tone map's toe partly undone per channel (hue held), F0 never past 0.95
    const fa = L.metalF0Lift(aged), fb = L.metalF0Lift(bright), fs = L.metalF0Lift(steel), ha = srgbToLinear('#7d4a2a'), hb = srgbToLinear('#c97a40');
    const Fa = ha.map((v, i) => v * fa[i]), Fb = hb.map((v, i) => v * fb[i]);
    ok(Math.max(...Fa, ...Fb) <= 0.95 + 1e-9 && fs.every((v) => v === L.METAL_DARK_LIFT), `metal F0 lift: aged copper #7d4a2a ×${fa.map((v) => v.toFixed(2)).join('/')}, bright #c97a40 ×${fb.map((v) => v.toFixed(2)).join('/')} (F0 ≤ 0.95), blackened steel ×${L.METAL_DARK_LIFT} (Gauge r11: dark cool metals one neutral factor)`);
    ok(L.metalF0Lift(appearanceById('steel-brushed')).every((v) => v === 1), 'bright (brushed) steel is not lifted');
    ok(L.metalWarmDesat('#6c402b') === L.METAL_WARM_DESAT && L.metalWarmDesat('#7d4a2a') === L.METAL_WARM_DESAT && L.metalWarmDesat('#c97a40') === 0 && L.metalWarmDesat('#b87333') === 0, `dark copper finishes' F0 pulled ${L.METAL_WARM_DESAT * 100}% towards grey (Gauge r45 #12: copper_brown drew too orange), bright copper untouched`);
    ok(Math.abs(L.metalHexGain(aged) - L.metalHexGain(bright)) < 1e-9 && L.METAL_GAIN_LEAN === 0, `common hex gain ×${L.metalHexGain(aged).toFixed(2)} for patina and bright copper (relative brightness kept)`);
    ok(Fb[0] / Fa[0] > 1.8 && Fb[1] / Fa[1] > 1.8, `bright copper's F0 stays ≥ 1.8× patina's (red ${(Fb[0] / Fa[0]).toFixed(2)}×, green ${(Fb[1] / Fa[1]).toFixed(2)}×; the hexes ${(hb[0] / ha[0]).toFixed(2)}× / ${(hb[1] / ha[1]).toFixed(2)}×)`);
    const hueOf = (c: number[]) => { const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b); return (((g - b) / (mx - mn)) * 60 + 360) % 360; };
    ok(Math.abs(hueOf(Fa) - hueOf(ha)) < 6 && Math.abs(hueOf(Fb) - hueOf(hb)) < 6, `F0 hue (linear) stays near the hex: patina ${hueOf(Fa).toFixed(1)}° (hex ${hueOf(ha).toFixed(1)}°), bright ${hueOf(Fb).toFixed(1)}° (hex ${hueOf(hb).toFixed(1)}°)`);
    ok(L.metalWarmEnv(aged) === L.METAL_WARM_ENV && L.metalWarmEnv(bright) === L.METAL_WARM_ENV && L.metalWarmEnv(steel) === 1 && L.metalWarmEnv(appearanceById('walnut')) === 1, `warm metals get ×${L.METAL_WARM_ENV} studio (F90 held at ×1/${L.METAL_WARM_ENV}); steel and wood ×1`);
    ok(L.metalParallaxK(96) === 0 && Math.abs(L.metalParallaxK(L.METAL_PARALLAX_MM.to) - L.METAL_PARALLAX_MAX) < 1e-12 && L.metalParallaxK(500) > 0 && L.metalParallaxK(500) < 1 && L.metalPartRadius(96) === 96 * L.METAL_PART_SPHERE, `small parts (a 96 mm pull) project reflections from their own centre on a ${L.METAL_PART_SPHERE}× sphere (identical parts alike, a gradient on each); ≥ ${L.METAL_PARALLAX_MM.to} mm ${L.METAL_PARALLAX_MAX * 100}% from the model's studio sphere`);
    // dark woods (Gauge r36 #13): the tone map's toe partly undone in the default view; oak and near-black untouched
    {
      const lit = (id: string, k = [1, 1, 1]) => { const m = lookMeanLinear(appearanceById(id)); return L.neutralTone(m.map((v, i) => v * k[i] * 1.29) as [number, number, number]); };
      const enc = (c: number[]) => c.map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055)));
      const wal = 'walnut~tint=#784c2e', kw = L.woodToeLift(lookMeanLinear(appearanceById(wal))), ko = L.woodToeLift(lookMeanLinear(appearanceById('white-oak-flat~tint=#b0875e')));
      const [b0, b1] = [enc(lit(wal)), enc(lit(wal, kw))], blueOf = (c: number[]) => c[2] / c[0];
      ok(kw[2] > kw[1] && kw[1] > kw[0] && kw[0] >= 1 && ko.every((v) => v === 1) && blueOf(b1) > blueOf(b0) + 0.08, `dark wood toe lift: walnut #784c2e ×${kw.map((v) => v.toFixed(2)).join('/')} (lit face ${b0} → ${b1}, hex 120,76,46), white oak ×1`);
      const kb = L.woodToeLift(lookMeanLinear(appearanceById('walnut~tint=#1f1b19')));
      ok(Math.max(...kb) < 1.8, `near-black wood lifted less (×${kb.map((v) => v.toFixed(2)).join('/')}: WOOD_TOE_YK)`);
      const gq = L.stoneLiteGain(lookMeanLinear(appearanceById('quartzite-light~tint=#cacbc6'))), gn = L.stoneLiteGain(lookMeanLinear(appearanceById('marble-nero~tint=#1f1f22')));
      ok(gq > 1.1 && gn === 1 && Math.max(...lookMeanLinear(appearanceById('marble-calacatta~tint=#efebe3'))) * L.stoneLiteGain(lookMeanLinear(appearanceById('marble-calacatta~tint=#efebe3'))) <= L.STONE_ALBEDO_MAX + 1e-9, `light stone gain ×${gq.toFixed(2)} (light quartzite), Nero ×${gn}, albedo held ≤ ${L.STONE_ALBEDO_MAX}`);
    }
    // the toe inverse: grey in, grey out (no hue), and full share brings a tone-mapped colour back to its scene value
    const g = L.neutralToeInverse([0.3, 0.3, 0.3]); ok(Math.abs(g[0] - g[1]) < 1e-12 && Math.abs(g[1] - g[2]) < 1e-12, 'neutralToeInverse keeps a grey grey');
  }
  const yaw = L.metalEnvYaw, d0 = L.METAL_STUDIO.viewDir;
  ok(Math.abs(yaw(d0)) < 1e-9 && Math.abs(yaw([d0[2], d0[1], -d0[0]]) - Math.PI / 2) < 1e-9, 'metal studio turns with the camera yaw (0 at the default view, +90° for a camera 90° round)');
  const { BEVEL_SEGMENTS, QUALITY_TIERS, QualityGovernor, dampingFor, screenMotionPx, SETTLE_PX } = await import('../src/extrudeView');
  ok(BEVEL_SEGMENTS >= 3, `rounded box edges: ${BEVEL_SEGMENTS} segments`);
  // the governor: slow motion frames step down, fast ones step back up, a still view refines at an affordable tier
  const mem = new Map<string, string>();
  (globalThis as any).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) };
  const q = new QualityGovernor(); let t = q.born + 3000;
  for (let i = 0; i < 3; i++) q.measure(q.tier, 300, true, (t += 400));
  ok(q.tier === 0, `governor: fewer than ${QualityGovernor.MIN_SAMPLES} slow frames don't step (tier ${q.tier})`);
  for (let i = 0; i < 20; i++) q.measure(q.tier, 40 + 400 * QUALITY_TIERS[q.tier].scale ** 2, true, (t += 400)); // fill-bound: cost falls with resolution
  const low = q.tier;
  ok(low === QUALITY_TIERS.length - 1 && QUALITY_TIERS[low].scale <= 0.5 && q.steps.length >= 3, `governor: slow fill-bound frames (440 ms at full res) step down one tier per ${QualityGovernor.MIN_SAMPLES}+ frames to tier ${low} (${QUALITY_TIERS[low].label}; ${q.steps.join(', ')})`);
  ok(QUALITY_TIERS.every((T, i) => !('rigLights' in T) && (i === 0 || T.scale <= QUALITY_TIERS[i - 1].scale)), 'quality tiers: no tier turns lights off (that recompiles every program); resolution never rises down the list');
  {
    const h = new QualityGovernor(); let th = h.born + 3000;
    h.cost[1] = 280; // the tier below was measured ~as slow
    for (let i = 0; i < 12; i++) h.measure(h.tier, 300, true, (th += 400));
    ok(h.tier === 0 && /not clearly cheaper/.test(h.hold), `governor: no step down to a tier that isn't clearly cheaper (${h.hold})`);
    const d = new QualityGovernor(); let td = d.born + 3000;
    for (let i = 0; i < 4; i++) d.measure(d.tier, 155, true, (td += 400)); // T0 155 → steps to T1
    for (let i = 0; i < 12; i++) d.measure(d.tier, 128, true, (td += 400)); // T1 only 17 % cheaper, still slow
    ok(d.tier === 1 && /isn't helping/.test(d.hold), `governor: stops after a step that saved < 25 % (T0 155 → T1 128 ms: tier ${d.tier}; ${d.hold})`);
    const r = new QualityGovernor(); let tr = r.born + 3000;
    for (let i = 0; i < 4; i++) r.measure(0, 300, true, (tr += 20));
    const first = r.tier; for (let i = 0; i < 6; i++) r.measure(r.tier, 300, true, (tr += 20));
    ok(first === 1 && r.tier === 1, `governor: steps are ≥ ${QualityGovernor.COOLDOWN_MS} ms apart (10 slow frames in 200 ms: tier ${r.tier})`);
  }
  // damping per real time: a 10 fps orbit settles in about the same wall-clock time as a 60 fps one
  const settle = (dt: number) => { let v = 1, ms = 0; while (v > 0.01) { v *= 1 - dampingFor(dt); ms += dt; } return ms; };
  ok(Math.abs(dampingFor(1000 / 60) - 0.12) < 1e-9 && Math.abs(settle(100) - settle(1000 / 60)) < 120 && settle(100) < 800, `orbit damping per real time: settles in ${settle(1000 / 60).toFixed(0)} ms at 60 fps, ${settle(100).toFixed(0)} ms at 10 fps`);
  ok(screenMotionPx(0.01, 0, 1000, 40, 470) < SETTLE_PX && screenMotionPx(2, 0, 1000, 40, 470) > SETTLE_PX, `at rest below ${SETTLE_PX} px of screen motion per tick (0.01 mm at 1 m: ${screenMotionPx(0.01, 0, 1000, 40, 470).toFixed(4)} px; 2 mm: ${screenMotionPx(2, 0, 1000, 40, 470).toFixed(2)} px)`);
  q.measure(-1, 400, false, (t += 400));
  ok(q.stillCost === 400 && q.tier === low, 'governor: the full-res anti-aliased still frame has its own cost bucket and never moves the tier');
  ok(!['maker-cad.view.tier', 'maker-cad.view.tier.v2', 'maker-cad.view.tier.v3'].some((k) => globalThis.localStorage.getItem(k) !== null), 'governor: no tier is persisted (every load starts at tier 0)');
  globalThis.localStorage.setItem('maker-cad.view.tier.v2', '2');
  const fresh = new QualityGovernor();
  ok(fresh.tier === 0 && globalThis.localStorage.getItem('maker-cad.view.tier.v2') === null, 'governor: a stale remembered tier is cleared and ignored');
  for (let i = 0; i < 20; i++) fresh.measure(0, 150, false, fresh.born + 3000 + i * 200);
  ok(fresh.tier === 0 && fresh.cost[0] === undefined, `governor: still / idle / kicked frames (150 ms, not moving) never move the tier or feed its cost (tier ${fresh.tier})`);
  for (let i = 0; i < 4000 && q.tier > 0; i++) q.measure(q.tier, 12, true, (t += 16));
  ok(q.tier === 0, `governor: fast frames step back up (tier ${q.tier})`);
  q.forced = 2; ok(q.motionTier() === 2, '?quality=N pins the tier');
  globalThis.localStorage?.removeItem?.('maker-cad.view.tier');
}
{
  const { physicalMaterial } = await import('../src/render/threeMaterials');
  const c = physicalMaterial('copper'), st = physicalMaterial('brass' as string);
  ok(c.roughness === 1 && !!c.roughnessMap && c.anisotropy === 0.15 && Math.abs(c.anisotropyRotation - Math.PI / 2) < 1e-6 && !c.bumpMap && !c.metalnessMap && !c.normalMap && !c.map && Math.abs(c.color.r - 0.694) < 0.01 && Math.abs(c.color.g - 0.279) < 0.01 && Math.abs(c.color.b - 0.102) < 0.01, `brushed copper: hairline roughness map (absolute), anisotropy ${c.anisotropy} across the long axis, no bump / metalness / normal / colour map, colour linear (${[c.color.r, c.color.g, c.color.b].map((v) => v.toFixed(3)).join(', ')})`);
  const plain = ['bronze', 'steel-brushed', 'steel-blackened', 'copper-aged'].filter((id) => !appearanceById(id).anisotropy);
  ok(plain.length > 0 && plain.every((id) => { const m = physicalMaterial(id); return !m.roughnessMap && !m.bumpMap && m.roughness === appearanceById(id).roughness; }) && !st.bumpMap, `plain (not brushed) metals: constant roughness, no roughness / bump map (${plain.join(', ')}); brushed brass: no bump`);
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../perf-baseline.html', import.meta.url), 'utf8');
  ok(/type="module"/.test(html) && /WebGLRenderer\(\{ canvas, antialias: q.get\('aa'\) !== '0', alpha: false \}\)/.test(html) && /lights=6/.test(html) && /mode === '2d'/.test(html), '/perf-baseline.html: bare three.js cube, same renderer settings, 2d / none modes');
}
{
  // soft contact shadow (default view with looks): legs touching the floor cast dark soft footprints, a top 700 mm up
  // only a faint halo, nothing far outside
  const { contactShadow } = await import('../src/render/contactShadow');
  const leg = (x: number, z: number) => ({ min: [x, 0, z] as [number, number, number], max: [x + 60, 700, z + 60] as [number, number, number] });
  const cs = contactShadow([leg(0, 0), leg(1540, 0), leg(0, 840), leg(1540, 840), { min: [-20, 700, -20], max: [1620, 740, 920] }])!;
  const at = (x: number, z: number) => cs.data[(Math.floor((z - cs.z0) / cs.sz * cs.h) * cs.w + Math.floor((x - cs.x0) / cs.sx * cs.w)) * 4 + 3];
  const underLeg = at(30, 30), mid = at(800, 450), edge = at(cs.x0 + 2, cs.z0 + 2), nearLeg = at(-25, 30);
  ok(cs.floorY === 0 && underLeg > 150 && nearLeg > 10 && nearLeg < underLeg && mid > 25 && mid < 100 && edge === 0, `contact shadow: under a leg α ${underLeg}, just outside it ${nearLeg} (soft edge), under the raised top ${mid} (the ambient pad), at the border ${edge}`);
}
// Gauge r7 / A: warm metals with a dark slot hex read as metal (stronger studio reflection), patina is not grain
{
  const aged = appearanceById('copper-aged~tint=#7d4a2a'), bright = appearanceById('copper~tint=#c97a40'), black = appearanceById('steel-blackened');
  const bA = metalEnvBoost(aged), bB = metalEnvBoost(bright), bK = metalEnvBoost(black), bW = metalEnvBoost(appearanceById('walnut'));
  ok(bA >= 2.5 && bA <= 3, `rb1 brown-patina copper (#7d4a2a) gets ×${bA.toFixed(2)} studio reflection (was ×1: legs #381901 at 3/4)`);
  ok(bB >= 1 && bB < 1.3, `bright copper (#c97a40, Lounge) barely changes (×${bB.toFixed(2)})`);
  ok(bK === 1 && bW === 1, 'blackened steel and wood are untouched (×1)');
  ok(aged.roughness <= 0.34, `aged copper roughness ${aged.roughness} (≤ 0.34: a 32 mm leg keeps a visible highlight)`);
  // patina blotches: about as wide as tall in mm (the 200 × 50 mm tile is 4:1), and low contrast
  const t = textureSet(aged, 128, 32), lum = (k: number) => 0.2126 * t.color[k] + 0.7152 * t.color[k + 1] + 0.0722 * t.color[k + 2];
  let du = 0, dv = 0, lo = 255, hi = 0;
  for (let j = 0; j < 31; j++) for (let i = 0; i < 127; i++) { const k = (j * 128 + i) * 4; du += Math.abs(lum(k) - lum(k + 4)); dv += Math.abs(lum(k) - lum(k + 128 * 4)); lo = Math.min(lo, lum(k)); hi = Math.max(hi, lum(k)); }
  const perMmU = du / (200 / 128), perMmV = dv / (50 / 32), ratio = perMmU / perMmV;
  ok(ratio > 0.5 && ratio < 2, `patina is isotropic in mm (gradient along / across ${ratio.toFixed(2)}; 5 × 5 drew 4:1 streaks that read as grain)`);
  ok(hi - lo < 40, `patina contrast ${(hi - lo).toFixed(1)} grey levels (< 40)`);
}
// tcf.design 2: optional slots.<id>.appearance look hint (visual only, no alloy claim)
{
  const src = JSON.parse(readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r9/qa-rb1-steel.tcf.json'), 'utf8'));
  const look = (j: unknown) => { const r = readImport(JSON.stringify(j)); const out: Record<string, string> = {}; for (const m of r.piece?.materials ?? []) out[m.id] = pickImportLook(m, r.piece?.ext?.materials?.[m.id]).id + ' / ' + pickImportLook(m, r.piece?.ext?.materials?.[m.id]).why; return { r, out }; };
  const base = look(src);
  ok(base.out['metal-solid'].startsWith('steel-blackened /') && !('appearance' in (base.r.piece?.ext?.materials?.['metal-solid'] ?? {})), `no hint: name rule as before (${base.out['metal-solid']})`);
  const hinted = structuredClone(src); hinted.tcf.slots['metal-solid'].appearance = 'steel-brushed';
  const h = look(hinted);
  ok(h.out['metal-solid'] === 'steel-brushed / source appearance hint', `hint beats name "Blackened steel" and copper catalog (${h.out['metal-solid']})`);
  ok(h.out['wood-primary'] === base.out['wood-primary'], 'hint on one slot leaves the other slot unchanged');
  const bad = structuredClone(src); bad.tcf.slots['metal-solid'].appearance = 'no-such-look';
  const b = look(bad);
  ok(JSON.stringify(b.out) === JSON.stringify(base.out) && !('appearance' in (b.r.piece?.ext?.materials?.['metal-solid'] ?? {})), 'unknown hint: same looks as no hint, hint dropped');
  ok((b.r.warnings ?? []).some((w) => /metal-solid\.appearance: "no-such-look" is not a known look/.test(w)) && !(base.r.warnings ?? []).some((w) => /appearance/.test(w)), 'unknown hint warns; no warning without a hint');
  const nocat = structuredClone(src); delete nocat.tcf.slots['metal-solid'].catalogId; nocat.tcf.slots['metal-solid'].appearance = 'steel-brushed';
  ok(look(nocat).out['metal-solid'] === 'steel-brushed / source appearance hint', 'hint applies to a slot without a catalog id');
  // broken catalogue (Gauge r93): a dangling catalogId or a null catalog entry must not drop a valid hint
  for (const [label, edit] of [['dangling catalogId', (j: any) => { j.tcf.slots['metal-solid'].catalogId = 'metal:missing'; }], ['null catalog entry', (j: any) => { j.tcf.catalog[j.tcf.slots['metal-solid'].catalogId] = null; }]] as [string, (j: any) => void][]) {
    const nh = structuredClone(src); edit(nh); const n = look(nh);
    ok(n.out['metal-solid'] === base.out['metal-solid'] && (n.r.warnings ?? []).some((w) => /catalog entry .* not found/.test(w)), `${label}, no hint: same look as before (${n.out['metal-solid']}) and catalog warning`);
    const vh = structuredClone(nh); vh.tcf.slots['metal-solid'].appearance = 'steel-brushed';
    ok(look(vh).out['metal-solid'] === 'steel-brushed / source appearance hint', `${label}: valid hint still wins`);
    const uh = structuredClone(nh); uh.tcf.slots['metal-solid'].appearance = 'no-such-look'; const u = look(uh);
    ok(u.out['metal-solid'] === n.out['metal-solid'] && (u.r.warnings ?? []).some((w) => /not a known look/.test(w)), `${label}, unknown hint: falls back like no hint, warns`);
  }
  // other formats: maker-cad.import examples carry no ext.appearance (the hint is read for tcf.design 2 slots only)
  for (const f of ['small-table.json', 'dining-chair.json']) { const r = readImport(readFileSync(resolve(repo, 'docs/examples', f), 'utf8')); ok(r.ok && Object.values(r.piece?.ext?.materials ?? {}).every((x) => !('appearance' in x)), `${f}: no appearance hint introduced`); }
}
console.log(`\nimport-looks: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

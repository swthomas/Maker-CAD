/**
 * Gauge r22: on Bench's r20c rb1 (fixtures/design-json/gauge-r22/qa-rb1-r20c) the 0.56 mm copper leg sleeves rendered as
 * wood with only a thin copper line at the floor. The wood leg end stops 6 mm short of the sleeve's bottom (the hem
 * fills the rebate), so flushInlays took it for an inlay let into the sleeve and drew it in front with the depth bias.
 * Rule (src/importFormat/shape.ts flushInlays): a part enclosed by a thin holed shell (sleeve, wrap, band) is buried, the
 * shell shows; it is never an inlay of it. Checked:
 *  1 · the classification: no leg end, end foot or hem is an inlay of its sleeve; the pinstripes and the top's stone are
 *      still inlays;
 *  2 · the material assignment: each sleeve's mesh is drawn with the copper sheet look (metalness ≥ 0.5), not wood;
 *  3 · headless-gl, the customer view (looks on): in a close view of each leg's foot and the whole-table view, every
 *      pixel the exact reference gives a sleeve is drawn as that sleeve, no pixel of a leg end, end foot or hem is
 *      drawn where the reference has something else (the leg end's shoulder, inside the sleeve's top opening, is real
 *      geometry), and the sleeve's pixels are copper in the albedo frame (each part in its drawn look's base colour).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { openView, pose, idPass, shownVsAlone } from './lib/glView';
import { APP_PANE } from './lib/appPane';
import { flushInlays } from '../src/importFormat/shape';
import type { PartDef } from '../src/importFormat/types';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const V = await openView(APP_PANE), { W, H, THREE } = V;
const { initCSGNode } = await import('../src/csgNode'); await initCSGNode();
const { readImport } = await import('../src/importFormat');
const { emptyDocument } = await import('../src/project');
const { SketchDoc } = await import('../src/sketchDoc');
const FILE = 'scripts/fixtures/design-json/gauge-r22/qa-rb1-r20c.tcf.json';
const r = readImport(readFileSync(FILE, 'utf8'), { name: 'qa-rb1-r20c' }); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
const parts = sd.state.parts as PartDef[];
const LEGS = [['front', 'l', -1, 1], ['front', 'r', 1, 1], ['back', 'l', -1, -1], ['back', 'r', 1, -1]] as const;
const sleeveOf = (f: string, s: string) => `leg-${f}-sleeve-${s}`, buriedOf = (f: string, s: string) => [`leg-${f}-${s}-end`, `leg-${f}-${s}-end-foot`, `leg-${f}-sleeve-${s}-hem`];

// 1 · classification
{
  const inl = flushInlays(parts);
  const wrong = LEGS.flatMap(([f, s]) => buriedOf(f, s).filter((id) => inl.has(id)).map((id) => `${id}→${inl.get(id)}`));
  const stripes = [...inl.keys()].filter((id) => /pinstripe/.test(id)).length;
  ok(wrong.length === 0 && stripes >= 4 && inl.get('top-stone') === 'top', `flushInlays: no leg end, end foot or hem is an inlay of its sleeve${wrong.length ? ` (${wrong.join(', ')})` : ''}; ${stripes} pinstripes and the top's stone still are`);
}
// the customer view: the app's own resolver for imported parts (main.ts appearanceOf → partLook.importPartLook)
const { importPartLook } = await import('../src/partLook');
const byId = new Map(parts.map((p) => [p.id, p]));
V.v.setAppearanceResolver((m: any) => (m.kind === 'part' && byId.has(m.id) ? importPartLook(byId.get(m.id)!, sd.state.piece) : 'clay'));
V.v.setParts(parts, sd.state.piece);
await new Promise((res) => setTimeout(res, 2500)); // the looks' maps and the metal studio environment are built after the first frames
// 2 · material assignment
{
  const rows = LEGS.map(([f, s]) => ({ id: sleeveOf(f, s), d: V.v.partDrawnLook(sleeveOf(f, s)), wood: V.v.partDrawnLook(`leg-${f}-${s}-end`) }));
  ok(rows.every((x) => x.d && !x.d.flat && (x.d.metalness ?? 0) >= 0.5 && x.d.look !== x.wood?.look && !V.v.inlayIds.has(`leg-${x.id.split('-')[1]}-${x.id.split('-')[3]}-end`)),
    `the sleeves are drawn with their copper sheet look, not the leg's wood: ${rows.map((x) => `${x.id} ${x.d?.look} (metalness ${x.d?.metalness})`).join(', ')}; leg ends ${rows[0].wood?.look}`);
}
// 3 · rendered in the customer view
// the albedo frame: every part drawn unlit in its drawn material's own base colour (headless-gl has no room / studio
// environment, so a metalness-1 look renders black in the lit frame; the base colour is what the look assigns)
const beauty = () => {
  const swaps: [any, any][] = [];
  V.v.scene.traverse((o: any) => { if (o.isMesh && o.material?.color) { swaps.push([o, o.material]); const m = o.material; o.material = new THREE.MeshBasicMaterial({ color: m.color, side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits, toneMapped: false }); } });
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 }), px = new Uint8Array(W * H * 4); V.v.renderer.setRenderTarget(rt); V.v.renderer.render(V.v.scene, V.v.camera); V.v.renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); V.v.renderer.setRenderTarget(null); rt.dispose();
  for (const [o, m] of swaps) { o.material.dispose(); o.material = m; }
  return px;
};
const views = [
  ...LEGS.map(([f, s, sx, sz]) => { const t = [sx * 1128.5, 70, sz * 539.5]; return { name: `leg ${f}-${s} foot, 0.8 m`, f, s, pos: [t[0] + sx * 380, 260, t[2] + sz * 660], target: t, fov: 40 }; }),
  { name: 'whole table (front-left, 4.6 m)', f: '', s: '', pos: [-3200, 1700, 2900], target: [0, 450, 0], fov: 43 },
];
let snap = '';
for (const P of views) {
  pose(V, P.pos, P.target, P.fov);
  const p = idPass(V), name = (x: number) => V.ids[x] ?? '';
  const sleeves = new Set(LEGS.map(([f, s]) => sleeveOf(f, s))), buried = new Set(LEGS.flatMap(([f, s]) => buriedOf(f, s)));
  let refSleeve = 0, drawnSleeve = 0, lost = 0, buriedPx = 0; const at: number[] = [], dbg = new Map<string, number>();
  for (let i = 0; i < p.app.length; i++) {
    const a = name(p.app[i]), b = name(p.ref[i]);
    if (sleeves.has(b)) { refSleeve++; if (a !== b) lost++; }
    if (sleeves.has(a)) { drawnSleeve++; at.push(i); }
    // the leg end's shoulder (its top face, in the sleeve's opening between the 117 leg foot and the 121.9 hole) is
    // real geometry the reference shows too; what must not happen is a buried part drawn over the sleeve
    if (buried.has(a) && !buried.has(b)) { buriedPx++; if (process.env.SHELL_DEBUG) dbg.set(`${a} (ref ${b})`, (dbg.get(`${a} (ref ${b})`) ?? 0) + 1); }
  }
  if (dbg.size) console.log(JSON.stringify([...dbg]));
  // the parts inside the sleeve must not take any of its pixels: the sleeves' px with those parts hidden
  const sv = shownVsAlone(V, [...sleeves], [...buried]);
  const px = beauty(); let rr = 0, gg = 0, bb = 0; for (const i of at) { rr += px[4 * i]; gg += px[4 * i + 1]; bb += px[4 * i + 2]; }
  const n = Math.max(1, at.length), col = [rr / n, gg / n, bb / n];
  const copper = col[0] > col[1] * 1.15 && col[1] > col[2] * 1.15;
  ok(refSleeve > 0 && lost <= Math.max(8, refSleeve * 0.002) && buriedPx === 0 && copper && sv.shown === sv.alone,
    `${P.name}: sleeve px ${sv.shown} (with the leg ends, end feet and hems hidden: ${sv.alone}); drawn ${drawnSleeve} of ${refSleeve} in the reference (${lost} drawn as something else); leg end / end foot / hem drawn over anything else ${buriedPx} px; sleeve colour rgb(${col.map((x) => x.toFixed(0)).join(', ')})`);
  if (P.f === 'front' && P.s === 'l' && process.env.SHELL_SNAP) {
    const b = Buffer.alloc(W * H * 3); for (let i = 0; i < W * H; i++) { const y = H - 1 - Math.floor(i / W), x = i % W, o = 3 * (y * W + x); b[o] = px[4 * i]; b[o + 1] = px[4 * i + 1]; b[o + 2] = px[4 * i + 2]; }
    snap = process.env.SHELL_SNAP; writeFileSync(snap, Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), b]));
  }
}
if (snap) console.log(`snap: ${snap}`);
console.log(`\nshell-sleeve: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

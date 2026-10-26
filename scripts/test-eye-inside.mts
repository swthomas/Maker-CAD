/**
 * Gauge r18g (M54g): the eye inside a covering solid, in headless-gl. A trimmed part (a biased inlay, an inner part) leaves
 * out its buried faces; while the eye is inside the covering solid's box ExtrudeView.syncTrims draws the whole box, where
 * the left-out faces can be seen. Gauge's M54g (the inner covers forced empty) passed every test and put 84.6 M wrong px
 * in 224 of his 1,144 eye-inside rb1 poses. For the rb1 (the sleeves, end blocks, caps and pinstripes; the r18b fixture: the r20c rb1 has its stripes in pockets and no inner parts) and the bed, poses made
 * as his tools/eyeposes.mjs makes them (a trimmed part, a part overlapping it: eyes at the cover's centre and 50 % / 90 %
 * of the way to the trimmed part, looking at it and along the six axes), kept when the eye lies inside the cover's box:
 * the view's frame must be the image of the same view with every trimmed part drawn whole (glView.trimmedVsWhole).
 * Also checked: the poses reach the inner parts and the inlays; the sample is stratified over (trimmed part, cover) pairs.
 */
import { readFileSync } from 'node:fs';
import { openView, pose, trimmedVsWhole } from './lib/glView';
import { APP_PANE } from './lib/appPane';
import { worldBox } from '../src/importFormat/shape';
import type { PartDef } from '../src/importFormat/types';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const V = await openView(APP_PANE);
const { initCSGNode } = await import('../src/csgNode'); await initCSGNode();
const { readImport } = await import('../src/importFormat');
const { emptyDocument } = await import('../src/project');
const { SketchDoc } = await import('../src/sketchDoc');
type Pose = { name: string; pos: number[]; target: number[]; fov: number; t: string };
const PER_PAIR = Number(process.env.EYE_PER_PAIR ?? 3), MAX_WRONG = 0;

function eyePoses(parts: PartDef[], trimmed: string[], boxOnly: boolean): Pose[] {
  const box = new Map(parts.map((p) => [p.id, worldBox(p)]));
  const ov = (a: ReturnType<typeof worldBox>, c: ReturnType<typeof worldBox>, m = 0.5) => [0, 1, 2].every((j) => a.min[j] <= c.max[j] + m && c.min[j] <= a.max[j] + m);
  const cen = (a: ReturnType<typeof worldBox>) => [0, 1, 2].map((j) => (a.min[j] + a.max[j]) / 2), lerp = (a: number[], c: number[], t: number) => a.map((x, j) => x + (c[j] - x) * t);
  const inside = (a: ReturnType<typeof worldBox>, q: number[], m = 0.02) => [0, 1, 2].every((j) => q[j] > a.min[j] + m && q[j] < a.max[j] - m);
  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const out: Pose[] = [];
  for (const t of trimmed) {
    const T = box.get(t); if (!T) continue; const tc = cen(T), tp = parts.find((p) => p.id === t)!;
    for (const h of parts) {
      const H = box.get(h.id)!; if (h.id === t || (boxOnly && h.kind !== 'box') || !ov(H, T)) continue; /* boxOnly: a profile cover's bounding box is not its solid */ const hc = cen(H);
      const eyes = [hc, lerp(hc, tc, 0.5), lerp(hc, tc, 0.9)].filter((q) => inside(H, q) && !inside(T, q, -0.01));
      /* just outside the cover's box (0.5 mm past a face, inside the 1 mm margin syncTrims allows): still counts as inside; checked against the margin rule, not the whole-box frame */
      const near: number[][] = []; if (h.kind === 'box') for (let j = 0; j < 3; j++) for (const s of [-1, 1]) { const q = hc.slice(); q[j] = s < 0 ? H.min[j] - 0.5 : H.max[j] + 0.5; if (!inside(T, q, -0.01)) near.push(q); }
      for (const [ni, e] of near.entries()) addPoses(e, `e${3 + ni}`, `${t}|${h.id}|rim`);
      eyes.forEach((e, ei) => addPoses(e, `e${ei}`, `${t}|${h.id}`));
      function addPoses(e: number[], en: string, key: string) {
        const tg = [tc, ...DIRS.map((d) => e.map((x, j) => x + 100 * d[j]))];
        tg.forEach((g, gi) => { const d = Math.hypot(...g.map((x, j) => x - e[j])); if (d < 1 || Math.abs(g[1] - e[1]) > 0.95 * d) return; out.push({ name: `${t}@in~${h.id}~${en}~g${gi}`, pos: e, target: g, fov: 50, t: key }); });
      }
      void tp;
    }
  }
  return out;
}
/** a deterministic spread: up to `per` poses from each (trimmed part, cover) pair, evenly through its list */
function sample(all: Pose[], per: number): Pose[] {
  const by = new Map<string, Pose[]>(); for (const p of all) (by.get(p.t) ?? by.set(p.t, []).get(p.t)!).push(p);
  const out: Pose[] = [];
  for (const list of by.values()) { const n = Math.min(per, list.length); for (let i = 0; i < n; i++) out.push(list[Math.floor((i * list.length) / n)]); }
  return out;
}
function run(label: string, file: string, per = PER_PAIR, boxOnly = false) {
  const r = readImport(readFileSync(file, 'utf8'), { name: label }); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  const parts = sd.state.parts as PartDef[]; V.v.setParts(parts, sd.state.piece);
  const trimmed = [...V.v.inlayFaces.keys(), ...V.v.innerFaces.keys()] as string[];
  const all = eyePoses(parts, trimmed, boxOnly), list = sample(all, per);
  ok(trimmed.length > 0 && list.length >= 20, `${label}: ${trimmed.length} trimmed parts (${V.v.innerFaces.size} inner, ${V.v.inlayFaces.size} inlay), ${all.length} eye-inside poses, ${list.length} sampled (${per} per trimmed part × cover)`);
  let wrong = 0, bad = 0, drawn = 0; const worst: string[] = [], pairs = new Map<string, number>();
  for (const P of list) {
    pose(V, P.pos, P.target, P.fov);
    const d = trimmedVsWhole(V, P.t.endsWith('|rim') ? 1 : undefined); wrong += d.wrong; drawn += d.drawn;
    if (d.wrong > MAX_WRONG) { bad++; if (worst.length < 4) worst.push(`${P.name} ${d.wrong}`); for (const [k, n] of d.pairs) pairs.set(k, (pairs.get(k) ?? 0) + n); }
  }
  const top = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${n} ${k}`).join(', ');
  ok(bad === 0 && drawn > 0, `${label}: eye inside the cover, the frame is the whole-box frame in all ${list.length} poses (${wrong} wrong px of ${drawn})${bad ? `; ${bad} poses differ: ${worst.join(', ')} [${top}]` : ''}`);
  return { trimmed, list };
}
// Gauge's rb1 for r18g: the r18b export (88 parts, 16 inner parts, 4 inlays), the one his 1,144 poses were made on
const rb = run('rb1 (r18b export)', 'scripts/fixtures/design-json/gauge-r18g/qa-rb1-r18b.tcf.json', 3);
run('rb1 (qa-rb1-sleeve)', 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json', 2);
ok(rb.trimmed.some((id) => /-end$|top-cap/.test(id)) && rb.trimmed.some((id) => /pinstripe/.test(id)), 'rb1: the sample reaches both inner parts (end blocks, caps) and biased inlays (pinstripes)');
run('bed', 'scripts/fixtures/design-json/gauge-r18c/qa-bed-r17.tcf.json', 1, true);
console.log(`\neye-inside: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

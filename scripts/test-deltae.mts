/** ΔE00 (scripts/lib/deltaE.ts) against Sharma's CIEDE2000 test pairs and Gauge's deltae.py on our own snap hexes. */
import { de00, de2000Lab } from './lib/deltaE';
let fail = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fail++; };
const sharma: [number[], number[], number][] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 0, 0], [50, -1, 2], 2.3669], [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644], [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  [[50, 2.5, 0], [50, 0, -2.5], 4.3065], [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
];
for (const [a, b, want] of sharma) { const g = de2000Lab(a, b); ok(Math.abs(g - want) < 5e-5, `Sharma ${a.join(',')} / ${b.join(',')}: ${g.toFixed(4)} (published ${want})`); }
// /workspace/qa/tools/deltae.py hex <ref> <c> (Gauge r9: our 'ΔE 31.3 / 25.1' were ΔE76; these are the ΔE00 it gets)
const gauge: [string, string, number][] = [['#5a361c', '#a0571c', 17.78], ['#5a361c', '#97572d', 15.46], ['#5a361c', '#834410', 10.74], ['#5a361c', '#c36c2a', 27.19],
  ['#7d4a2a', '#c97a40', 22.46], ['#7d4a2a', '#9e5b0b', 11.86], ['#7d4a2a', '#dc8321', 28.72], ['#000000', '#808080', 39.93], ['#000000', '#2b2d30', 11.63]];
for (const [a, b, want] of gauge) { const g = de00(a, b); ok(Math.abs(g - want) < 0.006, `deltae.py ${a} vs ${b}: ${g.toFixed(2)} (deltae.py ${want})`); }
console.log(fail ? `${fail} failed` : 'deltaE: all ok');
process.exit(fail ? 1 : 0);

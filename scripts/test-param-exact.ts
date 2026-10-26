/**
 * Gauge spec 9 (round 4): typed values and spinner / arrow increments apply exactly (no snapping to the 5 mm step grid
 * from an off-grid default: 2438 + 100 = 2538, not 2540); the dormant snap option still rounds. A no-edit export deep-equals the file
 * (unknown top-level fields such as `axes`, inline outlines byte-exact); an edited part is regenerated.
 * Declared extrusion cap-edge roundovers are drawn (3 mm on the metal-throughout table top).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { readImport, toImportFile } from '../src/importFormat';
import { conformParameter } from '../src/importFormat/model';
import { lengthField, relabelLengthFields } from '../src/lengthField';
import { hasDrawnEdges, viewGeometry } from '../src/parts3d';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { fmtParamLen, parseLen } from '../src/units';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();
const text = readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-1b2/exports/table-metal-throughout.tcf.json'), 'utf8');
const load = () => { const r = readImport(text); if (!r.ok) throw new Error(r.errors.join('; ')); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return { r, sd }; };
const width = (sd: SketchDoc) => sd.state.piece!.parameters.width.value as number;

// exact edits
{
  const { r, sd } = load(), w0 = width(sd);
  ok(r.piece!.ext?.parameterMeta?.width?.step === 5 && w0 % 5 !== 0, `fixture: width ${w0} is off its 5 mm step grid`);
  ok(sd.setParameter('width', w0 + 100) === null && width(sd) === w0 + 100, `typed +100: ${w0} → ${width(sd)} (exactly ${w0 + 100})`);
  const top = (sd.state.parts ?? []).find((p) => p.id === 'top') as Obj;
  ok(top.profile.shape.width === (r.parts!.find((p) => p.id === 'top') as Obj).profile.shape.width + 100, `bound top width follows exactly (+100 → ${top.profile.shape.width})`);
  ok(sd.setParameter('width', width(sd) + 5) === null && width(sd) === w0 + 105, `spinner / arrow +step: → ${width(sd)} (exactly ${w0 + 105})`);
  ok(sd.setParameter('width', width(sd) - 50) === null && width(sd) === w0 + 55, `shift-arrow −10 steps: → ${width(sd)} (exactly ${w0 + 55})`);
  ok(sd.setParameter('width', 2441.7, { snap: true }) === null && width(sd) === 2440, `dormant snap option: 2441.7 → ${width(sd)} (grid 2440)`);
  ok(conformParameter('width', 2441.7, r.piece!.ext, r.piece!.parameters) === 2441.7, 'conformParameter without snap keeps the value');
}
// round trip
{
  const { r } = load(), raw = JSON.parse(text);
  const out = JSON.parse(JSON.stringify(toImportFile(r.parts!, r.piece!, {})));
  ok(JSON.stringify(sortKeys(out)) === JSON.stringify(sortKeys(raw)), 'no-edit export deep-equals the file (unknown fields, inline outlines)');
  const withAxes = JSON.parse(text); withAxes.axes = 'x-right,y-up,z-front'; withAxes.someFutureField = { a: [1, 2] };
  const r2 = readImport(JSON.stringify(withAxes)), o2 = toImportFile(r2.parts!, r2.piece!, {}) as Obj;
  ok(o2.axes === 'x-right,y-up,z-front' && JSON.stringify(o2.someFutureField) === '{"a":[1,2]}', 'unknown top-level fields pass through verbatim');
  const { sd } = load(); sd.setParameter('width', width(sd) + 100);
  const o3 = toImportFile(sd.state.parts ?? [], sd.state.piece, {}) as Obj, top3 = o3.parts.find((p: Obj) => p.id === 'top'), rawTop = raw.parts.find((p: Obj) => p.id === 'top');
  const xs = (p: Obj) => p.profile.outer.map((q: number[]) => q[0]);
  ok(Math.abs(Math.max(...xs(top3)) - Math.max(...xs(rawTop)) - 50) < 0.01, `edited top regenerated: outline half-width ${Math.max(...xs(rawTop))} → ${Math.max(...xs(top3)).toFixed(3)}`);
  // cornerRadius moves only the top: the other 16 parts go back out byte-exact
  const { sd: s4 } = load(); s4.setParameter('cornerRadius', (s4.state.piece!.parameters.cornerRadius.value as number) + 10);
  const o4 = toImportFile(s4.state.parts ?? [], s4.state.piece, {}) as Obj;
  const free = raw.parts.filter((p: Obj) => p.id !== 'top');
  const same = free.filter((p: Obj) => JSON.stringify(o4.parts.find((q: Obj) => q.id === p.id)) === JSON.stringify(p));
  ok(JSON.stringify(o4.parts.find((q: Obj) => q.id === 'top').profile.outer) !== JSON.stringify(rawTop.profile.outer), 'cornerRadius +10: the top outline is regenerated');
  ok(free.length > 0 && same.length === free.length, `parts the edit did not touch keep their JSON byte-exact (${same.length}/${free.length})`);
}
// extrusion edge roundover drawn
{
  const { r } = load(), top = r.parts!.find((p) => p.id === 'top')!;
  ok(hasDrawnEdges(top), 'top: declared 3 mm top-edge roundover is drawable');
  const g = viewGeometry(top, { edges: true, pockets: false }), pos = g.getAttribute('position'), d = (top as Obj).dimensions.depth;
  const X = Math.max(...(top as Obj).profile.outer.map((q: number[]) => q[0]));
  // rotation x 90: local −z is world up. Cap face extent and drop from the cap at the outermost x
  let capX = -Infinity, drop = Infinity, botX = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (Math.abs(z + d / 2) < 1e-3) capX = Math.max(capX, x);
    if (Math.abs(z - d / 2) < 1e-3) botX = Math.max(botX, x);
    if (x > X - 1e-3) drop = Math.min(drop, z + d / 2);
  }
  ok(Math.abs(X - capX - 3) < 0.5 && Math.abs(drop - 3) < 0.5 && Math.abs(botX - X) < 1e-3, `top face inset ${(X - capX).toFixed(3)} mm, drop ${drop.toFixed(3)} mm (roundover 3); underside sharp`);
}
// length input: a plain number is in the unit the field shows; explicit suffixes and fractions win
{
  const cases: [string, 'mm' | 'in', number | null][] = [['96', 'in', 2438.4], ['2439', 'mm', 2439], ['2439mm', 'in', 2439], ['99 15/16', 'in', 2538.4125], ['99 15/16"', 'mm', 2538.4125], ["8' 4\"", 'mm', 2540], ['8ft 4 1/2in', 'mm', 2552.7], ['3/4"', 'mm', 19.05], ['5cm', 'in', 50], ['0.5m', 'in', 500], ['300/2', 'mm', 150], ['abc', 'mm', null]];
  for (const [t, u, want] of cases) ok(parseLen(t, u) === want, `parseLen(${JSON.stringify(t)}, ${u}) = ${parseLen(t, u)} (want ${want})`);
}
// round 7: the shared length field (no DOM needed) — stored precision, Enter-as-shown, range, canonical, unit switch
{
  const fake = () => { const cls = new Set<string>(); return { value: '', dataset: {} as Record<string, string>, isConnected: true, classList: { add: (c: string) => cls.add(c), remove: (c: string) => cls.delete(c), contains: (c: string) => cls.has(c) }, addEventListener() {}, blur() {} }; };
  let stored = 1272.402; const commits: number[] = [];
  const inp = fake();
  const f = lengthField(inp as unknown as HTMLInputElement, { units: 'mm', mm: () => stored, min: 1070, max: 3050, label: 'Length' });
  ok(inp.value === '1272.402' && inp.dataset.unit === 'mm', `shown at stored precision: ${inp.value}`);
  ok(f.read().kind === 'same', 'Enter on the shown text: same');
  f.setUnits('in');
  ok(inp.value === '50.0946' && inp.dataset.unit === 'in' && f.read().kind === 'same', `unit switch redraws ${inp.value} in; still “same”`);
  inp.value = '42'; const r1 = f.read();
  ok(r1.kind === 'error' && /42\.126/.test(r1.message) && /120\.0787/.test(r1.message), `out of range rejected with the range (${r1.kind === 'error' ? r1.message : r1.kind})`);
  inp.value = '1272.402mm';
  ok(f.read().kind === 'same', '“1272.402mm” equals the stored number: same (canonical redraw, nothing stored)');
  inp.value = '50'; const r2 = f.read();
  ok(r2.kind === 'value' && r2.mm === 1270, `50 in → ${r2.kind === 'value' ? r2.mm : r2.kind} mm`);
  inp.value = '2in'; f.setUnits('mm');
  ok(inp.value === '50.8' && inp.dataset.unit === 'mm', `typed text converted on a switch (2in → ${inp.value} mm)`);
  const g = fake(); stored = 2438;
  lengthField(g as unknown as HTMLInputElement, { units: 'in', mm: () => stored, commit: (v) => { commits.push(v); stored = v; } });
  ok(relabelLengthFields('mm') >= 1 && g.value === '2438' && g.dataset.unit === 'mm', `relabelLengthFields redraws live fields (${g.value} ${g.dataset.unit})`);
  ok(fmtParamLen(1272.40249, 'mm') === '1272.402' && fmtParamLen(1272.402, 'in') === '50.0946', 'precision: 3 dp mm, 4 dp in, trimmed');
  const rangeErr = conformParameter('width', 1000, null, { width: { value: 2438, unit: 'mm', min: 1070, max: 3050, label: 'Length' } });
  ok(typeof rangeErr === 'string' && /1070–3050/.test(rangeErr), `conformParameter rejects out-of-range (${rangeErr})`);
  ok(conformParameter('width', 1070, null, { width: { value: 2438, min: 1070, max: 3050 } }) === 1070, 'the bound itself is accepted');
}
function sortKeys(v: unknown): unknown { return Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Obj)[k])])) : v; }
console.log(`\n${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

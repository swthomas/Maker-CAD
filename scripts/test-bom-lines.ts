/**
 * Gauge round 5 (fixtures copied from /workspace/qa/r4/json): an edit recomputes each board-feet BOM line from its own
 * cut rows (sofa-r2: primary + dark; qa-bed: primary + substrate), not the cut-list total written into every
 * line; the edited revision's createdAt is UTC with Z; an unedited export is byte-identical to the file (key order,
 * 1- or 2-space indent, no trailing newline).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { readImport, serializeImportFile, toImportFile } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const dir = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/design-json/gauge-r5');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();

const cases: [string, string, Record<string, number>][] = [
  ['sofa-r2.tcf.json', 'width', { 'bom-wood-primary': 72.3, 'bom-wood-dark': 16.1 }],
  ['qa-bed-walnut.tcf.json', 'width', { 'bom-wood-primary': 129.8, 'bom-wood-substrate': 27.5 }],
];
for (const [f, prm, want] of cases) {
  const text = readFileSync(resolve(dir, f), 'utf8'), raw = JSON.parse(text), r = readImport(text);
  const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  const before = Object.fromEntries((raw.tcf.manufacturing.bom as Obj[]).filter((b) => b.unit === 'bf').map((b) => [b.id, b.quantity]));
  ok(sd.setParameter(prm, (sd.state.piece!.parameters[prm].value as number) + 100) === null, `${f}: ${prm} +100`);
  const ex = toImportFile(sd.state.parts ?? [], sd.state.piece) as Obj;
  const bf = (ex.tcf.manufacturing.bom as Obj[]).filter((b) => b.unit === 'bf');
  const got = Object.fromEntries(bf.map((b) => [b.id, b.quantity]));
  ok(Object.entries(want).every(([k, v]) => got[k] === v), `${f}: board feet per line ${JSON.stringify(before)} → ${JSON.stringify(got)} (want ${JSON.stringify(want)})`);
  const rows = ex.tcf.manufacturing.cutList as Obj[];
  ok(bf.every((b) => b.quantity === Math.round(rows.filter((c) => b.fromCutList.includes(c.id)).reduce((a, c) => a + (c.boardFeet ?? 0), 0) * (1 + b.wastePct / 100) * 10) / 10), `${f}: each line = its own rows × (1 + waste)`);
  for (const b of bf) {
    const net = rows.filter((c) => b.fromCutList.includes(c.id)).reduce((a, c) => a + (c.boardFeet ?? 0), 0);
    const m = /net ([\d.]+) bf/.exec(b.description ?? '');
    ok(!m || (m[1] === net.toFixed(2) && Math.abs(Math.round(+m[1] * (1 + b.wastePct / 100) * 10) / 10 - b.quantity) < 0.051), `${f}: ${b.id} text “net ${m?.[1]} bf” matches the line (${net.toFixed(2)} × ${1 + b.wastePct / 100} → ${b.quantity})`);
  }
  if (f.startsWith('sofa')) ok(/net 55\.62 bf/.test(bf.find((b) => b.id === 'bom-wood-primary')!.description), 'sofa-r2 primary: “net 55.62 bf” (= 72.3 / 1.3), was the stale 54.00');
  const rev = ex.tcf.design.revision;
  ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(rev.createdAt), `${f}: revision createdAt in UTC with Z (${rev.createdAt}; id ${rev.id})`);
  const ex2 = toImportFile(sd.state.parts ?? [], sd.state.piece, { now: '2026-10-19T01:46:00-06:00' }) as Obj;
  ok(ex2.tcf.design.revision.createdAt === '2026-10-19T07:46:00Z', `${f}: an offset timestamp is written as UTC (${ex2.tcf.design.revision.createdAt})`);
}
for (const f of ['sofa-r2.tcf.json', 'qa-bed-walnut.tcf.json', 'rb1-table.tcf.json']) {
  const text = readFileSync(resolve(dir, f), 'utf8'), r = readImport(text);
  const out = serializeImportFile(toImportFile(r.parts!, r.piece!), r.piece);
  ok(out === text, `${f}: unedited export is byte-identical (${text.length} bytes, indent ${JSON.stringify(r.piece!.source?.format?.indent)}, tail ${JSON.stringify(r.piece!.source?.format?.tail)}, keys ${Object.keys(JSON.parse(out)).slice(0, 4).join(',')}…)`);
}
console.log(`\n${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

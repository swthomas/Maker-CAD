// npm run dump -- <file.tcf.json> [--out f.json] : Gauge's dimensional dump in node — the reader + SketchDoc, bboxes from
// the exact analytic geometry (parts3d.exactPartBox), same code as window.__makerCadDump.
import { readFileSync, writeFileSync } from 'node:fs';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { makeDump, dumpBoxOf } from '../src/dimDump';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--out');
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : undefined;
if (!file) { console.error('usage: npm run dump -- <file.tcf.json> [--out dump.json]'); process.exit(2); }
await initCSGNode();
const r = readImport(readFileSync(file, 'utf8'), { name: file });
if (!r.ok) { console.error(r.errors.join('\n')); process.exit(1); }
const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
const d = makeDump(sd.state.parts ?? [], sd.state.piece, dumpBoxOf, 'node');
const json = JSON.stringify(d, null, 2);
if (out) writeFileSync(out, json + '\n'); else process.stdout.write(json + '\n');

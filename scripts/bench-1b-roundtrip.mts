/**
 * Phase 1B round trip (manual tool, read-only on its inputs): for each Bench tcf.design file given (or the default list:
 * tcf-site docs/examples + the /workspace/exports/phase1 exports), import it, export it unedited, with width +20 and
 * depth −20, and with each feature off → re-import → back on. Writes the exports to OUT (default mkdtemp under tmpdir) for Bench's
 * checker (run from a tmpdir copy). Prints one line per step.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { initCSGNode } from '../src/csgNode';
import { readImport, toImportFile, validateImport } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';

await initCSGNode();
const OUT = process.env.OUT ?? mkdtempSync(join(tmpdir(), 'mc1b-'));
mkdirSync(OUT, { recursive: true });
const NOW = '2026-10-18T00:30:00-06:00';
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const defaults = () => {
  const ex = '/workspace/tcf-site/docs/examples';
  const list = existsSync(ex) ? readdirSync(ex).filter((f) => f.endsWith('.tcf.json')).map((f) => `${ex}/${f}`) : [];
  const ph = '/workspace/exports/phase1';
  if (existsSync(ph)) for (const f of readdirSync(ph)) {
    if (f.endsWith('.result.json')) { const e = JSON.parse(readFileSync(`${ph}/${f}`, 'utf8')).exportFile; if (e && existsSync(e)) list.push(e); }
    else if (f.endsWith('.tcf.json')) list.push(`${ph}/${f}`);
  }
  return [...new Set(list)];
};
const files = process.argv.slice(2).length ? process.argv.slice(2) : defaults();
const load = (text: string) => { const r = readImport(text); const sd = new SketchDoc(); if (r.ok) sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return { r, sd }; };
const exp = (sd: SketchDoc) => toImportFile(sd.state.parts ?? [], sd.state.piece, { now: NOW }) as Obj;
const out: string[] = [];
let bad = 0;
const say = (ok: boolean, m: string) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${m}`); };
for (const f of files) {
  const tag = basename(f).replace(/\.tcf\.json$/, '').replace(/-\d{8}T\d+Z-[a-z0-9]+$/, '');
  const text = readFileSync(f, 'utf8');
  const { r, sd } = load(text);
  say(r.ok && r.warnings.length === 0, `${tag}: imports, ${r.parts?.length} parts, ${r.warnings.length} warnings ${r.warnings.slice(0, 3).join(' | ')}`);
  if (!r.ok) continue;
  const w = (name: string, d: Obj) => { const p = `${OUT}/${tag}.${name}.json`; writeFileSync(p, JSON.stringify(d, null, 2)); out.push(p); return validateImport(d).ok; };
  say(w('unedited', exp(sd)), `${tag}: unedited export`);
  for (const [k, dv] of [['width', 20], ['depth', -20]] as const) {
    const s2 = load(text).sd; const v0 = s2.state.piece?.parameters?.[k]?.value;
    if (v0 === undefined) { console.log(`skip ${tag}: no ${k}`); continue; }
    const e = s2.setParameter(k, v0 + dv);
    say(e === null, `${tag}: ${k} ${v0} → ${s2.state.piece!.parameters[k].value} ${e ?? ''}`);
    const d = exp(s2);
    say(w(`${k}${dv > 0 ? '+' : ''}${dv}`, d), `${tag}: ${k}${dv > 0 ? '+' : ''}${dv} export (${d.tcf.design.revision.id}, manufacturing ${d.tcf.manufacturing.status}, renders ${d.tcf.renders.map((x: Obj) => x.status)})`);
  }
  for (const a of sd.state.piece?.ext?.accents ?? []) {
    const s3 = load(text).sd; const n0 = s3.state.parts!.length;
    const e1 = s3.setAccent(a.id, !a.enabled);
    const d = exp(s3);
    say(e1 === null && w(`${a.id}-${a.enabled ? 'off' : 'on'}`, d), `${tag}: ${a.id} ${a.enabled ? 'off' : 'on'} → ${s3.state.parts!.length} parts (was ${n0}); createdParts ${(d.tcf.features.find((x: Obj) => x.id === a.id)?.createdParts ?? []).length} ${e1 ?? ''}`);
    const back = load(JSON.stringify(d));
    say(back.r.ok && back.r.warnings.length === 0, `${tag}: …re-import ${back.r.parts?.length} parts, ${back.r.warnings.length} warnings ${back.r.warnings.slice(0, 2).join(' | ')}`);
    const e2 = back.sd.setAccent(a.id, a.enabled);
    const ids = (s: SketchDoc) => JSON.stringify((s.state.parts ?? []).map((p) => [p.id, p.dimensions]).sort());
    say(e2 === null && ids(back.sd) === ids(load(text).sd), `${tag}: …${a.id} back ${a.enabled ? 'on' : 'off'}: ${back.sd.state.parts!.length} parts, same parts and sizes as the original ${e2 ?? ''}`);
    say(w(`${a.id}-roundtrip`, exp(back.sd)), `${tag}: …round-trip export`);
  }
}
writeFileSync(`${OUT}/files.txt`, out.join('\n') + '\n');
console.log(`\nbench-1b round trip: ${files.length} files, ${out.length} exports in ${OUT}, ${bad} failures`);

/**
 * Bench 1B list, items with no other dedicated test: (a) createdParts first / offFeatureParts fallback / off→re-import→on,
 * (b) tcf-prompt-2 hashes next to tcf-prompt-1, (d) the normal project Save keeps the tcf block, and the next design
 * export after reopening is a new revision with stale renders and cut list. Fixtures only (no tcf-site).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { readImport, tcfPromptHash, tcfPromptProjection, toImportFile } from '../src/importFormat';
import { emptyDocument, parseProject, serializeProject } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();
const TEXT = readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-1b2/exports/bed-stone-throughout.tcf.json'), 'utf8');
const NOW = '2026-10-18T01:00:00-06:00';
const load = (t: string) => { const r = readImport(t); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return { r, sd }; };
const exp = (sd: SketchDoc) => toImportFile(sd.state.parts ?? [], sd.state.piece, { now: NOW }) as Obj;
const ids = (sd: SketchDoc) => (sd.state.parts ?? []).map((p) => p.id).sort().join();
const F = 'stone-side-rails-inset-panel';

// (a) off → export writes the dormant parts into tcf.features[].createdParts (no makerCad block) → re-import → on
{
  const { sd } = load(TEXT); const before = ids(sd);
  ok(sd.setAccent(F, false) === null && !ids(sd).includes('rail-left-inlay'), `(a) ${F} off removes rail-*-inlay`);
  const d = exp(sd); const f = d.tcf.features.find((x: Obj) => x.id === F);
  ok(!d.makerCad && f.enabled === false && f.createdParts.map((p: Obj) => p.id).sort().join() === 'rail-left-inlay,rail-right-inlay' && !!f.createdPartsExt?.['rail-left-inlay'], `(a) tcf export: dormant parts in features[${F}].createdParts (+createdPartsExt), no makerCad.offFeatureParts`);
  const back = load(JSON.stringify(d));
  ok(back.r.ok && back.r.warnings.length === 0 && back.sd.setAccent(F, true) === null && ids(back.sd) === before, '(a) re-import → on restores the same parts from createdParts');
  const on = exp(back.sd);
  ok(!on.tcf.features.find((x: Obj) => x.id === F).createdParts && !on.makerCad, '(a) …next export: no createdParts left, no makerCad block');
  // fallback: createdParts stripped, makerCad.offFeatureParts present → still restorable
  const old = structuredClone(d); const of = old.tcf.features.find((x: Obj) => x.id === F); const cp = of.createdParts; delete of.createdParts; delete of.createdPartsExt;
  old.makerCad = { version: 1, offFeatureParts: { [F]: cp } };
  const fb = load(JSON.stringify(old));
  ok(fb.r.ok && fb.sd.setAccent(F, true) === null && ids(fb.sd) === before, '(a) fallback: makerCad.offFeatureParts restores when createdParts is absent');
  // both present: createdParts wins
  const both = structuredClone(d); both.makerCad = { version: 1, offFeatureParts: { [F]: [{ ...cp[0], id: 'decoy' }] } };
  const bw = load(JSON.stringify(both)); bw.sd.setAccent(F, true);
  ok(ids(bw.sd) === before, '(a) createdParts is read first (offFeatureParts ignored when both are present)');
}

// (b) tcf-prompt-2 alongside tcf-prompt-1
{
  const f = JSON.parse(TEXT);
  const p1 = tcfPromptProjection(f, 'tcf-prompt-1') as Obj, p2 = tcfPromptProjection(f, 'tcf-prompt-2') as Obj;
  ok(p1.features.every((x: Obj) => !('enabled' in x)) && p2.features.every((x: Obj) => typeof x.enabled === 'boolean'), '(b) prompt-2 projection adds features[].enabled; prompt-1 does not');
  const off = structuredClone(f); off.tcf.features.find((x: Obj) => x.id === F).enabled = false;
  ok(tcfPromptHash(off, 'tcf-prompt-1') === tcfPromptHash(f, 'tcf-prompt-1') && tcfPromptHash(off, 'tcf-prompt-2') !== tcfPromptHash(f, 'tcf-prompt-2'), '(b) switching a feature off changes the prompt-2 hash, not the prompt-1 hash');
  // a file declaring tcf-prompt-2 with a render hashed under it reads as current; a prompt-1 hash on it is stale
  const v2 = structuredClone(f); v2.tcf.promptContract = { ...(v2.tcf.promptContract ?? {}), version: 'tcf-prompt-2' };
  const rev = v2.tcf.design?.revision?.id;
  v2.tcf.renders = [{ id: 'r2', status: 'current', revisionId: rev, promptHash: tcfPromptHash(v2, 'tcf-prompt-2'), url: 'https://x/r2.png' },
    { id: 'r1', status: 'current', revisionId: rev, contractVersion: 'tcf-prompt-1', promptHash: tcfPromptHash(v2, 'tcf-prompt-1'), url: 'https://x/r1.png' },
    { id: 'rx', status: 'current', revisionId: rev, promptHash: tcfPromptHash(v2, 'tcf-prompt-1'), url: 'https://x/rx.png' }];
  const r = readImport(JSON.stringify(v2)); const st = Object.fromEntries((r.piece?.ext?.renders ?? []).map((x) => [x.id, x.status]));
  ok(r.ok && st.r2 === 'current' && st.r1 === 'current' && st.rx === 'stale', `(b) renders checked per contract: prompt-2 current, prompt-1 (contractVersion) current, prompt-1 hash under a prompt-2 file stale (${JSON.stringify(st)})`);
  const unk = structuredClone(v2); unk.tcf.promptContract.version = 'tcf-prompt-9';
  ok(readImport(JSON.stringify(unk)).warnings.some((w) => /tcf-prompt-9: not known/.test(w)), '(b) an unknown contract is a visible warning, hashes not verified');
}

// (d) normal Save (project file) keeps the tcf block; the export after reopening is a new revision, renders + cut list stale
{
  const { sd } = load(TEXT); const rev0 = JSON.parse(TEXT).tcf.design.revision.id;
  const w0 = sd.state.piece!.parameters.width.value!;
  ok(sd.setParameter('width', w0 + 20) === null, `(d) edit width ${w0} → ${w0 + 20}`);
  const text = serializeProject(sd.state, { units: 'mm', depthMm: 18, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } } as never, NOW);
  const proj = JSON.parse(text);
  ok(!!proj.piece?.ext?.passthrough && JSON.stringify(proj).includes('"tcf.design"') , '(d) the saved .makercad.json carries the imported piece with its tcf block (passthrough)');
  const re = parseProject(text); const sd2 = new SketchDoc(); sd2.load(re.doc);
  const d = exp(sd2);
  ok(!!d.tcf && d.tcf.design.revision.id !== rev0 && d.tcf.design.revision.parent === rev0, `(d) reopened project → design export: new revision ${d.tcf?.design?.revision?.id} (parent ${d.tcf?.design?.revision?.parent})`);
  ok(d.tcf.renders.length > 0 && d.tcf.renders.every((r: Obj) => r.status !== 'current'), `(d) renders not current (${d.tcf.renders.map((r: Obj) => r.status)})`);
  ok(d.tcf.manufacturing.status === 'stale' || d.tcf.manufacturing.cutList?.derivedFrom !== d.tcf.design.revision.id, `(d) cut list ${d.tcf.manufacturing.status} (derivedFrom ${d.tcf.manufacturing.derivedFrom ?? d.tcf.manufacturing.cutList?.derivedFrom ?? '—'})`);
  ok(d.overall.width === JSON.parse(TEXT).overall.width + 20 || d.parts.find((p: Obj) => p.id === 'rail-head').dimensions.width === JSON.parse(TEXT).parts.find((p: Obj) => p.id === 'rail-head').dimensions.width + 20, '(d) the edit survives Save → reopen → export');
}
// (d) with a current render (dining table): Save → reopen → export makes it stale; a feature switch makes the cut list stale
{
  const T2 = readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-1b2/dining-table-stone.tcf.json'), 'utf8');
  const save = (sd: SketchDoc) => { const sd2 = new SketchDoc(); sd2.load(parseProject(serializeProject(sd.state, { units: 'mm', depthMm: 18, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } } as never, NOW)).doc); return exp(sd2); };
  const a = load(T2).sd; a.setParameter('depth', a.state.piece!.parameters.depth.value! - 20);
  const d = save(a);
  ok(JSON.parse(T2).tcf.renders.some((r: Obj) => r.status === 'current') && d.tcf.renders.every((r: Obj) => r.status === 'stale' || r.status === 'legacy'), `(d) dining table: a current render becomes ${d.tcf.renders.map((r: Obj) => r.status)} after edit → Save → reopen → export`);
  const b = load(T2).sd; const acc = b.state.piece!.ext!.accents![0]; b.setAccent(acc.id, !acc.enabled);
  const e = save(b);
  ok(e.tcf.manufacturing.status === 'stale', `(d) feature ${acc.id} switched → Save → export: cut list ${e.tcf.manufacturing.status}`);
}
// served copies: every bench-1b2 fixture is under public/ (so /examples/bench-1b2/<name> is JSON, not the SPA fallback)
{
  const { readdirSync, existsSync } = await import('node:fs');
  const fx = resolve(repo, 'scripts/fixtures/design-json/bench-1b2');
  const names = [...readdirSync(fx).filter((n) => n.endsWith('.tcf.json')).map((n) => [n, `${fx}/${n}`]), ...readdirSync(`${fx}/exports`).map((n) => [n, `${fx}/exports/${n}`])];
  const miss = names.filter(([n, f]) => { const pub = resolve(repo, 'public/examples/bench-1b2', n); return !existsSync(pub) || readFileSync(pub, 'utf8') !== readFileSync(f, 'utf8'); }).map(([n]) => n);
  ok(!miss.length, `public/examples/bench-1b2 serves all ${names.length} fixtures byte-identical${miss.length ? ` (missing/different: ${miss.join(', ')})` : ''}`);
}
console.log(`\ntcf-1b-items: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

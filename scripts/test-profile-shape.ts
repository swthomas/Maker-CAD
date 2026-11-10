/**
 * maker-cad.import 1.1: bindable profile.shape {kind: rect | rounded-rect, width, height, radius, holes[]}, strictly
 * additive over 1.0; the makerCad.offFeatureParts block (switch a feature back on after a re-import). Uses a local
 * variant of Bench's older dining-table-stone built in memory (scripts/lib/shapeVariant.ts), and Bench's r5 example at
 * scripts/fixtures/design-json/dining-table-stone.shape.tcf.json (copied from tcf-site, which is only read). Writes the width +20 export under os.tmpdir()/mkdtemp for Bench's checker.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { openTempDir } from './lib/sanityOut';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { initCSGNode } from '../src/csgNode';
import { readImport, toImportFile, validateImport, profileExtents, type ImportFile, type PartDef } from '../src/importFormat';
import { partExtRows } from '../src/importFormat/describe';
import { shapePolygon } from '../src/importFormat/shape';
import { partsFromImported } from '../src/fab/fromParts';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { shapeVariant } from './lib/shapeVariant';
import { serializeImportFile } from '../src/importFormat';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rd = (rel: string) => readFileSync(resolve(repo, rel), 'utf8');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
const vOurs = ajv.compile(JSON.parse(rd('docs/import-format.schema.json')));
const ours = (d: unknown) => (vOurs(d) ? 'ok' : (vOurs.errors ?? []).slice(0, 3).map((e) => `${e.instancePath} ${e.message}`).join('; '));
const benchPath = existsSync('/workspace/tcf-site/docs/design-json.schema.json') ? '/workspace/tcf-site/docs/design-json.schema.json' : resolve(repo, 'scripts/fixtures/design-json/bench-draft/design-json.schema.json');
const vBench = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(JSON.parse(readFileSync(benchPath, 'utf8')));
const bench = (d: unknown) => (vBench(d) ? 'ok' : (vBench.errors ?? []).slice(0, 3).map((e) => `${e.instancePath} ${e.message}`).join('; '));
const NOW = '2026-10-17T23:45:00-06:00';
const load = (r: ReturnType<typeof readImport>) => { const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return sd; };
const exp = (sd: SketchDoc) => toImportFile(sd.state.parts ?? [], sd.state.piece, { now: NOW }) as ImportFile & { tcf: Obj; makerCad?: Obj };
const ext = (pts: [number, number][]) => profileExtents(pts);
const near = (a: number, b: number, e = 0.01) => Math.abs(a - b) <= e;

// ——— 1. schema: the sample bind snippet, bind keys, 1.0 still valid ———
{
  const snip = JSON.parse(rd('docs/examples/profile-shape-1.1.json'));
  ok(ours(snip) === 'ok' && validateImport(snip).ok && validateImport(snip).warnings.length === 0, `docs/examples/profile-shape-1.1.json validates (schema: ${ours(snip)}; importer warnings ${validateImport(snip).warnings.length})`);
  for (const k of ['profile.shape.width', 'profile.shape.height', 'profile.shape.radius', 'profile.shape.holes.0.width']) {
    const f = structuredClone(snip); f.parts[0].bind = { [k]: 'width / 2' };
    ok(ours(f) === 'ok' && validateImport(f).ok, `bind key "${k}" accepted`);
  }
  const bad = structuredClone(snip); bad.parts[0].bind = { 'profile.shape.depth': 'width' };
  ok(ours(bad) !== "ok" && validateImport(bad).errors.some((e) => /profile\.shape\.depth|bind/.test(e.path + e.message)), `bind key "profile.shape.depth" refused (${validateImport(bad).errors[0]?.message})`);
  const noShape = structuredClone(snip); delete noShape.parts[0].profile.shape;
  ok(!validateImport(noShape).ok, `binding profile.shape.* on a part without a shape is an error (${validateImport(noShape).errors[0]?.message})`);
  const neg = structuredClone(snip); neg.parts[0].profile.shape.radius = 600;
  ok(!validateImport(neg).ok || validateImport(neg).warnings.length > 0, 'a radius larger than half the short side is reported');
  const v10 = structuredClone(snip); v10.formatVersion = '1.0';
  ok(validateImport(v10).ok && validateImport(v10).warnings.some((w) => /1\.1/.test(w.message)), `formatVersion 1.0 + profile.shape loads with a warning (${validateImport(v10).warnings.map((w) => w.message)})`);
  const r = readImport(JSON.stringify(snip));
  const tf = r.parts![0] as PartDef & { profile: { outer: [number, number][] } };
  ok(r.ok && tf.profile.outer.length === shapePolygon(snip.parts[0].profile.shape).length && near(ext(tf.profile.outer).width, 1830), `the inline 4-point outer is regenerated from the shape (${tf.profile.outer.length} points with fillets)`);
  for (const f of ['docs/examples/dining-chair.json', 'docs/examples/small-table.json']) ok(ours(JSON.parse(rd(f))) === 'ok', `${f} (1.0) valid against the 1.1 schema`);
  const corpus = '/workspace/tcf-site/tmp/cadtest/mc'; // read-only
  if (existsSync(corpus)) {
    const files = readdirSync(corpus).filter((f) => f.endsWith('.json'));
    const bad2 = files.filter((f) => { const d = JSON.parse(readFileSync(`${corpus}/${f}`, 'utf8')); return ours(d) !== 'ok' || !validateImport(d).ok; });
    ok(files.length >= 900 && bad2.length === 0, `Bench corpus: ${files.length} 1.0 exports valid against the 1.1 schema and importer (${bad2.slice(0, 3)})`);
  } else console.log('skip  Bench corpus not on this box');
  const plain = readImport(rd('scripts/fixtures/design-json/bench-draft/dining-table-stone.tcf.json'));
  ok(exp(load(plain)).formatVersion === '1.0', 'a file without 1.1 features is still written as 1.0');
}

// ——— 2. the dining-table-stone variant: top-frame from profile.shape (built in memory) ———
const FIX = 'shapeVariant() (bench-draft dining-table-stone + profile.shape)';
{
  const raw = shapeVariant();
  ok(ours(raw) === 'ok' && bench(raw) === 'ok', `${FIX}: valid against our 1.1 schema and Bench's (${ours(raw)} / ${bench(raw)})`);
  const r = readImport(JSON.stringify(raw));
  ok(r.ok && r.warnings.length === 0 && r.parts!.length === 11, `loads: 11 parts, 0 warnings (${r.warnings.slice(0, 2)})`);
  const sd = load(r);
  const un = exp(sd);
  ok(un.formatVersion === '1.1' && JSON.stringify(un.tcf) === JSON.stringify(raw.tcf), 'unedited export: 1.1, tcf block unchanged');
  const tf0 = (sd.state.parts ?? []).find((p) => p.id === 'top-frame')!;
  ok(partExtRows(tf0, sd.state.piece).find(([k]) => k === 'Profile')![1].some((l) => /profile\.shape rounded-rect 1830 × 915 r6, 1 hole/.test(l)), 'inspector Profile row names the shape');
  const sf = (sd.state.parts ?? []).find((p) => p.id === 'stone-field')!;
  const rows = Object.fromEntries(partExtRows(sf, sd.state.piece));
  console.log(`      Supplier: ${rows.Supplier.join(' | ')}\n      Provenance: ${rows.Provenance.join(' | ')}`);
  ok(/\(.+\)/.test(rows.Supplier[0]) && rows.Supplier.some((l) => /catalog stone:thinslabz\.stone-calacatta-gold · slot /.test(l)), 'inspector Supplier: vendor name (id), catalog entry and slot');
  ok(rows.Provenance.length > 0 && /source |ref |±/.test(rows.Provenance[0]), 'inspector Provenance: precision · source · ref · ±tol shown directly');
  ok(sd.setParameter('width', 1850) === null, 'width 1830 → 1850');
  const tf = (sd.state.parts ?? []).find((p) => p.id === 'top-frame')! as PartDef & { kind: 'extrusion' };
  const o = ext(tf.profile.outer as [number, number][]), h = ext(tf.profile.holes![0] as [number, number][]);
  ok(near(o.width, 1850) && near(o.height, 915) && near(h.width, 1650) && near(h.height, 715), `top-frame outline regenerated: ${o.width.toFixed(1)} × ${o.height.toFixed(1)}, opening ${h.width.toFixed(1)} × ${h.height.toFixed(1)}`);
  const fab = partsFromImported(sd.state).parts.find((p) => p.sources.includes('top-frame'))!;
  const dxf = fab.exactDxf ?? '';
  const xs = [...dxf.matchAll(/\n10\n([-\d.]+)\n/g)].map((m) => +m[1]);
  ok((dxf.match(/\n42\n/g) ?? []).length === 4 && near(Math.max(...xs) - Math.min(...xs), 1850, 0.01), `.exact.dxf follows the shape: 4 true arcs, ${(Math.max(...xs) - Math.min(...xs)).toFixed(1)} mm long`);
  const ed = exp(sd);
  writeFileSync(join(openTempDir('maker-cad-shape-').dir, 'shape-w20.json'), JSON.stringify(ed, null, 2));
  const t = ed.tcf, lib = t.profiles[t.parts['top-frame'].profileId];
  ok(ed.formatVersion === '1.1' && ed.overall!.width === 1850, `export: 1.1, overall.width ${ed.overall!.width}`);
  ok(near(ext(lib.outer).width, 1850) && near(ext(lib.holes[0]).width, 1650) && lib.exact.outer.segments.filter((s: Obj) => s.arc).length === 4, 'tcf library profile follows (outer, holes, exact arcs)');
  const cl = Object.fromEntries((t.manufacturing.cutList as Obj[]).map((c) => [c.id, c]));
  ok(cl['cl-border-long'].finished.lengthMm === 1850 && cl['cl-border-end'].finished.lengthMm === 915 && cl['cl-aprons-long'].finished.lengthMm === 1700 && cl['cl-stone'].finished.lengthMm === 1647 && cl['cl-substrate'].finished.lengthMm === 1650, 'cut list carried: border 1850, aprons 1700, substrate 1650, stone 1647');
  const bfTot = (t.manufacturing.cutList as Obj[]).reduce((a, c) => a + (c.boardFeet ?? 0), 0);
  const oak = (t.manufacturing.bom as Obj[]).find((b) => b.unit === 'bf')!;
  ok(oak.quantity === Math.round(bfTot * 1.3 * 10) / 10 && t.manufacturing.derivedFrom === t.design.revision.id, `BOM ${oak.quantity} bf; derivedFrom = ${t.manufacturing.derivedFrom}`);
  ok(ours(ed) === 'ok' && bench(ed) === 'ok' && validateImport(ed).ok, `width +20 export valid against both schemas (${ours(ed)} / ${bench(ed)})`);
  const back = readImport(JSON.stringify(ed));
  ok(back.ok && back.warnings.length === 0 && near(ext((back.parts!.find((p) => p.id === 'top-frame') as Obj).profile.outer).width, 1850), `re-imports with 0 warnings, top 1850 (${back.warnings.slice(0, 2)})`);
}

// ——— 2b. Bench's dining-table-stone (replaces the old shape fixture): shoulder lengths in the cut list ———
// Bench regenerated docs/examples at 2026-10-19 08:29 MDT (tcf-site cfc469b, Gauge r12 builder: plywood core + laminate,
// tenons shortened: long aprons 1753 + 64, end aprons 788 + 66, 18 parts); the fixture is that byte copy
{
  const P = 'scripts/fixtures/design-json/dining-table-stone.shape.tcf.json', text = rd(P), raw = JSON.parse(text);
  ok(text === readFileSync('/workspace/tcf-site/docs/examples/dining-table-stone.tcf.json', 'utf8') || !existsSync('/workspace/tcf-site/docs/examples/dining-table-stone.tcf.json'), `${P} is Bench's docs/examples/dining-table-stone.tcf.json (byte copy)`);
  ok(ours(raw) === 'ok' && bench(raw) === 'ok', `valid against our schema and Bench's (${ours(raw)} / ${bench(raw)})`);
  const r = readImport(text);
  ok(r.ok && r.warnings.length === 0 && r.parts!.length === 18, `loads: 18 parts, 0 warnings (${r.warnings.slice(0, 2)})`);
  const sd = load(r);
  ok(serializeImportFile(toImportFile(sd.state.parts ?? [], sd.state.piece, { now: NOW }), sd.state.piece) === text, 'unedited export is byte-identical');
  const rows = sd.state.piece!.ext!.cutList!, ap = rows.find((x) => x.sourceId === 'cl-apron')!;
  ok(ap.finished!.length === 1817 && ap.shoulderLength === 1753 && ap.tenonAllowance === 64, `cl-apron: cut length ${ap.finished!.length} = shoulder ${ap.shoulderLength} + tenons ${ap.tenonAllowance}`);
  ok(sd.setParameter('width', (sd.state.piece!.parameters.width.value as number) + 20) === null, 'width +20');
  const ed = exp(sd), cl = Object.fromEntries((ed.tcf.manufacturing.cutList as Obj[]).map((c) => [c.id, c]));
  ok(cl['cl-apron'].finished.lengthMm === 1837 && cl['cl-apron'].shoulderLengthMm === 1773 && cl['cl-apron'].tenonAllowanceMm === 64 && /cut length 1837 = 1773 between shoulders/.test(cl['cl-apron'].notes), `export: cl-apron cut ${cl['cl-apron'].finished.lengthMm} = shoulder ${cl['cl-apron'].shoulderLengthMm} + ${cl['cl-apron'].tenonAllowanceMm} (“${cl['cl-apron'].notes}”)`);
  ok(cl['cl-apron-2'].shoulderLengthMm === 788 && cl['cl-apron-2'].tenonAllowanceMm === 66 && cl['cl-apron-2'].finished.lengthMm === 854, 'the end aprons (depth unchanged) keep 854 = 788 + 66');
  const back = readImport(JSON.stringify(ed));
  ok(back.ok && back.warnings.length === 0 && back.piece!.ext!.cutList!.find((x) => x.sourceId === 'cl-apron')!.shoulderLength === 1773, 're-imports with 0 warnings; shoulder 1773 read back');
}

// ——— 3. feature off → export → re-import → back on ———
{
  const r = readImport(rd('scripts/fixtures/design-json/bench-draft/dining-table-stone.tcf.json'));
  const sd = load(r);
  ok(sd.setAccent('stone-top-inset', false) === null && (sd.state.parts ?? []).length === 9, 'stone accent off: 9 parts');
  const f = exp(sd);
  // a tcf file carries the off parts in Bench's own field, features[].createdParts (Phase 1B); makerCad.offFeatureParts is only for non-tcf files
  const cp = (f.tcf.features as Obj[]).find((x) => x.id === 'stone-top-inset')?.createdParts as Obj[] | undefined;
  ok(!f.makerCad && (cp ?? []).map((p) => p.id).sort().join() === 'stone-field,top-substrate', `export keeps the off parts in tcf.features[stone-top-inset].createdParts (${(cp ?? []).map((p) => p.id)})`);
  ok(ours(f) === 'ok' && validateImport(f).ok, `…valid against our schema (${ours(f)}); Bench's schema: ${bench(f)}`);
  const back = readImport(JSON.stringify(f));
  ok(back.ok && back.warnings.length === 0 && back.parts!.length === 9, `re-imports as 9 parts, 0 warnings (${back.warnings.slice(0, 2)})`);
  const sd2 = load(back);
  ok(sd2.setAccent('stone-top-inset', true) === null && (sd2.state.parts ?? []).length === 11, `switched back on after the re-import: ${(sd2.state.parts ?? []).length} parts`);
  const af = (sd2.state.parts ?? []).find((p) => p.id === 'apron-front') as Obj;
  ok(af.dimensions.height === 102 && af.dimensions.depth === 38, `…aprons back to ${af.dimensions.height} × ${af.dimensions.depth}`);
  const on = exp(sd2);
  ok(!on.makerCad && !(on.tcf.features as Obj[]).find((x) => x.id === 'stone-top-inset')?.createdParts?.length && validateImport(on).ok, '…and the next export has no makerCad block and no createdParts');
  const old = structuredClone(f); for (const x of old.tcf.features as Obj[]) { delete x.createdParts; delete x.createdPartsExt; }
  const sd3 = load(readImport(JSON.stringify(old)));
  const msg = sd3.setAccent('stone-top-inset', true) ?? '';
  ok(/aren't in this file/.test(msg) && /stone-field/.test(msg), `without the block (older export) the switch explains why: ${msg.slice(0, 90)}…`);
}

console.log(`\nprofile-shape: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

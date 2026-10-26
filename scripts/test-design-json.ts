/**
 * Design-JSON workstream: the internal extension model (accents → parameters, fillets, cut list, precision), the
 * isolated extension adapter (exercised with a TEST-ONLY field map until Bench's draft lands), the 1.0 extrusion
 * fixture (public/examples/stone-table-extrusion.json), accent toggling with undo, project round-trip, and the
 * maker-cad.import 1.0 regression corpus (Bench's 926 saved exports, read-only, when present on this box).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { edgeManifold } from '../src/csg';
import { initCSGNode } from '../src/csgNode';
import { EXTENSION_MAPS, cutListOf, effectiveParameters, filletPolygon, precisionOf, profileExtents, readImport, toImportFile, validateImport, type PartDef } from '../src/importFormat';
import { partExtRows } from '../src/importFormat/describe';
import { localGeometry, partBox, partMesh } from '../src/parts3d';
import { emptyDocument, parseProject, serializeProject, type ProjectSettings } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { TEST_MAP } from './fixtures/design-json/test-map';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(resolve(repo, p), 'utf8');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const near = (a: number, b: number, t = 1e-6) => Math.abs(a - b) <= t;
await initCSGNode();

// ——— 1. model helpers ———
{
  const sq: [number, number][] = [[0, 0], [100, 0], [100, 50], [0, 50]];
  const f = filletPolygon(sq, [10, 0, 0, 10], 8);
  ok(f.length === 4 + 2 * 8, `filletPolygon: 2 rounded corners × 9 points + 2 sharp = ${f.length}`);
  const e = profileExtents(f);
  ok(near(e.width, 100) && near(e.height, 50), 'fillets keep the extents');
  const onArc = f.slice(0, 9).every(([x, y]) => near(Math.hypot(x - 10, y - 10), 10, 1e-9));
  ok(onArc, 'corner points lie on an R10 arc about (10, 10)');
  const big = filletPolygon(sq, [999, 999, 999, 999], 4);
  ok(big.every(([x, y]) => x >= -1e-9 && x <= 100 + 1e-9 && y >= -1e-9 && y <= 50 + 1e-9), 'oversized radii are clamped (no self-intersection)');
  ok(filletPolygon(sq, undefined).length === 4, 'no radii → unchanged');
  const params = { railDepth: { value: 102 }, legHeight: { expression: 'railDepth * 2' } };
  const ext = { source: { adapter: 't' }, accents: [{ id: 'a', label: 'Stone', parts: [], enabled: true, drives: { railDepth: { value: 102, offValue: 64 } } }] };
  ok(effectiveParameters(params, ext).railDepth.value === 102, 'accent on → its value');
  ext.accents[0].enabled = false;
  ok(effectiveParameters(params, ext).railDepth.value === 64 && params.railDepth.value === 102, 'accent off → offValue (input untouched)');
  ok(effectiveParameters(params, null) === params, 'no extras → same object');
}

// ——— 2. 1.0 extrusion fixture (what ?import= loads today) ———
const fixture = read('public/examples/stone-table-extrusion.json');
{
  const r = readImport(fixture, { baseUrl: 'http://127.0.0.1:5173/examples/stone-table-extrusion.json' });
  ok(r.ok && r.errors.length === 0 && r.warnings.length === 0, `fixture loads with no errors / warnings (${r.errors.concat(r.warnings).slice(0, 3)})`);
  const parts = r.parts!;
  const ex = parts.filter((p) => p.kind === 'extrusion');
  ok(parts.length === 17 && ex.length === 5, `17 parts, 5 extrusions (${ex.map((p) => p.id)})`);
  for (const p of ex) {
    const g = localGeometry(p);
    const m = edgeManifold(partMesh(p));
    ok(g.getAttribute('position').count > 0 && m.ok, `${p.id}: three geometry + watertight manifold mesh`);
  }
  const box = (id: string) => partBox(parts.find((p) => p.id === id)!);
  ok(near(box('top-frame').max.y, 760, 1e-6) && near(box('top-frame').min.y, 735, 1e-6), 'top frame: y 735…760 (rotated profile: thickness is vertical)');
  ok(near(box('top-frame').max.x - box('top-frame').min.x, 1200, 1e-6) && near(box('top-frame').max.z - box('top-frame').min.z, 700, 1e-6), 'top frame 1200 × 700 footprint');
  ok(near(box('stone-panel').max.y, 760, 1e-6) && near(box('substrate').max.y, box('stone-panel').min.y, 1e-6), 'stone flush with the top; substrate directly under it');
  ok(near(box('leg-fl').max.y, box('top-frame').min.y, 1e-6), 'legs meet the underside of the top');
  const ea = box('apron-left');
  ok(near(ea.max.x - ea.min.x, 20, 1e-6) && near(ea.max.z - ea.min.z, 520, 1e-6) && near(ea.max.y, 735, 1e-6), `end apron (extrusion, rotated Y 90): 20 thick, 520 long, top at 735`);
  const legX = box('leg-fl');
  ok(near(ea.max.x, legX.max.x - 5, 1e-6) || ea.min.x >= legX.min.x - 1e-6, 'end apron sits within the leg line');
  const rows = cutListOf(parts, r.piece!.ext);
  ok(rows.find((x) => x.parts.length === 4 && /leg/.test(x.label))?.qty === 4, `cut list from parts groups the 4 legs (${rows.length} rows)`);
  const sd = new SketchDoc();
  sd.load({ ...emptyDocument(), parts, piece: r.piece });
  ok(sd.setParameter('railDepth', 64) === null && near(partBox(sd.state.parts!.find((p) => p.id === 'apron-front')!).min.y, 735 - 64, 1e-6), 'railDepth 102 → 64: bound aprons follow (1.0 parameters)');
}

// ——— 3. extension block: unmapped (production today) vs. the TEST-ONLY map ———
const extFixture = read('scripts/fixtures/design-json/stone-table.test-ext.json');
{
  ok(EXTENSION_MAPS.length === 1 && EXTENSION_MAPS[0].id === 'tcf.design-2', 'production maps: tcf.design 2 only');
  const r = readImport(extFixture);
  ok(r.ok && r.parts!.length === 17 && r.parts!.every((p) => !p.ext) && !r.piece!.ext, 'unmapped block: the 1.x fields load, extras ignored');
  ok(r.warnings.some((w) => /^x-mill-test: extension block not mapped/.test(w)), `…and the panel says so (${r.warnings.find((w) => /not mapped/.test(w))})`);
  const t = readImport(extFixture, { maps: [TEST_MAP] });
  ok(t.ok, `test map: loads (${t.errors})`);
  const x = t.piece!.ext!;
  ok(x.source.adapter === 'mill-test-map' && x.precision === 'precise', 'source + precision enum mapped (measured → precise)');
  ok(x.materials?.['stone-carrara']?.vendor?.id === 'thinslabz' && x.materials['stone-carrara'].vendor?.productId === 'stone-carrara' && x.materials['stone-carrara'].thicknessMm === 8 && x.materials.walnut.vendor?.id === 'local-yard', 'vendor materials (object and string vendor)');
  ok(!x.materials?.nope && t.warnings.some((w) => /nope/.test(w)), 'material extras for an unknown id → warning, dropped');
  const a = x.accents?.[0];
  ok(a?.id === 'stone-top' && a.parts.length === 3 && a.drives?.railDepth?.offValue === 64 && !a.drives.nosuch, `accent mapped; ghost part + unknown parameter dropped with warnings (${t.warnings.filter((w) => /ghost|nosuch/.test(w)).length})`);
  ok(x.hardware?.[0]?.items?.length === 2 && x.hardware[0].vendor?.sku === 'BG-25', 'hardware kit with items and vendor SKU');
  ok(x.constraints?.[0]?.refs?.[0]?.face === 'top' && x.constraints[0].source === 'bench-rules', 'structured constraint with face refs');
  const P = (id: string) => t.parts!.find((p) => p.id === id)!;
  ok(P('top-frame').ext?.grain?.figure === 'quartersawn' && P('top-frame').ext?.fieldPrecision?.['dimensions.depth'] === 'derived' && P('top-frame').ext?.process?.includes('cnc'), 'part extras from the block’s parts map (grain figure, per-field precision, process)');
  ok(P('apron-left').ext?.precision === 'estimated' && P('glide-fl').ext?.hardwareKit === 'glides' && P('long-stretcher').ext?.cut?.stock === '8/4 walnut', 'part extras from the per-part key');
  ok(P('apron-front').ext?.accents?.includes('stone-top'), 'accent ids are put on their parts');
  const lp = P('apron-left') as Extract<PartDef, { kind: 'extrusion' }>;
  ok(lp.profile.outer.length === 4 + 2 * 8 && near(profileExtents(lp.profile.outer).height, 102, 1e-6), `library profile with R12 corners replaces the inline profile (${lp.profile.outer.length} pts)`);
  ok(edgeManifold(partMesh(lp)).ok, 'filleted extrusion is watertight');
  ok(!t.warnings.some((w) => /x-mill-test: unknown field/.test(w)), 'claimed blocks are not reported as unknown fields');
  ok(precisionOf(P('top-frame'), 'dimensions.depth', x) === 'derived' && precisionOf(P('leg-fl'), undefined, x) === 'precise', 'precision: field → part → piece');
  const rows = partExtRows(P('top-frame'), t.piece);
  ok(rows.find(([k]) => k === 'Grain figure')?.[1][0] === 'local X · quartersawn · book match', `inspector text (${JSON.stringify(rows.find(([k]) => k === 'Grain figure'))})`);
  { const sup = (partExtRows(P('stone-panel'), t.piece).find(([k]) => k === 'Supplier')?.[1] ?? []).join(' | '); ok(/^ThinSlabz\b.*product stone-carrara/.test(sup) && /8 mm stock/.test(sup), `supplier lines for the stone panel (${sup})`); }
  const cut = cutListOf(t.parts!, x);
  ok(cut.some((c) => c.stock === '8/4 walnut'), 'cut list uses the source’s per-part row');

  // accent toggle → dimension change, undo
  const sd = new SketchDoc();
  sd.load({ ...emptyDocument(), parts: t.parts, piece: t.piece });
  const h = () => (sd.state.parts!.find((p) => p.id === 'apron-front')!.dimensions as { height: number }).height;
  ok(h() === 102, 'stone accent on: aprons 102 deep');
  ok(/set by the accent “Stone top”/.test(sd.setParameter('railDepth', 80) ?? ''), 'a parameter an accent drives can’t be typed over while it is on');
  ok(sd.setAccent('stone-top', false) === null && h() === 64 && near(partBox(sd.state.parts!.find((p) => p.id === 'apron-front')!).max.y, 735, 1e-6), 'accent off: aprons 64 deep, still hung from the top');
  ok(sd.setParameter('railDepth', 70) === null && h() === 70, 'accent off: editing the parameter works (and updates the off value)');
  sd.undo(); sd.undo();
  ok(h() === 102 && sd.state.piece!.ext!.accents![0].enabled, 'undo restores the accent and the 102 mm aprons');
  ok(/No accent/.test(sd.setAccent('nope', true) ?? ''), 'unknown accent → message');

  // project round trip + 1.x export
  const settings: ProjectSettings = { units: 'mm', depthMm: 19, extrudeOp: 'new', recliner: { visible: false, leverDeg: 0 } };
  const text = serializeProject({ ...emptyDocument(), parts: t.parts, piece: t.piece }, settings, '2026-10-17T00:00:00Z');
  const back = parseProject(text);
  ok(JSON.stringify(back.doc.piece?.ext) === JSON.stringify(t.piece!.ext) && JSON.stringify(back.doc.parts) === JSON.stringify(t.parts), 'project save → load keeps the extras (piece + parts)');
  const out = toImportFile(t.parts!, t.piece);
  ok(validateImport(out).ok && out.parts.every((p) => !('ext' in p)) && !('ext' in out), 'Export as maker-cad.import stays plain 1.x (extras are not invented on the wire)');
}

// ——— 4. bad extension content never breaks a 1.x load ———
{
  const d = JSON.parse(extFixture);
  d['x-mill-test'].accents = [{ id: 'bad', label: 'x', parts: [], drives: [{ param: 'railDepth', value: -200 }] }, { label: 'no id' }];
  d['x-mill-test'].profiles = [{ id: 'p' }];
  const r = readImport(d, { maps: [TEST_MAP] });
  ok(!r.ok && /accent override makes a dimension ≤ 0/.test(r.errors[0] ?? ''), `an accent that makes a dimension ≤ 0 is refused (${r.errors[0]})`);
  d['x-mill-test'].accents = 'garbage';
  const r2 = readImport(d, { maps: [TEST_MAP] });
  ok(r2.ok && r2.warnings.some((w) => /profile needs an id/.test(w)), 'malformed blocks → warnings, the piece still loads');
}

// ——— 5. Bench's tcf.design 2.0 examples from OUR saved fixtures (the source of truth for these tests):
// bench-draft = the 22:19 drafts (dining-*: arcs, options, history), bench-1b = 23:28 (chair, table-stone),
// bench-1b2 = Phase 1B (00:04; examples + 7 exports). Live tcf-site files are an optional extra check below.
const FIXTURES: [string, string][] = [
  ['table-stone', 'bench-1b/table-stone.tcf.json'], ['chair', 'bench-1b/chair.tcf.json'],
  ['dining-table-stone', 'bench-draft/dining-table-stone.tcf.json'], ['dining-chair', 'bench-draft/dining-chair.tcf.json'],
  ['1b2-dining-table-stone', 'bench-1b2/dining-table-stone.tcf.json'], ['1b2-dining-chair', 'bench-1b2/dining-chair.tcf.json'], ['1b2-coffee-rounded', 'bench-1b2/coffee-table-rounded-stone.shape.tcf.json'],
  ...readdirSync(resolve(repo, 'scripts/fixtures/design-json/bench-1b2/exports')).filter((f) => f.endsWith('.tcf.json')).map((f) => [`1b2-${f.replace(/\.tcf\.json$/, '')}`, `bench-1b2/exports/${f}`] as [string, string]),
];
for (const [name, rel] of FIXTURES) {
  const text = read(`scripts/fixtures/design-json/${rel}`);
  const r = readImport(text, { baseUrl: `http://127.0.0.1:5173/examples/${name}.tcf.json` });
  ok(r.ok && r.warnings.length === 0, `${name}.tcf.json loads; no warnings (${r.warnings.slice(0, 3)})`);
  const x = r.piece!.ext!;
  ok(x.source.adapter === 'tcf.design-2' && x.source.schema === 'tcf.design' && /^2\./.test(x.source.version ?? '') && !!x.revision?.id, `${name}: tcf block read (${x.source.version}, revision ${x.revision?.id})`);
  const ex = r.parts!.filter((p) => p.kind === 'extrusion');
  ok(ex.length >= (name.startsWith('dining-') || name === 'table-stone' ? 1 : 0) && ex.every((p) => edgeManifold(partMesh(p)).ok && p.ext?.profileId && x.profiles?.some((q) => q.id === p.ext!.profileId)), `${name}: extrusions use the profile library and are watertight (${ex.map((p) => p.id)})`);
  ok(Object.values(x.materials ?? {}).length === r.piece!.materials.length, `${name}: every material slot resolved through the catalog`);
  ok((x.cutList?.length ?? 0) > 3 && (x.bom?.length ?? 0) > 3 && (x.assemblies?.length ?? 0) >= 3 && r.parts!.every((p) => p.ext?.role && p.ext.assembly), `${name}: cut list, BOM, assemblies, every part has a role + assembly`);
  const feat = x.accents?.find((a) => a.creates?.length && a.drives && a.enabled);
  if (!feat) { console.log(`skip  ${name}: no enabled feature that creates parts`); continue; }
  const sd = new SketchDoc();
  sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  const n0 = sd.state.parts!.length;
  const driven = Object.entries(feat.drives!).find(([, d]) => d.offValue !== undefined) ?? ['(none with offValue)', {}];
  const bound = r.parts!.find((p) => !feat.creates!.includes(p.id) && Object.values(p.bind ?? {}).some((e) => new RegExp(`\\b${driven[0]}\\b`).test(e)));
  const dimsOf = () => JSON.stringify(sd.state.parts!.find((p) => p.id === bound?.id)?.dimensions);
  const d0 = dimsOf();
  ok(sd.setAccent(feat.id, false) === null && sd.state.parts!.length === n0 - feat.creates!.length && !sd.state.parts!.some((p) => feat.creates!.includes(p.id)), `${name}: “${feat.label}” off removes ${feat.creates} (${n0} → ${sd.state.parts!.length})`);
  ok(!bound || dimsOf() !== d0, `${name}: …and ${driven[0]} → ${(driven[1] as { offValue?: number }).offValue} changes ${bound?.id ?? '(no bound part)'} (${d0} → ${dimsOf()})`);
  ok(sd.setAccent(feat.id, true) === null && sd.state.parts!.length === n0 && dimsOf() === d0 && !sd.state.piece!.ext!.stash, `${name}: back on restores the parts and the sizes`);
  if (name === 'dining-chair') {
    const cr = r.parts!.find((p) => p.id === 'crest-rail')!;
    ok(cr.ext?.provenance?.profile?.precision === 'estimated' && cr.ext.fieldPrecision?.profile === 'estimated', `chair: parts[crest-rail].profile → estimated (${JSON.stringify(cr.ext?.provenance?.profile)})`);
    ok(r.parts!.filter((p) => p.id.startsWith('slat-')).every((p) => p.ext?.provenance?.['']?.ref === 'r-slats-spaced'), 'chair: parts[slat-*] glob → every slat');
    ok(x.parameterMeta?.seatHeight?.provenance?.precision === 'precise' && x.parameterMeta.seatHeight.provenance.source === 'customer' && x.parameterMeta.seatHeight.provenance.toleranceMm === 3, 'chair: parameters.seatHeight precise / customer ±3');
  }
  if (name === 'dining-table-stone') {

    ok(x.materials!['stone-top']?.vendor?.id === 'thinslabz' && x.materials!['stone-top'].vendor?.productId === 'stone-calacatta-gold' && x.materials!['stone-top'].thicknessMm === 8, 'table: ThinSlabz stone-calacatta-gold, 8 mm');
    ok(x.parameterMeta?.railHeight?.provenance?.precision !== undefined && !!x.parameterMeta.railHeight.provenance.source, `table: parameter provenance (railHeight ${JSON.stringify(x.parameterMeta?.railHeight?.provenance)})`);
    const sf = r.parts!.find((p) => p.id === 'stone-field')!;
    ok(!!sf.ext?.provenance?.['']?.source, `table: part provenance (stone-field ${JSON.stringify(sf.ext?.provenance)})`);
    ok(x.hardware?.[0]?.id === 'tabletop-fasteners' && x.hardware[0].items!.length === 2, 'table: hardware kit');
  }
}

// optional, non-fatal: whatever Bench currently has in tcf-site (renames / missing files never fail or crash this run)
{
  const dir = '/workspace/tcf-site/docs/examples';
  let files: string[] = [];
  try { files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []; } catch { files = []; }
  for (const f of files) {
    try { const r = readImport(readFileSync(`${dir}/${f}`, 'utf8')); console.log(`live  tcf-site ${f}: ${r.ok ? `ok, ${r.parts!.length} parts, ${r.warnings.length} warnings` : `NOT OK ${r.errors.slice(0, 2)}`} (informational)`); }
    catch (e) { console.log(`live  tcf-site ${f}: ${(e as Error).message} (informational)`); }
  }
  if (!files.length) console.log('live  no tcf-site examples on this box (informational)');
}

// ——— 6. maker-cad.import 1.0 regression: docs examples, saved Bench exports, and the 926-export corpus ———
{
  for (const f of ['docs/examples/dining-chair.json', 'docs/examples/small-table.json']) ok(readImport(read(f)).ok, `${f} still loads`);
  const dir = resolve(repo, 'scripts/fixtures/design-json/bench-1.0');
  const saved = readdirSync(dir).filter((f) => f.endsWith('.json'));
  const bad = saved.filter((f) => !readImport(readFileSync(resolve(dir, f), 'utf8')).ok);
  ok(saved.length >= 6 && !bad.length, `${saved.length} saved Bench 1.0 exports load (${bad})`);
  const corpus = '/workspace/tcf-site/tmp/cadtest/mc'; // read-only
  if (existsSync(corpus)) {
    const files = readdirSync(corpus).filter((f) => f.endsWith('.json'));
    let fail = 0, ext = 0, parts = 0;
    for (const f of files) {
      const r = readImport(readFileSync(`${corpus}/${f}`, 'utf8'), { baseUrl: 'http://localhost:3000/exports/cad/x.json' });
      if (!r.ok) { fail++; if (fail < 4) console.log('  ', f, r.errors.slice(0, 2)); } else { parts += r.parts!.length; if (r.piece!.ext) ext++; }
    }
    ok(files.length >= 900 && fail === 0 && ext === 0, `Bench corpus: ${files.length} maker-cad.import 1.0 exports, ${fail} failures, ${parts} parts`);
  } else console.log('skip  Bench corpus not on this box');
}

void THREE;
console.log(`\ndesign-json: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

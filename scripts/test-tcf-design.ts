/**
 * Bench's tcf.design 2.0 (final draft, tcf-site/docs/design-json-schema.md): contracts + the importer features built on
 * them: provenance, physical joints, exact profiles (true-arc DXF), revisions/renders, parameter locks, round-trip
 * export, and the single "not mapped" message. Reads tcf-site read-only (live files when present, else the snapshot).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from "node:fs";
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { initCSGNode } from '../src/csgNode';
import { canonicalJson, effectiveParameters, filletPolygon, readImport, tcfPromptHash, tcfPromptProjection, tessellateExact, toImportFile, validateImport, type ImportFile, type PartDef } from '../src/importFormat';
import { physicalJointLines } from '../src/importFormat/describe';
import { sortedDims } from '../src/importFormat/shape';
import { exactArea } from '../src/fab/exactDxf';
import { partsFromImported } from '../src/fab/fromParts';
import { validateFabDXF } from '../src/fab/dxf';
import { canonicalize } from '../src/fab/outline';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// OUR saved fixtures are the source (tcf-site is never required; renames there can't break this run)
const FX = resolve(repo, 'scripts/fixtures/design-json');
const FILES: Record<string, string> = {
  'design-json.schema.json': 'bench-1b2/design-json.schema.json',
  'examples/table-stone.tcf.json': 'bench-1b/table-stone.tcf.json', 'examples/chair.tcf.json': 'bench-1b/chair.tcf.json',
  'examples/dining-table-stone.tcf.json': 'bench-draft/dining-table-stone.tcf.json', 'examples/dining-chair.tcf.json': 'bench-draft/dining-chair.tcf.json',
  'examples/1b2-dining-table-stone.tcf.json': 'bench-1b2/dining-table-stone.tcf.json', 'examples/1b2-dining-chair.tcf.json': 'bench-1b2/dining-chair.tcf.json',
  'examples/1b2-coffee-rounded.tcf.json': 'bench-1b2/coffee-table-rounded-stone.shape.tcf.json', 'examples/1b2-table-metal.tcf.json': 'bench-1b2/exports/table-metal-throughout.tcf.json',
  'examples/1b2-bed-throughout.tcf.json': 'bench-1b2/exports/bed-stone-throughout.tcf.json',
};
const src = (rel: string) => readFileSync(`${FX}/${FILES[rel] ?? rel}`, 'utf8');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const benchSchema = JSON.parse(src('design-json.schema.json'));
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
const vBench = ajv.compile(benchSchema);
const benchOk = (d: unknown) => { const r = vBench(d); return r ? 'ok' : (vBench.errors ?? []).slice(0, 3).map((e) => `${e.instancePath} ${e.message}`).join('; '); };
const NOW = '2026-10-17T23:30:00-06:00';
const load = (sd: SketchDoc, r: ReturnType<typeof readImport>) => sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
const exportOf = (sd: SketchDoc) => toImportFile(sd.state.parts ?? [], sd.state.piece, { now: NOW }) as ImportFile & { tcf: Obj };

for (const name of ['table-stone', 'chair', 'dining-table-stone', 'dining-chair', '1b2-dining-table-stone', '1b2-dining-chair', '1b2-coffee-rounded', '1b2-table-metal', '1b2-bed-throughout']) {
  const text = src(`examples/${name}.tcf.json`);
  const raw = JSON.parse(text) as ImportFile & { tcf: Obj };
  const t = raw.tcf;
  console.log(`— ${name}`);

  // ——— contracts (spec §5–§10) ———
  // Bench's live schema and examples move independently: when Bench's own example fails its live schema, that is reported
  // (BENCH line) and our exports are held to "no new errors" instead of "valid".
  const selfErr = benchOk(raw);
  if (selfErr !== 'ok') console.log(`BENCH ${name}: Bench's 1B schema rejects this earlier example: ${selfErr}`);
  const benchFine = (d: unknown) => benchOk(d) === 'ok' || benchOk(d) === selfErr;
  ok(selfErr === 'ok' || /^dining-/.test(name), // the 22:19 drafts predate the 1B schema (wood-only)
     `${name}: valid against Bench's schema (${selfErr})`);
  let dev = 0;
  for (const p of raw.parts) {
    const pid = t.parts[p.id]?.profileId;
    if (p.kind !== 'extrusion' || !pid) continue;
    const lib = t.profiles[pid], f = filletPolygon(lib.outer, lib.radii, 8);
    if (f.length !== p.profile.outer.length) { dev = Infinity; break; }
    for (let i = 0; i < f.length; i++) dev = Math.max(dev, Math.hypot(f[i][0] - p.profile.outer[i][0], f[i][1] - p.profile.outer[i][1]));
  }
  ok(dev <= 0.01, `${name}: inline 1.0 profile = library profile via filletPolygon within 0.01 mm (max ${dev.toFixed(4)} mm)`);
  const drift = (t.features as Obj[]).filter((f) => f.enabled).flatMap((f) => Object.entries((f.drives ?? {}) as Obj).filter(([k, d]) => (d.value !== undefined ? raw.parameters?.[k]?.value !== d.value : raw.parameters?.[k]?.expression !== d.expression)).map(([k]) => `${f.id}.${k}`));
  ok(drift.length === 0, `${name}: feature-driven parameters already hold their as-designed values in the 1.0 parameters (${drift})`);
  const chain = (raw.materials ?? []).map((m) => { const cid = t.slots[m.id]?.catalogId, c = t.catalog[cid]; return !!c && typeof cid === 'string' && cid.split(':')[0] === c.kind ? '' : m.id; }).filter(Boolean);
  ok(chain.length === 0 && Object.keys(t.slots).every((k) => raw.materials!.some((m) => m.id === k)), `${name}: materials[].id = slot id → tcf.slots[id].catalogId → tcf.catalog["<kind>:<id>"] (${chain})`);
  const arity: Record<string, (r: Obj) => boolean> = {
    symmetric: (r) => r.parts.length >= 2 && !!r.plane, mirror: (r) => r.parts.length === 2 && !!r.plane, 'rests-on': (r) => r.parts.length >= 2, flush: (r) => r.parts.length >= 2,
    'inset-by': (r) => r.parts.length === 2 && (r.value !== undefined || !!r.param), frames: (r) => r.parts.length >= 2, 'equal-spacing': (r) => r.parts.length >= 2,
    centered: (r) => r.parts.length === 2, distance: (r) => r.parts.length === 2 && (r.value !== undefined || !!r.param), equal: (r) => r.parts.length >= 2,
  };
  const ids = new Set(raw.parts.map((p) => p.id));
  const badRel = (t.relations as Obj[]).filter((r) => !r.id || !arity[r.type]?.(r) || !(r.parts as string[]).every((x) => ids.has(x))).map((r) => `${r.id}:${r.type}`);
  ok(badRel.length === 0, `${name}: ${t.relations.length} relations are flat {id, type, parts[], value|param} with the §7 part order/arity (${badRel})`);
  const h = tcfPromptHash(raw), hn = `sha256:${createHash('sha256').update(canonicalJson(tcfPromptProjection(raw))).digest('hex')}`;
  const cur = (t.renders as Obj[]).filter((r) => r.status === 'current');
  ok(h === hn && cur.every((r) => r.promptHash === h && r.revisionId === t.design.revision.id), `${name}: promptHash = sha256(tcf-prompt-1 projection) (${cur.length} current render(s); ${h.slice(0, 19)}…)`);

  // ——— import ———
  const r = readImport(text, { baseUrl: `http://127.0.0.1:5173/examples/${name}.tcf.json` });
  const x = r.piece!.ext!;
  ok(r.ok && r.warnings.length === 0, `${name}: loads with 0 warnings (${r.warnings.slice(0, 2)})`);
  const none = readImport(text, { maps: [] });
  ok(none.ok && none.warnings.length === 1 && /^tcf: extension block \(tcf\.design 2\.0\.0\) not mapped/.test(none.warnings[0]), `${name}: a build without the map gives ONE clear message (${none.warnings})`);
  // provenance
  const provRows = (x.cutList ?? []).filter((c) => c.provenance).length;
  ok(Object.values(x.parameterMeta ?? {}).every((m) => m.provenance) && !!x.provenance?.defaults, `${name}: every parameter has resolved provenance (longest path, then defaults); ${provRows} cut row(s) with their own`);
  // joints
  const nj = (t.manufacturing.joints as Obj[]).length;
  ok(x.joints?.length === nj && x.joints.every((j) => j.parts.length >= 1), `${name}: ${nj} physical joints read (one record per joint)`);
  // exact profiles
  const exs = (x.profiles ?? []).filter((p) => p.exact);
  ok(exs.length === Object.values(t.profiles as Obj).filter((p) => p.exact).length && (exs.length > 0 || !name.startsWith('dining-')), `${name}: exact profiles kept (${exs.map((p) => `${p.id}: ${p.exact!.outer.segs.filter((s) => s.kind === 'arc').length} arcs`)})`);
  for (const p of exs) {
    const lib = filletPolygon(p.outer, p.radii, 64);
    const area = (pts: [number, number][]) => Math.abs(pts.reduce((a, q, i) => { const n = pts[(i + 1) % pts.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0) / 2);
    const ae = area(tessellateExact(p.exact!.outer, 64)), al = p.radii ? area(lib) : area(p.outer);
    ok(Math.abs(ae - al) / al < 0.002, `${name}: ${p.id} exact outer area ${ae.toFixed(0)} ≈ display outline ${al.toFixed(0)} mm²`);
  }
  // fabrication: true-arc DXF beside the polyline DXF
  const sd0 = new SketchDoc(); load(sd0, r);
  const fab = partsFromImported(sd0.state);
  const withExact = fab.parts.filter((p) => p.exactDxf);
  const arcs = withExact.reduce((a, p) => a + (p.exactDxf!.match(/\n42\n/g) ?? []).length, 0);
  const expectArcs = exs.reduce((a, p) => a + p.exact!.outer.segs.filter((s) => s.kind === 'arc').length, 0);
  ok((withExact.length >= 1 || !exs.length) && arcs === expectArcs && withExact.every((p) => validateFabDXF(require_dxf(p)).ok), `${name}: .exact.dxf with ${arcs} bulge arc(s); the polyline DXF still validates`);
  const ea = exs[0] ? exactArea(exs[0].exact!) : 0;
  ok(!exs[0] || ea > 0, `${name}: exact area incl. holes ${ea.toFixed(0)} mm²`);

  // ——— round trip ———
  const sd = new SketchDoc(); load(sd, r);
  const same = exportOf(sd);
  ok(canonicalJson(same.tcf) === canonicalJson(t), `${name}: unedited export carries the tcf block back out unchanged`);
  ok(validateImport(same).ok && benchFine(same), `${name}: …valid against Maker CAD's and Bench's schema (${benchOk(same)})`);
  const again = readImport(JSON.stringify(same));
  ok(again.ok && again.warnings.length === 0 && again.parts!.length === r.parts!.length, `${name}: …and re-imports with 0 warnings`);
  const editable = Object.keys(raw.parameters ?? {}).find((k) => !t.parameters[k]?.ownedBy && raw.parameters![k].value !== undefined && (t.parameters[k]?.editableBy ?? ['maker']).includes('maker') && !t.parameters[k]?.options && ['width', 'seatHeight'].includes(k))!;
  const v0 = raw.parameters![editable].value!;
  ok(sd.setParameter(editable, v0 + 20) === null, `${name}: edit ${editable} ${v0} → ${v0 + 20}`);
  const v1 = sd.state.piece!.parameters[editable].value!; // step may round the +20
  const ed = exportOf(sd);
  const rev = ed.tcf.design.revision;
  ok(rev.id === `${t.design.revision.id}-mc1` && rev.parent === t.design.revision.id && rev.author.kind === 'maker' && rev.createdAt === new Date(NOW).toISOString().replace(/\.\d{3}Z$/, "Z") && rev.createdAt.endsWith("Z") && rev.changes.some((c: Obj) => c.path === `parameters.${editable}.value` && c.from === v0 && c.to === v1), `${name}: edit → new revision ${rev.id} (parent ${rev.parent}) with the change recorded (${rev.summary})`);
  ok(ed.tcf.design.history?.at(-1)?.id === t.design.revision.id && ed.piece.source?.version === rev.id, `${name}: old revision moved to history; piece.source.version = ${ed.piece.source?.version}`);
  // the cut list follows when every changed part's rows can be carried (then derivedFrom = the new revision), else it stays stale
  const rowsFit = (ed.tcf.manufacturing.cutList as Obj[]).every((c) => (c.parts as string[]).every((pid) => { const q = ed.parts.find((x) => x.id === pid); if (!q || t.parts[pid]?.fabricatedAs || c.stock === 'upholstery') return true; const d = sortedDims(q); return c.finished.thicknessMm >= d[2] - 0.01 && c.finished.widthMm >= d[1] - 0.01 && c.finished.lengthMm >= d[0] - 0.01; }));
  ok(((ed.tcf.renders ?? []) as Obj[]).every((x) => x.status !== 'current') && (ed.tcf.manufacturing.derivedFrom === rev.id ? rowsFit : true), `${name}: renders no longer current; cut list ${ed.tcf.manufacturing.derivedFrom === rev.id ? 'carried (derivedFrom = ' + rev.id + ', every row fits its parts)' : 'stale (derivedFrom ' + ed.tcf.manufacturing.derivedFrom + ')'}`);
  ok(ed.tcf.provenance.entries[`parameters.${editable}`]?.source === 'maker', `${name}: the edited number is maker-precise in provenance`);
  ok(benchFine(ed) && validateImport(ed).ok, `${name}: edited export valid against both schemas (${benchOk(ed)})`);
  const back = readImport(JSON.stringify(ed));
  ok(back.ok && back.piece!.ext!.revision!.id === rev.id && (back.piece!.ext!.history?.length ?? 0) === (t.design.history?.length ?? 0) + 1 && (back.piece!.ext!.renders ?? []).every((x) => x.status !== 'current'), `${name}: re-import shows ${rev.id}, ${back.piece!.ext!.history?.length ?? 0} earlier revision(s), no current renders (${back.warnings.slice(0, 2)})`);
  sd.undo?.();
}

// ——— table specifics: accent off → export, locks, joints text, provenance paths ———
{
  const text = src('examples/dining-table-stone.tcf.json');
  const r = readImport(text);
  const sd = new SketchDoc(); load(sd, r);
  ok(/owned by the feature “Stone top inset \(accent\)”/.test(sd.setParameter('railHeight', 95) ?? ''), `ownedBy feature:* locks the parameter (${sd.setParameter('railHeight', 95)})`);
  ok(sd.setAccent('stone-top-inset', false) === null, 'stone accent off');
  const f = exportOf(sd);
  const eff = f.parameters!;
  ok(f.tcf.features[0].enabled === false && eff.railHeight.value === 89 && eff.railThickness.value === 22 && eff.topThickness.value === 32 && !f.parts.some((p) => p.id === 'stone-field'), `export with the accent off: features[].enabled false, base layer 32 mm top / 89 × 22 rails, stone parts absent`);
  ok(f.tcf.design.revision.changes.some((c: Obj) => c.path === '@tcf.features[stone-top-inset].enabled' && c.to === false) && f.tcf.design.revision.changes.some((c: Obj) => c.path === 'parts[stone-field]' && c.to === 'absent'), `…the revision records the feature switch and the removed parts (${f.tcf.design.revision.summary})`);
  ok(validateImport(f).ok, '…valid maker-cad.import');
  console.log(`  (Bench schema on the accent-off export: ${benchOk(f)})`);
  const back = readImport(JSON.stringify(f));
  const af = back.parts?.find((p) => p.id === 'apron-front') as PartDef & { dimensions: Obj };
  ok(back.ok && back.warnings.length === 0 && back.parts!.length === 9 && af.dimensions.height === 89 && af.dimensions.depth === 22, `…re-imports as 9 parts, aprons 89 × 22 (${back.warnings.slice(0, 2)})`);
  const lines = physicalJointLines('apron-front', r.piece!.ext)!;
  ok(lines.length >= 2 && /haunched-tenon \(mortise-tenon\) → leg-fl · male/.test(lines[0]) && /tenon length 45 mm/.test(lines[0]) && /drawbore/.test(lines[0]) && /glue pva/.test(lines[0]), `joints text: ${lines[0]}`);
  const sf = r.parts!.find((p) => p.id === 'stone-field')!;
  ok(sf.ext?.provenance?.['']?.ref === 'feature:stone-top-inset', 'parts[stone-field] provenance');
  void effectiveParameters; void canonicalize;
}

// ——— chair specifics: options / step / editableBy, arc3, history notes ———
{
  const text = src('examples/dining-chair.tcf.json');
  const r = readImport(text);
  const sd = new SketchDoc(); load(sd, r);
  ok(/must be one of 38, 44, 51, 57/.test(sd.setParameter('legSection', 45) ?? ''), `options: legSection 45 refused (${sd.setParameter('legSection', 45)})`);
  ok(sd.setParameter('legSection', 51) === null && sd.state.piece!.parameters.legSection.value === 51, 'options: legSection 51 accepted');
  // typed values apply exactly (Gauge spec 9, round 4); the dormant snap option still rounds to the step
  ok(sd.setParameter('seatHeight', 457.4) === null && sd.state.piece!.parameters.seatHeight.value === 457.4, 'step 1, typed: seatHeight 457.4 stays 457.4');
  ok(sd.setParameter('seatHeight', 457.4, { snap: true }) === null && sd.state.piece!.parameters.seatHeight.value === 457, 'step 1, dormant snap option: seatHeight 457.4 → 457');
  ok(/owned by the feature “Leather slip seat”/.test(sd.setParameter('cushionThickness', 40) ?? ''), 'cushionThickness owned by upholstered-seat');
  const arch = r.piece!.ext!.profiles!.find((p) => p.id === 'crest-arch')!;
  const arc = arch.exact!.outer.segs.find((s) => s.kind === 'arc')!;
  const top = Math.max(...tessellateExact(arch.exact!.outer, 32).map((p) => p[1]));
  ok(arc.kind === 'arc' && !arc.cw && Math.abs(top - 47.5) < 0.01, `arc3 → counter-clockwise arc through the via point (apex y ${top.toFixed(3)})`);
  ok(r.piece!.ext!.renders!.some((x) => x.status === 'current' && x.hashOk === true) && r.piece!.ext!.renders!.some((x) => x.status === 'legacy'), 'renders: current (hash verified) + legacy');
}

function require_dxf(p: { flat?: unknown; bends?: unknown }): string {
  // the standard polyline DXF for the same part
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return flatDxf(p);
}
import { flatPartDXF } from '../src/fab/dxf';
function flatDxf(p: { flat?: unknown }): string { return flatPartDXF(canonicalize(p.flat as Parameters<typeof canonicalize>[0])); }

console.log(`\ntcf-design: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

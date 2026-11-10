/**
 * Bench r5 cut-list fields and docs: finished.lengthMm is the cut length (tenons included) = shoulderLengthMm +
 * tenonAllowanceMm (reader, panel rows, export, dim-audit 8d / 8e); tcf.parts[id].tenonEndOf marks a drawn tenon end
 * with no row of its own; rows from the parts group by size, material and joinery set. docs/import-format.md
 * §Tessellation worked examples = arcSegments.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import { cutListOf } from '../src/importFormat/model';
import { cutRowsOf } from '../src/dimDump';
import { arcSegments } from '../src/tess';
import { auditFile } from './dim-audit.mts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let passes = 0, fails = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (c) passes++; else fails++; };
await initCSGNode();
const CHAIR = resolve(repo, 'scripts/fixtures/design-json/bench-r5/dining-chair.tcf.json');
{
  const r = readImport(readFileSync(CHAIR, 'utf8'));
  ok(r.ok && r.warnings.length === 0, `Bench r5 dining chair reads (${r.warnings.slice(0, 2)})`);
  const ends = r.parts!.filter((p) => (p as { ext?: { tenonEndOf?: string } }).ext?.tenonEndOf);
  ok(ends.length === 4 && ends.every((p) => /^leg-/.test((p as { ext?: { tenonEndOf?: string } }).ext!.tenonEndOf!)), `tenonEndOf read on ${ends.map((p) => `${p.id} → ${(p as { ext?: { tenonEndOf?: string } }).ext!.tenonEndOf}`).join(', ')}`);
  const rows = r.piece!.ext!.cutList!, rail = rows.find((x) => x.sourceId === 'cl-rail-3')!;
  ok(rail.finished!.length === 507 && rail.shoulderLength === 469 && rail.tenonAllowance === 38, `cl-rail-3: cut ${rail.finished!.length} = shoulder ${rail.shoulderLength} + ${rail.tenonAllowance}`);
  const { rows: dr } = cutRowsOf(r.parts!, r.piece!);
  ok(dr.find((x) => x.id === 'cl-rail-3')?.shoulderMm === 469 && dr.find((x) => x.id === 'cl-rail-3')?.tenonAllowanceMm === 38, 'dump cut rows carry shoulderMm / tenonAllowanceMm');
  ok(!dr.some((x) => x.parts.some((id) => id.startsWith('tenon-'))), 'no row covers a drawn tenon end');
  // rows from the parts (no source cut list): tenon ends skipped, grouping by size + material + joinery set
  const piece = structuredClone(r.piece!); delete piece.ext!.cutList;
  const parts = r.parts!.map((p) => ({ ...p, ext: { ...(p as { ext?: object }).ext, cut: undefined } }));
  const fb = cutListOf(parts as never, piece.ext, piece.materials);
  ok(!fb.some((x) => x.parts.some((id) => id.startsWith('tenon-'))) && fb.reduce((n, x) => n + x.qty, 0) === r.parts!.length - 4, `rows from the parts: ${fb.reduce((n, x) => n + x.qty, 0)} pieces, the 4 drawn tenon ends left out`);
  const twin = structuredClone(parts) as typeof parts; const a = twin.find((p) => p.id === 'rail-left')!, b = twin.find((p) => p.id === 'rail-right')!;
  const g1 = cutListOf(twin as never, piece.ext, piece.materials).filter((x) => x.parts.includes('rail-left') && x.parts.includes('rail-right')).length;
  (b as { joinery?: { type: string }[] }).joinery = [...((b as { joinery?: { type: string }[] }).joinery ?? []), { type: 'dowel' } as never];
  const g2 = cutListOf(twin as never, piece.ext, piece.materials).filter((x) => x.parts.includes('rail-left') && x.parts.includes('rail-right')).length;
  void a;
  ok(g1 === 1 && g2 === 0, `equal side rails share a row (${g1}); with a different joinery set they don't (${g2})`);
  const au = await auditFile(CHAIR, 'dining-chair r5');
  ok(au.mm.length === 0 && (au.checks['8e cut length = shoulder + tenons']?.n ?? 0) >= 6 && au.checks['8d row dims = parts'].bad === 0 && au.checks['8a Σqty = parts'].bad === 0, `dim-audit: 8a (tenon ends have no row), 8d (part = shoulder length) and 8e (${au.checks['8e cut length = shoulder + tenons']?.n} rows: cut = shoulder + tenons) all pass; ${au.mm.length} mismatches`);
  // 8e catches an inconsistent row (JSON-side)
  const bad = JSON.parse(readFileSync(CHAIR, 'utf8')); bad.tcf.manufacturing.cutList.find((c: { id: string }) => c.id === 'cl-slat').tenonAllowanceMm = 20;
  const { writeFileSync: wfs } = await import('node:fs');
  const { join } = await import('node:path');
  const { openTempDir } = await import('./lib/sanityOut');
  const dir = openTempDir('maker-cad-bench-').dir;
  const f = join(dir, 'chair-bad-allowance.tcf.json'); wfs(f, JSON.stringify(bad));
  const au2 = await auditFile(f, 'bad allowance');
  ok(au2.mm.some((m) => m.part === 'cl-slat' && m.side === 'json' && /shoulder 294 \+ tenons 20/.test(m.json)), `8e flags lengthMm ≠ shoulder + allowance on cl-slat (JSON-side): ${au2.mm.filter((m) => m.part === 'cl-slat').map((m) => `${m.json} vs ${m.mc}`)}`);
  // a row without shoulderLengthMm: the part plus its drawn tenons
  const ws = JSON.parse(readFileSync(CHAIR, 'utf8'));
  for (const c of ws.tcf.manufacturing.cutList) { delete c.shoulderLengthMm; delete c.tenonAllowanceMm; }
  const f2 = join(dir, 'chair-no-shoulder.tcf.json'); wfs(f2, JSON.stringify(ws));
  const au3 = await auditFile(f2, 'no shoulder');
  ok(au3.mm.some((m) => m.field === 'L × W × T' && /rail-front/.test(m.part)), `without shoulderLengthMm the tenon-inclusive rows show as 8d JSON-side (${au3.mm.filter((m) => m.field === 'L × W × T').length} rows)`);
}
// docs: §Tessellation worked examples = the formula
{
  const doc = readFileSync(resolve(repo, 'docs/import-format.md'), 'utf8');
  const ex: [string, number][] = [['90° corner of R 25 → 8', arcSegments(25, Math.PI / 2, 8)], ['90° corner of R 75 → 11', arcSegments(75, Math.PI / 2, 8)], ['90° corner of R 150 → 16', arcSegments(150, Math.PI / 2, 8)], ['Ø 1200 (R 600) → 124', arcSegments(600, Math.PI * 2, 64)], ['R 1306 over 40° → 32', arcSegments(1306, (40 * Math.PI) / 180, 32)]];
  for (const [t, n] of ex) ok(doc.includes(t) && +t.split('→ ')[1] === n, `docs: “${t}” (arcSegments ${n})`);
  ok(!/R 75 → 8|R 75 or|or R 75 → 8/.test(doc), 'the old “R 25 or R 75 → 8” example is gone');
}
console.log(`\nbench-r5: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

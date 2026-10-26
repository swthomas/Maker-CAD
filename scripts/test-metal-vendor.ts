/** Copper / metal supplier: vivid-copper is the default for copper sheet (no warning), hn-deco-metal / hn-deco accepted as alternates; solid copper bar / rod and other metals → generic (Seth, 2026-10-19). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { readImport } from '../src/importFormat';
import { supplierLines } from '../src/importFormat/describe';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const base = JSON.parse(readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-draft/dining-table-stone.tcf.json'), 'utf8')) as Obj;
const vBench = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(JSON.parse(readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-draft/design-json.schema.json'), 'utf8')));

/** the table with one copper band material whose catalog entry is `entry` */
function withMetal(entry: Obj): Obj {
  const f = structuredClone(base);
  f.materials.push({ id: 'metal-accent', name: 'Copper band', kind: 'metal', color: '#b87333' });
  f.tcf.slots['metal-accent'] = { catalogId: 'metal:copper-band', label: 'Metal accent', customerSelectable: true };
  f.tcf.catalog['metal:copper-band'] = { kind: 'metal', name: 'Copper sheet, antique', alloy: 'copper', form: 'sheet', gauge: 16, ...entry };
  return f;
}
const read = (entry: Obj) => { const r = readImport(JSON.stringify(withMetal(entry))); return { r, m: r.piece?.ext?.materials?.['metal-accent'] }; };

{
  const { r, m } = read({ vendor: 'vivid-copper', productId: 'cu-antique', finish: 'copper-brown' });
  ok(r.ok && r.warnings.length === 0 && m?.vendor?.id === 'vivid-copper' && m.vendor.name === 'Vivid Copper' && !m.vendor.isDefault, `vivid-copper: named Vivid Copper, 0 warnings (${r.warnings.slice(0, 2)})`);
  ok(/^Vivid Copper \(vivid-copper\) · product cu-antique/.test(supplierLines(m!)[0]), `supplier line: ${supplierLines(m!)[0]}`);
}
{
  const { r, m } = read({});
  ok(r.ok && r.warnings.length === 0 && m?.vendor?.id === 'vivid-copper' && m.vendor.isDefault === true, 'metal entry without a vendor → default vivid-copper (marked default), 0 warnings');
  ok(/Vivid Copper \(vivid-copper\) · default supplier/.test(supplierLines(m!)[0]), `…shown as the default (${supplierLines(m!)[0]})`);
}
for (const id of ['hn-deco-metal', 'hn-deco']) {
  const { r, m } = read({ vendor: id, productId: 'copper_sheet' });
  ok(r.ok && r.warnings.length === 0 && m?.vendor?.id === id && m.vendor.name === 'HN Deco Metal', `${id}: accepted as an alternate supplier, named HN Deco Metal, 0 warnings`);
}
{
  const f = withMetal({ vendor: 'vivid-copper', productId: 'cu-antique', aliases: [{ vendor: 'hn-deco-metal', productId: 'copper_sheet', note: 'accepted alternate' }] });
  const r = readImport(JSON.stringify(f));
  const m = r.piece!.ext!.materials!['metal-accent']!;
  ok(r.ok && r.warnings.length === 0 && m.alternates?.[0]?.id === 'hn-deco-metal' && supplierLines(m).some((l) => /^alternate: HN Deco Metal \(hn-deco-metal\) · product copper_sheet/.test(l)), `aliases[] → alternate supplier line (${supplierLines(m).find((l) => l.startsWith('alternate'))})`);
  console.log(`  (Bench schema snapshot on the copper variant: ${vBench(f) ? 'ok' : (vBench.errors ?? []).slice(0, 2).map((e) => `${e.instancePath} ${e.message}`).join('; ')})`);
}
{
  const { m } = read({ vendor: 'shop' });
  ok(m?.vendor?.id === 'shop' && !m.vendor.isDefault, 'an explicit other vendor (shop) is kept as given');
  const wood = readImport(JSON.stringify(base)).piece!.ext!.materials!['wood-primary']!;
  ok(!wood.vendor, 'non-metal materials get no default vendor');
}
// Seth 2026-10-19: Vivid Copper (HN Deco alternate) is for copper SHEET only; solid bar / rod from any generic supplier
{
  for (const form of ['bar', 'rod', 'tube']) {
    const { r, m } = read({ name: `Copper ${form}`, form, gauge: undefined });
    ok(r.ok && m?.vendor?.id === 'generic' && m.vendor.isDefault === true, `copper ${form} without a vendor → generic supplier, not Vivid Copper (${m?.vendor?.id})`);
  }
  const { m: st } = read({ name: 'Blackened steel', alloy: 'steel', form: undefined, gauge: undefined });
  ok(st?.vendor?.id === 'generic', `non-copper metal without a vendor → generic (${st?.vendor?.id})`);
  const { r: rw } = read({ vendor: 'vivid-copper', form: 'bar', gauge: undefined });
  ok(rw.warnings.some((w) => /supplies copper sheet only/.test(w)), `Vivid Copper named for bar stock → a warning (${rw.warnings.find((w) => /sheet only/.test(w))})`);
}
{
  const { fabMetalSupplier } = await import('../src/importFormat/describe');
  const mat = { id: 'cu', name: 'Copper', kind: 'metal' as const, color: '#b87333' };
  const pos = { position: { x: 0, y: 0, z: 0 } };
  const sheet = { id: 's', name: 'Sheet', kind: 'extrusion', dimensions: { depth: 1.5 }, transform: pos, profile: { outer: [[0, 0], [100, 0], [100, 50]] } } as never;
  const leg = { id: 'l', name: 'Leg', kind: 'cylinder', dimensions: { diameter: 30, length: 700 }, transform: pos } as never;
  const band = { id: 'b', name: 'Band', kind: 'box', dimensions: { width: 900, height: 40, depth: 12 }, transform: pos } as never;
  const def = { subkind: 'copper', vendor: { id: 'vivid-copper', name: 'Vivid Copper', isDefault: true } };
  const viv = { subkind: 'copper', vendor: { id: 'vivid-copper', name: 'Vivid Copper' } };
  const shop = { subkind: 'copper bar', vendor: { id: 'shop' } };
  const a = fabMetalSupplier(sheet, mat, def), b = fabMetalSupplier(leg, mat, def), c = fabMetalSupplier(band, mat, def), d = fabMetalSupplier(band, mat, viv), e = fabMetalSupplier(leg, mat, shop);
  ok(a?.form === 'sheet' && /^Vivid Copper.*HN Deco Metal/.test(a.supplier), `1.5 mm copper sheet → Vivid Copper, HN Deco alternate (${a?.supplier})`);
  ok(b?.form === 'rod' && b.supplier === 'any copper rod supplier (generic)', `copper leg (cylinder) → generic rod supplier (${b?.supplier})`);
  ok(c?.form === 'bar' && c.supplier === 'any copper bar supplier (generic)', `12 mm copper band → generic bar supplier (${c?.supplier})`);
  ok(d?.supplier === 'any copper bar supplier (generic)' && /sheet only/.test(d.note ?? ''), `Vivid Copper named on a bar part → generic, noted (${d?.note})`);
  const steelSheet = fabMetalSupplier(sheet, { ...mat, name: 'Steel plate' }, { subkind: 'steel', vendor: { id: 'vivid-copper', name: 'Vivid Copper' } });
  ok(steelSheet?.supplier === 'any sheet supplier (generic)' && /sheet only/.test(steelSheet.note ?? ''), `Vivid Copper named for steel sheet → generic, noted (${steelSheet?.supplier})`);
  ok(e?.supplier === 'shop', `an explicit other vendor (shop) is kept (${e?.supplier})`);
  ok(fabMetalSupplier(leg, { ...mat, kind: 'wood' }, def) === undefined, 'non-metal parts get no supplier line');
}
{
  // Bench's qa-rb1 re-export (Gauge r18): legs, top band and apron inlays are metal:shop.copper-bar.copper-bright
  // (vendor shop, form bar); manifest.csv must carry “stock: bar · supplier: shop” on each, never Vivid Copper
  const { initCSGNode } = await import('../src/csgNode');
  const { emptyDocument } = await import('../src/project');
  const { partsFromImported } = await import('../src/fab/fromParts');
  const { buildFabPackage } = await import('../src/fab/export');
  await initCSGNode();
  const r = readImport(readFileSync(resolve(repo, 'scripts/fixtures/design-json/gauge-r18/qa-rb1-table.tcf.json'), 'utf8'));
  const { parts } = partsFromImported({ ...emptyDocument(), parts: r.parts, piece: r.piece } as never);
  const rows = buildFabPackage('qa-rb1', parts).manifestCsv.split('\n').filter((l) => /copper_bright/.test(l));
  const names = rows.map((l) => l.split(',')[0]);
  ok(rows.length === 6 && ['Leg front left', 'Leg front right', 'Leg back', 'Top metal edge band', 'Apron metal inlay'].every((n) => names.some((x) => x.startsWith(n))), `rb1 re-export: 6 copper manifest rows (legs, band, inlays): ${names.join(' | ')}`);
  ok(rows.every((l) => l.includes('stock: bar · supplier: shop · product copper-bar') && !/Vivid|generic/.test(l)), 'rb1 re-export: every copper row reads “stock: bar · supplier: shop · product copper-bar”');
  ok(!r.warnings.some((w) => /sheet only/.test(w)), 'rb1 re-export: no sheet-only vendor warning');
}
console.log(`\nmetal-vendor: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

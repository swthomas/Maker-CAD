/**
 * Fabrication package: group identical parts, write per-part DXF (flat parts) + STEP + STL, a manifest CSV,
 * a shop README and a zip. Pure (no DOM, no fs): returns a { path → bytes } map, so the browser button and the
 * node script (scripts/export-fab.ts) produce identical packages.
 */
import { zipSync, strToU8 } from 'fflate';
import { meshBBox, soup, type IndexedMesh } from '../csg';
import { toBinarySTL } from '../stl';
import { toSTEP } from '../step';
import { flatPartDXF, validateFabDXF } from './dxf';
import { minLigament, outlineBBox, outlineSignature } from './outline';
import type { FabBend, FabCategory, FabGroup, FabPart } from './types';

export interface FabPackage {
  name: string;
  groups: FabGroup[];
  files: Map<string, Uint8Array>;
  manifestCsv: string;
  readme: string;
  warnings: string[];
  zip: Uint8Array;
}

const FOLDER: Record<FabCategory, string> = { metal: 'metal', wood: 'wood', plastic: 'plastic', hardware: 'hardware', upholstery: 'upholstery', other: 'other' };
export const slugify = (s: string) => s.toLowerCase().replace(/ø/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'part';
const mm = (v: number) => v.toFixed(1);
/** “B1 UP 90° R1.6” (direction seen from the DXF's +Z, i.e. the flat pattern as drawn). */
export const bendNote = (b: FabBend) => `${b.label} ${b.up ? 'UP' : 'DOWN'} ${+b.angle.toFixed(2)}° R${+b.radius.toFixed(2)}`;

export function meshSignature(m: IndexedMesh): string {
  const b = meshBBox(m);
  const d = [0, 1, 2].map((k) => b.max[k] - b.min[k]).sort((x, y) => x - y);
  return `${d.map((x) => x.toFixed(1)).join('x')}|${m.indices.length / 3}`;
}

export function groupParts(parts: FabPart[]): FabGroup[] {
  const groups = new Map<string, FabGroup>();
  for (const p of parts) {
    const geo = (p.flat ? `F${outlineSignature(p.flat)}` : `M${meshSignature(p.mesh)}`) + (p.bends?.length ? `|B${p.bends.map(bendNote).join('/')}` : '');
    const sig = [p.category, p.material, p.thickness?.toFixed(2) ?? '-', p.name, geo].join('|');
    const g = groups.get(sig);
    if (g) { g.qty += p.qty ?? 1; g.sources.push(...p.sources); continue; }
    const b = meshBBox(p.mesh);
    groups.set(sig, { ...p, notes: [...(p.notes ?? [])], sources: [...p.sources], qty: p.qty ?? 1, slug: '', signature: sig, bbox: [0, 1, 2].map((k) => b.max[k] - b.min[k]) as [number, number, number], files: [], warnings: [] });
  }
  // Unique, readable slugs: same name with different geometry gets -2, -3 …
  const used = new Map<string, number>();
  const list = [...groups.values()];
  // Same name, different geometry (e.g. a right-hand rail with an extra bore): label the side where we can.
  const byName = new Map<string, FabGroup[]>();
  for (const g of list) (byName.get(g.name) ?? byName.set(g.name, []).get(g.name)!).push(g);
  for (const gs of byName.values()) {
    if (gs.length < 2) continue;
    for (const g of gs) {
      const side = g.sources.every((s) => /-r(#|\/|$)/.test(s)) ? 'right' : g.sources.every((s) => /-l(#|\/|$)/.test(s)) ? 'left' : '';
      if (side) g.name = `${g.name} (${side})`;
    }
  }
  for (const g of list) {
    const base = slugify(g.name);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    g.slug = n === 1 ? base : `${base}-${n}`;
  }
  return list;
}

/** STL writer for part-local Z-up meshes (toBinarySTL expects three.js Y-up and rotates to Z-up). */
export function stlOfLocal(mesh: IndexedMesh, header: string): Uint8Array {
  return new Uint8Array(toBinarySTL(soup(mesh, (x, y, z) => [x, z, -y]), header));
}

export function buildFabPackage(name: string, parts: FabPart[], opts: { warnings?: string[]; timestamp?: string; sourceNote?: string; approximations?: string[] } = {}): FabPackage {
  const groups = groupParts(parts);
  const files = new Map<string, Uint8Array>();
  const warnings = [...(opts.warnings ?? [])];
  const root = slugify(name);
  const order: FabCategory[] = ['metal', 'wood', 'plastic', 'other', 'hardware', 'upholstery'];
  groups.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.slug.localeCompare(b.slug));
  for (const g of groups) {
    const dir = FOLDER[g.category];
    const stem = g.category === 'hardware' || g.category === 'upholstery'
      ? `${g.slug}_qty${g.qty}`
      : `${g.slug}_${g.material}${g.thickness !== undefined ? `_${mm(g.thickness)}mm` : ''}_qty${g.qty}`;
    if (g.flat) {
      const dxf = flatPartDXF(g.flat, (g.bends ?? []).map((b) => ({ line: b.line, note: bendNote(b) })));
      const chk = validateFabDXF(dxf);
      if (!chk.ok) g.warnings.push(`DXF check: ${chk.errors.join('; ')}`);
      files.set(`${dir}/${stem}.dxf`, strToU8(dxf));
      g.files.push(`${dir}/${stem}.dxf`);
      if (g.exactDxf) { files.set(`${dir}/${stem}.exact.dxf`, strToU8(g.exactDxf)); g.files.push(`${dir}/${stem}.exact.dxf`); }
      const lig = minLigament(g.flat);
      if (g.thickness && g.category !== 'wood' && lig.value < g.thickness) g.warnings.push(`thin web ${lig.value.toFixed(1)} mm (${lig.where}) is under 1 × material thickness (${mm(g.thickness)} mm), the usual laser hole-to-edge guideline — confirm with the shop`);
    }
    files.set(`${dir}/${stem}.step`, strToU8(toSTEP([{ name: g.slug, mesh: g.mesh }], { product: g.slug, fileName: `${stem}.step`, timestamp: opts.timestamp })));
    files.set(`${dir}/${stem}.stl`, stlOfLocal(g.mesh, `Maker CAD part ${g.slug} - mm - Z up`));
    g.files.push(`${dir}/${stem}.step`, `${dir}/${stem}.stl`);
    for (const w of g.warnings) warnings.push(`${g.slug}: ${w}`);
  }
  const q = (v: string | number) => (typeof v === 'number' ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  // bend columns only when a part is bent, so packages without sheet metal (rev 7) keep their exact manifest
  const anyBends = groups.some((g) => g.bends?.length);
  const header = 'part,qty,material,thickness_mm,process,bbox_mm,files,notes' + (anyBends ? ',bends,bend_details' : '');
  const rows = groups.map((g) => {
    const bb = g.flat ? (() => { const b = outlineBBox(g.flat!); return `${mm(b.w)} x ${mm(b.h)} x ${mm(g.thickness!)}`; })() : g.bbox.map(mm).join(' x ');
    const notes = [g.spec, ...(g.notes ?? []), ...g.warnings].filter(Boolean).join(' · ');
    const extra = anyBends ? [g.bends?.length ?? 0, (g.bends ?? []).map((b) => `${bendNote(b)} K${b.kFactor}`).join('; ')] : [];
    return [g.name, g.qty, g.material, g.thickness !== undefined ? mm(g.thickness) : '', g.process ?? '', bb, g.files.join(' '), notes, ...extra].map(q).join(',');
  });
  const manifestCsv = [header, ...rows].join('\n') + '\n';
  const counts = (c: FabCategory) => groups.filter((g) => g.category === c).reduce((s, g) => s + g.qty, 0);
  const kinds = (c: FabCategory) => groups.filter((g) => g.category === c).length;
  const flatMetal = groups.filter((g) => g.category === 'metal' && g.flat);
  const readme = [
    `${name} — fabrication package (Maker CAD)`,
    `Generated ${opts.timestamp ?? new Date().toISOString()}${opts.sourceNote ? ` · ${opts.sourceNote}` : ''}`,
    '',
    'UNITS AND FILES',
    '  All files are 1:1 in millimetres.',
    '  *.dxf  AutoCAD R12 ASCII, $INSUNITS = 4 (mm), single layer CUT. Outer profile = one closed polyline (or a',
    '         circle), holes = circles or closed polylines. No dimensions, text, title block or construction lines.',
    '         Every DXF was checked: exactly one closed outer loop, all holes inside it, no open or crossing',
    '         segments, no duplicate entities.',
    '  *.step ISO 10303-21 AP214, one solid per file, mm (faceted planar B-rep; round holes are 96-sided).',
    '  *.stl  binary STL, mm, Z up.',
    '  File name = <part>_<material>_<thickness>mm_qty<N>. The DXF is ONE part; cut <N> of it.',
    '  manifest.csv lists every part with qty, material, thickness, process, bounding box and files.',
    ...(anyBends ? [
      '  BENT SHEET-METAL PARTS: the DXF is the FLAT PATTERN (bend allowance from the K-factor in the manifest).',
      '         Layer CUT = cut. Layer BEND = bend centre lines (dashed) — DO NOT CUT. Layer BEND_NOTES = labels',
      '         “B1 UP 90° R1.6”: UP = the flange rises toward you with the DXF face up. manifest.csv lists bends',
      '         (count) and bend_details (label, direction, angle, inside radius, K) for each part.',
    ] : []),
    '',
    'CONTENTS',
    `  metal/       ${kinds('metal')} distinct parts, ${counts('metal')} pieces (${flatMetal.length} flat → laser/waterjet DXF)`,
    `  wood/        ${kinds('wood')} distinct parts, ${counts('wood')} pieces (board DXFs = largest face + through holes)`,
    ...(kinds('plastic') ? [`  plastic/     ${kinds('plastic')} distinct parts, ${counts('plastic')} pieces`] : []),
    ...(kinds('other') ? [`  other/       ${kinds('other')} distinct parts, ${counts('other')} pieces (material not set in the model — confirm before cutting)`] : []),
    ...(kinds('hardware') ? [`  hardware/    ${kinds('hardware')} purchased items, ${counts('hardware')} pieces (STEP/STL for reference, no DXF)`] : []),
    ...(kinds('upholstery') ? [`  upholstery/  ${kinds('upholstery')} items (reference meshes)`] : []),
    '',
    'FOR THE SHOP',
    '  - Flat metal: laser (≤ 12.7 mm) or waterjet. Cut holes at the Ø in the DXF; ream bushing bores to a press',
    '    fit if your process leaves taper. Deburr all edges.',
    '  - Wood parts are listed for the wood shop; joinery (tenons, mortises, grooves) is NOT in the DXFs.',
    ...(groups.some((g) => g.notes?.some((n) => n.startsWith('stock: '))) ? [
      '  - Metal suppliers (manifest notes “stock · supplier”): copper SHEET from Vivid Copper (HN Deco Metal is the',
      '    accepted alternate). Solid copper bar, rod and tube (legs, bands, sabots) from any generic supplier.',
    ] : []),
    ...(opts.approximations?.length ? ['', 'APPROXIMATIONS / CHECK BEFORE CUTTING', ...opts.approximations.map((a) => `  - ${a}`)] : []),
    ...(warnings.length ? ['', 'WARNINGS', ...warnings.map((w) => `  - ${w}`)] : []),
    '',
  ].join('\n');
  files.set('manifest.csv', strToU8(manifestCsv));
  files.set('README.txt', strToU8(readme));
  const zipEntries: Record<string, Uint8Array> = {};
  for (const [p, data] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) zipEntries[`${root}/${p}`] = data;
  const zip = zipSync(zipEntries, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') });
  return { name, groups, files, manifestCsv, readme, warnings, zip };
}

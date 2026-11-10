/** One-line texts for the design-JSON extras (piece panel, inspector, fabrication README). Pure. */
import { fmtIn16 } from '../units';
import type { MaterialExt, PartExt, PieceExt, Provenance, VendorRef } from './model';
import { precisionOf, profileExtents, provenanceText, type PhysicalJoint, cutRowShift, SHEET_ONLY_VENDORS } from './model';
import type { MaterialDef, PartDef } from './types';
import { sortedDims } from './shape';

export const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A note that must not sit in a list below the fold: the generator's LOW CONFIDENCE (Gauge r40 #16), a STRUCTURAL WARNING
 * (Gauge r47 #9), or a note it marked as a warning ("⚠ …", "WARNING: …", "CAUTION: …"). */
export const isDesignWarning = (n: string) => /\blow[\s-]+confidence\b/i.test(n) || /^\s*(?:image fit:\s*)?(?:⚠|warning\b|caution\b|structural warning\b)/i.test(n);
/** A note the generator flagged for a person to check, highlighted in the list (Gauge r47 #9): PIECE TYPE, SIZE, CONFLICT,
 * and WOOD TONE (Gauge r49 #9: "Wood tone: the render is darker … — confirm a toned finish or a species change"). */
export const isDesignFlag = (n: string) => /^\s*(?:image fit:\s*)?(?:piece type|size|conflict|wood tone)\b\s*[:(]/i.test(n);
/** The note without the generator's "Image fit: " echo prefix: tcf-site writes each image-fit note twice, once bare and once
 * prefixed (Gauge r47 #9), so this is the key notes are deduplicated on. */
export const noteKey = (n: string) => n.replace(/^\s*(?:image fit:\s*)+/i, '').trim();
/** each note once, where it first appears, worded as its shortest copy (the bare note, not its "Image fit: " echo) */
const uniq = (xs: (string | undefined)[]) => {
  const by = new Map<string, string>();
  for (const x of xs) if (x?.trim()) { const k = noteKey(x), was = by.get(k); if (was === undefined || x.trim().length < was.length) by.set(k, x.trim()); }
  return [...by.values()];
};
/** The piece's design notes for the panel: piece.notes and the design block's own notes (tcf.notes → ext.notes, which
 * were read but never shown before — Gauge r40), each once (an "Image fit: " copy of a note is the same note), in that
 * order. `warnings` go in the banner and are not repeated in `notes` (Gauge r47 #9: LOW CONFIDENCE was shown three times);
 * a warning that is only a part of a longer one is said once, in the longer one. */
export function designNotes(piece: { meta: { notes?: string[] }; ext?: { notes?: string[] } } | null | undefined): { notes: string[]; warnings: string[] } {
  const all = uniq([...(piece?.meta.notes ?? []), ...(piece?.ext?.notes ?? [])]);
  const w = all.filter(isDesignWarning), k = w.map(noteKey);
  const warnings = w.filter((_, i) => !k.some((m, j) => j !== i && m.length > k[i].length && m.includes(k[i])));
  return { notes: all.filter((n) => !isDesignWarning(n)), warnings };
}
/** A part's notes: the part's own (part.notes) and the design block's (tcf.parts[id].notes → ext.notes), each once. */
export const partNotes = (p: { notes?: string[]; ext?: { notes?: string[] } }) => uniq([...(p.notes ?? []), ...(p.ext?.notes ?? [])]);

export function vendorText(v: VendorRef): string {
  return [v.name ?? v.id, v.productId, v.sku ? `SKU ${v.sku}` : ''].filter(Boolean).join(' · ');
}
/** Supplier lines for the inspector: resolved vendor name (id), product, then where it came from (catalog entry, slot). */
export function supplierLines(m: MaterialExt): string[] {
  const v = m.vendor;
  return [
    v ? [`${v.name ?? v.id}${v.name && v.id ? ` (${v.id})` : ''}`, v.productId ? `product ${v.productId}` : '', v.sku ? `SKU ${v.sku}` : '', v.isDefault ? 'default supplier' : ''].filter(Boolean).join(' · ') : 'no vendor given',
    ...(m.alternates ?? []).map((a) => `alternate: ${[`${a.name ?? a.id}${a.name ? ` (${a.id})` : ''}`, a.productId ? `product ${a.productId}` : '', a.note].filter(Boolean).join(' · ')}`),
    [m.catalogId ? `catalog ${m.catalogId}` : '', m.slot ? `slot ${m.slot}` : ''].filter(Boolean).join(' · '),
    [m.subkind, m.thicknessMm ? `${m.thicknessMm} mm stock` : '', m.gauge ? `${m.gauge} ga` : '', m.figure].filter(Boolean).join(' · '),
  ].filter(Boolean);
}
/**
 * Fabrication parts list supplier line for one metal part (Seth's rule, 2026-10-19): copper SHEET from Vivid Copper
 * (HN Deco Metal accepted alternate); solid copper bar / rod / tube (legs, bands, sabots) from any generic supplier.
 * Stock form: the catalog form when it names one other than sheet (bar, rod, tube, casting …); else a cylinder is rod, a flat part ≤ 6.35 mm (1/4 in)
 * thick is sheet (or any part when the catalog says sheet), anything thicker is bar. An explicit vendor other than
 * the sheet-only suppliers is kept as given; a sheet-only supplier named for bar / rod or for a non-copper metal is
 * replaced by a generic one, with a note.
 */
export const SHEET_MAX_MM = 6.35;
export function fabMetalSupplier(p: PartDef, m: MaterialDef | undefined, x: MaterialExt | undefined): { form: string; supplier: string; note?: string } | undefined {
  if (m?.kind !== 'metal') return undefined;
  const [alloy, ...rest] = (x?.subkind ?? '').split(' '), declared = rest.join(' ').toLowerCase() || undefined;
  const copper = /copper|\bcu\b/i.test(alloy && alloy !== 'metal' ? alloy : `${m.name} ${m.finish ?? ''} ${x?.catalogId ?? ''}`); // the alloy decides when given
  const thin = p.kind === 'extrusion' ? p.dimensions.depth : p.kind === 'box' ? Math.min(p.dimensions.width, p.dimensions.height, p.dimensions.depth) : Infinity;
  const form = declared && declared !== 'sheet' ? declared : p.kind === 'cylinder' ? 'rod' : declared === 'sheet' || thin <= SHEET_MAX_MM + 1e-9 ? 'sheet' : 'bar'; // casting, bar, rod … as declared
  const v = x?.vendor, explicit = v && !v.isDefault ? v : undefined, sheetOnly = !!explicit && SHEET_ONLY_VENDORS.includes(explicit.id);
  const named = (r: VendorRef) => `${r.name ?? r.id}${r.name && r.id ? ` (${r.id})` : ''}${r.productId ? ` · product ${r.productId}` : ''}`;
  const only = sheetOnly ? { note: `${explicit!.name ?? explicit!.id} supplies copper sheet only` } : {};
  if (form === 'sheet') {
    if (explicit && !(sheetOnly && !copper)) return { form, supplier: named(explicit) };
    if (explicit) return { form, supplier: 'any sheet supplier (generic)', ...only };
    return copper ? { form, supplier: 'Vivid Copper (vivid-copper) · alternate HN Deco Metal (hn-deco-metal)' } : { form, supplier: 'any sheet supplier (generic)' };
  }
  if (explicit && !sheetOnly) return { form, supplier: named(explicit) };
  return { form, supplier: `any ${copper ? 'copper ' : ''}${form} supplier (generic)`, ...only };
}
/** Provenance spelled out: precision · source · ref · ±tolerance · note. */
export function provenanceLine(p: Provenance): string {
  return [p.precision, p.source ? `source ${p.source}` : '', p.ref ? `ref ${p.ref}` : '', p.toleranceMm !== undefined ? `±${p.toleranceMm} mm` : '', p.note].filter(Boolean).join(' · ');
}
export function materialExtText(m: MaterialExt): string {
  return [m.subkind, m.vendor ? vendorText(m.vendor) : '', m.thicknessMm ? `${m.thicknessMm} mm stock` : '', m.gauge ? `${m.gauge} ga` : '', m.figure, ...(m.notes ?? [])].filter(Boolean).join(' · ');
}

/** Inspector rows for a part's extras: [label, lines]. */
export function partExtRows(p: PartDef & { ext?: PartExt }, piece?: { ext?: PieceExt; materials?: { id: string; name: string }[] } | null): [string, string[]][] {
  const e = p.ext ?? {};
  const pe = piece?.ext;
  const prec = precisionOf(p, undefined, pe);
  const fields = Object.entries(e.fieldPrecision ?? {}).map(([k, v]) => `${k.replace(/^dimensions\./, '')}: ${v}`);
  const mat = p.materialId ? pe?.materials?.[p.materialId] : undefined;
  const accents = (e.accents ?? []).map((id) => pe?.accents?.find((a) => a.id === id)).filter(Boolean).map((a) => `${a!.label}${a!.treatment ? ` (${a!.treatment})` : ''}${a!.enabled ? '' : ' — off'}`);
  const r1 = (n: number) => +n.toFixed(1);
  const prof = p.kind === 'box' ? [`box ${r1(p.dimensions.width)} × ${r1(p.dimensions.height)} × ${r1(p.dimensions.depth)} mm (W × H × D) = ${fmtIn16(p.dimensions.width)} × ${fmtIn16(p.dimensions.height)} × ${fmtIn16(p.dimensions.depth)}, rectangular section ${r1(Math.min(p.dimensions.width, p.dimensions.height, p.dimensions.depth))} mm thick${mat?.thicknessMm ? ` · ${mat.thicknessMm} mm stock` : ''}`]
    : p.kind === 'cylinder' ? [`round Ø${r1(p.dimensions.diameter)} × ${r1(p.dimensions.length)} mm (Ø${fmtIn16(p.dimensions.diameter)} × ${fmtIn16(p.dimensions.length)}) along ${p.dimensions.axis ?? 'y'}`]
    : p.kind === 'extrusion' ? (() => { const x = profileExtents(p.profile.outer); return [`${x.width.toFixed(1)} × ${x.height.toFixed(1)} mm outline × ${p.dimensions.depth} mm (${fmtIn16(x.width)} × ${fmtIn16(x.height)} × ${fmtIn16(p.dimensions.depth)})${e.profileId ? ` · library “${pe?.profiles?.find((q) => q.id === e.profileId)?.label ?? e.profileId}”` : ''}`, ...(p.profile.shape ? [`profile.shape ${p.profile.shape.kind} ${p.profile.shape.width} × ${p.profile.shape.height}${p.profile.shape.radius ? ` r${p.profile.shape.radius}` : ''}${p.profile.shape.holes?.length ? `, ${p.profile.shape.holes.length} hole(s)` : ''} · follows the parameters`] : [])]; })() : [];
  const kit = e.hardwareKit ? pe?.hardware?.find((k) => k.id === e.hardwareKit) : undefined;
  const grain = e.grain ? [[e.grain.axis ? `local ${e.grain.axis.toUpperCase()}` : '', e.grain.figure, e.grain.match ? `${e.grain.match} match` : '', e.grain.notes].filter(Boolean).join(' · ')] : [];
  // the source's cut row was for the imported size: after an edit it follows the part like the panel and the export
  // (model.cutRowShift): "resized · current" with the new size, or "stale" when the row can't follow this edit
  const f = e.cut?.finished, b0 = pe?.passthrough?.baseline?.dims?.[p.id], d0 = sortedDims(p);
  const edited = !!f && !!b0 && d0.some((v, i) => Math.abs(v - b0[i]) > 1e-6);
  const sh = edited ? cutRowShift([f!.length, f!.width, f!.thickness], [b0!], [d0], { fabricated: e.cut!.fabricated, upholstery: e.cut!.stock === 'upholstery' }) : null;
  const untracked = !!sh && !e.cut!.fabricated && d0.some((v, k) => Math.abs(v - b0![k]) > 1e-6 && !sh.tracked.includes(k));
  const next = sh ? [f!.length, f!.width, f!.thickness].map((v, i) => r1(v + sh.delta[i])) : [];
  const resized = edited && !!sh && !untracked && next.every((v) => v > 0);
  const was = f ? `${f.length} × ${f.width} × ${f.thickness}` : '';
  const cut = e.cut ? [`${e.cut.qty}× ${e.cut.label}${f ? ` · ${resized ? `${next[0]} × ${next[1]} × ${next[2]}` : was}` : ''}${e.cut.stock ? ` · ${e.cut.stock}` : ''}`, ...(edited ? [resized ? `resized · current: the imported row said ${was}; Export design JSON writes the new size` : `stale: this edit can't be carried into the row (imported ${was}); Export design JSON marks the cut list stale`] : [])] : [];
  const asm = e.assembly ? pe?.assemblies?.find((a) => a.id === e.assembly)?.name ?? e.assembly : undefined;
  return [
    ['Confidence', e.lowConfidence ? [`LOW CONFIDENCE: the image fit could not confirm this member${e.lowConfidence !== p.id ? ` (${e.lowConfidence})` : ''} — check its size and place before cutting`] : []],
    ['Role', e.role || asm || e.mirrorOf ? [[e.role, asm && `in ${asm}`, e.mirrorOf && `mirror of ${e.mirrorOf}`].filter(Boolean).join(' · ')] : []],
    ['Precision', prec ? [`${e.provenance?.[''] && e.provenance[''].precision === prec ? provenanceText(e.provenance['']) : prec}${fields.length ? ` · ${fields.join(', ')}` : ''}`] : fields],
    ['Provenance', [
      ...(e.provenance?.[''] ? [provenanceLine(e.provenance[''])] : pe?.provenance?.defaults ? [`${provenanceLine(pe.provenance.defaults)} (piece default)`] : []),
      ...Object.entries(e.provenance ?? {}).filter(([k]) => k).map(([k, v]) => `${k.replace(/^dimensions\./, '')}: ${provenanceLine(v)}`),
    ]],
    ['Supplier', mat ? supplierLines(mat) : []],
    ['Accent', accents],
    ['Profile', prof],
    ['Grain figure', grain],
    ['Process', [...(e.process ?? []), ...(e.finish ? [`finish: ${e.finish}`] : [])]],
    ['Cut list', cut],
    ['Pockets', (e.recess ?? []).map((r) => `${r.inlay} · face ${r.face} · ${r.outline.kind === 'ring' ? `Ø${r1(r.outline.width)}` : `${r1(r.outline.width)} × ${r1(r.outline.height)}`} × ${r1(r.depth)} mm deep${r.outline.cx || r.outline.cy ? ` at (${r1(r.outline.cx)}, ${r1(r.outline.cy)})` : ''}${r.bind ? ' · follows the parameters' : ''}`)],
    ['Hardware', kit ? [`${kit.name}${kit.vendor ? ` · ${vendorText(kit.vendor)}` : ''}`] : e.hardwareKit ? [e.hardwareKit] : []],
    ['Shop notes', e.notes ?? []],
  ];
}

const jointParam = (k: string, v: number | string | boolean) => {
  const name = k.replace(/Mm$/, '').replace(/([A-Z])/g, ' $1').toLowerCase();
  return v === true ? name : v === false ? `no ${name}` : `${name} ${v}${/Mm$/.test(k) ? ' mm' : ''}`;
};
/** One line per physical joint the part takes part in (tcf joints); null = the source has none (use the 1.0 joinery). */
export function physicalJointLines(partId: string, ext?: PieceExt | null, mode: 'ui' | 'shop' = 'ui'): string[] | null {
  const js = ext?.joints;
  if (!js?.length) return null;
  return js.filter((j) => j.parts.some((x) => x.part === partId)).map((j: PhysicalJoint) => {
    const me = j.parts.find((x) => x.part === partId)!;
    const other = j.parts.filter((x) => x.part !== partId).map((x) => x.part).join(', ');
    const kit = j.fastener?.kitId ? ext?.hardware?.find((k) => k.id === j.fastener!.kitId)?.name ?? j.fastener.kitId : undefined;
    return [
      `${j.type}${j.makerCadType && j.makerCadType !== j.type ? ` (${j.makerCadType})` : ''}${j.count ? ` ×${j.count}` : ''}${other ? ` → ${other}` : ''}${me.role ? ` · ${me.role}` : ''}${me.face ? ` · ${me.face} face` : ''}`,
      j.params ? Object.entries(j.params).map(([k, v]) => jointParam(k, v)).join(', ') : '',
      j.fastener ? `fastener ${[j.fastener.spec, j.fastener.qty ? `×${j.fastener.qty}` : '', kit ? `kit ${kit}` : ''].filter(Boolean).join(' ')}` : '',
      j.glue ? `glue ${j.glue}` : '',
      mode === 'shop' ? '(not cut in files)' : '',
    ].filter(Boolean).join(' · ');
  });
}

/**
 * The ONLY place that knows wire names for design-JSON extras. Bench owns that schema ("strict superset of
 * maker-cad.import 1.0; extras in an extension block 1.x ignores"). Each supported block is a declarative FieldMap:
 * where the block lives, and which wire key feeds each field of Maker CAD's internal model (./model.ts). Retargeting to
 * a new draft = editing / adding a FieldMap here; nothing else in the app reads wire names.
 *
 * Status (2026-10-17 22:15 MDT): TCF_DESIGN_2 follows Bench's tcf.design 2.0 draft schema (the .md spec had not
 * landed yet). Any other block is reported as "not mapped" and ignored, exactly as a 1.x reader would. The generic
 * machinery is also exercised with a TEST-ONLY map (scripts/fixtures/design-json/test-map.ts).
 */
import type { ImportFile, PartDef, Pt2 } from './types';
import { APPEARANCES } from '../render/materials';
import { PROMPT_CONTRACTS, tcfPromptHash, writeTcf } from './tcfWrite';
import { PRECISIONS, filletPolygon, outlineDeviation, OUTLINE_TOL_MM, profileExtents, type ParameterMeta, type Provenance, type ExactLoop, type ExactProfile, type ExactSeg, type ExtWriteContext, type PhysicalJoint, type RenderInfo, circleCenter3, type AccentDef, type ConstraintExt, type CutListEntry, type HardwareKit, type MaterialExt, type PartExt, type Recess, type PieceExt, type Precision, type ProfileDef, type VendorRef, SHEET_ONLY_VENDORS, SOLID_METAL_FORMS } from './model';

type Obj = Record<string, unknown>;
/** Dot path inside an object ("" = the object itself). */
/**
 * Metal suppliers (Seth, 2026-10-17; sheet-only rule 2026-10-19). Vivid Copper (HN Deco Metal as the accepted
 * alternate) supplies copper SHEET only, and is the default for a copper entry that is sheet or names no form.
 * Solid copper bar, rod and tube (legs, bands, sabots), and any non-copper metal, default to a generic supplier.
 */
export const DEFAULT_METAL_VENDOR = 'vivid-copper';
export const GENERIC_METAL_VENDOR = 'generic';
const VENDOR_NAMES: Record<string, string> = { thinslabz: 'ThinSlabz', 'vivid-copper': 'Vivid Copper', 'hn-deco-metal': 'HN Deco Metal', 'hn-deco': 'HN Deco Metal', generic: 'Any supplier (generic stock)' };
/** the default vendor for a metal catalog entry that names none */
export function defaultMetalVendorFor(alloy: string | undefined, form: string | undefined, text = ''): string {
  const copper = /copper|\bcu\b/i.test(alloy ? alloy : text); // the alloy decides when given
  if (!copper) return GENERIC_METAL_VENDOR;
  return form && SOLID_METAL_FORMS.includes(form.toLowerCase()) ? GENERIC_METAL_VENDOR : DEFAULT_METAL_VENDOR;
}
export const vendorName = (id: string): string | undefined => VENDOR_NAMES[id];

export type Path = string;
/** Field of an internal record ← wire path (relative to the item). Missing keys = not supplied by this schema. */
export type ItemMap<T> = { [K in keyof T]?: Path };

export interface FieldMap {
  /** our id for this mapping, e.g. "tcf-design-draft-1" */
  id: string;
  /** top-level key of the extension block */
  block: Path;
  /** inside the block: schema id / version (informational) */
  schema?: Path; version?: Path;
  piece: { precision?: Path; notes?: Path; profiles?: Path; materials?: Path; accents?: Path; cutList?: Path; hardware?: Path; constraints?: Path; parts?: Path };
  /** per-part extras: either a key ON each 1.0 part (`partKey`) or a map/array in the block keyed by part id (piece.parts) */
  partKey?: Path;
  /** per-material extras: a key ON each 1.0 material, or the block's materials map keyed by material id */
  materialKey?: Path;
  /** enum translation (wire value → ours) */
  precisionValues?: Record<string, Precision>;
  profile: ItemMap<ProfileDef>;
  material: ItemMap<MaterialExt> & { vendor?: Path };
  vendor: ItemMap<VendorRef>;
  accent: ItemMap<AccentDef> & { driveValue?: Path; driveExpression?: Path; driveOffValue?: Path; driveReason?: Path; driveParam?: Path };
  part: ItemMap<PartExt> & { profileId?: Path; cut?: Path };
  cut: ItemMap<CutListEntry> & { length?: Path; width?: Path; thickness?: Path; finished?: Path; rough?: Path };
  kit: ItemMap<HardwareKit>;
  constraint: ItemMap<ConstraintExt>;
  /** schema-specific extras the declarative table can't express (slots → catalog, `creates`, assemblies …) */
  post?: (block: Obj, file: ImportFile, out: ExtResult, warn: (msg: string) => void) => void;
  /** the writer keeps a disabled feature's parts in the block itself (so no makerCad.offFeatureParts) */
  writesDormant?: boolean;
  /** carry the block back out on a 1.x export (gets the verbatim block; returns the block to write). None = dropped on export. */
  write?: (data: unknown, ctx: ExtWriteContext) => unknown;
}

/**
 * Bench's tcf.design 2.x block (draft: /workspace/tcf-site/docs/design-json.schema.json, read 2026-10-17 22:15 MDT;
 * examples dining-table-stone.tcf.json, dining-chair.tcf.json). A tcf.design file is a maker-cad.import 1.x file plus
 * top-level "tcf". Materials: 1.0 materials[].id = slot id → tcf.slots[id].catalogId → tcf.catalog[…].
 */
const FACES = ['+x', '-x', '+y', '-y', '+z', '-z'];
const RECESS_BIND = ['depth', 'outline.width', 'outline.height'];
/** tcf recess[] entries → Recess (bad entries warned and dropped) */
function recessList(v: unknown, where: string, warn: (m: string) => void): Recess[] {
  if (!Array.isArray(v)) { warn(`${where}: not a list (ignored)`); return []; }
  return v.flatMap((x0, i) => {
    const x = (x0 && typeof x0 === 'object' ? x0 : {}) as Obj, ol = (x.outline && typeof x.outline === 'object' ? x.outline : {}) as Obj;
    const n = (k: unknown) => (typeof k === 'number' && Number.isFinite(k) ? k : undefined);
    if (typeof x.inlay !== 'string' || !FACES.includes(String(x.face)) || !(n(x.depth)! > 0) || !(ol.kind === 'rect' || ol.kind === 'ring') || !(n(ol.width)! > 0) || !(n(ol.height)! > 0)) {
      warn(`${where}[${i}]: needs inlay, face (±x/±y/±z), depth > 0 and outline {kind rect|ring, width, height} (ignored)`); return [];
    }
    const bind = x.bind && typeof x.bind === 'object' ? Object.fromEntries(Object.entries(x.bind as Obj).filter(([k, e]) => typeof e === 'string' && (RECESS_BIND.includes(k) || (warn(`${where}[${i}].bind.${k}: only ${RECESS_BIND.join(', ')} bind (ignored)`), false)))) as Record<string, string> : undefined;
    return [{ inlay: x.inlay, face: x.face as Recess['face'], depth: x.depth as number, outline: { kind: ol.kind as 'rect' | 'ring', width: ol.width as number, height: ol.height as number, cx: n(ol.cx) ?? 0, cy: n(ol.cy) ?? 0 }, ...(bind && Object.keys(bind).length ? { bind } : {}) }];
  });
}
/** set while the reader re-reads a file to get the extras of dormant created parts (no recursion) */
let readingDormant = false;
export const TCF_DESIGN_2: FieldMap = {
  id: 'tcf.design-2',
  writesDormant: true,
  block: 'tcf',
  schema: 'format', version: 'formatVersion',
  piece: { precision: 'precision', notes: 'notes', profiles: 'profiles', accents: 'features', cutList: 'manufacturing.cutList', hardware: 'hardware', constraints: 'relations', parts: 'parts' },
  profile: { id: 'id', label: 'label', outer: 'outer', radii: 'radii', holes: 'holes', notes: 'notes' },
  material: {},
  vendor: { id: 'id' },
  accent: { id: 'id', label: 'label', creates: 'creates', materialId: 'slot', kind: 'accent.kind', treatment: 'accent.treatment', parts: 'parts', enabled: 'enabled', drives: 'drives', notes: 'notes', driveParam: 'id', driveValue: 'value', driveExpression: 'expression', driveOffValue: 'offValue', driveReason: 'reason' },
  part: { precision: 'precision', profileId: 'profileId', process: 'process', finish: 'finish', grain: 'grain', hardwareKit: 'hardwareKit', notes: 'notes' },
  cut: { parts: 'parts', label: 'name', qty: 'qty', materialId: 'slot', finished: 'finished', rough: 'rough', precision: 'precision', notes: 'notes', length: 'lengthMm', width: 'widthMm', thickness: 'thicknessMm' },
  kit: { id: 'id', name: 'name', vendor: 'vendor', qty: 'qty', items: 'items', parts: 'parts', notes: 'notes' },
  constraint: { id: 'id', type: 'type', parts: 'parts', refs: 'refs', value: 'value', unit: 'unit', text: 'text', source: 'source' },
  post: (block, file, out, warn) => {
    const o = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
    const catalog = o(block.catalog), slots = o(block.slots), tparts = o(block.parts);
    // dormant created parts of OFF features (§8: features[].createdParts + createdPartsExt), read with their extras by a
    // second pass over a file in which they are live; only their PartExt is kept
    if (!readingDormant) {
      const off = (Array.isArray(block.features) ? (block.features as Obj[]) : []).filter((f) => o(f).enabled === false && Array.isArray(o(f).createdParts) && (o(f).createdParts as unknown[]).length);
      if (off.length) {
        const dormant: Record<string, PartDef[]> = {};
        for (const f of off) {
          const fid = String(f.id);
          const ps = (f.createdParts as unknown[]).filter((p): p is PartDef => !!p && typeof p === 'object' && typeof (p as Obj).id === 'string' && typeof (p as Obj).kind === 'string');
          if (ps.length !== (f.createdParts as unknown[]).length) warn(`tcf.features.${fid}.createdParts: entries without id/kind ignored`);
          const live = new Set(file.parts.map((p) => p.id));
          const clash = ps.filter((p) => live.has(p.id)).map((p) => p.id);
          if (clash.length) warn(`tcf.features.${fid}.createdParts: ${clash.join(', ')} also in parts[] (the live part wins)`);
          const use = ps.filter((p) => !live.has(p.id));
          if (!use.length) continue;
          let ext: Record<string, PartExt> = {};
          readingDormant = true;
          try {
            const fake = { ...file, parts: [...file.parts, ...use], [TCF_DESIGN_2.block]: { ...block, parts: { ...tparts, ...o(f.createdPartsExt) } } } as ImportFile;
            ext = readExtensions(fake, TCF_DESIGN_2).parts;
          } catch { /* extras are optional */ } finally { readingDormant = false; }
          dormant[fid] = use.map((p) => (ext[p.id] ? { ...structuredClone(p), ext: ext[p.id] } : structuredClone(p)));
        }
        if (Object.keys(dormant).length) out.dormant = dormant;
      }
    }
    // materials: slot → catalog entry (vendor ids, thickness, grade / cut / finish)
    const mats: Record<string, MaterialExt> = {};
    for (const m of file.materials ?? []) {
      const slot = o(slots[m.id]);
      const cid = str(slot.catalogId);
      // optional visual look hint (slots.<id>.appearance = a Maker look id): a render choice only, never a material /
      // alloy claim; it wins the name / catalog keyword rules. An unknown id is dropped with a warning (prior behaviour).
      const hint = str(slot.appearance);
      const appearance = hint && APPEARANCES.some((a) => a.id === hint) ? hint : undefined;
      if (hint && !appearance) warn(`tcf.slots.${m.id}.appearance: "${hint}" is not a known look; using the name / catalog rules`);
      if (!cid) { if (appearance) mats[m.id] = { appearance }; continue; }
      const c = o(catalog[cid]);
      if (!Object.keys(c).length) { warn(`tcf.slots.${m.id}: catalog entry “${cid}” not found`); if (appearance) mats[m.id] = { appearance }; continue; }
      const fin = o(c.finish);
      const kind = str(c.kind);
      const subkind = kind === 'stone' ? 'stone-panel' : kind === 'metal' ? [str(c.alloy), str(c.form)].filter(Boolean).join(' ') || 'metal' : kind === 'wood' ? (c.sheetGood || c.grade === 'plywood' ? 'sheet good' : 'solid wood') : kind;
      const notes = [
        str(slot.label) && `slot: ${slot.label}${slot.customerSelectable ? ' (customer choice)' : ''}`,
        str(c.grade) && `grade ${c.grade}`,
        str(c.cut) && c.cut !== 'any' && `${c.cut}-sawn`,
        str(fin.system) && fin.system !== 'none' && [fin.system, str(fin.sheen)].filter(Boolean).join(', '),
        typeof c.finish === 'string' && `finish ${c.finish}`,
        str(c.fume) && c.fume !== 'none' && `${c.fume} fume`,
        str(c.tier) && `${c.tier} stone`,
        c.bookmatch === true && 'bookmatched',
        Array.isArray(slot.alternates) && slot.alternates.length && `alternates: ${(slot.alternates as string[]).map((a) => str(o(catalog[a]).name) ?? a).join(', ')}`,
        ...(strs(c.notes) ?? []),
      ].filter((x): x is string => typeof x === 'string' && !!x);
      if (kind === 'metal' && str(c.vendor) && SHEET_ONLY_VENDORS.includes(String(c.vendor)) && str(c.form) && SOLID_METAL_FORMS.includes(String(c.form).toLowerCase()))
        warn(`tcf.catalog.${cid}: ${vendorName(String(c.vendor))} supplies copper sheet only; ${c.form} stock is listed from a generic supplier in the fabrication parts list`);
      mats[m.id] = clean<MaterialExt>({
        catalogId: cid,
        slot: str(slot.label) ?? m.id,
        subkind,
        vendor: str(c.vendor) ? clean({ id: String(c.vendor), productId: str(c.productId) ?? str(fin.productId), name: vendorName(String(c.vendor)) })
          : kind === 'metal' ? (() => { const id = defaultMetalVendorFor(str(c.alloy), str(c.form), `${str(c.name) ?? ''} ${cid}`); return clean({ id, name: vendorName(id), productId: id === DEFAULT_METAL_VENDOR ? str(c.productId) ?? str(fin.productId) : undefined, isDefault: true }); })() : undefined,
        alternates: Array.isArray(c.aliases) && c.aliases.length ? (c.aliases as Obj[]).filter((x) => str(o(x).vendor)).map((x) => clean({ id: String(x.vendor), name: vendorName(String(x.vendor)), productId: str(x.productId), note: str(x.note) })) : undefined,
        thicknessMm: num(c.thickMm), gauge: num(c.gauge), figure: str(c.cut) && c.cut !== 'any' ? `${c.cut}-sawn` : undefined,
        notes: notes.length ? notes : undefined,
        appearance,
      });
    }
    if (Object.keys(mats).length) out.piece.materials = mats;
    // features: creates / rules; kit productId; relation source enum
    const feats = Array.isArray(block.features) ? (block.features as Obj[]) : [];
    for (const a of out.piece.accents ?? []) {
      const f = o(feats.find((x) => o(x).id === a.id));
      const creates = strs(f.creates);
      if (creates?.length) a.creates = creates;
      const rules = Array.isArray(f.rules) ? (f.rules as Obj[]).map((r) => clean({ ref: String(r.ref ?? ''), requires: String(r.requires ?? ''), satisfied: typeof r.satisfied === 'boolean' ? r.satisfied : undefined })) : [];
      if (rules.length) a.rules = rules;
      if (!a.treatment) a.treatment = str(f.type);
      // slotSwap {parts, slot, offSlot, rule}: parts is always explicit (Bench §8); no "feature parts minus creates" guess
      if (Object.keys(o(f.slotSwap)).length) {
        const sw = o(f.slotSwap), swParts = strs(sw.parts) ?? [];
        if (!swParts.length) warn(`tcf.features.${a.id}.slotSwap.parts is empty (no material swap applied; Bench always lists the swapped parts)`);
        else if (str(sw.slot) && str(sw.offSlot)) a.materialSwap = { parts: swParts, on: String(sw.slot), off: String(sw.offSlot) };
        else warn(`tcf.features.${a.id}.slotSwap: needs slot and offSlot (ignored)`);
      }
      // offState (on files) / onState (off files): the other state's geometry (§8)
      const stKey = a.enabled ? 'offState' : 'onState', wrong = a.enabled ? 'onState' : 'offState';
      if (f[wrong] !== undefined) warn(`tcf.features.${a.id}.${wrong}: the feature is ${a.enabled ? 'on' : 'off'}, so only ${stKey} applies (ignored)`);
      if (f[stKey] !== undefined) {
        const st = o(f[stKey]);
        const defs = (v: unknown, where: string): PartDef[] => (Array.isArray(v) ? v : []).flatMap((p, i) => {
          const x = o(p);
          if (str(x.id) && str(x.kind) && x.dimensions && typeof x.dimensions === 'object' && x.transform && typeof x.transform === 'object') return [structuredClone(x) as unknown as PartDef];
          warn(`tcf.features.${a.id}.${stKey}.${where}[${i}]: not a part def (needs id, kind, dimensions, transform; ignored)`); return [];
        });
        const live = new Set(file.parts.map((p) => p.id)); // (+ other features' dormant created parts: kept, applied once live)
        for (const g of feats) for (const p of Array.isArray(o(g).createdParts) ? (o(g).createdParts as Obj[]) : []) if (str(o(p).id)) live.add(String(o(p).id));
        const parts = defs(st.parts, 'parts').filter((p) => live.has(p.id) || (warn(`tcf.features.${a.id}.${stKey}.parts: ${p.id} is not in parts[] (replace-by-id needs a live part; ignored)`), false));
        const adds = a.enabled ? defs(st.adds, 'adds') : [];
        const removes = (strs(st.removes) ?? []).filter((id) => live.has(id) || (warn(`tcf.features.${a.id}.${stKey}.removes: ${id} is not in parts[] (ignored)`), false));
        a.otherState = { parts, ...(adds.length ? { adds } : {}), removes };
      }
      const cr = o(f.createdRecess);
      if (Object.keys(cr).length) {
        const m: Record<string, Recess[]> = {};
        for (const [host, l] of Object.entries(cr)) { const r = recessList(l, `tcf.features.${a.id}.createdRecess.${host}`, warn); if (r.length) m[host] = r; }
        if (Object.keys(m).length) a.createdRecess = m;
      }
    }
    const hw = o(block.hardware);
    for (const k of out.piece.hardware ?? []) { const pid = str(o(hw[k.id]).productId); if (pid && k.vendor) k.vendor.productId = pid; }
    for (const c of out.piece.constraints ?? []) { const r = (Array.isArray(block.relations) ? (block.relations as Obj[]) : []).find((x) => x.id === c.id); if (r && typeof r.source === 'string') c.source = r.source; if (r && typeof r.param === 'string') c.text = [c.text, `= ${r.param}`].filter(Boolean).join(' '); if (r && typeof r.plane === 'string') c.text = [c.text, `plane ${r.plane}`].filter(Boolean).join(' · '); }
    // parts: role / assembly / mirror, cut-list rows (fabricatedAs), slot ≠ materialId check
    const rows = new Map((out.piece.cutList ?? []).map((r, i) => [str(o((o(block.manufacturing).cutList as Obj[] ?? [])[i]).id) ?? '', r]));
    for (const [id, r] of rows) if (id) r.sourceId = id; // the source row's id (dump / audit: partId → cut row)
    for (const p of file.parts) {
      const t = o(tparts[p.id]);
      if (!Object.keys(t).length) continue;
      const e = (out.parts[p.id] ??= {});
      if (str(t.role)) e.role = String(t.role);
      if (str(t.assembly)) e.assembly = String(t.assembly);
      if (str(t.mirrorOf)) e.mirrorOf = String(t.mirrorOf);
      if (str(t.tenonEndOf)) { if (file.parts.some((q) => q.id === t.tenonEndOf)) e.tenonEndOf = String(t.tenonEndOf); else warn(`tcf.parts.${p.id}: tenonEndOf “${String(t.tenonEndOf)}” is not in parts[] (ignored)`); }
      for (const k of ['turnedEndOf', 'bodyOf'] as const) if (str(t[k])) { if (file.parts.some((q) => q.id === t[k])) e[k] = String(t[k]); else warn(`tcf.parts.${p.id}: ${k} “${String(t[k])}” is not in parts[] (ignored)`); }
      const sleeve = o(o(t.shape).turnedEnd).sleeve; // the leg names the sheet sleeve round its turned-down end
      if (str(sleeve)) { if (file.parts.some((q) => q.id === sleeve)) e.turnedEndSleeve = String(sleeve); else warn(`tcf.parts.${p.id}: shape.turnedEnd.sleeve “${String(sleeve)}” is not in parts[] (ignored)`); }
      const fab = Array.isArray(t.fabricatedAs) ? (t.fabricatedAs as Obj[]) : [];
      const row = fab.length ? rows.get(String(fab[0].cutListId)) : [...rows.values()].find((r) => r.parts.includes(p.id));
      if (row) e.cut = row;
      for (const x of fab) { const fr = rows.get(String(x.cutListId)); if (fr) fr.fabricated = true; }
      if (str(t.slot) && p.materialId && t.slot !== p.materialId) warn(`tcf.parts.${p.id}: slot “${t.slot}” ≠ materialId “${p.materialId}”`);
      if (e.grain && (t.grain as Obj)?.axis === 'none') delete e.grain.axis;
      if (t.recess !== undefined) { const r = recessList(t.recess, `tcf.parts.${p.id}.recess`, warn); if (r.length) e.recess = r; }
    }
    // Gauge r47 #9: tcf.imageFit.lowConfidence lists the image-fit members it could not confirm (member ids: a part's own id,
    // the pair id of its -l / -r sides, or the host its bodies belong to; "piece-type" is the piece's own, said in its notes)
    // and tcf.parts[id].lowConfidence marks one part; both become the part's lowConfidence
    const lc = strs(o(block.imageFit).lowConfidence) ?? [];
    if (lc.length) out.piece.lowConfidence = lc;
    // Gauge r49 #9: the image fit also says it in a note, "<member>: the render does not confirm this brief part (…)"
    // (bsv2: 4 such parts and no imageFit.lowConfidence), so those members are low confidence too
    const unconfirmed = [...(strs(block.notes) ?? []), ...(((file.piece as { notes?: unknown }).notes as string[] | undefined) ?? [])]
      .flatMap((n) => { const m = /^\s*(?:image fit:\s*)?([\w.-]+):\s*the render does not confirm\b/i.exec(String(n)); return m ? [m[1]] : []; });
    for (const m of unconfirmed) if (!lc.includes(m)) lc.push(m);
    for (const p of file.parts) {
      const t = o(tparts[p.id]), e0 = out.parts[p.id];
      const ids = [p.id, e0?.bodyOf, e0?.turnedEndOf, str(t.inlaidIn)].filter((x): x is string => !!x);
      const m = t.lowConfidence === true ? p.id : str(t.lowConfidence) ?? lc.find((m) => ids.some((id) => id === m || id === `${m}-l` || id === `${m}-r`));
      if (m) (out.parts[p.id] ??= {}).lowConfidence = m;
    }
    // cut-list host rows: pockets[] {part, inlay, face, depth, shape, width, height}
    ((o(block.manufacturing).cutList as Obj[] | undefined) ?? []).forEach((c, i) => {
      const row = out.piece.cutList?.[i];
      if (!row || !Array.isArray(o(c).pockets)) return;
      const ps = (o(c).pockets as Obj[]).flatMap((x) => (str(x.part) && str(x.inlay) && num(x.depth) !== undefined ? [{ part: String(x.part), inlay: String(x.inlay), face: String(x.face ?? ''), depth: x.depth as number, shape: String(x.shape ?? 'rect'), width: num(x.width) ?? 0, height: num(x.height) ?? 0 }] : []));
      if (ps.length) row.pockets = ps;
    });
    // stock: lumber 12/4 …
    for (const [i, r] of (out.piece.cutList ?? []).entries()) { const src = o(((o(block.manufacturing).cutList as Obj[]) ?? [])[i]); const nom = str(o(src.rough).nominal); r.stock = [str(src.stock), nom].filter(Boolean).join(' ') || undefined; if (!r.stock) delete r.stock;
      // r5: finished.lengthMm is the cut length (tenons included) = shoulderLengthMm + tenonAllowanceMm
      const sl = num(src.shoulderLengthMm), ta = num(src.tenonAllowanceMm);
      if (sl !== undefined && sl > 0) r.shoulderLength = sl;
      if (ta !== undefined && ta >= 0) r.tenonAllowance = ta; }
    // assemblies, revision, parameter meta, BOM
    const asm = Array.isArray(block.assemblies) ? (block.assemblies as Obj[]).flatMap((a) => (str(a.id) && str(a.name) ? [clean({ id: String(a.id), name: String(a.name), parent: typeof a.parent === 'string' ? a.parent : null, glueUp: num(a.glueUp) })] : [])) : [];
    if (asm.length) out.piece.assemblies = asm;
    const d = o(block.design), rev = o(d.revision);
    if (str(d.piece)?.trim()) out.piece.designPiece = String(d.piece).trim();
    if (Object.keys(rev).length) out.piece.revision = clean({ id: str(rev.id), parent: typeof rev.parent === 'string' ? rev.parent : null, status: str(d.status), summary: str(rev.summary), createdAt: str(rev.createdAt), author: [str(o(rev.author).kind), str(o(rev.author).name)].filter(Boolean).join(' ') || undefined });
    const pm: Record<string, ParameterMeta> = {};
    for (const [k, v] of Object.entries(o(block.parameters))) {
      if (!(k in (file.parameters ?? {}))) { warn(`tcf.parameters.${k}: not in parameters (ignored)`); continue; }
      const m = o(v);
      pm[k] = clean({ group: str(m.group), step: num(m.step), default: num(m.default), editableBy: strs(m.editableBy), ownedBy: str(m.ownedBy), options: Array.isArray(m.options) ? (m.options as number[]).filter((x) => typeof x === 'number') : undefined });
    }
    // provenance: longest matching path wins, then defaults (Bench §4). Paths: parameters.<name>, parts[<id|prefix*>](.<field>)
    const prov = o(block.provenance), entries = Object.entries(o(prov.entries));
    const asProv = (v: unknown): Provenance | undefined => {
      const x = o(v);
      const pr = str(x.precision);
      if (pr && !PRECISIONS.includes(pr as Precision)) warn(`tcf.provenance: precision “${pr}” not understood (ignored)`);
      const r = clean<Provenance>({ precision: pr && PRECISIONS.includes(pr as Precision) ? (pr as Precision) : undefined, source: str(x.source), ref: str(x.ref), toleranceMm: num(x.toleranceMm), note: str(x.note) });
      return Object.keys(r).length ? r : undefined;
    };
    const defaults = asProv(prov.defaults);
    const partSel = (k: string) => /^parts\[([^\]]+)\](?:\.(.+))?$/.exec(k);
    const idMatches = (sel: string, id: string) => (sel.endsWith('*') ? id.startsWith(sel.slice(0, -1)) : sel === id);
    const lookup = (path: string) => { let best: [string, unknown] | undefined; for (const e of entries) if ((path === e[0] || path.startsWith(`${e[0]}.`)) && (!best || e[0].length > best[0].length)) best = e; return best ? asProv(best[1]) : undefined; };
    for (const [k] of Object.entries(file.parameters ?? {})) {
      const pv = lookup(`parameters.${k}`) ?? (entries.length || defaults ? defaults : undefined);
      if (pv) (pm[k] ??= {}).provenance = pv;
    }
    for (const p of file.parts) {
      const hits = entries.filter(([k]) => { const m = partSel(k); return m && idMatches(m[1], p.id); });
      if (!hits.length && !defaults) continue;
      const rec: Record<string, Provenance> = {};
      const whole = hits.filter(([k]) => !partSel(k)![2]).sort((a, b) => b[0].length - a[0].length)[0];
      const wp = whole ? asProv(whole[1]) : defaults;
      if (wp) rec[''] = wp;
      for (const [k, v] of hits.sort((a, b) => a[0].length - b[0].length)) { const f = partSel(k)![2]; const pv = f ? asProv(v) : undefined; if (f && pv) rec[f] = pv; }
      if (!Object.keys(rec).length) continue;
      const e = (out.parts[p.id] ??= {});
      e.provenance = rec;
      if (!e.precision && rec['']?.precision) e.precision = rec[''].precision;
      for (const [f, pv] of Object.entries(rec)) if (f && pv.precision) (e.fieldPrecision ??= {})[f] = pv.precision;
    }
    for (const [k] of entries) if (!/^(overall|piece|parameters\.|parts\[|@tcf\.|materials)/.test(k)) warn(`tcf.provenance.entries: path “${k}” not understood (ignored)`);
    if (Object.keys(pm).length) out.piece.parameterMeta = pm;
    const bom = (Array.isArray(o(block.manufacturing).bom) ? (o(block.manufacturing).bom as Obj[]) : []).flatMap((b) => (str(b.id) && str(b.description) ? [clean({ id: String(b.id), description: String(b.description), quantity: num(b.quantity), unit: str(b.unit), materialId: str(b.slot), notes: (strs(b.notes) ?? []).join(' · ') || undefined })] : []));
    if (bom.length) out.piece.bom = bom;
    // revision customer notes + history (§2)
    if (out.piece.revision) { const cn = strs(rev.customerNotes); if (cn?.length) out.piece.revision.customerNotes = cn; }
    const hist = (Array.isArray(d.history) ? (d.history as Obj[]) : []).map((h) => clean({ id: str(h.id), parent: typeof h.parent === 'string' ? h.parent : null, summary: str(h.summary), createdAt: str(h.createdAt), author: [str(o(h.author).kind), str(o(h.author).name)].filter(Boolean).join(' ') || undefined, customerNotes: strs(h.customerNotes) }));
    if (hist.length) out.piece.history = hist;
    // exact profiles (§5): lines, arcs, arc3 → line / arc (centre computed); circle holes
    const pt = (v: unknown): Pt2 | undefined => (Array.isArray(v) && v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : undefined);
    const loop = (v: unknown, where: string): ExactLoop | undefined => {
      const l = o(v), start = pt(l.start);
      if (!start || !Array.isArray(l.segments)) { warn(`${where}: exact loop needs start + segments (ignored)`); return undefined; }
      const segs: ExactSeg[] = [];
      let cur = start;
      for (const [i, sg] of (l.segments as Obj[]).entries()) {
        const x = o(sg);
        if (pt(x.line)) { segs.push({ kind: 'line', to: pt(x.line)! }); cur = pt(x.line)!; continue; }
        const a = o(x.arc), a3 = o(x.arc3);
        if (pt(a.to) && pt(a.center)) { segs.push(clean({ kind: 'arc' as const, to: pt(a.to)!, center: pt(a.center)!, cw: a.cw === true ? true : undefined })); cur = pt(a.to)!; continue; }
        if (pt(a3.via) && pt(a3.to)) {
          const via = pt(a3.via)!, to = pt(a3.to)!, c = circleCenter3(cur, via, to);
          if (!c) { segs.push({ kind: 'line', to }); warn(`${where}.segments[${i}]: arc3 points are collinear (read as a line)`); }
          else segs.push(clean({ kind: 'arc' as const, to, center: c, cw: (via[0] - cur[0]) * (to[1] - cur[1]) - (via[1] - cur[1]) * (to[0] - cur[0]) < 0 ? true : undefined }));
          cur = to; continue;
        }
        warn(`${where}.segments[${i}]: segment not understood (exact profile ignored)`);
        return undefined;
      }
      return { start, segs };
    };
    const tprofiles = o(block.profiles);
    for (const pd of out.piece.profiles ?? []) {
      const ex = o(o(tprofiles[pd.id]).exact);
      if (!Object.keys(ex).length) continue;
      const outer = loop(ex.outer, `tcf.profiles.${pd.id}.exact.outer`);
      if (!outer) continue;
      const holes = (Array.isArray(ex.holes) ? (ex.holes as Obj[]) : []).flatMap((h, i): NonNullable<ExactProfile['holes']> => {
        const c = o(h.circle);
        if (num(c.cx) !== undefined && num(c.cy) !== undefined && num(c.diameter)) return [{ circle: { cx: c.cx as number, cy: c.cy as number, diameter: c.diameter as number } }];
        const l = loop(h, `tcf.profiles.${pd.id}.exact.holes[${i}]`);
        return l ? [l] : [];
      });
      pd.exact = { outer, ...(holes.length ? { holes } : {}) };
    }
    // joints (§9): one record per physical joint
    const joints: PhysicalJoint[] = [];
    const pids = new Set(file.parts.map((p) => p.id));
    const featOff = new Set(feats.filter((f) => o(f).enabled === false).flatMap((f) => strs(o(f).creates) ?? []));
    for (const [i, j] of (Array.isArray(o(block.manufacturing).joints) ? (o(block.manufacturing).joints as Obj[]) : []).entries()) {
      const jp = (Array.isArray(j.parts) ? (j.parts as Obj[]) : []).flatMap((x) => (str(x.part) ? [clean({ part: String(x.part), role: str(x.role), face: str(x.face) })] : []));
      if (!str(j.type) || jp.length < 1) { warn(`tcf.manufacturing.joints[${i}]: needs a type and parts (ignored)`); continue; }
      const missing = jp.filter((x) => !pids.has(x.part)).map((x) => x.part);
      if (missing.some((m) => !featOff.has(m))) warn(`tcf.manufacturing.joints[${i}](${String(j.id)}): parts ${missing.join(', ')} not in parts[]`);
      const prm = Object.fromEntries(Object.entries(o(j.params)).filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))) as Record<string, number | string | boolean>;
      const fz = o(j.fastener);
      joints.push(clean<PhysicalJoint>({ id: str(j.id) ?? `joint-${i + 1}`, type: String(j.type), makerCadType: str(j.makerCadType), parts: jp, count: num(j.count), params: Object.keys(prm).length ? prm : undefined, fastener: Object.keys(fz).length ? clean({ kitId: str(fz.kitId), spec: str(fz.spec), qty: num(fz.qty) }) : undefined, glue: str(j.glue), notes: strs(j.notes) }));
    }
    if (joints.length) out.piece.joints = joints;
    // renders (§10): status as sent; `current` is re-checked against the tcf-prompt-1 hash
    const rs = Array.isArray(block.renders) ? (block.renders as Obj[]) : [];
    if (rs.length) {
      // each render is checked against the contract it was made under (render.contractVersion, else the file's)
      const hashes = new Map<string, string | undefined>();
      const hashFor = (c: string | undefined) => { const k = c ?? ''; if (!hashes.has(k)) { let h: string | undefined; try { h = tcfPromptHash(file as ImportFile & { tcf?: unknown }, c); } catch { /* projection needs slots/catalog/features */ } hashes.set(k, h); } return hashes.get(k); };
      const fileContract = str(o(block.promptContract).version);
      if (fileContract && !PROMPT_CONTRACTS.includes(fileContract as never)) warn(`tcf.promptContract.version ${fileContract}: not known to this Maker CAD (knows ${PROMPT_CONTRACTS.join(', ')}); render hashes not verified`);
      out.piece.renders = rs.flatMap((r) => {
        const st = r.status === 'current' || r.status === 'stale' || r.status === 'legacy' ? r.status : undefined;
        if (!str(r.id) || !st) return [];
        const rc = str(r.contractVersion) ?? fileContract;
        const known = !rc || PROMPT_CONTRACTS.includes(rc as never);
        const ok = st === 'current' && known ? r.revisionId === out.piece.revision?.id && r.promptHash === hashFor(rc) : undefined;
        if (ok === false) warn(`tcf.renders.${String(r.id)}: marked current but its revision / promptHash don't match this design (shown as stale)`);
        return [clean<RenderInfo>({ id: String(r.id), url: str(r.url), revisionId: typeof r.revisionId === 'string' ? r.revisionId : null, status: ok === false ? 'stale' : st, view: str(r.view), promptHash: typeof r.promptHash === 'string' ? r.promptHash : null, notes: strs(r.notes), hashOk: ok })];
      });
    }
    // provenance for cut rows (@tcf.manufacturing.cutList[<id>]) and the piece (overall, defaults)
    const pentries = Object.entries(o(o(block.provenance).entries));
    const pv = (v: unknown) => { const x = o(v); const r = clean<Provenance>({ precision: PRECISIONS.includes(x.precision as Precision) ? (x.precision as Precision) : undefined, source: str(x.source), ref: str(x.ref), toleranceMm: num(x.toleranceMm), note: str(x.note) }); return Object.keys(r).length ? r : undefined; };
    const cuts = Array.isArray(o(block.manufacturing).cutList) ? (o(block.manufacturing).cutList as Obj[]) : [];
    cuts.forEach((c, i) => {
      const row = out.piece.cutList?.[i];
      if (!row || !str(c.id)) return;
      const hit = pentries.filter(([k]) => { const m = /^@tcf\.manufacturing\.cutList\[([^\]]+)\]$/.exec(k); return m && (m[1].endsWith('*') ? String(c.id).startsWith(m[1].slice(0, -1)) : m[1] === c.id); }).sort((a, b) => b[0].length - a[0].length)[0];
      const p = hit ? pv(hit[1]) : undefined;
      if (p) { row.provenance = p; if (p.precision) row.precision = p.precision; }
    });
    const ov = pentries.find(([k]) => k === 'overall'), defs = pv(o(block.provenance).defaults);
    if (ov || defs) out.piece.provenance = clean({ overall: ov ? pv(ov[1]) : undefined, defaults: defs });
  },
  write: writeTcf,
};

/** Production maps (first whose block is present wins). */
export const EXTENSION_MAPS: FieldMap[] = [TCF_DESIGN_2];

export interface ExtResult {
  piece: PieceExt; parts: Record<string, PartExt>; warnings: string[]; claimed: { top: string[]; part: string[]; material: string[] };
  /** feature id → the full parts it creates, while it is off (tcf features[].createdParts), with their extras */
  dormant?: Record<string, PartDef[]>;
}

const get = (o: unknown, p: Path | undefined): unknown => (p === undefined ? undefined : p === '' ? o : p.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Obj)[k] : undefined), o));
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : undefined);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : v && typeof v === 'object' ? Object.entries(v as Obj).map(([id, x]) => ({ id, ...(x as Obj) })) : []);
const clean = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]; return o; };

/** Find the map for a file (first whose block is present). */
export function extensionMapFor(file: unknown, maps: FieldMap[] = EXTENSION_MAPS): FieldMap | null {
  return maps.find((m) => { const b = get(file, m.block); return !!b && typeof b === 'object'; }) ?? null;
}

/** Read the extension block of a validated 1.x file into the internal model. Never throws; unmappable bits → warnings. */
export function readExtensions(file: ImportFile, map: FieldMap): ExtResult {
  const warnings: string[] = [];
  const block = get(file, map.block) as Obj;
  const at = (p: string) => `${map.block}${p ? `.${p}` : ''}`;
  const prec = (v: unknown, where: string): Precision | undefined => {
    if (v === undefined) return undefined;
    const t = typeof v === 'string' ? (map.precisionValues?.[v] ?? (PRECISIONS.includes(v as Precision) ? (v as Precision) : undefined)) : typeof v === 'boolean' ? (v ? 'estimated' : 'precise') : undefined;
    if (!t) warnings.push(`${where}: precision ${JSON.stringify(v)} not understood (ignored)`);
    return t;
  };
  const vendor = (v: unknown): VendorRef | undefined => {
    if (typeof v === 'string') return { id: v };
    if (!v || typeof v !== 'object') return undefined;
    const id = str(get(v, map.vendor.id));
    return id ? clean({ id, name: str(get(v, map.vendor.name)), productId: str(get(v, map.vendor.productId)), sku: str(get(v, map.vendor.sku)), url: str(get(v, map.vendor.url)) }) : undefined;
  };
  const pts = (v: unknown): Pt2[] | undefined => (Array.isArray(v) && v.length >= 3 && v.every((p) => Array.isArray(p) && p.length >= 2 && p.every((n) => typeof n === 'number')) ? v.map((p) => [p[0], p[1]] as Pt2) : undefined);
  const size3 = (v: unknown) => { const l = num(get(v, map.cut.length)), w = num(get(v, map.cut.width)), t = num(get(v, map.cut.thickness)); return l && w && t ? { length: l, width: w, thickness: t } : undefined; };
  const cut = (c: Obj, where: string): CutListEntry | undefined => {
    const label = str(get(c, map.cut.label));
    if (!label) { warnings.push(`${where}: cut-list row without a label (ignored)`); return undefined; }
    return clean({ parts: strs(get(c, map.cut.parts)) ?? [], label, qty: num(get(c, map.cut.qty)) ?? 1, materialId: str(get(c, map.cut.materialId)), finished: size3(get(c, map.cut.finished)), rough: size3(get(c, map.cut.rough)), stock: str(get(c, map.cut.stock)), precision: prec(get(c, map.cut.precision), where), notes: str(get(c, map.cut.notes)) });
  };

  const piece: PieceExt = { source: clean({ adapter: map.id, schema: str(get(block, map.schema)), version: str(get(block, map.version)) ?? (num(get(block, map.version)) !== undefined ? String(get(block, map.version)) : undefined) }) };
  const pp = prec(get(block, map.piece.precision), at(map.piece.precision ?? ''));
  if (pp) piece.precision = pp;
  const notes = strs(get(block, map.piece.notes));
  if (notes?.length) piece.notes = notes;

  // profiles
  const profiles: ProfileDef[] = [];
  list(get(block, map.piece.profiles)).forEach((o, i) => {
    const id = str(get(o, map.profile.id)), outer = pts(get(o, map.profile.outer));
    if (!id || !outer) { warnings.push(`${at(map.piece.profiles ?? '')}[${i}]: profile needs an id and an outer polygon (ignored)`); return; }
    const radii = get(o, map.profile.radii);
    profiles.push(clean({ id, label: str(get(o, map.profile.label)), outer, radii: Array.isArray(radii) && radii.length === outer.length && radii.every((r) => typeof r === 'number' && r >= 0) ? (radii as number[]) : undefined, holes: Array.isArray(get(o, map.profile.holes)) ? (get(o, map.profile.holes) as ProfileDef['holes']) : undefined, notes: strs(get(o, map.profile.notes)) }));
  });
  if (profiles.length) piece.profiles = profiles;

  // materials
  const matIds = new Set((file.materials ?? []).map((m) => m.id));
  const mats: Record<string, MaterialExt> = {};
  const readMat = (o: unknown, id: string) => {
    if (!o || typeof o !== 'object') return;
    if (!matIds.has(id)) { warnings.push(`${at(map.piece.materials ?? '')}.${id}: no material “${id}” in materials[] (ignored)`); return; }
    const m = clean<MaterialExt>({ subkind: str(get(o, map.material.subkind)), vendor: vendor(get(o, map.material.vendor)), thicknessMm: num(get(o, map.material.thicknessMm)), gauge: num(get(o, map.material.gauge)), figure: str(get(o, map.material.figure)), appearance: str(get(o, map.material.appearance)), notes: strs(get(o, map.material.notes)) });
    if (Object.keys(m).length) mats[id] = { ...mats[id], ...m };
  };
  if (map.materialKey) for (const m of file.materials ?? []) readMat(get(m, map.materialKey), m.id);
  for (const o of list(get(block, map.piece.materials))) readMat(o, String(o.id));
  if (Object.keys(mats).length) piece.materials = mats;

  // accents
  const partIds = new Set(file.parts.map((p) => p.id));
  const params = file.parameters ?? {};
  const accents: AccentDef[] = [];
  list(get(block, map.piece.accents)).forEach((o, i) => {
    const where = `${at(map.piece.accents ?? '')}[${i}]`;
    const id = str(get(o, map.accent.id));
    if (!id) { warnings.push(`${where}: accent without an id (ignored)`); return; }
    // parts a disabled feature creates are legitimately absent from the base layer
    const absentOk = get(o, map.accent.enabled) === false ? new Set(strs(get(o, map.accent.creates)) ?? []) : new Set<string>();
    const parts = (strs(get(o, map.accent.parts)) ?? []).filter((p) => partIds.has(p) || (absentOk.has(p) ? false : (warnings.push(`${where}: part “${p}” is not in parts[]`), false)));
    const drives: AccentDef['drives'] = {};
    for (const d of list(get(o, map.accent.drives))) {
      const name = str(get(d, map.accent.driveParam ?? 'id')) ?? str(d.id);
      if (!name) continue;
      if (!(name in params)) { warnings.push(`${where}: drives “${name}”, which is not in parameters (ignored)`); continue; }
      const value = num(get(d, map.accent.driveValue)), expression = str(get(d, map.accent.driveExpression));
      if (value === undefined && expression === undefined) { warnings.push(`${where}: override of “${name}” has no value (ignored)`); continue; }
      drives[name] = clean({ value, expression, offValue: num(get(d, map.accent.driveOffValue)), reason: str(get(d, map.accent.driveReason)) });
    }
    const materialId = str(get(o, map.accent.materialId));
    if (materialId && !matIds.has(materialId)) warnings.push(`${where}: material “${materialId}” is not in materials[]`);
    const en = get(o, map.accent.enabled);
    accents.push(clean({ id, label: str(get(o, map.accent.label)) ?? id, materialId, kind: str(get(o, map.accent.kind)), treatment: str(get(o, map.accent.treatment)), parts, enabled: en === undefined ? true : en !== false, drives: Object.keys(drives).length ? drives : undefined, notes: strs(get(o, map.accent.notes)) }));
  });
  if (accents.length) piece.accents = accents;

  // cut list, hardware, constraints
  const rows = list(get(block, map.piece.cutList)).map((c, i) => cut(c, `${at(map.piece.cutList ?? '')}[${i}]`)).filter((c): c is CutListEntry => !!c);
  if (rows.length) piece.cutList = rows;
  const kits = list(get(block, map.piece.hardware)).flatMap((k, i) => {
    const id = str(get(k, map.kit.id)), name = str(get(k, map.kit.name));
    if (!id || !name) { warnings.push(`${at(map.piece.hardware ?? '')}[${i}]: hardware kit needs id and name (ignored)`); return []; }
    const items = list(get(k, map.kit.items)).map((it) => clean({ name: String(it.name ?? it.label ?? '?'), qty: num(it.qty) ?? 1, sku: str(it.sku), materialId: str(it.materialId) }));
    return [clean<HardwareKit>({ id, name, vendor: vendor(get(k, map.kit.vendor)), qty: num(get(k, map.kit.qty)), items: items.length ? items : undefined, parts: strs(get(k, map.kit.parts)), notes: strs(get(k, map.kit.notes)) })];
  });
  if (kits.length) piece.hardware = kits;
  const cons = list(get(block, map.piece.constraints)).flatMap((c) => {
    const type = str(get(c, map.constraint.type));
    if (!type) return [];
    const refs = list(get(c, map.constraint.refs)).map((r) => clean({ part: String(r.part ?? ''), face: str(r.face), edge: str(r.edge) })).filter((r) => r.part);
    return [clean<ConstraintExt>({ id: str(get(c, map.constraint.id)), type, parts: strs(get(c, map.constraint.parts)), refs: refs.length ? refs : undefined, value: num(get(c, map.constraint.value)), unit: str(get(c, map.constraint.unit)), text: str(get(c, map.constraint.text)), source: str(get(c, map.constraint.source)) })];
  });
  if (cons.length) piece.constraints = cons;

  // parts
  const partExt: Record<string, PartExt> = {};
  // parts that only exist while a (now disabled) feature is on: absent from the base layer by design
  const offCreated = new Set(list(get(block, map.piece.accents)).filter((a) => get(a, map.accent.enabled) === false).flatMap((a) => strs(get(a, map.accent.creates)) ?? []));
  const profIds = new Set(profiles.map((p) => p.id));
  const readPart = (o: unknown, id: string, where: string) => {
    if (!o || typeof o !== 'object') return;
    if (!partIds.has(id)) { if (!offCreated.has(id)) warnings.push(`${where}: no part “${id}” in parts[] (ignored)`); return; }
    const fp = get(o, map.part.fieldPrecision);
    const fieldPrecision: Record<string, Precision> = {};
    if (fp && typeof fp === 'object') for (const [k, v] of Object.entries(fp as Obj)) { const t = prec(v, `${where}.${k}`); if (t) fieldPrecision[k] = t; }
    const profileId = str(get(o, map.part.profileId));
    if (profileId && !profIds.has(profileId)) warnings.push(`${where}: profile “${profileId}” is not in the profile library`);
    const g = get(o, map.part.grain);
    const c = get(o, map.part.cut);
    const e = clean<PartExt>({
      precision: prec(get(o, map.part.precision), where),
      fieldPrecision: Object.keys(fieldPrecision).length ? fieldPrecision : undefined,
      profileId,
      accents: strs(get(o, map.part.accents)),
      grain: g && typeof g === 'object' ? clean({ axis: ['x', 'y', 'z'].includes(String((g as Obj).axis)) ? ((g as Obj).axis as 'x') : undefined, figure: str((g as Obj).figure), match: str((g as Obj).match), notes: str((g as Obj).notes) }) : typeof g === 'string' ? { figure: g } : undefined,
      process: strs(get(o, map.part.process)),
      finish: str(get(o, map.part.finish)),
      cut: c && typeof c === 'object' ? cut({ label: id, ...(c as Obj), parts: [id] }, `${where}.cut`) : undefined,
      hardwareKit: str(get(o, map.part.hardwareKit)),
      notes: strs(get(o, map.part.notes)),
    });
    if (Object.keys(e).length) partExt[id] = { ...partExt[id], ...e };
  };
  if (map.partKey) file.parts.forEach((p, i) => readPart(get(p, map.partKey), p.id, `parts[${i}](${p.id}).${map.partKey}`));
  for (const o of list(get(block, map.piece.parts))) readPart(o, String(o.id), `${at(map.piece.parts ?? '')}.${String(o.id)}`);
  for (const a of accents) for (const p of a.parts) (partExt[p] ??= {}).accents = [...new Set([...(partExt[p].accents ?? []), a.id])];

  piece.passthrough = { map: map.id, block: map.block, data: structuredClone(block), baseline: { hash: '', parameters: {}, parts: {}, accents: {} } };
  const result: ExtResult = { piece, parts: partExt, warnings, claimed: { top: [map.block.split('.')[0]], part: map.partKey ? [map.partKey.split('.')[0]] : [], material: map.materialKey ? [map.materialKey.split('.')[0]] : [] } };
  if (map.post) { try { map.post(block, file, result, (m) => warnings.push(m)); } catch (e) { warnings.push(`${map.block}: ${(e as Error).message} (extras partly read)`); } }
  return result;
}

/** Library profiles (with corner radii) are authoritative for the extrusions that reference them; the inline 1.x profile is the fallback. */
export function applyProfiles(parts: PartDef[], ext: PieceExt | undefined, warnings: string[], segments = 8): PartDef[] {
  const lib = new Map((ext?.profiles ?? []).map((p) => [p.id, p]));
  return parts.map((p) => {
    const id = p.ext?.profileId;
    const prof = id ? lib.get(id) : undefined;
    // a 1.1 profile.shape is authoritative (it follows its bindings); the library entry is then descriptive
    if (p.kind !== 'extrusion' || !prof || p.profile.shape) return p;
    const outer = filletPolygon(prof.outer, prof.radii, segments, true); // drawn: chord error < CHORD_TOL_MM
    const a = profileExtents(p.profile.outer), b = profileExtents(outer);
    if (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1) warnings.push(`${p.id}: inline profile (${a.width.toFixed(0)}×${a.height.toFixed(0)}) differs from library profile “${prof.id}” (${b.width.toFixed(0)}×${b.height.toFixed(0)}); the library profile is used`);
    else {
      // geometry, not point counts: the inline outline may be tessellated differently (import-format.md, “Tessellation”)
      const dev = outlineDeviation(outer, p.profile.outer);
      if (dev > OUTLINE_TOL_MM) warnings.push(`${p.id}: inline profile is up to ${dev.toFixed(2)} mm off library profile “${prof.id}” (contract: ${OUTLINE_TOL_MM} mm); using the library profile`);
    }
    return { ...p, profile: { outer, ...(prof.holes ?? p.profile.holes ? { holes: prof.holes ?? p.profile.holes } : {}) } };
  });
}

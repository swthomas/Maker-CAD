/** Entry for reading maker-cad.import files (or the TCF interim format, via the adapter) into document data. */
import { adaptBench, isBenchFormat } from './bench';
import { applyBindings, evaluateParameters } from './expr';
import { formatIssues, validateImport } from './validate';
import { EXTENSION_MAPS, applyProfiles, extensionMapFor, readExtensions, type FieldMap } from './extensions';
import { effectiveParameters, type ExtWriteContext, type PieceExt } from './model';
import { canonicalJson, sha256Hex } from './sha256';
import { overallOf, shapeMinor, sortedDims } from './shape';
import { IMPORT_MAJOR } from './types';
import { IMPORT_FORMAT, IMPORT_VERSION, type ImportFile, type PartDef, type PieceState } from './types';

export * from './types';
export { validateImport, formatIssues } from './validate';
export { isBenchFormat, adaptBench } from './bench';
export { evaluateParameters, applyBindings, evalExpr } from './expr';
export * from './model';
export { tcfPromptHash, tcfPromptProjection } from './tcfWrite';
export { sha256Hex, canonicalJson } from './sha256';
export { resolveProfileShape, shapePolygon, shapeExact, shapeLoop, overallOf, worldBox, sortedDims } from './shape';
export { EXTENSION_MAPS, extensionMapFor, readExtensions, applyProfiles, type FieldMap } from './extensions';

export interface ReadResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Set when the built-in adapter converted the input (e.g. "tcf-cad-neutral-0.1"). */
  adaptedFrom?: string;
  file?: ImportFile;
  parts?: PartDef[];
  piece?: PieceState;
}

/** Parse (text or object) → detect/adapt → validate → document parts + piece state. Never throws. */
export function readImport(input: string | unknown, opts: { baseUrl?: string; name?: string; maps?: FieldMap[] } = {}): ReadResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch (e) { return { ok: false, errors: [`(file): not valid JSON — ${(e as Error).message}`], warnings: [] }; }
  }
  let adaptedFrom: string | undefined;
  let raw: unknown = data;
  // the source's text layout (indent, line ending, trailing newline), so an unedited export can be byte-identical
  const format = typeof input === 'string' ? { indent: (/\n([ \t]+)\S/.exec(input) ?? [, ''])[1]!, eol: /\r\n/.test(input) ? '\r\n' : '\n', tail: /(\r?\n)*$/.exec(input)![0] } : undefined;
  const warnings: string[] = [];
  if (isBenchFormat(data)) {
    adaptedFrom = String((data as { version: string }).version);
    try {
      const a = adaptBench(data, opts.baseUrl);
      data = a.file; raw = null; // an adapted file has no 1.x original to write back
      warnings.push(...a.notes.map((n) => `adapter: ${n}`));
    } catch (e) {
      return { ok: false, errors: [`adapter (${adaptedFrom}): ${(e as Error).message}`], warnings, adaptedFrom };
    }
  }
  const v = validateImport(data);
  if (!v.ok || !v.file) return { ok: false, errors: formatIssues(v.errors), warnings: [...warnings, ...formatIssues(v.warnings)], adaptedFrom };
  const file = v.file;
  // design-JSON extension block → internal model (./extensions.ts owns every wire name)
  const map = extensionMapFor(file, opts.maps ?? EXTENSION_MAPS);
  let ext: ReturnType<typeof readExtensions> | null = null;
  if (map) {
    ext = readExtensions(file, map);
    const claimedTop = new Set(ext.claimed.top), claimedPart = new Set(ext.claimed.part), claimedMat = new Set(ext.claimed.material);
    v.warnings = v.warnings.filter((w) => !(w.message.startsWith('unknown field') && (claimedTop.has(w.path) || (/^parts\[/.test(w.path) && claimedPart.has(w.path.split('.').pop()!)) || (/^materials\[/.test(w.path) && claimedMat.has(w.path.split('.').pop()!)))));
    warnings.push(...formatIssues(v.warnings), ...ext.warnings.map((w) => `extension (${map.id}): ${w}`));
  } else {
    // one clear message per extension block (not "unknown field" + "not mapped")
    const known = new Set(['format', 'formatVersion', 'units', 'axes', 'piece', 'overall', 'materials', 'parameters', 'parts', 'constraints', 'makerCad', '$schema']);
    const blocks = Object.entries(file).filter(([k, val]) => !known.has(k) && val && typeof val === 'object' && !Array.isArray(val));
    const blockKeys = new Set(blocks.map(([k]) => k));
    warnings.push(...formatIssues(v.warnings.filter((w) => !(w.message.startsWith('unknown field') && blockKeys.has(w.path)))));
    for (const [k, val] of blocks) {
      const b = val as Record<string, unknown>;
      const what = typeof b.format === 'string' ? ` (${b.format}${typeof b.formatVersion === 'string' || typeof b.formatVersion === 'number' ? ` ${b.formatVersion}` : ''})` : '';
      warnings.push(`${k}: extension block${what} not mapped by this Maker CAD yet; ignored (the 1.x fields load as usual)`);
    }
  }
  const pieceExt = ext?.piece;
  let srcParts: PartDef[] = file.parts.map((p) => (ext?.parts[p.id] ? { ...p, ext: ext.parts[p.id] } : p));
  if (pieceExt) srcParts = applyProfiles(srcParts, pieceExt, warnings);
  let values: Record<string, number>;
  try { values = evaluateParameters(effectiveParameters(file.parameters ?? {}, pieceExt)); } catch (e) { return { ok: false, errors: [`accents: ${(e as Error).message}`], warnings, adaptedFrom }; }
  let parts: PartDef[];
  try { parts = srcParts.map((p) => normalizePart(applyBindings(p, values))); } catch (e) { return { ok: false, errors: [`accents: ${(e as Error).message}`], warnings, adaptedFrom }; }
  const bad = parts.find((p) => Object.values(p.dimensions).some((x) => typeof x === 'number' && !(x > 0)));
  if (bad) return { ok: false, errors: [`parts(${bad.id}): an accent override makes a dimension ≤ 0 (${JSON.stringify(bad.dimensions)})`], warnings, adaptedFrom };
  const meta = structuredClone(file.piece);
  // Bench's 1.0 header can say category 'other' while tcf.design.piece names the type ('sofa'): show the real type
  const dp = ext?.piece?.designPiece;
  if (dp && (!meta.category || meta.category === 'other')) meta.category = dp;
  if (meta.imageUrls && opts.baseUrl) meta.imageUrls = meta.imageUrls.map((u) => { try { return new URL(u, opts.baseUrl).href; } catch { return u; } });
  const piece: PieceState = {
    meta,
    ...(file.overall ? { overall: structuredClone(file.overall) } : {}),
    materials: structuredClone(file.materials ?? []),
    parameters: structuredClone(file.parameters ?? {}),
    constraints: structuredClone(file.constraints ?? []),
    ...(opts.baseUrl || opts.name ? { importedFrom: opts.baseUrl ?? opts.name } : {}),
    ...(adaptedFrom ? { adaptedFrom } : {}),
    ...(pieceExt ? { ext: structuredClone(pieceExt) } : {}),
  };
  // a disabled feature's parts, so it can be switched back on: the source's own dormant parts first (tcf
  // features[].createdParts, read by the map), then Maker CAD's makerCad.offFeatureParts (1.1) for the rest
  for (const [fid, ps] of Object.entries(ext?.dormant ?? {})) {
    const a = piece.ext?.accents?.find((x) => x.id === fid);
    if (!a || a.enabled) continue;
    try { (piece.ext!.stash ??= {})[fid] = ps.map((p) => normalizePart(p)); } catch { warnings.push(`${fid}: dormant parts unreadable (ignored)`); }
  }
  // offState / onState defs: same defaults as live parts, each keeps the live part's extras (replace by id)
  for (const a of piece.ext?.accents ?? []) {
    if (!a.otherState) continue;
    const norm = (l: PartDef[] | undefined, where: string) => (l ?? []).flatMap((p) => { try { return [normalizePart(p)]; } catch { warnings.push(`${a.id}: ${where} ${p.id} unreadable (ignored)`); return []; } });
    a.otherState = { ...a.otherState, parts: norm(a.otherState.parts, 'other-state part'), ...(a.otherState.adds ? { adds: norm(a.otherState.adds, 'other-state add') } : {}) };
  }
  const off = (file as { makerCad?: { offFeatureParts?: Record<string, PartDef[]> } }).makerCad?.offFeatureParts;
  if (off && piece.ext) {
    for (const [fid, ps] of Object.entries(off)) {
      if (piece.ext.stash?.[fid]?.length) continue; // the source's createdParts win
      const a = piece.ext.accents?.find((x) => x.id === fid);
      if (!a || a.enabled || !Array.isArray(ps)) { warnings.push(`makerCad.offFeatureParts.${fid}: ${a ? 'feature is on' : 'no such accent'} (ignored)`); continue; }
      const missing = ps.filter((p) => !parts.some((q) => q.id === p.id));
      if (missing.length) (piece.ext.stash ??= {})[fid] = missing.map((p) => normalizePart(p));
    }
  } else if (off) warnings.push('makerCad.offFeatureParts: no accents in this file (ignored)');
  if (raw && typeof raw === 'object') piece.source = { ...sourceOf(raw as Record<string, unknown>, parts, piece), ...(format ? { format } : {}) };
  if (piece.ext?.passthrough) piece.ext.passthrough.baseline = baselineOf(parts, piece);
  return { ok: true, errors: [], warnings, adaptedFrom, file, parts, piece };
}

/** top-level fields toImportFile writes itself */
const WRITTEN_TOP = new Set(['format', 'formatVersion', 'units', 'piece', 'overall', 'materials', 'parameters', 'parts', 'constraints', 'makerCad']);
/** a part as toImportFile writes it (no internal ext; joinery only with parts that are present) */
function exportPart(p: PartDef, present: Set<string>): PartDef {
  const q = structuredClone(p);
  delete q.ext;
  if (q.joinery) { q.joinery = q.joinery.filter((j) => present.has(j.with)); if (!q.joinery.length) delete q.joinery; }
  return q;
}
function sourceOf(raw: Record<string, unknown>, parts: PartDef[], piece: PieceState): NonNullable<PieceState['source']> {
  const present = new Set(parts.map((p) => p.id));
  const rawParts = new Map((Array.isArray(raw.parts) ? raw.parts : []).filter((p): p is { id: string } => !!p && typeof p === 'object' && typeof (p as { id?: unknown }).id === 'string').map((p) => [p.id, p]));
  const out: NonNullable<PieceState['source']> = { top: Object.fromEntries(Object.entries(raw).filter(([k]) => !WRITTEN_TOP.has(k)).map(([k, v]) => [k, structuredClone(v)])), absent: [...WRITTEN_TOP].filter((k) => !(k in raw)), order: Object.keys(raw), parts: {} };
  for (const p of parts) { const r = rawParts.get(p.id); if (r) out.parts[p.id] = { raw: structuredClone(r), sig: canonicalJson(exportPart(p, present)) }; }
  if (raw.piece && typeof raw.piece === 'object') out.piece = { raw: structuredClone(raw.piece), sig: canonicalJson(piece.meta) };
  if (raw.overall && piece.overall) out.overall = { raw: structuredClone(raw.overall), sig: canonicalJson(piece.overall) };
  return out;
}

/** Fingerprint + values of the base layer a document would export (to tell later what was edited). */
export function baselineOf(parts: PartDef[], piece: PieceState): NonNullable<PieceExt['passthrough']>['baseline'] {
  const base = toImportFile(parts, piece, { withExtensions: false });
  const parameters: Record<string, number | string> = {};
  for (const [k, p] of Object.entries(base.parameters ?? {})) parameters[k] = p.expression ?? p.value ?? '';
  const ps: Record<string, string> = {};
  for (const p of base.parts) ps[p.id] = canonicalJson({ kind: p.kind, dimensions: p.dimensions, transform: p.transform, materialId: p.materialId, profile: p.kind === 'extrusion' ? p.profile : undefined });
  const accents = Object.fromEntries((piece.ext?.accents ?? []).map((a) => [a.id, a.enabled]));
  const dims = Object.fromEntries(base.parts.map((p) => [p.id, sortedDims(p)]));
  const ov = overallOf(base.parts), o = piece.overall;
  const overallMatched = !!(ov && o && Math.abs(ov.width - o.width) < 0.5 && Math.abs(ov.height - o.height) < 0.5 && Math.abs(ov.depth - o.depth) < 0.5);
  return { hash: sha256Hex(canonicalJson(base)), parameters, parts: ps, accents, dims, overallMatched };
}

function diffBaseline(a: NonNullable<PieceExt['passthrough']>['baseline'], b: NonNullable<PieceExt['passthrough']>['baseline']): ExtWriteContext['changes'] {
  const out: ExtWriteContext['changes'] = [];
  for (const k of new Set([...Object.keys(a.parameters), ...Object.keys(b.parameters)])) if (a.parameters[k] !== b.parameters[k]) out.push({ path: `parameters.${k}.value`, from: a.parameters[k], to: b.parameters[k] });
  for (const id of new Set([...Object.keys(a.parts), ...Object.keys(b.parts)])) {
    if (!(id in a.parts) || !(id in b.parts)) { out.push({ path: `parts[${id}]`, from: id in a.parts ? 'present' : 'absent', to: id in b.parts ? 'present' : 'absent' }); continue; }
    if (a.parts[id] === b.parts[id]) continue;
    const x = JSON.parse(a.parts[id]), y = JSON.parse(b.parts[id]);
    let n = 0;
    for (const k of Object.keys({ ...x.dimensions, ...y.dimensions })) if (canonicalJson(x.dimensions?.[k]) !== canonicalJson(y.dimensions?.[k])) { out.push({ path: `parts[${id}].dimensions.${k}`, from: x.dimensions?.[k], to: y.dimensions?.[k] }); n++; }
    for (const k of ['transform', 'materialId', 'profile']) if (canonicalJson(x[k]) !== canonicalJson(y[k])) { out.push({ path: `parts[${id}].${k}` }); n++; }
    if (!n) out.push({ path: `parts[${id}]` });
  }
  for (const id of new Set([...Object.keys(a.accents), ...Object.keys(b.accents)])) if (a.accents[id] !== b.accents[id]) out.push({ path: `accents[${id}].enabled`, from: a.accents[id], to: b.accents[id] });
  return out;
}

/** UTC ISO 8601 to the second with Z, e.g. 2026-10-19T07:46:42Z (revision createdAt). */
function utcIso(d = new Date()): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** part defs as written (no Maker CAD extras) */
const bare = (l: PartDef[]) => structuredClone(l).map((p) => { delete p.ext; return p; });
/** Fill defaults so the document always has rotation and a cylinder axis. */
export function normalizePart(p: PartDef): PartDef {
  const n = structuredClone(p);
  if (!n.transform.rotation) n.transform.rotation = { x: 0, y: 0, z: 0 };
  if (n.kind === 'cylinder' && !n.dimensions.axis) n.dimensions.axis = 'y';
  return n;
}

/** The document's piece + parts written back out as a maker-cad.import file. */
export function toImportFile(parts: PartDef[], piece: PieceState | null | undefined, opts: { withExtensions?: boolean; now?: string } = {}): ImportFile {
  const meta = piece?.meta ?? { id: 'maker-cad-piece', title: 'Maker CAD piece' };
  const present = new Set(parts.map((p) => p.id));
  const src = piece?.source;
  let edited = !src || Object.keys(src.parts).length !== parts.length;
  const file: ImportFile = {
    format: IMPORT_FORMAT,
    formatVersion: IMPORT_VERSION,
    units: 'mm',
    piece: src?.piece && canonicalJson(meta) === src.piece.sig ? structuredClone(src.piece.raw as PieceState['meta']) : structuredClone(meta),
    ...(piece?.overall ? { overall: structuredClone(piece.overall) } : {}),
    materials: structuredClone(piece?.materials ?? []),
    parameters: exportParameters(piece),
    // joinery with a part that isn't in the document (removed with an accent) would not validate on the way back in.
    // An unedited part goes back out as it came in (inline outer / holes byte-exact); an edited one is regenerated.
    parts: parts.map((p) => {
      const q = exportPart(p, present), s = src?.parts[p.id];
      if (s && canonicalJson(q) === s.sig) return structuredClone(s.raw) as PartDef;
      edited = true;
      return q;
    }),
    constraints: structuredClone(piece?.constraints ?? []),
  };
  // overall follows the parts when it matched them on import (an edit that grows the top grows `overall`)
  const ptb = piece?.ext?.passthrough?.baseline;
  if (!edited && src?.overall && piece?.overall && canonicalJson(piece.overall) === src.overall.sig) file.overall = structuredClone(src.overall.raw) as ImportFile['overall'];
  else if (ptb?.overallMatched && file.overall) { const ov = overallOf(file.parts); if (ov && (['width', 'height', 'depth'] as const).some((k) => Math.abs(ov[k] - file.overall![k]) > 1e-6)) file.overall = { ...file.overall, ...ov }; }
  // 1.1 only when a 1.1 feature is used, so plain files stay readable as 1.0
  const stash = piece?.ext?.stash;
  const ptw = piece?.ext?.passthrough, writesDormant = !!(ptw && EXTENSION_MAPS.find((m) => m.id === ptw.map)?.writesDormant);
  if (opts.withExtensions !== false && !writesDormant && stash && Object.values(stash).some((l) => l.length)) (file as { makerCad?: unknown }).makerCad = { version: 1, offFeatureParts: Object.fromEntries(Object.entries(stash).map(([k, l]) => [k, structuredClone(l).map((p) => { delete p.ext; return p; })])) };
  // the lowest minor that carries what's in the file: 1.0 plain, 1.1 rect/rounded-rect shapes or makerCad, 1.2 ring/arc/top-rounded
  const minor = Math.max(0, (file as { makerCad?: unknown }).makerCad ? 1 : 0, ...file.parts.map((p) => (p.kind === 'extrusion' && p.profile.loft ? 3 : p.kind === 'extrusion' && p.profile.shape ? shapeMinor(p.profile.shape) : 0)));
  file.formatVersion = `${IMPORT_MAJOR}.${minor}`;
  // the source's extension block goes back out through its map's writer (unknown map / no writer → dropped)
  const pt = piece?.ext?.passthrough;
  const map = pt ? EXTENSION_MAPS.find((m) => m.id === pt.map) : undefined;
  if (opts.withExtensions !== false && pt && piece && map?.write && !pt.block.includes('.')) {
    const now = baselineOf(parts, piece);
    const changes = pt.baseline.hash && now.hash !== pt.baseline.hash ? diffBaseline(pt.baseline, now) : [];
    const accents = Object.fromEntries((piece.ext?.accents ?? []).map((a) => [a.id, a.enabled]));
    const before = pt.baseline.dims ?? {}, after = Object.fromEntries(file.parts.map((p) => [p.id, sortedDims(p)]));
    const dormant = Object.fromEntries(Object.entries(stash ?? {}).map(([k, l]) => [k, structuredClone(l).map((p) => { delete p.ext; return p; })]));
    (file as unknown as Record<string, unknown>)[pt.block] = map.write(pt.data, { file, edited: changes.length > 0, changes, accents, dims: { before, after }, dormant, dormantExt: Object.fromEntries(Object.entries(stash ?? {}).map(([k, l]) => [k, Object.fromEntries(l.filter((p) => p.ext).map((p) => [p.id, p.ext!]))])), now: opts.now ?? utcIso(),
      states: Object.fromEntries((piece.ext?.accents ?? []).map((a) => [a.id, { other: a.otherState ? { parts: bare(a.otherState.parts), ...(a.otherState.adds?.length ? { adds: bare(a.otherState.adds) } : {}), removes: [...a.otherState.removes] } : undefined, createdRecess: a.createdRecess ? structuredClone(a.createdRecess) : undefined }])),
      recess: Object.fromEntries(parts.filter((p) => p.ext?.recess?.length).map((p) => [p.id, structuredClone(p.ext!.recess!)])) });
  }
  // a list the file didn't have and that is still empty stays out (no `constraints: []` added)
  for (const k of src?.absent ?? []) { const v = (file as unknown as Record<string, unknown>)[k]; if ((Array.isArray(v) && !v.length) || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) delete (file as unknown as Record<string, unknown>)[k]; }
  // top-level fields Maker CAD doesn't model (axes, $schema, …), verbatim
  for (const [k, v] of Object.entries(src?.top ?? {})) if (!(k in file)) (file as unknown as Record<string, unknown>)[k] = structuredClone(v);
  // the source's key order (axes stays where it was); keys it didn't have follow
  if (src?.order) { const f = file as unknown as Record<string, unknown>, ks = [...src.order.filter((k) => k in f), ...Object.keys(f).filter((k) => !src.order!.includes(k))]; return Object.fromEntries(ks.map((k) => [k, f[k]])) as unknown as ImportFile; }
  return file;
}

/** The export as text: the source's indent, line ending and trailing newline when it was imported from text (an
 * unedited export is then byte-identical to the file); else 2-space JSON with a newline. */
export function serializeImportFile(file: ImportFile, piece?: PieceState | null): string {
  const f = piece?.source?.format;
  if (!f) return `${JSON.stringify(file, null, 2)}\n`;
  const t = JSON.stringify(file, null, f.indent);
  return (f.eol === '\n' ? t : t.replace(/\n/g, f.eol)) + f.tail;
}

/** 1.0 parameters with the accent overrides folded in (the base layer always holds the as-designed numbers). */
function exportParameters(piece: PieceState | null | undefined): ImportFile['parameters'] {
  const params = structuredClone(piece?.parameters ?? {});
  if (!piece?.ext) return params;
  const eff = effectiveParameters(params, piece.ext);
  for (const [k, p] of Object.entries(params)) {
    const e = eff[k];
    if (!e || e === p) continue;
    if (e.expression !== undefined) { p.expression = e.expression; delete p.value; } else if (e.value !== undefined) { p.value = e.value; delete p.expression; }
  }
  return params;
}

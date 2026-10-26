/**
 * Bench's tcf.design 2.x: what Maker CAD writes back. Kept beside extensions.ts (the reader) so every `tcf` wire name
 * lives in these two files. Spec: tcf-site/docs/design-json-schema.md §2 (revisions), §4 (provenance), §9 (cut list
 * derivedFrom), §10 (renders, tcf-prompt-1).
 */
import type { ImportFile } from './types';
import type { ExtWriteContext } from './model';
import type { PartDef } from './types';
import { canonicalJson, sha256Hex } from './sha256';
import { shapeCorners, shapeExact, shapeRadius } from './shape';
import type { ExactLoop, ExactProfile } from './model';
import { cutRowShift } from './model';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const pick = (x: unknown, keys: string[]) => { const r: Obj = {}; const s = o(x); for (const k of keys) if (k in s) r[k] = s[k]; return r; };

/** The prompt contracts this reader can hash. */
export const PROMPT_CONTRACTS = ['tcf-prompt-1', 'tcf-prompt-2'] as const;
/**
 * Projection P(design) (§10.2). tcf-prompt-1: features = [{type, accent{kind, level, treatment, surface}, slot}].
 * tcf-prompt-2 = tcf-prompt-1 + each feature's `enabled` (true unless the file says false), so switching a feature off
 * changes the hash. `contract` defaults to the file's promptContract.version.
 */
export function tcfPromptProjection(file: ImportFile & { tcf?: unknown }, contract?: string): Obj {
  const t = o(file.tcf), slots = o(t.slots), catalog = o(t.catalog);
  const version = contract ?? o(t.promptContract).version;
  const v2 = typeof version === 'string' && /^tcf-prompt-(\d+)$/.test(version) && +version.slice(11) >= 2;
  const mats: Obj = {};
  for (const sid of Object.keys(slots).sort()) mats[sid] = pick(catalog[String(o(slots[sid]).catalogId)], ['kind', 'name', 'cut', 'finish', 'fume', 'color', 'colorHex', 'grade']);
  const feats = (Array.isArray(t.features) ? (t.features as Obj[]) : [])
    .map((x) => ({ type: x.type, ...(x.accent ? { accent: pick(x.accent, ['kind', 'level', 'treatment', 'surface']) } : {}), slot: x.slot ?? null, ...(v2 ? { enabled: x.enabled !== false } : {}) }))
    .sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : 1));
  const piece = file.piece as unknown as Obj;
  return {
    contract: version, category: piece.category, title: piece.title,
    overallCm: Object.fromEntries(Object.entries(file.overall ?? {}).map(([k, v]) => [k, Math.round((v as number) / 10)])),
    materials: mats, features: feats, style: o(o(o(t.design).origin).answers).style ?? null,
  };
}

/** "sha256:<hex>" of the canonical projection (tcf-canonical-json-1). */
export function tcfPromptHash(file: ImportFile & { tcf?: unknown }, contract?: string): string {
  return `sha256:${sha256Hex(canonicalJson(tcfPromptProjection(file, contract)))}`;
}

/** Next revision id: table-r2 → table-r2-mc1 → table-r2-mc2 (schema pattern ^[a-z0-9][a-z0-9._-]*$, ≤ 80). */
export function nextRevisionId(id: string, taken: Set<string>): string {
  const m = /^(.*)-mc(\d+)$/.exec(id);
  const stem = (m ? m[1] : id).slice(0, 70);
  let n = m ? +m[2] + 1 : 1;
  while (taken.has(`${stem}-mc${n}`)) n++;
  return `${stem}-mc${n}`;
}

/**
 * The tcf block as it should go out with `ctx.file`. Unedited → returned unchanged. Edited → a new
 * `design.revision` (parent = the old id, author maker), the old one appended to `history`, piece.source.version
 * updated, features[].enabled synced, changed parameters marked precise/maker in provenance, current renders →
 * stale. The cut list keeps `derivedFrom` = the old revision, which §9 defines as stale.
 */
/** a timestamp as UTC ISO with Z, to the second (any parseable input; else as given) */
const utcZ = (t: string) => { const d = new Date(t); return Number.isNaN(d.getTime()) ? t : d.toISOString().replace(/\.\d{3}Z$/, 'Z'); };

export function writeTcf(data: unknown, ctx: ExtWriteContext): unknown {
  const t = structuredClone(o(data));
  if (!ctx.edited) return t; // (feature switches are edits: they change the base layer)
  const d = (t.design = o(t.design));
  const old = o(d.revision);
  const history = (d.history = Array.isArray(d.history) ? (d.history as Obj[]) : []);
  const taken = new Set([old.id, ...history.map((h) => h.id)].filter((x): x is string => typeof x === 'string'));
  const oldId = typeof old.id === 'string' ? old.id : 'r0';
  if (Object.keys(old).length) history.push(old);
  const id = nextRevisionId(oldId, taken);
  const wire = (path: string) => path.replace(/^accents\[/, '@tcf.features[');
  const changes = ctx.changes.slice(0, 200).map((c) => ({ path: wire(c.path), ...(c.from !== undefined ? { from: c.from } : {}), ...(c.to !== undefined ? { to: c.to } : {}) }));
  const names = [...new Set(ctx.changes.map((c) => c.path.replace(/^parameters\.([^.]+).*$/, '$1').replace(/^parts\[([^\]]+)\].*$/, '$1').replace(/^accents\[([^\]]+)\].*$/, 'feature $1')))];
  d.revision = { id, parent: oldId, createdAt: utcZ(ctx.now), author: { kind: 'maker', name: 'Maker CAD' }, summary: `Edited in Maker CAD: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` +${names.length - 8} more` : ''}`, changes };
  const piece = ctx.file.piece as unknown as { source?: Obj };
  if (piece.source && typeof piece.source === 'object') piece.source.version = id;
  // provenance: numbers the shop changed are now maker-fixed
  const prov = o(t.provenance);
  if (Object.keys(prov).length) {
    const entries = (prov.entries = o(prov.entries));
    for (const c of ctx.changes) { const m = /^parameters\.([^.]+)\.value$/.exec(c.path); if (m) entries[`parameters.${m[1]}`] = { precision: 'precise', source: 'maker', ref: `revision ${id}` }; }
    t.provenance = prov;
  }
  const toggled = syncDormant(t, ctx);
  syncStates(t, ctx);
  // tcf.parts[id].slot mirrors the 1.0 materialId (§5); a material switch (e.g. slotSwap) moves both
  for (const p of ctx.file.parts) { const e = o(o(t.parts)[p.id]); if (typeof e.slot === 'string' && p.materialId && e.slot !== p.materialId) e.slot = p.materialId; }
  syncShapedProfiles(t, ctx.file.parts);
  const cutOk = !toggled && syncCutList(t, ctx); // a feature switch adds / removes rows: the shop re-derives (stale)
  const man = o(t.manufacturing);
  if (Object.keys(man).length) {
    if (cutOk) man.derivedFrom = id; // every changed part's rows were carried along
    man.status = cutOk ? 'current' : 'stale'; // §9: stale → readers and checkers skip fit checks
  }
  for (const r of Array.isArray(t.renders) ? (t.renders as Obj[]) : []) {
    if (r.status !== 'current') continue;
    r.status = 'stale';
    r.notes = [...(Array.isArray(r.notes) ? (r.notes as string[]) : []), `Stale: made from ${String(r.revisionId)}; ${id} was edited in Maker CAD.`];
  }
  return t;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * §8 / §9: each feature carries the other state of the design as it is now (offState on an on feature, onState on an
 * off one; a switch here flips which), pockets of dormant created inlays (createdRecess), and the hosts' live
 * recess[] (bound values re-evaluated, bind kept).
 */
function syncStates(t: Obj, ctx: ExtWriteContext): void {
  for (const f of arr(t.features)) {
    const st = typeof f.id === 'string' ? ctx.states?.[f.id] : undefined;
    if (!st) continue;
    const on = f.enabled !== false;
    delete f.offState; delete f.onState;
    // only live parts: a shared part another feature's switch made dormant isn't named (§8: nothing live names a missing part)
    const live = new Set(ctx.file.parts.map((p) => p.id));
    const parts = st.other?.parts.filter((p) => live.has(p.id)) ?? [], removes = st.other?.removes.filter((id) => live.has(id)) ?? [];
    const adds = st.other?.adds?.filter((p) => !live.has(p.id)) ?? [];
    if (st.other) f[on ? 'offState' : 'onState'] = on ? { parts, ...(adds.length ? { adds } : {}), removes } : { parts, removes };
    if (st.createdRecess && Object.keys(st.createdRecess).length && !on) f.createdRecess = st.createdRecess; else delete f.createdRecess;
  }
  const tparts = (t.parts = o(t.parts));
  // a part that exists only in the other state (offState.adds) came in without tcf.parts extras: borrow the role /
  // assembly of a part from its group that just left (the feature's created parts), so tcf.parts keys = parts[] ids
  const gone = arr(t.features).flatMap((f) => Object.entries(o(f.createdPartsExt)).map(([id, e]) => ({ id, e: o(e), group: ctx.dormant[String(f.id)]?.find((p) => p.id === id)?.group })));
  const asm = arr(t.assemblies).map((x) => String(x.id));
  for (const p of ctx.file.parts) {
    if (tparts[p.id]) continue;
    const like = gone.find((g) => g.group && g.group === p.group)?.e ?? gone[0]?.e;
    tparts[p.id] = { role: typeof like?.role === 'string' ? like.role : p.id, assembly: typeof like?.assembly === 'string' ? like.assembly : asm[0] ?? 'piece', ...(p.materialId ? { slot: p.materialId } : {}), precision: 'estimated', notes: ['Added by switching a feature in Maker CAD (offState.adds carries no tcf.parts extras).'] };
  }
  for (const [id, e0] of Object.entries(tparts)) {
    const e = o(e0), r = ctx.recess?.[id];
    if (r?.length) e.recess = r.map((x) => ({ inlay: x.inlay, face: x.face, depth: r3(x.depth), outline: { ...x.outline, width: r3(x.outline.width), height: r3(x.outline.height) }, ...(x.bind ? { bind: x.bind } : {}) }));
    else delete e.recess;
  }
}
const wireLoop = (l: ExactLoop): Obj => ({ start: l.start.map(r3), segments: l.segs.map((sg) => (sg.kind === 'line' ? { line: sg.to.map(r3) } : { arc: { to: sg.to.map(r3), center: sg.center.map(r3), ...(sg.cw ? { cw: true } : {}) } })) });
const wireExact = (ex: ExactProfile, keep: Obj): Obj => ({
  outer: wireLoop(ex.outer),
  ...(ex.holes?.length ? { holes: ex.holes.map((h) => ('circle' in h ? { circle: h.circle } : wireLoop(h))) } : {}),
  ...(keep.tessellation ? { tessellation: keep.tessellation } : {}),
});

/** A 1.1 profile.shape that moved → its library profile (outer corners, radii, holes, exact arcs) moves with it. */
function syncShapedProfiles(t: Obj, parts: PartDef[]): void {
  const lib = o(t.profiles), tparts = o(t.parts);
  const users = new Map<string, string[]>();
  for (const [pid, e] of Object.entries(tparts)) { const id = o(e).profileId; if (typeof id === 'string') users.set(id, [...(users.get(id) ?? []), pid]); }
  for (const p of parts) {
    if (p.kind !== 'extrusion' || !p.profile.shape) continue;
    const id = o(tparts[p.id]).profileId;
    if (typeof id !== 'string' || !lib[id] || (users.get(id) ?? []).length > 1) continue; // shared library profiles stay as they are
    const s = p.profile.shape, prof = o(lib[id]), r = shapeRadius(s);
    prof.outer = shapeCorners(s).map((q) => q.map(r3));
    if (r > 0) prof.radii = [r, r, r, r].map(r3); else delete prof.radii;
    if (s.holes?.length) prof.holes = s.holes.map((h) => shapeCorners(h).map((q) => q.map(r3)));
    const ex = shapeExact(p.profile);
    if (ex && prof.exact) prof.exact = wireExact(ex, o(prof.exact));
  }
}

/**
 * Carry the cut list along with the geometry: each row's finished / rough sizes shift by its parts' dimension changes
 * (rank by rank; rows of a part built from several pieces — fabricatedAs — match by value), board feet and areas are
 * recomputed with Bench's formulas, and BOM lines that sum cut rows follow. Returns false when some change could not be
 * carried (the cut list then stays stale: derivedFrom keeps the old revision).
 */
function syncCutList(t: Obj, ctx: ExtWriteContext): boolean {
  const man = o(t.manufacturing);
  const rows = Array.isArray(man.cutList) ? (man.cutList as Obj[]) : [];
  if (!rows.length) return true;
  const tparts = o(t.parts);
  const { before, after } = ctx.dims;
  const changed = Object.keys(after).filter((id) => before[id] && after[id].some((v, k) => Math.abs(v - before[id][k]) > 1e-6));
  const removed = Object.keys(before).filter((id) => !after[id]);
  if (removed.length) return false;
  let ok = true;
  const carried = new Set<string>();
  const tracked = new Set<string>(); // part#rank covered by some row
  const K = ['lengthMm', 'widthMm', 'thicknessMm'] as const;
  for (const c of rows) {
    const ps = (Array.isArray(c.parts) ? c.parts : []) as string[];
    const ch = ps.filter((id) => changed.includes(id));
    if (!ch.length) continue;
    if (ch.length !== ps.length) { ok = false; continue; }
    const fab = ps.some((id) => (Array.isArray(o(tparts[id]).fabricatedAs) ? (o(tparts[id]).fabricatedAs as Obj[]) : []).some((x) => x.cutListId === c.id));
    const fin = o(c.finished), rough = o(c.rough);
    // upholstery (a hide / foam blank around the part): its length and width follow, its thickness is its own
    const uph = c.stock === 'upholstery';
    // the same per-size rule as the panel (model.cutRowShift)
    const sh = cutRowShift(K.map((k) => (typeof fin[k] === 'number' ? (fin[k] as number) : undefined)), ps.map((id) => before[id]), ps.map((id) => after[id]), { fabricated: fab, upholstery: uph });
    if (!sh) { ok = false; continue; }
    const delta = sh.delta;
    ps.forEach((id) => sh.tracked.forEach((k) => tracked.add(`${id}#${k}`)));
    if (K.some((k, i) => typeof fin[k] === 'number' && !((fin[k] as number) + delta[i] > 0)) || [0, 1].some((i) => typeof rough[K[i]] === 'number' && !((rough[K[i]] as number) + delta[i] > 0))) { ok = false; continue; } // sizes that would vanish: leave the row, stale
    K.forEach((k, i) => { if (typeof fin[k] === 'number') fin[k] = r3((fin[k] as number) + delta[i]); });
    // r5: the shoulder length follows the cut length (the tenon allowance is the joint's); the row's note says both
    if (typeof c.shoulderLengthMm === 'number' && delta[0]) {
      c.shoulderLengthMm = r3((c.shoulderLengthMm as number) + delta[0]);
      if (typeof c.notes === 'string' && typeof fin.lengthMm === 'number') c.notes = c.notes.replace(/cut length\s+[\d.]+\s*=\s*[\d.]+\s+between shoulders/, `cut length ${fin.lengthMm} = ${c.shoulderLengthMm} between shoulders`);
    }
    if (Object.keys(rough).length) {
      for (const [i, k] of [[0, 'lengthMm'], [1, 'widthMm']] as const) if (typeof rough[k] === 'number') rough[k] = r3((rough[k] as number) + delta[i]);
      if (delta[2] && typeof fin.thicknessMm === 'number') { const q = [4, 5, 6, 8, 10, 12, 16].find((n) => (25.4 * n) / 4 - (fin.thicknessMm as number) >= 4.8); if (q) { rough.thicknessMm = r3((25.4 * q) / 4); rough.nominal = `${q}/4`; } else ok = false; }
      if (typeof c.boardFeet === 'number' && [rough.lengthMm, rough.widthMm, rough.thicknessMm].every((v) => typeof v === 'number')) c.boardFeet = Math.round(((rough.thicknessMm as number) / 25.4) * ((rough.widthMm as number) / 25.4) * ((rough.lengthMm as number) / 25.4) / 144 * Number(c.qty ?? 1) * 100) / 100;
    }
    for (const k of ['sheetAreaM2', 'slabAreaM2']) if (typeof c[k] === 'number') c[k] = r3(((fin.lengthMm as number) * (fin.widthMm as number) * Number(c.qty ?? 1)) / 1e6);
    ps.forEach((id) => carried.add(id));
  }
  if (changed.some((id) => !carried.has(id) && rows.some((c) => ((c.parts ?? []) as string[]).includes(id)))) ok = false;
  // a changed dimension that no row of the part tracks (e.g. a mitred border's width) → the cut list can't follow
  if (changed.some((id) => carried.has(id) && before[id].some((v, k) => Math.abs(after[id][k] - v) > 1e-6 && !tracked.has(`${id}#${k}`)))) ok = false;
  // BOM lines that sum the cut list: each line from its own rows (fromCutList; else the rows of its material slot;
  // else, as the only lumber line, every row) — two lumber lines (primary / dark, primary / substrate) don't share a total
  const bfOf = (from: Obj[]) => from.reduce((a, c) => a + (typeof c.boardFeet === 'number' ? c.boardFeet : 0), 0);
  const bomLines = Array.isArray(man.bom) ? (man.bom as Obj[]) : [], bfLines = bomLines.filter((b) => b.unit === 'bf');
  const slotOfRow = (c: Obj) => String(c.slot ?? c.materialId ?? o(tparts[((c.parts ?? []) as string[])[0]]).slot ?? '');
  for (const b of bomLines) {
    if (b.unit === 'bf') {
      const from = Array.isArray(b.fromCutList) ? rows.filter((c) => (b.fromCutList as string[]).includes(String(c.id)))
        : typeof b.slot === 'string' && bfLines.length > 1 ? rows.filter((c) => slotOfRow(c) === b.slot) : rows;
      if (from.length || bfLines.length === 1) {
        const net = bfOf(from);
        b.quantity = Math.round(net * (1 + Number(b.wastePct ?? 0) / 100) * 10) / 10;
        // the description's "net N bf" follows the line it describes
        if (typeof b.description === 'string') b.description = b.description.replace(/net\s+[\d.]+\s*bf/, `net ${net.toFixed(2)} bf`);
      }
    }
    else if (b.unit === 'm2' && Array.isArray(b.fromCutList)) { const from = rows.filter((c) => (b.fromCutList as string[]).includes(String(c.id))); const a = from.reduce((s2, c) => s2 + Number(c.sheetAreaM2 ?? c.slabAreaM2 ?? 0), 0); if (from.length) { b.quantity = r3(a * (1 + Number(b.wastePct ?? 0) / 100)); if (typeof b.description === 'string') b.description = b.description.replace(/net\s+[\d.]+\s*m²/, `net ${a.toFixed(3)} m²`); } }
  }
  return ok;
}

const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const relMin = (r: Obj) => (/sym|mirror/.test(String(r.type)) ? 1 : 2);
/** relation types whose parts are an unordered set (a missing member can be dropped); in the others each position means
 * something (frames: the panel first; inset-by / distance / centered / mirror: a pair), so a missing part drops the relation */
const LIST_RELATIONS = new Set(['symmetric', 'equal-spacing', 'equal', 'flush']);
const keepRelation = (r: Obj, has: (id: string) => boolean) => LIST_RELATIONS.has(String(r.type)) || ((r.parts ?? []) as string[]).every(has);

/**
 * Feature switches (§8): a feature switched off here moves its created parts out of the live design into
 * features[].createdParts / createdPartsExt / createdCutList / createdJoints / createdRelations; one switched back on
 * brings them back. Then nothing live (tcf.parts, cut list, BOM, joints, relations, kits, feature parts, provenance)
 * names a part that isn't in parts[]. Returns true when any feature changed state.
 */
function syncDormant(t: Obj, ctx: ExtWriteContext): boolean {
  const live = new Set(ctx.file.parts.map((p) => p.id));
  const man = (t.manufacturing = o(t.manufacturing));
  const tparts = (t.parts = o(t.parts));
  let toggled = false;
  for (const f of arr(t.features)) {
    if (typeof f.id !== 'string' || !(f.id in ctx.accents)) continue;
    const was = f.enabled !== false, now = ctx.accents[f.id];
    if (was === now) continue;
    toggled = true;
    f.enabled = now;
    const creates = (Array.isArray(f.creates) ? f.creates : []) as string[];
    if (!now) {
      const D = new Set(creates.filter((id) => !live.has(id)));
      const parts = (ctx.dormant[f.id] ?? []).filter((p) => D.has(p.id));
      if (parts.length) f.createdParts = parts; else delete f.createdParts;
      f.createdPartsExt = Object.fromEntries([...D].filter((id) => tparts[id]).map((id) => [id, tparts[id]]));
      const rows = arr(man.cutList);
      f.createdCutList = rows.filter((r) => ((r.parts ?? []) as string[]).length && ((r.parts ?? []) as string[]).every((id) => D.has(id)));
      const reach = (id: string) => D.has(id) || live.has(id);
      f.createdJoints = arr(man.joints).filter((j) => arr(j.parts).some((x) => D.has(String(x.part))) && arr(j.parts).every((x) => reach(String(x.part))));
      f.createdRelations = arr(t.relations).filter((r) => ((r.parts ?? []) as string[]).some((id) => D.has(id)) && keepRelation(r, reach)).map((r) => ({ ...r, parts: ((r.parts ?? []) as string[]).filter(reach) })).filter((r) => (r.parts as string[]).length >= relMin(r));
    } else {
      // back on: what travelled dormant comes back (relations with the same id replace the live, smaller one)
      for (const [id, e] of Object.entries(o(f.createdPartsExt))) if (live.has(id)) tparts[id] = e;
      const rows = (man.cutList = arr(man.cutList)), have = new Set(rows.map((r) => r.id));
      for (const r of arr(f.createdCutList)) if (!have.has(r.id)) rows.push(r);
      const js = (man.joints = arr(man.joints)), jh = new Set(js.map((j) => j.id));
      for (const j of arr(f.createdJoints)) if (!jh.has(j.id)) js.push(j);
      const rels = (t.relations = arr(t.relations));
      for (const r of arr(f.createdRelations)) { const i = rels.findIndex((x) => x.id === r.id); if (i >= 0) rels[i] = r; else rels.push(r); }
      f.parts = [...new Set([...((f.parts ?? []) as string[]), ...creates.filter((id) => live.has(id))])];
      for (const k of ['createdParts', 'createdPartsExt', 'createdCutList', 'createdJoints', 'createdRelations']) delete f[k];
    }
  }
  if (!toggled) return false;
  // live references only
  for (const id of Object.keys(tparts)) if (!live.has(id)) delete tparts[id];
  const rows0 = arr(man.cutList);
  const rows = rows0.map((r) => { const ps = ((r.parts ?? []) as string[]); const keep = ps.filter((id) => live.has(id)); return keep.length === ps.length ? r : { ...r, parts: keep, qty: keep.length }; }).filter((r) => ((r.parts ?? []) as string[]).length);
  if ('cutList' in man) man.cutList = rows;
  const cutIds = new Set(rows.map((r) => r.id));
  if ('bom' in man) man.bom = arr(man.bom).map((b) => (Array.isArray(b.fromCutList) ? { ...b, fromCutList: (b.fromCutList as string[]).filter((id) => cutIds.has(id)) } : b)).filter((b) => !Array.isArray(b.fromCutList) || (b.fromCutList as string[]).length || b.unit !== 'bf');
  if ('joints' in man) man.joints = arr(man.joints).filter((j) => arr(j.parts).every((x) => live.has(String(x.part))));
  if ('relations' in t) t.relations = arr(t.relations).filter((r) => keepRelation(r, (id) => live.has(id))).map((r) => ({ ...r, parts: ((r.parts ?? []) as string[]).filter((id) => live.has(id)), ...(Array.isArray(r.between) ? { between: (r.between as string[]).filter((id) => live.has(id)) } : {}) })).filter((r) => (r.parts as string[]).length >= relMin(r) && (!Array.isArray(r.between) || r.between.length === 2));
  for (const k of Object.values(o(t.hardware))) if (Array.isArray(o(k).parts)) o(k).parts = (o(k).parts as string[]).filter((id) => live.has(id));
  for (const f of arr(t.features)) if (Array.isArray(f.parts)) f.parts = (f.parts as string[]).filter((id) => live.has(id));
  const entries = o(o(t.provenance).entries);
  for (const k of Object.keys(entries)) {
    const pm = /^parts\[([^\]*]+)\]/.exec(k), cm = /^@tcf\.manufacturing\.cutList\[([^\]]+)\]/.exec(k);
    if ((pm && !live.has(pm[1])) || (cm && !cutIds.has(cm[1]))) delete entries[k];
  }
  return true;
}

/**
 * Maker CAD's internal model for the design-JSON extras (beyond maker-cad.import 1.0): profile library, vendor-aware
 * materials, accents that drive parameters, manufacturing annotations (grain, edges, joinery, cut list), precision
 * flags, hardware kits and structured constraints.
 *
 * These are OUR names, not wire names. The file → model mapping lives in ./extensions.ts only (Bench owns the wire
 * schema); retargeting to Bench's draft means editing that one module. Everything here is optional, so 1.0 files and
 * old projects simply have no `ext`.
 */
import { arcSegments } from '../tess';
import type { ImportFile } from './types';
import type { ParameterDef, PartDef, Pt2, HoleDef } from './types';

/** How sure the source is about a number (Bench's tcf.design levels): `estimated` = from a brief / render; `derived` = computed from rules / other dimensions; `precise` = measured / engineered. */
export type Precision = 'estimated' | 'derived' | 'precise';
export const PRECISIONS: Precision[] = ['estimated', 'derived', 'precise'];

export interface VendorRef {
  /** vendor key, e.g. "thinslabz", "vivid-copper", "hn-deco-metal" */
  id: string;
  /** true when the source named no vendor and the default for the material kind was filled in (metal → vivid-copper) */
  isDefault?: boolean;
  note?: string;
  name?: string;
  /** vendor's product / colour id, e.g. "stone-carrara", "copper_sheet" */
  productId?: string;
  sku?: string;
  url?: string;
}
/** metal suppliers that carry copper sheet only (Seth, 2026-10-19) */
export const SHEET_ONLY_VENDORS = ['vivid-copper', 'hn-deco-metal', 'hn-deco'];
/** solid metal stock forms (not sheet) */
export const SOLID_METAL_FORMS = ['bar', 'rod', 'tube', 'pipe', 'flat-bar', 'round', 'square', 'angle'];
export interface MaterialExt {
  /** equivalent products from accepted alternate suppliers (tcf catalog aliases[]), e.g. HN Deco Metal for a Vivid Copper sheet */
  alternates?: VendorRef[];
  /** the source's catalog entry id (e.g. wood:qs-white-oak) and the slot label */
  catalogId?: string;
  slot?: string;
  /** finer class than 1.0 `kind`: solid-wood, veneer, plywood, stone-panel, sheet-metal, bar-stock, leather, fabric, foam, hardware … (free text) */
  subkind?: string;
  vendor?: VendorRef;
  /** stock thickness (stone panel 8, sheet …) */
  thicknessMm?: number;
  gauge?: number;
  /** grain figure the shop must buy for (wood) */
  figure?: string;
  /** one of the photoreal looks (src/render/materials.ts) when the source knows it */
  appearance?: string;
  notes?: string[];
}

export interface ProfileDef {
  id: string;
  label?: string;
  outer: Pt2[];
  /** per-vertex corner radius (same length as outer; 0 = sharp) */
  radii?: number[];
  holes?: HoleDef[];
  notes?: string[];
  /** true 2D geometry (lines + arcs) for DXF/CNC; `outer` stays the display polyline */
  exact?: ExactProfile;
}

/** Exact profile loops: a start point, then line / arc segments (arcs counter-clockwise unless `cw`). */
export type ExactSeg = { kind: 'line'; to: Pt2 } | { kind: 'arc'; to: Pt2; center: Pt2; cw?: boolean };
export interface ExactLoop { start: Pt2; segs: ExactSeg[] }
export interface ExactProfile { outer: ExactLoop; holes?: (ExactLoop | { circle: { cx: number; cy: number; diameter: number } })[] }

/** One physical joint (preferred over the per-part 1.0 `joinery` when present). */
export interface PhysicalJoint {
  id: string;
  type: string;
  /** the 1.0 joinery enum value it projects to */
  makerCadType?: string;
  parts: { part: string; role?: string; face?: string }[];
  count?: number;
  params?: Record<string, number | string | boolean>;
  fastener?: { kitId?: string; spec?: string; qty?: number };
  glue?: string;
  notes?: string[];
}

/** An image of the piece and whether it still shows the current design. */
export interface RenderInfo { id: string; url?: string; revisionId?: string | null; status: 'current' | 'stale' | 'legacy'; view?: string; promptHash?: string | null; notes?: string[]; hashOk?: boolean }

/** Secondary material on parts that can change dimensions (e.g. rails framing stone go to 102 mm deep). */
export interface AccentDef {
  /** while on, these parts use material `on`; while off, `off` (e.g. metal legs: metal slot ↔ wood slot) */
  materialSwap?: { parts: string[]; on: string; off: string };
  id: string;
  label: string;
  /** material the accent uses (materials[] id) */
  materialId?: string;
  /** e.g. stone, metal, leather, wood */
  kind?: string;
  /** e.g. inlay, panel, clad, full-top, wrap, band */
  treatment?: string;
  /** parts carrying it */
  parts: string[];
  /** parts that exist only while it is on (stone field, substrate …) */
  creates?: string[];
  /** rule checks the source ran */
  rules?: { ref: string; requires: string; satisfied?: boolean }[];
  enabled: boolean;
  /**
   * Parameter overrides. While enabled: `value` / `expression`. While disabled: `offValue` when given, else the
   * parameter's own value. (A 1.x file carries the as-designed numbers in `parameters`, so readers that ignore the
   * extension still get the accent-sized piece.)
   */
  drives?: Record<string, { value?: number; expression?: string; offValue?: number; reason?: string }>;
  notes?: string[];
  /**
   * What switching this one accent changes besides materials (tcf features[].offState on an on file, onState on an off
   * file): `parts` = the other state's defs of shared parts whose geometry differs (replace by id), `adds` = parts that
   * exist only in the other state (besides `creates`, which travel in the stash), `removes` = ids that exist only now.
   */
  otherState?: AccentState;
  /** pockets the accent's created inlays need in hosts that stay (host id → recesses), carried while it is off */
  createdRecess?: Record<string, Recess[]>;
}
export interface AccentState { parts: PartDef[]; adds?: PartDef[]; removes: string[] }
/**
 * An inlay pocket in a host part (tcf.parts[host].recess[]), in the host's own frame before its rotation and position.
 * `face` is the face it opens on; the outline lies in that face with (u, v) = ±z → (x, y), ±x → (z, y), ±y → (x, z).
 * `bind`: expressions for depth / outline.width / outline.height (the file's parameters).
 */
export interface Recess {
  inlay: string; face: '+x' | '-x' | '+y' | '-y' | '+z' | '-z'; depth: number;
  outline: { kind: 'rect' | 'ring'; width: number; height: number; cx: number; cy: number };
  bind?: Record<string, string>;
}
/** a pocket on a cut-list host row (tcf cutList[].pockets[]) */
export interface Pocket { part: string; inlay: string; face: string; depth: number; shape: string; width: number; height: number }

export interface GrainNote { axis?: 'x' | 'y' | 'z'; figure?: string; match?: string; notes?: string }
export interface CutListEntry {
  /** part ids this row covers (empty = loose stock / hardware) */
  parts: string[];
  label: string;
  qty: number;
  /** the source row's id (tcf manufacturing.cutList[].id), when read from one */
  sourceId?: string;
  materialId?: string;
  /** finished size L × W × T (L = the cut length: tenons included) */
  finished?: { length: number; width: number; thickness: number };
  /** Bench r5: the length between the shoulders (what the drawn part measures) and the tenon stock on top of it;
   * finished.length = shoulderLength + tenonAllowance */
  shoulderLength?: number;
  tenonAllowance?: number;
  rough?: { length: number; width: number; thickness: number };
  stock?: string;
  precision?: Precision;
  provenance?: Provenance;
  notes?: string;
  /** inlay pockets cut into this row's parts */
  pockets?: Pocket[];
  /** a piece of a part built from several (tcf fabricatedAs): its sizes match the part's dimensions by value, not rank */
  fabricated?: boolean;
  /** cutListOf after an edit: `resized` = the row follows its parts' new size (the export writes it, cut list current);
   * `stale` = the edit can't be carried into this row (the export marks the cut list stale); `from` = the size as imported */
  edit?: { state: 'resized' | 'stale'; from: { length: number; width: number; thickness: number } };
}
export interface PartExt {
  /** structural role (leg, apron, top-frame …), assembly id, the part it mirrors */
  role?: string;
  assembly?: string;
  mirrorOf?: string;
  precision?: Precision;
  /** per-field precision, field path → level (overrides `precision`) */
  fieldPrecision?: Record<string, Precision>;
  /** provenance of the part ('' key) and of its fields ("dimensions.width", "profile" …) */
  provenance?: Record<string, Provenance>;
  /** profile library id this extrusion came from */
  profileId?: string;
  accents?: string[];
  grain?: GrainNote;
  /** shop process hints: cnc, bandsaw, steam-bend, laminate, weld … */
  process?: string[];
  finish?: string;
  cut?: CutListEntry;
  /** Bench r5 tcf.parts[id].tenonEndOf: a drawn tenon end (seen through its host, e.g. a through-tenon on a leg) — part of
   * another part's tenon stock, so it has no cut-list row of its own */
  tenonEndOf?: string;
  /** Bench r17 tcf.parts[id].turnedEndOf: this part is a leg's turned-down end inside a sheet sleeve (the end block, its rebated
   * foot): part of that leg, cut from its blank, buried by the sleeve — never an inlay let into it */
  turnedEndOf?: string;
  /** Bench r15 tcf.parts[id].bodyOf: this part is one body of the named host (a lofted post's prisms, a sleeve's closed hem, a leg
   * end's foot): it belongs to the host, so it is never an inlay of the host */
  bodyOf?: string;
  /** on a leg: the sheet sleeve its turned-down end sits in (tcf.parts[leg].shape.turnedEnd.sleeve) */
  turnedEndSleeve?: string;
  hardwareKit?: string;
  notes?: string[];
  /** Gauge r47 #9: the image fit could not confirm this member (tcf.imageFit.lowConfidence names it, or its host, or the
   * pair it is one side of; or tcf.parts[id].lowConfidence) — the value is the member id the source named */
  lowConfidence?: string;
  /** inlay pockets cut into this part (values as now; `bind` re-evaluated with the parameters) */
  recess?: Recess[];
}
export interface HardwareKit {
  id: string;
  name: string;
  vendor?: VendorRef;
  qty?: number;
  items?: { name: string; qty: number; sku?: string; materialId?: string }[];
  parts?: string[];
  notes?: string[];
}
export interface ConstraintExt {
  id?: string;
  type: string;
  parts?: string[];
  refs?: { part: string; face?: string; edge?: string }[];
  value?: number;
  unit?: string;
  text?: string;
  /** who set it: bench rules, a maker edit, a vendor limit … */
  source?: string;
}
export interface AssemblyDef { id: string; name: string; parent?: string | null; glueUp?: number }
/** where a number came from: precision + source (brief, size-table, rule, customer, measured, maker, default) + ref */
export interface Provenance { precision?: Precision; source?: string; ref?: string; toleranceMm?: number; note?: string }
export interface ParameterMeta { group?: string; step?: number; default?: number; editableBy?: string[]; ownedBy?: string; options?: number[]; provenance?: Provenance }
export interface BomLine { id: string; description: string; quantity?: number; unit?: string; materialId?: string; notes?: string }
export interface RevisionInfo { id?: string; parent?: string | null; status?: string; summary?: string; createdAt?: string; author?: string; customerNotes?: string[] }
export interface PieceExt {
  /** which mapping read it, and its version */
  source: { adapter: string; schema?: string; version?: string };
  /** tcf.imageFit.lowConfidence as written: the members (and "piece-type") the image fit marked low confidence */
  lowConfidence?: string[];
  revision?: RevisionInfo;
  /** tcf.design.piece (sofa, dining-table …): the piece type when the 1.0 piece.category is missing or 'other' */
  designPiece?: string;
  /** earlier revisions, oldest first */
  history?: RevisionInfo[];
  renders?: RenderInfo[];
  joints?: PhysicalJoint[];
  /** piece-level provenance (overall size, defaults) */
  provenance?: { overall?: Provenance; defaults?: Provenance };
  /**
   * The source's extension block, kept verbatim so a 1.x export can carry it back out (the map's `write` hook updates
   * it). `baseline` = fingerprint + values of the base layer as imported, so the writer can tell what was edited.
   */
  passthrough?: { map: string; block: string; data: unknown; baseline: { hash: string; parameters: Record<string, number | string>; parts: Record<string, string>; accents: Record<string, boolean>; dims?: Record<string, number[]>; overallMatched?: boolean } };
  assemblies?: AssemblyDef[];
  parameterMeta?: Record<string, ParameterMeta>;
  bom?: BomLine[];
  /** parts an accent's `creates` removed while it is off (restored when it comes back on) */
  stash?: Record<string, PartDef[]>;
  precision?: Precision;
  profiles?: ProfileDef[];
  materials?: Record<string, MaterialExt>;
  accents?: AccentDef[];
  cutList?: CutListEntry[];
  hardware?: HardwareKit[];
  constraints?: ConstraintExt[];
  notes?: string[];
}

/* ——— pure helpers (tested in scripts/test-design-json.ts) ——— */

/** Parameters with every enabled accent's overrides applied (later accents win). */
export function effectiveParameters(params: Record<string, ParameterDef>, ext?: PieceExt | null): Record<string, ParameterDef> {
  if (!ext?.accents?.some((a) => a.drives)) return params;
  const out = structuredClone(params);
  // disabled accents first (restore their off values), then enabled ones win
  for (const a of [...ext.accents.filter((x) => !x.enabled), ...ext.accents.filter((x) => x.enabled)]) {
    for (const [name, d] of Object.entries(a.drives ?? {})) {
      if (!(name in out)) continue;
      const base = out[name];
      if (!a.enabled) { if (d.offValue !== undefined) { out[name] = { ...base, value: d.offValue }; delete out[name].expression; } continue; }
      const next: ParameterDef = { ...base, description: [base.description, `${a.label}: ${d.reason ?? 'accent override'}`].filter(Boolean).join(' · ') };
      if (d.expression !== undefined) { next.expression = d.expression; delete next.value; } else if (d.value !== undefined) { next.value = d.value; delete next.expression; }
      out[name] = next;
    }
  }
  return out;
}

/** Which accents currently drive a parameter. */
export function accentDriversOf(name: string, ext?: PieceExt | null): AccentDef[] {
  return (ext?.accents ?? []).filter((a) => a.enabled && a.drives && name in a.drives);
}

/** Round a polygon's corners: radius r at vertex i becomes an arc of `seg` segments (clamped to half the shorter edge). */
/** How far apart two closed outlines are, mm: the larger of the two one-way distances from each vertex of one to the
 * other's edges (a symmetric Hausdorff distance over vertices). Point counts don't matter: a 36-point and a 48-point
 * tessellation of the same rounded rectangle agree to their chord errors. */
export function outlineDeviation(a: Pt2[], b: Pt2[]): number {
  const one = (P: Pt2[], Q: Pt2[]) => {
    let worst = 0;
    for (const p of P) {
      let best = Infinity;
      for (let i = 0; i < Q.length; i++) {
        const q0 = Q[i], q1 = Q[(i + 1) % Q.length], dx = q1[0] - q0[0], dy = q1[1] - q0[1], L = dx * dx + dy * dy;
        const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - q0[0]) * dx + (p[1] - q0[1]) * dy) / L)) : 0;
        best = Math.min(best, Math.hypot(p[0] - q0[0] - t * dx, p[1] - q0[1] - t * dy));
      }
      worst = Math.max(worst, best);
    }
    return worst;
  };
  if (!a.length || !b.length) return Infinity;
  return Math.max(one(a, b), one(b, a));
}
/** an inline outline may differ from the shape / library profile it stands for by this much (Gauge spec 4: ±0.5 mm) */
export const OUTLINE_TOL_MM = 0.5;
/** Round the corners of a polygon. `seg` segments per corner arc; with `adaptive`, more where the radius needs them so the
 * chord error stays under CHORD_TOL_MM (tess.arcSegments) — the viewport's geometry. Without it, exactly `seg` (Bench's
 * inline 1.0 outlines are written that way). */
export function filletPolygon(pts: Pt2[], radii: number[] | undefined, seg = 8, adaptive = false): Pt2[] {
  if (!radii?.some((r) => r > 0)) return pts.map((p) => [p[0], p[1]]);
  const n = pts.length, out: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const r0 = radii[i] ?? 0;
    const ux = a[0] - p[0], uy = a[1] - p[1], vx = b[0] - p[0], vy = b[1] - p[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    const ang = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv || 1))));
    if (!(r0 > 0) || lu < 1e-9 || lv < 1e-9 || ang < 1e-6 || Math.PI - ang < 1e-6) { out.push([p[0], p[1]]); continue; }
    // distance from the corner to the tangent points, clamped so neighbouring fillets don't overlap
    const t = Math.min(r0 / Math.tan(ang / 2), lu / 2, lv / 2);
    const r = t * Math.tan(ang / 2);
    const t1: Pt2 = [p[0] + (ux / lu) * t, p[1] + (uy / lu) * t], t2: Pt2 = [p[0] + (vx / lv) * t, p[1] + (vy / lv) * t];
    const bx = ux / lu + vx / lv, by = uy / lu + vy / lv, bl = Math.hypot(bx, by);
    const d = r / Math.sin(ang / 2);
    const c: Pt2 = [p[0] + (bx / bl) * d, p[1] + (by / bl) * d];
    let s = Math.atan2(t1[1] - c[1], t1[0] - c[0]), e = Math.atan2(t2[1] - c[1], t2[0] - c[0]);
    let sweep = e - s;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    const ns = adaptive ? arcSegments(r, Math.abs(sweep), seg) : seg; // adaptive: at least `seg`, more for a big radius
    for (let k = 0; k <= ns; k++) { const th = s + (sweep * k) / ns; out.push([c[0] + r * Math.cos(th), c[1] + r * Math.sin(th)]); }
    void e;
  }
  return out;
}

/** Profile extents (local X × Y) for the inspector. */
export function profileExtents(outer: Pt2[]): { width: number; height: number } {
  const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** A part's precision for one field (field override → part → piece → 1.0 `estimated` flag). */
/** "derived (rule · r-slats-spaced · ±1 mm)" */
export function provenanceText(p: Provenance | undefined): string {
  if (!p) return '';
  const extra = [p.source, p.ref, p.toleranceMm !== undefined ? `±${p.toleranceMm} mm` : '', p.note].filter(Boolean).join(' · ');
  return `${p.precision ?? ''}${extra ? `${p.precision ? ' ' : ''}(${extra})` : ''}`;
}

export function precisionOf(part: PartDef & { ext?: PartExt }, field?: string, piece?: PieceExt | null): Precision | undefined {
  return (field && part.ext?.fieldPrecision?.[field]) || part.ext?.precision || piece?.precision || (part.estimated ? 'estimated' : undefined);
}

function sortedDimsOf(p: PartDef): number[] {
  if (p.kind === 'box') return [p.dimensions.width, p.dimensions.height, p.dimensions.depth].sort((a, b) => b - a);
  if (p.kind === 'cylinder') return [p.dimensions.diameter, p.dimensions.diameter, p.dimensions.length].sort((a, b) => b - a);
  const e = profileExtents([...p.profile.outer, ...(p.profile.loft?.outer ?? [])]);
  return [e.width, e.height, p.dimensions.depth].sort((a, b) => b - a);
}

/** Cut list: the source's rows (resized to follow edits) when it sent them, else one row per made part from its own size (locked = purchased parts are left out; identical parts are grouped). */
/**
 * How one cut row follows its parts' dimension change — shared by the panel (cutListOf) and the export (tcfWrite
 * syncCutList) so they can't drift. `fin` = the row's finished L, W, T; `before` / `after` = each of the row's parts'
 * sorted dimensions as imported / now. Rank by rank, except a piece of a part built from several (fabricated: match each
 * size to the part dimension of the same value) and upholstery (its own thickness). Returns null when the parts didn't
 * all change the same way; else the per-size delta and which of the part's dimension ranks the row tracks.
 */
export function cutRowShift(fin: (number | undefined)[], before: number[][], after: number[][], o: { fabricated?: boolean; upholstery?: boolean }): { delta: number[]; tracked: number[] } | null {
  const d0 = before[0], d1 = after[0];
  if (!d0 || !d1 || before.some((b) => b.some((v, k) => Math.abs(v - d0[k]) > 1e-6)) || after.some((a) => a.some((v, k) => Math.abs(v - d1[k]) > 1e-6))) return null;
  const delta = [0, 0, 0], tracked = new Set<number>();
  fin.forEach((v, i) => {
    if (typeof v !== 'number') return;
    const rank = o.fabricated ? d0.findIndex((x) => Math.abs(x - v) < 1e-6) : o.upholstery && i === 2 ? -1 : i;
    if (rank >= 0) delta[i] = d1[rank] - d0[rank];
  });
  if (o.fabricated) fin.forEach((v) => { if (typeof v === 'number') d0.forEach((x, k) => { if (Math.abs(x - v) < 1e-6) tracked.add(k); }); });
  else (o.upholstery ? [0, 1] : [0, 1, 2]).forEach((k) => tracked.add(k));
  return { delta, tracked: [...tracked] };
}
export const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Cut list: the source's rows when it sent them (sizes carried along with edits, as the export writes them), else one
 * row per made part from its own size (locked = purchased parts are left out; identical parts are grouped). */
export function cutListOf(parts: (PartDef & { ext?: PartExt })[], ext?: PieceExt | null, materials?: { id: string; kind?: string }[]): CutListEntry[] {
  if (ext?.cutList?.length) {
    const base = ext.passthrough?.baseline?.dims ?? {};
    const byId = new Map(parts.map((p) => [p.id, p]));
    const now = (id: string) => { const p = byId.get(id); return p ? sortedDimsOf(p) : undefined; };
    const changed = (id: string) => { const b = base[id], a = now(id); return !!b && !!a && a.some((v, k) => Math.abs(v - b[k]) > 1e-6); };
    const out = ext.cutList.map((r) => {
      if (!r.finished || !r.parts.some(changed)) return { r, tracked: null as null | { ids: string[]; ranks: number[] }, stale: false };
      const f = r.finished, from = { length: f.length, width: f.width, thickness: f.thickness };
      const up = r.stock === 'upholstery' || materials?.find((m) => m.id === r.materialId)?.kind === 'upholstery';
      const ids = r.parts.filter((id) => byId.has(id));
      const sh = ids.length === r.parts.length && ids.every((id) => base[id]) ? cutRowShift([f.length, f.width, f.thickness], ids.map((id) => base[id]), ids.map((id) => now(id)!), { fabricated: r.fabricated, upholstery: up }) : null;
      const next = sh ? [f.length, f.width, f.thickness].map((v, i) => r3(v + sh.delta[i])) : null;
      if (!sh || !next || next.some((v) => !(v > 0))) return { r: { ...r, edit: { state: 'stale' as const, from } }, tracked: null, stale: true };
      // the shoulder length moves with the cut length (the tenon allowance is the joint's, unchanged)
      const shoulder = r.shoulderLength !== undefined ? { shoulderLength: r3(r.shoulderLength + sh.delta[0]) } : {};
      return { r: { ...r, ...shoulder, finished: { length: next[0], width: next[1], thickness: next[2] }, edit: { state: 'resized' as const, from } }, tracked: { ids, ranks: sh.tracked }, stale: false };
    });
    // a changed dimension no row of the part tracks (e.g. a mitred border's width): that part's rows can't follow (stale)
    const cover = new Map<string, Set<number>>();
    for (const x of out) if (x.tracked) for (const id of x.tracked.ids) { const c = cover.get(id) ?? new Set<number>(); x.tracked.ranks.forEach((k) => c.add(k)); cover.set(id, c); }
    const bad = new Set([...cover.keys()].filter((id) => base[id].some((v, k) => Math.abs(now(id)![k] - v) > 1e-6 && !cover.get(id)!.has(k))));
    return out.map((x) => (x.tracked && x.tracked.ids.some((id) => bad.has(id)) ? { ...x.r, edit: { state: 'stale' as const, from: x.r.edit!.from } } : x.r));
  }
  const rows: CutListEntry[] = [];
  for (const p of parts) {
    if (p.ext?.cut) { rows.push(p.ext.cut); continue; }
    if (p.locked || p.ext?.tenonEndOf || p.ext?.turnedEndOf || p.ext?.bodyOf) continue; // a drawn tenon end, a leg's turned-down end, a body of a shaped host: another part's stock, no row of its own (Bench's cut list skips them too)
    let dims: number[] | null = null;
    if (p.kind === 'box') dims = [p.dimensions.width, p.dimensions.height, p.dimensions.depth];
    else if (p.kind === 'extrusion') { const e = profileExtents([...p.profile.outer, ...(p.profile.loft?.outer ?? [])]); dims = [e.width, e.height, p.dimensions.depth]; }
    else dims = [p.dimensions.length, p.dimensions.diameter, p.dimensions.diameter];
    const [l, w, t] = [...dims].sort((a, b) => b - a);
    // rows group by size, material and joinery set (two equal boards cut for different joints are separate rows)
    const key = `${p.materialId ?? ''}|${l.toFixed(1)}|${w.toFixed(1)}|${t.toFixed(1)}|${(p.joinery ?? []).map((j) => j.type).sort().join(',')}`;
    const hit = rows.find((r) => (r as CutListEntry & { _k?: string })._k === key);
    if (hit) { hit.qty++; hit.parts.push(p.id); continue; }
    rows.push(Object.assign({ parts: [p.id], label: p.name, qty: 1, ...(p.materialId ? { materialId: p.materialId } : {}), finished: { length: l, width: w, thickness: t }, ...(precisionOf(p, undefined, ext) ? { precision: precisionOf(p, undefined, ext) } : {}) }, { _k: key }));
  }
  return rows.map((r) => { const { _k, ...rest } = r as CutListEntry & { _k?: string }; void _k; return rest; });
}

/** Exact loop → polygon with DXF bulges (bulge[i] = tan(θ/4) of the segment leaving vertex i; + = counter-clockwise). */
export function exactLoopBulges(l: ExactLoop): { pts: Pt2[]; bulge: number[] } {
  const pts: Pt2[] = [l.start], bulge: number[] = [];
  let cur = l.start;
  for (const s of l.segs) {
    let b = 0;
    if (s.kind === 'arc') {
      const a0 = Math.atan2(cur[1] - s.center[1], cur[0] - s.center[0]), a1 = Math.atan2(s.to[1] - s.center[1], s.to[0] - s.center[0]);
      let sweep = a1 - a0;
      if (s.cw) { while (sweep >= 0) sweep -= 2 * Math.PI; } else { while (sweep <= 0) sweep += 2 * Math.PI; }
      b = Math.tan(sweep / 4);
    }
    bulge.push(b);
    pts.push(s.to);
    cur = s.to;
  }
  // closed loop: drop the repeated end point (its segment is the last bulge)
  const last = pts[pts.length - 1];
  if (pts.length > 1 && Math.hypot(last[0] - l.start[0], last[1] - l.start[1]) < 1e-9) pts.pop();
  else bulge.push(0);
  return { pts, bulge };
}

/** Exact loop → display polyline (`seg` segments per arc, or seg(radius, sweep) per arc). */
export interface ExactArcSpan { center: Pt2; r: number; a0: number; sweep: number }
/** The loop's vertices (in order) and, per segment leaving vertex i, its arc (null for a straight edge). */
export function exactLoopArcs(l: ExactLoop): { pts: Pt2[]; arcs: (ExactArcSpan | null)[] } {
  const { pts, bulge } = exactLoopBulges(l);
  const arcs = pts.map((p, i): ExactArcSpan | null => {
    const b = bulge[i];
    if (!b) return null;
    const q = pts[(i + 1) % pts.length];
    const sweep = 4 * Math.atan(b), chord = Math.hypot(q[0] - p[0], q[1] - p[1]), r = chord / (2 * Math.sin(Math.abs(sweep) / 2));
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, ux = (q[0] - p[0]) / chord, uy = (q[1] - p[1]) / chord;
    const h = r * Math.cos(sweep / 2) * Math.sign(b); // centre lies to the left of p→q for counter-clockwise arcs
    const cx = mx - uy * h, cy = my + ux * h;
    return { center: [cx, cy], r, a0: Math.atan2(p[1] - cy, p[0] - cx), sweep };
  });
  return { pts, arcs };
}

/** Angles strictly inside an arc's span where it crosses a multiple of 90° (its axis-aligned extremes), in sweep order. */
export function arcQuadrantAngles(a0: number, sweep: number): number[] {
  const out: number[] = [], H = Math.PI / 2, eps = 1e-9, lo = Math.min(a0, a0 + sweep), hi = Math.max(a0, a0 + sweep);
  for (let k = Math.ceil((lo + eps) / H); k * H < hi - eps; k++) out.push(k * H);
  return sweep < 0 ? out.reverse() : out;
}

/**
 * Exact loop → polygon. A number = that many segments per arc (export / import-format tessellation, unchanged).
 * A function = viewport display tessellation: each arc is first split at its 0/90/180/270° crossings so the drawn
 * polygon always has vertices at the arc's endpoints and axis-aligned extremes (its bbox is the exact one), then
 * each piece gets segOf(radius, pieceSweep) segments.
 */
export function tessellateExact(l: ExactLoop, segOf: number | ((radius: number, sweep: number) => number) = 16): Pt2[] {
  const { pts, arcs } = exactLoopArcs(l);
  const out: Pt2[] = [];
  pts.forEach((p, i) => {
    out.push(p);
    const a = arcs[i];
    if (!a) return;
    const { center: [cx, cy], r, a0, sweep } = a, at = (t: number): Pt2 => [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    if (typeof segOf === 'number') { for (let k = 1; k < segOf; k++) out.push(at(a0 + (sweep * k) / segOf)); return; }
    const brk = [a0, ...arcQuadrantAngles(a0, sweep), a0 + sweep];
    for (let j = 0; j + 1 < brk.length; j++) {
      const s0 = brk[j], sw = brk[j + 1] - s0, seg = Math.max(1, segOf(r, sw));
      for (let k = 1; k < seg; k++) out.push(at(s0 + (sw * k) / seg));
      if (j + 2 < brk.length) { const e = at(brk[j + 1]); out.push([Math.round(e[0] * 1e9) / 1e9, Math.round(e[1] * 1e9) / 1e9]); }
    }
  });
  return out;
}

/** Circle through three points → centre (null when collinear). */
export function circleCenter3(a: Pt2, b: Pt2, c: Pt2): Pt2 | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const s = (p: Pt2) => p[0] * p[0] + p[1] * p[1];
  return [(s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d, (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d];
}

/** Who may edit a parameter in Maker CAD (the shop = "maker"), and why not. Null = editable. */
export function parameterLock(name: string, ext?: PieceExt | null, params?: Record<string, ParameterDef>): string | null {
  const prm = params?.[name];
  if (prm?.expression !== undefined) return `computed (${prm.expression})`;
  const m = ext?.parameterMeta?.[name];
  const own = m?.ownedBy?.match(/^feature:(.+)$/)?.[1];
  if (own) { const a = ext?.accents?.find((x) => x.id === own); return `owned by the feature “${a?.label ?? own}” — edit or toggle the feature, not the number`; }
  const drv = accentDriversOf(name, ext);
  if (drv.length) return `set by the accent “${drv.at(-1)!.label}” — switch the accent off to edit it`;
  if (m?.editableBy?.length && !m.editableBy.includes('maker')) return `editable by ${m.editableBy.join(', ')} only (not the shop)`;
  return null;
}

/** Snap / check a new value against the parameter's step and options. Returns the value to use, or an error string. */
/**
 * A parameter value as it will be stored. Typed values and spinner / arrow increments apply exactly (`snap` off,
 * the default): a parameter whose default is off its step grid (1957 with step 5) + 100 is 2057, not 2055.
 * `snap: true` rounds to multiples of `parameterMeta.step`; it is dormant (no control uses it).
 */
export function conformParameter(name: string, value: number, ext?: PieceExt | null, params?: Record<string, ParameterDef>, opts: { snap?: boolean } = {}): number | string {
  const m = ext?.parameterMeta?.[name], prm = params?.[name];
  if (m?.options?.length) return m.options.includes(value) ? value : `${prm?.label ?? name} must be one of ${m.options.join(', ')}`;
  if (opts.snap && m?.step && m.step > 0) value = +(Math.round(value / m.step) * m.step).toFixed(6); // dormant option: multiples of step
  // the declared range: out of range stores nothing and says the range
  const lo = prm?.min, hi = prm?.max, unit = !prm?.unit || prm.unit === 'mm' ? ' mm' : prm.unit === 'deg' ? '°' : '';
  if (!Number.isFinite(value)) return `${prm?.label ?? name} must be a number`;
  if ((lo !== undefined && value < lo - 1e-9) || (hi !== undefined && value > hi + 1e-9)) {
    const r = lo !== undefined && hi !== undefined ? `between ${lo} and ${hi}${unit} (range ${lo}–${hi})` : lo !== undefined ? `at least ${lo}${unit}` : `at most ${hi}${unit}`;
    return `${prm?.label ?? name} must be ${r}; nothing changed`;
  }
  return value;
}

/** What a map's `write` hook gets when a 1.x export carries the extension block back out. */
export interface ExtWriteContext {
  /** the 1.x base layer being written (final numbers) */
  file: ImportFile;
  /** the base layer differs from the one imported */
  edited: boolean;
  /** what differs: dotted paths (parameters.<name>.value, parts[<id>].dimensions.<k>, parts[<id>], accents[<id>].enabled) */
  changes: { path: string; from?: unknown; to?: unknown }[];
  /** accent id → enabled, as now */
  accents: Record<string, boolean>;
  /** part extents sorted largest first, as imported and as now (parts that exist in both) */
  dims: { before: Record<string, number[]>; after: Record<string, number[]> };
  /** feature id → its parts while it is off (1.0 form, no extras), and their extras */
  dormant: Record<string, PartDef[]>;
  dormantExt: Record<string, Record<string, PartExt>>;
  /** accent id → its other state (offState / onState) and dormant created-inlay pockets, as now */
  states: Record<string, { other?: AccentState; createdRecess?: Record<string, Recess[]> }>;
  /** host part id → its live recesses */
  recess: Record<string, Recess[]>;
  /** ISO 8601 timestamp in UTC with Z (e.g. 2026-10-19T07:46:42Z) */
  now: string;
}

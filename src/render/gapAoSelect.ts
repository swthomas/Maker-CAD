/**
 * Live gap-AO path used by extrudeView (Gauge r110/r111).
 * extrudeView calls applyExtrudeViewAo() only — selection, woodFaces, flat,
 * case/gap boxes, and the setAoBoxes/setGapBoxes wiring live here so tests
 * can run the real path headless with injected setters/hooks (no src rewrite).
 */
import type { PartDef } from '../importFormat/types';
import { isSupportedPullBar } from '../partLook';
import { partsBox } from '../parts3d';
import { aoBoxes, gapBoxes, type AoBox } from './liteAO';

/** Middle sorted dim (mm) must be ≥ this for a box to count as a wood face (case AO). I11. */
export const CASE_WOOD_MID_MIN_MM = 60;

export type GapAoItem = { box: AoBox; dims: number[]; role?: string; id: string };

export type ExtrudeViewAo = {
  /** boxes for setAoBoxes (case occlusion) */
  caseAoBoxes: AoBox[];
  /** boxes for setGapBoxes (near-gap AO) */
  gapAoBoxes: AoBox[];
  /** part ids that passed the live gap gate (same set tint uses via isSupportedPullBar) */
  gapAoIds: string[];
  /** ids of opaque box parts that fed case AO (pre-aoBoxes); for content asserts */
  caseAoIds: string[];
};

export type ExtrudeViewAoOpts = {
  inlays: { has(id: string): boolean };
  hostOpaque: (p: PartDef) => boolean;
  flat: boolean;
};

/** Optional hooks — tests inject faults here (no source-string mutants). */
export type BuildExtrudeViewAoHooks = {
  transformParts?: (parts: PartDef[]) => PartDef[];
  transformOpts?: (opts: ExtrudeViewAoOpts) => ExtrudeViewAoOpts;
  afterCollect?: (items: GapAoItem[], ctx: { parts: PartDef[]; opts: ExtrudeViewAoOpts; boxItems: { box: AoBox; dims: number[]; id: string; name: string }[] }) => GapAoItem[];
  transformWoodFaces?: (woodFaces: AoBox[], ctx: { boxItems: { box: AoBox; dims: number[]; id: string; name: string }[] }) => AoBox[];
  transformGapBoxes?: (boxes: AoBox[], ctx: { gapItems: GapAoItem[]; woodFaces: AoBox[]; boxItems: { box: AoBox; dims: number[]; id: string; name: string }[]; opts: ExtrudeViewAoOpts }) => AoBox[];
  transformCaseBoxes?: (boxes: AoBox[], ctx: { boxItems: { box: AoBox; dims: number[]; id: string; name: string }[]; opts: ExtrudeViewAoOpts }) => AoBox[];
};

/** True when a part may contribute near-gap AO (inlays / non-opaque already excluded by caller). */
export function isGapAoPart(p: PartDef, parts: PartDef[]): boolean {
  return isSupportedPullBar(p, parts);
}

/** Build gapBoxes inputs for the live extrudeView path. */
export function collectGapAoItems(
  parts: PartDef[],
  opts: { inlays: { has(id: string): boolean }; hostOpaque: (p: PartDef) => boolean },
): GapAoItem[] {
  return parts.flatMap((p) => {
    if (opts.inlays.has(p.id) || !opts.hostOpaque(p) || !isGapAoPart(p, parts)) return [];
    const b = partsBox([p]);
    const box = { min: b.min.toArray() as number[], max: b.max.toArray() as number[] };
    const dims = box.max.map((v, i) => v - box.min[i]);
    const role = (p as { ext?: { role?: string } }).ext?.role;
    return [{ box, dims, role, id: p.id }];
  });
}

/**
 * Exact AO setup extrudeView runs (Gauge r110/r111).
 * Owns: parts list, hostOpaque, woodFaces from opaque box parts, flat short-circuit,
 * collectGapAoItems → gapBoxes, and case aoBoxes.
 */
export function buildExtrudeViewAo(
  parts: PartDef[],
  opts: ExtrudeViewAoOpts,
  hooks?: BuildExtrudeViewAoHooks,
): ExtrudeViewAo {
  const p0 = hooks?.transformParts?.(parts) ?? parts;
  const o = hooks?.transformOpts?.(opts) ?? opts;
  const boxItems = p0.flatMap((p) => {
    if (p.kind !== 'box' || o.inlays.has(p.id) || !o.hostOpaque(p)) return [];
    const d = p.dimensions as { width: number; height: number; depth: number };
    const b = partsBox([p]);
    const box = { min: b.min.toArray() as number[], max: b.max.toArray() as number[] };
    return [{ box, dims: [d.width, d.height, d.depth] as number[], id: p.id, name: p.name ?? '' }];
  });
  let woodFaces = boxItems
    .filter((x) => [...x.dims].sort((a, b) => a - b)[1] >= CASE_WOOD_MID_MIN_MM)
    .map((x) => x.box);
  if (hooks?.transformWoodFaces) woodFaces = hooks.transformWoodFaces(woodFaces, { boxItems });
  let gapItems = collectGapAoItems(p0, { inlays: o.inlays, hostOpaque: o.hostOpaque });
  if (hooks?.afterCollect) gapItems = hooks.afterCollect(gapItems, { parts: p0, opts: o, boxItems });
  let caseAoBoxes = o.flat ? [] : aoBoxes(boxItems);
  let gapAoBoxes = o.flat ? [] : gapBoxes(gapItems, woodFaces);
  if (hooks?.transformCaseBoxes) caseAoBoxes = hooks.transformCaseBoxes(caseAoBoxes, { boxItems, opts: o });
  if (hooks?.transformGapBoxes) gapAoBoxes = hooks.transformGapBoxes(gapAoBoxes, { gapItems, woodFaces, boxItems, opts: o });
  return {
    caseAoBoxes,
    gapAoBoxes,
    gapAoIds: gapItems.map((g) => g.id).sort(),
    caseAoIds: boxItems.map((x) => x.id).sort(),
  };
}

export type ExtrudeViewAoSetters = {
  setAoBoxes: (boxes: AoBox[]) => void;
  setGapBoxes: (boxes: AoBox[]) => void;
};

/**
 * The exact 3-statement extrudeView AO block: build then setAoBoxes then setGapBoxes.
 * extrudeView must call ONLY this (Gauge r111). Tests pass spy setters / faulty wrappers.
 */
export function applyExtrudeViewAo(
  parts: PartDef[],
  opts: ExtrudeViewAoOpts,
  setters: ExtrudeViewAoSetters,
  hooks?: BuildExtrudeViewAoHooks,
): ExtrudeViewAo {
  const ao = buildExtrudeViewAo(parts, opts, hooks);
  setters.setAoBoxes(ao.caseAoBoxes);
  setters.setGapBoxes(ao.gapAoBoxes);
  return ao;
}

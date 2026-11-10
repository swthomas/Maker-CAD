/**
 * The look an imported part is drawn with, from its JSON material (no per-part Appearance… override): the one rule
 * the viewport (main.ts appearanceOf) and the node dump / audit share. The slot's own JSON colour tints the look;
 * honed stone gets the honed variant.
 */
import type { PartDef, PieceState } from './importFormat/types';
import { appearanceForImport } from './render/importLooks';
import { appearanceById, HONED, HINTED, isHonedFinish, TINT } from './render/materials';
import { exactPartBox } from './parts3d';

export const PULL_ROLES = new Set(['look-only-pull-bar', 'look-only-pull-post']);

export function partDims(p: PartDef): number[] | null {
  if (p.kind === 'box') {
    const d = p.dimensions;
    return [d.width, d.height, d.depth];
  }
  if (p.kind === 'extrusion') {
    const outer = p.profile.outer;
    if (!outer || outer.length < 2) return null;
    const xs = outer.map((q) => q[0]), ys = outer.map((q) => q[1]);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), p.dimensions.depth];
  }
  return null;
}

/** world AABB from exact geometry + JSON transform (rotation included) */
export function partWorldBox(p: PartDef): { min: number[]; max: number[] } {
  const b = exactPartBox(p);
  return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
}

export function partAoBox(p: PartDef): { min: number[]; max: number[] } | null {
  return partWorldBox(p);
}

const CONTACT_MM = 1.0;

export function postContactsBar(
  bar: { min: number[]; max: number[] },
  post: { min: number[]; max: number[] },
  tol = CONTACT_MM,
): boolean {
  let gapMax = 0;
  const overlap: number[] = [];
  for (let i = 0; i < 3; i++) {
    const g = Math.max(0, Math.max(bar.min[i] - post.max[i], post.min[i] - bar.max[i]));
    gapMax = Math.max(gapMax, g);
    overlap.push(Math.min(bar.max[i], post.max[i]) - Math.max(bar.min[i], post.min[i]));
  }
  if (gapMax > tol) return false;
  const barLen = bar.max.map((v, i) => v - bar.min[i]);
  const longAx = barLen[0] >= barLen[1] && barLen[0] >= barLen[2] ? 0 : barLen[1] >= barLen[2] ? 1 : 2;
  const pc = (post.min[longAx] + post.max[longAx]) / 2;
  const mid = (bar.min[longAx] + bar.max[longAx]) / 2;
  if (Math.abs(pc - mid) <= Math.min(Math.abs(pc - bar.min[longAx]), Math.abs(pc - bar.max[longAx]))) return false;
  for (let i = 0; i < 3; i++) {
    if (i === longAx) continue;
    if (overlap[i] < -tol) return false;
  }
  return true;
}

export function postBarEnd(
  bar: { min: number[]; max: number[] },
  post: { min: number[]; max: number[] },
): -1 | 0 | 1 {
  const barLen = bar.max.map((v, i) => v - bar.min[i]);
  const longAx = barLen[0] >= barLen[1] && barLen[0] >= barLen[2] ? 0 : barLen[1] >= barLen[2] ? 1 : 2;
  const pc = (post.min[longAx] + post.max[longAx]) / 2;
  const mid = (bar.min[longAx] + bar.max[longAx]) / 2;
  if (Math.abs(pc - mid) <= Math.min(Math.abs(pc - bar.min[longAx]), Math.abs(pc - bar.max[longAx]))) return 0;
  return pc < mid ? -1 : 1;
}

export function isBarSizedDims(b: number[]): boolean {
  const s = [...b].sort((a, c) => a - c);
  return s[1] <= 16 && s[2] >= 80 && s[2] <= 220;
}

export function isPostSizedDims(b: number[]): boolean {
  const s = [...b].sort((a, c) => a - c);
  return s[2] <= 12;
}

function canActAsPost(q: PartDef): boolean {
  const roleQ = q.ext?.role;
  if (roleQ === 'look-only-pull-post') return true;
  const d = partDims(q);
  return !!d && isPostSizedDims(d) && (!roleQ || roleQ === 'top');
}

/** role-"top" bar with a contacting post at each end (world boxes) */
export function topBarHasBothEndPosts(bar: PartDef, siblings: PartDef[]): boolean {
  const bb = partWorldBox(bar);
  let lo = false, hi = false;
  for (const q of siblings) {
    if (q.id === bar.id || !canActAsPost(q)) continue;
    const pb = partWorldBox(q);
    if (!postContactsBar(bb, pb)) continue;
    const e = postBarEnd(bb, pb);
    if (e === -1) lo = true;
    if (e === 1) hi = true;
  }
  return lo && hi;
}

/**
 * Single shared pull gate for tint AND gap AO (Gauge r104).
 * Pull roles always; role "top" needs contacting posts at BOTH bar ends;
 * roleless and other roles never qualify (no separate AO geometry path).
 */
export function isSupportedPullBar(p: PartDef, siblings?: PartDef[] | null): boolean {
  const role = p.ext?.role;
  if (role && PULL_ROLES.has(role)) return true;
  if (role !== 'top') return false;
  if (!siblings || siblings.length < 2) return false;
  const d = partDims(p);
  if (!d) return false;
  if (isBarSizedDims(d)) return topBarHasBothEndPosts(p, siblings);
  if (isPostSizedDims(d)) {
    return siblings.some((bar) => {
      if (bar.id === p.id || bar.ext?.role !== 'top') return false;
      const bd = partDims(bar);
      if (!bd || !isBarSizedDims(bd)) return false;
      if (!postContactsBar(partWorldBox(bar), partWorldBox(p))) return false;
      return topBarHasBothEndPosts(bar, siblings);
    });
  }
  return false;
}

/** tint alias — same function as AO */
export function isPullHardware(p: PartDef, _piece?: PieceState | null, siblings?: PartDef[] | null): boolean {
  return isSupportedPullBar(p, siblings);
}

export function importPartLook(p: PartDef, piece: PieceState | null | undefined, siblings?: PartDef[] | null): string {
  const mat = piece?.materials.find((x) => x.id === p.materialId);
  const ext = p.materialId ? piece?.ext?.materials?.[p.materialId] : undefined;
  const look = appearanceForImport(mat, ext);
  const hon = mat?.kind === 'stone' && isHonedFinish(mat.finish) && look !== 'clay' ? HONED : '';
  const hint = ext?.appearance && look === ext.appearance && isSupportedPullBar(p, siblings) ? HINTED : '';
  return mat?.color && /^#[0-9a-f]{6}$/i.test(mat.color) && look !== 'clay' ? look + TINT(mat.color) + hint + hon : look + hint + hon;
}

export const lookKind = (look: string): string => appearanceById(look.split('~')[0]).kind;

export function lookFitsMaterial(jsonKind: string | undefined, drawn: string): boolean {
  if (!jsonKind || jsonKind === 'other') return true;
  if (jsonKind === 'upholstery') return drawn === 'leather' || drawn === 'fabric';
  return drawn === jsonKind;
}

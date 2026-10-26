/**
 * Inner box parts (Gauge r18b / r18c: dots down the rb1 copper sleeve corners in beauty renders, edge lines off).
 *
 * The cause: the rb1 leg's wood end block (122.8 mm square, sharp corners) fills the sleeve's 122.8 mm hole, whose
 * corners are rounded (0.6 mm), so the block's corner runs inside the 0.6 mm copper wall, 0.35 mm under the sleeve's
 * rounded outer corner. At the customer view a pixel is ~3 mm and the faces' depth changes 3–4 mm across it; the
 * block's corner and the sleeve's round-over are not parallel there, so a rasteriser that resolves depth any coarser
 * than per sample (SwiftShader's 4× MSAA did) lets the block win 1–2 samples of some corner pixels: a dark broken line.
 * Geometry, the 0.35 mm gap, and 24-bit precision (near 3055, far 6366: ~0.0002 mm steps) are all fine. Evidence
 * (Gauge's customer camera, SwiftShader as Gauge renders): the corner column turns green with the end blocks painted
 * green, and is clean with only the sleeves drawn; smoothing the round-over's facet normals changed nothing there.
 * Edge lines were the r18b half (buriedEdges.ts).
 *
 * The fix: a box part with an edge strictly inside another part's solid (buriedEdges' test on its 12 edges) is an
 * inner part — end blocks, leg cores, foot / top caps, stone backers — and is drawn with a slope-scaled polygon
 * offset (INNER_OFFSET: about one pixel of its own depth slope deeper), so it can only show where nothing is over it.
 * Opaque parts' visible faces are unchanged; an inner part's own visible faces only lose ties with coplanar faces of
 * other parts.
 */
import * as THREE from 'three';
import type { PartDef } from './importFormat/types';
import { BURIED_EPS_MM, dropBuried, solidOf, type Solid } from './buriedEdges';
import { partMatrix } from './parts3d';

/** both terms are needed: units alone (factor 0, Gauge r18e M23) is a constant step that a steep face's interpolated
 * depth outruns, and the sleeve-corner dots came back (94–96 px on SwiftShader); scripts/test-gl-view.mts checks the
 * offset on every inner part and renders it against near-coplanar faces out to 89° */
export const INNER_OFFSET = { factor: 1, units: 1 };
/** a biased (flush, unpocketed) inlay is drawn this much towards the camera so it wins its host's coplanar face; both
 * terms negative (Gauge r18f M43: factor 0 lost 617 k inlay px over 161 of 235 rb1 poses on SwiftShader, where the
 * constant term alone does not hold a slanted face); scripts/test-gl-view.mts checks the material and renders it */
export const INLAY_OFFSET = { factor: -2, units: -4 };

/** the 12 edges of a box part, world space (flat xyz pairs) */
function boxEdges(p: PartDef): number[] {
  const { width: w, height: h, depth: d } = (p as Extract<PartDef, { kind: 'box' }>).dimensions, m = partMatrix(p), v = new THREE.Vector3(), out: number[] = [];
  const c = (i: number) => v.set(i & 1 ? w / 2 : -w / 2, i & 2 ? h / 2 : -h / 2, i & 4 ? d / 2 : -d / 2).applyMatrix4(m).toArray();
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) out.push(...c(i), ...c(i | bit));
  return out;
}
/** ids of box parts with at least one edge buried in another (non-inlay) part's solid */
export function innerBoxParts(parts: PartDef[], inlays: { has(id: string): boolean } = new Set<string>()): Set<string> {
  const solids = parts.filter((p) => !inlays.has(p.id)).map((p) => solidOf(p)).filter((x): x is Solid => !!x), out = new Set<string>();
  for (const p of parts) if (p.kind === 'box' && !inlays.has(p.id) && dropBuried(boxEdges(p), p.id, solids).dropped > 0) out.add(p.id);
  return out;
}

/**
 * The faces of an inner box part that lie wholly inside another opaque part's solid (Gauge r18f: on SwiftShader the
 * rb1 end blocks and foot caps still won 1 of 4 MSAA samples along the sleeve corners, 199 px over Gauge's 33 views,
 * at INNER_OFFSET; a bigger offset only thinned them, 2 px left at factor 16). A face is buried when the face, pushed
 * `off` mm outward and inset `off` mm from its edges, is strictly inside one other solid (Solid.containsQuad: exact for
 * the drawn box, cylinder or extrusion profile). Such a face can only be seen from inside that solid, so not drawing it
 * changes nothing outside it, on any rasteriser. Flags in BoxGeometry's group order: +x −x +y −y +z −z; `covers`, the
 * solids that bury them (the view draws the whole box while the eye is in one's oriented box). The photoreal export
 * keeps the whole box.
 */
/**
 * The pushed-out face (as buriedBoxFaces) covered by several solids together (the end block's top under the leg's
 * core and face shells): the face is cut into cells at every candidate solid's extent; each cell wider than 4·eps must
 * lie (shrunk by 2·eps from the cuts) strictly inside one solid, and each thinner cell (a seam, or a gap between two
 * solids) must have its centre line inside or on one of them at ≤ 0.5 mm steps. A gap between two covers shows up as
 * such a thin cell and keeps the face. Returns the covering solids, or null.
 */
function unionCovers(m: THREE.Matrix4, a: number, sg: number, half: number[], off: number, near: Solid[]): Solid[] | null {
  if (!near.length) return null;
  const b1 = (a + 1) % 3, b2 = (a + 2) % 3, A = half[b1] - off, B = half[b2] - off, inv = m.clone().invert(), t = new THREE.Vector3();
  const at = (u: number, v: number) => { const c = [0, 0, 0]; c[a] = sg * (half[a] + off); c[b1] = u; c[b2] = v; return new THREE.Vector3(c[0], c[1], c[2]).applyMatrix4(m); };
  const us = new Set([-A, A]), vs = new Set([-B, B]);
  for (const s of near) for (let i = 0; i < 8; i++) {
    t.set(i & 1 ? s.box.max.x : s.box.min.x, i & 2 ? s.box.max.y : s.box.min.y, i & 4 ? s.box.max.z : s.box.min.z).applyMatrix4(inv);
    const u = t.getComponent(b1), v = t.getComponent(b2);
    if (u > -A && u < A) us.add(u); if (v > -B && v < B) vs.add(v);
  }
  const U = [...us].sort((x, y) => x - y), Vv = [...vs].sort((x, y) => x - y), e = 2 * BURIED_EPS_MM, used = new Set<Solid>();
  if (U.length * Vv.length > 4096) return null;
  for (let i = 0; i + 1 < U.length; i++) for (let j = 0; j + 1 < Vv.length; j++) {
    const u0 = U[i] + (i ? e : 0), u1 = U[i + 1] - (i + 2 < U.length ? e : 0), v0 = Vv[j] + (j ? e : 0), v1 = Vv[j + 1] - (j + 2 < Vv.length ? e : 0);
    if (u1 - u0 > e && v1 - v0 > e) {
      const q = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], by = near.find((s) => s.containsQuad(q));
      if (!by) return null; used.add(by); continue;
    }
    // a thin cell (or the seam band beside a cut): its centre line, inside or on some solid
    const uc = (U[i] + U[i + 1]) / 2, vc = (Vv[j] + Vv[j + 1]) / 2, alongU = U[i + 1] - U[i] >= Vv[j + 1] - Vv[j];
    const L = alongU ? U[i + 1] - U[i] : Vv[j + 1] - Vv[j], n = Math.max(2, Math.ceil(L / 0.5));
    for (let k = 0; k <= n; k++) { const w = alongU ? at(U[i] + (L * k) / n, vc) : at(uc, Vv[j] + (L * k) / n); if (!near.some((s) => s.closed(w))) return null; }
  }
  // the seam bands left between shrunk cells: their centre lines (the cuts), inside or on some solid
  for (let i = 1; i + 1 < U.length; i++) for (let k = 0, n = Math.max(2, Math.ceil((2 * B) / 0.5)); k <= n; k++) if (!near.some((s) => s.closed(at(U[i], -B + (2 * B * k) / n)))) return null;
  for (let j = 1; j + 1 < Vv.length; j++) for (let k = 0, n = Math.max(2, Math.ceil((2 * A) / 0.5)); k <= n; k++) if (!near.some((s) => s.closed(at(-A + (2 * A * k) / n, Vv[j])))) return null;
  return [...used];
}
export function buriedBoxFaces(p: PartDef, solids: Solid[], off = 2 * BURIED_EPS_MM): { faces: boolean[]; covers: Solid[] } {
  const covers = new Set<Solid>();
  if (p.kind !== 'box') return { faces: [false, false, false, false, false, false], covers: [] };
  const { width: w, height: h, depth: d } = p.dimensions, half = [w / 2, h / 2, d / 2], m = partMatrix(p);
  const wb = new THREE.Box3(new THREE.Vector3(-w / 2, -h / 2, -d / 2), new THREE.Vector3(w / 2, h / 2, d / 2)).applyMatrix4(m).expandByScalar(off);
  const near = solids.filter((s) => s.id !== p.id && s.box.intersectsBox(wb));
  const out: boolean[] = [];
  for (let f = 0; f < 6; f++) {
    const a = f >> 1, sg = f & 1 ? -1 : 1, b1 = (a + 1) % 3, b2 = (a + 2) % 3;
    if (half[b1] <= off || half[b2] <= off) { out.push(false); continue; }
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const c = [0, 0, 0]; c[a] = sg * (half[a] + off); c[b1] = u * (half[b1] - off); c[b2] = v * (half[b2] - off);
      return new THREE.Vector3(c[0], c[1], c[2]).applyMatrix4(m);
    });
    const by = near.find((s) => s.containsQuad(q));
    if (by) { out.push(true); covers.add(by); continue; }
    const cov = unionCovers(m, a, sg, half, off, near);
    out.push(!!cov); if (cov) for (const c of cov) covers.add(c);
  }
  return { faces: out, covers: [...covers] };
}

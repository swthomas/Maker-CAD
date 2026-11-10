/**
 * Geometry for free-standing 3D parts (maker-cad.import model): transforms, three.js geometry for the view,
 * watertight manifold meshes for STL / STEP / fabrication, bounding boxes and display colours.
 * Frame: mm, +X right, +Y up, +Z front — the same as the three.js world and the recliner.
 */
import * as THREE from 'three';
import { ccw, circlePts, csg, meshOf, scoped, soup, type IndexedMesh, type Pt } from './csg';
import type { ExportItem } from './exportMesh';
import type { MaterialDef, PartDef, PieceState } from './importFormat/types';
import type { PosedPart } from './recliner';

const DEG = Math.PI / 180;
export const PART_SEGMENTS = 48;
import { arcSegments, CHORD_TOL_MM, displayArcSegments } from './tess';
import { exactLoopArcs, tessellateExact } from './importFormat/model';
import { knownShape, shapeExact } from './importFormat/shape';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export { arcSegments, CHORD_TOL_MM };
/** cylinder segment count: `segments` or more, enough for the chord tolerance */
export const cylSegments = (diameter: number, segments = PART_SEGMENTS) => arcSegments(diameter / 2, Math.PI * 2, segments);

/** Quaternion wins; otherwise Euler XYZ degrees (three.js order 'XYZ': R = Rx·Ry·Rz). */
export function partQuaternion(p: PartDef): THREE.Quaternion {
  const q = p.transform.quaternion;
  if (q) return new THREE.Quaternion(q.x, q.y, q.z, q.w).normalize();
  const r = p.transform.rotation ?? { x: 0, y: 0, z: 0 };
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(r.x * DEG, r.y * DEG, r.z * DEG, 'XYZ'));
}
export function partMatrix(p: PartDef): THREE.Matrix4 {
  const t = p.transform.position;
  return new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), partQuaternion(p), new THREE.Vector3(1, 1, 1));
}

/**
 * The part as the viewport draws it: an extrusion whose profile.shape has an exact form (rounded-rect corners, rings,
 * arcs) gets its outline and holes re-tessellated finer (tess.displayArcSegments: 0.02 mm chord or ≤ 4° a segment).
 * Display only: exports and the import-format outlines use the part as read. The tessellation always places vertices
 * at each arc's endpoints and axis-aligned extremes, so a display mesh's bbox is the exact one.
 */
export function displayPart<T extends PartDef>(p: T): T {
  if (p.kind !== 'extrusion' || !p.profile.shape || !knownShape(p.profile.shape)) return p;
  let ex; try { ex = shapeExact(p.profile); } catch { return p; }
  if (!ex) return p;
  const seg = (r: number, sweep: number) => displayArcSegments(r, sweep);
  const outer = tessellateExact(ex.outer, seg);
  const holes = (ex.holes ?? []).map((h) => {
    if ('circle' in h) { const { cx, cy, diameter } = h.circle, n = 4 * Math.ceil(displayArcSegments(diameter / 2) / 4); /* vertices at 0/90/180/270° */ return Array.from({ length: n }, (_, k) => [cx + (diameter / 2) * Math.cos((2 * Math.PI * k) / n), cy + (diameter / 2) * Math.sin((2 * Math.PI * k) / n)] as [number, number]); }
    return tessellateExact(h, seg);
  });
  if (outer.length < 3 || holes.some((h) => h.length < 3)) return p;
  return { ...p, profile: { ...p.profile, outer, holes: holes.length ? holes : p.profile.holes } } as T;
}
/** 1.3 lofted extrusion: `profile.loft.outer` is the section at +depth/2 (profile.outer sits at −depth/2), vertex i
 * joined to vertex i by straight (ruled) side faces — a tapered leg in one solid, no face seam and no foot-cap ledge. */
export function loftOf(p: PartDef): [number, number][] | null {
  if (p.kind !== 'extrusion') return null;
  const l = (p.profile as { loft?: { outer?: [number, number][] } }).loft?.outer;
  return Array.isArray(l) && l.length === p.profile.outer.length && l.length >= 3 && !(p.profile.holes ?? []).length ? l : null;
}
const area2 = (pts: [number, number][]) => pts.reduce((a, [x0, y0], i) => { const [x1, y1] = pts[(i + 1) % pts.length]; return a + x0 * y1 - x1 * y0; }, 0);
/** watertight indexed loft mesh (local frame): bottom section at −d/2, top at +d/2, ruled sides, earcut caps */
export function loftMesh(p: Extract<PartDef, { kind: 'extrusion' }>): { positions: Float32Array; indices: Uint32Array } | null {
  const top0 = loftOf(p); if (!top0) return null;
  const flip = area2(p.profile.outer) < 0, bot = flip ? [...p.profile.outer].reverse() : p.profile.outer, top = flip ? [...top0].reverse() : top0;
  const n = bot.length, d = p.dimensions.depth, positions = new Float32Array(n * 6), idx: number[] = [];
  bot.forEach(([x, y], i) => positions.set([x, y, -d / 2], i * 3));
  top.forEach(([x, y], i) => positions.set([x, y, d / 2], (n + i) * 3));
  const tri = (pts: [number, number][]) => THREE.ShapeUtils.triangulateShape(pts.map(([x, y]) => new THREE.Vector2(x, y)), []);
  for (const [a, b, c] of tri(bot)) idx.push(a, c, b); // faces −z
  for (const [a, b, c] of tri(top)) idx.push(n + a, n + b, n + c); // faces +z
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, n + j, i, n + j, n + i); }
  return { positions, indices: new Uint32Array(idx) };
}
/** Extrusion profile loops (local XY), holes as polygons (circles → `segments`-gons). */
export function profileLoops(p: Extract<PartDef, { kind: 'extrusion' }>, segments = PART_SEGMENTS): { outer: Pt[]; holes: Pt[][] } {
  const outer = ccw(p.profile.outer.map(([x, y]) => ({ x, y })));
  const holes = (p.profile.holes ?? []).map((h) => (Array.isArray(h) ? h.map(([x, y]) => ({ x, y })) : circlePts(h.cx, h.cy, h.diameter / 2, segments)));
  return { outer, holes };
}

/** three.js geometry in the part's local frame (centred on its origin). */
export function localGeometry(p: PartDef, segments = PART_SEGMENTS): THREE.BufferGeometry {
  if (p.kind === 'box') return new THREE.BoxGeometry(p.dimensions.width, p.dimensions.height, p.dimensions.depth);
  if (p.kind === 'cylinder') {
    const r = p.dimensions.diameter / 2;
    const g = new THREE.CylinderGeometry(r, r, p.dimensions.length, cylSegments(p.dimensions.diameter, segments));
    if (p.dimensions.axis === 'x') g.rotateZ(-Math.PI / 2);
    if (p.dimensions.axis === 'z') g.rotateX(Math.PI / 2);
    return g;
  }
  const lm = loftMesh(p);
  if (lm) {
    // flat side faces and caps, smooth across facets under 30° (a 64-gon round taper reads round, a square one crisp)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(lm.positions, 3));
    g.setIndex(new THREE.BufferAttribute(lm.indices, 1));
    const c = toCreasedNormals(g, Math.PI / 6); g.dispose();
    return c;
  }
  const shape = new THREE.Shape(p.profile.outer.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of p.profile.holes ?? []) {
    if (Array.isArray(h)) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    else { const path = new THREE.Path(); path.absarc(h.cx, h.cy, h.diameter / 2, 0, Math.PI * 2, true); shape.holes.push(path); }
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: p.dimensions.depth, bevelEnabled: false, curveSegments: segments / 4 });
  g.translate(0, 0, -p.dimensions.depth / 2);
  return g;
}

/** the part's local bounding box (before rotation / position) */
export function localBox(p: PartDef): { min: [number, number, number]; max: [number, number, number] } {
  if (p.kind === 'box') { const { width: w, height: h, depth: d } = p.dimensions; return { min: [-w / 2, -h / 2, -d / 2], max: [w / 2, h / 2, d / 2] }; }
  if (p.kind === 'cylinder') { const r = p.dimensions.diameter / 2, L = p.dimensions.length / 2, ax = p.dimensions.axis ?? 'y'; const e = [ax === 'x' ? L : r, ax === 'y' ? L : r, ax === 'z' ? L : r]; return { min: [-e[0], -e[1], -e[2]], max: [e[0], e[1], e[2]] }; }
  const all = [...p.profile.outer, ...(loftOf(p) ?? [])], xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
  return { min: [Math.min(...xs), Math.min(...ys), -p.dimensions.depth / 2], max: [Math.max(...xs), Math.max(...ys), p.dimensions.depth / 2] };
}
/** cutters for a host's inlay pockets (tcf recess[]), local frame: a box, or a cylinder along `axis` for a ring */
export interface PocketCutter { inlay: string; center: [number, number, number]; size: [number, number, number]; ring?: { axis: 0 | 1 | 2; diameter: number } }
const OVERCUT = 0.5; // the cutter pokes this far out of the face (no coplanar faces for the boolean)
export function recessCutters(p: PartDef): PocketCutter[] {
  const rs = p.ext?.recess ?? [];
  if (!rs.length) return [];
  const b = localBox(p);
  return rs.map((r) => {
    const k = ({ x: 0, y: 1, z: 2 } as const)[r.face[1] as 'x' | 'y' | 'z'], plus = r.face[0] === '+';
    const [ua, va] = k === 2 ? [0, 1] : k === 0 ? [2, 1] : [0, 2]; // ±z → (x, y), ±x → (z, y), ±y → (x, z)
    const c: [number, number, number] = [0, 0, 0], sz: [number, number, number] = [0, 0, 0];
    c[ua] = r.outline.cx; c[va] = r.outline.cy; sz[ua] = r.outline.width; sz[va] = r.outline.height;
    const faceAt = plus ? b.max[k] : b.min[k];
    sz[k] = r.depth + OVERCUT; c[k] = faceAt + (plus ? -r.depth / 2 + OVERCUT / 2 : r.depth / 2 - OVERCUT / 2);
    return { inlay: r.inlay, center: c, size: sz, ...(r.outline.kind === 'ring' ? { ring: { axis: k as 0 | 1 | 2, diameter: r.outline.width } } : {}) };
  });
}
/**
 * Does the host's pocket for this recess hold the inlay? True when the inlay's footprint on the pocket's face (its extent
 * in the host's frame along the face's two axes) lies inside the pocket outline, and its depth range inside the
 * pocket's depth, both within `tol` mm. A pocket that misses its inlay (Gauge r18d: Bench's rb1 pinstripe pockets are
 * centred on the rail, cx = cy = 0, while the stripes sit 6.5 mm higher, and the end rails' 3 × 920 outline runs
 * across the rail) leaves the inlay's face coplanar with the host's: it keeps its depth bias (ExtrudeView.buildParts).
 */
export function pocketHoldsInlay(host: PartDef, inlay: PartDef, r: { face: string; depth: number; outline: { width: number; height: number; cx: number; cy: number } }, tol = 0.05): boolean {
  const k = ({ x: 0, y: 1, z: 2 } as const)[r.face[1] as 'x' | 'y' | 'z'], plus = r.face[0] === '+';
  if (k === undefined) return false;
  const [ua, va] = k === 2 ? [0, 1] : k === 0 ? [2, 1] : [0, 2];
  const b = localBox(host), faceAt = plus ? b.max[k] : b.min[k];
  const lo = [0, 0, 0], hi = [0, 0, 0];
  lo[ua] = r.outline.cx - r.outline.width / 2; hi[ua] = r.outline.cx + r.outline.width / 2;
  lo[va] = r.outline.cy - r.outline.height / 2; hi[va] = r.outline.cy + r.outline.height / 2;
  lo[k] = plus ? faceAt - r.depth : faceAt; hi[k] = plus ? faceAt : faceAt + r.depth;
  // the inlay's box in the host's frame
  const toHost = partMatrix(host).invert().multiply(partMatrix(inlay)), ib = localBox(inlay), v = new THREE.Vector3();
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? ib.max[0] : ib.min[0], i & 2 ? ib.max[1] : ib.min[1], i & 4 ? ib.max[2] : ib.min[2]).applyMatrix4(toHost);
    for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], v.getComponent(a)); mx[a] = Math.max(mx[a], v.getComponent(a)); }
  }
  for (let a = 0; a < 3; a++) if (mn[a] < lo[a] - tol || mx[a] > hi[a] + tol) return false;
  return true;
}
/**
 * Which faces of a flush inlay drawn with the depth bias are buried in its host (Gauge r18e: a biased stripe with no
 * real pocket showed a ~2 px bright rim above it in close views: its top face, inside the rail and seen almost edge-on,
 * is pulled forward by the slope-scaled bias past the rail's front face). Only a solid box host buries anything: a face
 * of a box inlay is buried when it lies inside the host's box (within `tol`), not in the plane of one of the host's
 * faces (the flush face, or an end flush with the host's end, stays), and clear of every pocket the host has cut (an
 * empty misplaced pocket shows what is in it). Returns one flag per face in BoxGeometry's group order (+x, −x, +y, −y,
 * +z, −z), or null when the inlay or host is not a box.
 */
export function buriedInlayFaces(host: PartDef, inlay: PartDef, tol = 0.05): boolean[] | null {
  if (host.kind !== 'box' || inlay.kind !== 'box') return null;
  const hb = localBox(host), ib = localBox(inlay), toHost = partMatrix(host).invert().multiply(partMatrix(inlay)), v = new THREE.Vector3(), n = new THREE.Vector3();
  const pockets = (host.ext?.recess ?? []).map((r) => {
    const k = ({ x: 0, y: 1, z: 2 } as const)[r.face[1] as 'x' | 'y' | 'z'], plus = r.face[0] === '+', [ua, va] = k === 2 ? [0, 1] : k === 0 ? [2, 1] : [0, 2];
    const faceAt = plus ? hb.max[k] : hb.min[k], lo = [0, 0, 0], hi = [0, 0, 0];
    lo[ua] = r.outline.cx - r.outline.width / 2; hi[ua] = r.outline.cx + r.outline.width / 2;
    lo[va] = r.outline.cy - r.outline.height / 2; hi[va] = r.outline.cy + r.outline.height / 2;
    lo[k] = plus ? faceAt - r.depth : faceAt; hi[k] = plus ? faceAt : faceAt + r.depth;
    return { lo, hi };
  });
  const out: boolean[] = [];
  for (let f = 0; f < 6; f++) {
    const a = f >> 1, plus = (f & 1) === 0, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 4; i++) {
      const c = [0, 0, 0]; c[a] = plus ? ib.max[a] : ib.min[a];
      const b1 = (a + 1) % 3, b2 = (a + 2) % 3; c[b1] = i & 1 ? ib.max[b1] : ib.min[b1]; c[b2] = i & 2 ? ib.max[b2] : ib.min[b2];
      v.set(c[0], c[1], c[2]).applyMatrix4(toHost);
      for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], v.getComponent(j)); mx[j] = Math.max(mx[j], v.getComponent(j)); }
    }
    n.set(0, 0, 0).setComponent(a, plus ? 1 : -1).transformDirection(toHost);
    const k = [0, 1, 2].find((j) => Math.abs(n.getComponent(j)) > 1 - 1e-9);
    let buried = k !== undefined;
    for (let j = 0; buried && j < 3; j++) if (mn[j] < hb.min[j] - tol || mx[j] > hb.max[j] + tol) buried = false;
    if (buried && (Math.abs(mn[k!] - hb.min[k!]) <= tol || Math.abs(mx[k!] - hb.max[k!]) <= tol)) buried = false; // in a host face's plane
    if (buried && pockets.some((q) => [0, 1, 2].every((j) => mn[j] < q.hi[j] + tol && mx[j] > q.lo[j] - tol))) buried = false; // in or on a pocket
    out.push(buried);
  }
  return out;
}
/** Local watertight mesh with its inlay pockets cut (needs the CSG engine). */
export function localMesh(p: PartDef, segments = PART_SEGMENTS, opts: { edges?: boolean } = {}): IndexedMesh {
  return partMeshIn(p, new THREE.Matrix4(), segments, opts);
}
/** the part declares edge profiles the CSG mesh can cut (box: any named edges; cylinder along y: top / bottom) */
export function hasDrawnEdges(p: PartDef): boolean {
  return !!p.edges?.some((e) => edgeCuts(p, e).length > 0 || cylEdgeCut(p, e) !== null || extrusionEdgeCaps(p, e).length > 0);
}
type Edge = NonNullable<PartDef['edges']>[number];
const SIDES = ['left', 'right', 'bottom', 'top', 'back', 'front'] as const;
type SideName = (typeof SIDES)[number];
/** world face a local direction faces (largest component of the rotated vector) */
function worldFace(p: PartDef, v: THREE.Vector3): SideName {
  const w = v.clone().applyQuaternion(partQuaternion(p));
  const k = [Math.abs(w.x), Math.abs(w.y), Math.abs(w.z)], a = k.indexOf(Math.max(...k)), c = [w.x, w.y, w.z][a];
  return (a === 0 ? (c > 0 ? 'right' : 'left') : a === 1 ? (c > 0 ? 'top' : 'bottom') : c > 0 ? 'front' : 'back');
}
/** an extrusion's edge spec on its caps (local ±z): which cap(s), and which world sides of that cap's perimeter
 * (null = all of it). Edge names are world faces: “top-front” = the front edge of the face that looks up. */
export function extrusionEdgeCaps(p: PartDef, e: Edge): { cap: 1 | -1; sides: Set<SideName> | null }[] {
  if (p.kind !== 'extrusion' || loftOf(p) || !(edgeSize(e) > 0) || !['roundover', 'fillet', 'chamfer', 'break'].includes(e.type)) return [];
  const capFace = { 1: worldFace(p, new THREE.Vector3(0, 0, 1)), [-1]: worldFace(p, new THREE.Vector3(0, 0, -1)) } as Record<1 | -1, SideName>;
  const names = e.edges === undefined || e.edges === 'all' ? null : Array.isArray(e.edges) ? e.edges : [e.edges];
  const out = new Map<1 | -1, Set<SideName> | null>();
  if (!names) return [{ cap: 1, sides: null }, { cap: -1, sides: null }];
  for (const n of names) {
    const toks = String(n).toLowerCase().split(/[-_\s]+/).filter((t): t is SideName => (SIDES as readonly string[]).includes(t));
    for (const cap of [1, -1] as const) {
      const i = toks.indexOf(capFace[cap]); if (i < 0) continue;
      if (toks.length === 1) { out.set(cap, null); continue; }
      const side = toks[1 - i]; if (!side) continue;
      const cur = out.get(cap); if (cur === null) continue;
      out.set(cap, new Set([...(cur ?? []), side]));
    }
  }
  return [...out].map(([cap, sides]) => ({ cap, sides }));
}
/** An extrusion with its declared cap-edge profiles (roundover / fillet: a quarter circle; chamfer / break: 45°) as a
 * watertight solid: rings of the outline, each vertex moved in along its mitred normal by the profile inset at that
 * height, on the vertices whose outward side is a named one. Holes keep straight walls. null: no drawable edges. */
/**
 * A thin curved band outline (a rolled bar: two concentric arcs joined by short radial ends, e.g. Bench's quarter-ring
 * edge-band corners, outer R + band / inner R): the indices of the outer-arc vertices, else null. Only the outer arc
 * is a visible edge — the inner arc meets the core flush and the ends butt the straight strips — so a declared cap edge
 * profile goes on the outer arc alone (a ring band is a profile with a hole, whose wall stays straight anyway).
 */
export function bandOuterArc(O: [number, number][]): Set<number> | null {
  const n = O.length; if (n < 8) return null;
  const cc = (a: [number, number], b: [number, number], c: [number, number]): [number, number] | null => {
    const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-9) return null;
    const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, C = c[0] ** 2 + c[1] ** 2;
    return [(A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d, (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d];
  };
  const cs = O.map((_, i) => cc(O[(i + n - 1) % n], O[i], O[(i + 1) % n])).filter((c): c is [number, number] => !!c);
  if (cs.length < 4) return null;
  // the most common circumcentre (both arcs share it)
  let best: [number, number] | null = null, votes = 0;
  for (const c of cs) { const v = cs.filter((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < 0.5).length; if (v > votes) { votes = v; best = c; } }
  if (!best || votes < 4) return null;
  const r = O.map((q) => Math.hypot(q[0] - best![0], q[1] - best![1])), R1 = Math.max(...r), R0 = Math.min(...r);
  if (!(R1 - R0 > 0.1) || R1 - R0 > 0.25 * R1 || !r.every((v) => Math.abs(v - R1) < 0.05 || Math.abs(v - R0) < 0.05)) return null;
  const out = new Set<number>(); r.forEach((v, i) => { if (Math.abs(v - R1) < 0.05) out.add(i); });
  return out.size >= 3 && out.size < n ? out : null;
}
/**
 * Where a cap's edge profile goes on an extrusion's outline: per vertex, whether it is profiled, and the direction it
 * moves in (the mitre of its profiled neighbouring segments; a vertex between a profiled and a plain segment moves along
 * the profiled one's normal only, so the plain face — a butt joint, a flush seam — keeps its full size).
 */
export function extrusionCapEdges(p: Extract<PartDef, { kind: 'extrusion' }>, cap: 1 | -1, segments = PART_SEGMENTS): { O: [number, number][]; picked: boolean[]; dir: [number, number][]; size: number; round: boolean } | null {
  const sp = (p.edges ?? []).flatMap((e) => extrusionEdgeCaps(p, e).map((c) => ({ ...c, e }))).filter((x) => x.cap === cap);
  if (!sp.length) return null;
  const lp = profileLoops(p, segments), O = lp.outer.map((q) => [q.x, q.y] as [number, number]), n = O.length;
  const segN: [number, number][] = O.map((b, i) => { const c = O[(i + 1) % n]; return norm2([c[1] - b[1], -(c[0] - b[0])]); });
  const vN = O.map((_, i) => { const n1 = segN[(i + n - 1) % n], n2 = segN[i]; return norm2([n1[0] + n2[0], n1[1] + n2[1]]); });
  const band = bandOuterArc(O);
  const picked = O.map((_, i) => (!band || band.has(i)) && sp.some((x) => !x.sides || x.sides.has(worldFace(p, new THREE.Vector3(vN[i][0], vN[i][1], 0)))));
  const dir = O.map((_, i): [number, number] => {
    if (!picked[i]) return [0, 0];
    const j = (i + n - 1) % n, inS = picked[j], outS = picked[(i + 1) % n];
    const n1 = segN[j], n2 = segN[i];
    if (inS && !outS) return n1;
    if (outS && !inS) return n2;
    const m = norm2([n1[0] + n2[0], n1[1] + n2[1]]), k = Math.max(0.2, m[0] * n1[0] + m[1] * n1[1]);
    return [m[0] / k, m[1] / k];
  });
  const d = p.dimensions.depth;
  return { O, picked, dir, size: Math.min(edgeSize(sp[0].e), d / 2 - 1e-3), round: sp[0].e.type === 'roundover' || sp[0].e.type === 'fillet' };
}
function extrusionWithEdges(p: Extract<PartDef, { kind: 'extrusion' }>, segments: number): { positions: Float32Array; indices: Uint32Array } | null {
  const specs = (p.edges ?? []).flatMap((e) => extrusionEdgeCaps(p, e).map((c) => ({ ...c, e })));
  if (!specs.length) return null;
  const lp = profileLoops(p, segments), O = lp.outer.map((q) => [q.x, q.y] as [number, number]), n = O.length, d = p.dimensions.depth;
  const holes = lp.holes.map((h) => [...ccw(h)].reverse().map((q) => [q.x, q.y] as [number, number]));
  // levels per cap: [height from the cap inward (≥ 0), inset, direction]; the cap ring itself is the last
  const levels = (cap: 1 | -1): { z: number; inset: number[]; dir: [number, number][] }[] => {
    const z0 = (cap * d) / 2, ce = extrusionCapEdges(p, cap, segments);
    if (!ce) return [{ z: z0, inset: O.map(() => 0), dir: O.map(() => [0, 0] as [number, number]) }];
    const s = ce.size, round = ce.round;
    const steps = round ? arcSegments(s, Math.PI / 2, 4) : 1, out: { z: number; inset: number[]; dir: [number, number][] }[] = [];
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * (Math.PI / 2), h = round ? s - s * Math.sin(t) : s - (s * k) / steps, inset = round ? s - s * Math.cos(t) : (s * k) / steps;
      out.push({ z: z0 - cap * h, inset: O.map((_, i) => (ce.picked[i] ? inset : 0)), dir: ce.dir });
    }
    return out;
  };
  const rings = [...levels(-1).reverse(), ...levels(1)];
  const pos: number[] = [], idx: number[] = [];
  const ringBase: number[] = [];
  for (const r of rings) { ringBase.push(pos.length / 3); for (let i = 0; i < n; i++) pos.push(O[i][0] - r.dir[i][0] * r.inset[i], O[i][1] - r.dir[i][1] * r.inset[i], r.z); }
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
    const a = ringBase[r] + i, b = ringBase[r] + ((i + 1) % n), c = ringBase[r + 1] + ((i + 1) % n), dd = ringBase[r + 1] + i;
    idx.push(a, b, c, a, c, dd);
  }
  const holeBase: [number, number][] = holes.map((h) => { const b0 = pos.length / 3; for (const q of h) pos.push(q[0], q[1], -d / 2); const b1 = pos.length / 3; for (const q of h) pos.push(q[0], q[1], d / 2); return [b0, b1]; });
  holes.forEach((h, j) => { const m = h.length, [b0, b1] = holeBase[j]; for (let i = 0; i < m; i++) { const a = b0 + i, b = b0 + ((i + 1) % m), c = b1 + ((i + 1) % m), dd = b1 + i; idx.push(a, b, c, a, c, dd); } });
  // caps: the bottom ring (seen from −z) and the top ring (seen from +z), with the holes
  const capTris = (ringI: number, top: boolean) => {
    const r = rings[ringI], contour = O.map((q, i) => new THREE.Vector2(q[0] - r.dir[i][0] * r.inset[i], q[1] - r.dir[i][1] * r.inset[i]));
    const hs = holes.map((h) => h.map((q) => new THREE.Vector2(q[0], q[1])));
    const map = [...O.map((_, i) => ringBase[ringI] + i), ...holes.flatMap((h, j) => h.map((_, i) => holeBase[j][top ? 1 : 0] + i))];
    for (const f of THREE.ShapeUtils.triangulateShape(contour, hs)) {
      const t = [map[f[0]], map[f[1]], map[f[2]]];
      const A = new THREE.Vector2(pos[t[0] * 3], pos[t[0] * 3 + 1]), B = new THREE.Vector2(pos[t[1] * 3], pos[t[1] * 3 + 1]), C = new THREE.Vector2(pos[t[2] * 3], pos[t[2] * 3 + 1]);
      const ccwTri = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) > 0;
      if (ccwTri === top) idx.push(t[0], t[1], t[2]); else idx.push(t[0], t[2], t[1]);
    }
  };
  capTris(0, false); capTris(rings.length - 1, true);
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
const norm2 = (v: [number, number]): [number, number] => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const FACE: Record<string, [number, 1 | -1]> = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1] };
/** the box edges an edge spec names: [axis along the edge, face axis b, sign b, face axis c, sign c] */
export function boxEdgesOf(spec: string | string[] | undefined): [number, number, 1 | -1, number, 1 | -1][] {
  const all: [number, number, 1 | -1, number, 1 | -1][] = [];
  for (let a = 0; a < 3; a++) { const [b, c] = [0, 1, 2].filter((k) => k !== a); for (const sb of [-1, 1] as const) for (const sc of [-1, 1] as const) all.push([a, b, sb, c, sc]); }
  const names = spec === undefined || spec === 'all' ? null : Array.isArray(spec) ? spec : [spec];
  if (!names) return all;
  const out = new Map<string, (typeof all)[number]>();
  for (const n of names) {
    const toks = String(n).toLowerCase().split(/[-_\s]+/).filter((t) => t in FACE);
    if (toks.length === 1) { const [k, sg] = FACE[toks[0]]; for (const e of all) if ((e[1] === k && e[2] === sg) || (e[3] === k && e[4] === sg)) out.set(e.join(), e); }
    else if (toks.length === 2) { const [k1, s1] = FACE[toks[0]], [k2, s2] = FACE[toks[1]]; for (const e of all) if ((e[1] === k1 && e[2] === s1 && e[3] === k2 && e[4] === s2) || (e[1] === k2 && e[2] === s2 && e[3] === k1 && e[4] === s1)) out.set(e.join(), e); }
  }
  return [...out.values()];
}
/** profile size of an edge spec (roundover / fillet radius, chamfer / break size), mm */
export const edgeSize = (e: NonNullable<PartDef['edges']>[number]) => (e.type === 'roundover' || e.type === 'fillet' ? e.radius ?? e.size ?? 0 : e.size ?? e.radius ?? 0);
function edgeCuts(p: PartDef, e: NonNullable<PartDef['edges']>[number]) {
  if (p.kind !== 'box' || !(edgeSize(e) > 0) || !['roundover', 'fillet', 'chamfer', 'break'].includes(e.type)) return [];
  return boxEdgesOf(e.edges);
}
function cylEdgeCut(p: PartDef, e: NonNullable<PartDef['edges']>[number]): 'top' | 'bottom' | 'both' | null {
  if (p.kind !== 'cylinder' || (p.dimensions.axis ?? 'y') !== 'y' || !(edgeSize(e) > 0) || !['chamfer', 'break'].includes(e.type)) return null;
  const n = Array.isArray(e.edges) ? e.edges.join(' ') : e.edges ?? 'all';
  return /top/.test(n) && /bottom/.test(n) ? 'both' : /top/.test(n) ? 'top' : /bottom/.test(n) ? 'bottom' : n === 'all' ? 'both' : null;
}
/** Watertight mesh in world coordinates (needs the CSG engine); a host's inlay pockets (recess[]) are cut in. */
export function partMesh(p: PartDef, segments = PART_SEGMENTS): IndexedMesh {
  return partMeshIn(p, partMatrix(p), segments);
}
function partMeshIn(p: PartDef, m4: THREE.Matrix4, segments: number, opts: { edges?: boolean } = {}): IndexedMesh {
  const M = csg();
  return scoped((keep) => {
    let base;
    if (p.kind === 'box') base = keep(M.Manifold.cube([p.dimensions.width, p.dimensions.height, p.dimensions.depth], true));
    else if (p.kind === 'cylinder') {
      const r = p.dimensions.diameter / 2;
      const c = keep(M.Manifold.cylinder(p.dimensions.length, r, r, cylSegments(p.dimensions.diameter, segments), true)); // along Z
      base = p.dimensions.axis === 'z' ? c : keep(c.rotate(p.dimensions.axis === 'x' ? [0, 90, 0] : [-90, 0, 0]));
    } else if (loftMesh(p)) {
      const m = loftMesh(p)!;
      base = keep(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices })));
    } else if (opts.edges && extrusionWithEdges(p, segments)) {
      const m = extrusionWithEdges(p, segments)!;
      base = keep(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices })));
    } else {
      const lp = profileLoops(p, segments);
      const loops = [lp.outer, ...lp.holes.map((h) => [...ccw(h)].reverse())].map((l) => l.map((q) => [q.x, q.y] as [number, number]));
      const cs = keep(new M.CrossSection(loops, 'Positive'));
      base = keep(keep(M.Manifold.extrude(cs, p.dimensions.depth)).translate([0, 0, -p.dimensions.depth / 2]));
    }
    if (opts.edges) for (const e of p.edges ?? []) {
      const s = edgeSize(e), E = 0.5, round = e.type === 'roundover' || e.type === 'fillet';
      const b0 = localBox(p);
      for (const [a, b, sb, c, sc] of edgeCuts(p, e)) {
        // the cut in (u, v) = inward distances from face b and face c: chamfer triangle or the roundover's corner region
        const n = round ? arcSegments(s, Math.PI / 2, 2) : 0;
        const uv: [number, number][] = [[-E, -E], [s, -E], [s, 0]];
        if (round) for (let k = 1; k < n; k++) { const t = -Math.PI / 2 - (Math.PI / 2) * (k / n); uv.push([s + s * Math.cos(t), s + s * Math.sin(t)]); }
        uv.push([0, s], [-E, s]);
        const B = sb > 0 ? b0.max[b] : b0.min[b], C = sc > 0 ? b0.max[c] : b0.min[c];
        const eb = new THREE.Vector3().setComponent(b, 1), ec = new THREE.Vector3().setComponent(c, 1), ea = new THREE.Vector3().setComponent(a, 1);
        const right = new THREE.Vector3().crossVectors(eb, ec).dot(ea) > 0;
        let pts = uv.map(([u, v]) => (right ? [B - sb * u, C - sc * v] : [C - sc * v, B - sb * u]) as [number, number]);
        const area = pts.reduce((acc, q, i) => { const r = pts[(i + 1) % pts.length]; return acc + q[0] * r[1] - r[0] * q[1]; }, 0);
        if (area < 0) pts = pts.reverse();
        const L = b0.max[a] - b0.min[a] + 2 * E;
        const prism = keep(keep(M.Manifold.extrude(keep(new M.CrossSection([pts], 'Positive')), L)).translate([0, 0, b0.min[a] - E]));
        const T = new THREE.Matrix4().makeBasis(right ? eb : ec, right ? ec : eb, ea);
        base = keep(base.subtract(keep(prism.transform(T.elements as unknown as Parameters<typeof prism.transform>[0]))));
      }
      const ce = cylEdgeCut(p, e);
      if (ce && p.kind === 'cylinder') {
        const r = p.dimensions.diameter / 2, L = p.dimensions.length, ns = cylSegments(p.dimensions.diameter, segments), H = L + 2 * E;
        for (const end of ce === 'both' ? ['top', 'bottom'] : [ce]) {
          // a cone growing 1:1 from r − s at the end face: the intersection is the 45° chamfer
          let cone = keep(M.Manifold.cylinder(H, r - s, r - s + H, ns, false)); // z 0 → H
          cone = keep(cone.translate([0, 0, -L / 2])); // its narrow end on the bottom face (z = −L/2)
          if (end === 'top') cone = keep(cone.mirror([0, 0, 1]));
          base = keep(base.intersect(keep(cone.rotate([-90, 0, 0])))); // the part's axis y (base is already along y here)
        }
      }
    }
    for (const cu of recessCutters(p)) {
      let tool;
      if (cu.ring) {
        const c = keep(M.Manifold.cylinder(cu.size[cu.ring.axis], cu.ring.diameter / 2, cu.ring.diameter / 2, segments, true)); // along Z
        tool = cu.ring.axis === 2 ? c : keep(c.rotate(cu.ring.axis === 0 ? [0, 90, 0] : [-90, 0, 0]));
      } else tool = keep(M.Manifold.cube(cu.size, true));
      base = keep(base.subtract(keep(tool.translate(cu.center))));
    }
    return meshOf(keep(base.transform(m4.elements as unknown as Parameters<typeof base.transform>[0])));
  });
}

/** The geometry the 3D view draws for a part, in its local frame: CSG (inlay pockets, declared edge profiles) when the
 * engine is up and the part needs it, else the plain three geometry. Shared by the view and the dump / dim audit. */
export function viewGeometry(p0: PartDef, opts: { pockets?: boolean; edges?: boolean } = {}): THREE.BufferGeometry {
  const p = displayPart(p0);
  const pockets = opts.pockets !== false && !!p.ext?.recess?.length, edges = opts.edges !== false && hasDrawnEdges(p);
  let ready = false; try { csg(); ready = true; } catch { /* engine not loaded */ }
  if (ready && (pockets || edges)) {
    try {
      const g = new THREE.BufferGeometry();
      const m = partMeshIn(pockets ? p : { ...p, ext: { ...p.ext, recess: [] } } as PartDef, new THREE.Matrix4(), PART_SEGMENTS, { edges });
      g.setAttribute('position', new THREE.BufferAttribute(soup(m), 3));
      g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
      g.userData.csg = { pockets, edges };
      return g;
    } catch { /* fall back to the plain shape */ }
  }
  return localGeometry(p);
}
/** world AABB of a drawn geometry under a matrix (from its vertices) */
export function geometryWorldBox(g: THREE.BufferGeometry, m4: THREE.Matrix4): THREE.Box3 {
  const pos = g.getAttribute('position'), v = new THREE.Vector3(), b = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) b.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m4));
  return b;
}
/**
 * World AABB of a part from its exact analytic geometry, independent of any tessellation: box corners; cylinder end
 * discs (±R·√(1 − n_i²) per world axis); an extrusion's outline vertices plus, for a profile whose shape declares
 * exact arcs, every arc's extreme along each world axis (the arc's circle projected through the part's rotation).
 * This is what the dump and the audits report; display segment counts never move it.
 */
export function exactPartBox(p: PartDef, world?: THREE.Matrix4): THREE.Box3 {
  // `world`: the part's placement as actually drawn (the viewport mesh's matrix); default its JSON transform
  const q = partQuaternion(p), t = p.transform.position, T = new THREE.Vector3(t.x, t.y, t.z), b = new THREE.Box3(), v = new THREE.Vector3();
  if (world) world.decompose(T, q, new THREE.Vector3());
  const add = (x: number, y: number, z: number) => b.expandByPoint(v.set(x, y, z).applyQuaternion(q).add(T));
  if (p.kind === 'box') { const { width: w, height: h, depth: d } = p.dimensions; for (const x of [-w / 2, w / 2]) for (const y of [-h / 2, h / 2]) for (const z of [-d / 2, d / 2]) add(x, y, z); return b; }
  if (p.kind === 'cylinder') {
    const { diameter: D, length: L, axis = 'y' } = p.dimensions, R = D / 2;
    const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0).applyQuaternion(q);
    for (const s of [-1, 1]) { const c = n.clone().multiplyScalar((s * L) / 2).add(T), e = [0, 1, 2].map((i) => R * Math.sqrt(Math.max(0, 1 - n.getComponent(i) ** 2))); b.expandByPoint(new THREE.Vector3(c.x - e[0], c.y - e[1], c.z - e[2])); b.expandByPoint(new THREE.Vector3(c.x + e[0], c.y + e[1], c.z + e[2])); }
    return b;
  }
  const d = p.dimensions.depth, loft = loftOf(p);
  if (loft) { for (const [x, y] of p.profile.outer) add(x, y, -d / 2); for (const [x, y] of loft) add(x, y, d / 2); return b; }
  for (const [x, y] of p.profile.outer) for (const z of [-d / 2, d / 2]) add(x, y, z);
  if (!p.profile.shape || !knownShape(p.profile.shape)) return b;
  let ex; try { ex = shapeExact(p.profile); } catch { return b; }
  if (!ex) return b;
  // the outer loop bounds the part; its arcs' extremes along each world axis i: C_i + r(U_i cosθ + V_i sinθ), max at θ = atan2(V_i, U_i)
  const U = new THREE.Vector3(1, 0, 0).applyQuaternion(q), V = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const { pts, arcs } = exactLoopArcs(ex.outer);
  for (const [x, y] of pts) for (const z of [-d / 2, d / 2]) add(x, y, z);
  for (const a of arcs) {
    if (!a) continue;
    const lo = Math.min(a.a0, a.a0 + a.sweep), hi = Math.max(a.a0, a.a0 + a.sweep);
    for (let i = 0; i < 3; i++) {
      const base = Math.atan2(V.getComponent(i), U.getComponent(i));
      if (Math.hypot(U.getComponent(i), V.getComponent(i)) < 1e-12) continue;
      for (let k = Math.ceil((lo - base) / Math.PI); base + k * Math.PI <= hi; k++) { const th = base + k * Math.PI; for (const z of [-d / 2, d / 2]) add(a.center[0] + a.r * Math.cos(th), a.center[1] + a.r * Math.sin(th), z); }
    }
  }
  return b;
}
/** World AABB of one part, exact for boxes/extrusions, via the three geometry (no CSG needed). */
export function partBox(p: PartDef): THREE.Box3 {
  const g = localGeometry(p, 96);
  g.applyMatrix4(partMatrix(p));
  g.computeBoundingBox();
  const b = g.boundingBox!.clone();
  g.dispose();
  return b;
}
export function partsBox(parts: PartDef[]): THREE.Box3 {
  const b = new THREE.Box3();
  for (const p of parts) b.union(partBox(p));
  return b;
}

const SPECIES: [RegExp, string][] = [
  [/walnut/i, '#3f2c23'], [/hickory|pecan/i, '#c39a6b'], [/white oak/i, '#b8925a'], [/red oak/i, '#b07c55'], [/oak/i, '#b8925a'],
  [/cherry/i, '#9c5a3c'], [/maple|birch|ash|beech/i, '#dcc29a'], [/mahogany|sapele/i, '#7a3e26'], [/pine|fir|spruce|cedar/i, '#d8b680'],
];
const KIND_COLOR: Record<string, string> = { wood: '#b8925a', metal: '#7d8790', stone: '#9a9893', upholstery: '#7a4a32', other: '#8a9aa6' };

export function materialOf(p: PartDef, piece: PieceState | null | undefined): MaterialDef | undefined {
  return piece?.materials.find((m) => m.id === p.materialId);
}
/** Display colour: the material's color, else by species/name, else by kind. */
export function materialColor(m: MaterialDef | undefined): string {
  if (!m) return KIND_COLOR.other;
  if (m.color) return m.color;
  if (m.kind === 'wood') { const s = `${m.species ?? ''} ${m.name} ${m.id}`; const hit = SPECIES.find(([re]) => re.test(s)); if (hit) return hit[1]; }
  if (m.kind === 'upholstery' && /leather/i.test(`${m.name} ${m.id}`)) return '#8a4f2a';
  return KIND_COLOR[m.kind] ?? KIND_COLOR.other;
}
export const hexToNum = (h: string) => parseInt(h.slice(1), 16);
export const hexToRgb = (h: string): [number, number, number] => { const n = hexToNum(h); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/** STL items for the parts (watertight manifold meshes when the engine is up, else three primitives). */
export function partExportItems(parts: PartDef[], useCSG: boolean): ExportItem[] {
  return parts.map((p) => {
    if (useCSG) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(soup(partMesh(p)), 3));
      return { name: p.id, geometry: g, matrix: new THREE.Matrix4() };
    }
    return { name: p.id, geometry: localGeometry(p), matrix: partMatrix(p) };
  });
}

/** Box/cylinder parts as PosedParts (the recliner's primitive model) so the generic fabrication classifier can read them. */
export function partToPosed(p: Exclude<PartDef, { kind: 'extrusion' }>): PosedPart {
  const q = partQuaternion(p);
  const t = p.transform.position;
  if (p.kind === 'box') {
    return { id: p.id, name: p.name, kind: 'box', material: (p.materialId ?? 'unset') as PosedPart['material'], size: { x: p.dimensions.width, y: p.dimensions.height, z: p.dimensions.depth }, position: { ...t }, rotation: { x: q.x, y: q.y, z: q.z, w: q.w }, body: p.id };
  }
  // PosedPart cylinders run along local Y with size.x = radius.
  const axisQ = p.dimensions.axis === 'x' ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2) : p.dimensions.axis === 'z' ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2) : new THREE.Quaternion();
  const qq = q.clone().multiply(axisQ);
  return { id: p.id, name: p.name, kind: 'cylinder', material: (p.materialId ?? 'unset') as PosedPart['material'], size: { x: p.dimensions.diameter / 2, y: p.dimensions.length, z: 0 }, position: { ...t }, rotation: { x: qq.x, y: qq.y, z: qq.z, w: qq.w }, body: p.id };
}

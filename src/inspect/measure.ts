/** Measure tool maths (kernel frame, mm): what a picked point / edge / face is, and the measurements between up to
 * two picks — distance, angle, radius / diameter, edge length, face area. Pure: no three.js, no DOM. */
import { fmtIn16 } from '../units';
export type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const dist = (a: V3, b: V3) => len(sub(a, b));

export type Pick =
  | { kind: 'point'; body: string; p: V3 }
  | { kind: 'edge'; body: string; edge: number; pts: V3[]; p: V3 }
  | { kind: 'face'; body: string; face: number; tri: V3[]; nrm: V3[]; p: V3 };

export interface EdgeInfo { length: number; line?: { a: V3; b: V3; dir: V3 }; circle?: { centre: V3; radius: number; normal: V3; full: boolean } }
/** Polyline of an edge → its length, and whether it is a straight line or a circular arc (radius by a 3-point fit,
 * accepted when every sample lies on that circle). */
export function edgeInfo(pts: V3[]): EdgeInfo {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += dist(pts[i], pts[i - 1]);
  const a = pts[0], b = pts[pts.length - 1], tol = Math.max(1e-3, length * 2e-3);
  const chord = sub(b, a);
  if (len(chord) > 1e-9 && pts.every((p) => len(cross(sub(p, a), norm(chord))) < tol)) return { length, line: { a, b, dir: norm(chord) } };
  if (pts.length >= 3) {
    const closed = dist(a, b) < tol;
    const i1 = Math.floor(pts.length / 3), i2 = Math.floor((2 * pts.length) / 3);
    const c = circle3(a, pts[i1], pts[i2]);
    if (c && pts.every((p) => Math.abs(dist(p, c.centre) - c.radius) < Math.max(tol, c.radius * 0.01))) return { length, circle: { ...c, full: closed } };
  }
  return { length };
}
/** Circle through three points. */
export function circle3(p1: V3, p2: V3, p3: V3): { centre: V3; radius: number; normal: V3 } | null {
  const a = sub(p2, p1), b = sub(p3, p1), n = cross(a, b), n2 = dot(n, n);
  if (n2 < 1e-12) return null;
  const centre = add(p1, mul(add(mul(cross(n, a), dot(b, b)), mul(cross(b, n), dot(a, a))), 1 / (2 * n2)));
  return { centre, radius: dist(centre, p1), normal: norm(n) };
}

export interface FaceInfo { area: number; plane?: { n: V3; p: V3 }; cylinder?: { axis: V3; point: V3; radius: number } }
/** Triangles of one B-rep face (3 vertices each, with vertex normals) → area and plane / cylinder. */
export function faceInfo(tri: V3[], nrm: V3[]): FaceInfo {
  let area = 0;
  for (let i = 0; i < tri.length; i += 3) area += len(cross(sub(tri[i + 1], tri[i]), sub(tri[i + 2], tri[i]))) / 2;
  const n0 = norm(nrm[0]);
  if (nrm.every((n) => dot(norm(n), n0) > 0.9999)) return { area, plane: { n: n0, p: tri[0] } };
  // cylinder: all normals ⟂ one axis, and every vertex at the same distance from it
  let axis: V3 | null = null;
  for (let i = 1; i < nrm.length && !axis; i++) { const c = cross(n0, norm(nrm[i])); if (len(c) > 0.05) axis = norm(c); }
  if (axis && nrm.every((n) => Math.abs(dot(norm(n), axis!)) < 1e-3)) {
    let best = 0, j = 1;
    for (let i = 1; i < nrm.length; i++) { const d = len(sub(norm(nrm[i]), n0)); if (d > best) { best = d; j = i; } }
    const perp = (v: V3) => sub(v, mul(axis!, dot(v, axis!)));
    const r = len(perp(sub(tri[j], tri[0]))) / (len(perp(sub(norm(nrm[j]), n0))) || 1);
    const point = sub(tri[0], mul(n0, r)); // outward normals: centre is behind the surface
    const radius = Math.abs(r);
    if (tri.every((p) => Math.abs(len(perp(sub(p, point))) - radius) < Math.max(0.02, radius * 0.01))) return { area, cylinder: { axis, point, radius } };
  }
  return { area };
}

export interface Reading { label: string; value: number; unit: 'mm' | '°' | 'mm²'; text: string }
export interface Measurement { readings: Reading[]; segments: [V3, V3][]; points: V3[]; summary: string }
const R = (label: string, value: number, unit: Reading['unit']): Reading => ({ label, value, unit, text: `${label}: ${unit === '°' ? value.toFixed(2) : value.toFixed(3)}${unit === '°' ? '°' : ` ${unit}`}${unit === 'mm' ? ` (${fmtIn16(value)})` : unit === 'mm²' ? ` (${(value / 645.16).toFixed(2)} in²)` : ''}` });
const angleBetween = (a: V3, b: V3, lines = false) => { let c = Math.min(1, Math.abs(dot(norm(a), norm(b)))); if (!lines) c = Math.min(1, Math.max(-1, dot(norm(a), norm(b)))); return (Math.acos(c) * 180) / Math.PI; };

/** Closest points between two segments. */
function segSeg(p1: V3, q1: V3, p2: V3, q2: V3): [V3, V3] {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s = 0, t = 0;
  if (a < 1e-12 && e < 1e-12) return [p1, p2];
  if (a < 1e-12) t = Math.min(1, Math.max(0, f / e));
  else {
    const c = dot(d1, r);
    if (e < 1e-12) s = Math.min(1, Math.max(0, -c / a));
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  return [add(p1, mul(d1, s)), add(p2, mul(d2, t))];
}
/** Point on a triangle closest to p. */
function ptTri(p: V3, a: V3, b: V3, c: V3): V3 {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(mul(ab, vb * den), mul(ac, vc * den)));
}
/** Minimum distance between two picks (exact for the tessellation): closest pair of points. */
export function minDistance(a: Pick, b: Pick): [V3, V3] {
  const segs = (k: Pick): [V3, V3][] => (k.kind === 'edge' ? k.pts.slice(1).map((p, i) => [k.pts[i], p] as [V3, V3]) : k.kind === 'point' ? [[k.p, k.p]] : []);
  let best: [V3, V3] = [a.p, b.p], bd = Infinity;
  const take = (x: V3, y: V3) => { const d = dist(x, y); if (d < bd) { bd = d; best = [x, y]; } };
  if (a.kind !== 'face' && b.kind !== 'face') { for (const s of segs(a)) for (const t of segs(b)) { const [x, y] = segSeg(s[0], s[1], t[0], t[1]); take(x, y); } return best; }
  const [F, O, swap] = a.kind === 'face' ? [a, b, false] : [b as Extract<Pick, { kind: 'face' }>, a, true];
  const f = F as Extract<Pick, { kind: 'face' }>;
  const probes: V3[] = O.kind === 'face' ? O.tri : O.kind === 'edge' ? O.pts : [O.p];
  for (const q of probes) for (let i = 0; i < f.tri.length; i += 3) take(ptTri(q, f.tri[i], f.tri[i + 1], f.tri[i + 2]), q);
  if (O.kind === 'face') for (const q of f.tri) for (let i = 0; i < O.tri.length; i += 3) take(q, ptTri(q, O.tri[i], O.tri[i + 1], O.tri[i + 2]));
  else if (O.kind === 'edge') { // edge passing through the face interior: sample along the segments too
    for (let k = 1; k < O.pts.length; k++) for (let s = 1; s < 8; s++) { const q = add(O.pts[k - 1], mul(sub(O.pts[k], O.pts[k - 1]), s / 8)); for (let i = 0; i < f.tri.length; i += 3) take(ptTri(q, f.tri[i], f.tri[i + 1], f.tri[i + 2]), q); }
  }
  // face is first in `best` (face point, other point): report in pick order
  return swap ? [best[1], best[0]] : best;
}

export function describe(k: Pick): string {
  if (k.kind === 'point') return `Vertex (${k.p.map((v) => v.toFixed(2)).join(', ')})`;
  if (k.kind === 'edge') { const e = edgeInfo(k.pts); return e.line ? 'Straight edge' : e.circle ? (e.circle.full ? 'Circular edge' : 'Arc edge') : 'Curved edge'; }
  const f = faceInfo(k.tri, k.nrm);
  return f.plane ? 'Planar face' : f.cylinder ? 'Cylindrical face' : 'Curved face';
}

/** Readings for one pick (length / radius / area / position) or for a pair (distance, angle, …). */
export function measure(a: Pick, b?: Pick): Measurement {
  const out: Measurement = { readings: [], segments: [], points: [], summary: '' };
  const one = (k: Pick) => {
    if (k.kind === 'point') { out.points.push(k.p); out.readings.push(R('X', k.p[0], 'mm'), R('Y', k.p[1], 'mm'), R('Z', k.p[2], 'mm')); }
    else if (k.kind === 'edge') {
      const e = edgeInfo(k.pts);
      out.readings.push(R('Edge length', e.length, 'mm'));
      if (e.circle) { out.readings.push(R('Radius', e.circle.radius, 'mm'), R('Diameter', 2 * e.circle.radius, 'mm')); out.points.push(e.circle.centre); out.segments.push([e.circle.centre, k.pts[0]]); }
    } else {
      const f = faceInfo(k.tri, k.nrm);
      out.readings.push(R('Area', f.area, 'mm²'));
      if (f.cylinder) out.readings.push(R('Radius', f.cylinder.radius, 'mm'), R('Diameter', 2 * f.cylinder.radius, 'mm'));
    }
  };
  if (!b) { one(a); out.summary = `${describe(a)} — ${out.readings.map((r) => r.text).join(' · ')}`; return out; }
  // centre of a circular edge / axis of a cylinder behave like their centre for distances
  const centreOf = (k: Pick): V3 | null => { if (k.kind === 'edge') { const e = edgeInfo(k.pts); if (e.circle) return e.circle.centre; } return null; };
  const dirOf = (k: Pick): { v: V3; line: boolean } | null => {
    if (k.kind === 'edge') { const e = edgeInfo(k.pts); if (e.line) return { v: e.line.dir, line: true }; if (e.circle) return { v: e.circle.normal, line: false }; }
    if (k.kind === 'face') { const f = faceInfo(k.tri, k.nrm); if (f.plane) return { v: f.plane.n, line: false }; if (f.cylinder) return { v: f.cylinder.axis, line: true }; }
    return null;
  };
  const ca = centreOf(a), cb = centreOf(b);
  if (ca && cb) { out.readings.push(R('Centre distance', dist(ca, cb), 'mm')); out.segments.push([ca, cb]); out.points.push(ca, cb); }
  const [x, y] = minDistance(a, b);
  out.readings.push(R(a.kind === 'point' && b.kind === 'point' ? 'Distance' : 'Minimum distance', dist(x, y), 'mm'));
  const dxyz = sub(y, x);
  if (a.kind === 'point' && b.kind === 'point') out.readings.push(R('ΔX', Math.abs(dxyz[0]), 'mm'), R('ΔY', Math.abs(dxyz[1]), 'mm'), R('ΔZ', Math.abs(dxyz[2]), 'mm'));
  if (!ca || !cb) { out.segments.push([x, y]); out.points.push(x, y); }
  const da = dirOf(a), db = dirOf(b);
  if (da && db) {
    // line–line: angle between directions (0…90); plane–plane: between normals (0…180 → dihedral reported as the
    // angle between the faces); line–plane: 90 − angle to the normal
    let ang: number, label = 'Angle';
    if (da.line && db.line) ang = angleBetween(da.v, db.v, true);
    else if (!da.line && !db.line) { ang = angleBetween(da.v, db.v); label = 'Angle between normals'; }
    else ang = 90 - angleBetween(da.v, db.v, true);
    out.readings.push(R(label, ang, '°'));
    // parallel planes: their separation
    if (!da.line && !db.line && a.kind === 'face' && b.kind === 'face' && Math.abs(Math.abs(dot(da.v, db.v)) - 1) < 1e-6) out.readings.push(R('Plane separation', Math.abs(dot(sub(b.tri[0], a.tri[0]), da.v)), 'mm'));
  }
  out.summary = `${describe(a)} ↔ ${describe(b)} — ${out.readings.map((r) => r.text).join(' · ')}`;
  return out;
}

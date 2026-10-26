/** Phase 6 sheet-metal part: a rectangular base plate (outside / mold-line dimensions) with round holes, flanges on
 * its edges (angle + outside length) and bends across it (a bend centre line on the flat). One construction gives
 * both the flat pattern (bend allowance from the K-factor) and the folded 3D part, so they always agree:
 * the flat is split into rectangles (flat faces and bend zones); every flat point is folded through the bends
 * between it and the fixed middle of the base, exactly (cylindrical bend zones, neutral axis = R + K·T).
 * Pure: no DOM, no kernel. */
import * as THREE from 'three';
import type { IndexedMesh, Pt } from '../csg';
import type { Loop } from '../bodies';
import type { FlatOutline } from '../fab/types';
import { bendMath, bendProblem, type SMRules } from './rules';

export type SMEdge = 'bottom' | 'right' | 'top' | 'left';
export interface SMFlange { id: string; edge: SMEdge; angle: number; length: number; up: boolean }
/** A bend across the base: axis 'X' = a line parallel to X at y = at; 'Y' = parallel to Y at x = at (flat coordinates). */
export interface SMBend { id: string; axis: 'X' | 'Y'; at: number; angle: number; up: boolean }
export interface SMHole { x: number; y: number; d: number }
export interface SheetMetalPart { id: string; name: string; rules: SMRules; width: number; height: number; holes: SMHole[]; flanges: SMFlange[]; bends: SMBend[] }

export interface BendInfo { id: string; label: string; kind: 'flange' | 'bend'; angle: number; up: boolean; radius: number; ba: number; bd: number; length: number; line: [Pt, Pt] }
export interface SMBuild {
  ok: boolean; errors: string[]; warnings: string[];
  /** Flat pattern, moved so its box starts at (0, 0). */
  flat: FlatOutline; flatSize: [number, number];
  bends: BendInfo[];
  /** Folded (or flat, with `flat: true`) solid, Z up, flat pattern frame. */
  mesh: IndexedMesh; normal: Float32Array; edges: Float32Array;
  volume: number; bbox: number[];
}

type V2 = [number, number];
interface Fold { id: string; label: string; kind: 'flange' | 'bend'; p: V2; n: V2; theta: number; angle: number; up: boolean; R: number; T: number; Rn: number; BA: number; bd: number }
interface Piece { x0: number; y0: number; x1: number; y1: number; path: Fold[]; zone?: Fold; holes: SMHole[] }

const f2 = (v: number) => String(Math.round(v * 100) / 100);
const EDGE_N: Record<SMEdge, V2> = { bottom: [0, -1], top: [0, 1], left: [-1, 0], right: [1, 0] };
const EDGE_NAME: Record<SMEdge, string> = { bottom: 'bottom', top: 'top', left: 'left', right: 'right' };

/** Fold one point (already folded by the farther bends) through bend F: inside its zone (cylinder) or beyond it (rigid). */
function applyFold(F: Fold, P: [number, number, number], inZone: boolean): [number, number, number] {
  const s = F.n[0] * (P[0] - F.p[0]) + F.n[1] * (P[1] - F.p[1]), z = P[2];
  const bx = P[0] - s * F.n[0], by = P[1] - s * F.n[1];
  const zc = F.up ? F.T + F.R : -F.R, r = F.up ? zc - z : z + F.R;
  let s2: number, z2: number;
  if (inZone) {
    const phi = Math.min(F.theta, Math.max(0, s / F.Rn));
    s2 = r * Math.sin(phi); z2 = F.up ? zc - r * Math.cos(phi) : zc + r * Math.cos(phi);
  } else {
    const c = Math.cos(F.theta), sn = Math.sin(F.theta), e = s - F.BA;
    s2 = r * sn + e * c; z2 = F.up ? zc - r * c + e * sn : zc + r * c - e * sn;
  }
  return [bx + s2 * F.n[0], by + s2 * F.n[1], z2];
}

export function buildSheetMetal(part: SheetMetalPart, opts: { flat?: boolean } = {}): SMBuild {
  const errors: string[] = [], warnings: string[] = [];
  const r = part.rules, T = r.thickness, R = r.radius, W = part.width, H = part.height;
  if (!(T > 0)) errors.push('Thickness must be more than 0 mm.');
  if (!(W > 0 && H > 0)) errors.push('The base plate needs a width and height above 0 mm.');
  if (!(r.k >= 0 && r.k <= 0.5)) errors.push(`K-factor ${r.k} is outside 0 – 0.5.`);
  const fold = (id: string, label: string, kind: Fold['kind'], angle: number, up: boolean, p: V2, n: V2): Fold => {
    const m = bendMath(r, angle);
    return { id, label, kind, p, n, theta: (angle * Math.PI) / 180, angle, up, R, T, Rn: R + r.k * T, BA: m.ba, bd: m.bd };
  };
  // ——— flanges (outside length; the base is given at its outside / mold lines) ———
  const fl = new Map<SMEdge, SMFlange>();
  let bendNo = 0;
  for (const f of part.flanges) {
    if (fl.has(f.edge)) { errors.push(`There is already a flange on the ${EDGE_NAME[f.edge]} edge.`); continue; }
    const why = bendProblem(r, f.angle, f.length);
    if (why) { errors.push(`Flange on the ${EDGE_NAME[f.edge]} edge: ${why}`); continue; }
    const m = bendMath(r, f.angle);
    if (f.length - m.ossb <= 0.1) { errors.push(`Flange on the ${EDGE_NAME[f.edge]} edge: ${f2(f.length)} mm is shorter than the bend itself (${f2(m.ossb)} mm setback at ${f.angle}°). Make it longer.`); continue; }
    fl.set(f.edge, f);
  }
  const ossb = (e: SMEdge) => (fl.has(e) ? bendMath(r, fl.get(e)!.angle).ossb : 0);
  const bx0 = ossb('left'), bx1 = W - ossb('right'), by0 = ossb('bottom'), by1 = H - ossb('top');
  if (bx1 - bx0 <= 0 || by1 - by0 <= 0) errors.push('The flanges’ bends take up the whole base plate — make the base larger.');
  // ——— bends across the base ———
  const axes = new Set(part.bends.map((b) => b.axis));
  if (axes.size > 1) errors.push('Bends along X and along Y would cross each other on the plate. Use bends in one direction only.');
  const axis = part.bends[0]?.axis ?? 'X', a = axis === 'X' ? 1 : 0; // a = the coordinate across the bend lines
  const lo = a ? by0 : bx0, hi = a ? by1 : bx1, mid = (lo + hi) / 2;
  const crossing: SMEdge[] = axis === 'X' ? ['left', 'right'] : ['bottom', 'top'];
  if (part.bends.length) for (const e of crossing) if (fl.has(e)) errors.push(`The ${e} flange would run across ${part.bends.length > 1 ? 'the bends' : 'the bend'} — a flange can only sit on an edge parallel to the bend lines.`);
  const bendFolds: { b: SMBend; F: Fold; z0: number; z1: number; side: 1 | -1 }[] = [];
  for (const b of [...part.bends].sort((x, y) => x.at - y.at)) {
    const why = bendProblem(r, b.angle);
    if (why) { errors.push(`Bend at ${axis === 'X' ? 'y' : 'x'} = ${f2(b.at)}: ${why}`); continue; }
    const m = bendMath(r, b.angle), z0 = b.at - m.ba / 2, z1 = b.at + m.ba / 2;
    if (z0 < lo + T || z1 > hi - T) { errors.push(`Bend at ${axis === 'X' ? 'y' : 'x'} = ${f2(b.at)} is too close to the edge of the plate (its bend zone runs ${f2(z0)} – ${f2(z1)} mm).`); continue; }
    const side = b.at >= mid ? 1 : -1;
    const p: V2 = a ? [0, side > 0 ? z0 : z1] : [side > 0 ? z0 : z1, 0], n: V2 = a ? [0, side] : [side, 0];
    bendFolds.push({ b, F: fold(b.id, '', 'bend', b.angle, b.up, p, n), z0, z1, side });
  }
  for (let i = 1; i < bendFolds.length; i++) if (bendFolds[i].z0 < bendFolds[i - 1].z1 + T) errors.push(`Bends at ${f2(bendFolds[i - 1].b.at)} and ${f2(bendFolds[i].b.at)} are too close: their bend zones overlap or leave under one thickness between them.`);
  // labels B1… in order around the part
  const labelled: Fold[] = [];
  const posB = bendFolds.filter((x) => x.side > 0).sort((x, y) => x.b.at - y.b.at), neg = bendFolds.filter((x) => x.side < 0).sort((x, y) => y.b.at - x.b.at);
  // ——— pieces ———
  const pieces: Piece[] = [];
  const rect = (u0: number, u1: number, v0: number, v1: number): [number, number, number, number] => (a ? [v0, u0, v1, u1] : [u0, v0, u1, v1]);
  const [w0, w1] = a ? [bx0, bx1] : [by0, by1]; // extent along the bend lines
  const strips: { u0: number; u1: number; path: Fold[]; zone?: Fold }[] = [];
  let posPath: Fold[] = [], negPath: Fold[] = [];
  {
    // middle strip, then outwards on each side
    const midLo = neg.length ? neg[0].z1 : lo, midHi = posB.length ? posB[0].z0 : hi;
    strips.push({ u0: midLo, u1: midHi, path: [] });
    let cur: Fold[] = [];
    posB.forEach((x, i) => { cur = [...cur, x.F]; strips.push({ u0: x.z0, u1: x.z1, path: cur, zone: x.F }); strips.push({ u0: x.z1, u1: posB[i + 1]?.z0 ?? hi, path: cur }); });
    posPath = cur; cur = [];
    neg.forEach((x, i) => { cur = [...cur, x.F]; strips.push({ u0: x.z0, u1: x.z1, path: cur, zone: x.F }); strips.push({ u0: neg[i + 1]?.z1 ?? lo, u1: x.z0, path: cur }); });
    negPath = cur;
  }
  for (const st of strips) {
    const [x0, y0, x1, y1] = rect(st.u0, st.u1, w0, w1);
    pieces.push({ x0, y0, x1, y1, path: st.path, zone: st.zone, holes: [] });
  }
  for (const e of ['bottom', 'right', 'top', 'left'] as SMEdge[]) {
    const f = fl.get(e);
    if (!f) continue;
    const n = EDGE_N[e], start: V2 = e === 'bottom' ? [0, by0] : e === 'top' ? [0, by1] : e === 'left' ? [bx0, 0] : [bx1, 0];
    const F = fold(f.id, '', 'flange', f.angle, f.up, start, n), leg = f.length - bendMath(r, f.angle).ossb;
    const outerPath = (axis === 'X' ? (e === 'top' ? posPath : e === 'bottom' ? negPath : []) : e === 'right' ? posPath : e === 'left' ? negPath : []);
    const path = [...outerPath, F];
    const zr = e === 'bottom' ? [bx0, by0 - F.BA, bx1, by0] : e === 'top' ? [bx0, by1, bx1, by1 + F.BA] : e === 'left' ? [bx0 - F.BA, by0, bx0, by1] : [bx1, by0, bx1 + F.BA, by1];
    const lr = e === 'bottom' ? [bx0, by0 - F.BA - leg, bx1, by0 - F.BA] : e === 'top' ? [bx0, by1 + F.BA, bx1, by1 + F.BA + leg] : e === 'left' ? [bx0 - F.BA - leg, by0, bx0 - F.BA, by1] : [bx1 + F.BA, by0, bx1 + F.BA + leg, by1];
    pieces.push({ x0: zr[0], y0: zr[1], x1: zr[2], y1: zr[3], path, zone: F, holes: [] });
    pieces.push({ x0: lr[0], y0: lr[1], x1: lr[2], y1: lr[3], path, holes: [] });
  }
  // label every fold in a stable order: flanges bottom/right/top/left, then the bends across
  for (const p of pieces) if (p.zone && !labelled.includes(p.zone)) labelled.push(p.zone);
  labelled.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'flange' ? -1 : 1));
  labelled.forEach((F) => { F.label = `B${++bendNo}`; });
  // ——— holes: inside a flat face of the base, clear of every bend ———
  for (const h of part.holes) {
    const rr = h.d / 2;
    if (!(rr > 0)) { errors.push(`Hole at (${f2(h.x)}, ${f2(h.y)}) needs a diameter above 0.`); continue; }
    const host = pieces.find((p) => !p.zone && p.path.every((F) => F.kind === 'bend') && h.x - rr >= p.x0 - 1e-9 && h.x + rr <= p.x1 + 1e-9 && h.y - rr >= p.y0 - 1e-9 && h.y + rr <= p.y1 + 1e-9);
    if (!host) {
      const inBase = h.x - rr > bx0 && h.x + rr < bx1 && h.y - rr > by0 && h.y + rr < by1;
      errors.push(inBase ? `Hole Ø${f2(h.d)} at (${f2(h.x)}, ${f2(h.y)}) runs into a bend zone — holes can’t cross a bend. Move it away from the bend line.` : `Hole Ø${f2(h.d)} at (${f2(h.x)}, ${f2(h.y)}) is not on the flat part of the base plate.`);
      continue;
    }
    const clear = Math.min(h.x - rr - host.x0, host.x1 - h.x - rr, h.y - rr - host.y0, host.y1 - h.y - rr), want = 2 * T + R;
    const nearBend = (h.x - rr - host.x0 < want && host.x0 > bx0 + 1e-9) || (host.x1 - h.x - rr < want && host.x1 < bx1 - 1e-9) || (h.y - rr - host.y0 < want && host.y0 > by0 + 1e-9) || (host.y1 - h.y - rr < want && host.y1 < by1 - 1e-9)
      || (fl.has('left') && h.x - rr - bx0 < want) || (fl.has('right') && bx1 - h.x - rr < want) || (fl.has('bottom') && h.y - rr - by0 < want) || (fl.has('top') && by1 - h.y - rr < want);
    if (nearBend) warnings.push(`Hole Ø${f2(h.d)} at (${f2(h.x)}, ${f2(h.y)}) is within ${f2(want)} mm (2T + R) of a bend — it may distort when bent.`);
    void clear;
    host.holes.push(h);
  }
  const empty: SMBuild = { ok: false, errors, warnings, flat: { outer: { kind: 'poly', pts: [] }, holes: [] }, flatSize: [0, 0], bends: [], mesh: { positions: new Float32Array(), indices: new Uint32Array() }, normal: new Float32Array(), edges: new Float32Array(), volume: 0, bbox: [0, 0, 0, 0, 0, 0] };
  if (errors.length) return empty;

  // ——— flat outline: piece sides not shared with another piece ———
  const sideKey = (ax: number, ay: number, bx: number, by: number) => { const k = (v: number) => v.toFixed(5); return ax < bx || (ax === bx && ay <= by) ? `${k(ax)},${k(ay)},${k(bx)},${k(by)}` : `${k(bx)},${k(by)},${k(ax)},${k(ay)}`; };
  const sidesOf = (p: Piece): [V2, V2][] => [[[p.x0, p.y0], [p.x1, p.y0]], [[p.x1, p.y0], [p.x1, p.y1]], [[p.x1, p.y1], [p.x0, p.y1]], [[p.x0, p.y1], [p.x0, p.y0]]];
  const count = new Map<string, number>();
  for (const p of pieces) for (const [u, v] of sidesOf(p)) { const k = sideKey(u[0], u[1], v[0], v[1]); count.set(k, (count.get(k) ?? 0) + 1); }
  const open = (u: V2, v: V2) => count.get(sideKey(u[0], u[1], v[0], v[1])) === 1;
  const segs: [V2, V2][] = [];
  for (const p of pieces) for (const [u, v] of sidesOf(p)) if (open(u, v)) segs.push([u, v]);
  // chain (each segment is CCW around its piece, so the union boundary chains head-to-tail)
  const key = (q: V2) => `${q[0].toFixed(5)},${q[1].toFixed(5)}`;
  const from = new Map<string, [V2, V2][]>();
  for (const sg of segs) (from.get(key(sg[0])) ?? from.set(key(sg[0]), []).get(key(sg[0]))!).push(sg);
  const loop: V2[] = [];
  { let cur = segs[0]; const used = new Set<[V2, V2]>(); while (cur && !used.has(cur)) { used.add(cur); loop.push(cur[0]); cur = (from.get(key(cur[1])) ?? []).find((x) => !used.has(x))!; } }
  // drop collinear vertices
  const outer: V2[] = loop.filter((q, i) => { const pr = loop[(i + loop.length - 1) % loop.length], nx = loop[(i + 1) % loop.length]; return Math.abs((q[0] - pr[0]) * (nx[1] - q[1]) - (q[1] - pr[1]) * (nx[0] - q[0])) > 1e-9; });
  const mx = Math.min(...outer.map((q) => q[0])), my = Math.min(...outer.map((q) => q[1]));
  const sx = Math.max(...outer.map((q) => q[0])) - mx, sy = Math.max(...outer.map((q) => q[1])) - my;
  const P = (x: number, y: number): Pt => ({ x: +(x - mx).toFixed(6), y: +(y - my).toFixed(6) });
  const flat: FlatOutline = { outer: { kind: 'poly', pts: outer.map((q) => P(q[0], q[1])) }, holes: pieces.flatMap((p) => p.holes.map((h): Loop => ({ kind: 'circle', cx: +(h.x - mx).toFixed(6), cy: +(h.y - my).toFixed(6), r: h.d / 2 }))) };
  const bends: BendInfo[] = labelled.map((F) => {
    const z = pieces.find((p) => p.zone === F)!, alongX = Math.abs(F.n[1]) > 0.5;
    const line: [Pt, Pt] = alongX ? [P(z.x0, (z.y0 + z.y1) / 2), P(z.x1, (z.y0 + z.y1) / 2)] : [P((z.x0 + z.x1) / 2, z.y0), P((z.x0 + z.x1) / 2, z.y1)];
    return { id: F.id, label: F.label, kind: F.kind, angle: F.angle, up: F.up, radius: R, ba: F.BA, bd: F.bd, length: alongX ? z.x1 - z.x0 : z.y1 - z.y0, line };
  });

  // ——— solid: top / bottom faces, walls on the open sides and the holes, all folded ———
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [], edges: number[] = [];
  const fold3 = (p: Piece, x: number, y: number, z: number, inZone: boolean): [number, number, number] => {
    let q: [number, number, number] = [x, y, z];
    if (opts.flat) return q;
    for (let i = p.path.length - 1; i >= 0; i--) q = applyFold(p.path[i], q, inZone && i === p.path.length - 1 && p.zone === p.path[i]);
    return q;
  };
  const group = (verts: [number, number, number][], tris: number[]) => {
    const b = pos.length / 3, acc = verts.map(() => [0, 0, 0]);
    for (let i = 0; i < tris.length; i += 3) {
      const [A, B, C] = [verts[tris[i]], verts[tris[i + 1]], verts[tris[i + 2]]];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (const k of [tris[i], tris[i + 1], tris[i + 2]]) for (let j = 0; j < 3; j++) acc[k][j] += n[j];
    }
    verts.forEach((q, i) => { pos.push(...q); const l = Math.hypot(...acc[i]) || 1; nrm.push(acc[i][0] / l, acc[i][1] / l, acc[i][2] / l); });
    for (const t of tris) idx.push(b + t);
  };
  const line3 = (pts: [number, number, number][]) => { for (let i = 0; i + 1 < pts.length; i++) edges.push(...pts[i], ...pts[i + 1]); };
  const SEG = 48;
  for (const p of pieces) {
    const zone = !!p.zone, N = zone ? Math.max(4, Math.ceil(p.zone!.angle / 7.5)) : 1;
    const alongN = zone && Math.abs(p.zone!.n[0]) > 0.5 ? 'x' : 'y'; // the direction the zone is subdivided in
    for (const [z, top] of [[T, true], [0, false]] as [number, boolean][]) {
      if (!zone) {
        const contour = [new THREE.Vector2(p.x0, p.y0), new THREE.Vector2(p.x1, p.y0), new THREE.Vector2(p.x1, p.y1), new THREE.Vector2(p.x0, p.y1)];
        const holes = p.holes.map((h) => Array.from({ length: SEG }, (_, i) => new THREE.Vector2(h.x + (h.d / 2) * Math.cos((-2 * Math.PI * i) / SEG), h.y + (h.d / 2) * Math.sin((-2 * Math.PI * i) / SEG))));
        const all = [...contour, ...holes.flat()];
        // earcut's winding isn't guaranteed: make every triangle CCW (seen from +z) before folding
        const tris = THREE.ShapeUtils.triangulateShape(contour, holes).flatMap(([i, j, k]) => {
          const A = all[i], B = all[j], C = all[k];
          return (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) >= 0 ? [i, j, k] : [i, k, j];
        });
        group(all.map((v) => fold3(p, v.x, v.y, z, false)), top ? tris : tris.slice().reverse());
      } else {
        const verts: [number, number, number][] = [], tris: number[] = [];
        for (let i = 0; i <= N; i++) {
          const t = i / N;
          if (alongN === 'y') { const y = p.y0 + (p.y1 - p.y0) * t; verts.push(fold3(p, p.x0, y, z, true), fold3(p, p.x1, y, z, true)); }
          else { const x = p.x0 + (p.x1 - p.x0) * t; verts.push(fold3(p, x, p.y1, z, true), fold3(p, x, p.y0, z, true)); }
          if (i) { const k = 2 * (i - 1); tris.push(k, k + 1, k + 3, k, k + 3, k + 2); }
        }
        // (x0,y)→(x1,y) rows going up in y are CCW for +z when listed (k, k+1, k+3); the x-subdivided case is built the same way
        group(verts, top ? tris : tris.slice().reverse());
        line3([verts[0], verts[1]]); line3([verts[2 * N], verts[2 * N + 1]]);
      }
    }
    // walls on open sides (zone sides are subdivided along the curve)
    for (const [u, v] of sidesOf(p)) {
      if (!open(u, v)) continue;
      const curved = zone && (alongN === 'y' ? Math.abs(u[0] - v[0]) < 1e-12 : Math.abs(u[1] - v[1]) < 1e-12);
      const n = curved ? N : 1, pts: V2[] = Array.from({ length: n + 1 }, (_, i) => [u[0] + ((v[0] - u[0]) * i) / n, u[1] + ((v[1] - u[1]) * i) / n]);
      const bot = pts.map((q) => fold3(p, q[0], q[1], 0, curved)), top = pts.map((q) => fold3(p, q[0], q[1], T, curved));
      for (let i = 0; i < n; i++) group([bot[i], bot[i + 1], top[i + 1], top[i]], [0, 1, 2, 0, 2, 3]);
      line3(bot); line3(top);
    }
    for (const h of p.holes) {
      const ring = Array.from({ length: SEG + 1 }, (_, i) => [h.x + (h.d / 2) * Math.cos((-2 * Math.PI * i) / SEG), h.y + (h.d / 2) * Math.sin((-2 * Math.PI * i) / SEG)] as V2);
      const bot = ring.map((q) => fold3(p, q[0], q[1], 0, false)), top = ring.map((q) => fold3(p, q[0], q[1], T, false));
      for (let i = 0; i < SEG; i++) group([bot[i], bot[i + 1], top[i + 1], top[i]], [0, 1, 2, 0, 2, 3]);
      line3(bot); line3(top);
    }
  }
  // move to the flat pattern frame (flat box starts at 0, 0)
  for (let i = 0; i < pos.length; i += 3) { pos[i] -= mx; pos[i + 1] -= my; }
  for (let i = 0; i < edges.length; i += 3) { edges[i] -= mx; edges[i + 1] -= my; }
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3;
    vol += (pos[A] * (pos[B + 1] * pos[C + 2] - pos[B + 2] * pos[C + 1]) - pos[A + 1] * (pos[B] * pos[C + 2] - pos[B + 2] * pos[C]) + pos[A + 2] * (pos[B] * pos[C + 1] - pos[B + 1] * pos[C])) / 6;
  }
  const bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let j = 0; j < 3; j++) { bbox[j] = Math.min(bbox[j], pos[i + j]); bbox[j + 3] = Math.max(bbox[j + 3], pos[i + j]); }
  return { ok: true, errors, warnings, flat, flatSize: [sx, sy], bends, mesh: { positions: new Float32Array(pos), indices: new Uint32Array(idx) }, normal: new Float32Array(nrm), edges: new Float32Array(edges), volume: vol, bbox };
}

/** “B1 UP 90° R1.6” style summary of one bend. */
export const bendText = (b: BendInfo) => `${b.label} ${b.up ? 'UP' : 'DOWN'} ${f2(b.angle)}° R${f2(b.radius)}`;

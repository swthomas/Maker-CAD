/**
 * Posed assembly parts (boxes + cylinders, grouped into rigid `body`s) → FabParts. Generic: works for any model
 * built from PosedPart primitives, not just the recliner.
 *  - A steel/metal body whose primitives all share one thin axis and one plane (bars, plates, bosses) is a flat
 *    part: its outline is the 2D union of the primitives projected on that plane, and every cylinder of another
 *    body that pierces the plate along that axis becomes a hole.
 *  - Metal bodies made only of cylinders (pins, bolts, tubes, shafts, sleeves) are purchased hardware, one item per
 *    cylinder.
 *  - Wood boxes are boards (largest-face profile + through holes); other wood shapes and non-flat metal bodies are
 *    exported as 3D only.
 */
import * as THREE from 'three';
import { csg, meshOf, regionsOf, scoped, circlePts, toVec2, type IndexedMesh, type Pt } from '../csg';
import { extrudeProfile, type Loop } from '../bodies';
import type { PosedPart } from '../recliner';
import { canonicalize } from './outline';
import { materialInfo, type FabCategory, type FabPart, type FlatOutline } from './types';

type V = THREE.Vector3;
export interface HoleSpec { diameter: number; note?: string }
export interface PosedOptions {
  /** Map a model material name to a stock material id. */
  material?: (p: PosedPart) => string;
  /** Hole size for a cylinder `pin` passing through flat part `body` (default: pin Ø + 0.5 mm clearance). */
  holeFor?: (pin: PosedPart, bodyKey: string, bodyParts: PosedPart[]) => HoleSpec | null;
  /** Extra holes (world points + axis) not modelled as parts, e.g. bolt patterns. */
  extraHoles?: { bodyKey: string; at: V; diameter: number; note?: string }[];
  /** Body key → display name override. */
  nameFor?: (bodyKey: string, parts: PosedPart[]) => string;
  /** Primitives that are purchased hardware even inside a body (bolt heads, nuts, gas springs …). */
  hardware?: (p: PosedPart) => boolean;
  /** Body key → hardware spec text. */
  specFor?: (p: PosedPart) => string | undefined;
  maxFlatThickness?: number;
}

const DEFAULT_MATERIALS: Record<string, string> = { steel: 'steel-A36', oak: 'oak', pad: 'foam', leather: 'leather' };
const tol = 0.05;

function frame(p: PosedPart) {
  const q = new THREE.Quaternion(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w);
  const c = new THREE.Vector3(p.position.x, p.position.y, p.position.z);
  const ax = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((v) => v.applyQuaternion(q));
  return { q, c, ax };
}
/** Cylinder axis (three CylinderGeometry: local Y), radius, length. */
const cyl = (p: PosedPart) => { const f = frame(p); return { c: f.c, axis: f.ax[1], r: p.size.x, len: p.size.y }; };

/** Thin axis + thickness + plane offset, or null if the body is not a constant-thickness plate. */
function flatFrame(parts: PosedPart[], maxT: number): { n: V; t: number; d: number } | null {
  const boxes = parts.filter((p) => p.kind === 'box');
  if (!boxes.length) return null;
  const big = boxes.reduce((m, p) => (p.size.x * p.size.y * p.size.z > m.size.x * m.size.y * m.size.z ? p : m));
  const s = [big.size.x, big.size.y, big.size.z];
  const k = s.indexOf(Math.min(...s));
  const n = frame(big).ax[k].clone().normalize();
  const t = s[k];
  if (t > maxT) return null;
  const d = n.dot(frame(big).c);
  for (const p of parts) {
    const f = frame(p);
    if (Math.abs(n.dot(f.c) - d) > tol) return null;
    if (p.kind === 'box') {
      const sz = [p.size.x, p.size.y, p.size.z];
      const j = f.ax.findIndex((a) => Math.abs(Math.abs(a.dot(n)) - 1) < 1e-6);
      if (j < 0 || Math.abs(sz[j] - t) > tol) return null;
    } else {
      const c = cyl(p);
      if (Math.abs(Math.abs(c.axis.dot(n)) - 1) > 1e-6 || Math.abs(c.len - t) > tol) return null;
    }
  }
  return { n, t, d };
}
function basis(n: V): { u: V; v: V } {
  // Side view for X-normal parts: u = +Z (toward the feet), v = +Y (up).
  if (Math.abs(n.x) > 0.9) return { u: new THREE.Vector3(0, 0, 1), v: new THREE.Vector3(0, 1, 0) };
  if (Math.abs(n.y) > 0.9) return { u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, -1) };
  const u = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), n).normalize();
  return { u, v: new THREE.Vector3().crossVectors(n, u).normalize() };
}

/** 2D footprint polygon of a primitive projected along n. */
function footprint(p: PosedPart, n: V, u: V, v: V): Pt[] {
  const f = frame(p);
  const pr = (w: V): Pt => ({ x: w.dot(u), y: w.dot(v) });
  if (p.kind === 'cylinder') { const c = pr(f.c); return circlePts(c.x, c.y, p.size.x, 96); }
  const sz = [p.size.x, p.size.y, p.size.z];
  const inPlane = [0, 1, 2].filter((j) => Math.abs(f.ax[j].dot(n)) < 0.5);
  const [a, b] = inPlane.map((j) => f.ax[j].clone().multiplyScalar(sz[j] / 2));
  return [f.c.clone().sub(a).sub(b), f.c.clone().add(a).sub(b), f.c.clone().add(a).add(b), f.c.clone().sub(a).add(b)].map(pr);
}

/** One primitive as a watertight mesh in world coordinates (three.js frame). */
export function primitiveMesh(p: PosedPart, segments = 32): IndexedMesh {
  const M = csg();
  return scoped((keep) => {
    const f = frame(p);
    const m4 = new THREE.Matrix4().compose(f.c, f.q, new THREE.Vector3(1, 1, 1));
    const base = p.kind === 'box' ? keep(M.Manifold.cube([p.size.x, p.size.y, p.size.z], true)) : keep(keep(M.Manifold.cylinder(p.size.y, p.size.x, p.size.x, segments, true)).rotate([-90, 0, 0]));
    return meshOf(keep(base.transform(m4.elements as unknown as Parameters<typeof base.transform>[0])));
  });
}
function unionMesh(parts: PosedPart[]): IndexedMesh {
  const M = csg();
  return scoped((keep) => {
    const ms = parts.map((p) => {
      const f = frame(p);
      const m4 = new THREE.Matrix4().compose(f.c, f.q, new THREE.Vector3(1, 1, 1));
      const base = p.kind === 'box' ? keep(M.Manifold.cube([p.size.x, p.size.y, p.size.z], true)) : keep(keep(M.Manifold.cylinder(p.size.y, p.size.x, p.size.x, 32, true)).rotate([-90, 0, 0]));
      return keep(base.transform(m4.elements as unknown as Parameters<typeof base.transform>[0]));
    });
    const u = keep(M.Manifold.union(ms));
    const bb = u.boundingBox();
    return meshOf(keep(u.translate([-bb.min[0], -bb.min[1], -bb.min[2]])));
  });
}
/** Cylinder in its own frame: axis along Z, bbox min at the origin. */
function localCylinder(p: PosedPart, segments = 48): IndexedMesh {
  return scoped((keep) => meshOf(keep(csg().Manifold.cylinder(p.size.y, p.size.x, p.size.x, segments, false).translate([p.size.x, p.size.x, 0]))));
}

export function partsFromPosed(all: PosedPart[], opts: PosedOptions = {}): { parts: FabPart[]; warnings: string[] } {
  const warnings: string[] = [];
  const out: FabPart[] = [];
  const matOf = (p: PosedPart) => opts.material?.(p) ?? DEFAULT_MATERIALS[p.material] ?? p.material;
  const bodies = new Map<string, PosedPart[]>();
  for (const p of all) {
    const hw = opts.hardware?.(p) ?? false;
    const k = hw ? `hw:${p.id}` : p.body ?? p.id;
    (bodies.get(k) ?? bodies.set(k, []).get(k)!).push(p);
  }
  const cylinders = all.filter((p) => p.kind === 'cylinder');
  const maxT = opts.maxFlatThickness ?? 25.4;

  for (const [key, parts] of bodies) {
    const material = matOf(parts[0]);
    const mats = new Set(parts.map(matOf));
    const info = materialInfo(material);
    const name = opts.nameFor?.(key, parts) ?? parts.filter((p) => p.kind === 'box').sort((a, b) => b.size.x * b.size.y * b.size.z - a.size.x * a.size.y * a.size.z)[0]?.name ?? parts[0].name;
    const cat: FabCategory = material === 'foam' || material === 'leather' ? 'upholstery' : info.category;
    if (mats.size > 1) warnings.push(`${key}: mixed materials ${[...mats].join('/')} — exported as ${material}`);

    if (cat === 'upholstery') {
      out.push({ name, material, category: 'upholstery', process: 'upholstery', mesh: unionMesh(parts), sources: [key], notes: ['cut/sewn — mesh for reference'] });
      continue;
    }
    // Hardware: metal bodies that are only cylinders → one purchased item per cylinder.
    if (key.startsWith('hw:') || (cat === 'metal' && parts.every((p) => p.kind === 'cylinder'))) {
      for (const p of parts) {
        const c = p.kind === 'cylinder' ? cyl(p) : null;
        const spec = opts.specFor?.(p) ?? (c ? `Ø${(2 * c.r).toFixed(1)} × ${c.len.toFixed(1)} mm` : `${p.size.x.toFixed(1)} × ${p.size.y.toFixed(1)} × ${p.size.z.toFixed(1)} mm`);
        out.push({ name: p.name, material: 'steel', category: 'hardware', process: 'purchased', mesh: c ? localCylinder(p) : unionMesh([p]), sources: [p.id], spec });
      }
      continue;
    }
    /** One flat piece set (a plate, or one plane of a weldment) → flat parts with holes. */
    const flatPieces = (pieceParts: PosedPart[], ff: { n: V; t: number; d: number }, pieceName: string, pieceKey: string, extraNotes: string[] = []) => {
      const parts = pieceParts;
      const name = pieceName;
      const key = pieceKey;
    const { n, t, d } = ff;
    const { u, v } = basis(n);
    const regions = scoped((keep) => {
      const M = csg();
      const cs = keep(M.CrossSection.union(parts.map((p) => keep(new M.CrossSection([toVec2(ccwPts(footprint(p, n, u, v)))], 'Positive')))));
      return regionsOf(cs);
    });
    if (regions.length > 1) warnings.push(`${key}: outline splits into ${regions.length} pieces — exported as separate parts`);
    regions.forEach((reg, ri) => {
      const holes: Loop[] = reg.holes.map((h) => ({ kind: 'poly', pts: h }));
      const notes: string[] = [...extraNotes];
      const lo = d - t / 2, hi = d + t / 2;
      const bodyIds = new Set(parts.map((p) => p.id));
      const seen: { x: number; y: number; r: number }[] = [];
      const addHole = (at: V, dia: number, note?: string, label = '', explicit = false) => {
        const c = { x: at.dot(u), y: at.dot(v) };
        if (!inside(c, reg.outer) || reg.holes.some((h) => inside(c, h))) {
          if (explicit) warnings.push(`${key}: ${label || 'hole'} Ø${dia.toFixed(1)} at (${c.x.toFixed(1)}, ${c.y.toFixed(1)}) falls outside this part — left off`);
          return;
        }
        const dup = seen.find((s) => Math.hypot(s.x - c.x, s.y - c.y) < 0.01);
        const r = Math.max(dia / 2, dup?.r ?? 0);
        const circ = circlePts(c.x, c.y, r, 96);
        if (!circ.every((p) => inside(p, reg.outer)) || reg.holes.some((h) => circ.some((p) => inside(p, h)))) {
          warnings.push(`${key}: Ø${(2 * r).toFixed(1)} hole for ${label || 'a pin'} would break out of the profile — left off the DXF (model clash?)`);
          return;
        }
        if (dup) dup.r = r;
        else seen.push({ ...c, r });
        if (note && !notes.includes(note)) notes.push(note);
      };
      for (const pin of cylinders) {
        if (bodyIds.has(pin.id)) continue;
        const c = cyl(pin);
        if (Math.abs(Math.abs(c.axis.dot(n)) - 1) > 1e-6) continue;
        const pc = n.dot(c.c), p0 = pc - c.len / 2, p1 = pc + c.len / 2;
        const overlap = Math.min(hi, p1) - Math.max(lo, p0);
        const needThrough = cat === 'wood';
        if (needThrough ? !(p0 <= lo + tol && p1 >= hi - tol) : overlap < 0.5) continue;
        const spec = opts.holeFor?.(pin, key, parts) ?? { diameter: 2 * c.r + 0.5, note: 'holes = pin Ø + 0.5 mm clearance' };
        if (spec) addHole(c.c, spec.diameter, spec.note, pin.name);
      }
      for (const x of opts.extraHoles ?? []) if (x.bodyKey === key) addHole(x.at, x.diameter, x.note, 'bolt hole', true);
      for (const s of seen) holes.push({ kind: 'circle', cx: s.x, cy: s.y, r: s.r });
      const flat = canonicalize({ outer: { kind: 'poly', pts: simplify(reg.outer) }, holes: holes.map((h) => (h.kind === 'poly' ? { kind: 'poly', pts: simplify(h.pts) } : h)) as Loop[] });
      const process = cat === 'wood' ? 'wood' : t > 12.7 ? 'waterjet' : info.flatProcess;
      out.push({
        name: regions.length > 1 ? `${name} (${String.fromCharCode(97 + ri)})` : name,
        material, category: cat, thickness: t, flat, mesh: extrudeFlat(flat, t), process,
        sources: [key + (regions.length > 1 ? `#${ri}` : '')], notes,
      });
    });
    };
    const ff = flatFrame(parts, cat === 'wood' ? 1e9 : maxT);
    const isWoodBoard = cat === 'wood' && parts.length === 1 && parts[0].kind === 'box';
    if (ff && (cat !== 'wood' || isWoodBoard)) {
      flatPieces(parts, ff, name, key);
      continue;
    }
    // Metal weldment: split into flat pieces (one per plate plane), loose cylinders as stock; plus a 3D reference of the whole.
    if (cat === 'metal') {
      let rest = [...parts];
      let k = 0;
      const boxes = () => rest.filter((p) => p.kind === 'box').sort((a, b) => b.size.x * b.size.y * b.size.z - a.size.x * a.size.y * a.size.z);
      while (boxes().length) {
        const seed = boxes()[0];
        const f0 = flatFrame([seed], maxT);
        if (!f0) {
          out.push({ name: `${name} – bar ${seed.name}`, material, category: cat, process: 'cnc', mesh: unionMesh([seed]), sources: [`${key}/${seed.id}`], notes: [`piece of weldment ${name}; thicker than ${maxT} mm — saw/mill from bar`] });
          rest = rest.filter((p) => p !== seed);
          continue;
        }
        const members = rest.filter((p) => flatFrame([seed, p], maxT) && Math.abs(f0.n.dot(frame(p).c) - f0.d) < tol);
        k++;
        flatPieces(members, f0, `${name} – plate`, `${key}/p${k}`, [`weld into ${name}`]);
        rest = rest.filter((p) => !members.includes(p));
      }
      for (const p of rest) {
        const c = cyl(p);
        out.push({ name: p.name, material, category: 'metal', process: 'cnc', mesh: localCylinder(p), sources: [`${key}/${p.id}`], notes: [`round stock Ø${(2 * c.r).toFixed(1)} × ${c.len.toFixed(1)} — weld into ${name}`] });
      }
      out.push({ name: `${name} (weldment, reference)`, material, category: cat, process: 'weld', mesh: unionMesh(parts), sources: [key], notes: [`assembly reference: weld up from the ${k} “${name} – plate” piece(s) and any round stock listed for it; not a separate cut part`] });
      continue;
    }
    // Everything else: 3D only (weldments, turned/shaped wood, multi-piece bodies).
    out.push({ name, material, category: cat, process: cat === 'wood' ? 'wood' : 'cnc', mesh: parts.length === 1 && parts[0].kind === 'cylinder' ? localCylinder(parts[0]) : unionMesh(parts), sources: [key], notes: [parts.length === 1 && parts[0].kind === 'cylinder' ? 'turned part' : 'not a flat profile — 3D files only'] });
  }
  return { parts: out, warnings };
}

export function extrudeFlat(flat: FlatOutline, t: number): IndexedMesh {
  return extrudeProfile([flat], t, 96);
}

function ccwPts(p: Pt[]): Pt[] {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j].x * p[i].y - p[i].x * p[j].y;
  return a < 0 ? [...p].reverse() : p;
}
function inside(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
/** Drop near-duplicate and collinear vertices produced by the 2D union (keeps the profile exact to 1 µm). */
export function simplify(pts: Pt[]): Pt[] {
  let p = pts.filter((q, i) => { const r = pts[(i + 1) % pts.length]; return Math.hypot(r.x - q.x, r.y - q.y) > 1e-3; });
  let changed = true;
  while (changed && p.length > 3) {
    changed = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const cr = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L > 0 && Math.abs(cr) / L < 1e-3) { p = p.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return p;
}

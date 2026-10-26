/**
 * Render-only sculpting for the paneled variant (rev 7-P). A part's `deco` describes extruded-profile pieces that are
 * drawn INSIDE the part's box envelope; collision always uses the envelope box (conservative). Rev 7 parts never carry
 * `deco`, so their geometry is unchanged.
 */
import * as THREE from 'three';
import type { PosedPart } from './recliner';

export type UV = [number, number];
export interface DecoEnd { su?: number; sv?: number; du?: number; dv?: number }
export interface DecoPiece {
  /** Extrusion axis in the part's local frame. Profile (u, v): axis x → (y, z); y → (x, z); z → (x, y). */
  axis: 'x' | 'y' | 'z';
  profile: UV[];
  holes?: UV[][];
  /** Extent along the axis in local mm (default: the whole envelope). */
  from?: number;
  to?: number;
  /** Affine (scale then shift) of the profile at the `from` end and the `to` end — tapers. */
  end0?: DecoEnd;
  end1?: DecoEnd;
}
export type DecoLook = 'slate' | 'copper' | 'ply' | 'oak' | 'brass' | 'brush';
export interface Deco { pieces: DecoPiece[]; look?: DecoLook }
export type DecoPart = PosedPart & { deco?: Deco; collide?: boolean; render?: boolean };

const ccw = (p: UV[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0; } return a > 0; };
const orient = (p: UV[], wantCcw: boolean) => (ccw(p) === wantCcw ? p : [...p].reverse());

function pieceGeometry(size: { x: number; y: number; z: number }, pc: DecoPiece): { pos: number[]; idx: number[] } {
  const L = pc.axis === 'x' ? size.x : pc.axis === 'y' ? size.y : size.z;
  const a0 = pc.from ?? -L / 2, a1 = pc.to ?? L / 2;
  const outer = orient(pc.profile, true), holes = (pc.holes ?? []).map((h) => orient(h, false));
  const tf = (uv: UV, e?: DecoEnd): UV => [uv[0] * (e?.su ?? 1) + (e?.du ?? 0), uv[1] * (e?.sv ?? 1) + (e?.dv ?? 0)];
  const P = (uv: UV, a: number): number[] => (pc.axis === 'x' ? [a, uv[0], uv[1]] : pc.axis === 'y' ? [uv[0], a, uv[1]] : [uv[0], uv[1], a]);
  const pos: number[] = [], idx: number[] = [];
  const rings = [outer, ...holes];
  const flat = rings.flat();
  // caps
  const tris = THREE.ShapeUtils.triangulateShape(outer.map(([u, v]) => new THREE.Vector2(u, v)), holes.map((h) => h.map(([u, v]) => new THREE.Vector2(u, v))));
  // handedness: (u, v, axis) is right-handed for x and z axes, left-handed for y → flip winding for y
  const flip = pc.axis === 'y';
  const base0 = pos.length / 3; for (const uv of flat) pos.push(...P(tf(uv, pc.end0), a0));
  const base1 = pos.length / 3; for (const uv of flat) pos.push(...P(tf(uv, pc.end1), a1));
  for (const [a, b, c] of tris) {
    if (!flip) { idx.push(base0 + a, base0 + c, base0 + b); idx.push(base1 + a, base1 + b, base1 + c); }
    else { idx.push(base0 + a, base0 + b, base0 + c); idx.push(base1 + a, base1 + c, base1 + b); }
  }
  // walls (separate vertices per quad for flat shading)
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const b = pos.length / 3;
    pos.push(...P(tf(p, pc.end0), a0), ...P(tf(q, pc.end0), a0), ...P(tf(q, pc.end1), a1), ...P(tf(p, pc.end1), a1));
    if (!flip) idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  return { pos, idx };
}

export function decoGeometry(part: DecoPart): THREE.BufferGeometry {
  const all: number[] = [], allIdx: number[] = [];
  for (const pc of part.deco!.pieces) {
    const { pos, idx } = pieceGeometry(part.size, pc);
    const off = all.length / 3;
    all.push(...pos); allIdx.push(...idx.map((i) => i + off));
  }
  // un-index so normals are per face (crisp chamfers)
  const flatPos = new Float32Array(allIdx.length * 3);
  allIdx.forEach((v, i) => { flatPos[3 * i] = all[3 * v]; flatPos[3 * i + 1] = all[3 * v + 1]; flatPos[3 * i + 2] = all[3 * v + 2]; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(flatPos, 3));
  g.computeVertexNormals();
  return g;
}

/** Every rendered vertex must lie inside the part's envelope (so clearance on the envelope is conservative). */
export function decoInsideEnvelope(part: DecoPart, tol = 1e-6): { ok: boolean; worst: number } {
  const g = decoGeometry(part), a = g.getAttribute('position');
  const h = [part.size.x / 2, part.size.y / 2, part.size.z / 2];
  let worst = 0;
  for (let i = 0; i < a.count; i++) worst = Math.max(worst, Math.abs(a.getX(i)) - h[0], Math.abs(a.getY(i)) - h[1], Math.abs(a.getZ(i)) - h[2]);
  return { ok: worst <= tol, worst };
}

// ——— profile helpers ———
/** Rectangle w × h centred, with corner chamfers c (c = 0 → plain). */
export function chamferRect(w: number, h: number, c: number): UV[] {
  const x = w / 2, y = h / 2;
  if (c <= 0) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  return [[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]];
}
/** Rectangle with rounded corners of radius r (n segments per corner). */
export function roundRect(w: number, h: number, r: number, n = 6): UV[] {
  const x = w / 2 - r, y = h / 2 - r, out: UV[] = [];
  const corner = (cx: number, cy: number, a0: number) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * (Math.PI / 2); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  corner(x, -y, -Math.PI / 2); corner(x, y, 0); corner(-x, y, Math.PI / 2); corner(-x, -y, Math.PI);
  return out;
}

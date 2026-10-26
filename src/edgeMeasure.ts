/** Declared edge profiles measured on a drawn geometry (part frame): shared by scripts/dim-audit.mts (the builder's
 * mesh) and the page (devSnap: the geometry the viewport actually draws). */
import * as THREE from 'three';
import type { PartDef } from './importFormat/types';
import { extrusionCapEdges, extrusionEdgeCaps, partQuaternion } from './parts3d';

/** the outline vertex each world side's edge profile is measured at: per cap, per named side facing a profiled vertex
 * (a band corner's ends and inner arc face no side), the outermost profiled vertex along that side */
export function extrusionEdgeSites(p: Extract<PartDef, { kind: 'extrusion' }>): { cap: 1 | -1; name: string; u: THREE.Vector3; at: [number, number]; size: number; type: string }[] {
  const q = partQuaternion(p), dirs: [string, THREE.Vector3][] = [];
  for (const v of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0)]) {
    const w = v.clone().applyQuaternion(q), k = [w.x, w.y, w.z].map(Math.abs), a = k.indexOf(Math.max(...k)), c = [w.x, w.y, w.z][a];
    dirs.push([a === 0 ? (c > 0 ? 'right' : 'left') : a === 1 ? (c > 0 ? 'top' : 'bottom') : c > 0 ? 'front' : 'back', v]);
  }
  const out: ReturnType<typeof extrusionEdgeSites> = [];
  for (const cap of [1, -1] as const) {
    const ce = extrusionCapEdges(p, cap); if (!ce) continue;
    const e = (p.edges ?? []).find((x) => extrusionEdgeCaps(p, x).some((c) => c.cap === cap))!;
    for (const [name, u] of dirs) {
      let best = -1, bt = -Infinity;
      ce.O.forEach((o, i) => { if (!ce.picked[i]) return; const d = ce.dir[i], l = Math.hypot(d[0], d[1]) || 1; if ((d[0] * u.x + d[1] * u.y) / l < 0.7) return; const t = o[0] * u.x + o[1] * u.y; if (t > bt) { bt = t; best = i; } });
      if (best >= 0) out.push({ cap, name, u, at: ce.O[best], size: ce.size, type: e.type });
    }
  }
  return out;
}
/** declared extrusion cap-edge profiles, measured on the drawn (CSG) mesh in the part frame, per named side u at its
 * site (extrusionEdgeSites): horizontal inset = the outline's extent there − the cap face's extent; vertical = how far
 * from the cap the outline's outermost vertices there stop. Both equal the declared size for a roundover or a 45° chamfer. */
export function measureExtrusionEdgesOn(p: Extract<PartDef, { kind: 'extrusion' }>, g: THREE.BufferGeometry): [string, number, number][] {
  const pos = g.getAttribute('position'), d = p.dimensions.depth, out: [string, number, number][] = [];
  for (const { cap, name, u, at, size, type } of extrusionEdgeSites(p)) {
    const zc = (cap * d) / 2, F = at[0] * u.x + at[1] * u.y, rad = size * 1.5 + 0.5;
    let capExt = -Infinity, near = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.hypot(x - at[0], y - at[1]) > rad) continue;
      const t = x * u.x + y * u.y;
      if (Math.abs(z - zc) < 1e-3) capExt = Math.max(capExt, t);
      if (t > F - 1e-3) near = Math.min(near, cap * (zc - z));
    }
    out.push([`edge ${type} ${name} (cap ${cap > 0 ? 'z+' : 'z-'}) inset`, size, F - capExt], [`edge ${type} ${name} (cap ${cap > 0 ? 'z+' : 'z-'}) drop`, size, near]);
  }
  return out;
}

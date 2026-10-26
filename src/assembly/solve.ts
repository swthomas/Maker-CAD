/** Assembly kinematics: joints form a tree hanging off grounded / free instances; each child is posed from its
 * parent, keeping its as-placed offset at drive value 0. Pure (three.js maths only). */
import * as THREE from 'three';
import type { Assembly, Axis, Joint, Vec3 } from './types';

export interface Pose { id: string; matrix: THREE.Matrix4 }
export interface SolveOut { poses: Map<string, THREE.Matrix4>; issues: { joint?: string; instance?: string; message: string }[]; values: Map<string, number> }

const AX: Record<Axis, THREE.Vector3> = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
const D = Math.PI / 180;

export function placement(pos: Vec3, rot: Vec3): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * D, rot[1] * D, rot[2] * D, 'XYZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, new THREE.Vector3(1, 1, 1));
}
/** Clamp a drive value to the joint's limits. */
export function clampValue(j: Joint, v = j.value): number {
  if (j.type === 'rigid') return 0;
  let x = v;
  if (j.min != null && x < j.min) x = j.min;
  if (j.max != null && x > j.max) x = j.max;
  return x;
}
/** Motion of the joint in the parent frame: about / along `axis` through `origin`. */
export function jointMotion(j: Joint, value: number): THREE.Matrix4 {
  const o = new THREE.Vector3(...j.origin);
  if (j.type === 'revolute') {
    const r = new THREE.Matrix4().makeRotationAxis(AX[j.axis], value * D);
    return new THREE.Matrix4().makeTranslation(o.x, o.y, o.z).multiply(r).multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z));
  }
  if (j.type === 'slider') { const t = AX[j.axis].clone().multiplyScalar(value); return new THREE.Matrix4().makeTranslation(t.x, t.y, t.z); }
  return new THREE.Matrix4();
}

/** World matrices for every instance. `override` sets joint values (e.g. during a sweep) without editing the model. */
export function solveAssembly(a: Assembly, override: Record<string, number> = {}): SolveOut {
  const issues: SolveOut['issues'] = [];
  const place = new Map(a.instances.map((i) => [i.id, placement(i.pos, i.rot)]));
  const byChild = new Map<string, Joint>();
  const values = new Map<string, number>();
  for (const j of a.joints) {
    if (!place.has(j.parent) || !place.has(j.child)) { issues.push({ joint: j.id, message: `${j.name}: one of its instances was deleted.` }); continue; }
    if (j.parent === j.child) { issues.push({ joint: j.id, message: `${j.name}: a joint needs two different instances.` }); continue; }
    if (a.instances.find((i) => i.id === j.child)?.grounded) { issues.push({ joint: j.id, message: `${j.name}: ${a.instances.find((i) => i.id === j.child)!.name} is grounded, so it can’t move — unground it or swap parent and child.` }); continue; }
    if (byChild.has(j.child)) { issues.push({ joint: j.id, message: `${j.name}: ${a.instances.find((i) => i.id === j.child)?.name} is already moved by ${byChild.get(j.child)!.name}; one joint per moving part (ignored).` }); continue; }
    const raw = override[j.id] ?? j.value;
    const v = clampValue(j, raw);
    values.set(j.id, v);
    byChild.set(j.child, j);
  }
  const poses = new Map<string, THREE.Matrix4>();
  const visiting = new Set<string>();
  const pose = (id: string): THREE.Matrix4 => {
    const hit = poses.get(id);
    if (hit) return hit;
    const j = byChild.get(id);
    let m: THREE.Matrix4;
    if (!j) m = place.get(id)!.clone();
    else if (visiting.has(id)) { issues.push({ joint: j.id, message: `${j.name}: joints form a loop; loops aren’t solved yet (ignored).` }); m = place.get(id)!.clone(); }
    else {
      visiting.add(id);
      const pw = pose(j.parent);
      const pp = place.get(j.parent)!;
      // child world = parentWorld · motion · (parentPlace⁻¹ · childPlace)
      const rel = pp.clone().invert().multiply(place.get(id)!);
      m = pw.clone().multiply(jointMotion(j, values.get(j.id)!)).multiply(rel);
      visiting.delete(id);
    }
    poses.set(id, m);
    return m;
  };
  for (const i of a.instances) pose(i.id);
  return { poses, issues, values };
}

/** Exploded view: push every instance away from the assembly centre by `factor` × its offset (0 = assembled). */
export function explodePoses(poses: Map<string, THREE.Matrix4>, centres: Map<string, THREE.Vector3>, factor: number): Map<string, THREE.Matrix4> {
  if (!factor) return poses;
  const world = [...centres].map(([id, c]) => [id, c.clone().applyMatrix4(poses.get(id) ?? new THREE.Matrix4())] as const);
  const mid = world.reduce((s, [, c]) => s.add(c), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, world.length));
  const out = new Map<string, THREE.Matrix4>();
  for (const [id, c] of world) {
    const d = c.clone().sub(mid).multiplyScalar(factor);
    out.set(id, new THREE.Matrix4().makeTranslation(d.x, d.y, d.z).multiply(poses.get(id)!));
  }
  return out;
}

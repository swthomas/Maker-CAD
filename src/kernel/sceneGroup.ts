/** Kernel output → three.js objects. Kept apart from the WebGL view so tests can check the scene graph headlessly. */
import * as THREE from 'three';
import { SKETCH_ORIGIN_3D } from '../exportMesh';
import type { BodyMesh, KernelOut } from './mesh';

/** Kernel coordinates (sketch XY, +Z extrude) → scene (Y-up, sketch +Y → −Z, sketch origin at SKETCH_ORIGIN_3D). */
export function kernelRootTransform(g: THREE.Object3D): void {
  g.rotation.set(-Math.PI / 2, 0, 0);
  g.position.set(SKETCH_ORIGIN_3D.x, 0, SKETCH_ORIGIN_3D.z);
}

/** Fill `root` with one mesh (+ B-rep edge lines) per body and dashed rings for cosmetic threads. */
export function fillKernelGroup(root: THREE.Object3D, out: KernelOut | null): void {
  while (root.children.length) {
    const c = root.children[0];
    root.remove(c);
    c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
  }
  if (!out) return;
  const colors = [0x7d9cb8, 0xb8946a, 0x8fb07d, 0xb07d9c, 0x9c9cb8];
  out.bodies.forEach((b: BodyMesh, i) => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(b.normal, 3));
    geom.setIndex(new THREE.BufferAttribute(b.index, 1));
    geom.computeBoundingBox(); geom.computeBoundingSphere();
    const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: colors[i % colors.length], metalness: 0.12, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    mesh.name = b.name;
    mesh.userData.body = b.id;
    mesh.userData.bodyMesh = b; // for 3D picking (Measure)
    mesh.renderOrder = 1;
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(b.edges, 3));
    mesh.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x1b2026 })));
    root.add(mesh);
  });
  for (const n of out.notes) {
    if (!n.thread) continue;
    const { x, y, z, r, depth } = n.thread;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; pts.push(new THREE.Vector3(x + r * Math.cos(a), y + r * Math.sin(a), z + 0.05)); }
    const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffd166, dashSize: 0.8, gapSize: 0.6 }));
    ring.computeLineDistances();
    ring.userData.thread = true;
    const bottom = ring.clone(); bottom.position.z = -depth;
    root.add(ring, bottom);
  }
}

/** World-space box of the kernel bodies (meshes only), or null when there are none. */
export function kernelBox(root: THREE.Object3D): THREE.Box3 | null {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  for (const c of root.children) if ((c as THREE.Mesh).isMesh) box.expandByObject(c);
  return box.isEmpty() ? null : box;
}

/** Assembly instances: one mesh per instance, sharing its component body's geometry, posed by `poses`
 * (kernel frame); instances in `clashing` are tinted red. */
export function fillAssemblyGroup(root: THREE.Object3D, out: KernelOut | null, inst: { id: string; name: string; body: string }[], poses: Map<string, THREE.Matrix4>, clashing: Set<string> = new Set()): void {
  while (root.children.length) {
    const c = root.children[0];
    root.remove(c);
    c.traverse((o) => { const m = o as THREE.Mesh; if (!m.userData.sharedGeom) m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
  }
  if (!out) return;
  const geoms = new Map<string, { g: THREE.BufferGeometry; e: THREE.BufferGeometry }>();
  const colors = [0x9cb87d, 0xb8946a, 0x7d9cb8, 0xb07d9c, 0x9c9cb8, 0xc9b26a];
  inst.forEach((i, k) => {
    const b = out.bodies.find((x) => x.id === i.body);
    const pose = poses.get(i.id);
    if (!b || !pose) return;
    let ge = geoms.get(b.id);
    if (!ge) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(b.normal, 3));
      g.setIndex(new THREE.BufferAttribute(b.index, 1));
      const e = new THREE.BufferGeometry();
      e.setAttribute('position', new THREE.BufferAttribute(b.edges, 3));
      ge = { g, e }; geoms.set(b.id, ge);
    }
    const hit = clashing.has(i.id);
    const mesh = new THREE.Mesh(ge.g, new THREE.MeshStandardMaterial({ color: hit ? 0xe0574a : colors[k % colors.length], emissive: hit ? 0x401010 : 0x000000, metalness: 0.12, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    mesh.name = i.name; mesh.userData.instance = i.id; mesh.userData.sharedGeom = true; mesh.userData.clash = hit; mesh.userData.bodyMesh = b;
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(pose);
    const lines = new THREE.LineSegments(ge.e, new THREE.LineBasicMaterial({ color: 0x1b2026 }));
    lines.userData.sharedGeom = true;
    mesh.add(lines);
    root.add(mesh);
  });
}

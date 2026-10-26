/** Inspection overlays → three.js (kept apart from the WebGL view so tests can check them headlessly): the capped
 * section, the section plane, measure markers / picked-item highlight, centre of gravity, bounding box and the
 * interference solids. Everything is in the kernel frame (put the group under a kernelRootTransform). */
import * as THREE from 'three';
import type { V3 } from './measure';
import type { SectionMesh, SectionPlane } from './section';
import { axisVec } from './section';

export interface InspectOverlay {
  points?: V3[]; segments?: [V3, V3][];
  /** Picked items: a face (triangle soup) or an edge (polyline). */
  highlight?: { tri?: V3[]; pts?: V3[] }[];
  cog?: V3 | null; box?: number[] | null;
  clash?: { position: Float32Array; index: Uint32Array }[];
}
const clear = (root: THREE.Object3D) => {
  while (root.children.length) { const c = root.children[0]; root.remove(c); c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); }); }
};
/** Drawn through the model on purpose (dimension lines, CoG, clash solids: things inside or behind bodies). */
const ontop = <T extends THREE.Material>(m: T): T => { m.depthTest = false; m.depthWrite = false; m.transparent = true; return m; };
/** Depth-tested and pulled slightly towards the camera so it sits on the picked surface without z-fighting — the
 * highlight of a face on the far side no longer shows through the body. */
const onsurface = <T extends THREE.Material>(m: T): T => { m.depthTest = true; m.depthWrite = false; m.transparent = true; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; return m; };

export const CAP_COLOR = 0xf2864a;
/** Section bodies: cut faces (caps) in orange, the rest in the body colour; plus a translucent plane quad. */
export function fillSectionGroup(root: THREE.Object3D, meshes: SectionMesh[] | null, plane: SectionPlane | null, box: number[] | null): void {
  clear(root);
  if (!meshes || !plane) return;
  const colors = [0x7d9cb8, 0xb8946a, 0x8fb07d, 0xb07d9c, 0x9c9cb8];
  meshes.forEach((s, i) => {
    if (!s.index.length) return;
    const pos = new Float32Array(s.index.length * 3), col = new Float32Array(s.index.length * 3);
    const body = new THREE.Color(colors[i % colors.length]), cap = new THREE.Color(CAP_COLOR);
    for (let t = 0; t < s.index.length; t++) {
      const v = s.index[t] * 3, c = s.cap[Math.floor(t / 3)] ? cap : body;
      pos.set([s.position[v], s.position[v + 1], s.position[v + 2]], t * 3); col.set([c.r, c.g, c.b], t * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide }));
    m.name = `section:${s.id}`; m.userData.section = s.id; m.userData.capTris = s.cap.reduce((n, c) => n + c, 0);
    root.add(m);
  });
  if (box) {
    const k = axisVec(plane.axis).indexOf(1), pad = 0.08;
    const size = [box[3] - box[0], box[4] - box[1], box[5] - box[2]].map((d) => d * (1 + 2 * pad) + 10);
    const centre = [0, 1, 2].map((j) => (box[j] + box[j + 3]) / 2);
    centre[k] = plane.offset;
    const dims = [0, 1, 2].filter((j) => j !== k);
    const g = new THREE.PlaneGeometry(size[dims[0]], size[dims[1]]);
    const q = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: CAP_COLOR, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    // PlaneGeometry lies in XY: rotate so its normal is the section axis
    if (k === 0) q.rotation.y = Math.PI / 2; else if (k === 1) q.rotation.x = Math.PI / 2;
    q.position.set(centre[0], centre[1], centre[2]);
    q.name = 'section-plane'; q.renderOrder = 5;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: CAP_COLOR }));
    q.add(edge);
    root.add(q);
  }
}

/** Measure markers, highlight, CoG marker (sphere + axes), dashed bounding box, red interference solids. `scale` is
 * the model size (mm) so markers stay visible at any zoom range. */
export function fillOverlayGroup(root: THREE.Object3D, o: InspectOverlay, scale: number): void {
  clear(root);
  const r = Math.max(0.6, scale * 0.012);
  for (const h of o.highlight ?? []) {
    if (h.tri?.length) {
      const g = new THREE.BufferGeometry().setFromPoints(h.tri.map((p) => new THREE.Vector3(...p)));
      const m = new THREE.Mesh(g, onsurface(new THREE.MeshBasicMaterial({ color: 0x4aa3ff, opacity: 0.5, side: THREE.DoubleSide })));
      m.renderOrder = 10; m.name = 'pick-face'; root.add(m);
    }
    if (h.pts?.length) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(h.pts.map((p) => new THREE.Vector3(...p))), onsurface(new THREE.LineBasicMaterial({ color: 0x4aa3ff })));
      l.renderOrder = 11; l.name = 'pick-edge'; root.add(l);
    }
  }
  for (const p of o.points ?? []) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(r * 0.6, 12, 8), ontop(new THREE.MeshBasicMaterial({ color: 0xffd166 })));
    s.position.set(...p); s.renderOrder = 12; s.name = 'measure-point'; root.add(s);
  }
  if (o.segments?.length) {
    const g = new THREE.BufferGeometry().setFromPoints(o.segments.flat().map((p) => new THREE.Vector3(...p)));
    const l = new THREE.LineSegments(g, ontop(new THREE.LineDashedMaterial({ color: 0xffd166, dashSize: r * 2, gapSize: r })));
    l.computeLineDistances(); l.renderOrder = 12; l.name = 'measure-line'; root.add(l);
  }
  if (o.cog) {
    const g = new THREE.Group(); g.name = 'cog';
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), ontop(new THREE.MeshBasicMaterial({ color: 0xff4fa3, opacity: 0.85 })));
    g.add(s);
    const L = r * 5, ax = new THREE.BufferGeometry().setFromPoints([[-L, 0, 0], [L, 0, 0], [0, -L, 0], [0, L, 0], [0, 0, -L], [0, 0, L]].map((p) => new THREE.Vector3(...p)));
    g.add(new THREE.LineSegments(ax, ontop(new THREE.LineBasicMaterial({ color: 0xff4fa3 }))));
    g.position.set(...o.cog); g.renderOrder = 13; root.add(g);
  }
  if (o.box) {
    const b = new THREE.Box3(new THREE.Vector3(o.box[0], o.box[1], o.box[2]), new THREE.Vector3(o.box[3], o.box[4], o.box[5]));
    const h = new THREE.Box3Helper(b, 0x9fe0b0); h.name = 'bbox'; root.add(h);
  }
  for (const c of o.clash ?? []) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(c.position, 3)); g.setIndex(new THREE.BufferAttribute(c.index, 1)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, ontop(new THREE.MeshBasicMaterial({ color: 0xff3b30, opacity: 0.75 })));
    m.renderOrder = 9; m.name = 'clash-solid'; root.add(m);
  }
}

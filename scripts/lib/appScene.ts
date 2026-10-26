/**
 * A node-side copy of the 3D view's imported-parts scene (ExtrudeView.buildParts) for the clip-plane tests: each part's
 * viewGeometry (pockets / drawn edge profiles cut when the CSG engine is up) placed with partMatrix, groups of ≥ 4
 * identical parts as one InstancedMesh (INSTANCE_MIN), the parts' edge lines as one LineSegments, under a partsRoot,
 * plus the view's floor grid (sceneClip.makeGrid). Materials are irrelevant to the clip planes and left out. Looks'
 * rounded box edges stay inside the sharp box, so the bounds and oriented boxes are the app's.
 */
import * as THREE from 'three';
import { csgReady } from '../../src/csg';
import { hasDrawnEdges, partMatrix, viewGeometry } from '../../src/parts3d';
import { makeGrid } from '../../src/sceneClip';
import type { PartDef } from '../../src/importFormat/types';

export const INSTANCE_MIN = 4; // = extrudeView.ts INSTANCE_MIN
/** = extrudeView.ts geometryKey (that module needs the DOM) */
const geometryKey = (p: PartDef): string => (p.kind === 'extrusion' ? `e|${p.dimensions.depth}|${JSON.stringify(p.profile.outer)}|${JSON.stringify(p.profile.holes ?? [])}` : `${p.kind}|${JSON.stringify(p.dimensions)}`);
export type AppScene = { scene: THREE.Scene; partsRoot: THREE.Group; grid: THREE.GridHelper; meshes: { mesh: THREE.Mesh; ids: string[] }[] };

export function appScene(parts: PartDef[]): AppScene {
  const scene = new THREE.Scene(), partsRoot = new THREE.Group(), grid = makeGrid();
  scene.add(grid, partsRoot);
  const groups = new Map<string, PartDef[]>();
  for (const p of parts) {
    const k = `${geometryKey(p)}${p.ext?.recess?.length ? JSON.stringify(p.ext.recess) : ''}${hasDrawnEdges(p) ? JSON.stringify(p.edges) : ''}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const meshes: AppScene['meshes'] = [], edgePos: number[] = [], v = new THREE.Vector3();
  const pocketed = csgReady() ? new Set(parts.filter((p) => p.ext?.recess?.length).map((p) => p.id)) : new Set<string>();
  for (const g of groups.values()) {
    const geo = viewGeometry(g[0], { pockets: pocketed.has(g[0].id), edges: csgReady() && hasDrawnEdges(g[0]) });
    geo.computeBoundingBox();
    if (g.length >= INSTANCE_MIN) {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), g.length);
      g.forEach((p, i) => im.setMatrixAt(i, partMatrix(p)));
      partsRoot.add(im); meshes.push({ mesh: im, ids: g.map((p) => p.id) });
    } else for (const p of g) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
      m.matrixAutoUpdate = false; m.matrix.copy(partMatrix(p));
      partsRoot.add(m); meshes.push({ mesh: m, ids: [p.id] });
    }
    const ep = new THREE.EdgesGeometry(geo, 25).getAttribute('position');
    for (const p of g) { const m4 = partMatrix(p); for (let k = 0; k < ep.count; k++) { v.fromBufferAttribute(ep, k).applyMatrix4(m4); edgePos.push(v.x, v.y, v.z); } }
  }
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
  partsRoot.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial()));
  scene.updateMatrixWorld(true);
  return { scene, partsRoot, grid, meshes };
}

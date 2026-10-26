/** Evaluated sketch bodies for the 3D view and the scene exports (memoised on the document). */
import * as THREE from 'three';
import { csgReady, soup } from './csg';
import { evaluateBodies, sketchToWorld, type Body } from './bodies';
import type { ExportItem } from './exportMesh';
import type { DocumentState } from './types';

let key = '';
let cache: Body[] = [];

/** Bodies for this document, or null while the CSG engine is still loading. */
export function bodiesFor(state: DocumentState): Body[] | null {
  if (!csgReady()) return null;
  const k = JSON.stringify([state.shapes, state.solids]);
  if (k !== key) { cache = evaluateBodies(state); key = k; }
  return cache;
}

/** World-space (three.js, Y up) geometry of a body: flat-shaded triangle soup. */
export function bodyGeometry(b: Body): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(soup(b.mesh, sketchToWorld), 3));
  g.computeVertexNormals();
  return g;
}

export function bodyExportItems(bodies: Body[]): ExportItem[] {
  return bodies.map((b) => ({ name: b.id, geometry: bodyGeometry(b), matrix: new THREE.Matrix4() }));
}

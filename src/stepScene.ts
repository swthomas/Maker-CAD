/** Scene → STEP: sketch bodies (with holes/cuts) + the posed recliner primitives, Z up like the STL. */
import type { IndexedMesh } from './csg';
import type { Body } from './bodies';
import { sketchToWorld } from './bodies';
import { primitiveMesh } from './fab/fromPosed';
import type { PosedPart } from './recliner';
import { toSTEP, type StepSolid } from './step';
import { partMesh } from './parts3d';
import type { Part3D } from './types';

const zUp = (m: IndexedMesh, map?: (x: number, y: number, z: number) => [number, number, number]): IndexedMesh => {
  const p = new Float32Array(m.positions.length);
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = map ? map(m.positions[i], m.positions[i + 1], m.positions[i + 2]) : [m.positions[i], m.positions[i + 1], m.positions[i + 2]];
    p[i] = x; p[i + 1] = -z; p[i + 2] = y; // three.js Y-up → Z-up (proper rotation, keeps winding)
  }
  return { positions: p, indices: m.indices };
};

export function sceneStepSolids(bodies: Body[], chair: PosedPart[] | null, parts: Part3D[] = []): StepSolid[] {
  const out: StepSolid[] = bodies.map((b) => ({ name: b.id, mesh: zUp(b.mesh, sketchToWorld) }));
  for (const p of parts) out.push({ name: p.name || p.id, mesh: zUp(partMesh(p)) });
  for (const p of chair ?? []) out.push({ name: p.id, mesh: zUp(primitiveMesh(p, 24)) });
  return out;
}

export function sceneSTEP(bodies: Body[], chair: PosedPart[] | null, name = 'maker-cad-scene', parts: Part3D[] = []): { text: string; solids: number } {
  const solids = sceneStepSolids(bodies, chair, parts);
  return { text: toSTEP(solids, { product: name, fileName: `${name}.step` }), solids: solids.length };
}

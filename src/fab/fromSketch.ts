/** Sketch-extruded bodies → FabParts. A body with only through-holes / through-cuts is a flat part using its sketch profile. */
import { meshBBox, type IndexedMesh } from '../csg';
import { evaluateBodies, type Body } from '../bodies';
import type { DocumentState } from '../types';
import { canonicalize } from './outline';
import { extrudeFlat } from './fromPosed';
import { materialInfo, type FabPart } from './types';

function toOrigin(m: IndexedMesh): IndexedMesh {
  const b = meshBBox(m);
  const p = new Float32Array(m.positions.length);
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) p[i + k] = m.positions[i + k] - b.min[k];
  return { positions: p, indices: m.indices };
}

export function bodyName(b: Body): string {
  const s = b.solid;
  const kind = materialInfo(s.material).category === 'wood' ? 'board' : 'plate';
  const base = s.kind === 'cylinder' ? `disc Ø${+s.width.toFixed(1)}` : `${kind} ${+s.width.toFixed(1)}x${+s.height.toFixed(1)}`;
  const feats = [b.holeShapeIds.length ? `${b.holeShapeIds.length}-hole` : '', b.cutIds.length ? `${b.cutIds.length}-cut` : ''].filter(Boolean).join(' ');
  return `${base}${feats ? ` ${feats}` : ''}`;
}

export function partsFromSketch(state: DocumentState, bodies: Body[] = evaluateBodies(state)): { parts: FabPart[]; warnings: string[] } {
  const parts: FabPart[] = [];
  const warnings: string[] = [];
  for (const b of bodies) {
    const info = materialInfo(b.solid.material);
    const name = bodyName(b);
    const notes: string[] = [];
    if (!b.solid.material) notes.push('material not set in the model');
    if (b.profile && b.profile.length === 1) {
      const flat = canonicalize(b.profile[0]);
      const process = info.category === 'metal' && b.depth > 12.7 ? 'waterjet' : info.flatProcess;
      parts.push({ name, material: info.id, category: info.category, thickness: b.depth, flat, mesh: extrudeFlat(flat, b.depth), process, sources: [b.id], notes });
    } else {
      if (b.profile && b.profile.length > 1) warnings.push(`${b.id}: through-cuts split the body into ${b.profile.length} pieces — each exported separately`);
      if (b.profile && b.profile.length > 1) {
        b.profile.forEach((pr, i) => {
          const flat = canonicalize(pr);
          parts.push({ name: `${name} (${String.fromCharCode(97 + i)})`, material: info.id, category: info.category, thickness: b.depth, flat, mesh: extrudeFlat(flat, b.depth), process: info.flatProcess, sources: [`${b.id}#${i}`], notes });
        });
        continue;
      }
      notes.push(`${b.blindCutIds.length} blind cut(s)/pocket(s) — machine from 3D (STEP); no flat DXF`);
      parts.push({ name, material: info.id, category: info.category, thickness: undefined, mesh: toOrigin(b.mesh), process: info.category === 'wood' ? 'wood' : 'cnc', sources: [b.id], notes });
    }
  }
  return { parts, warnings };
}

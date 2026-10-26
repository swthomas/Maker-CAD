/** B-rep bodies → plain mesh data (transferable typed arrays) for the 3D view, tests and screenshots. */
import type * as RC from 'replicad';
import type { EvalResult } from './evaluate';

export interface BodyMesh { id: string; name: string; feature: string; position: Float32Array; normal: Float32Array; index: Uint32Array; edges: Float32Array; volume: number; bbox: number[]; faces: number;
  /** B-rep face of each triangle run: [start, count, faceId]… (start/count in `index` entries). */
  faceGroups?: Int32Array;
  /** B-rep edge of each line run: [start, count, edgeId]… (start/count in points of `edges`, 2 per segment). */
  edgeGroups?: Int32Array }
export interface KernelOut { bodies: BodyMesh[]; status: EvalResult['status']; notes: EvalResult['notes'] }

export function meshResult(rc: typeof RC, r: EvalResult, tolerance = 0.2): KernelOut {
  const bodies = r.bodies.map((b) => {
    const m = b.shape.mesh({ tolerance, angularTolerance: 12 });
    const e = b.shape.meshEdges({ tolerance, angularTolerance: 12 });
    const [lo, hi] = b.shape.boundingBox.bounds as number[][];
    return { id: b.id, name: b.name, feature: b.feature, position: new Float32Array(m.vertices), normal: new Float32Array(m.normals), index: new Uint32Array(m.triangles), edges: new Float32Array(e.lines), volume: rc.measureVolume(b.shape), bbox: [...lo, ...hi], faces: b.shape.faces.length,
      faceGroups: new Int32Array(m.faceGroups.flatMap((g) => [g.start, g.count, g.faceId])), edgeGroups: new Int32Array(e.edgeGroups.flatMap((g) => [g.start, g.count, g.edgeId])) };
  });
  return { bodies, status: r.status, notes: r.notes };
}

/** One STEP file with every body as its own named solid (AP214, mm). */
export function stepOf(rc: typeof RC, r: EvalResult): Blob {
  if (!r.bodies.length) throw new Error('Nothing to export — the timeline has no bodies.');
  return rc.exportSTEP(r.bodies.map((b) => ({ shape: b.shape, name: b.name })));
}

/**
 * Writes media/sample-sketch.dxf and media/recliner.stl through the same code paths as the in-app buttons,
 * plus the recliner cut list / hardware CSVs straight from the model.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sketchToDXF } from '../src/dxf';
import { sceneItems, trianglesOf } from '../src/exportMesh';
import { hardwareList, oakCutList, poseRecliner } from '../src/recliner';
import { SAMPLE_RECLINER_POSE, SAMPLE_SHAPES } from '../src/sampleSketch';
import { toBinarySTL } from '../src/stl';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
mkdirSync(media, { recursive: true });

const dxf = sketchToDXF(SAMPLE_SHAPES, 'r12');
writeFileSync(`${media}/sample-sketch.dxf`, dxf);

const pose = poseRecliner(SAMPLE_RECLINER_POSE.leverT);
const tris = trianglesOf(sceneItems([], pose.parts));
const stl = toBinarySTL(tris);
writeFileSync(`${media}/recliner.stl`, Buffer.from(stl));

console.log(`export:samples → media/sample-sketch.dxf (${dxf.length} bytes, ${SAMPLE_SHAPES.length} shapes)`);
console.log(`export:samples → media/recliner.stl (${tris.length / 9} triangles, ${stl.byteLength} bytes, lever t = ${SAMPLE_RECLINER_POSE.leverT}: lever ${pose.leverDeg.toFixed(1)}°, back ${(pose.backAngle * 180 / Math.PI).toFixed(1)}°, footrest ${(pose.footAngle * 180 / Math.PI).toFixed(1)}°)`);

const q = (v: string | number) => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : `"${v.replace(/"/g, '""')}"`);
const cut = oakCutList();
writeFileSync(`${media}/recliner-cut-list.csv`, ['name,qty,L_mm,W_mm,T_mm,tenon_mm,note', ...cut.map((r) => [r.name, r.qty, r.L, r.W, r.T, r.tenonMm, r.note].map(q).join(','))].join('\n') + '\n');
const hw = hardwareList();
writeFileSync(`${media}/recliner-hardware.csv`, ['name,qty,section,hole_centres_mm,spec', ...hw.map((r) => [r.name, r.qty, r.section, r.holes, r.spec].map(q).join(','))].join('\n') + '\n');
console.log(`export:samples → media/recliner-cut-list.csv (${cut.length} rows), media/recliner-hardware.csv (${hw.length} rows)`);

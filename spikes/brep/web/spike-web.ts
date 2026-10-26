/** Browser spike page: same ops as spike-node.mts, timed in the browser. Served by `npx vite spikes/brep/web`. */
import opencascade from 'replicad-opencascadejs';
import ocWasm from 'replicad-opencascadejs/wasm?url';
import { drawRectangle, makeCylinder, setOC, type Solid } from 'replicad';
import { make_gcs_wrapper, Algorithm } from '@salusoft89/planegcs';
import gcsWasm from '@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url';

const out = document.getElementById('out')!;
const R: Record<string, unknown> = {};
const t0 = performance.now();
const OC = await (opencascade as unknown as (o: object) => Promise<unknown>)({ locateFile: () => ocWasm });
R.ocInitMs = Math.round(performance.now() - t0);
setOC(OC as never);
let t = performance.now();
const s = (drawRectangle(300, 200).sketchOnPlane('XY').extrude(19) as Solid).fillet(6, (e) => e.inDirection('Z')).cut(makeCylinder(15, 40, [60, 40, -10]));
R.featuresMs = Math.round(performance.now() - t);
t = performance.now();
R.stepBytes = (await s.blobSTEP().arrayBuffer()).byteLength;
R.stepMs = Math.round(performance.now() - t);
t = performance.now();
const g = await make_gcs_wrapper(gcsWasm);
R.gcsInitMs = Math.round(performance.now() - t);
g.push_primitives_and_params([{ id: 'a', type: 'point', x: 0, y: 0, fixed: true }, { id: 'b', type: 'point', x: 90, y: 7, fixed: false }, { id: 'l', type: 'line', p1_id: 'a', p2_id: 'b' }, { id: 'h', type: 'horizontal_l', l_id: 'l' }, { id: 'd', type: 'p2p_distance', p1_id: 'a', p2_id: 'b', distance: 100 }] as never);
R.gcsStatus = g.solve(Algorithm.DogLeg);
R.totalMs = Math.round(performance.now() - t0);
out.textContent = JSON.stringify(R, null, 2);
(window as unknown as { __spike: unknown }).__spike = R;

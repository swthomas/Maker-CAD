/** Phase 3 screenshots (no browser): real kernel bodies, real assembly solve + manifold interference, drawn by the
 * software rasteriser. Writes media-dev/phase3/ only. */
import * as THREE from 'three';
import Module from 'manifold-3d';
import type { SKRSContext2D } from '@napi-rs/canvas';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult, type KernelOut, type BodyMesh } from '../src/kernel/mesh';
import { addComponent, addInstance, addJoint, setJointValue, updateInstance } from '../src/assembly/ops';
import { explodePoses, solveAssembly } from '../src/assembly/solve';
import { InterferenceChecker, sweepSummary } from '../src/assembly/interference';
import { bomRows } from '../src/assembly/bom';
import { emptyAssembly, type Assembly } from '../src/assembly/types';
import type { Shape } from '../src/types';
import { render } from './lib-softRender.mts';

const out = 'media-dev/phase3';
const M = await Module(); M.setup();
const rc = await loadKernelNode();
const shapes: Shape[] = [
  { id: 'base', kind: 'rect', x: 0, y: 0, w: 160, h: 80 },
  { id: 'arm', kind: 'rect', x: 300, y: 0, w: 120, h: 16 },
  { id: 'post', kind: 'circle', cx: 600, cy: 0, r: 8 },
  { id: 'block', kind: 'rect', x: 700, y: 0, w: 30, h: 30 },
];
const tl = { features: [
  { id: 'eb', name: 'Base', type: 'extrude', profile: 'base', depth: 12, op: 'new' },
  { id: 'ea', name: 'Arm', type: 'extrude', profile: 'arm', depth: 10, op: 'new' },
  { id: 'ep', name: 'Post', type: 'extrude', profile: 'post', depth: 30, op: 'new' },
  { id: 'ek', name: 'Block', type: 'extrude', profile: 'block', depth: 20, op: 'new' },
  { id: 'fk', name: 'Fillet', type: 'fillet', radius: 3, edges: 'vertical' },
], params: {}, rollback: null } as never;
const ko = meshResult(rc, evaluateTimeline(rc, shapes, tl));
const B = (n: string) => ko.bodies.find((b) => b.name === n || b.feature === n)!;
const [bBase, bArm, bPost, bBlock] = ko.bodies;
void B;
let a: Assembly = emptyAssembly();
const comp = (b: BodyMesh, name: string, partNo: string, material: string) => { const r = addComponent(a, b.id, name); a = { ...r.asm, components: r.asm.components.map((c) => (c.id === r.component.id ? { ...c, partNo, material } : c)) }; return r.component.id; };
const cBase = comp(bBase, 'Base plate', 'MC-100', 'Birch ply 12'), cArm = comp(bArm, 'Arm', 'MC-200', 'Oak'), cPost = comp(bPost, 'Pivot post', 'MC-300', 'Steel'), cBlock = comp(bBlock, 'Slide block', 'MC-400', 'HDPE');
const ins = (c: string, pos: [number, number, number]) => { const r = addInstance(a, c, pos); a = r.asm; return r.instance.id; };
const iBase = ins(cBase, [0, 0, 0]);
const iPost = ins(cPost, [-580, 20, 12]);       // post centred at (20, 20) on the base top
const iArm = ins(cArm, [-292, 12, 42]);         // arm on top of the post, left end over it
const iBlock = ins(cBlock, [-700, 45, 12]);     // block on the base, front half
const iPost2 = ins(cPost, [-460, 60, 12]);
a = addJoint(a, { name: 'Post fixed', type: 'rigid', parent: iBase, child: iPost, origin: [0, 0, 0], axis: 'Z', value: 0 }).asm;
a = addJoint(a, { name: 'Hinge', type: 'revolute', parent: iPost, child: iArm, origin: [600, 0, 30], axis: 'Z', value: 0, min: -60, max: 75 }).asm;
a = addJoint(a, { name: 'Slide', type: 'slider', parent: iBase, child: iBlock, origin: [0, 0, 0], axis: 'X', value: 0, min: 0, max: 120 }).asm;
const names = (id: string) => a.instances.find((i) => i.id === id)!.name;

const chk = new InterferenceChecker(M);
function posed(asm: Assembly, poses: Map<string, THREE.Matrix4>): KernelOut {
  const bodies: BodyMesh[] = asm.instances.map((i) => {
    const b = ko.bodies.find((x) => x.id === asm.components.find((c) => c.id === i.component)!.body)!;
    const m = poses.get(i.id)!, nm = new THREE.Matrix3().getNormalMatrix(m);
    const tp = (src: Float32Array, normal = false) => { const o = new Float32Array(src.length), v = new THREE.Vector3(); for (let k = 0; k < src.length; k += 3) { v.set(src[k], src[k + 1], src[k + 2]); if (normal) v.applyMatrix3(nm).normalize(); else v.applyMatrix4(m); o[k] = v.x; o[k + 1] = v.y; o[k + 2] = v.z; } return o; };
    return { ...b, id: i.id, name: i.name, position: tp(b.position), normal: tp(b.normal, true), edges: tp(b.edges) };
  });
  return { bodies, status: [], notes: [] };
}
const RED = [0.88, 0.34, 0.29];
const PAL = [[0.72, 0.64, 0.5], [0.62, 0.62, 0.66], [0.86, 0.62, 0.33], [0.42, 0.66, 0.9], [0.62, 0.62, 0.66]];
function shot(asm: Assembly, name: string, caption: string, strip: (ctx: SKRSContext2D, W: number, H: number, info: { clashes: ReturnType<InterferenceChecker['clashes']> }) => void, explode = 0) {
  const sol = solveAssembly(asm);
  const clashes = chk.clashes(asm, ko.bodies, sol.poses);
  const hit = new Set(clashes.flatMap((c) => [c.a, c.b]));
  let poses = sol.poses;
  if (explode) {
    const centres = new Map(asm.instances.map((i) => { const b = ko.bodies.find((x) => x.id === asm.components.find((c) => c.id === i.component)!.body)!; return [i.id, new THREE.Vector3((b.bbox[0] + b.bbox[3]) / 2, (b.bbox[1] + b.bbox[4]) / 2, (b.bbox[2] + b.bbox[5]) / 2)]; }));
    poses = explodePoses(poses, centres, explode);
  }
  render(posed(asm, poses), name, caption, { features: [], params: {}, rollback: null }, { out, el: 32, colors: asm.instances.map((i, k) => (hit.has(i.id) ? RED : PAL[k % PAL.length])), strip: (ctx, W, H) => strip(ctx, W, H, { clashes }) });
}
const panel = (ctx: SKRSContext2D, W: number, H: number, lines: [string, string?][]) => {
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 84, W - 16, 76);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('ASSEMBLY', 18, H - 66);
  lines.forEach(([t, col], k) => { ctx.fillStyle = col ?? '#dfe6ee'; ctx.font = '12px sans-serif'; ctx.fillText(t.slice(0, 140), 18, H - 46 + k * 18); });
};
const jline = (asm: Assembly) => asm.joints.map((j) => `${j.type === 'rigid' ? 'Rigid' : j.type === 'revolute' ? 'Revolute' : 'Slider'} · ${j.name}${j.type === 'rigid' ? '' : ` = ${j.value}${j.type === 'revolute' ? '°' : ' mm'} [${j.min}…${j.max}]`}`).join('   ');
const st = (c: ReturnType<InterferenceChecker['clashes']>): [string, string] => (c.length ? [`⚠ Interference: ${c.map((x) => `${names(x.a)} ↔ ${names(x.b)} ${(x.volume / 1000).toFixed(2)} cm³`).join(' · ')}`, '#ff9a8a'] : ['✓ No interference', '#9fe0b0']);

shot(a, '01-components-instances', '4 components, 5 instances (Pivot post ×2) from timeline bodies · Base grounded', (ctx, W, H, i) => panel(ctx, W, H, [[`Instances: ${a.instances.map((x) => `${x.grounded ? '⚓' : ''}${x.name}`).join(', ')}`], [jline(a)], st(i.clashes)]));
const hinge = a.joints.find((j) => j.name === 'Hinge')!.id, slide = a.joints.find((j) => j.name === 'Slide')!.id;
const a2 = setJointValue(setJointValue(a, hinge, 60), slide, 60);
shot(a2, '02-joints-driven', 'Hinge driven to 60° (revolute about the post), Slide block at 60 mm (slider, 0…120)', (ctx, W, H, i) => panel(ctx, W, H, [[jline(a2)], st(i.clashes)]));
const a3 = setJointValue(a, slide, 120);
const a3b = updateInstance(a3, iPost2, { pos: [-460, 60, 12] });
shot(a3b, '03-interference-live', 'Slider at its 120 mm limit: the block runs into the second post — clash shown live in red', (ctx, W, H, i) => panel(ctx, W, H, [[jline(a3b)], st(i.clashes)]));
const sw = chk.sweep(a, ko.bodies, a.joints.find((j) => j.id === slide)!, 48);
shot(setJointValue(a, slide, 0), '04-interference-sweep', 'Interference sweep of the Slide joint (49 positions) — clash volume vs position', (ctx, W, H) => {
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 150, W - 16, 142);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('INTERFERENCE SWEEP · Slide 0…120 mm', 18, H - 132);
  const maxV = Math.max(1, ...sw.map((s) => s.clashes.reduce((m, c) => Math.max(m, c.volume), 0)));
  sw.forEach((s, k) => { const v = s.clashes.reduce((m, c) => Math.max(m, c.volume), 0); const x = 18 + (k * (W - 52)) / sw.length, h = (v / maxV) * 70; ctx.fillStyle = v ? '#e0574a' : '#4f8a5b'; ctx.fillRect(x, H - 40 - Math.max(2, h), (W - 52) / sw.length - 2, Math.max(2, h)); });
  ctx.fillStyle = '#9aa6b4'; ctx.font = '11px sans-serif'; ctx.fillText('0 mm', 18, H - 26); ctx.fillText('120 mm', W - 70, H - 26);
  ctx.fillStyle = '#dfe6ee'; ctx.font = '12px sans-serif'; ctx.fillText(sweepSummary(sw, a.joints.find((j) => j.id === slide)!, names).slice(0, 140), 18, H - 12);
});
const rows = bomRows(a, ko.bodies);
shot(a, '05-bom', 'Live BOM (Export CSV writes the same table) — quantities follow the instances', (ctx, W, H) => {
  const top = H - 30 - 20 * (rows.length + 1);
  ctx.fillStyle = 'rgba(18,22,28,0.96)'; ctx.fillRect(8, top - 26, W - 16, H - top + 18);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('BILL OF MATERIALS', 18, top - 10);
  const cols = [18, 50, 140, 300, 350, 500, 700];
  const row = (cells: (string | number)[], y: number, head = false) => cells.forEach((c, k) => { ctx.fillStyle = head ? '#9aa6b4' : '#e6edf3'; ctx.font = `${head ? 'bold ' : ''}12px sans-serif`; ctx.fillText(String(c), cols[k], y); });
  row(['#', 'Part no.', 'Name', 'Qty', 'Material', 'Size (mm)', 'cm³ each'], top + 8, true);
  rows.forEach((r, k) => row([r.item, r.partNo, r.name, r.qty, r.material, r.size, r.volumeCm3], top + 28 + k * 20));
});
shot(a, '06-exploded', 'Exploded view (factor 1) — instances pushed out from the assembly centre', (ctx, W, H, i) => panel(ctx, W, H, [['Explode slider in the Assembly panel · 0 = assembled'], st(i.clashes)]), 1);
chk.reset();

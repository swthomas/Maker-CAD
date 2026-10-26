/** Phase 3: components, instances, joints (rigid / revolute / slider + limits), drive, interference sweep, BOM, explode. */
import * as THREE from 'three';
import Module from 'manifold-3d';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult } from '../src/kernel/mesh';
import { addComponent, addInstance, addJoint, checkAssembly, removeComponent, removeInstance, setJointValue, updateInstance } from '../src/assembly/ops';
import { clampValue, explodePoses, solveAssembly } from '../src/assembly/solve';
import { InterferenceChecker, sweepSummary, weld } from '../src/assembly/interference';
import { bomCsv, bomRows } from '../src/assembly/bom';
import { emptyAssembly, type Assembly } from '../src/assembly/types';
import { duplicateId, uniqueShapeIds } from '../src/sketch/uniqueIds';
import type { Shape } from '../src/types';

let pass = 0, fail = 0;
const ok = (name: string, c: unknown, extra = '') => { if (c) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;
const M = await Module(); M.setup();
const rc = await loadKernelNode();
// Base 100×40×10 plate; arm 80×10×10 bar sitting on top of it.
const shapes: Shape[] = [{ id: 'b', kind: 'rect', x: 0, y: 0, w: 100, h: 40 }, { id: 'a', kind: 'rect', x: 200, y: 0, w: 80, h: 10 }];
const out = meshResult(rc, evaluateTimeline(rc, shapes, { features: [{ id: 'eb', name: 'Base', type: 'extrude', profile: 'b', depth: 10, op: 'new' }, { id: 'ea', name: 'Arm', type: 'extrude', profile: 'a', depth: 10, op: 'new' }], params: {}, rollback: null }));
const [bodyB, bodyA] = out.bodies;
ok('two timeline bodies to build components from', out.bodies.length === 2);

// ——— components + instances ———
let a: Assembly = emptyAssembly();
let r1 = addComponent(a, bodyB.id, 'Base'); a = r1.asm; const cBase = r1.component;
let r2 = addComponent(a, bodyA.id, 'Arm'); a = r2.asm; const cArm = r2.component;
let i1 = addInstance(a, cBase.id); a = i1.asm;
let i2 = addInstance(a, cArm.id, [-200, 15, 10]); a = i2.asm; // arm moved onto the base top: x 0…80, y 15…25, z 10…20
let i3 = addInstance(a, cArm.id, [-200, 15, 30]); a = i3.asm;
ok('first instance is grounded, later ones are free', a.instances[0].grounded === true && !a.instances[1].grounded);
ok('instances are named Component:n', a.instances.map((i) => i.name).join() === 'Base:1,Arm:1,Arm:2');
const s0 = solveAssembly(a);
const p = (id: string, v: THREE.Vector3) => v.clone().applyMatrix4(s0.poses.get(id)!);
ok('placement moves an instance', p(i2.instance.id, new THREE.Vector3(200, 0, 0)).distanceTo(new THREE.Vector3(0, 15, 10)) < 1e-9);

// ——— joints ———
const chk = new InterferenceChecker(M);
ok('kernel mesh welds into a closed manifold', !!chk.solid(bodyB) && Math.abs(chk.solid(bodyB)!.volume() - 40000) < 1, String(chk.solid(bodyB)?.volume()));
ok('weld merges duplicated face vertices', weld(bodyB.position, bodyB.index).vert.length < bodyB.position.length);
// Revolute: arm pivots about Z at its left end (x=0, y=20 on the base, in the base frame).
let j1 = addJoint(a, { name: 'Pivot', type: 'revolute', parent: i1.instance.id, child: i2.instance.id, origin: [5, 20, 10], axis: 'Z', value: 0, min: -90, max: 90 }); a = j1.asm;
const tip = (asm: Assembly, over: Record<string, number> = {}) => new THREE.Vector3(275, 5, 5).applyMatrix4(solveAssembly(asm, over).poses.get(i2.instance.id)!);
ok('revolute at 0° keeps the as-placed position', tip(a).distanceTo(new THREE.Vector3(75, 20, 15)) < 1e-9);
const t90 = tip(setJointValue(a, j1.joint.id, 90));
ok('revolute 90° about Z swings the arm tip around the pivot', t90.distanceTo(new THREE.Vector3(5, 90, 15)) < 1e-9, t90.toArray().join());
ok('revolute limits clamp the drive (120° → 90°)', tip(setJointValue(a, j1.joint.id, 120)).distanceTo(t90) < 1e-9 && clampValue({ ...j1.joint, value: -400 }) === -90);
// Slider: second arm slides along X on top of the first arm's height, 0…60 mm.
let j2 = addJoint(a, { name: 'Rail', type: 'slider', parent: i1.instance.id, child: i3.instance.id, origin: [0, 0, 0], axis: 'X', value: 25, min: 0, max: 60 }); a = j2.asm;
const x3 = (asm: Assembly) => new THREE.Vector3(200, 0, 0).applyMatrix4(solveAssembly(asm).poses.get(i3.instance.id)!).x;
ok('slider moves the child along its axis', near(x3(a), 25));
ok('slider limits clamp (100 → 60, −5 → 0)', near(x3(setJointValue(a, j2.joint.id, 100)), 60) && near(x3(setJointValue(a, j2.joint.id, -5)), 0));
// Rigid: glue arm 2 to arm 1, it follows the revolute.
let bad = ''; try { addJoint(a, { name: 'Glue', type: 'rigid', parent: i2.instance.id, child: i3.instance.id, origin: [0, 0, 0], axis: 'Z', value: 0 }); } catch (e) { bad = (e as Error).message; }
ok('one joint per moving part (plain message)', /already has a joint moving it/.test(bad), bad);
let a2 = removeInstance(a, i3.instance.id);
const i4 = addInstance(a2, cArm.id, [-200, 15, 30]); a2 = i4.asm;
a2 = addJoint(a2, { name: 'Glue', type: 'rigid', parent: i2.instance.id, child: i4.instance.id, origin: [0, 0, 0], axis: 'Z', value: 0 }).asm;
const g = (asm: Assembly) => new THREE.Vector3(275, 5, 5).applyMatrix4(solveAssembly(asm).poses.get(i4.instance.id)!);
ok('rigid joint: the glued part follows its parent through the revolute', g(setJointValue(a2, j1.joint.id, 90)).distanceTo(new THREE.Vector3(5, 90, 35)) < 1e-9);
bad = ''; try { addJoint(a, { name: 'X', type: 'slider', parent: i2.instance.id, child: i1.instance.id, origin: [0, 0, 0], axis: 'X', value: 0 }); } catch (e) { bad = (e as Error).message; }
ok('a grounded child is refused', /grounded/.test(bad));
bad = ''; try { addJoint(a, { name: 'X', type: 'slider', parent: i1.instance.id, child: i1.instance.id, origin: [0, 0, 0], axis: 'X', value: 0 }); } catch (e) { bad = (e as Error).message; }
ok('parent = child is refused', /two different/.test(bad));

// ——— interference ———
const bodies = out.bodies;
ok('as placed: arm rests on the base (touching, no clash)', chk.clashes(a, bodies, solveAssembly(a).poses).length === 0);
const sunk = updateInstance(a, i2.instance.id, { pos: [-200, 15, 5] }); // 5 mm into the base
const cl = chk.clashes(sunk, bodies, solveAssembly(sunk).poses);
ok('arm sunk 5 mm into the base → clash of 80×10×5 = 4000 mm³', cl.length === 1 && Math.abs(cl[0].volume - 4000) < 2, JSON.stringify(cl));
// Sweep the pivot of the sunk arm: rotating ±90° about (5,20) — the arm stays over the base only part of the way.
const sw = chk.sweep(sunk, bodies, sunk.joints[0], 12);
ok('sweep samples the joint range (limits −90…90, 13 positions)', sw.length === 13 && sw[0].value === -90 && sw[12].value === 90);
const vols = sw.map((s) => s.clashes[0]?.volume ?? 0);
ok('clash volume changes as the arm swings (largest at 0°)', vols[6] > vols[0] && vols[6] > vols[12] && Math.abs(vols[6] - 4000) < 2, vols.map((v) => v.toFixed(0)).join(','));
const names = (id: string) => sunk.instances.find((i) => i.id === id)!.name;
ok('sweep summary in plain language', /Pivot: interference at \d+\/13 positions/.test(sweepSummary(sw, sunk.joints[0], names)) && /Base:1 ↔ Arm:1/.test(sweepSummary(sw, sunk.joints[0], names)), sweepSummary(sw, sunk.joints[0], names));
const clear = chk.sweep(a, bodies, a.joints[1], 6);
ok('slider sweep with no clash → “no interference”', /no interference from 0 mm to 60 mm/.test(sweepSummary(clear, a.joints[1], names)), sweepSummary(clear, a.joints[1], names));

// ——— BOM ———
const rows = bomRows(a, bodies);
ok('BOM: one row per component with quantity', rows.length === 2 && rows[0].name === 'Base' && rows[0].qty === 1 && rows[1].name === 'Arm' && rows[1].qty === 2);
ok('BOM: size and volume from the B-rep', rows[0].size === '100 × 40 × 10' && rows[0].volumeCm3 === 40 && rows[1].volumeCm3 === 8);
const csv = bomCsv(rows);
ok('BOM CSV: header + rows, totals, quoted cells', csv.split('\r\n')[0].startsWith('Item,Part number,Name,Qty') && /2,P-002,Arm,2,,80 × 10 × 10,8,16,Arm:1; Arm:2/.test(csv), csv);
ok('BOM CSV escapes commas and quotes', /"Arm, \"\"long\"\""/.test(bomCsv(bomRows({ ...a, components: a.components.map((c) => (c.id === cArm.id ? { ...c, name: 'Arm, "long"' } : c)) }, bodies))));
ok('BOM is live: removing an instance updates the quantity', bomRows(removeInstance(a, i3.instance.id), bodies)[1].qty === 1);
ok('removing a component removes its instances and joints', (() => { const x = removeComponent(a, cArm.id); return x.instances.length === 1 && x.joints.length === 0; })());

// ——— explode ———
const centres = new Map(a.instances.map((i) => { const c = a.components.find((k) => k.id === i.component)!; const b = bodies.find((x) => x.id === c.body)!; return [i.id, new THREE.Vector3((b.bbox[0] + b.bbox[3]) / 2, (b.bbox[1] + b.bbox[4]) / 2, (b.bbox[2] + b.bbox[5]) / 2)]; }));
const sv = solveAssembly(a).poses, ex = explodePoses(sv, centres, 1);
const dist = (m: Map<string, THREE.Matrix4>, x: string, y: string) => centres.get(x)!.clone().applyMatrix4(m.get(x)!).distanceTo(centres.get(y)!.clone().applyMatrix4(m.get(y)!));
ok('exploded view pushes parts apart (×2 spacing at factor 1)', near(dist(ex, i1.instance.id, i3.instance.id), 2 * dist(sv, i1.instance.id, i3.instance.id), 1e-6) && explodePoses(sv, centres, 0) === sv);

// ——— validation ———
ok('project check accepts a good assembly', checkAssembly(a) === null);
ok('project check rejects a dangling instance', /missing component/.test(checkAssembly({ ...a, components: [] }) ?? ''));
ok('solver reports a joint whose instance was deleted', solveAssembly({ ...a, instances: a.instances.slice(0, 2) }).issues.some((x) => /deleted/.test(x.message)));

// ——— duplicate shape ids (Phase 2 crash) ———
const dup: Shape[] = [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 10, h: 10 }, { id: 'r', kind: 'rect', x: 20, y: 0, w: 10, h: 10 }];
ok('duplicate ids are detected', duplicateId(dup) === 'r' && duplicateId(shapes) === null);
const fixed = uniqueShapeIds(dup);
ok('uniqueShapeIds renames later duplicates only', fixed.renamed === 1 && fixed.shapes[0].id === 'r' && fixed.shapes[1].id !== 'r' && duplicateId(fixed.shapes) === null);
chk.reset();
console.log(`assembly: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

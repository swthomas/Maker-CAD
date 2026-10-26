/** Phase 1 sketcher: per-tool tests for ops, constraints/solver, inference snaps, profiles and SketchDoc. */
import { loadSolverNode } from '../src/solverNode';
import { solveSketch } from '../src/sketch/solver';
import * as ops from '../src/sketch/ops';
import { snapSketch } from '../src/sketch/infer';
import { findLoops } from '../src/sketch/profiles';
import { arcEnd, arcStart, d2 } from '../src/sketch/geom2';
import { SketchDoc } from '../src/sketchDoc';
import { sketchToDXF as toDxf } from '../src/dxf';
import type { SketchConstraint } from '../src/sketch/constraints';
import type { Shape } from '../src/types';
import { parseProject, serializeProject } from '../src/project';

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, extra = '') => { if (cond) { pass++; console.log(`ok   ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };
const near = (a: number, b: number, t = 1e-3) => Math.abs(a - b) <= t;
const L = (id: string, ax: number, ay: number, bx: number, by: number): Shape => ({ id, kind: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by } });
const sk = (shapes: Shape[], constraints: SketchConstraint[] = []): ops.Sk => ({ shapes, constraints });
const res = (r: ops.Op) => { if (typeof r === 'string') throw new Error(r); return r; };
const square = () => [L('a', 0, 0, 100, 0), L('b', 100, 0, 100, 100), L('c', 100, 100, 0, 100), L('d', 0, 100, 0, 0)];

await loadSolverNode();

// ——— solver: each constraint ———
{
  const s = solveSketch([L('l', 0, 0, 90, 7)], [{ cid: 'h', type: 'horizontal', l: { id: 'l' } }]);
  const l = s.shapes[0] as Extract<Shape, { kind: 'line' }>;
  ok('horizontal', s.status === 'ok' && near(l.a.y, l.b.y));
}
{
  const s = solveSketch([L('l', 0, 0, 6, 90)], [{ cid: 'v', type: 'vertical', l: { id: 'l' } }]);
  const l = s.shapes[0] as Extract<Shape, { kind: 'line' }>;
  ok('vertical', near(l.a.x, l.b.x));
}
{
  const s = solveSketch([L('p', 0, 0, 100, 0), L('q', 0, 20, 100, 35)], [{ cid: 'f', type: 'fix', p: { id: 'p', pt: 'a' }, x: 0, y: 0 }, { cid: 'h', type: 'horizontal', l: { id: 'p' } }, { cid: 'k', type: 'parallel', l1: { id: 'p' }, l2: { id: 'q' } }]);
  const q = s.shapes[1] as Extract<Shape, { kind: 'line' }>;
  ok('parallel', near(q.a.y, q.b.y));
}
{
  const s = solveSketch([L('p', 0, 0, 100, 0), L('q', 50, 0, 60, 80)], [{ cid: 'h', type: 'horizontal', l: { id: 'p' } }, { cid: 'k', type: 'perpendicular', l1: { id: 'p' }, l2: { id: 'q' } }]);
  const q = s.shapes[1] as Extract<Shape, { kind: 'line' }>;
  ok('perpendicular', near(q.a.x, q.b.x));
}
{
  const s = solveSketch([L('p', 0, 0, 10, 0), L('q', 0, 5, 30, 5)], [{ cid: 'c', type: 'coincident', p1: { id: 'p', pt: 'b' }, p2: { id: 'q', pt: 'a' } }]);
  const [p, q] = s.shapes as Extract<Shape, { kind: 'line' }>[];
  ok('coincident', d2(p.b, q.a) < 1e-4);
}
{
  const s = solveSketch([L('p', 0, 0, 100, 0), L('q', 0, 20, 40, 20)], [{ cid: 'e', type: 'equal', c1: { id: 'p' }, c2: { id: 'q' } }]);
  const [p, q] = s.shapes as Extract<Shape, { kind: 'line' }>[];
  ok('equal (lines)', near(d2(p.a, p.b), d2(q.a, q.b), 1e-3));
}
{
  const s = solveSketch([L('p', -50, 0, 50, 0), { id: 'c', kind: 'circle', cx: 0, cy: 30, r: 20 }], [{ cid: 'f1', type: 'fix', p: { id: 'p', pt: 'a' }, x: -50, y: 0 }, { cid: 'f2', type: 'fix', p: { id: 'p', pt: 'b' }, x: 50, y: 0 }, { cid: 't', type: 'tangent', c1: { id: 'p' }, c2: { id: 'c' } }]);
  const c = s.shapes[1] as Extract<Shape, { kind: 'circle' }>;
  ok('tangent (line–circle)', near(Math.abs(c.cy), c.r, 1e-3), JSON.stringify(c));
}
{
  const s = solveSketch([L('p', 3, 4, 50, 0)], [{ cid: 'f', type: 'fix', p: { id: 'p', pt: 'a' }, x: 3, y: 4 }, { cid: 'd', type: 'length', l: { id: 'p' }, value: 120 }]);
  const p = s.shapes[0] as Extract<Shape, { kind: 'line' }>;
  ok('fix + length dimension', near(p.a.x, 3) && near(p.a.y, 4) && near(d2(p.a, p.b), 120));
}
{
  const s = solveSketch([{ id: 'c', kind: 'circle', cx: 0, cy: 0, r: 10 }], [{ cid: 'd', type: 'diameter', c: { id: 'c' }, value: 50 }]);
  ok('diameter dimension', near((s.shapes[0] as { r: number }).r, 25));
}
{
  const cons: SketchConstraint[] = [{ cid: 'h', type: 'horizontal', l: { id: 'l' } }, { cid: 'd1', type: 'length', l: { id: 'l' }, value: 120 }, { cid: 'd2', type: 'hdistance', p1: { id: 'l', pt: 'a' }, p2: { id: 'l', pt: 'b' }, value: 100 }];
  const s = solveSketch([L('l', 0, 0, 100, 0)], cons);
  ok('conflict reported in plain language', s.status === 'conflict' && /fight each other/.test(s.message ?? ''), s.message ?? '');
}
{
  const s = solveSketch([L('a', 0, 0, 100, 0)], [{ cid: 'f', type: 'fix', p: { id: 'a', pt: 'a' }, x: 0, y: 0 }, { cid: 'h', type: 'horizontal', l: { id: 'a' } }, { cid: 'd', type: 'length', l: { id: 'a' }, value: 100 }], { probe: true });
  ok('fully constrained detection (DOF 0)', s.dof === 0 && s.fully.has('a'), `dof=${s.dof}`);
  const s2 = solveSketch([L('a', 0, 0, 100, 0)], [{ cid: 'h', type: 'horizontal', l: { id: 'a' } }], { probe: true });
  ok('under-constrained detection', s2.dof > 0 && !s2.fully.has('a'));
}

// ——— modify / construct ops ———
{
  const r = res(ops.polygon(sk([]), { x: 0, y: 0 }, { x: 50, y: 0 }, 6));
  ok('polygon: 6 sides + construction circle, closed loop', r.shapes.filter((s) => s.kind === 'line').length === 6 && r.shapes.some((s) => s.construction) && findLoops(r.shapes).length === 1);
}
{
  const r = res(ops.slot(sk([]), { x: 0, y: 0 }, { x: 80, y: 0 }, 20));
  ok('slot: 2 lines + 2 arcs, closed', r.shapes.filter((s) => s.kind === 'arc').length === 2 && findLoops(r.shapes).length === 1);
}
{
  const r = res(ops.offset(sk(square()), ['a', 'b', 'c', 'd'], 10, { x: 200, y: 200 }));
  const xs = r.shapes.filter((s) => r.created.includes(s.id)).flatMap((s) => (s.kind === 'line' ? [s.a.x, s.b.x] : []));
  ok('offset: closed chain grows by distance', Math.max(...xs) > 109 && Math.min(...xs) < -9, JSON.stringify(xs));
}
{
  const base = [L('h', 0, 50, 100, 50), L('v1', 30, 0, 30, 100), L('v2', 70, 0, 70, 100)];
  const r = res(ops.trim(sk(base), 'h', { x: 50, y: 50 }));
  const hs = r.shapes.filter((s) => s.kind === 'line' && Math.abs(s.a.y - 50) < 1e-6 && Math.abs(s.b.y - 50) < 1e-6);
  ok('trim: middle piece removed', hs.length === 2, JSON.stringify(hs));
}
{
  const r = res(ops.extend(sk([L('a', 0, 0, 40, 0), L('w', 100, -50, 100, 50)]), 'a', { x: 38, y: 0 }));
  const a = r.shapes.find((s) => s.id === 'a') as Extract<Shape, { kind: 'line' }>;
  ok('extend: reaches the next curve', near(Math.max(a.a.x, a.b.x), 100));
}
{
  const r = res(ops.fillet(sk([L('a', 0, 0, 100, 0), L('b', 100, 0, 100, 100)]), { x: 100, y: 0 }, 10));
  const arc = r.shapes.find((s) => s.kind === 'arc') as Extract<Shape, { kind: 'arc' }> | undefined;
  ok('fillet: tangent arc of radius', !!arc && near(arc.r, 10) && near(arc.cx, 90) && near(arc.cy, 10));
}
{
  const r = res(ops.chamfer(sk([L('a', 0, 0, 100, 0), L('b', 100, 0, 100, 100)]), { x: 100, y: 0 }, 10));
  const ch = r.shapes.find((s) => r.created.includes(s.id)) as Extract<Shape, { kind: 'line' }>;
  ok('chamfer: 45° cut of distance', !!ch && near(d2(ch.a, ch.b), Math.SQRT2 * 10));
}
{
  const r = res(ops.mirror(sk([L('a', 10, 0, 20, 30), L('ax', 0, -10, 0, 50)]), ['a'], 'ax'));
  const m = r.shapes.find((s) => r.created.includes(s.id)) as Extract<Shape, { kind: 'line' }>;
  ok('mirror: reflected copy + symmetric constraints', !!m && near(m.a.x, -10) && r.constraints.some((c) => c.type === 'symmetric'));
}
{
  const r = res(ops.pattern(sk([{ id: 'c', kind: 'circle', cx: 0, cy: 0, r: 5 }]), ['c'], { kind: 'rect', nx: 3, ny: 2, dx: 20, dy: 20 }));
  ok('pattern (rectangular): 3×2 = 6 circles', r.shapes.length === 6);
  const r2 = res(ops.pattern(sk([{ id: 'c', kind: 'circle', cx: 50, cy: 0, r: 5 }]), ['c'], { kind: 'circular', n: 8, cx: 0, cy: 0, totalDeg: 360 }));
  ok('pattern (circular): 8 copies', r2.shapes.length === 8);
}
{
  const r = res(ops.toggleConstruction(sk(square()), ['a']));
  ok('construction toggle', r.shapes.find((s) => s.id === 'a')?.construction === true && findLoops(r.shapes).length === 0);
  ok('DXF skips construction geometry', (toDxf(r.shapes).match(/\nLINE\n/g) ?? []).length === 3, String((toDxf(r.shapes).match(/\nLINE\n/g) ?? []).length));
}
{
  const arcSk = res(ops.slot(sk([]), { x: 0, y: 0 }, { x: 80, y: 0 }, 20));
  ok('DXF writes ARC entities', /\nARC\n/.test(toDxf(arcSk.shapes)));
}

// ——— snaps / inference ———
{
  const shapes = [L('a', 0, 0, 100, 0), { id: 'c', kind: 'circle', cx: 200, cy: 0, r: 20 } as Shape];
  const o = { tol: 3, grid: 10 };
  ok('snap: endpoint', snapSketch({ x: 99, y: 1 }, shapes, o).kind === 'endpoint');
  ok('snap: centre', snapSketch({ x: 201, y: 1 }, shapes, o).kind === 'center');
  ok('snap: midpoint', snapSketch({ x: 50.5, y: 0.5 }, shapes, o).kind === 'midpoint');
  ok('snap: on-curve', snapSketch({ x: 200, y: 21 }, shapes, o).kind === 'on-curve');
  ok('snap: grid fallback', snapSketch({ x: 41, y: 63 }, shapes, o).kind === 'grid');
  ok('snap: Alt disables object snaps', snapSketch({ x: 99, y: 1 }, shapes, { ...o, off: true }).kind !== 'endpoint');
}

// ——— SketchDoc integration ———
{
  const doc = new SketchDoc();
  for (const s of square()) doc.addShape(s);
  const sol = doc.extrude(18, 'b');
  ok('extrude a closed chain of lines', typeof sol !== 'string', String(sol));
  const doc2 = new SketchDoc();
  doc2.addShape(L('a', 0, 0, 100, 0)); doc2.addShape(L('b', 100, 0, 100, 100));
  const e = doc2.extrude(18, 'a');
  ok('open chain → plain-language gap message', typeof e === 'string' && /gap near/.test(e), String(e));
  const err = doc2.addConstraint({ cid: 'x', type: 'horizontal', l: { id: 'a' } });
  doc2.addConstraint({ cid: 'lb', type: 'length', l: { id: 'b' }, value: 100 });
  const hv = doc2.addConstraint({ cid: 'y', type: 'horizontal', l: { id: 'b' } }) ?? doc2.addConstraint({ cid: 'z', type: 'vertical', l: { id: 'b' } });
  ok('doc refuses a conflicting constraint', err === null && typeof hv === 'string', `${err} / ${hv}`);
  const d = doc2.addConstraint({ cid: 'len', type: 'length', l: { id: 'a' }, value: 100 });
  const set = doc2.setDimension('len', 150);
  const a = doc2.state.shapes.find((s) => s.id === 'a') as Extract<Shape, { kind: 'line' }>;
  ok('driving dimension change moves geometry', d === null && set === null && near(d2(a.a, a.b), 150));
  doc2.undo();
  const a2 = doc2.state.shapes.find((s) => s.id === 'a') as Extract<Shape, { kind: 'line' }>;
  ok('undo restores dimension', near(d2(a2.a, a2.b), 100));
}
{
  const arc = res(ops.slot(sk([]), { x: 0, y: 0 }, { x: 80, y: 0 }, 20)).shapes.find((s) => s.kind === 'arc') as Extract<Shape, { kind: 'arc' }>;
  ok('arc helpers: ends on radius', near(d2(arcStart(arc), { x: arc.cx, y: arc.cy }), arc.r) && near(d2(arcEnd(arc), { x: arc.cx, y: arc.cy }), arc.r));
}

// ——— project format v3 (constraints + dimensions), v1 / v2 still load ———
{
  const settings = { units: 'mm' as const, depthMm: 19, extrudeOp: 'new' as const, recliner: { visible: false, leverDeg: 0 } };
  const slotR = res(ops.slot(sk([]), { x: 0, y: 0 }, { x: 80, y: 0 }, 20));
  const cons = [...slotR.constraints, { cid: 'dim1', type: 'length', l: { id: slotR.created[0] }, value: 80 } as SketchConstraint];
  const text = serializeProject({ shapes: slotR.shapes, solids: [], selectedId: null, parts: [], piece: null, constraints: cons }, settings);
  const back = parseProject(text);
  ok('project v3→v8 round-trips arcs, construction and constraints', back.file.version === 8 && back.doc.constraints!.length === cons.length && back.doc.shapes.some((s) => s.kind === 'arc') && back.doc.shapes.some((s) => s.construction) && !back.migratedFrom);
  const base = { format: 'maker-cad-project', savedAt: 'x', app: 'Maker CAD', units: 'mm', depthMm: 19, extrudeOp: 'new', recliner: { visible: true, leverDeg: 0 }, shapes: [{ id: 'a', kind: 'circle', cx: 0, cy: 0, r: 5 }], solids: [] };
  const v1 = parseProject(JSON.stringify({ ...base, version: 1 }));
  const v2 = parseProject(JSON.stringify({ ...base, version: 2, parts: [], piece: null }));
  ok('project v1 loads (migrated, no constraints)', v1.migratedFrom === 1 && v1.doc.constraints!.length === 0 && v1.doc.shapes.length === 1);
  ok('project v2 loads (migrated, no constraints)', v2.migratedFrom === 2 && v2.doc.constraints!.length === 0);
  let bad = '';
  try { parseProject(text.replace(`"id": "${slotR.created[0]}"`, '"id": "renamed"')); } catch (e) { bad = (e as Error).message; }
  ok('project v3 rejects a constraint on a missing shape', /not in shapes|refers to shape/.test(bad), bad);
}

console.log(`\nsketch tools: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

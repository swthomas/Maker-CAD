/** Unit tests for typed dimensions, the properties panel math, constraints and undo/redo. */
import { sketchToDXF } from '../src/dxf';
import { applyField, setLineConstraint, circleFromTyped, lineAngleDeg, lineFromTyped, rectFromTyped, shapeFields } from '../src/shapeEdit';
import { SketchDoc } from '../src/sketchDoc';
import type { LineShape, RectShape, Shape } from '../src/types';
import { parseLen, parseAngle } from '../src/units';

let n = 0;
function eq(actual: unknown, expected: unknown, what: string) {
  n++;
  const ok = typeof expected === 'number' && typeof actual === 'number' ? Math.abs(actual - expected) < 1e-6 : JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    console.error(`FAIL: ${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    process.exit(1);
  }
}

// Units / parsing.
eq(parseLen('120', 'mm'), 120, 'plain mm');
eq(parseLen('2in', 'mm'), 50.8, 'inch suffix');
eq(parseLen('3/4"', 'mm'), 19.05, 'fraction inch');
eq(parseLen('1', 'in'), 25.4, 'inch mode');
eq(parseLen('300/2', 'mm'), 150, 'arithmetic');
eq(parseLen('5cm', 'in'), 50, 'cm suffix in inch mode');
eq(parseLen('abc', 'mm'), null, 'garbage');
eq(parseLen('1+', 'mm'), null, 'incomplete');
eq(parseAngle('30°'), 30, 'angle');

// Typed dimensions while drawing.
const l = lineFromTyped('l', { x: 0, y: 0 }, { x: 5, y: 5 }, 100, 30)!;
eq(l.b.x, 100 * Math.cos(Math.PI / 6), 'line length+angle x');
eq(l.b.y, 50, 'line length+angle y');
eq(lineFromTyped('l', { x: 10, y: 10 }, { x: 0, y: 99 }, 50, 90)!.b, { x: 10, y: 60 }, 'typed 90° is exactly vertical');
eq(lineFromTyped('l', { x: 0, y: 0 }, { x: 30, y: 40 }, null, null)!.b, { x: 30, y: 40 }, 'untyped line follows cursor');
eq(lineFromTyped('l', { x: 0, y: 0 }, { x: 30, y: 40 }, 100, null)!.b, { x: 60, y: 80 }, 'typed length keeps cursor angle');
eq(rectFromTyped('r', { x: 100, y: 100 }, { x: 50, y: 150 }, 300, 200), { id: 'r', kind: 'rect', x: -200, y: 100, w: 300, h: 200 }, 'rect grows toward cursor quadrant');
eq(circleFromTyped('c', { x: 0, y: 0 }, { x: 3, y: 4 }, 76.2)!.r, 38.1, 'circle diameter');
eq(circleFromTyped('c', { x: 0, y: 0 }, { x: 3, y: 4 }, null)!.r, 5, 'circle follows cursor');
eq(rectFromTyped('r', { x: 0, y: 0 }, { x: 0, y: 0 }, 0, 10), null, 'zero-size rect rejected');

// Properties panel edits + constraints.
const h: LineShape = { id: 'h', kind: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, constraint: 'h' };
eq((applyField(h, 'y1', 25) as LineShape).b.y, 25, 'H constraint: moving start Y moves end Y');
eq(shapeFields(h).find((f) => f.key === 'y2')!.disabled, true, 'H constraint disables Y2');
eq(applyField(h, 'ang', 45), null, 'H constraint rejects angle edits');
eq((applyField(h, 'len', 250) as LineShape).b, { x: 250, y: 0 }, 'length edit keeps direction');
const lk: LineShape = { id: 'k', kind: 'line', a: { x: 0, y: 0 }, b: { x: 30, y: 40 }, lockLength: true };
const lk2 = applyField(lk, 'x2', 0) as LineShape;
eq(Math.hypot(lk2.b.x, lk2.b.y), 50, 'locked length survives endpoint edit');
eq(lineAngleDeg(lk2.a, lk2.b), 90, 'locked length: endpoint edit only rotates');
eq(applyField({ id: 'r', kind: 'rect', x: 0, y: 0, w: 10, h: 10 }, 'w', -5), null, 'negative width rejected');

const slanted: LineShape = { id: 's', kind: 'line', a: { x: 10, y: 10 }, b: { x: 13, y: 14 } };
eq(setLineConstraint(slanted, 'h').b, { x: 15, y: 10 }, 'H on: keeps start + length');
eq(setLineConstraint(slanted, 'v').b, { x: 10, y: 15 }, 'V on: keeps start + length');
eq(setLineConstraint(setLineConstraint(slanted, 'v'), null).constraint, undefined, 'constraint off');

// Document: extrude, edit with linked solid, undo/redo.
const doc = new SketchDoc();
const rect: RectShape = { id: 'r1', kind: 'rect', x: 0, y: 0, w: 100, h: 50 };
doc.addShape(rect);
const sol = doc.extrude(18);
if (typeof sol === 'string') throw new Error(sol);
eq(doc.state.solids[0].depth, 18, 'extrude typed depth');
doc.updateShape(applyField(rect, 'w', 250) as Shape);
eq(doc.state.solids[0].width, 250, 'solid follows edited profile');
eq(doc.state.solids[0].cx, 125, 'solid centre follows edited profile');
doc.setSolidDepth(sol.id, 25.4);
eq(doc.state.solids[0].depth, 25.4, 'depth edit');
doc.undo();
eq(doc.state.solids[0].depth, 18, 'undo depth edit');
doc.undo();
eq((doc.state.shapes[0] as RectShape).w, 100, 'undo width edit');
eq(doc.state.solids[0].width, 100, 'undo restores solid width');
doc.redo();
eq((doc.state.shapes[0] as RectShape).w, 250, 'redo width edit');
eq(doc.updateShape(doc.state.shapes[0]), false, 'no-op edit adds no history');
doc.undo(); doc.undo(); doc.undo();
eq(doc.state.shapes.length, 0, 'undo back to empty');
eq(doc.canUndo, false, 'history exhausted');

// DXF from a document has one entity per shape.
const dxf = sketchToDXF([rect, h, { id: 'c', kind: 'circle', cx: 5, cy: 5, r: 2 }]);
eq((dxf.match(/\nLINE\n/g) ?? []).length, 1, 'dxf LINE count');
eq((dxf.match(/\nCIRCLE\n/g) ?? []).length, 1, 'dxf CIRCLE count');
eq((dxf.match(/\nPOLYLINE\n/g) ?? []).length, 1, 'dxf POLYLINE count');
console.log(`sketch tests ok: ${n} assertions (units, typed line/rect/circle, properties + H/V + locked length, extrude depth, undo/redo, DXF counts)`);

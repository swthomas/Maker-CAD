/** Phase 1 screenshots: drives the real SketchCanvas in jsdom, painting with @napi-rs/canvas (no browser).
 * Writes PNGs to media-dev/phase1/ only. */
import { JSDOM } from 'jsdom';
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';

const W = 960, H = 600;
const dom = new JSDOM('<!doctype html><div id="host"></div>', { pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
for (const k of ['window', 'document', 'HTMLElement', 'HTMLCanvasElement', 'HTMLInputElement', 'HTMLDivElement', 'MouseEvent', 'KeyboardEvent', 'Node']) g[k] = (dom.window as unknown as Record<string, unknown>)[k];
g.ResizeObserver = class { observe() {} disconnect() {} };
const rect = () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON() {} });
dom.window.HTMLElement.prototype.getBoundingClientRect = rect as never;
const backing = new WeakMap<object, ReturnType<typeof createCanvas>>();
dom.window.HTMLCanvasElement.prototype.getContext = function (this: object) {
  if (!backing.has(this)) backing.set(this, createCanvas(W, H));
  return backing.get(this)!.getContext('2d');
} as never;

const { loadSolverNode } = await import('../src/solverNode');
await loadSolverNode();
const { SketchCanvas } = await import('../src/sketchCanvas');
const ops = await import('../src/sketch/ops');

const out = 'media-dev/phase1';
mkdirSync(out, { recursive: true });
let hint = '';
function fresh() {
  const host = dom.window.document.createElement('div');
  dom.window.document.body.append(host);
  const sc = new SketchCanvas(host as unknown as HTMLElement, { onChange: () => {}, onToolHint: (h) => (hint = h), onMessage: (m) => (hint = m) });
  return sc;
}
const ev = (sc: InstanceType<typeof SketchCanvas>, type: string, p: { x: number; y: number }, extra: object = {}) => {
  const e = new dom.window.MouseEvent(type, { clientX: p.x, clientY: p.y, button: 0, bubbles: true, ...extra });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  sc.canvas.dispatchEvent(e);
};
const scr = (sc: InstanceType<typeof SketchCanvas>, x: number, y: number) => sc.toScreen({ x, y });
function shot(sc: InstanceType<typeof SketchCanvas>, name: string, caption: string) {
  sc.render();
  const c = backing.get(sc.canvas as unknown as object)!;
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = 'rgba(10,12,16,0.9)'; ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = '#e6edf3'; ctx.font = '13px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`${caption}  —  ${sc.constraintStatus()}`, 10, 18);
  ctx.fillStyle = '#9aa6b4'; ctx.fillRect(0, H - 4, 0, 0);
  writeFileSync(`${out}/${name}.png`, c.encodeSync('png'));
  console.log(`wrote ${out}/${name}.png  (${hint.slice(0, 80)})`);
}
const L = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, kind: 'line' as const, a: { x: ax, y: ay }, b: { x: bx, y: by } });

// 1. Construction tools: polygon, slot, arc, rect, circle, construction line.
{
  const sc = fresh();
  sc.loadShapes([{ id: 'r1', kind: 'rect', x: 0, y: 0, w: 120, h: 80 }, { id: 'c1', kind: 'circle', cx: 200, cy: 40, r: 30 }, { ...L('cl', -20, 130, 330, 130), construction: true }]);
  sc.runOp((sk) => ops.polygon(sk, { x: 60, y: 200 }, { x: 105, y: 200 }, 6));
  sc.runOp((sk) => ops.slot(sk, { x: 170, y: 200 }, { x: 290, y: 200 }, 40));
  sc.fit();
  sc.setTool('arc');
  ev(sc, 'pointerdown', scr(sc, 140, 260)); ev(sc, 'pointerup', scr(sc, 140, 260));
  ev(sc, 'pointermove', scr(sc, 300, 260)); ev(sc, 'pointerdown', scr(sc, 300, 260)); ev(sc, 'pointerup', scr(sc, 300, 260));
  ev(sc, 'pointermove', scr(sc, 220, 300));
  shot(sc, '01-draw-tools', 'Rect · circle · polygon · slot · construction line (dashed) · 3-point arc in progress');
}
// 2. Constraints + driving dimensions: fully constrained (white) vs free (blue).
{
  const sc = fresh();
  sc.loadShapes([L('a', 0, 0, 150, 0), L('b', 150, 0, 150, 90), L('c', 150, 90, 0, 90), L('d', 0, 90, 0, 0), L('free', 200, 10, 280, 70)]);
  const d = sc.doc;
  const C = (c: object) => d.addConstraint({ cid: Math.random().toString(36).slice(2), ...c } as never);
  C({ type: 'coincident', p1: { id: 'a', pt: 'b' }, p2: { id: 'b', pt: 'a' } });
  C({ type: 'coincident', p1: { id: 'b', pt: 'b' }, p2: { id: 'c', pt: 'a' } });
  C({ type: 'coincident', p1: { id: 'c', pt: 'b' }, p2: { id: 'd', pt: 'a' } });
  C({ type: 'coincident', p1: { id: 'd', pt: 'b' }, p2: { id: 'a', pt: 'a' } });
  C({ type: 'horizontal', l: { id: 'a' } }); C({ type: 'horizontal', l: { id: 'c' } });
  C({ type: 'vertical', l: { id: 'b' } }); C({ type: 'vertical', l: { id: 'd' } });
  C({ type: 'fix', p: { id: 'a', pt: 'a' }, x: 0, y: 0 });
  C({ type: 'length', l: { id: 'a' }, value: 150 }); C({ type: 'length', l: { id: 'b' }, value: 90 });
  C({ type: 'length', l: { id: 'free' }, value: 100 });
  sc.fit();
  shot(sc, '02-constraints-dimensions', 'Coincident ● · H/V · fix F · driving dimensions — closed profile white (fully constrained), loose line blue');
  sc.editDimension(d.constraints.find((k) => k.type === 'length' && 'l' in k && k.l.id === 'a')!.cid);
  const inp = sc.canvas.parentElement!.querySelector('.dim-edit') as HTMLInputElement;
  inp.value = '200';
  inp.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter' }));
  sc.fit();
  shot(sc, '03-dimension-edited', 'Width dimension changed 150 → 200: the profile follows');
  C({ type: 'hdistance', p1: { id: 'a', pt: 'a' }, p2: { id: 'a', pt: 'b' }, value: 120 });
  sc.say(d.addConstraint({ cid: 'bad', type: 'hdistance', p1: { id: 'a', pt: 'a' }, p2: { id: 'a', pt: 'b' }, value: 120 } as never) ?? 'no conflict?');
  shot(sc, '04-conflict-message', 'Conflicting dimension refused with a plain-language message');
}
// 3. Inference while drawing: endpoint snap + alignment guide.
{
  const sc = fresh();
  sc.loadShapes([L('a', 0, 0, 120, 0), L('b', 120, 0, 120, 80)]);
  sc.fit();
  sc.setTool('line');
  ev(sc, 'pointermove', scr(sc, 120.5, 80.5)); ev(sc, 'pointerdown', scr(sc, 120.5, 80.5)); ev(sc, 'pointerup', scr(sc, 120.5, 80.5));
  ev(sc, 'pointermove', scr(sc, 0.8, 79));
  shot(sc, '05-inference-snap', 'Line tool: started on an endpoint, cursor aligned with another endpoint (guide) — snaps become constraints');
  ev(sc, 'pointermove', scr(sc, 0.4, 0.6));
  shot(sc, '06-endpoint-snap', 'Closing the outline: endpoint snap → coincident');
}
// 4. Modify: offset, trim, fillet, chamfer, mirror, pattern.
{
  const sc = fresh();
  const sq = [L('a', 0, 0, 100, 0), L('b', 100, 0, 100, 100), L('c', 100, 100, 0, 100), L('d', 0, 100, 0, 0)];
  sc.loadShapes(sq);
  sc.runOp((sk) => ops.fillet(sk, { x: 100, y: 100 }, 15));
  sc.runOp((sk) => ops.chamfer(sk, { x: 0, y: 100 }, 12));
  sc.runOp((sk) => ops.offset(sk, sk.shapes.map((s) => s.id), 10, { x: 300, y: 300 }));
  sc.loadShapes([{ id: 'h', kind: 'circle', cx: 160, cy: 20, r: 6 }, { ...L('ax', 220, -20, 220, 130), construction: true }, L('m', 170, 60, 200, 110)]);
  sc.runOp((sk) => ops.pattern(sk, ['h'], { kind: 'rect', nx: 3, ny: 1, dx: 18, dy: 0 }));
  sc.runOp((sk) => ops.mirror(sk, ['m'], 'ax'));
  sc.loadShapes([L('t', 270, 50, 400, 50), L('t1', 300, 0, 300, 100), L('t2', 360, 0, 360, 100)]);
  sc.runOp((sk) => ops.trim(sk, 't', { x: 330, y: 50 }));
  sc.fit();
  shot(sc, '07-modify-tools', 'Fillet + chamfer + offset (closed chain) · rectangular pattern · mirror · trim');
}

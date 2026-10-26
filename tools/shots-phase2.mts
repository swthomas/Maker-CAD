/** Phase 2 screenshots, no browser: the real timeline is evaluated by replicad/OpenCascade in Node, and the
 * resulting kernel meshes are drawn by a small z-buffered software rasteriser into @napi-rs/canvas.
 * Writes PNGs to media-dev/phase2/ only. */
import { mkdirSync } from 'node:fs';
import { loadKernelNode } from '../src/kernelNode';
import { evaluateTimeline } from '../src/kernel/evaluate';
import { meshResult } from '../src/kernel/mesh';
import type { Feature, Timeline } from '../src/features/types';
import type { Shape } from '../src/types';

const out = 'media-dev/phase2';
mkdirSync(out, { recursive: true });
const rc = await loadKernelNode();
import { render } from './lib-softRender.mts';
const rect = (id: string, x: number, y: number, w: number, h: number): Shape => ({ id, kind: 'rect', x, y, w, h });
const circ = (id: string, cx: number, cy: number, r: number): Shape => ({ id, kind: 'circle', cx, cy, r });
const line = (id: string, ax: number, ay: number, bx: number, by: number): Shape => ({ id, kind: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by } });
const E = (id: string, name: string, profile: string, depth: number | string, op: 'new' | 'join' | 'cut' | 'intersect' = 'new', extra: object = {}): Feature => ({ id, name, type: 'extrude', profile, depth, op, ...extra }) as Feature;
const go = (shapes: Shape[], tl: Timeline, name: string, cap: string, o?: Parameters<typeof render>[4]) => render(meshResult(rc, evaluateTimeline(rc, shapes, tl)), name, cap, tl, o);
const T = (features: Feature[], params: Record<string, number> = {}, rollback: number | null = null): Timeline => ({ features, params, rollback });

const plate = [rect('r', 0, 0, 120, 70), rect('boss', 90, 20, 60, 30), circ('c', 0, 35, 14)];
go(plate, T([E('e1', 'Plate', 'r', 'thick'), E('e2', 'Boss', 'boss', 'thick*2', 'join'), E('e3', 'Notch', 'c', 60, 'cut', { start: -10 })], { thick: 18 }), '01-extrude-join-cut', 'Extrude (depth = thick) · Join (thick*2) · Cut (notch) — one B-rep solid');
const base = [rect('r', 0, 0, 120, 70)];
go(base, T([E('e1', 'Plate', 'r', 20), { id: 'f', name: 'Fillet r8', type: 'fillet', radius: 8, edges: 'vertical' }, { id: 'c', name: 'Chamfer 2', type: 'chamfer', distance: 2, edges: 'top' }]), '02-fillet-chamfer', 'Fillet r8 on the vertical edges, then a 2 mm chamfer on the top edges — real rounded / bevelled faces');
go(base, T([E('e1', 'Plate', 'r', 20),
  { id: 'h1', name: 'Simple Ø6', type: 'hole', kind: 'simple', points: [{ x: 20, y: 20 }], diameter: 6, depth: 'through' },
  { id: 'h2', name: 'C-bore Ø6/11', type: 'hole', kind: 'counterbore', points: [{ x: 50, y: 20 }], diameter: 6, cbDiameter: 11, cbDepth: 6, depth: 'through' },
  { id: 'h3', name: 'C-sink Ø6/12', type: 'hole', kind: 'countersink', points: [{ x: 80, y: 20 }], diameter: 6, csDiameter: 12, csAngle: 90, depth: 'through' },
  { id: 'h4', name: 'M8 tapped', type: 'hole', kind: 'tapped', thread: 'M8', points: [{ x: 100, y: 50 }, { x: 20, y: 50 }], diameter: 0, depth: 14 }] as Feature[]), '03-holes', 'Holes: simple · counterbore · countersink · tapped M8 (dashed cosmetic thread + tap-drill note)', { el: 50 });
go([rect('p', 10, 0, 14, 50), rect('lip', 10, 50, 30, 6), line('ax', 0, 0, 0, 10)], T([{ id: 'rv', name: 'Revolve 360°', type: 'revolve', profile: 'p', axis: 'ax', angle: 360, op: 'new' }, { id: 'rv2', name: 'Lip 270°', type: 'revolve', profile: 'lip', axis: 'ax', angle: 270, op: 'join' }] as Feature[]), '04-revolve', 'Revolve: a 360° tube joined with a 270° lip, around a sketch line');
go([rect('a', 10, 0, 40, 20), circ('k', 0, 0, 6)], T([E('e1', 'Bracket', 'a', 8), { id: 'm', name: 'Mirror YZ', type: 'mirror', plane: 'YZ', offset: 0, merge: true }, E('e2', 'Peg', 'k', 30, 'new', { start: 0 }), { id: 'p', name: 'Pattern 4×', type: 'pattern', kind: 'circular', count: 4, cx: 0, cy: 70, totalDeg: 360, merge: false }] as Feature[]), '05-mirror-pattern', 'Mirror (merged) then a circular pattern ×4 of the peg — separate bodies');
go([rect('a', 0, 0, 60, 60), circ('b', 60, 60, 35)], T([E('e1', 'Block', 'a', 30), E('e2', 'Disc', 'b', 30), { id: 'k', name: 'Combine cut', type: 'combine', target: 'e1', tools: ['e2'], op: 'cut', keepTools: false }, { id: 's', name: 'Split @ x=25', type: 'split', plane: 'YZ', offset: 25 }] as Feature[]), '06-combine-split', 'Combine (Block − Disc) then Split at x = 25 → two bodies (shown pulled apart)', { explode: 25 });
go([rect('r', 0, 0, 100, 60)], T([E('e1', 'Box', 'r', 40), { id: 'f', name: 'Fillet r6', type: 'fillet', radius: 6, edges: 'vertical' }, { id: 'sh', name: 'Shell 2 mm', type: 'shell', thickness: 2, openFace: 'top' }] as Feature[]), '07-shell', 'Shell (open top, 2 mm walls) after a vertical fillet', { el: 45 });
const tlFeats = [E('e1', 'Plate', 'r', 'thick'), E('e2', 'Boss', 'boss', 'thick*2', 'join'), { ...E('e3', 'Notch', 'c', 60, 'cut', { start: -10 }), suppressed: true }, { id: 'f', name: 'Fillet r40', type: 'fillet', radius: 40, edges: 'all' }, { id: 'c', name: 'Chamfer 1', type: 'chamfer', distance: 1, edges: 'top' }] as Feature[];
go(plate, T(tlFeats, { thick: 18 }, 4), '08-timeline-states', 'Timeline: Notch cut suppressed (struck), Fillet r40 fails (red, model kept), rollback bar before Chamfer 1 (greyed)');

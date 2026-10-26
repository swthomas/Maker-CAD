/**
 * Shop-ready DXF for one flat part: AutoCAD R12 (AC1009) ASCII, 1:1 mm ($INSUNITS 4), a single layer CUT.
 * Outer profile = one closed POLYLINE (or CIRCLE for a disc); holes = CIRCLE or closed POLYLINE.
 * No dimensions, text, title block or construction geometry. Plus a dependency-free validator.
 */
import type { Pt } from '../csg';
import type { Loop } from '../bodies';
import type { FlatOutline } from './types';
import { ARC_SEGMENTS } from './outline';

export const CUT_LAYER = 'CUT';
/** Sheet-metal flat patterns only: bend centre lines (do NOT cut) and their notes, each on its own layer. */
export const BEND_LAYER = 'BEND';
export const BEND_NOTE_LAYER = 'BEND_NOTES';
export interface DxfBend { line: [Pt, Pt]; note: string }
const n = (v: number) => { const r = Number(v.toFixed(6)); return String(Object.is(r, -0) ? 0 : r); };

export function flatPartDXF(o: FlatOutline, bends: DxfBend[] = []): string {
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), typeof value === 'number' ? n(value) : value);
  const pts = o.outer.kind === 'circle' ? [{ x: o.outer.cx - o.outer.r, y: o.outer.cy - o.outer.r }, { x: o.outer.cx + o.outer.r, y: o.outer.cy + o.outer.r }] : o.outer.pts;
  const x0 = Math.min(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), x1 = Math.max(...pts.map((p) => p.x)), y1 = Math.max(...pts.map((p) => p.y));
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, '4');
  g(9, '$MEASUREMENT'); g(70, '1');
  g(9, '$EXTMIN'); g(10, x0); g(20, y0); g(30, 0);
  g(9, '$EXTMAX'); g(10, x1); g(20, y1); g(30, 0);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  const bent = bends.length > 0; // parts without bends: byte-for-byte the single-layer CUT file (rev 7 outputs)
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, bent ? '2' : '1');
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, '0'); g(3, 'Solid line'); g(72, '65'); g(73, '0'); g(40, 0);
  if (bent) { g(0, 'LTYPE'); g(2, 'DASHED'); g(70, '0'); g(3, 'Dashed __ __ __'); g(72, '65'); g(73, '2'); g(40, 9); g(49, 6); g(49, -3); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, bent ? '3' : '1');
  g(0, 'LAYER'); g(2, CUT_LAYER); g(70, '0'); g(62, '7'); g(6, 'CONTINUOUS');
  if (bent) { g(0, 'LAYER'); g(2, BEND_LAYER); g(70, '0'); g(62, '1'); g(6, 'DASHED'); g(0, 'LAYER'); g(2, BEND_NOTE_LAYER); g(70, '0'); g(62, '3'); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const loop = (l: Loop) => {
    if (l.kind === 'circle') { g(0, 'CIRCLE'); g(8, CUT_LAYER); g(10, l.cx); g(20, l.cy); g(30, 0); g(40, l.r); return; }
    g(0, 'POLYLINE'); g(8, CUT_LAYER); g(66, '1'); g(10, 0); g(20, 0); g(30, 0); g(70, '1');
    for (const p of l.pts) { g(0, 'VERTEX'); g(8, CUT_LAYER); g(10, p.x); g(20, p.y); g(30, 0); }
    g(0, 'SEQEND'); g(8, CUT_LAYER);
  };
  loop(o.outer);
  o.holes.forEach(loop);
  for (const b of bends) {
    g(0, 'LINE'); g(8, BEND_LAYER); g(10, b.line[0].x); g(20, b.line[0].y); g(30, 0); g(11, b.line[1].x); g(21, b.line[1].y); g(31, 0);
    const mx = (b.line[0].x + b.line[1].x) / 2, my = (b.line[0].y + b.line[1].y) / 2, ang = (Math.atan2(b.line[1].y - b.line[0].y, b.line[1].x - b.line[0].x) * 180) / Math.PI;
    const up = ang > 90.5 || ang < -89.5 ? ang + 180 : ang;
    g(0, 'TEXT'); g(8, BEND_NOTE_LAYER); g(10, mx); g(20, my + 1.5); g(30, 0); g(40, 3); g(1, b.note.replace(/°/g, '%%d')); if (Math.abs(up) > 0.01) g(50, up); g(72, '1'); g(11, mx); g(21, my + 1.5); g(31, 0);
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\n') + '\n';
}

// ——— Validation ———
export interface DxfLoop { kind: 'circle' | 'poly'; pts: Pt[]; layer: string; circle?: { cx: number; cy: number; r: number } }
export interface FabDxfCheck {
  ok: boolean;
  errors: string[];
  insunits: number | null;
  entityTypes: Record<string, number>;
  outer: DxfLoop | null;
  holes: DxfLoop[];
  bbox: { w: number; h: number };
  /** Bend centre lines on the BEND layer (sheet-metal flat patterns). */
  bendLines: [Pt, Pt][];
}

/** Minimal R12/R2000 group-code reader: HEADER vars + ENTITIES (CIRCLE, POLYLINE/VERTEX, LWPOLYLINE, anything else counted). */
export function readDXF(text: string): { header: Record<string, string>; entities: { type: string; codes: [number, string][] ; vertices: [number, string][][] }[] } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  const header: Record<string, string> = {};
  const entities: { type: string; codes: [number, string][]; vertices: [number, string][][] }[] = [];
  let section = '';
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION') { section = pairs[i + 1]?.[1] ?? ''; i++; continue; }
    if (c === 0 && v === 'ENDSEC') { section = ''; continue; }
    if (section === 'HEADER' && c === 9) { header[v] = pairs[i + 1]?.[1] ?? ''; continue; }
    if (section !== 'ENTITIES' || c !== 0) continue;
    if (v === 'VERTEX' || v === 'SEQEND') {
      const cur = entities[entities.length - 1];
      if (v === 'VERTEX' && cur?.type === 'POLYLINE') {
        const vc: [number, string][] = [];
        for (let j = i + 1; j < pairs.length && pairs[j][0] !== 0; j++) vc.push(pairs[j]);
        cur.vertices.push(vc);
      }
      continue;
    }
    const codes: [number, string][] = [];
    for (let j = i + 1; j < pairs.length && pairs[j][0] !== 0; j++) codes.push(pairs[j]);
    entities.push({ type: v, codes, vertices: [] });
  }
  return { header, entities };
}

const segX = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};
function inPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
const bboxOf = (pts: Pt[]) => ({ x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) });
function loopsCross(A: Pt[], B: Pt[]): boolean {
  const a = bboxOf(A), b = bboxOf(B);
  if (a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0) return false;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segX(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true;
  return false;
}
function selfCross(A: Pt[]): boolean {
  const N = A.length;
  for (let i = 0; i < N; i++) for (let j = i + 2; j < N; j++) {
    if (i === 0 && j === N - 1) continue;
    if (segX(A[i], A[(i + 1) % N], A[j], A[(j + 1) % N])) return true;
  }
  return false;
}

/** Shop rules: mm, only closed loops on CUT, exactly one outer loop with every hole inside it, no crossings, no duplicates. */
export function validateFabDXF(text: string): FabDxfCheck {
  const errors: string[] = [];
  const { header, entities } = readDXF(text);
  const ins = header.$INSUNITS !== undefined ? Number(header.$INSUNITS) : null;
  if (ins !== 4) errors.push(`$INSUNITS is ${ins} (need 4 = mm)`);
  const types: Record<string, number> = {};
  const loops: DxfLoop[] = [];
  const bendLines: [Pt, Pt][] = [];
  const num = (codes: [number, string][], c: number) => { const f = codes.find((x) => x[0] === c); return f ? Number(f[1]) : NaN; };
  for (const e of entities) {
    types[e.type] = (types[e.type] ?? 0) + 1;
    const layer = e.codes.find((x) => x[0] === 8)?.[1] ?? '0';
    if (layer === BEND_LAYER && e.type === 'LINE') { bendLines.push([{ x: num(e.codes, 10), y: num(e.codes, 20) }, { x: num(e.codes, 11), y: num(e.codes, 21) }]); continue; }
    if (layer === BEND_NOTE_LAYER && e.type === 'TEXT') continue;
    if (layer !== CUT_LAYER) errors.push(`${e.type} on layer ${layer} (only ${CUT_LAYER} allowed)`);
    if (e.type === 'CIRCLE') {
      const cx = num(e.codes, 10), cy = num(e.codes, 20), r = num(e.codes, 40);
      if (!(r > 0) || !Number.isFinite(cx) || !Number.isFinite(cy)) { errors.push('CIRCLE with bad centre/radius'); continue; }
      const pts: Pt[] = []; for (let i = 0; i < ARC_SEGMENTS; i++) { const a = (i / ARC_SEGMENTS) * Math.PI * 2; pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); }
      loops.push({ kind: 'circle', pts, layer, circle: { cx, cy, r } });
    } else if (e.type === 'POLYLINE' || e.type === 'LWPOLYLINE') {
      const closed = (num(e.codes, 70) & 1) === 1;
      if (!closed) errors.push(`${e.type} is open`);
      let pts: Pt[];
      if (e.type === 'POLYLINE') pts = e.vertices.map((v) => ({ x: num(v, 10), y: num(v, 20) }));
      else { const xs = e.codes.filter((c) => c[0] === 10).map((c) => Number(c[1])), ys = e.codes.filter((c) => c[0] === 20).map((c) => Number(c[1])); pts = xs.map((x, i) => ({ x, y: ys[i] })); }
      if (e.codes.some((c) => c[0] === 42 && Number(c[1]) !== 0)) errors.push(`${e.type} has bulges (arcs) — not expected from this exporter`);
      if (pts.length < 3) { errors.push(`${e.type} with ${pts.length} vertices`); continue; }
      for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) { errors.push(`${e.type} has a zero-length segment`); break; } }
      if (selfCross(pts)) errors.push(`${e.type} crosses itself`);
      loops.push({ kind: 'poly', pts, layer });
    } else errors.push(`entity ${e.type} not allowed (only closed POLYLINE/LWPOLYLINE and CIRCLE)`);
  }
  // duplicates
  const keys = loops.map((l) => l.circle ? `c${l.circle.cx.toFixed(4)},${l.circle.cy.toFixed(4)},${l.circle.r.toFixed(4)}` : `p${[...l.pts].map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).sort().join(';')}`);
  if (new Set(keys).size !== keys.length) errors.push('duplicate entities');
  // outer = the loop that contains every other loop
  let outer: DxfLoop | null = null;
  const area = (pts: Pt[]) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j].x * pts[i].y - pts[i].x * pts[j].y; return Math.abs(a / 2); };
  if (loops.length) {
    outer = loops.reduce((m, l) => (area(l.pts) > area(m.pts) ? l : m), loops[0]);
    for (const l of loops) {
      if (l === outer) continue;
      if (!l.pts.every((p) => inPoly(p, outer!.pts))) errors.push('a loop lies outside the outer profile (more than one outer loop)');
      else if (loopsCross(l.pts, outer.pts)) errors.push('a hole crosses the outer profile');
    }
    const holes = loops.filter((l) => l !== outer);
    for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
      if (loopsCross(holes[i].pts, holes[j].pts)) errors.push('two holes cross');
      else if (inPoly(holes[i].pts[0], holes[j].pts) || inPoly(holes[j].pts[0], holes[i].pts)) errors.push('a hole is nested inside another hole (island)');
    }
  } else errors.push('no cut geometry');
  const bb = outer ? bboxOf(outer.pts) : { x0: 0, y0: 0, x1: 0, y1: 0 };
  for (const [a, b] of bendLines) if (!outer || !inPoly({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, outer.pts) || Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) errors.push('a bend line is not inside the part');
  return { ok: errors.length === 0, errors: [...new Set(errors)], insunits: ins, entityTypes: types, outer, holes: loops.filter((l) => l !== outer), bbox: { w: bb.x1 - bb.x0, h: bb.y1 - bb.y0 }, bendLines };
}

/** Sheet composition: views (projected polylines placed at the sheet scale), section hatching and cut lines,
 * dimensions, notes, hole callouts, the BOM table, border and title block → one neutral display list (sheet mm,
 * y up) that the SVG, PDF and DXF writers all draw. */
import type { Proj2D } from './projectKernel';
import { textWidth } from './textWidth';
import { scaleLabel, SHEET_MM, type Dim, type DView, type P2, type Sheet } from './types';

export type Layer = 'border' | 'visible' | 'hidden' | 'center' | 'hatch' | 'dim' | 'text' | 'title' | 'bom';
export type Item =
  | { t: 'line'; pts: number[]; w: number; dash?: number[]; layer: Layer; closed?: boolean }
  | { t: 'fill'; pts: number[]; layer: Layer }
  | { t: 'text'; x: number; y: number; h: number; s: string; anchor: 'start' | 'middle' | 'end'; bold?: boolean; rot?: number; layer: Layer };
export interface Page { w: number; h: number; items: Item[]; name: string }
export interface BomLine { item: number; partNo: string; name: string; qty: number; material: string }
export interface SheetCtx { proj: Record<string, Proj2D>; bom?: BomLine[]; sheetNo?: number; sheetCount?: number }

export const W = { border: 0.7, visible: 0.5, hidden: 0.3, thin: 0.18, cut: 0.6 };
export const TEXT_H = 3;
export const MARGIN = 10;
export const fmt = (v: number): string => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? '0' : String(r); };

const viewLabel = (v: DView) => (v.kind === 'section' ? `SECTION ${v.section?.label ?? 'A'}-${v.section?.label ?? 'A'}` : v.kind === 'iso' ? 'ISOMETRIC' : v.kind.toUpperCase());
export const viewScale = (sheet: Sheet, v: DView): number => v.scale ?? sheet.scale;
/** View-local (model mm) → sheet mm. */
export function toSheet(sheet: Sheet, v: DView, pr: Proj2D | undefined, p: P2): P2 {
  const s = viewScale(sheet, v), b = pr?.box ?? [0, 0, 0, 0];
  return [v.x + (p[0] - (b[0] + b[2]) / 2) * s, v.y + (p[1] - (b[1] + b[3]) / 2) * s];
}
export function fromSheet(sheet: Sheet, v: DView, pr: Proj2D | undefined, p: P2): P2 {
  const s = viewScale(sheet, v), b = pr?.box ?? [0, 0, 0, 0];
  return [(p[0] - v.x) / s + (b[0] + b[2]) / 2, (p[1] - v.y) / s + (b[1] + b[3]) / 2];
}
/** Sheet-space box of a placed view. */
export function viewRect(sheet: Sheet, v: DView, pr: Proj2D | undefined): [number, number, number, number] {
  const s = viewScale(sheet, v), b = pr?.box ?? [0, 0, 0, 0], w = (b[2] - b[0]) * s, h = (b[3] - b[1]) * s;
  return [v.x - w / 2, v.y - h / 2, v.x + w / 2, v.y + h / 2];
}

/** 45° hatch lines inside closed loops (even-odd), spacing in sheet mm. */
export function hatchLines(loops: number[][], spacing = 2.5, angleDeg = 45): number[][] {
  const a = (angleDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const rot = (x: number, y: number): P2 => [x * c + y * s, -x * s + y * c], back = (u: number, v: number): P2 => [u * c - v * s, u * s + v * c];
  const edges: [P2, P2][] = [];
  for (const l of loops) { const n = l.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; edges.push([rot(l[2 * i], l[2 * i + 1]), rot(l[2 * j], l[2 * j + 1])]); } }
  if (!edges.length) return [];
  const vs = edges.flatMap(([p, q]) => [p[1], q[1]]), lo = Math.min(...vs), hi = Math.max(...vs);
  const out: number[][] = [];
  for (let v = Math.ceil(lo / spacing) * spacing; v <= hi; v += spacing) {
    const xs: number[] = [];
    for (const [p, q] of edges) { if ((p[1] <= v) !== (q[1] <= v)) xs.push(p[0] + ((v - p[1]) / (q[1] - p[1])) * (q[0] - p[0])); }
    xs.sort((x, y) => x - y);
    for (let i = 0; i + 1 < xs.length; i += 2) { const A = back(xs[i], v), B = back(xs[i + 1], v); out.push([A[0], A[1], B[0], B[1]]); }
  }
  return out;
}

function arrow(items: Item[], tip: P2, from: P2, len = 3, wid = 1): void {
  const dx = tip[0] - from[0], dy = tip[1] - from[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const bx = tip[0] - ux * len, by = tip[1] - uy * len;
  items.push({ t: 'fill', pts: [tip[0], tip[1], bx - uy * wid, by + ux * wid, bx + uy * wid, by - ux * wid], layer: 'dim' });
}
const line = (items: Item[], pts: number[], layer: Layer, w = W.thin, dash?: number[]) => items.push({ t: 'line', pts, w, layer, ...(dash ? { dash } : {}) });
const text = (items: Item[], x: number, y: number, s: string, o: { h?: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; rot?: number; layer?: Layer } = {}) => items.push({ t: 'text', x, y, s, h: o.h ?? TEXT_H, anchor: o.anchor ?? 'middle', ...(o.bold ? { bold: true } : {}), ...(o.rot ? { rot: o.rot } : {}), layer: o.layer ?? 'dim' });

/** The model value a dimension shows (mm or degrees). */
export function dimValue(d: Dim): number {
  if (d.type === 'linear') return d.dir === 'h' ? Math.abs(d.b[0] - d.a[0]) : d.dir === 'v' ? Math.abs(d.b[1] - d.a[1]) : Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
  if (d.type === 'radial') return d.diameter ? 2 * d.r : d.r;
  if (d.type === 'angle') { const a1 = Math.atan2(d.a[1] - d.v[1], d.a[0] - d.v[0]), a2 = Math.atan2(d.b[1] - d.v[1], d.b[0] - d.v[0]); let x = Math.abs(a2 - a1) * 180 / Math.PI; if (x > 180) x = 360 - x; return x; }
  return 0;
}
export function dimText(d: Dim): string {
  if (d.type === 'radial') return `${d.diameter ? 'Ø' : 'R'}${fmt(d.r * (d.diameter ? 2 : 1))}`;
  if (d.type === 'angle') return `${fmt(dimValue(d))}°`;
  if (d.type === 'hole' || d.type === 'note') return d.text;
  return fmt(dimValue(d));
}

type Box = [number, number, number, number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
/** Box of a text item (anchor middle, baseline at y; rotated by 0 / ±90° only matters for the box shape). */
function textBox(x: number, y: number, s: string, rot = 0, h = TEXT_H): Box {
  const w = textWidth(s, h), r = (rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
  const bw = w * c + h * sn, bh = w * sn + h * c, cx = x - Math.sin(r) * h * 0.35, cy = y + Math.cos(r) * h * 0.35;
  return [cx - bw / 2 - 0.6, cy - bh / 2 - 0.6, cx + bw / 2 + 0.6, cy + bh / 2 + 0.6];
}
/** Slide a label along `dir` (alternating sides, 1.5 mm steps) until its box clears every keep-out box. */
function clearOf(keep: Box[], at: P2, box: (p: P2) => Box, dir: P2, max = 60): P2 {
  if (!keep.length) return at;
  for (let k = 0; k <= max / 1.5; k++) for (const sg of k ? [1, -1] : [1]) {
    const p: P2 = [at[0] + dir[0] * sg * k * 1.5, at[1] + dir[1] * sg * k * 1.5];
    if (!keep.some((b) => overlaps(b, box(p)))) return p;
  }
  return at;
}

function drawDim(items: Item[], sheet: Sheet, d: Dim, ctx: SheetCtx, keep: Box[] = []): void {
  if (d.type === 'note') {
    const lines = d.text.split('\n');
    lines.forEach((l, i) => text(items, d.x, d.y - i * TEXT_H * 1.4, l, { anchor: 'start', layer: 'text' }));
    if (d.leader) {
      // leave from the side of the text that faces the target, so the leader never strikes through the note
      const w = Math.max(...lines.map((l) => textWidth(l, TEXT_H))), st: P2 = d.leader[0] > d.x + w / 2 ? [d.x + w + 1, d.y + 1] : [d.x - 1, d.y + 1];
      line(items, [st[0], st[1], d.leader[0], d.leader[1]], 'dim'); arrow(items, d.leader, st);
    }
    return;
  }
  const v = sheet.views.find((x) => x.id === d.view);
  if (!v) return;
  const pr = ctx.proj[v.id], S = (p: P2) => toSheet(sheet, v, pr, p), sc = viewScale(sheet, v);
  if (d.type === 'linear') {
    const A = S(d.a), B = S(d.b), gap = 1, over = 1.5;
    let n: P2, a2: P2, b2: P2;
    if (d.dir === 'h') { const y = (A[1] + B[1]) / 2 + d.offset; a2 = [A[0], y]; b2 = [B[0], y]; n = [0, Math.sign(d.offset) || 1]; }
    else if (d.dir === 'v') { const x = (A[0] + B[0]) / 2 + d.offset; a2 = [x, A[1]]; b2 = [x, B[1]]; n = [Math.sign(d.offset) || 1, 0]; }
    else { const dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1; n = [-dy / l, dx / l]; a2 = [A[0] + n[0] * d.offset, A[1] + n[1] * d.offset]; b2 = [B[0] + n[0] * d.offset, B[1] + n[1] * d.offset]; if (d.offset < 0) n = [-n[0], -n[1]]; }
    for (const [p, q] of [[A, a2], [B, b2]] as [P2, P2][]) {
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
      if (l > gap) { const ux = dx / l, uy = dy / l; line(items, [p[0] + ux * gap, p[1] + uy * gap, q[0] + ux * over, q[1] + uy * over], 'dim'); }
    }
    line(items, [a2[0], a2[1], b2[0], b2[1]], 'dim');
    arrow(items, a2, b2); arrow(items, b2, a2);
    const mx = (a2[0] + b2[0]) / 2, my = (a2[1] + b2[1]) / 2, ang = Math.atan2(b2[1] - a2[1], b2[0] - a2[0]) * 180 / Math.PI;
    const up = ang > 90.5 || ang < -89.5 ? ang + 180 : ang;
    const off = 1.2, nx = -Math.sin(up * Math.PI / 180), ny = Math.cos(up * Math.PI / 180);
    // keep the value clear of section arrows / letters: slide it along the dimension line
    const ux = Math.cos(up * Math.PI / 180), uy = Math.sin(up * Math.PI / 180), str = dimText(d);
    const [tx, ty] = clearOf(keep, [mx + nx * off, my + ny * off], (p) => textBox(p[0], p[1], str, up), [ux, uy]);
    text(items, tx, ty, str, { rot: Math.abs(up) > 0.01 ? up : undefined });
    return;
  }
  if (d.type === 'radial' || d.type === 'hole') {
    const C = S(d.c), R = d.r * sc, at0 = S(d.at), lines0 = dimText(d).split('\n');
    const wMax = Math.max(...lines0.map((l) => textWidth(l, TEXT_H))), sh0 = at0[0] >= C[0] ? 5 : -5;
    const lbl = (p: P2): Box => { const x0 = sh0 > 0 ? p[0] : p[0] - wMax - 6, top = p[1] + TEXT_H + 0.8; return [x0 - 0.6, top - lines0.length * TEXT_H * 1.4 - 0.6, x0 + wMax + 6.6, top + 0.6]; };
    const T = clearOf(keep, at0, lbl, [0, 1]);
    const dx = T[0] - C[0], dy = T[1] - C[1], l = Math.hypot(dx, dy) || 1;
    const E: P2 = [C[0] + (dx / l) * R, C[1] + (dy / l) * R];
    const shelf = dx >= 0 ? 4 : -4;
    line(items, [E[0], E[1], T[0], T[1], T[0] + shelf, T[1]], 'dim');
    arrow(items, E, T);
    if (d.type === 'radial') line(items, [C[0] - 1.2, C[1], C[0] + 1.2, C[1], NaN, NaN, C[0], C[1] - 1.2, C[0], C[1] + 1.2].filter((x) => !Number.isNaN(x)).slice(0, 4), 'center');
    const lines = dimText(d).split('\n');
    lines.forEach((s, i) => text(items, T[0] + shelf + (shelf > 0 ? 1 : -1), T[1] + 0.8 - i * TEXT_H * 1.4, s, { anchor: shelf > 0 ? 'start' : 'end' }));
    return;
  }
  if (d.type === 'angle') {
    const V = S(d.v), A = S(d.a), B = S(d.b);
    let a1 = Math.atan2(A[1] - V[1], A[0] - V[0]), a2 = Math.atan2(B[1] - V[1], B[0] - V[0]);
    let da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const n = 32, pts: number[] = [];
    for (let i = 0; i <= n; i++) { const t = a1 + (da * i) / n; pts.push(V[0] + d.r * Math.cos(t), V[1] + d.r * Math.sin(t)); }
    line(items, pts, 'dim');
    for (const [P, t] of [[A, a1], [B, a1 + da]] as [P2, number][]) { const lp = Math.hypot(P[0] - V[0], P[1] - V[1]); if (lp < d.r) line(items, [P[0], P[1], V[0] + (d.r + 1.5) * Math.cos(t), V[1] + (d.r + 1.5) * Math.sin(t)], 'dim'); }
    const e1: P2 = [pts[0], pts[1]], e2: P2 = [pts[pts.length - 2], pts[pts.length - 1]];
    arrow(items, e1, [pts[4], pts[5]]); arrow(items, e2, [pts[pts.length - 6], pts[pts.length - 5]]);
    const mid = a1 + da / 2;
    text(items, V[0] + (d.r + 3) * Math.cos(mid), V[1] + (d.r + 3) * Math.sin(mid) - 1, dimText(d));
    void a2;
  }
}

/** Sheet → display list. */
export function buildPage(sheet: Sheet, ctx: SheetCtx): Page {
  const [PW, PH] = SHEET_MM[sheet.size];
  const items: Item[] = [];
  // border: frame with zone marks
  line(items, [MARGIN, MARGIN, PW - MARGIN, MARGIN, PW - MARGIN, PH - MARGIN, MARGIN, PH - MARGIN, MARGIN, MARGIN], 'border', W.border);
  for (const v of sheet.views) {
    const pr = ctx.proj[v.id];
    if (!pr) continue;
    const s = viewScale(sheet, v), b = pr.box, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const T = (l: number[]) => l.map((x, i) => (i % 2 ? v.y + (x - cy) * s : v.x + (x - cx) * s));
    if (pr.hatch.length) {
      const loops = pr.hatch.map(T);
      for (const h of hatchLines(loops)) line(items, h, 'hatch', W.thin);
    }
    for (const l of pr.hidden) line(items, T(l), 'hidden', W.hidden, [2, 1.2]);
    for (const l of pr.visible) line(items, T(l), 'visible', W.visible);
    // centre marks on full circles (holes, bosses) in orthographic views
    if (v.kind !== 'iso') for (const c of pr.circles) if (c.full) {
      const C = toSheet(sheet, v, pr, c.c), r = c.r * s + 2;
      line(items, [C[0] - r, C[1], C[0] + r, C[1]], 'center', W.thin, [6, 1.2, 1, 1.2]); line(items, [C[0], C[1] - r, C[0], C[1] + r], 'center', W.thin, [6, 1.2, 1, 1.2]);
    }
    const r = viewRect(sheet, v, pr);
    // a vertical cutting line (X section) ends below this view with its arrow and letter: drop the label clear of it
    const low = v.kind === 'top' && sheet.views.some((x) => x.section?.axis === 'X') ? 6 : 0;
    text(items, v.x, r[1] - 7 - low, viewLabel(v), { h: 3.5, bold: true, layer: 'text' });
    if (v.scale && v.scale !== sheet.scale) text(items, v.x, r[1] - 11.5 - low, `SCALE ${scaleLabel(v.scale)}`, { h: 2.5, layer: 'text' });
  }
  // section cutting lines on the view where the plane is seen edge-on (their arrows / letters are keep-outs for dimension text)
  const keep: Box[] = [];
  for (const v of sheet.views) {
    if (v.kind !== 'section' || !v.section) continue;
    const { axis, offset, label } = v.section;
    const host = sheet.views.find((x) => x.kind === (axis === 'Z' ? 'front' : 'top'));
    if (!host) continue;
    const pr = ctx.proj[host.id], R = viewRect(sheet, host, pr);
    let a: P2, b: P2, sight: P2;
    if (axis === 'X') { const x = toSheet(sheet, host, pr, [offset, 0])[0]; a = [x, R[1] - 6]; b = [x, R[3] + 6]; sight = [-1, 0]; }
    else if (axis === 'Y') { const y = toSheet(sheet, host, pr, [0, offset])[1]; a = [R[0] - 6, y]; b = [R[2] + 6, y]; sight = [0, 1]; }
    else { const y = toSheet(sheet, host, pr, [0, offset])[1]; a = [R[0] - 6, y]; b = [R[2] + 6, y]; sight = [0, -1]; }
    line(items, [a[0], a[1], b[0], b[1]], 'center', W.thin, [8, 1.5, 1.5, 1.5]);
    for (const e of [a, b]) {
      line(items, [e[0], e[1], e[0] + sight[0] * 7, e[1] + sight[1] * 7], 'dim', W.cut);
      arrow(items, [e[0] + sight[0] * 7, e[1] + sight[1] * 7], e, 3.5, 1.3);
      text(items, e[0] + sight[0] * 9 + (axis === 'X' ? -2 : 0), e[1] + sight[1] * 9 + (axis === 'X' ? 0 : sight[1] > 0 ? 1 : -4), label, { h: 4, bold: true, layer: 'text' });
      const lx = e[0] + sight[0] * 9 + (axis === 'X' ? -2 : 0), ly = e[1] + sight[1] * 9 + (axis === 'X' ? 0 : sight[1] > 0 ? 1 : -4);
      keep.push([Math.min(e[0], e[0] + sight[0] * 7) - 2, Math.min(e[1], e[1] + sight[1] * 7) - 2, Math.max(e[0], e[0] + sight[0] * 7) + 2, Math.max(e[1], e[1] + sight[1] * 7) + 2], textBox(lx, ly, label, 0, 4));
    }
  }
  for (const d of sheet.dims) drawDim(items, sheet, d, ctx, keep);
  if (sheet.kind === 'assembly' && sheet.bom && ctx.bom?.length) bomTable(items, sheet.bom.x, sheet.bom.y, ctx.bom);
  titleBlock(items, sheet, PW, ctx);
  return { w: PW, h: PH, items, name: sheet.name };
}

export const BOM_COLS: [string, number, 'start' | 'middle'][] = [['ITEM', 11, 'middle'], ['PART NO.', 22, 'start'], ['NAME', 40, 'start'], ['QTY', 10, 'middle'], ['MATERIAL', 32, 'start']];
export const bomSize = (rows: number): [number, number] => [BOM_COLS.reduce((s, c) => s + c[1], 0), (rows + 1) * 6];
/** BOM table, top-left corner at (x, y). */
function bomTable(items: Item[], x: number, y: number, rows: BomLine[]): void {
  const [tw, th] = bomSize(rows.length), rh = 6;
  line(items, [x, y, x + tw, y, x + tw, y - th, x, y - th, x, y], 'bom', W.visible);
  for (let r = 1; r <= rows.length; r++) line(items, [x, y - r * rh, x + tw, y - r * rh], 'bom', r === 1 ? W.visible : W.thin);
  let cx = x;
  BOM_COLS.forEach(([h, w, al], i) => {
    if (i) line(items, [cx, y, cx, y - th], 'bom', W.thin);
    const tx = al === 'middle' ? cx + w / 2 : cx + 1.5;
    text(items, tx, y - rh + 1.8, h, { h: 2.5, bold: true, anchor: al, layer: 'bom' });
    rows.forEach((row, k) => { const v = [row.item, row.partNo || '—', row.name, row.qty, row.material || '—'][i]; text(items, tx, y - (k + 2) * rh + 1.8, String(v).slice(0, Math.floor(w / 1.7)), { h: 2.5, anchor: al, layer: 'bom' }); });
    cx += w;
  });
}

/** Title block, bottom-right inside the frame. */
export const TB = { w: 170, h: 34 };
function titleBlock(items: Item[], sheet: Sheet, PW: number, ctx: SheetCtx): void {
  const t = sheet.title, x1 = PW - MARGIN, x0 = x1 - TB.w, y0 = MARGIN, y1 = y0 + TB.h, split = x0 + 92;
  line(items, [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0], 'title', W.border);
  line(items, [split, y0, split, y1], 'title', W.visible);
  line(items, [x0, y1 - 11, split, y1 - 11], 'title', W.thin);
  line(items, [x0, y0 + 8, split, y0 + 8], 'title', W.thin);
  const co = t.company.toUpperCase(), coH = Math.min(4, (split - x0 - 6) / textWidth(co, 1, true));
  text(items, x0 + 3, y1 - 7.5, co, { h: coH, bold: true, anchor: 'start', layer: 'title' });
  text(items, x0 + 3, y1 - 15, 'PART', { h: 2, anchor: 'start', layer: 'title' });
  text(items, x0 + 3, y1 - 21.5, t.part || sheet.name, { h: 5, bold: true, anchor: 'start', layer: 'title' });
  text(items, x0 + 3, y0 + 2.8, 'UNITS mm · THIRD-ANGLE PROJECTION · DO NOT SCALE', { h: 2, anchor: 'start', layer: 'title' });
  const cells: [string, string][] = [['SCALE', scaleLabel(sheet.scale)], ['DATE', t.date], ['REV', t.rev], ['MATERIAL', t.material || '—'], ['SHEET', `${ctx.sheetNo ?? 1} / ${ctx.sheetCount ?? 1}`], ['DWG NO.', t.number || '—'], ['DRAWN', t.drawnBy || '—'], ['SIZE', sheet.size.toUpperCase()]];
  const cw = (x1 - split) / 2, ch = TB.h / 4;
  cells.forEach(([k, v], i) => {
    const cx = split + (i % 2) * cw, cy = y1 - Math.floor(i / 2) * ch;
    if (i % 2) line(items, [cx, cy, cx, cy - ch], 'title', W.thin);
    if (i >= 2 && i % 2 === 0) line(items, [split, cy, x1, cy], 'title', W.thin);
    text(items, cx + 1.5, cy - 2.6, k, { h: 1.8, anchor: 'start', layer: 'title' });
    text(items, cx + 1.5, cy - 6.8, String(v).slice(0, 22), { h: 3, bold: k === 'REV' || k === 'SCALE', anchor: 'start', layer: 'title' });
  });
}

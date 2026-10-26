/** Drawing operations: new sheets, standard-view layout with automatic scale, what the kernel must project, and the
 * snapping / hole-callout helpers the annotation tools use. Pure (no DOM, no kernel). */
import type { HoleF, Timeline } from '../features/types';
import type { BodySpec, Proj2D, ViewSpec } from './projectKernel';
import { bomSize, MARGIN, TB, viewRect } from './sheet';
import { COMPANY, SCALES, SHEET_MM, type Axis, type DView, type DrawingDoc, type P2, type Sheet, type SheetSize, type ViewKind } from './types';

let seq = 0;
export const did = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function newSheet(o: { name: string; size?: SheetSize; kind?: 'part' | 'assembly'; body?: string; material?: string; number?: string; date?: string }): Sheet {
  return {
    id: did('sheet'), name: o.name, size: o.size ?? 'Letter', scale: 1, kind: o.kind ?? 'part', body: o.body ?? 'all', views: [], dims: [], bom: null,
    title: { company: COMPANY, part: o.name, material: o.material ?? '', rev: 'A', date: o.date ?? today(), drawnBy: '', number: o.number ?? '' },
  };
}
export const STANDARD: ViewKind[] = ['front', 'top', 'right', 'iso'];
export function addViews(sheet: Sheet, kinds: ViewKind[] = STANDARD): Sheet {
  const have = new Set(sheet.views.map((v) => v.kind));
  return { ...sheet, views: [...sheet.views, ...kinds.filter((k) => !have.has(k)).map((k) => ({ id: did('view'), kind: k, x: 0, y: 0 }))] };
}
export function nextSectionLabel(sheet: Sheet): string {
  const used = new Set(sheet.views.map((v) => v.section?.label));
  return 'ABCDEFGHJKLMNPRSTUVWXYZ'.split('').find((c) => !used.has(c)) ?? 'Z';
}
export function addSection(sheet: Sheet, axis: Axis, offset: number): Sheet {
  return { ...sheet, views: [...sheet.views, { id: did('view'), kind: 'section', x: 0, y: 0, section: { axis, offset, label: nextSectionLabel(sheet) } }] };
}
/** Kernel requests for a sheet's views. */
export const viewSpecs = (sheet: Sheet): ViewSpec[] => sheet.views.map((v) => ({ key: v.id, kind: v.kind, ...(v.section ? { section: { axis: v.section.axis, offset: v.section.offset } } : {}) }));
/** Free drawing area (inside the frame, above the title block strip). */
export function drawArea(sheet: Sheet): [number, number, number, number] {
  const [W, H] = SHEET_MM[sheet.size];
  return [MARGIN + 6, MARGIN + TB.h + 6, W - MARGIN - 6, H - MARGIN - 6];
}

/** Third-angle layout: front bottom-left, top above it, right beside it, iso top-right, sections in a row to the right;
 * picks the largest standard scale that fits (leaving room for dimensions and the BOM). */
export function autoLayout(sheet: Sheet, proj: Record<string, Proj2D>, bomRows = 0, force?: number): Sheet {
  const [x0, y0, x1, y1] = drawArea(sheet);
  const by = (k: ViewKind) => sheet.views.find((v) => v.kind === k);
  const size = (v?: DView): P2 => { const b = v && proj[v.id]?.box; return b ? [b[2] - b[0], b[3] - b[1]] : [0, 0]; };
  const F = size(by('front')), T = size(by('top')), R = size(by('right'));
  const secs = sheet.views.filter((v) => v.kind === 'section');
  const S = secs.map(size);
  const gap = 20, edge = 10; // room for dimensions between views / at the frame
  const [bw, bh] = sheet.kind === 'assembly' && bomRows ? bomSize(bomRows) : [0, 0];
  // two arrangements: sections in a column to the right, or stacked under the front view (long parts); the one
  // that allows the larger scale wins (ties: the column)
  const sW = (s: number) => (S.length ? Math.max(...S.map((x) => x[0])) * s : 0), sH = (s: number) => S.reduce((a, x) => a + x[1] * s + gap, 0);
  const fits = (s: number, below: boolean) => {
    const col1 = Math.max(F[0], T[0], below ? sW(1) : 0) * s, col2 = R[0] * s, colS = below ? 0 : sW(s);
    const w = col1 + (col2 ? gap + col2 : 0) + (colS ? gap + colS : 0), lift = below ? sH(s) : 0;
    const h1 = lift + (F[1] + T[1]) * s + (T[1] ? gap : 0), h2 = lift + R[1] * s, hS = below ? 0 : sH(s);
    return w + 2 * edge <= x1 - x0 && Math.max(h1, h2, hS + bh) + 2 * edge <= y1 - y0 && (!bw || w + bw + gap <= x1 - x0 + bw * 0.6);
  };
  const pick = (below: boolean) => SCALES.find((x) => fits(x, below));
  const right = pick(false), under = S.length ? pick(true) : undefined;
  const below = force != null ? !fits(force, false) && fits(force, true) : !!under && (!right || under > right);
  const scale = force ?? (below ? under : right) ?? SCALES[SCALES.length - 1];
  const s = scale, col1 = Math.max(F[0], T[0], below ? sW(1) : 0) * s, col2 = R[0] * s, lift = below ? sH(s) : 0;
  const cx1 = x0 + edge + col1 / 2, cx2 = cx1 + col1 / 2 + gap + col2 / 2, cxS = below ? cx1 : (col2 ? cx2 + col2 / 2 : cx1 + col1 / 2) + gap + sW(s) / 2;
  const fy = y0 + edge + lift + (F[1] * s) / 2;
  const views = sheet.views.map((v) => {
    const sz = size(v);
    if (v.kind === 'front') return { ...v, x: cx1, y: fy };
    if (v.kind === 'top') return { ...v, x: cx1, y: fy + (F[1] * s) / 2 + gap + (sz[1] * s) / 2 };
    if (v.kind === 'right') return { ...v, x: cx2, y: fy };
    if (v.kind === 'iso') {
      // the iso goes top-right at the sheet scale when it fits, else at the next smaller standard scale (labelled)
      const left = col2 ? cx2 - col2 / 2 : cx1 + col1 / 2 + gap, bottom = Math.max(fy + (F[1] * s) / 2 + gap, !below && S.length ? y0 + edge + sH(s) : 0);
      const aw = x1 - edge - left, ah = y1 - edge - 8 - bottom - (bh ? bh + 6 : 0);
      const is = SCALES.find((x) => x <= s && sz[0] * x <= aw && sz[1] * x <= ah) ?? SCALES[SCALES.length - 1];
      const { scale: _old, ...rest } = v; void _old;
      return { ...rest, ...(is !== s ? { scale: is } : {}), x: left + (sz[0] * is) / 2, y: bottom + (sz[1] * is) / 2 };
    }
    const i = secs.indexOf(v);
    // column: first section at the bottom; under the front view: first section just below it
    let y = y0 + edge; const order = below ? [...secs].reverse() : secs, j = order.indexOf(v);
    for (let k = 0; k < j; k++) y += size(order[k])[1] * s + gap;
    void i;
    return { ...v, x: cxS, y: y + (sz[1] * s) / 2 };
  });
  // centre the group of views in the free area (the BOM keeps its top-right corner)
  const rects = views.map((v) => { const z = size(v), k = v.scale ?? s; return [v.x - (z[0] * k) / 2, v.y - (z[1] * k) / 2, v.x + (z[0] * k) / 2, v.y + (z[1] * k) / 2]; });
  if (rects.length) {
    const gx0 = Math.min(...rects.map((r) => r[0])), gx1 = Math.max(...rects.map((r) => r[2])), gy0 = Math.min(...rects.map((r) => r[1])), gy1 = Math.max(...rects.map((r) => r[3]));
    const dx = (x0 + x1) / 2 - (gx0 + gx1) / 2 - (bw ? bw * 0.3 : 0), dy = Math.max(0, (y0 + y1) / 2 - (gy0 + gy1) / 2 - (bh ? bh / 2 : 0));
    for (const v of views) { v.x += Math.max(x0 + edge - gx0, Math.min(dx, x1 - edge - gx1)); v.y += dy; }
  }
  const [W, H] = SHEET_MM[sheet.size];
  return { ...sheet, scale, views, bom: sheet.kind === 'assembly' && bomRows ? { x: W - MARGIN - 4 - bw, y: H - MARGIN - 4 } : sheet.bom, dims: sheet.dims };
}

// ——— snapping for the annotation tools (view-local coordinates) ———
export function snapPoint(pr: Proj2D, p: P2, tol: number): P2 | null {
  let best: P2 | null = null, bd = tol;
  const consider = (x: number, y: number) => { const d = Math.hypot(x - p[0], y - p[1]); if (d < bd) { bd = d; best = [x, y]; } };
  for (const l of pr.visible) { consider(l[0], l[1]); consider(l[l.length - 2], l[l.length - 1]); }
  for (const c of pr.circles) consider(c.c[0], c.c[1]);
  return best;
}
export function nearestCircle(pr: Proj2D, p: P2, tol: number): Proj2D['circles'][number] | null {
  let best: Proj2D['circles'][number] | null = null, bd = tol;
  for (const c of pr.circles) { const d = Math.abs(Math.hypot(p[0] - c.c[0], p[1] - c.c[1]) - c.r); if (d < bd) { bd = d; best = c; } }
  return best;
}
/** Nearest straight segment (for angle dimensions): its end points. */
export function nearestSegment(pr: Proj2D, p: P2, tol: number): [P2, P2] | null {
  let best: [P2, P2] | null = null, bd = tol;
  for (const l of pr.visible) {
    if (l.length !== 4) continue;
    const [ax, ay, bx, by] = l, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.min(1, Math.max(0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)) : 0;
    const d = Math.hypot(ax + t * dx - p[0], ay + t * dy - p[1]);
    if (d < bd) { bd = d; best = [[ax, ay], [bx, by]]; }
  }
  return best;
}
/** Intersection of two infinite lines (angle vertex), or null when parallel. */
export function intersect(a: [P2, P2], b: [P2, P2]): P2 | null {
  const [p, q] = a, [r, s] = b, d1: P2 = [q[0] - p[0], q[1] - p[1]], d2: P2 = [s[0] - r[0], s[1] - r[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((r[0] - p[0]) * d2[1] - (r[1] - p[1]) * d2[0]) / den;
  return [p[0] + t * d1[0], p[1] + t * d1[1]];
}

/** Callout text for a hole of diameter `d` (mm): from the timeline's hole features when one matches
 * (“2× Ø8 THRU”, “Ø5 ↧ 12”, “Ø6 THRU · ⌴ Ø11 ↧ 6”, “M6 TAP ↧ 15”), else just the diameter. */
export function holeCallout(tl: Timeline | undefined, d: number): string {
  const num = (v: unknown) => (typeof v === 'number' ? v : tl?.params?.[String(v)] ?? Number(v));
  const f = (v: number) => String(Math.round(v * 100) / 100);
  const hole = tl?.features.find((x): x is HoleF => x.type === 'hole' && !x.suppressed && Math.abs(num(x.diameter) - d) < 0.02);
  if (!hole) return `Ø${f(d)}`;
  const n = hole.points.length, cnt = n > 1 ? `${n}× ` : '';
  const depth = hole.depth === 'through' ? 'THRU' : `↧ ${f(num(hole.depth))}`;
  if (hole.kind === 'tapped' && hole.thread) return `${cnt}${hole.thread} TAP ${depth}`;
  if (hole.kind === 'counterbore') return `${cnt}Ø${f(d)} ${depth}\n⌴ Ø${f(num(hole.cbDiameter))} ↧ ${f(num(hole.cbDepth))}`;
  if (hole.kind === 'countersink') return `${cnt}Ø${f(d)} ${depth}\n⌵ Ø${f(num(hole.csDiameter))} × ${f(num(hole.csAngle ?? 90))}°`;
  return `${cnt}Ø${f(d)} ${depth}`;
}
/** Active sheet (or null). */
export const activeSheet = (dw: DrawingDoc): Sheet | null => dw.sheets.find((s) => s.id === dw.active) ?? dw.sheets[0] ?? null;
export const replaceSheet = (dw: DrawingDoc, s: Sheet): DrawingDoc => ({ ...dw, sheets: dw.sheets.map((x) => (x.id === s.id ? s : x)) });
/** Which view (if any) is under a sheet point. */
export function viewAt(sheet: Sheet, proj: Record<string, Proj2D>, p: P2, pad = 4): DView | null {
  for (const v of [...sheet.views].reverse()) { const r = viewRect(sheet, v, proj[v.id]); if (p[0] >= r[0] - pad && p[0] <= r[2] + pad && p[1] >= r[1] - pad && p[1] <= r[3] + pad) return v; }
  return null;
}
export type { BodySpec };

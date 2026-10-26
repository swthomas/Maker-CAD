/**
 * 2D sketcher. World units are millimetres with +Y up (same frame as the DXF export).
 * Screen = world × scale + offset (Y flipped). Middle/right-drag pans, wheel zooms about the cursor, right-click
 * (without dragging) opens the context menu. Drawing: drag, or click–move–click; while drawing, type numbers
 * (Tab between fields, Enter commits, Esc cancels). Typed sizes become driving dimensions; snapping to a point or
 * curve, or drawing nearly level/plumb, adds the matching constraint (inference).
 */
import { perfOff } from './perfFlags';
import { closedFor, closedProfiles, type LoopShape } from './bodies';
import { DimHud, type HudTool } from './dimHud';
import { hitTest, moveShape, normalizeRect } from './geometry';
import { circleFromTyped, lineAngleDeg, lineFromTyped, rectFromTyped } from './shapeEdit';
import { SketchDoc } from './sketchDoc';
import { constraintShapes, isDimension, newCid, pointRoles, type CRef, type PRef, type PtRole, type SketchConstraint } from './sketch/constraints';
import { add, angOf, arcEnd, arcStart, arcThrough, d2, getPoint, lineOf, mul, nearestOn, norm, perp, polar, rectCorners, segOf, shapeBox, sub, tessellate } from './sketch/geom2';
import { snapSketch, type Snap } from './sketch/infer';
import * as ops from './sketch/ops';
import { createId, type DocumentState, type Part3D, type Point, type Shape, type Tool } from './types';
import { fmtLen, type Units } from './units';
import { lengthField, type LengthField } from './lengthField';

export interface SketchCallbacks {
  onChange: (state: DocumentState) => void;
  onToolHint: (hint: string) => void;
  onCursor?: (p: Point | null, snap: string, gridStep: number) => void;
  /** Right-click without dragging: what is under the cursor (after selecting it). */
  onContextMenu?: (screen: { x: number; y: number }, target: { shapeId: string | null; cid: string | null; world: Point }) => void;
  /** Tool finished / asks to go back to Select (e.g. after a one-shot constraint). */
  onToolDone?: () => void;
  /** Plain-language message for the hint bar (errors and confirmations). */
  onMessage?: (text: string) => void;
}

type Draft = { tool: HudTool | 'arc'; start: Point; live: Point; mode: 'drag' | 'click'; stage: number; pts: Point[]; startSnap: Snap | null; endSnap?: Snap | null; typedLen?: boolean };
type Pick = { kind: 'point'; ref: PRef; p: Point } | { kind: 'curve'; ref: CRef; p: Point };
type HitBox = { cid: string; x: number; y: number; w: number; h: number; dim: boolean };

const GRID_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
export const TOOL_HINTS: Record<Tool, string> = {
  select: 'Select · click a shape (Shift adds) · drag a point or shape · drag on empty space to box-select · double-click a dimension to change it · right-click for more',
  line: 'Line · click start, then type length ⇥ angle and Enter (or click end) · chains until Esc · near-level lines snap Horizontal/Vertical',
  rect: 'Rectangle · click a corner, then type W ⇥ H and Enter (or drag / click opposite corner)',
  circle: 'Circle · click the centre, then type Ø (or ⇥ r) and Enter (or drag / click a radius)',
  arc: 'Arc · click the start, click the end, then move to bend it and click (3-point arc)',
  polygon: 'Polygon · click the centre, then type R ⇥ sides and Enter (or click a corner) · stays regular',
  slot: 'Slot · click the first centre, click the second (or type L ⇥ angle), then set the width W',
  extrude: 'Extrude · select a closed profile (rectangle, circle, or closed chain of lines/arcs), set Depth, press Extrude',
  offset: 'Offset · select shape(s) (or click one), set Distance, then click the side to offset toward',
  trim: 'Trim · click the piece of a curve to cut away (between the curves that cross it)',
  extend: 'Extend · click near the end of a line or arc to lengthen it to the next curve',
  fillet: 'Fillet · set Radius, then click a corner where two lines meet',
  chamfer: 'Chamfer · set Distance, then click a corner where two lines meet',
  mirror: 'Mirror · select the shapes first, then click the line to mirror across',
  dimension: 'Dimension · click a line (length), circle (Ø), arc (R), or two points (distance) · select two lines then D for an angle · type the value',
  coincident: 'Coincident · click two points (or a point then a curve to put it on the curve)',
  parallel: 'Parallel · click two lines',
  perpendicular: 'Perpendicular · click two lines',
  tangent: 'Tangent · click a line and an arc/circle (or two arcs/circles)',
  equal: 'Equal · click two lines (same length) or two circles/arcs (same radius)',
  fix: 'Fix · click a point (or a whole shape) to pin it where it is',
  horizontal: 'Horizontal · click a line',
  vertical: 'Vertical · click a line',
};
const CONSTRAINT_TOOLS = new Set<Tool>(['coincident', 'parallel', 'perpendicular', 'tangent', 'equal', 'fix', 'horizontal', 'vertical', 'dimension']);
const OPTION_TOOLS: Partial<Record<Tool, { key: 'offset' | 'fillet' | 'chamfer'; label: string }>> = {
  offset: { key: 'offset', label: 'Distance' }, fillet: { key: 'fillet', label: 'Radius' }, chamfer: { key: 'chamfer', label: 'Distance' },
};
const COLOR = { free: '#6cb4ff', fully: '#f3f6fa', sel: '#f2b45a', draft: '#5fb3ff', constr: '#c9a46a', glyph: '#ffd166', dim: '#9fe0b0' };
const mkC = (type: SketchConstraint['type'], rest: object): SketchConstraint => ({ cid: newCid(), type, ...rest }) as unknown as SketchConstraint;

export class SketchCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly doc = new SketchDoc();
  private ctx: CanvasRenderingContext2D;
  private host: HTMLElement;
  private cbs: SketchCallbacks;
  private hud: DimHud;
  private tool: Tool = 'select';
  private units: Units = 'mm';
  private scale = 1.6; // px per mm
  private ox = 60;
  private oy = 400;
  private draft: Draft | null = null;
  private hover: Point | null = null;
  private hoverScreen: Point = { x: 0, y: 0 };
  private snap: Snap | null = null;
  private snapKind = 'none';
  private pan: { x: number; y: number; ox: number; oy: number; moved: number; button: number } | null = null;
  private move: { start: Point; ids: string[]; origs: Shape[] } | null = null;
  private pointDrag: { ref: PRef; orig: Shape } | null = null;
  private box: { a: Point; b: Point } | null = null;
  private picks: Pick[] = [];
  private hits: HitBox[] = [];
  private hoverId: string | null = null;
  /** Collapsed constraint clusters (badge cid → shape ids). */
  private clusters = new Map<string, string[]>();
  private dpr = 1;
  private message: { text: string; until: number } | null = null;
  private fitted = false;
  private optsEl: HTMLDivElement;
  private dimEdit: HTMLInputElement;
  private dimField: LengthField | null = null;
  /** Tool option values (mm): offset distance, fillet radius, chamfer distance. */
  readonly options = { offset: 10, fillet: 6, chamfer: 5 };

  constructor(host: HTMLElement, cbs: SketchCallbacks) {
    this.host = host;
    this.cbs = cbs;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sketch-canvas';
    this.canvas.tabIndex = 0;
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.hud = new DimHud(host, { onCommit: () => this.commitDraft(true), onCancel: () => this.cancelDraft(), onInput: () => this.render() });
    this.optsEl = document.createElement('div');
    this.optsEl.className = 'tool-options hidden';
    this.optsEl.dataset.testid = 'tool-options';
    host.appendChild(this.optsEl);
    this.dimEdit = document.createElement('input');
    this.dimEdit.className = 'dim-edit hidden';
    this.dimEdit.dataset.testid = 'dim-edit';
    this.dimEdit.type = 'text';
    this.dimEdit.addEventListener('keydown', (e) => this.onDimEditKey(e));
    host.appendChild(this.dimEdit);

    this.canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.onUp(e));
    this.canvas.addEventListener('dblclick', (e) => this.onDblClick(e));
    this.canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.cbs.onCursor?.(null, 'none', this.gridStep());
      this.render();
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.canvas.addEventListener('keydown', (e) => this.onKey(e));

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.emit();
  }

  get state(): DocumentState { return this.doc.state; }
  /** Re-emit and redraw (e.g. once the solver has loaded, so colouring appears). */
  refresh(): void { this.emit(); }
  get activeTool(): Tool { return this.tool; }

  // ——— public API ———
  setTool(tool: Tool): void {
    this.cancelDraft();
    this.picks = [];
    this.closeDimEdit();
    // Constraint commands apply straight to a matching selection (select two lines, press "Parallel").
    if (CONSTRAINT_TOOLS.has(tool) && this.applyToSelection(tool)) {
      this.tool = 'select';
      this.cbs.onToolDone?.();
      this.emit();
      return;
    }
    this.tool = tool;
    this.canvas.style.cursor = tool === 'select' || tool === 'extrude' ? 'default' : 'crosshair';
    this.cbs.onToolHint(TOOL_HINTS[tool]);
    this.renderOptions();
    this.render();
  }

  setUnits(u: Units): void {
    this.units = u;
    if (this.dimField && !this.dimEdit.classList.contains('hidden')) this.dimField.setUnits(u); // the open box redraws in u
    this.doc.fmtLen = (mm) => `${fmtLen(mm, u)} ${u}`;
    if (this.draft && this.draft.tool !== 'arc') { this.hud.close(); this.hud.open(this.draft.tool, u); }
    // the tool options box keeps what is typed in it: converted to u like the dimension box (not rebuilt, which lost it)
    if (this.optField?.input.isConnected && this.optFor === this.tool) { this.optField.setUnits(u); if (this.optUnit) this.optUnit.textContent = ` ${u}`; }
    else this.renderOptions();
    this.render();
  }

  /** Extrude the selected profile by `depth` mm. Returns an error string or null. */
  extrudeSelected(depth: number, op: 'new' | 'cut' = 'new'): string | null {
    const r = this.doc.extrude(depth, this.doc.state.selectedId, op);
    if (typeof r === 'string') { this.flash(r); return r; }
    this.flash(`Extruded ${fmtLen(depth, this.units)} ${this.units}`);
    this.emit();
    return null;
  }

  updateShape(next: Shape): void {
    if (this.doc.updateShape(next)) this.emit();
    else if (this.doc.lastError) this.say(this.doc.lastError);
  }
  setSolidDepth(id: string, depth: number): void { if (this.doc.setSolidDepth(id, depth)) this.emit(); }
  setSolidMaterial(id: string, material: string | null): void { if (this.doc.setSolidMaterial(id, material)) this.emit(); }
  // ——— 3D parts (imported pieces) ———
  selectParts(ids: string[]): void { this.doc.selectParts(ids); this.emit(); }
  updatePart(next: Part3D): void { if (this.doc.updatePart(next)) this.emit(); }
  updateParts(next: Part3D[]): void { if (this.doc.updateParts(next)) this.emit(); }
  /** Returns an error message, or null when applied. */
  setParameter(name: string, value: number, opts: { snap?: boolean } = {}): string | null {
    const err = this.doc.setParameter(name, value, opts);
    if (!err) this.emit();
    return err;
  }
  /** Accent on/off (its parameter overrides apply / lift). Returns an error message, or null when applied. */
  setAccent(id: string, enabled: boolean): string | null {
    const err = this.doc.setAccent(id, enabled);
    if (!err) this.emit();
    return err;
  }
  /** Load a whole document: one undo step (undoable = true) or a silent reset (autosave restore). */
  setDocument(state: DocumentState, undoable = true): void {
    this.cancelDraft();
    if (undoable) this.doc.load(state);
    else this.doc.reset(state);
    this.fit();
    this.emit();
  }
  undo(): void {
    if (this.draft) return this.cancelDraft();
    if (this.doc.undo()) this.emit();
  }
  redo(): void { if (this.doc.redo()) this.emit(); }
  deleteSelected(): void { if (this.doc.deleteSelected()) this.emit(); }
  loadShapes(shapes: Shape[]): void {
    for (const s of shapes) this.doc.addShape(s);
    this.doc.select(null);
    this.fit();
    this.emit();
  }
  selectAll(): void { this.doc.selectMany(this.doc.state.shapes.map((s) => s.id)); this.emit(); }
  /** Run a pure sketch op against the current document; reports its error in plain language. */
  runOp(fn: (sk: ops.Sk) => ops.Op): string | null {
    const s = this.doc.state;
    const r = fn({ shapes: s.shapes, constraints: s.constraints ?? [], solids: s.solids });
    const err = this.doc.applyOp(r);
    if (err) this.say(err);
    else if (typeof r !== 'string' && r.message) this.say(r.message);
    this.emit();
    return err;
  }
  toggleConstruction(): string | null { return this.runOp((sk) => ops.toggleConstruction(sk, this.doc.selection)); }
  pattern(spec: ops.PatternSpec): string | null { return this.runOp((sk) => ops.pattern(sk, this.doc.selection, spec)); }
  /** Constrained/unconstrained summary for the status bar. */
  constraintStatus(): string {
    const shapes = this.doc.state.shapes;
    if (!shapes.length) return '–';
    const a = this.doc.analysis();
    if (!a) return 'solver loading…';
    const free = shapes.filter((s) => !a.fully.has(s.id)).length;
    return free === 0 ? 'fully constrained ✓' : `${free} shape${free > 1 ? 's' : ''} free (blue) · ${a.dof} DOF`;
  }
  /** Start editing a dimension's value (inline box at its label). */
  editDimension(cid: string): void {
    const c = this.doc.constraints.find((k) => k.cid === cid);
    if (!c || !isDimension(c)) return;
    this.render();
    const hb = this.hits.find((h) => h.cid === cid);
    const at = hb ? { x: hb.x + hb.w / 2, y: hb.y + hb.h / 2 } : { x: 100, y: 100 };
    this.dimEdit.dataset.cid = cid;
    // the shared length field: stored precision (≤ 3 dp mm / 4 in), the unit it shows remembered, redrawn on a switch
    this.dimField = lengthField(this.dimEdit, { units: this.units, unitless: c.type === 'angle', mm: () => {
      const k = this.doc.constraints.find((q) => q.cid === cid);
      return k && isDimension(k) ? k.value : undefined;
    } });
    this.dimEdit.style.left = `${Math.max(4, at.x - 40)}px`;
    this.dimEdit.style.top = `${Math.max(4, at.y - 12)}px`;
    this.dimEdit.classList.remove('hidden', 'bad');
    this.dimEdit.focus();
    this.dimEdit.select();
  }

  /** Zoom to fit all shapes (or a 300 × 200 mm area around the origin if empty). */
  fit(): void {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    let minX = 0, minY = 0, maxX = 300, maxY = 200;
    if (this.doc.state.shapes.length) {
      minX = minY = Infinity;
      maxX = maxY = -Infinity;
      for (const s of this.doc.state.shapes) {
        const b = shapeBox(s);
        minX = Math.min(minX, b.x0); minY = Math.min(minY, b.y0);
        maxX = Math.max(maxX, b.x1); maxY = Math.max(maxY, b.y1);
      }
    }
    const pad = 70;
    const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
    this.scale = Math.min((r.width - 2 * pad) / w, (r.height - 2 * pad) / h, 40);
    this.ox = (r.width - w * this.scale) / 2 - minX * this.scale;
    this.oy = (r.height + h * this.scale) / 2 + minY * this.scale;
    this.fitted = true;
    this.render();
  }

  // ——— coordinate transforms ———
  toWorld(sx: number, sy: number): Point { return { x: (sx - this.ox) / this.scale, y: (this.oy - sy) / this.scale }; }
  toScreen(p: Point): Point { return { x: p.x * this.scale + this.ox, y: this.oy - p.y * this.scale }; }
  private gridStep(): number { return GRID_STEPS.find((s) => s * this.scale >= 9) ?? 1000; }
  private local(e: PointerEvent | WheelEvent | MouseEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private snapped(sp: Point, exclude: string[] = [], refs: Point[] = [], off = false): Point {
    const raw = this.toWorld(sp.x, sp.y);
    const res = snapSketch(raw, this.doc.state.shapes, { tol: 10 / this.scale, grid: this.gridStep(), exclude: new Set(exclude), refs, off });
    this.snap = res;
    this.snapKind = res.kind === 'grid' ? `grid ${this.gridStep()} mm` : res.kind;
    return res.point;
  }

  // ——— picking ———
  private shapeAt(w: Point): Shape | null {
    const tol = 6 / this.scale;
    const shapes = this.doc.state.shapes;
    let best: Shape | null = null, bd = Infinity;
    for (let i = shapes.length - 1; i >= 0; i--) {
      const d = nearestOn(shapes[i], w).d;
      if (d <= tol && d < bd) { bd = d; best = shapes[i]; }
    }
    if (best) return best;
    for (let i = shapes.length - 1; i >= 0; i--) if (hitTest(shapes[i], w, tol)) return shapes[i];
    return null;
  }
  private pointAt(w: Point, preferIds: string[] = []): { ref: PRef; p: Point } | null {
    let best: { ref: PRef; p: Point } | null = null, bd = 8 / this.scale;
    for (const s of this.doc.state.shapes) {
      for (const r of pointRoles(s)) {
        const p = getPoint(s, r)!;
        const d = d2(p, w) - (preferIds.includes(s.id) ? 1e-6 : 0);
        if (d <= bd) { bd = d; best = { ref: { id: s.id, pt: r }, p }; }
      }
    }
    return best;
  }
  private curveRefAt(s: Shape, w: Point): CRef {
    if (s.kind !== 'rect') return { id: s.id };
    const c = rectCorners(s);
    let bi = 0, bd = Infinity;
    for (let i = 0; i < 4; i++) { const d = nearestOn({ kind: 'line', id: '', a: c[i], b: c[(i + 1) % 4] }, w).d; if (d < bd) { bd = d; bi = i; } }
    return { id: s.id, edge: bi };
  }
  private hitConstraint(sp: Point): HitBox | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (sp.x >= h.x - 2 && sp.x <= h.x + h.w + 2 && sp.y >= h.y - 2 && sp.y <= h.y + h.h + 2) return h;
    }
    return null;
  }

  // ——— input ———
  private onDown(e: PointerEvent): void {
    this.canvas.focus();
    this.closeDimEdit();
    const sp = this.local(e);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey && this.tool !== 'select')) {
      this.pan = { x: sp.x, y: sp.y, ox: this.ox, oy: this.oy, moved: 0, button: e.button };
      this.canvas.setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const w = this.toWorld(sp.x, sp.y);
    if (this.tool === 'select') return this.selectDown(e, sp, w);
    if (this.tool === 'extrude') {
      const hit = this.shapeAt(w);
      this.doc.select(hit ? hit.id : null);
      this.emit();
      return;
    }
    if (this.isDrawTool()) {
      const p = this.snapped(sp, [], this.draft ? [this.draft.start] : [], e.altKey);
      const snap = this.snap;
      if (this.draft) {
        if (this.draft.mode === 'click' || this.draft.tool === 'arc' || this.draft.tool === 'slotw') { this.draft.live = p; this.draft.endSnap = snap; this.clickDraft(); }
        return;
      }
      const t = this.tool === 'arc' ? 'arc' : (this.tool as HudTool);
      this.startDraft(t, p, t === 'arc' || t === 'polygon' || t === 'slot' ? 'click' : 'drag', snap);
      this.canvas.setPointerCapture?.(e.pointerId);
      return;
    }
    this.toolClick(w, e.shiftKey);
  }

  private selectDown(e: PointerEvent, sp: Point, w: Point): void {
    const hb = this.hitConstraint(sp);
    if (hb && this.clusters.has(hb.cid)) {
      this.doc.selectMany(this.clusters.get(hb.cid)!);
      this.emit();
      return;
    }
    if (hb) {
      this.doc.selectConstraint(hb.cid);
      this.emit();
      return;
    }
    const sel = this.doc.selection;
    const pt = this.pointAt(w, sel);
    if (pt && !e.shiftKey) {
      const shape = this.doc.state.shapes.find((s) => s.id === pt.ref.id)!;
      if (!sel.includes(shape.id)) this.doc.select(shape.id);
      this.doc.beginLive();
      this.pointDrag = { ref: pt.ref, orig: structuredClone(shape) };
      this.canvas.setPointerCapture?.(e.pointerId);
      this.emit();
      return;
    }
    const hit = this.shapeAt(w);
    if (hit) {
      if (e.shiftKey) { this.doc.select(hit.id, true); this.emit(); return; }
      if (!sel.includes(hit.id)) this.doc.select(hit.id);
      const ids = this.doc.selection;
      this.doc.beginLive();
      this.move = { start: w, ids, origs: ids.map((id) => structuredClone(this.doc.state.shapes.find((s) => s.id === id)!)) };
      this.canvas.setPointerCapture?.(e.pointerId);
      this.emit();
      return;
    }
    if (!e.shiftKey) this.doc.select(null);
    this.box = { a: w, b: w };
    this.canvas.setPointerCapture?.(e.pointerId);
    this.emit();
  }

  private onMove(e: PointerEvent): void {
    const sp = this.local(e);
    this.hoverScreen = sp;
    if (this.pan) {
      this.pan.moved = Math.max(this.pan.moved, Math.hypot(sp.x - this.pan.x, sp.y - this.pan.y));
      this.ox = this.pan.ox + (sp.x - this.pan.x);
      this.oy = this.pan.oy + (sp.y - this.pan.y);
      this.render();
      return;
    }
    const w = this.toWorld(sp.x, sp.y);
    if (this.pointDrag) {
      const p = this.snapped(sp, [this.pointDrag.ref.id], [], e.altKey);
      const next = withPoint(this.pointDrag.orig, this.pointDrag.ref.pt, p);
      const st = this.doc.state;
      this.doc.live({ ...st, shapes: st.shapes.map((s) => (s.id === next.id ? next : s)) }, [this.pointDrag.ref]);
      this.hover = p;
      this.emit();
      return;
    }
    if (this.move) {
      const p = this.snapped(sp, this.move.ids, [], e.altKey);
      const dx = p.x - this.move.start.x, dy = p.y - this.move.start.y;
      const moved = new Map(this.move.origs.map((o) => [o.id, moveShape(o, dx, dy)]));
      const st = this.doc.state;
      const dragged = this.move.origs.flatMap((o) => pointRoles(o).map((pt) => ({ id: o.id, pt })));
      this.doc.live({ ...st, shapes: st.shapes.map((s) => moved.get(s.id) ?? s) }, dragged);
      this.emit();
      return;
    }
    if (this.box) { this.box.b = w; this.render(); return; }
    if (this.tool === 'select') { const h = this.shapeAt(w)?.id ?? null; if (h !== this.hoverId) { this.hoverId = h; this.render(); } }
    this.hover = this.isDrawTool() || this.tool === 'offset' ? this.snapped(sp, [], this.draft ? [this.draft.start] : [], e.altKey) : w;
    if (!this.isDrawTool()) { this.snapKind = 'none'; this.snap = null; }
    if (this.draft) {
      this.draft.live = this.hover;
      this.draft.endSnap = this.snap;
      this.hud.moveTo(sp.x, sp.y);
    }
    this.cbs.onCursor?.(this.hover, this.snapKind, this.gridStep());
    this.render();
  }

  private onUp(e: PointerEvent): void {
    const sp = this.local(e);
    if (this.pan) {
      const p = this.pan;
      this.pan = null;
      if (p.button === 2 && p.moved < 4) this.openContext(sp);
      return;
    }
    if (this.pointDrag || this.move) {
      this.pointDrag = null;
      this.move = null;
      this.doc.endLive();
      this.emit();
      return;
    }
    if (this.box) {
      const { a, b } = this.box;
      this.box = null;
      if (d2(a, b) * this.scale > 4) {
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        const inside = this.doc.state.shapes.filter((s) => { const bb = shapeBox(s); return bb.x0 >= x0 && bb.x1 <= x1 && bb.y0 >= y0 && bb.y1 <= y1; }).map((s) => s.id);
        const keep = e.shiftKey ? this.doc.selection : [];
        this.doc.selectMany([...new Set([...keep, ...inside])]);
      }
      this.emit();
      return;
    }
    const d = this.draft;
    if (d && d.mode === 'drag') {
      const w = this.snapped(sp, [], [d.start], e.altKey);
      if (d2(w, d.start) * this.scale < 4) { d.mode = 'click'; this.render(); return; }
      d.live = w;
      d.endSnap = this.snap;
      this.commitDraft(false);
    }
  }

  private onDblClick(e: MouseEvent): void {
    const sp = this.local(e);
    const hb = this.hitConstraint(sp);
    if (hb?.dim) this.editDimension(hb.cid);
  }

  private openContext(sp: Point): void {
    const w = this.toWorld(sp.x, sp.y);
    const hb = this.hitConstraint(sp);
    let shapeId: string | null = null;
    if (hb) this.doc.selectConstraint(hb.cid);
    else {
      const hit = this.shapeAt(w);
      shapeId = hit?.id ?? null;
      if (hit && !this.doc.selection.includes(hit.id)) this.doc.select(hit.id);
    }
    this.emit();
    const r = this.canvas.getBoundingClientRect();
    this.cbs.onContextMenu?.({ x: r.left + sp.x, y: r.top + sp.y }, { shapeId, cid: hb?.cid ?? null, world: w });
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const sp = this.local(e);
    const before = this.toWorld(sp.x, sp.y);
    const k = Math.exp(-e.deltaY * 0.0015);
    this.scale = Math.min(200, Math.max(0.05, this.scale * k));
    this.ox = sp.x - before.x * this.scale;
    this.oy = sp.y + before.y * this.scale;
    this.cbs.onCursor?.(this.hover, this.snapKind, this.gridStep());
    this.render();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey) return;
    if (this.isDrawTool() && this.tool !== 'arc' && /^[0-9.\-]$/.test(e.key)) {
      // Typing a number starts a shape at the cursor (if not already drawing) and focuses the HUD.
      e.preventDefault();
      e.stopPropagation();
      if (!this.draft) this.startDraft(this.tool as HudTool, this.hover ?? { x: 0, y: 0 }, 'click', this.snap);
      this.hud.focusWith(e.key);
      return;
    }
    if (e.key === 'Enter' && this.draft) { e.preventDefault(); this.commitDraft(true); }
    else if (e.key === 'Escape') {
      if (this.draft) this.cancelDraft();
      else if (this.picks.length) { this.picks = []; this.render(); }
      else { this.doc.select(null); this.emit(); }
    } else if (e.key === 'Tab' && this.draft) { e.preventDefault(); this.hud.focusFirst(); }
  }

  private onDimEditKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') { this.closeDimEdit(); this.canvas.focus(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const cid = this.dimEdit.dataset.cid ?? '';
    const c = this.doc.constraints.find((k) => k.cid === cid);
    if (!c) return this.closeDimEdit();
    if (c.type === 'angle') this.dimEdit.value = this.dimEdit.value.replace('°', '');
    const r = this.dimField?.read() ?? { kind: 'error' as const, message: '' };
    if (r.kind === 'same') { this.closeDimEdit(); this.canvas.focus(); return; } // nothing changed: store nothing
    if (r.kind === 'error') { this.dimEdit.classList.add('bad'); this.say(`${r.message ? `${r.message} — ` : ''}try 120, 2in, 3/4", 300/2`); return; }
    const err = this.doc.setDimension(cid, r.mm);
    if (err) { this.dimEdit.classList.add('bad'); this.say(err); return; }
    this.closeDimEdit();
    this.canvas.focus();
    this.emit();
  }
  private closeDimEdit(): void { this.dimEdit.classList.add('hidden'); delete this.dimEdit.dataset.cid; this.dimField = null; }

  // ——— modify & constraint tools ———
  private toolClick(w: Point, shift: boolean): void {
    const t = this.tool;
    const hit = this.shapeAt(w);
    const sel = this.doc.selection;
    if (t === 'offset') {
      const ids = sel.length ? sel : hit ? [hit.id] : [];
      if (!ids.length) return this.say('Click the shape to offset (or select shapes first).');
      if (!sel.length && hit) { this.doc.select(hit.id); this.emit(); this.say('Now click the side to offset toward.'); return; }
      this.runOp((sk) => ops.offset(sk, ids, this.options.offset, w));
      return;
    }
    if (t === 'trim' || t === 'extend') {
      if (!hit) return this.say(t === 'trim' ? 'Click the piece of a curve you want to cut away.' : 'Click near the end of a line or arc.');
      this.runOp((sk) => (t === 'trim' ? ops.trim(sk, hit.id, w) : ops.extend(sk, hit.id, w)));
      return;
    }
    if (t === 'fillet' || t === 'chamfer') {
      const tol = 10 / this.scale;
      this.runOp((sk) => (t === 'fillet' ? ops.fillet(sk, w, this.options.fillet, tol) : ops.chamfer(sk, w, this.options.chamfer, tol)));
      return;
    }
    if (t === 'mirror') {
      if (!hit || hit.kind !== 'line') return this.say('Click a line to mirror across (select the shapes to mirror first).');
      const ids = sel.filter((id) => id !== hit.id);
      if (!ids.length) return this.say('Select the shapes to mirror first, then click the mirror line.');
      this.runOp((sk) => ops.mirror(sk, ids, hit.id));
      this.finishTool();
      return;
    }
    if (CONSTRAINT_TOOLS.has(t)) return this.constraintClick(w, hit, shift);
  }

  private constraintClick(w: Point, hit: Shape | null, _shift: boolean): void {
    const t = this.tool;
    const wantsPoint = t === 'coincident' || t === 'fix' || t === 'dimension';
    const pt = wantsPoint ? this.pointAt(w) : null;
    let pick: Pick | null = null;
    if (pt && (t !== 'dimension' || !hit || nearestOn(hit, w).d * this.scale > 0 || this.picks.length)) pick = { kind: 'point', ref: pt.ref, p: pt.p };
    if (t === 'dimension' && hit && !this.picks.length && (!pt || hit.kind === 'circle' || (hit.kind !== 'rect' && d2(pt.p, w) * this.scale > 5))) pick = { kind: 'curve', ref: this.curveRefAt(hit, w), p: w };
    if (!pick && hit) pick = { kind: 'curve', ref: this.curveRefAt(hit, w), p: w };
    if (!pick) return this.say(TOOL_HINTS[t]);
    this.picks.push(pick);
    const c = this.constraintFromPicks(t, this.picks);
    if (c === 'more') { this.render(); return; }
    this.picks = [];
    if (typeof c === 'string') return this.say(c);
    const err = this.doc.addConstraint(c);
    if (err) { this.say(err); this.emit(); return; }
    this.emit();
    if (isDimension(c)) this.editDimension(c.cid);
  }

  /** Build a constraint from clicked picks; 'more' = waiting for another pick; string = plain-language error. */
  private constraintFromPicks(t: Tool, picks: Pick[]): SketchConstraint | 'more' | string {
    const shapes = this.doc.state.shapes;
    const byId = (id: string) => shapes.find((s) => s.id === id)!;
    const isLine = (r: CRef) => { const s = byId(r.id); return s.kind === 'line' || (s.kind === 'rect' && r.edge != null); };
    const isRound = (r: CRef) => { const s = byId(r.id); return s.kind === 'circle' || s.kind === 'arc'; };
    const [a, b] = picks;
    switch (t) {
      case 'horizontal': case 'vertical':
        if (a.kind !== 'curve' || !isLine(a.ref)) return 'Click a line.';
        return mkC(t, { l: a.ref });
      case 'fix':
        if (a.kind === 'point') return mkC('fix', { p: a.ref, x: a.p.x, y: a.p.y });
        return 'Click a point (an end, corner, or centre) to fix it.';
      case 'parallel': case 'perpendicular':
        if (a.kind !== 'curve' || !isLine(a.ref)) return 'Click a line.';
        if (!b) return 'more';
        if (b.kind !== 'curve' || !isLine(b.ref)) return 'Click a second line.';
        return mkC(t, { l1: a.ref, l2: b.ref });
      case 'tangent':
        if (a.kind !== 'curve') return 'Click a line, arc or circle.';
        if (!b) return 'more';
        if (b.kind !== 'curve' || (!isRound(a.ref) && !isRound(b.ref))) return 'Tangent needs at least one arc or circle.';
        return isRound(a.ref) ? mkC('tangent', { c1: b.ref, c2: a.ref }) : mkC('tangent', { c1: a.ref, c2: b.ref });
      case 'equal':
        if (a.kind !== 'curve') return 'Click a line, arc or circle.';
        if (!b) return 'more';
        if (b.kind !== 'curve' || isLine(a.ref) !== isLine(b.ref)) return 'Equal works on two lines, or two arcs/circles.';
        return mkC('equal', { c1: a.ref, c2: b.ref });
      case 'coincident':
        if (a.kind !== 'point') return 'Click a point first (an end, corner, or centre).';
        if (!b) return 'more';
        if (b.kind === 'point') return b.ref.id === a.ref.id && b.ref.pt === a.ref.pt ? 'Pick two different points.' : mkC('coincident', { p1: a.ref, p2: b.ref });
        return mkC('pointOn', { p: a.ref, c: b.ref });
      case 'dimension': {
        if (a.kind === 'curve') {
          const s = byId(a.ref.id);
          if (s.kind === 'circle') return mkC('diameter', { c: a.ref, value: s.r * 2 });
          if (s.kind === 'arc') return mkC('radius', { c: a.ref, value: s.r });
          if (!b) {
            const seg = segOf(s, a.ref.edge);
            return seg ? mkC('length', { l: a.ref, value: d2(seg.a, seg.b) }) : 'Click a line, circle, arc or two points.';
          }
        }
        if (!b) return 'more';
        if (a.kind === 'point' && b.kind === 'point') return mkC('distance', { p1: a.ref, p2: b.ref, value: Math.max(1e-3, d2(a.p, b.p)) });
        return 'Click two points for a distance (or a line / circle / arc on its own).';
      }
    }
    return 'That tool doesn’t take clicks.';
  }

  /** Apply a constraint command to the current selection (select first, then press the command). */
  private applyToSelection(t: Tool): boolean {
    const shapes = this.doc.state.shapes;
    const sel = this.doc.selection.map((id) => shapes.find((s) => s.id === id)).filter((s): s is Shape => !!s);
    if (!sel.length) return false;
    const lines = sel.filter((s) => s.kind === 'line');
    const round = sel.filter((s) => s.kind === 'circle' || s.kind === 'arc');
    const cs: SketchConstraint[] = [];
    if ((t === 'horizontal' || t === 'vertical') && lines.length === sel.length) for (const l of lines) cs.push(mkC(t, { l: { id: l.id } }));
    else if ((t === 'parallel' || t === 'perpendicular') && lines.length === 2 && sel.length === 2) cs.push(mkC(t, { l1: { id: lines[0].id }, l2: { id: lines[1].id } }));
    else if (t === 'equal' && sel.length >= 2 && (lines.length === sel.length || round.length === sel.length)) for (let i = 1; i < sel.length; i++) cs.push(mkC('equal', { c1: { id: sel[0].id }, c2: { id: sel[i].id } }));
    else if (t === 'tangent' && sel.length === 2 && round.length >= 1) { const [x, y] = round.length === 2 ? round : [lines[0], round[0]]; cs.push(mkC('tangent', { c1: { id: x.id }, c2: { id: y.id } })); }
    else if (t === 'fix') for (const s of sel) for (const pt of pointRoles(s)) { const p = getPoint(s, pt)!; cs.push(mkC('fix', { p: { id: s.id, pt }, x: p.x, y: p.y })); }
    else if (t === 'dimension' && sel.length === 2 && lines.length === 2) {
      const u = norm(sub(lines[0].b, lines[0].a)), v = norm(sub(lines[1].b, lines[1].a));
      cs.push(mkC('angle', { l1: { id: lines[0].id }, l2: { id: lines[1].id }, value: +((Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) * 180) / Math.PI).toFixed(3) }));
    } else if (t === 'dimension' && sel.length === 1) {
      const s = sel[0];
      if (s.kind === 'line') cs.push(mkC('length', { l: { id: s.id }, value: d2(s.a, s.b) }));
      else if (s.kind === 'circle') cs.push(mkC('diameter', { c: { id: s.id }, value: s.r * 2 }));
      else if (s.kind === 'arc') cs.push(mkC('radius', { c: { id: s.id }, value: s.r }));
      else return false;
    } else return false;
    for (const c of cs) {
      const err = this.doc.addConstraint(c);
      if (err) { this.say(err); return true; }
    }
    this.say(cs.length === 1 ? `Added ${cs[0].type}` : `Added ${cs.length} ${t} constraints`);
    const dim = cs.find(isDimension);
    if (dim) setTimeout(() => this.editDimension(dim.cid), 0);
    return true;
  }

  private finishTool(): void {
    this.tool = 'select';
    this.renderOptions();
    this.cbs.onToolHint(TOOL_HINTS.select);
    this.cbs.onToolDone?.();
  }

  private optField: LengthField | null = null;
  private optFor: string | null = null;
  private optUnit: Text | null = null;
  private renderOptions(): void {
    const o = OPTION_TOOLS[this.tool];
    this.optsEl.replaceChildren();
    if (!o) { this.optsEl.classList.add('hidden'); return; }
    const lab = document.createElement('label');
    lab.textContent = `${o.label} `;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.dataset.testid = `opt-${o.key}`;
    this.optField = lengthField(inp, { units: this.units, mm: () => this.options[o.key], label: o.label, positive: true, applyOnChange: true,
      commit: (v) => { this.options[o.key] = v; }, onError: (m) => this.say(m) });
    this.optFor = this.tool;
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    this.optUnit = document.createTextNode(` ${this.units}`);
    lab.append(inp, this.optUnit);
    this.optsEl.append(lab);
    this.optsEl.classList.remove('hidden');
  }

  // ——— drafting ———
  private isDrawTool(): boolean { return ['line', 'rect', 'circle', 'arc', 'polygon', 'slot'].includes(this.tool); }

  private startDraft(tool: Draft['tool'], p: Point, mode: Draft['mode'], snap: Snap | null): void {
    this.draft = { tool, start: p, live: this.hover ?? p, mode, stage: 0, pts: [p], startSnap: snap };
    if (tool !== 'arc') {
      this.hud.open(tool, this.units);
      const s = this.toScreen(p);
      this.hud.moveTo(this.hoverScreen.x || s.x, this.hoverScreen.y || s.y);
    }
    this.cbs.onToolHint(tool === 'arc' ? 'Arc · now click the end point' : TOOL_HINTS[this.tool]);
    this.render();
  }

  private cancelDraft(): void {
    if (!this.draft) return;
    this.draft = null;
    this.hud.close();
    this.canvas.focus();
    this.cbs.onToolHint(TOOL_HINTS[this.tool]);
    this.render();
  }

  /** A click while a click-mode draft is open: advance multi-stage tools or commit. */
  private clickDraft(): void {
    const d = this.draft!;
    if (d.tool === 'arc' && d.stage === 0) {
      if (d2(d.live, d.start) < 1e-6) return;
      d.pts.push(d.live); d.stage = 1;
      this.cbs.onToolHint('Arc · move to bend it, click to finish');
      this.render();
      return;
    }
    if (d.tool === 'slot') {
      const { values, ok } = this.hud.typed();
      if (!ok) return this.say('Could not read that number — try 120, 2in, 3/4", 300/2');
      const end = slotEnd(d.start, d.live, values.len, values.ang);
      if (d2(end, d.start) < 1e-6) return;
      d.pts = [d.start, end]; d.tool = 'slotw'; d.typedLen = values.len != null; d.stage = 1;
      this.hud.close(); this.hud.open('slotw', this.units);
      this.cbs.onToolHint('Slot · move to set the width (or type W), click to finish');
      this.render();
      return;
    }
    this.commitDraft(false);
  }

  /** Build the draft shape (simple tools) from typed values (mm/deg) where present, cursor otherwise. */
  private draftShape(): Shape | null | 'bad' {
    const d = this.draft;
    if (!d) return null;
    const id = createId(d.tool === 'slotw' ? 'slot' : d.tool);
    if (d.tool === 'arc') return d.stage === 0 ? lineOf(id, d.start, d.live) : arcThrough(id, d.pts[0], d.live, d.pts[1]);
    const { values, ok } = this.hud.typed();
    if (!ok) return 'bad';
    if (d.tool === 'line') {
      let ang = values.ang;
      if (ang == null && values.len == null) { const a = lineAngleDeg(d.start, d.live); const near = Math.round(a / 90) * 90; if (Math.abs(a - near) < 2 && d2(d.start, d.live) * this.scale > 10) ang = near; }
      return lineFromTyped(id, d.start, d.live, values.len, ang);
    }
    if (d.tool === 'rect') return rectFromTyped(id, d.start, d.live, values.w, values.h);
    if (d.tool === 'circle') return circleFromTyped(id, d.start, d.live, values.dia ?? (values.r != null ? values.r * 2 : null));
    return null;
  }

  /** Preview shapes for the op-based tools (polygon, slot). */
  private draftOp(): ops.OpResult | null {
    const d = this.draft;
    if (!d || (d.tool !== 'polygon' && d.tool !== 'slot' && d.tool !== 'slotw')) return null;
    const { values, ok } = this.hud.typed();
    if (!ok) return null;
    const sk: ops.Sk = { shapes: [], constraints: [] };
    let r: ops.Op;
    if (d.tool === 'polygon') {
      const R = values.r ?? d2(d.start, d.live);
      const dir = d2(d.start, d.live) > 1e-6 ? norm(sub(d.live, d.start)) : { x: 1, y: 0 };
      r = ops.polygon(sk, d.start, add(d.start, mul(dir, R)), Math.round(values.n ?? 6));
    } else if (d.tool === 'slot') {
      const end = slotEnd(d.start, d.live, values.len, values.ang);
      r = ops.slot(sk, d.start, end, Math.max(2, d2(d.start, end) / 3));
    } else {
      const [c1, c2] = d.pts;
      const n = norm(perp(sub(c2, c1)));
      const w = values.w ?? 2 * Math.abs((d.live.x - c1.x) * n.x + (d.live.y - c1.y) * n.y);
      r = ops.slot(sk, c1, c2, w);
    }
    return typeof r === 'string' ? null : r;
  }

  private commitDraft(fromKeyboard: boolean): void {
    const d = this.draft;
    if (!d) return;
    if (d.tool === 'slot') { if (fromKeyboard) this.clickDraft(); return; }
    if (d.tool === 'polygon' || d.tool === 'slotw') {
      const pv = this.draftOp();
      if (!pv) return this.say('Could not read that number — try 120, 2in, 3/4", 300/2');
      const st = this.doc.state;
      const err = this.runOp((sk) => {
        const { values } = this.hud.typed();
        // Typed sizes become driving dimensions (radius for a polygon; length and width for a slot).
        const withDims = (r: ops.Op, dims: SketchConstraint[]): ops.Op => (typeof r === 'string' ? r : { ...r, constraints: [...r.constraints, ...dims] });
        if (d.tool === 'polygon') {
          const R = values.r ?? d2(d.start, d.live);
          const dir = d2(d.start, d.live) > 1e-6 ? norm(sub(d.live, d.start)) : { x: 1, y: 0 };
          const r = ops.polygon(sk, d.start, add(d.start, mul(dir, R)), Math.round(values.n ?? 6));
          return withDims(r, typeof r !== 'string' && values.r != null ? [mkC('radius', { c: { id: r.created[0] }, value: values.r })] : []);
        }
        const [c1, c2] = d.pts;
        const n = norm(perp(sub(c2, c1)));
        const w = values.w ?? 2 * Math.abs((d.live.x - c1.x) * n.x + (d.live.y - c1.y) * n.y);
        const r = ops.slot(sk, c1, c2, w);
        if (typeof r === 'string') return r;
        const dims: SketchConstraint[] = [];
        if (d.typedLen) dims.push(mkC('length', { l: { id: r.created[0] }, value: d2(c1, c2) }));
        if (values.w != null) dims.push(mkC('diameter', { c: { id: r.created[1] }, value: values.w }));
        return withDims(r, dims);
      });
      void st;
      if (err) return;
      this.draft = null;
      this.hud.close();
      this.cbs.onToolHint(TOOL_HINTS[this.tool]);
      this.canvas.focus();
      this.emit();
      return;
    }
    const shape = this.draftShape();
    if (shape === 'bad') return this.say('Could not read that number — try 120, 2in, 3/4", 300/2');
    if (!shape || (shape.kind === 'line' && d2(shape.a, shape.b) < 1e-6) || (d.tool === 'arc' && d.stage === 0)) {
      if (fromKeyboard) this.say('Type a size or move the cursor first');
      return;
    }
    const final = shape.kind === 'rect' ? normalizeRect(shape) : shape;
    const typed = d.tool === 'arc' ? {} : this.hud.typed().values;
    this.doc.addShape(final, this.inferred(final, d, typed));
    this.draft = null;
    this.hud.close();
    if (final.kind === 'line') {
      // Chain: next segment starts where this one ended (Esc to stop) and is joined to it.
      this.startDraft('line', final.b, 'click', { point: final.b, kind: 'endpoint', pt: { id: final.id, pt: 'b' }, guides: [] });
    } else this.cbs.onToolHint(TOOL_HINTS[this.tool]);
    this.canvas.focus();
    this.emit();
  }

  /** Inference: constraints implied by how a shape was drawn (snaps, near-level lines, typed sizes). */
  private inferred(s: Shape, d: Draft, typed: Record<string, number | null>): SketchConstraint[] {
    const out: SketchConstraint[] = [];
    const startRole: PtRole | null = s.kind === 'line' ? 'a' : s.kind === 'circle' ? 'c' : s.kind === 'arc' ? null : 'p0';
    const endRole: PtRole | null = s.kind === 'line' ? 'b' : null;
    const link = (snap: Snap | null | undefined, role: PtRole | null, at: Point) => {
      if (!snap || !role) return;
      const p = getPoint(s, role);
      if (!p || d2(p, at) > 1e-6) return;
      if (snap.pt && snap.pt.id !== s.id) out.push(mkC('coincident', { p1: snap.pt, p2: { id: s.id, pt: role } }));
      else if (snap.curve && snap.kind === 'on-curve' && snap.curve.id !== s.id) out.push(mkC('pointOn', { p: { id: s.id, pt: role }, c: snap.curve }));
    };
    link(d.startSnap, startRole, d.start);
    if (s.kind === 'arc') {
      const ends: [PtRole, Point][] = [['s', arcStart(s)], ['e', arcEnd(s)]];
      for (const [snap, at] of [[d.startSnap, d.pts[0]], [null, d.pts[1]]] as [Snap | null, Point][]) {
        const hit = ends.find(([, p]) => d2(p, at) < 1e-6);
        if (hit) link(snap, hit[0], at);
      }
    }
    link(d.endSnap, endRole, d.live);
    if (s.kind === 'line') {
      const dx = Math.abs(s.b.x - s.a.x), dy = Math.abs(s.b.y - s.a.y);
      if (dy < 1e-9 && dx > 0) out.push(mkC('horizontal', { l: { id: s.id } }));
      else if (dx < 1e-9 && dy > 0) out.push(mkC('vertical', { l: { id: s.id } }));
      if (typed.len != null) out.push(mkC('length', { l: { id: s.id }, value: typed.len }));
    } else if (s.kind === 'rect') {
      if (typed.w != null) out.push(mkC('hdistance', { p1: { id: s.id, pt: 'p0' }, p2: { id: s.id, pt: 'p1' }, value: Math.abs(s.w) }));
      if (typed.h != null) out.push(mkC('vdistance', { p1: { id: s.id, pt: 'p1' }, p2: { id: s.id, pt: 'p2' }, value: Math.abs(s.h) }));
    } else if (s.kind === 'circle') {
      if (typed.dia != null || typed.r != null) out.push(mkC('diameter', { c: { id: s.id }, value: s.r * 2 }));
    }
    return out;
  }

  /** Transient plain-language message on the canvas and in the hint bar. */
  say(text: string): void {
    this.cbs.onMessage?.(text);
    this.flash(text);
  }
  private flash(text: string): void {
    this.message = { text, until: performance.now() + 3200 };
    this.render();
    setTimeout(() => this.render(), 3300);
  }
  private emit(): void {
    this.cbs.onChange(this.doc.state);
    this.render();
  }
  private resize(): void {
    const r = this.host.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    if (!this.fitted) this.fit();
    this.render();
  }

  // ——— drawing ———
  render(): void {
    if (perfOff('sketch')) return;
    const g = this.ctx;
    if (!g) return;
    const W = this.canvas.width / this.dpr, H = this.canvas.height / this.dpr;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#101317';
    g.fillRect(0, 0, W, H);
    this.drawGrid(W, H);

    const st = this.doc.state;
    const a = this.doc.analysis();
    const all = closedProfiles(st.shapes);
    const loops = all.filter((c): c is LoopShape => c.kind === 'loop');
    const solidOf = (id: string) => {
      const prof = closedFor(st.shapes, id, all);
      const members = prof ? (prof.kind === 'loop' ? prof.members : [prof.id]) : [id];
      return st.solids.find((sol) => members.includes(sol.sourceShapeId)) ?? null;
    };
    const sel = new Set(this.doc.selection);
    for (const s of st.shapes) {
      const sol = solidOf(s.id);
      if (sol && !s.construction) this.fillShape(s, loops, sol.op === 'cut' ? 'rgba(224,128,110,0.12)' : 'rgba(143,197,154,0.12)');
    }
    for (const s of st.shapes) {
      const isSel = sel.has(s.id);
      const color = isSel ? COLOR.sel : s.construction ? COLOR.constr : a && !a.fully.has(s.id) ? COLOR.free : COLOR.fully;
      this.drawShape(s, color, isSel ? 2.2 : 1.5, !!s.construction);
    }
    this.hits = [];
    this.drawConstraints(st.shapes, this.doc.constraints, st.selectedConstraint ?? null);
    for (const s of st.shapes) if (sel.has(s.id) && sel.size === 1) this.drawReadout(s, COLOR.sel);

    if (this.draft) {
      const pv = this.draftShape();
      const op = this.draftOp();
      if (op) for (const s of op.shapes) this.drawShape(s, COLOR.draft, 1.6, true);
      else if (pv && pv !== 'bad') {
        this.drawShape(pv, COLOR.draft, 1.6, true);
        this.drawReadout(pv, COLOR.draft);
        this.hud.setLive(liveValues(pv));
      }
      if (this.draft.tool === 'slotw') { const [p, q] = this.draft.pts.map((x) => this.toScreen(x)); g.strokeStyle = COLOR.draft; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.setLineDash([]); }
      g.fillStyle = COLOR.draft;
      for (const p of this.draft.pts) { const s = this.toScreen(p); g.beginPath(); g.arc(s.x, s.y, 3.5, 0, Math.PI * 2); g.fill(); }
    }

    for (const p of this.picks) {
      const s = this.toScreen(p.p);
      g.strokeStyle = COLOR.glyph; g.lineWidth = 2;
      g.beginPath(); g.arc(s.x, s.y, 6, 0, Math.PI * 2); g.stroke();
    }

    if (this.hover && (this.isDrawTool() || this.pointDrag || this.move) && this.snap) this.drawSnap(this.snap);

    if (this.box) {
      const p = this.toScreen(this.box.a), q = this.toScreen(this.box.b);
      g.strokeStyle = 'rgba(95,179,255,0.9)'; g.fillStyle = 'rgba(95,179,255,0.08)'; g.lineWidth = 1;
      g.setLineDash([4, 3]);
      g.fillRect(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.abs(q.x - p.x), Math.abs(q.y - p.y));
      g.strokeRect(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.abs(q.x - p.x), Math.abs(q.y - p.y));
      g.setLineDash([]);
    }

    // Scale bar.
    const step = this.gridStep() * 10;
    const len = step * this.scale;
    g.strokeStyle = '#7d8896'; g.fillStyle = '#9aa6b4'; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(W - 20 - len, H - 18); g.lineTo(W - 20, H - 18);
    g.moveTo(W - 20 - len, H - 22); g.lineTo(W - 20 - len, H - 14);
    g.moveTo(W - 20, H - 22); g.lineTo(W - 20, H - 14);
    g.stroke();
    g.font = '11px ui-monospace, monospace';
    g.textAlign = 'center';
    g.fillText(`${fmtLen(step, this.units)} ${this.units}`, W - 20 - len / 2, H - 26);

    if (this.message && performance.now() < this.message.until) {
      g.font = '13px system-ui, sans-serif';
      const tw = Math.min(W - 40, g.measureText(this.message.text).width);
      g.fillStyle = 'rgba(20,24,30,0.92)';
      g.fillRect(W / 2 - tw / 2 - 12, H - 58, tw + 24, 28);
      g.fillStyle = '#ffd9a0';
      g.textAlign = 'center';
      g.fillText(this.message.text, W / 2, H - 39, W - 40);
    }
  }

  private drawGrid(W: number, H: number): void {
    const g = this.ctx;
    const step = this.gridStep();
    const tl = this.toWorld(0, 0), br = this.toWorld(W, H);
    const lines = (s: number, color: string) => {
      g.strokeStyle = color; g.lineWidth = 1;
      g.beginPath();
      for (let x = Math.ceil(tl.x / s) * s; x <= br.x; x += s) { const sx = Math.round(this.toScreen({ x, y: 0 }).x) + 0.5; g.moveTo(sx, 0); g.lineTo(sx, H); }
      for (let y = Math.ceil(br.y / s) * s; y <= tl.y; y += s) { const sy = Math.round(this.toScreen({ x: 0, y }).y) + 0.5; g.moveTo(0, sy); g.lineTo(W, sy); }
      g.stroke();
    };
    lines(step, '#171c22');
    lines(step * 10, '#222a33');
    const o = this.toScreen({ x: 0, y: 0 });
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(224,94,94,0.7)'; g.beginPath(); g.moveTo(0, o.y); g.lineTo(W, o.y); g.stroke();
    g.strokeStyle = 'rgba(94,200,120,0.7)'; g.beginPath(); g.moveTo(o.x, 0); g.lineTo(o.x, H); g.stroke();
    g.fillStyle = '#7d8896'; g.font = '10px ui-monospace, monospace'; g.textAlign = 'left';
    g.fillText('0,0', o.x + 4, o.y - 4);
    g.fillText('+X', W - 22, o.y - 4);
    g.fillText('+Y', o.x + 4, 12);
  }

  private path(s: Shape): void {
    const g = this.ctx;
    if (s.kind === 'circle') { const c = this.toScreen({ x: s.cx, y: s.cy }); g.moveTo(c.x + s.r * this.scale, c.y); g.arc(c.x, c.y, s.r * this.scale, 0, Math.PI * 2); return; }
    const pts = s.kind === 'rect' ? [...rectCorners(s), rectCorners(s)[0]] : tessellate(s, 4);
    pts.forEach((p, i) => { const q = this.toScreen(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
  }

  private fillShape(s: Shape, loops: LoopShape[], fill: string): void {
    const g = this.ctx;
    g.fillStyle = fill;
    g.beginPath();
    if (s.kind === 'line' || s.kind === 'arc') {
      const loop = loops.find((l) => l.members.includes(s.id));
      if (!loop || loop.members[0] !== s.id) return;
      loop.pts.forEach((p, i) => { const q = this.toScreen(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
      g.closePath();
    } else this.path(s);
    g.fill();
  }

  private drawShape(s: Shape, color: string, lw: number, dashed: boolean): void {
    const g = this.ctx;
    g.strokeStyle = color; g.lineWidth = lw;
    g.setLineDash(dashed ? [6, 4] : []);
    g.beginPath(); this.path(s); g.stroke();
    g.setLineDash([]);
    g.fillStyle = color;
    for (const r of pointRoles(s)) {
      const q = this.toScreen(getPoint(s, r)!);
      if (r === 'c') { g.beginPath(); g.moveTo(q.x - 3, q.y); g.lineTo(q.x + 3, q.y); g.moveTo(q.x, q.y - 3); g.lineTo(q.x, q.y + 3); g.stroke(); }
      else g.fillRect(q.x - 2.5, q.y - 2.5, 5, 5);
    }
  }

  /** Geometric-constraint glyphs and driving dimensions (both clickable). */
  private drawConstraints(shapes: Shape[], cons: SketchConstraint[], selCid: string | null): void {
    const g = this.ctx;
    const byId = new Map(shapes.map((s) => [s.id, s]));
    const u = this.units;
    const P = (r: PRef) => { const s = byId.get(r.id); return s ? getPoint(s, r.pt) : null; };
    const mid = (r: CRef): Point | null => {
      const s = byId.get(r.id);
      if (!s) return null;
      const seg = segOf(s, r.edge);
      if (seg) return mul(add(seg.a, seg.b), 0.5);
      return s.kind === 'circle' ? { x: s.cx + s.r * Math.SQRT1_2, y: s.cy + s.r * Math.SQRT1_2 } : s.kind === 'arc' ? polar({ x: s.cx, y: s.cy }, s.r, (s.a0 + s.a1) / 2) : null;
    };
    const used = new Map<string, number>();
    const tag = (text: string, at: Point, cid: string, dim: boolean, dy = 14) => {
      const key = `${Math.round(at.x)}:${Math.round(at.y)}`;
      const n = used.get(key) ?? 0; used.set(key, n + 1);
      const sp = this.toScreen(at);
      const x = sp.x + (dim ? 0 : 10 + n * 16), y = sp.y + (dim ? -8 : dy);
      g.font = dim ? '12px ui-monospace, monospace' : '11px system-ui, sans-serif';
      const tw = g.measureText(text).width;
      const bx = dim ? x - tw / 2 - 3 : x - 2, bw = tw + (dim ? 6 : 4);
      const on = cid === selCid;
      g.fillStyle = on ? 'rgba(242,180,90,0.25)' : 'rgba(16,19,23,0.85)';
      g.fillRect(bx, y - 11, bw, 15);
      g.fillStyle = on ? COLOR.sel : dim ? COLOR.dim : COLOR.glyph;
      g.textAlign = 'left';
      g.fillText(text, bx + (dim ? 3 : 2), y);
      this.hits.push({ cid, x: bx, y: y - 11, w: bw, h: 15, dim });
    };
    // Declutter: constraints form clusters (shapes linked by constraints). A busy cluster (> 6 glyphs) collapses
    // to one summary badge unless one of its shapes is selected or under the cursor; dimensions always show.
    const parent = new Map<string, string>();
    const find = (x: string): string => { let r = x; while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
    for (const sh of shapes) parent.set(sh.id, sh.id);
    for (const c of cons) { const ids = constraintShapes(c).filter((id) => parent.has(id)); for (const id of ids.slice(1)) parent.set(find(id), find(ids[0])); }
    const geo = cons.filter((c) => !isDimension(c));
    const count = new Map<string, number>();
    for (const c of geo) { const k = find(constraintShapes(c)[0] ?? ''); count.set(k, (count.get(k) ?? 0) + 1); }
    const sel = new Set(this.doc.selection);
    const open = new Set<string>();
    for (const [k, n] of count) if (n <= 6) open.add(k);
    for (const id of [...sel, this.hoverId]) if (id && parent.has(id)) open.add(find(id));
    if (selCid) { const c = cons.find((k) => k.cid === selCid); if (c) open.add(find(constraintShapes(c)[0] ?? '')); }
    this.clusters.clear();
    const collapsed = (c: SketchConstraint) => !isDimension(c) && !open.has(find(constraintShapes(c)[0] ?? ''));
    const SUM: Record<string, string> = { horizontal: 'H', vertical: 'V', parallel: '∥', perpendicular: '⊥', tangent: 'T', equal: '=', fix: 'F', coincident: '●', pointOn: '◦', midpoint: 'M', symmetric: '⇋' };
    for (const [k, n] of count) {
      if (open.has(k)) continue;
      const members = shapes.filter((sh) => find(sh.id) === k);
      const kinds = new Map<string, number>();
      for (const c of geo) if (find(constraintShapes(c)[0] ?? '') === k) kinds.set(SUM[c.type] ?? '?', (kinds.get(SUM[c.type] ?? '?') ?? 0) + 1);
      const box = members.map((m) => shapeBox(m)).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
      const text = `${[...kinds].filter(([g]) => g !== '●').slice(0, 4).map(([g, m]) => (m > 1 ? `${g}${m}` : g)).join(' ')} · ${n}`;
      const cid = `cluster:${k}`;
      this.clusters.set(cid, members.map((m) => m.id));
      const p = this.toScreen({ x: box.x1, y: box.y1 });
      g.font = '11px system-ui, sans-serif';
      const tw = g.measureText(text).width;
      g.fillStyle = 'rgba(40,34,20,0.9)'; g.strokeStyle = 'rgba(255,209,102,0.6)'; g.lineWidth = 1;
      g.fillRect(p.x + 4, p.y - 18, tw + 10, 15); g.strokeRect(p.x + 4, p.y - 18, tw + 10, 15);
      g.fillStyle = COLOR.glyph; g.textAlign = 'left'; g.fillText(text, p.x + 9, p.y - 7);
      this.hits.push({ cid, x: p.x + 4, y: p.y - 18, w: tw + 10, h: 15, dim: false });
    }
    const GLYPH: Record<string, string> = { horizontal: 'H', vertical: 'V', parallel: '∥', perpendicular: '⊥', tangent: 'T', equal: '=', fix: 'F', coincident: '●', pointOn: '◦', midpoint: 'M', symmetric: '⇋' };
    for (const c of cons) {
      if (collapsed(c)) continue;
      switch (c.type) {
        case 'horizontal': case 'vertical': { const m = mid(c.l); if (m) tag(GLYPH[c.type], m, c.cid, false); break; }
        case 'parallel': case 'perpendicular': case 'equal': case 'tangent': {
          const [r1, r2] = 'l1' in c ? [c.l1, c.l2] : [c.c1, c.c2];
          for (const r of [r1, r2]) { const m = mid(r); if (m) tag(GLYPH[c.type], m, c.cid, false); }
          break;
        }
        case 'fix': { const p = P(c.p); if (p) tag(GLYPH.fix, p, c.cid, false, -6); break; }
        case 'coincident': { const p = P(c.p1); if (p) { const s = this.toScreen(p); g.fillStyle = COLOR.glyph; g.beginPath(); g.arc(s.x, s.y, 3, 0, Math.PI * 2); g.fill(); this.hits.push({ cid: c.cid, x: s.x - 4, y: s.y - 4, w: 8, h: 8, dim: false }); } break; }
        case 'pointOn': case 'midpoint': { const p = P(c.p); if (p) tag(GLYPH[c.type], p, c.cid, false); break; }
        case 'symmetric': { for (const r of [c.p1, c.p2]) { const p = P(r); if (p) tag(GLYPH.symmetric, p, c.cid, false); } break; }
        case 'length': { const s = byId.get(c.l.id); const seg = s && segOf(s, c.l.edge); if (seg) this.dimLine(seg.a, seg.b, `${fmtLen(c.value, u)}`, c.cid, tag); break; }
        case 'distance': case 'hdistance': case 'vdistance': {
          const a = P(c.p1), b = P(c.p2);
          if (!a || !b) break;
          const b2 = c.type === 'hdistance' ? { x: b.x, y: a.y } : c.type === 'vdistance' ? { x: a.x, y: b.y } : b;
          this.dimLine(a, b2, fmtLen(c.value, u), c.cid, tag);
          break;
        }
        case 'radius': case 'diameter': {
          const s = byId.get(c.c.id);
          if (!s || (s.kind !== 'circle' && s.kind !== 'arc')) break;
          const ang = s.kind === 'arc' ? (s.a0 + s.a1) / 2 : Math.PI / 4;
          const cen = { x: s.cx, y: s.cy }, edge = polar(cen, s.r, ang);
          const p = this.toScreen(cen), q = this.toScreen(edge);
          g.strokeStyle = COLOR.dim; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); g.setLineDash([]);
          tag(`${c.type === 'radius' ? 'R' : 'Ø'}${fmtLen(c.value, u)}`, polar(cen, s.r + 8 / this.scale, ang), c.cid, true);
          break;
        }
        case 'angle': { const m1 = mid(c.l1), m2 = mid(c.l2); if (m1 && m2) tag(`${+c.value.toFixed(2)}°`, mul(add(m1, m2), 0.5), c.cid, true); break; }
      }
    }
  }

  private dimLine(a: Point, b: Point, text: string, cid: string, tag: (t: string, at: Point, cid: string, dim: boolean) => void): void {
    const g = this.ctx;
    if (d2(a, b) < 1e-9) return;
    const n = norm(perp(sub(b, a)));
    const off = mul(n, 14 / this.scale);
    const a2 = add(a, off), b2 = add(b, off);
    const p = this.toScreen(a2), q = this.toScreen(b2), pa = this.toScreen(a), qb = this.toScreen(b);
    g.strokeStyle = COLOR.dim; g.lineWidth = 1;
    g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(p.x, p.y); g.moveTo(qb.x, qb.y); g.lineTo(q.x, q.y); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
    tag(text, add(mul(add(a2, b2), 0.5), mul(n, 4 / this.scale)), cid, true);
  }

  private drawSnap(sn: Snap): void {
    const g = this.ctx;
    const s = this.toScreen(sn.point);
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(255,209,102,0.55)';
    g.setLineDash([2, 3]);
    for (const gd of sn.guides) { const f = this.toScreen(gd.from); g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(s.x, s.y); g.stroke(); }
    g.setLineDash([]);
    g.strokeStyle = sn.kind === 'grid' || sn.kind === 'none' ? 'rgba(95,179,255,0.8)' : COLOR.glyph;
    g.beginPath();
    if (sn.kind === 'endpoint') g.rect(s.x - 5, s.y - 5, 10, 10);
    else if (sn.kind === 'center') g.arc(s.x, s.y, 5, 0, Math.PI * 2);
    else if (sn.kind === 'midpoint') { g.moveTo(s.x, s.y - 6); g.lineTo(s.x + 6, s.y + 4); g.lineTo(s.x - 6, s.y + 4); g.closePath(); }
    else if (sn.kind === 'intersection') { g.moveTo(s.x - 5, s.y - 5); g.lineTo(s.x + 5, s.y + 5); g.moveTo(s.x + 5, s.y - 5); g.lineTo(s.x - 5, s.y + 5); }
    else if (sn.kind === 'on-curve') { g.moveTo(s.x - 6, s.y + 4); g.lineTo(s.x + 6, s.y + 4); g.moveTo(s.x, s.y + 4); g.lineTo(s.x, s.y - 4); }
    else { g.moveTo(s.x - 6, s.y); g.lineTo(s.x + 6, s.y); g.moveTo(s.x, s.y - 6); g.lineTo(s.x, s.y + 6); }
    g.stroke();
    if (sn.kind !== 'grid' && sn.kind !== 'none') { g.fillStyle = COLOR.glyph; g.font = '10px system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(sn.kind, s.x + 9, s.y - 8); }
  }

  /** Live size readout for the selected / draft shape (not driving). */
  private drawReadout(s: Shape, color: string): void {
    const g = this.ctx;
    const u = this.units;
    g.font = '11px ui-monospace, monospace';
    let text = '', at: Point;
    if (s.kind === 'line') { text = `${fmtLen(d2(s.a, s.b), u)} ${u} ∠${+lineAngleDeg(s.a, s.b).toFixed(2)}°`; at = mul(add(s.a, s.b), 0.5); }
    else if (s.kind === 'rect') { text = `${fmtLen(Math.abs(s.w), u)} × ${fmtLen(Math.abs(s.h), u)} ${u}`; at = rectCorners(s)[2]; }
    else if (s.kind === 'circle') { text = `Ø ${fmtLen(s.r * 2, u)} ${u}`; at = { x: s.cx, y: s.cy - s.r }; }
    else { text = `R ${fmtLen(s.r, u)} · ${+(((s.a1 - s.a0) * 180) / Math.PI).toFixed(1)}°`; at = arcEnd(s); }
    const p = this.toScreen(at);
    const tw = g.measureText(text).width;
    g.fillStyle = 'rgba(16,19,23,0.85)'; g.fillRect(p.x + 8, p.y + 6, tw + 6, 15);
    g.fillStyle = color; g.textAlign = 'left'; g.fillText(text, p.x + 11, p.y + 17);
  }
}

/** A copy of `s` with point `pt` moved to `p` (rect corners keep the opposite corner). */
export function withPoint(s: Shape, pt: PtRole, p: Point): Shape {
  switch (s.kind) {
    case 'line': return { ...s, [pt]: { ...p } } as Shape;
    case 'circle': return pt === 'c' ? { ...s, cx: p.x, cy: p.y } : s;
    case 'arc': {
      const c = { x: s.cx, y: s.cy };
      if (pt === 'c') return { ...s, cx: p.x, cy: p.y };
      const other = pt === 's' ? arcEnd(s) : arcStart(s);
      // Keep the centre's direction; radius follows the dragged end.
      const r = d2(c, p);
      const a = angOf(c, p), b = angOf(c, other);
      return pt === 's' ? { ...s, r, a0: a, a1: b < a ? b + 2 * Math.PI : b } : { ...s, r, a0: b, a1: a < b ? a + 2 * Math.PI : a };
    }
    case 'rect': {
      const cs = rectCorners(s);
      const i = ['p0', 'p1', 'p2', 'p3'].indexOf(pt);
      if (i < 0) return s;
      const o = cs[(i + 2) % 4];
      return normalizeRect({ ...s, x: Math.min(o.x, p.x), y: Math.min(o.y, p.y), w: Math.abs(p.x - o.x), h: Math.abs(p.y - o.y) });
    }
  }
}

function slotEnd(c1: Point, live: Point, len?: number | null, ang?: number | null): Point {
  const L = len ?? d2(c1, live);
  const A = ang != null ? (ang * Math.PI) / 180 : angOf(c1, live);
  return polar(c1, L, A);
}

function liveValues(s: Shape): Record<string, number> {
  if (s.kind === 'line') return { len: d2(s.a, s.b), ang: lineAngleDeg(s.a, s.b) };
  if (s.kind === 'rect') return { w: Math.abs(s.w), h: Math.abs(s.h) };
  if (s.kind === 'circle') return { dia: s.r * 2, r: s.r };
  return { r: s.r };
}

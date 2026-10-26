import { emptyAssembly, type Assembly } from './assembly/types';
import { emptyDrawing, type DrawingDoc } from './drawing/types';
import type { SheetMetalPart } from './sheetmetal/model';
import type { MeshBody } from './importers/stlMesh';
import { defaultInspect, type InspectSettings } from './types';
import { emptyTimeline, type Timeline } from './features/types';
import { uniqueShapeIds } from './sketch/uniqueIds';
/** DOM-free sketch document: shapes, extruded solids, selection and undo/redo. */
import { isClosedExtrudable, normalizeRect, rectBounds } from './geometry';
import { HistoryStack } from './history';
import { applyBindings, evaluateParameters } from './importFormat/expr';
import { conformParameter, parameterLock, effectiveParameters } from './importFormat/model';
import { createId, type DocumentState, type Part3D, type Point, type Shape, type Solid } from './types';
import { loopContaining, openPoints } from './sketch/profiles';
import { pruneConstraints, isDimension, type PRef, type SketchConstraint } from './sketch/constraints';
import { solveSketch, type SolveResult } from './sketch/solver';
import { solverReady } from './sketch/solverEngine';
import { d2, getPoint } from './sketch/geom2';
import type { Op } from './sketch/ops';

const docOf = (n: DocumentState): DocumentState => ({ shapes: uniqueShapeIds(structuredClone(n.shapes)).shapes, solids: structuredClone(n.solids), selectedId: null, parts: structuredClone(n.parts ?? []), piece: n.piece ? structuredClone(n.piece) : null, selectedPartIds: [], constraints: structuredClone(n.constraints ?? []), selectedIds: [], selectedConstraint: null, timeline: structuredClone(n.timeline ?? emptyTimeline()), assembly: structuredClone(n.assembly ?? emptyAssembly()), materials: { ...(n.materials ?? {}) }, drawing: structuredClone(n.drawing ?? emptyDrawing()), sheetMetal: structuredClone(n.sheetMetal ?? []), meshes: structuredClone(n.meshes ?? []), inspect: structuredClone(n.inspect ?? defaultInspect()), ...(n.appearance && Object.keys(n.appearance).length ? { appearance: { ...n.appearance } } : {}) });

/** Solid for a closed chain of lines/arcs: the footprint box is its bounding box (the profile is the chain). */
function solidFromLoop(shapes: Shape[], shapeId: string, depth: number, id: string): Solid | null {
  const loop = loopContaining(shapes, shapeId);
  if (!loop) return null;
  const xs = loop.pts.map((p) => p.x), ys = loop.pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { id, sourceShapeId: shapeId, kind: 'box', width: x1 - x0, height: y1 - y0, depth, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

export function solidFromShape(shape: Shape, depth: number, id = createId('solid'), shapes?: Shape[]): Solid | null {
  if ((shape.kind === 'line' || shape.kind === 'arc') && shapes && !shape.construction) return solidFromLoop(shapes, shape.id, depth, id);
  if (!isClosedExtrudable(shape)) return null;
  if (shape.kind === 'rect') {
    const b = rectBounds(normalizeRect(shape));
    return { id, sourceShapeId: shape.id, kind: 'box', width: b.w, height: b.h, depth, cx: b.x + b.w / 2, cy: b.y + b.h / 2 };
  }
  return { id, sourceShapeId: shape.id, kind: 'cylinder', width: shape.r * 2, height: shape.r * 2, depth, cx: shape.cx, cy: shape.cy };
}

/** Carry the optional per-solid settings (operation, material) across a profile re-sync. */
function withExtras(next: Solid, prev: Solid): Solid {
  if (prev.op) next.op = prev.op;
  if (prev.material) next.material = prev.material;
  return next;
}

const footprint = (s: Solid) => ({ x0: s.cx - s.width / 2, x1: s.cx + s.width / 2, y0: s.cy - s.height / 2, y1: s.cy + s.height / 2 });
/** Does the solid's footprint overlap any 'new' body's footprint (bbox test)? */
export function cutOverlapsBody(cut: Solid, solids: Solid[]): boolean {
  const a = footprint(cut);
  return solids.some((s) => s.id !== cut.id && s.op !== 'cut' && (() => { const b = footprint(s); return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1; })());
}

/** Keep every solid in sync with its source profile (size/position), preserving its depth. */
/** A stored sketch length: rounded to 1e-6 mm (so 2 in drawn at x = 100 is 50.8, not 50.80000000000001 from the
 * solver's corner subtraction), -0 → 0. */
export const mm6 = (v: number): number => { const r = +v.toFixed(6); return Object.is(r, -0) ? 0 : r; };
const pt6 = (p: Point): Point => ({ ...p, x: mm6(p.x), y: mm6(p.y) });
/** Every length a shape stores, rounded to 1e-6 mm (angles are radians and stay as they are). Every sketch change that
 * reaches the doc passes through here: drawing, snapping, typed dimensions, patterns, tools, drags, solver read-back. */
export function roundShape(s: Shape): Shape {
  switch (s.kind) {
    case 'line': return { ...s, a: pt6(s.a), b: pt6(s.b) };
    case 'rect': return { ...s, x: mm6(s.x), y: mm6(s.y), w: mm6(s.w), h: mm6(s.h) };
    case 'circle': return { ...s, cx: mm6(s.cx), cy: mm6(s.cy), r: mm6(s.r) };
    case 'arc': return { ...s, cx: mm6(s.cx), cy: mm6(s.cy), r: mm6(s.r) };
  }
  return s;
}
const rounded = (st: DocumentState): DocumentState => ({ ...st, shapes: st.shapes.map(roundShape) });

export function syncSolids(state: DocumentState): DocumentState {
  const solids: Solid[] = [];
  for (const sol of state.solids) {
    const shape = state.shapes.find((s) => s.id === sol.sourceShapeId);
    if (!shape) continue;
    const next = solidFromShape(shape, sol.depth, sol.id, state.shapes);
    if (next) solids.push(withExtras(next, sol));
    else if (shape.kind === 'line' || shape.kind === 'arc') solids.push(sol); // chain opened for now: keep the solid dormant
  }
  return { ...state, solids };
}

export class SketchDoc {
  private history: HistoryStack;
  private liveOrigin: DocumentState | null = null;
  private analysisKey = '';
  private analysisCache: SolveResult | null = null;
  /** Formats lengths in solver messages (set by the UI for inch display). */
  fmtLen: (mm: number) => string = (v) => `${+v.toFixed(2)} mm`;

  constructor(initial: DocumentState = { shapes: [], solids: [], selectedId: null, parts: [], piece: null, constraints: [] }) {
    this.history = new HistoryStack(initial);
  }

  get state(): DocumentState {
    return this.history.state;
  }
  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }
  get constraints(): SketchConstraint[] {
    return this.state.constraints ?? [];
  }

  /** Select a shape; `additive` (Shift) toggles it in the multi-selection. */
  select(id: string | null, additive = false): void {
    const cur = this.state.selectedIds ?? (this.state.selectedId ? [this.state.selectedId] : []);
    let ids = id ? [id] : [];
    if (additive && id) ids = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    this.history.replace({ ...this.state, selectedId: ids[ids.length - 1] ?? null, selectedIds: ids, selectedPartIds: [], selectedConstraint: null });
  }
  selectMany(ids: string[]): void {
    this.history.replace({ ...this.state, selectedId: ids[ids.length - 1] ?? null, selectedIds: [...ids], selectedPartIds: [], selectedConstraint: null });
  }
  selectConstraint(cid: string | null): void {
    this.history.replace({ ...this.state, selectedId: null, selectedIds: [], selectedConstraint: cid });
  }
  /** Ids in the current shape selection (primary last). */
  get selection(): string[] {
    const s = this.state;
    return s.selectedIds?.length ? s.selectedIds : s.selectedId ? [s.selectedId] : [];
  }

  /** Select 3D parts (one part or a whole group); clears the sketch selection. No undo step. */
  selectParts(ids: string[]): void {
    this.history.replace({ ...this.state, selectedId: null, selectedIds: [], selectedPartIds: [...ids] });
  }

  /** Replace one 3D part (one undo step). Returns false if nothing changed. */
  updatePart(next: Part3D): boolean {
    const s = this.state;
    const parts = s.parts ?? [];
    const prev = parts.find((p) => p.id === next.id);
    if (!prev || JSON.stringify(prev) === JSON.stringify(next)) return false;
    this.history.commit({ ...s, parts: parts.map((p) => (p.id === next.id ? structuredClone(next) : p)) });
    return true;
  }
  /** Replace several parts in one undo step (group edits). */
  updateParts(next: Part3D[]): boolean {
    const s = this.state;
    const byId = new Map(next.map((p) => [p.id, p]));
    const parts = (s.parts ?? []).map((p) => byId.get(p.id) ?? p);
    if (JSON.stringify(parts) === JSON.stringify(s.parts ?? [])) return false;
    this.history.commit({ ...s, parts: structuredClone(parts) });
    return true;
  }

  /**
   * Set a piece parameter's value and re-evaluate every bound part field (one undo step). Returns an error or null.
   * The value applies exactly (typed, spinner, arrow keys). `{ snap: true }` (round to parameterMeta.step) is a dormant
   * option: no control uses it.
   */
  setParameter(name: string, value: number, opts: { snap?: boolean } = {}): string | null {
    const s = this.state;
    if (!s.piece || !s.piece.parameters[name]) return `No parameter ${name}`;
    const piece = structuredClone(s.piece);
    const prm = piece.parameters[name];
    if (prm.expression !== undefined) return `${name} is computed (${prm.expression}) — edit the parameters it uses`;
    const lock = parameterLock(name, piece.ext, piece.parameters);
    if (lock) return `${prm.label ?? name} is ${lock}`;
    const ok = conformParameter(name, value, piece.ext, piece.parameters, opts);
    if (typeof ok === 'string') return ok;
    value = ok;
    prm.value = value;
    for (const a of piece.ext?.accents ?? []) { const d = a.drives?.[name]; if (!a.enabled && d?.offValue !== undefined) d.offValue = value; }
    try {
      const values = evaluateParameters(effectiveParameters(piece.parameters, piece.ext));
      const parts = (s.parts ?? []).map((p) => applyBindings(p, values));
      if (parts.some((p) => Object.values(p.dimensions).some((v) => typeof v === 'number' && !(v > 0)))) return `${name} = ${value} makes a dimension ≤ 0`;
      this.history.commit({ ...s, piece, parts });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  /** Turn an accent on/off: its parameter overrides apply or lift, bound parts re-evaluate (one undo step). */
  setAccent(id: string, enabled: boolean): string | null {
    const s = this.state;
    const a = s.piece?.ext?.accents?.find((x) => x.id === id);
    if (!s.piece || !a) return `No accent ${id}`;
    if (a.enabled === enabled) return null;
    const piece = structuredClone(s.piece);
    piece.ext!.accents!.find((x) => x.id === id)!.enabled = enabled;
    // parts the accent creates (stone field, substrate …) leave with it and come back with it
    let base = s.parts ?? [];
    if (a.creates?.length) {
      const stash = (piece.ext!.stash ??= {});
      if (!enabled) { stash[id] = base.filter((p) => a.creates!.includes(p.id)); base = base.filter((p) => !a.creates!.includes(p.id)); }
      else {
        const missing = a.creates.filter((pid) => !base.some((q) => q.id === pid) && !(stash[id] ?? []).some((q) => q.id === pid));
        if (missing.length) return `${a.label}: can't switch it back on here — its parts (${missing.join(', ')}) aren't in this file. Re-import an export from this Maker CAD (it keeps them in makerCad.offFeatureParts) or the original design file.`;
        const back = (stash[id] ?? []).filter((p) => !base.some((q) => q.id === p.id));
        // the parts that stay mate with the ones coming back: mirror each returning part's joinery onto its mate
        // (an export with the feature off can't carry a joinery entry to a part that isn't there)
        const backIds = new Set(back.map((p) => p.id));
        base = base.map((q) => {
          const add = back.flatMap((p) => (p.joinery ?? []).filter((j) => j.with === q.id && !(q.joinery ?? []).some((x) => x.with === p.id && x.type === j.type)).map((j) => ({ ...j, with: p.id, ...(j.role ? { role: j.role === 'male' ? 'female' : j.role === 'female' ? 'male' : j.role } : {}) })));
          return add.length && !backIds.has(q.id) ? { ...q, joinery: [...(q.joinery ?? []), ...add] as typeof q.joinery } : q;
        });
        base = [...base, ...back]; delete stash[id]; }
      if (!Object.keys(stash).length) delete piece.ext!.stash;
    }
    // the other state's geometry (tcf offState / onState): replace shared parts by id, drop the ids that exist only
    // now, add the ones that exist only then; what was here becomes the new other state (so it switches back)
    const pa = piece.ext!.accents!.find((x) => x.id === id)!;
    const creates = new Set(a.creates ?? []);
    if (a.otherState) {
      const st = a.otherState, defs = new Map(st.parts.map((p) => [p.id, p]));
      const replaced = base.filter((p) => defs.has(p.id)).map((p) => { const c = structuredClone(p); delete c.ext; return c; });
      base = base.map((p) => (defs.has(p.id) ? { ...structuredClone(defs.get(p.id)!), ...(p.ext ? { ext: p.ext } : {}) } : p));
      const drop = new Set(st.removes.filter((x) => !creates.has(x))); // created parts already went to the stash
      const dropped = base.filter((p) => drop.has(p.id)).map((p) => structuredClone(p));
      base = base.filter((p) => !drop.has(p.id));
      const adds = (st.adds ?? []).filter((p) => !base.some((q) => q.id === p.id)).map((p) => structuredClone(p));
      base = [...base, ...adds];
      const nowOnly = [...adds.map((p) => p.id), ...(enabled ? [...creates].filter((x) => base.some((p) => p.id === x)) : [])];
      pa.otherState = { parts: replaced, ...(dropped.length ? { adds: dropped } : {}), removes: nowOnly };
    }
    // pockets of the created inlays: they leave the hosts with the inlays (createdRecess) and come back with them
    if (!enabled && creates.size) {
      const cr: Record<string, NonNullable<typeof pa.createdRecess>[string]> = {};
      base = base.map((p) => {
        const r = p.ext?.recess; if (!r?.some((x) => creates.has(x.inlay))) return p;
        cr[p.id] = r.filter((x) => creates.has(x.inlay));
        const keep = r.filter((x) => !creates.has(x.inlay)), ext = { ...p.ext };
        if (keep.length) ext.recess = keep; else delete ext.recess;
        return { ...p, ext };
      });
      if (Object.keys(cr).length) pa.createdRecess = { ...(pa.createdRecess ?? {}), ...cr };
    } else if (enabled && pa.createdRecess) {
      const cr = pa.createdRecess;
      base = base.map((p) => (cr[p.id] ? { ...p, ext: { ...p.ext, recess: [...(p.ext?.recess ?? []).filter((x) => !cr[p.id].some((y) => y.inlay === x.inlay)), ...structuredClone(cr[p.id])] } } : p));
      delete pa.createdRecess;
    }
    try {
      const values = evaluateParameters(effectiveParameters(piece.parameters, piece.ext));
      const sw = a.materialSwap;
      const parts = base.map((p) => applyBindings(sw?.parts.includes(p.id) ? { ...p, materialId: enabled ? sw.on : sw.off } : p, values));
      if (parts.some((p) => Object.values(p.dimensions).some((v) => typeof v === 'number' && !(v > 0)))) return `${a.label}: switching it ${enabled ? 'on' : 'off'} makes a dimension ≤ 0`;
      this.history.commit({ ...s, piece, parts });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  // ——— solving ———
  /** Solve `next` (shapes + constraints). Returns the solved state, or a plain-language error. */
  private solve(next: DocumentState, dragged: PRef[] = []): { state: DocumentState; result: SolveResult | null } | string {
    const cons = pruneConstraints(next.constraints ?? [], next.shapes);
    const base = { ...next, constraints: cons };
    const legacy = next.shapes.some((s) => s.kind === 'line' && (s.constraint || s.lockLength));
    if (!solverReady() || (!cons.length && !legacy)) return { state: syncSolids(rounded(base)), result: null };
    const r = solveSketch(base.shapes, cons, { dragged, probe: false, fmtLen: this.fmtLen });
    if (r.status === 'conflict' || r.status === 'failed') return r.message ?? 'The sketch can’t satisfy its constraints.';
    return { state: syncSolids(rounded({ ...base, shapes: r.shapes })), result: r };
  }
  /** Commit a sketch change (one undo step) after solving. Returns an error message or null. */
  private commitSolved(next: DocumentState, dragged: PRef[] = []): string | null {
    const r = this.solve(next, dragged);
    if (typeof r === 'string') return r;
    this.history.commit(r.state);
    return null;
  }

  /** Constraint analysis of the current sketch (memoised): fully-constrained shapes, DOF, status. */
  analysis(): SolveResult | null {
    if (!solverReady()) return null;
    const s = this.state;
    const key = JSON.stringify([s.shapes, s.constraints ?? []]);
    if (key !== this.analysisKey) {
      this.analysisKey = key;
      this.analysisCache = solveSketch(s.shapes, s.constraints ?? [], { fmtLen: this.fmtLen });
    }
    return this.analysisCache;
  }

  /** Add a shape plus any inferred constraints (coincident, H/V, typed dimensions). Inferred constraints that
   * would conflict are dropped rather than refusing the shape. */
  addShape(shape: Shape, inferred: SketchConstraint[] = []): void {
    const s = this.state;
    if (s.shapes.some((x) => x.id === shape.id)) { // never let two shapes share an id (it crashes the solver)
      const id = createId(shape.kind);
      inferred = inferred.map((c) => JSON.parse(JSON.stringify(c).split(`"${shape.id}"`).join(`"${id}"`)));
      shape = { ...shape, id };
    }
    const next = { ...s, shapes: [...s.shapes, shape], constraints: [...(s.constraints ?? []), ...inferred], selectedId: shape.id, selectedIds: [shape.id], selectedConstraint: null };
    if (this.commitSolved(next, pointRefs(shape)) === null) return;
    if (this.commitSolved({ ...next, constraints: s.constraints ?? [] }) === null) return;
    this.history.commit(syncSolids(rounded(next)));
  }

  /** Replace a shape (one undo step); linked solids follow. Typed values update that shape's dimensions.
   * Returns false if nothing changed (or the change conflicts — see lastError). */
  updateShape(next: Shape): boolean {
    const s = this.state;
    const prev = s.shapes.find((sh) => sh.id === next.id);
    if (!prev || JSON.stringify(prev) === JSON.stringify(next)) return false;
    const cons = (s.constraints ?? []).map((c) => remeasure(c, next));
    const err = this.commitSolved({ ...s, shapes: s.shapes.map((sh) => (sh.id === next.id ? next : sh)), constraints: cons }, pointRefs(next));
    this.lastError = err;
    return !err;
  }
  lastError: string | null = null;

  /** Add a constraint. Returns an error if it conflicts with, or duplicates, what is already there. */
  addConstraint(c: SketchConstraint): string | null {
    const s = this.state;
    const next = { ...s, constraints: [...(s.constraints ?? []), c] };
    const r = this.solve(next);
    if (typeof r === 'string') return r;
    if (r.result?.status === 'redundant' && r.result.redundant.includes(c.cid)) return r.result.message;
    this.history.commit({ ...r.state, selectedConstraint: isDimension(c) ? c.cid : s.selectedConstraint ?? null });
    return null;
  }
  /** Change a driving dimension. Returns an error (and changes nothing) if the sketch can't follow. */
  setDimension(cid: string, value: number): string | null {
    const s = this.state;
    const c = (s.constraints ?? []).find((k) => k.cid === cid);
    if (!c || !isDimension(c)) return 'That dimension no longer exists.';
    if (!(value > 0) && c.type !== 'angle') return 'A dimension must be more than 0.';
    if (c.value === value) return null;
    return this.commitSolved({ ...s, constraints: (s.constraints ?? []).map((k) => (k.cid === cid ? { ...k, value } as SketchConstraint : k)) });
  }
  deleteConstraint(cid: string): boolean {
    const s = this.state;
    if (!(s.constraints ?? []).some((k) => k.cid === cid)) return false;
    this.history.commit({ ...s, constraints: (s.constraints ?? []).filter((k) => k.cid !== cid), selectedConstraint: null });
    return true;
  }

  /** Apply a modify/construct operation result (one undo step); selects what it created. */
  applyOp(r: Op): string | null {
    if (typeof r === 'string') return r;
    const s = this.state;
    const next: DocumentState = { ...s, shapes: r.shapes, constraints: r.constraints, solids: r.solids ?? s.solids };
    if (r.created.length) Object.assign(next, { selectedId: r.created[r.created.length - 1], selectedIds: [...r.created], selectedConstraint: null });
    else Object.assign(next, { selectedId: null, selectedIds: [], selectedConstraint: null });
    const err = this.commitSolved(next);
    if (err) {
      // An op must never be refused just because the solver can't cope: keep the geometry, drop the new constraints.
      const old = new Set((s.constraints ?? []).map((c) => c.cid));
      return this.commitSolved({ ...next, constraints: r.constraints.filter((c) => old.has(c.cid)) }) ?? null;
    }
    return null;
  }

  deleteSelected(): boolean {
    const s = this.state;
    if (s.selectedConstraint) return this.deleteConstraint(s.selectedConstraint);
    if (!s.selectedId && !s.selectedIds?.length && s.selectedPartIds?.length) {
      const gone = new Set(s.selectedPartIds);
      this.history.commit({ ...s, parts: (s.parts ?? []).filter((p) => !gone.has(p.id)), selectedPartIds: [] });
      return true;
    }
    const ids = new Set(this.selection);
    if (!ids.size) return false;
    const shapes = s.shapes.filter((sh) => !ids.has(sh.id));
    this.history.commit(syncSolids({
      ...s,
      shapes,
      solids: s.solids.filter((sol) => !ids.has(sol.sourceShapeId)),
      constraints: pruneConstraints(s.constraints ?? [], shapes),
      selectedId: null,
      selectedIds: [],
    }));
    return true;
  }

  /** Extrude the selected (or given) closed profile. Returns an error message or the new solid. */
  extrude(depth: number, shapeId = this.state.selectedId, op: 'new' | 'cut' = 'new'): Solid | string {
    const s = this.state;
    const shape = s.shapes.find((sh) => sh.id === shapeId);
    if (!shape) return 'Select a closed profile (rectangle, circle, or a closed chain of lines and arcs) to extrude.';
    if (shape.construction) return 'That’s construction geometry — it’s only a guide. Right-click → Normal geometry to extrude it.';
    const isChain = shape.kind === 'line' || shape.kind === 'arc';
    if (!isChain && !isClosedExtrudable(shape)) return 'Select a closed rectangle or circle to extrude.';
    if (isChain && !loopContaining(s.shapes, shape.id)) {
      const gaps = openPoints(s.shapes, shape.id);
      const where = gaps.slice(0, 2).map((p) => `(${+p.x.toFixed(1)}, ${+p.y.toFixed(1)})`).join(' and ');
      return gaps.length ? `That outline isn’t closed — there’s a gap near ${where}. Drag the ends together (they snap) or draw a line across.` : 'That outline isn’t a single closed loop (lines cross or branch). Trim the extra pieces, then extrude.';
    }
    if (!(depth > 0)) return 'Extrude depth must be greater than 0.';
    const members = isChain ? loopContaining(s.shapes, shape.id)!.members : [shape.id];
    if (s.solids.some((sol) => members.includes(sol.sourceShapeId))) return 'That profile is already extruded — edit its depth in the properties panel.';
    const solid = solidFromShape(shape, depth, createId('solid'), s.shapes)!;
    if (op === 'cut') {
      solid.op = 'cut';
      if (!cutOverlapsBody(solid, s.solids)) return 'Cut needs to overlap an existing solid — extrude a body first, then draw the cut profile over it.';
    }
    this.history.commit({ ...s, solids: [...s.solids, solid], selectedId: shape.id });
    return solid;
  }

  /** Replace the timeline (features, parameters, rollback) as one undo step. */
  setTimeline(next: Timeline): void {
    this.history.commit({ ...this.state, timeline: structuredClone(next) });
  }
  get timeline(): Timeline { return this.state.timeline ?? emptyTimeline(); }
  /** Replace the assembly (components, instances, joints) as one undo step. */
  setAssembly(next: Assembly): void {
    this.history.commit({ ...this.state, assembly: structuredClone(next) });
  }
  /** Live joint drive while a slider is dragged: no undo step (the drag end commits one). */
  previewAssembly(next: Assembly): void {
    this.history.replace({ ...this.state, assembly: structuredClone(next) });
  }
  get assembly(): Assembly { return this.state.assembly ?? emptyAssembly(); }
  /** Mass-properties material of a body / instance (saved with the project) as one undo step. */
  setMaterial(id: string, material: string): void { this.history.commit({ ...this.state, materials: { ...(this.state.materials ?? {}), [id]: material } }); }
  get materials(): Record<string, string> { return this.state.materials ?? {}; }
  /** Appearance per body / part id (one undo step; null clears it back to the default look). */
  setAppearance(ids: string[], look: string | null): void {
    const next = { ...(this.state.appearance ?? {}) };
    for (const id of ids) { if (look) next[id] = look; else delete next[id]; }
    this.history.commit({ ...this.state, appearance: next });
  }
  get appearance(): Record<string, string> { return this.state.appearance ?? {}; }
  /** Replace the drawing sheets as one undo step (or, with `preview`, without one — view / dimension drags). */
  setDrawing(next: DrawingDoc, preview = false): void { const s = { ...this.state, drawing: structuredClone(next) }; if (preview) this.history.replace(s); else this.history.commit(s); }
  get drawing(): DrawingDoc { return this.state.drawing ?? emptyDrawing(); }
  /** Replace the sheet-metal parts as one undo step. */
  setSheetMetal(next: SheetMetalPart[]): void { this.history.commit({ ...this.state, sheetMetal: structuredClone(next) }); }
  get sheetMetal(): SheetMetalPart[] { return this.state.sheetMetal ?? []; }
  setMeshes(next: MeshBody[]): void { this.history.commit({ ...this.state, meshes: structuredClone(next) }); }
  get meshes(): MeshBody[] { return this.state.meshes ?? []; }
  setInspect(next: InspectSettings): void { this.history.commit({ ...this.state, inspect: structuredClone(next) }); }
  get inspect(): InspectSettings { return this.state.inspect ?? defaultInspect(); }
  /** Append imported shapes (DXF) as one undo step. */
  addShapes(shapes: Shape[]): void { this.history.commit({ ...this.state, shapes: [...this.state.shapes, ...structuredClone(shapes).map(roundShape)] }); }
  /** Replace the whole document as one undo step (restore a saved version). */
  restore(next: DocumentState): void { this.history.commit(docOf(next)); }

  /** Replace the whole document (load / new) as one undo step. */
  load(next: DocumentState): void {
    this.history.commit(docOf(next));
  }
  /** Replace the document without an undo step (autosave restore on startup). */
  reset(next: DocumentState): void {
    this.history.replace(docOf(next));
  }

  setSolidMaterial(solidId: string, material: string | null): boolean {
    const s = this.state;
    const sol = s.solids.find((x) => x.id === solidId);
    if (!sol || (sol.material ?? null) === material) return false;
    this.history.commit({ ...s, solids: s.solids.map((x) => { if (x.id !== solidId) return x; const n = { ...x }; if (material) n.material = material; else delete n.material; return n; }) });
    return true;
  }

  setSolidDepth(solidId: string, depth: number): boolean {
    const s = this.state;
    const sol = s.solids.find((x) => x.id === solidId);
    if (!sol || !(depth > 0) || sol.depth === depth) return false;
    this.history.commit({ ...s, solids: s.solids.map((x) => (x.id === solidId ? { ...x, depth } : x)) });
    return true;
  }

  // Live edits (drag-move): preview without history, then commit once.
  beginLive(): void {
    this.liveOrigin = structuredClone(this.state);
  }
  /** Preview a drag. `dragged` points are held under the cursor when the constraints allow it. */
  live(next: DocumentState, dragged: PRef[] = []): void {
    const r = this.solve(next, dragged);
    if (typeof r === 'string') return; // can't follow there: keep the last good pose
    this.history.replace(r.state);
  }
  endLive(): void {
    if (!this.liveOrigin) return;
    const final = structuredClone(this.state);
    const changed = JSON.stringify(this.liveOrigin.shapes) !== JSON.stringify(final.shapes);
    this.history.replace(this.liveOrigin);
    if (changed) this.history.commit(final);
    else this.history.replace({ ...this.liveOrigin, selectedId: final.selectedId, selectedIds: final.selectedIds });
    this.liveOrigin = null;
  }

  undo(): boolean {
    return !!this.history.undo();
  }
  redo(): boolean {
    return !!this.history.redo();
  }
}

/** Every point of a shape as a solver ref (used to hold an edited shape in place). */
export function pointRefs(s: Shape): PRef[] {
  const roles = s.kind === 'line' ? ['a', 'b'] : s.kind === 'circle' ? ['c'] : s.kind === 'arc' ? ['c', 's', 'e'] : ['p0', 'p1', 'p2', 'p3'];
  return roles.map((pt) => ({ id: s.id, pt }) as PRef);
}

/** A dimension on `shape` takes the shape's new measured value (typing in the properties panel drives it). */
function remeasure(c: SketchConstraint, shape: Shape): SketchConstraint {
  if (c.type === 'length' && c.l.id === shape.id) {
    if (shape.kind === 'line') return { ...c, value: d2(shape.a, shape.b) };
    if (shape.kind === 'rect') return { ...c, value: c.l.edge! % 2 ? Math.abs(shape.h) : Math.abs(shape.w) };
  }
  if ((c.type === 'radius' || c.type === 'diameter') && c.c.id === shape.id && (shape.kind === 'circle' || shape.kind === 'arc')) return { ...c, value: c.type === 'radius' ? shape.r : shape.r * 2 };
  if ((c.type === 'distance' || c.type === 'hdistance' || c.type === 'vdistance') && c.p1.id === shape.id && c.p2.id === shape.id) {
    const a = getPoint(shape, c.p1.pt), b = getPoint(shape, c.p2.pt);
    if (a && b) return { ...c, value: c.type === 'distance' ? d2(a, b) : c.type === 'hdistance' ? b.x - a.x : b.y - a.y };
  }
  return c;
}
export type { Point };

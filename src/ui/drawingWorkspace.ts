/** Phase 5 Drawing workspace: sheets (Letter / Tabloid / A4 / A3) with a title block, standard and section views
 * projected from the B-rep, manual dimensions / notes / hole callouts, a BOM table on assembly sheets, and PDF / DXF
 * export. The sheet is shown as SVG; clicks map to sheet mm through the paper's box (the SVG is letter-boxed). */
import { activeSheet, addSection, addViews, autoLayout, did, intersect, nearestCircle, nearestSegment, newSheet, replaceSheet, snapPoint, viewAt, viewSpecs } from '../drawing/layout';
import type { BodySpec, Proj2D } from '../drawing/projectKernel';
import { buildPage, fromSheet, toSheet, viewScale, type BomLine, type Page } from '../drawing/sheet';
import { COMPANY, SCALES, scaleLabel, SHEET_MM, SHEET_SIZES, type Axis, type Dim, type DrawingDoc, type P2, type Sheet, type SheetSize } from '../drawing/types';
import { pagesToPDF, pageToDXF, pageToSVG } from '../drawing/writers';
import { formDialog, num } from './dialog';

export interface DrawingHooks {
  drawing(): DrawingDoc;
  setDrawing(d: DrawingDoc, preview?: boolean): void;
  /** Changes whenever the projected geometry would (timeline, assembly poses). */
  modelKey(): string;
  bodySpecs(sheet: Sheet): BodySpec[];
  project(bodies: BodySpec[], sheet: Sheet): Promise<Record<string, Proj2D>>;
  bodies(): { id: string; name: string }[];
  bom(): BomLine[];
  holeText(d: number): string;
  material(body: string): string;
  centre(sheet: Sheet): [number, number, number];
  download(name: string, data: BlobPart, type: string): void;
  hint(msg: string): void;
  close(): void;
}
type Tool = 'select' | 'linear' | 'radial' | 'diameter' | 'angle' | 'hole' | 'note';
const TOOLS: [Tool, string, string][] = [
  ['select', 'Select', 'Drag views or annotations · Delete removes the selected annotation'],
  ['linear', 'Linear', 'Linear dimension: click two points (vertices, ends or hole centres), then where the dimension line goes'],
  ['radial', 'Radius', 'Radius: click a circle or arc, then where the text goes'],
  ['diameter', 'Diameter', 'Diameter: click a circle, then where the text goes'],
  ['angle', 'Angle', 'Angle: click two straight edges, then where the arc goes'],
  ['hole', 'Hole callout', 'Hole callout: click a hole, then where the callout goes (text from the Hole feature)'],
  ['note', 'Note', 'Note: click where it goes (click inside a view first for a leader)'],
];
const slug = (s: string) => s.trim().replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'drawing';

export class DrawingWorkspace {
  readonly el: HTMLElement;
  private side: HTMLElement;
  private paper: HTMLElement;
  private status: HTMLElement;
  private tool: Tool = 'select';
  private picks: { view: string; p: P2; circle?: { c: P2; r: number }; seg?: [P2, P2] }[] = [];
  private selected: string | null = null;
  private cache = new Map<string, Promise<Record<string, Proj2D>>>();
  private cacheModel = '';
  private proj: Record<string, Proj2D> = {};
  private page: Page | null = null;
  private drag: { kind: 'view' | 'dim'; id: string; start: P2; orig: Sheet } | null = null;
  private renderSeq = 0;
  /** Resolves when the latest render (including any projection) has finished. */
  ready: Promise<void> = Promise.resolve();
  private hooks: DrawingHooks;

  constructor(host: HTMLElement, hooks: DrawingHooks) {
    this.hooks = hooks;
    this.el = document.createElement('div');
    this.el.className = 'dwg';
    this.el.dataset.testid = 'drawing';
    this.el.hidden = true;
    this.el.innerHTML = `<aside class="dwg-side" aria-label="Drawing">
      <h3>Drawing</h3>
      <label class="dwg-row">Sheet <select data-dwg="sheet" title="Active sheet"></select></label>
      <div class="dwg-btns"><button data-dwg="new-part" title="New sheet for one body (or all bodies)">+ Part sheet</button><button data-dwg="new-asm" title="New sheet for the assembly, with a BOM table">+ Assembly sheet</button><button data-dwg="del" title="Delete this sheet">Delete</button></div>
      <label class="dwg-row">Size <select data-dwg="size" title="Sheet size (landscape)">${SHEET_SIZES.map((s) => `<option value="${s}">${s} ${SHEET_MM[s][0]}×${SHEET_MM[s][1]}</option>`).join('')}</select></label>
      <label class="dwg-row">Scale <select data-dwg="scale" title="Sheet scale (Auto picks the largest standard scale that fits)"><option value="auto">Auto</option>${SCALES.map((s) => `<option value="${s}">${scaleLabel(s)}</option>`).join('')}</select></label>
      <div class="dwg-btns"><button data-dwg="title" title="Edit the title block">Title block…</button></div>
      <h4>Views</h4>
      <div class="dwg-btns"><button data-dwg="std" title="Front, top, right and isometric, third-angle">Standard views</button><button data-dwg="section" title="Add a section view through a plane">Section…</button><button data-dwg="layout" title="Re-place all views and pick the scale">Auto layout</button></div>
      <h4>Annotate</h4>
      <div class="dwg-btns dwg-tools">${TOOLS.map(([t, l, tip]) => `<button data-tool="${t}" title="${tip}" aria-pressed="${t === 'select'}">${l}</button>`).join('')}</div>
      <label class="dwg-row">Linear <select data-dwg="ldir" title="Direction of linear dimensions"><option value="auto">Auto</option><option value="h">Horizontal</option><option value="v">Vertical</option><option value="aligned">Aligned</option></select></label>
      <div class="dwg-btns"><button data-dwg="delete-dim" title="Delete the selected annotation" disabled>Delete annotation</button></div>
      <label class="dwg-check"><input type="checkbox" data-dwg="bom"> BOM table</label>
      <h4>Export</h4>
      <div class="dwg-btns"><button data-dwg="pdf" title="All sheets, one page each">PDF</button><button data-dwg="dxf" title="This sheet, mm, R12 with layers">DXF</button></div>
      <div class="dwg-btns"><button data-dwg="close" title="Back to the 3D model">◀ Back to model</button></div>
      <p class="dwg-status" aria-live="polite"></p>
    </aside><div class="dwg-main"><div class="dwg-paper" data-testid="dwg-paper"></div></div>`;
    host.append(this.el);
    this.side = this.el.querySelector('.dwg-side')!;
    this.paper = this.el.querySelector('.dwg-paper')!;
    this.status = this.el.querySelector('.dwg-status')!;
    const q = <T extends HTMLElement>(k: string) => this.side.querySelector(`[data-dwg="${k}"]`) as T;
    this.side.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.tool) return this.setTool(b.dataset.tool as Tool);
      const k = b.dataset.dwg;
      if (k === 'new-part') void this.newSheetDialog('part');
      else if (k === 'new-asm') void this.newSheetDialog('assembly');
      else if (k === 'del') this.deleteSheet();
      else if (k === 'title') void this.titleDialog();
      else if (k === 'std') void this.addStandard();
      else if (k === 'section') void this.sectionDialog();
      else if (k === 'layout') void this.relayout();
      else if (k === 'delete-dim') this.deleteSelected();
      else if (k === 'pdf') void this.exportPDF();
      else if (k === 'dxf') void this.exportDXF();
      else if (k === 'close') this.hooks.close();
    });
    q<HTMLSelectElement>('sheet').addEventListener('change', (e) => { this.hooks.setDrawing({ ...this.doc(), active: (e.target as HTMLSelectElement).value }); this.picks = []; this.selected = null; void this.render(); });
    q<HTMLSelectElement>('size').addEventListener('change', (e) => void this.setSize((e.target as HTMLSelectElement).value as SheetSize));
    q<HTMLSelectElement>('scale').addEventListener('change', (e) => { const v = (e.target as HTMLSelectElement).value; const id = this.sheet()?.id; if (id) { if (v === 'auto') this.autoScale.add(id); else this.autoScale.delete(id); } void this.relayout(v === 'auto' ? undefined : +v); });
    q<HTMLInputElement>('bom').addEventListener('change', (e) => void this.toggleBom((e.target as HTMLInputElement).checked));
    this.paper.addEventListener('pointerdown', (e) => this.down(e));
    this.paper.addEventListener('pointermove', (e) => this.move(e));
    this.paper.addEventListener('pointerup', () => this.up());
    this.el.addEventListener('keydown', (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected && !(e.target as HTMLElement).closest('input,select')) { e.preventDefault(); this.deleteSelected(); }
      if (e.key === 'Escape') { this.picks = []; this.setTool('select'); }
    });
  }

  get open(): boolean { return !this.el.hidden; }
  show(): void { this.el.hidden = false; this.el.tabIndex = -1; this.el.focus(); this.ready = this.render(); }
  hide(): void { this.el.hidden = true; }
  /** Model or document changed (undo, rebuild): re-render if open. */
  refresh(): void { if (this.open) this.ready = this.render(); }

  private doc(): DrawingDoc { return this.hooks.drawing(); }
  private sheet(): Sheet | null { return activeSheet(this.doc()); }
  /** The drawing before a new sheet was previewed: its first real commit is recorded against this (one undo step). */
  private pendingBase: DrawingDoc | null = null;
  private commit(s: Sheet, msg?: string, preview = false): void {
    const next = { ...replaceSheet(this.doc(), s), active: s.id };
    if (!preview && this.pendingBase) { this.hooks.setDrawing(this.pendingBase, true); this.pendingBase = null; }
    this.hooks.setDrawing(next, preview);
    if (msg) this.say(msg);
    if (!preview) this.ready = this.render();
  }
  private say(msg: string): void { this.status.textContent = msg; }

  private async projectFor(s: Sheet): Promise<Record<string, Proj2D>> {
    const mk = this.hooks.modelKey();
    if (mk !== this.cacheModel) { this.cache.clear(); this.cacheModel = mk; }
    const bodies = this.hooks.bodySpecs(s);
    const key = JSON.stringify([bodies, viewSpecs(s).map((v) => [v.kind, v.section])]);
    // views are cached by content; ids are mapped back per sheet
    let p = this.cache.get(key);
    if (!p) { p = this.hooks.project(bodies, { ...s, views: s.views.map((v, i) => ({ ...v, id: `v${i}` })) }); this.cache.set(key, p); p.catch(() => this.cache.delete(key)); }
    const r = await p;
    return Object.fromEntries(s.views.map((v, i) => [v.id, r[`v${i}`]]).filter((x) => x[1]));
  }
  private bomFor(s: Sheet): BomLine[] { return s.kind === 'assembly' ? this.hooks.bom() : []; }
  private ctxFor(s: Sheet, proj: Record<string, Proj2D>) {
    const d = this.doc();
    return { proj, bom: this.bomFor(s), sheetNo: d.sheets.findIndex((x) => x.id === s.id) + 1, sheetCount: d.sheets.length };
  }

  async render(): Promise<void> {
    const seq = ++this.renderSeq;
    this.syncSide();
    const s = this.sheet();
    if (!s) {
      this.page = null;
      this.paper.innerHTML = `<div class="dwg-empty" data-testid="dwg-empty"><p><b>No drawing sheets yet.</b></p><p>Make a sheet for a part (one body, or all of them) or for the assembly (with a BOM table), then add the standard views.</p><button data-act="new-part">+ Part sheet</button> <button data-act="new-asm">+ Assembly sheet</button></div>`;
      this.paper.querySelector('[data-act="new-part"]')!.addEventListener('click', () => void this.newSheetDialog('part'));
      this.paper.querySelector('[data-act="new-asm"]')!.addEventListener('click', () => void this.newSheetDialog('assembly'));
      return;
    }
    let proj: Record<string, Proj2D> = {};
    if (s.views.length) {
      if (!this.page) this.say('Projecting views…');
      try { proj = await this.projectFor(s); } catch (e) { if (seq === this.renderSeq) this.say(`Projection failed: ${(e as Error).message}`); return; }
      if (seq !== this.renderSeq) return;
    }
    this.proj = proj;
    this.draw();
    if (/Projecting/.test(this.status.textContent ?? '')) this.say(TOOLS.find((t) => t[0] === this.tool)![2]);
  }
  private draw(): void {
    const s = this.sheet();
    if (!s) return;
    this.page = buildPage(s, this.ctxFor(s, this.proj));
    const H = this.page.h, mark: string[] = [];
    const dot = (p: P2, cls: string) => mark.push(`<circle class="${cls}" cx="${p[0]}" cy="${H - p[1]}" r="1.6" fill="none" stroke="#e8590c" stroke-width="0.4"/>`);
    for (const k of this.picks) { const v = s.views.find((x) => x.id === k.view); if (v) dot(toSheet(s, v, this.proj[v.id], k.p), 'dwg-pick'); }
    const sel = s.dims.find((d) => d.id === this.selected);
    if (sel) dot(this.anchor(s, sel), 'dwg-sel');
    const svg = pageToSVG(this.page, { highlight: mark.join('') }).replace(/ width="[\d.]+mm" height="[\d.]+mm"/, ' width="100%" height="100%" preserveAspectRatio="xMidYMid meet"');
    this.paper.innerHTML = svg;
    this.paper.dataset.views = String(s.views.length);
  }
  private syncSide(): void {
    const d = this.doc(), s = this.sheet();
    const sel = this.side.querySelector('[data-dwg="sheet"]') as HTMLSelectElement;
    sel.innerHTML = d.sheets.map((x, i) => `<option value="${x.id}">${i + 1}. ${x.name.replace(/</g, '&lt;')}${x.kind === 'assembly' ? ' (assembly)' : ''}</option>`).join('');
    if (s) sel.value = s.id;
    for (const el of this.side.querySelectorAll<HTMLButtonElement | HTMLSelectElement | HTMLInputElement>('button[data-dwg], select, input')) {
      const k = el.dataset.dwg ?? '';
      if (!['new-part', 'new-asm', 'close'].includes(k)) el.disabled = !s;
    }
    (this.side.querySelector('[data-dwg="delete-dim"]') as HTMLButtonElement).disabled = !this.selected;
    for (const b of this.side.querySelectorAll<HTMLButtonElement>('[data-tool]')) { b.disabled = !s?.views.length; b.setAttribute('aria-pressed', String(b.dataset.tool === this.tool)); }
    if (!s) return;
    (this.side.querySelector('[data-dwg="size"]') as HTMLSelectElement).value = s.size;
    (this.side.querySelector('[data-dwg="scale"]') as HTMLSelectElement).value = String(s.scale);
    const bom = this.side.querySelector('[data-dwg="bom"]') as HTMLInputElement;
    bom.checked = !!s.bom; bom.disabled = s.kind !== 'assembly';
    (this.side.querySelector('[data-dwg="section"]') as HTMLButtonElement).disabled = !s.views.length;
  }

  // ——— sheet commands ———
  async newSheetDialog(kind: 'part' | 'assembly'): Promise<void> {
    const bodies = this.hooks.bodies();
    if (kind === 'part' && !bodies.length) return this.say('Nothing to draw yet — build a solid body first.');
    if (kind === 'assembly' && !this.hooks.bom().length) return this.say('The assembly is empty — insert component instances first.');
    const v = await formDialog(kind === 'part' ? 'New part sheet' : 'New assembly sheet', [
      ...(kind === 'part' ? [{ key: 'body', label: 'Body', type: 'select' as const, value: bodies[0].id, options: [...bodies.map((b) => [b.id, b.name] as [string, string]), ['all', 'All bodies'] as [string, string]] }] : []),
      { key: 'name', label: 'Part name', type: 'text', value: '', hint: kind === 'part' ? 'Blank = the body name' : 'Blank = “Assembly”' },
      { key: 'size', label: 'Sheet size', type: 'select', value: 'Letter', options: SHEET_SIZES.map((s) => [s, `${s} (${SHEET_MM[s][0]} × ${SHEET_MM[s][1]} mm)`]) },
      { key: 'views', label: 'Add the standard views', type: 'check', value: true },
    ], { ok: 'Create' });
    if (!v) return;
    const body = kind === 'part' ? String(v.body) : 'all';
    const name = String(v.name).trim() || (kind === 'assembly' ? 'Assembly' : body === 'all' ? 'Part' : bodies.find((b) => b.id === body)!.name);
    const d = this.doc();
    let s = newSheet({ name, size: v.size as SheetSize, kind, body, material: kind === 'part' && body !== 'all' ? this.hooks.material(body) : '', number: `TCF-D${String(d.sheets.length + 1).padStart(3, '0')}` });
    if (kind === 'assembly') s.bom = { x: 0, y: 0 };
    // with views, the sheet is a preview until its layout commits: creating a sheet is one undo step, not two
    if (v.views) this.pendingBase = d;
    this.hooks.setDrawing({ sheets: [...d.sheets, s], active: s.id }, !!v.views);
    this.selected = null; this.picks = [];
    if (v.views) { s = addViews(s); await this.layoutAndCommit(s, `Sheet “${name}” · standard views`); } else { this.say(`Sheet “${name}” created`); this.ready = this.render(); await this.ready; }
  }
  private deleteSheet(): void {
    const d = this.doc(), s = this.sheet();
    if (!s) return;
    const sheets = d.sheets.filter((x) => x.id !== s.id);
    this.hooks.setDrawing({ sheets, active: sheets.at(-1)?.id ?? null });
    this.selected = null; this.picks = [];
    this.say(`Deleted sheet “${s.name}” · Undo restores it`);
    this.ready = this.render();
  }
  /** Sheets whose scale the user left on Auto: those may re-scale when views are added. */
  private autoScale = new Set<string>();
  private async layoutAndCommit(s: Sheet, msg: string, force?: number, keepScale = false): Promise<void> {
    if (this.autoScale.has(s.id)) keepScale = false;
    try {
      this.say('Projecting views…');
      const proj = await this.projectFor(s), rows = this.bomFor(s).length;
      // keepScale: the user's scale stays; if the views no longer fit at it, say so (Auto would pick a smaller one)
      const auto = keepScale ? autoLayout(s, proj, rows) : null;
      const laid = autoLayout(s, proj, rows, keepScale ? s.scale : force);
      const warn = auto && auto.scale < s.scale ? ` · ⚠ the views don’t all fit at ${scaleLabel(s.scale)} — Scale → Auto would use ${scaleLabel(auto.scale)}` : '';
      this.commit(laid, `${msg} · scale ${scaleLabel(laid.scale)}${keepScale && !warn ? ' (kept)' : ''}${warn}`);
      await this.ready;
    } catch (e) { this.commit(s); this.say(`Projection failed: ${(e as Error).message}`); }
  }
  async addStandard(): Promise<void> { const s = this.sheet(); if (s) await this.layoutAndCommit(addViews(s), 'Standard views (third-angle)'); }
  async relayout(force?: number): Promise<void> { const s = this.sheet(); if (s?.views.length) await this.layoutAndCommit(s, force ? 'Scale set' : 'Auto layout', force); else if (s && force) this.commit({ ...s, scale: force }); }
  private async setSize(size: SheetSize): Promise<void> { const s = this.sheet(); if (!s) return; const n = { ...s, size }; if (n.views.length) await this.layoutAndCommit(n, `Sheet size ${size}`); else this.commit(n, `Sheet size ${size}`); }
  private async toggleBom(on: boolean): Promise<void> { const s = this.sheet(); if (!s) return; const n = { ...s, bom: on ? { x: 0, y: 0 } : null }; if (n.views.length) await this.layoutAndCommit(n, on ? 'BOM table on' : 'BOM table off'); else this.commit(n); }
  async titleDialog(): Promise<void> {
    const s = this.sheet();
    if (!s) return;
    const t = s.title;
    const v = await formDialog('Title block', [
      { key: 'company', label: 'Company', type: 'text', value: t.company || COMPANY },
      { key: 'part', label: 'Part name', type: 'text', value: t.part },
      { key: 'number', label: 'Drawing no.', type: 'text', value: t.number },
      { key: 'material', label: 'Material', type: 'text', value: t.material },
      { key: 'rev', label: 'Revision', type: 'text', value: t.rev },
      { key: 'date', label: 'Date', type: 'text', value: t.date },
      { key: 'drawnBy', label: 'Drawn by', type: 'text', value: t.drawnBy },
    ], { ok: 'Apply' });
    if (!v) return;
    const title = Object.fromEntries(Object.keys(t).map((k) => [k, String(v[k] ?? '').trim()])) as unknown as Sheet['title'];
    this.commit({ ...s, name: title.part || s.name, title }, 'Title block updated');
    await this.ready;
  }
  async sectionDialog(): Promise<void> {
    const s = this.sheet();
    if (!s) return;
    const c = this.hooks.centre(s);
    const v = await formDialog('Section view', [
      { key: 'axis', label: 'Cutting plane', type: 'select', value: 'Y', options: [['Y', 'XZ plane (normal Y) — cut shown on the top view'], ['X', 'YZ plane (normal X) — cut shown on the top view'], ['Z', 'XY plane (normal Z) — cut shown on the front view']] },
      { key: 'offset', label: 'Offset (mm)', type: 'text', value: '', hint: 'Blank = through the middle of the part' },
    ], { ok: 'Add section', validate: (x) => (String(x.offset).trim() && num(x.offset) == null ? 'Enter a number (mm)' : null) });
    if (!v) return;
    const axis = v.axis as Axis, i = { X: 0, Y: 1, Z: 2 }[axis];
    const off = String(v.offset).trim() ? num(v.offset)! : Math.round(c[i] * 100) / 100;
    const n = addSection(s, axis, off);
    await this.layoutAndCommit(n, `Section ${n.views.at(-1)!.section!.label}-${n.views.at(-1)!.section!.label} at ${axis} = ${off} mm`, undefined, true);
  }

  // ——— tools ———
  setTool(t: Tool): void {
    this.tool = t; this.picks = [];
    if (t !== 'select') this.selected = null;
    this.syncSide();
    this.say(TOOLS.find((x) => x[0] === t)![2]);
    if (this.page) this.draw();
  }
  private sheetPt(e: MouseEvent): P2 {
    const s = this.sheet()!, [W, H] = SHEET_MM[s.size], r = this.paper.getBoundingClientRect();
    const k = Math.min(r.width / W, r.height / H), ox = r.left + (r.width - W * k) / 2, oy = r.top + (r.height - H * k) / 2;
    return [(e.clientX - ox) / k, H - (e.clientY - oy) / k];
  }
  /** Where an annotation can be grabbed (sheet mm). */
  private anchor(s: Sheet, d: Dim): P2 {
    if (d.type === 'note') return [d.x, d.y];
    const v = s.views.find((x) => x.id === d.view);
    if (!v) return [0, 0];
    const S = (p: P2) => toSheet(s, v, this.proj[v.id], p);
    if (d.type === 'radial' || d.type === 'hole') return S(d.at);
    if (d.type === 'angle') { const V = S(d.v), A = S(d.a), B = S(d.b); const a1 = Math.atan2(A[1] - V[1], A[0] - V[0]); let da = Math.atan2(B[1] - V[1], B[0] - V[0]) - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; return [V[0] + d.r * Math.cos(a1 + da / 2), V[1] + d.r * Math.sin(a1 + da / 2)]; }
    const A = S(d.a), B = S(d.b), m: P2 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    if (d.dir === 'h') return [m[0], m[1] + d.offset];
    if (d.dir === 'v') return [m[0] + d.offset, m[1]];
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    return [m[0] - ((B[1] - A[1]) / l) * d.offset, m[1] + ((B[0] - A[0]) / l) * d.offset];
  }
  private dimAt(s: Sheet, p: P2, tol = 4): Dim | null {
    let best: Dim | null = null, bd = tol;
    for (const d of s.dims) { const a = this.anchor(s, d), k = Math.hypot(a[0] - p[0], a[1] - p[1]); if (k < bd) { bd = k; best = d; } }
    return best;
  }
  /** Move an annotation so its anchor lands at sheet point p. */
  private moveDim(s: Sheet, d: Dim, p: P2): Dim {
    if (d.type === 'note') return { ...d, x: p[0], y: p[1] };
    const v = s.views.find((x) => x.id === d.view)!, pr = this.proj[v.id];
    if (d.type === 'radial' || d.type === 'hole') return { ...d, at: fromSheet(s, v, pr, p) };
    if (d.type === 'angle') { const V = toSheet(s, v, pr, d.v); return { ...d, r: Math.max(3, Math.hypot(p[0] - V[0], p[1] - V[1])) }; }
    return { ...d, offset: this.offsetFor(s, v.id, d.a, d.b, d.dir, p) };
  }
  private offsetFor(s: Sheet, view: string, a: P2, b: P2, dir: 'h' | 'v' | 'aligned', p: P2): number {
    const v = s.views.find((x) => x.id === view)!, A = toSheet(s, v, this.proj[v.id], a), B = toSheet(s, v, this.proj[v.id], b), m: P2 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    if (dir === 'h') return p[1] - m[1];
    if (dir === 'v') return p[0] - m[0];
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    return ((p[0] - m[0]) * -(B[1] - A[1]) + (p[1] - m[1]) * (B[0] - A[0])) / l;
  }

  private down(e: PointerEvent): void {
    const s = this.sheet();
    if (!s || !this.page || e.button > 0) return;
    const p = this.sheetPt(e);
    this.el.focus();
    if (this.tool === 'select') {
      const d = this.dimAt(s, p);
      if (d) { this.selected = d.id; this.drag = { kind: 'dim', id: d.id, start: p, orig: s }; this.syncSide(); this.draw(); return; }
      this.selected = null;
      const v = viewAt(s, this.proj, p);
      if (v) this.drag = { kind: 'view', id: v.id, start: p, orig: s };
      this.syncSide(); this.draw();
      return;
    }
    if (this.tool === 'note') return void this.placeNote(s, p);
    const v = this.picks.length ? s.views.find((x) => x.id === this.picks[0].view)! : viewAt(s, this.proj, p);
    const need = this.tool === 'linear' || this.tool === 'angle' ? 2 : 1;
    if (this.picks.length >= need) return this.finish(s, p);
    if (!v || v.kind === 'iso') return this.say(v ? 'Dimension the orthographic views (isometric lengths are foreshortened).' : 'Click inside a view.');
    const pr = this.proj[v.id], local = fromSheet(s, v, pr, p), tol = 3 / viewScale(s, v);
    if (this.tool === 'linear') {
      const q = snapPoint(pr, local, tol);
      if (!q) return this.say('No point there — click a vertex, an edge end or a hole centre.');
      this.picks.push({ view: v.id, p: q });
      this.say(this.picks.length === 1 ? 'Now the second point' : 'Now click where the dimension line goes');
    } else if (this.tool === 'angle') {
      const seg = nearestSegment(pr, local, tol);
      if (!seg) return this.say('No straight edge there — click an edge.');
      this.picks.push({ view: v.id, p: local, seg });
      this.say(this.picks.length === 1 ? 'Now the second edge' : 'Now click where the arc goes');
    } else {
      const c = nearestCircle(pr, local, tol);
      if (!c) return this.say('No circle there — click on a hole or arc outline.');
      this.picks.push({ view: v.id, p: c.c, circle: { c: c.c, r: c.r } });
      this.say('Now click where the text goes');
    }
    this.draw();
  }
  private finish(s: Sheet, p: P2): void {
    const k = this.picks, view = k[0].view, v = s.views.find((x) => x.id === view)!, pr = this.proj[view];
    let d: Dim | null = null;
    if (this.tool === 'linear') {
      const a = k[0].p, b = k[1].p;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) { this.picks = []; return this.say('Pick two different points.'); }
      let dir = (this.side.querySelector('[data-dwg="ldir"]') as HTMLSelectElement).value as 'auto' | 'h' | 'v' | 'aligned';
      if (dir === 'auto') {
        const A = toSheet(s, v, pr, a), B = toSheet(s, v, pr, b), m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        dir = Math.abs(a[1] - b[1]) < 1e-6 ? 'h' : Math.abs(a[0] - b[0]) < 1e-6 ? 'v' : Math.abs(p[1] - m[1]) > Math.abs(p[0] - m[0]) ? 'h' : 'v';
      }
      d = { id: did('dim'), type: 'linear', view, a, b, dir, offset: this.offsetFor(s, view, a, b, dir, p) };
    } else if (this.tool === 'angle') {
      const s1 = k[0].seg!, s2 = k[1].seg!, V = intersect(s1, s2);
      if (!V) { this.picks = []; return this.say('Those edges are parallel — no angle.'); }
      const far = (sg: [P2, P2]): P2 => (Math.hypot(sg[0][0] - V[0], sg[0][1] - V[1]) > Math.hypot(sg[1][0] - V[0], sg[1][1] - V[1]) ? sg[0] : sg[1]);
      const Vs = toSheet(s, v, pr, V);
      d = { id: did('dim'), type: 'angle', view, v: V, a: far(s1), b: far(s2), r: Math.max(4, Math.hypot(p[0] - Vs[0], p[1] - Vs[1])) };
    } else {
      const c = k[0].circle!, at = fromSheet(s, v, pr, p);
      d = this.tool === 'hole' ? { id: did('dim'), type: 'hole', view, c: c.c, r: c.r, at, text: this.hooks.holeText(2 * c.r) }
        : { id: did('dim'), type: 'radial', view, c: c.c, r: c.r, at, diameter: this.tool === 'diameter' };
    }
    this.picks = [];
    const label = d.type === 'linear' ? `Linear ${d.dir === 'h' ? 'horizontal' : d.dir === 'v' ? 'vertical' : 'aligned'}` : d.type === 'hole' ? 'Hole callout' : d.type === 'angle' ? 'Angle' : d.diameter ? 'Diameter' : 'Radius';
    this.commit({ ...s, dims: [...s.dims, d] }, `${label} added · Undo reverts`);
  }
  private async placeNote(s: Sheet, p: P2): Promise<void> {
    const v = viewAt(s, this.proj, p, 0);
    const r = await formDialog('Note', [{ key: 'text', label: 'Text', type: 'text', value: '', hint: 'Use \\n for a new line' }, ...(v ? [{ key: 'leader', label: 'Leader to the clicked point', type: 'check' as const, value: true }] : [])], { ok: 'Add', validate: (x) => (String(x.text).trim() ? null : 'Enter the note text') });
    if (!r) return;
    const text = String(r.text).replace(/\\n/g, '\n').trim();
    const d: Dim = r.leader ? { id: did('dim'), type: 'note', x: p[0] + 12, y: p[1] + 10, text, leader: p } : { id: did('dim'), type: 'note', x: p[0], y: p[1], text };
    this.commit({ ...this.sheet()!, dims: [...this.sheet()!.dims, d] }, 'Note added · Undo reverts');
  }
  private deleteSelected(): void {
    const s = this.sheet();
    if (!s || !this.selected) return;
    const id = this.selected;
    this.selected = null;
    this.commit({ ...s, dims: s.dims.filter((d) => d.id !== id) }, 'Annotation deleted · Undo reverts');
  }
  private move(e: PointerEvent): void {
    if (!this.drag) return;
    const p = this.sheetPt(e), o = this.drag.orig, dx = p[0] - this.drag.start[0], dy = p[1] - this.drag.start[1];
    let n: Sheet;
    if (this.drag.kind === 'view') n = { ...o, views: o.views.map((v) => (v.id === this.drag!.id ? { ...v, x: v.x + dx, y: v.y + dy } : v)) };
    else { const d = o.dims.find((x) => x.id === this.drag!.id)!, a = this.anchor(o, d); n = { ...o, dims: o.dims.map((x) => (x.id === d.id ? this.moveDim(o, d, [a[0] + dx, a[1] + dy]) : x)) }; }
    (this.drag as { moved?: boolean }).moved = true;
    this.hooks.setDrawing(replaceSheet(this.doc(), n), true);
    this.draw();
  }
  private up(): void {
    const dr = this.drag as (typeof this.drag & { moved?: boolean }) | null;
    this.drag = null;
    if (!dr?.moved) return;
    // previews replaced the current undo entry: put the original back, then commit the result as one step
    const moved = this.doc();
    this.hooks.setDrawing(replaceSheet(moved, dr.orig), true);
    this.hooks.setDrawing(moved);
    this.say(dr.kind === 'view' ? 'View moved (its dimensions follow) · Undo reverts' : 'Annotation moved · Undo reverts');
  }

  // ——— export ———
  async pages(): Promise<Page[]> {
    const d = this.doc(), out: Page[] = [];
    for (const s of d.sheets) out.push(buildPage(s, this.ctxFor(s, s.views.length ? await this.projectFor(s) : {})));
    return out;
  }
  async exportPDF(): Promise<void> {
    const d = this.doc();
    if (!d.sheets.length) return;
    try {
      const pages = await this.pages(), first = d.sheets[0], name = `${slug(first.title.part || first.name)}-drawing.pdf`;
      this.hooks.download(name, pagesToPDF(pages, { title: first.title.part, author: first.title.company }) as BlobPart, 'application/pdf');
      this.say(`Exported ${name} · ${pages.length} sheet${pages.length > 1 ? 's' : ''}`);
    } catch (e) { this.say(`PDF export failed: ${(e as Error).message}`); }
  }
  async exportDXF(): Promise<void> {
    const s = this.sheet();
    if (!s) return;
    try {
      const page = buildPage(s, this.ctxFor(s, s.views.length ? await this.projectFor(s) : {})), name = `${slug(s.title.part || s.name)}-${s.size.toLowerCase()}.dxf`;
      this.hooks.download(name, pageToDXF(page), 'application/dxf');
      this.say(`Exported ${name} · mm, layers VISIBLE / HIDDEN / CENTER / HATCH / DIM / TEXT / TITLE${s.bom ? ' / BOM' : ''}`);
    } catch (e) { this.say(`DXF export failed: ${(e as Error).message}`); }
  }
}

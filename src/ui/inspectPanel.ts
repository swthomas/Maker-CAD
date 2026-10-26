/** Inspect panel (3D pane, right side): Measure (3D picking), Section (movable capped plane), Mass properties
 * (density library, CoG + box in 3D) and an interference check across all bodies. */
import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import type { BodyMesh } from '../kernel/mesh';
import { measure, type Measurement, type Pick, describe } from '../inspect/measure';
import { bodyMass, fmtMass, totalMass, type BodyMass } from '../inspect/massProps';
import { MATERIALS, DEFAULT_MATERIAL } from '../inspect/materials';
import { sectionRange, sectionSolid, solidOf, type Axis, type SectionMesh, type SectionPlane } from '../inspect/section';
import { InterferenceChecker } from '../assembly/interference';
import type { InspectOverlay } from '../inspect/inspectScene';
import type { InspectSettings } from '../types';

/** A body as it is on screen (timeline body or posed assembly instance), kernel frame. */
export type InspectBody = BodyMesh & { material?: string };
export interface InspectView {
  setPickMode(fn: ((p: Pick | null) => void) | null, filter?: 'any' | 'point' | 'edge' | 'face'): void;
  setSection(meshes: SectionMesh[] | null, plane: SectionPlane | null, box: number[] | null): void;
  setInspectOverlay(o: InspectOverlay): void;
}
export interface InspectHooks { bodies(): InspectBody[];
  /** Saved material choices (project) and the setter (one undo step). Without them choices live in the panel. */
  materials?(): Record<string, string>; setMaterial?(body: string, material: string): void; csg(): ManifoldToplevel | null; hint(msg: string): void; layout?(): void; names?(id: string): string;
  /** Settings changed by the user (section, overlays, measure filter): the document records one undo step. */
  settings?(s: InspectSettings): void }
export type InspectTab = 'measure' | 'section' | 'mass' | 'clash';
type Clash = ReturnType<InterferenceChecker['bodyClashes']>[number];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const btn = (label: string, data: Record<string, string>, run: () => void, tip = '') => { const b = el('button', 'insp-btn', label); Object.assign(b.dataset, data); if (tip) b.dataset.tip = tip; b.addEventListener('click', run); return b; };
const f2 = (v: number) => (Math.abs(v) < 5e-4 ? '0' : v.toFixed(2));

export class InspectPanel {
  readonly el = el('div', 'insp-panel collapsed');
  private body = el('div', 'insp-body');
  private title: HTMLButtonElement;
  private view: InspectView;
  private hooks: InspectHooks;
  tab: InspectTab = 'measure';
  collapsed = true;
  // measure
  measuring = false; filter: 'any' | 'point' | 'edge' | 'face' = 'any'; picks: Pick[] = []; result: Measurement | null = null;
  // section
  section: SectionPlane & { on: boolean } = { on: false, axis: 'Z', offset: 0, flip: false };
  sectionMeshes: SectionMesh[] = [];
  // mass
  materials = new Map<string, string>(); showCog = true; showBox = false; mass: BodyMass[] = [];
  // clash
  clashes: Clash[] | null = null; clashMs = 0;
  private bodies: InspectBody[] = [];
  private bodyKey = '';
  private solids = new Map<string, Manifold | null>();

  constructor(host: HTMLElement, view: InspectView, hooks: InspectHooks) {
    this.view = view; this.hooks = hooks;
    this.el.dataset.testid = 'inspect';
    const head = el('div', 'insp-head');
    this.title = el('button', 'insp-title', 'Inspect ▸');
    this.title.dataset.insp = 'toggle';
    this.title.addEventListener('click', () => this.setCollapsed(!this.collapsed));
    const tabs = el('div', 'insp-tabs');
    for (const [id, label] of [['measure', 'Measure'], ['section', 'Section'], ['mass', 'Mass'], ['clash', 'Interference']] as [InspectTab, string][])
      tabs.append(btn(label, { itab: id }, () => this.open(id)));
    head.append(this.title, tabs);
    this.el.append(head, this.body);
    host.append(this.el);
    this.render();
  }

  /** The document-level settings (saved, undoable). */
  settings(): InspectSettings { return { section: { on: this.section.on, axis: this.section.axis, offset: this.section.offset, flip: this.section.flip }, showCog: this.showCog, showBox: this.showBox, filter: this.filter }; }
  private emit(): void { this.hooks.settings?.(this.settings()); }
  /** Apply settings from the document (undo / redo / open) without recording a new step. */
  applySettings(s: InspectSettings): void {
    if (JSON.stringify(s) === JSON.stringify(this.settings())) return;
    this.section = { ...s.section };
    this.showCog = s.showCog; this.showBox = s.showBox; this.filter = s.filter;
    if (this.measuring) this.view.setPickMode((p) => this.onPick(p), this.filter);
    if (this.section.on) this.cut(); else { this.sectionMeshes = []; this.view.setSection(null, null, null); }
    this.render(); this.overlay();
  }
  setCollapsed(c: boolean): void {
    this.collapsed = c;
    this.el.classList.toggle('collapsed', c);
    this.title.textContent = `Inspect ${c ? '▸' : '▾'}`;
    if (c) this.setMeasuring(false); else if (this.tab === 'measure') this.setMeasuring(true);
    this.hooks.layout?.();
  }
  /** Show a tab (and expand); Measure starts picking. */
  open(tab: InspectTab): void {
    this.tab = tab;
    if (this.collapsed) this.setCollapsed(false);
    this.setMeasuring(tab === 'measure');
    if (tab === 'mass') this.computeMass();
    this.render();
    this.overlay();
  }
  private setMeasuring(on: boolean): void {
    this.measuring = on;
    this.view.setPickMode(on ? (p) => this.onPick(p) : null, this.filter);
  }

  /** Bodies changed (timeline rebuilt, assembly moved): drop stale picks / clash results, recut the section. */
  refresh(): void {
    this.bodies = this.hooks.bodies();
    const key = this.bodies.map((b) => `${b.id}:${b.position.length}:${b.position[0]}:${b.position[1]}:${b.position[2]}:${b.volume}`).join('|');
    if (key !== this.bodyKey) {
      this.bodyKey = key;
      for (const s of this.solids.values()) s?.delete();
      this.solids.clear();
      if (this.picks.length) { this.picks = []; this.result = null; }
      if (this.clashes) this.clashes = null;
    }
    this.computeMass();
    if (this.section.on) this.cut();
    this.render();
    this.overlay();
  }

  // ——— Measure ———
  onPick(p: Pick | null): void {
    if (!p) { this.hooks.hint('Measure: click a vertex, edge or face of a body (Esc / Clear to start over).'); return; }
    this.picks = this.picks.length >= 2 ? [p] : [...this.picks, p];
    this.result = measure(this.picks[0], this.picks[1]);
    this.hooks.hint(`Measure: ${this.result.summary}`);
    this.render(); this.overlay();
  }
  clearMeasure(): void { this.picks = []; this.result = null; this.render(); this.overlay(); }

  // ——— Section ———
  setSection(next: Partial<SectionPlane & { on: boolean }>, commit = true): void {
    const axisChanged = next.axis && next.axis !== this.section.axis;
    this.section = { ...this.section, ...next };
    if (axisChanged || (next.on && !('offset' in next))) {
      const [lo, hi] = sectionRange(this.bodies, this.section.axis);
      if (axisChanged || this.section.offset < lo || this.section.offset > hi || next.on) this.section.offset = Math.round((lo + hi) / 2);
    }
    if (this.section.on) this.cut(); else { this.sectionMeshes = []; this.view.setSection(null, null, null); }
    if ('offset' in next && !axisChanged && Object.keys(next).length === 1) this.patchSection(); else this.render();
    if (commit) this.emit();
  }
  private solid(b: InspectBody): Manifold | null {
    const M = this.hooks.csg();
    if (!M) return null;
    if (!this.solids.has(b.id)) this.solids.set(b.id, solidOf(M, b));
    return this.solids.get(b.id)!;
  }
  private cut(): void {
    const out: SectionMesh[] = [];
    for (const b of this.bodies) { const s = this.solid(b); if (s) out.push(sectionSolid(s, b.id, this.section)); }
    this.sectionMeshes = out;
    this.view.setSection(out, this.section, this.box());
  }
  private box(): number[] | null {
    if (!this.bodies.length) return null;
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const x of this.bodies) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], x.bbox[k]); b[k + 3] = Math.max(b[k + 3], x.bbox[k + 3]); }
    return b;
  }
  get capArea(): number { return this.sectionMeshes.reduce((s, m) => s + m.capArea, 0); }

  // ——— Mass ———
  setMaterial(body: string, mat: string): void { if (this.hooks.setMaterial) this.hooks.setMaterial(body, mat); else this.materials.set(body, mat); this.computeMass(); this.render(); this.overlay(); }
  private chosen(id: string): string | undefined { return this.hooks.materials ? this.hooks.materials()[id] : this.materials.get(id); }
  private computeMass(): void { this.mass = this.bodies.map((b) => bodyMass(b, this.chosen(b.id) ?? b.material ?? DEFAULT_MATERIAL)); }
  get total() { return this.mass.length ? totalMass(this.mass) : null; }

  // ——— Interference ———
  checkAll(): void {
    const M = this.hooks.csg();
    if (!M) { this.hooks.hint('Interference check needs the geometry engine — try again in a moment.'); return; }
    const t0 = performance.now(), chk = new InterferenceChecker(M);
    this.clashes = chk.bodyClashes(this.bodies);
    chk.reset();
    this.clashMs = performance.now() - t0;
    const n = this.bodies.length;
    this.hooks.hint(this.clashes.length ? `Interference: ${this.clashes.length} clash${this.clashes.length > 1 ? 'es' : ''} among ${n} bodies` : `No interference between ${n} bodies`);
    this.render(); this.overlay();
  }

  private name = (id: string) => this.hooks.names?.(id) ?? this.bodies.find((b) => b.id === id)?.name ?? id;
  private overlay(): void {
    const o: InspectOverlay = {};
    if (!this.collapsed && this.tab === 'measure' && this.result) {
      o.points = this.result.points; o.segments = this.result.segments;
      o.highlight = this.picks.map((p) => (p.kind === 'face' ? { tri: p.tri } : p.kind === 'edge' ? { pts: p.pts } : {}));
      for (const p of this.picks) if (p.kind === 'point') o.points = [...(o.points ?? []), p.p];
    }
    if (!this.collapsed && this.tab === 'mass' && this.total) { if (this.showCog) o.cog = this.total.cog; if (this.showBox) o.box = this.total.bbox; }
    if (!this.collapsed && this.tab === 'clash' && this.clashes) o.clash = this.clashes;
    this.view.setInspectOverlay(o);
  }

  private patchSection(): void {
    const r = this.body.querySelector<HTMLInputElement>('[data-sec="offset"]'), n = this.body.querySelector<HTMLInputElement>('[data-sec="num"]');
    if (r && document.activeElement !== r) r.value = String(this.section.offset);
    if (n && document.activeElement !== n) n.value = String(this.section.offset);
    const c = this.body.querySelector('.insp-cap');
    if (c) c.textContent = this.capText();
  }
  private capText(): string { return this.section.on ? `Cut area ${(this.capArea / 100).toFixed(2)} cm² across ${this.sectionMeshes.filter((m) => m.capArea > 0).length} bod${this.sectionMeshes.length === 1 ? 'y' : 'ies'}` : 'Section off'; }

  render(): void {
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-itab]')) b.classList.toggle('on', b.dataset.itab === this.tab);
    const items: HTMLElement[] = [];
    if (!this.bodies.length) items.push(el('div', 'insp-empty', 'No bodies yet — build one on the timeline (Solid → Extrude).'));
    else if (this.tab === 'measure') {
      const modes = el('div', 'insp-row');
      for (const f of ['any', 'point', 'edge', 'face'] as const) { const b = btn(f === 'any' ? 'Any' : f[0].toUpperCase() + f.slice(1), { mfilter: f }, () => { this.filter = f; this.setMeasuring(true); this.render(); this.emit(); }, f === 'any' ? 'Snap to vertices, then edges, then faces' : `Pick ${f}s only`); b.classList.toggle('on', this.filter === f); modes.append(b); }
      modes.append(btn('Clear', { m: 'clear' }, () => this.clearMeasure(), 'Start a new measurement'));
      items.push(modes);
      items.push(el('div', 'insp-hint', this.picks.length === 0 ? 'Click a vertex, edge or face in the 3D view.' : this.picks.length === 1 ? `1: ${describe(this.picks[0])} — click a second item for distance / angle.` : `1: ${describe(this.picks[0])} · 2: ${describe(this.picks[1])}`));
      if (this.result) { const ul = el('ul', 'insp-read'); for (const r of this.result.readings) { const li = el('li', '', r.text); li.dataset.reading = r.label; ul.append(li); } items.push(ul); }
    } else if (this.tab === 'section') {
      const row = el('div', 'insp-row');
      const on = el('input') as HTMLInputElement; Object.assign(on, { type: 'checkbox', checked: this.section.on }); on.dataset.sec = 'on';
      on.addEventListener('change', () => this.setSection({ on: on.checked }));
      const lab = el('label', 'insp-lbl'); lab.append(on, document.createTextNode(' Section'));
      const axis = el('select') as HTMLSelectElement; axis.dataset.sec = 'axis';
      for (const a of ['X', 'Y', 'Z'] as Axis[]) { const o = el('option', '', `${a} plane`); o.value = a; axis.append(o); }
      axis.value = this.section.axis; axis.addEventListener('change', () => this.setSection({ axis: axis.value as Axis }));
      const flip = el('input') as HTMLInputElement; Object.assign(flip, { type: 'checkbox', checked: this.section.flip }); flip.dataset.sec = 'flip';
      flip.addEventListener('change', () => this.setSection({ flip: flip.checked }));
      const fl = el('label', 'insp-lbl'); fl.append(flip, document.createTextNode(' Flip'));
      row.append(lab, axis, fl);
      const [lo, hi] = sectionRange(this.bodies, this.section.axis);
      const r2 = el('div', 'insp-row');
      const range = el('input', 'insp-range') as HTMLInputElement; Object.assign(range, { type: 'range', min: String(lo), max: String(hi), step: '0.5', value: String(this.section.offset) }); range.dataset.sec = 'offset';
      range.setAttribute('aria-label', `Section plane position along ${this.section.axis} (mm)`);
      range.disabled = !this.section.on;
      const num = el('input', 'insp-num') as HTMLInputElement; Object.assign(num, { type: 'number', step: '0.5', value: String(this.section.offset) }); num.dataset.sec = 'num';
      num.disabled = !this.section.on;
      range.addEventListener('input', () => this.setSection({ offset: Number(range.value) }, false));
      range.addEventListener('change', () => this.emit());
      num.addEventListener('change', () => this.setSection({ offset: Number(num.value) }));
      r2.append(range, num, el('span', 'insp-unit', 'mm'));
      items.push(row, r2, el('div', 'insp-cap', this.capText()));
    } else if (this.tab === 'mass') {
      const t = el('table', 'insp-table');
      const head = el('tr'); for (const h of ['Body', 'Material', 'cm³', 'Mass']) head.append(el('th', '', h)); t.append(head);
      for (const m of this.mass) {
        const tr = el('tr'); tr.dataset.mbody = m.id;
        const sel = el('select') as HTMLSelectElement; sel.dataset.mat = m.id;
        for (const x of MATERIALS) { const o = el('option', '', `${x.name} (${x.density})`); o.value = x.id; sel.append(o); }
        sel.value = m.material; sel.addEventListener('change', () => this.setMaterial(m.id, sel.value));
        const td = el('td'); td.append(sel);
        tr.append(el('td', 'insp-bname', this.name(m.id)), td, el('td', '', (m.volume / 1000).toFixed(2)), el('td', '', fmtMass(m.mass)));
        t.append(tr);
      }
      items.push(t);
      const T = this.total!;
      const tot = el('div', 'insp-total');
      tot.dataset.mass = 'total';
      const size = [T.bbox[3] - T.bbox[0], T.bbox[4] - T.bbox[1], T.bbox[5] - T.bbox[2]];
      tot.append(el('div', '', `Total ${fmtMass(T.mass)} · ${(T.volume / 1000).toFixed(2)} cm³`), el('div', '', `CoG (${T.cog.map(f2).join(', ')}) mm`), el('div', '', `Box ${size.map((v) => v.toFixed(1)).join(' × ')} mm`));
      items.push(tot);
      const opts = el('div', 'insp-row');
      for (const [k, label] of [['cog', 'Show CoG'], ['box', 'Show box']] as const) {
        const c = el('input') as HTMLInputElement; Object.assign(c, { type: 'checkbox', checked: k === 'cog' ? this.showCog : this.showBox }); c.dataset.mass = k;
        c.addEventListener('change', () => { if (k === 'cog') this.showCog = c.checked; else this.showBox = c.checked; this.overlay(); this.emit(); });
        const l = el('label', 'insp-lbl'); l.append(c, document.createTextNode(` ${label}`)); opts.append(l);
      }
      items.push(opts, el('div', 'insp-hint', 'Densities in kg/m³ (timber air-dry). Volumes are exact B-rep volumes.'));
    } else {
      items.push(el('div', 'insp-row'));
      items[items.length - 1].append(btn('Check all bodies', { clash: 'run' }, () => this.checkAll(), 'Exact mesh boolean between every pair of bodies on screen'));
      if (this.clashes === null) items.push(el('div', 'insp-hint', `${this.bodies.length} bodies on screen (timeline bodies and assembly instances).`));
      else if (!this.clashes.length) items.push(el('div', 'insp-ok', `✓ No interference between ${this.bodies.length} bodies`));
      else { const ul = el('ul', 'insp-clash'); for (const c of this.clashes) ul.append(el('li', '', `⚠ ${this.name(c.a)} ↔ ${this.name(c.b)} · ${(c.volume / 1000).toFixed(2)} cm³`)); items.push(ul); }
    }
    this.body.replaceChildren(...items);
  }
}

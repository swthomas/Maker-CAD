/** Assembly panel (3D pane): instances, joints with drive sliders + interference sweep, live clash status,
 * exploded-view slider, and the live BOM table with CSV export. */
import type { Assembly, Instance, Joint } from '../assembly/types';
import { JOINT_LABEL } from '../assembly/types';
import type { BomRow } from '../assembly/bom';
import { clampValue } from '../assembly/solve';

export interface AssemblyHooks {
  newComponent(): void; insert(): void; newJoint(): void;
  editInstance(i: Instance): void; deleteInstance(i: Instance): void;
  editJoint(j: Joint): void; deleteJoint(j: Joint): void;
  /** Live drag of a joint drive (no undo step) and the commit at the end of the drag. */
  drive(j: Joint, value: number, commit: boolean): void;
  sweep(j: Joint): void;
  explode(f: number, commit: boolean): void;
  exportCsv(): void;
  /** The panel changed size (collapse / BOM toggle): the 3D view re-frames around it. */
  layout?(): void;
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const btn = (label: string, data: Record<string, string>, run: () => void, tip = '') => { const b = el('button', 'asm-btn', label); Object.assign(b.dataset, data); if (tip) b.dataset.tip = tip; b.addEventListener('click', run); return b; };

export class AssemblyPanel {
  readonly el = el('div', 'asm-panel');
  readonly bomEl = el('div', 'bom-panel hidden');
  private body = el('div', 'asm-body');
  private status = el('div', 'asm-status');
  private hooks: AssemblyHooks;
  private collapsed = true;
  private userToggled = false;
  private title!: HTMLButtonElement;
  private summary = 'empty';
  /** Where the docked BOM lives: its own dock section when given, else inside the assembly panel. */
  private bomHost: HTMLElement | null;
  constructor(host: HTMLElement, hooks: AssemblyHooks, bomHost?: HTMLElement) {
    this.hooks = hooks;
    this.bomHost = bomHost ?? null; // the popped BOM floats over the whole window (document.body)
    this.el.dataset.testid = 'assembly';
    this.bomEl.dataset.testid = 'bom';
    window.addEventListener('resize', () => this.clampBom());
    const head = el('div', 'asm-head');
    const title = el('button', 'asm-title', 'Assembly ▸ · empty');
    title.dataset.asm = 'toggle';
    title.dataset.tip = 'Show or hide the assembly panel';
    this.title = title;
    title.addEventListener('click', () => { this.userToggled = true; this.setCollapsed(!this.collapsed); });
    this.el.classList.add('collapsed');
    head.append(title,
      btn('+ Component', { asm: 'component' }, () => hooks.newComponent(), 'Make a reusable component from a timeline body'),
      btn('Insert', { asm: 'insert' }, () => hooks.insert(), 'Place another instance of a component'),
      btn('Joint', { asm: 'joint' }, () => hooks.newJoint(), 'Connect two instances: rigid, revolute (hinge) or slider'),
      btn('BOM', { asm: 'bom' }, () => this.toggleBom(), 'Show the bill of materials'));
    this.el.append(head, this.body, this.status);
    (this.bomHost ?? this.el).append(this.bomEl);
    host.append(this.el);
  }
  get isCollapsed(): boolean { return this.collapsed; }
  setCollapsed(c: boolean): void {
    this.collapsed = c;
    this.el.classList.toggle('collapsed', c);
    this.title.textContent = `Assembly ${c ? '▸' : '▾'}${c ? ` · ${this.summary}` : ''}`;
    this.title.dataset.tip = c ? `Assembly (${this.summary}) — click to open` : 'Collapse the assembly panel';
    this.hooks.layout?.();
  }
  toggleBom(show = this.bomEl.classList.contains('hidden')): void {
    this.bomEl.classList.toggle('hidden', !show);
    this.el.classList.toggle('with-bom', show && !this.bomPopped && !this.bomHost);
    if (show && this.collapsed && !this.bomHost) this.setCollapsed(false);
    else this.hooks.layout?.();
  }
  bomPopped = false;
  /** Pop the BOM out into a wide panel across the 3D view (every column visible), or dock it back. */
  popBom(pop = !this.bomPopped): void {
    this.bomPopped = pop;
    this.bomEl.classList.toggle('popped', pop);
    const b = this.bomEl.querySelector<HTMLElement>('[data-bom="pop"]');
    if (b) { b.textContent = pop ? '⇲ Dock' : '⇱ Pop out'; b.dataset.tip = pop ? 'Dock the BOM back into the panel dock' : 'Open the BOM wide across the view'; }
    if (pop) {
      // a floating window of its own (fixed to the viewport, so it can go anywhere on screen, never adds a page
      // scrollbar), opened beside the assembly panel; drag the title, resize the corner
      document.body.append(this.bomEl);
      const a = this.el.getBoundingClientRect(), w = Math.min(600, window.innerWidth - 16), h = Math.min(260, window.innerHeight - 16);
      if (!this.bomEl.style.left) { this.bomEl.style.left = `${a.right + 10}px`; this.bomEl.style.top = `${a.top}px`; }
      this.bomEl.style.width ||= `${w}px`; this.bomEl.style.height ||= `${h}px`;
      this.clampBom();
    } else { (this.bomHost ?? this.el).append(this.bomEl); for (const k of ['left', 'top', 'width', 'height'] as const) this.bomEl.style[k] = ''; }
    this.el.classList.toggle('with-bom', !pop && this.bomVisible && !this.bomHost);
    if (!pop && this.collapsed && !this.bomHost) this.setCollapsed(false); else this.hooks.layout?.();
  }
  get bomVisible(): boolean { return !this.bomEl.classList.contains('hidden'); }

  private structure = '';
  /** Rebuild the rows only when the structure changes. Otherwise patch values in place, so a slider being dragged
   * (or focused for arrow keys) is never replaced under the pointer — that is what made drags stall at a few degrees. */
  update(a: Assembly, values: Map<string, number>, status: { text: string; clash: boolean }, clashing: Set<string>, rows: BomRow[]): void {
    this.el.classList.toggle('empty', !a.components.length);
    const n = a.instances.length, summary = !a.components.length ? 'empty' : `${n} part${n === 1 ? '' : 's'}${a.joints.length ? `, ${a.joints.length} joint${a.joints.length === 1 ? '' : 's'}` : ''}`;
    if (summary !== this.summary) { this.summary = summary; this.title.textContent = `Assembly ${this.collapsed ? '▸' : '▾'}${this.collapsed ? ` · ${summary}` : ''}`; }
    const key = JSON.stringify([a.components.length, a.instances.map((i) => [i.id, i.name, !!i.grounded]), a.joints.map((j) => [j.id, j.name, j.type, j.min, j.max]), a.instances.length > 1]);
    if (!this.userToggled && this.collapsed === !!a.components.length) this.setCollapsed(!a.components.length);
    if (key === this.structure) { this.patch(a, values, status, clashing, rows); return; }
    this.structure = key;
    const items: HTMLElement[] = [];
    if (!a.components.length) {
      const e = el('div', 'asm-empty');
      e.append(el('div', 'asm-empty-t', 'No components yet'), el('div', '', 'Build a body on the timeline, then make it a component to place, joint and list it.'), btn('+ Component from a body', { asm: 'empty-component' }, () => this.hooks.newComponent()));
      items.push(e);
    }
    if (a.instances.length) {
      items.push(el('div', 'asm-sec', 'Instances'));
      for (const i of a.instances) {
        const row = el('div', `asm-row${clashing.has(i.id) ? ' clash' : ''}`);
        row.dataset.inst = i.id;
        const name = el('button', 'asm-name', `${i.grounded ? '⚓ ' : ''}${i.name}`);
        name.dataset.tip = 'Edit position, rotation and grounding';
        name.addEventListener('click', () => this.hooks.editInstance(i));
        row.append(name, btn('✕', { del: i.id }, () => this.hooks.deleteInstance(i), 'Delete this instance (and its joints)'));
        items.push(row);
      }
    }
    if (a.joints.length) {
      items.push(el('div', 'asm-sec', 'Joints'));
      for (const j of a.joints) {
        const row = el('div', 'asm-joint');
        row.dataset.joint = j.id;
        const top = el('div', 'asm-jtop');
        const name = el('button', 'asm-name asm-jname', `${JOINT_LABEL[j.type]} · ${j.name}`);
        name.title = `${JOINT_LABEL[j.type]} · ${j.name} — click to edit`;
        name.addEventListener('click', () => this.hooks.editJoint(j));
        top.append(name, btn('✕', { deljoint: j.id }, () => this.hooks.deleteJoint(j), 'Delete this joint'));
        row.append(top);
        if (j.type !== 'rigid') {
          const unit = j.type === 'revolute' ? '°' : ' mm';
          const lo = j.min ?? (j.type === 'revolute' ? -180 : 0), hi = j.max ?? (j.type === 'revolute' ? 180 : 100);
          const v = values.get(j.id) ?? clampValue(j);
          const line = el('div', 'asm-jdrive');
          const range = el('input', 'asm-drive') as HTMLInputElement;
          Object.assign(range, { type: 'range', min: String(lo), max: String(hi), step: String(j.type === 'revolute' ? 0.5 : 0.5), value: String(v) });
          range.dataset.drive = j.id;
          range.setAttribute('aria-label', `Drive ${j.name} (${lo}…${hi}${unit})`);
          const out = el('span', 'asm-val', `${+v.toFixed(1)}${unit}`);
          range.addEventListener('input', () => { out.textContent = `${+Number(range.value).toFixed(1)}${unit}`; this.hooks.drive(j, Number(range.value), false); });
          range.addEventListener('change', () => this.hooks.drive(j, Number(range.value), true));
          line.append(range, out, btn('Sweep', { sweep: j.id }, () => this.hooks.sweep(j), 'Move the joint through its range and check for interference'));
          row.append(line);
        }
        items.push(row);
      }
    }
    if (a.instances.length > 1) {
      const ex = el('div', 'asm-row');
      const r = el('input', 'asm-explode') as HTMLInputElement;
      Object.assign(r, { type: 'range', min: '0', max: '1.5', step: '0.05', value: String(a.explode ?? 0) });
      r.dataset.explode = '1';
      r.addEventListener('input', () => this.hooks.explode(Number(r.value), false));
      r.addEventListener('change', () => this.hooks.explode(Number(r.value), true));
      ex.append(el('span', 'asm-lbl', 'Explode'), r);
      items.push(ex);
    }
    this.body.replaceChildren(...items);
    this.status.textContent = status.text;
    this.status.classList.toggle('clash', status.clash);
    this.renderBom(rows);
  }
  private patch(a: Assembly, values: Map<string, number>, status: { text: string; clash: boolean }, clashing: Set<string>, rows: BomRow[]): void {
    for (const row of this.body.querySelectorAll<HTMLElement>('[data-inst]')) row.classList.toggle('clash', clashing.has(row.dataset.inst!));
    for (const r of this.body.querySelectorAll<HTMLInputElement>('[data-drive]')) {
      const j = a.joints.find((x) => x.id === r.dataset.drive);
      if (!j) continue;
      const v = values.get(j.id) ?? clampValue(j);
      if (document.activeElement !== r && Math.abs(Number(r.value) - v) > 1e-9) r.value = String(v);
      const out = r.parentElement?.querySelector('.asm-val');
      if (out) out.textContent = `${+v.toFixed(1)}${j.type === 'revolute' ? '°' : ' mm'}`;
    }
    const ex = this.body.querySelector<HTMLInputElement>('[data-explode]');
    if (ex && document.activeElement !== ex && Number(ex.value) !== (a.explode ?? 0)) ex.value = String(a.explode ?? 0);
    this.status.textContent = status.text;
    this.status.classList.toggle('clash', status.clash);
    this.renderBom(rows);
  }
  /** Keep the floating BOM fully inside the browser window (also after a window resize). */
  clampBom(): void {
    if (!this.bomPopped) return;
    const st = this.bomEl.style, r = this.bomEl.getBoundingClientRect();
    const box = clampBox({ left: parseFloat(st.left) || 0, top: parseFloat(st.top) || 0, width: parseFloat(st.width) || r.width, height: parseFloat(st.height) || r.height }, window.innerWidth, window.innerHeight);
    st.left = `${box.left}px`; st.top = `${box.top}px`; st.width = `${box.width}px`; st.height = `${box.height}px`;
  }
  private dragBom(e: PointerEvent): void {
    if (!this.bomPopped || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, l0 = parseFloat(this.bomEl.style.left) || 0, t0 = parseFloat(this.bomEl.style.top) || 0;
    // follows the pointer anywhere in the window (outside the 3D view too); only clamped to the viewport
    const move = (m: PointerEvent) => { this.bomEl.style.left = `${l0 + m.clientX - x0}px`; this.bomEl.style.top = `${t0 + m.clientY - y0}px`; this.clampBom(); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  private renderBom(rows: BomRow[]): void {
    const head = el('div', 'bom-head');
    head.addEventListener('pointerdown', (e) => this.dragBom(e));
    head.append(el('span', 'bom-title', 'Bill of materials'), btn('Export CSV', { bom: 'csv' }, () => this.hooks.exportCsv(), 'Download the BOM as CSV'), btn(this.bomPopped ? '⇲ Dock' : '⇱ Pop out', { bom: 'pop' }, () => this.popBom(), this.bomPopped ? 'Dock the BOM back into the panel dock' : 'Open the BOM wide across the view'), btn('✕', { bom: 'close' }, () => { if (this.bomPopped) this.popBom(false); this.toggleBom(false); }));
    const t = el('table', 'bom-table');
    const tr = (cells: (string | number)[], th = false) => { const r = el('tr'); cells.forEach((c, k) => r.append(el(th ? 'th' : 'td', k === 5 ? 'bom-size' : '', String(c)))); return r; };
    t.append(tr(['#', 'Part no.', 'Name', 'Qty', 'Material', 'Size (mm)', 'cm³ each'], true));
    for (const r of rows) t.append(tr([r.item, r.partNo, r.name, r.qty, r.material || '—', r.size, r.volumeCm3]));
    if (!rows.length) { const r = el('tr'); const td = el('td', 'bom-empty', 'Insert component instances to fill the BOM.'); td.colSpan = 7; r.append(td); t.append(r); }
    this.bomEl.replaceChildren(head, t);
  }
}

/** Fit a floating window inside a vw × vh viewport with an 8 px margin (shrinking it if the viewport is smaller). */
export function clampBox(b: { left: number; top: number; width: number; height: number }, vw: number, vh: number, m = 8): { left: number; top: number; width: number; height: number } {
  const width = Math.max(0, Math.min(b.width, vw - 2 * m)), height = Math.max(0, Math.min(b.height, vh - 2 * m));
  return { left: Math.min(Math.max(m, b.left), vw - m - width), top: Math.min(Math.max(m, b.top), vh - m - height), width, height };
}

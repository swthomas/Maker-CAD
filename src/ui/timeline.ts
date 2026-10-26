/** Timeline strip under the 3D view: features in order, state icons, rollback bar, edit / suppress / reorder / delete. */
import { FEATURE_LABEL, type Feature, type Timeline } from '../features/types';
import type { FStatus } from '../kernel/evaluate';
import type { MenuItem } from './shell';

export interface TimelineHooks {
  set: (t: Timeline, what: string) => void;
  edit: (f: Feature) => void;
  params: () => void;
  menu: (x: number, y: number, items: MenuItem[]) => void;
}
const ICON: Record<string, string> = { extrude: '▤', revolve: '◔', fillet: '◜', chamfer: '◸', hole: '◉', mirror: '⇋', pattern: '⁘', combine: '∪', split: '⊘', shell: '▢' };

export class TimelinePanel {
  readonly el: HTMLDivElement;
  private list: HTMLDivElement;
  private info: HTMLSpanElement;
  private tl: Timeline = { features: [], params: {}, rollback: null };
  private status = new Map<string, FStatus>();
  private hooks: TimelineHooks;
  private dragFrom: number | null = null;
  constructor(host: HTMLElement, hooks: TimelineHooks) {
    this.hooks = hooks;
    this.el = document.createElement('div');
    this.el.className = 'timeline';
    this.el.dataset.testid = 'timeline';
    const head = document.createElement('div');
    head.className = 'tl-head';
    const title = document.createElement('span');
    title.className = 'tl-title';
    title.textContent = 'Timeline';
    const params = document.createElement('button');
    params.className = 'tl-btn';
    params.dataset.tl = 'params';
    params.textContent = 'ƒx Parameters';
    params.dataset.tip = 'Named values features can use (e.g. thick = 18, then Depth = thick)';
    params.addEventListener('click', () => hooks.params());
    const end = document.createElement('button');
    end.className = 'tl-btn';
    end.dataset.tl = 'roll-end';
    end.textContent = '⏭ Roll to end';
    end.dataset.tip = 'Move the rollback bar after the last feature';
    end.addEventListener('click', () => this.setRollback(null));
    this.info = document.createElement('span');
    this.info.className = 'tl-info';
    head.append(title, params, end, this.info);
    this.list = document.createElement('div');
    this.list.className = 'tl-list';
    this.el.append(head, this.list);
    host.append(this.el);
  }
  update(tl: Timeline, status?: FStatus[], info?: string): void {
    this.tl = tl;
    if (status) this.status = new Map(status.map((s) => [s.id, s]));
    if (info !== undefined) this.info.textContent = info;
    this.render();
  }
  private commit(next: Timeline, what: string): void { this.hooks.set(next, what); }
  setRollback(i: number | null): void { this.commit({ ...this.tl, rollback: i === null || i >= this.tl.features.length ? null : i }, i === null ? 'Rolled to end' : 'Rolled back'); }
  toggleSuppress(id: string): void { this.commit({ ...this.tl, features: this.tl.features.map((f) => (f.id === id ? { ...f, suppressed: !f.suppressed } : f)) }, 'Suppress'); }
  move(id: string, to: number): void {
    const fs = this.tl.features.slice();
    const from = fs.findIndex((f) => f.id === id);
    if (from < 0 || to < 0 || to >= fs.length || to === from) return;
    const [f] = fs.splice(from, 1);
    fs.splice(to, 0, f);
    this.commit({ ...this.tl, features: fs }, 'Reorder');
  }
  remove(id: string): void {
    const i = this.tl.features.findIndex((f) => f.id === id);
    const rb = this.tl.rollback;
    this.commit({ ...this.tl, features: this.tl.features.filter((f) => f.id !== id), rollback: rb !== null && i < rb ? rb - 1 : rb }, 'Delete feature');
  }
  private render(): void {
    const { features, rollback } = this.tl;
    const end = rollback ?? features.length;
    const items: HTMLElement[] = [];
    features.forEach((f, i) => {
      if (i === end) items.push(this.bar());
      const st = this.status.get(f.id);
      const chip = document.createElement('button');
      chip.className = `tl-chip ${f.suppressed ? 'suppressed' : ''} ${i >= end ? 'rolled' : ''} ${st?.state === 'error' ? 'error' : ''}`;
      chip.dataset.fid = f.id;
      chip.draggable = true;
      chip.innerHTML = '';
      const ic = document.createElement('span'); ic.className = 'tl-ic'; ic.textContent = ICON[f.type] ?? '•';
      const nm = document.createElement('span'); nm.className = 'tl-name'; nm.textContent = f.name;
      chip.append(ic, nm);
      if (st?.state === 'error') { const w = document.createElement('span'); w.className = 'tl-warn'; w.textContent = '⚠'; chip.append(w); }
      chip.dataset.tip = `${FEATURE_LABEL[f.type]} · ${st?.state === 'error' ? st.message : f.suppressed ? 'suppressed' : i >= end ? 'after the rollback bar (not built)' : st?.ms !== undefined ? `built in ${st.ms} ms` : 'not built yet'} · click to edit, right-click for more`;
      chip.addEventListener('click', () => this.hooks.edit(f));
      chip.addEventListener('contextmenu', (e) => { e.preventDefault(); this.hooks.menu(e.clientX, e.clientY, this.menuFor(f, i)); });
      chip.addEventListener('dragstart', () => (this.dragFrom = i));
      chip.addEventListener('dragover', (e) => e.preventDefault());
      chip.addEventListener('drop', (e) => { e.preventDefault(); if (this.dragFrom !== null) this.move(features[this.dragFrom].id, i); this.dragFrom = null; });
      items.push(chip);
    });
    if (end >= features.length) items.push(this.bar());
    if (!features.length) { const e = document.createElement('span'); e.className = 'tl-empty'; e.textContent = 'No features yet — select a closed profile and use Solid → Extrude.'; items.unshift(e); }
    this.list.replaceChildren(...items);
  }
  private bar(): HTMLElement {
    const b = document.createElement('span');
    b.className = 'tl-rollback';
    b.dataset.tl = 'rollback-bar';
    b.title = 'Rollback bar: features after it are not built. Right-click a feature → Roll back to here.';
    b.addEventListener('dragover', (e) => e.preventDefault());
    return b;
  }
  menuFor(f: Feature, i: number): MenuItem[] {
    return [
      { label: 'Edit…', id: 'tl-edit', run: () => this.hooks.edit(f) },
      { label: f.suppressed ? 'Unsuppress' : 'Suppress', id: 'tl-suppress', run: () => this.toggleSuppress(f.id) },
      { label: 'Roll back to before this', id: 'tl-rollback', run: () => this.setRollback(i) },
      { label: 'Roll forward to after this', id: 'tl-rollfwd', run: () => this.setRollback(i + 1) },
      { label: '', sep: true },
      { label: 'Move earlier', id: 'tl-up', disabled: i === 0, run: () => this.move(f.id, i - 1) },
      { label: 'Move later', id: 'tl-down', disabled: i === this.tl.features.length - 1, run: () => this.move(f.id, i + 1) },
      { label: '', sep: true },
      { label: 'Delete feature', id: 'tl-delete', run: () => this.remove(f.id) },
    ];
  }
}

/** UX shell: grouped ribbon toolbar, command palette, tooltips, context menu and the shortcut cheat sheet. */
import { COMMANDS, GROUPS, searchCommands, type Command, type Group } from './commands';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export function commandButton(c: Command): HTMLButtonElement {
  const b = el('button', 'tool', c.label);
  if (c.tool) b.dataset.tool = c.tool;
  else b.dataset.action = c.id;
  b.dataset.tip = c.hint;
  if (c.keys) b.dataset.keys = c.keys;
  b.setAttribute('aria-label', `${c.label}${c.keys ? ` (${c.keys})` : ''}`);
  return b;
}

export interface Ribbon {
  el: HTMLElement;
  panel(g: Group): HTMLElement;
  show(g: Group): void;
  /** Move an existing element (e.g. a button another module added) into a group panel. */
  adopt(node: Element | null, g: Group, section?: string): void;
}

/** Build the ribbon inside `toolbar`: a tab per group, each panel holding sections of buttons. */
export function buildRibbon(toolbar: HTMLElement, extras: Partial<Record<Group, { section: string; html: string }[]>> = {}): Ribbon {
  const tabs = el('div', 'ribbon-tabs');
  tabs.setAttribute('role', 'tablist');
  const panels = el('div', 'ribbon-panels');
  const pmap = new Map<Group, HTMLElement>();
  const section = (g: Group, name: string): HTMLElement => {
    const p = pmap.get(g)!;
    let s = p.querySelector<HTMLElement>(`.rb-section[data-section="${name}"]`);
    if (!s) {
      s = el('div', 'rb-section');
      s.dataset.section = name;
      const body = el('div', 'rb-body');
      s.append(body, el('div', 'rb-label', name));
      p.append(s);
    }
    return s.querySelector<HTMLElement>('.rb-body')!;
  };
  for (const g of GROUPS) {
    const t = el('button', 'ribbon-tab', g);
    t.dataset.group = g;
    t.setAttribute('role', 'tab');
    tabs.append(t);
    const p = el('div', 'ribbon-panel');
    p.dataset.group = g;
    pmap.set(g, p);
    panels.append(p);
  }
  for (const c of COMMANDS) if (!c.hidden) section(c.group, c.section ?? c.group).append(commandButton(c));
  for (const [g, items] of Object.entries(extras) as [Group, { section: string; html: string }[]][]) {
    for (const it of items) { const t = document.createElement('template'); t.innerHTML = it.html.trim(); section(g, it.section).append(...Array.from(t.content.childNodes)); }
  }
  toolbar.append(tabs, panels);
  const show = (g: Group) => {
    for (const t of tabs.querySelectorAll<HTMLElement>('.ribbon-tab')) t.classList.toggle('active', t.dataset.group === g);
    for (const [k, p] of pmap) p.classList.toggle('active', k === g);
  };
  tabs.addEventListener('click', (e) => { const t = (e.target as HTMLElement).closest<HTMLElement>('.ribbon-tab'); if (t) show(t.dataset.group as Group); });
  show('Sketch');
  return {
    el: toolbar,
    panel: (g) => pmap.get(g)!,
    show,
    adopt(node, g, sec = 'More') { if (node) section(g, sec).append(node); },
  };
}

/** Custom tooltips for anything with data-tip (label · hint · shortcut), shown after a short hover. */
/** Tooltip placement: below the control, flipped above if it would run off the bottom, kept inside the window
 * horizontally; it never overlaps the control itself. */
export function tipPosition(r: { left: number; top: number; bottom: number; right?: number }, tip: { w: number; h: number }, win: { w: number; h: number }, panel?: { left: number; right: number; top: number; bottom: number }): { x: number; y: number } {
  // a control inside a floating panel: put the tip beside the panel, so it never covers the panel's own contents
  if (panel) {
    const y = Math.min(Math.max(4, r.top), Math.max(4, win.h - tip.h - 4));
    const onRight = (panel.left + panel.right) / 2 > win.w / 2;
    if (onRight && panel.left - tip.w - 8 >= 4) return { x: panel.left - tip.w - 8, y };
    if (!onRight && panel.right + 8 + tip.w <= win.w - 4) return { x: panel.right + 8, y };
    // a wide panel (timeline across the bottom, a dialog): above it, else below it — never on its text
    const x = Math.min(Math.max(4, r.left), Math.max(4, win.w - tip.w - 4));
    if (panel.top - tip.h - 8 >= 4) return { x, y: panel.top - tip.h - 8 };
    if (panel.bottom + 8 + tip.h <= win.h - 4) return { x, y: panel.bottom + 8 };
  }
  const x = Math.min(Math.max(4, r.left), Math.max(4, win.w - tip.w - 4));
  const below = r.bottom + 6;
  const y = below + tip.h > win.h - 4 ? Math.max(4, r.top - tip.h - 6) : below;
  return { x, y };
}
export function installTooltips(root: HTMLElement = document.body): HTMLElement {
  const tip = el('div', 'tip hidden');
  tip.dataset.testid = 'tooltip';
  document.body.append(tip);
  let timer = 0;
  const hide = () => { clearTimeout(timer); tip.classList.add('hidden'); };
  root.addEventListener('mouseover', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
    clearTimeout(timer);
    // never while a button is held (dragging a slider / orbiting) or over a slider or text field
    if (!t || (e as MouseEvent).buttons || t instanceof HTMLInputElement) { tip.classList.add('hidden'); return; }
    timer = window.setTimeout(() => {
      tip.replaceChildren();
      const head = el('div', 'tip-head', t.textContent?.trim() || '');
      if (t.dataset.keys) head.append(el('kbd', '', t.dataset.keys));
      tip.append(head, el('div', 'tip-body', t.dataset.tip!));
      tip.classList.remove('hidden');
      const panel = t.closest<HTMLElement>('.dock, .insp-panel, .asm-panel, .sm-panel, .br-panel, .bom-panel.popped, .dwg-side, .timeline, .tut-card, .ver-card, [data-testid="dialog"]')?.getBoundingClientRect();
      const p = tipPosition(t.getBoundingClientRect(), { w: tip.offsetWidth || 240, h: tip.offsetHeight || 48 }, { w: window.innerWidth, h: window.innerHeight }, panel);
      tip.style.left = `${p.x}px`;
      tip.style.top = `${p.y}px`;
    }, 600);
  });
  root.addEventListener('mouseout', (e) => { if ((e.target as HTMLElement).closest('[data-tip]')) hide(); });
  // any interaction dismisses it, so it never sits on top of the control being used
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'scroll']) window.addEventListener(ev, hide, { capture: true, passive: true });
  return tip;
}

/** Command palette: type to filter, ↑↓ to choose, Enter to run, Esc to close. */
export class Palette {
  readonly el = el('div', 'palette hidden');
  private input = el('input', 'palette-input');
  private list = el('ul', 'palette-list');
  private items: Command[] = [];
  private idx = 0;
  private run: (id: string) => void;
  constructor(run: (id: string) => void) {
    this.run = run;
    this.el.dataset.testid = 'palette';
    this.input.placeholder = 'Type a command… (e.g. fillet, dim, export)';
    this.input.setAttribute('aria-label', 'Command search');
    this.el.append(this.input, this.list);
    document.body.append(this.el);
    this.input.addEventListener('input', () => { this.idx = 0; this.refresh(); });
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') return this.close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.idx = (this.idx + (e.key === 'ArrowDown' ? 1 : -1) + this.items.length) % Math.max(1, this.items.length); this.refresh(false); }
      if (e.key === 'Enter') { e.preventDefault(); const c = this.items[this.idx]; this.close(); if (c) this.run(c.id); }
    });
    this.list.addEventListener('mousedown', (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>('li'); if (li) { e.preventDefault(); this.close(); this.run(li.dataset.id!); } });
    this.el.addEventListener('mousedown', (e) => { if (e.target === this.el) this.close(); });
  }
  get open(): boolean { return !this.el.classList.contains('hidden'); }
  show(): void { this.input.value = ''; this.idx = 0; this.refresh(); this.el.classList.remove('hidden'); this.input.focus(); }
  close(): void { this.el.classList.add('hidden'); }
  private refresh(recompute = true): void {
    if (recompute) this.items = searchCommands(this.input.value).filter((c) => c.id !== 'palette').slice(0, 12);
    this.list.replaceChildren(...this.items.map((c, i) => {
      const li = el('li', i === this.idx ? 'on' : '');
      li.dataset.id = c.id;
      li.append(el('span', 'pl-label', c.label), el('span', 'pl-group', c.group), el('span', 'pl-hint', c.hint));
      if (c.keys) li.append(el('kbd', '', c.keys));
      return li;
    }));
    if (!this.items.length) this.list.append(el('li', 'empty', 'No matching command'));
  }
}

export interface MenuItem { label: string; id?: string; run?: () => void; keys?: string; disabled?: boolean; sep?: boolean }

/** Right-click menu at screen coords. Closes on Esc, outside click or choosing an item. */
export class ContextMenu {
  readonly el = el('ul', 'ctx-menu hidden');
  constructor() {
    this.el.dataset.testid = 'context-menu';
    this.el.setAttribute('role', 'menu');
    document.body.append(this.el);
    document.addEventListener('mousedown', (e) => { if (!this.el.contains(e.target as Node)) this.close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }
  get open(): boolean { return !this.el.classList.contains('hidden'); }
  show(x: number, y: number, items: MenuItem[]): void {
    this.el.replaceChildren(...items.map((it) => {
      if (it.sep) return el('li', 'sep');
      const li = el('li', it.disabled ? 'disabled' : '', it.label);
      li.setAttribute('role', 'menuitem');
      if (it.id) li.dataset.id = it.id;
      if (it.keys) li.append(el('kbd', '', it.keys));
      li.addEventListener('click', () => { if (it.disabled) return; this.close(); it.run?.(); });
      return li;
    }));
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
    this.el.classList.remove('hidden');
  }
  close(): void { this.el.classList.add('hidden'); }
}

/** "?" overlay listing every shortcut by group. */
export class CheatSheet {
  readonly el = el('div', 'cheatsheet hidden');
  constructor() {
    this.el.dataset.testid = 'cheatsheet';
    const box = el('div', 'cs-box');
    box.append(el('h3', '', 'Keyboard shortcuts'));
    const grid = el('div', 'cs-grid');
    for (const g of GROUPS) {
      const cs = COMMANDS.filter((c) => c.group === g && c.keys);
      if (!cs.length) continue;
      const col = el('div', 'cs-col');
      col.append(el('h4', '', g));
      for (const c of cs) { const row = el('div', 'cs-row'); row.append(el('kbd', '', c.keys!), el('span', '', c.label)); col.append(row); }
      grid.append(col);
    }
    const misc = el('div', 'cs-col');
    misc.append(el('h4', '', 'While drawing'));
    for (const [k, t] of [['0-9', 'type a size'], ['Tab', 'next size field'], ['Enter', 'commit'], ['Esc', 'cancel / clear'], ['Alt', 'no snapping'], ['Shift+drag', 'pan'], ['Right-click', 'context menu'], ['Dbl-click dim', 'edit value']]) { const row = el('div', 'cs-row'); row.append(el('kbd', '', k), el('span', '', t)); misc.append(row); }
    grid.append(misc);
    box.append(grid, el('p', 'cs-foot', 'Press ? or Esc to close · / or Ctrl+K to search commands'));
    this.el.append(box);
    document.body.append(this.el);
    this.el.addEventListener('mousedown', (e) => { if (e.target === this.el) this.close(); });
  }
  get open(): boolean { return !this.el.classList.contains('hidden'); }
  toggle(): void { this.el.classList.toggle('hidden'); }
  close(): void { this.el.classList.add('hidden'); }
}

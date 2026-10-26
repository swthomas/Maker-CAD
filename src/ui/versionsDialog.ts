/** Version history window (Phase 7): save a named version, list them (newest first), restore one (a single undo
 * step, so Undo goes back), compare any version with the current model or with another version, delete. */
import { compareDocs, type DiffLine, type VersionEntry, type VersionStore } from '../versions';
import type { DocumentState } from '../types';

export interface VersionHooks { store: VersionStore; project(): string; doc(): DocumentState; parse(text: string): DocumentState; restore(doc: DocumentState, v: VersionEntry): void; hint(m: string): void }
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export class VersionsDialog {
  el: HTMLElement | null = null;
  private hooks: VersionHooks;
  private diff: { title: string; lines: DiffLine[] } | null = null;
  private msg = '';
  constructor(hooks: VersionHooks) { this.hooks = hooks; }
  get open(): boolean { return !!this.el; }
  show(): void { if (!this.el) { this.el = document.createElement('div'); this.el.className = 'ver-modal'; this.el.dataset.testid = 'versions'; document.body.append(this.el); this.el.addEventListener('click', (e) => this.click(e)); this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); if (e.key === 'Enter' && (e.target as HTMLElement).matches('[data-ver="name"]')) this.save(); e.stopPropagation(); }); } this.render(); }
  /** Show a storage problem (e.g. a write that failed after the fact) and redraw. */
  problem(msg: string): void { this.msg = msg; if (this.el) this.render(); else this.hooks.hint(msg); }
  /** Redraw if open (e.g. once the history has loaded from IndexedDB). */
  refresh(): void { if (this.el) this.render(); }
  close(): void { this.el?.remove(); this.el = null; this.diff = null; this.msg = ''; }
  /** Save the current model as a named version (also used by the Save version command). */
  save(name?: string): VersionEntry | null {
    const nm = name ?? (this.el?.querySelector<HTMLInputElement>('[data-ver="name"]')?.value ?? '');
    try {
      const v = this.hooks.store.save(nm, this.hooks.project());
      this.msg = ''; this.hooks.hint(`Saved version “${v.name}” · Version history lists it`);
      if (this.el) this.render();
      return v;
    } catch (e) { this.msg = (e as Error).message; if (this.el) this.render(); else this.hooks.hint(this.msg); return null; }
  }
  compare(id: string, other?: string): DiffLine[] {
    const v = this.hooks.store.get(id); if (!v) return [];
    const o = other ? this.hooks.store.get(other) : null;
    const a = this.hooks.parse(v.project), b = o ? this.hooks.parse(o.project) : this.hooks.doc();
    const lines = compareDocs(a, b);
    this.diff = { title: `“${v.name}” → ${o ? `“${o.name}”` : 'current model'}`, lines };
    if (this.el) this.render();
    return lines;
  }
  restore(id: string): void {
    const v = this.hooks.store.get(id); if (!v) return;
    try { this.hooks.restore(this.hooks.parse(v.project), v); this.close(); } catch (e) { this.msg = `Can’t restore: ${(e as Error).message}`; this.render(); }
  }
  private click(e: Event): void {
    if (e.target === this.el) return this.close();
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ver]');
    if (!b || b.tagName === 'INPUT') return;
    const id = b.dataset.id!;
    switch (b.dataset.ver) {
      case 'save': this.save(); return;
      case 'close': this.close(); return;
      case 'restore': this.restore(id); return;
      case 'compare': this.compare(id); return;
      case 'compare-prev': { const list = this.hooks.store.list(), i = list.findIndex((v) => v.id === id); if (list[i + 1]) this.compare(list[i + 1].id, id); return; }
      case 'delete': this.hooks.store.remove(id); this.render(); return;
      case 'back': this.diff = null; this.render(); return;
    }
  }
  private render(): void {
    if (!this.el) return;
    const list = this.hooks.store.list();
    if (this.diff) {
      const areas = [...new Set(this.diff.lines.map((l) => l.area))];
      this.el.innerHTML = `<div class="ver-card" role="dialog" aria-label="Compare versions"><h3>Compare ${esc(this.diff.title)}</h3>
        ${this.diff.lines.length ? areas.map((a) => `<div><b>${esc(a)}</b><ul class="ver-diff">${this.diff!.lines.filter((l) => l.area === a).map((l) => `<li class="${l.change}" data-diff="${l.change}">${l.change === 'added' ? '+' : l.change === 'removed' ? '−' : '~'} ${esc(l.text)}</li>`).join('')}</ul></div>`).join('') : '<p data-diff="none">No differences.</p>'}
        <div class="tut-btns"><button data-ver="back">◀ Versions</button><button data-ver="close">Close</button></div></div>`;
      return;
    }
    this.el.innerHTML = `<div class="ver-card" role="dialog" aria-label="Version history"><h3>Version history</h3>
      <div class="ver-row"><input data-ver="name" placeholder="Name this version, e.g. before fillets" aria-label="Version name" /><button class="primary" data-ver="save">Save version</button></div>
      <div class="ver-msg">${esc(this.msg)}</div>
      ${list.length ? list.map((v, i) => `<div class="ver-row" data-version="${v.id}"><div style="flex:1"><div class="ver-name">${esc(v.name)}</div><div class="ver-meta">${when(v.savedAt)} · ${(v.bytes / 1024).toFixed(1)} kB</div></div>
        <button data-ver="restore" data-id="${v.id}" data-tip="Load this version (one undo step — Undo returns to what you had)">Restore</button>
        <button data-ver="compare" data-id="${v.id}" data-tip="What changed between this version and the current model">Compare</button>
        ${list[i + 1] ? `<button data-ver="compare-prev" data-id="${v.id}" data-tip="What changed since the version before it">vs previous</button>` : ''}
        <button data-ver="delete" data-id="${v.id}" aria-label="Delete version ${esc(v.name)}">✕</button></div>`).join('') : '<p class="ver-meta">No saved versions yet. Versions are kept in this browser; Save (File) still writes a project file.</p>'}
      <div class="tut-btns"><button data-ver="close">Close</button></div></div>`;
    this.el.querySelector<HTMLInputElement>('[data-ver="name"]')?.focus();
  }
}

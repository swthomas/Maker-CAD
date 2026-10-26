/** Browser (Phase 7): the model tree in the dock — sketch, timeline features and bodies, imported meshes, sheet-metal
 * parts (with their flanges and bends), assembly components and drawing sheets. Sheet-metal parts and meshes show
 * here alongside the timeline, so everything in the document is listed in one place. */
import type { SheetMetalPart } from '../sheetmetal/model';
import type { MeshBody } from '../importers/stlMesh';
import type { DocumentState } from '../types';

export interface BrowserHooks {
  state(): DocumentState;
  bodies(): { id: string; name: string; feature: string }[];
  smInfo(p: SheetMetalPart): { ok: boolean; text: string; bends: string[] };
  editSheetMetal(p: SheetMetalPart): void; deleteSheetMetal(p: SheetMetalPart): void;
  deleteMesh(m: MeshBody): void; editFeature(id: string): void; frame(id: string): void;
  layout?(): void;
  /** select an imported part (3D view + inspector) */
  selectPart?(id: string): void;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class BrowserPanel {
  readonly el = document.createElement('div');
  collapsed = false;
  private hooks: BrowserHooks;
  private last = '';
  constructor(host: HTMLElement, hooks: BrowserHooks) {
    this.hooks = hooks;
    this.el.className = 'br-panel';
    this.el.dataset.testid = 'browser';
    host.append(this.el);
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-br]');
      if (!b) return;
      const st = this.hooks.state(), id = b.dataset.id!;
      const sm = (st.sheetMetal ?? []).find((p) => p.id === id), mesh = (st.meshes ?? []).find((m) => m.id === id);
      switch (b.dataset.br) {
        case 'toggle': this.collapsed = !this.collapsed; this.last = ''; this.update(); this.hooks.layout?.(); return;
        case 'sm-edit': if (sm) this.hooks.editSheetMetal(sm); return;
        case 'sm-del': if (sm) this.hooks.deleteSheetMetal(sm); return;
        case 'mesh-del': if (mesh) this.hooks.deleteMesh(mesh); return;
        case 'feat': this.hooks.editFeature(id); return;
        case 'frame': this.hooks.frame(id); return;
        case 'part': this.hooks.selectPart?.(id); return;
      }
    });
  }
  update(): void {
    const st = this.hooks.state(), bodies = this.hooks.bodies();
    const parts = st.parts ?? [], sel = new Set(st.selectedPartIds ?? []);
    const tl = st.timeline?.features ?? [], sm = st.sheetMetal ?? [], meshes = st.meshes ?? [], asm = st.assembly, sheets = st.drawing?.sheets ?? [];
    const smRows = sm.map((p) => ({ p, i: this.hooks.smInfo(p) }));
    const key = JSON.stringify([this.collapsed, parts.map((p) => [p.id, p.name, p.group, p.kind, p.materialId]), [...sel], st.shapes.length, st.constraints?.length, tl.map((f) => [f.id, f.name, f.suppressed]), bodies, smRows.map((r) => [r.p.id, r.p.name, r.i]), meshes.map((m) => [m.id, m.name, m.tris]), asm?.components.map((c) => c.name), asm?.instances.length, sheets.map((s) => [s.id, s.size])]);
    if (key === this.last) return;
    this.last = key;
    const g = (title: string, n: number, rows: string) => `<div class="br-group" data-group="${esc(title)}"><div class="br-gh">${esc(title)} · ${n}</div>${rows || '<div class="br-empty">none</div>'}</div>`;
    const total = st.shapes.length + tl.length + sm.length + meshes.length + parts.length;
    const head = `<button class="br-title" data-br="toggle" aria-expanded="${!this.collapsed}" data-tip="The model tree: everything in this document">Browser ${this.collapsed ? '▸' : '▾'} · ${total} item${total === 1 ? '' : 's'}</button>`;
    if (this.collapsed) { this.el.classList.add('collapsed'); this.el.innerHTML = head; return; }
    this.el.classList.remove('collapsed');
    const feats = tl.map((f) => `<div class="br-item" data-feat="${f.id}"><button class="br-name btn" data-br="feat" data-id="${f.id}" data-tip="Edit this feature">${esc(f.name)}</button><span class="br-meta">${f.type}${f.suppressed ? ' · off' : ''}</span></div>`).join('');
    const bodyRows = bodies.filter((b) => !b.id.startsWith('sm:') && b.feature !== 'stl-import').map((b) => `<div class="br-item"><button class="br-name btn" data-br="frame" data-id="${b.id}" data-tip="Zoom to this body">${esc(b.name)}</button><span class="br-meta">B-rep</span></div>`).join('');
    const smR = smRows.map(({ p, i }) => `<div class="br-item${i.ok ? '' : ' err'}" data-smitem="${p.id}"><button class="br-name btn" data-br="sm-edit" data-id="${p.id}" data-tip="Edit the rules of this part">${esc(p.name)}</button><span class="br-meta">${esc(i.text)}</span><button class="br-x" data-br="sm-del" data-id="${p.id}" aria-label="Delete ${esc(p.name)}" data-tip="Delete this part (Undo restores it)">✕</button></div>${i.bends.map((b) => `<div class="br-sub">${esc(b)}</div>`).join('')}`).join('');
    const meshR = meshes.map((m) => `<div class="br-item" data-meshitem="${m.id}"><button class="br-name btn" data-br="frame" data-id="${m.id}" data-tip="Zoom to this mesh">${esc(m.name)}</button><span class="br-meta">mesh · ${m.tris.toLocaleString()} tris</span><button class="br-x" data-br="mesh-del" data-id="${m.id}" aria-label="Delete ${esc(m.name)}" data-tip="Remove this mesh (Undo restores it)">✕</button></div>`).join('');
    const asmR = (asm?.components ?? []).map((c) => `<div class="br-item"><span class="br-name">${esc(c.name)}</span><span class="br-meta">${asm!.instances.filter((x) => x.component === c.id).length} placed</span></div>`).join('');
    const shR = sheets.map((s, k) => `<div class="br-item"><span class="br-name">Sheet ${k + 1}</span><span class="br-meta">${s.kind} · ${s.size}</span></div>`).join('');
    // imported piece: its parts, grouped like the source (part.group), identical names counted
    const mats = new Map((st.piece?.materials ?? []).map((m) => [m.id, m.name]));
    const byGroup = new Map<string, typeof parts>();
    for (const p of parts) { const k = p.group ?? ''; byGroup.set(k, [...(byGroup.get(k) ?? []), p]); }
    const partRow = (p: (typeof parts)[number]) => `<div class="br-item${sel.has(p.id) ? ' sel' : ''}" data-partitem="${esc(p.id)}"><button class="br-name btn" data-br="part" data-id="${esc(p.id)}" data-tip="Select this part">${p.kind === 'extrusion' ? '⬒ ' : ''}${esc(p.name ?? p.id)}</button><span class="br-meta">${esc(p.materialId ? mats.get(p.materialId) ?? p.materialId : p.kind)}</span></div>`;
    const partR = [...byGroup].map(([gname, ps]) => (byGroup.size > 1 || gname ? `<div class="br-sub br-pgroup">${esc(gname || 'Other')} · ${ps.length}</div>` : '') + ps.map(partRow).join('')).join('');
    this.el.innerHTML = head + `<div class="br-body">
      ${parts.length ? g(st.piece?.meta.title ? `Parts — ${st.piece.meta.title.slice(0, 40)}` : 'Parts', parts.length, partR) : ''}
      ${g('Sketch', st.shapes.length, st.shapes.length ? `<div class="br-item"><span class="br-name">${st.shapes.length} curve${st.shapes.length === 1 ? '' : 's'}</span><span class="br-meta">${st.constraints?.length ?? 0} constraints</span></div>` : '')}
      ${g('Timeline', tl.length, feats)}
      ${g('Bodies', bodies.filter((b) => !b.id.startsWith('sm:') && b.feature !== 'stl-import').length, bodyRows)}
      ${g('Sheet metal', sm.length, smR)}
      ${g('Meshes (STL)', meshes.length, meshR)}
      ${g('Components', asm?.components.length ?? 0, asmR)}
      ${g('Drawings', sheets.length, shR)}</div>`;
  }
}

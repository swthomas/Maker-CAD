/** Phase 6 Sheet-metal panel (left of the 3D view) and its dialogs: new part, rules, flange, bend. Every change is
 * checked by building the part first — a bend the rules can't make is refused with the reason, nothing is changed. */
import { buildSheetMetal, bendText, type SheetMetalPart, type SMBuild, type SMEdge } from '../sheetmetal/model';
import { customRules, DEFAULT_PRESET, PRESETS, presetById, type SMRules } from '../sheetmetal/rules';
import { MATERIALS } from '../fab/types';
import { formDialog, num, type Values } from './dialog';

export interface SheetMetalHooks {
  parts(): SheetMetalPart[];
  set(next: SheetMetalPart[], msg: string): void;
  dxf(p: SheetMetalPart): void;
  flat(): boolean;
  toggleFlat(): void;
  layout?(): void;
}
let seq = 0;
const sid = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;
const f2 = (v: number) => String(Math.round(v * 100) / 100);
const cache = new Map<string, SMBuild>();
/** Build with a small cache (parts rebuild on every document change otherwise). */
export function smBuild(p: SheetMetalPart, flat = false): SMBuild {
  const k = JSON.stringify([p, flat]);
  let b = cache.get(k);
  if (!b) { b = buildSheetMetal(p, { flat }); if (cache.size > 64) cache.clear(); cache.set(k, b); }
  return b;
}
const presetOptions = (): [string, string][] => [...PRESETS.map((p) => [p.preset, p.label] as [string, string]), ['custom', 'Custom (set below)']];
const numOr = (v: unknown, d: number) => { const n = num(v as string); return n == null ? d : n; };
function parseHoles(t: string): { x: number; y: number; d: number }[] | string {
  const out: { x: number; y: number; d: number }[] = [];
  for (const part of t.split(/[;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const m = part.replace(/[()Øø]/g, ' ').split(/[\s,]+/).filter(Boolean).map(Number);
    if (m.length !== 3 || m.some((x) => !Number.isFinite(x))) return `“${part}” — write each hole as x, y, Ø (e.g. 25, 25, 8; 175, 25, 8)`;
    out.push({ x: m[0], y: m[1], d: m[2] });
  }
  return out;
}
function rulesFrom(v: Values, base?: SMRules): SMRules {
  const id = String(v.preset);
  const pre = presetById(id) ?? base ?? presetById(DEFAULT_PRESET)!;
  if (id !== 'custom') return { ...pre };
  return customRules(pre, { thickness: numOr(v.thickness, pre.thickness), radius: numOr(v.radius, pre.radius), k: numOr(v.k, pre.k), material: String(v.material || pre.material) });
}
const ruleFields = (r: SMRules) => [
  { key: 'preset', label: 'Stock / rules', type: 'select' as const, value: r.preset === 'custom' ? 'custom' : r.preset, options: presetOptions() },
  { key: 'material', label: 'Material', type: 'select' as const, value: r.material, options: MATERIALS.filter((m) => m.category === 'metal').map((m) => [m.id, m.label] as [string, string]), when: (x: Values) => x.preset === 'custom' },
  { key: 'thickness', label: 'Thickness (mm)', type: 'text' as const, value: f2(r.thickness), when: (x: Values) => x.preset === 'custom' },
  { key: 'radius', label: 'Inside bend radius (mm)', type: 'text' as const, value: f2(r.radius), when: (x: Values) => x.preset === 'custom' },
  { key: 'k', label: 'K-factor', type: 'text' as const, value: String(r.k), when: (x: Values) => x.preset === 'custom', hint: 'Neutral axis position, 0–0.5 of the thickness from the inside' },
];
/** Bend radius field (flange / bend dialogs): one inside radius per part, so changing it updates the part's rules. */
const radiusField = (p: SheetMetalPart) => ({ key: 'radius', label: 'Bend radius (mm, inside)', type: 'text' as const, value: f2(p.rules.radius), hint: `Applies to every bend on this part · minimum ${f2(p.rules.minRadius)} mm for ${f2(p.rules.thickness)} mm ${p.rules.material}` });
function withRadius(p: SheetMetalPart, v: string | boolean): SheetMetalPart | string {
  const r = num(String(v));
  if (r == null || !(r > 0)) return 'Enter the inside bend radius in mm';
  return Math.abs(r - p.rules.radius) < 1e-9 ? p : { ...p, rules: customRules(p.rules, { radius: r }) };
}
const firstError = (p: SheetMetalPart) => { const b = buildSheetMetal(p); return b.ok ? null : b.errors[0]; };

export async function newPartDialog(existing: SheetMetalPart[]): Promise<SheetMetalPart | null> {
  const base = presetById(DEFAULT_PRESET)!;
  let made: SheetMetalPart | null = null;
  const v = await formDialog('New sheet-metal part', [
    { key: 'name', label: 'Name', type: 'text', value: `Bracket ${existing.length + 1}` },
    ...ruleFields(base),
    { key: 'width', label: 'Base width X (mm, outside)', type: 'text', value: '200' },
    { key: 'height', label: 'Base depth Y (mm, outside)', type: 'text', value: '100' },
    { key: 'holes', label: 'Holes (x, y, Ø; …)', type: 'text', value: '', hint: 'Optional, from the base plate’s outside corner, e.g. 25, 50, 8; 175, 50, 8' },
  ], { ok: 'Create', note: 'Base plate dimensions are outside (mold-line) sizes; flanges are added next (Sheet metal → Flange).', validate: (x) => {
    const h = parseHoles(String(x.holes));
    if (typeof h === 'string') return h;
    const w = num(x.width as string), d = num(x.height as string);
    if (w == null || d == null) return 'Enter the base width and depth in mm';
    made = { id: sid('sm'), name: String(x.name).trim() || 'Sheet-metal part', rules: rulesFrom(x), width: w, height: d, holes: h, flanges: [], bends: [] };
    return firstError(made);
  } });
  return v ? made : null;
}
export async function rulesDialog(p: SheetMetalPart): Promise<SheetMetalPart | null> {
  let next: SheetMetalPart | null = null;
  const v = await formDialog(`Rules — ${p.name}`, ruleFields(p.rules), { ok: 'Apply', validate: (x) => { next = { ...p, rules: rulesFrom(x, p.rules) }; return firstError(next); } });
  return v ? next : null;
}
const EDGES: [SMEdge, string][] = [['bottom', 'Bottom (−Y)'], ['right', 'Right (+X)'], ['top', 'Top (+Y)'], ['left', 'Left (−X)']];
export async function flangeDialog(p: SheetMetalPart): Promise<SheetMetalPart | null> {
  const free = EDGES.filter(([e]) => !p.flanges.some((f) => f.edge === e));
  if (!free.length) return null;
  let next: SheetMetalPart | null = null;
  const minL = p.rules.minFlange ? Math.ceil(p.rules.minFlange) : 20;
  const v = await formDialog(`Flange — ${p.name}`, [
    { key: 'edge', label: 'Edge', type: 'select', value: free[0][0], options: free },
    { key: 'angle', label: 'Angle (°)', type: 'text', value: '90' },
    { key: 'length', label: 'Length (mm, outside)', type: 'text', value: String(Math.max(25, minL)), hint: p.rules.minFlange ? `Shortest this stock can form: ${f2(p.rules.minFlange)} mm` : undefined },
    radiusField(p),
    { key: 'dir', label: 'Direction', type: 'select', value: 'up', options: [['up', 'Up (+Z)'], ['down', 'Down (−Z)']] },
  ], { ok: 'Add flange', validate: (x) => {
    const a = num(x.angle as string), l = num(x.length as string);
    if (a == null || l == null) return 'Enter the angle (°) and length (mm)';
    const q = withRadius(p, x.radius); if (typeof q === 'string') return q;
    next = { ...q, flanges: [...p.flanges, { id: sid('fl'), edge: x.edge as SMEdge, angle: a, length: l, up: x.dir === 'up' }] };
    return firstError(next);
  } });
  return v ? next : null;
}
export async function bendDialog(p: SheetMetalPart): Promise<SheetMetalPart | null> {
  let next: SheetMetalPart | null = null;
  const axis = p.bends[0]?.axis ?? 'X';
  const v = await formDialog(`Bend — ${p.name}`, [
    { key: 'axis', label: 'Bend line', type: 'select', value: axis, options: [['X', 'Along X (at a Y position)'], ['Y', 'Along Y (at an X position)']] },
    { key: 'at', label: 'Position on the flat (mm)', type: 'text', value: f2((axis === 'X' ? p.height : p.width) * 0.7) },
    { key: 'angle', label: 'Angle (°)', type: 'text', value: '90' },
    radiusField(p),
    { key: 'dir', label: 'Direction', type: 'select', value: 'up', options: [['up', 'Up (+Z)'], ['down', 'Down (−Z)']] },
  ], { ok: 'Add bend', note: 'The bend centre line sits at this position on the flat; the side away from the middle of the plate folds.', validate: (x) => {
    const at = num(x.at as string), a = num(x.angle as string);
    if (at == null || a == null) return 'Enter the position (mm) and angle (°)';
    const q = withRadius(p, x.radius); if (typeof q === 'string') return q;
    next = { ...q, bends: [...p.bends, { id: sid('bd'), axis: x.axis as 'X' | 'Y', at, angle: a, up: x.dir === 'up' }] };
    return firstError(next);
  } });
  return v ? next : null;
}

export class SheetMetalPanel {
  readonly el = document.createElement('div');
  private hooks: SheetMetalHooks;
  private collapsed = false;
  constructor(host: HTMLElement, hooks: SheetMetalHooks) {
    this.hooks = hooks;
    this.el.className = 'sm-panel hidden';
    this.el.dataset.testid = 'sheetmetal';
    host.append(this.el);
    this.el.addEventListener('click', (e) => void this.click(e));
  }
  private async click(e: MouseEvent): Promise<void> {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sm]');
    if (!b) return;
    const parts = this.hooks.parts(), id = b.dataset.part, p = parts.find((x) => x.id === id);
    const put = (n: SheetMetalPart | null, msg: string) => { if (n) this.hooks.set(parts.map((x) => (x.id === n.id ? n : x)), msg); };
    switch (b.dataset.sm) {
      case 'toggle': this.collapsed = !this.collapsed; return this.update();
      case 'new': { const n = await newPartDialog(parts); if (n) this.hooks.set([...parts, n], `Sheet-metal part “${n.name}”`); return; }
      case 'flat': return this.hooks.toggleFlat();
      case 'rules': if (p) put(await rulesDialog(p), `Rules: ${p.name}`); return;
      case 'flange': if (p) put(await flangeDialog(p), `Flange on ${p.name}`); return;
      case 'bend': if (p) put(await bendDialog(p), `Bend on ${p.name}`); return;
      case 'dxf': if (p) this.hooks.dxf(p); return;
      case 'del': if (p) this.hooks.set(parts.filter((x) => x.id !== p.id), `Deleted ${p.name}`); return;
      case 'del-feat': if (p) { const fid = b.dataset.feat; put({ ...p, flanges: p.flanges.filter((x) => x.id !== fid), bends: p.bends.filter((x) => x.id !== fid) }, `Removed a bend from ${p.name}`); } return;
    }
  }
  update(): void {
    const parts = this.hooks.parts();
    this.el.classList.toggle('hidden', !parts.length);
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const head = `<div class="sm-head"><button class="sm-title" data-sm="toggle" aria-expanded="${!this.collapsed}">Sheet metal ${this.collapsed ? '▸' : '▾'} · ${parts.length} part${parts.length === 1 ? '' : 's'}</button><button data-sm="flat" aria-pressed="${this.hooks.flat()}" data-tip="Show the parts unfolded (flat pattern) or folded">${this.hooks.flat() ? 'Folded' : 'Flat pattern'}</button><button data-sm="new" data-tip="New sheet-metal part">+ Part</button></div>`;
    if (this.collapsed) { this.el.innerHTML = head; this.hooks.layout?.(); return; }
    const cards = parts.map((p) => {
      const b = smBuild(p);
      const bends = b.ok ? b.bends : [];
      const lab = new Map(bends.map((x) => [x.id, x]));
      const feats = [...p.flanges.map((f) => ({ id: f.id, text: `${lab.get(f.id)?.label ?? '?'} Flange ${f.edge} · ${f2(f.length)} mm · ${f.up ? 'UP' : 'DOWN'} ${f2(f.angle)}°` })), ...p.bends.map((x) => ({ id: x.id, text: `${lab.get(x.id)?.label ?? '?'} Bend at ${x.axis === 'X' ? 'y' : 'x'} = ${f2(x.at)} · ${x.up ? 'UP' : 'DOWN'} ${f2(x.angle)}°` }))];
      return `<div class="sm-card" data-part-card="${p.id}">
        <div class="sm-name">${esc(p.name)}</div>
        <div class="sm-rules">${esc(p.rules.label)} · T ${f2(p.rules.thickness)} · R ${f2(p.rules.radius)} · K ${p.rules.k}</div>
        ${b.ok ? `<div class="sm-flat" data-sm-flat>Flat ${f2(b.flatSize[0])} × ${f2(b.flatSize[1])} mm · ${bends.length} bend${bends.length === 1 ? '' : 's'}${bends.length ? ` (${bends.map(bendText).join(', ')})` : ''}</div>` : `<div class="sm-err">⚠ ${esc(b.errors[0])}</div>`}
        ${b.warnings.map((w) => `<div class="sm-warn">⚠ ${esc(w)}</div>`).join('')}
        <ul class="sm-feats">${feats.map((f) => `<li>${esc(f.text)} <button data-sm="del-feat" data-part="${p.id}" data-feat="${f.id}" aria-label="Remove ${esc(f.text)}" data-tip="Remove">✕</button></li>`).join('')}</ul>
        <div class="sm-btns"><button data-sm="flange" data-part="${p.id}" ${p.flanges.length >= 4 ? 'disabled' : ''}>Flange…</button><button data-sm="bend" data-part="${p.id}">Bend…</button><button data-sm="rules" data-part="${p.id}">Rules…</button><button data-sm="dxf" data-part="${p.id}" ${b.ok ? '' : 'disabled'}>DXF</button><button data-sm="del" data-part="${p.id}" aria-label="Delete ${esc(p.name)}">✕</button></div>
      </div>`;
    }).join('');
    this.el.innerHTML = head + cards;
    this.hooks.layout?.();
  }
}

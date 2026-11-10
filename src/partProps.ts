/**
 * Properties for selected 3D parts (imported pieces): dimensions, position, rotation, material — each edit one undo
 * step — plus read-only attributes (edges/fillets, joinery, grain, estimated, bindings). Editing a field that is bound to
 * a parameter expression replaces the binding with the typed value.
 */
import type { PartDef, PieceState } from './importFormat/types';
import type { DocumentState } from './types';
import { isDesignWarning, partExtRows, partNotes, physicalJointLines } from './importFormat/describe';
import type { ExactLoop, PieceExt } from './importFormat/model';
import { parseAngle, type Units } from './units';
import { lengthField } from './lengthField';

export interface PartPropsCallbacks {
  onPart: (next: PartDef) => void;
  onParts: (next: PartDef[]) => void;
  onError: (msg: string) => void;
}

type FieldSpec = { path: string; label: string; value: number; angle?: boolean };

function fieldsFor(p: PartDef): FieldSpec[] {
  const t = p.transform;
  const r = t.rotation ?? { x: 0, y: 0, z: 0 };
  const dims: FieldSpec[] = p.kind === 'box'
    ? [{ path: 'dimensions.width', label: 'Width X', value: p.dimensions.width }, { path: 'dimensions.height', label: 'Height Y', value: p.dimensions.height }, { path: 'dimensions.depth', label: 'Depth Z', value: p.dimensions.depth }]
    : p.kind === 'cylinder'
      ? [{ path: 'dimensions.diameter', label: 'Ø', value: p.dimensions.diameter }, { path: 'dimensions.length', label: `Length (${(p.dimensions.axis ?? 'y').toUpperCase()})`, value: p.dimensions.length }]
      : [{ path: 'dimensions.depth', label: 'Thickness Z', value: p.dimensions.depth }];
  return [
    ...dims,
    { path: 'transform.position.x', label: 'Pos X', value: t.position.x },
    { path: 'transform.position.y', label: 'Pos Y', value: t.position.y },
    { path: 'transform.position.z', label: 'Pos Z', value: t.position.z },
    { path: 'transform.rotation.x', label: 'Rot X°', value: r.x, angle: true },
    { path: 'transform.rotation.y', label: 'Rot Y°', value: r.y, angle: true },
    { path: 'transform.rotation.z', label: 'Rot Z°', value: r.z, angle: true },
  ];
}

/** Set a numeric field; drops a binding on that path and, for rotation edits, the quaternion (Euler becomes the source). */
export function editPartField(p: PartDef, path: string, value: number): PartDef | null {
  if (path.startsWith('dimensions.') && !(value > 0)) return null;
  const n = structuredClone(p) as unknown as Record<string, unknown> & PartDef;
  const ks = path.split('.');
  let cur = n as unknown as Record<string, unknown>;
  for (const k of ks.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = { x: 0, y: 0, z: 0 };
    cur = cur[k] as Record<string, unknown>;
  }
  cur[ks.at(-1)!] = value;
  if (n.bind && path in n.bind) { delete n.bind[path]; if (!Object.keys(n.bind).length) delete n.bind; }
  if (path.startsWith('transform.rotation') && n.transform.quaternion) delete n.transform.quaternion;
  return n;
}

const fmtNum = (v: number) => String(Number(v.toFixed(3)));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function edgeText(p: PartDef): string[] {
  return (p.edges ?? []).map((e) => `${e.profile ?? e.type}${e.radius ? ` R${e.radius}` : ''}${e.size ? ` ${e.size} mm` : ''} · ${Array.isArray(e.edges) ? e.edges.join(', ') : e.edges ?? 'all'}`);
}
function exactText(p: PartDef & { ext?: { profileId?: string } }, ext?: PieceExt | null): string[] {
  const ex = p.ext?.profileId ? ext?.profiles?.find((q) => q.id === p.ext!.profileId)?.exact : undefined;
  if (!ex) return [];
  const segs = [ex.outer, ...(ex.holes ?? []).filter((h): h is ExactLoop => 'segs' in h)].flatMap((l) => l.segs);
  const arcs = segs.filter((x) => x.kind === 'arc').length;
  return [`exact: ${segs.length - arcs} line(s) + ${arcs} arc(s)${(ex.holes ?? []).some((h) => 'circle' in h) ? ' + circle hole(s)' : ''} — true arcs in the fabrication DXF`];
}
export function jointText(p: PartDef): string[] {
  return (p.joinery ?? []).map((j) => `${j.type}${j.count ? ` ×${j.count}` : ''} → ${j.with}${j.role ? ` (${j.role})` : ''}${j.params ? ` · ${Object.entries(j.params).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}`);
}

export function renderPartProps(el: HTMLElement, state: DocumentState, units: Units, cbs: PartPropsCallbacks): void {
  const ids = state.selectedPartIds ?? [];
  const parts = (state.parts ?? []).filter((p) => ids.includes(p.id));
  const piece: PieceState | null | undefined = state.piece;
  el.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'props-title';
  el.appendChild(title);
  const matSelect = (current: string | undefined, onChange: (id: string | undefined) => void, disabled: boolean) => {
    const l = document.createElement('label');
    l.textContent = 'Material';
    const sel = document.createElement('select');
    sel.dataset.field = 'materialId';
    sel.disabled = disabled;
    sel.innerHTML = `<option value="">— not set —</option>` + (piece?.materials ?? []).map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    sel.value = current ?? '';
    sel.addEventListener('keydown', (e) => e.stopPropagation());
    sel.addEventListener('change', () => onChange(sel.value || undefined));
    l.appendChild(sel);
    return l;
  };

  if (parts.length > 1) {
    const groups = [...new Set(parts.map((p) => p.group ?? '—'))];
    title.textContent = `${groups.length === 1 ? `Group ${groups[0]}` : 'Selection'} · ${parts.length} parts · ${units}`;
    const grid = document.createElement('div');
    grid.className = 'props-grid';
    const locked = parts.some((p) => p.locked);
    for (const axis of ['x', 'y', 'z'] as const) {
      grid.appendChild(lenInput(`Move ${axis.toUpperCase()}`, 0, units, locked, `move.${axis}`, cbs.onError, (d) => {
        cbs.onParts(parts.map((p) => editPartField(p, `transform.position.${axis}`, p.transform.position[axis] + d)!));
      }));
    }
    const common = parts.every((p) => p.materialId === parts[0].materialId) ? parts[0].materialId : undefined;
    grid.appendChild(matSelect(common, (id) => cbs.onParts(parts.map((p) => { const n = structuredClone(p); if (id) n.materialId = id; else delete n.materialId; return n; })), locked));
    el.appendChild(grid);
    note(el, parts.map((p) => p.name).join(' · '));
    foot(el, 'Move shifts every selected part · one undo step');
    return;
  }
  const p = parts[0];
  if (!p) return;
  title.textContent = `${p.name} · ${p.kind}${p.group ? ` · ${p.group}` : ''} · ${units}`;
  const badges = document.createElement('div');
  badges.className = 'props-badges';
  if (p.estimated) badges.appendChild(badge('estimated', 'Dimensions estimated by the source — verify before cutting'));
  if (p.locked) badges.appendChild(badge('locked', 'Locked in the source (e.g. purchased) — unlock to edit'));
  const prec = p.ext?.precision ?? piece?.ext?.precision;
  if (prec && prec !== 'estimated') badges.appendChild(badge(prec, prec === 'precise' ? 'Measured / engineered dimensions' : 'Derived from rules / other dimensions'));
  if (p.ext?.accents?.length) badges.appendChild(badge('accent', 'Carries an accent material — see Accents in the piece panel'));
  if (p.transform.quaternion) badges.appendChild(badge('quaternion', 'Rotation comes from a quaternion; editing a rotation field switches to Euler XYZ'));
  if (badges.children.length) el.appendChild(badges);
  const grid = document.createElement('div');
  grid.className = 'props-grid props-grid-3';
  for (const f of fieldsFor(p)) {
    const bound = p.bind?.[f.path];
    const suggested = p.editable?.includes(f.path);
    const edit = (v: number) => {
      const next = editPartField(p, f.path, v);
      if (!next) return `${f.label} must be greater than 0`;
      cbs.onPart(next);
    };
    const lab = f.angle
      ? input(`${f.label}${bound ? ' ƒ' : ''}`, fmtNum(f.value), !!p.locked, f.path, (text) => {
        const v = parseAngle(text);
        if (v === null) return cbs.onError(`Couldn't read “${text}”`);
        const err = edit(v); if (err) cbs.onError(err);
      })
      : lenInput(`${f.label}${bound ? ' ƒ' : ''}`, f.value, units, !!p.locked, f.path, cbs.onError, edit);
    if (bound) lab.title = `= ${bound} (typing a value replaces the expression)`;
    if (suggested) lab.classList.add('suggested');
    grid.appendChild(lab);
  }
  el.appendChild(grid);
  const row = document.createElement('div');
  row.className = 'props-grid';
  row.appendChild(matSelect(p.materialId, (id) => { const n = structuredClone(p); if (id) n.materialId = id; else delete n.materialId; cbs.onPart(n); }, !!p.locked));
  if (p.locked) {
    const b = document.createElement('button');
    b.className = 'tool small';
    b.textContent = 'Unlock';
    b.dataset.testid = 'part-unlock';
    b.addEventListener('click', () => { const n = structuredClone(p); delete n.locked; cbs.onPart(n); });
    row.appendChild(b);
  }
  el.appendChild(row);
  const attrs: [string, string[]][] = [
    ['Grain', p.grain ? [`along local ${p.grain.toUpperCase()}`] : []],
    ['Edges', edgeText(p)],
    ['Joinery', physicalJointLines(p.id, piece?.ext) ?? jointText(p)],
    ['Outline', p.kind === 'extrusion' ? [`${p.profile.outer.length}-point outline, ${(p.profile.holes ?? []).length} hole(s)`, ...exactText(p, piece?.ext)] : []],
    ...partExtRows(p, piece),
    ['Notes', partNotes(p as { notes?: string[]; ext?: { notes?: string[] } })],
  ];
  const dl = document.createElement('dl');
  dl.className = 'props-attrs';
  for (const [k, vs] of attrs) {
    if (!vs.length) continue;
    const dt = document.createElement('dt');
    dt.textContent = k;
    dl.appendChild(dt);
    for (const v of vs) { const dd = document.createElement('dd'); dd.textContent = v; dd.dataset.attr = k.toLowerCase().replace(/\s+/g, '-'); if ((k === 'Notes' && isDesignWarning(v)) || k === 'Confidence') dd.className = 'props-note-warn'; dl.appendChild(dd); }
  }
  if (dl.children.length) el.appendChild(dl);
  foot(el, `Enter applies · each edit is one undo step${p.bind ? ' · ƒ = driven by a parameter' : ''}${(p.edges ?? []).length ? ' · edge profiles are drawn on extrusions' : ''}`);
}

/** a length field through the shared helper (stored precision, unit remembered, unchanged Enter a no-op) */
function lenInput(label: string, mm: number, units: Units, disabled: boolean, key: string, onError: (m: string) => void, commit: (mm: number) => string | void): HTMLLabelElement {
  const l = document.createElement('label');
  l.textContent = label;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.inputMode = 'decimal';
  inp.disabled = disabled;
  inp.dataset.field = key;
  lengthField(inp, { units, mm: () => mm, label, commit, onError, applyOnChange: true });
  inp.addEventListener('keydown', (e) => e.stopPropagation());
  l.appendChild(inp);
  return l;
}
function input(label: string, value: string, disabled: boolean, key: string, commit: (text: string) => void): HTMLLabelElement {
  const l = document.createElement('label');
  l.textContent = label;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.inputMode = 'decimal';
  inp.value = value;
  inp.disabled = disabled;
  inp.dataset.field = key;
  const apply = () => { if (inp.value.trim() !== value) commit(inp.value.trim()); };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); apply(); }
    if (e.key === 'Escape') { inp.value = value; inp.blur(); }
  });
  inp.addEventListener('change', apply);
  l.appendChild(inp);
  return l;
}
function badge(text: string, title: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = `badge badge-${text}`;
  s.textContent = text;
  s.title = title;
  return s;
}
function note(el: HTMLElement, text: string): void {
  const d = document.createElement('div');
  d.className = 'props-note';
  d.textContent = text;
  el.appendChild(d);
}
function foot(el: HTMLElement, text: string): void {
  const d = document.createElement('div');
  d.className = 'props-foot';
  d.textContent = text;
  el.appendChild(d);
}

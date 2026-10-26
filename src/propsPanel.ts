/** Properties panel: editable numbers for the selected shape, its extrusion depth, and line constraints. */
import { applyField, setLineConstraint, shapeFields, type FieldKey } from './shapeEdit';
import type { DocumentState, LineShape, Shape } from './types';
import { fmtParamLen, parseAngle, type Units } from './units';
import { lengthField } from './lengthField';
import { MATERIALS } from './fab/types';
import { renderPartProps } from './partProps';
import type { PartDef } from './importFormat/types';

export interface PropsCallbacks {
  onShape: (next: Shape) => void;
  onDepth: (solidId: string, depth: number) => void;
  onMaterial?: (solidId: string, material: string | null) => void;
  onExtrude: () => void;
  onError: (msg: string) => void;
  onPart?: (next: PartDef) => void;
  onParts?: (next: PartDef[]) => void;
}

export class PropsPanel {
  readonly el: HTMLDivElement;
  private cbs: PropsCallbacks;
  private key = '';

  /** Collapsed to its title bar so it doesn't cover the sketch; remembered across selections. */
  collapsed = false;
  constructor(host: HTMLElement, cbs: PropsCallbacks) {
    this.cbs = cbs;
    this.el = document.createElement('div');
    this.el.className = 'props hidden';
    this.el.setAttribute('data-testid', 'props-panel');
    host.appendChild(this.el);
  }

  update(state: DocumentState, units: Units): void {
    const shape = state.shapes.find((s) => s.id === state.selectedId) ?? null;
    const selParts = (state.parts ?? []).filter((p) => state.selectedPartIds?.includes(p.id));
    if (!shape && selParts.length) {
      const key = JSON.stringify(['parts', selParts, state.piece?.materials ?? null, units]);
      if (key === this.key) return;
      this.key = key;
      this.el.classList.remove('hidden');
      renderPartProps(this.el, state, units, { onPart: (n) => this.cbs.onPart?.(n), onParts: (n) => this.cbs.onParts?.(n), onError: this.cbs.onError });
      return;
    }
    if (!shape) {
      this.el.classList.add('hidden');
      this.key = '';
      return;
    }
    const solid = state.solids.find((s) => s.sourceShapeId === shape.id) ?? null;
    const key = JSON.stringify([shape, solid?.depth ?? null, solid?.op ?? null, solid?.material ?? null, units]);
    // Don't clobber a field the user is typing into unless the data changed underneath.
    if (key === this.key) return;
    this.key = key;
    this.el.classList.remove('hidden');
    this.el.innerHTML = '';

    const title = document.createElement('div');
    title.className = 'props-title';
    title.textContent = { line: 'Line', rect: 'Rectangle', circle: 'Circle', arc: 'Arc' }[shape.kind] + `  ·  ${units}`;
    const fold = document.createElement('button');
    fold.className = 'props-fold';
    fold.dataset.testid = 'props-fold';
    fold.textContent = this.collapsed ? '▸' : '▾';
    fold.title = 'Collapse / expand (stays that way for the next selection)';
    fold.addEventListener('click', () => { this.collapsed = !this.collapsed; this.el.classList.toggle('collapsed', this.collapsed); fold.textContent = this.collapsed ? '▸' : '▾'; });
    title.prepend(fold);
    this.el.classList.toggle('collapsed', this.collapsed);
    this.el.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'props-grid';
    for (const f of shapeFields(shape)) {
      const set = (v: number, text: string): string | void => {
        const next = applyField(shape, f.key as FieldKey, v);
        if (!next) return `${f.label} ${text} isn't allowed here`;
        this.cbs.onShape(next);
      };
      grid.appendChild(f.kind === 'angle'
        ? this.field(f.label, fmtNum(f.value), !!f.disabled, (text) => {
          const v = parseAngle(text);
          if (v === null) return this.cbs.onError(`Couldn't read “${text}”`);
          const err = set(v, text); if (err) this.cbs.onError(err);
        }, f.key)
        : this.lenField(f.label, f.value, units, !!f.disabled, f.key, (v) => set(v, fmtParamLen(v, units))));
    }
    this.el.appendChild(grid);

    if (shape.kind === 'line') this.el.appendChild(this.constraintRow(shape));

    if (shape.kind !== 'line') {
      const row = document.createElement('div');
      row.className = 'props-grid';
      if (solid) {
        row.appendChild(this.lenField(solid.op === 'cut' ? 'Cut depth' : 'Extrude', solid.depth, units, false, 'depth', (v) => { this.cbs.onDepth(solid.id, v); }, true));
        if (solid.op !== 'cut') row.appendChild(this.materialField(solid.id, solid.material ?? null));
      } else {
        const btn = document.createElement('button');
        btn.className = 'tool small';
        btn.textContent = 'Extrude…';
        btn.title = 'Timeline extrude of this profile (E)';
        btn.dataset.testid = 'props-extrude';
        btn.addEventListener('click', () => this.cbs.onExtrude());
        row.appendChild(btn);
      }
      this.el.appendChild(row);
    }
    const foot = document.createElement('div');
    foot.className = 'props-foot';
    foot.textContent = 'Enter applies · Esc reverts · each edit is one undo step';
    this.el.appendChild(foot);
  }

  /** a length field through the shared helper (stored precision, unit remembered, unchanged Enter a no-op) */
  private lenField(label: string, mm: number, units: Units, disabled: boolean, key: string, commit: (mm: number) => string | void, positive = false): HTMLLabelElement {
    const l = document.createElement('label');
    l.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.disabled = disabled;
    input.dataset.field = key;
    input.title = disabled ? 'Fixed by a constraint' : `In ${units} — type a value (e.g. 120, 2in, 300/2) and press Enter`;
    lengthField(input, { units, mm: () => mm, label: positive ? 'Depth' : label, positive, commit, onError: (m) => this.cbs.onError(m), applyOnChange: true });
    input.addEventListener('keydown', (e) => e.stopPropagation());
    l.appendChild(input);
    return l;
  }
  private field(label: string, value: string, disabled: boolean, commit: (text: string) => void, key: string): HTMLLabelElement {
    const l = document.createElement('label');
    l.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.value = value;
    input.disabled = disabled;
    input.dataset.field = key;
    input.title = disabled ? 'Fixed by a constraint' : 'Type a value (e.g. 120, 2in, 300/2) and press Enter';
    const apply = () => {
      if (input.value.trim() === value) return;
      commit(input.value.trim());
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
      if (e.key === 'Escape') { input.value = value; input.blur(); }
    });
    input.addEventListener('change', apply);
    l.appendChild(input);
    return l;
  }

  private materialField(solidId: string, current: string | null): HTMLLabelElement {
    const l = document.createElement('label');
    l.textContent = 'Material';
    const sel = document.createElement('select');
    sel.dataset.field = 'material';
    sel.title = 'Stock material for the Fabrication export (file names, manifest, metal/wood folders)';
    sel.innerHTML = `<option value="">— not set —</option>` + MATERIALS.map((m) => `<option value="${m.id}">${m.label}</option>`).join('');
    sel.value = current ?? '';
    sel.addEventListener('keydown', (e) => e.stopPropagation());
    sel.addEventListener('change', () => this.cbs.onMaterial?.(solidId, sel.value || null));
    l.appendChild(sel);
    return l;
  }

  private constraintRow(line: LineShape): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'props-constraints';
    const mk = (text: string, on: boolean, title: string, next: () => LineShape) => {
      const b = document.createElement('button');
      b.className = `tool small${on ? ' active' : ''}`;
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', () => {
        const n = next();
        if (n) this.cbs.onShape(n);
      });
      row.appendChild(b);
    };
    mk('H', line.constraint === 'h', 'Horizontal constraint (keeps start + length)', () => setLineConstraint(line, line.constraint === 'h' ? null : 'h'));
    mk('V', line.constraint === 'v', 'Vertical constraint (keeps start + length)', () => setLineConstraint(line, line.constraint === 'v' ? null : 'v'));
    mk(line.lockLength ? 'Length 🔒' : 'Lock length', !!line.lockLength, 'Fix this line’s length; endpoint edits rotate it instead', () => {
      const n: LineShape = { ...line, lockLength: !line.lockLength };
      if (!n.lockLength) delete n.lockLength;
      return n;
    });
    return row;
  }
}

function fmtNum(v: number): string {
  return String(Number(v.toFixed(3)));
}

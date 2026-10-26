/** Typed-dimension HUD shown next to the cursor while drawing. Values typed here are in the current units. */
import { fmtLen, parseAngle, parseLen, type Units } from './units';

export type HudTool = 'line' | 'rect' | 'circle' | 'polygon' | 'slot' | 'slotw';
export interface HudField {
  key: string;
  label: string;
  kind: 'len' | 'angle' | 'count';
}
export const HUD_FIELDS: Record<HudTool, HudField[]> = {
  line: [
    { key: 'len', label: 'L', kind: 'len' },
    { key: 'ang', label: '∠°', kind: 'angle' },
  ],
  rect: [
    { key: 'w', label: 'W', kind: 'len' },
    { key: 'h', label: 'H', kind: 'len' },
  ],
  circle: [
    { key: 'dia', label: 'Ø', kind: 'len' },
    { key: 'r', label: 'r', kind: 'len' },
  ],
  polygon: [
    { key: 'r', label: 'R', kind: 'len' },
    { key: 'n', label: 'Sides', kind: 'count' },
  ],
  slot: [
    { key: 'len', label: 'L', kind: 'len' },
    { key: 'ang', label: '∠°', kind: 'angle' },
  ],
  slotw: [{ key: 'w', label: 'W', kind: 'len' }],
};

export interface HudCallbacks {
  onCommit: () => void;
  onCancel: () => void;
  onInput: () => void;
}

export class DimHud {
  readonly el: HTMLDivElement;
  private inputs = new Map<string, HTMLInputElement>();
  private tool: HudTool | null = null;
  private units: Units = 'mm';
  private cbs: HudCallbacks;

  constructor(host: HTMLElement, cbs: HudCallbacks) {
    this.cbs = cbs;
    this.el = document.createElement('div');
    this.el.className = 'dim-hud hidden';
    this.el.setAttribute('data-testid', 'dim-hud');
    host.appendChild(this.el);
  }

  get visible(): boolean {
    return this.tool !== null;
  }

  open(tool: HudTool, units: Units): void {
    if (this.tool === tool && this.units === units) return;
    this.tool = tool;
    this.units = units;
    this.el.innerHTML = '';
    this.inputs.clear();
    for (const f of HUD_FIELDS[tool]) {
      const label = document.createElement('label');
      label.textContent = f.label;
      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.dataset.key = f.key;
      input.dataset.kind = f.kind;
      input.title = f.kind === 'len' ? `${f.label} in ${units} (or type 2in, 50mm, 300/2)` : f.kind === 'count' ? 'Number of sides (3–64)' : 'Angle in degrees, CCW from +X';
      input.addEventListener('keydown', (e) => this.onKey(e));
      input.addEventListener('input', () => {
        input.classList.remove('bad');
        // Ø and r are two views of one value: typing one clears the other.
        if (tool === 'circle') this.inputs.get(f.key === 'dia' ? 'r' : 'dia')!.value = '';
        this.cbs.onInput();
      });
      label.appendChild(input);
      this.el.appendChild(label);
      this.inputs.set(f.key, input);
    }
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = `${units} · Enter ✓ · Esc ✕`;
    this.el.appendChild(unit);
    this.el.classList.remove('hidden');
  }

  close(): void {
    this.tool = null;
    this.el.classList.add('hidden');
    this.el.innerHTML = '';
    this.inputs.clear();
  }

  /** Live (cursor) values shown as placeholders for untyped fields. Lengths in mm, angle in deg. */
  setLive(values: Record<string, number>): void {
    for (const [k, input] of this.inputs) {
      const v = values[k];
      if (v === undefined) continue;
      input.placeholder = input.dataset.kind === 'angle' || input.dataset.kind === 'count' ? String(Number(v.toFixed(2))) : fmtLen(v, this.units);
      if (input.dataset.kind !== 'angle' && input.dataset.kind !== 'count') input.dataset.unit = this.units;
    }
  }

  moveTo(x: number, y: number): void {
    const host = this.el.parentElement!;
    const maxX = host.clientWidth - this.el.offsetWidth - 8;
    const maxY = host.clientHeight - this.el.offsetHeight - 8;
    this.el.style.left = `${Math.max(8, Math.min(maxX, x + 18))}px`;
    this.el.style.top = `${Math.max(8, Math.min(maxY, y + 18))}px`;
  }

  /** Typed values in mm / deg; null for untyped; undefined key → invalid text (marked red). */
  typed(): { values: Record<string, number | null>; ok: boolean } {
    const values: Record<string, number | null> = {};
    let ok = true;
    for (const [k, input] of this.inputs) {
      const t = input.value.trim();
      if (!t) { values[k] = null; continue; }
      const kind = input.dataset.kind;
      const v = kind === 'angle' ? parseAngle(t) : kind === 'count' ? (/^\d+$/.test(t) && +t >= 3 && +t <= 64 ? +t : null) : parseLen(t, (input.dataset.unit as Units | undefined) ?? this.units); // the unit it was shown in
      if (v === null || (kind === 'len' && v <= 0)) {
        input.classList.add('bad');
        ok = false;
        values[k] = null;
      } else values[k] = v;
    }
    return { values, ok };
  }

  hasTyped(): boolean {
    return [...this.inputs.values()].some((i) => i.value.trim() !== '');
  }

  /** Focus the first field and seed it with the key the user just pressed on the canvas. */
  focusWith(ch: string): void {
    const first = this.inputs.values().next().value as HTMLInputElement | undefined;
    if (!first) return;
    first.focus();
    first.value = ch;
    this.cbs.onInput();
  }

  focusFirst(): void {
    (this.inputs.values().next().value as HTMLInputElement | undefined)?.focus();
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      this.cbs.onCommit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.cbs.onCancel();
    }
  }
}

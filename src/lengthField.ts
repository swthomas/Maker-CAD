/**
 * The one way a length <input> shows and reads a stored mm value (params panel, inspector, sketch properties,
 * dimension box, tool options, toolbar depth):
 * - it shows the stored value at its precision (≤ 3 dp in mm, 4 in inches, trimmed: units.fmtParamLen) and
 *   remembers the unit it shows (data-unit);
 * - it reads typed text in that unit only (explicit suffixes win: units.parseLen);
 * - Enter on the text as shown is a no-op — the stored number stays exactly as it is, even when the display rounds;
 * - a typed value equal to the stored number (“2.4384m” when it is 2438.4) stores nothing and redraws the canonical text;
 * - a declared min / max (or a positive-only field) rejects out-of-range values, stores nothing, and says the range;
 * - a units switch redraws every live field in the new unit at once (relabelLengthFields), open boxes included; text
 *   being typed is converted (parsed in its old unit, shown in the new one), so it is never read in another unit, and
 *   Enter on the converted text stores exactly what was typed (12 mm → “0.4724” in → 12, not 11.99896).
 */
import { fmtParamLen, typedParamValue, type Units } from './units';

export type LengthRead = { kind: 'same' } | { kind: 'value'; mm: number } | { kind: 'error'; message: string };

export interface LengthFieldOptions {
  units: Units;
  /** the stored value in mm (undefined: none yet) */
  mm: () => number | undefined;
  label?: string;
  min?: number;
  max?: number;
  /** must be > 0 */
  positive?: boolean;
  /** a plain number (deg / count / ratio): no unit, 3 dp, unaffected by unit switches */
  unitless?: boolean;
  /** wire Enter / Escape / change: commit the value (return an error string to reject); errors go to onError */
  commit?: (mm: number) => string | null | void;
  onError?: (message: string) => void;
  /** Enter stored nothing because nothing changed */
  onSame?: () => void;
  /** also apply on blur (change), as Enter does */
  applyOnChange?: boolean;
}

const live = new Set<LengthField>();
const fields = new WeakMap<HTMLInputElement, LengthField>();

export class LengthField {
  units: Units;
  shown = '';
  /** typed text converted by a unit switch: that text still means exactly this mm (Enter stores it, not the rounded text) */
  private pending: { text: string; mm: number } | null = null;
  readonly input: HTMLInputElement;
  private o: LengthFieldOptions;
  constructor(input: HTMLInputElement, o: LengthFieldOptions) { this.input = input; this.o = o; this.units = o.units; this.draw(); }
  /** the range as shown to the user, e.g. “1070–3050 mm” */
  rangeText(): string { const { min, max } = this.o; if (min === undefined && max === undefined) return ''; return `${min !== undefined ? this.fmt(min) : ''}–${max !== undefined ? this.fmt(max) : ''}${this.o.unitless ? '' : ` ${this.units}`}`; }
  /** show the stored value in the field's unit (canonical text) */
  draw(): void {
    const v = this.o.mm();
    this.pending = null;
    this.shown = v === undefined ? '' : this.fmt(v);
    this.input.value = this.shown;
    if (this.o.unitless) delete this.input.dataset.unit; else this.input.dataset.unit = this.units;
    this.input.dataset.lenField = '1';
    this.input.classList.remove('bad');
  }
  private fmt(v: number): string { return this.o.unitless ? String(+v.toFixed(3)) : fmtParamLen(v, this.units); }
  /** what the typed text means (in the unit shown) */
  read(): LengthRead {
    const p = this.pending && this.input.value.trim() === this.pending.text ? this.pending.mm : null;
    const t = p ?? typedParamValue(this.input.value, this.shown, this.units, this.o.unitless);
    if (t === 'same') return { kind: 'same' };
    if (t === null) return { kind: 'error', message: `Couldn't read “${this.input.value.trim()}”` };
    const name = this.o.label ?? 'The value';
    if (this.o.positive && !(t > 0)) return { kind: 'error', message: `${name} must be greater than 0` };
    const { min, max } = this.o, u = this.o.unitless ? '' : ` ${this.units}`, f = (mm: number) => this.fmt(mm);
    if ((min !== undefined && t < min - 1e-9) || (max !== undefined && t > max + 1e-9)) {
      const range = min !== undefined && max !== undefined ? `between ${f(min)} and ${f(max)}${u}` : min !== undefined ? `at least ${f(min)}${u}` : `at most ${f(max!)}${u}`;
      return { kind: 'error', message: `${name} must be ${range} (got ${f(t)}${u}); nothing changed` };
    }
    const cur = this.o.mm();
    if (cur !== undefined && Math.abs(t - cur) < 1e-9) return { kind: 'same' };
    return { kind: 'value', mm: t };
  }
  /** Enter: no-op / reject / commit; the field ends on the canonical text unless rejected */
  apply(): void {
    const r = this.read();
    if (r.kind === 'same') { this.draw(); this.o.onSame?.(); return; }
    if (r.kind === 'error') { this.input.classList.add('bad'); this.o.onError?.(r.message); return; }
    const err = this.o.commit?.(r.mm);
    if (typeof err === 'string') { this.input.classList.add('bad'); this.o.onError?.(err); return; }
    if (this.input.isConnected) this.draw();
  }
  /** a units switch: redraw in the new unit; text being typed is converted, never re-read in the other unit */
  setUnits(u: Units): void {
    if (u === this.units) return;
    if (this.o.unitless) { this.units = u; return; }
    const pm = this.pending && this.input.value.trim() === this.pending.text ? this.pending.mm : null;
    const edited = this.input.value.trim() !== this.shown.trim(), r = edited ? (pm ?? typedParamValue(this.input.value, this.shown, this.units)) : 'same';
    this.units = u;
    if (!edited || r === 'same' || r === null) { const keep = edited && r === null ? this.input.value : null; this.draw(); if (keep !== null) this.input.value = keep; return; }
    const v = this.o.mm(); this.shown = v === undefined ? '' : fmtParamLen(v, u);
    this.input.value = fmtParamLen(r, u); this.input.dataset.unit = u;
    this.pending = { text: this.input.value.trim(), mm: r };
  }
}

/** bind (or re-bind) a length input; registers it for unit switches */
export function lengthField(input: HTMLInputElement, o: LengthFieldOptions): LengthField {
  const old = fields.get(input); if (old) live.delete(old);
  if (live.size > 400) for (const g of [...live]) if (!g.input.isConnected) live.delete(g);
  const f = new LengthField(input, o);
  fields.set(input, f); live.add(f);
  if (o.commit && !input.dataset.lenWired) {
    input.dataset.lenWired = '1';
    input.addEventListener('keydown', (e) => {
      const g = fields.get(input); if (!g) return;
      if (e.key === 'Enter') { e.preventDefault(); g.apply(); }
      if (e.key === 'Escape') { g.draw(); input.blur(); }
    });
    if (o.applyOnChange) input.addEventListener('change', () => fields.get(input)?.apply());
  }
  return f;
}
export const lengthFieldOf = (input: HTMLInputElement): LengthField | undefined => fields.get(input);

/** every live length field (open boxes and popovers included) redraws in `u` */
export function relabelLengthFields(u: Units): number {
  let n = 0;
  for (const f of [...live]) { if (!f.input.isConnected) { live.delete(f); continue; } f.setUnits(u); n++; }
  return n;
}

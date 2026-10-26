/** Small modal form dialog (pattern, feature create/edit, parameters). Enter = OK, Esc = Cancel. */
import { lengthField, type LengthField } from '../lengthField';
import type { Units } from '../units';
/** a text field bound to the shared length field (lengthField): shown at stored precision in `units`, read in the unit
 * it shows, redrawn on a unit switch while open; its value comes back as the stored mm number's exact text (OK on the
 * text as shown returns String(mm) itself, so nothing changes), and a bad or out-of-range value keeps the dialog open
 * with the field's own message (range in the shown unit) */
export interface LengthSpec { units: Units; mm: number; label?: string; min?: number; max?: number; positive?: boolean; unitless?: boolean }
export type Field =
  | { key: string; label: string; type: 'text'; value: string; hint?: string; when?: (v: Values) => boolean; length?: LengthSpec }
  | { key: string; label: string; type: 'select'; value: string; options: [string, string][]; hint?: string; when?: (v: Values) => boolean }
  | { key: string; label: string; type: 'check'; value: boolean; hint?: string; when?: (v: Values) => boolean };
export type Values = Record<string, string | boolean>;

let open: { close: (v: Values | null) => void } | null = null;

/** Show a form. `validate` returns an error message (shown inline, dialog stays open) or null. */
export function formDialog(title: string, fields: Field[], opts: { ok?: string; note?: string; validate?: (v: Values) => string | null } = {}): Promise<Values | null> {
  open?.close(null);
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'dlg-back';
    back.dataset.testid = 'dialog';
    const box = document.createElement('form');
    box.className = 'dlg';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const h = document.createElement('h3');
    h.textContent = title;
    box.append(h);
    if (opts.note) { const p = document.createElement('p'); p.className = 'dlg-note'; p.textContent = opts.note; box.append(p); }
    const rows = new Map<string, { row: HTMLElement; input: HTMLInputElement | HTMLSelectElement }>();
    const lens = new Map<string, LengthField>();
    for (const f of fields) {
      const row = document.createElement('label');
      row.className = 'dlg-row';
      const span = document.createElement('span');
      span.textContent = f.label;
      let input: HTMLInputElement | HTMLSelectElement;
      if (f.type === 'select') {
        input = document.createElement('select');
        for (const [v, t] of f.options) { const o = document.createElement('option'); o.value = v; o.textContent = t; input.append(o); }
        input.value = f.value;
      } else {
        input = document.createElement('input');
        input.type = f.type === 'check' ? 'checkbox' : 'text';
        if (f.type === 'check') input.checked = f.value; else input.value = f.value;
      }
      if (f.type === 'text' && f.length && input instanceof HTMLInputElement) { const L = f.length; lens.set(f.key, lengthField(input, { ...L, mm: () => L.mm })); }
      input.name = f.key;
      input.dataset.key = f.key;
      row.append(span, input);
      if (f.hint) { const s = document.createElement('small'); s.textContent = f.hint; row.append(s); }
      rows.set(f.key, { row, input });
      box.append(row);
    }
    const err = document.createElement('div');
    err.className = 'dlg-error';
    err.dataset.testid = 'dialog-error';
    const btns = document.createElement('div');
    btns.className = 'dlg-buttons';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.dataset.dlg = 'cancel';
    const ok = document.createElement('button'); ok.type = 'submit'; ok.textContent = opts.ok ?? 'OK'; ok.className = 'primary'; ok.dataset.dlg = 'ok';
    btns.append(cancel, ok);
    box.append(err, btns);
    back.append(box);
    document.body.append(back);
    const values = (): Values => Object.fromEntries([...rows].map(([k, { input }]) => [k, input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value]));
    const refresh = () => { const v = values(); for (const f of fields) rows.get(f.key)!.row.classList.toggle('hidden', !!f.when && !f.when(v)); };
    refresh();
    box.addEventListener('change', refresh);
    const close = (v: Values | null) => { back.remove(); open = null; resolve(v); };
    open = { close };
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = values();
      for (const [k, L] of lens) {
        if (rows.get(k)!.row.classList.contains('hidden')) continue;
        const r = L.read();
        if (r.kind === 'error') { L.input.classList.add('bad'); err.textContent = r.message; return; }
        v[k] = String(r.kind === 'same' ? (fields.find((f) => f.key === k) as { length: LengthSpec }).length.mm : r.mm);
      }
      const msg = opts.validate?.(v) ?? null;
      if (msg) { err.textContent = msg; return; }
      close(v);
    });
    cancel.addEventListener('click', () => close(null));
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(null); });
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
    (box.querySelector('input,select') as HTMLElement | null)?.focus();
  });
}

/** Number field helper: parses "12", "3/4", "1e3"; returns null if not a finite number. */
export function num(v: string | boolean | undefined): number | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const m = /^\s*(-?\d*\.?\d+)\s*\/\s*(\d*\.?\d+)\s*$/.exec(v);
  const n = m ? +m[1] / +m[2] : Number(v);
  return Number.isFinite(n) ? n : null;
}

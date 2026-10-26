export type Units = 'mm' | 'in';
export const MM_PER_IN = 25.4;

export function toDisplay(mm: number, units: Units): number {
  return units === 'in' ? mm / MM_PER_IN : mm;
}

export function fmtLen(mm: number, units: Units): string {
  const v = toDisplay(mm, units);
  const dp = units === 'in' ? 3 : 2;
  const r = Number(v.toFixed(dp));
  return String(Object.is(r, -0) ? 0 : r);
}

/** A parameter value at its stored precision: up to 3 decimals in mm (4 in inches), trailing zeros trimmed, so
 * what the panel shows is what is stored (1272.402, not 1272.4) and what you type is what lands. */
export function fmtParamLen(mm: number, units: Units): string {
  const r = Number(toDisplay(mm, units).toFixed(units === 'in' ? 4 : 3));
  return String(Object.is(r, -0) ? 0 : r);
}

/** What a typed parameter field means: the text as shown (unchanged) → 'same' (the stored value stays exactly as
 * it is, even if the display rounds it); else the parsed value in mm, or null when it can't be read. */
export function typedParamValue(text: string, shown: string, units: Units, unitless = false): number | 'same' | null {
  if (text.trim() === shown.trim()) return 'same';
  if (unitless) { const v = Number(text); return Number.isFinite(v) && text.trim() !== '' ? v : null; }
  const v = parseLen(text, units);
  return v === null || !Number.isFinite(v) ? null : v;
}

/** The cut-list shoulder line, e.g. "cut 42.717 · shoulder-to-shoulder 41.220 · tenons 1.497" (inches at a fixed 3 dp). The shown numbers always
 * add up: cut and shoulder are each rounded to display precision (so the cut matches the length column) and the tenons
 * are their difference, i.e. the tenons' own rounding moved by at most one last digit (largest remainder; rounding each separately gave
 * 41.22 + 1.496 = 42.716 next to a 42.717 cut). A row whose cut isn't shoulder + tenons is shown as stored. */
export function cutLineText(cut: number | undefined, shoulder: number, tenons: number | undefined, units: Units): string {
  const dp = units === 'in' ? 3 : 2, q = (v: number) => { const r = Number(v.toFixed(dp)); return Object.is(r, -0) ? 0 : r; };
  const S = q(toDisplay(shoulder, units));
  const C = cut === undefined ? undefined : q(toDisplay(cut, units));
  let A = tenons === undefined ? undefined : q(toDisplay(tenons, units));
  if (C !== undefined && A !== undefined && Math.abs(cut! - (shoulder + tenons!)) < 1e-3) A = q(C - S);
  // inches at fixed precision, trailing zeros kept ('31.260', '41.220'); mm stay as the shortest exact text ('507')
  const f = (v: number) => (units === 'in' ? v.toFixed(dp) : String(v));
  return `${C !== undefined ? `cut ${f(C)} · ` : ''}shoulder-to-shoulder ${f(S)}${A !== undefined ? ` · tenons ${f(A)}` : ''}`;
}

/** inches to the nearest 1/16 as a fraction, e.g. 2362.2 mm → `93″`, 19.05 → `3/4″`, 1000 → `39 3/8″` (error ≤ 1/32 in) */
export function fmtIn16(mm: number): string {
  const n = Math.round((mm / MM_PER_IN) * 16), neg = n < 0, a = Math.abs(n);
  const w = Math.floor(a / 16);
  let f = a % 16, d = 16;
  while (f && f % 2 === 0) { f /= 2; d /= 2; }
  const s = w && f ? `${w} ${f}/${d}` : f ? `${f}/${d}` : `${w}`;
  return `${neg && a ? '-' : ''}${s}″`;
}

/**
 * Parse a typed length into mm. A plain number is in `units` — the unit the field was shown in. An explicit suffix
 * wins: "50mm", "5cm", "0.5m", "2in", 2", "1.5 in", "8ft", 8', feet and inches "8' 4 1/2\"" / "8ft 4in". Mixed
 * fractions "99 15/16" (inches when the field is in inches) and arithmetic (+ - * /: "300/2", "2*25.4mm") work.
 * The result is rounded to 1e-6 mm, so 96 in is 2438.4 exactly. Null for anything that isn't a finite number.
 */
export function parseLen(text: string, units: Units): number | null {
  let s = text.trim().toLowerCase().replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  if (!s) return null;
  const num = (t: string) => evalArith(t.trim().replace(/(\d+(?:\.\d+)?)\s+(\d+)\s*\/\s*(\d+)/g, '($1+$2/$3)'));
  const out = (v: number | null) => (v === null || !Number.isFinite(v) ? null : +v.toFixed(6));
  // feet (and inches): 8', 8ft, 8' 4", 8ft 4 1/2in, 8'-4"
  const fi = /^(.+?)\s*(?:'|ft|feet|foot)\s*-?\s*(?:(.+?)\s*(?:"|in|inch|inches)?)?$/.exec(s);
  if (fi) {
    const ft = num(fi[1]), inch = fi[2] ? num(fi[2]) : 0;
    return ft === null || inch === null ? null : out(ft * 304.8 + inch * MM_PER_IN);
  }
  let factor = units === 'in' ? MM_PER_IN : 1;
  const m = s.match(/(mm|cm|m|in|"|inch|inches)\s*$/);
  if (m) {
    factor = m[1] === 'mm' ? 1 : m[1] === 'cm' ? 10 : m[1] === 'm' ? 1000 : MM_PER_IN;
    s = s.slice(0, m.index).trim();
  }
  const v = num(s);
  return v === null ? null : out(v * factor);
}

/** Angle in degrees; accepts arithmetic and an optional trailing "°"/"deg". */
export function parseAngle(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/(°|deg)\s*$/, '');
  return evalArith(s);
}

/** Tiny safe arithmetic evaluator: numbers, + - * / and parentheses. No eval(). */
export function evalArith(src: string): number | null {
  const toks = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[()+\-*/]|\S/gi);
  if (!toks) return null;
  let i = 0;
  const peek = () => toks[i];
  const expr = (): number | null => {
    let v = term();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = toks[i++];
      const r = term();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const term = (): number | null => {
    let v = factor();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = toks[i++];
      const r = factor();
      if (r === null) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const factor = (): number | null => {
    const t = toks[i++];
    if (t === undefined) return null;
    if (t === '-') {
      const v = factor();
      return v === null ? null : -v;
    }
    if (t === '+') return factor();
    if (t === '(') {
      const v = expr();
      if (toks[i++] !== ')') return null;
      return v;
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  const v = expr();
  if (v === null || i !== toks.length || !Number.isFinite(v)) return null;
  return v;
}

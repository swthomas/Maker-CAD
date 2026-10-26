/** Tiny safe expression evaluator for feature values: numbers, parameters, + − × ÷, parentheses, unary minus. */
export function evalNum(v: number | string | undefined, params: Record<string, number>, what = 'value'): number {
  if (typeof v === 'number') return v;
  if (v === undefined || v === '') throw new Error(`${what} is empty`);
  const src = String(v);
  let i = 0;
  const ws = () => { while (src[i] === ' ') i++; };
  const fail = (m: string): never => { throw new Error(`${what}: ${m} in “${src}”`); };
  const atom = (): number => {
    ws();
    if (src[i] === '(') { i++; const x = sum(); ws(); if (src[i++] !== ')') fail('missing )'); return x; }
    if (src[i] === '-') { i++; return -atom(); }
    const num = /^\d*\.?\d+(?:e[-+]?\d+)?/i.exec(src.slice(i));
    if (num) { i += num[0].length; return parseFloat(num[0]); }
    const id = /^[A-Za-z_][\w]*/.exec(src.slice(i));
    if (id) { i += id[0].length; if (!(id[0] in params)) fail(`unknown parameter “${id[0]}”`); return params[id[0]]; }
    return fail('expected a number or parameter');
  };
  const prod = (): number => { let x = atom(); for (;;) { ws(); const c = src[i]; if (c === '*' || c === '/') { i++; const y = atom(); x = c === '*' ? x * y : x / y; } else return x; } };
  const sum = (): number => { let x = prod(); for (;;) { ws(); const c = src[i]; if (c === '+' || c === '-') { i++; const y = prod(); x = c === '+' ? x + y : x - y; } else return x; } };
  const out = sum();
  ws();
  if (i < src.length) fail(`unexpected “${src[i]}”`);
  if (!Number.isFinite(out)) fail('not a finite number');
  return out;
}

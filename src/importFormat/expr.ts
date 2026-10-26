/** Parameter expressions: + - * / ( ), unary minus, numbers, parameter names, min/max/round/floor/ceil/abs. No eval. */
import type { ParameterDef, PartDef } from './types';
import { resolveProfileShape } from './shape';

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    if ('+-*/(),'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new Error(`unexpected “${c}” at ${i + 1}`);
  }
  return out;
}

const FN: Record<string, (...a: number[]) => number> = {
  min: Math.min, max: Math.max, round: Math.round, floor: Math.floor, ceil: Math.ceil, abs: Math.abs,
};

/** Names an expression refers to (for dependency ordering). */
export function exprNames(src: string): string[] {
  return [...new Set(lex(src).filter((t, i, a) => t.t === 'id' && !(a[i + 1]?.t === 'op' && a[i + 1].v === '(')).map((t) => t.v as string))];
}

export function evalExpr(src: string, vars: (name: string) => number): number {
  const toks = lex(src);
  let k = 0;
  const peek = () => toks[k];
  const eat = (v?: string) => {
    const t = toks[k++];
    if (!t || (v && !(t.t === 'op' && t.v === v))) throw new Error(v ? `expected “${v}”` : 'unexpected end');
    return t;
  };
  const primary = (): number => {
    const t = peek();
    if (!t) throw new Error('unexpected end');
    if (t.t === 'op' && t.v === '-') { k++; return -primary(); }
    if (t.t === 'op' && t.v === '+') { k++; return primary(); }
    if (t.t === 'op' && t.v === '(') { k++; const v = sum(); eat(')'); return v; }
    if (t.t === 'num') { k++; return t.v; }
    if (t.t === 'id') {
      k++;
      if (peek()?.t === 'op' && peek()!.v === '(') {
        const f = FN[t.v];
        if (!f) throw new Error(`unknown function ${t.v}()`);
        k++;
        const args = [sum()];
        while (peek()?.t === 'op' && peek()!.v === ',') { k++; args.push(sum()); }
        eat(')');
        return f(...args);
      }
      return vars(t.v);
    }
    throw new Error(`unexpected “${t.v}”`);
  };
  const prod = (): number => {
    let v = primary();
    while (peek()?.t === 'op' && (peek()!.v === '*' || peek()!.v === '/')) {
      const op = eat().v;
      const r = primary();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const sum = (): number => {
    let v = prod();
    while (peek()?.t === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      const op = eat().v;
      const r = prod();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  if (k !== toks.length) throw new Error(`unexpected “${(toks[k] as { v: unknown }).v}”`);
  if (!Number.isFinite(v)) throw new Error('result is not a finite number');
  return v;
}

/** Resolve every parameter to a number (expressions may reference other parameters; cycles are errors). */
export function evaluateParameters(params: Record<string, ParameterDef>): Record<string, number> {
  const out: Record<string, number> = {};
  const busy = new Set<string>();
  const get = (name: string): number => {
    if (name in out) return out[name];
    const p = params[name];
    if (!p) throw new Error(`unknown parameter “${name}”`);
    if (busy.has(name)) throw new Error(`parameter cycle through “${name}”`);
    busy.add(name);
    let v: number;
    try {
      v = p.expression !== undefined ? evalExpr(p.expression, get) : p.value!;
    } catch (e) {
      throw new Error(`parameter ${name}: ${(e as Error).message}`);
    } finally {
      busy.delete(name);
    }
    out[name] = v;
    return v;
  };
  for (const n of Object.keys(params)) get(n);
  return out;
}

export function getPath(o: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Record<string, unknown>)[k] : undefined), o);
}
export function setPath(o: Record<string, unknown>, path: string, v: unknown): void {
  const ks = path.split('.');
  let cur = o;
  for (const k of ks.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[ks.at(-1)!] = v;
}

/** Field paths a part may bind (numeric fields only). */
export const BINDABLE = /^(dimensions\.(width|height|depth|diameter|length)|transform\.(position|rotation)\.[xyz]|profile\.shape\.(width|height|radius|thickness|rise|cx|cy)|profile\.shape\.holes\.\d+\.(width|height|radius|thickness|rise|cx|cy))$/;
export const BINDABLE_TEXT = 'dimensions.*, transform.position.x|y|z, transform.rotation.x|y|z, profile.shape.width|height|radius|thickness|rise|cx|cy, profile.shape.holes.<n>.(same)';

/** Apply a part's bindings with the given parameter values (returns a new part; throws a readable error). */
export function applyBindings(part: PartDef, values: Record<string, number>): PartDef {
  const out = applyPartBindings(part, values);
  return out.ext?.recess?.some((r) => r.bind) ? bindRecess(out, values) : out;
}
/** a host's inlay pockets follow their bound depth / outline (tcf recess[].bind) */
function bindRecess(part: PartDef, values: Record<string, number>): PartDef {
  const next = structuredClone(part); // resolveProfileShape may hand back the input itself
  for (const [i, r] of next.ext!.recess!.entries()) for (const [path, src] of Object.entries(r.bind ?? {})) {
    let v: number;
    try { v = evalExpr(src, (n) => { if (!(n in values)) throw new Error(`unknown parameter “${n}”`); return values[n]; }); }
    catch (e) { throw new Error(`part ${part.id} recess[${i}].${path} = “${src}”: ${(e as Error).message}`); }
    if (!(v > 0)) throw new Error(`part ${part.id} recess[${i}].${path} = “${src}” gives ${v} (must be > 0)`);
    if (path === 'depth') r.depth = v; else if (path === 'outline.width') r.outline.width = v; else if (path === 'outline.height') r.outline.height = v;
  }
  return next;
}
function applyPartBindings(part: PartDef, values: Record<string, number>): PartDef {
  if (!part.bind || !Object.keys(part.bind).length) return resolveProfileShape(part);
  const next = structuredClone(part) as unknown as Record<string, unknown>;
  for (const [path, src] of Object.entries(part.bind)) {
    if (!BINDABLE.test(path)) throw new Error(`part ${part.id}: “${path}” can't be bound (allowed: ${BINDABLE_TEXT})`);
    let v: number;
    try {
      v = evalExpr(src, (n) => { if (!(n in values)) throw new Error(`unknown parameter “${n}”`); return values[n]; });
    } catch (e) {
      throw new Error(`part ${part.id} ${path} = “${src}”: ${(e as Error).message}`);
    }
    if (path.startsWith('profile.shape') && !(part.kind === 'extrusion' && part.profile.shape)) throw new Error(`part ${part.id}: “${path}” is bound but the part has no profile.shape`);
    if (/^profile\.shape\.holes\.(\d+)\./.test(path) && !(part.kind === 'extrusion' && part.profile.shape?.holes?.[Number(path.split('.')[3])])) throw new Error(`part ${part.id}: “${path}” — no such shape hole`);
    setPath(next, path, v);
  }
  return resolveProfileShape(next as unknown as PartDef);
}

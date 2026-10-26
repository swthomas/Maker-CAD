/**
 * Gauge r9 finish fidelity on real-tab snaps (npm run snap; scripts/copper-r9-snaps.sh), all differences CIEDE2000 (ΔE00):
 *   --pair A B …   the same piece and pose in two metal finishes (rb1 brown patina vs bright copper): per part and face
 *                  orientation (the snap's ray-cast probes), the two drawn colours, ΔE00 between them, and each against
 *                  its own JSON hex; the front-lit face is each part's brightest probed face.
 *   --same S …     identical parts in one view (same look and bbox size: the dresser's six pulls): every part's median
 *                  (copper-sample's pixel ownership; --front: only its +z face, as Gauge's pull sheet) and the largest
 *                  pairwise ΔE00 (--min-px / --min-hits pass to copper-sample for small hardware).
 * Usage: npx tsx scripts/finish-compare.mts [--pair A B]… [--same S]… [--front] [--md out.md]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { de00, hexRgb, type V3 } from './lib/deltaE';
import { sample } from './copper-sample.mts';
const args = process.argv.slice(2), md = args.includes('--md') ? args[args.indexOf('--md') + 1] : null;
const meta = (name: string) => {
  const txt = readFileSync(resolve('media-dev/snaps', `${name}.txt`), 'utf8');
  let d = 0, i = 0, str = false; for (; i < txt.length; i++) { const c = txt[i]; if (str) { if (c === '\\') i++; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) break; } }
  return JSON.parse(txt.slice(0, i + 1)).meta as { probes: Record<string, Record<string, { n: number; srgb: V3; hex: string }>>; dump: { parts: { id: string; bbox: { size: V3 }; material: { hex: string } | null; drawn: { look: string | null } | null }[] } };
};
const WARM = /^(copper|copper-aged|bronze|brass)(~|$)/;
const lumOf = (p: V3) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
const hue = (p: V3) => { const [r, g, b] = p.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), dd = mx - mn; if (!dd) return 0; const h = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; return (h * 60 + 360) % 360; };
const hx = (c: V3) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
const out: string[] = [];
let worst = { pairMin: Infinity, ownMax: 0, sameMax: 0 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--pair') {
    const [A, B] = [args[i + 1], args[i + 2]]; i += 2;
    const a = meta(A), b = meta(B);
    out.push(`\n**${A} vs ${B}** (per face orientation; ΔE00 = CIEDE2000)\n`, '| part | face | n (A/B) | A drawn | A hex | ΔE00 A↔own hex | B drawn | B hex | ΔE00 B↔own hex | ΔE00 A↔B | hue A / B |', '|---|---|---|---|---|---|---|---|---|---|---|');
    const pairs: number[] = [], own: number[] = [];
    for (const p of a.dump.parts) {
      const q = b.dump.parts.find((x) => x.id === p.id);
      if (!q || !WARM.test(p.drawn?.look ?? '') || !WARM.test(q.drawn?.look ?? '')) continue;
      const fa = a.probes[p.id] ?? {}, fb = b.probes[p.id] ?? {};
      const faces = Object.keys(fa).filter((f) => fb[f] && fa[f].n >= 3 && fb[f].n >= 3);
      const lit = (fs: Record<string, { n: number; srgb: V3 }>) => faces.reduce<string | null>((best, f) => (best === null || lumOf(fs[f].srgb) > lumOf(fs[best].srgb) ? f : best), null);
      const la = lit(fa), lb = lit(fb);
      for (const f of faces) {
        const A0 = fa[f].srgb, B0 = fb[f].srgb, ha = p.material!.hex, hb = q.material!.hex;
        const dab = de00(A0, B0), da = de00(A0, ha), db = de00(B0, hb); pairs.push(dab);
        if (f === la) own.push(da); if (f === lb) own.push(db);
        out.push(`| ${p.id} | ${f}${f === la ? ' (A lit)' : ''}${f === lb ? ' (B lit)' : ''} | ${fa[f].n}/${fb[f].n} | ${fa[f].hex} | ${ha} | ${da.toFixed(1)} | ${fb[f].hex} | ${hb} | ${db.toFixed(1)} | ${dab.toFixed(1)} | ${hue(A0).toFixed(0)}° / ${hue(B0).toFixed(0)}° |`);
      }
    }
    const mn = Math.min(...pairs), mean = pairs.reduce((s, x) => s + x, 0) / (pairs.length || 1), om = Math.max(...own);
    worst.pairMin = Math.min(worst.pairMin, mn); worst.ownMax = Math.max(worst.ownMax, om);
    out.push(`\nfinish separation: ΔE00 A↔B min ${mn.toFixed(1)}, mean ${mean.toFixed(1)} over ${pairs.length} part faces; front-lit face vs its own hex: max ΔE00 ${om.toFixed(1)}`);
  } else if (args[i] === '--same') {
    const S = args[++i], m = meta(S), r = await sample(S), face = args.includes('--front');
    const groups = new Map<string, { id: string; med: V3; n: number }[]>();
    for (const p of r.parts) { const d = m.dump.parts.find((x) => x.id === p.part)!; const k = `${p.look}|${d.bbox.size.map((v) => v.toFixed(0)).join('×')}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(face && p.front ? { id: p.part, med: p.front.med, n: p.front.n } : { id: p.part, med: p.med, n: p.n }); }
    for (const [k, g] of groups) {
      if (g.length < 2) continue;
      let mx = 0, at = ''; for (const x of g) for (const y of g) { const e = de00(x.med, y.med); if (e > mx) { mx = e; at = `${x.id}↔${y.id}`; } }
      worst.sameMax = Math.max(worst.sameMax, mx);
      const hexJ = m.dump.parts.find((x) => x.id === g[0].id)!.material!.hex;
      out.push(`\n**${S}: ${g.length} identical parts${face ? ', front (+z) faces' : ''}** (${k}; JSON ${hexJ}, hue ${hue(hexRgb(hexJ)).toFixed(0)}°; ΔE00 = CIEDE2000)\n`, '| part | px | median | hue | ΔE00 to JSON hex |', '|---|---|---|---|---|');
      for (const x of g) out.push(`| ${x.id} | ${x.n} | ${hx(x.med)} | ${hue(x.med).toFixed(0)}° | ${de00(x.med, hexJ).toFixed(1)} |`);
      out.push(`\nlargest pairwise ΔE00 between identical parts: ${mx.toFixed(1)} (${at})`);
    }
  }
}
out.push(`\nsummary: finish pair min ΔE00 ${worst.pairMin === Infinity ? '—' : worst.pairMin.toFixed(1)} · front-lit vs own hex max ΔE00 ${worst.ownMax.toFixed(1)} · identical parts max ΔE00 ${worst.sameMax.toFixed(1)}`);
console.log(out.join('\n'));
if (md) writeFileSync(md, out.join('\n') + '\n');

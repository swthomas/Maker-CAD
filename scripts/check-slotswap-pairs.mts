/** Manual: every Bench slotSwap off/on pair under tcf-site/tmp/phase1b (read-only) — setAccent off/on vs Bench's own export. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { initCSGNode } from '../src/csgNode';
import { readImport } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
await initCSGNode();
const T = '/workspace/tcf-site/tmp/phase1b/toggle', S = '/workspace/tcf-site/tmp/phase1b/sweep';
const load = (f: string) => { const r = readImport(readFileSync(f, 'utf8')); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return sd; };
const sig = (p: any) => `${p.materialId} ${JSON.stringify(p.dimensions, (_k, v) => (typeof v === 'number' ? Math.round(v * 2) / 2 : v))}`;
const map = (sd: SketchDoc) => new Map((sd.state.parts as any[]).map((p) => [p.id, sig(p)]));
const diff = (a: Map<string, string>, b: Map<string, string>, only?: string[]) => { const out: string[] = []; for (const id of new Set([...a.keys(), ...b.keys()])) { if (only && !only.includes(id)) continue; if (a.get(id) !== b.get(id)) out.push(`${id}: mc ${a.get(id) ?? '—'} | bench ${b.get(id) ?? '—'}`); } return out; };
let pairs = 0, bad = 0, allBad = 0;
for (const f of readdirSync(T).filter((x) => x.endsWith('.tcf.json') && !x.includes('--off-all'))) {
  const [base, feat] = f.replace('.tcf.json', '').split('--off-');
  const j = JSON.parse(readFileSync(`${T}/${f}`, 'utf8'));
  const ft = (j.tcf?.features ?? []).find((x: any) => x.id === feat);
  if (!ft?.slotSwap || !existsSync(`${S}/${base}.tcf.json`)) continue;
  pairs++;
  const swapParts: string[] = ft.slotSwap.parts;
  const on = load(`${S}/${base}.tcf.json`), off = load(`${T}/${f}`);
  const benchOn = map(on), benchOff = map(off);
  const e1 = on.setAccent(feat, false); const d1 = diff(map(on), benchOff, swapParts), a1 = diff(map(on), benchOff);
  const e2 = off.setAccent(feat, true); const d2 = diff(map(off), benchOn, swapParts), a2 = diff(map(off), benchOn);
  const okk = !e1 && !e2 && !d1.length && !d2.length;
  if (!okk) bad++; if (a1.length || a2.length) allBad++;
  console.log(`${okk ? 'ok  ' : 'FAIL'} ${base} ${feat} (${swapParts.length} swapped parts ${ft.slotSwap.slot}↔${ft.slotSwap.offSlot}) off:${d1.length} on:${d2.length} | whole piece off:${a1.length} on:${a2.length}${e1 || e2 ? ` err ${e1 ?? ''} ${e2 ?? ''}` : ''}`);
  for (const l of [...d1, ...d2].slice(0, 3)) console.log('     ', l);
  if (!d1.length && !d2.length) for (const l of [...a1, ...a2].slice(0, 2)) console.log('      (other)', l);
}
console.log(`\n${pairs} slotSwap off/on pairs: ${pairs - bad} match on swapped parts, ${pairs - allBad} match on every part`);
// every single-feature toggle file (offState / onState / createdRecess, not only slotSwap): whole piece, both directions
let all = 0, allOk = 0; const fails: string[] = [];
const recessSig = (sd: SketchDoc) => JSON.stringify((sd.state.parts as any[]).filter((p) => p.ext?.recess?.length).map((p) => [p.id, p.ext.recess.map((r: any) => [r.inlay, r.face, Math.round(r.depth * 2) / 2, Math.round(r.outline.width * 2) / 2, Math.round(r.outline.height * 2) / 2])]).sort());
for (const f of readdirSync(T).filter((x) => x.endsWith('.tcf.json') && !x.includes('--off-all'))) {
  const [base, feat] = f.replace('.tcf.json', '').split('--off-');
  if (!existsSync(`${S}/${base}.tcf.json`)) continue;
  all++;
  const on = load(`${S}/${base}.tcf.json`), off = load(`${T}/${f}`);
  const benchOn = map(on), benchOff = map(off), rOn = recessSig(on), rOff = recessSig(off);
  const e1 = on.setAccent(feat, false), a1 = diff(map(on), benchOff), q1 = recessSig(on) === rOff;
  const e2 = off.setAccent(feat, true), a2 = diff(map(off), benchOn), q2 = recessSig(off) === rOn;
  if (!e1 && !e2 && !a1.length && !a2.length && q1 && q2) allOk++; else fails.push(`${base} ${feat}: off ${a1.length} on ${a2.length}${q1 && q2 ? '' : ' recess differs'}${e1 || e2 ? ` err ${e1 ?? ''} ${e2 ?? ''}` : ''} ${[...a1, ...a2][0] ?? ''}`);
}
for (const l of fails.slice(0, 12)) console.log('FAIL', l);
console.log(`${all} single-feature off/on pairs (all feature types): ${allOk} match on every part (kind, slot, position, dimensions) and recess`);

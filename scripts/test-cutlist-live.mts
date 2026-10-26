// Cut list follows parameter edits: the panel's rows (cutListOf) must match the exported cut list.
import { readFileSync } from 'node:fs';
import { initCSGNode } from '../src/csgNode';
import { readImport, toImportFile, cutListOf } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
await initCSGNode();
let fail = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fail++; };
const t = readFileSync(new URL('./fixtures/design-json/cutlist-live/lounge-mission-walnut.tcf.json', import.meta.url), 'utf8');
const r = readImport(t); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
const panel = () => cutListOf(sd.state.parts as any, (sd.state.piece as any).ext, (sd.state.piece as any).materials);
const len = (rows: any[], part: string) => rows.find((c) => c.parts.includes(part))?.finished?.length;
// piece type: Bench's 1.0 header says category 'other', tcf.design.piece says 'sofa' — the reader takes the design's type
ok((r.piece as any).meta.category === 'sofa', `piece type from tcf.design.piece when the 1.0 category is 'other' (${(r.piece as any).meta.category})`);
{ const j = JSON.parse(t); j.piece.category = 'seating'; const k = readImport(JSON.stringify(j)); ok((k.piece as any).meta.category === 'seating', `…an explicit 1.0 category other than 'other' is kept (${(k.piece as any).meta.category})`);
  delete j.piece.category; const m = readImport(JSON.stringify(j)); ok((m.piece as any).meta.category === 'sofa', `…and a missing one is filled (${(m.piece as any).meta.category})`); }
ok(len(panel(), 'rail-front') === 2286, `before edit: front rail 2286 (got ${len(panel(), 'rail-front')})`);
ok(panel()[0] === (sd.state.piece as any).ext.cutList[0], 'unedited rows are the source rows unchanged');
sd.setParameter('width', 2462);
const ex: any = toImportFile(sd.state.parts ?? [], sd.state.piece, {});
const exLen = (id: string) => ex.tcf.manufacturing.cutList.find((c: any) => c.id === id)?.finished?.lengthMm;
ok(len(panel(), 'rail-front') === 2386, `after width +100 (typed 2462, exact — no snap to 2460): panel front rail 2386 (got ${len(panel(), 'rail-front')})`);
ok(len(panel(), 'crest-rail') === exLen('cl-crest-rail'), `panel crest rail matches export (${len(panel(), 'crest-rail')} vs ${exLen('cl-crest-rail')})`);
ok(len(panel(), 'rail-front') === exLen('cl-rail'), `panel front rail matches export (${exLen('cl-rail')})`);
ok(panel().filter((c) => c.edit).every((c) => c.edit!.state === 'resized') && ex.tcf.manufacturing.status === 'current', `a size-only edit: changed rows are “resized · current”, the export's cut list is current (${ex.tcf.manufacturing.status})`);

// multi-piece rows (tcf fabricatedAs): the dining table's mitred top frame is cut from long and end border pieces, the
// substrate from two laminated 15 mm sheets. Their sizes follow the part's dimension of the SAME VALUE, not the same rank
// (the end border's 915 mm length is the frame's 915 mm width; its 100 mm width is no dimension of the part).
{
  const t2 = readFileSync(new URL('./fixtures/design-json/bench-draft/dining-table-stone.tcf.json', import.meta.url), 'utf8');
  const r2 = readImport(t2); const d2 = new SketchDoc(); d2.load({ ...emptyDocument(), parts: r2.parts, piece: r2.piece });
  const rows2 = () => cutListOf(d2.state.parts as any, (d2.state.piece as any).ext, (d2.state.piece as any).materials);
  const srcIds: string[] = JSON.parse(t2).tcf.manufacturing.cutList.map((c: any) => c.id);
  const row = (id: string) => rows2()[srcIds.indexOf(id)];
  const agree = (e: any) => srcIds.every((id, i) => { const p = rows2()[i].finished, q = (e.tcf.manufacturing.cutList as any[]).find((c) => c.id === id)?.finished; return !p || !q || (Math.abs(p.length - q.lengthMm) < 1e-6 && Math.abs(p.width - q.widthMm) < 1e-6 && Math.abs(p.thickness - q.thicknessMm) < 1e-6); });
  const editPart = (id: string, f: (p: any) => void) => { const parts = structuredClone(d2.state.parts) as any[]; f(parts.find((p) => p.id === id)); d2.load({ ...(d2.state as any), parts }); };
  ok(row('cl-border-long')?.fabricated === true && row('cl-border-end')?.fabricated === true && row('cl-substrate')?.fabricated === true && !row('cl-legs')?.fabricated, 'import marks the fabricatedAs rows (border long / end, substrate) as multi-piece');
  // the frame 40 mm wider across the table (its 915 mm outline extent → 955)
  editPart('top-frame', (p) => { const ys = p.profile.outer.map((q: number[]) => q[1]), xs = p.profile.outer.map((q: number[]) => q[0]); const ax = Math.max(...xs) - Math.min(...xs) === 915 ? 0 : 1; const sc = 955 / 915; const sh = (pts: number[][]) => pts.map((q) => { const r = [...q]; r[ax] *= sc; return r; }); p.profile.outer = sh(p.profile.outer); if (p.profile.holes) p.profile.holes = p.profile.holes.map(sh); delete p.profile.shape; void ys; });
  const e1: any = toImportFile(d2.state.parts ?? [], d2.state.piece, {});
  const bl = row('cl-border-long').finished!, be = row('cl-border-end').finished!;
  ok(be.length === 955 && be.width === 100 && be.thickness === 38 && bl.length === 1830 && bl.width === 100, `frame 915 → 955 wide: end border ${be.length} × ${be.width} × ${be.thickness}, long border ${bl.length} × ${bl.width} — matched by value (a rank shift would have made both borders 140 wide)`);
  ok(agree(e1), `…every panel row equals the exported row (${srcIds.length} rows)`);
  ok(row('cl-border-end').edit?.state === 'resized' && e1.tcf.manufacturing.status === 'current', `…size-only: panel “resized · current”, export cut list ${e1.tcf.manufacturing.status}`);
  // the substrate 6 mm thicker: its rows are 15 mm sheets (no dimension of the 30 mm part) — the row can't follow
  editPart('top-substrate', (p) => { p.dimensions.height = 36; });
  const e2: any = toImportFile(d2.state.parts ?? [], d2.state.piece, {});
  ok(row('cl-substrate').edit?.state === 'stale' && row('cl-substrate').finished!.thickness === 15 && e2.tcf.manufacturing.status === 'stale' && agree(e2), `substrate 30 → 36 thick: panel “stale” with the imported 15 mm sheets kept, export cut list ${e2.tcf.manufacturing.status}, rows still agree`);
}
{
  // the shared rule itself (model.cutRowShift, used by the panel and the export)
  const { cutRowShift } = await import('../src/importFormat/model');
  const b = [[1830, 915, 38]], a = [[1830, 955, 38]];
  const end = cutRowShift([915, 100, 38], b, a, { fabricated: true }), rank = cutRowShift([915, 100, 38], b, a, {});
  ok(end!.delta.join() === '40,0,0' && end!.tracked.sort().join() === '1,2' && rank!.delta.join() === '0,40,0', `cutRowShift: value matching (+40 on the 915 length) vs rank (+40 on the 100 width) — ${end!.delta} / ${rank!.delta}`);
  ok(cutRowShift([500, 50, 20], [[500, 50, 20], [500, 50, 20]], [[520, 50, 20], [500, 50, 20]], {}) === null, 'cutRowShift: parts of one row that changed differently → null (stale)');
  ok(cutRowShift([600, 400, 80], [[600, 400, 60]], [[620, 410, 70]], { upholstery: true })!.delta.join() === '20,10,0', 'cutRowShift: upholstery keeps its own thickness');
}
// Gauge r9 item 7: the inch shoulder lines add up (9 of 43 didn't: 'cut 42.717 · 41.22 · 1.496' = 42.716)
{
  const { cutLineText, fmtLen } = await import('../src/units');
  const nums = (t: string) => { const m = /^(?:cut (\S+) · )?shoulder-to-shoulder (\S+)(?: · tenons (\S+))?$/.exec(t); return m ? m.slice(1).map((x) => (x === undefined ? undefined : Number(x))) : null; };
  const check = (cut: number, sh: number, te: number, u: 'mm' | 'in') => {
    const txt = cutLineText(cut, sh, te, u), n = nums(txt), unit = u === 'in' ? 0.001 : 0.01, k = u === 'in' ? 25.4 : 1;
    if (!n) return `${txt}: unreadable`;
    const [C, S, A] = n as number[];
    if (Math.abs(S + A - C) > unit / 1000) return `${txt}: ${S} + ${A} ≠ ${C}`;
    if (String(C) !== fmtLen(cut, u) || String(S) !== fmtLen(sh, u)) return `${txt}: cut/shoulder not the length column's rounding (${fmtLen(cut, u)}, ${fmtLen(sh, u)})`;
    if (Math.abs(C - cut / k) > unit / 2 + 1e-9) return `${txt}: cut more than half a unit from ${cut / k}`;
    if (Math.abs(A - te / k) > unit + 1e-9) return `${txt}: tenons more than a unit from ${te / k}`;
    // largest-remainder style: the tenon figure is its own rounding moved by at most one last digit so the line sums
    if (Math.abs(A - Number((te / k).toFixed(u === 'in' ? 3 : 2))) > unit + 1e-9) return `${txt}: tenons more than one last digit from its own rounding ${(te / k).toFixed(3)}`;
    return null;
  };
  const rows: [number, number, number][] = [];
  for (const f of ['qa-rb1-r5', 'coffee-table-rounded-stone.shape', 'dining-table-stone', 'dining-chair']) {
    const j = JSON.parse(readFileSync(new URL(`./fixtures/design-json/bench-r5/${f}.tcf.json`, import.meta.url), 'utf8'));
    for (const c of j.tcf?.manufacturing?.cutList ?? []) if (typeof c.shoulderLengthMm === 'number' && typeof c.tenonAllowanceMm === 'number' && typeof c.finished?.lengthMm === 'number') rows.push([c.finished.lengthMm, c.shoulderLengthMm, c.tenonAllowanceMm]);
  }
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 4000; i++) { const sh = +(200 + rnd() * 1800).toFixed(3), te = +(rnd() * 80).toFixed(3); rows.push([+(sh + te).toFixed(3), sh, te]); }
  rows.push([1085.007, 1046.998, 38.009]);
  const bad = (['in', 'mm'] as const).flatMap((u) => rows.map(([c, s2, t2]) => check(c, s2, t2, u)).filter(Boolean));
  const naive = rows.filter(([c, s2, t2]) => Math.abs(Number(fmtLen(s2, 'in')) + Number(fmtLen(t2, 'in')) - Number(fmtLen(c, 'in'))) > 1e-6).length;
  ok(rows.length > 4000 && bad.length === 0, `cut lines add up in inches and mm on ${rows.length} rows (${rows.length - 4001} fixture rows + 4001 swept); rounding each separately would miss ${naive} inch rows${bad.length ? ` — ${bad.slice(0, 3).join(' | ')}` : ''}`);
  ok(cutLineText(1085.007, 1046.998, 38.009, 'in') === 'cut 42.717 · shoulder-to-shoulder 41.220 · tenons 1.497', `a Gauge-style row (42.717 cut, separately rounded 41.22 + 1.496): “${cutLineText(1085.007, 1046.998, 38.009, 'in')}”`);
  // Gauge r11: inches keep trailing zeros at the fixed 3 dp
  { const t = cutLineText(31.26 * 25.4 + 38, 31.26 * 25.4, 38, 'in'), all = [...cutLineText(1085.007, 1046.998, 38.009, 'in').matchAll(/\d+\.\d+/g)].map((m) => m[0]);
    ok(/shoulder-to-shoulder 31\.260 · tenons 1\.496/.test(t) && all.every((x) => /\.\d{3}$/.test(x)), `inch figures keep 3 dp with trailing zeros: “${t}”`); }
  { let bad = 0; for (let i = 0; i < 2000; i++) { const sh = 200 + Math.random() * 1500, te = Math.random() * 80, t = cutLineText(sh + te, sh, te, 'in'); if (![...t.matchAll(/[\d.]+(?= |$)/g)].every((m) => /^\d+\.\d{3}$/.test(m[0]))) bad++; } ok(!bad, `2000 random inch rows: every figure has exactly 3 decimals (${bad} bad)`); }
  ok(cutLineText(794, 756, 38, 'mm') === 'cut 794 · shoulder-to-shoulder 756 · tenons 38' && cutLineText(undefined, 756, undefined, 'mm') === 'shoulder-to-shoulder 756', 'mm wording unchanged (cut 794 · shoulder-to-shoulder 756 · tenons 38)');
}
console.log(fail ? `${fail} failed` : 'cut list live: all ok');
process.exit(fail ? 1 : 0);

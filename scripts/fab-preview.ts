/**
 * media/fab-preview.png: every flat recliner DXF in media/fab/recliner/metal, parsed back with dxf-parser and plotted
 * from the parsed entities (not from the in-memory model), 1:1 scale relative to each other, with part names.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import DxfParser from 'dxf-parser';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
const dir = process.argv[2] ?? `${media}/fab/recliner/metal`;
const outPng = process.argv[3] ?? `${media}/fab-preview.png`;
type Pt = { x: number; y: number };
type Ent = { type: string; vertices?: Pt[]; center?: Pt; radius?: number; layer?: string };
const files = readdirSync(dir).filter((f) => f.endsWith('.dxf')).sort();
const parts = files.map((f) => {
  const dxf = new DxfParser().parseSync(readFileSync(`${dir}/${f}`, 'utf8')) as unknown as { entities: Ent[]; header: Record<string, unknown> };
  const pts: Pt[] = [];
  for (const e of dxf.entities) {
    if (e.vertices) pts.push(...e.vertices);
    if (e.center && e.radius) pts.push({ x: e.center.x - e.radius, y: e.center.y - e.radius }, { x: e.center.x + e.radius, y: e.center.y + e.radius });
  }
  const x0 = Math.min(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), x1 = Math.max(...pts.map((p) => p.x)), y1 = Math.max(...pts.map((p) => p.y));
  const m = /^(.*?)_(.*?)_([\d.]+)mm_qty(\d+)\.dxf$/.exec(f);
  return { f, ents: dxf.entities, x0, y0, w: x1 - x0, h: y1 - y0, label: m ? `${m[1]} · ${m[2]} ${m[3]} mm · qty ${m[4]}` : f, ins: dxf.header['$INSUNITS'] };
});
// Shelf packing at a common scale.
const W = 1800, S = 1.55, pad = 26, labelH = 34;
let x = pad, y = 90, rowH = 0;
const placed = parts.sort((a, b) => b.h - a.h).map((p) => {
  const w = Math.max(p.w * S, p.label.length * 7.9, 150), h = p.h * S + labelH;
  if (x + w > W - pad) { x = pad; y += rowH + pad; rowH = 0; }
  const at = { ...p, px: x, py: y };
  x += w + pad; rowH = Math.max(rowH, h);
  return at;
});
const H = y + rowH + pad + 40;
const f2 = (n: number) => n.toFixed(1);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="DejaVu Sans, sans-serif">
<rect width="${W}" height="${H}" fill="#101317"/>
<text x="${W / 2}" y="34" text-anchor="middle" fill="#f0e2c4" font-size="22">Recliner flat steel parts — ${files.length} DXFs parsed back with dxf-parser (layer CUT, mm), common scale</text>
<text x="${W / 2}" y="62" text-anchor="middle" fill="#aeb8c4" font-size="15">${dir.replace(/^.*media\//, 'media/')} · outer profile = orange · holes = blue · 100 mm bar bottom-left</text>`;
for (const p of placed) {
  const X = (v: number) => p.px + (v - p.x0) * S, Y = (v: number) => p.py + labelH + (p.h - (v - p.y0)) * S;
  svg += `<text x="${p.px}" y="${p.py + 14}" fill="#e8edf2" font-size="14">${p.label.replace(/&/g, '&amp;')}</text>`;
  svg += `<text x="${p.px}" y="${p.py + 29}" fill="#7d8896" font-size="12">${f2(p.w)} × ${f2(p.h)} mm · ${p.ents.length} entities · $INSUNITS ${p.ins}</text>`;
  p.ents.forEach((e, i) => {
    const col = i === 0 ? '#ffb45a' : '#6fb7ff';
    if (e.type === 'CIRCLE') svg += `<circle cx="${X(e.center!.x)}" cy="${Y(e.center!.y)}" r="${e.radius! * S}" fill="none" stroke="${col}" stroke-width="1.3"/>`;
    else if (e.vertices) svg += `<polygon points="${e.vertices.map((v) => `${X(v.x).toFixed(2)},${Y(v.y).toFixed(2)}`).join(' ')}" fill="${i === 0 ? '#2a2216' : 'none'}" stroke="${col}" stroke-width="1.3"/>`;
  });
}
svg += `<line x1="${pad}" y1="${H - 24}" x2="${pad + 100 * S}" y2="${H - 24}" stroke="#e8edf2" stroke-width="2"/><text x="${pad + 100 * S + 8}" y="${H - 19}" fill="#e8edf2" font-size="13">100 mm</text></svg>`;
writeFileSync('/tmp/fab-preview.svg', svg);
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', '/tmp/fab-preview.svg', '-frames:v', '1', outPng]);
if (r.status !== 0) throw new Error(String(r.stderr));
console.log(`fab preview → ${outPng} (${files.length} DXFs, ${W}×${Math.round(H)} px)`);

/** Plots media/sample-sketch.dxf as parsed by dxf-parser (not from the in-memory sketch), with dimensions → media/review-dxf-preview.png */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import DxfParser from 'dxf-parser';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
type Pt = { x: number; y: number };
type Ent = { type: string; vertices?: Pt[]; center?: Pt; radius?: number; shape?: boolean };
const text = readFileSync(`${media}/sample-sketch.dxf`, 'utf8');
const dxf = new DxfParser().parseSync(text) as unknown as { header: Record<string, unknown>; entities: Ent[] };
const counts: Record<string, number> = {};
for (const e of dxf.entities) counts[e.type] = (counts[e.type] ?? 0) + 1;

const W = 1400, H = 960, S = 3.4; // px per mm
const ox = 200, oy = 830; // screen position of DXF origin
const X = (x: number) => ox + x * S, Y = (y: number) => oy - y * S;
const f = (n: number) => String(Math.round(n * 100) / 100);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="DejaVu Sans, sans-serif">
<rect width="${W}" height="${H}" fill="#101317"/>
<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#ffcf6b"/></marker>
<pattern id="g" width="${10 * S}" height="${10 * S}" patternUnits="userSpaceOnUse" x="${ox}" y="${oy}"><path d="M ${10 * S} 0 L 0 0 0 ${10 * S}" fill="none" stroke="#1a2028" stroke-width="1"/></pattern></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
<line x1="0" y1="${oy}" x2="${W}" y2="${oy}" stroke="#7a3a3a" stroke-width="1"/><line x1="${ox}" y1="0" x2="${ox}" y2="${H}" stroke="#3a7a4a" stroke-width="1"/>
<text x="${ox + 6}" y="${oy + 18}" fill="#7d8896" font-size="13">0,0</text>`;
const dim = (x1: number, y1: number, x2: number, y2: number, off: number, label: string, vertical = false) => {
  // linear dimension with extension lines (screen coords)
  if (!vertical) {
    const y = y1 + off;
    svg += `<line x1="${x1}" y1="${y1}" x2="${x1}" y2="${y + 6 * Math.sign(off)}" stroke="#8a7a55" stroke-width="1"/><line x1="${x2}" y1="${y2}" x2="${x2}" y2="${y + 6 * Math.sign(off)}" stroke="#8a7a55" stroke-width="1"/>`;
    svg += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#ffcf6b" stroke-width="1.4" marker-start="url(#a)" marker-end="url(#a)"/>`;
    svg += `<rect x="${(x1 + x2) / 2 - label.length * 4.6 - 6}" y="${y - 22}" width="${label.length * 9.2 + 12}" height="20" fill="#101317"/><text x="${(x1 + x2) / 2}" y="${y - 7}" text-anchor="middle" fill="#ffe2a8" font-size="15">${label}</text>`;
  } else {
    const x = x1 + off;
    svg += `<line x1="${x1}" y1="${y1}" x2="${x + 6 * Math.sign(off)}" y2="${y1}" stroke="#8a7a55" stroke-width="1"/><line x1="${x2}" y1="${y2}" x2="${x + 6 * Math.sign(off)}" y2="${y2}" stroke="#8a7a55" stroke-width="1"/>`;
    svg += `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#ffcf6b" stroke-width="1.4" marker-start="url(#a)" marker-end="url(#a)"/>`;
    svg += `<text x="${x - 10}" y="${(y1 + y2) / 2}" text-anchor="middle" fill="#ffe2a8" font-size="15" transform="rotate(-90 ${x - 10} ${(y1 + y2) / 2})">${label}</text>`;
  }
};
const polys = dxf.entities.filter((e) => e.type === 'POLYLINE' || e.type === 'LWPOLYLINE');
const lines = dxf.entities.filter((e) => e.type === 'LINE');
const circles = dxf.entities.filter((e) => e.type === 'CIRCLE');
for (const p of polys) {
  const v = p.vertices!;
  svg += `<path d="M ${v.map((q) => `${X(q.x)} ${Y(q.y)}`).join(' L ')} ${p.shape ? 'Z' : ''}" fill="rgba(143,197,154,0.08)" stroke="#cfd8e3" stroke-width="2"/>`;
}
for (const l of lines) {
  const [a, b] = l.vertices!;
  svg += `<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke="#5fb3ff" stroke-width="2"/>`;
}
for (const c of circles) svg += `<circle cx="${X(c.center!.x)}" cy="${Y(c.center!.y)}" r="${c.radius! * S}" fill="none" stroke="#f2b45a" stroke-width="2"/>`;

// Dimensions read back from the parsed entities.
const bb = (v: Pt[]) => ({ x0: Math.min(...v.map((q) => q.x)), x1: Math.max(...v.map((q) => q.x)), y0: Math.min(...v.map((q) => q.y)), y1: Math.max(...v.map((q) => q.y)) });
const sorted = [...polys].sort((a, b) => { const A = bb(a.vertices!), B = bb(b.vertices!); return (B.x1 - B.x0) * (B.y1 - B.y0) - (A.x1 - A.x0) * (A.y1 - A.y0); });
const board = bb(sorted[0].vertices!);
dim(X(board.x0), Y(board.y0), X(board.x1), Y(board.y0), 60, `${f(board.x1 - board.x0)} mm`);
dim(X(board.x0), Y(board.y1), X(board.x0), Y(board.y0), -60, `${f(board.y1 - board.y0)} mm`, true);
if (sorted[1]) {
  const s = bb(sorted[1].vertices!);
  dim(X(s.x0), Y(s.y1), X(s.x1), Y(s.y1), -34, `slot ${f(s.x1 - s.x0)} × ${f(s.y1 - s.y0)}`);
}
const holes = circles.filter((c) => c.radius! < 10);
const h0 = holes.reduce((a, b) => (a.center!.x + a.center!.y <= b.center!.x + b.center!.y ? a : b));
const h1 = holes.reduce((a, b) => (a.center!.x - a.center!.y >= b.center!.x - b.center!.y ? a : b));
dim(X(h0.center!.x), Y(h0.center!.y), X(h1.center!.x), Y(h1.center!.y), 28, `${f(h1.center!.x - h0.center!.x)} c/c`);
const lbl = (x: number, y: number, t: string, anchor = 'start') => (svg += `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#ffe2a8" font-size="14">${t}</text>`);
lbl(X(h0.center!.x) + 16, Y(h0.center!.y) - 14, `${holes.length}× Ø${f(h0.radius! * 2)}`);
const big = circles.find((c) => c.radius! >= 10)!;
lbl(X(big.center!.x) + big.radius! * S + 8, Y(big.center!.y) + 5, `Ø${f(big.radius! * 2)} @ (${f(big.center!.x)}, ${f(big.center!.y)})`);
for (const l of lines) {
  const [a, b] = l.vertices!;
  const len = Math.hypot(b.x - a.x, b.y - a.y), ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  lbl((X(a.x) + X(b.x)) / 2 + 8, (Y(a.y) + Y(b.y)) / 2 - 8, `LINE ${f(len)} ∠${f(ang)}°`);
}
svg += `<rect x="0" y="0" width="${W}" height="70" fill="#0b0d10" opacity="0.9"/>
<text x="${W / 2}" y="30" text-anchor="middle" fill="#f0e2c4" font-size="20">media/sample-sketch.dxf — parsed with dxf-parser, plotted from the parsed entities</text>
<text x="${W / 2}" y="56" text-anchor="middle" fill="#aeb8c4" font-size="15">$ACADVER ${dxf.header['$ACADVER']} · $INSUNITS ${dxf.header['$INSUNITS']} (mm) · ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')} · grid 10 mm</text>
</svg>`;
const tmpSvg = join(mkdtempSync(join(tmpdir(), 'dxf-prev-')), 'dxf-preview.svg');
writeFileSync(tmpSvg, svg);
const out = `${media}/review-dxf-preview.png`;
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmpSvg, '-frames:v', '1', out]);
if (r.status !== 0) throw new Error(String(r.stderr));
console.log(`dxf preview: ${out} · ${JSON.stringify(counts)}`);

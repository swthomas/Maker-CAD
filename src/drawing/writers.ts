/** Writers for a composed page: SVG (on-screen workspace), PDF (vector, one page per sheet, Helvetica) and DXF R12
 * (mm; layers VISIBLE / HIDDEN (DASHED) / CENTER / HATCH / DIM / TEXT / TITLE / BORDER / BOM). */
import type { Item, Page } from './sheet';
import { textWidth } from './textWidth';
export { textWidth };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const COLOR: Record<string, string> = { hidden: '#1d2733', center: '#2b5d8a', hatch: '#555', dim: '#0d4f8b', text: '#111', title: '#111', border: '#111', visible: '#111', bom: '#111' };

export function pageToSVG(p: Page, opts: { highlight?: string } = {}): string {
  const H = p.h, out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w} ${p.h}" width="${p.w}mm" height="${p.h}mm" data-sheet="${esc(p.name)}">`, `<rect x="0" y="0" width="${p.w}" height="${p.h}" fill="#fff"/>`];
  for (const it of p.items) {
    if (it.t === 'line') {
      const pts: string[] = [];
      for (let i = 0; i < it.pts.length; i += 2) pts.push(`${+it.pts[i].toFixed(3)},${+(H - it.pts[i + 1]).toFixed(3)}`);
      out.push(`<polyline class="l-${it.layer}" points="${pts.join(' ')}" fill="none" stroke="${COLOR[it.layer]}" stroke-width="${it.w}"${it.dash ? ` stroke-dasharray="${it.dash.join(' ')}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>`);
    } else if (it.t === 'fill') {
      const pts: string[] = [];
      for (let i = 0; i < it.pts.length; i += 2) pts.push(`${+it.pts[i].toFixed(3)},${+(H - it.pts[i + 1]).toFixed(3)}`);
      out.push(`<polygon class="f-${it.layer}" points="${pts.join(' ')}" fill="${COLOR[it.layer]}"/>`);
    } else {
      const x = +it.x.toFixed(3), y = +(H - it.y).toFixed(3);
      out.push(`<text class="t-${it.layer}" x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${it.h * 1.38}" text-anchor="${it.anchor}"${it.bold ? ' font-weight="bold"' : ''}${it.rot ? ` transform="rotate(${-it.rot} ${x} ${y})"` : ''} fill="${COLOR[it.layer]}">${esc(it.s)}</text>`);
    }
  }
  if (opts.highlight) out.push(opts.highlight);
  out.push('</svg>');
  return out.join('\n');
}

// ——— PDF ———
const PT = 72 / 25.4;
/** WinAnsi bytes for Helvetica (Latin-1 range covers Ø ° × ±; anything else becomes ?). */
function winAnsi(s: string): string {
  let o = '';
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (ch === '—' || ch === '–') c = 0x96; else if (ch === '·') c = 0xb7; else if (ch === '↧') { o += 'DP'; continue; } else if (ch === '⌴') { o += 'CBORE'; continue; } else if (ch === '⌵') { o += 'CSK'; continue; } else if (c > 0xff) c = 0x3f;
    const b = String.fromCharCode(c);
    o += b === '(' || b === ')' || b === '\\' ? `\\${b}` : b;
  }
  return o;
}
function pdfOps(p: Page): string {
  const ops: string[] = ['1 J 1 j'];
  const f = (v: number) => (v * PT).toFixed(2);
  for (const it of p.items) {
    if (it.t === 'line') {
      ops.push(`${(it.w * PT).toFixed(2)} w`, it.dash ? `[${it.dash.map((d) => (d * PT).toFixed(2)).join(' ')}] 0 d` : '[] 0 d', it.layer === 'center' ? '0.17 0.36 0.54 RG' : it.layer === 'dim' ? '0.05 0.31 0.55 RG' : it.layer === 'hatch' ? '0.33 0.33 0.33 RG' : '0 0 0 RG');
      const seg: string[] = [];
      for (let i = 0; i < it.pts.length; i += 2) seg.push(`${f(it.pts[i])} ${f(it.pts[i + 1])} ${i ? 'l' : 'm'}`);
      ops.push(seg.join(' ') + ' S');
    } else if (it.t === 'fill') {
      const seg: string[] = [];
      for (let i = 0; i < it.pts.length; i += 2) seg.push(`${f(it.pts[i])} ${f(it.pts[i + 1])} ${i ? 'l' : 'm'}`);
      ops.push(it.layer === 'dim' ? '0.05 0.31 0.55 rg' : '0 0 0 rg', seg.join(' ') + ' h f');
    } else {
      const size = it.h * 1.38 * PT, w = textWidth(it.s, it.h, it.bold) * PT, dx = it.anchor === 'middle' ? -w / 2 : it.anchor === 'end' ? -w : 0;
      const a = ((it.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      const x = it.x * PT + dx * c, y = it.y * PT + dx * s;
      ops.push(it.layer === 'dim' ? '0.05 0.31 0.55 rg' : '0 0 0 rg', `BT /${it.bold ? 'F2' : 'F1'} ${size.toFixed(2)} Tf ${c.toFixed(5)} ${s.toFixed(5)} ${(-s).toFixed(5)} ${c.toFixed(5)} ${x.toFixed(2)} ${y.toFixed(2)} Tm (${winAnsi(it.s)}) Tj ET`);
    }
  }
  return ops.join('\n');
}
/** Multi-page vector PDF (one page per sheet), as a latin-1 byte string → Uint8Array. */
export function pagesToPDF(pages: Page[], meta: { title?: string; author?: string } = {}): Uint8Array {
  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  const cat = add(''), pagesId = add('');
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids: number[] = [];
  for (const p of pages) {
    const body = pdfOps(p);
    const content = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${(p.w * PT).toFixed(2)} ${(p.h * PT).toFixed(2)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[cat - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title (${winAnsi(meta.title ?? 'Drawing')}) /Author (${winAnsi(meta.author ?? '')}) /Producer (Maker CAD) >>`);
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

// ——— DXF (R12, mm) ———
const LAYERS: [string, number, string][] = [['BORDER', 7, 'CONTINUOUS'], ['VISIBLE', 7, 'CONTINUOUS'], ['HIDDEN', 8, 'DASHED'], ['CENTER', 5, 'CENTER'], ['HATCH', 8, 'CONTINUOUS'], ['DIM', 4, 'CONTINUOUS'], ['TEXT', 7, 'CONTINUOUS'], ['TITLE', 7, 'CONTINUOUS'], ['BOM', 7, 'CONTINUOUS']];
const dxfText = (s: string) => s.replace(/Ø/g, '%%c').replace(/°/g, '%%d').replace(/±/g, '%%p').replace(/↧/g, 'DP').replace(/⌴/g, 'CBORE').replace(/⌵/g, 'CSK').replace(/[^\x20-\x7e%]/g, (c) => (c === '—' ? '-' : c === '·' ? '-' : c === '×' ? 'x' : '?'));
export function pageToDXF(p: Page): string {
  const o: string[] = [];
  const g = (code: number, v: string | number) => o.push(String(code), typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : v);
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4); g(9, '$MEASUREMENT'); g(70, 1);
  g(9, '$EXTMIN'); g(10, 0); g(20, 0); g(9, '$EXTMAX'); g(10, p.w); g(20, p.h); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 3);
  for (const [n, desc, pat] of [['CONTINUOUS', 'Solid line', []], ['DASHED', '__ __ __', [2, -1.2]], ['CENTER', '____ _ ____', [6, -1.2, 1, -1.2]]] as [string, string, number[]][]) {
    g(0, 'LTYPE'); g(2, n); g(70, 0); g(3, desc); g(72, 65); g(73, pat.length); g(40, pat.reduce((s, x) => s + Math.abs(x), 0)); for (const x of pat) g(49, x);
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, LAYERS.length);
  for (const [n, c, lt] of LAYERS) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, c); g(6, lt); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const L = (it: Item) => it.layer.toUpperCase();
  for (const it of p.items) {
    if (it.t === 'line') for (let i = 2; i < it.pts.length; i += 2) { g(0, 'LINE'); g(8, L(it)); g(10, it.pts[i - 2]); g(20, it.pts[i - 1]); g(30, 0); g(11, it.pts[i]); g(21, it.pts[i + 1]); g(31, 0); }
    else if (it.t === 'fill') { g(0, 'SOLID'); g(8, L(it)); const q = [0, 1, 2, 2].map((k) => [it.pts[2 * k], it.pts[2 * k + 1]]); [[10, 20], [11, 21], [12, 22], [13, 23]].forEach(([cx, cy], k) => { g(cx, q[k][0]); g(cy, q[k][1]); }); }
    else {
      g(0, 'TEXT'); g(8, L(it)); g(10, it.x); g(20, it.y); g(30, 0); g(40, it.h); g(1, dxfText(it.s));
      if (it.rot) g(50, it.rot);
      if (it.anchor !== 'start') { g(72, it.anchor === 'middle' ? 1 : 2); g(11, it.x); g(21, it.y); g(31, 0); }
    }
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return o.join('\n') + '\n';
}

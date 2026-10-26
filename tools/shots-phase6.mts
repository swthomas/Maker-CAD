/** Phase 6 screenshots (no browser): sheet-metal parts folded and flat via the software rasteriser, the flat-pattern
 * DXF plotted from the real DXF writer (CUT + dashed BEND lines + notes), and a fab manifest excerpt. Writes only
 * media-dev/phase6/. */
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from './lib-softRender.mts';
import { presetById } from '../src/sheetmetal/rules';
import { buildSheetMetal, bendText, type SheetMetalPart } from '../src/sheetmetal/model';
import { fabPartOf } from '../src/fab/fromSheetMetal';
import { flatPartDXF, readDXF, validateFabDXF } from '../src/fab/dxf';
import { buildFabPackage, bendNote } from '../src/fab/export';

const out = 'media-dev/phase6';
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) rmSync(join(out, f));
const tl = { features: [], params: {}, rollback: null } as never;
const P = (id: string) => presetById(id)!;
const parts: SheetMetalPart[] = [
  { id: 'ch', name: 'Channel', rules: P('steel-11ga'), width: 240, height: 100, holes: [{ x: 30, y: 50, d: 9 }, { x: 210, y: 50, d: 9 }], bends: [],
    flanges: [{ id: 'f1', edge: 'top', angle: 90, length: 30, up: true }, { id: 'f2', edge: 'bottom', angle: 90, length: 30, up: true }] },
  { id: 'tray', name: 'Tray', rules: P('steel-16ga'), width: 200, height: 140, holes: [], bends: [],
    flanges: [{ id: 'a', edge: 'top', angle: 90, length: 25, up: true }, { id: 'b', edge: 'bottom', angle: 90, length: 25, up: true }, { id: 'c', edge: 'left', angle: 90, length: 25, up: true }, { id: 'd', edge: 'right', angle: 60, length: 25, up: true }] },
  { id: 'z', name: 'Z bracket', rules: P('al-125'), width: 160, height: 80, holes: [{ x: 20, y: 40, d: 7 }, { x: 140, y: 40, d: 7 }], flanges: [],
    bends: [{ id: 'b1', axis: 'Y', at: 55, angle: 90, up: true }, { id: 'b2', axis: 'Y', at: 105, angle: 90, up: false }] },
  { id: 'heavy', name: 'Heavy angle', rules: P('scs-a36-250'), width: 150, height: 120, holes: [{ x: 75, y: 40, d: 13 }], bends: [],
    flanges: [{ id: 'f', edge: 'top', angle: 90, length: 60, up: true }] },
];
const body = (p: SheetMetalPart, flat: boolean, dx = 0) => {
  const b = buildSheetMetal(p, { flat });
  if (!b.ok) throw new Error(`${p.name}: ${b.errors.join('; ')}`);
  const position = new Float32Array(b.mesh.positions), edges = new Float32Array(b.edges);
  for (const a of [position, edges]) for (let i = 0; i < a.length; i += 3) a[i] += dx;
  return { b, m: { id: p.id, name: `${p.name}${flat ? ' (flat)' : ''}`, feature: 'sheet-metal', position, normal: b.normal, index: b.mesh.indices, edges, volume: b.volume, bbox: b.bbox, faces: 0 } };
};
const strip = (lines: string[]) => (ctx: any, W: number, H: number) => {
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 84, W - 16, 76);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('SHEET METAL', 18, H - 66);
  ctx.fillStyle = '#dfe6ee'; ctx.font = '12px sans-serif';
  lines.forEach((l, i) => ctx.fillText(l.slice(0, 140), 18, H - 46 + i * 17));
};
let n = 0;
for (const p of parts) {
  const fold = body(p, false), w = fold.b.flatSize[0];
  const flat = body(p, true, w + 60);
  const r = p.rules;
  render({ bodies: [fold.m, flat.m] as never, notes: [], status: [] } as never, `${String(++n).padStart(2, '0')}-${p.id}-folded-and-flat`,
    `${p.name} — ${r.label} · R${r.radius.toFixed(2)} K${r.k} · folded (left) and flat pattern (right)`, tl,
    { out, az: -30, el: 32, strip: strip([`Flat ${fold.b.flatSize.map((v) => v.toFixed(2)).join(' × ')} mm · ${fold.b.bends.length} bends: ${fold.b.bends.map(bendText).join(', ')}`,
      `Folded outside box ${(fold.b.bbox[3] - fold.b.bbox[0]).toFixed(1)} × ${(fold.b.bbox[4] - fold.b.bbox[1]).toFixed(1)} × ${(fold.b.bbox[5] - fold.b.bbox[2]).toFixed(1)} mm · volume ${(fold.b.volume / 1000).toFixed(1)} cm³`]) });
}

// flat-pattern DXF plots, read back from the DXF text
for (const p of parts.slice(0, 3)) {
  const b = buildSheetMetal(p), fp = fabPartOf(p, b);
  const dxf = flatPartDXF(fp.flat!, fp.bends!.map((x) => ({ line: x.line, note: bendNote(x) })));
  const v = validateFabDXF(dxf);
  writeFileSync(join(out, `${p.id}-flat.dxf`), dxf);
  const W = 960, H = 600, cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const [fw, fh] = b.flatSize, s = Math.min((W - 120) / fw, (H - 150) / fh), ox = (W - fw * s) / 2, oy = 60 + (H - 150 + fh * s) / 2;
  const X = (x: number) => ox + x * s, Y = (y: number) => oy - y * s;
  const ents = readDXF(dxf).entities;
  for (const e of ents) {
    const layer = e.codes.find((c) => c[0] === 8)?.[1], g = (k: number) => +(e.codes.find((c) => c[0] === k)?.[1] ?? 0);
    if (e.type === 'LINE') { ctx.strokeStyle = layer === 'BEND' ? '#d0342c' : '#111'; ctx.setLineDash(layer === 'BEND' ? [10, 5] : []); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(g(10)), Y(g(20))); ctx.lineTo(X(g(11)), Y(g(21))); ctx.stroke(); }
    else if (e.type === 'CIRCLE') { ctx.strokeStyle = '#111'; ctx.setLineDash([]); ctx.beginPath(); ctx.arc(X(g(10)), Y(g(20)), g(40) * s, 0, 2 * Math.PI); ctx.stroke(); }
    else if (e.type === 'POLYLINE' || e.type === 'LWPOLYLINE') {
      const pts = e.vertices.length ? e.vertices.map((vv) => [+(vv.find((c) => c[0] === 10)?.[1] ?? 0), +(vv.find((c) => c[0] === 20)?.[1] ?? 0)]) : [];
      ctx.strokeStyle = '#111'; ctx.setLineDash([]); ctx.lineWidth = 1.5; ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(X(q[0]), Y(q[1])) : ctx.moveTo(X(q[0]), Y(q[1])))); ctx.closePath(); ctx.stroke();
    } else if (e.type === 'TEXT') { ctx.fillStyle = '#1d7a33'; ctx.font = '13px sans-serif'; ctx.fillText(String(e.codes.find((c) => c[0] === 1)?.[1] ?? '').replace('%%d', '°'), X(g(10)), Y(g(20))); }
  }
  ctx.setLineDash([]); ctx.fillStyle = '#111'; ctx.font = 'bold 14px sans-serif';
  ctx.fillText(`${p.name} — flat pattern DXF (${p.id}-flat.dxf, R12, mm) · ${p.rules.label}`, 16, 24);
  ctx.font = '12px sans-serif';
  ctx.fillText(`Layers: CUT (black, outline + holes) · BEND (red, dashed) · BEND_NOTES (green) · ${fw.toFixed(2)} × ${fh.toFixed(2)} mm · validator ${v.ok ? 'OK' : 'FAIL'}, ${v.bendLines.length} bend lines`, 16, 44);
  writeFileSync(join(out, `${String(++n).padStart(2, '0')}-${p.id}-flat-dxf.png`), cv.toBuffer('image/png'));
}

// fab package sample (manifest + README) for the sheet-metal parts
const pk = buildFabPackage('sheet-metal-parts', parts.map((p) => fabPartOf(p, buildSheetMetal(p))), { timestamp: '2026-10-14T00:00:00Z' });
writeFileSync(join(out, 'sheet-metal-parts-fab.zip'), pk.zip);
writeFileSync(join(out, 'manifest.csv'), pk.manifestCsv);
console.log(readdirSync(out).join('\n'));

/**
 * Per-part copper sampling on real-tab snapshots (npm run snap): projects each part's dump bbox (meta.dump) with the
 * snap's camera (meta.camera) onto the PNG, gives every pixel to the nearest box that covers it (box centre depth),
 * erodes 1.5 px off the outline, hands a pixel to the part its ray-cast probe cell hit (meta.probeGrid) when that
 * differs, and drops the neutral background / grid; parts the snap's ray-cast probes barely
 * hit (a band's 3 mm top lip seen past the top) count as not visible. Then it compares every warm-metal part
 * (copper, aged copper, bronze, brass looks) with the walnut reference (the `top`, else — hidden, or none — every walnut part):
 *   median luminance ≥ walnut's; hue orange-copper (HSV hue 12–40°, saturation ≥ 0.55, value ≥ 0.5 at the median);
 *   ΔE00 (CIEDE2000, scripts/lib/deltaE.ts) to walnut ≥ 10; a highlight gradient (p90 − p10 luminance ≥ 30, of 255).
 * Pixel ownership is exact when the snap's import file reads here (scripts/lib/idBuffer: the parts' geometry
 * z-buffered with the snap's camera); --boxes forces the bbox + probe-grid method.
 * Usage: npx tsx scripts/copper-sample.mts <snap name>… [--md out.md] [--masks] [--boxes] [--min-px 300] [--min-hits 3]
 * (names under media-dev/snaps; lower the two gates for small hardware: pulls, glides)
 * Exit 1 when a part fails. --masks writes <name>.mask.png (each sampled part tinted) to check the assignment.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { de00 } from './lib/deltaE';
import { idBuffer } from './lib/idBuffer';

type V3 = [number, number, number];
const WARM = new Set(['copper', 'copper-aged', 'bronze', 'brass']);
const args = process.argv.slice(2), names = args.filter((a, i) => !a.startsWith('--') && !['--md', '--min-px', '--min-hits'].includes(args[i - 1])), md = args.includes('--md') ? args[args.indexOf('--md') + 1] : null, masks = args.includes('--masks'), exact = !args.includes('--boxes');
const num = (k: string, d: number) => (args.includes(k) ? +args[args.indexOf(k) + 1] : d), MIN_PX = num('--min-px', 300), MIN_HITS = num('--min-hits', 3);
const lumOf = (p: V3) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]; // sRGB-weighted on bytes (display luminance proxy)
function hsv(p: V3): V3 {
  const [r, g, b] = p.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const pct = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}
/** signed distance inside a convex CCW-or-CW hull (> 0 inside) */
function inside(h: [number, number][], x: number, y: number): number {
  let s = Infinity, area = 0; for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1;
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; s = Math.min(s, (sg * ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]))) / L); }
  return s;
}
export interface PartStat { snap: string; part: string; look: string; n: number; med: V3; front?: { n: number; med: V3 }; lum: number; p10: number; p90: number; hue: number; sat: number; val: number; dE: number; pass: boolean; why: string[] }
export async function sample(name: string): Promise<{ walnut: { n: number; med: V3; lum: number } | null; parts: PartStat[] }> {
  const txt = readFileSync(resolve('media-dev/snaps', `${name}.txt`), 'utf8');
  // the .txt is the meta JSON followed by the overlay text: parse the first top-level object
  const m = JSON.parse(txt.slice(0, (() => { let d = 0, i = 0, str = false; for (; i < txt.length; i++) { const c = txt[i]; if (str) { if (c === '\\') i++; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) break; } } return i + 1; })()));
  const cam = m.meta.camera as { viewProj: number[]; position: number[]; canvas: [number, number] } | undefined;
  if (!cam) throw new Error(`${name}: no meta.camera (snap taken before the camera hook)`);
  const img = await loadImage(readFileSync(resolve('media-dev/snaps', `${name}.png`)));
  const W = img.width, H = img.height, cv = createCanvas(W, H), g = cv.getContext('2d'); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, W, H).data, sx = W / cam.canvas[0], sy = H / cam.canvas[1];
  const M = cam.viewProj, proj = (p: V3): [number, number, number] => { const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], z = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14], w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [((x / w + 1) / 2) * cam.canvas[0] * sx, ((1 - y / w) / 2) * cam.canvas[1] * sy, z / w]; };
  const parts = (m.meta.dump.parts as { id: string; bbox: { min: V3; max: V3; center: V3 }; drawn: { look: string | null } | null }[]).map((p) => {
    const c: [number, number][] = []; for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) { const q = proj([i ? p.bbox.max[0] : p.bbox.min[0], j ? p.bbox.max[1] : p.bbox.min[1], k ? p.bbox.max[2] : p.bbox.min[2]]); c.push([q[0], q[1]]); }
    const depth = Math.hypot(...(p.bbox.center.map((v, i) => v - cam.position[i]) as V3));
    // its +z (front) face's outline, for per-face medians of small hardware (Gauge's pull sheet compares front faces)
    const fz = p.bbox.max[2], fq = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => { const q = proj([i ? p.bbox.max[0] : p.bbox.min[0], j ? p.bbox.max[1] : p.bbox.min[1], fz]); return [q[0], q[1]] as [number, number]; });
    return { id: p.id, look: p.drawn?.look ?? '', h: hull(c), fh: hull(fq), depth };
  }).sort((a, b) => a.depth - b.depth);
  const own = new Int32Array(W * H).fill(-1);
  parts.forEach((p, k) => {
    const xs = p.h.map((q) => q[0]), ys = p.h.map((q) => q[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.ceil(Math.max(...ys))); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.ceil(Math.max(...xs))); x++) {
      const i = y * W + x; if (own[i] >= 0) continue; // a nearer box has it
      if (inside(p.h, x + 0.5, y + 0.5) >= 0) own[i] = inside(p.h, x + 0.5, y + 0.5) >= 1.5 ? k : -2;
    }
  });
  // the snap's ray-cast probe grid: a pixel whose probe cell hit another part shows that part (its box is merely nearer)
  const G = m.meta.probeGrid as { step: number; cols: number; ids: string[]; cells: number[] } | undefined;
  const shownBy = (i: number): string | null => { if (!G) return null; const x = (i % W) / sx, y = Math.floor(i / W) / sy, c = G.cells[Math.floor(y / G.step) * G.cols + Math.floor(x / G.step)]; return c === undefined || c < 0 ? null : G.ids[c]; };
  const hitAnywhere = new Set(G ? G.cells.filter((c) => c >= 0).map((c) => G.ids[c]) : []);
  const nearHit = (i: number, id: string): boolean => {
    if (!G) return false; const cx = Math.floor((i % W) / sx / G.step), cy = Math.floor(Math.floor(i / W) / sy / G.step);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = G.cells[(cy + dy) * G.cols + cx + dx]; if (c !== undefined && c >= 0 && G.ids[c] === id) return true; }
    return false;
  };
  // exact ownership when the snap's import file reads here: the parts' own geometry z-buffered (scripts/lib/idBuffer),
  // eroded 1 px (3×3 all the same part); else the boxes refined by the probe grid below
  const ex = exact ? idBuffer({ request: m.request, camera: cam }, W, H, (m.request?.hide as string[] | undefined) ?? []) : null;
  if (ex) {
    const at = ex.ids.map((pid) => parts.findIndex((q) => q.id === pid));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, k = ex.id[i]; if (k < 0) { own[i] = -1; continue; }
      let same = x > 0 && y > 0 && x < W - 1 && y < H - 1; for (let dy = -1; same && dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (ex.id[i + dy * W + dx] !== k) { same = false; break; }
      own[i] = same ? at[k] : -2;
    }
  }
  if (!ex) for (let i = 0; i < W * H; i++) if (own[i] >= 0) {
    const sb = shownBy(i); if (!sb || sb === parts[own[i]].id) continue;
    // …unless the box's own part is hit next to it, or nowhere (smaller than the probe grid: a pull, a glide)
    if (!hitAnywhere.has(parts[own[i]].id) || nearHit(i, parts[own[i]].id)) continue;
    // the cell (8 px) shows another part: the pixel is that part's only inside that part's own box outline, else dropped
    const j = parts.findIndex((p) => p.id === sb); own[i] = j >= 0 && inside(parts[j].h, (i % W) + 0.5, Math.floor(i / W) + 0.5) >= 1 ? j : -2;
  }
  const pix = (k: number): V3[] => { const out: V3[] = []; for (let i = 0; i < W * H; i++) if (own[i] === k) { const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2]; if (Math.max(r, gg, b) - Math.min(r, gg, b) < 10) continue; out.push([r, gg, b]); } return out; };
  // cool / dark metals are near-neutral: keep their pixels, drop only the background's exact tone band
  const pixAll = (k: number): V3[] => { const out: V3[] = []; for (let i = 0; i < W * H; i++) if (own[i] === k) out.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]); return out; };
  const base = (look: string) => look.split('~')[0];
  const wk = parts.findIndex((p) => p.id === 'top' && base(p.look) === 'walnut');
  const topPx = wk >= 0 ? pix(wk) : [];
  // the top hidden (an ortho elevation shows only its bands): every visible walnut part
  const wpx = topPx.length >= 200 ? topPx : parts.flatMap((p, k) => (base(p.look) === 'walnut' ? pix(k) : []));
  const medOf = (v: V3[]): V3 => [0, 1, 2].map((c) => median(v.map((x) => x[c]))) as V3;
  const walnut = wpx.length ? { n: wpx.length, med: medOf(wpx), lum: median(wpx.map(lumOf)) } : null;
  const out: PartStat[] = [];
  parts.forEach((p, k) => {
    const steel = base(p.look).startsWith('steel'); // cool metals: reported (regressions), not graded
    if (!WARM.has(base(p.look)) && !steel) return;
    // visible in this view: the snap's ray-cast probes (one per 8 px) hit it at least 3 times or ≥ 300 px are left
    const hits = Object.values((m.meta.probes ?? {})[p.id] ?? {}).reduce((t: number, f) => t + (f as { n: number }).n, 0);
    const v = steel ? pixAll(k) : pix(k); if (!(hits >= MIN_HITS || v.length >= MIN_PX) || v.length < Math.min(40, MIN_PX)) return; // (thin legs can slip between probe columns)
    const med = medOf(v), L = v.map(lumOf), lum = median(L), p10 = pct(L, 0.1), p90 = pct(L, 0.9), [hue, sat, val] = hsv(med);
    const dE = walnut ? de00(med, walnut.med) : NaN;
    const why: string[] = [];
    if (walnut && !(lum >= walnut.lum)) why.push(`median lum ${lum.toFixed(0)} < walnut ${walnut.lum.toFixed(0)}`);
    if (!(hue >= 12 && hue <= 40 && sat >= 0.55 && val >= 0.5)) why.push(`not orange-copper (h ${hue.toFixed(0)}° s ${sat.toFixed(2)} v ${val.toFixed(2)})`);
    if (walnut && !(dE >= 10)) why.push(`ΔE00 ${dE.toFixed(1)} to walnut < 10`);
    if (!(p90 - p10 >= 30)) why.push(`flat (p90−p10 ${(p90 - p10).toFixed(0)})`);
    if (steel) { out.push({ snap: name, part: p.id, look: p.look, n: v.length, med, lum, p10, p90, hue, sat, val, dE, pass: true, why: ['info: cool metal, not graded'] }); return; }
    const fv: V3[] = []; for (let i = 0; i < W * H; i++) if (own[i] === k && inside(p.fh, (i % W) + 0.5, Math.floor(i / W) + 0.5) >= 1) fv.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
    out.push({ snap: name, part: p.id, look: p.look, n: v.length, med, front: fv.length ? { n: fv.length, med: medOf(fv) } : undefined, lum, p10, p90, hue, sat, val, dE, pass: !why.length, why });
  });
  if (masks) {
    const mk = createCanvas(W, H), mg = mk.getContext('2d'); mg.drawImage(img, 0, 0); const id = mg.getImageData(0, 0, W, H);
    for (let i = 0; i < W * H; i++) { const k = own[i]; if (k < 0) continue; const warm = WARM.has(base(parts[k].look)), wal = k === wk; if (!warm && !wal) continue; const c = warm ? [(k * 67) % 255, 255, (k * 131) % 255] : [0, 120, 255]; for (let ch = 0; ch < 3; ch++) id.data[i * 4 + ch] = (id.data[i * 4 + ch] + c[ch]) >> 1; }
    mg.putImageData(id, 0, 0); writeFileSync(resolve('media-dev/snaps', `${name}.mask.png`), mk.toBuffer('image/png'));
  }
  return { walnut, parts: out };
}
if (process.argv[1]?.endsWith('copper-sample.mts')) {
  const hex = (c: V3) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
  const L = ['| snap | part | px | median | lum (walnut) | p10–p90 | hue / sat / val | ΔE00 walnut | result |', '|---|---|---|---|---|---|---|---|---|'];
  let bad = 0;
  for (const n of names) {
    const r = await sample(n);
    for (const p of r.parts) { if (!p.pass) bad++; L.push(`| ${n} | ${p.part} | ${p.n} | ${hex(p.med)} | ${p.lum.toFixed(0)} (${r.walnut?.lum.toFixed(0) ?? '—'}) | ${p.p10.toFixed(0)}–${p.p90.toFixed(0)} | ${p.hue.toFixed(0)}° / ${p.sat.toFixed(2)} / ${p.val.toFixed(2)} | ${p.dE.toFixed(1)} | ${p.pass ? (p.why.length ? p.why.join('; ') : 'PASS') : `FAIL: ${p.why.join('; ')}`} |`); }
    if (!r.parts.length) L.push(`| ${n} | (no warm-metal part visible) | | | | | | | |`);
    L.push(`| ${n} | *walnut ref* | ${r.walnut?.n ?? 0} | ${r.walnut ? hex(r.walnut.med) : '—'} | ${r.walnut?.lum.toFixed(0) ?? '—'} | | | | |`);
  }
  console.log(L.join('\n'));
  if (md) writeFileSync(md, L.join('\n') + '\n');
  console.log(`\ncopper-sample: ${bad} failing part view(s)`);
  if (bad) process.exit(1);
}

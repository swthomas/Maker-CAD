/**
 * Gauge r11 pull symmetry: for each metal part matching --parts (default /pull/), its visible front (+z) pixels
 * (scripts/lib/idBuffer, 1 px eroded) are split into BINS bins along the screen x. Prints the part's median and its
 * left- and right-end bin medians. The ΔE00 figures come from Gauge's qa/tools/deltae.py (read-only), run on those hexes.
 * --profile also prints every bin's median. Usage: npx tsx scripts/pull-ends.mts [--parts REGEX] [--bins 24] [--profile] <snap>…
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { idBuffer } from './lib/idBuffer';
const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const RX = new RegExp(arg('--parts', 'pull')), BINS = +arg('--bins', '24');
const skip = new Set(['--parts', '--bins'].flatMap((k) => { const i = process.argv.indexOf(k); return i > 0 ? [process.argv[i + 1]] : []; }));
const inQuad = (q: [number, number][], x: number, y: number) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (Math.abs(c) < 1e-12) continue; const s1 = Math.sign(c); if (sg && s1 !== sg) return false; sg = s1; } return true; };
const hx = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const de = (ref: string, ...h: string[]) => execFileSync('python3', ['/workspace/qa/tools/deltae.py', 'hex', ref, ...h], { encoding: 'utf8' }).trim().split('\n').map((l) => Number(/dE00=([\d.]+)/.exec(l)![1]));
for (const name of process.argv.slice(2).filter((a) => !a.startsWith('--') && !skip.has(a))) {
  const txt = readFileSync(resolve('media-dev/snaps', `${name}.txt`), 'utf8');
  let d = 0, i = 0, str = false; for (; i < txt.length; i++) { const c = txt[i]; if (str) { if (c === '\\') i++; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) break; } }
  const m = JSON.parse(txt.slice(0, i + 1)), img = await loadImage(readFileSync(resolve('media-dev/snaps', `${name}.png`))), W = img.width, H = img.height;
  const cv = createCanvas(W, H), cx = cv.getContext('2d'); cx.drawImage(img, 0, 0); const px = cx.getImageData(0, 0, W, H).data;
  const ex = idBuffer({ request: m.request, camera: m.meta.camera }, W, H, m.request?.hide ?? []); if (!ex) continue;
  const M = m.meta.camera.viewProj as number[];
  const pr = (p: number[]): [number, number] => { const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [((x / w + 1) / 2) * W, ((1 - y / w) / 2) * H]; };
  ex.ids.forEach((pid, k) => {
    if (!RX.test(pid)) return;
    const bb = (m.meta.dump.parts as { id: string; bbox: { min: number[]; max: number[] } }[]).find((p) => p.id === pid)!.bbox;
    const fq = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => pr([a ? bb.max[0] : bb.min[0], b ? bb.max[1] : bb.min[1], bb.max[2]]));
    const P: { x: number; c: number[] }[] = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (ex.id[y * W + x] !== k) continue;
      let s = true; for (let dy = -1; s && dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (ex.id[(y + dy) * W + x + dx] !== k) { s = false; break; }
      if (!s || !inQuad(fq as [number, number][], x + 0.5, y + 0.5)) continue;
      const j = 4 * (y * W + x); P.push({ x, c: [px[j], px[j + 1], px[j + 2]] });
    }
    if (P.length < BINS * 4) return;
    const x0 = Math.min(...P.map((p) => p.x)), x1 = Math.max(...P.map((p) => p.x)) + 1, bin = (p: { x: number }) => Math.min(BINS - 1, Math.floor(((p.x - x0) / (x1 - x0)) * BINS));
    const mc = (S: typeof P) => hx([0, 1, 2].map((ch) => med(S.map((p) => p.c[ch]))));
    const all = mc(P), L = mc(P.filter((p) => bin(p) === 0)), R = mc(P.filter((p) => bin(p) === BINS - 1));
    const [dl, dr] = de(all, L, R), [lr] = de(L, R);
    if (process.argv.includes('--profile')) console.log(`  ${pid} bins: ${Array.from({ length: BINS }, (_, b) => { const S = P.filter((p) => bin(p) === b); return S.length ? mc(S) : '—'; }).join(' ')}`);
    console.log(`${name} ${pid} n=${P.length} median ${all} · left ${L} (ΔE00 ${dl.toFixed(1)}) · right ${R} (ΔE00 ${dr.toFixed(1)}) · left vs right ${lr.toFixed(1)}`);
  });
}

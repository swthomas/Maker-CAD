/**
 * Patches for Gauge's own measurement (qa/tools/deltae.py patch IMG x0 y0 x1 y1 '#ref', read-only): for each warm-metal
 * part of a snap, the largest square (≤ 10 px) wholly inside the part's exact pixels (scripts/lib/idBuffer, 1 px eroded)
 * nearest its pixel median; prints `snap part x0 y0 x1 y1` lines (the walnut `top` too, as the reference patch).
 * --front: only pixels on the part's +z face (Gauge's pull sheet compares front faces). --metal: steel looks as well.
 * --metal: steel looks as well. Usage: npx tsx scripts/gauge-patches.mts [--front] [--metal] <snap>…
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadImage } from '@napi-rs/canvas';
import { idBuffer } from './lib/idBuffer';
const WARM = process.argv.includes('--metal') ? /^(copper|copper-aged|bronze|brass|steel-[a-z]+)(~|$)/ : /^(copper|copper-aged|bronze|brass)(~|$)/; // --metal: steel looks too
const front = process.argv.includes('--front');
const inQuad = (q: [number, number][], x: number, y: number) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (Math.abs(c) < 1e-12) continue; const s1 = Math.sign(c); if (sg && s1 !== sg) return false; sg = s1; } return true; };
for (const name of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
  const txt = readFileSync(resolve('media-dev/snaps', `${name}.txt`), 'utf8');
  let d = 0, i = 0, str = false; for (; i < txt.length; i++) { const c = txt[i]; if (str) { if (c === '\\') i++; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) break; } }
  const m = JSON.parse(txt.slice(0, i + 1)), img = await loadImage(readFileSync(resolve('media-dev/snaps', `${name}.png`))), W = img.width, H = img.height;
  const ex = idBuffer({ request: m.request, camera: m.meta.camera }, W, H, m.request?.hide ?? []); if (!ex) continue;
  const look = new Map((m.meta.dump.parts as { id: string; drawn: { look: string } | null }[]).map((p) => [p.id, p.drawn?.look ?? '']));
  // 1 px erosion, then a summed-area table per part for "square wholly inside"
  const own = new Int32Array(W * H).fill(-1);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const k = ex.id[y * W + x]; let s = k >= 0; for (let dy = -1; s && dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (ex.id[(y + dy) * W + x + dx] !== k) { s = false; break; } if (s) own[y * W + x] = k; }
  ex.ids.forEach((pid, k) => {
    if (!WARM.test(look.get(pid) ?? '') && pid !== 'top') return;
    const bb = (m.meta.dump.parts as { id: string; bbox: { min: number[]; max: number[] } }[]).find((p) => p.id === pid)!.bbox, M = m.meta.camera.viewProj as number[], cw = m.meta.camera.canvas as [number, number];
    const pr = (p: number[]): [number, number] => { const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [((x / w + 1) / 2) * W, ((1 - y / w) / 2) * H]; };
    const fq = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => pr([a ? bb.max[0] : bb.min[0], b ? bb.max[1] : bb.min[1], bb.max[2]])); void cw;
    if (front) for (let j = 0; j < W * H; j++) if (own[j] === k && !inQuad(fq, (j % W) + 0.5, Math.floor(j / W) + 0.5)) own[j] = -3;
    const xs: number[] = [], ys: number[] = []; for (let j = 0; j < W * H; j++) if (own[j] === k) { xs.push(j % W); ys.push(Math.floor(j / W)); }
    if (xs.length < 9) return;
    const S = new Int32Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) S[(y + 1) * (W + 1) + x + 1] = (own[y * W + x] === k ? 1 : 0) + S[y * (W + 1) + x + 1] + S[(y + 1) * (W + 1) + x] - S[y * (W + 1) + x];
    const full = (x: number, y: number, n: number) => S[(y + n) * (W + 1) + x + n] - S[y * (W + 1) + x + n] - S[(y + n) * (W + 1) + x] + S[y * (W + 1) + x] === n * n;
    const sx = [...xs].sort((a, b) => a - b), sy = [...ys].sort((a, b) => a - b), mx = sx[sx.length >> 1], my = sy[sy.length >> 1];
    for (let n = 10; n >= 2; n--) {
      let best: [number, number] | null = null, bd = Infinity;
      for (let j = 0; j < xs.length; j++) { const x = xs[j], y = ys[j]; if (x + n > W || y + n > H || !full(x, y, n)) continue; const dd = (x + n / 2 - mx) ** 2 + (y + n / 2 - my) ** 2; if (dd < bd) { bd = dd; best = [x, y]; } }
      if (best) { console.log(`${name} ${pid} ${best[0]} ${best[1]} ${best[0] + n} ${best[1] + n}`); break; }
    }
  });
}

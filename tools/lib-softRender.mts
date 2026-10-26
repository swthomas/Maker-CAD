/** Tiny z-buffered software rasteriser for kernel meshes (no browser, no WebGL) → PNG via @napi-rs/canvas. */
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { KernelOut } from '../src/kernel/mesh';
import type { Timeline } from '../src/features/types';
const W = 960, H = 600;
const COLORS = [[0.86, 0.62, 0.33], [0.42, 0.66, 0.9], [0.55, 0.8, 0.55], [0.85, 0.5, 0.6], [0.7, 0.6, 0.9], [0.9, 0.8, 0.4], [0.5, 0.8, 0.8]];
type V3 = [number, number, number];

export interface RenderOpts { az?: number; el?: number; explode?: number; out?: string; colors?: number[][]; strip?: (ctx: SKRSContext2D, W: number, H: number) => void;
  /** Draw on top of the render with the same projection (kernel point → [x, y, depth]). */
  overlay?: (ctx: SKRSContext2D, P: (p: number[]) => number[]) => void; noEdges?: boolean[] }
export function render(o: KernelOut, name: string, caption: string, tl: Timeline, opts: RenderOpts = {}) {
  const out = opts.out ?? 'media-dev/phase2';
  const az = ((opts.az ?? -35) * Math.PI) / 180, el = ((opts.el ?? 30) * Math.PI) / 180;
  // camera basis (kernel is Z-up)
  const f: V3 = [Math.cos(el) * Math.sin(az), -Math.cos(el) * Math.cos(az), Math.sin(el)]; // towards the camera
  const r: V3 = [Math.cos(az), Math.sin(az), 0];
  const u: V3 = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  const dot = (a: ArrayLike<number>, i: number, b: V3) => a[i] * b[0] + a[i + 1] * b[1] + a[i + 2] * b[2];
  const offs = o.bodies.map((b, i) => (opts.explode ? [(i - (o.bodies.length - 1) / 2) * opts.explode, 0, 0] : [0, 0, 0]));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  o.bodies.forEach((b, bi) => { for (let i = 0; i < b.position.length; i += 3) { const p = [b.position[i] + offs[bi][0], b.position[i + 1], b.position[i + 2]]; const sx = dot(p, 0, r), sy = dot(p, 0, u); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } });
  const top = 34, bot = 92, s = Math.min((W - 80) / (x1 - x0 || 1), (H - top - bot - 30) / (y1 - y0 || 1));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const P = (p: number[]) => [W / 2 + (dot(p, 0, r) - cx) * s, top + (H - top - bot) / 2 - (dot(p, 0, u) - cy) * s, dot(p, 0, f)];
  const img = new Uint8ClampedArray(W * H * 4), zb = new Float32Array(W * H).fill(-Infinity);
  for (let i = 0; i < W * H; i++) { const t = Math.floor(i / W) / H; img[i * 4] = 24 - 8 * t; img[i * 4 + 1] = 29 - 8 * t; img[i * 4 + 2] = 37 - 8 * t; img[i * 4 + 3] = 255; }
  const light: V3 = (() => { const l = [0.35 * r[0] + 0.6 * u[0] + 0.7 * f[0], 0.35 * r[1] + 0.6 * u[1] + 0.7 * f[1], 0.35 * r[2] + 0.6 * u[2] + 0.7 * f[2]]; const n = Math.hypot(...l); return [l[0] / n, l[1] / n, l[2] / n]; })();
  o.bodies.forEach((b, bi) => {
    const col = (opts.colors?.[bi] ?? COLORS[bi % COLORS.length]), off = offs[bi];
    const sp: number[][] = [];
    for (let i = 0; i < b.position.length; i += 3) sp.push(P([b.position[i] + off[0], b.position[i + 1], b.position[i + 2]]));
    for (let t = 0; t < b.index.length; t += 3) {
      const [ia, ib, ic] = [b.index[t], b.index[t + 1], b.index[t + 2]];
      const A = sp[ia], B = sp[ib], C = sp[ic];
      const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      if (Math.abs(area) < 1e-9) continue;
      const nrm = (k: number) => Math.max(0, dot(b.normal, k * 3, light));
      const la = nrm(ia), lb = nrm(ib), lc = nrm(ic);
      const mnx = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), mxx = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
      const mny = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), mxy = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      for (let y = mny; y <= mxy; y++) for (let x = mnx; x <= mxx; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const z = w0 * A[2] + w1 * B[2] + w2 * C[2], k = y * W + x;
        if (z <= zb[k]) continue;
        zb[k] = z;
        const li = 0.28 + 0.72 * Math.abs(w0 * la + w1 * lb + w2 * lc);
        img[k * 4] = 255 * col[0] * li; img[k * 4 + 1] = 255 * col[1] * li; img[k * 4 + 2] = 255 * col[2] * li;
      }
    }
    // B-rep edges, depth-tested
    if (!opts.noEdges?.[bi]) for (let i = 0; i < b.edges.length; i += 6) {
      const a = P([b.edges[i] + off[0], b.edges[i + 1], b.edges[i + 2]]), c = P([b.edges[i + 3] + off[0], b.edges[i + 4], b.edges[i + 5]]);
      const n = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) * 1.5) + 1;
      for (let j = 0; j <= n; j++) {
        const t = j / n, x = Math.round(a[0] + (c[0] - a[0]) * t), y = Math.round(a[1] + (c[1] - a[1]) * t), z = a[2] + (c[2] - a[2]) * t;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const k = y * W + x;
        if (z < zb[k] - 0.02 * (x1 - x0)) continue;
        img[k * 4] = 20; img[k * 4 + 1] = 22; img[k * 4 + 2] = 26;
      }
    }
  });
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  const id = ctx.createImageData(W, H); id.data.set(img); ctx.putImageData(id, 0, 0);
  // cosmetic threads (dashed rings top + bottom, like the 3D view)
  ctx.strokeStyle = '#f2b45a'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.4;
  for (const n of o.notes) if (n.thread) for (const zz of [n.thread.z, n.thread.z - n.thread.depth]) {
    ctx.beginPath();
    for (let a = 0; a <= 48; a++) { const q = P([n.thread.x + n.thread.r * Math.cos((a / 48) * 2 * Math.PI), n.thread.y + n.thread.r * Math.sin((a / 48) * 2 * Math.PI), zz]); if (a) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  opts.overlay?.(ctx, P);
  // caption
  ctx.fillStyle = 'rgba(10,12,16,0.9)'; ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = '#e6edf3'; ctx.font = '13px sans-serif';
  ctx.fillText(caption, 10, 18);
  if (opts.strip) opts.strip(ctx, W, H); else {
  // timeline strip, drawn from the real evaluation status (same states/classes as the app's panel)
  ctx.fillStyle = 'rgba(18,22,28,0.95)'; ctx.fillRect(8, H - 84, W - 16, 76);
  ctx.fillStyle = '#f2b45a'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('TIMELINE', 18, H - 66);
  ctx.fillStyle = '#9aa6b4'; ctx.font = '11px sans-serif';
  const info = `${o.bodies.length} bod${o.bodies.length === 1 ? 'y' : 'ies'} · ${o.bodies.map((b) => `${b.name} ${(b.volume / 1000).toFixed(1)} cm³, ${b.faces} faces`).join(' · ')}`;
  ctx.fillText(([...new Set(o.notes.map((n) => n.text))].join(' · ') + '   ' + info).trim().slice(0, 150), 90, H - 66);
  let x = 18;
  tl.features.forEach((ft, i) => {
    if (tl.rollback === i) { ctx.fillStyle = '#f2b45a'; ctx.fillRect(x, H - 54, 4, 30); x += 12; }
    const st = o.status.find((q) => q.id === ft.id)?.state ?? 'ok';
    ctx.font = '12px sans-serif';
    const wTxt = ctx.measureText(ft.name).width + 22;
    ctx.globalAlpha = st === 'rolledback' ? 0.35 : st === 'suppressed' ? 0.5 : 1;
    ctx.fillStyle = st === 'error' ? '#3a2422' : '#232b35'; ctx.fillRect(x, H - 52, wTxt, 26);
    ctx.strokeStyle = st === 'error' ? '#e0806e' : '#3c4654'; ctx.strokeRect(x + 0.5, H - 51.5, wTxt - 1, 25);
    ctx.fillStyle = '#e6edf3'; ctx.fillText(ft.name, x + 11, H - 34);
    if (st === 'suppressed') { ctx.fillRect(x + 9, H - 38, wTxt - 18, 1); }
    ctx.globalAlpha = 1; x += wTxt + 6;
  });
  if (tl.rollback === tl.features.length) { ctx.fillStyle = '#f2b45a'; ctx.fillRect(x, H - 54, 4, 30); }
  }
  // ViewCube (schematic, same orientation as the render)
  const cube = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
  const faces: [number[], string, V3][] = [[[4, 5, 6, 7], 'TOP', [0, 0, 1]], [[0, 1, 5, 4], 'FRONT', [0, -1, 0]], [[1, 2, 6, 5], 'RIGHT', [1, 0, 0]], [[3, 0, 4, 7], 'LEFT', [-1, 0, 0]], [[2, 3, 7, 6], 'BACK', [0, 1, 0]], [[0, 3, 2, 1], 'BOTTOM', [0, 0, -1]]];
  const C = (p: number[]) => [W - 60 + dot(p, 0, r) * 22, 80 - dot(p, 0, u) * 22];
  ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center';
  for (const [ix, label, nrm] of faces) {
    if (nrm[0] * f[0] + nrm[1] * f[1] + nrm[2] * f[2] <= 0) continue;
    ctx.beginPath(); ix.forEach((k, j) => { const q = C(cube[k]); if (j) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath();
    ctx.fillStyle = 'rgba(44,58,74,0.95)'; ctx.fill(); ctx.strokeStyle = '#6b7c90'; ctx.stroke();
    const c0 = ix.map((k) => C(cube[k])).reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[1] / 4], [0, 0]);
    ctx.fillStyle = '#dfe6ee'; ctx.fillText(label, c0[0], c0[1] + 3);
  }
  ctx.textAlign = 'left';
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/${name}.png`, cv.encodeSync('png'));
  console.log(`wrote ${out}/${name}.png — ${o.bodies.length} bodies`);
}


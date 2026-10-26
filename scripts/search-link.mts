import { solveFourBar, type FourBar } from '../src/linkage.ts';

/** Wood YZ with slotted front posts + shortened side rails ending at z=170. */
const NEED = 19;
type R = { id: string; y0: number; y1: number; z0: number; z1: number };
const WOOD: R[] = [
  { id: 'flo', y0: 0, y1: 150, z0: 230, z1: 280 },
  { id: 'fhi', y0: 390, y1: 640, z0: 230, z1: 280 },
  { id: 'rear', y0: 0, y1: 640, z0: -300, z1: -250 },
  { id: 'rail', y0: 400, y1: 460, z0: -250, z1: 170 }, // shortened
  { id: 'str', y0: 52, y1: 108, z0: -250, z1: 230 },
  { id: 'fstr', y0: 22, y1: 58, z0: 241, z1: 269 },
  { id: 'rstr', y0: 22, y1: 58, z0: -289, z1: -261 },
  { id: 'srailF', y0: 400, y1: 460, z0: 230, z1: 280 }, // front seat rail at FRONT_Z
  { id: 'srailR', y0: 400, y1: 460, z0: -300, z1: -250 },
];

function segRect(y0: number, z0: number, y1: number, z1: number, r: R) {
  const dy = y1 - y0, dz = z1 - z0;
  let a = 0, b = 1;
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-12) return q >= -1e-8;
    const t = q / p;
    if (p < 0) { if (t > b) return false; if (t > a) a = t; }
    else { if (t < a) return false; if (t < b) b = t; }
    return true;
  };
  if (clip(-dy, y0 - r.y0) && clip(dy, r.y1 - y0) && clip(-dz, z0 - r.z0) && clip(dz, r.z1 - z0) && a <= b) return 0;
  const dp = (y: number, z: number) =>
    Math.hypot(y - Math.max(r.y0, Math.min(r.y1, y)), z - Math.max(r.z0, Math.min(r.z1, z)));
  let m = Math.min(dp(y0, z0), dp(y1, z1));
  const L2 = dy * dy + dz * dz;
  for (const cy of [r.y0, r.y1]) for (const cz of [r.z0, r.z1]) {
    let t = L2 < 1e-14 ? 0 : ((cy - y0) * dy + (cz - z0) * dz) / L2;
    t = Math.max(0, Math.min(1, t));
    m = Math.min(m, Math.hypot(y0 + dy * t - cy, z0 + dz * t - cz));
  }
  return m;
}
function clearSeg(y0: number, z0: number, y1: number, z1: number) {
  let m = 1e9;
  for (const r of WOOD) m = Math.min(m, segRect(y0, z0, y1, z1, r));
  return m;
}
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const SEAT = 514;

function foot(my: number, mz: number, uy: number, uz: number, along: number, offset: number) {
  const vy = uz, vz = -uy;
  const Fy = my + along * uy + offset * vy;
  const Fz = mz + along * uz + offset * vz;
  const edge = Fz + 190 * Math.abs(uz) + 12 * Math.abs(vz);
  const top = Fy + 28 * vy;
  const oakMin = Fy - 12 * Math.abs(vy) - 190 * Math.abs(uy);
  const tilt = Math.acos(Math.min(1, Math.abs(vy))) * 180 / Math.PI;
  return { Fy, Fz, edge, top, oakMin, tilt, ny: vy };
}

type Gene = {
  O2y: number; O2z: number; O4y: number; O4z: number;
  crank: number; coupler: number; rocker: number;
  psi0: number; psi1: number; along: number; offset: number; branch: 1 | -1;
};

function score(g: Gene) {
  const bar: FourBar = {
    crankPivot: { y: g.O2y, z: g.O2z },
    rockerPivot: { y: g.O4y, z: g.O4z },
    crank: g.crank, coupler: g.coupler, rocker: g.rocker,
    psi0: g.psi0, psi1: g.psi1, branch: g.branch, along: g.along, offset: g.offset,
  };
  if (clearSeg(g.O2y, g.O2z, g.O4y, g.O4z) < NEED) return { pen: 1e6, minC: 0, detail: 'gnd' };
  let pen = 0, minC = 1e9, prevB: { y: number; z: number } | null = null;
  let cleared = false, peak = -1e9;
  let start: any = null, end: any = null;
  const N = 30;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const s = solveFourBar(bar, t);
    if (!s) return { pen: 1e6, minC: 0, detail: 'unsolved' };
    if (s.branch !== g.branch) return { pen: 1e6, minC: 0, detail: 'flip' };
    if (s.separation < 40) pen += (40 - s.separation);
    const c = Math.min(
      clearSeg(g.O2y, g.O2z, s.A.y, s.A.z),
      clearSeg(s.A.y, s.A.z, s.B.y, s.B.z),
      clearSeg(g.O4y, g.O4z, s.B.y, s.B.z),
    );
    if (c < minC) minC = c;
    if (c < NEED) pen += (NEED - c) * 10;
    const dy = s.B.y - s.A.y, dz = s.B.z - s.A.z, cl = Math.hypot(dy, dz) || 1;
    const uy = dy / cl, uz = dz / cl;
    const f = foot((s.A.y + s.B.y) / 2, (s.A.z + s.B.z) / 2, uy, uz, g.along, g.offset);
    if (s.A.y < 12 || s.B.y < 12 || f.Fy < 40) pen += 20;
    if (f.oakMin < 2) pen += (2 - f.oakMin) * 2;
    if (f.top > SEAT + 12) pen += (f.top - SEAT - 12) * 6;
    if (f.edge <= 280) { if (SEAT - f.top < 40) pen += (40 - (SEAT - f.top)) * 6; }
    else { cleared = true; peak = Math.max(peak, f.top); }
    if (f.ny < 0.2) pen += 20;
    if (prevB) {
      const j = Math.hypot(s.B.y - prevB.y, s.B.z - prevB.z);
      if (j > 45) pen += (j - 45);
    }
    prevB = s.B;
    if (k === 0) start = f;
    if (k === N) end = f;
  }
  if (!start || !end) return { pen: 1e6, minC, detail: 'x' };
  if (start.edge >= 230) pen += (start.edge - 229) * 8;
  if (start.Fz >= 230) pen += (start.Fz - 229) * 5;
  if (start.Fy <= 50) pen += (50 - start.Fy) * 5;
  if (end.edge < 710) pen += (710 - end.edge) * 4;
  if (Math.abs(end.top - SEAT) > 6) pen += (Math.abs(end.top - SEAT) - 6) * 8;
  if (end.tilt > 1.8) pen += (end.tilt - 1.8) * 25;
  if (end.Fz - start.Fz < 450) pen += (450 - (end.Fz - start.Fz)) * 3;
  if (cleared && peak - end.top > 16) pen += (peak - end.top - 16) * 4;
  const endGap = Math.max(0, Math.abs(g.offset) - 14);
  const alongOut = Math.max(0, Math.abs(g.along) - g.coupler / 2 - 160);
  const conn = Math.hypot(10, Math.hypot(endGap, alongOut));
  if (conn > 18) pen += (conn - 18) * 10;
  return {
    pen, minC,
    detail: `e0=${start.edge.toFixed(0)} e1=${end.edge.toFixed(0)} top=${end.top.toFixed(1)} tilt=${end.tilt.toFixed(2)} trav=${(end.Fz - start.Fz).toFixed(0)} minC=${minC.toFixed(1)}`,
  };
}

function mutate(g: Gene, s: number): Gene {
  const j = (v: number, a: number) => v + (Math.random() * 2 - 1) * a * s;
  return {
    ...g,
    O2y: j(g.O2y, 20), O2z: j(g.O2z, 20),
    O4y: j(g.O4y, 20), O4z: j(g.O4z, 20),
    crank: Math.max(100, j(g.crank, 20)),
    coupler: Math.max(100, j(g.coupler, 16)),
    rocker: Math.max(100, j(g.rocker, 20)),
    psi0: j(g.psi0, 0.1), psi1: j(g.psi1, 0.1),
    along: j(g.along, 14), offset: j(g.offset, 7),
  };
}

function climb(start: Gene, iters: number) {
  let g = start;
  let sc = score(g);
  console.log('seed', sc.pen.toFixed(1), sc.detail);
  let scale = 1.2, last = 0;
  for (let i = 0; i < iters; i++) {
    const n = mutate(g, scale);
    const sn = score(n);
    if (sn.pen < sc.pen) {
      g = n; sc = sn; last = i; scale = Math.min(1.5, scale * 1.05);
      console.log('i', i, 'pen', sc.pen.toFixed(2), sc.detail, JSON.stringify(g));
      if (sc.pen <= 0) return { g, sc };
    } else if (i - last > 300) {
      scale = Math.max(0.2, scale * 0.85);
      last = i;
    }
    if (i % 2000 === 0 && i) scale = 1.2;
  }
  return { g, sc };
}

// Seeds: original motion + variants aimed at corridor rise
const seeds: Gene[] = [
  { O2y: 311.69, O2z: 66.02, O4y: 180.57, O4z: 264.02, crank: 259.54, coupler: 165.43, rocker: 345.07, psi0: 3.348745, psi1: 0.740455, along: 189.29, offset: -1.83, branch: -1 },
  { O2y: 260, O2z: 40, O4y: 250, O4z: 200, crank: 320, coupler: 220, rocker: 380, psi0: 2.9, psi1: 0.5, along: 100, offset: 0, branch: -1 },
  { O2y: 280, O2z: 80, O4y: 270, O4z: 220, crank: 280, coupler: 240, rocker: 360, psi0: -2.8, psi1: 0.7, along: 80, offset: -5, branch: 1 },
  { O2y: 240, O2z: 100, O4y: 300, O4z: 240, crank: 350, coupler: 200, rocker: 300, psi0: 3.0, psi1: 0.9, along: 140, offset: 0, branch: -1 },
  { O2y: 300, O2z: 20, O4y: 280, O4z: 180, crank: 400, coupler: 250, rocker: 420, psi0: -2.5, psi1: 0.4, along: 60, offset: 5, branch: -1 },
];

let bestG = seeds[0];
let bestSc = score(bestG);
for (const s of seeds) {
  const { g, sc } = climb(s, 6000);
  if (sc.pen < bestSc.pen) { bestG = g; bestSc = sc; }
  if (bestSc.pen <= 0) break;
}
// random restarts
for (let r = 0; r < 40 && bestSc.pen > 0; r++) {
  const g: Gene = {
    O2y: rand(200, 340), O2z: rand(-20, 180),
    O4y: rand(200, 340), O4z: rand(140, 270),
    crank: rand(200, 450), coupler: rand(160, 300), rocker: rand(220, 480),
    psi0: rand(-3.2, 3.2), psi1: rand(-0.2, 1.5),
    along: rand(40, 220), offset: rand(-20, 20),
    branch: Math.random() < 0.5 ? -1 : 1,
  };
  const { g: gg, sc } = climb(g, 2500);
  if (sc.pen < bestSc.pen) { bestG = gg; bestSc = sc; console.log('restart best', bestSc.pen); }
}
console.log('FINAL', bestSc.pen, bestSc.detail, JSON.stringify(bestG));

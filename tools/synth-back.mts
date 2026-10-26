/**
 * Back-drive synthesis (design record): given the shaft O and lever travel, find crank pin K, back link and lower arm
 * so the back goes 15° → ~42.5° monotonically with good transmission.  npx tsx tools/synth-back.mts '<paramsJSON>'
 */
import { solveMech, type MechParams } from '../src/mechanism.ts';
import { assemblySign, type YZ } from '../src/geom3.ts';

const DEG = Math.PI / 180;
const base = (p: MechParams) => p;
export function backScore(p: MechParams, report = false): number {
  let pen = 0;
  const NS = 40;
  let prev = -Infinity;
  for (let i = 0; i <= NS; i++) {
    const phi = (p.phiMax * i) / NS;
    const s = solveMech(p, phi);
    if (!s) { pen += 1e5; continue; }
    const b = s.backAngle / DEG;
    if (b < prev + 0.05) pen += 1e4 * (prev + 0.05 - b) ** 2 + 10;
    prev = b;
    if (s.sinTx.P < 0.6) pen += 1e5 * (0.6 - s.sinTx.P) ** 2;
    // P boss (r15) under the seat board (y ≤ 362) where it is under the seat (z > −245); above the lowered rear rail (y ≥ 310)
    if (s.P.y + 15 > 362) pen += 100 * (s.P.y + 15 - 362) ** 2;
    if (s.P.y - 15 < 296) pen += 100 * (296 - s.P.y + 15) ** 2;
    // back link clears the torque tube (Ø32) except at its crank pin
    { const dy = s.P.y - s.K.y, dz = s.P.z - s.K.z, L = dy * dy + dz * dz; const t = Math.max(0, Math.min(1, ((base(p).O.y - s.K.y) * dy + (base(p).O.z - s.K.z) * dz) / L));
      const dd = Math.hypot(base(p).O.y - (s.K.y + t * dy), base(p).O.z - (s.K.z + t * dz)); if (dd < 34) pen += 100 * (34 - dd) ** 2; }
    // K boss clear of N boss on the same crank (holes ≥ 36 apart) is checked below
    // K boss stays under the seat cleat level and above floor
    if (s.K.y + 15 > 355) pen += 100 * (s.K.y + 15 - 355) ** 2;
    if (i === 0) pen += 1e4 * (b - 15) ** 2;
    if (i === NS) pen += 1e3 * (b - 42.5) ** 2;
    if (report && (i % 10 === 0)) console.log(`φ ${phi.toFixed(1)} back ${b.toFixed(2)} P (${s.P.y.toFixed(1)}, ${s.P.z.toFixed(1)}) K (${s.K.y.toFixed(1)}, ${s.K.z.toFixed(1)}) sinTx ${s.sinTx.P.toFixed(2)}`);
  }
  const bd = p.back;
  if (bd.rb < 70) pen += 100 * (70 - bd.rb) ** 2;
  if (bd.r2 < 40) pen += 100 * (40 - bd.r2) ** 2;
  { const N0 = { y: p.rc * Math.cos(p.gN * DEG), z: p.rc * Math.sin(p.gN * DEG) }, K0 = { y: bd.r2 * Math.cos(bd.g2 * DEG), z: bd.r2 * Math.sin(bd.g2 * DEG) };
    const dd = Math.hypot(N0.y - K0.y, N0.z - K0.z); if (dd < 36) pen += 100 * (36 - dd) ** 2; }
  pen += 0.01 * bd.db;
  return pen;
}

export function synthBack(base: MechParams, seed = 1): MechParams {
  let s = seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const mk = (x: number[], br: 1 | -1): MechParams => ({ ...base, back: { r2: x[0], g2: x[1], H: { y: x[2], z: -270 }, rb: x[3], alpha: x[4], db: x[5], branch: br } });
  // pick db from geometry at φ=0 so back starts at 15°
  let best: { p: MechParams; v: number } | null = null;
  for (let t = 0; t < 20000; t++) {
    const x = [40 + r() * 80, -180 + r() * 360, 415 + r() * 25, 70 + r() * 70, 150 + r() * 60, 0];
    const H = { y: x[2], z: -270 };
    const th = (x[4] * DEG) - 15 * DEG; // world direction of the lower arm at back = 15°: θ = alpha − back
    const P0: YZ = { y: H.y + x[3] * Math.cos(th), z: H.z + x[3] * Math.sin(th) };
    const K0: YZ = { y: base.O.y + x[0] * Math.cos(x[1] * DEG), z: base.O.z + x[0] * Math.sin(x[1] * DEG) };
    x[5] = Math.hypot(P0.y - K0.y, P0.z - K0.z);
    const br = (assemblySign(H, K0, P0) || 1) as 1 | -1;
    const p = mk(x, br);
    const v = backScore(p);
    if (!best || v < best.v) best = { p, v };
  }
  // local refine (coordinate search)
  let cur = best!;
  const keys: [keyof MechParams['back'] | 'Hy', number][] = [['r2', 4], ['g2', 4], ['Hy', 2], ['rb', 4], ['alpha', 3], ['db', 3]];
  for (let it = 0; it < 400; it++) {
    for (const [k, st0] of keys) {
      const st = st0 / (1 + it / 40);
      for (const sg of [1, -1]) {
        const b = { ...cur.p.back, H: { ...cur.p.back.H } };
        if (k === 'Hy') b.H.y += sg * st; else (b as Record<string, number | YZ>)[k] = (b[k] as number) + sg * st;
        const p = { ...cur.p, back: b };
        const v = backScore(p);
        if (v < cur.v) cur = { p, v };
      }
    }
  }
  return cur.p;
}

if (process.argv[1]?.endsWith('synth-back.mts')) {
  const base = JSON.parse(process.argv[2]) as MechParams;
  const p = synthBack(base, Number(process.argv[3] ?? 1));
  backScore(p, true);
  console.log('BACK', JSON.stringify(p.back), 'score', backScore(p).toFixed(3));
}

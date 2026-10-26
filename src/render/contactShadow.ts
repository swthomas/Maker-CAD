/**
 * Soft contact shadow for the default view with looks (no shadow maps there). Each part's world box casts a soft
 * plan-view footprint onto the floor: darkest where it touches (legs, plinths), fading and widening with height, so a
 * table top 700 mm up only adds a faint wide halo. Computed once per build on the CPU (a few ms for ~100 parts at
 * 256²) and shown as a static texture on a floor plane: no per-frame cost, no extra shader variants.
 */
export interface Box { min: [number, number, number]; max: [number, number, number] }
export interface ContactShadow { data: Uint8Array; w: number; h: number; x0: number; z0: number; sx: number; sz: number; floorY: number }

/** height (mm) over which a part's shadow fades out */
export const FADE_MM = 220;
/** strongest alpha (0–255) at a touching footprint */
export const MAX_ALPHA = 210; // the floor is near-black: a 150 footprint was invisible at the default view (Oct 18)
/** coverage of the broad ambient pad under the whole piece (the room light it blocks), 0–0.85 */
export const PAD = 0.32;

export function contactShadow(boxes: Box[], res = 256): ContactShadow | null {
  if (!boxes.length) return null;
  let floorY = Infinity, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const b of boxes) { floorY = Math.min(floorY, b.min[1]); x0 = Math.min(x0, b.min[0]); z0 = Math.min(z0, b.min[2]); x1 = Math.max(x1, b.max[0]); z1 = Math.max(z1, b.max[2]); }
  const margin = Math.max(120, 0.12 * Math.max(x1 - x0, z1 - z0));
  const fx0 = x0, fx1 = x1, fz0 = z0, fz1 = z1; // the piece's plan footprint
  x0 -= margin; z0 -= margin; x1 += margin; z1 += margin;
  const sx = x1 - x0, sz = z1 - z0, k = res / Math.max(sx, sz);
  const w = Math.max(8, Math.round(sx * k)), h = Math.max(8, Math.round(sz * k));
  const occ = new Float32Array(w * h); // product of (1 - coverage) per cell
  occ.fill(1);
  for (const b of boxes) {
    const lift = b.min[1] - floorY;
    const s = Math.exp(-lift / FADE_MM);
    if (s < 0.05) continue;
    const r = Math.min(margin, 24 + lift * 0.35 + 0.15 * Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2])); // softness (mm)
    const ax = b.min[0] - r, bx = b.max[0] + r, az = b.min[2] - r, bz = b.max[2] + r;
    const i0 = Math.max(0, Math.floor((ax - x0) / sx * w)), i1 = Math.min(w - 1, Math.ceil((bx - x0) / sx * w));
    const j0 = Math.max(0, Math.floor((az - z0) / sz * h)), j1 = Math.min(h - 1, Math.ceil((bz - z0) / sz * h));
    const soft = (lo: number, hi: number, v: number) => { const d = Math.max(lo - v, v - hi, 0); const t = Math.max(0, 1 - d / r); return t * t * (3 - 2 * t); };
    for (let j = j0; j <= j1; j++) {
      const z = z0 + (j + 0.5) / h * sz, fz = soft(b.min[2], b.max[2], z);
      if (!fz) continue;
      for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) / w * sx, c = s * fz * soft(b.min[0], b.max[0], x);
        if (c) occ[j * w + i] *= 1 - 0.85 * c;
      }
    }
  }
  // ambient pad: a broad soft darkening under the whole piece (even a table whose only contacts are four legs sits on
  // a darker patch of floor), feathered over most of the margin
  const pr = margin * 0.9, sm = (lo: number, hi: number, v: number) => { const d = Math.max(lo - v, v - hi, 0); const t = Math.max(0, 1 - d / pr); return t * t * (3 - 2 * t); };
  for (let j = 0; j < h; j++) { const fz = sm(fz0 + pr * 0.4, fz1 - pr * 0.4, z0 + (j + 0.5) / h * sz); if (!fz) continue; for (let i = 0; i < w; i++) { const c = fz * sm(fx0 + pr * 0.4, fx1 - pr * 0.4, x0 + (i + 0.5) / w * sx); if (c) occ[j * w + i] *= 1 - PAD * c; } }
  const data = new Uint8Array(w * h * 4);
  for (let n = 0; n < w * h; n++) data[n * 4 + 3] = Math.min(255, Math.round(MAX_ALPHA * (1 - occ[n]) / 0.85));
  return { data, w, h, x0, z0, sx, sz, floorY };
}

/**
 * Colour fidelity of a real-browser snapshot (media-dev/snaps/<name>.txt from npm run snap): per material slot, the
 * median on-screen colour of its parts' flat faces vs the slot's JSON hex, as CIEDE2000 ΔE.
 *   tsx scripts/snap-colors.mts <snap name> <import json path> [--face top|front|best]
 * "lit face": the face with the most samples among top / +x / +z / -x / -z (bottom faces are skipped).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { de2000Lab, srgbToLab } from './lib/deltaE';
const [name, json] = process.argv.slice(2);
const txt = readFileSync(resolve('media-dev/snaps', `${name}.txt`), 'utf8');
const meta = JSON.parse(txt.slice(0, txt.indexOf('\n\n'))).meta as { probes: Record<string, Record<string, { n: number; srgb: number[]; hex: string }>> };
const file = JSON.parse(readFileSync(resolve(json.replace(/^\//, '')), 'utf8'));
const mats = new Map<string, { name: string; color?: string; kind?: string }>((file.materials ?? []).map((m: any) => [m.id, m]));
const lab = (rgb: number[]) => srgbToLab(rgb);
export const de2000 = de2000Lab;
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const bySlot = new Map<string, { parts: string[]; rgb: number[][]; n: number; faces: string[] }>();
for (const p of file.parts) {
  const pr = meta.probes?.[p.id]; if (!pr || !p.materialId) continue;
  const kind = mats.get(p.materialId)?.kind ?? '';
  const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  // metals have no diffuse colour: a face shows the base tint only where it mirrors something bright (the studio's
  // key / band), the other faces go dark copper / steel on purpose; so metals are judged on their brightest face
  const faces = Object.entries(pr).filter(([f, v]) => f !== 'bottom' && v.n >= 4);
  const best = (/metal/.test(kind) || /metal/.test(p.materialId) ? faces.sort((x, y) => lum(y[1].srgb) - lum(x[1].srgb)) : faces.sort((x, y) => y[1].n - x[1].n))[0];
  if (!best) continue;
  const s = bySlot.get(p.materialId) ?? { parts: [], rgb: [], n: 0, faces: [] };
  s.parts.push(p.id); s.rgb.push(best[1].srgb); s.n += best[1].n; s.faces.push(best[0]); bySlot.set(p.materialId, s);
}
console.log(`| slot | material | JSON hex | measured (median lit face) | ΔE00 (CIEDE2000) vs JSON hex | samples | note |`);
console.log(`|---|---|---|---|---|---|---|`);
for (const [slot, s] of bySlot) {
  const m = mats.get(slot); if (!m?.color) continue;
  const med = [0, 1, 2].map((ch) => { const v = s.rgb.map((x) => x[ch]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const hex = `#${med.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  console.log(`| ${slot} | ${m.name.slice(0, 40)} | ${m.color} | ${hex} | ${de2000(lab(hexRgb(m.color)), lab(med)).toFixed(1)} | ${s.n} (${s.parts.length} parts) | ${s.n < 30 ? 'mostly hidden: not judged' : /metal/.test(slot) ? `brightest face (${[...new Set(s.faces)].join('/')})` : ''} |`);
}

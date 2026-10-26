/** Writes media/recliner-flat-steel.json: every flat steel part (outline loops + hole circles) from src/recliner-parts.ts. */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { flatSteelParts } from '../src/recliner-parts';

await initCSGNode();
const parts = flatSteelParts();
const r2 = (v: number) => Math.round(v * 100) / 100;
const out = parts.map((p) => ({
  ...p,
  outline: { outer: p.outline.outer.map((q) => [r2(q.x), r2(q.y)]), inner: p.outline.inner.map((l) => l.map((q) => [r2(q.x), r2(q.y)])) },
  holes: p.holes.map((h) => ({ ...h, c: [r2(h.c.x), r2(h.c.y)] })),
  bbox: [r2(Math.max(...p.outline.outer.map((q) => q.x))), r2(Math.max(...p.outline.outer.map((q) => q.y)))],
}));
const file = resolve(dirname(fileURLToPath(import.meta.url)), '../media/recliner-flat-steel.json');
writeFileSync(file, JSON.stringify({ generatedBy: 'tools/export-flat-steel.mts (src/recliner-parts.ts flatSteelParts())', frame: 'x = along the chair (world z, + toward the feet), y = up; mm; origin = outline min corner', parts: out }, null, 1) + '\n');
for (const p of out) console.log(`${p.name.padEnd(28)} qty ${p.qty}  ${p.thicknessMm} mm ${p.material.padEnd(17)} ${p.bbox[0]} × ${p.bbox[1]}  holes ${p.holes.map((h) => `Ø${h.d}`).join(' ')}${p.outline.inner.length ? `  cut-outs ${p.outline.inner.length}` : ''}`);
console.log(`→ ${file}`);

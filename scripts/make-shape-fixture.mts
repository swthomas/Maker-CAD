// Writes the local 1.1 profile.shape variant of Bench's older dining-table-stone (scripts/lib/shapeVariant.ts)
// for ?import= / Bench's checker. The tests build it in memory; scripts/fixtures/design-json/dining-table-stone.shape.tcf.json
// is Bench's own r5 example now (copied from /workspace/tcf-site/docs/examples/dining-table-stone.tcf.json).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shapeVariant } from './lib/shapeVariant';
const out = join(mkdtempSync(join(tmpdir(), 'shape-fix-')), 'dining-table-stone.border-shape.tcf.json');
writeFileSync(out, JSON.stringify(shapeVariant(), null, 2) + '\n');
console.log(`wrote ${out}`);

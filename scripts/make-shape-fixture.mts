// Writes the local 1.1 profile.shape variant of Bench's older dining-table-stone (scripts/lib/shapeVariant.ts) to /tmp
// for ?import= / Bench's checker. The tests build it in memory; scripts/fixtures/design-json/dining-table-stone.shape.tcf.json
// is Bench's own r5 example now (copied from /workspace/tcf-site/docs/examples/dining-table-stone.tcf.json).
import { writeFileSync } from 'node:fs';
import { shapeVariant } from './lib/shapeVariant';
const out = '/tmp/dining-table-stone.border-shape.tcf.json';
writeFileSync(out, JSON.stringify(shapeVariant(), null, 2) + '\n');
console.log(`wrote ${out}`);

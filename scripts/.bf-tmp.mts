import { readFileSync } from 'node:fs';
import { readImport, toImportFile } from '../src/importFormat';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
for (const f of process.argv.slice(2)) {
  const t = readFileSync(f, 'utf8'), r = readImport(t), sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  const prm = sd.state.piece!.parameters; const k = 'width' in prm && prm.width.expression === undefined ? 'width' : Object.keys(prm).find((x) => /width|depth/i.test(x) && prm[x].expression === undefined)!;
  console.log(f.split('/').pop(), k, sd.setParameter(k, (prm[k].value as number) + 100));
  const o: any = toImportFile(sd.state.parts ?? [], sd.state.piece, {});
  const raw = JSON.parse(t);
  for (const b of o.tcf.manufacturing.bom) if (b.unit === 'bf') console.log('  ', b.id, raw.tcf.manufacturing.bom.find((x: any) => x.id === b.id)?.quantity, '→', b.quantity, b.slot, (b.fromCutList ?? []).length);
  console.log('  createdAt', o.tcf.design?.revision?.createdAt ?? o.tcf.revision?.createdAt);
}

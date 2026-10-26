/**
 * npm run export:fab — fabrication packages through the same code as the in-app Fabrication button:
 *   media/fab/recliner/ + media/fab/recliner-fab.zip   (Mission recliner, stowed pose)
 *   media/fab/sample-plate/ + media/fab/sample-plate-fab.zip (sketch plate with holes + oak base with a through cut)
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { fabPackageForEditor, type FabPackage } from '../src/fab';
import { samplePlateDocument } from '../src/samplePlate';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
await initCSGNode();
const STAMP = process.env.FAB_TIMESTAMP ?? new Date().toISOString().slice(0, 19);

function write(pkg: FabPackage, dir: string, zipName: string): void {
  const out = `${media}/fab/${dir}`;
  rmSync(out, { recursive: true, force: true });
  for (const [path, data] of pkg.files) {
    mkdirSync(dirname(`${out}/${path}`), { recursive: true });
    writeFileSync(`${out}/${path}`, data);
  }
  writeFileSync(`${media}/fab/${zipName}`, pkg.zip);
  const by = (c: string) => pkg.groups.filter((g) => g.category === c);
  const sum = (c: string) => by(c).reduce((s, g) => s + g.qty, 0);
  const flatMetal = pkg.groups.filter((g) => g.category === 'metal' && g.flat);
  console.log(`export:fab → media/fab/${dir}/ (${pkg.files.size} files) + media/fab/${zipName} (${(pkg.zip.length / 1024).toFixed(0)} KB)`);
  console.log(`  metal ${by('metal').length} kinds / ${sum('metal')} pcs (${flatMetal.length} flat DXF kinds, ${flatMetal.reduce((s, g) => s + g.qty, 0)} pcs) · wood ${by('wood').length} / ${sum('wood')} · hardware ${by('hardware').length} / ${sum('hardware')} · upholstery ${by('upholstery').length} · other ${by('other').length}`);
  for (const w of pkg.warnings) console.log(`  warn: ${w}`);
}

mkdirSync(`${media}/fab`, { recursive: true });
const t0 = Date.now();
write(fabPackageForEditor({ shapes: [], solids: [], selectedId: null }, true, { name: 'recliner', timestamp: STAMP }), 'recliner', 'recliner-fab.zip');
write(fabPackageForEditor(samplePlateDocument(), false, { name: 'sample-plate', timestamp: STAMP }), 'sample-plate', 'sample-plate-fab.zip');
console.log(`export:fab done in ${Date.now() - t0} ms`);

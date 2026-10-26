/**
 * The local 1.1 variant of Bench's (older) dining-table-stone: top-frame driven by a bindable profile.shape. Built in
 * memory from scripts/fixtures/design-json/bench-draft/dining-table-stone.tcf.json (it used to be written to
 * dining-table-stone.shape.tcf.json, which is now Bench's own r5 example, copied from tcf-site).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shapePolygon } from '../../src/importFormat/shape';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const SHAPE_VARIANT_SRC = 'scripts/fixtures/design-json/bench-draft/dining-table-stone.tcf.json';
export function shapeVariant(): Record<string, any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const f = JSON.parse(readFileSync(resolve(repo, SHAPE_VARIANT_SRC), 'utf8'));
  f.formatVersion = '1.1';
  const tf = f.parts.find((p: { id: string }) => p.id === 'top-frame');
  const shape = { kind: 'rounded-rect', width: 1830, height: 915, radius: 6, holes: [{ kind: 'rect', width: 1630, height: 715 }] };
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  tf.profile = { ...tf.profile, shape, outer: shapePolygon(shape as never).map((q) => q.map(r3)), holes: [shapePolygon(shape.holes[0] as never).map((q) => q.map(r3))] };
  Object.assign(tf.bind, { 'profile.shape.width': 'width', 'profile.shape.height': 'depth', 'profile.shape.holes.0.width': 'width - 2 * border', 'profile.shape.holes.0.height': 'depth - 2 * border' });
  f.piece.title = `${f.piece.title} (profile.shape test variant)`;
  return f;
}

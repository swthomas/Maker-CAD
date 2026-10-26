/**
 * TEST-ONLY FieldMap. These wire names are NOT Bench's: they exist to exercise src/importFormat/extensions.ts until
 * Bench's draft (tcf-site docs/design-json.schema.json) arrives. Do not ship, document or copy them into an exporter.
 */
import type { FieldMap } from '../../../src/importFormat/extensions';

export const TEST_MAP: FieldMap = {
  id: 'mill-test-map',
  block: 'x-mill-test',
  schema: 'schema', version: 'version',
  piece: { precision: 'precision', notes: 'notes', profiles: 'profiles', materials: 'materials', accents: 'accents', cutList: 'cutList', hardware: 'hardware', constraints: 'constraints', parts: 'parts' },
  partKey: 'x-mill-test',
  precisionValues: { measured: 'precise', guess: 'estimated', stock: 'derived' },
  profile: { id: 'id', label: 'label', outer: 'outer', radii: 'radii', holes: 'holes', notes: 'notes' },
  material: { subkind: 'class', vendor: 'vendor', thicknessMm: 'thicknessMm', gauge: 'gauge', figure: 'figure', appearance: 'look', notes: 'notes' },
  vendor: { id: 'id', name: 'name', productId: 'product', sku: 'sku', url: 'url' },
  accent: { id: 'id', label: 'label', materialId: 'material', kind: 'kind', treatment: 'treatment', parts: 'parts', enabled: 'on', drives: 'drives', notes: 'notes', driveParam: 'param', driveValue: 'value', driveExpression: 'expr', driveOffValue: 'without', driveReason: 'why' },
  part: { precision: 'precision', fieldPrecision: 'fields', profileId: 'profile', accents: 'accents', grain: 'grain', process: 'process', finish: 'finish', cut: 'cut', hardwareKit: 'kit', notes: 'notes' },
  cut: { parts: 'parts', label: 'label', qty: 'qty', materialId: 'material', finished: 'finished', rough: 'rough', stock: 'stock', precision: 'precision', notes: 'notes', length: 'l', width: 'w', thickness: 't' },
  kit: { id: 'id', name: 'name', vendor: 'vendor', qty: 'qty', items: 'items', parts: 'parts', notes: 'notes' },
  constraint: { id: 'id', type: 'type', parts: 'parts', refs: 'refs', value: 'value', unit: 'unit', text: 'text', source: 'source' },
};

/** Sample fabrication model: a 6 mm A36 mounting plate with 4 bolt holes, a slot and a centre bore, plus a 12 mm oak base with a through notch. */
import type { DocumentState } from './types';

export function samplePlateDocument(): DocumentState {
  return {
    shapes: [
      { id: 'plate', kind: 'rect', x: 0, y: 0, w: 300, h: 200 },
      { id: 'bolt-1', kind: 'circle', cx: 20, cy: 20, r: 4.5 },
      { id: 'bolt-2', kind: 'circle', cx: 280, cy: 20, r: 4.5 },
      { id: 'bolt-3', kind: 'circle', cx: 280, cy: 180, r: 4.5 },
      { id: 'bolt-4', kind: 'circle', cx: 20, cy: 180, r: 4.5 },
      { id: 'bore', kind: 'circle', cx: 150, cy: 100, r: 15 },
      { id: 'slot', kind: 'rect', x: 110, y: 150, w: 80, h: 20 },
      { id: 'base', kind: 'rect', x: 0, y: -260, w: 300, h: 200 },
      { id: 'notch', kind: 'rect', x: 120, y: -90, w: 60, h: 40 },
      { id: 'base-hole', kind: 'circle', cx: 40, cy: -220, r: 5 },
    ],
    solids: [
      { id: 'plate-solid', sourceShapeId: 'plate', kind: 'box', width: 300, height: 200, depth: 6, cx: 150, cy: 100, material: 'steel-A36' },
      { id: 'base-solid', sourceShapeId: 'base', kind: 'box', width: 300, height: 200, depth: 12, cx: 150, cy: -160, material: 'oak' },
      { id: 'notch-cut', sourceShapeId: 'notch', kind: 'box', width: 60, height: 40, depth: 12, cx: 150, cy: -70, op: 'cut' },
    ],
    selectedId: null,
  };
}

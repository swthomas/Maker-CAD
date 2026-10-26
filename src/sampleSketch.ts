/** A small, fully-dimensioned sample sketch (a 300 × 200 cutting board) used by export-samples and tests. */
import type { DocumentState, Shape } from './types';

export const SAMPLE_SHAPES: Shape[] = [
  { id: 'board', kind: 'rect', x: 0, y: 0, w: 300, h: 200 },
  { id: 'slot', kind: 'rect', x: 110, y: 160, w: 80, h: 20 },
  { id: 'hole-1', kind: 'circle', cx: 20, cy: 20, r: 4 },
  { id: 'hole-2', kind: 'circle', cx: 280, cy: 20, r: 4 },
  { id: 'hole-3', kind: 'circle', cx: 280, cy: 180, r: 4 },
  { id: 'hole-4', kind: 'circle', cx: 20, cy: 180, r: 4 },
  { id: 'handle', kind: 'circle', cx: 150, cy: 100, r: 15 },
  { id: 'groove', kind: 'line', a: { x: 20, y: 40 }, b: { x: 280, y: 40 }, constraint: 'h' },
  { id: 'brace', kind: 'line', a: { x: 40, y: 60 }, b: { x: 100, y: 140 } },
];

export const SAMPLE_COUNTS = { LINE: 2, CIRCLE: 5, RECT: 2 };

export function sampleDocument(): DocumentState {
  return {
    shapes: structuredClone(SAMPLE_SHAPES),
    solids: [{ id: 'board-solid', sourceShapeId: 'board', kind: 'box', width: 300, height: 200, depth: 19, cx: 150, cy: 100 }],
    selectedId: null,
  };
}

/** Pose used for the sample recliner STL and the review still. */
export const SAMPLE_RECLINER_POSE = { leverT: 1 };

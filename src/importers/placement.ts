/** Where imports land (Phase 7 polish): "beside" puts the new geometry to the +X side of everything already in the
 * model, with a gap, bottoms aligned on Y (and Z for 3D); "origin" keeps the file's own coordinates. */
export type Placement = 'beside' | 'origin';
export const PLACE_GAP = 20;
export type Box3 = [number, number, number, number, number, number];

/** Union of boxes, or null when there are none. */
export function unionBox(boxes: Box3[]): Box3 | null {
  if (!boxes.length) return null;
  return boxes.reduce<Box3>((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3]), Math.max(a[4], b[4]), Math.max(a[5], b[5])], [...boxes[0]] as Box3);
}

/** Translation that moves `incoming` beside `existing` (zero when nothing exists yet or placement is origin). */
export function besideOffset(existing: Box3 | null, incoming: Box3 | null, place: Placement = 'beside', gap = PLACE_GAP): [number, number, number] {
  if (place === 'origin' || !existing || !incoming) return [0, 0, 0];
  return [existing[3] + gap - incoming[0], existing[1] - incoming[1], existing[2] - incoming[2]];
}

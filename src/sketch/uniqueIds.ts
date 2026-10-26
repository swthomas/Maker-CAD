/** Shape ids must be unique (the constraint solver keys every point and curve by them). */
import { createId, type Shape } from '../types';

/** First duplicated shape id, or null. */
export function duplicateId(shapes: { id: string }[]): string | null {
  const seen = new Set<string>();
  for (const s of shapes) { if (seen.has(s.id)) return s.id; seen.add(s.id); }
  return null;
}
/** Keep the first shape with each id; give later duplicates fresh ids. Constraints keep pointing at the first. */
export function uniqueShapeIds(shapes: Shape[]): { shapes: Shape[]; renamed: number } {
  const seen = new Set<string>();
  let renamed = 0;
  const out = shapes.map((s) => {
    if (!seen.has(s.id)) { seen.add(s.id); return s; }
    renamed++;
    let id = createId(s.kind);
    while (seen.has(id)) id = createId(s.kind);
    seen.add(id);
    return { ...s, id };
  });
  return { shapes: renamed ? out : shapes, renamed };
}

import type { DocumentState } from './types';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 shapes, 2 timeline features, 1 sheet-metal part, …": every non-empty kind of item in the model, or "empty". */
export function docSummary(d: Partial<DocumentState>): string {
  const items: [number, string, string?][] = [
    [d.shapes?.length ?? 0, 'shape'],
    [d.constraints?.length ?? 0, 'constraint'],
    [d.solids?.length ?? 0, 'solid'],
    [d.timeline?.features.length ?? 0, 'timeline feature'],
    [d.parts?.length ?? 0, 'part'],
    [d.sheetMetal?.length ?? 0, 'sheet-metal part'],
    [d.meshes?.length ?? 0, 'mesh body', 'mesh bodies'],
    [d.assembly?.components.length ?? 0, 'component'],
    [d.assembly?.joints.length ?? 0, 'joint'],
    [d.drawing?.sheets.length ?? 0, 'drawing sheet'],
  ];
  const out = items.filter(([n]) => n > 0).map(([n, a, b]) => plural(n, a, b));
  return out.length ? out.join(', ') : 'empty';
}

/**
 * The look an imported part is drawn with, from its JSON material (no per-part Appearance… override): the one rule
 * the viewport (main.ts appearanceOf) and the node dump / audit share. The slot's own JSON colour tints the look;
 * honed stone gets the honed variant.
 */
import type { PartDef, PieceState } from './importFormat/types';
import { appearanceForImport } from './render/importLooks';
import { appearanceById, HONED, isHonedFinish, TINT } from './render/materials';

export function importPartLook(p: PartDef, piece: PieceState | null | undefined): string {
  const mat = piece?.materials.find((x) => x.id === p.materialId);
  const look = appearanceForImport(mat, p.materialId ? piece?.ext?.materials?.[p.materialId] : undefined);
  const hon = mat?.kind === 'stone' && isHonedFinish(mat.finish) && look !== 'clay' ? HONED : '';
  return mat?.color && /^#[0-9a-f]{6}$/i.test(mat.color) && look !== 'clay' ? look + TINT(mat.color) + hon : look + hon;
}

/** the material kind a look draws as (wood, metal, stone, leather, fabric, plastic …) */
export const lookKind = (look: string): string => appearanceById(look.split('~')[0]).kind;

/** does a drawn look kind fit the JSON material kind? (upholstery → leather or fabric; 'other' → anything) */
export function lookFitsMaterial(jsonKind: string | undefined, drawn: string): boolean {
  if (!jsonKind || jsonKind === 'other') return true;
  if (jsonKind === 'upholstery') return drawn === 'leather' || drawn === 'fabric';
  return drawn === jsonKind;
}

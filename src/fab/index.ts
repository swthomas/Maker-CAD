/** Fabrication export for whatever is in the editor: sketch bodies + (optionally) the recliner. */
import type { DocumentState } from '../types';
import { buildFabPackage, type FabPackage } from './export';
import { partsFromSketch } from './fromSketch';
import { partsFromImported } from './fromParts';
import { reclinerFabParts } from './recliner';
import { partsFromSheetMetal } from './fromSheetMetal';

export { buildFabPackage, type FabPackage } from './export';
export { validateFabDXF, flatPartDXF } from './dxf';

export function fabPackageForEditor(state: DocumentState, withRecliner: boolean, opts: { name?: string; timestamp?: string } = {}): FabPackage {
  const sk = partsFromSketch(state);
  const sm = partsFromSheetMetal(state);
  const im = state.parts?.length ? partsFromImported(state) : { parts: [], warnings: [] };
  const rc = withRecliner ? reclinerFabParts() : { parts: [], warnings: [], approximations: [] };
  const pieceSlug = state.piece?.meta.title ? state.piece.meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : '';
  const name = opts.name ?? (im.parts.length && !sk.parts.length && !withRecliner ? pieceSlug || 'piece' : withRecliner && !sk.parts.length && !im.parts.length ? 'recliner' : withRecliner || im.parts.length ? 'maker-cad-model' : !sk.parts.length && sm.parts.length ? 'sheet-metal-parts' : 'sketch-parts');
  const approximations = [...rc.approximations];
  if (im.parts.length) {
    approximations.push('Imported parts are exported as modelled: edge profiles (roundovers, chamfers) and joinery (tenons, dowels, screws) are listed in the manifest notes but are NOT cut into the DXF/STEP/STL.');
    if (state.piece?.meta.estimated || state.parts!.some((p) => p.estimated)) approximations.push(`Dimensions of “${state.piece?.meta.title ?? 'the piece'}” are ESTIMATED by the source (${state.piece?.meta.source?.app ?? 'import'}) — verify every size before cutting.`);
  }
  return buildFabPackage(name, [...sk.parts, ...im.parts, ...rc.parts, ...sm.parts], {
    warnings: [...sk.warnings, ...im.warnings, ...rc.warnings, ...sm.warnings],
    approximations,
    timestamp: opts.timestamp,
    sourceNote: [sk.parts.length ? 'sketch bodies' : '', sm.parts.length ? `${sm.parts.length} sheet-metal part${sm.parts.length > 1 ? 's' : ''}` : '', im.parts.length ? `imported piece “${state.piece?.meta.title ?? 'piece'}”` : '', withRecliner ? 'the Mission recliner at the stowed pose' : ''].filter(Boolean).join(' + ') || 'sketch bodies',
  });
}

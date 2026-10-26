/** Phase 6: sheet-metal parts → FabParts. The DXF is the flat pattern with its bend lines; STEP / STL are the folded part. */
import type { DocumentState } from '../types';
import { buildSheetMetal, type SheetMetalPart } from '../sheetmetal/model';
import { materialInfo, type FabPart } from './types';

export function partsFromSheetMetal(state: Pick<DocumentState, 'sheetMetal'>): { parts: FabPart[]; warnings: string[] } {
  const parts: FabPart[] = [], warnings: string[] = [];
  for (const p of state.sheetMetal ?? []) {
    const b = buildSheetMetal(p);
    if (!b.ok) { warnings.push(`${p.name}: not exported — ${b.errors.join(' ')}`); continue; }
    parts.push(fabPartOf(p, b));
    for (const w of b.warnings) warnings.push(`${p.name}: ${w}`);
  }
  return { parts, warnings };
}
export function fabPartOf(p: SheetMetalPart, b: ReturnType<typeof buildSheetMetal>): FabPart {
  const info = materialInfo(p.rules.material), n = b.bends.length;
  const notes = [`${p.rules.label}`, n ? `press brake: ${n} bend${n > 1 ? 's' : ''} (${b.bends.map((x) => `${x.label} ${x.up ? 'UP' : 'DOWN'} ${+x.angle.toFixed(2)}°`).join(', ')}), inside R${+p.rules.radius.toFixed(2)}, K ${p.rules.k}` : 'flat (no bends)'];
  return {
    name: p.name, material: info.id, category: 'metal', thickness: p.rules.thickness, flat: b.flat, mesh: b.mesh,
    process: p.rules.thickness > 12.7 ? 'waterjet' : 'laser', notes, sources: [`sheetmetal:${p.id}`],
    bends: b.bends.map((x) => ({ label: x.label, angle: x.angle, up: x.up, radius: x.radius, kFactor: p.rules.k, line: x.line })),
  };
}

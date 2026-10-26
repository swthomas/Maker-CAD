/** Fabrication-export part model (shared by every source: sketch bodies, the recliner, future assemblies). */
import type { IndexedMesh, Pt } from '../csg';
import type { Loop } from '../bodies';

export type FabCategory = 'metal' | 'wood' | 'plastic' | 'hardware' | 'upholstery' | 'other';
export type FabProcess = 'laser' | 'waterjet' | 'cnc' | 'wood' | 'weld' | 'purchased' | 'upholstery';

/** A flat profile in mm: exactly one closed outer loop plus holes (true circles where possible). */
export interface FlatOutline { outer: Loop; holes: Loop[] }

/** One physical component as produced by a source, before grouping. */
export interface FabPart {
  name: string;
  material: string;
  category: FabCategory;
  /** Plate / board thickness for flat parts (mm). */
  thickness?: number;
  /** 2D profile for flat parts (laser/waterjet/CNC). */
  flat?: FlatOutline;
  /** Part-local mesh, mm, Z up. For flat parts this is regenerated from `flat` so DXF, STEP and STL agree. */
  mesh: IndexedMesh;
  process?: FabProcess;
  notes?: string[];
  /** Free-form spec for purchased hardware (e.g. "Ø10 × 24 shoulder bolt"). */
  spec?: string;
  /** Where it came from (body/part ids), for traceability. */
  sources: string[];
  /** Sheet metal: the bends of the flat pattern (bend centre lines go on the DXF's BEND layer). */
  bends?: FabBend[];
  /** True-arc DXF from the source's exact profile (written as `<stem>.exact.dxf` beside the polyline DXF). */
  exactDxf?: string;
  /** How many of this exact part (default 1); identical parts are also grouped automatically. */
  qty?: number;
}

/** Identical parts grouped, with output file names. */
export interface FabGroup extends FabPart {
  qty: number;
  slug: string;
  signature: string;
  bbox: [number, number, number];
  files: string[];
  warnings: string[];
}

export interface FabBend { label: string; angle: number; up: boolean; radius: number; kFactor: number; line: [Pt, Pt] }

export interface MaterialInfo { id: string; label: string; category: FabCategory; flatProcess: FabProcess }
export const MATERIALS: MaterialInfo[] = [
  { id: 'steel-A36', label: 'Mild steel A36', category: 'metal', flatProcess: 'laser' },
  { id: 'steel-S275', label: 'Structural steel S275', category: 'metal', flatProcess: 'laser' },
  { id: 'steel-S355', label: 'Structural steel S355', category: 'metal', flatProcess: 'laser' },
  { id: 'stainless-304', label: 'Stainless 304', category: 'metal', flatProcess: 'laser' },
  { id: 'aluminum-5052', label: 'Aluminium 5052', category: 'metal', flatProcess: 'laser' },
  { id: 'aluminum-6061', label: 'Aluminium 6061', category: 'metal', flatProcess: 'laser' },
  { id: 'oak', label: 'Oak', category: 'wood', flatProcess: 'wood' },
  { id: 'walnut', label: 'Walnut', category: 'wood', flatProcess: 'wood' },
  { id: 'plywood-birch', label: 'Birch plywood', category: 'wood', flatProcess: 'cnc' },
  { id: 'mdf', label: 'MDF', category: 'wood', flatProcess: 'cnc' },
  { id: 'acrylic', label: 'Acrylic', category: 'plastic', flatProcess: 'laser' },
  { id: 'hdpe', label: 'HDPE', category: 'plastic', flatProcess: 'cnc' },
];
/** Materials defined by an imported piece (registered when it is exported; ids may shadow nothing in MATERIALS). */
const EXTRA = new Map<string, MaterialInfo>();
export function registerMaterial(info: MaterialInfo): void {
  if (!MATERIALS.some((m) => m.id === info.id)) EXTRA.set(info.id, info);
}
export function materialInfo(id: string | undefined): MaterialInfo {
  const known = MATERIALS.find((m) => m.id === id) ?? (id ? EXTRA.get(id) : undefined);
  if (known) return known;
  if (id && /^(steel|stainless|alumin|brass|copper)/i.test(id)) return { id, label: id, category: 'metal', flatProcess: 'laser' };
  return { id: id || 'unspecified', label: id || 'Unspecified', category: 'other', flatProcess: 'cnc' };
}

export type { Loop, Pt };

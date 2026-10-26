import type { PartDef, PieceState } from './importFormat/types';
import type { SketchConstraint } from './sketch/constraints';
export type { SketchConstraint } from './sketch/constraints';

export type Tool =
  | 'select' | 'line' | 'rect' | 'circle' | 'extrude'
  | 'arc' | 'polygon' | 'slot'
  | 'offset' | 'trim' | 'extend' | 'fillet' | 'chamfer' | 'mirror' | 'dimension'
  | 'coincident' | 'parallel' | 'perpendicular' | 'tangent' | 'equal' | 'fix' | 'horizontal' | 'vertical';

export interface Point {
  x: number;
  y: number;
}

/** Fields every sketch shape can carry. */
export interface ShapeBase {
  /** Construction geometry: drawn dashed, used by constraints/snaps, never a profile, never exported. */
  construction?: boolean;
}

export interface LineShape extends ShapeBase {
  id: string;
  kind: 'line';
  a: Point;
  b: Point;
  /** Optional persistent constraints, enforced on every edit. */
  constraint?: 'h' | 'v';
  lockLength?: boolean;
}

export interface RectShape extends ShapeBase {
  id: string;
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CircleShape extends ShapeBase {
  id: string;
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
}

/** Circular arc, counter-clockwise from angle a0 to a1 (radians, a0 < a1 ≤ a0 + 2π). */
export interface ArcShape extends ShapeBase {
  id: string;
  kind: 'arc';
  cx: number;
  cy: number;
  r: number;
  a0: number;
  a1: number;
}

export type Shape = LineShape | RectShape | CircleShape | ArcShape;

export interface Solid {
  id: string;
  sourceShapeId: string;
  kind: 'box' | 'cylinder';
  /** Sketch plane size in world units (same as sketch coords) */
  width: number;
  height: number;
  depth: number;
  /** Center of the extruded solid in sketch XY (mm, Y up), extruded up from the plane */
  cx: number;
  cy: number;
  /** 'new' (default) adds a body; 'cut' subtracts this prism (from the top of each body it overlaps, `depth` deep). */
  op?: 'new' | 'cut';
  /** Stock material for fabrication export, e.g. 'steel-A36', 'oak'. */
  material?: string;
}

/** A 3D part with its own position + rotation (box / cylinder / extrusion) — the maker-cad.import part model. */
export type Part3D = PartDef;

export interface DocumentState {
  shapes: Shape[];
  solids: Solid[];
  selectedId: string | null;
  /** Free-standing 3D parts (imported pieces); optional so older call sites and files keep working. */
  parts?: Part3D[];
  /** Metadata of the imported piece (brief, images, materials, parameters, constraints). */
  piece?: PieceState | null;
  /** Selected 3D parts (a part, or a whole group). */
  selectedPartIds?: string[];
  /** Sketch constraints and driving dimensions (solved by planegcs). */
  constraints?: SketchConstraint[];
  /** Multi-selection of sketch shapes (selectedId is the primary / last picked). */
  selectedIds?: string[];
  /** Selected constraint (glyph or dimension), for delete / edit. */
  selectedConstraint?: string | null;
  /** Phase 2 parametric timeline (B-rep features). */
  timeline?: import('./features/types').Timeline;
  /** Phase 3 assembly: components, instances, joints. */
  assembly?: import('./assembly/types').Assembly;
  /** Phase 4: Mass-properties material per body / instance id (density library ids). */
  materials?: Record<string, string>;
  /** Appearance (PBR look from src/render/materials.ts) per body / instance / part id; missing = default look. */
  appearance?: Record<string, string>;
  /** Phase 5: drawing sheets. */
  drawing?: import('./drawing/types').DrawingDoc;
  /** Phase 6 sheet-metal parts (rules + base plate + flanges + bends), saved with the project. */
  sheetMetal?: import('./sheetmetal/model').SheetMetalPart[];
  /** Phase 7: STL files imported as mesh bodies (display / measure / section / mass; not B-rep). */
  meshes?: import('./importers/stlMesh').MeshBody[];
  /** Phase 7: Inspect settings (section plane, CoG / box overlays, measure filter) — saved and undoable. */
  inspect?: InspectSettings;
}

export function createId(prefix = 's'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Inspect panel settings that are part of the document (undo / redo, saved with the project). */
export interface InspectSettings { section: { on: boolean; axis: 'X' | 'Y' | 'Z'; offset: number; flip: boolean }; showCog: boolean; showBox: boolean; filter: 'any' | 'point' | 'edge' | 'face' }
export const defaultInspect = (): InspectSettings => ({ section: { on: false, axis: 'Z', offset: 0, flip: false }, showCog: true, showBox: false, filter: 'any' });

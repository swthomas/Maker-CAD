/**
 * maker-cad.import 1.x — TypeScript view of docs/import-format.schema.json (the spec: docs/import-format.md).
 * mm · right-handed · +X right · +Y up · +Z toward the front of the piece.
 */
import type { PartExt, PieceExt } from './model';

export const IMPORT_FORMAT = 'maker-cad.import';
export const IMPORT_MAJOR = 1;
/** 1.1 added `profile.shape` (bindable rect / rounded-rect outlines) and the optional `makerCad` block; 1.2 the ring,
 * arc and top-rounded shape kinds; 1.3 `profile.loft` (a lofted / tapered extrusion: one solid tapered leg). */
export const IMPORT_MINOR = 3;
export const IMPORT_VERSION = `${IMPORT_MAJOR}.${IMPORT_MINOR}`;

export interface V3 { x: number; y: number; z: number }
export interface Q4 { x: number; y: number; z: number; w: number }
export type Axis = 'x' | 'y' | 'z';
export type MaterialKind = 'wood' | 'metal' | 'stone' | 'upholstery' | 'other';

export interface ImportSource { app?: string; url?: string; sessionId?: string; version?: string; exportedAt?: string }
export interface PieceMeta {
  id: string;
  title: string;
  category?: string;
  source?: ImportSource;
  brief?: string;
  imageUrls?: string[];
  estimated?: boolean;
  notes?: string[];
}
export interface MaterialDef { id: string; name: string; kind: MaterialKind; species?: string; finish?: string; color?: string }
export interface ParameterDef { value?: number; expression?: string; unit?: 'mm' | 'deg' | 'count' | 'ratio'; min?: number; max?: number; label?: string; description?: string }
export type Pt2 = [number, number];
export type HoleDef = Pt2[] | { cx: number; cy: number; diameter: number };
export interface EdgeDef { edges?: string | string[]; type: 'roundover' | 'fillet' | 'chamfer' | 'profile' | 'break'; radius?: number; size?: number; profile?: string }
export interface JointDef { type: string; with: string; role?: 'male' | 'female' | 'both'; count?: number; params?: Record<string, number | string | boolean>; notes?: string }
export interface TransformDef { position: V3; rotation?: V3; quaternion?: Q4 }

export interface BoxDims { width: number; height: number; depth: number }
export interface CylDims { diameter: number; length: number; axis?: Axis }
export interface ExtDims { depth: number }

interface PartBase {
  id: string;
  name: string;
  group?: string;
  transform: TransformDef;
  materialId?: string;
  grain?: Axis;
  edges?: EdgeDef[];
  joinery?: JointDef[];
  bind?: Record<string, string>;
  estimated?: boolean;
  locked?: boolean;
  editable?: string[];
  notes?: string[];
  /** design-JSON extras in Maker CAD's internal model (./model.ts); never written to a 1.x import file */
  ext?: PartExt;
}
export interface BoxPart extends PartBase { kind: 'box'; dimensions: BoxDims }
export interface CylinderPart extends PartBase { kind: 'cylinder'; dimensions: CylDims }
/** 1.1: parametric outline; every number can be bound (`profile.shape.width`, `profile.shape.holes.0.width` …). */
/** 1.1: rect, rounded-rect. 1.2: ring (ellipse / circle, optional band thickness), arc (curved band: chord width, rise,
 * thickness), top-rounded (rect with an arched top: rise). Unknown kinds load with the inline outline (warning). */
export type ShapeKind = 'rect' | 'rounded-rect' | 'ring' | 'arc' | 'top-rounded';
export interface ProfileShape { kind: ShapeKind; width: number; height?: number; radius?: number; thickness?: number; rise?: number; cx?: number; cy?: number }
/** 1.3: the section at +depth/2 of a lofted extrusion (`outer` is the one at −depth/2); same point count and order as
 * `outer`, point i joined to point i by a straight side. No holes or shape with a loft. 1.2 readers draw a prism of `outer`. */
export interface LoftDef { outer: Pt2[] }
export interface ExtrusionProfile { outer: Pt2[]; holes?: HoleDef[]; shape?: ProfileShape & { holes?: ProfileShape[] }; loft?: LoftDef }
export interface ExtrusionPart extends PartBase { kind: 'extrusion'; dimensions: ExtDims; profile: ExtrusionProfile }
export type PartDef = BoxPart | CylinderPart | ExtrusionPart;

export interface ConstraintDef { type: string; parts?: string[]; value?: number; text?: string }

export interface ImportFile {
  format: typeof IMPORT_FORMAT;
  formatVersion: string | number;
  units: 'mm';
  axes?: string;
  piece: PieceMeta;
  overall?: { width: number; height: number; depth: number };
  materials?: MaterialDef[];
  parameters?: Record<string, ParameterDef>;
  parts: PartDef[];
  constraints?: ConstraintDef[];
}

/** What the document keeps about an imported piece (everything except the parts, which are editable document items). */
export interface PieceState {
  meta: PieceMeta;
  overall?: { width: number; height: number; depth: number };
  materials: MaterialDef[];
  parameters: Record<string, ParameterDef>;
  constraints: ConstraintDef[];
  /** The URL / file name it came from, and whether the built-in adapter converted it. */
  importedFrom?: string;
  adaptedFrom?: string;
  /** design-JSON extras (profiles, vendor materials, accents, cut list, hardware, structured constraints, precision) */
  ext?: PieceExt;
  /**
   * The file as it came in, for a byte-exact export of what wasn't edited: top-level fields Maker CAD doesn't model
   * (written back verbatim), the raw piece header / overall, and per part its raw JSON + the fingerprint of the part
   * as imported (a part whose export still matches it is written back as the raw JSON, inline outlines included).
   */
  source?: { top: Record<string, unknown>; absent?: string[]; order?: string[]; format?: { indent: string; eol: string; tail: string }; piece?: { raw: unknown; sig: string }; overall?: { raw: unknown; sig: string }; parts: Record<string, { raw: unknown; sig: string }> };
}

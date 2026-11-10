/**
 * Project files (*.makercad.json): the whole document as versioned JSON, plus a localStorage autosave.
 * Version 1 stores: sketch shapes (with their constraints), solids (extrude/cut operation, depth, material),
 * display units, the extrude Depth/Operation boxes, and the recliner (shown + lever angle).
 * Version 2 adds free-standing 3D parts (`parts`, the maker-cad.import part model: kind, dimensions, position,
 * rotation, material, edges, joinery, bindings) and the imported piece (`piece`: brief, images, materials,
 * parameters, constraints). Version 3 adds arcs, construction geometry and the sketch constraints + driving
 * dimensions (`constraints`, see src/sketch/constraints.ts). Version 4 adds the parametric timeline (`timeline`:
 * B-rep features, parameters, rollback; see src/features/types.ts). Older files load with an empty timeline.
 * Version 5 adds the assembly (`assembly`: components, instances, joints; see src/assembly/types.ts).
 */
import { emptyAssembly, type Assembly } from './assembly/types';
import { checkAppearanceMap } from './render/materials';
import { checkAssembly } from './assembly/ops';
import { validateImport, formatIssues } from './importFormat/validate';
import { IMPORT_FORMAT, IMPORT_VERSION, type PieceState } from './importFormat/types';
import type { DocumentState, Part3D, Shape, Solid } from './types';
import { emptyTimeline, FEATURE_LABEL, type Timeline } from './features/types';
import { constraintShapes, DIMENSION_TYPES, type SketchConstraint } from './sketch/constraints';
import type { Units } from './units';

import { emptyDrawing, SHEET_MM, type DrawingDoc } from './drawing/types';
import type { SheetMetalPart } from './sheetmetal/model';
import type { MeshBody } from './importers/stlMesh';
import { defaultInspect, type InspectSettings } from './types';
export const PROJECT_FORMAT = 'maker-cad-project';
export const PROJECT_VERSION = 8;
export const AUTOSAVE_KEY = 'maker-cad.autosave.v1';
/** '1' when the autosaved document had no unsaved changes (just imported, opened or saved), else '' */
export const AUTOSAVE_CLEAN_KEY = `${AUTOSAVE_KEY}.clean`;

export interface ProjectSettings {
  units: Units;
  depthMm: number;
  extrudeOp: 'new' | 'cut';
  recliner: { visible: boolean; leverDeg: number };
}
export interface ProjectFile extends ProjectSettings {
  format: typeof PROJECT_FORMAT;
  version: number;
  savedAt: string;
  app: string;
  shapes: Shape[];
  solids: Solid[];
  /** v2+ */
  parts?: Part3D[];
  piece?: PieceState | null;
  /** v3+ */
  constraints?: SketchConstraint[];
  /** v4+ */
  timeline?: Timeline;
  assembly?: Assembly;
  /** v6+ */
  materials?: Record<string, string>;
  drawing?: DrawingDoc;
  sheetMetal?: SheetMetalPart[];
  /** v8+ */
  meshes?: MeshBody[];
  inspect?: InspectSettings;
  /** appearance (PBR look) per body / part id — optional, written only when set (photoreal workstream) */
  appearance?: Record<string, string>;
}

export function serializeProject(doc: DocumentState, settings: ProjectSettings, savedAt = new Date().toISOString()): string {
  const file: ProjectFile = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    savedAt,
    app: 'Maker CAD',
    units: settings.units,
    depthMm: settings.depthMm,
    extrudeOp: settings.extrudeOp,
    recliner: { visible: settings.recliner.visible, leverDeg: settings.recliner.leverDeg },
    shapes: structuredClone(doc.shapes),
    solids: structuredClone(doc.solids),
    parts: structuredClone(doc.parts ?? []),
    piece: doc.piece ? structuredClone(doc.piece) : null,
    constraints: structuredClone(doc.constraints ?? []),
    timeline: structuredClone(doc.timeline ?? emptyTimeline()),
    assembly: structuredClone(doc.assembly ?? emptyAssembly()),
    materials: { ...(doc.materials ?? {}) },
    drawing: structuredClone(doc.drawing ?? emptyDrawing()),
    sheetMetal: structuredClone(doc.sheetMetal ?? []),
    meshes: structuredClone(doc.meshes ?? []),
    inspect: structuredClone(doc.inspect ?? defaultInspect()),
    ...(Object.keys(doc.appearance ?? {}).length ? { appearance: { ...doc.appearance } } : {}),
  };
  return JSON.stringify(file, null, 2) + '\n';
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function checkShape(s: unknown, i: number): Shape {
  const o = s as Record<string, unknown>;
  const where = `shapes[${i}]`;
  if (!o || typeof o !== 'object' || !str(o.id)) throw new Error(`${where}: missing id`);
  if (o.kind === 'line') {
    const a = o.a as Record<string, unknown>, b = o.b as Record<string, unknown>;
    if (!a || !b || ![a.x, a.y, b.x, b.y].every(num)) throw new Error(`${where}: line needs numeric a/b`);
    if (o.constraint !== undefined && o.constraint !== 'h' && o.constraint !== 'v') throw new Error(`${where}: bad constraint`);
    if (o.lockLength !== undefined && typeof o.lockLength !== 'boolean') throw new Error(`${where}: bad lockLength`);
  } else if (o.kind === 'rect') {
    if (![o.x, o.y, o.w, o.h].every(num)) throw new Error(`${where}: rect needs numeric x/y/w/h`);
  } else if (o.kind === 'circle') {
    if (![o.cx, o.cy, o.r].every(num)) throw new Error(`${where}: circle needs numeric cx/cy/r`);
  } else if (o.kind === 'arc') {
    if (![o.cx, o.cy, o.r, o.a0, o.a1].every(num) || !((o.r as number) > 0)) throw new Error(`${where}: arc needs numeric cx/cy/r/a0/a1`);
  } else throw new Error(`${where}: unknown kind ${JSON.stringify(o.kind)}`);
  return structuredClone(o) as unknown as Shape;
}
function checkSolid(s: unknown, i: number, shapeIds: Set<string>): Solid {
  const o = s as Record<string, unknown>;
  const where = `solids[${i}]`;
  if (!o || typeof o !== 'object' || !str(o.id) || !str(o.sourceShapeId)) throw new Error(`${where}: missing id/sourceShapeId`);
  if (!shapeIds.has(o.sourceShapeId as string)) throw new Error(`${where}: profile ${o.sourceShapeId} not in shapes`);
  if (o.kind !== 'box' && o.kind !== 'cylinder') throw new Error(`${where}: bad kind`);
  if (![o.width, o.height, o.depth, o.cx, o.cy].every(num) || !((o.depth as number) > 0)) throw new Error(`${where}: bad dimensions`);
  if (o.op !== undefined && o.op !== 'new' && o.op !== 'cut') throw new Error(`${where}: bad op`);
  if (o.material !== undefined && typeof o.material !== 'string') throw new Error(`${where}: bad material`);
  return structuredClone(o) as unknown as Solid;
}

const CONSTRAINT_TYPES = new Set(['coincident', 'horizontal', 'vertical', 'parallel', 'perpendicular', 'tangent', 'equal', 'fix', 'pointOn', 'midpoint', 'symmetric', ...DIMENSION_TYPES]);
function checkConstraints(v: unknown, shapeIds: Set<string>): SketchConstraint[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error('constraints must be an array');
  return v.map((c, i) => {
    const o = c as Record<string, unknown>;
    const where = `constraints[${i}]`;
    if (!o || typeof o !== 'object' || !str(o.cid) || !CONSTRAINT_TYPES.has(o.type as never)) throw new Error(`${where}: missing cid or unknown type ${JSON.stringify(o?.type)}`);
    if (DIMENSION_TYPES.has(o.type as never) && !num(o.value)) throw new Error(`${where}: dimension needs a numeric value`);
    const k = structuredClone(o) as unknown as SketchConstraint;
    for (const id of constraintShapes(k)) if (!shapeIds.has(id)) throw new Error(`${where}: refers to shape ${id}, which is not in shapes`);
    return k;
  });
}

function checkTimeline(v: unknown): Timeline {
  if (v === undefined || v === null) return emptyTimeline();
  const o = v as Record<string, unknown>;
  if (typeof o !== 'object' || !Array.isArray(o.features)) throw new Error('timeline.features must be an array');
  const params = (o.params ?? {}) as Record<string, unknown>;
  if (typeof params !== 'object' || Object.entries(params).some(([k, x]) => !/^[A-Za-z_]\w*$/.test(k) || !num(x))) throw new Error('timeline.params must map names to numbers');
  const seen = new Set<string>();
  o.features.forEach((f, i) => {
    const r = f as Record<string, unknown>;
    if (!r || !str(r.id) || !(String(r.type) in FEATURE_LABEL)) throw new Error(`timeline.features[${i}]: missing id or unknown type ${JSON.stringify(r?.type)}`);
    if (seen.has(r.id as string)) throw new Error(`timeline.features[${i}]: duplicate id ${r.id}`);
    seen.add(r.id as string);
  });
  const rb = o.rollback;
  if (rb !== null && rb !== undefined && !(num(rb) && rb >= 0 && rb <= o.features.length)) throw new Error('timeline.rollback out of range');
  return { features: structuredClone(o.features) as Timeline['features'], params: { ...(params as Record<string, number>) }, rollback: (rb as number | null | undefined) ?? null };
}

/** Parse + validate a project file. Throws with a readable message on anything malformed. */
function checkParts(o: Record<string, unknown>): { parts: Part3D[]; piece: PieceState | null } {
  const parts = (o.parts ?? []) as Part3D[];
  const piece = (o.piece ?? null) as PieceState | null;
  if (!Array.isArray(parts)) throw new Error('parts must be an array');
  if (piece !== null && (typeof piece !== 'object' || !piece.meta)) throw new Error('piece must be an object with meta');
  if (!parts.length) return { parts: [], piece };
  // The parts are maker-cad.import parts: validate them with the import rules.
  const v = validateImport({ format: IMPORT_FORMAT, formatVersion: IMPORT_VERSION, units: 'mm', piece: piece?.meta ?? { id: 'project', title: 'project' }, materials: piece?.materials ?? [], parameters: piece?.parameters ?? {}, parts });
  if (!v.ok) throw new Error(`parts: ${formatIssues(v.errors).slice(0, 3).join('; ')}`);
  return { parts: structuredClone(parts), piece: piece ? structuredClone(piece) : null };
}

/** Upgrade older files in place (v1 → v2: no parts, no piece). */
export function migrateProject(o: Record<string, unknown>): { from: number } {
  const from = o.version as number;
  if (from < 2) { o.parts = []; o.piece = null; o.version = 2; }
  if ((o.version as number) < 3) { o.constraints = []; o.version = 3; }
  if ((o.version as number) < 4) { o.timeline = emptyTimeline(); o.version = 4; }
  if ((o.version as number) < 5) { o.assembly = emptyAssembly(); o.version = 5; }
  if ((o.version as number) < 6) { o.materials = {}; o.drawing = emptyDrawing(); o.version = 6; }
  if ((o.version as number) < 7) { o.sheetMetal = []; o.version = 7; }
  if ((o.version as number) < 8) { o.meshes = []; o.inspect = defaultInspect(); o.version = 8; }
  return { from };
}

export function parseProject(text: string): { doc: DocumentState; settings: ProjectSettings; file: ProjectFile; migratedFrom?: number } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { throw new Error(`Not JSON: ${(e as Error).message}`); }
  const o = raw as Record<string, unknown>;
  if (!o || o.format !== PROJECT_FORMAT) throw new Error('Not a Maker CAD project (format field missing)');
  if (!num(o.version) || o.version < 1) throw new Error('Bad project version');
  if (o.version > PROJECT_VERSION) throw new Error(`Project version ${o.version} is newer than this app (${PROJECT_VERSION})`);
  if (!Array.isArray(o.shapes) || !Array.isArray(o.solids)) throw new Error('Project needs shapes[] and solids[]');
  const { from } = migrateProject(o);
  const { parts, piece } = checkParts(o);
  const shapes = o.shapes.map(checkShape);
  const ids = new Set(shapes.map((s) => s.id));
  if (ids.size !== shapes.length) throw new Error('Duplicate shape ids');
  const solids = o.solids.map((s, i) => checkSolid(s, i, ids));
  const constraints = checkConstraints(o.constraints, ids);
  const timeline = checkTimeline(o.timeline);
  const asmErr = checkAssembly(o.assembly ?? emptyAssembly());
  if (asmErr) throw new Error(asmErr);
  const assembly = structuredClone((o.assembly as Assembly | undefined) ?? emptyAssembly());
  const materials = (o.materials ?? {}) as Record<string, unknown>;
  if (typeof materials !== 'object' || Array.isArray(materials) || Object.values(materials).some((v) => typeof v !== 'string')) throw new Error('materials must map body ids to material ids');
  const drawing = (o.drawing ?? emptyDrawing()) as DrawingDoc;
  if (typeof drawing !== 'object' || !Array.isArray(drawing.sheets) || drawing.sheets.some((sh) => !sh || !str(sh.id) || !(sh.size in SHEET_MM) || !num(sh.scale) || !(sh.scale > 0) || !Array.isArray(sh.views) || !Array.isArray(sh.dims))) throw new Error('drawing.sheets: each sheet needs an id, a size (Letter/Tabloid/A4/A3), a positive scale, views[] and dims[]');
  const rec = (o.recliner ?? {}) as Record<string, unknown>;
  const settings: ProjectSettings = {
    units: o.units === 'in' ? 'in' : 'mm',
    depthMm: num(o.depthMm) && o.depthMm > 0 ? o.depthMm : 19,
    extrudeOp: o.extrudeOp === 'cut' ? 'cut' : 'new',
    recliner: { visible: rec.visible !== false, leverDeg: num(rec.leverDeg) ? rec.leverDeg : 0 },
  };
  const sheetMetal = (o.sheetMetal ?? []) as SheetMetalPart[];
  if (!Array.isArray(sheetMetal) || sheetMetal.some((p) => !p || !str(p.id) || !num(p.width) || !num(p.height) || !p.rules || !num(p.rules.thickness) || !Array.isArray(p.flanges) || !Array.isArray(p.bends) || !Array.isArray(p.holes))) throw new Error('sheetMetal: each part needs an id, width, height, rules (thickness, radius, K), flanges[], bends[] and holes[]');
  const meshes = (o.meshes ?? []) as MeshBody[];
  if (!Array.isArray(meshes) || meshes.some((m) => !m || !str(m.id) || typeof m.data !== 'string' || !num(m.tris))) throw new Error('meshes: each mesh body needs an id, data (base64 triangles) and tris');
  const ins = (o.inspect ?? defaultInspect()) as InspectSettings;
  if (!ins || typeof ins !== 'object' || !ins.section || !['X', 'Y', 'Z'].includes(ins.section.axis) || !num(ins.section.offset)) throw new Error('inspect: needs section { on, axis X/Y/Z, offset, flip }');
  return { doc: { shapes, solids, selectedId: null, parts, piece, constraints, timeline, assembly, materials: { ...(materials as Record<string, string>) }, drawing: structuredClone(drawing), sheetMetal: structuredClone(sheetMetal), meshes: structuredClone(meshes), inspect: { ...defaultInspect(), ...structuredClone(ins) }, ...(o.appearance !== undefined ? { appearance: checkAppearanceMap(o.appearance) } : {}) }, settings, file: o as unknown as ProjectFile, ...(from < PROJECT_VERSION ? { migratedFrom: from } : {}) };
}

export function emptyDocument(): DocumentState {
  return { shapes: [], solids: [], selectedId: null, parts: [], piece: null, constraints: [], timeline: emptyTimeline(), assembly: emptyAssembly(), materials: {}, drawing: emptyDrawing(), sheetMetal: [], meshes: [], inspect: defaultInspect() };
}

/** This tab's own storage (survives a reload of the tab, not shared with other tabs), or null. */
export function tabStorage(): Storage | null {
  try {
    const s = globalThis.sessionStorage;
    s.getItem(AUTOSAVE_KEY);
    return s;
  } catch {
    return null;
  }
}

/** Best-effort storage (jsdom on about:blank and private modes can throw). */
export function storage(): Storage | null {
  try {
    const s = globalThis.localStorage;
    s.getItem(AUTOSAVE_KEY);
    return s;
  } catch {
    return null;
  }
}

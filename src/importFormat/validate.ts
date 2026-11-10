/**
 * Validate a maker-cad.import document: JSON Schema (docs/import-format.schema.json, via Ajv) + the rules the schema can't
 * express (unique ids, references, version policy, profiles, parameters). Errors block the import; warnings don't.
 */
import { outlineDeviation, OUTLINE_TOL_MM } from './model';
import Ajv, { type ErrorObject } from 'ajv';
import schema from '../../docs/import-format.schema.json';
import { BINDABLE, BINDABLE_TEXT, applyBindings, evaluateParameters } from './expr';
import { knownShape, shapeIssues, shapeMinor, shapeNotes, shapePolygon } from './shape';
import { IMPORT_FORMAT, IMPORT_MAJOR, IMPORT_MINOR, type HoleDef, type ImportFile, type PartDef, type Pt2 } from './types';

export interface Issue { path: string; message: string }
export interface ValidationResult { ok: boolean; errors: Issue[]; warnings: Issue[]; file?: ImportFile }

let compiled: ReturnType<Ajv['compile']> | null = null;
function schemaValidator() {
  if (!compiled) {
    const ajv = new Ajv({ allErrors: true, strict: false });
    compiled = ajv.compile(schema);
  }
  return compiled;
}

const jsonPath = (p: string) => p.split('/').filter(Boolean).map((k) => (/^\d+$/.test(k) ? `[${k}]` : `.${k.replace(/~1/g, '/').replace(/~0/g, '~')}`)).join('').replace(/^\./, '') || '(file)';

function message(e: ErrorObject): string {
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case 'required': return `missing required field “${p.missingProperty}”`;
    case 'enum': return `must be one of ${(p.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(', ')}`;
    case 'const': return `must be ${JSON.stringify(p.allowedValue)}`;
    case 'type': return `must be ${/^[aeiou]/.test(String(p.type)) ? 'an' : 'a'} ${p.type}`;
    case 'exclusiveMinimum': return `must be greater than ${p.limit}`;
    case 'minimum': return `must be ≥ ${p.limit}`;
    case 'minItems': return `needs at least ${p.limit} item(s)`;
    case 'maxItems': return `takes at most ${p.limit} item(s)`;
    case 'minLength': return 'must not be empty';
    case 'pattern': return `has the wrong form (expected ${p.pattern})`;
    case 'propertyNames': return 'has an invalid name';
    case 'anyOf': return e.schemaPath.includes('parameter') ? 'needs “value” or “expression”' : 'does not match any allowed form';
    case 'oneOf': return e.instancePath === '/formatVersion' ? 'must be a version like "1.0"' : 'does not match any allowed form';
    default: return e.message ?? e.keyword;
  }
}

/** Ajv errors → readable issues, dropping wrapper errors (if/then, oneOf/anyOf) that have a more specific child. */
function schemaIssues(errs: ErrorObject[], data: ImportFile): Issue[] {
  const keep = errs.filter((e) => {
    if (e.keyword === 'if') return false;
    if (e.keyword === 'enum' && /\/profile\/shape(\/holes\/\d+)?\/kind$/.test(e.instancePath)) return false; // a newer shape kind: a warning below, the inline outline is used
    if (e.schemaPath.includes('propertyNames') && /\/bind$/.test(e.instancePath)) return false; // the bind check below says which keys are allowed
    if ((e.keyword === 'oneOf' || e.keyword === 'anyOf') && e.instancePath !== '/formatVersion' && !e.schemaPath.includes('parameter'))
      return !errs.some((o) => o !== e && o.instancePath.startsWith(e.instancePath) && o.keyword !== 'oneOf' && o.keyword !== 'anyOf' && o.keyword !== 'if');
    return true;
  });
  // oneOf branches for formatVersion / holes produce noise from each branch; keep the oneOf summary only.
  const out = keep.filter((e) => !(e.instancePath === '/formatVersion' && e.keyword !== 'oneOf') && !(/\/holes\/\d+/.test(e.instancePath) && e.keyword !== 'oneOf'));
  const seen = new Set<string>();
  const parts = Array.isArray(data?.parts) ? data.parts : [];
  return out.map((e) => {
    let path = jsonPath(e.instancePath);
    const m = /^parts\[(\d+)\]/.exec(path);
    const id = m && (parts[Number(m[1])] as { id?: unknown })?.id;
    if (m && typeof id === 'string') path = path.replace(m[0], `${m[0]}(${id})`);
    return { path, message: message(e) };
  }).filter((i) => { const k = `${i.path}|${i.message}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

const KNOWN: Record<string, string[]> = {
  top: ['format', 'formatVersion', 'units', 'axes', 'piece', 'overall', 'materials', 'parameters', 'parts', 'constraints', 'makerCad', '$schema'],
  piece: ['id', 'title', 'category', 'source', 'brief', 'imageUrls', 'estimated', 'notes'],
  part: ['id', 'name', 'group', 'kind', 'dimensions', 'profile', 'transform', 'materialId', 'grain', 'edges', 'joinery', 'bind', 'estimated', 'locked', 'editable', 'notes', 'ext'],
  material: ['id', 'name', 'kind', 'species', 'finish', 'color'],
  transform: ['position', 'rotation', 'quaternion'],
  box: ['width', 'height', 'depth'],
  cylinder: ['diameter', 'length', 'axis'],
  extrusion: ['depth'],
};
function unknownFields(o: unknown, kind: string, path: string, out: Issue[]): void {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return;
  for (const k of Object.keys(o)) if (!KNOWN[kind].includes(k)) out.push({ path: path ? `${path}.${k}` : k, message: 'unknown field (ignored)' });
}

function area(pts: Pt2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; }
  return a / 2;
}
function inside([x, y]: Pt2, poly: Pt2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const holePts = (h: HoleDef): Pt2[] => (Array.isArray(h) ? h : [[h.cx - h.diameter / 2, h.cy], [h.cx + h.diameter / 2, h.cy], [h.cx, h.cy - h.diameter / 2], [h.cx, h.cy + h.diameter / 2]]);

export function parseMajorMinor(v: unknown): [number, number] | null {
  if (typeof v === 'number' && Number.isInteger(v)) return [v, 0];
  if (typeof v !== 'string') return null;
  const m = /^(\d+)(?:\.(\d+))?(?:\.\d+)?$/.exec(v);
  return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
}

/** Validate a parsed object (already adapted, if it came in another format). */
export function validateImport(data: unknown): ValidationResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const o = data as Record<string, unknown>;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, errors: [{ path: '(file)', message: 'must be a JSON object' }], warnings };
  if (o.format !== IMPORT_FORMAT) return { ok: false, errors: [{ path: 'format', message: o.format === undefined ? `missing — not a ${IMPORT_FORMAT} file (and not a format the built-in adapter recognises)` : `is ${JSON.stringify(o.format)}, expected "${IMPORT_FORMAT}"` }], warnings };
  const mm = parseMajorMinor(o.formatVersion);
  if (!mm) return { ok: false, errors: [{ path: 'formatVersion', message: 'must be a version like "1.0"' }], warnings };
  if (mm[0] !== IMPORT_MAJOR) return { ok: false, errors: [{ path: 'formatVersion', message: `${o.formatVersion} is a different major version — this Maker CAD reads ${IMPORT_MAJOR}.x (breaking change; re-export as ${IMPORT_MAJOR}.x)` }], warnings };
  if (mm[1] > IMPORT_MINOR) warnings.push({ path: 'formatVersion', message: `${o.formatVersion} is newer than ${IMPORT_MAJOR}.${IMPORT_MINOR}; fields this version doesn't know are ignored` });

  // `axes` is informative (the frame is fixed in 1.x): a free-text value is a warning, not a refusal.
  if (o.axes !== undefined && o.axes !== 'x-right,y-up,z-front') {
    warnings.push({ path: 'axes', message: `${JSON.stringify(o.axes)} is informative only; Maker CAD reads every 1.x file as "x-right,y-up,z-front" (mm, +Y up, +Z front)` });
    const { axes: _a, ...rest } = o; void _a;
    data = rest;
  }
  const validate = schemaValidator();
  if (!validate(data)) errors.push(...schemaIssues(validate.errors ?? [], data as ImportFile));
  if (errors.length) return { ok: false, errors, warnings };

  const f = data as ImportFile;
  unknownFields(f, 'top', '', warnings);
  unknownFields(f.piece, 'piece', 'piece', warnings);
  const matIds = new Set<string>();
  (f.materials ?? []).forEach((m, i) => {
    unknownFields(m, 'material', `materials[${i}]`, warnings);
    if (matIds.has(m.id)) errors.push({ path: `materials[${i}].id`, message: `duplicate material id “${m.id}”` });
    matIds.add(m.id);
  });
  const ids = new Set<string>();
  f.parts.forEach((p, i) => { if (ids.has(p.id)) errors.push({ path: `parts[${i}].id`, message: `duplicate part id “${p.id}”` }); ids.add(p.id); });

  let values: Record<string, number> = {};
  try { values = evaluateParameters(f.parameters ?? {}); } catch (e) { errors.push({ path: 'parameters', message: (e as Error).message }); }
  for (const [n, p] of Object.entries(f.parameters ?? {})) {
    const v = values[n];
    if (v !== undefined && ((p.min !== undefined && v < p.min) || (p.max !== undefined && v > p.max))) warnings.push({ path: `parameters.${n}`, message: `${v} is outside ${p.min ?? '−∞'}…${p.max ?? '∞'}` });
  }

  f.parts.forEach((p: PartDef, i) => {
    const at = `parts[${i}](${p.id})`;
    if ((p.kind as string) === 'mesh') { errors.push({ path: `${at}.kind`, message: '"mesh" is reserved for a later major version and is not supported in 1.x' }); return; }
    unknownFields(p, 'part', at, warnings);
    unknownFields(p.transform, 'transform', `${at}.transform`, warnings);
    unknownFields(p.dimensions, p.kind, `${at}.dimensions`, warnings);
    if (p.materialId !== undefined && !matIds.has(p.materialId)) errors.push({ path: `${at}.materialId`, message: `“${p.materialId}” is not in materials[]` });
    const q = p.transform.quaternion;
    if (q && Math.hypot(q.x, q.y, q.z, q.w) < 1e-9) errors.push({ path: `${at}.transform.quaternion`, message: 'must be non-zero (a unit quaternion)' });
    if (q && p.transform.rotation) warnings.push({ path: `${at}.transform`, message: 'both rotation and quaternion given — the quaternion wins' });
    for (const j of p.joinery ?? []) if (!ids.has(j.with)) warnings.push({ path: `${at}.joinery`, message: `mates with “${j.with}”, which is not a part in this file` });
    for (const path of Object.keys(p.bind ?? {})) if (!BINDABLE.test(path)) errors.push({ path: `${at}.bind.${path}`, message: `can't be bound (allowed: ${BINDABLE_TEXT})` });
    if (p.kind === 'extrusion' && p.profile.shape) {
      for (const m of shapeIssues(p.profile.shape)) errors.push({ path: `${at}.profile.shape`, message: m.replace(/^profile\.shape\.?/, '') || m });
      for (const n of shapeNotes(p.profile.shape)) warnings.push({ path: `${at}.${n.path}`, message: n.message });
      const need = shapeMinor(p.profile.shape);
      if (mm[1] < need) warnings.push({ path: `${at}.profile.shape`, message: `${need === 1 ? 'is a 1.1 field' : `kind “${[p.profile.shape, ...(p.profile.shape.holes ?? [])].find((x) => !['rect', 'rounded-rect'].includes(x.kind))!.kind}” is a 1.2 shape`}; set "formatVersion": "1.${need}" (older readers use profile.outer)` });
      if (!shapeIssues(p.profile.shape).length && knownShape(p.profile.shape)) {
        const gen = shapePolygon(p.profile.shape), inl = p.profile.outer;
        // geometry, not point counts (import-format.md, “Tessellation”): the shape is the source of truth and is what's
        // drawn; the inline outline only has to stand for it within OUTLINE_TOL_MM
        const dev = outlineDeviation(gen, inl);
        if (dev > OUTLINE_TOL_MM) warnings.push({ path: `${at}.profile.outer`, message: `differs from profile.shape by up to ${Number.isFinite(dev) ? dev.toFixed(2) : '∞'} mm (tolerance ${OUTLINE_TOL_MM} mm; ${inl.length} vs ${gen.length} points); the shape wins in 1.1+ — 1.0 readers see the inline outline` });
      }
    }
    if (p.kind === 'extrusion' && p.profile.loft !== undefined) {
      const L = p.profile.loft as { outer?: unknown }, lo = L?.outer, at2 = `${at}.profile.loft`;
      const okPts = Array.isArray(lo) && lo.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => typeof v === 'number' && Number.isFinite(v)));
      if (!okPts) errors.push({ path: `${at2}.outer`, message: 'must be an array of [x, y] number pairs' });
      else if ((lo as Pt2[]).length !== p.profile.outer.length) errors.push({ path: `${at2}.outer`, message: `has ${(lo as Pt2[]).length} points; it must have the same count (and order) as profile.outer (${p.profile.outer.length})` });
      else if (Math.abs(area(lo as Pt2[])) < 1e-6) errors.push({ path: `${at2}.outer`, message: 'has zero area' });
      else if (Math.sign(area(lo as Pt2[])) !== Math.sign(area(p.profile.outer))) errors.push({ path: `${at2}.outer`, message: 'winds the other way round from profile.outer (a twisted loft); list its points in the same order' });
      if ((p.profile.holes ?? []).length) errors.push({ path: `${at}.profile.holes`, message: 'a lofted extrusion (profile.loft) has no holes in 1.3' });
      if (p.profile.shape) errors.push({ path: `${at}.profile.shape`, message: 'a lofted extrusion (profile.loft) takes the inline outlines, not profile.shape' });
      if (mm[1] < 3) warnings.push({ path: at2, message: 'is a 1.3 field; set "formatVersion": "1.3" (older readers draw a straight prism of profile.outer)' });
    }
    if (p.kind === 'extrusion') {
      const outer = p.profile.outer;
      if (Math.abs(area(outer)) < 1e-6) errors.push({ path: `${at}.profile.outer`, message: 'has zero area' });
      (p.profile.holes ?? []).forEach((h, k) => {
        if (Array.isArray(h) && Math.abs(area(h)) < 1e-6) errors.push({ path: `${at}.profile.holes[${k}]`, message: 'has zero area' });
        if (!holePts(h).every((pt) => inside(pt, outer))) errors.push({ path: `${at}.profile.holes[${k}]`, message: 'is not fully inside profile.outer' });
      });
    }
    if (!errors.length && p.bind) {
      try {
        const b = applyBindings(p, values);
        const dims = Object.values(b.dimensions).filter((v) => typeof v === 'number') as number[];
        if (dims.some((v) => !(v > 0))) errors.push({ path: `${at}.bind`, message: `a bound dimension evaluates to ≤ 0 (${JSON.stringify(b.dimensions)})` });
      } catch (e) { errors.push({ path: `${at}.bind`, message: (e as Error).message }); }
    }
  });
  return { ok: errors.length === 0, errors, warnings, file: errors.length ? undefined : f };
}

export const formatIssues = (list: Issue[]): string[] => list.map((i) => `${i.path}: ${i.message}`);

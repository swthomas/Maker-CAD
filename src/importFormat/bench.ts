/**
 * Built-in adapter: Thomas Custom Furniture's interim export ("tcf-cad-neutral-0.x") → maker-cad.import 1.0.
 * The spec (docs/import-format.md) is the source of truth; this exists so today's files open while the site moves to it.
 */
import { IMPORT_FORMAT, IMPORT_VERSION, type ImportFile, type MaterialDef, type MaterialKind, type PartDef, type V3 } from './types';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function isBenchFormat(o: unknown): boolean {
  const x = o as Obj;
  return !!x && typeof x === 'object' && typeof x.version === 'string' && /^tcf-cad-neutral/.test(x.version) && Array.isArray(x.parts);
}

const NAMED_COLORS: Record<string, string> = {
  cognac: '#9a5b2e', tan: '#b88a5a', black: '#232323', brown: '#5e3b25', chestnut: '#7a4428', oxblood: '#5a1f1b', saddle: '#8b5a2b', natural: '#c9b08a', grey: '#7c7c7c', gray: '#7c7c7c', white: '#e8e4dc',
};

function kindOf(k: unknown): MaterialKind {
  const s = String(k ?? '').toLowerCase();
  if (s === 'wood' || s === 'hardwood' || s === 'softwood' || s === 'plywood') return 'wood';
  if (/metal|steel|iron|brass|alumin|bronze|copper/.test(s)) return 'metal';
  if (/stone|marble|granite|slate|concrete/.test(s)) return 'stone';
  if (/leather|fabric|textile|upholster|cushion|foam|uphol/.test(s)) return 'upholstery';
  return 'other';
}

const resolveUrl = (u: string, base?: string) => { try { return base ? new URL(u, base).href : u; } catch { return u; } };
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
function vec(v: unknown): V3 | undefined {
  if (Array.isArray(v) && v.length === 3) return { x: num(v[0]), y: num(v[1]), z: num(v[2]) };
  if (v && typeof v === 'object') { const o = v as Obj; return { x: num(o.x), y: num(o.y), z: num(o.z) }; }
  return undefined;
}
const human = (s: string) => s.replace(/_/g, ' ');

export interface AdaptResult { file: ImportFile; notes: string[] }

/** Convert. `baseUrl` (the URL the file came from) resolves relative image paths. */
export function adaptBench(src: unknown, baseUrl?: string): AdaptResult {
  const b = src as Obj;
  const notes: string[] = [];
  const s: Obj = b.source ?? {};
  const materials = new Map<string, MaterialDef>();
  const parts: PartDef[] = [];
  const used = new Set<string>();
  for (const [i, p] of (b.parts as Obj[]).entries()) {
    let id = String(p.id ?? `part-${i + 1}`);
    while (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    const m: Obj = p.material ?? {};
    let materialId: string | undefined;
    if (m.id || m.label) {
      materialId = String(m.id ?? m.label);
      if (!materials.has(materialId)) {
        const color = typeof m.color === 'string' ? (/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : NAMED_COLORS[m.color.toLowerCase()]) : undefined;
        const kind = kindOf(m.kind);
        const def: MaterialDef = { id: materialId, name: String(m.label ?? human(materialId)), kind };
        if (kind === 'wood') def.species = String(m.label ?? human(materialId));
        if (m.finish) def.finish = String(m.finish);
        if (color) def.color = color;
        materials.set(materialId, def);
      }
    }
    const size: Obj = p.size ?? {};
    const position = vec(p.position) ?? { x: 0, y: 0, z: 0 };
    const rotation = vec(p.rotation);
    const base = {
      id,
      name: String(p.label ?? p.name ?? id),
      group: p.name ? String(p.name) : undefined,
      transform: { position, ...(rotation ? { rotation } : {}) },
      ...(materialId ? { materialId } : {}),
      estimated: b.estimated === true || p.estimated === true || undefined,
    };
    if (p.kind === 'cylinder') {
      const w = num(size.width), d = num(size.depth, w);
      if (Math.abs(w - d) > 0.01) notes.push(`${id}: cylinder width ${w} ≠ depth ${d}; diameter = ${Math.max(w, d)}`);
      parts.push({ ...base, kind: 'cylinder', dimensions: { diameter: Math.max(w, d), length: num(size.height), axis: 'y' } });
    } else {
      if (p.kind !== 'box') notes.push(`${id}: kind ${JSON.stringify(p.kind)} imported as a box`);
      parts.push({ ...base, kind: 'box', dimensions: { width: num(size.width), height: num(size.height), depth: num(size.depth) } });
    }
    if (!base.estimated) delete (parts.at(-1) as Obj).estimated;
    if (!base.group) delete (parts.at(-1) as Obj).group;
  }
  const answers: Obj = s.answers ?? {};
  const brief = Object.keys(answers).length ? Object.entries(answers).map(([k, v]) => `${human(k)}: ${human(String(v))}`).join(' · ') : undefined;
  const ov: Obj = b.overall ?? {};
  const category = String(b.piece ?? answers.piece ?? 'other');
  const titleBits = [ov.style, ov.form, answers.wood, category].filter((x) => typeof x === 'string' && x).map((x) => human(String(x)));
  const pieceId = [s.sessionId, s.versionId].filter(Boolean).join('-') || String(s.conceptId ?? 'tcf-piece');
  const parameters: ImportFile['parameters'] = {};
  if (typeof ov.seatHeight === 'number') parameters.seatHeight = { value: ov.seatHeight, unit: 'mm', label: 'Seat height', description: 'From the TCF export (informational; parts are not bound to it)' };
  const file: ImportFile = {
    format: IMPORT_FORMAT,
    formatVersion: IMPORT_VERSION,
    units: 'mm',
    piece: {
      id: pieceId,
      title: titleBits.length ? titleBits.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : 'TCF piece',
      category,
      source: {
        app: 'tcf-site',
        ...(baseUrl ? { url: baseUrl } : {}),
        ...(s.sessionId ? { sessionId: String(s.sessionId) } : {}),
        ...(s.versionId ? { version: String(s.versionId) } : {}),
        ...(b.createdAt ? { exportedAt: String(b.createdAt) } : {}),
      },
      ...(brief ? { brief } : {}),
      imageUrls: s.image ? [resolveUrl(String(s.image), baseUrl)] : [],
      estimated: b.estimated === true,
      notes: [...(Array.isArray(b.notes) ? b.notes.map((n: unknown) => (typeof n === 'string' ? n : String((n as Obj)?.text ?? JSON.stringify(n)))) : []), `Converted from ${b.version} by Maker CAD's built-in adapter.`],
    },
    ...(ov.width && ov.height && ov.depth ? { overall: { width: num(ov.width), height: num(ov.height), depth: num(ov.depth) } } : {}),
    materials: [...materials.values()],
    parameters,
    parts,
  };
  if (b.units && b.units !== 'mm') notes.push(`units ${b.units} — the TCF format is mm; values were taken as mm`);
  return { file, notes };
}

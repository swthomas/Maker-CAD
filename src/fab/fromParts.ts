/**
 * Free-standing 3D parts (imported pieces) → FabParts. Boxes and cylinders go through the generic primitive classifier
 * (wood boards → largest-face DXF, metal plate → laser DXF, round metal → hardware, upholstery → reference mesh);
 * extrusions are flat parts by construction: their profile (with holes) is the DXF outline, their depth the thickness.
 */
import type { Loop } from '../bodies';
import type { MaterialDef, PartDef, PieceState } from '../importFormat/types';
import { partToPosed } from '../parts3d';
import type { DocumentState } from '../types';
import { extrudeFlat, partsFromPosed } from './fromPosed';
import { canonicalFrame, canonicalize, outlineSignature } from './outline';
import { exactFlat, exactProfileDXF } from './exactDxf';
import { shapeExact } from '../importFormat/shape';
import { fabMetalSupplier, physicalJointLines } from '../importFormat/describe';
import { meshSignature } from './export';
import { materialInfo, registerMaterial, type FabCategory, type FabPart } from './types';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'material';

/** Stock material id used in file names + manifest for an imported material. */
export function fabMaterialId(m: MaterialDef | undefined): string {
  if (!m) return 'unspecified';
  const id = slug(m.id);
  const category: FabCategory = m.kind === 'wood' ? 'wood' : m.kind === 'metal' ? 'metal' : m.kind === 'upholstery' ? 'upholstery' : 'other';
  registerMaterial({ id, label: m.name, category, flatProcess: category === 'wood' ? 'wood' : category === 'metal' ? 'laser' : 'cnc' });
  return id;
}

function partNotes(p: PartDef, m: MaterialDef | undefined, piece?: PieceState | null): string[] {
  const n: string[] = [];
  if (p.estimated) n.push('estimated dimensions — verify before cutting');
  if (m?.finish) n.push(`finish: ${m.finish}`);
  const sup = fabMetalSupplier(p, m, m ? piece?.ext?.materials?.[m.id] : undefined);
  if (sup) n.push(`stock: ${sup.form} · supplier: ${sup.supplier}${sup.note ? ` (${sup.note})` : ''}`);
  if (p.grain) n.push(`grain along local ${p.grain.toUpperCase()}`);
  for (const e of p.edges ?? []) n.push(`edge ${e.profile ?? e.type}${e.radius ? ` R${e.radius}` : ''}${e.size ? ` ${e.size}` : ''} on ${Array.isArray(e.edges) ? e.edges.join('/') : e.edges ?? 'all'} (not in DXF/STEP)`);
  const physical = physicalJointLines(p.id, piece?.ext, 'shop');
  if (physical) n.push(...physical);
  else for (const j of p.joinery ?? []) n.push(`${j.type}${j.count ? ` ×${j.count}` : ''} → ${j.with}${j.params ? ` ${Object.entries(j.params).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''} (not cut in files)`);
  if (p.locked) n.push('locked in the source (purchased / do not modify)');
  return [...n, ...(p.notes ?? [])];
}

export function partsFromImported(state: DocumentState): { parts: FabPart[]; warnings: string[] } {
  const parts = state.parts ?? [];
  const piece: PieceState | null | undefined = state.piece;
  const matOf = (p: PartDef) => piece?.materials.find((m) => m.id === p.materialId);
  const out: FabPart[] = [];
  const warnings: string[] = [];
  const prim = parts.filter((p): p is Exclude<PartDef, { kind: 'extrusion' }> => p.kind !== 'extrusion');
  if (prim.length) {
    const posed = prim.map(partToPosed);
    const byId = new Map(prim.map((p) => [p.id, p]));
    const r = partsFromPosed(posed, {
      material: (pp) => fabMaterialId(matOf(byId.get(pp.id)!)),
      holeFor: () => null, // imported parts carry no pin/bore semantics; joinery is listed, not cut
      hardware: (pp) => !!byId.get(pp.id)?.locked && matOf(byId.get(pp.id)!)?.kind === 'metal',
      nameFor: (key) => byId.get(key)?.name ?? key,
    });
    for (const fp of r.parts) {
      const src = byId.get(fp.sources[0]?.split(/[/#]/)[0] ?? '');
      if (src) fp.notes = [...(fp.notes ?? []), ...partNotes(src, matOf(src), piece)];
    }
    out.push(...r.parts);
    warnings.push(...r.warnings);
  }
  for (const p of parts) {
    if (p.kind !== 'extrusion') continue;
    // a 1.3 loft (tapered leg) has no single flat outline: its 2D profile here is the −depth/2 section; the taper is in the STEP / STL
    if (p.profile.loft) warnings.push(`${p.name || p.id}: lofted (tapered) extrusion — the flat profile is its profile.outer section; the taper itself is in the 3D export`);
    const m = matOf(p);
    const material = fabMaterialId(m);
    const info = materialInfo(material);
    const holes: Loop[] = (p.profile.holes ?? []).map((h) => (Array.isArray(h) ? { kind: 'poly', pts: h.map(([x, y]) => ({ x, y })) } : { kind: 'circle', cx: h.cx, cy: h.cy, r: h.diameter / 2 }));
    const raw = { outer: { kind: 'poly' as const, pts: p.profile.outer.map(([x, y]) => ({ x, y })) }, holes };
    const flat = canonicalize(raw);
    const t = p.dimensions.depth;
    const process = info.category === 'wood' ? 'wood' : info.category === 'metal' && t > 12.7 ? 'waterjet' : info.flatProcess;
    // exact source geometry (true arcs) rides along in the same canonical frame
    const pid = (p as PartDef & { ext?: { profileId?: string } }).ext?.profileId;
    // a 1.1 profile.shape is the live geometry (it follows its bindings); else the library profile's exact arcs
    const ex = p.profile.shape ? shapeExact(p.profile) : pid ? piece?.ext?.profiles?.find((q) => q.id === pid)?.exact : undefined;
    const exactDxf = ex ? exactProfileDXF(exactFlat(ex, canonicalFrame(raw))) : undefined;
    out.push({ name: p.name, material, category: info.category, thickness: t, flat, mesh: extrudeFlat(flat, t), process, sources: [p.id], notes: [...partNotes(p, m, piece), ...(exactDxf ? ['true-arc outline in the .exact.dxf beside the DXF'] : [])], ...(exactDxf ? { exactDxf } : {}) });
  }
  harmonizeNames(out);
  return { parts: out, warnings };
}

const SIDE_WORDS = /^\d+$/;
/**
 * Identical parts (same material, thickness and geometry) that the source named per position ("Front left leg",
 * "Front right leg") get one shop name ("Leg") so they group into one file with a quantity; the original names are kept in the notes.
 */
function harmonizeNames(parts: FabPart[]): void {
  const sets = new Map<string, FabPart[]>();
  for (const p of parts) {
    const geo = p.flat ? `F${outlineSignature(p.flat)}` : `M${meshSignature(p.mesh)}`;
    const k = [p.category, p.material, p.thickness?.toFixed(2) ?? '-', geo].join('|');
    (sets.get(k) ?? sets.set(k, []).get(k)!).push(p);
  }
  for (const set of sets.values()) {
    const names = [...new Set(set.map((p) => p.name))];
    if (names.length < 2) continue;
    const words = names.map((n) => n.split(/[\s_-]+/).filter(Boolean));
    const common = words[0].filter((w) => !SIDE_WORDS.test(w) && words.every((ws) => ws.some((x) => x.toLowerCase() === w.toLowerCase())));
    const name = common.length ? common.join(' ').replace(/^./, (c) => c.toUpperCase()) : names[0];
    for (const p of set) {
      if (p.name !== name) p.notes = [...(p.notes ?? []), `covers: ${names.join(', ')}`].filter((n, i, a) => a.indexOf(n) === i);
      p.name = name;
    }
  }
}

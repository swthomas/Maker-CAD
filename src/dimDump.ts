/**
 * Read-only dimensional dump of an imported piece (Gauge's hook): per part the world bbox of its exact analytic geometry
 * (parts3d.exactPartBox: arcs by their true extremes, never the display tessellation) at the placement the viewport draws,
 * rotation, material, the cut row it maps to; the displayed overall size (mm + inches to 1/16) and the piece type.
 * One code path for the browser (window.__makerCadDump, placement from the live view meshes) and node (npm run dump,
 * placement from the JSON transform).
 */
import * as THREE from 'three';
import type { PartDef, PieceState } from './importFormat/types';
import { cutListOf, type CutListEntry } from './importFormat/model';
import { appearanceForImport } from './render/importLooks';
import { exactPartBox, geometryWorldBox, materialColor, partMatrix, partQuaternion, viewGeometry } from './parts3d';
import { fmtIn16 } from './units';
import { importPartLook, lookFitsMaterial, lookKind } from './partLook';

export interface DumpBox { min: [number, number, number]; max: [number, number, number]; size: [number, number, number]; center: [number, number, number] }
export interface DumpPart {
  id: string; name: string; kind: string; group?: string;
  bbox: DumpBox;
  /** Euler XYZ degrees (three.js 'XYZ') and the quaternion of the drawn mesh */
  rotationDeg: { x: number; y: number; z: number }; quaternion: { x: number; y: number; z: number; w: number };
  materialId: string | null;
  material: { name?: string; kind?: string; species?: string; finish?: string; vendor?: string; productId?: string; subkind?: string; hex: string; look?: string } | null;
  cutRow: string | null;
  /** the material it is drawn with: look id, its kind, and whether that kind fits the JSON material (spec 6) */
  drawn: { look: string | null; kind: string | null; flat: boolean; metalness?: number; matchesJson: boolean | null } | null;
}
export interface DumpCutRow { id: string; index: number; label: string; qty: number; parts: string[]; materialId?: string; mm: { length: number; width: number; thickness: number } | null; shoulderMm?: number; tenonAllowanceMm?: number; in: { length: string; width: string; thickness: string } | null; source: 'source' | 'parts'; state?: string }
export interface MakerCadDump {
  schema: 'maker-cad.dump/1'; source: 'viewport' | 'node'; units: 'mm';
  title: string; category: string | null; pieceType: string | null;
  partCount: number; parts: DumpPart[];
  overall: { mm: { width: number; depth: number; height: number }; in: { width: string; depth: string; height: string }; text: { mm: string; in: string }; worldBox: DumpBox };
  cutRows: DumpCutRow[]; partToCutRow: Record<string, string | null>;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;
const boxOut = (b: THREE.Box3): DumpBox => ({ min: b.min.toArray().map(r3) as DumpBox['min'], max: b.max.toArray().map(r3) as DumpBox['max'], size: b.getSize(new THREE.Vector3()).toArray().map(r3) as DumpBox['size'], center: b.getCenter(new THREE.Vector3()).toArray().map(r3) as DumpBox['center'] });

/** the dump's per-part box in node: exact analytic geometry at the JSON placement (same as the viewport's) */
export function dumpBoxOf(p: PartDef): THREE.Box3 { return exactPartBox(p); }
/** world box of the mesh the viewport builds for `p` (display tessellation; audits compare it to the exact box) */
export function viewBoxOf(p: PartDef): THREE.Box3 {
  const g = viewGeometry(p);
  try { return geometryWorldBox(g, partMatrix(p)); } finally { g.dispose(); }
}

/** displayed overall size: from the drawn meshes — width X, depth Z, height from the floor (y = 0) to the top */
export function overallFromBoxes(boxes: THREE.Box3[]) {
  const u = new THREE.Box3(); for (const b of boxes) u.union(b);
  const mm = { width: r3(u.max.x - u.min.x), depth: r3(u.max.z - u.min.z), height: r3(u.max.y - Math.min(0, u.min.y)) };
  return { u, mm };
}
export const fmtMmDisplay = (v: number) => String(Math.round(v * 10) / 10 + 0);
export function overallText(mm: { width: number; depth: number; height: number }) {
  const i = { width: fmtIn16(mm.width), depth: fmtIn16(mm.depth), height: fmtIn16(mm.height) };
  return { in: i, text: { mm: `${fmtMmDisplay(mm.width)} × ${fmtMmDisplay(mm.depth)} × ${fmtMmDisplay(mm.height)} mm (W × D × H)`, in: `${i.width} × ${i.depth} × ${i.height} (W × D × H)` } };
}

/** the cut list the panel shows (model.cutListOf) with stable row ids, and every part's row */
export function cutRowsOf(parts: PartDef[], piece: PieceState | null | undefined): { rows: DumpCutRow[]; map: Record<string, string | null> } {
  const list: CutListEntry[] = cutListOf(parts as never, piece?.ext, piece?.materials);
  const fromSrc = !!piece?.ext?.cutList?.length;
  const rows = list.map((r, i): DumpCutRow => {
    const f = r.finished;
    return { id: r.sourceId ?? `row-${i + 1}`, index: i, label: r.label, qty: r.qty, parts: [...r.parts], ...(r.materialId ? { materialId: r.materialId } : {}), mm: f ? { length: r3(f.length), width: r3(f.width), thickness: r3(f.thickness) } : null, in: f ? { length: fmtIn16(f.length), width: fmtIn16(f.width), thickness: fmtIn16(f.thickness) } : null, source: fromSrc ? 'source' : 'parts', ...(r.edit ? { state: r.edit.state } : {}), ...(r.shoulderLength !== undefined ? { shoulderMm: r3(r.shoulderLength) } : {}), ...(r.tenonAllowance !== undefined ? { tenonAllowanceMm: r3(r.tenonAllowance) } : {}) };
  });
  const map: Record<string, string | null> = {};
  for (const p of parts) { const hit = rows.filter((r) => r.parts.includes(p.id)); map[p.id] = hit.length ? hit.map((r) => r.id).join(' + ') : null; }
  return { rows, map };
}

/** the drawn material (viewport: the scene mesh's look; node: the same look rule) and whether its kind fits the JSON */
function drawnInfo(d: { look: string | null; flat: boolean; metalness: number | null } | undefined, jsonKind: string | undefined): DumpPart['drawn'] {
  if (!d) return null;
  const kind = d.look ? lookKind(d.look) : null;
  return { look: d.look, kind, flat: d.flat, ...(d.metalness !== null ? { metalness: d.metalness } : {}), matchesJson: d.flat || !kind ? null : lookFitsMaterial(jsonKind, kind) };
}

export function makeDump(parts: PartDef[], piece: PieceState | null | undefined, boxOf: (p: PartDef) => THREE.Box3, source: 'viewport' | 'node', quatOf: (p: PartDef) => THREE.Quaternion | undefined = () => undefined,
  drawnOf: (p: PartDef) => { look: string | null; flat: boolean; metalness: number | null } | undefined = (p) => ({ look: importPartLook(p, piece), flat: false, metalness: null })): MakerCadDump {
  const boxes = new Map(parts.map((p) => [p.id, boxOf(p)]));
  const { rows, map } = cutRowsOf(parts, piece);
  const out: DumpPart[] = parts.map((p) => {
    const q = quatOf(p) ?? partQuaternion(p), e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    const m = piece?.materials.find((x) => x.id === p.materialId), x = p.materialId ? piece?.ext?.materials?.[p.materialId] : undefined;
    return {
      id: p.id, name: p.name, kind: p.kind, ...(p.group ? { group: p.group } : {}),
      bbox: boxOut(boxes.get(p.id)!),
      rotationDeg: { x: r3(THREE.MathUtils.radToDeg(e.x)), y: r3(THREE.MathUtils.radToDeg(e.y)), z: r3(THREE.MathUtils.radToDeg(e.z)) },
      quaternion: { x: r3(q.x * 1e3) / 1e3, y: r3(q.y * 1e3) / 1e3, z: r3(q.z * 1e3) / 1e3, w: r3(q.w * 1e3) / 1e3 },
      materialId: p.materialId ?? null,
      material: m ? { name: m.name, kind: m.kind, ...(m.species ? { species: m.species } : {}), ...(m.finish ? { finish: m.finish } : {}), ...(x?.vendor ? { vendor: x.vendor.id, ...(x.vendor.productId ? { productId: x.vendor.productId } : {}) } : {}), ...(x?.subkind ? { subkind: x.subkind } : {}), hex: materialColor(m).toLowerCase(), look: appearanceForImport(m, x) } : null,
      cutRow: map[p.id] ?? null,
      drawn: drawnInfo(drawnOf(p), m?.kind),
    };
  });
  const { u, mm } = overallFromBoxes([...boxes.values()]);
  const t = overallText(mm);
  const meta = piece?.meta as { name?: string; title?: string; category?: string } | undefined;
  return { schema: 'maker-cad.dump/1', source, units: 'mm', title: meta?.name ?? meta?.title ?? '', category: meta?.category ?? null, pieceType: piece?.ext?.designPiece ?? meta?.category ?? null, partCount: parts.length, parts: out, overall: { mm, ...t, worldBox: boxOut(u) }, cutRows: rows, partToCutRow: map };
}

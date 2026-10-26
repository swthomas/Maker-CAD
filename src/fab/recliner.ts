/**
 * Recliner → fabrication parts, at the stowed (upright) pose.
 *  - Flat steel: the model's own cut profiles from src/recliner-parts.ts (outline + finished hole sizes and roles).
 *  - Everything else (wood boards, purchased hardware, weldment round stock, upholstery): the generic posed-part
 *    extractor (src/fab/fromPosed.ts) with the recliner's hole rules.
 */
import * as THREE from 'three';
import { pointInPoly, type Loop } from '../bodies';
import { circlePts } from '../csg';
import { plateBolts, poseLever, type PosedPart } from '../recliner';
import { flatSteelParts, type FlatSteelPart } from '../recliner-parts';
import { extrudeFlat, partsFromPosed, simplify, type HoleSpec } from './fromPosed';
import { canonicalize } from './outline';
import type { FabPart, FlatOutline } from './types';

const NAMES: [RegExp, string][] = [
  [/^plate-[rl]$/, 'Side plate'], [/^crank-[rl]$/, 'Crank'], [/^drive-[rl]$/, 'Drive link'], [/^swing-s-[rl]$/, 'Swing link S'],
  [/^swing-r-[rl]$/, 'Swing link R'], [/^coupler-[rl]$/, 'Coupler'], [/^fold-[rl]$/, 'Fold link'], [/^board-bracket-[rl]$/, 'Footrest bracket'],
  [/^back-link-[rl]$/, 'Back link'], [/^lever$/, 'Recline lever'], [/^post-bracket-[rl]$/, 'Front-post bracket'],
];

/** Hole rules for the generic extractor (wood bores; steel only matters if recliner-parts.ts doesn't cover a body). */
function holeFor(pin: PosedPart, bodyKey: string, bodyParts: PosedPart[]): HoleSpec | null {
  const d = 2 * pin.size.x;
  const wood = bodyParts.every((p) => p.material === 'oak');
  if (/^pin-/.test(pin.id) && /pivot bolt/i.test(pin.name)) return { diameter: d + 4, note: `pivot holes Ø${d + 4} for pressed oilite Ø${d}/${d + 4} flanged bushings` };
  if (pin.id === 'shaft') {
    if (/^plate-[rl]$/.test(bodyKey)) return { diameter: d + 8, note: `shaft bore Ø${d + 8} for the Ø${d} bronze bushing` };
    if (bodyKey === 'lever') return { diameter: d, note: `lever hub Ø${d} for the keyed shaft — ream H7 and cut the keyway` };
    if (/^seat-rail-side/.test(bodyKey)) return { diameter: 32, note: 'Ø32 bore for the flanged shaft bushing' };
    if (wood) return { diameter: d + 1, note: `Ø${d + 1} clearance bore for the shaft` };
  }
  if (pin.id === 'torque-tube') return { diameter: d + 0.5, note: `Ø${d + 0.5} hub bore, slip over the Ø${d} tube and weld` };
  if (wood) return { diameter: d + 0.5, note: `Ø${d + 0.5} bore for ${pin.name}` };
  return null;
}

/** 'S275 steel plate' → 'steel-S275'. */
const materialId = (m: string) => { const g = /\b(S\d{3}|A36|304|316)\b/.exec(m)?.[1]; return g ? (/^\d/.test(g) ? `stainless-${g}` : `steel-${g}`) : 'steel'; };

function fromFlatSteel(fp: FlatSteelPart, warnings: string[]): FabPart[] {
  // A pin of another layer that crosses this plate inside one of its cut-out windows needs no hole (the window is the
  // clearance); cutting a circle inside a window would leave an island in the DXF.
  const inWindow = (h: FlatSteelPart['holes'][number]) => fp.outline.inner.some((w) => pointInPoly(h.c, w) || circlePts(h.c.x, h.c.y, h.d / 2, 48).some((q) => pointInPoly(q, w)));
  const real = fp.holes.filter((h) => {
    if (!inWindow(h)) return true;
    warnings.push(`${fp.key}: dropped the Ø${h.d} ${h.role} hole at (${h.c.x.toFixed(1)}, ${h.c.y.toFixed(1)}) from recliner-parts.ts — it sits in the part's cut-out window (a pin of another layer passing through), so no hole is cut`);
    return false;
  });
  // Clean the union outline: drop sub-micron edges and collinear vertices (keeps the DXF/STL free of slivers).
  fp = { ...fp, holes: real, outline: { outer: simplify(fp.outline.outer), inner: fp.outline.inner.map(simplify) } };
  const holes: Loop[] = [...fp.outline.inner.map((pts) => ({ kind: 'poly', pts }) as Loop), ...fp.holes.map((h) => ({ kind: 'circle', cx: h.c.x, cy: h.c.y, r: h.d / 2 }) as Loop)];
  const notes = [...new Set(fp.holes.map((h) => h.note))];
  const make = (flat: FlatOutline, name: string, qty: number, extraNotes: string[] = []): FabPart => ({
    name, material: materialId(fp.material), category: 'metal', thickness: fp.thicknessMm, flat, mesh: extrudeFlat(flat, fp.thicknessMm), process: fp.process === 'laser' && fp.thicknessMm > 12.7 ? 'waterjet' : fp.process,
    sources: [fp.key, ...fp.sources], notes: [...extraNotes, ...notes], qty,
  });
  const flat: FlatOutline = canonicalize({ outer: { kind: 'poly', pts: fp.outline.outer }, holes });
  // A hole whose note says the LEFT-hand part differs (e.g. the side plate's shaft hole) → separate left/right files.
  const LEFT = /LEFT\b[^Ø]*Ø([\d.]+)/;
  const leftDiff = fp.holes.findIndex((h) => LEFT.test(h.note));
  if (fp.qty === 2 && leftDiff >= 0) {
    const d = Number(LEFT.exec(fp.holes[leftDiff].note)![1]);
    const leftHoles = holes.map((h, i) => (i === fp.outline.inner.length + leftDiff && h.kind === 'circle' ? { ...h, r: d / 2 } : h));
    return [
      make(flat, `${fp.name} (right)`, 1),
      make(canonicalize({ outer: { kind: 'poly', pts: fp.outline.outer }, holes: leftHoles }), `${fp.name} (left)`, 1, [`left-hand: hole ${leftDiff + 1} is Ø${d}`]),
    ];
  }
  return [make(flat, fp.name, fp.qty)];
}

export function reclinerFabParts(): { parts: FabPart[]; warnings: string[]; approximations: string[] } {
  const pose = poseLever(0);
  const bolts = (() => { try { return plateBolts(); } catch { return []; } })();
  const extraHoles = bolts.flatMap((b) => ['plate-block-r', 'plate-block-l', 'seat-rail-side-r', 'seat-rail-side-l'].map((bodyKey) => ({ bodyKey, at: new THREE.Vector3(0, b.y, b.z), diameter: 9, note: 'Ø9 through bores for the M8 plate bolts' })));
  const steel = flatSteelParts();
  const covered = new Set<string>();
  for (const fp of steel) for (const id of [fp.key, ...fp.sources]) {
    const body = pose.parts.find((p) => p.id === id)?.body ?? id;
    covered.add(body);
    covered.add(body.replace(/-r$/, '-l'));
  }
  const generic = partsFromPosed(pose.parts, {
    material: (p) => ({ steel: 'steel-A36', oak: 'oak', pad: 'foam', leather: 'leather' } as Record<string, string>)[p.material] ?? p.material,
    holeFor,
    extraHoles,
    hardware: (p) => /bolt head|\bnut\b|washer|gas spring|bearing|bushing|stand-off bolt/i.test(p.name),
    nameFor: (key, ps) => NAMES.find(([re]) => re.test(key))?.[1] ?? [...ps].sort((a, b) => b.size.x * b.size.y * b.size.z - a.size.x * a.size.y * a.size.z)[0].name,
  });
  const bodyOf = (src: string) => src.split(/[/#]/)[0];
  const keep = generic.parts.filter((p) => !(p.category === 'metal' && p.flat && p.sources.every((s) => covered.has(bodyOf(s)))));
  for (const p of keep) if (p.process === 'weld') p.notes = ['assembly reference only (not a cut part): weld up from the flat plate pieces in metal/ and the round stock listed for this assembly'];
  for (const p of keep) if (p.category === 'metal' && p.flat) p.notes = [...(p.notes ?? []), 'profile derived by Maker CAD from the modelled boxes (this body is not in recliner-parts.ts) — confirm holes before cutting'];
  const warnings = generic.warnings.filter((w) => !covered.has(w.split(':')[0].split(/[/#]/)[0]));
  const approximations = [
    'Flat steel profiles come from the model (src/recliner-parts.ts): the 2D union of the modelled bars, plates and round bosses, with every pin/bolt/shaft hole at its finished size and role. Arcs are written as polylines (72 segments per boss/end, chord error ≈ 0.01 mm on a Ø25 end).',
    'Rev 7: every plate is SendCutSend stock A36/A1018 HRP&O — .250" (6.35 mm) for links and plates, .313" (7.95 mm) for the ratchet sector and pawl. The link stack is laid out at 6.35 mm + 3 mm thrust gaps, so no washer change is needed.',
    'Holes for screws that are not modelled (e.g. front-post bracket screws, footrest-bracket M6 inserts) are NOT in the DXFs — drill on assembly.',
    'Wood DXFs are the largest face of each board with through bores only; tenons, mortises, grooves and arm notches are not in them (see media/recliner-cut-list.csv for joinery).',
    'Weldment round stock and “(weldment, reference)” files are 3D only; purchased hardware (pins, bolts, shaft, tube, gas spring) is listed in manifest.csv with STEP/STL for reference, never as DXF.',
    'Parts were taken at the stowed (upright) pose; mirrored left/right parts share one file with qty 2 unless they differ.',
  ];
  return { parts: [...steel.flatMap((fp) => fromFlatSteel(fp, warnings)), ...keep], warnings, approximations };
}

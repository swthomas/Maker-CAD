/** Phase 6: sheet metal — rules / presets, flange + bend geometry, flat pattern (bend allowance), refusals, bend-line DXF,
 * fab manifest. Also covers the Phase 5 fixes that are pure functions (lighting from below, BOM viewport clamp). */
import { PRESETS, presetById, bendMath, bendProblem, customRules } from '../src/sheetmetal/rules';
import { buildSheetMetal, bendText, type SheetMetalPart } from '../src/sheetmetal/model';
import { flatPartDXF, validateFabDXF, BEND_LAYER } from '../src/fab/dxf';
import { buildFabPackage, bendNote } from '../src/fab/export';
import { partsFromSheetMetal, fabPartOf } from '../src/fab/fromSheetMetal';
import { irradiance } from '../src/viewLights';
import { clampBox } from '../src/ui/assemblyPanel';

let passes = 0, fails = 0;
const ok = (c: unknown, m: string) => { if (c) { passes++; console.log(`ok   ${m}`); } else { fails++; console.log(`FAIL ${m}`); } };
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;
const IN = 25.4;
const P = (id: string) => presetById(id)!;
const part = (o: Partial<SheetMetalPart> = {}): SheetMetalPart => ({ id: 'p1', name: 'Bracket', rules: P('steel-11ga'), width: 200, height: 100, holes: [], flanges: [], bends: [], ...o });

// ——— presets vs SendCutSend's bending calculator (BD per 90° bend, inches) ———
const scs: [string, number, number][] = [['scs-a36-250', 0.4215, 0.003], ['steel-11ga', 0.1955, 0.003], ['steel-16ga', 0.108, 0.003], ['al-125', 0.216, 0.003]];
for (const [id, bd, tol] of scs) { const r = P(id), m = bendMath(r, 90); ok(near(m.bd / IN, bd, tol), `${r.label}: 90° bend deduction ${(m.bd / IN).toFixed(4)}″ ≈ SCS ${bd}″`); }
ok(PRESETS.length >= 5 && P('scs-a36-313') && !P('scs-a36-313').bendable, '.313 A36 preset exists and is cut-only (SCS does not bend it)');
{ const r = P('steel-11ga'), m = bendMath(r, 90); ok(near(m.ba, Math.PI / 2 * (r.radius + r.k * r.thickness)) && near(m.ossb, r.radius + r.thickness) && near(m.bd, 2 * m.ossb - m.ba), 'BA = θ(R + K·T), OSSB = tan(θ/2)(R + T), BD = 2·OSSB − BA'); }

// ——— refusals (plain language) ———
{
  const tight = customRules(P('steel-11ga'), { radius: 0.5 });
  const msg = bendProblem(tight, 90) ?? '';
  ok(/too tight/.test(msg) && /minimum is/.test(msg) && !/[{}]|NaN|undefined/.test(msg), `tight radius refused: “${msg}”`);
  ok(/cut/i.test(bendProblem(P('scs-a36-313'), 90) ?? ''), `cut-only stock refuses bends: “${bendProblem(P('scs-a36-313'), 90)}”`);
  ok(!!bendProblem(P('steel-11ga'), 150), `angle beyond the brake limit refused: “${bendProblem(P('steel-11ga'), 150)}”`);
  ok(!!bendProblem(P('steel-11ga'), 90, 5), `too-short flange refused: “${bendProblem(P('steel-11ga'), 90, 5)}”`);
  ok(bendProblem(P('steel-11ga'), 90, 25) === null, 'a normal 90° × 25 mm 11ga flange is fine');
  const b = buildSheetMetal(part({ rules: tight, flanges: [{ id: 'f1', edge: 'top', angle: 90, length: 25, up: true }] }));
  ok(!b.ok && b.errors.some((e) => /too tight/.test(e)), 'the part build refuses the tight bend too');
  const cross = buildSheetMetal(part({ flanges: [{ id: 'f1', edge: 'top', angle: 90, length: 25, up: true }], bends: [{ id: 'b1', axis: 'Y', at: 100, angle: 90, up: true }] }));
  ok(!cross.ok, `a flange and a crossing bend line are refused (${cross.errors[0]})`);
  const hole = buildSheetMetal(part({ holes: [{ x: 100, y: 50, d: 8 }], bends: [{ id: 'b1', axis: 'X', at: 50, angle: 90, up: true }] }));
  ok(!hole.ok && hole.errors.some((e) => /hole/i.test(e)), `a hole in the bend zone is refused (${hole.errors[0]})`);
  const dup = buildSheetMetal(part({ flanges: [{ id: 'f1', edge: 'top', angle: 90, length: 25, up: true }, { id: 'f2', edge: 'top', angle: 90, length: 20, up: true }] }));
  ok(!dup.ok, 'two flanges on one edge are refused');
}

// ——— geometry: U channel, 11ga, 90° flanges top + bottom ———
{
  const p = part({ flanges: [{ id: 'f1', edge: 'top', angle: 90, length: 25, up: true }, { id: 'f2', edge: 'bottom', angle: 90, length: 25, up: true }] });
  const b = buildSheetMetal(p), bd = bendMath(p.rules, 90).bd, T = p.rules.thickness;
  ok(b.ok && b.bends.length === 2, 'U channel builds with 2 bends');
  ok(near(b.flatSize[0], 200, 1e-6) && near(b.flatSize[1], 150 - 2 * bd, 1e-6), `flat pattern = outside lengths − 2·BD (${b.flatSize.map((v) => v.toFixed(3)).join(' × ')})`);
  ok(near(b.bbox[4] - b.bbox[1], 100, 1e-3) && near(b.bbox[5] - b.bbox[2], 25, 1e-3) && near(b.bbox[3] - b.bbox[0], 200, 1e-3), 'folded box = 200 × 100 × 25 outside');
  const flat = buildSheetMetal(p, { flat: true });
  ok(near(flat.bbox[5] - flat.bbox[2], T, 1e-6), 'flat display is one thickness thick');
  // the folded solid is the real outside geometry; the flat uses the neutral axis at K·T, so they differ by θ·T·(½ − K)·T per bend
  const vol = b.flatSize[0] * b.flatSize[1] * T, R = p.rules.radius, k = p.rules.k;
  const folded = 200 * T * (100 - 2 * (R + T) + 2 * (25 - (R + T))) + 2 * 200 * (Math.PI / 4) * ((R + T) ** 2 - R ** 2);
  ok(near(b.volume, folded, folded * 0.001) && near(flat.volume, vol, vol * 1e-6) && near(folded - vol, 2 * 200 * (Math.PI / 2) * T * T * (0.5 - k), 1), `volumes check out (folded ${b.volume.toFixed(0)} ≈ analytic ${folded.toFixed(0)}; flat ${vol.toFixed(0)} mm³ = folded − the K-factor stretch)`);
  ok(b.bends.every((x) => x.up && x.angle === 90) && /^B1 UP 90° R/.test(bendText(b.bends[0])), `bend notes: ${b.bends.map(bendText).join(', ')}`);
  ok(b.bends.every((x) => x.line[0].y === x.line[1].y && x.line[0].y > 0 && x.line[0].y < b.flatSize[1] && x.line[1].x - x.line[0].x === 200), 'bend lines run across the flat, inside it');
  const down = buildSheetMetal({ ...p, flanges: p.flanges.map((f) => ({ ...f, up: false })) });
  ok(down.ok && near(down.bbox[2], -25 + T, 1e-3) && down.bends.every((x) => !x.up), 'DOWN flanges fold below the plate');
  const sixty = buildSheetMetal(part({ flanges: [{ id: 'f1', edge: 'right', angle: 60, length: 30, up: true }] }));
  ok(sixty.ok && near(sixty.flatSize[0], 200 + 30 - bendMath(p.rules, 60).bd, 1e-6), 'a 60° flange: flat = 200 + 30 − BD(60°)');
  const z = buildSheetMetal(part({ bends: [{ id: 'b1', axis: 'Y', at: 70, angle: 90, up: true }, { id: 'b2', axis: 'Y', at: 140, angle: 90, up: false }] }));
  ok(z.ok && z.bbox[3] - z.bbox[0] < 200 && z.bends.length === 2 && z.bends.some((x) => x.up) && z.bends.some((x) => !x.up), `two bend lines (Z bend, one up and one down) ${z.errors.join('; ')}`);

  // ——— DXF: CUT outline + bend lines on their own layer ———
  const fp = fabPartOf(p, b);
  const dx = flatPartDXF(fp.flat!, fp.bends!.map((x) => ({ line: x.line, note: bendNote(x) })));
  const v = validateFabDXF(dx);
  ok(v.ok && v.bendLines.length === 2, `the flat DXF validates with 2 bend lines (${v.errors?.join('; ') ?? ''})`);
  ok(new RegExp(`\\n${BEND_LAYER}\\n`).test(dx) && /DASHED/.test(dx) && /BEND_NOTES/.test(dx) && /B1 UP 90%%d/.test(dx), 'bend lines on layer BEND (dashed) + notes on BEND_NOTES');
  const plain = buildSheetMetal(part());
  const pd = flatPartDXF(fabPartOf(part(), plain).flat!);
  ok(pd === flatPartDXF(fabPartOf(part(), plain).flat!, []) && !/BEND|DASHED/.test(pd), 'a part without bends writes the unchanged CUT-only DXF');

  // ——— fab package ———
  const pk = buildFabPackage('sm', [fp], { timestamp: '2026-10-14T00:00:00Z' });
  const head = pk.manifestCsv.split('\n')[0];
  ok(/,bends,bend_details/.test(head) && /UP 90/.test(pk.manifestCsv) && /,2,/.test(pk.manifestCsv), 'manifest has bend count + direction');
  ok(/bend/i.test(pk.readme) && [...pk.files.keys()].some((k) => k.endsWith('.dxf')), 'README notes the bends; the zip has the flat DXF');
  const pk0 = buildFabPackage('sm', [fabPartOf(part(), plain)], { timestamp: '2026-10-14T00:00:00Z' });
  ok(!/bends/.test(pk0.manifestCsv.split('\n')[0]) && !/press brake/i.test(pk0.readme), 'a package with no bends keeps the rev 7 manifest columns and README');
  const fromState = partsFromSheetMetal({ sheetMetal: [p, part({ id: 'bad', rules: customRules(P('steel-11ga'), { radius: 0.2 }), flanges: [{ id: 'f', edge: 'top', angle: 90, length: 25, up: true }] })] });
  ok(fromState.parts.length === 1 && fromState.warnings.length === 1, `failing parts become warnings, not fab files (“${fromState.warnings[0]}”)`);
}

// ——— Phase 5 fixes ———
ok(irradiance([0, -1, 0]) > 0.5 && irradiance([0, -1, 0]) > irradiance([0, 1, 0]) * 0.35, `bottom faces are lit (irradiance from below ${irradiance([0, -1, 0]).toFixed(2)}, top ${irradiance([0, 1, 0]).toFixed(2)})`);
{
  const c = clampBox({ left: 900, top: 700, width: 600, height: 260 }, 1024, 768);
  ok(c.left + c.width <= 1016 && c.top + c.height <= 760 && c.left >= 8 && c.top >= 8, 'BOM window clamps into the viewport');
  const s = clampBox({ left: 0, top: 0, width: 2000, height: 2000 }, 800, 600);
  ok(s.width <= 784 && s.height <= 584, 'and shrinks when larger than the viewport');
}

console.log(`sheet metal: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

/** Phase 6 sheet-metal rules: thickness, inside bend radius, K-factor, plus the limits a shop enforces (minimum
 * inside radius, minimum formed flange, maximum angle). Presets carry SendCutSend's published bending specs
 * (sendcutsend.com/bending-calculator, read 2026-10-14; inches → mm). SendCutSend does NOT bend .313″ A36 — that
 * preset is cut-only and refuses bends. */
export interface SMRules {
  preset: string;
  /** Fab material id (src/fab/types.ts MATERIALS). */
  material: string;
  thickness: number;
  /** Inside bend radius (mm). */
  radius: number;
  k: number;
  /** Tightest inside radius allowed for this material / tooling (mm). */
  minRadius: number;
  /** Shortest formed flange at 90° (mm, outside), 0 = not checked. */
  minFlange: number;
  maxAngle: number;
  bendable: boolean;
  label: string;
}
const IN = 25.4;
const scs = (preset: string, label: string, material: string, tIn: number, k: number, rIn: number, flangeIn: number, maxAngle = 120): SMRules => ({
  preset, label, material, thickness: +(tIn * IN).toFixed(3), radius: +(rIn * IN).toFixed(3), k, minRadius: +(rIn * IN).toFixed(3), minFlange: +(flangeIn * IN).toFixed(2), maxAngle, bendable: true,
});
export const PRESETS: SMRules[] = [
  scs('scs-a36-250', 'SendCutSend A36 .250″ (6.35 mm)', 'steel-A36', 0.25, 0.36, 0.15, 1.361),
  { preset: 'scs-a36-313', label: 'SendCutSend A36 .313″ (7.95 mm) — cut only, no bending', material: 'steel-A36', thickness: 7.950, radius: 7.95, k: 0.4, minRadius: 7.95, minFlange: 0, maxAngle: 0, bendable: false },
  scs('steel-11ga', '11 ga steel .119″ (3.02 mm)', 'steel-A36', 0.119, 0.38, 0.063, 0.466),
  scs('steel-16ga', '16 ga steel .059″ (1.50 mm)', 'steel-A36', 0.059, 0.40, 0.063, 0.309),
  scs('al-125', 'Aluminium 5052 .125″ (3.18 mm)', 'aluminum-5052', 0.125, 0.44, 0.125, 0.476),
];
/** Minimum inside radius as a multiple of thickness, for custom rules (typical air-bend guidance). */
export const MIN_R_FACTOR: Record<string, number> = { 'steel-A36': 0.5, 'steel-S275': 0.8, 'steel-S355': 1, 'stainless-304': 0.5, 'aluminum-5052': 1, 'aluminum-6061': 2.5 };
export const presetById = (id: string): SMRules | undefined => PRESETS.find((p) => p.preset === id);
export const DEFAULT_PRESET = 'steel-11ga';

/** Custom rules: start from a preset, change thickness / radius / K. The minimum radius follows the material. */
export function customRules(base: SMRules, o: { thickness?: number; radius?: number; k?: number; material?: string }): SMRules {
  const material = o.material ?? base.material, thickness = o.thickness ?? base.thickness;
  const same = thickness === base.thickness && material === base.material;
  return {
    ...base, preset: same && o.radius === undefined && o.k === undefined ? base.preset : 'custom', material, thickness,
    radius: o.radius ?? base.radius, k: o.k ?? base.k,
    minRadius: same ? base.minRadius : +((MIN_R_FACTOR[material] ?? 1) * thickness).toFixed(3),
    minFlange: same ? base.minFlange : 0, maxAngle: same && base.bendable ? base.maxAngle : 135, bendable: same ? base.bendable : true,
    label: same && o.radius === undefined && o.k === undefined ? base.label : `Custom ${thickness} mm, R${o.radius ?? base.radius}, K ${o.k ?? base.k}`,
  };
}
const deg = (a: number) => (a * Math.PI) / 180;
/** Bend allowance (neutral-axis arc length), outside setback and bend deduction for one bend (mm). */
export function bendMath(r: Pick<SMRules, 'thickness' | 'radius' | 'k'>, angleDeg: number): { ba: number; ossb: number; bd: number } {
  const ba = deg(angleDeg) * (r.radius + r.k * r.thickness), ossb = Math.tan(deg(angleDeg) / 2) * (r.radius + r.thickness);
  return { ba, ossb, bd: 2 * ossb - ba };
}
const f = (v: number) => String(Math.round(v * 100) / 100);
/** Plain-language refusal for a bend these rules can't make, or null. */
export function bendProblem(r: SMRules, angle: number, flangeLength?: number): string | null {
  if (!r.bendable) return `${r.label}: this stock can’t be bent (SendCutSend doesn’t bend it). Pick a thinner preset, or cut it flat.`;
  if (r.radius < r.minRadius - 1e-9) return `A ${f(r.radius)} mm inside bend radius is too tight for ${f(r.thickness)} mm ${r.material.replace(/^steel-/, "steel ").replace(/^stainless-/, "stainless ").replace(/^aluminum-/, "aluminium ")} — the minimum is ${f(r.minRadius)} mm. Set the bend radius to ${f(r.minRadius)} mm or more.`;
  if (!(angle > 0)) return 'The bend angle must be more than 0°.';
  if (angle > r.maxAngle) return `${f(angle)}° is more than this stock can be bent (${r.maxAngle}° max). Use a smaller angle.`;
  if (flangeLength !== undefined && r.minFlange && flangeLength < r.minFlange - 1e-9) return `A ${f(flangeLength)} mm flange is too short to form in ${f(r.thickness)} mm stock — the press brake needs at least ${f(r.minFlange)} mm (outside). Make it longer.`;
  return null;
}

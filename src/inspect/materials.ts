/** Density library for mass properties (kg/m³, typical air-dry values for timber at ~12 % moisture). */
export interface Material { id: string; name: string; density: number; kind: 'wood' | 'metal' | 'stone' }
export const MATERIALS: Material[] = [
  { id: 'red-oak', name: 'Red oak', density: 705, kind: 'wood' },
  { id: 'white-oak', name: 'White oak', density: 755, kind: 'wood' },
  { id: 'european-oak', name: 'European oak', density: 720, kind: 'wood' },
  { id: 'hard-maple', name: 'Hard maple', density: 705, kind: 'wood' },
  { id: 'soft-maple', name: 'Soft maple', density: 610, kind: 'wood' },
  { id: 'black-walnut', name: 'Black walnut', density: 610, kind: 'wood' },
  { id: 'mild-steel', name: 'Mild steel', density: 7850, kind: 'metal' },
  { id: 'stainless-304', name: 'Stainless steel 304', density: 8000, kind: 'metal' },
  { id: 'aluminium-6061', name: 'Aluminium 6061', density: 2700, kind: 'metal' },
  { id: 'slate', name: 'Slate', density: 2800, kind: 'stone' },
];
export const DEFAULT_MATERIAL = 'red-oak';
export const materialById = (id: string | undefined): Material => MATERIALS.find((m) => m.id === id) ?? MATERIALS.find((m) => m.id === DEFAULT_MATERIAL)!;
/** Best match for a free-text BOM material ("Oak", "Steel", "Walnut"…), or undefined. */
export function guessMaterial(text: string | undefined): string | undefined {
  const t = (text ?? '').toLowerCase();
  if (!t) return undefined;
  const exact = MATERIALS.find((m) => m.name.toLowerCase() === t || m.id === t);
  if (exact) return exact.id;
  const rules: [RegExp, string][] = [[/white\s*oak/, 'white-oak'], [/oak/, 'red-oak'], [/soft\s*maple/, 'soft-maple'], [/maple/, 'hard-maple'], [/walnut/, 'black-walnut'], [/stainless/, 'stainless-304'], [/steel/, 'mild-steel'], [/alu/, 'aluminium-6061'], [/slate/, 'slate']];
  return rules.find(([re]) => re.test(t))?.[1];
}

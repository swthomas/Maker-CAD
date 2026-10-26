/** Tessellation tolerance shared by the view, the shape outlines and the dim audit (pure: no three / DOM). */
/** Largest allowed chord (sagitta) error of any tessellated curve the view draws, mm (Gauge spec: under 0.5). */
export const CHORD_TOL_MM = 0.2;
/** Segments for an arc of `radius` mm spanning `angle` rad so the chord error stays under CHORD_TOL_MM; at least
 * `min`; a full circle rounds up to a multiple of 4 so the axis extremes are vertices (exact bounding box). */
export function arcSegments(radius: number, angle = Math.PI * 2, min = 8, tol = CHORD_TOL_MM): number {
  const step = radius > tol ? 2 * Math.acos(1 - tol / radius) : Math.PI / 2;
  let n = Math.max(min, Math.ceil(angle / step - 1e-9));
  if (Math.abs(angle - Math.PI * 2) < 1e-9) n = Math.ceil(n / 4) * 4;
  return Math.min(n, 4096);
}
/**
 * Viewport display geometry only (never the export / import-format outlines, which keep CHORD_TOL_MM and the documented
 * segment counts): arcs drawn to a 0.02 mm chord error or at most 4° a segment, whichever gives more segments, up to
 * DISPLAY_MAX_ARC_SEGMENTS per arc. A 78 mm corner: 35 segments per 90° (the outline's 11 showed kinks at 32× zoom:
 * Gauge r10). Full circles round up to a multiple of 4 (axis extremes stay vertices).
 */
export const DISPLAY_CHORD_TOL_MM = 0.02;
export const DISPLAY_MAX_STEP_DEG = 4;
export const DISPLAY_MAX_ARC_SEGMENTS = 256;
export function displayArcSegments(radius: number, angle = Math.PI * 2): number {
  const a = Math.abs(angle), byChord = arcSegments(radius, a, 1, DISPLAY_CHORD_TOL_MM), byAngle = Math.ceil(a / ((DISPLAY_MAX_STEP_DEG * Math.PI) / 180) - 1e-9);
  let n = Math.min(DISPLAY_MAX_ARC_SEGMENTS, Math.max(1, byChord, byAngle));
  if (Math.abs(a - Math.PI * 2) < 1e-9) n = Math.ceil(n / 4) * 4;
  return n;
}

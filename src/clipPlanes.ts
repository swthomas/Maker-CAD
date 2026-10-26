/**
 * Camera clip planes that follow the scene (Gauge r18 / r18b / r18c). Pure: the 3D view calls it before every render
 * (ExtrudeView.syncClip → sceneClip.ts → here, from scene.onBeforeRender), so orbit, zoom, fit, presets, tweens,
 * snapshots and the realistic / AO paths all get it.
 *
 * Depths are measured along the camera's forward axis (the near / far planes are perpendicular to it).
 * - far = the scene bounds' far side + margin (margin = 2 % of the bounds' half-diagonal, at least 10 mm). The bounds
 *   hold every visible root and the grid.
 * - nearest = a lower bound on the depth of the closest geometry the camera can see, over every part's ORIENTED box
 *   (its geometry's own box under its world matrix; r18b used world AABBs, which a rotated part inflates):
 *   - eye outside the box: max(the box's nearest corner depth, its distance from the eye × cos(the frustum's widest
 *     ray angle));
 *   - eye inside the box: the exact distance from the eye to the part's nearest triangle × that cos (sceneClip.ts
 *     measures it; a box given without it counts as 0). An eye-containing box is never skipped.
 * - near wants to be at least NEAR_MIN_MM (5 mm), far / MAX_DEPTH_RATIO (1000) and NEAR_OF_TARGET (2 %) of the
 *   orbit-target distance, for depth precision.
 * - near never passes the nearest geometry: it is nearest − margin when that is at least what precision wants, otherwise
 *   min(wanted, NEAR_BACKOFF (0.9) × nearest), and never under NEAR_HARD_MIN_MM (1 mm). The one exception: geometry
 *   closer than 1 mm to the eye is cut.
 * - What that guarantees, in terms of d = the clearance the view can measure (the smallest, over the drawn parts and the
 *   grid, of the distance from the eye to the part's oriented box, or, for a part whose box holds the eye, to its
 *   surface), with cosE = cos(the frustum's widest ray angle, the view offset included):
 *     near ≥ max(1 mm, min(5 mm, 0.9 · cosE · d)),
 *   so near is at least 5 mm whenever d ≥ 5 / (0.9 · cosE). The app moves the camera axis off the canvas centre for
 *   its panels (ExtrudeView.refreshInsets: a view offset), which widens the frustum on one side. In Gauge's default pane
 *   (884 × 1152, the timeline strip over the bottom 71 px: offset 35.5 px) at fov 50, cosE is 0.8534 and near reaches
 *   5 mm from d = 6.51 mm (6.16 at fov 40); with the panels at their 60 % cap, cosE 0.7285 and 7.63 mm. Closer than
 *   that, near drops below 5 mm: S1 (the eye in the rb1 end block, 6.40 mm from the sleeve wall) gets 4.916, Gauge's
 *   "front6" poses 6 mm from the rb1 leg face and the sofa panel 4.61–4.72 (Gauge r18e, in the app; r18d's 6.44 mm /
 *   4.97 came from a test harness without the offset). r18c's "near ≥ 5 unless geometry is within 5.6 mm" was wrong: a
 *   surface 5.6 mm away towards a frustum corner is only 4.8 mm deep, so no rule that keeps it visible can promise
 *   that. Checked in the app's pane by scripts/test-clip-planes.mts (and the nearest bound itself, exactly as above).
 * - Depth precision (24-bit): the formula step(z) = z² (far − near) / (far · near · 2^24) is the TYPICAL step, not a
 *   bound: two faces one formula step apart fight on 20–50 % of samples (Gauge r18d / r18e on SwiftShader, and
 *   scripts/test-gl-view.mts on headless-gl's ANGLE). A surface seen at a slant fights more, for two reasons: its depth
 *   is interpolated across the screen, and the rasteriser snaps its vertices to a sub-pixel grid, which moves a slanted
 *   face's depth by its slope times the snap. SwiftShader (Chrome's CPU WebGL, Gauge's renderer) snaps to 1/16 px (its
 *   4 sub-pixel bits): a whole triangle then sits up to slope × 1/16 px off, and a pair of parallel faces closer than
 *   that flips triangle by triangle (Gauge r18f: sofa h5, near 43 z 800, 3.7–4.6 % at 45–70°, 8–13 % at 80–85°; the same
 *   pattern in every configuration once the gap is scaled to z, so not a depth-buffer effect). For a surface whose
 *   normal is θ from the view axis (the camera's forward direction), the separation along the view axis that resolves is
 *     resolvableSeparation(z, near, θ, px) = DEPTH_RESOLVE_K (3) · z² / (near · 2^24) / √cos θ  +  px · tan θ / 8,
 *   θ ≤ 85°, px = one pixel's footprint at depth z (pixelMm: 2 z tan(fov / 2) / canvas height in px). The first term is
 *   the depth buffer (≥ the formula step; √cos θ grows it 1.4× at 60°, 2.4× at 80°, 3.4× at 85°), the second the snap
 *   (SNAP_PX = 1/8 px of slope: twice SwiftShader's 1/16). Measured by scripts/test-gl-view.mts on headless-gl's ANGLE
 *   and by scripts/test-gl-swiftshader.mts on SwiftShader (ANGLE's Vulkan back end with Chrome's SwiftShader library),
 *   17 configurations (Gauge's, near 1 mm … 4830 mm) in 7 tilt bins up to 85°, worst of 3 seeds: ≤ 0.3 % of samples
 *   fight on either (the tests allow 1.5 %; on a machine without Chrome / Chromium the SwiftShader script skips, and the
 *   rule then rests on ANGLE plus Gauge's r18f SwiftShader numbers). Without the snap term SwiftShader fights on up to 10 % (sofa h5, 84–85°);
 *   without the slope term up to 38 %. Beyond 85° nothing is claimed. Consequences in the app's pane (fov 50, 1152 px),
 *   near ≥ 5 mm: facing, 0.06 mm resolves out to 1.29 m, 0.18 mm to 2.24 m, the rb1's 0.6 mm sleeve wall to 4.1 m; at
 *   45° 0.49 / 1.19 / 2.75 m; at 80° 0.10 / 0.30 / 0.92 m. At the 1 mm floor: 0.18 mm at 1 m facing, 0.95 mm at the far
 *   rb1 sleeve (2.3 m), more than the 0.6 mm sleeve gap, so with the eye within ~1 mm of a part the far sleeve can
 *   fight. In the app's scenes no distinct faces are that close: on SwiftShader, Gauge's 188 sofa poses (and the h5
 *   eyes) show no face fighting against an exact reference, only isolated seam and silhouette pixels; flush faces are
 *   handled by the inlay bias and the inner parts' offset and trimmed faces (innerParts.ts). The measurement counts only
 *   pixels the nearer face covers: a farther face's projection is shifted towards the view centre and shows past the
 *   nearer one's centre-side edge, by perspective, not depth (up to 0.7 points of r18d's numbers).
 * - orthographic: near / far enclose the bounds from the camera position (near may be negative; ortho depth is linear,
 *   step = (far − near) / 2^24).
 * depthStep() is the 24-bit depth-buffer step at a depth, for the precision tests.
 */
export const CLIP_MARGIN_K = 0.02;
export const CLIP_MARGIN_MIN_MM = 10;
export const MAX_DEPTH_RATIO = 1000;
export const NEAR_MIN_MM = 5;
export const NEAR_HARD_MIN_MM = 1;
export const NEAR_OF_TARGET = 0.02;
/** near backs off to this fraction of the nearest geometry's depth bound when nearest − margin is too close */
export const NEAR_BACKOFF = 0.9;
/** faces DEPTH_RESOLVE_K · z² / (near · 2^24) / √cos θ + SNAP_PX · px · tan θ apart resolve reliably (see the header) */
export const DEPTH_RESOLVE_K = 3;
/** the sub-pixel snap the rule allows for, in px of a slanted face's depth slope: twice SwiftShader's 1/16 px grid */
export const SNAP_PX = 1 / 8;
/** one pixel's footprint (mm) at view depth z for a perspective camera of vertical fov `fovDeg` on a canvas `heightPx` tall */
export function pixelMm(z: number, fovDeg: number, heightPx: number): number {
  return (2 * z * Math.tan((fovDeg * Math.PI) / 360)) / heightPx;
}
/** the separation along the view axis (mm) at which two parallel faces at view depth z resolve, for faces whose normal
 * is `tilt` rad from the view axis (claimed up to 85°; see the header); `px` is a pixel's footprint at z (pixelMm), which
 * only matters off facing (tilt 0 needs none) */
export function resolvableSeparation(z: number, near: number, tilt = 0, px = 0): number {
  const t = Math.min(Math.abs(tilt), (85 * Math.PI) / 180);
  return (DEPTH_RESOLVE_K * z * z) / (near * 2 ** 24) / Math.sqrt(Math.cos(t)) + SNAP_PX * px * Math.tan(t);
}
type V3 = [number, number, number];
/** a part's bound: an oriented box (centre c, unit axes, half extents) or a world AABB (min / max); `inner` is the exact
 * distance from the eye to the part's surface, given when the eye is inside the box (sceneClip.ts) */
export type ClipPart = { min?: V3; max?: V3; c?: V3; axes?: [V3, V3, V3]; half?: V3; inner?: number };
export type ClipInput = { min: V3; max: V3; parts?: ClipPart[]; cam: V3; forward: V3; ortho: boolean; targetDist?: number; cosEdge?: number };
export type Clip = { near: number; far: number; nearest: number; inside: number };
export function clipPlanes(o: ClipInput): Clip {
  const { min, max, cam } = o, fl = Math.hypot(...o.forward) || 1, f = o.forward.map((v) => v / fl) as V3;
  const depthRange = (a: V3, b: V3): [number, number] => {
    let lo = Infinity, hi = -Infinity;
    for (const x of [a[0], b[0]]) for (const y of [a[1], b[1]]) for (const z of [a[2], b[2]]) {
      const d = (x - cam[0]) * f[0] + (y - cam[1]) * f[1] + (z - cam[2]) * f[2];
      lo = Math.min(lo, d); hi = Math.max(hi, d);
    }
    return [lo, hi];
  };
  const [dmin, dmax] = depthRange(min, max);
  const R = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2, m = Math.max(CLIP_MARGIN_MIN_MM, CLIP_MARGIN_K * R);
  if (o.ortho) return { near: dmin - m, far: dmax + m, nearest: dmin, inside: 0 };
  const far = Math.max(dmax + m, 2 * m);
  const cosE = Math.min(1, Math.max(0.05, o.cosEdge ?? 0.5));
  let nearest = Infinity, inside = 0;
  for (const p0 of o.parts ?? [{ min, max }]) {
    const p = toObb(p0);
    // the eye in the box's frame: the distance to the box and the depth range of its 8 corners
    let d2 = 0, lo = Infinity, hi = -Infinity;
    const e = [0, 1, 2].map((i) => (cam[0] - p.c[0]) * p.axes[i][0] + (cam[1] - p.c[1]) * p.axes[i][1] + (cam[2] - p.c[2]) * p.axes[i][2]);
    for (let i = 0; i < 3; i++) { const out = Math.abs(e[i]) - p.half[i]; if (out > 0) d2 += out * out; }
    const fc = f[0] * (p.c[0] - cam[0]) + f[1] * (p.c[1] - cam[1]) + f[2] * (p.c[2] - cam[2]);
    let spread = 0;
    for (let i = 0; i < 3; i++) spread += p.half[i] * Math.abs(f[0] * p.axes[i][0] + f[1] * p.axes[i][1] + f[2] * p.axes[i][2]);
    lo = fc - spread; hi = fc + spread;
    if (hi <= 0) continue; // wholly behind the eye
    if (d2 === 0) {
      // the eye is inside this box: its own surface bounds near (the exact distance when known, else 0 → the hard floor)
      inside++;
      nearest = Math.min(nearest, (p0.inner ?? 0) * cosE);
      continue;
    }
    nearest = Math.min(nearest, Math.max(lo, Math.sqrt(d2) * cosE));
  }
  const want = Math.max(NEAR_MIN_MM, far / MAX_DEPTH_RATIO, NEAR_OF_TARGET * (o.targetDist ?? 0));
  let near = !Number.isFinite(nearest) ? want : nearest - m >= want ? nearest - m : Math.min(want, NEAR_BACKOFF * nearest);
  near = Math.max(NEAR_HARD_MIN_MM, Math.min(near, 0.99 * far));
  return { near, far, nearest, inside };
}
type Obb = { c: V3; axes: [V3, V3, V3]; half: V3 };
function toObb(p: ClipPart): Obb {
  if (p.c && p.axes && p.half) return p as Obb;
  const a = p.min!, b = p.max!;
  return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2] };
}
/** the 24-bit depth-buffer step (mm) at view depth z for a perspective near / far: z² (far − near) / (far · near · 2^24) */
export function depthStep(z: number, near: number, far: number): number { return (z * z * (far - near)) / (far * near * 2 ** 24); }

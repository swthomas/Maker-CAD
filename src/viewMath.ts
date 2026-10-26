/** Pure camera / ViewCube maths shared by the 3D view, the ViewCube and the tests (three.js world: +X right, +Y up, +Z front). */
import * as THREE from 'three';

export type ViewName = 'home' | 'iso' | 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
/** Direction from the target to the camera for each preset. */
export const VIEW_DIRS: Record<ViewName, [number, number, number]> = {
  home: [0.62, 0.48, 0.62], iso: [1, 1, 1], front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001],
};

/** Extra room around the first timeline body when it is framed (bounding sphere × this). */
export const FIRST_BODY_MARGIN = 1.6;

/** Camera pose that fits `box` in view looking along `dir` (target → camera). Uses the bounding sphere, so any
 * direction fits; `aspect` < 1 (tall panes) widens the distance so the horizontal extent fits too. */
export function framePose(box: THREE.Box3, dir: THREE.Vector3, fovDeg: number, aspect: number, margin = 1.1): { target: THREE.Vector3; position: THREE.Vector3 } {
  const target = box.getCenter(new THREE.Vector3());
  const r = Math.max(1, box.getSize(new THREE.Vector3()).length() / 2);
  const vHalf = (fovDeg * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const dist = (r / Math.sin(Math.min(vHalf, hHalf))) * margin;
  return { target, position: target.clone().addScaledVector(dir.clone().normalize(), dist) };
}

/** ViewCube arrows: ▶ brings the face on the right round to face you (front → right), ◀ the left one, ▲ looks from above, ▼ from below. */
export function rotateStep(offset: THREE.Vector3, step: 'left' | 'right' | 'up' | 'down'): THREE.Vector3 {
  const o = offset.clone();
  if (step === 'left' || step === 'right') return o.applyAxisAngle(new THREE.Vector3(0, 1, 0), step === 'right' ? Math.PI / 2 : -Math.PI / 2);
  const y0 = o.y / o.length();
  if ((step === 'up' && y0 > 0.999) || (step === 'down' && y0 < -0.999)) return o; // already looking from the pole
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), o).normalize();
  if (right.lengthSq() < 1e-9) right.set(1, 0, 0); // looking straight down/up
  const n = o.clone().applyAxisAngle(right, step === 'up' ? -Math.PI / 2 : Math.PI / 2);
  // never flip over the pole: clamp to just off top/bottom so OrbitControls keeps +Y up
  const len = n.length(), y = n.y / len;
  if (Math.abs(y) > 0.9999) return new THREE.Vector3(0, Math.sign(y) * len, len * 1e-4);
  return n;
}

/** CSS matrix3d for the ViewCube so it shows the world axes as the camera sees them (CSS is Y-down). */
export function cubeMatrix(q: { x: number; y: number; z: number; w: number }): number[] {
  const { x, y, z, w } = q;
  const r = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ]; // row-major R^T (world → camera)
  const f = (i: number, j: number) => r[i * 3 + j] * (i === 1 ? -1 : 1) * (j === 1 ? -1 : 1);
  return [f(0, 0), f(1, 0), f(2, 0), 0, f(0, 1), f(1, 1), f(2, 1), 0, f(0, 2), f(1, 2), f(2, 2), 0, 0, 0, 0, 1];
}

/** Pixels of the 3D pane covered by docked / floating panels. */
export interface Insets { left: number; right: number; top: number; bottom: number }
export const NO_INSETS: Insets = { left: 0, right: 0, top: 0, bottom: 0 };

/** Turn the panels' rectangles (pane-relative px) into insets. Each panel gives up whichever strip costs the least
 * view area: the side it is nearest to (left / right), or the band (top / bottom). Small things are ignored: the
 * ViewCube, a collapsed panel header (< 4 % of the pane) — counting a collapsed header as a whole side is what
 * pushed Fit off-centre. */
export function insetsFrom(W: number, H: number, rects: { x: number; y: number; w: number; h: number }[]): Insets {
  const i = { ...NO_INSETS };
  for (const r of rects) {
    if (r.w <= 0 || r.h <= 0) continue;
    if ((r.w <= 0.12 * W && r.h <= 0.12 * H) || r.w * r.h < 0.04 * W * H) continue;
    const leftSide = r.x + r.w / 2 < W / 2, topBand = r.y + r.h / 2 < H / 2;
    const side = leftSide ? r.x + r.w : W - r.x, band = topBand ? r.y + r.h : H - r.y;
    if (side * H <= band * W) { if (leftSide) i.left = Math.max(i.left, side); else i.right = Math.max(i.right, side); }
    else if (topBand) i.top = Math.max(i.top, band); else i.bottom = Math.max(i.bottom, band);
  }
  // never let panels claim more than 60 % of either direction
  const cap = (a: number, b: number, total: number) => { const s = a + b, max = 0.6 * total; return s > max ? [a * max / s, b * max / s] : [a, b]; };
  [i.left, i.right] = cap(i.left, i.right, W);
  [i.top, i.bottom] = cap(i.top, i.bottom, H);
  return i;
}

/** Camera settings so the model is framed in the *free* part of the pane: the field of view and aspect of the free
 * rectangle, and the view offset that moves the camera axis to its centre (three.js setViewOffset arguments). */
export function insetFrame(W: number, H: number, ins: Insets, fovDeg: number): { fov: number; aspect: number; offX: number; offY: number } {
  const fw = Math.max(1, W - ins.left - ins.right), fh = Math.max(1, H - ins.top - ins.bottom);
  const fov = (2 * Math.atan(Math.tan((fovDeg * Math.PI) / 360) * (fh / H)) * 180) / Math.PI;
  return { fov, aspect: fw / fh, offX: (ins.right - ins.left) / 2, offY: (ins.bottom - ins.top) / 2 };
}

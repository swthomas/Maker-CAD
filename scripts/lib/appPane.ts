/**
 * The app's 3D pane as the tests set it up (Gauge r18e): the canvas size and the panels over it, run through the app's
 * own insetsFrom → insetFrame, so the camera gets the same view offset ExtrudeView.refreshInsets gives it in the app.
 *
 * APP_PANE is Gauge's default pane: an 884 × 1152 canvas with the timeline strip (8 px from the bottom, 63 px tall)
 * over its bottom 71 px. The app moves the camera axis to the centre of the free area: a view offset of 35.5 px, which
 * widens the frustum's lowest corner rays (cosE 0.8534 at fov 50, not the 0.8621 of a centred frustum). The tests used
 * a centred frustum until r18e and so quoted near 4.97 for S1 where the app sets 4.916.
 * PANES_CAP is the most the panels can take: insetsFrom caps them at 60 % of the pane per axis, here all of it on the
 * right and the bottom (view offset 265.2, 345.6 px): the widest frustum the app can have at a given fov.
 */
import * as THREE from 'three';
import { insetFrame, insetsFrom, type Insets } from '../../src/viewMath';

export type Pane = { name: string; W: number; H: number; panels: { x: number; y: number; w: number; h: number }[] };
export const APP_PANE: Pane = { name: 'app pane 884 × 1152, timeline strip', W: 884, H: 1152, panels: [{ x: 8, y: 1152 - 71, w: 868, h: 63 }] };
export const PANES_CAP: Pane = { name: 'panels at the 60 % cap', W: 884, H: 1152, panels: [{ x: 884 - 530.4, y: 0, w: 530.4, h: 1152 }, { x: 0, y: 1152 - 691.2, w: 884, h: 691.2 }] };
export const paneInsets = (p: Pane): Insets => insetsFrom(p.W, p.H, p.panels);
/** the view offset the app gives a camera with this fov in this pane (ExtrudeView.refreshInsets) */
export function paneOffset(p: Pane, fov: number): { offX: number; offY: number } {
  const f = insetFrame(p.W, p.H, paneInsets(p), fov);
  return { offX: f.offX, offY: f.offY };
}
/** set a perspective camera up as the app does in this pane: aspect W / H and the panels' view offset */
export function applyPane(c: THREE.PerspectiveCamera, p: Pane): void {
  c.aspect = p.W / p.H;
  const { offX, offY } = paneOffset(p, c.fov);
  if (offX || offY) c.setViewOffset(p.W, p.H, offX, offY, p.W, p.H); else c.clearViewOffset();
  c.updateProjectionMatrix();
}
/** cos of the widest ray of a fov / aspect frustum moved by a view offset (offX, offY px of a W × H pane), from the
 * geometry alone (independent of three's projection and of sceneClip.frustumCosEdge): the shifted window reaches
 * 1 + 2|off| / size of the half-extent on each axis */
export function cosEdge(fov: number, W: number, H: number, offX = 0, offY = 0): number {
  const t = Math.tan((fov * Math.PI) / 360), tx = t * (W / H) * (1 + (2 * Math.abs(offX)) / W), ty = t * (1 + (2 * Math.abs(offY)) / H);
  return 1 / Math.sqrt(1 + tx * tx + ty * ty);
}
export const paneCosEdge = (p: Pane, fov: number): number => { const o = paneOffset(p, fov); return cosEdge(fov, p.W, p.H, o.offX, o.offY); };

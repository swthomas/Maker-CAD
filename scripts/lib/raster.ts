/**
 * Headless render check for the clip planes: a software z-buffer of an appScene's triangles, at a given resolution,
 * the way the GPU would draw them with the camera's near / far:
 * - triangles clipped in homogeneous clip space against the near (z ≥ −w) and far (z ≤ w) planes;
 * - a face edge-on to the eye (zero screen area, only rounding left after clipping) draws nothing, as on the GPU;
 * - back faces culled (the part materials are FrontSide), mirrored instances' winding flipped as three does;
 * - depth = window z quantised to a 24-bit buffer, LessEqual test in scene order (WebGL's default);
 * and a reference pass with no near / far (w > 1e-4 mm only) and exact float64 depth (1/w; ortho: view z), strict Less.
 * Per pixel: the index of the part drawn (−1 none). wrong = pixels whose part differs from the reference.
 * Not WebGL (three r186 needs WebGL2, which headless-gl does not have): it checks what the planes and the depth
 * buffer decide, not shading.
 */
import * as THREE from 'three';
import type { AppScene } from './appScene';

type Pass = { id: Int32Array; tie: Int32Array; ids: string[]; depth: Float64Array; depth2: Float64Array; minFrag: number };
const DEPTH_MAX = 2 ** 24 - 1;
/** surfaces of two parts closer than this at a pixel are touching faces, not a gap the depth buffer must resolve */
export const COINCIDENT_MM = 0.01;

function clipPoly(poly: number[][], plane: (v: number[]) => number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = plane(a), db = plane(b);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(a.map((x, k) => x + (b[k] - x) * t)); }
  }
  return out;
}

export function rasterize(s: AppScene, cam: THREE.Camera, W: number, H: number, exact: boolean): Pass {
  cam.updateMatrixWorld();
  const ortho = (cam as THREE.OrthographicCamera).isOrthographicCamera === true;
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const ids: string[] = [], id = new Int32Array(W * H).fill(-1), qd = new Uint32Array(W * H).fill(0xffffffff), xd = new Float64Array(W * H).fill(-Infinity), tie = new Int32Array(W * H).fill(-1), xd2 = new Float64Array(W * H).fill(-Infinity);
  let minInv = -Infinity;
  const m = new THREE.Matrix4(), mvp = new THREE.Matrix4(), v = new THREE.Vector4();
  for (const { mesh, ids: pids } of s.meshes) {
    const g = mesh.geometry, pos = g.getAttribute('position'), idx = g.index, n = idx ? idx.count : pos.count;
    const im = mesh as THREE.InstancedMesh;
    pids.forEach((pid, inst) => {
      const k = ids.push(pid) - 1;
      if (im.isInstancedMesh) { im.getMatrixAt(inst, m); m.premultiply(mesh.matrixWorld); } else m.copy(mesh.matrixWorld);
      mvp.multiplyMatrices(vp, m);
      const flip = m.determinant() < 0; // three flips the front face for mirrored objects
      const clip: number[][] = [];
      for (let i = 0; i < pos.count; i++) { v.set(pos.getX(i), pos.getY(i), pos.getZ(i), 1).applyMatrix4(mvp); clip.push([v.x, v.y, v.z, v.w]); }
      for (let t = 0; t + 2 < n; t += 3) {
        let poly = [clip[idx ? idx.getX(t) : t], clip[idx ? idx.getX(t + 1) : t + 1], clip[idx ? idx.getX(t + 2) : t + 2]];
        poly = exact ? clipPoly(poly, (c) => c[3] - 1e-4) : clipPoly(clipPoly(poly, (c) => c[2] + c[3]), (c) => c[3] - c[2]);
        if (poly.length < 3) continue;
        const sp = poly.map((c) => [((c[0] / c[3] + 1) / 2) * W, ((1 - c[1] / c[3]) / 2) * H, exact ? (ortho ? -c[2] : 1 / c[3]) : (c[2] / c[3] + 1) / 2]);
        for (let f = 1; f + 1 < sp.length; f++) {
          const [ax, ay, az] = sp[0], [bx, by, bz] = sp[f], [cx, cy, cz] = sp[f + 1];
          const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-7 * W * H || (area < 0) === flip) continue; // FrontSide: back faces culled (screen y is down)
          const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const px = x + 0.5, py = y + 0.5;
            const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area, w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const z = w0 * az + w1 * bz + w2 * cz, i = y * W + x;
            if (exact) {
              if (z > minInv) minInv = z;
              // keep the nearest and the second-nearest part per pixel (their depth gap tells a coincident face, e.g.
              // two parts meeting at an edge, from a depth-precision fight)
              if (z > xd[i]) { if (id[i] !== k) { tie[i] = id[i]; xd2[i] = xd[i]; } xd[i] = z; }
              else { if (k !== id[i] && z > xd2[i]) { tie[i] = k; xd2[i] = z; } continue; }
            }
            else { const d = Math.round(Math.min(1, Math.max(0, z)) * DEPTH_MAX); if (d > qd[i]) continue; qd[i] = d; }
            id[i] = k;
          }
        }
      }
    });
  }
  // exact pass: view depth per drawn pixel (perspective 1/(1/w); ortho −z_clip is linear, reported as is) and the
  // nearest fragment anywhere in the lateral frustum, hidden or not
  const depth = new Float64Array(W * H).fill(NaN), depth2 = new Float64Array(W * H).fill(NaN);
  if (exact) for (let i = 0; i < W * H; i++) { if (id[i] >= 0) depth[i] = ortho ? xd[i] : 1 / xd[i]; if (tie[i] >= 0) depth2[i] = ortho ? xd2[i] : 1 / xd2[i]; }
  return { id, tie, ids, depth, depth2, minFrag: ortho ? -Infinity : 1 / minInv };
}

/** the app pass against the reference: drawn pixels, the pixels whose part differs, and how many of those the reference
 * draws no farther than near (geometry in front of the near plane: only allowed at the 1 mm hard floor) */
export function renderCheck(s: AppScene, cam: THREE.PerspectiveCamera | THREE.OrthographicCamera, W: number, H: number): { drawn: number; refDrawn: number; wrong: number; wrongNear: number; coincident: number; zmin: number; zmax: number; minFrag: number } {
  const a = rasterize(s, cam, W, H, false), b = rasterize(s, cam, W, H, true);
  let drawn = 0, refDrawn = 0, wrong = 0, wrongNear = 0, coincident = 0, zmin = Infinity, zmax = 0;
  for (let i = 0; i < W * H; i++) {
    if (b.id[i] >= 0) { zmin = Math.min(zmin, b.depth[i]); zmax = Math.max(zmax, b.depth[i]); }
    if (a.id[i] >= 0) drawn++;
    if (b.id[i] >= 0) refDrawn++;
    const got = a.id[i] < 0 ? '' : a.ids[a.id[i]];
    // a pixel where the app drew the reference's second part and the two surfaces are within COINCIDENT_MM: faces that
    // touch (two parts meeting at an edge), which no near / far can separate; counted apart, not as wrong
    if (got !== (b.id[i] < 0 ? '' : b.ids[b.id[i]]) && b.tie[i] >= 0 && got === b.ids[b.tie[i]] && Math.abs(b.depth2[i] - b.depth[i]) <= COINCIDENT_MM) { coincident++; continue; }
    if (got !== (b.id[i] < 0 ? '' : b.ids[b.id[i]])) { wrong++; if (b.depth[i] <= cam.near * (1 + 1e-3)) wrongNear++; }
  }
  return { drawn, refDrawn, wrong, wrongNear, coincident, zmin, zmax, minFrag: b.minFrag };
}

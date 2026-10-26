/**
 * Exact per-pixel part ownership for a real-tab snap: the snap's import file (meta.request.import) read with the same
 * importer, every part's view geometry (parts3d.localGeometry: boxes, cylinders, extrusions with their holes) placed
 * with partMatrix, projected with the snap's camera (meta.camera.viewProj) and z-buffered at the PNG's resolution.
 * Returns the part id index per pixel (−1: none) and the ids, or null when the import file can't be read. A ring band
 * and the core filling its hole share one bounding box, so bbox ownership can't tell them apart (Gauge r10).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { readImport } from '../../src/importFormat';
import { localGeometry, partMatrix } from '../../src/parts3d';
import type { PartDef } from '../../src/importFormat/types';

export function idBuffer(meta: { request?: { import?: string }; camera?: { viewProj: number[]; canvas: [number, number] } }, W: number, H: number, hidden: string[] = []): { ids: string[]; id: Int32Array } | null {
  const imp = meta.request?.import, cam = meta.camera;
  if (!imp || !cam) return null;
  const root = resolve(import.meta.dirname, '../..'), f = [resolve(imp), resolve(root, `.${imp.startsWith('/') ? imp : `/${imp}`}`), resolve(root, `public${imp.startsWith('/') ? imp : `/${imp}`}`)].find((x) => existsSync(x));
  if (!f) return null;
  const r = readImport(readFileSync(f, 'utf8'));
  if (!r.ok || !r.parts) return null;
  const parts = (r.parts as PartDef[]).filter((p) => !hidden.includes(p.id));
  const M = new THREE.Matrix4().fromArray(cam.viewProj), sx = W / cam.canvas[0], sy = H / cam.canvas[1];
  const depth = new Float32Array(W * H).fill(Infinity), id = new Int32Array(W * H).fill(-1), v = new THREE.Vector3();
  parts.forEach((p, k) => {
    let g: THREE.BufferGeometry; try { g = localGeometry(p, 128); } catch { return; }
    g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(partMatrix(p));
    const pos = g.getAttribute('position'), s: number[] = [];
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); s.push(((v.x + 1) / 2) * cam.canvas[0] * sx, ((1 - v.y) / 2) * cam.canvas[1] * sy, v.z); }
    for (let t = 0; t + 2 < pos.count; t += 3) {
      const ax = s[3 * t], ay = s[3 * t + 1], az = s[3 * t + 2], bx = s[3 * t + 3], by = s[3 * t + 4], bz = s[3 * t + 5], cx = s[3 * t + 6], cy = s[3 * t + 7], cz = s[3 * t + 8];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (!area) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * az + w1 * bz + w2 * cz, i = y * W + x; if (z < -1 || z > 1 || z >= depth[i]) continue;
        depth[i] = z; id[i] = k;
      }
    }
    g.dispose();
  });
  return { ids: parts.map((p) => p.id), id };
}

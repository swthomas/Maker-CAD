/** Binary STL writer/reader. Output is Z-up (slicer convention), units mm. */
export const STL_HEADER = 'Maker CAD binary STL - units: mm - Z up';

/** three.js is Y-up; STL/slicers expect Z-up. (x, y, z) → (x, −z, y) is a proper rotation (keeps winding). */
function zUp(x: number, y: number, z: number): [number, number, number] {
  return [x, -z, y];
}

export function toBinarySTL(tris: Float32Array, header = STL_HEADER): ArrayBuffer {
  const count = tris.length / 9;
  const buf = new ArrayBuffer(84 + 50 * count);
  const dv = new DataView(buf);
  const head = new TextEncoder().encode(header.slice(0, 80));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, count, true);
  let o = 84;
  for (let t = 0; t < count; t++) {
    const v = [0, 1, 2].map((k) => zUp(tris[t * 9 + k * 3], tris[t * 9 + k * 3 + 1], tris[t * 9 + k * 3 + 2]));
    const ux = v[1][0] - v[0][0], uy = v[1][1] - v[0][1], uz = v[1][2] - v[0][2];
    const wx = v[2][0] - v[0][0], wy = v[2][1] - v[0][1], wz = v[2][2] - v[0][2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const f of [nx, ny, nz]) { dv.setFloat32(o, f, true); o += 4; }
    for (const p of v) for (const f of p) { dv.setFloat32(o, f, true); o += 4; }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}

export interface StlInfo {
  header: string;
  headerCount: number;
  actualCount: number;
  sizeOk: boolean;
  normalsFinite: boolean;
  normalsUnit: boolean;
  verticesFinite: boolean;
  bbox: { min: [number, number, number]; max: [number, number, number] };
}

export function inspectBinarySTL(buf: ArrayBuffer): StlInfo {
  const dv = new DataView(buf);
  const header = new TextDecoder().decode(new Uint8Array(buf, 0, 80)).replace(/\0+$/, '');
  const headerCount = dv.getUint32(80, true);
  const actualCount = Math.floor((buf.byteLength - 84) / 50);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let normalsFinite = true, normalsUnit = true, verticesFinite = true;
  for (let t = 0; t < actualCount; t++) {
    const o = 84 + t * 50;
    const n = [0, 1, 2].map((k) => dv.getFloat32(o + k * 4, true));
    if (!n.every(Number.isFinite)) normalsFinite = false;
    else if (Math.abs(Math.hypot(n[0], n[1], n[2]) - 1) > 1e-3) normalsUnit = false;
    for (let v = 0; v < 3; v++) {
      for (let k = 0; k < 3; k++) {
        const f = dv.getFloat32(o + 12 + v * 12 + k * 4, true);
        if (!Number.isFinite(f)) verticesFinite = false;
        if (f < min[k]) min[k] = f;
        if (f > max[k]) max[k] = f;
      }
    }
  }
  return { header, headerCount, actualCount, sizeOk: buf.byteLength === 84 + 50 * headerCount, normalsFinite, normalsUnit, verticesFinite, bbox: { min, max } };
}

/** Test fixtures: a closed box as raw triangles (CCW outward), as binary and ASCII STL. */
export function boxTris(w: number, d: number, h: number, ox = 0, oy = 0, oz = 0): Float32Array {
  const P = (x: number, y: number, z: number) => [ox + x * w, oy + y * d, oz + z * h];
  const quads = [
    [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
    [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  ];
  const out: number[] = [];
  for (const q of quads) { const [a, b, c, e] = q.map((p) => P(p[0], p[1], p[2])); out.push(...a, ...b, ...c, ...a, ...c, ...e); }
  return Float32Array.from(out);
}
export function binarySTL(t: Float32Array): Uint8Array {
  const n = t.length / 9, buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
  dv.setUint32(80, n, true);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) dv.setFloat32(84 + i * 50 + 12 + k * 4, t[i * 9 + k], true);
  return new Uint8Array(buf);
}
export function asciiSTL(t: Float32Array): Uint8Array {
  let s = 'solid box\n';
  for (let i = 0; i < t.length; i += 9) s += `facet normal 0 0 0\n outer loop\n${[0, 3, 6].map((k) => `  vertex ${t[i + k]} ${t[i + k + 1]} ${t[i + k + 2]}\n`).join('')} endloop\nendfacet\n`;
  return new TextEncoder().encode(s + 'endsolid box\n');
}
/** Minimal R12-style DXF with the given entity blocks (group-code pairs). */
export function dxf(entities: (string | number)[][], insunits?: number): string {
  const L: (string | number)[] = [0, 'SECTION', 2, 'HEADER', ...(insunits !== undefined ? [9, '$INSUNITS', 70, insunits] : []), 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'];
  for (const e of entities) L.push(...e);
  L.push(0, 'ENDSEC', 0, 'EOF');
  return L.join('\n') + '\n';
}

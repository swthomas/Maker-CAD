/**
 * Headless still of an imported piece (uses tools/glcore.mts — shared, not the recliner tools).
 * Default: the live TCF sample at docs/samples/qa-sofa-v1.json → media/import-sample.png.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readImport } from '../src/importFormat/index.ts';
import { hexToRgb, localGeometry, materialColor, materialOf, partMatrix, partsBox } from '../src/parts3d.ts';
import { GLRenderer, writePNG, type Camera, type Mat, type MeshIn } from '../tools/glcore.mts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] ?? 'docs/samples/qa-sofa-v1.json';
const out = resolve(repo, process.argv[3] ?? 'media/import-sample.png');
const r = readImport(readFileSync(resolve(repo, src), 'utf8'), { baseUrl: 'http://localhost:3000/exports/cad/x.json' });
if (!r.ok || !r.parts) throw new Error(r.errors.join('\n'));
const parts = r.parts;
const piece = r.piece!;
const b = partsBox(parts);
const c = b.getCenter(new THREE.Vector3());
const size = b.getSize(new THREE.Vector3());
const meshes: MeshIn[] = parts.map((p) => {
  const m = materialOf(p, piece);
  const mat: Mat = m?.kind === 'metal' ? 'steel' : m?.kind === 'upholstery' ? (/leather/i.test(`${m.name} ${m.id}`) ? 'leather' : 'pad') : 'oak';
  return { geometry: localGeometry(p, 32), matrix: partMatrix(p), mat, color: hexToRgb(materialColor(m)), edges: true };
});
const W = 1280, H = 720;
const gl = new GLRenderer(W, H, 2);
gl.setScene(meshes);
const eye = new THREE.Vector3(c.x + size.length() * 0.85, c.y + size.y * 0.55 + 80, c.z + size.length() * 1.15);
const cam: Camera = { eye, target: c.clone().setY(c.y + size.y * 0.05), fov: 32 };
mkdirSync(dirname(out), { recursive: true });
const title = piece.meta.title;
const sub = `${parts.length} parts · ${piece.meta.category ?? ''} · ${piece.adaptedFrom ? `adapted from ${piece.adaptedFrom}` : 'maker-cad.import 1.0'}${piece.meta.estimated ? ' · estimated' : ''} · bbox ${size.x.toFixed(0)}×${size.y.toFixed(0)}×${size.z.toFixed(0)} mm`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><filter id="s"><feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000" flood-opacity="0.6"/></filter></defs>
  <g font-family="ui-sans-serif, system-ui, sans-serif" fill="#e8eef5" filter="url(#s)">
    <text x="28" y="42" font-size="22" font-weight="600">${title.replace(/&/g,'&amp;')}</text>
    <text x="28" y="66" font-size="13" fill="#a8b4c0">${sub.replace(/&/g,'&amp;')}</text>
  </g>
</svg>`;
writePNG(gl, gl.render(cam), out, svg);
writeFileSync(out.replace(/\.png$/, '.json'), JSON.stringify({ source: src, title, parts: parts.length, bbox: { min: b.min.toArray(), max: b.max.toArray() }, adaptedFrom: piece.adaptedFrom }, null, 2));
console.log(`import sample → ${out} (${parts.length} parts, ${size.x.toFixed(0)}×${size.y.toFixed(0)}×${size.z.toFixed(0)} mm)`);

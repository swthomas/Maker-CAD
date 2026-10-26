/**
 * True side (YZ) projection of the recliner mechanism at upright, mid and full lever, generated from the posed model
 * (every part's real corners rotated and projected onto the YZ plane — no hand-drawn geometry) → media/recliner-linkage-side.png
 * Numbered pivots are dimensioned from the floor (y = 0) and the front-leg face (z = 294).
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { qRotate, v3 } from '../src/geom3';
import { FRONT_FACE_Z, LEVER_MAX_DEG, poseLever, type PosedPart, type ReclinePose } from '../src/recliner';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
type P2 = { y: number; z: number };

function outline(p: PosedPart): P2[] {
  const h = { x: p.size.x / 2, y: p.size.y / 2, z: p.size.z / 2 };
  const pts: P2[] = [];
  const push = (lx: number, ly: number, lz: number) => {
    const w = qRotate(p.rotation, v3(lx, ly, lz));
    pts.push({ y: p.position.y + w.y, z: p.position.z + w.z });
  };
  if (p.kind === 'cylinder') {
    const r = p.size.x, hl = p.size.y / 2; // local Y is the axis
    for (let i = 0; i < 32; i++) { const a = (i / 32) * 2 * Math.PI; push(r * Math.cos(a), -hl, r * Math.sin(a)); push(r * Math.cos(a), hl, r * Math.sin(a)); }
  } else for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) push(a * h.x, b * h.y, c * h.z);
  return hull(pts);
}
function hull(pts: P2[]): P2[] {
  const s = [...pts].sort((a, b) => a.z - b.z || a.y - b.y);
  const cr = (o: P2, a: P2, b: P2) => (a.z - o.z) * (b.y - o.y) - (a.y - o.y) * (b.z - o.z);
  const lo: P2[] = [], up: P2[] = [];
  for (const p of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-9) lo.pop(); lo.push(p); }
  for (const p of s.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 1e-9) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const maxX = (p: PosedPart) => p.position.x + Math.max(p.size.x, p.size.y, p.size.z); // generous: keeps right-half + spanning parts

const poses: [string, ReclinePose, string][] = [
  ['upright', poseLever(0), '#5aa9ff'],
  ['mid', poseLever(LEVER_MAX_DEG / 2), '#ffb347'],
  ['full', poseLever(LEVER_MAX_DEG), '#6fdc8c'],
];
const p0 = poses[0][1], p1 = poses[2][1];
const moving = new Set(p0.parts.filter((a, i) => {
  const b = p1.parts[i];
  return Math.hypot(a.position.y - b.position.y, a.position.z - b.position.z) > 1e-6 || Math.abs(a.rotation.x - b.rotation.x) > 1e-9 || Math.abs(a.rotation.w - b.rotation.w) > 1e-9;
}).map((p) => p.id));
const keep = (p: PosedPart) => maxX(p) > 0 && !/-l$/.test(p.id);

const W = 2100, H = 1400, S = 0.82;
const z0 = -790, yTop = 1290;
const X = (z: number) => 60 + (z - z0) * S, Y = (y: number) => 40 + (yTop - y) * S;
const path = (pts: P2[]) => 'M' + pts.map((p) => `${X(p.z).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' L') + ' Z';
const f1 = (n: number) => (Math.abs(n) < 0.05 ? 0 : n).toFixed(1);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="DejaVu Sans, sans-serif">
<rect width="${W}" height="${H}" fill="#0f1216"/>
<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" fill="#ffcf6b"/></marker></defs>`;
// floor + leg face reference lines
svg += `<line x1="${X(z0)}" y1="${Y(0)}" x2="${X(800)}" y2="${Y(0)}" stroke="#c9c9c9" stroke-width="1.5"/><text x="${X(z0) + 4}" y="${Y(0) + 16}" fill="#c9c9c9" font-size="13">FLOOR  y = 0</text>`;
svg += `<line x1="${X(FRONT_FACE_Z)}" y1="${Y(yTop)}" x2="${X(FRONT_FACE_Z)}" y2="${Y(-60)}" stroke="#c9c9c9" stroke-width="1" stroke-dasharray="8 5"/><text x="${X(FRONT_FACE_Z) + 5}" y="${Y(yTop) + 30}" fill="#c9c9c9" font-size="13">FRONT-LEG FACE  z = ${FRONT_FACE_Z}</text>`;
// fixed frame (oak + fixed steel) once, from the upright pose
for (const p of p0.parts) if (keep(p) && !moving.has(p.id)) {
  const steel = p.material === 'steel';
  svg += `<path d="${path(outline(p))}" fill="${steel ? '#3a4048' : 'none'}" fill-opacity="${steel ? 0.55 : 0}" stroke="${steel ? '#9aa4b0' : '#7d6a55'}" stroke-width="${steel ? 1 : 0.9}"/>`;
}
// moving parts per pose
for (const [, pose, col] of poses) for (const p of pose.parts) if (keep(p) && moving.has(p.id)) {
  const steel = p.material === 'steel';
  svg += `<path d="${path(outline(p))}" fill="${col}" fill-opacity="${steel ? 0.22 : 0.06}" stroke="${col}" stroke-width="${steel ? 1.1 : 0.8}" stroke-opacity="${steel ? 0.95 : 0.6}"/>`;
}
// numbered pivots
const order = ['O', 'N', 'K', 'G1', 'G2', 'J', 'E1', 'F', 'V', 'Q', 'W', 'P', 'H'];
const fixed = new Set(['O', 'G1', 'G2', 'H']);
for (const [, pose, col] of poses) for (const pv of pose.pivots) {
  const n = order.indexOf(pv.id) + 1;
  if (fixed.has(pv.id) && pose !== p0) continue;
  const c = fixed.has(pv.id) ? '#ffffff' : col;
  svg += `<circle cx="${X(pv.z)}" cy="${Y(pv.y)}" r="5" fill="#0f1216" stroke="${c}" stroke-width="2"/>`;
  svg += `<text x="${X(pv.z) + 7}" y="${Y(pv.y) - 6}" fill="${c}" font-size="13" font-weight="bold">${n}</text>`;
}
// dimensions of the fixed pivots from the floor (left) and from the leg face (below the floor)
const dimV = (zAt: number, y: number, x: number, label: string) => {
  svg += `<line x1="${X(zAt)}" y1="${Y(y)}" x2="${x - 5}" y2="${Y(y)}" stroke="#8a7a55" stroke-width="0.8" stroke-dasharray="3 3"/>`;
  svg += `<line x1="${x}" y1="${Y(0)}" x2="${x}" y2="${Y(y)}" stroke="#ffcf6b" stroke-width="1.3" marker-start="url(#a)" marker-end="url(#a)"/>`;
  svg += `<text x="${x - 6}" y="${(Y(0) + Y(y)) / 2}" text-anchor="middle" fill="#ffe2a8" font-size="13" transform="rotate(-90 ${x - 6} ${(Y(0) + Y(y)) / 2})">${label}</text>`;
};
const dimH = (z: number, yAt: number, y: number, label: string) => {
  svg += `<line x1="${X(z)}" y1="${Y(yAt)}" x2="${X(z)}" y2="${Y(y) + 5}" stroke="#8a7a55" stroke-width="0.8" stroke-dasharray="3 3"/>`;
  svg += `<line x1="${X(FRONT_FACE_Z)}" y1="${Y(y)}" x2="${X(z)}" y2="${Y(y)}" stroke="#ffcf6b" stroke-width="1.3" marker-start="url(#a)" marker-end="url(#a)"/>`;
  const zm = (z + FRONT_FACE_Z) / 2;
  svg += `<text x="${X(zm)}" y="${Y(y) - 5}" text-anchor="middle" fill="#ffe2a8" font-size="13">${label}</text>`;
};
const fp = (id: string) => p0.pivots.find((p) => p.id === id)!;
let xv = X(z0) + 12, yh = -22;
for (const id of ['H', 'O', 'G1', 'G2']) {
  const p = fp(id); const n = order.indexOf(id) + 1;
  dimV(p.z, p.y, xv, `${n}: ${f1(p.y)}`); xv += 26;
  dimH(p.z, p.y, yh, `${n}: ${f1(FRONT_FACE_Z - p.z)}`); yh -= 30;
}
// full-pose footrest result dims
{
  const board = p1.parts.filter((p) => p.id === 'foot-leather' || p.id === 'footboard');
  const zMax = Math.max(...board.flatMap(outline).map((p) => p.z));
  const yMax = Math.max(...board.flatMap(outline).map((p) => p.y));
  svg += `<line x1="${X(FRONT_FACE_Z)}" y1="${Y(yMax + 40)}" x2="${X(zMax)}" y2="${Y(yMax + 40)}" stroke="#6fdc8c" stroke-width="1.3" marker-start="url(#a)" marker-end="url(#a)"/><text x="${X((FRONT_FACE_Z + zMax) / 2)}" y="${Y(yMax + 40) - 6}" text-anchor="middle" fill="#6fdc8c" font-size="13">full reach ${f1(zMax - FRONT_FACE_Z)}</text>`;
  svg += `<line x1="${X(zMax + 25)}" y1="${Y(0)}" x2="${X(zMax + 25)}" y2="${Y(yMax)}" stroke="#6fdc8c" stroke-width="1.3" marker-start="url(#a)" marker-end="url(#a)"/><text x="${X(zMax + 25) + 6}" y="${(Y(0) + Y(yMax)) / 2}" fill="#6fdc8c" font-size="13">pad top ${f1(yMax)}</text>`;
}
// title + legend + pivot table
const tx = 1430;
svg += `<text x="${tx}" y="44" fill="#e8eef5" font-size="22" font-weight="bold">Recliner linkage — side (YZ) projection</text>`;
svg += `<text x="${tx}" y="68" fill="#9aa6b2" font-size="13">rev 7 · true YZ projection of the posed model, right side · mm · tools/draw-linkage-side.mts</text>`;
let ly = 96;
for (const [name, pose, col] of poses) {
  svg += `<rect x="${tx}" y="${ly - 12}" width="22" height="12" fill="${col}" fill-opacity="0.5" stroke="${col}"/><text x="${tx + 30}" y="${ly}" fill="${col}" font-size="14">${name}: lever ${f1(pose.leverDeg)}° · back ${f1(pose.backAngle * 180 / Math.PI)}° · footrest ${f1(pose.footAngle * 180 / Math.PI)}° below level</text>`;
  ly += 22;
}
svg += `<text x="${tx}" y="${ly + 6}" fill="#9aa6b2" font-size="12">white = fixed pivot · brown outline = oak frame · gray fill = fixed steel · in X: steel x 261–312, legs x 342–390 (≥ 29 mm daylight)</text>`;
ly += 34;
svg += `<text x="${tx}" y="${ly}" fill="#e8eef5" font-size="13" font-weight="bold">#  pivot        height above floor / distance behind leg face (− = in front)</text>`;
ly += 6;
svg += `<text x="${tx + 160}" y="${ly + 16}" fill="#5aa9ff" font-size="12">upright</text><text x="${tx + 310}" y="${ly + 16}" fill="#ffb347" font-size="12">mid</text><text x="${tx + 460}" y="${ly + 16}" fill="#6fdc8c" font-size="12">full</text>`;
ly += 36;
for (const id of order) {
  const n = order.indexOf(id) + 1;
  svg += `<text x="${tx}" y="${ly}" fill="#e8eef5" font-size="13">${n}</text><text x="${tx + 26}" y="${ly}" fill="#c8d2dc" font-size="13">${id}</text>`;
  poses.forEach(([, pose, col], k) => {
    const pv = pose.pivots.find((p) => p.id === id)!;
    svg += `<text x="${tx + 160 + k * 150}" y="${ly}" fill="${col}" font-size="13">${f1(pv.y)} / ${f1(FRONT_FACE_Z - pv.z)}</text>`;
  });
  ly += 21;
}
ly += 10;
for (const pv of p0.pivots) { svg += `<text x="${tx}" y="${ly}" fill="#8792a0" font-size="11">${order.indexOf(pv.id) + 1} ${pv.label}</text>`; ly += 15; }
svg += '</svg>';
writeFileSync('/tmp/linkage-side.svg', svg);
const out = `${media}/recliner-linkage-side.png`;
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', '/tmp/linkage-side.svg', '-frames:v', '1', out]);
if (r.status !== 0) throw new Error(String(r.stderr));
console.log(`linkage side drawing: ${out} (${moving.size} moving parts × 3 poses)`);

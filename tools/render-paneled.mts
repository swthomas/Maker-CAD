/**
 * Headless renders of the PANELED variant (rev 7-P) → media/paneled/ (headless-gl + ffmpeg):
 *   npx tsx tools/render-paneled.mts stills  → front.png, side.png, three-quarter.png, three-quarter-full.png, arm-closeup.png, lever-slot-closeup.png, lever-slot-full.png
 *   npx tsx tools/render-paneled.mts orbit   → orbit.mp4 (360° orbit while the lever goes upright → full)
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { partGeometry } from '../src/exportMesh.ts';
import { LEVER_MAX_DEG, RatchetLever, sigmaBack, sigmaOut, type ReclinePose } from '../src/recliner.ts';
import { posePaneled, renderParts, STONE, STUB } from '../src/recliner-paneled.ts';
import type { DecoPart } from '../src/decoGeometry.ts';
import { GLRenderer, videoWriter, writePNG, type Camera, type Mat, type MeshIn } from './glcore.mts';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../media/paneled');
mkdirSync(out, { recursive: true });
const DEG = Math.PI / 180;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function meshes(p: ReclinePose): MeshIn[] {
  return (renderParts(p) as DecoPart[]).map((q) => {
    const look = q.deco?.look;
    let mat: Mat = q.material === 'steel' ? 'steel' : q.material === 'pad' ? 'pad' : q.material === 'leather' ? 'leather' : q.shade === 'dark' ? 'dark' : 'oak';
    let color: [number, number, number] | undefined;
    if (look === 'slate') { mat = 'plain'; color = [0.06, 0.075, 0.07]; }
    if (look === 'copper') { mat = 'steel'; color = [0.55, 0.27, 0.13]; }
    if (look === 'brush') { mat = 'pad'; color = [0.05, 0.05, 0.05]; }
    if (look === 'ply') { mat = 'plain'; color = [0.16, 0.11, 0.07]; }
    return { geometry: partGeometry(q), matrix: new THREE.Matrix4().compose(V(q.position.x, q.position.y, q.position.z), new THREE.Quaternion(q.rotation.x, q.rotation.y, q.rotation.z, q.rotation.w), V(1, 1, 1)), mat, color, edges: true };
  });
}
const pose = (t: number, back = false) => { const d = LEVER_MAX_DEG * t; return posePaneled(d, { sigma: back ? sigmaBack(d) : sigmaOut(d) }); };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function badge(W: number, H: number, title: string, line: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="16" y="${H - 70}" width="${Math.max(520, 9 * line.length)}" height="54" rx="6" fill="#0b0d10" opacity="0.8"/><text x="30" y="${H - 47}" font-family="DejaVu Sans, sans-serif" font-size="16" fill="#f0e2c4">${esc(title)}</text><text x="30" y="${H - 25}" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#aeb8c4">${esc(line)}</text></svg>`;
}
const poseText = (p: ReclinePose) => `lever ${p.leverDeg.toFixed(1)}° · back ${(p.backAngle / DEG).toFixed(1)}° · footrest ${p.footAngle / DEG < 0.5 ? 'level' : p.footAngle / DEG > 89.5 ? 'stowed' : (p.footAngle / DEG).toFixed(0) + '° below level'}`;
const T = 'Mission recliner, paneled · rev 7-P';

async function stills() {
  const r = new GLRenderer(1280, 720, 2);
  const list: [string, number, Camera, string][] = [
    ['front', 0, { eye: V(0, 640, 2700), target: V(0, 440, 0), fov: 32 }, 'front · upright'],
    ['side', 0.5, { eye: V(2700, 560, 0), target: V(0, 440, 0), fov: 32 }, 'right side · mid recline (slate screen, copper escutcheon, knob)'],
    ['three-quarter', 0, { eye: V(1900, 820, 1900), target: V(0, 430, 40), fov: 32 }, '¾ front right · upright'],
    ['three-quarter-full', 1, { eye: V(1900, 820, 1900), target: V(0, 430, 120), fov: 34 }, '¾ front right · full recline'],
    ['arm-closeup', 0, { eye: V(820, 900, 900), target: V(395, 600, 180), fov: 24 }, 'arm: 119 → 159 mm sweep, rounded front, stepped roundover; coved corbel'],
    ['lever-slot-closeup', 0.5, { eye: V(1200, 600, 200), target: V(452, 480, 10), fov: 20 }, `lever slot: Ø16 stub on R${STUB.R} arc through the copper escutcheon (mid travel)`],
    ['lever-slot-full', 1, { eye: V(1200, 600, 200), target: V(452, 480, 10), fov: 20 }, 'lever slot at full recline (stub at the rear end of the slot)'],
    ['lever-slot-upright', 0, { eye: V(1200, 600, 200), target: V(452, 480, 10), fov: 20 }, 'lever slot at upright (stub at the front end of the slot)'],
  ];
  for (const [name, t, cam, line] of list) {
    const p = pose(t);
    r.setScene(meshes(p));
    writePNG(r, r.render(cam), `${out}/${name}.png`, badge(1280, 720, `${T} · ${line}`, poseText(p) + ` · stone: ${STONE.name} ${STONE.t} mm`));
    console.log(`still: media/paneled/${name}.png`);
  }
}
async function orbit() {
  const r = new GLRenderer(1280, 720, 2);
  const frames = 300;
  const ease = (f: number) => 0.5 - 0.5 * Math.cos((Math.PI * f) / (frames - 1));
  const vid = videoWriter(r, `${out}/orbit.mp4`, 30, `drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='${T} - lever %{eif\\:${LEVER_MAX_DEG.toFixed(4)}*(0.5-0.5*cos(PI*n/${frames - 1}))\\:d}° of ${Math.round(LEVER_MAX_DEG)}°':x=24:y=h-52:fontsize=20:fontcolor=0xf0e2c4:box=1:boxcolor=0x0b0d10@0.8:boxborderw=8`);
  const rl = new RatchetLever();
  for (let f = 0; f < frames; f++) {
    const t = ease(f);
    rl.move(t * LEVER_MAX_DEG);
    r.setScene(meshes(posePaneled(t * LEVER_MAX_DEG, { sigma: rl.sigma })));
    const a = (40 + 360 * (f / frames)) * DEG;
    await vid.frame(r.render({ eye: V(2500 * Math.sin(a), 620, 60 + 2500 * Math.cos(a)), target: V(0, 430, 60), fov: 34 }));
    if (f % 50 === 0) process.stdout.write(`  frame ${f}/${frames}\n`);
  }
  await vid.close();
  console.log('orbit: media/paneled/orbit.mp4 (300 frames, 1280×720, 30 fps)');
}
const what = process.argv[2] ?? 'stills';
if (what === 'stills') await stills(); else if (what === 'orbit') await orbit(); else throw new Error(`unknown: ${what}`);

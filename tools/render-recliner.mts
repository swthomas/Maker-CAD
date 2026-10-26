/**
 * Headless renders (headless-gl + ffmpeg; no browser):
 *   npx tsx tools/render-recliner.mts orbit    → media/mission-recliner-orbit.mp4 (360° orbit while the lever goes upright → full)
 *   npx tsx tools/render-recliner.mts stills   → media/lever-still-{upright,mid,full}.png + media/lever-closeup.png
 *   npx tsx tools/render-recliner.mts legs     → media/leg-pantograph-{mid,full}.png + media/leg-pantograph-front-full.png
 *   npx tsx tools/render-recliner.mts review   → media/review-t6.png + media/review-t85.png (frames from the orbit video)
 *   npx tsx tools/render-recliner.mts stl      → media/review-stl-preview.png (media/recliner.stl via three STLLoader)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { partGeometry } from '../src/exportMesh.ts';
import { GAS, LEVER_LEN, LEVER_MAX_DEG, LOCK, lockStations, poseLever, poseRecliner, RatchetLever, type PosedPart, type ReclinePose } from '../src/recliner.ts';
import { springCurve, RETURN_MIN_NM } from './hand-check.mts';
import { GLRenderer, videoWriter, writePNG, type Camera, type Mat, type MeshIn } from './glcore.mts';

const media = resolve(dirname(fileURLToPath(import.meta.url)), '../media');
const DEG = Math.PI / 180;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function matOf(p: PosedPart): Mat {
  if (p.material === 'steel') return 'steel';
  if (p.material === 'pad') return 'pad';
  if (p.material === 'leather') return 'leather';
  return p.shade === 'dark' ? 'dark' : 'oak';
}
function chairMeshes(parts: PosedPart[]): MeshIn[] {
  return parts.map((p) => ({
    geometry: partGeometry(p),
    matrix: new THREE.Matrix4().compose(V(p.position.x, p.position.y, p.position.z), new THREE.Quaternion(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w), V(1, 1, 1)),
    mat: matOf(p),
    edges: p.kind === 'box',
  }));
}
const partCentre = (parts: PosedPart[], id: string) => {
  const p = parts.find((x) => x.id === id);
  if (!p) throw new Error(`no part ${id}`);
  return V(p.position.x, p.position.y, p.position.z);
};
function orbitCam(angDeg: number, radius = 2500, height = 560, target = V(0, 430, 60)): Camera {
  const a = angDeg * DEG;
  return { eye: V(target.x + radius * Math.sin(a), height, target.z + radius * Math.cos(a)), target, fov: 34 };
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function caption(W: number, lines: string[], y0 = 34): string {
  return lines.map((l, i) => `<text x="${W / 2}" y="${y0 + i * 24}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="${i ? 15 : 19}" fill="${i ? '#aeb8c4' : '#f0e2c4'}">${esc(l)}</text>`).join('');
}
const poseText = (p: ReclinePose) => {
  const foot = p.footAngle / DEG;
  return `lever ${p.leverDeg.toFixed(1)}° · back ${(p.backAngle / DEG).toFixed(1)}° · footrest ${foot < 0.5 ? 'level' : foot > 89.5 ? 'stowed (vertical)' : `${foot.toFixed(1)}° below level`}`;
};
function badge(W: number, H: number, title: string, line: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="16" y="${H - 70}" width="520" height="54" rx="6" fill="#0b0d10" opacity="0.8"/><text x="30" y="${H - 47}" font-family="DejaVu Sans, sans-serif" font-size="16" fill="#f0e2c4">${esc(title)}</text><text x="30" y="${H - 26}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#aeb8c4">${esc(line)}</text></svg>`;
}

/** Box-downscale `src` by k and paste it (with a 4 px light border) into the top-right corner of `dst` (both RGBA, top row first). */
function pasteInset(dst: Uint8Array, src: Uint8Array, w: number, h: number, k: number): Uint8Array {
  const iw = Math.floor(w / k), ih = Math.floor(h / k), x0 = w - iw - 24, y0 = 24, b = 4;
  for (let y = -b; y < ih + b; y++) for (let x = -b; x < iw + b; x++) {
    const o = ((y0 + y) * w + (x0 + x)) * 4;
    if (x < 0 || y < 0 || x >= iw || y >= ih) { dst[o] = 230; dst[o + 1] = 232; dst[o + 2] = 236; continue; }
    for (let c = 0; c < 3; c++) { let acc = 0; for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) acc += src[((y * k + dy) * w + (x * k + dx)) * 4 + c]; dst[o + c] = acc / (k * k); }
  }
  return dst;
}
async function orbit(): Promise<void> {
  const r = new GLRenderer(1280, 720, 2);
  const frames = 300; // 10 s at 30 fps
  const ease = (f: number) => 0.5 - 0.5 * Math.cos((Math.PI * f) / (frames - 1)); // lever eases from upright (t = 0) to full (t = 1) over the orbit
  // the lever really turns: tip moves by the full chord between the first and last frame
  {
    const tipAt = (t: number) => poseRecliner(t).parts.find((p) => p.id === 'lever-tip')!.position;
    const a = tipAt(ease(0)), b = tipAt(ease(frames - 1));
    const chord = Math.hypot(b.y - a.y, b.z - a.z), want = 2 * LEVER_LEN * Math.sin((LEVER_MAX_DEG * DEG) / 2);
    if (Math.abs(chord - want) > 0.01) throw new Error(`orbit: lever tip moved ${chord.toFixed(2)} mm, expected ${want.toFixed(2)}`);
  }
  // live lever readout burned in (same easing expression as above, evaluated per frame n by ffmpeg drawtext)
  const hud = `drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='lever %{eif\\:${LEVER_MAX_DEG.toFixed(4)}*(0.5-0.5*cos(PI*n/${frames - 1}))\\:d}° of ${Math.round(LEVER_MAX_DEG)}° (one lever drives back + footrest)':x=24:y=h-52:fontsize=22:fontcolor=0xf0e2c4:box=1:boxcolor=0x0b0d10@0.8:boxborderw=10`;
  // lock inset caption: engaged (clicking) until the shield lifts the pawl just before full
  const rl = new RatchetLever();
  let nOff = frames;
  for (let f = 0; f < frames; f++) { rl.move(ease(f) * LEVER_MAX_DEG); if (rl.state === 'held-off') { nOff = f; break; } }
  const cap = (txt: string, en: string) => `,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='${txt}':x=w-448:y=262:fontsize=15:fontcolor=0xf0e2c4:box=1:boxcolor=0x0b0d10@0.8:boxborderw=6:enable='${en}'`;
  const hudAll = hud + cap('LOCK  pawl ENGAGED - clicks into each tooth', `lt(n\\,${nOff})`) + cap('LOCK  past last tooth - shield HOLDS PAWL OFF', `gte(n\\,${nOff})`);
  const vid = videoWriter(r, `${media}/mission-recliner-orbit.mp4`, 30, hudAll);
  for (let f = 0; f < frames; f++) {
    const t = ease(f);
    r.setScene(chairMeshes(poseRecliner(t).parts));
    const main = r.render(orbitCam(40 + 360 * (f / frames))).slice();
    // inset (top right): the lock close-up, same pose — the pawl clicking into each tooth on the way out
    const inset = r.render({ eye: V(1250, 300, -40), target: V(395, 315, -45), fov: 22 });
    await vid.frame(pasteInset(main, inset, r.W * r.ss, r.H * r.ss, 3));
    if (f % 50 === 0) process.stdout.write(`  frame ${f}/${frames}\r`);
  }
  await vid.close();
  console.log(`orbit: media/mission-recliner-orbit.mp4 (${frames} frames, 1280×720, 30 fps, lever upright → full)`);
}

async function stills(): Promise<void> {
  const r = new GLRenderer(1280, 720, 2);
  const list: [string, number, Camera][] = [
    ['upright', 0, orbitCam(55, 2450, 600)],
    ['mid', 0.5, orbitCam(62, 2450, 600)],
    ['full', 1, orbitCam(70, 2450, 600)],
  ];
  for (const [name, t, cam] of list) {
    const pose = poseRecliner(t);
    r.setScene(chairMeshes(pose.parts));
    writePNG(r, r.render(cam), `${media}/lever-still-${name}.png`, badge(1280, 720, `Mission recliner rev 7 · one lever · ${name}`, poseText(pose)));
  }
  // Close, low ¾ view from outside-front-right at mid travel; the right deep rail + cleat are hidden so the side plate, links and swing links show (the lever stays).
  const pose = poseRecliner(0.5);
  const P = pose.parts;
  const hide = new Set(['seat-rail-side-r', 'seat-cleat-r', 'plate-block-r', 'arm-r']);
  r.setScene(chairMeshes(P.filter((p) => !hide.has(p.id))));
  const cam: Camera = { eye: V(1500, 190, 170), target: V(320, 235, 190), fov: 38 };
  const rgba = r.render(cam);
  const notes: [string, string, number, number][] = [
    ['side plate (on spacer block)', 'plate-r', -60, -150], ['crank on torque tube', 'crank-hub-r', -230, -110], ['drive link', 'drive-link-r', -200, 40],
    ['swing link S', 'swing-s-main-r', -60, 150], ['swing link R', 'swing-r-r', -260, 160], ['coupler', 'coupler-eq-r', 40, 170],
    ['fold link', 'fold-link-r', 120, 120], ['footrest bracket', 'board-bracket-qw-r', 110, -40], ['lever (outside rail)', 'lever', 90, -70],
  ];
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect x="0" y="0" width="1280" height="44" fill="#0d0f12" opacity="0.8"/><text x="16" y="29" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#f0e2c4">${esc(`Right-side mechanism at mid travel · ${poseText(pose)} · right rail, cleat, spacer block, arm hidden`)}</text>`;
  // labels in two columns (left / right of the image), ordered by the projected point height, so they never overlap
  const pts = notes.map(([label, id]) => ({ label, s: r.project(partCentre(P, id)) })).filter((n) => n.s.x >= 0 && n.s.x <= 1280 && n.s.y >= 0 && n.s.y <= 720);
  for (const side of [0, 1]) {
    const col = pts.filter((n) => (n.s.x < 640 ? 0 : 1) === side).sort((u, v) => u.s.y - v.s.y);
    let y = 80;
    for (const n of col) {
      const tw = n.label.length * 8.2 + 12;
      y = Math.max(y, Math.min(700, n.s.y));
      const tx = side === 0 ? 16 : 1280 - 16 - tw;
      const ax = side === 0 ? tx + tw : tx;
      svg += `<circle cx="${n.s.x}" cy="${n.s.y}" r="4.5" fill="#ffcf6b" stroke="#1a1208" stroke-width="1.5"/><line x1="${n.s.x}" y1="${n.s.y}" x2="${ax}" y2="${y - 4}" stroke="#ffcf6b" stroke-width="1.4"/>`;
      svg += `<rect x="${tx}" y="${y - 15}" width="${tw}" height="22" rx="4" fill="#15181d" opacity="0.92" stroke="#ffcf6b" stroke-width="0.8"/><text x="${tx + 6}" y="${y + 1}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#ffe2a8">${esc(n.label)}</text>`;
      y += 34;
    }
  }
  writePNG(r, rgba, `${media}/lever-closeup.png`, svg + '</svg>');
  console.log('stills: media/lever-still-{upright,mid,full}.png + media/lever-closeup.png');
}

async function legs(): Promise<void> {
  const r = new GLRenderer(1280, 720, 2);
  const chk = existsSync(`${media}/recliner-check.json`) ? JSON.parse(readFileSync(`${media}/recliner-check.json`, 'utf8')) : null;
  const leg = chk?.legs?.['front-post-r'];
  const gapLine = leg ? `check: steel crossing the front leg's side-view footprint is ≥ ${Number(leg.xGap).toFixed(1)} mm inboard of it (min over 201 poses); min 3D leg clearance ${Number(leg.min3d).toFixed(1)} mm` : '';
  // low front-¾ from outside the right front leg (the angle that read as clipping in rev 5): the steel must show daylight inboard of the leg
  for (const [name, t] of [['mid', 0.5], ['full', 1]] as const) {
    const pose = poseRecliner(t);
    r.setScene(chairMeshes(pose.parts));
    const cam: Camera = { eye: V(720, 140, 1450), target: V(290, 240, 280), fov: 30 };
    writePNG(r, r.render(cam), `${media}/leg-pantograph-${name}.png`, badge(1280, 720, `Right front leg + footrest linkage · low front-¾ · ${name}`, poseText(pose)) .replace('</svg>', `<rect x="16" y="16" width="${gapLine.length * 7.6 + 24}" height="30" rx="5" fill="#0b0d10" opacity="0.8"/><text x="28" y="36" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#ffe2a8">${esc(gapLine)}</text></svg>`));
  }
  // straight front at full, long lens (eye 6 m away) so the projection is close to a true front elevation
  {
    const pose = poseRecliner(1);
    r.setScene(chairMeshes(pose.parts));
    const cam: Camera = { eye: V(0, 300, 6300), target: V(0, 300, 300), fov: 9.5 };
    writePNG(r, r.render(cam), `${media}/leg-pantograph-front-full.png`, badge(1280, 720, 'Straight front, long lens (eye 6 m) · full', `${poseText(pose)} · legs x ±342–390, outermost footrest steel x ±303`));
  }
  console.log('legs: media/leg-pantograph-{mid,full}.png + media/leg-pantograph-front-full.png');
}

/** Two-column callout labels (left / right of the image), ordered by projected height so they never overlap. */
function callouts(r: GLRenderer, P: PosedPart[], notes: [string, string][], title: string): string {
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect x="0" y="0" width="1280" height="44" fill="#0d0f12" opacity="0.8"/><text x="16" y="29" font-family="DejaVu Sans, sans-serif" font-size="17" fill="#f0e2c4">${esc(title)}</text>`;
  const pts = notes.map(([label, id]) => ({ label, s: r.project(partCentre(P, id)) })).filter((n) => n.s.x >= 0 && n.s.x <= 1280 && n.s.y >= 0 && n.s.y <= 720);
  for (const side of [0, 1]) {
    const col = pts.filter((n) => (n.s.x < 640 ? 0 : 1) === side).sort((u, v) => u.s.y - v.s.y);
    let y = 80;
    for (const n of col) {
      const tw = n.label.length * 8.2 + 12;
      y = Math.max(y, Math.min(700, n.s.y));
      const tx = side === 0 ? 16 : 1280 - 16 - tw, ax = side === 0 ? tx + tw : tx;
      svg += `<circle cx="${n.s.x}" cy="${n.s.y}" r="4.5" fill="#ffcf6b" stroke="#1a1208" stroke-width="1.5"/><line x1="${n.s.x}" y1="${n.s.y}" x2="${ax}" y2="${y - 4}" stroke="#ffcf6b" stroke-width="1.4"/>`;
      svg += `<rect x="${tx}" y="${y - 15}" width="${tw}" height="22" rx="4" fill="#15181d" opacity="0.92" stroke="#ffcf6b" stroke-width="0.8"/><text x="${tx + 6}" y="${y + 1}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#ffe2a8">${esc(n.label)}</text>`;
      y += 34;
    }
  }
  return svg + '</svg>';
}

async function mechanismStills(): Promise<void> {
  const r = new GLRenderer(1280, 720, 2);
  const shot = (t: number, hide: Set<string>, cam: Camera, notes: [string, string][], title: string, out: string, sigma?: number) => {
    const P = poseLever(t * LEVER_MAX_DEG, sigma === undefined ? undefined : { sigma }).parts;
    r.setScene(chairMeshes(P.filter((p) => !hide.has(p.id))));
    const rgba = r.render(cam);
    writePNG(r, rgba, `${media}/${out}`, callouts(r, P, notes, title));
  };
  const backNotes: [string, string][] = [
    ['steel back bracket (bolted to stile)', 'back-arm-up-r'], ['Ø16 shoulder bolt H (pivot)', 'pin-back-head-r'], ['fixed back pivot plate', 'back-pivot-plate-r'],
    ['stand-offs to rear post', 'back-standoff-1-r'], ['back link (pushes P)', 'back-link-r'], ['P: Ø12 shoulder screw + clamped spacer', 'pin-p-nut-r'], ['K on crank: M10 bolt + nut', 'pin-k-nut-r'], ['crank on torque tube', 'crank-hub-r'],
  ];
  // outside, from behind the right rear post, mid travel
  shot(0.5, new Set(), { eye: V(880, 330, -1050), target: V(300, 400, -230), fov: 34 }, backNotes, 'Back mechanism, outside rear-right (mid travel): steel bracket on the stile turns on a shoulder bolt in a steel plate; the back link pushes it', 'back-mechanism-closeup.png');
  // cutaway: right rear post, arm, corbels, side rail, spacer block and cleat hidden
  const cut = new Set(['rear-post-r', 'arm-r', 'corbel-upper-r', 'corbel-lower-r', 'seat-rail-side-r', 'plate-block-r', 'seat-cleat-r', 'back-standoff-nut-0-r', 'back-standoff-nut-1-r', ...['78', '305', '606'].map((y) => `peg-r-b-${y}`), 'plate-r', 'lever', 'lever-hub', 'lever-tip', 'lever-knob', ...poseRecliner(0).parts.filter((p) => /^lock-/.test(p.id)).map((p) => p.id)]);
  shot(1, cut, { eye: V(1300, 420, -330), target: V(300, 370, -150), fov: 36 }, backNotes, 'Back mechanism cutaway at full recline — right rear post, arm, rail, spacer block, side plate, lever + lock hidden', 'back-mechanism-cutaway.png');
  // auto-ratchet lock, outside right: engaged on the way out, held off on the way back, reset at upright
  const lockNotes: [string, string][] = [
    ['ratchet sector (welded to lever hub)', 'lock-sector-tooth-14'], ['pawl (spring-loaded, clicks in)', 'lock-pawl'], ['pawl pivot bolt + torsion spring', 'lock-pawl-pin-head'],
    ['pawl bracket on 2 stand-offs', 'lock-bracket-boss-s2'], ['shield / cam plate (lost motion)', 'lock-shield-cam-5'], ['follower pin on pawl', 'lock-follower'], ['drive pin in shield slot', 'lock-drive-pin'], ['lever', 'lever'],
  ];
  const lockCam = { eye: V(1250, 305, -70), target: V(395, 305, -75), fov: 15 };
  const st = lockStations();
  const tEng = st[3] / LEVER_MAX_DEG;
  shot(tEng, new Set(), lockCam, lockNotes, `Lock ENGAGED, way out (lever ${st[3].toFixed(0)}°): pawl seated in a tooth — reclining further just clicks over the ramps; pushing back is blocked`, 'lock-engaged.png', 0);
  shot(30 / LEVER_MAX_DEG, new Set(), lockCam, lockNotes, `Lock HELD OFF, way back (lever 30°): after full recline the shield's cam lobe holds the follower pin up — pawl clear of the teeth, chair returns`, 'lock-held-off.png', LOCK.delta);
  shot(1.5 / LEVER_MAX_DEG, new Set(), lockCam, lockNotes, 'Lock RESET at upright (lever 1.5°): the drive pin has dragged the shield back — cam clear, pawl drops into the first tooth', 'lock-reset.png', 1.5);
  // gas spring, under the seat, from the front-left with the apron + footrest hidden (mid travel)
  const springNotes: [string, string][] = [['gas spring body', 'gas-body'], ['gas spring rod', 'gas-rod'], ['spring arm on torque tube', 'gas-arm-a'], ['anchor on apron rear face', 'gas-anchor-base'], ['torque tube', 'torque-tube']];
  shot(0.5, new Set(['seat-rail-front', 'footboard', 'foot-leather', 'front-stretcher', 'seat-board', 'seat-pad']), { eye: V(-330, 520, 560), target: V(0, 300, 130), fov: 30 }, springNotes, `Gas return spring (${GAS.F1} N) under the seat, mid travel — apron, seat board and footrest hidden`, 'spring-closeup.png');
  // spring force / torque curve
  {
    const sc = springCurve(GAS.F1, 56);
    const W = 1280, H = 720, x0 = 110, x1 = 1180, y0 = 620, y1 = 110;
    const tMax = 60, fMax = 700;
    const X = (d: number) => x0 + ((x1 - x0) * d) / LEVER_MAX_DEG, Yt = (t: number) => y0 - ((y0 - y1) * (t + 20)) / (tMax + 20), Yf = (f: number) => y0 - ((y0 - y1) * f) / fMax;
    const line = (pts: [number, number][], col: string, w = 3, dash = '') => `<polyline fill="none" stroke="${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')}"/>`;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#101318"/>`;
    svg += `<text x="${W / 2}" y="44" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#f0e2c4">Gas return spring ${GAS.F1} N (${GAS.Lext} eye-to-eye, ${GAS.stroke} stroke, p ${GAS.progression}) — force and torque vs lever</text>`;
    svg += `<text x="${W / 2}" y="72" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#aeb8c4">torque on the shaft, + = toward upright · net = spring + gravity of the empty chair · check requires net ≥ ${RETURN_MIN_NM} N·m everywhere</text>`;
    for (let t = -20; t <= tMax; t += 10) svg += `<line x1="${x0}" y1="${Yt(t)}" x2="${x1}" y2="${Yt(t)}" stroke="${t === 0 ? '#6c7682' : '#262c34'}" stroke-width="1"/><text x="${x0 - 10}" y="${Yt(t) + 5}" text-anchor="end" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#aeb8c4">${t}</text>`;
    for (let f = 0; f <= fMax; f += 100) svg += `<text x="${x1 + 10}" y="${Yf(f) + 5}" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#7ee0ff">${f}</text>`;
    for (let d = 0; d <= 56; d += 7) svg += `<line x1="${X(d)}" y1="${y0}" x2="${X(d)}" y2="${y1}" stroke="#262c34"/><text x="${X(d)}" y="${y0 + 22}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#aeb8c4">${d}°</text>`;
    svg += `<line x1="${x0}" y1="${Yt(RETURN_MIN_NM)}" x2="${x1}" y2="${Yt(RETURN_MIN_NM)}" stroke="#ff6b6b" stroke-dasharray="6 6" stroke-width="1.5"/><text x="${x1 - 6}" y="${Yt(RETURN_MIN_NM) + 18}" text-anchor="end" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#ff8a8a">min net ${RETURN_MIN_NM} N·m</text>`;
    svg += line(sc.map((q) => [X(q.d), Yf(q.F)]), '#7ee0ff', 2.5, '8 5');
    svg += line(sc.map((q) => [X(q.d), Yt(q.spring)]), '#ffcf6b');
    svg += line(sc.map((q) => [X(q.d), Yt(q.gravity)]), '#9aa6b2', 2.5);
    svg += line(sc.map((q) => [X(q.d), Yt(q.net)]), '#7dff9a', 3.5);
    for (const d of lockStations()) svg += `<line x1="${X(d)}" y1="${y0}" x2="${X(d)}" y2="${y0 - 14}" stroke="#ffcf6b" stroke-width="3"/>`;
    const leg = [['#7ee0ff', 'spring force, N (right axis)'], ['#ffcf6b', 'spring torque, N·m'], ['#9aa6b2', 'gravity torque (empty chair), N·m'], ['#7dff9a', 'net return torque, N·m'], ['#ffcf6b', '▮ lock positions']];
    leg.forEach(([c, t], i) => { svg += `<rect x="${x0 + 20}" y="${y1 + 10 + i * 24}" width="18" height="6" fill="${c}"/><text x="${x0 + 46}" y="${y1 + 18 + i * 24}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#e0e6ee">${esc(t)}</text>`; });
    svg += `<text x="${(x0 + x1) / 2}" y="${y0 + 50}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#e0e6ee">lever travel (°)</text><text x="40" y="${(y0 + y1) / 2}" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#e0e6ee" transform="rotate(-90 40 ${(y0 + y1) / 2})" text-anchor="middle">torque on shaft, N·m</text></svg>`;
    writeFileSync('/tmp/spring-curve.svg', svg);
    const res = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', '/tmp/spring-curve.svg', '-frames:v', '1', `${media}/spring-force-curve.png`]);
    if (res.status !== 0) throw new Error(String(res.stderr));
  }
  console.log('mechanism stills: media/back-mechanism-{closeup,cutaway}.png, media/lock-{engaged,held-off,reset}.png, media/spring-closeup.png, media/spring-force-curve.png');
}

async function leverArm(): Promise<void> {
  const r = new GLRenderer(1280, 720, 2);
  const chk = JSON.parse(readFileSync(`${media}/recliner-check.json`, 'utf8'));
  const lv = chk.lever;
  const top = `check (201 poses): knob ↔ oak ${Number(lv.knobMm).toFixed(1)} mm min (${String(lv.knobPair).replace(/ @.*/, '')}) · lever ↔ oak ${Number(lv.oakMm).toFixed(1)} mm min (${String(lv.oakPair).replace(/ @.*/, '')})`;
  const pose = poseRecliner(1);
  const P = pose.parts;
  const tip = partCentre(P, 'lever-tip');
  const tag = (svg: string, line: string) => svg.replace('</svg>', `<rect x="16" y="16" width="${Math.max(top.length, line.length) * 7.4 + 24}" height="52" rx="5" fill="#0b0d10" opacity="0.82"/><text x="28" y="36" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#ffe2a8">${esc(top)}</text><text x="28" y="58" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#aeb8c4">${esc(line)}</text></svg>`);
  r.setScene(chairMeshes(P));
  // (1) close, low ¾ from outside-front-right, lever beside the right front post and under the arm
  {
    const cam: Camera = { eye: V(1150, 330, 820), target: V(390, 470, 30), fov: 30 };
    writePNG(r, r.render(cam), `${media}/lever-arm-closeup-full.png`, tag(badge(1280, 720, 'Lever beside the right arm + posts · low outside-front-¾ · full', poseText(pose)), `lever ${LEVER_LEN} mm, x 393–399 (outside rail face x 382); knob x 399–441; arm underside y 620; posts z ±246–294`));
  }
  // (2) true side elevation from outside right (eye 7 m on +X, long lens): daylight between rod/knob and the posts and the arm underside
  {
    const cam: Camera = { eye: V(7400, 470, 0), target: V(0, 470, 0), fov: 6.6 };
    r.render(cam);
    const a = r.project(V(441, 620, tip.z)), b = r.project(V(441, tip.y + 15, tip.z));
    const fp = r.project(V(441, tip.y, 246)), kp = r.project(V(441, tip.y, tip.z + 15));
    let svg = badge(1280, 720, 'Straight down the right side (eye 7.4 m on +X) · full', poseText(pose));
    svg = svg.replace('</svg>', `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#7ee0ff" stroke-width="2"/><text x="${a.x + 8}" y="${(a.y + b.y) / 2 + 5}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#7ee0ff">${(620 - tip.y - 15).toFixed(0)} mm to arm</text>`
      + `<line x1="${kp.x}" y1="${kp.y}" x2="${fp.x}" y2="${fp.y}" stroke="#7ee0ff" stroke-width="2"/><text x="${(kp.x + fp.x) / 2 - 50}" y="${kp.y + 22}" font-family="DejaVu Sans, sans-serif" font-size="14" fill="#7ee0ff">${(246 - tip.z - 15).toFixed(0)} mm to front post</text></svg>`);
    writePNG(r, r.render(cam), `${media}/lever-arm-side-full.png`, tag(svg, 'side elevation: rod and knob sit between the posts, well below the arm — nothing to pass through'));
  }
  // (3) looking along the side from the front (long lens): the rod lines up with the post's outer face here, which is the illusion in the orbit
  {
    const cam: Camera = { eye: V(395, 470, 7400), target: V(395, 470, 0), fov: 6.6 };
    writePNG(r, r.render(cam), `${media}/lever-arm-front-full.png`, tag(badge(1280, 720, 'Along the right side from the front (eye 7.4 m on +Z) · full', poseText(pose)), `rod x 393–399 is 3 mm outboard of the post face (x 390) in X but ${(246 - tip.z - 15).toFixed(0)}+ mm behind it in Z — they only overlap in projection`));
  }
  console.log('lever-arm: media/lever-arm-closeup-full.png, media/lever-arm-side-full.png, media/lever-arm-front-full.png');
}

function review(): void {
  for (const [t, name] of [['6.0', 'review-t6'], ['8.5', 'review-t85'], ['7.0', 'review-t7'], ['7.5', 'review-t75'], ['8.0', 'review-t8']]) {
    const res = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', `${media}/mission-recliner-orbit.mp4`, '-frames:v', '1', `${media}/${name}.png`]);
    if (res.status !== 0) throw new Error(String(res.stderr));
  }
  console.log('review frames: media/review-t{6,7,75,8,85}.png (6.0, 7.0, 7.5, 8.0, 8.5 s)');
}

async function stl(): Promise<void> {
  const raw = readFileSync(`${media}/recliner.stl`);
  const geom = new STLLoader().parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const tris = geom.getAttribute('position').count / 3;
  geom.computeBoundingBox();
  const bb = geom.boundingBox!;
  const size = bb.getSize(new THREE.Vector3());
  // STL is Z-up; rotate −90° about X back to Y-up for the camera.
  const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  const r = new GLRenderer(1280, 720, 2);
  r.setScene([{ geometry: geom, matrix: m, mat: 'stl', edges: false }]);
  const cam = orbitCam(52, 2200, 1050, V(0, 480, 0));
  const rgba = r.render(cam);
  const header = new TextDecoder().decode(raw.subarray(0, 80)).replace(/\0+$/, '').trim();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <rect x="0" y="0" width="1280" height="96" fill="#0b0d10" opacity="0.85"/>
    ${caption(1280, ['media/recliner.stl loaded with three.js STLLoader (headless-gl render)', `${tris} triangles · bbox ${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)} mm (X × Y × Z, Z up) · ${raw.length} bytes`, `header: “${header}” · lever full (back reclined, footrest level)`])}
  </svg>`;
  writePNG(r, rgba, `${media}/review-stl-preview.png`, svg);
  console.log(`stl preview: ${tris} triangles, bbox ${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)} mm`);
}

const mode = process.argv[2] ?? 'all';
if (mode === 'orbit' || mode === 'all') await orbit();
if (mode === 'stills' || mode === 'all') await stills();
if (mode === 'legs' || mode === 'all') await legs();
if (mode === 'leverarm' || mode === 'all') await leverArm();
if (mode === 'mech' || mode === 'all') await mechanismStills();
if (mode === 'review' || mode === 'all') review();
if (mode === 'stl' || mode === 'all') await stl();

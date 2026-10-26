/**
 * Real-tab clip-plane regression (Gauge r18b), on the open dev tab (npm run snap; no headless browser).
 * Each group is one eye and view direction with orbit targets at different distances, so every snap in a group must draw
 * the same picture: a near plane that cuts geometry (bed: the foot board with the target 15 / 40 m behind) or depth
 * fighting (rb1: the leg end through the 0.6 mm sleeve with the target 1 mm ahead) shows as pixels that differ from the
 * group's reference. Poses are Gauge's (qa/r18b/out/rb1-stress.json, rb1-tsweep.json, bed-fartarget2.json).
 * Usage: npx tsx scripts/clip-regress.mts   (writes media-dev/snaps/clip-*.png, prints wrong pixels per snap; exit 1 on a fail)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';

const RB1 = 'scripts/fixtures/design-json/gauge-r18b/qa-rb1-sleeve.tcf.json', BED = 'scripts/fixtures/design-json/gauge-r18/qa-bed.tcf.json';
type P = { name: string; pos: number[]; target: number[]; fov: number };
const groups: { file: string; label: string; ref: string; poses: P[] }[] = [
  { file: RB1, label: 'rb1 inside, front-left leg', ref: 't1000', poses: [
    { name: 't1000', pos: [300, 420, -200], target: [-567.0040622762632, 200.81357976161885, 247.50560798669483], fov: 30 },
    { name: 't1', pos: [300, 420, -200], target: [299.13299593772376, 419.7808135797616, -199.5524943920133], fov: 30 },
    { name: 't5', pos: [300, 420, -200], target: [295.6649796886187, 418.9040678988081, -197.76247196006653], fov: 30 },
    { name: 't50', pos: [300, 420, -200], target: [256.64979688618683, 409.04067898808097, -177.62471960066526], fov: 30 }] },
  { file: RB1, label: 'rb1 inside, far leg', ref: 'far-t1000', poses: [
    { name: 'far-t1000', pos: [1000, 500, 300], target: [86.16214809136841, 310.69272371007634, -59.253581141105144], fov: 25 },
    { name: 'far-t1', pos: [1000, 500, 300], target: [999.0861621480914, 499.8106927237101, 299.6407464188589], fov: 25 }] },
  { file: BED, label: 'bed, eye 160 mm in front of the foot', ref: 'tgt300', poses: [
    { name: 'tgt300', pos: [0, 400, 1450], target: [0, 400, 1150], fov: 60 },
    { name: 'tgt15000', pos: [0, 400, 1450], target: [0, 400, -13550], fov: 60 },
    { name: 'tgt40000', pos: [0, 400, 1450], target: [0, 400, -38550], fov: 60 }] },
];
const LIMIT = 0.0005; // ≤ 0.05 % of the canvas may differ (anti-aliasing noise)
async function pixels(name: string) {
  const img = await loadImage(readFileSync(resolve('media-dev/snaps', `${name}.png`))), cv = createCanvas(img.width, img.height), cx = cv.getContext('2d');
  cx.drawImage(img, 0, 0); return { W: img.width, H: img.height, px: cx.getImageData(0, 0, img.width, img.height).data };
}
function meta(name: string) { const t = readFileSync(resolve('media-dev/snaps', `${name}.txt`), 'utf8'); let d = 0, i = 0; for (; i < t.length; i++) { if (t[i] === '{') d++; else if (t[i] === '}' && --d === 0) break; } return JSON.parse(t.slice(0, i + 1)).meta.camera as { near: number; far: number }; }
let bad = 0;
for (const g of groups) {
  for (const p of g.poses) {
    const name = `clip-${g.file === BED ? 'bed' : 'rb1'}-${p.name}`;
    execFileSync('npm', ['run', '-s', 'snap', '--', '--import', g.file, '--eye', p.pos.join(','), '--target', p.target.join(','), '--fov', String(p.fov), '--name', name, '--timeout', '120'], { stdio: 'inherit' });
  }
  const ref = await pixels(`clip-${g.file === BED ? 'bed' : 'rb1'}-${g.ref}`);
  for (const p of g.poses) {
    const name = `clip-${g.file === BED ? 'bed' : 'rb1'}-${p.name}`, im = await pixels(name), c = meta(name);
    let wrong = 0;
    for (let i = 0; i < im.px.length; i += 4) if (Math.max(Math.abs(im.px[i] - ref.px[i]), Math.abs(im.px[i + 1] - ref.px[i + 1]), Math.abs(im.px[i + 2] - ref.px[i + 2])) > 24) wrong++;
    const okp = wrong <= LIMIT * im.W * im.H; if (!okp) bad++;
    console.log(`${okp ? 'ok  ' : 'FAIL'} ${g.label} · ${p.name}: near ${c.near.toFixed(2)} · far ${c.far.toFixed(0)} · ${wrong} px differ from ${g.ref} (of ${im.W * im.H})`);
  }
}
if (bad) process.exit(1);

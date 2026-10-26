/**
 * Bench's §8 / §9 answers (tcf-site docs/design-json-schema.md, 2026-10-18): features[].offState / onState (replace shared
 * parts by id, adds, removes) both ways, slotSwap.parts explicit (empty = warning, no guess), and inlay recesses
 * tcf.parts[host].recess[] (+ features[].createdRecess, cutList[].pockets[]): read, bound, cut into the host mesh, written back.
 * Fixtures copied from Bench's sweep (scripts/fixtures/design-json/bench-1c).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initCSGNode } from '../src/csgNode';
import { meshVolume } from '../src/csg';
import { readImport, toImportFile } from '../src/importFormat';
import { worldBox } from '../src/importFormat/shape';
import { localMesh, partMesh, recessCutters } from '../src/parts3d';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
await initCSGNode();
const fx = (f: string) => readFileSync(resolve(repo, 'scripts/fixtures/design-json/bench-1c', f), 'utf8');
const NOW = '2026-10-18T02:00:00-06:00';
const load = (t: string) => { const r = readImport(t); const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece }); return { r, sd }; };
const exp = (sd: SketchDoc) => toImportFile(sd.state.parts ?? [], sd.state.piece, { now: NOW }) as Obj;
const part = (sd: SketchDoc, id: string) => (sd.state.parts ?? []).find((p) => p.id === id) as Obj;

// offState: lounge metal legs (32 mm square) → off = 38 mm wood legs; back on = 32 mm again; export writes the mirror
{
  const ON = fx('lounge-metal-accent-0.tcf.json'), OFF = fx('lounge-metal-accent-0--off-metal-legs-metal-legs.tcf.json'), F = 'metal-legs-metal-legs';
  const { r, sd } = load(ON);
  const a = r.piece!.ext!.accents!.find((x) => x.id === F)!;
  ok(a.otherState?.parts.length === 4 && a.otherState.parts.every((p) => p.kind === 'box' && p.dimensions.width === 38) && a.otherState.removes.length === 0, `offState read: 4 leg defs (38 mm), removes [] (${a.otherState?.parts.map((p) => (p as Obj).dimensions.width).join(',')})`);
  ok(sd.setAccent(F, false) === null && part(sd, 'leg-fl').dimensions.width === 38 && part(sd, 'leg-fl').materialId === 'wood-primary', `off: leg-fl → ${part(sd, 'leg-fl').kind} ${JSON.stringify(part(sd, 'leg-fl').dimensions)} in ${part(sd, 'leg-fl').materialId}`);
  const benchOff = readImport(OFF).parts!.find((p) => p.id === 'leg-fl')!;
  ok(JSON.stringify(part(sd, 'leg-fl').dimensions) === JSON.stringify(benchOff.dimensions) && JSON.stringify(part(sd, 'leg-fl').transform.position) === JSON.stringify(benchOff.transform.position), 'off leg-fl matches Bench\'s own off export (dimensions, position)');
  const d = exp(sd), f = d.tcf.features.find((x: Obj) => x.id === F);
  ok(f.enabled === false && !f.offState && f.onState?.parts?.length === 4 && f.onState.parts.every((p: Obj) => p.dimensions.width === 32 && !p.ext) && Array.isArray(f.onState.removes), `export after off: onState (4 legs 32 mm, removes ${JSON.stringify(f.onState?.removes)}), no offState`);
  const back = load(JSON.stringify(d)).sd;
  ok(back.setAccent(F, true) === null && part(back, 'leg-fl').dimensions.width === 32 && part(back, 'leg-fl').materialId === 'metal-solid', `re-import → on: leg-fl 32 mm in ${part(back, 'leg-fl').materialId}`);
  const d2 = exp(back), f2 = d2.tcf.features.find((x: Obj) => x.id === F);
  ok(f2.enabled === true && f2.offState?.parts?.every((p: Obj) => p.dimensions.width === 38) && !f2.onState, 'export after on: offState again (38 mm legs)');
  // Bench's off file → on matches Bench's on file
  const off = load(OFF).sd;
  ok(off.setAccent(F, true) === null && JSON.stringify(part(off, 'leg-br').dimensions) === JSON.stringify(readImport(ON).parts!.find((p) => p.id === 'leg-br')!.dimensions), 'Bench off file → on: leg-br matches Bench\'s on file');
}
// slotSwap.parts explicit: an empty list is a warning, no "feature parts minus creates" guess
{
  const j = JSON.parse(fx('lounge-metal-accent-0.tcf.json'));
  j.tcf.features.find((x: Obj) => x.slotSwap).slotSwap.parts = [];
  const r = readImport(JSON.stringify(j));
  ok(r.warnings.some((w) => /slotSwap\.parts is empty/.test(w)) && !r.piece!.ext!.accents!.some((a) => a.materialSwap), `empty slotSwap.parts → warning, no swap (${r.warnings.find((w) => /slotSwap/.test(w))})`);
}
// recess: bed rail pockets (qa-bed-style: rail-left face -x, depth 8, 1957 × 102)
{
  const T = fx('bed-stone-throughout-0.tcf.json');
  const { r, sd } = load(T);
  const rl = part(sd, 'rail-left'), rec = rl.ext?.recess?.[0];
  ok(rec?.face === '-x' && rec.depth === 8 && rec.outline.width === 1957 && rec.outline.height === 102 && rec.bind?.depth === 'sideRailsRecess', `rail-left recess read: ${JSON.stringify(rec)}`);
  const row = r.piece!.ext!.cutList!.find((x) => x.parts.includes('rail-left'));
  ok(row?.pockets?.length === 2 && row.pockets[0].inlay === 'rail-left-inlay', `cut row ${row?.label}: ${row?.pockets?.length} pockets`);
  const D = rl.dimensions, full = D.width * D.height * D.depth, v = meshVolume(localMesh(rl as never));
  ok(Math.abs(full - v - 8 * 1957 * 102) < 50, `pocket cut into the host mesh: volume ${Math.round(full)} → ${Math.round(v)} (−${Math.round(full - v)}, expected −${8 * 1957 * 102})`);
  const cu = recessCutters(rl as never)[0];
  ok(Math.abs(cu.center[0] - (-D.width / 2 + 4 - 0.25)) < 1e-6 && cu.size[2] === 1957 && cu.size[1] === 102, `cutter on the −x face: centre x ${cu.center[0]}, size ${cu.size.join(' × ')}`);
  // the inlay sits in the pocket (world): its box is inside the host's pocket box
  const inl = part(sd, 'rail-left-inlay'), ib = worldBox(inl as never), hb = worldBox(rl as never);
  ok(ib && Math.abs(ib.min[0] - hb.min[0]) < 0.6 && Math.abs(ib.max[0] - (hb.min[0] + 8)) < 0.6, `rail-left-inlay fills the pocket: x ${ib.min[0].toFixed(1)}…${ib.max[0].toFixed(1)} vs host face ${hb.min[0].toFixed(1)} + 8`);
  const wm = partMesh(rl as never);
  ok(wm.positions.length / 3 === 16 && Math.abs(meshVolume(wm) - v) < 50, `world (STEP / STL) mesh carries the pocket: ${wm.positions.length / 3} vertices (box 8 + pocket 8), same volume`);
  // bound: depth parameter +20 → outline.width +20
  const dep = sd.state.piece!.parameters.depth?.value as number;
  const e0 = sd.setParameter('depth', dep + 20), dNow = sd.state.piece!.parameters.depth.value as number, want = dNow + 25 - 100;
  ok(e0 === null && dNow !== dep && part(sd, 'rail-left').ext.recess[0].outline.width === want, `depth ${dep} → ${dNow} (step 5): pocket width 1957 → ${part(sd, 'rail-left').ext.recess[0].outline.width} (= depth + 25 − 100)`);
  const d = exp(sd), e = d.tcf.parts['rail-left'].recess?.[0];
  ok(e?.outline.width === want && e.bind?.['outline.width'] === 'depth + 25 - 100' && e.depth === 8, `export writes recess with the new width and its bind (${JSON.stringify(e?.outline)})`);
  // the feature that creates the inlays: off → its pockets travel in createdRecess, back on → in the hosts again
  const F = r.piece!.ext!.accents!.find((a) => a.creates?.includes('rail-left-inlay'))!.id;
  const { sd: s2 } = load(T);
  ok(s2.setAccent(F, false) === null && !part(s2, 'rail-left').ext?.recess && s2.state.piece!.ext!.accents!.find((a) => a.id === F)!.createdRecess?.['rail-left']?.length === 1, `${F} off: rail-left pocket → createdRecess`);
  const d3 = exp(s2), f3 = d3.tcf.features.find((x: Obj) => x.id === F);
  ok(f3.createdRecess?.['rail-left']?.[0]?.inlay === 'rail-left-inlay' && !d3.tcf.parts['rail-left'].recess, 'export after off: features[].createdRecess carries it, tcf.parts.rail-left has no recess');
  const s3 = load(JSON.stringify(d3)).sd;
  ok(s3.setAccent(F, true) === null && part(s3, 'rail-left').ext?.recess?.[0]?.inlay === 'rail-left-inlay', 're-import → on: the pocket is back in rail-left');
}
console.log(`\ntcf states / recess: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);

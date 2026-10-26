/**
 * Gauge r18g: the guards of the trimmed-face code that no fixture exercised (his mutants M36, M38, M41, M42, M56g, M58g, M62g
 * changed nothing on any design), each pinned on its own with a synthetic part so a mutation fails a test.
 *  A · buriedBoxFaces (src/innerParts.ts): a gap between two covers keeps the face, a flush seam buries it (M58g); a cover with a
 *      hole under the face keeps it (the profile region test of Solid.containsQuad, M56g);
 *  B · buriedInlayFaces (src/parts3d.ts): only a box host buries anything (M41);
 *  C · clipPlanes.resolvableSeparation: the tilt is clamped at 85° (M42);
 *  D · ExtrudeView in headless-gl: a biased inlay is trimmed in an opaque host and kept whole in a transparent one (M36), an inner
 *      part is trimmed by an opaque cover and not by a transparent one (M62g), and the looks view's rounded boxes (?bevel=look)
 *      draw all faces (M38; run in a second process, since the flag is read from location.search once).
 */
import { execFileSync } from 'node:child_process';
import { buriedBoxFaces } from '../src/innerParts';
import { solidOf, type Solid } from '../src/buriedEdges';
import { buriedInlayFaces } from '../src/parts3d';
import { resolvableSeparation } from '../src/clipPlanes';
import type { PartDef } from '../src/importFormat/types';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
const box = (id: string, w: number, h: number, d: number, x = 0, y = 0, z = 0): PartDef => ({ id, name: id, kind: 'box', dimensions: { width: w, height: h, depth: d }, transform: { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0 } }, materialId: 'm' } as unknown as PartDef);
const sq = (h: number): [number, number][] => [[-h, -h], [h, -h], [h, h], [-h, h]];
const plate = (id: string, S: number, hole?: number, D = 20): PartDef => ({ id, name: id, kind: 'extrusion', dimensions: { depth: D }, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, profile: { outer: sq(S), ...(hole ? { holes: [sq(hole)] } : {}) }, materialId: 'm' } as unknown as PartDef);
const solids = (...p: PartDef[]) => p.map((x) => solidOf(x)).filter((s): s is Solid => !!s);

if (process.env.TRIM_MODE === 'bevel') {
  // ---- D2 · the looks view's rounded boxes: a biased inlay draws every face
  const { openView } = await import('./lib/glView'); const { APP_PANE } = await import('./lib/appPane');
  const V = await openView(APP_PANE);
  const host = box('rail', 400, 60, 30, 0, 300, 0), stripe = box('stripe', 300, 10, 10, 0, 300, 10);
  V.v.setAppearanceResolver((m: { id: string }) => (m.id === 'rail' ? 'maple' : 'walnut'));
  V.v.setParts([host, stripe], { dimensions: { width: 400, height: 60, depth: 30 } } as never);
  ok(V.v.inlayIds.has('stripe'), 'bevel view: the stripe is a biased inlay of the rail');
  ok(!V.v.inlayFaces.has('stripe'), `bevel view (?bevel=look): a rounded inlay draws all its faces, no trim mask (M38) [${V.v.inlayFaces.get('stripe')}]`);
  console.log(`\ntrim-guards (bevel): ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
}

// ---- A · buriedBoxFaces
{
  const inner = box('in', 10, 10, 10);
  const A = box('a', 40, 40, 20, 0, 0, -10.015), B = box('b', 40, 40, 20, 0, 0, 10.015); // faces at z = −0.015 / +0.015: a 0.03 mm gap on the +x face
  const gap = buriedBoxFaces(inner, solids(A, B));
  ok(gap.faces[0] === false, 'buriedBoxFaces: a 0.03 mm gap between two covers keeps the face they would otherwise bury (thin-cell centre line, M58g)');
  const A2 = box('a', 40, 40, 20, 0, 0, -10), B2 = box('b', 40, 40, 20, 0, 0, 10); // a flush seam at z = 0
  const seam = buriedBoxFaces(inner, solids(A2, B2));
  ok(seam.faces[0] === true && seam.covers.length === 2, `buriedBoxFaces: a flush seam between two covers buries the face (covers ${seam.covers.map((c) => c.id)})`);
  const whole = buriedBoxFaces(inner, solids(plate('p', 20)));
  ok(whole.faces[4] === true, 'buriedBoxFaces: a plain cover buries the +z face (control for the holed cover)');
  const holed = buriedBoxFaces(inner, solids(plate('p', 20, 2)));
  ok(holed.faces[4] === false && holed.faces[5] === false, 'buriedBoxFaces: a cover with a 4 mm hole under the face keeps it, front and back (the profile region test, M56g)');
}
// ---- B · buriedInlayFaces
{
  const stripe = box('s', 300, 10, 10, 0, 300, 10);
  ok(buriedInlayFaces(box('rail', 400, 60, 30, 0, 300, 0), stripe)?.some(Boolean) === true, 'buriedInlayFaces: a box host buries the stripe\'s inner faces');
  const ex = { ...plate('rail', 200, undefined, 30), transform: { position: { x: 0, y: 300, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } } as PartDef;
  ok(buriedInlayFaces(ex, stripe) === null, 'buriedInlayFaces: an extrusion host (its bounding box is not its solid) buries nothing: null (M41)');
  ok(buriedInlayFaces(box('rail', 400, 60, 30, 0, 300, 0), plate('s', 5)) === null, 'buriedInlayFaces: a non-box inlay: null');
}
// ---- C · the slope clamp of the resolvable separation
{
  const r = (deg: number) => resolvableSeparation(1500, 20, (deg * Math.PI) / 180, 1.2);
  ok(r(89) === r(85) && r(89.9) === r(85) && r(-89) === r(85), `resolvableSeparation: tilts past 85° are clamped to 85° (${r(85).toFixed(3)} mm; 89° ${r(89).toFixed(3)}; M42)`);
  ok(r(60) < r(85) && r(0) < r(60), 'resolvableSeparation: grows with the tilt up to the clamp');
}
// ---- D1 · transparent hosts and covers (headless-gl view)
{
  const { openView } = await import('./lib/glView'); const { APP_PANE } = await import('./lib/appPane');
  const { physicalMaterial } = await import('../src/render/threeMaterials');
  const V = await openView(APP_PANE);
  const piece = { dimensions: { width: 400, height: 60, depth: 30 } } as never;
  const run = (hostLook: string, parts: PartDef[]) => { V.v.setAppearanceResolver((m: { id: string }) => (m.id === 'rail' || m.id === 'cover' ? hostLook : 'walnut')); V.v.setParts(parts, piece); };
  const { lookForPart } = await import('../src/render/materials');
  const clear = physicalMaterial('maple'), glass = physicalMaterial(lookForPart('cherry', { width: 401, height: 60, depth: 30 })), glass2 = physicalMaterial(lookForPart('cherry', { width: 101, height: 100, depth: 100 }));
  glass.transparent = glass2.transparent = true; // a host look the view treats as transparent (hostOpaque): nothing in the library is, yet
  try {
    const inlayScene = (rail: string, w = 400) => [box(rail, w, 60, 30, 0, 300, 0), box('stripe', 300, 10, 10, 0, 300, 10)];
    run('maple', inlayScene('rail'));
    ok(V.v.inlayIds.has('stripe') && (V.v.inlayFaces.get('stripe') ?? '').includes('0'), `opaque host: the biased stripe draws a trimmed face set (${V.v.inlayFaces.get('stripe')})`);
    run('cherry', inlayScene('rail', 401)); // (a new size: the view skips an unchanged part list)
    ok(V.v.inlayIds.has('stripe') && !V.v.inlayFaces.has('stripe'), `transparent host: the stripe keeps all its faces, since the host does not hide them (M36) [${V.v.inlayFaces.get('stripe')}]`);
    const innerScene = (w = 100) => [box('cover', w, 100, 100, 0, 300, 0), box('core', 20, 20, 20, 0, 300, 0), box('core2', 20, 20, 20, 30, 300, 0)];
    run('maple', innerScene());
    ok(V.v.innerIds.has('core') && V.v.innerFaces.has('core'), `opaque cover: the part inside it is an inner part drawn with its buried faces left out (${V.v.innerFaces.get('core')})`);
    run('cherry', innerScene(101));
    ok(!V.v.innerFaces.has('core'), `transparent cover: the part inside it keeps every face (the cover is not a solid that hides it, M62g) [${V.v.innerFaces.get('core')}]`);
  } finally { glass.transparent = glass2.transparent = false; void clear; }
}
// ---- D2 · in a second process with ?bevel=look
if (process.env.TRIM_MODE !== 'child') {
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', new URL(import.meta.url).pathname], { env: { ...process.env, TRIM_MODE: 'bevel', VIEW_QUERY: '&bevel=look' }, encoding: 'utf8' });
    for (const l of out.split('\n')) if (/^(ok|FAIL)/.test(l)) { console.log(l); l.startsWith('ok') ? passes++ : fails++; }
  } catch (e) { const o = String((e as { stdout?: string }).stdout ?? e); for (const l of o.split('\n')) if (/^(ok|FAIL)/.test(l)) console.log(l); console.log('FAIL bevel process exited non-zero'); fails++; }
}
console.log(`\ntrim-guards: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);
process.exit(0);

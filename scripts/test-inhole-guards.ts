/**
 * Gauge r22 / r18g: direct tests for the buried-in-a-shell rule of flushInlays (src/importFormat/shape.ts), each guard of the
 * geometric fallback `inHole` and each Bench tag rule of `buriedInShell` pinned on its own with a synthetic sleeve, so a mutation
 * of any one (depth check, hole check, wall measure, 6 mm cap, a tag rule) fails a test. Pure maths, no GL.
 *  A · inHole guards: depth, hole containment (circle and polygon), wall measure (max over the four sides), the 6 mm cap (≤ 6 in);
 *  B · flushInlays untagged: a thin sleeve buries a flush end (also off-centre by up to the cap); a thick wall or a solid-wall
 *      position does not (the part is then an inlay);
 *  C · tags are the primary signal: turnedEndOf (named sleeve, wall over 6 mm, off-centre end), bodyOf (hem, any host, no holes),
 *      turnedEndOf naming another sleeve (centre-in-hole fallback), and an untagged look-alike stays an inlay;
 *  D · the r20c rb1 file's legs name their sleeves (turnedEndSleeve) and carry turnedEndOf / bodyOf into ext.
 */
import { readFileSync } from 'node:fs';
import { flushInlays, inHole, buriedInShell } from '../src/importFormat/shape';
import type { PartDef } from '../src/importFormat/types';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };
type Ext = NonNullable<PartDef['ext']>;
const sq = (h: number, cx = 0, cy = 0): [number, number][] => [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]];
/** a sleeve along world y (rotation x 90), centred at y = D/2 (floor to D), outer half `S`, polygon hole half `Hh` at (hcx, hcy) */
const sleeve = (id: string, S: number, Hh: number, D = 100, hcx = 0, hcy = 0, hole?: unknown, ext?: Ext): PartDef => ({
  id, name: id, kind: 'extrusion', dimensions: { depth: D }, transform: { position: { x: 0, y: D / 2, z: 0 }, rotation: { x: 90, y: 0, z: 0 } },
  profile: { outer: sq(S), holes: [hole ?? sq(Hh, hcx, hcy)] }, materialId: 'm', ...(ext ? { ext } : {}),
} as unknown as PartDef);
/** a wood leg end: box half-width e (x and z), flush with the sleeve top (y = D), `short` mm short of the floor, shifted (dx, dz) */
const end = (id: string, e: number, short = 6, dx = 0, dz = 0, D = 100, ext?: Ext): PartDef => ({
  id, name: id, kind: 'box', dimensions: { width: 2 * e, height: D - short, depth: 2 * e }, transform: { position: { x: dx, y: short + (D - short) / 2, z: dz }, rotation: { x: 0, y: 0, z: 0 } },
  materialId: 'w', ...(ext ? { ext } : {}),
} as unknown as PartDef);
const inl = (...p: PartDef[]) => flushInlays(p);
const buried = (...p: PartDef[]) => !inl(...p).has(p[p.length - 1].id);

// A · direct inHole guards (sleeve outer half 61, hole half 60: wall 1)
{
  const S = sleeve('s', 61, 60);
  ok(inHole(end('e', 59.5), S), 'inHole: a centred end in a 1 mm sleeve is in the hole');
  // depth check: a part whose centre is beyond half the host's depth along its axis is not in the hole
  const high: PartDef = { ...end('e', 59.5), transform: { position: { x: 0, y: 100 / 2 + 70, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } } as PartDef;
  ok(!inHole(high, S), 'inHole depth check: a centre 70 mm above the sleeve mid-height (depth 100) is outside the sleeve');
  const low: PartDef = { ...end('e', 59.5), transform: { position: { x: 0, y: 100 / 2 - 70, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } } as PartDef;
  ok(!inHole(low, S), 'inHole depth check: also below (|z| is tested, not z)');
  ok(inHole({ ...end('e', 59.5), transform: { position: { x: 0, y: 50 + 49, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } } as PartDef, S), 'inHole depth check: a centre inside the depth passes');
  // hole check: centre in the solid wall / outside every hole, polygon and circle
  ok(!inHole(end('e', 59.5), sleeve('s', 61, 60, 100, 200, 0)), 'inHole hole check: hole elsewhere, the centre is in solid: not in a hole');
  ok(!inHole(end('e', 59.5), sleeve('s', 61, 0, 100, 0, 0, { cx: 100, cy: 0, diameter: 20 })), 'inHole hole check: a circle hole elsewhere: not in a hole');
  ok(inHole(end('e', 59.5), sleeve('s', 61, 0, 100, 0, 0, { cx: 0, cy: 0, diameter: 100 })), 'inHole hole check: a circle hole round the centre: in the hole');
  ok(!inHole(end('e', 59.5), sleeve('s', 61, 0, 100, 0, 0, { cx: 0, cy: 0, diameter: 0.5 })) === false, 'inHole hole check: a circle hole of 0.5 mm at the centre still contains it');
  ok(!inHole(end('e', 59.5), sleeve('s', 61, 0, 100, 0, 0, { cx: 0.5, cy: 0, diameter: 0.9 })), 'inHole hole check: a circle edge just short of the centre (0.5 off, r 0.45) does not contain it');
  // wall measure + cap: wall = the largest gap between the part's extent and the outline on any side
  ok(inHole(end('e', 54), sleeve('s', 60, 54)), 'inHole cap: a wall of exactly 6 mm is a shell');
  ok(!inHole(end('e', 53.9), sleeve('s', 60, 54)), 'inHole cap: a wall of 6.1 mm is not');
  ok(!inHole(end('e', 54, 6, 0, 0), sleeve('s', 61, 54)), 'inHole cap: a 7 mm wall is not');
  ok(!inHole(end('e', 58, 6, 4, 0), sleeve('s', 61, 60)), 'inHole wall measure: gaps 1 / 7 (part pushed 4 mm toward +x, half 58) → the largest, 7 mm, counts');
  ok(inHole(end('e', 58, 6, 2, 0), sleeve('s', 61, 60)), 'inHole wall measure: gaps 1 / 5 (pushed 2 mm) → both ≤ 6, in');
  ok(!inHole(end('e', 58, 6, 0, -4), sleeve('s', 61, 60)), 'inHole wall measure: the z side counts too (pushed 4 mm toward −z → 7 mm gap on the +z side)');
  ok(!inHole(end('e', 57, 6, -3, 0), sleeve('s', 61, 60)), 'inHole wall measure: the +x side counts (pushed 3 mm toward −x, half 57 → 7 mm gap on +x)');
  ok(!inHole(end('e', 57, 6, 0, 3), sleeve('s', 61, 60)), 'inHole wall measure: the other z side counts (pushed 3 mm toward +z, half 57 → 7 mm gap on −z)');
  ok(!inHole(end('e', 57, 6, 0, -3), sleeve('s', 61, 60)), 'inHole wall measure: and the first (pushed 3 mm toward −z → 7 mm gap on +z)');
  ok(inHole(end('e', 57, 6, 2, -2), sleeve('s', 61, 60)), 'inHole wall measure: both axes within the cap (gaps ≤ 6) → in');
  ok(!inHole(end('e', 40), sleeve('s', 61, 60)), 'inHole wall measure: a 21 mm wall on every side is not a shell');
  ok(!inHole({ ...end('e', 59.5), kind: 'box' } as PartDef, { ...sleeve('s', 61, 60), profile: { outer: sq(61), holes: [] } } as PartDef), 'inHole: a host with no holes buries nothing');
}
// B · flushInlays, untagged (the geometric fallback)
{
  ok(buried(sleeve('s', 60.56, 60), end('e', 59.9)), 'flushInlays: an end 6 mm short of the floor in a 0.56 mm sleeve is buried, not an inlay');
  ok(buried(sleeve('s', 61, 60), end('e', 58, 6, 2, 0)), 'flushInlays: an end off-centre within the cap (gaps 1 / 5) is still buried');
  ok(inl(sleeve('s', 70, 60), end('e', 59.9)).get('e') === 's', 'flushInlays: a 10 mm wall (over the 6 mm cap) is not a shell; the flush end reads as an inlay of it');
  ok(inl(sleeve('s', 61, 60), end('e', 57, 6, 3, 0)).get('e') === 's', 'flushInlays: an end pushed off-centre until one gap is 7 mm is an inlay (untagged)');
  ok(inl(sleeve('s', 61, 5, 100, 40, 0), end('e', 59.9)).get('e') === 's', 'flushInlays: the centre in the solid wall (hole off to one side) is an inlay');
  ok(!inl(sleeve('s', 61, 60), end('e', 59.9, 0)).has('e'), 'flushInlays: a part flush with both faces of a holed host is a hole filler, never an inlay');
}
// C · Bench tags first
{
  const ex = (e: Ext) => e;
  const legOf = (id: string, sl: string): PartDef => ({ id, name: id, kind: 'box', dimensions: { width: 10, height: 10, depth: 10 }, transform: { position: { x: 500, y: 500, z: 500 }, rotation: { x: 0, y: 0, z: 0 } }, materialId: 'w', ext: { turnedEndSleeve: sl } } as unknown as PartDef);
  const S = (S0 = 80, H0 = 60) => sleeve('s', S0, H0);
  // turnedEndOf names the leg, the leg names the sleeve: no wall limit, no centring
  const thick = [S(80, 60), legOf('leg', 's'), end('e', 59.9, 6, 0, 0, 100, ex({ turnedEndOf: 'leg' }))];
  ok(!flushInlays(thick).has('e'), 'tag: turnedEndOf → leg → sleeve names it: a 20 mm wall (over the cap) still buries the end');
  const offc = [S(80, 60), legOf('leg', 's'), end('e', 45, 6, 14, 14, 100, ex({ turnedEndOf: 'leg' }))];
  ok(!flushInlays(offc).has('e'), 'tag: an end 14 mm off-centre both ways (gaps up to 34 mm) is buried by the named sleeve');
  ok(flushInlays([S(80, 60), legOf('leg', 's'), end('e', 45, 6, 14, 14)]).get('e') === 's', 'untagged control: the same off-centre end is an inlay of the sleeve (cap fallback)');
  ok(flushInlays([S(80, 60), end('e', 59.9)]).get('e') === 's', 'untagged control: the 20 mm wall end is an inlay of the sleeve (cap fallback)');
  // the end sits flush in a sleeve that is NOT outlined by any hole at its centre: the named sleeve still wins (tag over geometry)
  const solid = [sleeve('s', 80, 5, 100, 40, 0), legOf('leg', 's'), end('e', 59.9, 6, 0, 0, 100, ex({ turnedEndOf: 'leg' }))];
  ok(!flushInlays(solid).has('e'), 'tag: the named sleeve buries the end even with the centre in solid wall (the tag, not the geometry, decides)');
  // turnedEndOf, leg names another sleeve / none: centre-in-hole fallback (no wall cap)
  const other = [S(80, 60), legOf('leg', 'zzz'), end('e', 59.9, 6, 0, 0, 100, ex({ turnedEndOf: 'leg' }))];
  ok(!flushInlays(other).has('e'), 'tag: turnedEndOf with the leg naming another sleeve: centre in this sleeve’s hole buries it (no 6 mm cap)');
  const otherSolid = [sleeve('s', 80, 5, 100, 40, 0), legOf('leg', 'zzz'), end('e', 59.9, 6, 0, 0, 100, ex({ turnedEndOf: 'leg' }))];
  ok(flushInlays(otherSolid).get('e') === 's', 'tag: turnedEndOf, other sleeve, centre NOT in a hole: an inlay of this part');
  ok(flushInlays([S(80, 60), end('e', 59.9, 6, 0, 0, 100, ex({ turnedEndOf: 'ghost' }))]).has('e') === false, 'tag: turnedEndOf naming a missing part still uses the centre-in-hole rule');
  // bodyOf: the host's own body is never its inlay (hem, foot); no holes needed, any host
  ok(!flushInlays([S(61, 60), end('hem', 59.9, 94, 0, 0, 100, ex({ bodyOf: 's' }))]).has('hem'), 'tag: bodyOf the sleeve (the closed hem) is never an inlay of it');
  const box = { id: 'host', name: 'host', kind: 'box', dimensions: { width: 100, height: 100, depth: 100 }, transform: { position: { x: 0, y: 50, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, materialId: 'w' } as unknown as PartDef;
  const body = end('body', 20, 50, 0, 0, 100, ex({ bodyOf: 'host' }));
  ok(!flushInlays([box, body]).has('body') && flushInlays([box, end('body', 20, 50)]).get('body') === 'host', 'tag: bodyOf a plain box host is not an inlay of it; the same part untagged is');
  ok(flushInlays([box, end('body', 20, 50, 0, 0, 100, ex({ bodyOf: 'other' }))]).get('body') === 'host', 'tag: bodyOf another part says nothing about this host (still an inlay of it)');
  // buriedInShell direct
  const byId = new Map(thick.map((p) => [p.id, p]));
  ok(buriedInShell(thick[2], thick[0], byId) && !buriedInShell(end('plain', 59.9), thick[0], byId), 'buriedInShell: tagged buried, untagged 20 mm wall not');
  ok(!buriedInShell(end('plain', 59.9), box, byId), 'buriedInShell: no holes, untagged, no tag → false');
}
// C2 · the fallback cut list (no ext.cut rows) gives no row to a turned-down end, a body or a tenon end: the host carries the blank
{
  const { cutListOf } = await import('../src/importFormat/model');
  const mk = (id: string, ext?: Ext) => ({ ...end(id, 20, 50), ...(ext ? { ext } : {}) } as PartDef);
  const rows = cutListOf([mk('a'), mk('b', { turnedEndOf: 'a' }), mk('c', { bodyOf: 'a' }), mk('d', { tenonEndOf: 'a' })]);
  ok(rows.length === 1 && rows[0].parts.join() === 'a', `cutListOf: turnedEndOf / bodyOf / tenonEndOf parts have no row of their own (${rows.map((r) => r.parts.join('+')).join(', ')})`);
}
// D · the r20c rb1 file
{
  const { initCSGNode } = await import('../src/csgNode'); await initCSGNode();
  const { readImport } = await import('../src/importFormat');
  const r = readImport(readFileSync('scripts/fixtures/design-json/gauge-r22/qa-rb1-r20c.tcf.json', 'utf8'), { name: 'qa-rb1-r20c' });
  const by = new Map(r.parts!.map((p) => [p.id, p]));
  const e = (id: string) => by.get(id)?.ext;
  ok(e('leg-front-l')?.turnedEndSleeve === 'leg-front-sleeve-l' && e('leg-back-r')?.turnedEndSleeve === 'leg-back-sleeve-r', 'rb1: each leg names its sleeve (turnedEndSleeve from shape.turnedEnd.sleeve)');
  ok(e('leg-front-l-end')?.turnedEndOf === 'leg-front-l' && e('leg-front-l-end-foot')?.turnedEndOf === 'leg-front-l' && e('leg-front-sleeve-l-hem')?.bodyOf === 'leg-front-sleeve-l', 'rb1: leg end, end foot and hem carry turnedEndOf / bodyOf');
  const inlays = flushInlays(r.parts as PartDef[]);
  ok(![...inlays.values()].some((h) => /sleeve/.test(h)), 'rb1: no part is an inlay of any sleeve');
  // the tag alone (geometry removed) also buries: widen every sleeve wall to 20 mm
  const wide = (r.parts as PartDef[]).map((p) => p.kind === 'extrusion' && /^leg-(front|back)-sleeve-[lr]$/.test(p.id) ? ({ ...p, profile: { ...p.profile, outer: p.profile.outer.map(([x, y]) => [x * 1.2, y * 1.2] as [number, number]) } } as PartDef) : p);
  ok(![...flushInlays(wide).values()].some((h) => /sleeve/.test(h)), 'rb1: with every sleeve 20 mm thicker (past the 6 mm cap) the tags still bury the leg ends');
  const bare = (r.parts as PartDef[]).map((p) => p.ext ? ({ ...p, ext: { ...p.ext, turnedEndOf: undefined, bodyOf: undefined, turnedEndSleeve: undefined } } as PartDef) : p);
  ok(![...flushInlays(bare).values()].some((h) => /sleeve/.test(h)), 'rb1 with the tags stripped: the geometric fallback gives the same answer');
  const wideBare = (wide as PartDef[]).map((p) => p.ext ? ({ ...p, ext: { ...p.ext, turnedEndOf: undefined, bodyOf: undefined, turnedEndSleeve: undefined } } as PartDef) : p);
  ok([...flushInlays(wideBare).values()].some((h) => /sleeve/.test(h)), 'rb1, thick sleeves and no tags: the fallback misses them (why the tags are primary)');
}
console.log(`\ninhole-guards: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

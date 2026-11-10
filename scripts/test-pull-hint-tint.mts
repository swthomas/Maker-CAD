/** steel-brushed pull tint: shared role+contact gate with AO (Gauge r103) */
import { appearanceById } from '../src/render/materials';
import { importPartLook, isPullHardware, postContactsBar, partWorldBox } from '../src/partLook';
import type { PartDef, PieceState } from '../src/importFormat/types';
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };

const plain = appearanceById('steel-brushed~tint=#725e47');
ok(plain.color.toLowerCase() === '#725e47', `plain tint raw hex (${plain.color})`);
const hinted = appearanceById('steel-brushed~tint=#725e47~hinted');
ok(hinted.color.toLowerCase() !== '#725e47', `hinted moves colour (${hinted.color})`);
ok((hinted.tintLum ?? 1) > 1, `hinted tintLum ${hinted.tintLum}`);

const pieceHint = {
  materials: [{ id: 'hardware', name: 'hw', kind: 'metal', color: '#725e47' }],
  ext: { materials: { hardware: { appearance: 'steel-brushed' } } },
} as unknown as PieceState;

const mk = (id: string, role: string, dims: [number, number, number], pos: [number, number, number] = [0, 0, 0]) => ({
  id, name: id, kind: 'box' as const, materialId: 'hardware',
  dimensions: { width: dims[0], height: dims[1], depth: dims[2] },
  transform: { position: { x: pos[0], y: pos[1], z: pos[2] }, rotation: { x: 0, y: 0, z: 0 } },
  ext: role ? { role } : {},
} as unknown as PartDef);

const bar = {
  id: 'handle-1l', name: 'handle-1l', kind: 'extrusion', materialId: 'hardware',
  dimensions: { depth: 144 },
  transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
  profile: { outer: [[-6, -6], [6, -6], [6, 6], [-6, 6]] },
  ext: { role: 'look-only-pull-bar' },
} as unknown as PartDef;
ok(isPullHardware(bar), 'role look-only-pull-bar is pull hardware');
ok(importPartLook(bar, pieceHint).includes('~hinted'), `handle-1l with role keeps tint`);

ok(!isPullHardware(mk('shelf-1', '', [600, 19, 400])), 'Pull-out tray is not pull hardware');
ok(!importPartLook(mk('shelf-1', '', [600, 19, 400]), pieceHint).includes('~hinted'), 'Pull-out tray no ~hinted');
ok(!isPullHardware(mk('leg-1', '', [40, 700, 40])), 'Pullman leg is not pull hardware');

const topAlone = mk('drawer-1l-pull', 'top', [144, 12, 12], [0, 96, 33]);
ok(!isPullHardware(topAlone), 'role top alone (no siblings) is not pull hardware');
ok(!importPartLook(topAlone, pieceHint).includes('~hinted'), 'role top alone no ~hinted');
ok(!isPullHardware(mk('drawer-1l-pull', '', [144, 12, 12], [0, 96, 33])), 'no-role bar alone is not pull hardware');

const barBox = mk('drawer-1l-pull', 'top', [144, 12, 12], [0, 96, 33]);
const postA = mk('drawer-1l-pull-post-a', 'look-only-pull-post', [10, 10, 8], [-67, 96, 23]);
const postB = mk('drawer-1l-pull-post-b', 'look-only-pull-post', [10, 10, 8], [67, 96, 23]);
const filler = mk('filler-x', 'panel', [100, 100, 19], [0, 0, 0]);
ok(postContactsBar(partWorldBox(barBox)!, partWorldBox(postA)!), 'postA contacts bar');
ok(postContactsBar(partWorldBox(barBox)!, partWorldBox(postB)!), 'postB contacts bar');
const sibs = [barBox, postA, postB, filler];
ok(isPullHardware(barBox, null, sibs), 'role top + 2 contacting posts is pull hardware');
ok(importPartLook(barBox, pieceHint, sibs).includes('~hinted'), 'bar-on-posts contact gets ~hinted');

const farA = mk('drawer-1l-pull-post-a', 'look-only-pull-post', [10, 10, 8], [-2000, 96, 23]);
const farB = mk('drawer-1l-pull-post-b', 'look-only-pull-post', [10, 10, 8], [2000, 96, 23]);
ok(!postContactsBar(partWorldBox(barBox)!, partWorldBox(farA)!), 'far post does not contact');
ok(!isPullHardware(barBox, null, [barBox, farA, farB, filler]), 'posts 2 m away: no pull hardware');
ok(!importPartLook(barBox, pieceHint, [barBox, farA, farB, filler]).includes('~hinted'), 'distant posts no ~hinted');

const towel = mk('towel-1', '', [200, 12, 12], [0, 200, 33]);
ok(!isPullHardware(towel, null, [towel, farA, farB, filler]), 'roleless towel + distant posts: no tint');
ok(!isPullHardware(towel, null, [towel, postA, postB, filler]), 'roleless towel even with near posts: no tint');
ok(!isPullHardware(mk('foot-rail', '', [140, 12, 12], [0, 50, 33]), null, [mk('foot-rail', '', [140, 12, 12], [0, 50, 33]), postA, postB, filler]), 'roleless foot rail + posts: no tint');

for (const [id, role, dims] of [
  ['stretcher-1', 'stretcher', [150, 15, 15] as [number, number, number]],
  ['foot-rail', 'rail', [140, 20, 20] as [number, number, number]],
  ['foot-1', 'foot', [20, 20, 20] as [number, number, number]],
  ['pin-1', 'pin', [8, 8, 40] as [number, number, number]],
  ['clip-1', 'clip', [15, 10, 3] as [number, number, number]],
] as const) {
  const part = mk(id, role, dims);
  ok(!isPullHardware(part), `${id} role ${role} is not pull hardware`);
  ok(!importPartLook(part, pieceHint).includes('~hinted'), `${id} no ~hinted`);
}

console.log(`\npull-hint-tint: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

/** gap AO: soft down-left cast, receiving-face size, bar-linked posts, no above-bar */
import {
  aoBoxes, gapBoxes, gapClearanceMm,
  gapPostSupportsBar, gapCoverAt, GAP_MM, GAP_MIN_MM, GAP_MAX_BOXES, GAP_OCC_LEN_MM,
} from '../src/render/liteAO';
import { isSupportedPullBar } from '../src/partLook';
import type { PartDef } from '../src/importFormat/types';
let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };

const front = { min: [-346, 0, 0], max: [346, 227, 19] }; // ~692 × 227 drawer
const case1524 = { min: [-762, 0, 0], max: [762, 900, 19] };
const barGap8 = { min: [-70, 90, 27], max: [70, 102, 39] }; // 140×12, 8 mm clear (face 19 → 27)
const barFlush = { min: [-70, 90, 19], max: [70, 102, 31] };
const postOnFace = { min: [-68, 92, 19], max: [-60, 100, 27] }; // fills 19→27 under bar end
const orphanPost = { min: [200, 92, 19], max: [208, 100, 27] };
const decoNearEnd = { min: [-72, 92, 19], max: [-70.5, 100, 27] }; // 1 mm off bar end, does NOT reach bar.min z=27
const moulding175 = { min: [-87.5, 40, 24], max: [87.5, 52, 32] }; // 175×12×8, 5 mm proud of case
const shelf600 = { min: [-300, 100, 29], max: [300, 119, 59] };
const stile400 = { min: [0, 100, 22], max: [30, 500, 41] };
const bead300 = { min: [-150, 50, 21], max: [150, 62, 29] };
const handleGap = { min: [-20, 90, 27], max: [20, 102, 39] };
const moulding155 = { min: [-77.5, 40, 24], max: [77.5, 52, 32] }; // 155×12×8, 5 mm air
const bead150 = { min: [-75, 50, 21], max: [75, 60, 27] }; // 150×10×6, 2 mm gap

ok(Math.abs(gapClearanceMm(barGap8, [front]) - 8) < 0.01, `bar gap8 ${gapClearanceMm(barGap8, [front])}`);
ok(gapBoxes([{ box: barFlush }], [front]).length === 0, '0-gap none');
const kept = gapBoxes([{ box: barGap8 }, { box: postOnFace }], [front]);
ok(kept.length === 2 && kept.includes(barGap8) && kept.includes(postOnFace), `bar+post kept (${kept.length})`);
ok(gapBoxes([{ box: handleGap }], [front]).length === 1, 'prefiltered handle geometry qualifies');
ok(gapBoxes([{ box: shelf600 }], [case1524]).length === 0, '600 shelf rejected (mid > 20)');
ok(gapBoxes([{ box: stile400 }], [case1524]).length === 0, '400 stile rejected (mid > 20)');
ok(GAP_OCC_LEN_MM <= 148, `LEN ${GAP_OCC_LEN_MM} ≤ 148`);

/** d05263b-style gapBoxes inputs (no role) — document geometry decision; gate rejects separately (Gauge r105) */
ok(gapBoxes([{ box: bead300 }], [case1524]).length === 1, 'gapBoxes keeps 300 bead by geometry (mid≤20)');
ok(gapBoxes([{ box: moulding175 }], [case1524]).length === 1, 'gapBoxes keeps 175 mm moulding by geometry');
ok(gapBoxes([{ box: moulding155 }], [case1524]).length === 1, 'gapBoxes keeps 155 mm moulding by geometry');
ok(gapBoxes([{ box: bead150 }], [case1524]).length === 1, 'gapBoxes keeps 150 mm bead by geometry');

const mk = (id: string, role: string | undefined, dims: [number, number, number], pos: [number, number, number] = [0, 0, 0]) => ({
  id, name: id, kind: 'box' as const, materialId: 'hardware',
  dimensions: { width: dims[0], height: dims[1], depth: dims[2] },
  transform: { position: { x: pos[0], y: pos[1], z: pos[2] }, rotation: { x: 0, y: 0, z: 0 } },
  ext: role ? { role } : {},
} as unknown as PartDef);
const aoKeep = (parts: PartDef[], woods: { min: number[]; max: number[] }[]) => {
  const items = parts.filter((p) => isSupportedPullBar(p, parts)).map((p) => {
    const d = p.dimensions as { width: number; height: number; depth: number };
    const c = p.transform.position;
    const half = [d.width / 2, d.height / 2, d.depth / 2];
    return { id: p.id, box: { min: [c.x - half[0], c.y - half[1], c.z - half[2]], max: [c.x + half[0], c.y + half[1], c.z + half[2]] } };
  });
  return gapBoxes(items, woods);
};
ok(!isSupportedPullBar(mk('bead300', undefined, [300, 12, 8])), 'gate rejects 300 bead');
ok(!isSupportedPullBar(mk('moulding175', undefined, [175, 12, 8])), 'gate rejects 175 mm moulding');
ok(!isSupportedPullBar(mk('moulding155', undefined, [155, 12, 8])), 'gate rejects 155 mm moulding');
ok(!isSupportedPullBar(mk('bead150', undefined, [150, 10, 6])), 'gate rejects 150 mm bead');
// same rejects with real pull siblings present (Gauge r106: not only origin/no-sibling)
{
  const sibBar = mk('sibBar', 'top', [140, 12, 12], [0, 96, 33]);
  const sibA = mk('sibA', 'look-only-pull-post', [8, 8, 8], [-66, 96, 23]);
  const sibB = mk('sibB', 'look-only-pull-post', [8, 8, 8], [66, 96, 23]);
  const sibs = [sibBar, sibA, sibB];
  const b300 = mk('bead300s', undefined, [300, 12, 8], [0, 50, 25]);
  const m175 = mk('m175s', undefined, [175, 12, 8], [0, 40, 28]);
  const m155 = mk('m155s', undefined, [155, 12, 8], [0, 40, 28]);
  const b150 = mk('bead150s', undefined, [150, 10, 6], [0, 50, 24]);
  ok(!isSupportedPullBar(b300, [b300, ...sibs]), 'gate rejects 300 bead amid pull siblings');
  ok(!isSupportedPullBar(m175, [m175, ...sibs]), 'gate rejects 175 moulding amid pull siblings');
  ok(!isSupportedPullBar(m155, [m155, ...sibs]), 'gate rejects 155 moulding amid pull siblings');
  ok(!isSupportedPullBar(b150, [b150, ...sibs]), 'gate rejects 150 bead amid pull siblings');
}
// B1: roleless bar-sized part with posts that actually touch IT (not a distant top bar)
// If roleless were treated as role top, both-end posts would make the gate pass — must still reject.
{
  const bead = mk('beadTouch', undefined, [140, 12, 12], [0, 96, 33]);
  const pA = mk('beadTouchA', undefined, [8, 8, 8], [-66, 96, 23]);
  const pB = mk('beadTouchB', undefined, [8, 8, 8], [66, 96, 23]);
  ok(!isSupportedPullBar(bead, [bead, pA, pB]), 'roleless bead+touching end posts: gate still rejects (not role top)');
  // control: same geometry with role top DOES pass
  const top = mk('topTouch', 'top', [140, 12, 12], [0, 96, 33]);
  const tA = mk('topTouchA', 'look-only-pull-post', [8, 8, 8], [-66, 96, 23]);
  const tB = mk('topTouchB', 'look-only-pull-post', [8, 8, 8], [66, 96, 23]);
  ok(isSupportedPullBar(top, [top, tA, tB]), 'control: role top + touching posts qualifies');
}

const pull200 = mk('pull200', 'look-only-pull-bar', [200, 12, 12], [0, 96, 33]);
ok(isSupportedPullBar(pull200, [pull200]), '200 mm pull-role bar qualifies (gate)');
ok(aoKeep([pull200], [front]).length === 1, '200 mm pull-role bar AO kept');
const topBar = mk('topBar', 'top', [140, 12, 12], [0, 96, 33]);
const topPostA = mk('topPostA', 'look-only-pull-post', [8, 8, 8], [-66, 96, 23]);
const topPostB = mk('topPostB', 'look-only-pull-post', [8, 8, 8], [66, 96, 23]);
ok(isSupportedPullBar(topBar, [topBar, topPostA, topPostB]) && aoKeep([topBar, topPostA, topPostB], [front]).length >= 2, 'role top bar + contacting posts keep AO (gap8)');
ok(!isSupportedPullBar(topBar, [topBar]), 'role top bar alone: no AO without posts');
ok(!isSupportedPullBar(mk('m145', 'moulding', [145, 12, 8])), '145 mm moulding-role rejected');
ok(!isSupportedPullBar(mk('m200', 'moulding', [200, 12, 12])), '200 mm moulding-role rejected');
const farPost = mk('farPost', 'look-only-pull-post', [8, 8, 8], [2000, 96, 23]);
ok(!isSupportedPullBar(topBar, [topBar, farPost]), 'top bar + distant post: no AO');

ok(!gapPostSupportsBar(orphanPost, [barGap8], [front]), 'orphan post rejected');
ok(!gapPostSupportsBar(decoNearEnd, [barGap8], [front]), 'decorative block 1 mm off bar end rejected');
ok(gapPostSupportsBar(postOnFace, [barGap8], [front]), 'supporting post kept');
ok(gapBoxes([{ box: decoNearEnd }, { box: barGap8 }], [front]).filter((b) => b === decoNearEnd).length === 0, 'deco not in gapBoxes');

const bar = barGap8, n = [0, 0, 1];
ok(gapCoverAt([0, 110, 19.5], n, bar) === 0, 'above-bar cover 0');
const peak = gapCoverAt([0, 89.5, 19.5], n, bar);
const contact = gapCoverAt([0, 88, 19.5], n, bar);
const mid = gapCoverAt([0, 78, 19.5], n, bar);
const far = gapCoverAt([0, 60, 19.5], n, bar);
ok(peak > contact && contact > mid && mid > far, `smooth falloff peak ${peak.toFixed(3)} > contact ${contact.toFixed(3)} > mid ${mid.toFixed(3)} > far ${far.toFixed(3)}`);
ok(peak > 0.7, `contact peak dark ${peak.toFixed(3)} > 0.7`);
const leftEnd = gapCoverAt([-85, 88, 19.5], n, bar);
const rightEnd = gapCoverAt([85, 88, 19.5], n, bar);
ok(leftEnd > rightEnd * 3, `left bias ${leftEnd.toFixed(3)} > 3× right ${rightEnd.toFixed(3)}`);
const leftPast16 = gapCoverAt([-86, 96, 19.5], n, bar);
ok(leftPast16 > 0.25, `end block @16mm past ${leftPast16.toFixed(3)} > 0.25`);

ok(gapBoxes(Array.from({ length: 18 }, (_, i) => ({ box: { min: [i * 30, 90, 27], max: [20 + i * 30, 102, 39] } })), [{ min: [-50, 0, 0], max: [550, 200, 19] }]).length === 18, '18 prefiltered bars');
ok(GAP_MAX_BOXES >= 18 && GAP_MM === 24 && GAP_MIN_MM === 0.75, 'constants');
ok(aoBoxes([{ box: front, dims: [692, 227, 19] }, { box: barGap8, dims: [140, 12, 12] }]).length === 1, 'aoBoxes panel-only');

console.log(`\ngap-ao: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

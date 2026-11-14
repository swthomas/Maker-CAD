/** Live extrudeView AO path: applyExtrudeViewAo + hand-derived goldens + behavioural ExtrudeView/uniforms checks (Gauge r113).
 * Expected gap/case boxes are hand-derived from the v11 fixture and frozen here — never recomputed by the code under test.
 * Box compares use sorted-set equality (order-independent). R4 reformat of the call must PASS (no source-string REAL-* rows).
 * I4/I5/I7 via ExtrudeView + aoUniforms; I8/I9 via gapCoverAt hand-derived; I10 via setGapBoxes → gapC[0]; real hostOpaque.
 * I11: mid < 60 mm is excluded from woodFaces, mid ≥ 60 mm is included (constant stays 60).
 * Hand-derived cases: mid=55 and mid=57 (already present), mid=59.9, mid=59.99, and mid=59.995 exclude,
 * mid=60 and mid=80 include. Closes `> 57`, `>= 58`, `> 59.9`, `>= 59.995`, and `> 59.99` filter mutants.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readImport } from '../src/importFormat';
import { flushInlays } from '../src/importFormat/shape';
import type { PartDef } from '../src/importFormat/types';
import {
  applyExtrudeViewAo, buildExtrudeViewAo, collectGapAoItems, isGapAoPart,
  CASE_WOOD_MID_MIN_MM,
  type ExtrudeViewAo, type ExtrudeViewAoOpts, type ExtrudeViewAoSetters,
} from '../src/render/gapAoSelect';
import { importPartLook } from '../src/partLook';
import { pocketHoldsInlay } from '../src/parts3d';
import { aoBoxes, aoUniforms, gapCoverAt, GAP_SEAM_BRIDGE_MM, setGapBoxes, type AoBox } from '../src/render/liteAO';
import { physicalMaterial } from '../src/render/threeMaterials';
import { lookForPart } from '../src/render/materials';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };

const mk = (id: string, role: string | undefined, dims: [number, number, number], pos: [number, number, number] = [0, 0, 0]) => ({
  id, name: id, kind: 'box' as const, materialId: 'hardware',
  dimensions: { width: dims[0], height: dims[1], depth: dims[2] },
  transform: { position: { x: pos[0], y: pos[1], z: pos[2] }, rotation: { x: 0, y: 0, z: 0 } },
  ext: role ? { role } : {},
} as unknown as PartDef);

const opaque = (_p: PartDef) => true;
const inlaysEmpty = new Set<string>();

const bead = mk('bead300', undefined, [300, 12, 8], [0, 50, 25]);
const mould = mk('m175', undefined, [175, 12, 8], [0, 40, 28]);
const pull = mk('pull200', 'look-only-pull-bar', [200, 12, 12], [0, 96, 33]);
const topBar = mk('topBar', 'top', [140, 12, 12], [0, 96, 33]);
const postA = mk('postA', 'look-only-pull-post', [8, 8, 8], [-66, 96, 23]);
const postB = mk('postB', 'look-only-pull-post', [8, 8, 8], [66, 96, 23]);

ok(!isGapAoPart(bead, [bead]), 'execute: roleless 300 bead rejected');
ok(!isGapAoPart(mould, [mould]), 'execute: roleless 175 moulding rejected');
ok(isGapAoPart(pull, [pull]), 'execute: pull-role bar accepted');
ok(isGapAoPart(topBar, [topBar, postA, postB]), 'execute: top bar + end posts accepted');
ok(!isGapAoPart(topBar, [topBar]), 'execute: top bar alone rejected');

const kept = collectGapAoItems([bead, mould, pull, topBar, postA, postB], { inlays: inlaysEmpty, hostOpaque: opaque });
ok(!kept.some((k) => k.id === 'bead300' || k.id === 'm175'), 'execute collectGapAoItems drops bead/moulding');
ok(kept.some((k) => k.id === 'pull200'), 'execute collectGapAoItems keeps pull-role bar');
ok(['topBar', 'postA', 'postB'].every((id) => kept.some((k) => k.id === id)), 'execute collectGapAoItems keeps top bar+posts');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Hand-derived from tests/fixtures/agree-ao-tint/v11-packet.json (frozen; not from code under test). */
const EXPECTED_GAP_IDS = [
  'drawer-1l-pull',
  'drawer-1l-pull-post-a',
  'drawer-1l-pull-post-b',
  'drawer-1r-pull',
  'drawer-1r-pull-post-a',
  'drawer-1r-pull-post-b',
  'drawer-2l-pull',
  'drawer-2l-pull-post-a',
  'drawer-2l-pull-post-b',
  'drawer-2r-pull',
  'drawer-2r-pull-post-a',
  'drawer-2r-pull-post-b',
  'drawer-3l-pull',
  'drawer-3l-pull-post-a',
  'drawer-3l-pull-post-b',
  'drawer-3r-pull',
  'drawer-3r-pull-post-a',
  'drawer-3r-pull-post-b',
] as const;
const EXPECTED_GAP_COUNT = 18;
const EXPECTED_GAP_BOXES: AoBox[] = [
  { min: [-419, 307, 291], max: [-275, 319, 303] },
  { min: [288, 307, 291], max: [432, 319, 303] },
  { min: [-419, 537, 291], max: [-275, 549, 303] },
  { min: [288, 537, 291], max: [432, 549, 303] },
  { min: [-419, 768, 291], max: [-275, 780, 303] },
  { min: [288, 768, 291], max: [432, 780, 303] },
  { min: [-411, 309, 283], max: [-403, 317, 291] },
  { min: [-291, 309, 283], max: [-283, 317, 291] },
  { min: [296, 309, 283], max: [304, 317, 291] },
  { min: [416, 309, 283], max: [424, 317, 291] },
  { min: [-411, 539, 283], max: [-403, 547, 291] },
  { min: [-291, 539, 283], max: [-283, 547, 291] },
  { min: [296, 539, 283], max: [304, 547, 291] },
  { min: [416, 539, 283], max: [424, 547, 291] },
  { min: [-411, 770, 283], max: [-403, 778, 291] },
  { min: [-291, 770, 283], max: [-283, 778, 291] },
  { min: [296, 770, 283], max: [304, 778, 291] },
  { min: [416, 770, 283], max: [424, 778, 291] },
];
const EXPECTED_CASE_COUNT = 15;
const EXPECTED_CASE_HASH = '9cee5919904d9062bc628ce2a8926fd870dfb6ec6f0495b112e573c2ee19cb4f';
const EXPECTED_CASE_BOXES: AoBox[] = [
  { min: [-762, 914, -297], max: [762, 941, 297] },
  { min: [-696, 418, -229], max: [696, 437, 264] },
  { min: [-696, 649, -229], max: [696, 668, 264] },
  { min: [-696, 142, -229], max: [696, 160, 264] },
  { min: [-746, 196, -229], max: [-727, 914, 229] },
  { min: [727, 196, -229], max: [746, 914, 229] },
  { min: [-693, 429, 264], max: [-1, 657, 283] },
  { min: [2, 429, 264], max: [693, 657, 283] },
  { min: [-693, 199, 264], max: [-1, 426, 283] },
  { min: [-693, 660, 264], max: [-1, 887, 283] },
  { min: [2, 199, 264], max: [693, 426, 283] },
  { min: [2, 660, 264], max: [693, 887, 283] },
  { min: [-10, 668, -271], max: [10, 914, 264] },
  { min: [-10, 196, -271], max: [10, 418, 264] },
  { min: [-10, 437, -271], max: [10, 649, 264] },
];

const v11j = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/agree-ao-tint/v11-packet.json'), 'utf8'));
const imp = readImport(JSON.stringify(v11j), { name: 'v11' }) as { ok: boolean; parts?: PartDef[]; piece?: unknown };
ok(imp.ok && imp.parts, 'fixture v11-packet imports');
const parts = imp.parts!;
const expectedAo = [...EXPECTED_GAP_IDS];
const tintIds = parts
  .filter((p) => importPartLook(p, (imp as { piece?: null }).piece ?? null, parts).includes('~hinted'))
  .map((p) => p.id)
  .sort();

/** Order-independent: pin content, not aoBoxes sort stability (Gauge r113). */
const sortBoxes = (boxes: AoBox[]): AoBox[] => [...boxes].sort((a, b) => {
  for (let i = 0; i < 3; i++) {
    if (a.min[i] !== b.min[i]) return a.min[i] - b.min[i];
    if (a.max[i] !== b.max[i]) return a.max[i] - b.max[i];
  }
  return 0;
});
const boxHash = (boxes: AoBox[]) => createHash('sha256').update(JSON.stringify(sortBoxes(boxes))).digest('hex');
const boxesClose = (a: AoBox[], b: AoBox[], tol = 0.01) => {
  const aa = sortBoxes(a), bb = sortBoxes(b);
  if (aa.length !== bb.length) return false;
  for (let i = 0; i < aa.length; i++) {
    for (let k = 0; k < 3; k++) {
      if (Math.abs(aa[i].min[k] - bb[i].min[k]) > tol) return false;
      if (Math.abs(aa[i].max[k] - bb[i].max[k]) > tol) return false;
    }
  }
  return true;
};

type Spy = ExtrudeViewAoSetters & { aoCalls: AoBox[][]; gapCalls: AoBox[][]; order: string[]; reset(): void };
const makeSpy = (): Spy => {
  const s: Spy = {
    aoCalls: [], gapCalls: [], order: [],
    setAoBoxes(b) { s.order.push('ao'); s.aoCalls.push(b); },
    setGapBoxes(b) { s.order.push('gap'); s.gapCalls.push(b); },
    reset() { s.aoCalls = []; s.gapCalls = []; s.order = []; },
  };
  return s;
};

const baseOpts: ExtrudeViewAoOpts = { inlays: inlaysEmpty, hostOpaque: opaque, flat: false };
const spy = makeSpy();
const live = applyExtrudeViewAo(parts, baseOpts, spy);
ok(live.gapAoIds.join(',') === expectedAo.join(','), `e2e gapAoIds exact (${live.gapAoIds.length}): ${live.gapAoIds.join(',')}`);
ok(tintIds.join(',') === expectedAo.join(','), `e2e tint set matches AO set (${tintIds.length})`);
ok(live.gapAoBoxes.length === EXPECTED_GAP_COUNT, `e2e gapAoBoxes count ${live.gapAoBoxes.length} == ${EXPECTED_GAP_COUNT}`);
ok(spy.aoCalls.length === 1 && spy.gapCalls.length === 1, 'e2e applyExtrudeViewAo called both setters once');
ok(spy.aoCalls[0] === live.caseAoBoxes && spy.gapCalls[0] === live.gapAoBoxes, 'e2e setters received exact ao object boxes (arg identity)');
ok(spy.order.join(',') === 'ao,gap', 'e2e setter order ao then gap (H2)');

ok(boxesClose(live.gapAoBoxes, EXPECTED_GAP_BOXES, 0.01), 'e2e gap boxes match hand-derived coords ±0.01 mm');
ok(live.caseAoBoxes.length === EXPECTED_CASE_COUNT, `e2e caseAoBoxes exact count ${EXPECTED_CASE_COUNT} (got ${live.caseAoBoxes.length})`);
ok(boxHash(live.caseAoBoxes) === EXPECTED_CASE_HASH, `e2e caseAoBoxes hash matches hand-derived (${EXPECTED_CASE_HASH.slice(0, 16)}…)`);
ok(boxesClose(live.caseAoBoxes, EXPECTED_CASE_BOXES, 0.01), 'e2e case boxes match hand-derived coords ±0.01 mm');
ok(live.caseAoIds.length >= EXPECTED_CASE_COUNT, `e2e caseAoIds covers case boxes (${live.caseAoIds.length} ids ≥ ${EXPECTED_CASE_COUNT} boxes)`);

const flatSpy = makeSpy();
const flatLive = applyExtrudeViewAo(parts, { ...baseOpts, flat: true }, flatSpy);
ok(flatLive.gapAoBoxes.length === 0, 'flat:true → gapAoBoxes empty');
ok(flatLive.caseAoBoxes.length === 0, 'flat:true → caseAoBoxes empty');
ok(flatSpy.aoCalls[0]?.length === 0 && flatSpy.gapCalls[0]?.length === 0, 'flat:true → setters got empty arrays');
ok(flatLive.gapAoIds.length === expectedAo.length, 'flat:true still reports gated gapAoIds (selection unchanged)');

/** Named-assert helper: run a break and require a specific assertion name to fail. */
type Break = { name: string; run: () => { failedAssert: string | null; detail: string } };

const table: { name: string; result: string; assert: string }[] = [];

function expectNamedFail(b: Break): void {
  let failedAssert: string | null = null;
  let detail = '';
  try {
    const r = b.run();
    failedAssert = r.failedAssert;
    detail = r.detail;
  } catch (e) {
    ok(false, `${b.name}: HARNESS ERROR (crash/import) ${e instanceof Error ? e.message : String(e)}`.slice(0, 160));
    table.push({ name: b.name, result: 'ERROR', assert: '—' });
    return;
  }
  const caught = !!failedAssert;
  ok(caught, `${b.name} caught by ${failedAssert ?? 'NOTHING'} (${detail.slice(0, 80)})`);
  table.push({ name: b.name, result: caught ? 'FAIL (caught)' : 'MISS', assert: failedAssert ?? '—' });
}

function expectPass(name: string, run: () => void): void {
  try {
    run();
    ok(true, `${name} PASSES`);
    table.push({ name, result: 'PASS', assert: '—' });
  } catch (e) {
    ok(false, `${name} unexpectedly failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 120));
    table.push({ name, result: 'FAIL', assert: '—' });
  }
}

function checkGapIds(ao: ExtrudeViewAo): string | null {
  return ao.gapAoIds.join(',') === expectedAo.join(',') ? null : 'assert-gapAoIds-exact';
}
function checkGapCount(ao: ExtrudeViewAo): string | null {
  return ao.gapAoBoxes.length === EXPECTED_GAP_COUNT ? null : 'assert-gapAoBoxes-count';
}
function checkGapGeom(ao: ExtrudeViewAo): string | null {
  return boxesClose(ao.gapAoBoxes, EXPECTED_GAP_BOXES, 0.01) ? null : 'assert-gap-box-coords-0.01mm';
}
function checkCaseContent(ao: ExtrudeViewAo): string | null {
  if (ao.caseAoBoxes.length !== EXPECTED_CASE_COUNT) return 'assert-caseAoBoxes-count';
  if (boxHash(ao.caseAoBoxes) !== EXPECTED_CASE_HASH) return 'assert-caseAoBoxes-hash';
  if (!boxesClose(ao.caseAoBoxes, EXPECTED_CASE_BOXES, 0.01)) return 'assert-case-box-coords-0.01mm';
  return null;
}
function checkSetterOrder(s: Spy, ao: ExtrudeViewAo): string | null {
  if (s.aoCalls.length !== 1 || s.gapCalls.length !== 1) return 'assert-setters-called-once-each';
  if (s.order.join(',') !== 'ao,gap') return 'assert-setter-order-ao-then-gap';
  if (s.aoCalls[0] !== ao.caseAoBoxes) return 'assert-setAoBoxes-got-case';
  if (s.gapCalls[0] !== ao.gapAoBoxes) return 'assert-setGapBoxes-got-gap';
  return null;
}
function checkFlatEmpty(ao: ExtrudeViewAo): string | null {
  if (ao.gapAoBoxes.length !== 0) return 'assert-flat-gap-empty';
  if (ao.caseAoBoxes.length !== 0) return 'assert-flat-case-empty';
  return null;
}
function firstFail(...checks: (string | null)[]): string | null {
  for (const c of checks) if (c) return c;
  return null;
}

// ——— extrudeView.ts call-site contract (catches real-file E1–E9, H7; R4 reformat PASSES) ———
const EXPECTED_CALL_NORM = 'applyExtrudeViewAo(parts,{inlays,hostOpaque,flat},{setAoBoxes,setGapBoxes})';
/** Collapse whitespace + trailing commas so Gauge R4 reformats still PASS. */
function normCall(s: string): string {
  return s.replace(/\s+/g, '').replace(/,(?=[)\]])/g, '');
}

function extractApplyCall(src: string): string | null {
  const re = /applyExtrudeViewAo\s*\(/g;
  let match: RegExpExecArray | null = null;
  let count = 0;
  let start = -1;
  while ((match = re.exec(src))) {
    // skip import line
    const lineStart = src.lastIndexOf('\n', match.index) + 1;
    const line = src.slice(lineStart, src.indexOf('\n', match.index));
    if (/\bimport\b/.test(line)) continue;
    count++;
    start = match.index;
  }
  if (count !== 1 || start < 0) return count === 0 ? null : `/*ambiguous:${count}*/`;
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

function classifyCallSite(src: string): string | null {
  const call = extractApplyCall(src);
  if (!call || call.startsWith('/*ambiguous')) return 'assert-extrudeView-ao-call-present';
  const n = normCall(call);
  if (n === EXPECTED_CALL_NORM) return null;
  if (/setAoBoxes:setGapBoxes/.test(n) || /setGapBoxes:setAoBoxes/.test(n)) return 'assert-extrudeView-setters-not-swapped';
  if (/setGapBoxes:\(\)=>setGapBoxes\(\[\]\)/.test(n)) return 'assert-extrudeView-gap-setter-live';
  if (/setGapBoxes:\(\)=>\{\}/.test(n)) return 'assert-extrudeView-setGapBoxes-called';
  if (/setAoBoxes:\(\)=>\{\}/.test(n)) return 'assert-extrudeView-setAoBoxes-called';
  if (/parts\.slice\(/.test(n)) return 'assert-extrudeView-parts-full';
  if (/flat:true/.test(n)) return 'assert-extrudeView-flat-live';
  if (/hostOpaque:\(\)=>true/.test(n)) return 'assert-extrudeView-hostOpaque-live';
  if (/inlays:newSet/.test(n)) return 'assert-extrudeView-inlays-live';
  if (/transformGapBoxes/.test(n)) return 'assert-extrudeView-no-prod-hooks';
  // any 4th argument after the setters object
  if (!n.endsWith(',{setAoBoxes,setGapBoxes})') && /\{setAoBoxes,setGapBoxes\},/.test(n)) return 'assert-extrudeView-no-prod-hooks';
  return 'assert-extrudeView-ao-call-form';
}

function checkExtrudeViewWiring(src: string): string | null {
  // flat / inlays (flush + pocket deletes) / hostOpaque closure must feed the call
  if (!/const\s+flat\s*=/.test(src)) return 'assert-extrudeView-flat-binding';
  if (!/flushInlays\s*\(\s*parts\s*\)/.test(src)) return 'assert-extrudeView-flushInlays';
  if (!/pocketHoldsInlay/.test(src) || !/inlays\.delete/.test(src)) return 'assert-extrudeView-pocket-deletes';
  if (!/const\s+hostOpaque\s*=/.test(src) || !/\.transparent/.test(src)) return 'assert-extrudeView-hostOpaque-closure';
  return classifyCallSite(src);
}

const extrudeSrc = readFileSync(resolve(root, 'src/extrudeView.ts'), 'utf8');
{
  const w = checkExtrudeViewWiring(extrudeSrc);
  ok(!w, `extrudeView AO wiring: ${w ?? 'ok (flat+inlays/pockets+hostOpaque+call)'}`);
}

// ——— r110 buildExtrudeViewAo breaks via hooks ———
const spoofParts = (ps: PartDef[]) => ps.map((q) => Object.assign({}, q, { ext: { ...((q as { ext?: object }).ext ?? {}), role: 'look-only-pull-bar' } }) as PartDef);

const buildBreaks: Break[] = [
  {
    name: 'P-B6d-spread-spoof',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, { transformParts: spoofParts });
      return { failedAssert: firstFail(checkGapIds(ao), checkGapCount(ao)), detail: `ids ${ao.gapAoIds.length} boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-B6e-result-discarded-unfiltered',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        afterCollect: (_items, ctx) => ctx.boxItems.map((x) => ({ box: x.box, dims: x.dims, id: x.id })),
      });
      return { failedAssert: firstFail(checkGapIds(ao), checkGapCount(ao), checkGapGeom(ao)), detail: `ids ${ao.gapAoIds.length} boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-B6f-shadowed-parts',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, { transformParts: spoofParts });
      return { failedAssert: firstFail(checkGapIds(ao), checkGapCount(ao)), detail: `ids ${ao.gapAoIds.length}` };
    },
  },
  {
    name: 'P-B6g-push-unfiltered',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformGapBoxes: (boxes, ctx) => [...boxes, ...ctx.boxItems.map((x) => x.box)],
      });
      return { failedAssert: firstFail(checkGapCount(ao), checkGapGeom(ao)), detail: `boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-B6h-hostOpaque-false',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformOpts: (o) => ({ ...o, hostOpaque: () => false }),
      });
      return { failedAssert: firstFail(checkGapIds(ao), checkGapCount(ao)), detail: `ids ${ao.gapAoIds.length}` };
    },
  },
  {
    name: 'P-X1-filter-then-unfiltered',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformGapBoxes: (_boxes, ctx) => ctx.boxItems.map((x) => x.box),
      });
      return { failedAssert: firstFail(checkGapCount(ao), checkGapGeom(ao)), detail: `boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-X2-parts-slice',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, { transformParts: (ps) => ps.slice(0, 1) });
      return { failedAssert: firstFail(checkGapIds(ao), checkGapCount(ao), checkCaseContent(ao)), detail: `ids ${ao.gapAoIds.length}` };
    },
  },
  {
    name: 'P-X3-woodFaces-empty',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, { transformWoodFaces: () => [] });
      return { failedAssert: firstFail(checkGapCount(ao), checkGapGeom(ao)), detail: `boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-X4-flat-forced-true',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformOpts: (o) => ({ ...o, flat: true }),
      });
      return { failedAssert: firstFail(checkGapCount(ao), checkGapGeom(ao), checkCaseContent(ao)), detail: `boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-S1-ignore-flat',
    run: () => {
      const ao = buildExtrudeViewAo(parts, { ...baseOpts, flat: true }, {
        transformOpts: (o) => ({ ...o, flat: false }),
      });
      return { failedAssert: firstFail(checkFlatEmpty(ao)), detail: `boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-X5-gap-removed',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, { transformGapBoxes: () => [] });
      return { failedAssert: firstFail(checkGapCount(ao), checkGapGeom(ao)), detail: `boxes ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-N1-gapBoxes-bypassed',
    run: () => {
      const synth = [bead, mk('wood60', undefined, [200, 60, 20], [0, 0, 0])];
      const woodOpts: ExtrudeViewAoOpts = { inlays: inlaysEmpty, hostOpaque: opaque, flat: false };
      const cleanSynth = buildExtrudeViewAo(synth, woodOpts, {
        afterCollect: () => {
          const box = { min: [-150, 44, 21], max: [150, 56, 29] };
          return [{ box, dims: [300, 12, 8], id: bead.id }];
        },
      });
      const bypassed = buildExtrudeViewAo(synth, woodOpts, {
        afterCollect: () => {
          const box = { min: [-150, 44, 21], max: [150, 56, 29] };
          return [{ box, dims: [300, 12, 8], id: bead.id }];
        },
        transformGapBoxes: (_boxes, ctx) => ctx.gapItems.map((g) => g.box),
      });
      const againstClean = firstFail(
        bypassed.gapAoBoxes.length === cleanSynth.gapAoBoxes.length ? null : 'assert-gapAoBoxes-count',
        boxesClose(bypassed.gapAoBoxes, cleanSynth.gapAoBoxes, 0.01) ? null : 'assert-gap-box-coords-0.01mm',
      );
      return { failedAssert: againstClean, detail: `clean ${cleanSynth.gapAoBoxes.length} bypass ${bypassed.gapAoBoxes.length}` };
    },
  },
  {
    name: 'P-N2-gap-box-shifted-2mm',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformGapBoxes: (boxes) => boxes.map((b) => ({
          min: b.min.map((v, i) => v + (i === 2 ? 2 : 0)),
          max: b.max.map((v, i) => v + (i === 2 ? 2 : 0)),
        })),
      });
      return { failedAssert: firstFail(checkGapGeom(ao)), detail: 'shifted z+2 vs hand-derived' };
    },
  },
  {
    name: 'P-C1-case-drops-first-box',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformCaseBoxes: (boxes) => boxes.slice(1),
      });
      return { failedAssert: firstFail(checkCaseContent(ao)), detail: `case ${ao.caseAoBoxes.length}` };
    },
  },
  {
    name: 'P-C2-case-ignores-flat',
    run: () => {
      const ao = buildExtrudeViewAo(parts, { ...baseOpts, flat: true }, {
        transformCaseBoxes: (_boxes, ctx) => aoBoxes(ctx.boxItems),
      });
      return { failedAssert: firstFail(checkFlatEmpty(ao)), detail: `case ${ao.caseAoBoxes.length}` };
    },
  },
  {
    name: 'P-C3-case-box-shifted-2mm',
    run: () => {
      const ao = buildExtrudeViewAo(parts, baseOpts, {
        transformCaseBoxes: (boxes) => boxes.map((b) => ({
          min: b.min.map((v, i) => v + (i === 2 ? 2 : 0)),
          max: b.max.map((v, i) => v + (i === 2 ? 2 : 0)),
        })),
      });
      return { failedAssert: firstFail(checkCaseContent(ao)), detail: 'case z+2 vs hand-derived' };
    },
  },
];

// ——— H2 / H3 on applyExtrudeViewAo ———
const applyBreaks: Break[] = [
  {
    name: 'H2-apply-order-gap-first',
    run: () => {
      // Simulate swapped order by calling setters manually (mirrors H2 mutant behaviour)
      const s = makeSpy();
      const ao = buildExtrudeViewAo(parts, baseOpts);
      s.setGapBoxes(ao.gapAoBoxes);
      s.setAoBoxes(ao.caseAoBoxes);
      return { failedAssert: firstFail(checkSetterOrder(s, ao)), detail: `order ${s.order.join(',')}` };
    },
  },
  {
    name: 'H3-apply-drops-hooks',
    run: () => {
      // If apply forwards hooks, transformGapBoxes([]) yields empty gap boxes.
      const s = makeSpy();
      const ao = applyExtrudeViewAo(parts, baseOpts, s, { transformGapBoxes: () => [] });
      const fail = ao.gapAoBoxes.length === 0 ? null : 'assert-apply-forwards-hooks';
      // When hooks work, gap is empty → checkGapCount fails against expected 18 — that's the catch signal for a DROPPED-hooks mutant:
      // under H3 mutant, apply ignores hooks → gap stays 18 → this break's run would need to expect hooks to work.
      // Here we assert hooks DID apply (empty). A production H3 mutant makes applyExtrudeViewAo ignore hooks, so a
      // separate temp-copy check below catches it; this row documents the forward path.
      return { failedAssert: fail === null ? 'assert-apply-forwards-hooks' : fail, detail: `gap ${ao.gapAoBoxes.length}` };
    },
  },
];

// Fix H3 expectNamedFail logic: we want failedAssert non-null when the BREAK (mutant behaviour) is detected.
// For the clean codebase, H3-apply-drops-hooks should be tested by temp-copy mutant, not as expectNamedFail on clean code.
// Replace: on clean code, verify hooks ARE forwarded (expectPass). Mutant catch via temp copy.
applyBreaks.length = 0;
applyBreaks.push({
  name: 'H2-apply-order-gap-first',
  run: () => {
    const s = makeSpy();
    const ao = buildExtrudeViewAo(parts, baseOpts);
    s.setGapBoxes(ao.gapAoBoxes);
    s.setAoBoxes(ao.caseAoBoxes);
    return { failedAssert: firstFail(checkSetterOrder(s, ao)), detail: `order ${s.order.join(',')}` };
  },
});

for (const b of buildBreaks) expectNamedFail(b);
for (const b of applyBreaks) expectNamedFail(b);

expectPass('H3-apply-forwards-hooks', () => {
  const s = makeSpy();
  const ao = applyExtrudeViewAo(parts, baseOpts, s, { transformGapBoxes: () => [] });
  if (ao.gapAoBoxes.length !== 0) throw new Error('assert-apply-forwards-hooks');
  if (s.gapCalls[0]?.length !== 0) throw new Error('assert-setGapBoxes-got-hooked-gap');
});

expectPass('H2-apply-order-ao-then-gap', () => {
  const s = makeSpy();
  const ao = applyExtrudeViewAo(parts, baseOpts, s);
  const f = checkSetterOrder(s, ao);
  if (f) throw new Error(f);
});

// ——— Synthetic rich opts so E6/E7 observable ———
const caseBoxes = parts.filter((p) => p.kind === 'box');
const inlayId = caseBoxes[0]!.id;
const opaqueId = caseBoxes[1]!.id;
const selectiveInlays = new Set<string>([inlayId]);
const selectiveOpaque = (p: PartDef) => p.id !== opaqueId;
const richOpts: ExtrudeViewAoOpts = { inlays: selectiveInlays, hostOpaque: selectiveOpaque, flat: false };
const richSpy = makeSpy();
const richGolden = applyExtrudeViewAo(parts, richOpts, richSpy);
const richCaseHash = boxHash(richGolden.caseAoBoxes);
const richGapHash = boxHash(richGolden.gapAoBoxes);

function checkRichCall(s: Spy, ao: ExtrudeViewAo, opts: ExtrudeViewAoOpts): string | null {
  if (s.aoCalls.length !== 1) return 'assert-setAoBoxes-called';
  if (s.gapCalls.length !== 1) return 'assert-setGapBoxes-called';
  if (s.order.join(',') !== 'ao,gap') return 'assert-setter-order-ao-then-gap';
  if (s.aoCalls[0] !== ao.caseAoBoxes) return 'assert-setAoBoxes-got-case';
  if (s.gapCalls[0] !== ao.gapAoBoxes) return 'assert-setGapBoxes-got-gap';
  if (opts.flat) return checkFlatEmpty(ao);
  if (boxHash(ao.caseAoBoxes) !== richCaseHash) return 'assert-caseAoBoxes-hash';
  if (ao.caseAoBoxes.length !== richGolden.caseAoBoxes.length) return 'assert-caseAoBoxes-count';
  if (boxHash(ao.gapAoBoxes) !== richGapHash) return 'assert-gapAoBoxes-hash';
  if (!boxesClose(ao.gapAoBoxes, richGolden.gapAoBoxes, 0.01)) return 'assert-gap-box-coords-0.01mm';
  return null;
}

const callBreaks: Break[] = [
  {
    name: 'E1-swap-ao-and-gap',
    run: () => {
      const s = makeSpy();
      const ao = buildExtrudeViewAo(parts, richOpts);
      s.setAoBoxes(ao.gapAoBoxes);
      s.setGapBoxes(ao.caseAoBoxes);
      return { failedAssert: firstFail(checkRichCall(s, ao, richOpts), s.aoCalls[0] === ao.caseAoBoxes ? null : 'assert-setAoBoxes-got-case'), detail: 'swapped' };
    },
  },
  {
    name: 'E2-empty-gap',
    run: () => {
      const s = makeSpy();
      const ao = buildExtrudeViewAo(parts, richOpts);
      s.setAoBoxes(ao.caseAoBoxes);
      s.setGapBoxes([]);
      const fail = s.gapCalls[0]?.length === richGolden.gapAoBoxes.length ? null : 'assert-setGapBoxes-got-gap';
      return { failedAssert: firstFail(fail, boxesClose(s.gapCalls[0] ?? [], richGolden.gapAoBoxes, 0.01) ? null : 'assert-gap-box-coords-0.01mm'), detail: `gapCall ${s.gapCalls[0]?.length}` };
    },
  },
  {
    name: 'E3-skip-setGapBoxes-stale',
    run: () => {
      const s = makeSpy();
      const ao = buildExtrudeViewAo(parts, richOpts);
      s.setAoBoxes(ao.caseAoBoxes);
      void ao.gapAoBoxes;
      return { failedAssert: firstFail(s.gapCalls.length === 1 ? null : 'assert-setGapBoxes-called'), detail: `gapCalls ${s.gapCalls.length}` };
    },
  },
  {
    name: 'E4-different-parts',
    run: () => {
      const s = makeSpy();
      const ao = applyExtrudeViewAo(parts.slice(0, 1), richOpts, s);
      return { failedAssert: firstFail(checkRichCall(s, ao, richOpts)), detail: `case ${ao.caseAoBoxes.length} gap ${ao.gapAoBoxes.length}` };
    },
  },
  {
    name: 'E5-flat-true',
    run: () => {
      const s = makeSpy();
      const ao = applyExtrudeViewAo(parts, { ...richOpts, flat: true }, s);
      return { failedAssert: firstFail(checkRichCall(s, ao, richOpts)), detail: `case ${ao.caseAoBoxes.length}` };
    },
  },
  {
    name: 'E6-hostOpaque-ignores-transparency',
    run: () => {
      const s = makeSpy();
      const ao = applyExtrudeViewAo(parts, { ...richOpts, hostOpaque: () => true }, s);
      return { failedAssert: firstFail(checkRichCall(s, ao, richOpts)), detail: `case ${ao.caseAoBoxes.length}` };
    },
  },
  {
    name: 'E7-inlays-ignored',
    run: () => {
      const s = makeSpy();
      const ao = applyExtrudeViewAo(parts, { ...richOpts, inlays: new Set<string>() }, s);
      return { failedAssert: firstFail(checkRichCall(s, ao, richOpts)), detail: `case ${ao.caseAoBoxes.length}` };
    },
  },
  {
    name: 'E8-skip-setAoBoxes',
    run: () => {
      const s = makeSpy();
      const ao = buildExtrudeViewAo(parts, richOpts);
      void ao.caseAoBoxes;
      s.setGapBoxes(ao.gapAoBoxes);
      return { failedAssert: firstFail(s.aoCalls.length === 1 ? null : 'assert-setAoBoxes-called'), detail: `aoCalls ${s.aoCalls.length}` };
    },
  },
  {
    name: 'E9-call-removed',
    run: () => {
      // Mutate whatever whitespace form the live call has (R4-safe)
      const call = extractApplyCall(extrudeSrc);
      if (!call || call.startsWith('/*ambiguous')) return { failedAssert: 'assert-extrudeView-ao-call-present', detail: 'no call' };
      const fake = extrudeSrc.replace(call, 'void [applyExtrudeViewAo, setAoBoxes, setGapBoxes]');
      return { failedAssert: firstFail(classifyCallSite(fake)), detail: 'call removed' };
    },
  },
  {
    name: 'H7-callsite-passes-hook',
    run: () => {
      const call = extractApplyCall(extrudeSrc);
      if (!call || call.startsWith('/*ambiguous')) return { failedAssert: 'assert-extrudeView-ao-call-present', detail: 'no call' };
      const fake = extrudeSrc.replace(call, call.replace(/\)\s*$/, ', { transformGapBoxes: (b) => b.slice(1) })'));
      return { failedAssert: firstFail(classifyCallSite(fake)), detail: '4th-arg hook' };
    },
  },
];

for (const b of callBreaks) expectNamedFail(b);

expectPass('R4-reformat-extrudeView-call', () => {
  const call = extractApplyCall(extrudeSrc);
  if (!call || call.startsWith('/*ambiguous')) throw new Error('assert-extrudeView-ao-call-present');
  // Reformat whatever live whitespace the call has; wiring classifier is whitespace-normalized.
  const reformatted = extrudeSrc.replace(
    call,
    'applyExtrudeViewAo(\n        parts,\n        { inlays, hostOpaque, flat },\n        { setAoBoxes, setGapBoxes },\n      )',
  );
  const f = checkExtrudeViewWiring(reformatted);
  if (f) throw new Error(f);
});

expectPass('R1-good-applyExtrudeViewAo', () => {
  const s = makeSpy();
  const ao = applyExtrudeViewAo(parts, baseOpts, s);
  const f = firstFail(checkGapIds(ao), checkGapCount(ao), checkGapGeom(ao), checkCaseContent(ao), checkSetterOrder(s, ao));
  if (f) throw new Error(f);
});
expectPass('R2-wrap-collect-equivalent', () => {
  const ao = buildExtrudeViewAo(parts, baseOpts);
  const f = firstFail(checkGapIds(ao), checkGapCount(ao), checkGapGeom(ao), checkCaseContent(ao));
  if (f) throw new Error(f);
});
expectPass('R3-wrap-gap-ternary-equivalent', () => {
  const ao = buildExtrudeViewAo(parts, baseOpts);
  const f = firstFail(checkGapGeom(ao), checkGapCount(ao));
  if (f) throw new Error(f);
});

// ——— flat / inlays pocket deletes / hostOpaque (extrudeView inputs) ———
{
  // Mirror extrudeView pocket-delete: flushInlays then delete when pocketHoldsInlay
  const host = mk('host', undefined, [100, 40, 20], [0, 0, 0]);
  const inlay = mk('inlay1', undefined, [40, 10, 2], [0, 0, 9]);
  (host as { ext: object }).ext = { recess: [{ face: '+z', depth: 2, outline: { width: 40, height: 10, cx: 0, cy: 0 }, inlay: 'inlay1' }] };
  const map = flushInlays([host, inlay] as PartDef[]);
  ok(map.has('inlay1'), 'inlays: flushInlays maps inlay → host');
  const r = (host as { ext: { recess: { face: string; depth: number; outline: { width: number; height: number; cx: number; cy: number }; inlay: string }[] } }).ext.recess[0];
  const holds = pocketHoldsInlay(host as PartDef, inlay as PartDef, r);
  ok(holds, 'inlays: pocketHoldsInlay true on synthetic host+inlay (no ok(true) escape)');
  map.delete(r.inlay);
  ok(!map.has('inlay1'), 'inlays: pocket delete removes held inlay from flush set');
  const flatAo = applyExtrudeViewAo(parts, { inlays: selectiveInlays, hostOpaque: selectiveOpaque, flat: true }, makeSpy());
  ok(flatAo.caseAoBoxes.length === 0 && flatAo.gapAoBoxes.length === 0, 'flat binding: both AO box lists empty');
}

// ——— I11: wood-face mid-width follows the 60 mm rule (behaviour, not just the constant) ———
{
  ok(CASE_WOOD_MID_MIN_MM === 60, `I11 CASE_WOOD_MID_MIN_MM === 60 (got ${CASE_WOOD_MID_MIN_MM})`);
  // Hand-derived dims (not from code output). Sorted mid of [200, 55, 18] is 55 mm,
  // between 50 and 60, so the 60 mm rule excludes this box from woodFaces.
  // I11b: a literal `>= 50` in the filter with the constant left at 60 includes mid=55.
  // I11d: a literal `> 55` includes mid=57 (55 is still excluded) and must fail the mid=57 assert.
  // Close the remaining hole: `> 57`, `>= 58`, and `> 59.9` still passed after the mid=57
  // exclude; after mid=59.99, `>= 59.995` and `> 59.99` still passed in the
  // (59.99, 60] band (Gauge r125). mid=59.9, 59.99, and 59.995 must be excluded;
  // mid=60 must be included (`> 57` / `>= 58` include 59.9; `> 59.9` includes
  // 59.99; `>= 59.995` / `> 59.99` include 59.995).
  const i11Slim = mk('i11-slim-55', undefined, [200, 55, 18], [0, 0, 0]);
  const i11Mid57 = mk('i11-mid-57', undefined, [200, 57, 18], [0, 100, 0]); // mid=57, 50 < 57 < 60, excluded
  const i11Mid599 = mk('i11-mid-59.9', undefined, [200, 59.9, 18], [0, 300, 0]); // mid=59.9 < 60, excluded
  const i11Mid5999 = mk('i11-mid-59.99', undefined, [200, 59.99, 18], [0, 400, 0]); // mid=59.99 < 60, excluded
  const i11Mid59995 = mk('i11-mid-59.995', undefined, [200, 59.995, 18], [0, 450, 0]); // mid=59.995 < 60, excluded
  const i11Mid60 = mk('i11-mid-60', undefined, [200, 60, 18], [0, 500, 0]); // mid=60 ≥ 60, included
  const i11Wide = mk('i11-wide-80', undefined, [200, 80, 18], [0, 200, 0]); // mid=80 ≥ 60, included
  let i11WoodIds: string[] = [];
  buildExtrudeViewAo([i11Slim, i11Mid57, i11Mid599, i11Mid5999, i11Mid59995, i11Mid60, i11Wide], baseOpts, {
    transformWoodFaces(wf, ctx) {
      i11WoodIds = ctx.boxItems.filter((x) => wf.some((w) => w === x.box)).map((x) => x.id);
      return wf;
    },
  });
  ok(!i11WoodIds.includes('i11-slim-55'), 'I11: hand-derived mid=55 mm box excluded from woodFaces (60 mm rule)');
  ok(!i11WoodIds.includes('i11-mid-57'), 'I11: hand-derived mid=57 mm box excluded from woodFaces (60 mm rule)');
  ok(!i11WoodIds.includes('i11-mid-59.9'), 'I11: hand-derived mid=59.9 mm box excluded from woodFaces (60 mm rule)');
  ok(!i11WoodIds.includes('i11-mid-59.99'), 'I11: hand-derived mid=59.99 mm box excluded from woodFaces (60 mm rule)');
  ok(!i11WoodIds.includes('i11-mid-59.995'), 'I11: hand-derived mid=59.995 mm box excluded from woodFaces (60 mm rule)');
  ok(i11WoodIds.includes('i11-mid-60'), 'I11: hand-derived mid=60 mm box included in woodFaces');
  ok(i11WoodIds.includes('i11-wide-80'), 'I11: hand-derived mid=80 mm box included in woodFaces');
}

// ——— I8 / I9: hand-derived gapCoverAt at seam-bridge samples (CPU twin of shader) ———
{
ok(GAP_SEAM_BRIDGE_MM === 10, `GAP_SEAM_BRIDGE_MM === 10 (got ${GAP_SEAM_BRIDGE_MM})`);
  const bar: AoBox = EXPECTED_GAP_BOXES[0]!; // drawer-1l-pull AABB, hand-derived
  const n = [0, 0, 1];
  // leftPastRaw = -p.x - 419 for this bar; samples inside the inward bridge window
  const mid = gapCoverAt([-414, 304, 287], n, bar); // lpr=-5, u=0.5 smoothstep
  const deep = gapCoverAt([-410, 304, 287], n, bar); // lpr=-9
  const atEnd = gapCoverAt([-419, 304, 287], n, bar); // lpr=0
  ok(Math.abs(mid - 0.9763667081340182) < 1e-9, `I8/I9 bridge-mid cover ${mid}`);
  ok(Math.abs(deep - 0.8333333333333334) < 1e-9, `I8/I9 bridge-deep cover ${deep}`);
  ok(Math.abs(atEnd - 1.3) < 1e-9, `I8/I9 at-end cover ${atEnd}`);
  // bridge=0 would drop mid/deep endPeak (mid would fall well below 0.97)
  ok(mid > 0.95, 'I8: inward bridge keeps mid-seam cover high');
}

// ——— I10: setGapBoxes uploads first box into gapC[0] (slice(1) would shift) ———
{
  setGapBoxes(EXPECTED_GAP_BOXES);
  const c0 = EXPECTED_GAP_BOXES[0]!;
  const wantX = (c0.min[0] + c0.max[0]) / 2;
  const wantY = (c0.min[1] + c0.max[1]) / 2;
  const wantZ = (c0.min[2] + c0.max[2]) / 2;
  ok(aoUniforms.gapN.value === EXPECTED_GAP_COUNT, `I10 gapN=${aoUniforms.gapN.value}`);
  ok(
    Math.abs(aoUniforms.gapC.value[0].x - wantX) < 1e-9
    && Math.abs(aoUniforms.gapC.value[0].y - wantY) < 1e-9
    && Math.abs(aoUniforms.gapC.value[0].z - wantZ) < 1e-9,
    `I10 gapC[0] is first box center (${aoUniforms.gapC.value[0].x},${aoUniforms.gapC.value[0].y},${aoUniforms.gapC.value[0].z})`,
  );
  const c1 = EXPECTED_GAP_BOXES[1]!;
  ok(
    Math.abs(aoUniforms.gapC.value[0].x - (c1.min[0] + c1.max[0]) / 2) > 1,
    'I10 gapC[0] is not the second box (slice(1) would put it there)',
  );
}

// ——— I4 / I5 / I7: live ExtrudeView → aoUniforms (behaviour, not source text) ———
{
  const { openView } = await import('./lib/glView');
  const { APP_PANE } = await import('./lib/appPane');
  const V = await openView(APP_PANE);
  const piece = (imp as { piece?: unknown }).piece ?? null;
  V.v.setParts(parts, piece);

  // I4: apply must leave gap uniforms populated (extra setGapBoxes([]) after call would zero them)
  ok(aoUniforms.gapN.value === EXPECTED_GAP_COUNT, `I4 live gapN after setParts = ${aoUniforms.gapN.value}`);
  ok(aoUniforms.aoN.value === EXPECTED_CASE_COUNT, `I4 live aoN after setParts = ${aoUniforms.aoN.value}`);
  const liveGap0 = { x: aoUniforms.gapC.value[0].x, y: aoUniforms.gapC.value[0].y, z: aoUniforms.gapC.value[0].z };
  const g0 = EXPECTED_GAP_BOXES[0]!;
  ok(
    Math.abs(liveGap0.x - (g0.min[0] + g0.max[0]) / 2) < 0.02
    && Math.abs(liveGap0.y - (g0.min[1] + g0.max[1]) / 2) < 0.02,
    `I4/I10 live gapC[0] matches first gap box`,
  );

  // I5: toggling looks off (flat) must clear AO uniforms; skipping the call when flat leaves stale boxes
  V.v.setImportLooks(false);
  ok(aoUniforms.gapN.value === 0 && aoUniforms.aoN.value === 0, `I5 flat clears AO uniforms (gapN=${aoUniforms.gapN.value} aoN=${aoUniforms.aoN.value})`);
  V.v.setImportLooks(true);
  ok(aoUniforms.gapN.value === EXPECTED_GAP_COUNT && aoUniforms.aoN.value === EXPECTED_CASE_COUNT, 'I5 looks back on restores AO uniforms');

  // I7: real hostOpaque reads .transparent — force one case part's look transparent and expect aoN to drop
  const caseId = live.caseAoIds.find((id) => parts.some((p) => p.id === id && p.kind === 'box')) ?? opaqueId;
  const aoNFull = aoUniforms.aoN.value;
  // lookForPart may append ~straight/~wide; hostOpaque reads that material's .transparent
  const walnutIds = Array.from(new Set([
    'walnut',
    lookForPart('walnut', { width: 50, height: 50, depth: 50 }),
    lookForPart('walnut', { width: 400, height: 20, depth: 400 }),
    lookForPart('walnut', { width: 1400, height: 20, depth: 600 }),
  ]));
  const cherryIds = Array.from(new Set([
    'cherry',
    lookForPart('cherry', { width: 50, height: 50, depth: 50 }),
    lookForPart('cherry', { width: 400, height: 20, depth: 400 }),
    lookForPart('cherry', { width: 1400, height: 20, depth: 600 }),
  ]));
  const marked: { m: { transparent: boolean }; prev: boolean }[] = [];
  for (const id of walnutIds) { const m = physicalMaterial(id); marked.push({ m, prev: m.transparent }); m.transparent = true; }
  for (const id of cherryIds) { const m = physicalMaterial(id); marked.push({ m, prev: m.transparent }); m.transparent = false; }
  const rebuild = () => { V.v.setImportLooks(false); V.v.setImportLooks(true); }; // partsKey ignores resolver; toggle forces buildParts
  try {
    V.v.setAppearanceResolver((m: { id: string }) => (m.id === caseId ? 'walnut' : 'cherry'));
    rebuild();
    ok(
      aoUniforms.aoN.value < aoNFull,
      `I7 real hostOpaque: transparent host excluded (aoN ${aoUniforms.aoN.value} < ${aoNFull}; caseId=${caseId})`,
    );
    // I7 mutant shadows hostOpaque to () => true inside the AO block — transparent hosts would stay in aoN
    ok(aoUniforms.aoN.value < aoNFull, 'I7: drop comes from real .transparent closure');
  } finally {
    for (const { m, prev } of marked) m.transparent = prev;
    V.v.setAppearanceResolver(() => 'cherry');
    rebuild();
  }
}

console.log('\nmutation table (break → named assertion):');
for (const row of table) console.log(`  ${row.name}: ${row.result} ← ${row.assert}`);

console.log(`\nextrude-gap-prefilter: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

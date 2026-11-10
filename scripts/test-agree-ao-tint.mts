/** AO and tint agree via isSupportedPullBar (Gauge r105 — 27 probe setups from fixtures) */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readImport } from '../src/importFormat';
import { partsBox } from '../src/parts3d';
import { gapBoxes } from '../src/render/liteAO';
import { importPartLook, isSupportedPullBar } from '../src/partLook';
import type { PartDef, PieceState } from '../src/importFormat/types';

let fails = 0, passes = 0, agreeN = 0, disagreeN = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };

const P = resolve(dirname(fileURLToPath(import.meta.url)), '../tests/fixtures/agree-ao-tint');
const v11j = JSON.parse(readFileSync(`${P}/v11-packet.json`, 'utf8'));
const gap8j = JSON.parse(readFileSync(`${P}/v10-gap8.json`, 'utf8'));


function evalPiece(j: any, targets: string[]) {
  const r = readImport(JSON.stringify(j), { name: 'x' }) as any;
  if (!r.ok) return { err: r.errors?.slice(0, 2) };
  const parts = r.parts as PartDef[];
  const piece = (r.piece ?? null) as PieceState | null;
  const woods = parts.filter((p) => p.kind === 'box').map((p) => {
    const b = partsBox([p]); const dims = [p.dimensions.width, p.dimensions.height, p.dimensions.depth];
    return { box: { min: b.min.toArray() as number[], max: b.max.toArray() as number[] }, dims };
  }).filter((x) => [...x.dims].sort((a, b) => a - b)[1] >= 60).map((x) => x.box);
  const supported = parts.filter((p) => isSupportedPullBar(p, parts));
  const items = supported.map((p) => {
    const b = partsBox([p]);
    const box = { min: b.min.toArray() as number[], max: b.max.toArray() as number[] };
    return { id: p.id, box };
  });
  const kept = gapBoxes(items, woods);
  const res: Record<string, any> = {};
  for (const id of targets) {
    const p = parts.find((q) => q.id === id);
    if (!p) { res[id] = 'missing'; continue; }
    const look = importPartLook(p, piece, parts);
    const tint = look.includes('~hinted');
    const gate = isSupportedPullBar(p, parts);
    const it = items.find((x) => x.id === id);
    const ao = !!it && kept.includes(it.box);
    res[id] = { role: p.ext?.role ?? null, gate, tint, ao, look };
  }
  return res;
}

const front = v11j.parts.find((p: any) => p.id === 'drawer-1l-front');
const fx = front.transform.position.x, fy = front.transform.position.y, FZ = 283;
const RO = (j: any, id: string, role?: string) => { if (!role) return; j.tcf.parts[id] = { role, assembly: 'piece', slot: 'hardware', precision: 'estimated' }; };
const box = (j: any, id: string, d: number[], c: number[], role?: string) => {
  j.parts.push({ id, name: id, kind: 'box', materialId: 'hardware', dimensions: { width: d[0], height: d[1], depth: d[2] }, transform: { position: { x: c[0], y: c[1], z: c[2] }, rotation: { x: 0, y: 0, z: 0 } } });
  RO(j, id, role);
};
const end = (len: number) => len / 2 - 4; const PZ = FZ + 4;
function barScene(o: { id: string; len: number; role?: string; postRole?: string; posts: number[][] }) {
  const j = structuredClone(v11j); const y = fy + 70;
  box(j, o.id, [o.len, 12, 12], [fx, y, FZ + 8 + 6], o.role);
  o.posts.forEach((pc, i) => box(j, `${o.id}-post-${'abcd'[i]}`, pc.length > 3 ? [pc[3], pc[4], pc[5]] : [8, 8, 8], [fx + pc[0], y + pc[1], pc[2]], o.postRole));
  return evalPiece(j, [o.id, ...o.posts.map((_, i) => `${o.id}-post-${'abcd'[i]}`)]);
}

/** primary target id → expected {gate,tint,ao}. AO must not drop when gate/tint say pull (Gauge r105). */
const EXPECT: Record<string, { id: string; gate: boolean; tint: boolean; ao: boolean }> = {
  'v11 1l baseline (pull roles)': { id: 'drawer-1l-pull', gate: true, tint: true, ao: true },
  'v10-gap8 1l baseline (bar role top, real packet)': { id: 'drawer-1l-pull', gate: true, tint: true, ao: true },
  'v11 1l roles stripped (bar+posts roleless)': { id: 'drawer-1l-pull', gate: false, tint: false, ao: false },
  'v11 1l bar role top, posts keep post role': { id: 'drawer-1l-pull', gate: true, tint: true, ao: true },
  'v11 1l bar+posts role top': { id: 'drawer-1l-pull', gate: true, tint: true, ao: true },
  'towel bar 200 roleless, 2 touching end posts': { id: 'towel-bar', gate: false, tint: false, ao: false },
  'foot rail 140 roleless, 2 touching end posts': { id: 'foot-rail', gate: false, tint: false, ao: false },
  'towel bar 200 role top, 2 touching end posts': { id: 'towel-bar', gate: true, tint: true, ao: true },
  'foot rail 140 role top, 2 touching end posts': { id: 'foot-rail', gate: true, tint: true, ao: true },
  'towel bar 200 role top, posts 2 m away': { id: 'tb2m', gate: false, tint: false, ao: false },
  'towel bar 200 roleless, posts 2 m away': { id: 'tb2mn', gate: false, tint: false, ao: false },
  'role top 140, posts 0.5 mm short of bar back (z gap)': { id: 'zg05', gate: true, tint: true, ao: true },
  'role top 140, posts 1.5 mm short of bar back (z gap)': { id: 'zg15', gate: false, tint: false, ao: false },
  'role top 140, posts 0.5 mm beyond bar ends (x gap)': { id: 'xg05', gate: true, tint: true, ao: true },
  'role top 140, posts 1.5 mm beyond bar ends (x gap)': { id: 'xg15', gate: false, tint: false, ao: false },
  'role top 140, 2 posts touching mid-bar only': { id: 'mid', gate: false, tint: false, ao: false },
  'role top 140, 2 posts at one end only': { id: 'oneend', gate: false, tint: false, ao: false },
  'role top 140, single end post': { id: 'single', gate: false, tint: false, ao: false },
  'role top 140, no posts': { id: 'noposts', gate: false, tint: false, ao: false },
  'roleless 140, no posts (small steel bar)': { id: 'nrbar', gate: false, tint: false, ao: false },
  'pull-role 200, no posts': { id: 'pr200', gate: true, tint: true, ao: true },
  'moulding role 145, no posts': { id: 'm145', gate: false, tint: false, ao: false },
  'towel-bar role 200 + towel-bar-post role posts': { id: 'tbr', gate: false, tint: false, ao: false },
  'renamed handle-1l (v11, ids renamed, roles lost)': { id: 'handle-1l', gate: false, tint: false, ao: false },
  'earlier: roleless moulding 145, 5 mm air': { id: 'em145', gate: false, tint: false, ao: false },
  'earlier: roleless bead 140, 2 mm air': { id: 'eb140', gate: false, tint: false, ao: false },
  'earlier: vertical bar 12x144x20, 8 mm air': { id: 'evbar', gate: false, tint: false, ao: false },
};

const S: Record<string, any> = {};
S['v11 1l baseline (pull roles)'] = evalPiece(structuredClone(v11j), ['drawer-1l-pull', 'drawer-1l-pull-post-a', 'drawer-1l-pull-post-b']);
S['v10-gap8 1l baseline (bar role top, real packet)'] = evalPiece(structuredClone(gap8j), ['drawer-1l-pull', 'drawer-1l-pull-post-a', 'drawer-1l-pull-post-b']);
S['v11 1l roles stripped (bar+posts roleless)'] = (() => { const j = structuredClone(v11j); for (const k of Object.keys(j.tcf.parts)) if (/drawer-1l-pull/.test(k)) delete j.tcf.parts[k].role; return evalPiece(j, ['drawer-1l-pull', 'drawer-1l-pull-post-a', 'drawer-1l-pull-post-b']); })();
S['v11 1l bar role top, posts keep post role'] = (() => { const j = structuredClone(v11j); j.tcf.parts['drawer-1l-pull'].role = 'top'; return evalPiece(j, ['drawer-1l-pull', 'drawer-1l-pull-post-a', 'drawer-1l-pull-post-b']); })();
S['v11 1l bar+posts role top'] = (() => { const j = structuredClone(v11j); for (const k of Object.keys(j.tcf.parts)) if (/drawer-1l-pull/.test(k)) j.tcf.parts[k].role = 'top'; return evalPiece(j, ['drawer-1l-pull', 'drawer-1l-pull-post-a', 'drawer-1l-pull-post-b']); })();
for (const [nm, role] of [['roleless', undefined], ['role top', 'top']] as const) {
  S[`towel bar 200 ${nm}, 2 touching end posts`] = barScene({ id: 'towel-bar', len: 200, role, posts: [[-end(200), 0, PZ], [end(200), 0, PZ]] });
  S[`foot rail 140 ${nm}, 2 touching end posts`] = barScene({ id: 'foot-rail', len: 140, role, posts: [[-end(140), 0, PZ], [end(140), 0, PZ]] });
}
S['towel bar 200 role top, posts 2 m away'] = barScene({ id: 'tb2m', len: 200, role: 'top', posts: [[-2000, 0, PZ], [2000, 0, PZ]] });
S['towel bar 200 roleless, posts 2 m away'] = barScene({ id: 'tb2mn', len: 200, posts: [[-2000, 0, PZ], [2000, 0, PZ]] });
S['role top 140, posts 0.5 mm short of bar back (z gap)'] = barScene({ id: 'zg05', len: 140, role: 'top', posts: [[-end(140), 0, FZ + 3.75, 8, 8, 7.5], [end(140), 0, FZ + 3.75, 8, 8, 7.5]] });
S['role top 140, posts 1.5 mm short of bar back (z gap)'] = barScene({ id: 'zg15', len: 140, role: 'top', posts: [[-end(140), 0, FZ + 3.25, 8, 8, 6.5], [end(140), 0, FZ + 3.25, 8, 8, 6.5]] });
S['role top 140, posts 0.5 mm beyond bar ends (x gap)'] = barScene({ id: 'xg05', len: 140, role: 'top', posts: [[-(70 + 0.5 + 4), 0, PZ + 6], [70 + 0.5 + 4, 0, PZ + 6]] });
S['role top 140, posts 1.5 mm beyond bar ends (x gap)'] = barScene({ id: 'xg15', len: 140, role: 'top', posts: [[-(70 + 1.5 + 4), 0, PZ + 6], [70 + 1.5 + 4, 0, PZ + 6]] });
S['role top 140, 2 posts touching mid-bar only'] = barScene({ id: 'mid', len: 140, role: 'top', posts: [[-6, 0, PZ], [6, 0, PZ]] });
S['role top 140, 2 posts at one end only'] = barScene({ id: 'oneend', len: 140, role: 'top', posts: [[-end(140), 0, PZ], [-end(140) + 9, 0, PZ]] });
S['role top 140, single end post'] = barScene({ id: 'single', len: 140, role: 'top', posts: [[-end(140), 0, PZ]] });
S['role top 140, no posts'] = barScene({ id: 'noposts', len: 140, role: 'top', posts: [] });
S['roleless 140, no posts (small steel bar)'] = barScene({ id: 'nrbar', len: 140, posts: [] });
S['pull-role 200, no posts'] = barScene({ id: 'pr200', len: 200, role: 'look-only-pull-bar', posts: [] });
S['moulding role 145, no posts'] = barScene({ id: 'm145', len: 145, role: 'moulding', posts: [] });
S['towel-bar role 200 + towel-bar-post role posts'] = barScene({ id: 'tbr', len: 200, role: 'towel-bar', postRole: 'towel-bar-post', posts: [[-end(200), 0, PZ], [end(200), 0, PZ]] });
S['renamed handle-1l (v11, ids renamed, roles lost)'] = (() => {
  const j = structuredClone(v11j);
  for (const p of j.parts) if (/drawer-1l-pull/.test(p.id)) { p.id = p.id.replace('drawer-1l-pull', 'handle-1l'); p.name = 'Handle'; delete p.bind; }
  return evalPiece(j, ['handle-1l', 'handle-1l-post-a', 'handle-1l-post-b']);
})();
S['earlier: roleless moulding 145, 5 mm air'] = (() => {
  const j = structuredClone(v11j); box(j, 'em145', [145, 12, 8], [fx, fy + 55, FZ + 5 + 4]); return evalPiece(j, ['em145']);
})();
S['earlier: roleless bead 140, 2 mm air'] = (() => {
  const j = structuredClone(v11j); box(j, 'eb140', [140, 10, 6], [fx, fy - 50, FZ + 2 + 3]); return evalPiece(j, ['eb140']);
})();
S['earlier: vertical bar 12x144x20, 8 mm air'] = (() => {
  const j = structuredClone(v11j); box(j, 'evbar', [12, 144, 20], [fx + 200, fy, FZ + 8 + 10]); return evalPiece(j, ['evbar']);
})();

const decisions: string[] = [];
for (const [name, v] of Object.entries(S)) {
  if ((v as any).err) { ok(false, `${name}: err ${JSON.stringify((v as any).err)}`); continue; }
  const exp = EXPECT[name];
  let sceneOk = true;
  const rows: string[] = [];
  for (const [id, r] of Object.entries(v as any)) {
    if (r === 'missing') { rows.push(`${id}=missing`); sceneOk = false; continue; }
    const a = r as any;
    // always: gate === tint; AO never without gate
    if (a.gate !== a.tint || (a.ao && !a.gate)) sceneOk = false;
    rows.push(`${id} role=${a.role ?? '-'} gate=${a.gate ? 'Y' : 'n'} tint=${a.tint ? 'Y' : 'n'} ao=${a.ao ? 'Y' : 'n'}`);
  }
  if (exp) {
    const a = (v as any)[exp.id];
    if (!a || a === 'missing') sceneOk = false;
    else if (a.gate !== exp.gate || a.tint !== exp.tint || a.ao !== exp.ao) {
      sceneOk = false;
      rows.push(`EXPECTED ${exp.id} gate=${exp.gate ? 'Y' : 'n'} tint=${exp.tint ? 'Y' : 'n'} ao=${exp.ao ? 'Y' : 'n'}`);
    }
  }
  // B4: when the primary bar keeps AO, gated posts must keep AO too (gapBoxes must not drop them)
  {
    const primary = exp ? (v as any)[exp.id] : null;
    const barKeepsAo = primary && primary !== 'missing' && primary.ao;
    if (barKeepsAo) {
      for (const [id, r] of Object.entries(v as any)) {
        if (r === 'missing' || !/-post-/.test(id)) continue;
        const a = r as any;
        if (a.gate && !a.ao) { sceneOk = false; rows.push(`POST-AO-MISSING ${id}`); }
      }
    }
  }
  if (sceneOk) agreeN++; else disagreeN++;
  ok(sceneOk, `${name}: ${sceneOk ? 'AO/tint match expect' : 'DISAGREE'} | ${rows.join('; ')}`);
  decisions.push(`${name}: ${sceneOk ? 'ok' : 'DISAGREE'} — ${rows.join('; ')}`);
}

ok(Object.keys(S).length === 27, `27 probe setups (got ${Object.keys(S).length})`);
ok(disagreeN === 0, `all setups match expected decisions (agree=${agreeN} disagree=${disagreeN})`);
console.log(`\nagree-ao-tint: ${passes} passed, ${fails} failed; setups agree=${agreeN} disagree=${disagreeN}`);
for (const d of decisions) console.log(' ', d);
if (fails) process.exit(1);

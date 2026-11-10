/** Gauge r114–r117: scrub safety, signal cleanup, inode-stable caller node-compile-cache.
 * The canary counts entries recursively in the planted caller node-compile-cache
 * before and after `npm test`. It does **not** assert zero new entries.
 *
 * Known limitation: the outer `npm` CLI (lib/cli.js) calls
 * module.enableCompileCache() before any package.json script or repo .npmrc
 * is read. With NODE_COMPILE_CACHE unset, Node uses
 * path.join(os.tmpdir(), 'node-compile-cache'), which is the caller's
 * $TMPDIR/node-compile-cache (~96 files). That cannot be redirected from
 * inside the repo. Only the caller's environment (NODE_COMPILE_CACHE or
 * NODE_DISABLE_COMPILE_CACHE) set before invoking npm can. Do not fake a
 * zero-new-entries pass.
 */
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, rmSync, readdirSync, statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  scrubRunnerCaches, removeOwnedNpmTmp, openTempDir, writeOwnedNpmMarker, MAKER_NPM_MARKER,
} from './lib/sanityOut';

let fails = 0, passes = 0;
const ok = (c: unknown, m: string) => { if (c) passes++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); };

/** Recursive file+directory count under dir (the directory itself is not counted). */
function countEntriesRecursive(dir: string): { files: number; dirs: number; entries: number } {
  let files = 0, dirs = 0;
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { dirs++; walk(p); }
      else files++;
    }
  };
  walk(dir);
  return { files, dirs, entries: files + dirs };
}

const prevTmp = process.env.TMPDIR;
const prevOwned = process.env.MAKER_NPM_TMP;
const prevTok = process.env.MAKER_NPM_TOKEN;
const prevPar = process.env.MAKER_NPM_PARENT_TMP;

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const root = join(scriptsDir, '..');
const wrapSh = join(scriptsDir, 'run-npm-test.sh');

const parent = mkdtempSync(join(tmpdir(), 'canary-parent-'));
const parentReal = realpathSync(parent);
const tsxCanary = join(parent, 'tsx-other');
const nccCanary = join(parent, 'node-compile-cache');
mkdirSync(tsxCanary); mkdirSync(nccCanary);
writeFileSync(join(tsxCanary, 'CANARY'), 'keep-tsx');
writeFileSync(join(nccCanary, 'CANARY'), 'keep-ncc');
mkdirSync(join(parent, 'keep')); writeFileSync(join(parent, 'keep', 'x'), '1');

process.env.TMPDIR = parent;
scrubRunnerCaches();
ok(existsSync(join(tsxCanary, 'CANARY')) && readFileSync(join(tsxCanary, 'CANARY'), 'utf8') === 'keep-tsx',
  'canary: tsx-other/CANARY survives scrubRunnerCaches');
ok(existsSync(join(nccCanary, 'CANARY')) && readFileSync(join(nccCanary, 'CANARY'), 'utf8') === 'keep-ncc',
  'canary: node-compile-cache/CANARY survives scrubRunnerCaches');
ok(existsSync(join(parent, 'keep', 'x')), 'canary: unrelated keep/ survives');

const owned = mkdtempSync(join(parent, 'maker-npm-'));
const ownedReal = realpathSync(owned);
const token = 'test-token-' + Date.now().toString(36);
writeOwnedNpmMarker(owned, token);
writeFileSync(join(owned, 'junk'), 'x');
const rOk = removeOwnedNpmTmp({ owned: ownedReal, token, parentTmp: parentReal });
ok(rOk.removed && !existsSync(owned), `removeOwnedNpmTmp deletes marked owned mkdtemp (${rOk.reason})`);
ok(existsSync(join(tsxCanary, 'CANARY')), 'removeOwnedNpmTmp leaves parent tsx-other intact');
ok(existsSync(join(nccCanary, 'CANARY')), 'removeOwnedNpmTmp leaves parent node-compile-cache intact');

const victim = mkdtempSync(join(parent, 'victim-'));
writeFileSync(join(victim, 'KEEP'), 'alive');
process.env.MAKER_NPM_TMP = realpathSync(victim);
process.env.MAKER_NPM_TOKEN = token;
process.env.MAKER_NPM_PARENT_TMP = parentReal;
const rVic = removeOwnedNpmTmp();
ok(!rVic.removed && existsSync(join(victim, 'KEEP')),
  `W6a: non-owned MAKER_NPM_TMP survives (reason=${rVic.reason})`);

const scrub = join(scriptsDir, 'scrub-test-tmpdir.mts');
spawnSync(process.execPath, ['--experimental-strip-types', scrub], {
  env: { ...process.env, MAKER_NPM_TMP: realpathSync(victim), MAKER_NPM_TOKEN: token, MAKER_NPM_PARENT_TMP: parentReal },
  encoding: 'utf8',
});
ok(existsSync(join(victim, 'KEEP')), 'W6a: scrub-test-tmpdir.mts direct refuses non-owned victim');

const unmarked = mkdtempSync(join(parent, 'maker-npm-'));
writeFileSync(join(unmarked, 'KEEP'), 'no-marker');
const rUn = removeOwnedNpmTmp({ owned: realpathSync(unmarked), token, parentTmp: parentReal });
ok(!rUn.removed && existsSync(join(unmarked, 'KEEP')),
  `W6b: maker-npm-* without marker survives (reason=${rUn.reason})`);

const wrongTok = mkdtempSync(join(parent, 'maker-npm-'));
writeOwnedNpmMarker(wrongTok, 'other-token');
writeFileSync(join(wrongTok, 'KEEP'), '1');
const rWt = removeOwnedNpmTmp({ owned: realpathSync(wrongTok), token: 'not-the-token', parentTmp: parentReal });
ok(!rWt.removed && existsSync(join(wrongTok, 'KEEP')),
  `W6c: token mismatch refuses (reason=${rWt.reason})`);

const t = openTempDir('canary-owned-');
writeFileSync(join(t.dir, 'a'), '1');
const sibling = mkdtempSync(join(parent, 'sibling-'));
writeFileSync(join(sibling, 'b'), '2');
t.cleanupOwned();
ok(!existsSync(t.dir), 'openTempDir cleanup removes owned dir');
ok(existsSync(join(sibling, 'b')), 'openTempDir cleanup leaves sibling intact');

// Signal: plain-JS wrapper + sleep stub → SIGINT → 130, owned gone
const sigParent = mkdtempSync(join(tmpdir(), 'sig-parent-'));
const child = spawn('bash', [wrapSh], {
  env: {
    ...process.env,
    TMPDIR: sigParent,
    MAKER_NPM_TEST_INNER: `${process.execPath} -e "setTimeout(()=>{}, 60000)"`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let ownedSig: string | null = null;
for (let i = 0; i < 80 && !ownedSig; i++) {
  await new Promise((r) => setTimeout(r, 40));
  const cand = readdirSync(sigParent).find((e) => e.startsWith('maker-npm-'));
  if (cand && existsSync(join(sigParent, cand, MAKER_NPM_MARKER))) ownedSig = cand;
}
ok(!!ownedSig, `signal: wrapper created owned folder with marker (${ownedSig})`);
await new Promise((r) => setTimeout(r, 100));
child.kill('SIGINT');
const rc: number = await new Promise((resolve) => {
  child.on('exit', (code, signal) => {
    if (code === 130 || code === 128 + 2) resolve(130);
    else if (signal === 'SIGINT') resolve(130);
    else resolve(code ?? (signal ? 1 : 0));
  });
});
ok(rc === 130, `signal: wrapper exits 130 on SIGINT (got ${rc})`);
await new Promise((r) => setTimeout(r, 50));
const afterSig = readdirSync(sigParent);
ok(!afterSig.some((e) => e.startsWith('maker-npm-')),
  `signal: owned maker-npm-* removed after SIGINT (left=${afterSig.join(',')})`);

// r117: planted node-compile-cache must keep the same path + inode after npm test (never moved)
const zeroParent = mkdtempSync(join(tmpdir(), 'zero-parent-'));
mkdirSync(join(zeroParent, 'keep')); writeFileSync(join(zeroParent, 'keep', 'x'), '1');
const plantedNcc = join(zeroParent, 'node-compile-cache');
mkdirSync(plantedNcc); writeFileSync(join(plantedNcc, 'marker'), 'keep-ncc-inode');
const plantedIno = statSync(plantedNcc).ino;
const plantedReal = realpathSync(plantedNcc);
const nccBefore = countEntriesRecursive(plantedNcc);
// Drop inherited compile-cache env so this nested `npm test` looks like a
// caller who only set TMPDIR (Gauge's case). Otherwise the outer wrapper's
// NODE_COMPILE_CACHE would hide the npm CLI's writes into the planted dir.
const { NODE_COMPILE_CACHE: _ncc, NODE_DISABLE_COMPILE_CACHE: _nccOff, ...zeroRest } = process.env;
const zeroEnv: NodeJS.ProcessEnv = {
  ...zeroRest,
  TMPDIR: zeroParent,
  MAKER_NPM_TEST_INNER: `${process.execPath} -e "console.log('inner', process.env.NODE_COMPILE_CACHE)"`,
};
const zeroRun = spawnSync('npm', ['test'], {
  cwd: root,
  env: zeroEnv,
  encoding: 'utf8',
});
const nccAfter = countEntriesRecursive(plantedNcc);
const nccAdded = nccAfter.entries - nccBefore.entries;
// Report the recursive counts. Do not assert added === 0: the outer npm CLI
// writes its compile cache here (known limitation; see file header).
console.log(`ncc-entry-count: before files=${nccBefore.files} dirs=${nccBefore.dirs} entries=${nccBefore.entries}; after files=${nccAfter.files} dirs=${nccAfter.dirs} entries=${nccAfter.entries}; added=${nccAdded}`);
ok(zeroRun.status === 0, `ncc-inode: npm test stub rc=0 (got ${zeroRun.status})`);
ok(existsSync(join(plantedNcc, 'marker')) && readFileSync(join(plantedNcc, 'marker'), 'utf8') === 'keep-ncc-inode',
  'ncc-inode: planted node-compile-cache/marker content survives');
ok(existsSync(plantedNcc) && realpathSync(plantedNcc) === plantedReal,
  'ncc-inode: planted node-compile-cache still at the same path');
ok(statSync(plantedNcc).ino === plantedIno,
  `ncc-inode: same inode after npm test (before=${plantedIno} after=${existsSync(plantedNcc) ? statSync(plantedNcc).ino : 'gone'})`);
ok(existsSync(join(zeroParent, 'keep', 'x')), 'ncc-inode: planted keep/ survives');
ok(!readdirSync(zeroParent).some((e) => e.startsWith('maker-npm-')),
  'ncc-inode: no leftover maker-npm-* in caller TMPDIR');
ok(nccAfter.entries >= nccBefore.entries,
  `ncc-entries: recursive count before=${nccBefore.entries} after=${nccAfter.entries} added=${nccAdded} (outer npm CLI compile cache; not asserted zero)`);

// Restore env
if (prevTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = prevTmp;
if (prevOwned === undefined) delete process.env.MAKER_NPM_TMP; else process.env.MAKER_NPM_TMP = prevOwned;
if (prevTok === undefined) delete process.env.MAKER_NPM_TOKEN; else process.env.MAKER_NPM_TOKEN = prevTok;
if (prevPar === undefined) delete process.env.MAKER_NPM_PARENT_TMP; else process.env.MAKER_NPM_PARENT_TMP = prevPar;
for (const d of [parent, sigParent, zeroParent]) {
  try { rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(`\ntmpdir-canary: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

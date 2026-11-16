/** Gauge r114–r125: scrub safety, signal cleanup, inode-stable caller node-compile-cache,
 * INNER allowlist / fail() cleanup / stepStatus / suite pin / timeout regressions,
 * main() exit code, unique STEPS, timeout 0/blank, wrapper SIGTERM cleanup,
 * and r128 timeout sanitize, HUP/QUIT/USR2, crash-stop, SIGKILL escalation, and orphan checks.
 * The canary counts entries recursively in the planted caller node-compile-cache
 * before and after `npm test` and FAILS if the count grows (the wrapper must not
 * add entries). The nested `npm test` is invoked as a correct caller would:
 * NODE_DISABLE_COMPILE_CACHE=1 (or a private NODE_COMPILE_CACHE). The outer npm
 * CLI otherwise writes ~96 files into $TMPDIR/node-compile-cache before it
 * reads the repo (lib/cli.js → module.enableCompileCache()).
 */
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, rmSync, readdirSync, statSync,
  cpSync, readlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createHmac } from 'node:crypto';
import { join, dirname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scrubRunnerCaches, openTempDir } from './lib/sanityOut';
import { removeOwnedNpmTmp, writeOwnedNpmMarker, MAKER_NPM_MARKER } from './lib/npmTmp.mjs';
import {
  EXPECTED_INNER_SUITES,
  DEFAULT_INNER_TIMEOUT_MS,
  innerTimeoutMs,
  sanitizeTimeoutMs,
  timeoutCapMs,
  stepStatus,
  finalExitCode,
  runSteps,
  STEPS,
  STEP_WATCHDOG,
} from './run-test-inner.mjs';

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
    MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-sleep.mjs'),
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
{
  const left = leftoverPids([sigParent]).filter((pid) => pid !== child.pid);
  ok(left.length === 0, `signal: no leftover children after SIGINT (pids=${left.join(',')})`);
  killLeftovers(left);
}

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
const { NODE_COMPILE_CACHE: _ncc, ...zeroRest } = process.env;
const zeroEnv: NodeJS.ProcessEnv = {
  ...zeroRest,
  TMPDIR: zeroParent,
  NODE_DISABLE_COMPILE_CACHE: '1',
  MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-print-ncc.mjs'),
};
const zeroRun = spawnSync('npm', ['test'], {
  cwd: root,
  env: zeroEnv,
  encoding: 'utf8',
});
const nccAfter = countEntriesRecursive(plantedNcc);
const nccAdded = nccAfter.entries - nccBefore.entries;
// Fail if the wrapper added entries. The nested npm test is started with
// NODE_DISABLE_COMPILE_CACHE=1 so the outer npm CLI does not write here.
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
ok(nccAfter.entries === nccBefore.entries,
  `ncc-entries: wrapper must not add caller node-compile-cache entries (before=${nccBefore.entries} after=${nccAfter.entries} added=${nccAdded})`);

// Gauge r121 #2–#6: fail() cleanup, exact allowlist, stepStatus, suite pin, timeout
const leftoverMaker = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((e) => e.startsWith('maker-npm-')) : [];

const relCwd = mkdtempSync(join(tmpdir(), 'r121-relcwd-'));
const relName = 'rel-tmp';
mkdirSync(join(relCwd, relName));
const relRun = spawnSync('bash', [wrapSh], {
  cwd: relCwd,
  env: {
    ...process.env,
    TMPDIR: relName,
    NODE_DISABLE_COMPILE_CACHE: '1',
    MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-print-ncc.mjs'),
  },
  encoding: 'utf8',
});
ok(relRun.status === 1,
  `r121: wrapper refuses relative TMPDIR in a non-repo cwd (rc=${relRun.status})`);
ok(!relCwd.startsWith(root), 'r121: relative-TMPDIR probe cwd is not the repo');
ok(leftoverMaker(relCwd).length === 0 && leftoverMaker(join(relCwd, relName)).length === 0,
  `r121: relative TMPDIR refusal leaves no maker-npm-* (cwd=${leftoverMaker(relCwd).join(',')} rel=${leftoverMaker(join(relCwd, relName)).join(',')})`);

const failParent = mkdtempSync(join(tmpdir(), 'r121-fail-'));
const decoy = join(scriptsDir, 'fixtures', 'x', 'npm-test-inner-print-ncc.mjs');
const decoyRun = spawnSync('bash', [wrapSh], {
  cwd: root,
  env: {
    ...process.env,
    TMPDIR: failParent,
    NODE_DISABLE_COMPILE_CACHE: '1',
    MAKER_NPM_TEST_INNER: decoy,
  },
  encoding: 'utf8',
});
const decoyOut = `${decoyRun.stdout ?? ''}${decoyRun.stderr ?? ''}`;
ok(decoyRun.status === 2,
  `r121: nested same-basename INNER is rejected rc=2 (got ${decoyRun.status})`);
ok(!decoyOut.includes('decoy INNER stub'),
  'r121: decoy INNER stub did not run');
ok(leftoverMaker(failParent).length === 0,
  `r121: rejected INNER leaves no maker-npm-* (left=${leftoverMaker(failParent).join(',')})`);

const shellInner = `${join(scriptsDir, 'npm-test-inner-print-ncc.mjs')}; echo INJECTED`;
const shellParent = mkdtempSync(join(tmpdir(), 'r121-shell-'));
const shellRun = spawnSync('bash', [wrapSh], {
  cwd: root,
  env: {
    ...process.env,
    TMPDIR: shellParent,
    NODE_DISABLE_COMPILE_CACHE: '1',
    MAKER_NPM_TEST_INNER: shellInner,
  },
  encoding: 'utf8',
});
ok(shellRun.status === 2,
  `r121: shell-string INNER is rejected rc=2 (got ${shellRun.status})`);
ok(!(shellRun.stdout ?? '').includes('INJECTED'),
  'r121: shell-string INNER was not executed via sh -c (stdout is clean)');
ok(leftoverMaker(shellParent).length === 0,
  `r121: shell-string INNER leaves no maker-npm-* (left=${leftoverMaker(shellParent).join(',')})`);

ok(stepStatus({ status: 0 }) === 0, 'r121: stepStatus(0) is 0');
ok(stepStatus({ status: 7 }) === 7, 'r121: stepStatus(7) is 7');
ok(stepStatus({ status: null, signal: null, error: new Error('ENOENT') }) === 1,
  'r121: stepStatus(ENOENT) is FAIL, not 0');
ok(stepStatus({ status: null, signal: 'SIGTERM' }) === 1,
  'r121: stepStatus(SIGTERM) is FAIL');
ok(stepStatus({ status: null, signal: null }) === 1,
  'r121: stepStatus(null status) is FAIL');

ok(finalExitCode(Array(64).fill({ status: 0 })) === 0,
  'r121: finalExitCode 64×0 is 0');
ok(finalExitCode(Array(63).fill({ status: 0 })) === 1,
  'r121: finalExitCode 63 suites is FAIL');
ok(finalExitCode([{ status: 0 }, { status: 1 }], 2) === 1,
  'r121: finalExitCode with a failed step is FAIL');
ok(finalExitCode([{ status: 0 }, { status: 0 }], 2) === 0,
  'r121: finalExitCode 2×0 with expected 2 is 0');

ok(EXPECTED_INNER_SUITES === 64, 'r121: imported EXPECTED_INNER_SUITES === 64');
ok(DEFAULT_INNER_TIMEOUT_MS === 600_000, 'r121: default per-suite timeout is 10 minutes');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '1234' }) === 1234,
  'r121: MAKER_TEST_INNER_TIMEOUT_MS overrides the default');

const continued = await runSteps([
  [process.execPath, '-e', 'process.exit(7)'],
  [process.execPath, '-e', 'process.exit(0)'],
], { timeout: 10_000, stdio: 'ignore', cwd: failParent, env: withoutInheritedPgid() });
ok(continued.length === 2 && continued[0].status === 7 && continued[1].status === 0,
  `r121: runSteps continues after a failure (n=${continued.length} s0=${continued[0]?.status} s1=${continued[1]?.status})`);

const timed = await runSteps(
  [[process.execPath, '-e', 'for (;;) {}']],
  { timeout: 200, stdio: 'ignore', cwd: failParent, env: withoutInheritedPgid() },
);
ok(timed.length === 1 && timed[0].status !== 0,
  `r121: per-suite timeout is FAIL (status=${timed[0]?.status})`);

const innerSrc = readFileSync(join(scriptsDir, 'run-test-inner.mjs'), 'utf8');
ok(STEPS.length === 64, `r121: STEPS.length === 64 (got ${STEPS.length})`);
ok(STEPS.length === EXPECTED_INNER_SUITES,
  'r121: STEPS.length equals the EXPECTED_INNER_SUITES pin');
ok(/export const EXPECTED_INNER_SUITES = 64;/.test(innerSrc)
  && !/EXPECTED_INNER_SUITES\s*=\s*STEPS\.length/.test(innerSrc),
  'r121: EXPECTED_INNER_SUITES is a literal 64, not STEPS.length');
ok(!/process\.exit\(\s*0\s*\)/.test(innerSrc),
  'r121: run-test-inner.mjs has no process.exit(0)');
ok(/process\.exit\(\s*finalExitCode\(/.test(innerSrc),
  'r121: main exits via finalExitCode');

ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '0' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r125: innerTimeoutMs(0) falls back to the 10-min default, not no-timeout');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: ' ' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r125: innerTimeoutMs(whitespace) falls back to the default');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '  0  ' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r125: innerTimeoutMs("  0  ") falls back to the default');

const stepLabels = STEPS.map((s) => s.join(' '));
ok(new Set(stepLabels).size === EXPECTED_INNER_SUITES && new Set(stepLabels).size === STEPS.length,
  `r125: STEPS are unique (count ${STEPS.length}, unique ${new Set(stepLabels).size}, pin ${EXPECTED_INNER_SUITES})`);

const mainParent = mkdtempSync(join(tmpdir(), 'r125-main-'));
const mainSrc = [
  'import { main } from ' + JSON.stringify(pathToFileURL(join(scriptsDir, 'run-test-inner.mjs')).href) + ';',
  'main({',
  '  steps: [',
  '    [' + JSON.stringify(process.execPath) + ', "-e", "process.exit(1)"],',
  '    [' + JSON.stringify(process.execPath) + ', "-e", "process.exit(0)"],',
  '  ],',
  '  expected: 2,',
  '  timeout: 10_000,',
  '  killGraceMs: 200,',
  '  cwd: ' + JSON.stringify(mainParent) + ',',
  '});',
].join('\n');
const mainRun = spawnSync(process.execPath, ['--input-type=module', '-e', mainSrc], {
  cwd: root,
  env: withoutInheritedPgid(),
  encoding: 'utf8',
});
const mainOut = `${mainRun.stdout ?? ''}${mainRun.stderr ?? ''}`;
ok(mainRun.status !== 0,
  `r125: main() exits nonzero when one stub suite fails (rc=${mainRun.status})`);
ok(/1 passed, 1 failed \(2 suites\)/.test(mainOut),
  `r125: main() still runs later suites after a failure (out=${mainOut.replace(/\s+/g, ' ').slice(0, 180)})`);

const timedZero = await runSteps(
  [[process.execPath, '-e', 'for (;;) {}']],
  { timeout: 0, killGraceMs: 200, stdio: 'ignore', cwd: failParent, env: withoutInheritedPgid({ MAKER_TEST_INNER_TIMEOUT_MS: '300' }) },
);
ok(timedZero.length === 1 && timedZero[0].status !== 0,
  `r125: runSteps({timeout:0}) still times out via the env/default (status=${timedZero[0]?.status})`);

async function signalWrapper(sig: NodeJS.Signals, expectRc: number, label: string, dir: string) {
  const proc = spawn('bash', [wrapSh], {
    env: {
      ...process.env,
      TMPDIR: dir,
      MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-sleep.mjs'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let ownedName: string | null = null;
  for (let i = 0; i < 80 && !ownedName; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const cand = readdirSync(dir).find((e) => e.startsWith('maker-npm-'));
    if (cand && existsSync(join(dir, cand, MAKER_NPM_MARKER))) ownedName = cand;
  }
  ok(!!ownedName, `${label}: wrapper created owned folder with marker (${ownedName})`);
  await new Promise((r) => setTimeout(r, 100));
  proc.kill(sig);
  const code: number = await new Promise((resolve) => {
    proc.on('exit', (c, signal) => {
      if (c === expectRc || c === 128 + (sig === 'SIGTERM' ? 15 : sig === 'SIGHUP' ? 1 : 2)) resolve(expectRc);
      else if (signal === sig) resolve(expectRc);
      else resolve(c ?? (signal ? 1 : 0));
    });
  });
  ok(code === expectRc, `${label}: wrapper exits ${expectRc} on ${sig} (got ${code})`);
  await new Promise((r) => setTimeout(r, 50));
  const left = readdirSync(dir);
  ok(!left.some((e) => e.startsWith('maker-npm-')),
    `${label}: owned maker-npm-* removed after ${sig} (left=${left.join(',')})`);
  const orphans = leftoverPids([dir]).filter((pid) => pid !== proc.pid);
  ok(orphans.length === 0, `${label}: no leftover children after ${sig} (pids=${orphans.join(',')})`);
  killLeftovers(orphans);
}

const termParent = mkdtempSync(join(tmpdir(), 'sig-term-'));
await signalWrapper('SIGTERM', 143, 'signal-TERM', termParent);

/** Leftover children of a canary temp dir: cwd under the dir, or environ mentions it.
 * Never pgrep -f, never kill by name. Only SIGKILL the PIDs this scan returns.
 */
function leftoverPids(needles: string[]): number[] {
  const out: number[] = [];
  for (const e of readdirSync('/proc')) {
    if (!/^[0-9]+$/.test(e)) continue;
    const pid = Number(e);
    if (pid === process.pid) continue;
    let cwd = '';
    try { cwd = readlinkSync(`/proc/${e}/cwd`); } catch { continue; }
    let env = '';
    try { env = readFileSync(`/proc/${e}/environ`, 'utf8').replace(/\0/g, '\n'); } catch { /* gone */ }
    if (needles.some((n) => n && (cwd === n || cwd.startsWith(n + '/') || env.includes(n)))) out.push(pid);
  }
  return out;
}
function killLeftovers(pids: number[]) {
  for (const pid of pids) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}

function parsePgidPid(file: string): number {
  try {
    const n = Number.parseInt(readFileSync(file, 'utf8').trim().split(/[ \t]+/)[0] ?? '', 10);
    return Number.isInteger(n) && n > 1 ? n : 0;
  } catch { return 0; }
}

function withoutInheritedPgid(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  delete env.MAKER_STEP_PGID_FILE;
  return env;
}
function privateStepEnv(dir: string): NodeJS.ProcessEnv {
  const env = withoutInheritedPgid();
  env.MAKER_STEP_PGID_FILE = join(dir, '.maker-step-pgid');
  return env;
}

function plantFakeNpmRepo(dir: string, innerSource: string) {
  mkdirSync(join(dir, 'scripts/lib'), { recursive: true });
  for (const rel of [
    'scripts/run-npm-test.sh',
    'scripts/run-npm-test.mjs',
    'scripts/lib/npmTmp.mjs',
    'scripts/npm-test-inner-print-ncc.mjs',
    'scripts/npm-test-inner-sleep.mjs',
  ]) {
    cpSync(join(root, rel), join(dir, rel));
  }
  writeFileSync(join(dir, 'scripts/r138-inner.mjs'), innerSource);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name: 'r138-fake', private: true, type: 'module',
    scripts: { test: 'bash scripts/run-npm-test.sh', 'test:inner': 'node scripts/r138-inner.mjs' },
  }));
}
function sleepCmdOf(pid: number): string {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { return ''; }
}
function livePids(pids: number[]): number[] {
  return pids.filter((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });
}

const wrapSrc = readFileSync(join(scriptsDir, 'run-npm-test.mjs'), 'utf8');
ok(/SIGHUP:\s*129/.test(wrapSrc) && /SIGQUIT:\s*131/.test(wrapSrc) && /SIGUSR2:\s*140/.test(wrapSrc),
  'r128: wrapper TERM_SIGNALS lists HUP 129, QUIT 131, USR2 140');
// r135/r138 M5: N1/N3/N4/N5/N6 are behaviour tests later in this file
// (dead-watchdog + IGN-TERM, watchdog SIGTERM, watchdog process.exit, and
// a SIGTERM-ignoring suite reaped by watchdog SIGKILL). N6 is no longer a
// source-regex pin (F6 comments out SIGKILL and keeps the text).

ok(innerTimeoutMs({}) === DEFAULT_INNER_TIMEOUT_MS,
  'r128: innerTimeoutMs(unset env) is the 10-min default, not 0');

function innerTimeoutChecked(raw: string, expect: number, label: string, warn: boolean) {
  const chunks: string[] = [];
  const orig = console.error;
  console.error = (...args: unknown[]) => { chunks.push(args.map(String).join(' ')); };
  let value = 0;
  try { value = innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: raw }); }
  finally { console.error = orig; }
  const err = chunks.join('\n');
  ok(value === expect, `${label} (got ${value})`);
  if (warn) {
    ok(/MAKER_TEST_INNER_TIMEOUT_MS/.test(err) && /default/.test(err),
      `${label}: stderr warns (err=${err.replace(/\s+/g, ' ').slice(0, 180)})`);
  } else {
    ok(err === '', `${label}: no stderr warning`);
  }
}

// Numeric sanitizeTimeoutMs still floors / clamps (runSteps({timeout: 2500.5})
// included). Env strings are strict whole decimals with no trim and no
// leading zeros (Gauge r138 M4).
innerTimeoutChecked('2500.5', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("2500.5") falls back', true);
innerTimeoutChecked('1.5', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("1.5") falls back', true);
innerTimeoutChecked('0.4', DEFAULT_INNER_TIMEOUT_MS, 'r132: innerTimeoutMs(0.4) falls back to the default', true);
innerTimeoutChecked('0.5', DEFAULT_INNER_TIMEOUT_MS, 'r132: innerTimeoutMs(0.5) falls back to the default, not 1 ms', true);
innerTimeoutChecked('0.9', DEFAULT_INNER_TIMEOUT_MS, 'r132: innerTimeoutMs(0.9) falls back to the default', true);
innerTimeoutChecked('1e-9', DEFAULT_INNER_TIMEOUT_MS, 'r132: innerTimeoutMs(1e-9) falls back to the default', true);
innerTimeoutChecked('1e20', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("1e20") falls back, not clamp', true);
innerTimeoutChecked('1e3', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("1e3") falls back', true);
innerTimeoutChecked('1E3', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("1E3") falls back', true);
innerTimeoutChecked('5e9', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("5e9") falls back', true);
innerTimeoutChecked(' 10 ', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs(" 10 ") falls back (no trim)', true);
innerTimeoutChecked('+10', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("+10") falls back', true);
innerTimeoutChecked('10.', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("10.") falls back', true);
innerTimeoutChecked('10ms', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("10ms") falls back', true);
innerTimeoutChecked('00010', DEFAULT_INNER_TIMEOUT_MS, 'r138 M4: innerTimeoutMs("00010") falls back (leading zeros)', true);
innerTimeoutChecked('0', DEFAULT_INNER_TIMEOUT_MS, 'r125: innerTimeoutMs(0) falls back to the 10-min default, not no-timeout', true);
innerTimeoutChecked('16', 16, 'r135 M4: innerTimeoutMs(16) still accepts decimal 16', false);
innerTimeoutChecked('1234', 1234, 'r121: MAKER_TEST_INNER_TIMEOUT_MS overrides the default', false);
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '3000000000' }) === timeoutCapMs(),
  'r132: innerTimeoutMs("3000000000") is clamped');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: String(2 ** 31) }) === timeoutCapMs(),
  'r132: innerTimeoutMs(2^31) is clamped');
ok(sanitizeTimeoutMs(2500.5) === 2500 && sanitizeTimeoutMs(0.5) === DEFAULT_INNER_TIMEOUT_MS
  && sanitizeTimeoutMs(1e20) === timeoutCapMs(),
  'r132: sanitizeTimeoutMs floors decimals, treats <1 as the default, and clamps overflow');
ok(/Math\.floor\(\s*n\s*\)/.test(innerSrc) && !/Math\.round\(\s*n\s*\)/.test(innerSrc),
  'r132: sanitizeTimeoutMs uses Math.floor, not Math.round (round-instead-of-floor mutant is red)');
ok(timeoutCapMs() === 2_147_476_647,
  `r135 M4: timeoutCapMs() with default grace is 2147476647, not 2^31-1 (got ${timeoutCapMs()})`);
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '0x10' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r135 M4: innerTimeoutMs(0x10) is rejected, not accepted as 16');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '0xFF' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r135 M4: innerTimeoutMs(0xFF) is rejected');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '0o10' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r135 M4: innerTimeoutMs(0o10) is rejected');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '0b10' }) === DEFAULT_INNER_TIMEOUT_MS,
  'r135 M4: innerTimeoutMs(0b10) is rejected');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '16' }) === 16,
  'r135 M4: innerTimeoutMs(16) still accepts decimal 16');
ok(innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '0.9' }) === DEFAULT_INNER_TIMEOUT_MS
  && innerTimeoutMs({ MAKER_TEST_INNER_TIMEOUT_MS: '1' }) === 1,
  'r135 M4: policy C cliff is unchanged (0.9 → default, 1 → 1 ms)');

const r128Parent = mkdtempSync(join(tmpdir(), 'r128-steps-'));
const decRun = await runSteps(
  [[process.execPath, '-e', 'process.exit(0)']],
  { timeout: 2500.5, killGraceMs: 200, stdio: 'ignore', cwd: r128Parent, env: withoutInheritedPgid() },
);
ok(decRun.length === 1 && decRun[0].status === 0 && !decRun[0].result?.error,
  `r128: runSteps({timeout:2500.5}) does not RangeError (status=${decRun[0]?.status} err=${decRun[0]?.result?.error?.message ?? ''})`);

const hugeRun = await runSteps(
  [[process.execPath, '-e', 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,80)']],
  { timeout: 1e20, killGraceMs: 200, stdio: 'ignore', cwd: r128Parent, env: withoutInheritedPgid() },
);
ok(hugeRun.length === 1 && hugeRun[0].status === 0,
  `r128: runSteps({timeout:1e20}) leaves an 80ms suite alive (status=${hugeRun[0]?.status})`);

const halfRun = await runSteps(
  [[process.execPath, '-e', 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,80)']],
  { timeout: 0.5, killGraceMs: 200, stdio: 'ignore', cwd: r128Parent, env: withoutInheritedPgid() },
);
ok(halfRun.length === 1 && halfRun[0].status === 0,
  `r132: runSteps({timeout:0.5}) uses the default, 80ms suite stays alive (status=${halfRun[0]?.status})`);

const strayParent = mkdtempSync(join(tmpdir(), 'r132-stray-'));
const strayRun = await runSteps(
  [[process.execPath, '-e', 'process.exit(0)']],
  { timeout: 5000, killGraceMs: 200, stdio: 'ignore', cwd: strayParent, env: withoutInheritedPgid({ TMPDIR: strayParent }) },
);
ok(strayRun.length === 1 && strayRun[0].status === 0,
  `r132 stray: direct runSteps succeeds (status=${strayRun[0]?.status})`);
ok(!existsSync(join(strayParent, '.maker-step-pgid')),
  'r132 stray: direct runSteps does not leave .maker-step-pgid in the caller TMPDIR');
const strayLeft = readdirSync(strayParent);
ok(!strayLeft.some((e) => e.startsWith('maker-step-')),
  `r132 stray: per-run maker-step-* dir is cleaned up (left=${strayLeft.join(',')})`);
ok(!/MAKER_STEP_PGID_FILE\s*=\s*join\(\s*tmp\s*,\s*['"]\.maker-step-pgid['"]\s*\)/.test(innerSrc),
  'r132 stray: spawnStep no longer defaults the pgid file to $TMPDIR/.maker-step-pgid');

{
  const inheritDir = mkdtempSync(join(tmpdir(), 'r138-pgid-inherit-'));
  const inherited = join(inheritDir, 'wrapper-live.pgid');
  const marker = 'wrapper-live-token-do-not-clobber\n';
  writeFileSync(inherited, marker);
  const inheritRun = await runSteps(
    [[process.execPath, '-e', 'process.exit(0)']],
    { timeout: 5_000, killGraceMs: 200, stdio: 'ignore', cwd: inheritDir,
      env: { ...process.env, TMPDIR: inheritDir, MAKER_STEP_PGID_FILE: inherited } },
  );
  const still = existsSync(inherited) ? readFileSync(inherited, 'utf8') : '';
  ok(inheritRun.length === 1 && inheritRun[0].status === 0,
    `r138: runSteps with an inherited pgid file still succeeds (status=${inheritRun[0]?.status})`);
  ok(still === marker,
    `r138: runner does not overwrite or delete an inherited pgid file it did not create (got=${JSON.stringify(still).slice(0, 80)})`);
}


await new Promise((r) => setTimeout(r, 300));
const hangLeft = leftoverPids([failParent, r128Parent]);
ok(hangLeft.length === 0, `r128: earlier for(;;) timeout cases left no orphans (pids=${hangLeft.join(',')})`);
killLeftovers(hangLeft);

const m7eParent = mkdtempSync(join(tmpdir(), 'r128-m7e-'));
const ignoreTerm = 'process.on("SIGTERM",()=>{});process.on("SIGINT",()=>{});setInterval(()=>{},1000);';
const m7eT0 = Date.now();
const m7eRun = await runSteps(
  [[process.execPath, '-e', ignoreTerm]],
  { timeout: 300, killGraceMs: 400, stdio: 'ignore', cwd: m7eParent, env: withoutInheritedPgid() },
);
const m7eMs = Date.now() - m7eT0;
await new Promise((r) => setTimeout(r, 300));
const m7eLeft = leftoverPids([m7eParent]);
ok(m7eRun.length === 1 && m7eRun[0].status !== 0,
  `r128: SIGTERM-ignoring suite is still FAIL after SIGKILL grace (status=${m7eRun[0]?.status})`);
ok(m7eMs < 4000, `r128: SIGKILL escalation finishes promptly (${m7eMs}ms)`);
ok(m7eLeft.length === 0, `r128: SIGTERM-ignoring suite left no orphans (pids=${m7eLeft.join(',')})`);
killLeftovers(m7eLeft);

const hupParent = mkdtempSync(join(tmpdir(), 'sig-hup-'));
await signalWrapper('SIGHUP', 129, 'signal-HUP', hupParent);
const quitParent = mkdtempSync(join(tmpdir(), 'sig-quit-'));
await signalWrapper('SIGQUIT', 131, 'signal-QUIT', quitParent);
const usr2Parent = mkdtempSync(join(tmpdir(), 'sig-usr2-'));
await signalWrapper('SIGUSR2', 140, 'signal-USR2', usr2Parent);

// r132 #2: an unrelated PID written to .maker-step-pgid must survive wrapper SIGTERM.
// The decoy is not detached, so it is not a group leader; kill(-pid) fails and the
// old fallback kill(pid) would have reaped it. Started and reaped only by this test.
const decoyParent = mkdtempSync(join(tmpdir(), 'sig-decoy-'));
{
  const proc = spawn('bash', [wrapSh], {
    env: {
      ...process.env,
      TMPDIR: decoyParent,
      MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-sleep.mjs'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let ownedName: string | null = null;
  let pgidFile = '';
  for (let i = 0; i < 80 && !ownedName; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const cand = readdirSync(decoyParent).find((e) => e.startsWith('maker-npm-'));
    if (cand && existsSync(join(decoyParent, cand, MAKER_NPM_MARKER))) {
      ownedName = cand;
      pgidFile = join(decoyParent, cand, '.maker-step-pgid');
    }
  }
  ok(!!ownedName, `r132 decoy: wrapper created owned folder (${ownedName})`);
  await new Promise((r) => setTimeout(r, 150));
  const decoyProc = spawn('sleep', ['30'], { stdio: 'ignore', cwd: decoyParent, detached: false });
  const decoyPid = decoyProc.pid;
  ok(!!decoyPid, 'r132 decoy: started unrelated sleep');
  writeFileSync(pgidFile, String(decoyPid));
  proc.kill('SIGTERM');
  await new Promise((resolve) => { proc.once('exit', () => resolve(undefined)); });
  let alive = false;
  try { process.kill(decoyPid!, 0); alive = true; } catch { alive = false; }
  ok(alive, `r132 decoy: unrelated PID ${decoyPid} in the pgid file survived wrapper SIGTERM`);
  try { process.kill(decoyPid!, 'SIGKILL'); } catch { /* already gone */ }
  await new Promise((resolve) => { decoyProc.once('exit', () => resolve(undefined)); });
}

// r135 M1 / D5: a foreign *group leader* written to .maker-step-pgid must survive
// the wrapper's uncaught-crash/exit path. kill(-pgid) would otherwise reap it
// because the watchdog has not unlinked the file. The decoy is started with a
// clean env and a cwd outside the owned folder so ownership checks reject it.
const d5Parent = mkdtempSync(join(tmpdir(), 'sig-d5-'));
{
  const d5Fake = join(d5Parent, 'fake');
  mkdirSync(join(d5Fake, 'scripts/lib'), { recursive: true });
  for (const rel of [
    'scripts/run-npm-test.sh',
    'scripts/lib/npmTmp.mjs',
    'scripts/npm-test-inner-print-ncc.mjs',
    'scripts/npm-test-inner-sleep.mjs',
  ]) {
    cpSync(join(root, rel), join(d5Fake, rel));
  }
  writeFileSync(join(d5Fake, 'package.json'), JSON.stringify({
    name: 'r135-d5-fake', private: true, type: 'module',
    scripts: { test: 'bash scripts/run-npm-test.sh' },
  }));
  writeFileSync(
    join(d5Fake, 'scripts/run-npm-test.mjs'),
    readFileSync(join(root, 'scripts/run-npm-test.mjs'), 'utf8')
      + "\nsetTimeout(() => { throw new Error('r135-d5-crash'); }, 800);\n",
  );
  const d5Proc = spawn('bash', [join(d5Fake, 'scripts/run-npm-test.sh')], {
    cwd: d5Fake,
    env: {
      ...process.env,
      TMPDIR: d5Parent,
      NODE_DISABLE_COMPILE_CACHE: '1',
      MAKER_NPM_TEST_INNER: join(d5Fake, 'scripts/npm-test-inner-sleep.mjs'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    shell: false,
  });
  let ownedName: string | null = null;
  let pgidFile = '';
  for (let i = 0; i < 80 && !ownedName; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const cand = readdirSync(d5Parent).find((e) => e.startsWith('maker-npm-'));
    if (cand && existsSync(join(d5Parent, cand, MAKER_NPM_MARKER))) {
      ownedName = cand;
      pgidFile = join(d5Parent, cand, '.maker-step-pgid');
    }
  }
  ok(!!ownedName, `r135 D5: wrapper created owned folder (${ownedName})`);
  const decoyCwd = mkdtempSync(join(tmpdir(), 'sig-d5-decoy-'));
  const decoyProc = spawn('sleep', ['30'], {
    stdio: 'ignore',
    cwd: decoyCwd,
    detached: true,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
  });
  const decoyPid = decoyProc.pid;
  ok(!!decoyPid, 'r135 D5: started foreign group-leader sleep');
  writeFileSync(pgidFile, String(decoyPid));
  const decoyExit = new Promise<void>((resolve) => { decoyProc.once('exit', () => resolve()); });
  const d5Code: number = await new Promise((resolve) => {
    const t = setTimeout(() => { try { d5Proc.kill('SIGKILL'); } catch { /* */ } resolve(-1); }, 5000);
    d5Proc.once('exit', (c, sig) => { clearTimeout(t); resolve(c ?? (sig ? 1 : 0)); });
  });
  await new Promise((r) => setTimeout(r, 200));
  let d5Alive = false;
  try { process.kill(decoyPid!, 0); d5Alive = true; } catch { d5Alive = false; }
  ok(d5Code === 1, `r135 D5: wrapper crash exits 1 (got ${d5Code})`);
  ok(d5Alive, `r135 D5: foreign group leader ${decoyPid} in the pgid file survived wrapper crash`);
  try { process.kill(-decoyPid!, 'SIGKILL'); } catch { /* already gone */ }
  try { process.kill(decoyPid!, 'SIGKILL'); } catch { /* already gone */ }
  await Promise.race([decoyExit, new Promise<void>((r) => setTimeout(r, 1000))]);
  try { rmSync(decoyCwd, { recursive: true, force: true }); } catch { /* ignore */ }
}


// Gauge r143 #3 (mutant P1: ownedGroup's HMAC check replaced by `true` survived): a foreign, LIVE group leader (clean
// env, cwd outside, so neither the child tree nor the nonce claims it) is planted in .maker-step-pgid with its REAL
// /proc start time, so only the HMAC decides. A bad HMAC and a missing HMAC must leave it alive after wrapper
// SIGTERM; the control, a valid HMAC(nonce, pid:starttime) keyed with the run's marker token, must reap it (the HMAC
// path is live). Decoys are started and reaped only by this test.
const procStart = (pid: number) => { const st = readFileSync(`/proc/${pid}/stat`, 'utf8'); return Number.parseInt(st.slice(st.lastIndexOf(')') + 2).split(' ')[19] ?? '', 10) || 0; };
async function r143Hmac(label: string, record: (pid: number, start: number, token: string) => string, wantAlive: boolean) {
  const parent = mkdtempSync(join(tmpdir(), `r143-p1-${label}-`));
  const proc = spawn('bash', [wrapSh], { env: { ...process.env, TMPDIR: parent, NODE_DISABLE_COMPILE_CACHE: '1', MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-sleep.mjs') }, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise<void>((resolve) => { proc.once('exit', () => resolve()); });
  let owned = '';
  for (let i = 0; i < 80 && !owned; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const cand = readdirSync(parent).find((e) => e.startsWith('maker-npm-'));
    if (cand && existsSync(join(parent, cand, MAKER_NPM_MARKER))) owned = join(parent, cand);
  }
  ok(!!owned, `r143 P1 ${label}: wrapper created its owned folder`);
  await new Promise((r) => setTimeout(r, 150));
  const decoyCwd = mkdtempSync(join(tmpdir(), `r143-p1-${label}-decoy-`));
  const decoy = spawn('sleep', ['30'], { stdio: 'ignore', cwd: decoyCwd, detached: true, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } });
  const decoyExit = new Promise<void>((resolve) => { decoy.once('exit', () => resolve()); });
  const pid = decoy.pid!, start = procStart(pid);
  let token = ''; try { token = readFileSync(join(owned, MAKER_NPM_MARKER), 'utf8'); } catch { /* no folder */ }
  writeFileSync(join(owned, '.maker-step-pgid'), record(pid, start, token));
  proc.kill('SIGTERM');
  await Promise.race([exited, new Promise<void>((r) => setTimeout(r, 5000))]);
  await new Promise((r) => setTimeout(r, 150));
  let alive = false; try { process.kill(pid, 0); alive = true; } catch { alive = false; }
  ok(start > 0 && /^[0-9a-f]{64}$/.test(token) && alive === wantAlive,
    `r143 P1 ${label}: foreign live leader ${pid} (starttime ${start} matches) ${wantAlive ? 'survived' : 'was reaped by'} wrapper SIGTERM (alive=${alive})`);
  try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
  try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  await Promise.race([decoyExit, new Promise<void>((r) => setTimeout(r, 1000))]);
  try { rmSync(decoyCwd, { recursive: true, force: true }); } catch { /* ignore */ }
}
const goodHmac = (pid: number, start: number, token: string) => createHmac('sha256', token).update(`${pid}:${start}`).digest('hex');
await r143Hmac('bad-hmac', (pid, start, token) => `${pid} ${start} ${goodHmac(pid, start, token).replace(/^./, (c) => (c === '0' ? '1' : '0'))}\n`, true);
await r143Hmac('missing-hmac', (pid, start) => `${pid} ${start}\n`, true);
await r143Hmac('valid-hmac-control', (pid, start, token) => `${pid} ${start} ${goodHmac(pid, start, token)}\n`, false);

// r138 M1 L1: suite leader exits leaving group members (sleep & exit). The
// watchdog must reap them on finish(), and the wrapper must still reap them
// (nonce on members) if the pgid file only has a raw dead-leader pid.
{
  const l1Dir = mkdtempSync(join(tmpdir(), 'r138-l1-'));
  const l1 = await runSteps(
    [['sh', '-c', 'sleep 311 & sleep 312 & exit 0']],
    { timeout: 10_000, stdio: 'ignore', cwd: l1Dir, env: privateStepEnv(l1Dir) },
  );
  await new Promise((r) => setTimeout(r, 150));
  const l1Leaks = leftoverPids([l1Dir]).filter((pid) => /sleep/.test(sleepCmdOf(pid)));
  ok(l1.length === 1 && l1[0].status === 0,
    `r138 L1: sh -c 'sleep & exit' reports 0 (status=${l1[0]?.status})`);
  ok(l1Leaks.length === 0,
    `r138 L1: watchdog reaped leftover sleep members (leaks=${l1Leaks.join(',')})`);
  killLeftovers(l1Leaks);
  try { rmSync(l1Dir, { recursive: true, force: true }); } catch { /* ignore */ }
}

// r138 M1 L3: own suite starts children with env {PATH} only and cwd outside
// the owned dir, then exits. Watchdog must still reap the group.
{
  const l3Dir = mkdtempSync(join(tmpdir(), 'r138-l3-'));
  const l3Out = mkdtempSync(join(tmpdir(), 'r138-l3-out-'));
  const script = join(l3Dir, 'orphan.mjs');
  writeFileSync(script, `import { spawn } from 'node:child_process';
process.chdir(${JSON.stringify(l3Out)});
for (const t of ['321', '322']) {
  const c = spawn('sleep', [t], {
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
    detached: false,
    stdio: 'ignore',
  });
  c.unref();
}
process.exit(0);
`);
  const l3 = await runSteps(
    [[process.execPath, script]],
    { timeout: 10_000, stdio: 'ignore', cwd: l3Dir, env: privateStepEnv(l3Dir) },
  );
  await new Promise((r) => setTimeout(r, 150));
  const l3Leaks = leftoverPids([l3Out, l3Dir]).filter((pid) => /sleep/.test(sleepCmdOf(pid)));
  ok(l3.length === 1 && l3[0].status === 0,
    `r138 L3: stripped-env orphan suite reports 0 (status=${l3[0]?.status})`);
  ok(l3Leaks.length === 0,
    `r138 L3: watchdog reaped stripped-env members outside the owned dir (leaks=${l3Leaks.join(',')})`);
  killLeftovers(l3Leaks);
  try { rmSync(l3Dir, { recursive: true, force: true }); } catch { /* ignore */ }
  try { rmSync(l3Out, { recursive: true, force: true }); } catch { /* ignore */ }
}

// r138 M1 L1 via the wrapper: hang inner starts sh -c 'sleep & exit', overwrites
// the pgid file with the raw sh pid, and stays up. SIGTERM must still kill the
// leftover sleeps (they inherit MAKER_RUN_NONCE).
{
  const l1Parent = mkdtempSync(join(tmpdir(), 'r138-l1w-'));
  const l1Fake = join(l1Parent, 'fake');
  const l1Mark = join(l1Parent, 'l1-mark');
  plantFakeNpmRepo(l1Fake, `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const sh = spawn('sh', ['-c', 'sleep 331 & sleep 332 & exit 0'], {
  detached: true,
  stdio: 'ignore',
  env: process.env,
});
const mark = ${JSON.stringify(l1Mark)};
const pgid = process.env.MAKER_STEP_PGID_FILE;
const done = () => {
  if (pgid && sh.pid) writeFileSync(pgid, String(sh.pid));
  writeFileSync(mark, String(sh.pid ?? ''));
};
if (sh.exitCode !== null || sh.signalCode) done();
else sh.once('exit', done);
setInterval(() => {}, 1 << 30);
`);
  const l1Proc = spawn('bash', [join(l1Fake, 'scripts/run-npm-test.sh')], {
    cwd: l1Fake,
    env: { ...process.env, TMPDIR: l1Parent, NODE_DISABLE_COMPILE_CACHE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    shell: false,
  });
  let l1Err = '';
  l1Proc.stderr?.on('data', (c) => { l1Err += String(c); });
  for (let i = 0; i < 80 && !existsSync(l1Mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(l1Mark),
    `r138 L1 wrapper: hang inner recorded the dead sh leader${existsSync(l1Mark) ? '' : ` (err=${l1Err.slice(0, 400)})`}`);
  await new Promise((r) => setTimeout(r, 100));
  const l1Sleeps = leftoverPids([l1Parent, l1Fake]).filter((pid) => /sleep/.test(sleepCmdOf(pid)));
  ok(l1Sleeps.length >= 2, `r138 L1 wrapper: leftover sleeps running (pids=${l1Sleeps.join(',')})`);
  try { l1Proc.kill('SIGTERM'); } catch { /* gone */ }
  await Promise.race([
    new Promise<void>((resolve) => { l1Proc.once('exit', () => resolve()); }),
    new Promise<void>((r) => setTimeout(r, 4000)),
  ]);
  await new Promise((r) => setTimeout(r, 200));
  const l1Left = livePids(l1Sleeps);
  ok(l1Left.length === 0,
    `r138 L1 wrapper: nonce ownership reaped leaderless members (left=${l1Left.join(',')})`);
  killLeftovers(l1Left);
  try { if (l1Proc.pid) process.kill(-l1Proc.pid, 'SIGKILL'); } catch { /* gone */ }
  try { rmSync(l1Parent, { recursive: true, force: true }); } catch { /* ignore */ }
}

// r138 M1 L3 via the wrapper: hang inner writes a watchdog HMAC of itself,
// starts PATH-only children with cwd outside the owned dir, then is SIGKILL'd
// (leader gone). Wrapper cleanup must still reap the children via the HMAC.
{
  const l3Parent = mkdtempSync(join(tmpdir(), 'r138-l3w-'));
  const l3Fake = join(l3Parent, 'fake');
  const l3Out = mkdtempSync(join(tmpdir(), 'r138-l3w-out-'));
  const l3Mark = join(l3Parent, 'l3-mark');
  plantFakeNpmRepo(l3Fake, `import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
const pid = process.pid;
const stRaw = readFileSync('/proc/' + pid + '/stat', 'utf8');
const cut = stRaw.lastIndexOf(')');
const starttime = Number.parseInt(stRaw.slice(cut + 2).split(' ')[19] ?? '', 10);
const nonce = process.env.MAKER_RUN_NONCE ?? '';
const hmac = nonce && starttime
  ? createHmac('sha256', nonce).update(pid + ':' + starttime).digest('hex')
  : '';
const pgid = process.env.MAKER_STEP_PGID_FILE;
if (pgid) writeFileSync(pgid, hmac ? (pid + ' ' + starttime + ' ' + hmac) : String(pid));
const pids = [];
for (const t of ['341', '342']) {
  const c = spawn('sleep', [t], {
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
    cwd: ${JSON.stringify(l3Out)},
    detached: false,
    stdio: 'ignore',
  });
  pids.push(c.pid);
}
writeFileSync(${JSON.stringify(l3Mark)}, pids.join(' '));
setInterval(() => {}, 1 << 30);
`);
  const l3Proc = spawn('bash', [join(l3Fake, 'scripts/run-npm-test.sh')], {
    cwd: l3Fake,
    env: { ...process.env, TMPDIR: l3Parent, NODE_DISABLE_COMPILE_CACHE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    shell: false,
  });
  let l3Err = '';
  l3Proc.stderr?.on('data', (c) => { l3Err += String(c); });
  for (let i = 0; i < 80 && !existsSync(l3Mark); i++) await new Promise((r) => setTimeout(r, 50));
  if (!existsSync(l3Mark) && l3Err) console.log('r138 L3 wrapper stderr:', l3Err.slice(0, 400));
  ok(existsSync(l3Mark), 'r138 L3 wrapper: hang inner started stripped-env children');
  const l3Kids = existsSync(l3Mark)
    ? readFileSync(l3Mark, 'utf8').trim().split(/\s+/).map(Number).filter((n) => n > 1)
    : [];
  ok(livePids(l3Kids).length === l3Kids.length && l3Kids.length >= 2,
    `r138 L3 wrapper: children live before leader kill (pids=${l3Kids.join(',')})`);
  const l3Owned = readdirSync(l3Parent).find((e) => e.startsWith('maker-npm-'));
  const l3Pgid = l3Owned ? join(l3Parent, l3Owned, '.maker-step-pgid') : '';
  const l3Leader = parsePgidPid(l3Pgid);
  ok(l3Leader > 1, `r138 L3 wrapper: hmac pgid file names the hang inner (${l3Leader})`);
  try { process.kill(l3Leader, 'SIGKILL'); } catch { /* gone */ }
  await Promise.race([
    new Promise<void>((resolve) => { l3Proc.once('exit', () => resolve()); }),
    new Promise<void>((r) => setTimeout(r, 4000)),
  ]);
  await new Promise((r) => setTimeout(r, 200));
  const l3Left = livePids(l3Kids);
  ok(l3Left.length === 0,
    `r138 L3 wrapper: hmac ownership reaped stripped-env orphans (left=${l3Left.join(',')})`);
  killLeftovers(l3Left);
  try { if (l3Proc.pid) process.kill(-l3Proc.pid, 'SIGKILL'); } catch { /* gone */ }
  try { rmSync(l3Parent, { recursive: true, force: true }); } catch { /* ignore */ }
  try { rmSync(l3Out, { recursive: true, force: true }); } catch { /* ignore */ }
}

// r138 M1 E1/E2: a foreign group whose cwd is the owned folder, or whose env
// contains a path under it, must survive SIGTERM when planted in the pgid file
// (no nonce, no HMAC). The old cwd/env-path checks would have killed it.
{
  const eParent = mkdtempSync(join(tmpdir(), 'r138-e12-'));
  const eProc = spawn('bash', [wrapSh], {
    env: {
      ...process.env,
      TMPDIR: eParent,
      NODE_DISABLE_COMPILE_CACHE: '1',
      MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-sleep.mjs'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let eOwned: string | null = null;
  let ePgid = '';
  for (let i = 0; i < 80 && !eOwned; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const cand = readdirSync(eParent).find((e) => e.startsWith('maker-npm-'));
    if (cand && existsSync(join(eParent, cand, MAKER_NPM_MARKER))) {
      eOwned = cand;
      ePgid = join(eParent, cand, '.maker-step-pgid');
    }
  }
  ok(!!eOwned, `r138 E1/E2: wrapper created owned folder (${eOwned})`);
  const eOwnedDir = eOwned ? join(eParent, eOwned) : eParent;
  const e2Cwd = mkdtempSync(join(tmpdir(), 'r138-e2-cwd-'));
  const e1Proc = spawn('sleep', ['30'], {
    stdio: 'ignore', cwd: eOwnedDir, detached: true,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
  });
  const e2Proc = spawn('sleep', ['30'], {
    stdio: 'ignore', cwd: e2Cwd, detached: true,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', MAKER_SPOOF_PATH: eOwnedDir },
  });
  const e1Pid = e1Proc.pid, e2Pid = e2Proc.pid;
  ok(!!e1Pid && !!e2Pid, 'r138 E1/E2: started foreign spoof sleeps');
  // Plant E1 first; after SIGTERM the file is unlinked, so E2 is a second run.
  writeFileSync(ePgid, String(e1Pid));
  eProc.kill('SIGTERM');
  await new Promise((resolve) => { eProc.once('exit', () => resolve(undefined)); });
  await new Promise((r) => setTimeout(r, 200));
  let e1Alive = false, e2Alive = false;
  try { process.kill(e1Pid!, 0); e1Alive = true; } catch { e1Alive = false; }
  try { process.kill(e2Pid!, 0); e2Alive = true; } catch { e2Alive = false; }
  ok(e1Alive, `r138 E1: foreign pid ${e1Pid} with cwd in the owned dir survived SIGTERM`);
  ok(e2Alive, `r138 E2: foreign pid ${e2Pid} with env path under the owned dir survived SIGTERM`);
  // E2 planted-pid case: a fresh wrapper, plant e2, SIGTERM.
  const e2Parent = mkdtempSync(join(tmpdir(), 'r138-e2-'));
  const e2Wrap = spawn('bash', [wrapSh], {
    env: {
      ...process.env,
      TMPDIR: e2Parent,
      NODE_DISABLE_COMPILE_CACHE: '1',
      MAKER_NPM_TEST_INNER: join(scriptsDir, 'npm-test-inner-sleep.mjs'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let e2Owned: string | null = null;
  let e2Pgid = '';
  for (let i = 0; i < 80 && !e2Owned; i++) {
    await new Promise((r) => setTimeout(r, 40));
    const cand = readdirSync(e2Parent).find((e) => e.startsWith('maker-npm-'));
    if (cand && existsSync(join(e2Parent, cand, MAKER_NPM_MARKER))) {
      e2Owned = cand;
      e2Pgid = join(e2Parent, cand, '.maker-step-pgid');
    }
  }
  ok(!!e2Owned, `r138 E2 plant: wrapper created owned folder (${e2Owned})`);
  writeFileSync(e2Pgid, String(e2Pid));
  e2Wrap.kill('SIGTERM');
  await new Promise((resolve) => { e2Wrap.once('exit', () => resolve(undefined)); });
  await new Promise((r) => setTimeout(r, 200));
  let e2Still = false;
  try { process.kill(e2Pid!, 0); e2Still = true; } catch { e2Still = false; }
  ok(e2Still, `r138 E2: foreign pid ${e2Pid} planted in the pgid file survived SIGTERM`);
  try { process.kill(-e1Pid!, 'SIGKILL'); } catch { /* gone */ }
  try { process.kill(e1Pid!, 'SIGKILL'); } catch { /* gone */ }
  try { process.kill(-e2Pid!, 'SIGKILL'); } catch { /* gone */ }
  try { process.kill(e2Pid!, 'SIGKILL'); } catch { /* gone */ }
  try { rmSync(e2Cwd, { recursive: true, force: true }); } catch { /* ignore */ }
  try { rmSync(eParent, { recursive: true, force: true }); } catch { /* ignore */ }
  try { rmSync(e2Parent, { recursive: true, force: true }); } catch { /* ignore */ }
}

// Crash-stop on the sleep stub (M10c): stopInner must still kill the stub group.
const crashParent = mkdtempSync(join(tmpdir(), 'r128-crash-'));
const crashFake = join(crashParent, 'fake');
mkdirSync(join(crashFake, 'scripts/lib'), { recursive: true });
for (const rel of [
  'scripts/run-npm-test.sh',
  'scripts/lib/npmTmp.mjs',
  'scripts/npm-test-inner-print-ncc.mjs',
  'scripts/npm-test-inner-sleep.mjs',
]) {
  cpSync(join(root, rel), join(crashFake, rel));
}
writeFileSync(join(crashFake, 'package.json'), JSON.stringify({
  name: 'r128-crash-fake', private: true, type: 'module',
  scripts: { test: 'bash scripts/run-npm-test.sh' },
}));
writeFileSync(
  join(crashFake, 'scripts/run-npm-test.mjs'),
  readFileSync(join(root, 'scripts/run-npm-test.mjs'), 'utf8')
    + "\nsetTimeout(() => { throw new Error('r128-canary-crash'); }, 800);\n",
);
const crashProc = spawn('bash', [join(crashFake, 'scripts/run-npm-test.sh')], {
  cwd: crashFake,
  env: {
    ...process.env,
    TMPDIR: crashParent,
    NODE_DISABLE_COMPILE_CACHE: '1',
    MAKER_NPM_TEST_INNER: join(crashFake, 'scripts/npm-test-inner-sleep.mjs'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
  shell: false,
});
const crashCode: number = await new Promise((resolve) => {
  const t = setTimeout(() => { try { crashProc.kill('SIGKILL'); } catch { /* */ } resolve(-1); }, 5000);
  crashProc.once('exit', (c, s) => { clearTimeout(t); resolve(c ?? (s ? 1 : 0)); });
});
await new Promise((r) => setTimeout(r, 400));
const crashLeft = leftoverPids([crashParent, crashFake]);
ok(crashCode === 1, `r128: wrapper crash exits 1 (got ${crashCode})`);
ok(!readdirSync(crashParent).some((e) => e.startsWith('maker-npm-')),
  `r128: wrapper crash removes the owned folder (left=${readdirSync(crashParent).filter((e) => e.startsWith('maker-npm-')).join(',')})`);
ok(crashLeft.length === 0, `r128: wrapper crash left no stub orphans (pids=${crashLeft.join(',')})`);
killLeftovers(crashLeft);

// Real-chain orphans: wrapper → npm → run-test-inner watchdog → detached hang suite.
const chainParent = mkdtempSync(join(tmpdir(), 'r128-chain-'));
const chainFake = join(chainParent, 'fake');
mkdirSync(join(chainFake, 'scripts/lib'), { recursive: true });
for (const rel of [
  'scripts/run-npm-test.sh',
  'scripts/run-npm-test.mjs',
  'scripts/lib/npmTmp.mjs',
  'scripts/npm-test-inner-print-ncc.mjs',
  'scripts/npm-test-inner-sleep.mjs',
]) {
  cpSync(join(root, rel), join(chainFake, rel));
}
writeFileSync(join(chainFake, 'package.json'), JSON.stringify({
  name: 'r128-chain-fake', private: true, type: 'module',
  scripts: { test: 'bash scripts/run-npm-test.sh', 'test:inner': 'node scripts/hang-inner.mjs' },
}));
writeFileSync(join(chainFake, 'scripts/hang-suite.mjs'), `import { writeFileSync } from 'node:fs';
if (process.env.HANG_IGN) {
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT', 'SIGUSR2']) process.on(s, () => {});
}
const d = process.env.HANG_MARK;
if (d) writeFileSync(d, 'alive ' + process.pid);
setInterval(() => {}, 1000);
`);
writeFileSync(join(chainFake, 'scripts/hang-inner.mjs'), `
import { runSteps, finalExitCode } from ${JSON.stringify(join(root, 'scripts/run-test-inner.mjs'))};
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const results = await runSteps(
  [[process.execPath, join(here, 'hang-suite.mjs')]],
  { timeout: 60_000, killGraceMs: 400, cwd: process.cwd() },
);
process.exit(finalExitCode(results, 1));
`);

async function chainCase(label: string, how: NodeJS.Signals | 'crash', expectRc: number, extraEnv: Record<string, string> = {}) {
  const mark = join(chainParent, `mark-${label}`);
  if (how === 'crash') {
    writeFileSync(
      join(chainFake, 'scripts/run-npm-test.mjs'),
      readFileSync(join(root, 'scripts/run-npm-test.mjs'), 'utf8')
        + "\nsetTimeout(() => { throw new Error('r128-canary-crash'); }, 800);\n",
    );
  }
  const proc = spawn('bash', [join(chainFake, 'scripts/run-npm-test.sh')], {
    cwd: chainFake,
    env: { ...process.env, TMPDIR: chainParent, NODE_DISABLE_COMPILE_CACHE: '1', HANG_MARK: mark, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    shell: false,
  });
  for (let i = 0; i < 80 && !existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(mark), `r128 chain ${label}: hang suite started`);
  let code: number;
  if (how === 'crash') {
    code = await new Promise((resolve) => {
      const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* */ } resolve(-1); }, 5000);
      proc.once('exit', (c, s) => { clearTimeout(t); resolve(c ?? (s ? 1 : 0)); });
    });
  } else {
    if (existsSync(mark)) proc.kill(how);
    code = await new Promise((resolve) => proc.once('exit', (c, s) => resolve(c ?? (s ? 1 : 0))));
  }
  await new Promise((r) => setTimeout(r, 400));
  const left = leftoverPids([chainParent, chainFake, mark]).filter((pid) => pid !== proc.pid);
  ok(code === expectRc, `r128 chain ${label}: wrapper exits ${expectRc} (got ${code})`);
  ok(!readdirSync(chainParent).some((e) => e.startsWith('maker-npm-')),
    `r128 chain ${label}: owned folder removed`);
  ok(left.length === 0, `r128 chain ${label}: no leftover suite (pids=${left.join(',')})`);
  killLeftovers(left);
}

await chainCase('TERM', 'SIGTERM', 143);
await chainCase('HUP', 'SIGHUP', 129);
await chainCase('QUIT', 'SIGQUIT', 131);
await chainCase('USR2', 'SIGUSR2', 140);
await chainCase('INT', 'SIGINT', 130);
await chainCase('IGN-TERM', 'SIGTERM', 143, { HANG_IGN: '1' });
await chainCase('CRASH', 'crash', 1);

// r135 M2: SIGTERM of the runner (and SIGINT of its group) must stop the
// watchdog and detached suite promptly and remove maker-step-*, not wait
// for the 60 s per-suite timeout.
const m2Dirs: string[] = [];
async function runnerSignalCase(
  label: string,
  how: 'term-pid' | 'int-group' | 'hup-pid' | 'quit-pid' | 'usr2-pid',
  expectRc: number,
) {
  const dir = mkdtempSync(join(tmpdir(), `r135-m2-${label}-`));
  m2Dirs.push(dir);
  writeFileSync(join(dir, 'hang-suite.mjs'), `import { writeFileSync } from 'node:fs';
const d = process.env.HANG_MARK;
if (d) writeFileSync(d, 'alive ' + process.pid);
setInterval(() => {}, 1000);
`);
  writeFileSync(join(dir, 'hang-runner.mjs'), `import { runSteps } from ${JSON.stringify(join(root, 'scripts/run-test-inner.mjs'))};
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
await runSteps(
  [[process.execPath, join(here, 'hang-suite.mjs')]],
  { timeout: 60_000, killGraceMs: 400, cwd: here, env: process.env, stdio: 'ignore' },
);
`);
  const mark = join(dir, 'mark');
  const m2Env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: dir, NODE_DISABLE_COMPILE_CACHE: '1', HANG_MARK: mark };
  delete m2Env.MAKER_STEP_PGID_FILE;
  const proc = spawn(process.execPath, [join(dir, 'hang-runner.mjs')], {
    cwd: dir,
    env: m2Env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: how === 'int-group',
    shell: false,
  });
  for (let i = 0; i < 80 && !existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(mark), `r135 M2 ${label}: hang suite started`);
  ok(readdirSync(dir).some((e) => e.startsWith('maker-step-')),
    `r135 M2 ${label}: maker-step-* dir appeared`);
  const t0 = Date.now();
  const sig = how === 'int-group' ? 'SIGINT'
    : how === 'hup-pid' ? 'SIGHUP'
    : how === 'quit-pid' ? 'SIGQUIT'
    : how === 'usr2-pid' ? 'SIGUSR2'
    : 'SIGTERM';
  if (how === 'int-group') {
    try { process.kill(-proc.pid!, 'SIGINT'); } catch { proc.kill('SIGINT'); }
  } else {
    proc.kill(sig);
  }
  const code: number = await new Promise((resolve) => {
    const t = setTimeout(() => {
      try { process.kill(-proc.pid!, 'SIGKILL'); } catch { try { proc.kill('SIGKILL'); } catch { /* */ } }
      resolve(-1);
    }, 5000);
    proc.once('exit', (c, sig) => { clearTimeout(t); resolve(c ?? (sig ? 1 : 0)); });
  });
  const ms = Date.now() - t0;
  await new Promise((r) => setTimeout(r, 200));
  const leftDirs = readdirSync(dir).filter((e) => e.startsWith('maker-step-'));
  const left = leftoverPids([dir, mark]).filter((pid) => pid !== proc.pid);
  ok(code === expectRc, `r135 M2 ${label}: runner exits ${expectRc} (got ${code})`);
  ok(ms < 4000, `r135 M2 ${label}: stopped promptly (${ms}ms), not the 60s suite timeout`);
  ok(leftDirs.length === 0, `r135 M2 ${label}: maker-step-* removed (left=${leftDirs.join(',')})`);
  ok(left.length === 0, `r135 M2 ${label}: no leftover suite (pids=${left.join(',')})`);
  killLeftovers(left);
}

await runnerSignalCase('TERM', 'term-pid', 143);
await runnerSignalCase('INT-GROUP', 'int-group', 130);
await runnerSignalCase('HUP', 'hup-pid', 129);
await runnerSignalCase('QUIT', 'quit-pid', 131);
await runnerSignalCase('USR2', 'usr2-pid', 140);

// r135/r138 M3: unwritable TMPDIR must print a summary and exit nonzero, not
// throw. chmod 0555 is still writable for root (and userns-root), so as root
// TMPDIR is a regular file and mkdtempSync fails with ENOTDIR instead.
{
  const roParent = mkdtempSync(join(tmpdir(), 'r135-m3-'));
  m2Dirs.push(roParent);
  const roDir = join(roParent, 'ro');
  writeFileSync(join(roParent, 'main.mjs'), [
    'import { main } from ' + JSON.stringify(pathToFileURL(join(scriptsDir, 'run-test-inner.mjs')).href) + ';',
    'await main({',
    '  steps: [[' + JSON.stringify(process.execPath) + ', "-e", "process.exit(0)"]],',
    '  expected: 1,',
    '  timeout: 5_000,',
    '  killGraceMs: 200,',
    '  cwd: ' + JSON.stringify(roParent) + ',',
    '});',
  ].join('\n'));
  const { chmodSync } = await import('node:fs');
  const m3AsRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (m3AsRoot) {
    writeFileSync(roDir, 'not-a-directory\n');
  } else {
    mkdirSync(roDir);
    chmodSync(roDir, 0o555);
  }
  const m3Env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: roDir, NODE_DISABLE_COMPILE_CACHE: '1' };
  delete m3Env.MAKER_NPM_TMP;
  delete m3Env.MAKER_STEP_PGID_FILE;
  const m3Run = spawnSync(process.execPath, [join(roParent, 'main.mjs')], {
    cwd: roParent,
    env: m3Env,
    encoding: 'utf8',
  });
  const m3Out = `${m3Run.stdout ?? ''}${m3Run.stderr ?? ''}`;
  ok(m3Run.status !== 0, `r135 M3: unwritable TMPDIR exits nonzero (rc=${m3Run.status})`);
  ok(/cannot create a maker-step directory/.test(m3Out) && /test:inner summary:/.test(m3Out),
    `r135 M3: prints a graceful error and a summary (out=${m3Out.replace(/\s+/g, ' ').slice(0, 220)})`);
  ok(!/Uncaught|ERR_UNHANDLED/.test(m3Out),
    'r135 M3: no uncaught EROFS/EACCES exception');
  if (!m3AsRoot) {
    try { chmodSync(roDir, 0o755); } catch { /* for cleanup */ }
  }
}

function pidsEnvHas(needles: string[], envNeedle: string): number[] {
  return leftoverPids(needles).filter((pid) => {
    try { return readFileSync(`/proc/${pid}/environ`, 'utf8').includes(envNeedle); }
    catch { return false; }
  });
}

// r135 M5 / N1 / N3: after the watchdog is already dead, a SIGTERM-ignoring
// detached suite named in the pgid file must still be SIGKILLed by the wrapper.
// This is the behaviour F1 (skip file-pgid group kill) and F3 (comment out
// stopInner SIGKILL) must fail.
{
  const m5Parent = mkdtempSync(join(tmpdir(), 'r135-m5-deadwd-'));
  m2Dirs.push(m5Parent);
  const m5Fake = join(m5Parent, 'fake');
  mkdirSync(join(m5Fake, 'scripts/lib'), { recursive: true });
  for (const rel of [
    'scripts/run-npm-test.sh',
    'scripts/run-npm-test.mjs',
    'scripts/lib/npmTmp.mjs',
    'scripts/npm-test-inner-print-ncc.mjs',
    'scripts/npm-test-inner-sleep.mjs',
  ]) {
    cpSync(join(root, rel), join(m5Fake, rel));
  }
  writeFileSync(join(m5Fake, 'package.json'), JSON.stringify({
    name: 'r135-m5-fake', private: true, type: 'module',
    scripts: { test: 'bash scripts/run-npm-test.sh', 'test:inner': 'node scripts/hang-inner.mjs' },
  }));
  writeFileSync(join(m5Fake, 'scripts/hang-suite.mjs'), `import { writeFileSync } from 'node:fs';
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT', 'SIGUSR2']) process.on(s, () => {});
const d = process.env.HANG_MARK;
if (d) writeFileSync(d, 'alive ' + process.pid);
setInterval(() => {}, 1000);
`);
  writeFileSync(join(m5Fake, 'scripts/hang-inner.mjs'), `
import { runSteps, finalExitCode } from ${JSON.stringify(join(root, 'scripts/run-test-inner.mjs'))};
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const results = await runSteps(
  [[process.execPath, join(here, 'hang-suite.mjs')]],
  { timeout: 60_000, killGraceMs: 400, cwd: process.cwd() },
);
process.exit(finalExitCode(results, 1));
`);
  const mark = join(m5Parent, 'mark');
  const proc = spawn('bash', [join(m5Fake, 'scripts/run-npm-test.sh')], {
    cwd: m5Fake,
    env: { ...process.env, TMPDIR: m5Parent, NODE_DISABLE_COMPILE_CACHE: '1', HANG_MARK: mark },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    shell: false,
  });
  for (let i = 0; i < 80 && !existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(mark), 'r135 M5 N1/N3: hang suite started');
  const ownedName = readdirSync(m5Parent).find((e) => e.startsWith('maker-npm-'));
  const pgidFile = ownedName ? join(m5Parent, ownedName, '.maker-step-pgid') : '';
  const watchdogs = pidsEnvHas([m5Parent, m5Fake, mark], 'MAKER_STEP_ARGV=');
  ok(watchdogs.length >= 1, `r135 M5 N1/N3: found watchdog (pids=${watchdogs.join(',')})`);
  for (const pid of watchdogs) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  }
  await new Promise((r) => setTimeout(r, 150));
  const suitePid = Number(readFileSync(mark, 'utf8').replace(/[^0-9]/g, ''));
  let suiteAlive = false;
  try { process.kill(suitePid, 0); suiteAlive = true; } catch { suiteAlive = false; }
  ok(suiteAlive, `r135 M5 N1/N3: suite ${suitePid} still alive after watchdog SIGKILL`);
  ok(existsSync(pgidFile) && parsePgidPid(pgidFile) === suitePid,
    'r135 M5 N1/N3: pgid file still names the live suite');
  proc.kill('SIGTERM');
  const m5Code: number = await new Promise((resolve) => {
    const t = setTimeout(() => { try { process.kill(-proc.pid!, 'SIGKILL'); } catch { try { proc.kill('SIGKILL'); } catch { /* */ } } resolve(-1); }, 5000);
    proc.once('exit', (c, sig) => { clearTimeout(t); resolve(c ?? (sig ? 1 : 0)); });
  });
  await new Promise((r) => setTimeout(r, 200));
  let suiteLeft = false;
  try { process.kill(suitePid, 0); suiteLeft = true; } catch { suiteLeft = false; }
  const m5Left = leftoverPids([m5Parent, m5Fake, mark]).filter((pid) => pid !== proc.pid);
  ok(m5Code === 143 || m5Code === 1, `r135 M5 N1/N3: wrapper exits after reaping the suite (rc=${m5Code})`);
  ok(!suiteLeft, `r135 M5 N1/N3: wrapper SIGKILL'd the orphan suite after the watchdog died`);
  ok(m5Left.length === 0, `r135 M5 N1/N3: no leftovers (pids=${m5Left.join(',')})`);
  killLeftovers(m5Left);
}

// r135 M5 / N4: SIGTERM of the watchdog itself must stop the detached suite
// (F4 removes those handlers after install).
{
  const dir = mkdtempSync(join(tmpdir(), 'r135-m5-n4-'));
  m2Dirs.push(dir);
  const mark = join(dir, 'mark');
  writeFileSync(join(dir, 'hang-suite.mjs'), `import { writeFileSync } from 'node:fs';
const d = process.env.HANG_MARK;
if (d) writeFileSync(d, 'alive ' + process.pid);
setInterval(() => {}, 1000);
`);
  writeFileSync(join(dir, 'hang-runner.mjs'), `import { runSteps } from ${JSON.stringify(join(root, 'scripts/run-test-inner.mjs'))};
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
await runSteps(
  [[process.execPath, join(here, 'hang-suite.mjs')]],
  { timeout: 60_000, killGraceMs: 400, cwd: here, env: process.env, stdio: 'ignore' },
);
`);
  const proc = spawn(process.execPath, [join(dir, 'hang-runner.mjs')], {
    cwd: dir,
    env: (() => { const e: NodeJS.ProcessEnv = { ...process.env, TMPDIR: dir, NODE_DISABLE_COMPILE_CACHE: '1', HANG_MARK: mark }; delete e.MAKER_STEP_PGID_FILE; return e; })(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const n4Exit = new Promise<number>((resolve) => {
    proc.once('exit', (c, sig) => resolve(c ?? (sig ? 1 : 0)));
  });
  for (let i = 0; i < 80 && !existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(mark), 'r135 M5 N4: hang suite started');
  const suitePid = Number(readFileSync(mark, 'utf8').replace(/[^0-9]/g, ''));
  const watchdogs = pidsEnvHas([dir, mark], 'MAKER_STEP_ARGV=');
  ok(watchdogs.length >= 1, `r135 M5 N4: found watchdog (pids=${watchdogs.join(',')})`);
  for (const pid of watchdogs) {
    try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ }
  }
  const t0 = Date.now();
  for (let i = 0; i < 40; i++) {
    let alive = false;
    try { process.kill(suitePid, 0); alive = true; } catch { alive = false; }
    if (!alive) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const ms = Date.now() - t0;
  let suiteLeft = false;
  try { process.kill(suitePid, 0); suiteLeft = true; } catch { suiteLeft = false; }
  ok(!suiteLeft, `r135 M5 N4: watchdog SIGTERM stopped the suite in ${ms}ms`);
  const code: number = await Promise.race([
    n4Exit,
    new Promise<number>((resolve) => setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch { /* */ }
      resolve(-1);
    }, 5000)),
  ]);
  ok(code !== -1, `r135 M5 N4: hang-runner exited after watchdog stop (rc=${code})`);
  killLeftovers(leftoverPids([dir, mark]).filter((pid) => pid !== proc.pid));
}

// r135 M5 / N5: a watchdog process.exit() (no signal) must still stop the
// suite via the exit hook (F5 replaces that hook with clearPgidFile only).
{
  const dir = mkdtempSync(join(tmpdir(), 'r135-m5-n5-'));
  m2Dirs.push(dir);
  const mark = join(dir, 'mark');
  const stepDir = mkdtempSync(join(dir, 'maker-step-'));
  const pgidFile = join(stepDir, '.maker-step-pgid');
  writeFileSync(join(dir, 'hang-suite.mjs'), `import { writeFileSync } from 'node:fs';
const d = process.env.HANG_MARK;
if (d) writeFileSync(d, 'alive ' + process.pid);
setInterval(() => {}, 1000);
`);
  writeFileSync(join(dir, 'watchdog.cjs'), STEP_WATCHDOG + '\nsetTimeout(() => process.exit(1), 800);\n');
  const wd = spawn(process.execPath, [join(dir, 'watchdog.cjs')], {
    cwd: dir,
    env: {
      ...process.env,
      TMPDIR: dir,
      NODE_DISABLE_COMPILE_CACHE: '1',
      HANG_MARK: mark,
      MAKER_STEP_ARGV: JSON.stringify([process.execPath, join(dir, 'hang-suite.mjs')]),
      MAKER_STEP_TIMEOUT: '60000',
      MAKER_STEP_GRACE: '400',
      MAKER_STEP_PGID_FILE: pgidFile,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 80 && !existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(mark), 'r135 M5 N5: hang suite started');
  const suitePid = Number(readFileSync(mark, 'utf8').replace(/[^0-9]/g, ''));
  const wdCode: number = await new Promise((resolve) => {
    const t = setTimeout(() => { try { wd.kill('SIGKILL'); } catch { /* */ } resolve(-1); }, 3000);
    wd.once('exit', (c, sig) => { clearTimeout(t); resolve(c ?? (sig ? 1 : 0)); });
  });
  await new Promise((r) => setTimeout(r, 150));
  let suiteLeft = false;
  try { process.kill(suitePid, 0); suiteLeft = true; } catch { suiteLeft = false; }
  ok(wdCode === 1, `r135 M5 N5: watchdog process.exit finished (rc=${wdCode})`);
  ok(!suiteLeft, `r135 M5 N5: exit hook stopped the suite (pid=${suitePid})`);
  killLeftovers(leftoverPids([dir, mark]).filter((pid) => pid !== wd.pid));
}

// r138 N6: a SIGTERM-ignoring suite must still die when the watchdog is
// SIGTERM'd — stopSuite's SIGKILL is what reaps it. F6 comments that
// SIGKILL out (text kept) and this case must go red.
{
  const dir = mkdtempSync(join(tmpdir(), 'r138-n6-'));
  m2Dirs.push(dir);
  const mark = join(dir, 'mark');
  writeFileSync(join(dir, 'hang-suite.mjs'), `import { writeFileSync } from 'node:fs';
process.on('SIGTERM', () => {});
process.on('SIGINT', () => {});
const d = process.env.HANG_MARK;
if (d) writeFileSync(d, 'alive ' + process.pid);
setInterval(() => {}, 1000);
`);
  writeFileSync(join(dir, 'hang-runner.mjs'), `import { runSteps } from ${JSON.stringify(join(root, 'scripts/run-test-inner.mjs'))};
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
await runSteps(
  [[process.execPath, join(here, 'hang-suite.mjs')]],
  { timeout: 60_000, killGraceMs: 400, cwd: here, env: process.env, stdio: 'ignore' },
);
`);
  const proc = spawn(process.execPath, [join(dir, 'hang-runner.mjs')], {
    cwd: dir,
    env: (() => { const e: NodeJS.ProcessEnv = { ...process.env, TMPDIR: dir, NODE_DISABLE_COMPILE_CACHE: '1', HANG_MARK: mark }; delete e.MAKER_STEP_PGID_FILE; return e; })(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const n6Exit = new Promise<number>((resolve) => {
    proc.once('exit', (c, sig) => resolve(c ?? (sig ? 1 : 0)));
  });
  for (let i = 0; i < 80 && !existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
  ok(existsSync(mark), 'r138 N6: SIGTERM-ignoring hang suite started');
  const suitePid = Number(readFileSync(mark, 'utf8').replace(/[^0-9]/g, ''));
  const watchdogs = pidsEnvHas([dir, mark], 'MAKER_STEP_ARGV=');
  ok(watchdogs.length >= 1, `r138 N6: found watchdog (pids=${watchdogs.join(',')})`);
  const t0 = Date.now();
  for (const pid of watchdogs) {
    try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ }
  }
  for (let i = 0; i < 40; i++) {
    let alive = false;
    try { process.kill(suitePid, 0); alive = true; } catch { alive = false; }
    if (!alive) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const ms = Date.now() - t0;
  let suiteLeft = false;
  try { process.kill(suitePid, 0); suiteLeft = true; } catch { suiteLeft = false; }
  ok(!suiteLeft, `r138 N6: watchdog SIGKILL reaped the SIGTERM-ignoring suite in ${ms}ms`);
  ok(ms < 2000, `r138 N6: reaped promptly (${ms}ms), not the 60s suite timeout`);
  const code: number = await Promise.race([
    n6Exit,
    new Promise<number>((resolve) => setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch { /* */ }
      resolve(-1);
    }, 5000)),
  ]);
  ok(code !== -1, `r138 N6: hang-runner exited after watchdog stop (rc=${code})`);
  killLeftovers(leftoverPids([dir, mark]).filter((pid) => pid !== proc.pid));
}

// Restore env
if (prevTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = prevTmp;
if (prevOwned === undefined) delete process.env.MAKER_NPM_TMP; else process.env.MAKER_NPM_TMP = prevOwned;
if (prevTok === undefined) delete process.env.MAKER_NPM_TOKEN; else process.env.MAKER_NPM_TOKEN = prevTok;
if (prevPar === undefined) delete process.env.MAKER_NPM_PARENT_TMP; else process.env.MAKER_NPM_PARENT_TMP = prevPar;
for (const d of [parent, sigParent, zeroParent, relCwd, failParent, shellParent, mainParent, termParent,
  r128Parent, m7eParent, hupParent, quitParent, usr2Parent, crashParent, chainParent, decoyParent, strayParent, d5Parent, ...m2Dirs]) {
  try { rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(`\ntmpdir-canary: ${passes} passed, ${fails} failed`);
if (fails) process.exit(1);

/** npm test entry (Gauge r115–r117): private maker-npm-* TMPDIR; NODE_COMPILE_CACHE inside it.
 * Known limitation: the outer npm CLI enables compile cache in
 * $TMPDIR/node-compile-cache before this file or any package.json/.npmrc
 * runs (npm lib/cli.js → module.enableCompileCache()). That write cannot
 * be redirected from inside the repo; see scripts/run-npm-test.sh header.
 * The inner run sets NODE_DISABLE_COMPILE_CACHE=1 so children do not write a
 * compile cache. Callers should start the outer command the same way (or with a
 * private NODE_COMPILE_CACHE), because npm enables its cache before reading the repo:
 *   NODE_DISABLE_COMPILE_CACHE=1 npm test
 * Never move/rename/delete anything in the caller's TMPDIR.
 */
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, readFileSync, existsSync, unlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, isAbsolute, relative } from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { removeOwnedNpmTmp, writeOwnedNpmMarker } from './lib/npmTmp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const parentReal = process.env.MAKER_NPM_PARENT_TMP
  ? realpathSync(process.env.MAKER_NPM_PARENT_TMP)
  : realpathSync(process.env.TMPDIR || tmpdir());

let ownedReal;
if (process.env.MAKER_NPM_BOOTSTRAP) {
  ownedReal = realpathSync(process.env.MAKER_NPM_BOOTSTRAP);
} else {
  const owned = mkdtempSync(join(parentReal, 'maker-npm-'));
  ownedReal = realpathSync(owned);
}

const token = randomBytes(32).toString('hex');
writeOwnedNpmMarker(ownedReal, token);

// Owned folder exists from this point. Clean it on every exit path (fail(),
// catchable termination signals, child exit, process.exit, uncaught crash).
// Gauge r125: SIGHUP/SIGQUIT/SIGUSR2 used to leak the folder and orphan the
// detached inner run; an uncaught wrapper crash cleaned the folder but left
// the inner group running.
let cleaning = false;
let child;
const SUITE_PGID_FILE = () => join(ownedReal, '.maker-step-pgid');
const syncPause = (ms) => { const a = new Int32Array(new SharedArrayBuffer(4)); Atomics.wait(a, 0, 0, ms); };
const killGroup = (pid, sig, fallback = false) => {
  if (!pid) return;
  try { process.kill(-pid, sig); } catch {
    // Fallback kill(pid) only for the wrapper's in-memory child, never for a
    // pid read from the pgid file (that file can be planted with a decoy).
    if (fallback) {
      try { process.kill(pid, sig); } catch { /* already gone */ }
    }
  }
};
const suitePgidRecord = () => {
  const f = SUITE_PGID_FILE();
  if (!existsSync(f)) return { pid: 0, starttime: 0, hmac: '' };
  const parts = readFileSync(f, 'utf8').trim().split(/[ \t]+/);
  const pid = Number.parseInt(parts[0] ?? '', 10);
  const starttime = Number.parseInt(parts[1] ?? '', 10);
  const hmac = parts[2] ?? '';
  return {
    pid: Number.isInteger(pid) && pid > 1 ? pid : 0,
    starttime: Number.isInteger(starttime) && starttime > 0 ? starttime : 0,
    hmac: /^[0-9a-f]{64}$/.test(hmac) ? hmac : '',
  };
};
const hmacFor = (pid, starttime, nonce) => {
  if (!nonce || !pid || !starttime) return '';
  return createHmac('sha256', nonce).update(`${pid}:${starttime}`).digest('hex');
};
const procStartTime = (pid) => {
  try {
    const st = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const i = st.lastIndexOf(')');
    if (i < 0) return 0;
    const n = Number.parseInt(st.slice(i + 2).split(' ')[19] ?? '', 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 0; }
};
const procPgid = (pid) => {
  try {
    const st = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const i = st.lastIndexOf(')');
    if (i < 0) return 0;
    const n = Number.parseInt(st.slice(i + 2).split(' ')[2] ?? '', 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 0; }
};
const groupMembers = (pgid) => {
  if (!pgid) return [];
  const out = [];
  try {
    for (const e of readdirSync('/proc')) {
      if (!/^\d+$/.test(e)) continue;
      const pid = Number(e);
      if (procPgid(pid) === pgid) out.push(pid);
    }
  } catch { /* /proc raced */ }
  return out;
};
const envHasNonce = (pid, nonce) => {
  if (!nonce) return false;
  try {
    const env = readFileSync(`/proc/${pid}/environ`);
    const needle = Buffer.from(`MAKER_RUN_NONCE=${nonce}\0`);
    return env.includes(needle);
  } catch { return false; }
};
const unlinkSuitePgidFile = () => {
  try { unlinkSync(SUITE_PGID_FILE()); } catch { /* already gone */ }
};
const ppidOf = (pid) => {
  const st = readFileSync(`/proc/${pid}/status`, 'utf8');
  const m = /^PPid:\s*(\d+)/m.exec(st);
  return m ? Number(m[1]) : 0;
};
const isDescendantOf = (pid, ancestor) => {
  let cur = pid;
  const seen = new Set();
  while (cur > 1 && !seen.has(cur)) {
    if (cur === ancestor) return true;
    seen.add(cur);
    try { cur = ppidOf(cur); } catch { return false; }
  }
  return false;
};
/** Ownership is the per-run MAKER_RUN_NONCE (set on spawn) and/or an HMAC of
 * (pid, starttime) written by our watchdog, not cwd or "any env path under
 * the owned dir" (those were spoofable by a same-uid actor, Gauge r138 #2).
 * A raw number in the pgid file is never enough (r135 M1 / D5).
 * Residual: a same-uid actor who can read the nonce from /proc/<child>/environ
 * or rewrite /proc/self/environ via /proc/self/mem can still forge ownership;
 * we do not try to close that (README).
 */
const ownedGroup = (rec, childPid, nonce) => {
  const pid = rec.pid;
  if (!Number.isInteger(pid) || pid <= 1) return false;
  const members = groupMembers(pid);
  const live = [pid, ...members].filter((p, i, a) => a.indexOf(p) === i);
  if (Number.isInteger(childPid) && childPid > 1) {
    if (pid === childPid) return true;
    if (isDescendantOf(pid, childPid)) return true;
    if (live.some((p) => p === childPid || isDescendantOf(p, childPid))) return true;
  }
  if (nonce && live.some((p) => envHasNonce(p, nonce))) return true;
  // Leader gone, but the file still carries a watchdog HMAC we can verify.
  // /proc/<pid> missing (or starttime still matches) means this is our group,
  // not a reused pid. A planted record without a valid HMAC is rejected.
  const expect = hmacFor(rec.pid, rec.starttime, nonce);
  if (expect && rec.hmac && rec.hmac === expect && rec.starttime > 0) {
    const st = procStartTime(rec.pid);
    if (st === 0 || st === rec.starttime) return true;
  }
  return false;
};
// The inner runner's watchdog spawns each suite detached (its own group) so a
// per-suite timeout can SIGKILL the suite without killing the runner. The
// wrapper must therefore kill that suite group too — but only after proving
// the file pgid belongs to our spawned child. SIGTERM first, a short pause
// so the watchdog can stop the suite, then SIGKILL (r128 #1: sending both
// immediately left the detached suite running). Then unlink the file.
const stopInner = () => {
  const childPid = child?.pid;
  const nonce = token;
  const rec = suitePgidRecord();
  const suite = rec.pid;
  // In-memory child may use the pid fallback; a file-read suite pgid may not,
  // and is group-killed only when ownedGroup confirms it is ours — including
  // when the leader has exited but group members still live (Gauge r138 #1).
  if (childPid) killGroup(childPid, 'SIGTERM', true);
  if (suite && suite !== childPid) {
    if (ownedGroup(rec, childPid, nonce)) killGroup(suite, 'SIGTERM', false);
    else unlinkSuitePgidFile();
  }
  syncPause(200);
  if (childPid) killGroup(childPid, 'SIGKILL', true);
  if (suite && suite !== childPid && ownedGroup(rec, childPid, nonce)) {
    killGroup(suite, 'SIGKILL', false);
  }
  // Re-read: a late-written pgid file, or a pid the first read missed.
  // Still no fallback, and still no group-kill of an unverified file pgid.
  const late = suitePgidRecord();
  if (late.pid && late.pid !== childPid && late.pid !== suite) {
    if (ownedGroup(late, childPid, nonce)) {
      killGroup(late.pid, 'SIGTERM', false);
      syncPause(100);
      killGroup(late.pid, 'SIGKILL', false);
    }
  }
  unlinkSuitePgidFile();
};
const cleanup = () => {
  if (cleaning) return;
  cleaning = true;
  stopInner();
  removeOwnedNpmTmp({ owned: ownedReal, token, parentTmp: parentReal });
};
process.on('exit', cleanup);

const fail = (msg) => {
  console.error(`run-npm-test: ${msg}`);
  cleanup();
  process.exit(2);
};

const ncc = process.env.NODE_COMPILE_CACHE && process.env.NODE_COMPILE_CACHE.startsWith(ownedReal)
  ? process.env.NODE_COMPILE_CACHE
  : join(ownedReal, 'node-compile-cache');
mkdirSync(ncc, { recursive: true });
process.env.NODE_COMPILE_CACHE = ncc;
process.env.TMPDIR = ownedReal;

const env = {
  ...process.env,
  TMPDIR: ownedReal,
  NODE_COMPILE_CACHE: ncc,
  NODE_DISABLE_COMPILE_CACHE: '1',
  MAKER_NPM_TMP: ownedReal,
  MAKER_NPM_TOKEN: token,
  MAKER_NPM_PARENT_TMP: parentReal,
  MAKER_RUN_NONCE: token,
};
delete env.MAKER_NPM_BOOTSTRAP; // children should not re-bootstrap

// MAKER_NPM_TEST_INNER must be an absolute path whose realpath equals one of
// the two stubs listed below (exact list, not basename). Spawn a fixed argv
// (node <file>) with shell:false — never sh -c of the env value (M1).
// scripts/fixtures/x/npm-test-inner-print-ncc.mjs is a same-basename decoy
// and must be rejected (Gauge r121 #3).
const ALLOWED_INNER_STUBS = new Set([
  realpathSync(join(root, 'scripts', 'npm-test-inner-print-ncc.mjs')),
  realpathSync(join(root, 'scripts', 'npm-test-inner-sleep.mjs')),
]);
const stub = process.env.MAKER_NPM_TEST_INNER;
if (stub) {
  if (!isAbsolute(stub)) fail(`MAKER_NPM_TEST_INNER must be an absolute path (got ${stub})`);
  let stubReal;
  try { stubReal = realpathSync(stub); } catch { fail(`MAKER_NPM_TEST_INNER is not a readable file: ${stub}`); }
  const scriptsReal = realpathSync(join(root, 'scripts'));
  const rel = relative(scriptsReal, stubReal);
  if (rel.startsWith('..') || isAbsolute(rel)) fail('MAKER_NPM_TEST_INNER must be a file under scripts/');
  if (!ALLOWED_INNER_STUBS.has(stubReal)) fail(`MAKER_NPM_TEST_INNER is not an allowlisted stub (${stubReal})`);
  child = spawn(process.execPath, [stubReal], { env, stdio: 'inherit', cwd: root, shell: false, detached: true });
} else {
  env.MAKER_STEP_PGID_FILE = SUITE_PGID_FILE();
  child = spawn('npm', ['run', 'test:inner', '--silent'], {
    env, stdio: 'inherit', cwd: root, shell: false, detached: true,
  });
}

const TERM_SIGNALS = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGQUIT: 131,
  SIGTERM: 143,
  SIGUSR2: 140,
};

const forward = (sig, code) => {
  const pid = child.pid;
  if (pid) {
    try { process.kill(-pid, sig); } catch {
      try { process.kill(pid, sig); } catch { /* already gone */ }
    }
  }
  const finish = () => { cleanup(); process.exit(code); };
  if (child.exitCode !== null || child.signalCode) finish();
  else child.once('exit', finish);
};

for (const [sig, code] of Object.entries(TERM_SIGNALS)) {
  process.on(sig, () => forward(sig, code));
}

child.on('exit', (status, signal) => {
  cleanup();
  if (signal && TERM_SIGNALS[signal] != null) process.exit(TERM_SIGNALS[signal]);
  process.exit(status ?? 1);
});

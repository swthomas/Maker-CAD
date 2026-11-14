/** test:inner runner (code review M2): run every suite, collect failures, print a
 * combined summary, exit non-zero if any failed. Stdio is inherited so each
 * suite's own "ok" lines are unchanged. Does not stop at the first failure.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { mkdtempSync, realpathSync, rmSync, unlinkSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'node_modules', '.bin');

/** Exact previous test:inner && chain, in order. */
export const STEPS = [
  ["tsc", "--noEmit"],
  ["tsx", "scripts/test-sketch.ts"],
  ["tsx", "scripts/test-sketch2.ts"],
  ["tsx", "scripts/validate-exports.ts"],
  ["tsx", "scripts/test-cad.ts"],
  ["tsx", "scripts/test-import.ts"],
  ["node", "scripts/ui-smoke.mjs"],
  ["node", "scripts/ui-import.mjs"],
  ["node", "scripts/ui-sketch.mjs"],
  ["tsx", "scripts/test-kernel.ts"],
  ["tsx", "scripts/ui-solid.mts"],
  ["tsx", "scripts/test-view.ts"],
  ["tsx", "scripts/test-assembly.ts"],
  ["tsx", "scripts/ui-assembly.mts"],
  ["tsx", "scripts/ui-regress-p3.mts"],
  ["tsx", "scripts/test-inspect.ts"],
  ["tsx", "scripts/ui-inspect.mts"],
  ["tsx", "scripts/test-drawing.ts"],
  ["tsx", "scripts/ui-drawing.mts"],
  ["tsx", "scripts/test-sheetmetal.ts"],
  ["tsx", "scripts/ui-sheetmetal.mts"],
  ["tsx", "scripts/test-phase7.ts"],
  ["tsx", "scripts/ui-phase7.mts"],
  ["tsx", "scripts/test-photoreal.ts"],
  ["tsx", "scripts/ui-photoreal.mts"],
  ["tsx", "scripts/test-design-json.ts"],
  ["tsx", "scripts/test-tcf-design.ts"],
  ["tsx", "scripts/test-profile-shape.ts"],
  ["tsx", "scripts/test-shape-kinds.ts"],
  ["tsx", "scripts/test-loft.ts"],
  ["tsx", "scripts/test-tcf-1b-items.ts"],
  ["tsx", "scripts/test-tcf-states-recess.ts"],
  ["tsx", "scripts/test-metal-vendor.ts"],
  ["tsx", "scripts/test-import-looks.ts"],
  ["tsx", "scripts/copper-sanity.mts"],
  ["tsx", "scripts/oak-sanity.mts"],
  ["tsx", "scripts/wood-sanity.mts"],
  ["tsx", "scripts/looks-preview.mts"],
  ["tsx", "scripts/test-tex-worker.mts"],
  ["tsx", "scripts/ui-design-json.mts"],
  ["tsx", "scripts/ui-design-notes.mts"],
  ["tsx", "scripts/ui-import-url.mts"],
  ["tsx", "scripts/test-cutlist-live.mts"],
  ["tsx", "scripts/test-deltae.mts"],
  ["tsx", "scripts/test-param-exact.ts"],
  ["tsx", "scripts/test-bom-lines.ts"],
  ["tsx", "scripts/test-wrapped-edges.ts"],
  ["tsx", "scripts/test-bench-r5.ts"],
  ["tsx", "scripts/test-exact-bbox.mts"],
  ["tsx", "scripts/test-clip-planes.mts"],
  ["tsx", "scripts/test-buried-edges.mts"],
  ["tsx", "scripts/test-gl-view.mts"],
  ["tsx", "scripts/test-gl-swiftshader.mts"],
  ["tsx", "scripts/test-inhole-guards.ts"],
  ["tsx", "scripts/test-shell-sleeve.mts"],
  ["tsx", "scripts/test-trim-guards.mts"],
  ["tsx", "scripts/test-step-inlay.mts"],
  ["tsx", "scripts/test-eye-inside.mts"],
  ["tsx", "scripts/test-gap-ao.mts"],
  ["tsx", "scripts/test-pull-hint-tint.mts"],
  ["tsx", "scripts/test-agree-ao-tint.mts"],
  ["tsx", "scripts/test-extrude-gap-prefilter.mts"],
  ["tsx", "scripts/dim-audit.mts"],
  ["tsx", "scripts/test-tmpdir-canary.mts"],
];

/** Pinned suite count (Gauge r121 #5). A literal, not STEPS.length, so
 * dropping a step from STEPS still fails the run.
 */
export const EXPECTED_INNER_SUITES = 64;

/** Default per-suite timeout; override with MAKER_TEST_INNER_TIMEOUT_MS. */
export const DEFAULT_INNER_TIMEOUT_MS = 600_000;

/** Node setTimeout / spawnSync timeout must be an unsigned 32-bit integer.
 * Values above 2^31-1 emit TimeoutOverflowWarning and fire after 1 ms.
 */
export const MAX_TIMER_MS = 2_147_483_647;

/** After SIGTERM at the suite timeout, wait this long then SIGKILL (Gauge r125). */
export const INNER_KILL_GRACE_MS = 5_000;

/** Largest per-suite timeout that still leaves room for grace + spawnSync slack. */
export function timeoutCapMs(grace = INNER_KILL_GRACE_MS) {
  const g = Number.isFinite(grace) && grace >= 1 ? Math.floor(grace) : INNER_KILL_GRACE_MS;
  return Math.max(1, MAX_TIMER_MS - g - 2_000);
}

/** Floor a timeout to a whole millisecond; fall back if non-finite or the result is
 * < 1 (so 0.5 and 1e-9 do not become a 1 ms kill-all); clamp so timers stay in range.
 * The user knob is MAKER_TEST_INNER_TIMEOUT_MS (spawnStep always overwrites the
 * internal MAKER_STEP_TIMEOUT with this sanitised value). */
export function sanitizeTimeoutMs(n, fallback = DEFAULT_INNER_TIMEOUT_MS, cap = timeoutCapMs()) {
  if (!Number.isFinite(n)) return fallback;
  const r = Math.floor(n);
  if (r < 1) return fallback;
  return Math.min(r, cap);
}

/** Parse an env timeout: no trimming, and only a whole decimal with no
 * leading zeros (lone "0" is allowed, then sanitize falls back). Scientific
 * notation, signs, units, padding and "10." are rejected (Gauge r138 M4). */
function parseStrictMs(raw) {
  if (!/^(0|[1-9][0-9]*)$/.test(String(raw))) return Number.NaN;
  return Number(raw);
}

function warnTimeoutFallback(raw) {
  console.error(
    `run-test-inner: MAKER_TEST_INNER_TIMEOUT_MS=${JSON.stringify(String(raw))} is not a positive whole decimal millisecond count; using the default ${DEFAULT_INNER_TIMEOUT_MS}`,
  );
}

export function innerTimeoutMs(env = process.env) {
  const raw = env.MAKER_TEST_INNER_TIMEOUT_MS;
  if (raw == null) return DEFAULT_INNER_TIMEOUT_MS;
  const n = parseStrictMs(raw);
  // Unset is the only silent default. Any other unusable env string (blank,
  // whitespace, 1e3, 5e9, " 10 ", "+10", "10.", "10ms", "00010", hex/octal,
  // or "0") warns on stderr and falls back (Gauge r125 / r138 M4). Numeric
  // sanitizeTimeoutMs still floors and clamps; the 0.9 → default vs 1 → 1 ms
  // cliff is unchanged (policy item C).
  if (!Number.isFinite(n)) {
    warnTimeoutFallback(raw);
    return DEFAULT_INNER_TIMEOUT_MS;
  }
  const out = sanitizeTimeoutMs(n);
  if (out === DEFAULT_INNER_TIMEOUT_MS && n < 1) warnTimeoutFallback(raw);
  return out;
}


/** Watchdog: run one step, SIGTERM at timeout, SIGKILL after the grace period. */
const STEP_WATCHDOG = `
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const crypto = require('node:crypto');
const argv = JSON.parse(process.env.MAKER_STEP_ARGV);
const timeout = Number(process.env.MAKER_STEP_TIMEOUT);
const grace = Number(process.env.MAKER_STEP_GRACE);
const [cmd, ...args] = argv;
const childEnv = { ...process.env };
delete childEnv.MAKER_STEP_ARGV;
delete childEnv.MAKER_STEP_TIMEOUT;
delete childEnv.MAKER_STEP_GRACE;
const child = spawn(cmd, args, { stdio: 'inherit', cwd: process.cwd(), env: childEnv, shell: false, detached: true });
const pid = child.pid;
const pgidFile = process.env.MAKER_STEP_PGID_FILE;
if (pgidFile && pid) {
  try {
    const st = (() => {
      const raw = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
      const i = raw.lastIndexOf(')');
      if (i < 0) return 0;
      const n = Number.parseInt(raw.slice(i + 2).split(' ')[19] || '', 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    })();
    const nonce = process.env.MAKER_RUN_NONCE || '';
    const hmac = nonce && st ? crypto.createHmac('sha256', nonce).update(String(pid) + ':' + String(st)).digest('hex') : '';
    fs.writeFileSync(pgidFile, hmac ? (String(pid) + ' ' + st + ' ' + hmac) : String(pid));
  } catch { /* best-effort */ }
}
function stopSuite() {
  // Fallback kill(pid) is only for the in-memory spawned pid, never a re-read
  // of the pgid file (a decoy could have been written there).
  if (!pid) return;
  try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
  try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
}
function clearPgidFile() {
  if (!pgidFile) return;
  try { fs.unlinkSync(pgidFile); } catch { /* already gone */ }
}
let settled = false;
function finish(code, signal) {
  if (settled) return;
  settled = true;
  // Reap leftover members of the detached group if the leader already exited
  // (e.g. sh -c 'sleep & exit') so they do not leak (Gauge r138 L1/L3).
  stopSuite();
  clearPgidFile();
  if (signal) process.exit(1);
  process.exit(code == null ? 1 : code);
}
child.on('exit', (code, signal) => finish(code, signal));
child.on('error', (err) => {
  if (!settled) {
    if (err && err.message) process.stderr.write(err.message + '\\n');
    finish(1, null);
  }
});
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT', 'SIGUSR2']) {
  process.on(sig, () => { stopSuite(); finish(1, sig); });
}
process.on('exit', () => { if (!settled) stopSuite(); clearPgidFile(); });
if (Number.isFinite(timeout) && timeout > 0) {
  setTimeout(() => {
    if (settled) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    setTimeout(() => {
      if (settled) return;
      try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
    }, grace);
  }, timeout);
}
`;
export { STEP_WATCHDOG };

function effectiveTimeoutMs(opts = {}) {
  const n = opts.timeout;
  if (n == null || !Number.isFinite(n) || n <= 0) return innerTimeoutMs(opts.env ?? process.env);
  return sanitizeTimeoutMs(n, DEFAULT_INNER_TIMEOUT_MS, timeoutCapMs(opts.killGraceMs ?? INNER_KILL_GRACE_MS));
}

/** When the wrapper has not set MAKER_STEP_PGID_FILE, give this run its own
 * directory under TMPDIR (never $TMPDIR/.maker-step-pgid, which concurrent
 * test:inner callers would share). Removing this run's file and dir is
 * allowed, like the wrapper's maker-npm-* folder. */
function openStepPgidDir(env) {
  const parent = env.TMPDIR || env.MAKER_NPM_TMP || tmpdir();
  try {
    const dir = mkdtempSync(join(parent, 'maker-step-'));
    return { dir, file: join(dir, '.maker-step-pgid') };
  } catch (err) {
    const code = err && err.code ? err.code : 'ERR';
    const error = new Error(`run-test-inner: cannot create a maker-step directory under ${parent} (${code})`);
    error.code = code;
    error.cause = err;
    error.stepDir = true;
    throw error;
  }
}

function closeStepPgidDir(dir) {
  if (!dir) return;
  try { unlinkSync(join(dir, '.maker-step-pgid')); } catch { /* already gone */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
}

const RUNNER_SIG_EXIT = {
  SIGTERM: 143,
  SIGINT: 130,
  SIGHUP: 129,
  SIGQUIT: 131,
  SIGUSR2: 140,
};

const activeStepDirs = new Set();
const trackedPgidFiles = new Set();
let runnerCleanupInstalled = false;

const runnerSyncPause = (ms) => {
  const a = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(a, 0, 0, ms);
};

function descendantPids(rootPid = process.pid) {
  const childrenOf = new Map();
  for (const e of readdirSync('/proc')) {
    if (!/^\d+$/.test(e)) continue;
    const pid = Number(e);
    if (pid === rootPid) continue;
    try {
      const st = readFileSync(`/proc/${pid}/status`, 'utf8');
      const m = /^PPid:\s*(\d+)/m.exec(st);
      if (!m) continue;
      const ppid = Number(m[1]);
      if (!childrenOf.has(ppid)) childrenOf.set(ppid, []);
      childrenOf.get(ppid).push(pid);
    } catch { /* gone */ }
  }
  const out = [];
  const stack = [...(childrenOf.get(rootPid) ?? [])];
  while (stack.length) {
    const pid = stack.pop();
    out.push(pid);
    stack.push(...(childrenOf.get(pid) ?? []));
  }
  return out;
}

function readTrackedPgid(file) {
  try {
    const n = Number.parseInt(readFileSync(file, 'utf8').trim(), 10);
    return Number.isInteger(n) && n > 1 ? n : 0;
  } catch { return 0; }
}

function killPidGroup(pid, sig) {
  if (!pid || pid <= 1) return;
  try { process.kill(-pid, sig); } catch {
    try { process.kill(pid, sig); } catch { /* already gone */ }
  }
}

/** Stop the in-flight watchdog and its detached suite, then remove any
 * maker-step-* dirs this runner created (Gauge r135 M2). SIGKILL of this
 * process still cannot run handlers; the wrapper's folder cleanup covers
 * that path when we were started under npm test. */
function stopActiveSteps() {
  const suitePids = [];
  for (const f of trackedPgidFiles) {
    const n = readTrackedPgid(f);
    if (n) suitePids.push(n);
  }
  const kids = descendantPids(process.pid);
  for (const pid of [...kids, ...suitePids]) killPidGroup(pid, 'SIGTERM');
  runnerSyncPause(150);
  for (const pid of [...kids, ...suitePids]) killPidGroup(pid, 'SIGKILL');
  for (const dir of activeStepDirs) closeStepPgidDir(dir);
  activeStepDirs.clear();
}

function installRunnerCleanup() {
  if (runnerCleanupInstalled) return;
  runnerCleanupInstalled = true;
  for (const [sig, code] of Object.entries(RUNNER_SIG_EXIT)) {
    process.on(sig, () => {
      stopActiveSteps();
      process.exit(code);
    });
  }
}

function spawnStep(cmd, args, opts, timeout, grace) {
  installRunnerCleanup();
  const env = { ...(opts.env ?? process.env) };
  const t = sanitizeTimeoutMs(timeout);
  const g = sanitizeTimeoutMs(grace, INNER_KILL_GRACE_MS, timeoutCapMs(0));
  env.MAKER_STEP_ARGV = JSON.stringify([cmd, ...args]);
  env.MAKER_STEP_TIMEOUT = String(t);
  env.MAKER_STEP_GRACE = String(g);
  if (!env.MAKER_RUN_NONCE) env.MAKER_RUN_NONCE = randomBytes(32).toString('hex');
  let ownedDir = '';
  // Never overwrite or unlink an inherited pgid file we did not create
  // (Gauge r138). The wrapper may reserve a path that does not exist yet;
  // we create and write that file. If the path already names a live file
  // (a parent wrapper's record, or a canary fixture), use a private file
  // instead and leave the inherited one untouched.
  const inherited = env.MAKER_STEP_PGID_FILE;
  const useInherited = Boolean(inherited) && !existsSync(inherited);
  if (!useInherited) {
    const made = openStepPgidDir(env);
    env.MAKER_STEP_PGID_FILE = made.file;
    ownedDir = made.dir;
    activeStepDirs.add(ownedDir);
  }
  trackedPgidFiles.add(env.MAKER_STEP_PGID_FILE);
  const outer = t + g + 2_000;
  // spawn (not spawnSync) so SIGTERM/INT/HUP handlers can run mid-wait and
  // stop the watchdog + suite promptly (Gauge r135 M2).
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['-e', STEP_WATCHDOG], {
      cwd: opts.cwd,
      stdio: opts.stdio,
      env,
      shell: false,
    });
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      closeStepPgidDir(ownedDir);
      activeStepDirs.delete(ownedDir);
      if (ownedDir) trackedPgidFiles.delete(env.MAKER_STEP_PGID_FILE);
      resolve(r);
    };
    let timer;
    if (Number.isInteger(outer) && outer > 0) {
      const ms = Math.min(outer, MAX_TIMER_MS);
      timer = setTimeout(() => {
        killPidGroup(child.pid, 'SIGKILL');
        const error = new Error('spawnSync TIMEDOUT');
        error.code = 'ETIMEDOUT';
        error.errno = 'ETIMEDOUT';
        finish({ pid: child.pid, status: null, signal: 'SIGKILL', output: null, stdout: null, stderr: null, error });
      }, ms);
    }
    child.on('exit', (status, signal) => {
      finish({ pid: child.pid, status, signal, output: null, stdout: child.stdout, stderr: child.stderr, error: undefined });
    });
    child.on('error', (error) => {
      finish({ pid: child.pid, status: null, signal: null, output: null, stdout: null, stderr: null, error });
    });
  });
}

/** status null, spawn error, or signal is FAIL, never 0 (Gauge r121 #4).
 * ENOENT used to become 0 via `r.status ?? (r.signal ? 1 : 0)`.
 */
export function stepStatus(r) {
  if (r.error || r.signal || r.status == null) return 1;
  return r.status;
}

/** Non-zero if any step failed, or if the result count is not the pin. */
export function finalExitCode(results, expected = EXPECTED_INNER_SUITES) {
  if (results.length !== expected) return 1;
  if (results.some((r) => r.status !== 0)) return 1;
  return 0;
}

function resolveExe(cmd) {
  if (cmd === 'node') return process.execPath;
  if (cmd === 'tsc' || cmd === 'tsx') return join(bin, cmd);
  return cmd;
}

/** Run every step; do not stop at the first failure. Timeout is FAIL.
 * A timeout of 0 or less falls back to the default (never "no timeout").
 * After SIGTERM, SIGKILL follows INNER_KILL_GRACE_MS later (opts.killGraceMs).
 */
export async function runSteps(steps, opts = {}) {
  const grace = sanitizeTimeoutMs(opts.killGraceMs ?? INNER_KILL_GRACE_MS, INNER_KILL_GRACE_MS, timeoutCapMs(0));
  const timeout = effectiveTimeoutMs({ ...opts, killGraceMs: grace });
  const cwd = opts.cwd ?? root;
  const env = opts.env ?? process.env;
  const stdio = 'stdio' in opts ? opts.stdio : 'inherit';
  const results = [];
  try {
    for (const argv of steps) {
      const [cmd, ...args] = argv;
      const r = await spawnStep(resolveExe(cmd), args, { cwd, stdio, env }, timeout, grace);
      results.push({ label: argv.join(' '), status: stepStatus(r), result: r });
    }
  } catch (err) {
    // Unwritable TMPDIR / os.tmpdir() must not become an uncaught EROFS (r135 M3).
    if (err && err.stepDir) {
      console.error(err.message);
      results.push({ label: '(setup)', status: 1, result: { status: 1, signal: null, error: err } });
    } else {
      throw err;
    }
  }
  return results;
}

export function printSummary(results, expected = EXPECTED_INNER_SUITES) {
  const failed = results.filter((r) => r.status !== 0);
  console.log('\ntest:inner summary:');
  for (const r of results) {
    console.log(`  ${r.status === 0 ? 'PASS' : 'FAIL'}  ${r.label}  (rc=${r.status})`);
  }
  console.log(`test:inner: ${results.length - failed.length} passed, ${failed.length} failed (${results.length} suites)`);
  if (results.length !== expected) {
    console.log(`test:inner: expected ${expected} suites, ran ${results.length}`);
  }
}

function invokedAsMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(realpathSync(entry)).href === import.meta.url;
  } catch {
    return false;
  }
}

/** Entry used by test:inner and by the canary (stub steps, expected count). */
export async function main(opts = {}) {
  const steps = opts.steps ?? STEPS;
  const expected = opts.expected ?? EXPECTED_INNER_SUITES;
  const results = await runSteps(steps, opts);
  printSummary(results, expected);
  process.exit(finalExitCode(results, expected));
}

if (invokedAsMain()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

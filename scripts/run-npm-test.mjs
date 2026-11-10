/** npm test entry (Gauge r115–r117): private maker-npm-* TMPDIR; NODE_COMPILE_CACHE inside it.
 * Known limitation: the outer npm CLI enables compile cache in
 * $TMPDIR/node-compile-cache before this file or any package.json/.npmrc
 * runs (npm lib/cli.js → module.enableCompileCache()). That write cannot
 * be redirected from inside the repo; see scripts/run-npm-test.sh header.
 * Never move/rename/delete anything in the caller's TMPDIR.
 */
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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
  MAKER_NPM_TMP: ownedReal,
  MAKER_NPM_TOKEN: token,
  MAKER_NPM_PARENT_TMP: parentReal,
};
delete env.MAKER_NPM_BOOTSTRAP; // children should not re-bootstrap

const stub = process.env.MAKER_NPM_TEST_INNER;
const child = stub
  ? spawn(stub, { env, stdio: 'inherit', cwd: root, shell: true, detached: true })
  : spawn('npm', ['run', 'test:inner', '--silent'], {
      env, stdio: 'inherit', cwd: root, shell: false, detached: true,
    });

let cleaning = false;
const cleanup = () => {
  if (cleaning) return;
  cleaning = true;
  removeOwnedNpmTmp({ owned: ownedReal, token, parentTmp: parentReal });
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

process.on('SIGINT', () => forward('SIGINT', 130));
process.on('SIGTERM', () => forward('SIGTERM', 143));

child.on('exit', (status, signal) => {
  cleanup();
  if (signal === 'SIGINT') process.exit(130);
  if (signal === 'SIGTERM') process.exit(143);
  process.exit(status ?? 1);
});

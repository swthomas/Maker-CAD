/** Plain-JS helpers for the npm-test wrapper (no TypeScript / no compile cache on load). */
import {
  realpathSync, rmSync, writeFileSync, readFileSync, existsSync,
} from 'node:fs';
import { join, basename, dirname } from 'node:path';

export const MAKER_NPM_MARKER = '.maker-npm-run';

export function writeOwnedNpmMarker(ownedDir, token) {
  writeFileSync(join(ownedDir, MAKER_NPM_MARKER), token, { encoding: 'utf8', mode: 0o600 });
}

/** Single implementation used by the npm-test wrapper and by the canary (code review H2; Gauge r115 W6). */
export function removeOwnedNpmTmp(opts = {}) {
  const owned = opts.owned ?? process.env.MAKER_NPM_TMP;
  const token = opts.token ?? process.env.MAKER_NPM_TOKEN;
  const parentTmp = opts.parentTmp ?? process.env.MAKER_NPM_PARENT_TMP;
  if (!owned) return { removed: false, reason: 'no-owned' };
  if (!token) return { removed: false, reason: 'no-token' };
  if (!parentTmp) return { removed: false, reason: 'no-parent' };
  try {
    const real = realpathSync(owned);
    if (!basename(real).startsWith('maker-npm-')) return { removed: false, reason: 'bad-basename' };
    const parentReal = realpathSync(parentTmp);
    if (realpathSync(dirname(real)) !== parentReal) return { removed: false, reason: 'bad-parent' };
    const markerPath = join(real, MAKER_NPM_MARKER);
    if (!existsSync(markerPath)) return { removed: false, reason: 'no-marker' };
    if (readFileSync(markerPath, 'utf8') !== token) return { removed: false, reason: 'token-mismatch' };
    if (realpathSync(owned) !== real) return { removed: false, reason: 'realpath-drift' };
    rmSync(real, { recursive: true, force: true });
    return { removed: true, reason: 'ok' };
  } catch {
    return { removed: false, reason: 'error' };
  }
}

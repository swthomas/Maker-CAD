/**
 * Owned temp dirs for tests and sanity/looks writers (Gauge r112/r113/r115).
 * - Default: unique mkdtemp folder; signal + normal-run cleanup deletes ONLY that exact path (realpath).
 * - SANITY_OUT (openSanityOut only): caller-supplied; never deleted (even if it sits under TMPDIR).
 * - npm-test owned folder: only deleted when wrapper marker + token + parent checks all pass (r115 W6).
 * Never uses string-prefix checks on tmpdir() alone as proof of ownership.
 */
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, basename, dirname } from 'node:path';

export type OwnedTemp = {
  dir: string;
  /** Delete the owned mkdtemp dir only. */
  cleanupOwned: () => void;
};

export type SanityOut = {
  outRoot: string;
  /** True when outRoot came from SANITY_OUT (must never be deleted). */
  callerSupplied: boolean;
  cleanupOwned: () => void;
};

/** Marker file the npm-test wrapper writes inside its mkdtemp (Gauge r115). */
export const MAKER_NPM_MARKER = '.maker-npm-run';

/** Unique mkdtemp under TMPDIR; cleaned on exit / SIGINT / SIGTERM (exact realpath only). */
export function openTempDir(prefix: string): OwnedTemp {
  const owned = mkdtempSync(join(tmpdir(), prefix));
  const ownedReal = realpathSync(owned);
  let cleaned = false;
  const cleanupOwned = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      if (realpathSync(owned) === ownedReal) rmSync(ownedReal, { recursive: true, force: true });
    } catch { /* ignore */ }
  };
  process.on('exit', cleanupOwned);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sig, () => { cleanupOwned(); process.exit(sig === 'SIGTERM' ? 143 : 130); });
  }
  return { dir: owned, cleanupOwned };
}

export function openSanityOut(prefix: string): SanityOut {
  const env = process.env.SANITY_OUT;
  if (env) {
    const outRoot = resolve(env);
    mkdirSync(outRoot, { recursive: true });
    return { outRoot, callerSupplied: true, cleanupOwned: () => {} };
  }
  const t = openTempDir(prefix);
  return { outRoot: t.dir, callerSupplied: false, cleanupOwned: t.cleanupOwned };
}

/**
 * Deprecated no-op (Gauge r114/r115): never glob-delete tsx-* / node-compile-cache under TMPDIR.
 */
export function scrubRunnerCaches(): void {
  /* intentionally empty — see removeOwnedNpmTmp / scripts/run-npm-test.mjs */
}

export type RemoveOwnedResult = { removed: boolean; reason: string };

/**
 * Delete ONLY a maker-npm-* folder this npm-test wrapper created in this run.
 * Requires: realpath match, basename maker-npm-*, parent === parentTmp realpath, marker token match.
 * Refuses caller-supplied MAKER_NPM_TMP that lacks a matching marker (Gauge r115 W6).
 */
export function removeOwnedNpmTmp(opts?: {
  owned?: string;
  token?: string;
  parentTmp?: string;
}): RemoveOwnedResult {
  const owned = opts?.owned ?? process.env.MAKER_NPM_TMP;
  const token = opts?.token ?? process.env.MAKER_NPM_TOKEN;
  const parentTmp = opts?.parentTmp ?? process.env.MAKER_NPM_PARENT_TMP;
  if (!owned) return { removed: false, reason: 'no-owned' };
  if (!token) return { removed: false, reason: 'no-token' };
  if (!parentTmp) return { removed: false, reason: 'no-parent' };
  try {
    const real = realpathSync(owned);
    if (basename(real).startsWith('maker-npm-') === false) {
      return { removed: false, reason: 'bad-basename' };
    }
    const parentReal = realpathSync(parentTmp);
    if (realpathSync(dirname(real)) !== parentReal) {
      return { removed: false, reason: 'bad-parent' };
    }
    const markerPath = join(real, MAKER_NPM_MARKER);
    if (!existsSync(markerPath)) return { removed: false, reason: 'no-marker' };
    const got = readFileSync(markerPath, 'utf8');
    if (got !== token) return { removed: false, reason: 'token-mismatch' };
    // Re-check realpath immediately before delete (TOCTOU-ish refuse).
    if (realpathSync(owned) !== real) return { removed: false, reason: 'realpath-drift' };
    rmSync(real, { recursive: true, force: true });
    return { removed: true, reason: 'ok' };
  } catch {
    return { removed: false, reason: 'error' };
  }
}

/** Write the unguessable run marker the scrubber requires. */
export function writeOwnedNpmMarker(ownedDir: string, token: string): void {
  writeFileSync(join(ownedDir, MAKER_NPM_MARKER), token, { encoding: 'utf8', mode: 0o600 });
}

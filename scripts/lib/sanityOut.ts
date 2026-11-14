/**
 * Owned temp dirs for tests and sanity/looks writers (Gauge r112/r113/r115).
 * - Default: unique mkdtemp folder; signal + normal-run cleanup deletes ONLY that exact path (realpath).
 * - SANITY_OUT (openSanityOut only): caller-supplied; never deleted (even if it sits under TMPDIR).
 * - npm-test owned folder: only deleted when wrapper marker + token + parent checks all pass (r115 W6).
 * Never uses string-prefix checks on tmpdir() alone as proof of ownership.
 */
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Re-export the wrapper's implementation so other TS callers share one copy (code review H2). */
export { MAKER_NPM_MARKER, writeOwnedNpmMarker, removeOwnedNpmTmp } from './npmTmp.mjs';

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

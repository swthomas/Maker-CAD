/** Types for npmTmp.mjs, the single removeOwnedNpmTmp implementation the wrapper uses. */
export const MAKER_NPM_MARKER: string;
export function writeOwnedNpmMarker(ownedDir: string, token: string): void;
export function removeOwnedNpmTmp(opts?: {
  owned?: string;
  token?: string;
  parentTmp?: string;
}): { removed: boolean; reason: string };

/** Holds the planegcs solver once its WASM has loaded (browser: solverLoader.ts; node: solverNode.ts). */
import type { GcsWrapper } from '@salusoft89/planegcs';

let gcs: GcsWrapper | null = null;
const waiting: (() => void)[] = [];
export function setGcs(w: GcsWrapper): void {
  gcs = w;
  for (const cb of waiting.splice(0)) cb();
}
export const gcsInstance = (): GcsWrapper | null => gcs;
export const solverReady = (): boolean => gcs !== null;
export function onSolverReady(cb: () => void): void {
  if (gcs) cb();
  else waiting.push(cb);
}

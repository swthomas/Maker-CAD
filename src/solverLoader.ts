/** Browser loader for the planegcs constraint solver (FreeCAD's, as WASM; LGPL, shipped as its own asset).
 * The module's own console output ("Sketcher…" diagnostics) is silenced. */
import { GcsWrapper, init_planegcs_module } from '@salusoft89/planegcs';
import { setGcs, solverReady } from './sketch/solverEngine';

// `new URL(…, import.meta.url)` (not a `?url` import) so non-Vite bundlers (the jsdom test builds) still resolve it.
const wasmUrl = (): string => new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url).href;
export const QUIET = { print: () => {}, printErr: () => {} };
let loading: Promise<void> | null = null;
export function loadSolver(): Promise<void> {
  if (solverReady()) return Promise.resolve();
  return (loading ??= (init_planegcs_module as unknown as (o: object) => Promise<{ GcsSystem: new () => unknown }>)({ locateFile: () => wasmUrl(), ...QUIET })
    .then((mod) => setGcs(new GcsWrapper(new mod.GcsSystem() as never, mod as never))));
}

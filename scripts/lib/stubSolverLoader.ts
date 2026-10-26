/** jsdom test double for src/solverLoader.ts: instantiates planegcs from wasm bytes handed in as
 * globalThis.__planegcsWasm (no fetch). Without them the app runs solver-less, as before Phase 1. */
import { GcsWrapper, init_planegcs_module } from '@salusoft89/planegcs';
import { setGcs, solverReady } from '../../src/sketch/solverEngine';

export async function loadSolver(): Promise<void> {
  const wasmBinary = (globalThis as unknown as { __planegcsWasm?: Uint8Array }).__planegcsWasm;
  if (solverReady() || !wasmBinary) return;
  const mod = await (init_planegcs_module as unknown as (o: object) => Promise<{ GcsSystem: new () => unknown }>)({
    // This planegcs build ignores `wasmBinary`; hand it the compiled instance instead (no fetch in jsdom).
    instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => { WebAssembly.instantiate(wasmBinary as BufferSource, imports).then((r) => done((r as unknown as WebAssembly.WebAssemblyInstantiatedSource).instance)); return {}; },
    print: () => {}, printErr: () => {},
  });
  setGcs(new GcsWrapper(new mod.GcsSystem() as never, mod as never));
}

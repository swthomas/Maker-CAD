/** Node loader for planegcs (tests and scripts). */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { GcsWrapper, init_planegcs_module } from '@salusoft89/planegcs';
import { setGcs, solverReady } from './sketch/solverEngine';

export async function loadSolverNode(): Promise<void> {
  if (solverReady()) return;
  const req = createRequire(import.meta.url);
  const wasmBinary = readFileSync(req.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'));
  const mod = await (init_planegcs_module as unknown as (o: object) => Promise<{ GcsSystem: new () => unknown }>)({ wasmBinary, print: () => {}, printErr: () => {} });
  setGcs(new GcsWrapper(new mod.GcsSystem() as never, mod as never));
}

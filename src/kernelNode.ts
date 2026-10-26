/** Node loader for replicad + OpenCascade (tests and screenshot tools). */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type * as RC from 'replicad';

let rc: typeof RC | null = null;
export async function loadKernelNode(): Promise<typeof RC> {
  if (rc) return rc;
  const req = createRequire(import.meta.url);
  const { default: opencascade } = await import('replicad-opencascadejs');
  const OC = await (opencascade as unknown as (o: object) => Promise<unknown>)({ wasmBinary: readFileSync(req.resolve('replicad-opencascadejs/wasm')), print: () => {}, printErr: () => {} });
  const mod = await import('replicad');
  mod.setOC(OC as never);
  rc = mod;
  return mod;
}

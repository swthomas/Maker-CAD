/**
 * jsdom test double for src/manifoldLoader.ts. manifold-3d is bundled into the page and instantiated inside the
 * jsdom realm (its JS wrapper uses `instanceof Array`, so it must share the page's Array), from wasm bytes the
 * test hands in as globalThis.__manifoldWasm.
 */
import Module from 'manifold-3d';
import { setCSG } from '../../src/csg';

export async function loadCSG(): Promise<void> {
  const wasmBinary = (globalThis as unknown as { __manifoldWasm: Uint8Array }).__manifoldWasm;
  setCSG(await Module({ wasmBinary, locateFile: () => 'http://localhost/manifold.wasm' } as Parameters<typeof Module>[0]));
}

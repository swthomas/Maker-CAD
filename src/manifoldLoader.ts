/** Browser loader for the manifold-3d WASM (Vite serves the .wasm as a static asset). */
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { setCSG } from './csg';

export async function loadCSG(): Promise<void> {
  setCSG(await Module({ locateFile: () => wasmUrl }));
}

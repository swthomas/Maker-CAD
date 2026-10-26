/** Off-main-thread procedural textures for the 3D view (see threeMaterials.physicalMaterial / swapTextureData). */
import { textureSet } from './texGen';
import type { Appearance } from './materials';
self.onmessage = (e: MessageEvent<{ id: number; a: Appearance; w: number; h: number }>) => {
  const { id, a, w, h } = e.data, t = textureSet(a, w, h);
  (self as unknown as Worker).postMessage({ id, ...t }, [t.color.buffer, t.rough.buffer, t.bump.buffer]);
};

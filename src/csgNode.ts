/** Node / test entry point for the CSG engine (the browser uses src/manifoldLoader.ts). */
import Module from 'manifold-3d';
import type { ManifoldToplevel } from 'manifold-3d';
import { csg, csgReady, setCSG } from './csg';

export async function initCSGNode(): Promise<ManifoldToplevel> {
  if (!csgReady()) setCSG(await Module());
  return csg();
}

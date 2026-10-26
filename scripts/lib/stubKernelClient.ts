/** jsdom test double for src/kernel/client.ts: same API, but evaluation runs on the real replicad/OpenCascade
 * kernel in the Node realm through globalThis.__kernelEval / __kernelStep (set up by the test harness). */
import type { Timeline } from '../../src/features/types';
import type { KernelOut } from '../../src/kernel/mesh';
import type { Shape } from '../../src/types';
import type { BodySpec, Proj2D, ViewSpec } from '../../src/drawing/projectKernel';

type G = { __kernelEval?: (s: Shape[], t: Timeline) => Promise<KernelOut>; __kernelStep?: (s: Shape[], t: Timeline) => Promise<string>; __kernelDrawing?: (s: Shape[], t: Timeline, b: BodySpec[], v: ViewSpec[]) => Promise<Record<string, Proj2D>> };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
export class KernelClient {
  state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  lastMs = 0;
  calls = 0;
  warmCalls = 0;
  /** Same contract as the real client: load the kernel ahead of the first feature. */
  async warm(): Promise<void> { this.warmCalls++; if (this.state === 'idle') this.state = 'ready'; }
  async evaluate(shapes: Shape[], timeline: Timeline): Promise<KernelOut | null> {
    const g = globalThis as unknown as G;
    if (!g.__kernelEval) throw new Error('This browser can’t run the solid-modelling worker.');
    this.calls++;
    const t0 = Date.now();
    const out = await g.__kernelEval(JSON.parse(JSON.stringify(shapes)), JSON.parse(JSON.stringify(timeline)));
    this.state = 'ready';
    this.lastMs = Date.now() - t0;
    return out;
  }
  async step(shapes: Shape[], timeline: Timeline): Promise<Blob> {
    const g = globalThis as unknown as G;
    return new Blob([await g.__kernelStep!(JSON.parse(JSON.stringify(shapes)), JSON.parse(JSON.stringify(timeline)))], { type: 'model/step' });
  }
  drawingCalls = 0;
  async drawing(shapes: Shape[], timeline: Timeline, bodies: BodySpec[], views: ViewSpec[]): Promise<Record<string, Proj2D>> {
    const g = globalThis as unknown as G;
    if (!g.__kernelDrawing) throw new Error('no drawing kernel in this harness');
    this.drawingCalls++;
    return clone(await g.__kernelDrawing(clone(shapes), clone(timeline), clone(bodies), clone(views)));
  }
}

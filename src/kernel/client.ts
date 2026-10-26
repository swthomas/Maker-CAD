/** Main-thread side of the B-rep kernel. The worker (and its 7 MB OpenCascade WASM) is only created on first use. */
import { emptyTimeline, type Timeline } from '../features/types';
import type { Shape } from '../types';
import type { KernelOut } from './mesh';
import type { BodySpec, Proj2D, ViewSpec } from '../drawing/projectKernel';

export interface KernelRequest { id: number; kind: 'eval' | 'step' | 'drawing'; shapes: Shape[]; timeline: Timeline; drawing?: { bodies: BodySpec[]; views: ViewSpec[] } }
type Reply = { id: number; ok: true; out?: KernelOut; step?: ArrayBuffer; proj?: Record<string, Proj2D>; ms?: number } | { id: number; ok: false; error: string };
export type KernelState = 'idle' | 'loading' | 'ready' | 'error';

export class KernelClient {
  state: KernelState = 'idle';
  lastMs = 0;
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { res: (r: Reply) => void }>();
  private latestEval = 0;
  private make: () => Worker;
  constructor(make: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })) { this.make = make; }

  private send(kind: KernelRequest['kind'], shapes: Shape[], timeline: Timeline, drawing?: KernelRequest['drawing']): Promise<Reply> {
    if (!this.worker) {
      if (typeof Worker === 'undefined') return Promise.resolve({ id: -1, ok: false, error: 'This browser can’t run the solid-modelling worker.' });
      this.state = 'loading';
      this.worker = this.make();
      this.worker.onmessage = (e: MessageEvent<Reply>) => { const p = this.pending.get(e.data.id); this.pending.delete(e.data.id); p?.res(e.data); };
      this.worker.onerror = (e) => { this.state = 'error'; for (const p of this.pending.values()) p.res({ id: -1, ok: false, error: `Solid kernel failed to load: ${e.message}` }); this.pending.clear(); };
    }
    const id = ++this.seq;
    return new Promise((res) => {
      this.pending.set(id, { res });
      this.worker!.postMessage({ id, kind, shapes, timeline, drawing } satisfies KernelRequest);
    });
  }
  /** Start the worker and load OpenCascade now (an empty evaluation), without waiting for the first feature. */
  warm(): Promise<void> {
    if (this.state === 'ready' || this.state === 'error' || this.warming) return this.warming ?? Promise.resolve();
    this.warming = this.send('eval', [], emptyTimeline()).then((r) => { if (r.ok && this.state !== 'error') this.state = 'ready'; }, () => undefined);
    return this.warming;
  }
  private warming: Promise<void> | null = null;
  /** Evaluate + mesh. Resolves null when a newer evaluation superseded this one. */
  async evaluate(shapes: Shape[], timeline: Timeline): Promise<KernelOut | null> {
    const r = await this.send('eval', shapes, timeline);
    if (!r.ok) { this.state = 'error'; throw new Error(r.error); }
    this.state = 'ready';
    if (r.id < this.latestEval) return null;
    this.latestEval = r.id;
    this.lastMs = r.ms ?? 0;
    return r.out!;
  }
  async step(shapes: Shape[], timeline: Timeline): Promise<Blob> {
    const r = await this.send('step', shapes, timeline);
    if (!r.ok) throw new Error(r.error);
    return new Blob([r.step!], { type: 'model/step' });
  }
  /** Hidden-line projections of bodies for drawing views (exact, from the B-rep). */
  async drawing(shapes: Shape[], timeline: Timeline, bodies: BodySpec[], views: ViewSpec[]): Promise<Record<string, Proj2D>> {
    const r = await this.send('drawing', shapes, timeline, { bodies, views });
    if (!r.ok) throw new Error(r.error);
    return r.proj!;
  }
}

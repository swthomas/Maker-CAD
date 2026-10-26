/** Browser side of the photoreal renderer: build the .glb from the 3D view and submit it to /__render/jobs. */
import type { RenderSettings } from './job';
export const RENDER_API = '/__render';
/** What the job endpoints return (subset of scripts/lib/renderJobs.ts JobStatus). */
export interface JobView {
  id: string; name: string; state: 'queued' | 'running' | 'encoding' | 'done' | 'error' | 'cancelled'; settings: RenderSettings;
  progress: number; frame: number; frames: number; sample: number; samples: number; phase?: string; elapsedMs: number; etaMs?: number; outputs: string[]; error?: string;
}
export async function submitRender(fetchFn: (u: string, i?: RequestInit) => Promise<Response>, glb: Uint8Array, settings: RenderSettings): Promise<JobView> {
  const r = await fetchFn(`${RENDER_API}/jobs?settings=${encodeURIComponent(JSON.stringify(settings))}`, { method: 'POST', body: glb as unknown as BodyInit, headers: { 'content-type': 'model/gltf-binary' } });
  const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
  return body as JobView;
}

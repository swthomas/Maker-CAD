/**
 * Photoreal render panel (dock section): submits a job to the dev server's Blender / Cycles runner
 * (/__render/jobs), shows live progress (frame, samples, ETA) and the finished still or video, plus recent renders
 * with their render times. The app never blocks: rendering runs in a background Blender process.
 */
import { perfOff } from '../perfFlags';
import { RENDER_API, type JobView } from '../render/client';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const fmtTime = (ms: number | undefined) => { if (ms === undefined || !Number.isFinite(ms)) return '—'; const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };

export interface RenderPanelHooks {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  hint: (msg: string) => void;
  /** re-open the Render dialog */
  render: () => void;
}
export class RenderPanel {
  readonly el: HTMLElement;
  private hooks: RenderPanelHooks;
  private jobs: JobView[] = [];
  private timer = 0;
  /** starts collapsed; expanding it loads the recent jobs (no network until then) */
  private collapsed = true;
  constructor(host: HTMLElement, hooks: RenderPanelHooks) {
    this.hooks = hooks;
    this.el = document.createElement('div');
    this.el.className = 'render-panel'; this.el.dataset.testid = 'render-panel';
    host.append(this.el);
    this.el.addEventListener('click', (e) => this.click(e));
    this.render();
  }
  get active(): JobView | undefined { return this.jobs.find((j) => j.state === 'running' || j.state === 'queued' || j.state === 'encoding'); }
  /** Track a job just submitted. */
  track(j: JobView): void { this.jobs = [j, ...this.jobs.filter((x) => x.id !== j.id)]; this.collapsed = false; this.render(); this.poll(); }
  /** Load recent jobs (e.g. after a reload), and keep polling a running one. */
  async refresh(): Promise<void> {
    this.collapsed = false;
    try { const r = await this.hooks.fetch(`${RENDER_API}/jobs`); if (r.ok) { this.jobs = (await r.json()) as JobView[]; this.render(); if (this.active) this.poll(); } } catch { /* server without the render plugin */ }
  }
  private poll(): void {
    if (this.timer) return;
    const tick = async () => {
      this.timer = 0;
      const live = this.jobs.filter((j) => j.state === 'running' || j.state === 'queued' || j.state === 'encoding');
      for (const j of live) {
        try {
          const r = await this.hooks.fetch(`${RENDER_API}/jobs/${j.id}`);
          if (!r.ok) continue;
          const n = (await r.json()) as JobView;
          const was = j.state;
          Object.assign(j, n);
          if (was !== 'done' && n.state === 'done') this.hooks.hint(`Render “${n.name}” finished in ${fmtTime(n.elapsedMs)} · ${n.samples} samples`);
          if (was !== 'error' && n.state === 'error') this.hooks.hint(`Render “${n.name}” failed: ${n.error}`);
        } catch { /* keep polling */ }
      }
      this.render();
      if (this.active) this.timer = window.setTimeout(tick, 1000);
    };
    if (perfOff('renderpoll')) return;
    this.timer = window.setTimeout(tick, 400);
  }
  private async click(e: Event): Promise<void> {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-render]'); if (!b) return;
    const a = b.dataset.render, id = b.dataset.id;
    if (a === 'toggle') { this.collapsed = !this.collapsed; this.render(); if (!this.collapsed) await this.refresh(); return; }
    if (a === 'new') return this.hooks.render();
    if (a === 'cancel' && id) { await this.hooks.fetch(`${RENDER_API}/jobs/${id}/cancel`, { method: 'POST' }); this.hooks.hint('Render cancelled'); this.poll(); }
  }
  private out(j: JobView, f: string) { return `${RENDER_API}/jobs/${j.id}/out/${f}`; }
  private render(): void {
    const j = this.jobs[0];
    const head = `<div class="dock-head"><button class="btn dock-toggle" data-render="toggle" aria-expanded="${!this.collapsed}">${this.collapsed ? '▸' : '▾'} Photoreal render</button><button class="btn" data-render="new" data-tip="Render the current model with Blender / Cycles">Render…</button></div>`;
    if (this.collapsed) { this.el.innerHTML = head; return; }
    let cur = '<p class="render-empty">No renders yet. <b>Render…</b> exports the model (glTF + materials) and renders it with Cycles in the background.</p>';
    if (j) {
      const live = j.state === 'running' || j.state === 'queued' || j.state === 'encoding';
      const pct = Math.round((j.progress ?? 0) * 100);
      const detail = j.state === 'queued' ? 'waiting for the renderer…' : j.state === 'encoding' ? 'encoding video…'
        : live ? `${j.frames > 1 ? `frame ${j.frame}/${j.frames} · ` : ''}sample ${j.sample}/${j.samples} · ${esc(j.phase ?? '')} · elapsed ${fmtTime(j.elapsedMs)}${j.etaMs ? ` · about ${fmtTime(j.etaMs)} left` : ''}`
        : j.state === 'done' ? `done in ${fmtTime(j.elapsedMs)} · ${j.settings?.width ?? '?'}×${j.settings?.height ?? '?'} · ${j.samples} samples${j.frames > 1 ? ` · ${j.frames} frames (${fmtTime((j.elapsedMs / j.frames))} / frame)` : ''}`
        : j.state === 'error' ? `⚠ ${esc(j.error ?? 'failed')}` : 'cancelled';
      const media = j.state === 'done' && j.outputs?.length
        ? (j.outputs[0].endsWith('.mp4') ? `<video data-render="result" controls loop playsinline src="${this.out(j, j.outputs[0])}"></video>` : `<a href="${this.out(j, j.outputs[0])}" target="_blank" rel="noopener"><img data-render="result" alt="${esc(j.name)}" src="${this.out(j, j.outputs[0])}"></a>`)
        : '';
      cur = `<div class="render-job" data-job="${j.id}" data-state="${j.state}"><div class="render-name"><b>${esc(j.name)}</b> <span>${j.settings ? `${esc(j.settings.mode)} · ${esc(j.settings.camera)} · ${esc(j.settings.lighting)}` : ''}</span></div>
        ${live ? `<div class="render-bar"><div data-render="bar" style="width:${pct}%"></div></div><div class="render-pct">${pct} %</div>` : ''}
        <div class="render-detail" data-render="detail">${detail}</div>${live ? `<button class="btn" data-render="cancel" data-id="${j.id}">Cancel</button>` : ''}${media}</div>`;
    }
    const hist = this.jobs.slice(1, 6).map((h) => `<li data-state="${h.state}"><span>${esc(h.name)}</span> <span class="render-meta">${h.state === 'done' ? `${fmtTime(h.elapsedMs)} · ${h.samples} spp` : h.state}</span>${h.state === 'done' && h.outputs?.[0] ? ` <a href="${this.out(h, h.outputs[0])}" target="_blank" rel="noopener">open</a>` : ''}</li>`).join('');
    this.el.innerHTML = `${head}${cur}${hist ? `<ul class="render-history">${hist}</ul>` : ''}`;
  }
}

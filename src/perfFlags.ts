/**
 * Perf A/B switches for real-browser checks: `?perfoff=a,b,…` turns subsystems off so their cost shows in the
 * ?debug=view overlay (fps, rAF gap, long-animation-frame attribution).
 *   view      — the 3D loop keeps running but never calls renderer.render (is the WebGL present path the cost?)
 *   viewcube  — no view-cube DOM updates
 *   overlay   — the debug overlay text refreshes every 2 s instead of 4×/s
 *   sketch    — the 2D sketch canvas never repaints
 *   autosave  — no localStorage autosave
 *   renderpoll — no render-job polling of /__render
 *   observer  — no ResizeObserver on the 3D view (window resize only)
 *   contact   — no soft contact shadow under imported parts (default view with looks)
 *   caseao    — no case shading (analytic box occlusion) on wood looks in the default view
 */
export const PERF_FLAGS = ['view', 'viewcube', 'overlay', 'sketch', 'autosave', 'renderpoll', 'observer', 'contact', 'caseao'] as const;
export type PerfFlag = (typeof PERF_FLAGS)[number];
let off: Set<string> | null = null;
export function perfOff(f: PerfFlag): boolean {
  if (!off) {
    off = new Set();
    try { const v = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('perfoff') : null; for (const x of (v ?? '').split(',')) if (x.trim()) off.add(x.trim()); } catch { /* no location */ }
  }
  return off.has(f);
}
export const perfOffList = (): string[] => { perfOff('view'); return [...off!]; };

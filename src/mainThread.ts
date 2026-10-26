/**
 * Main-thread hygiene: yield between heavy steps (so each runs as its own task and the page stays responsive), and a
 * record of time spent in blocking dialogs (window.confirm), which the ?debug=view overlay subtracts from long tasks:
 * a 6 s "long task" that was the user reading the Replace? dialog isn't work.
 */
export function yieldToMain(): Promise<void> {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof s?.yield === 'function') return s.yield();
  return new Promise((r) => setTimeout(r, 0));
}
const dialogs: { start: number; end: number }[] = [];
/** window.confirm, timed */
export function timedConfirm(message: string): boolean {
  const start = performance.now();
  try { return window.confirm(message); } finally { dialogs.push({ start, end: performance.now() }); if (dialogs.length > 20) dialogs.shift(); }
}
/** ms of [a, b] spent with a dialog open */
export function dialogOverlap(a: number, b: number): number {
  let s = 0; for (const d of dialogs) s += Math.max(0, Math.min(b, d.end) - Math.max(a, d.start));
  return s;
}
/**
 * Phase markers for long-task attribution: named spans of this app's main-thread work (import read / apply, view
 * build, shader warm, texture swaps, slow renders). The ?debug=view overlay lists the phases a long task overlaps;
 * a long task that overlaps none is not this app's marked work (page load, GC, browser / GPU process, extensions).
 */
type Phase = { name: string; start: number; end: number };
const marks: Phase[] = [];
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** record a finished span (ms timestamps); spans under 4 ms aren't kept */
export function markPhase(name: string, start: number, end = now()): void {
  if (end - start < 4) return;
  marks.push({ name, start, end }); if (marks.length > 200) marks.shift();
}
/** run fn as a named phase */
export function phase<T>(name: string, fn: () => T): T {
  const t = now();
  try { return fn(); } finally { markPhase(name, t); }
}
/** the phases that overlap [a, b], longest overlap first: "name 812 ms" (same names summed) */
export function phasesDuring(a: number, b: number): { name: string; ms: number }[] {
  const by = new Map<string, number>();
  for (const m of marks) { const o = Math.min(b, m.end) - Math.max(a, m.start); if (o > 0) by.set(m.name, (by.get(m.name) ?? 0) + o); }
  return [...by].map(([name, ms]) => ({ name, ms })).sort((x, y) => y.ms - x.ms);
}

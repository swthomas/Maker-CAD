/**
 * Dev-only live snapshots of the real view (loaded by main.ts only when import.meta.env.DEV and the page has
 * ?debug=view or ?snap=1). Polls the dev server's /__snap/poll (scripts/lib/snapServer.ts); a request can carry an
 * import path, a camera preset (view / focus part / zoom / orbit) and a name. The page loads the import if it isn't
 * the current one, waits for parts, textures and the still frame, then POSTs its own canvas (the user's browser and
 * GPU) and the ?debug=view overlay text to /__snap/upload. CLI: npm run snap -- --import … --view … --name ….
 */
import type { ExtrudeView } from './extrudeView';
import { measureExtrusionEdgesOn } from './edgeMeasure';

type SnapReq = { id: string; name: string; import?: string; view?: string; focus?: string; zoom?: number; orbit?: [number, number]; ortho?: boolean; hide?: string[]; importText?: string; waitMs?: number; reload?: boolean; probe?: boolean; eye?: number[]; target?: number[]; fov?: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let current = '';

export function startDevSnap(view: ExtrudeView): void {
  const m = /[?&]import=([^&]+)/.exec(location.search);
  if (m) current = decodeURIComponent(m[1]);
  console.log('[maker-cad] dev snapshots: polling /__snap/poll');
  let busy = false, boot = '';
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await fetch('/__snap/poll', { cache: 'no-store' });
      const b = r.headers.get('x-snap-boot') ?? '';
      // the dev server restarted (config or a config dependency changed): reload so the page runs the current code
      if (b && boot && b !== boot) { console.log('[maker-cad] dev server restarted: reloading'); location.reload(); return; }
      if (b) boot = b;
      if (r.status === 200) await handle(view, (await r.json()) as SnapReq);
    } catch { /* dev server restarting */ } finally { busy = false; }
  };
  setInterval(() => void tick(), 1000);
}

async function handle(view: ExtrudeView, q: SnapReq): Promise<void> {
  const t0 = performance.now();
  const upload = (body: object) => fetch('/__snap/upload', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: q.id, ...body }) });
  try {
    if (q.reload) { await upload({ error: 'reloading (send the request again)' }); location.reload(); return; }
    // an import is always loaded fresh: the tab's document may have changed since the last request (an edit, a
    // restore, another import), so “same path as last time” is no reason to skip it
    if (q.import || q.importText) {
      const imp = (window as unknown as { __makerImport?: { importText: (t: string, o: object) => { ok?: boolean; applied?: boolean; errors?: string[] } } }).__makerImport;
      if (!imp) throw new Error('no import hook');
      const url = q.importText ? undefined : new URL(q.import!, location.href).href;
      const text = q.importText ?? await (await fetch(url!, { cache: 'no-store' })).text();
      if (/^\s*</.test(text)) throw new Error(`import ${q.import}: not served (got HTML) — the file must be under the Maker CAD root`);
      const r = imp.importText(text, { ...(url ? { baseUrl: url } : {}), name: (q.import ?? 'snap import').split('/').pop(), confirm: false });
      if (r && (r.ok === false || r.applied === false)) throw new Error(`import ${q.import}: not applied (${(r.errors ?? []).join('; ') || 'refused'})`);
      current = q.import ?? '';
      await sleep(300);
    }
    // parts built and textures in
    for (let i = 0; i < 150; i++) { const s = view.snapState(); if (s.parts > 0 && s.textures === 0) break; await sleep(100); }
    if (q.hide?.length) view.snapHide(q.hide);
    const pose = view.snapPose({ view: q.view, focus: q.focus, zoom: q.zoom, orbit: q.orbit, ortho: q.ortho, eye: q.eye, target: q.target, fov: q.fov });
    await sleep(q.waitMs ?? 900);
    for (let i = 0; i < 100; i++) { const s = view.snapState(); if (!s.tweening && s.textures === 0 && s.still) break; await sleep(100); }
    const png = view.snapshot();
    const camera = view.snapCamera();
    if (q.hide?.length) view.snapHide([]);
    const drawn = view.snapDrawn((p, g) => (p.kind === 'extrusion' ? measureExtrusionEdgesOn(p, g) : null));
    const st = view.snapState();
    const probePts = q.probe === false ? [] : view.snapProbe();
    const probes = q.probe === false ? null : await measure(png, probePts);
    // the raw probe hits as a grid (one cell per 8 canvas px: the part each ray hit), so scripts can tell which part a
    // pixel shows (scripts/copper-sample.mts)
    const probeIds = [...new Set(probePts.map((p) => p.id))], cols = Math.ceil(camera.canvas[0] / 8), cells = new Array<number>(cols * Math.ceil(camera.canvas[1] / 8)).fill(-1);
    for (const p of probePts) cells[Math.floor(p.y / 8) * cols + Math.floor(p.x / 8)] = probeIds.indexOf(p.id);
    const probeGrid = { step: 8, cols, ids: probeIds, cells };
    const materials = view.snapMaterials();
    const dump = (window as unknown as { __makerCadDump?: () => unknown }).__makerCadDump?.() ?? null; // Gauge's hook, as the page answers it
    await upload({ png, overlay: view.debugText(), meta: { pose, url: location.href, imported: current || null, hidden: q.hide ?? [], drawn, canvas: [view['canvas' as keyof ExtrudeView] && (view as unknown as { canvas: HTMLCanvasElement }).canvas.width, (view as unknown as { canvas: HTMLCanvasElement }).canvas.height], dpr: devicePixelRatio, ms: Math.round(performance.now() - t0), state: st, probes, probeGrid, materials, dump, camera, ua: navigator.userAgent } });
  } catch (e) { await upload({ error: (e as Error).message }).catch(() => {}); }
}

/** per part and face: median sRGB of the snapshot's pixels at the probe points (median: edge lines and highlights
 * don't pull it), with the sample count */
async function measure(png: string, pts: { id: string; face: string; x: number; y: number }[]): Promise<Record<string, Record<string, { n: number; srgb: [number, number, number]; hex: string }>>> {
  const img = new Image(); img.src = png; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const by = new Map<string, number[][]>();
  for (const p of pts) { const k = `${p.id}|${p.face}`, i = (Math.round(p.y) * c.width + Math.round(p.x)) * 4; (by.get(k) ?? by.set(k, []).get(k)!).push([px[i], px[i + 1], px[i + 2]]); }
  const out: Record<string, Record<string, { n: number; srgb: [number, number, number]; hex: string }>> = {};
  for (const [k, v] of by) {
    if (v.length < 6) continue;
    const [id, face] = k.split('|');
    const med = [0, 1, 2].map((ch) => { const s = v.map((x) => x[ch]).sort((a, b) => a - b); return s[s.length >> 1]; }) as [number, number, number];
    (out[id] ??= {})[face] = { n: v.length, srgb: med, hex: `#${med.map((x) => x.toString(16).padStart(2, '0')).join('')}` };
  }
  return out;
}

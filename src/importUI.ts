/**
 * Bringing pieces in: `?import=<url>` (direct CORS fetch, then the dev-server proxy /__import), an Import button
 * (file picker), drag-and-drop of .json files, and postMessage({type:'maker-cad.import', payload}) from an allowlisted
 * opener/parent. Shows the piece panel: brief, images, notes, parameters, a collapsible group tree, materials, constraints,
 * and validation errors/warnings. Importing replaces the document as one undo step (after a confirm if there are unsaved changes).
 */
import { phase, timedConfirm, yieldToMain } from './mainThread';
import { readImport, serializeImportFile, toImportFile, type FieldMap, type ImportFile, type ReadResult } from './importFormat';
import { evaluateParameters } from './importFormat/expr';
import { accentDriversOf, cutListOf, effectiveParameters, parameterLock, provenanceText } from './importFormat/model';
import { designNotes, escHtml, isDesignFlag, materialExtText, vendorText } from './importFormat/describe';
import { overallOf, worldBox } from './importFormat/shape';
import { overallText } from './dimDump';
import { IMPORT_VERSION, type PieceState } from './importFormat/types';
import { hexToNum, materialColor } from './parts3d';
import type { SketchCanvas } from './sketchCanvas';
import type { DocumentState } from './types';
import { cutLineText, fmtLen, fmtParamLen, type Units } from './units';
import { lengthField } from './lengthField';

export const MESSAGE_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];
export const PROXY_PATH = '/__import';

export interface ImportContext {
  toolbar: HTMLElement;
  host: HTMLElement;
  sketch: () => SketchCanvas;
  hint: (text: string, transient?: boolean) => void;
  units: () => Units;
  isDirty: () => boolean;
  markClean: () => void;
  /** Open a .makercad.json project (when one is dropped). */
  openProject: (text: string, label: string) => boolean;
  /** Called after a successful import (hide the recliner, frame the camera…). */
  onImported: (state: DocumentState) => void;
  /** Save a file (the Export design JSON button). */
  download?: (name: string, text: string, type: string) => void;
}
export interface ImportUI {
  /** Re-render the panel for the current document. */
  update(state: DocumentState): void;
  importText(text: string, opts?: { baseUrl?: string; name?: string; confirm?: boolean; maps?: FieldMap[] }): ReadResult & { applied: boolean };
  importUrl(url: string): Promise<ReadResult & { applied: boolean; via?: string }>;
  /** Resolves once a `?import=` on page load has finished (or immediately if there was none). */
  ready: Promise<void>;
  /** The document as a maker-cad.import 1.x file (with the source's extension block, updated, when it has a writer). */
  exportFile(): ImportFile;
}

/** Fetch an import file: direct (needs CORS on the source) then, on a network/CORS failure, the dev-server proxy. */
export async function fetchImport(url: string, fetchFn: typeof fetch = fetch): Promise<{ text: string; via: 'direct' | 'proxy' }> {
  let direct: Response | null = null;
  try {
    direct = await fetchFn(url, { mode: 'cors', credentials: 'omit' });
  } catch {
    direct = null; // network error or blocked by CORS → try the proxy
  }
  if (direct) {
    if (!direct.ok) throw new Error(`HTTP ${direct.status} ${direct.statusText} for ${url}`);
    return { text: await direct.text(), via: 'direct' };
  }
  let viaProxy: Response;
  try {
    viaProxy = await fetchFn(`${PROXY_PATH}?url=${encodeURIComponent(url)}`);
  } catch (e) {
    throw new Error(`couldn't fetch ${url} (direct fetch failed — CORS or offline — and the import proxy is unreachable: ${(e as Error).message})`);
  }
  if (!viaProxy.ok) {
    let msg = `${viaProxy.status}`;
    try { msg = ((await viaProxy.json()) as { error?: string }).error ?? msg; } catch { /* not json */ }
    throw new Error(`couldn't fetch ${url} (direct fetch failed; proxy: ${msg})`);
  }
  return { text: await viaProxy.text(), via: 'proxy' };
}

const safeImg = (u: string) => /^(https?:|data:image\/|\/|\.)/i.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u);

export function installImport(ctx: ImportContext): ImportUI {
  const mk = (html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
  const fileInput = mk(`<input type="file" id="import-file" accept=".json,application/json" hidden />`) as HTMLInputElement;
  const btn = mk(`<button class="tool" data-x="import" title="Import a piece (maker-cad.import JSON, or the TCF export) as editable 3D parts — also: drop a .json on the window, or open with ?import=&lt;url&gt;">Import</button>`);
  const openBtn = ctx.toolbar.querySelector('[data-x="open"]');
  if (openBtn?.nextSibling) ctx.toolbar.insertBefore(btn, openBtn.nextSibling); else ctx.toolbar.appendChild(btn);
  ctx.toolbar.appendChild(fileInput);

  const panel = mk(`<aside class="piece-panel hidden" data-testid="piece-panel"></aside>`);
  ctx.host.appendChild(panel);
  let errors: string[] = [];
  let warnings: string[] = [];
  let errorSource = '';
  /** an import the user declined to replace the document with: offered again (replace / import beside / dismiss) */
  let pending: { r: ReadResult; source: string } | null = null;
  let collapsed = false;
  const closedGroups = new Set<string>();
  let key = '';

  const render = (state: DocumentState, force = false) => {
    const piece = state.piece ?? null;
    const parts = state.parts ?? [];
    const k = JSON.stringify([piece, parts.map((p) => [p.id, p.name, p.group, p.materialId]), state.selectedPartIds ?? [], errors, warnings, pending?.source ?? '', collapsed, [...closedGroups], ctx.units()]);
    if (k === key && !force) return;
    key = k;
    const show = !!piece || parts.length > 0 || errors.length > 0 || !!pending;
    panel.classList.toggle('hidden', !show);
    panel.classList.toggle('collapsed', collapsed);
    if (!show) { panel.innerHTML = ''; return; }
    panel.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'pp-head';
    const tg = document.createElement('button');
    tg.className = 'pp-toggle';
    tg.textContent = collapsed ? '▸' : '▾';
    tg.title = collapsed ? 'Show the piece panel' : 'Collapse';
    tg.addEventListener('click', () => { collapsed = !collapsed; render(state, true); });
    const title = document.createElement('span');
    title.className = 'pp-title';
    title.textContent = piece?.meta.title ?? (errors.length ? 'Import failed' : 'Parts');
    head.append(tg, title);
    // Gauge r49 #9: parts the image fit could not confirm raise the badge too, not only a LOW CONFIDENCE note
    const lowN = new Set((state.parts ?? []).flatMap((p) => (p.ext?.lowConfidence ? [p.ext.lowConfidence] : []))).size; // members, not their bodies
    if (piece && (designNotes(piece).warnings.length || lowN)) {
      const ws = [...designNotes(piece).warnings, ...(lowN ? [`${lowN} low-confidence member${lowN === 1 ? '' : 's'} (the image fit could not confirm ${lowN === 1 ? 'it' : 'them'})`] : [])];
      const low = lowN > 0 || ws.some((n) => /\blow[\s-]+confidence\b/i.test(n));
      const b = document.createElement('span'); b.className = 'badge badge-low-confidence'; b.dataset.testid = 'low-confidence-badge';
      b.textContent = low ? 'LOW CONFIDENCE' : 'WARNING'; b.title = ws.join('\n'); head.appendChild(b);
    }
    if (errors.length) {
      const x = document.createElement('button');
      x.className = 'pp-toggle';
      x.textContent = '✕';
      x.title = 'Dismiss';
      x.addEventListener('click', () => { errors = []; render(state, true); });
      head.appendChild(x);
    }
    panel.appendChild(head);
    if (collapsed) return;
    const body = document.createElement('div');
    body.className = 'pp-body';
    panel.appendChild(body);
    const section = (cls: string, label?: string) => {
      const s = document.createElement('section');
      s.className = cls;
      if (label) { const h = document.createElement('h4'); h.textContent = label; s.appendChild(h); }
      body.appendChild(s);
      return s;
    };
    if (errors.length) {
      const s = section('pp-errors', `Couldn't import${errorSource ? ` ${errorSource}` : ''}`);
      s.dataset.testid = 'import-errors';
      const ul = document.createElement('ul');
      for (const e of errors.slice(0, 30)) { const li = document.createElement('li'); li.textContent = e; ul.appendChild(li); }
      if (errors.length > 30) { const li = document.createElement('li'); li.textContent = `… ${errors.length - 30} more`; ul.appendChild(li); }
      s.appendChild(ul);
    }
    if (pending) {
      const pr = pending.r;
      const s = section('pp-pending', 'Import not applied');
      s.dataset.testid = 'import-pending';
      const p = document.createElement('p');
      p.textContent = `“${pr.piece!.meta.title}” (${pr.parts!.length} parts) was not loaded because you kept the current document.`;
      const row = document.createElement('div'); row.className = 'pp-pending-actions';
      const b = (label: string, act: string, tip: string) => { const x = document.createElement('button'); x.className = 'btn'; x.textContent = label; x.dataset.pending = act; x.title = tip; row.appendChild(x); return x; };
      b('Replace document', 'replace', 'Load it in place of the current document (Undo brings the current one back)').addEventListener('click', () => { const q = pending!; pending = null; applyImport(q.r); });
      b('Import beside', 'beside', 'Add its parts next to what is already here, as fixed parts (its parameters and features are not merged)').addEventListener('click', () => { const q = pending!; pending = null; importBeside(q.r); });
      b('Dismiss', 'dismiss', 'Forget this import').addEventListener('click', () => { pending = null; render(ctx.sketch().state, true); ctx.hint('Import dismissed — document unchanged', true); });
      s.append(p, row);
    }
    if (piece) renderPiece(piece, state, section, body);
    if (parts.length) renderTree(state, section);
    if (warnings.length) {
      const d = document.createElement('details');
      d.className = 'pp-warnings';
      d.dataset.testid = 'import-warnings';
      d.open = warnings.length <= 5; // a few notes: shown expanded; many: one line to open
      d.innerHTML = `<summary>⚠ ${warnings.length} import note${warnings.length === 1 ? '' : 's'} — the file loaded; check these</summary>`;
      const ul = document.createElement('ul');
      for (const w of warnings) { const li = document.createElement('li'); li.textContent = w; ul.appendChild(li); }
      d.appendChild(ul);
      body.insertBefore(d, body.firstChild); // top of the panel, above the piece and parts
    }
    const dw = body.querySelector('[data-testid="design-warning"]');
    if (dw) body.insertBefore(dw, body.firstChild); // the design's own LOW CONFIDENCE stays first
  };

  const renderPiece = (piece: PieceState, state: DocumentState, section: (c: string, l?: string) => HTMLElement, body: HTMLElement) => {
    const m = piece.meta;
    const meta = section('pp-meta');
    const bits = [m.category, m.source?.app, m.source?.version, m.source?.exportedAt?.slice(0, 10)].filter(Boolean).join(' · ');
    meta.textContent = bits;
    if (m.estimated) { const b = document.createElement('span'); b.className = 'badge badge-estimated'; b.textContent = 'estimated'; b.title = 'The source estimated these dimensions — verify before cutting'; meta.appendChild(b); }
    // overall size as drawn (width X, depth Z, height from the floor), in mm and in inches to 1/16 — both shown always
    const ov = overallOf(state.parts ?? []);
    if (ov) { const o = document.createElement('div'); o.className = 'pp-overall'; o.dataset.testid = 'overall'; const t = overallText(ov); o.textContent = `Overall ${t.text.mm} · ${t.text.in}`; o.title = 'Overall size of the parts as drawn: width (X) × depth (Z) × height from the floor'; meta.appendChild(o); }
    const rev = piece.ext?.revision;
    if (piece.ext) { const b = document.createElement('span'); b.className = 'badge'; b.dataset.testid = 'ext-source'; b.textContent = `${piece.ext.source.schema ?? piece.ext.source.adapter} ${piece.ext.source.version ?? ''}`.trim(); b.title = `Design extras read by ${piece.ext.source.adapter}`; meta.appendChild(b); }
    if (rev) { const r = document.createElement('div'); r.className = 'pp-revision'; r.dataset.testid = 'revision'; r.textContent = `${rev.id ?? 'revision'}${rev.status ? ` (${rev.status})` : ''}${rev.parent ? ` ← ${rev.parent}` : ''}${rev.author ? ` · ${rev.author}` : ''}${rev.summary ? ` — ${rev.summary}` : ''}`; meta.appendChild(r); }
    if (piece.ext?.passthrough || (state.parts ?? []).length) {
      const b = document.createElement('button');
      b.className = 'pp-export'; b.dataset.testid = 'export-design'; b.type = 'button';
      b.textContent = piece.ext?.passthrough ? `Export design JSON (${piece.ext.passthrough.block})` : 'Export design JSON';
      b.title = piece.ext?.passthrough ? `maker-cad.import 1.0 + the “${piece.ext.passthrough.block}” block; edits since import become a new revision` : 'maker-cad.import 1.0';
      b.addEventListener('click', () => {
        const f = toImportFile(ctx.sketch().state.parts ?? [], ctx.sketch().state.piece);
        const name = `${(f.piece.id || 'piece').replace(/[^a-z0-9._-]+/gi, '-')}${piece.ext?.passthrough ? `.${piece.ext.passthrough.block}` : ''}.json`;
        if (ctx.download) ctx.download(name, serializeImportFile(f, ctx.sketch().state.piece), 'application/json');
        const rev = (f as unknown as Record<string, { design?: { revision?: { id?: string; parent?: string } } }>)[piece.ext?.passthrough?.block ?? '']?.design?.revision;
        ctx.hint(`Exported ${name}${rev?.parent && rev.id !== piece.ext?.revision?.id ? ` · new revision ${rev.id} (parent ${rev.parent})` : ''}`, true);
      });
      meta.appendChild(b);
    }
    // design notes (piece.notes + the design block's tcf.notes → ext.notes) high in the panel, not below the fold; a
    // LOW CONFIDENCE / warning note also goes in a banner at the very top (Gauge r40 #16 / ct4: item 7 of 28, unseen)
    const dn = designNotes(piece);
    // Gauge r47 #9: the parts the image fit marked low confidence (tcf.imageFit.lowConfidence / tcf.parts[id].lowConfidence,
    // or its "<member>: the render does not confirm this brief part" note — Gauge r49 #9)
    const lowParts = (state.parts ?? []).filter((p) => p.ext?.lowConfidence);
    if (dn.warnings.length || lowParts.length) {
      const w = document.createElement('div');
      w.className = 'pp-design-warning'; w.dataset.testid = 'design-warning'; w.setAttribute('role', 'alert');
      const h = document.createElement('strong'); h.textContent = lowParts.length || dn.warnings.some((n) => /\blow[\s-]+confidence\b/i.test(n)) ? '⚠ Low confidence — check this design before you build it' : '⚠ Check this design before you build it'; w.appendChild(h);
      for (const n of dn.warnings) { const p = document.createElement('p'); p.textContent = n; w.appendChild(p); }
      const nm = new Set(lowParts.map((p) => p.ext!.lowConfidence!)).size; // members (a leg and its bodies count once)
      if (nm) { const p = document.createElement('p'); p.dataset.testid = 'design-warning-lowparts'; p.textContent = `${nm} part${nm === 1 ? '' : 's'} the image fit could not confirm — listed in Design notes; check them before cutting`; w.appendChild(p); }
      body.insertBefore(w, body.firstChild);
    }
    if (dn.notes.length || lowParts.length) {
      const s = section('pp-notes', `Design notes (${dn.notes.length + (lowParts.length ? 1 : 0)})`);
      s.dataset.testid = 'design-notes';
      const ul = document.createElement('ul');
      if (lowParts.length) {
        const by = new Map<string, string[]>(); for (const p of lowParts) if (!p.ext?.bodyOf) by.set(p.ext!.lowConfidence!, [...(by.get(p.ext!.lowConfidence!) ?? []), p.id]);
        const li = document.createElement('li'); li.className = 'pp-note-warn pp-note-lowparts'; li.dataset.testid = 'low-confidence-parts';
        for (const p of lowParts) if (!by.has(p.ext!.lowConfidence!)) by.set(p.ext!.lowConfidence!, []);
        li.textContent = `LOW CONFIDENCE parts (the image fit could not confirm them — check before cutting): ${[...by].map(([m, ids]) => (ids.length === 1 && ids[0] === m ? m : ids.length ? `${m} (${ids.join(', ')})` : m)).join(', ')}`;
        li.title = 'Select them'; li.addEventListener('click', () => ctx.sketch().selectParts(lowParts.map((p) => p.id)));
        ul.appendChild(li);
      }
      for (const n of dn.notes) { const li = document.createElement('li'); li.textContent = n; if (isDesignFlag(n)) li.className = 'pp-note-flag'; ul.appendChild(li); }
      s.appendChild(ul);
    }
    const hist = [...(piece.ext?.history ?? []), ...(rev ? [rev] : [])];
    if (hist.some((h) => h.customerNotes?.length) || (piece.ext?.history?.length ?? 0) > 0) {
      const s = section('pp-history', 'Design history');
      s.dataset.testid = 'history';
      const ol = document.createElement('ol');
      for (const h of hist) {
        const li = document.createElement('li');
        li.dataset.revision = h.id ?? '';
        li.textContent = `${h.id ?? '?'}${h.author ? ` · ${h.author}` : ''}${h.createdAt ? ` · ${h.createdAt.slice(0, 16).replace('T', ' ')}` : ''}${h.summary ? ` — ${h.summary}` : ''}`;
        for (const n of h.customerNotes ?? []) { const q = document.createElement('blockquote'); q.className = 'pp-customer-note'; q.textContent = n; li.appendChild(q); }
        ol.appendChild(li);
      }
      s.appendChild(ol);
    }
    if (piece.ext?.renders?.length) {
      const s = section('pp-renders', 'Renders');
      s.dataset.testid = 'renders';
      for (const r of piece.ext.renders) {
        const d = document.createElement('div');
        d.className = `pp-render status-${r.status}`;
        d.dataset.render = r.id;
        d.dataset.status = r.status;
        const st = document.createElement('span'); st.className = `badge badge-${r.status}`; st.textContent = r.status; d.appendChild(st);
        d.appendChild(document.createTextNode(` ${r.view ?? r.id}${r.revisionId ? ` · ${r.revisionId}` : ''}${r.hashOk ? ' · prompt hash ✓' : r.hashOk === false ? ' · prompt hash ✗' : ''}`));
        d.title = [r.url, ...(r.notes ?? [])].filter(Boolean).join('\n');
        s.appendChild(d);
      }
    }
    if (piece.adaptedFrom) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = `from ${piece.adaptedFrom}`; b.title = 'Converted by the built-in adapter'; meta.appendChild(b); }
    if (m.brief) { const p = document.createElement('p'); p.className = 'pp-brief'; p.textContent = m.brief; section('pp-brief-wrap', 'Brief').appendChild(p); }
    const imgs = (m.imageUrls ?? []).filter(safeImg);
    if (imgs.length) {
      // images load on demand: an unreachable concept image shouldn't put a network error in the console on import
      const s = section('pp-images');
      const btn = document.createElement('button');
      btn.className = 'pp-images-show'; btn.type = 'button'; btn.textContent = `Show ${Math.min(imgs.length, 6)} image${imgs.length > 1 ? 's' : ''}`;
      btn.addEventListener('click', () => { for (const img of s.querySelectorAll<HTMLImageElement>('img[data-src]')) { img.src = img.dataset.src!; delete img.dataset.src; } btn.remove(); });
      s.appendChild(btn);
      for (const u of imgs.slice(0, 6)) {
        const a = document.createElement('a');
        a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer';
        const img = document.createElement('img');
        img.dataset.src = u; img.alt = m.title;
        // unreachable (offline, another host, or an HTML fallback): a tidy placeholder instead of the broken-image icon
        img.addEventListener('error', () => {
          a.classList.add('broken');
          const ph = document.createElement('div'); ph.className = 'pp-img-missing'; ph.dataset.testid = 'image-unavailable';
          let host = ''; try { host = new URL(u, location.href).host; } catch { /* keep empty */ }
          ph.textContent = 'image unavailable offline'; if (host) { const sm = document.createElement('small'); sm.textContent = host; ph.appendChild(sm); }
          img.replaceWith(ph);
        });
        a.appendChild(img);
        s.appendChild(a);
      }
    }
    const params = Object.entries(piece.parameters);
    // the unit these fields are drawn in: every one shows AND parses in it (a units switch redraws the panel; a field
    // is never read in a unit other than the one it shows)
    const u = ctx.units();
    if (params.length) {
      const s = section('pp-params', 'Parameters');
      let values: Record<string, number> = {};
      const eff = effectiveParameters(piece.parameters, piece.ext);
      try { values = evaluateParameters(eff); } catch { /* shown as blank */ }
      for (const [name, p0] of params) {
        const p = eff[name] ?? p0;
        const drivers = accentDriversOf(name, piece.ext);
        const row = document.createElement('label');
        row.className = `pp-param${drivers.length ? ' accent-driven' : ''}`;
        row.textContent = `${p.label ?? name}${drivers.length ? ' ◆' : ''}`;
        const pmeta = piece.ext?.parameterMeta?.[name];
        row.title = [p.description, pmeta?.group ? `group ${pmeta.group}` : '', pmeta?.editableBy?.length ? `editable by ${pmeta.editableBy.join(', ')}` : '', pmeta?.ownedBy ? `owned by ${pmeta.ownedBy}` : '', pmeta?.provenance ? provenanceText(pmeta.provenance) : '', p.expression ? `= ${p.expression}` : '', p.min !== undefined || p.max !== undefined ? `range ${p.min ?? ''}–${p.max ?? ''}${p.unit === 'mm' || !p.unit ? ' mm' : ''}` : '', drivers.length ? `set by the accent ${drivers.map((a) => `“${a.label}”`).join(', ')}` : ''].filter(Boolean).join(' · ');
        const lock = parameterLock(name, piece.ext, piece.parameters);
        if (lock && !drivers.length) row.classList.add('locked');
        if (pmeta?.step) row.title += `${row.title ? ' · ' : ''}step ${pmeta.step}`;
        if (lock) row.title += `${row.title ? ' · ' : ''}${lock}`;
        const v = values[name];
        const commit = (nv: number, shownAs: string) => {
          const err = ctx.sketch().setParameter(name, nv);
          ctx.hint(err ?? `${p.label ?? name} = ${shownAs} · bound parts updated · Undo reverts`, true);
        };
        let inp: HTMLInputElement | HTMLSelectElement;
        if (pmeta?.options?.length) {
          const sel = document.createElement('select');
          for (const o of pmeta.options) { const op = document.createElement('option'); op.value = String(o); op.textContent = p.unit === 'mm' || !p.unit ? fmtParamLen(o, u) : String(o); sel.appendChild(op); }
          if (v !== undefined && !pmeta.options.includes(v)) { const op = document.createElement('option'); op.value = String(v); op.textContent = `${fmtParamLen(v, u)} (not an option)`; sel.appendChild(op); }
          sel.value = String(v);
          sel.addEventListener('change', () => commit(Number(sel.value), sel.selectedOptions[0]?.textContent ?? sel.value));
          inp = sel;
        } else {
          const t = document.createElement('input');
          t.type = 'text';
          const len = p.unit === 'mm' || !p.unit;
          // the shared length field: stored precision, unit remembered, Enter-as-shown a no-op, range enforced
          const f = lengthField(t, { units: u, mm: () => v, unitless: !len, label: p.label ?? name, min: p.min, max: p.max,
            commit: (nv) => { const err = ctx.sketch().setParameter(name, nv); if (err) return err; ctx.hint(`${p.label ?? name} = ${len ? fmtParamLen(nv, u) : nv} · bound parts updated · Undo reverts`, true); },
            onError: (m) => ctx.hint(m, true), onSame: () => ctx.hint(`${p.label ?? name} unchanged (${t.value})`, true) });
          const range = f.rangeText();
          t.title = [len ? `in ${u} (or type a unit: 2438mm, 96in, 8ft 4 1/2in)` : '', range ? `range ${range}` : ''].filter(Boolean).join(' · ');
          if (range) t.dataset.range = range;
          t.addEventListener('keydown', (e) => {
            e.stopPropagation();
            // spinner / arrow keys: ± step (× 10 with Shift) from the current value, exactly — never snapped to the grid
            if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && v !== undefined && !t.disabled) {
              e.preventDefault();
              const inc = (pmeta?.step && pmeta.step > 0 ? pmeta.step : 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
              const nv = +(v + inc).toFixed(6);
              return commit(nv, len ? fmtParamLen(nv, f.units) : String(nv));
            }
          });
          inp = t;
        }
        inp.dataset.param = name;
        inp.disabled = p.expression !== undefined || drivers.length > 0 || !!lock;
        if (pmeta?.provenance?.precision) row.dataset.precision = pmeta.provenance.precision;
        row.appendChild(inp);
        s.appendChild(row);
      }
    }
    if (piece.materials.length) {
      const s = section('pp-materials', 'Materials');
      for (const mat of piece.materials) {
        const d = document.createElement('div');
        d.className = 'pp-material';
        const sw = document.createElement('span');
        sw.className = 'swatch';
        sw.style.background = `#${hexToNum(materialColor(mat)).toString(16).padStart(6, '0')}`;
        d.appendChild(sw);
        d.appendChild(document.createTextNode(`${mat.name} · ${mat.kind}${mat.finish ? ` · ${mat.finish}` : ''}`));
        const mx = piece.ext?.materials?.[mat.id];
        if (mx) { const v = document.createElement('div'); v.className = 'pp-vendor'; v.dataset.vendor = mat.id; v.textContent = materialExtText(mx); d.appendChild(v); }
        s.appendChild(d);
      }
    }
    const accents = piece.ext?.accents ?? [];
    if (accents.length) {
      const s = section('pp-accents', 'Accents');
      s.dataset.testid = 'accents';
      for (const a of accents) {
        const row = document.createElement('label');
        row.className = 'pp-accent';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = a.enabled; cb.dataset.accent = a.id;
        cb.addEventListener('change', () => {
          const err = ctx.sketch().setAccent(a.id, cb.checked);
          ctx.hint(err ?? `${a.label} ${cb.checked ? 'on' : 'off'}${a.drives ? ` · ${Object.keys(a.drives).map((k) => piece.parameters[k]?.label ?? k).join(', ')} ${cb.checked ? 'set by the accent' : 'back to the base value'} · bound parts updated` : ''} · Undo reverts`, true);
        });
        const mat = piece.materials.find((m) => m.id === a.materialId);
        const drives = Object.entries(a.drives ?? {}).map(([k, d]) => `${piece.parameters[k]?.label ?? k} → ${d.value !== undefined ? fmtLen(d.value, ctx.units()) : `= ${d.expression}`}${d.reason ? ` (${d.reason})` : ''}`);
        row.append(cb, document.createTextNode(` ${a.label}${mat ? ` · ${mat.name}` : ''}${a.treatment ? ` · ${a.treatment}` : ''} · ${a.parts.length} part(s)`));
        row.title = [...drives, ...(a.creates?.length ? [`creates: ${a.creates.join(', ')}`] : []), ...(a.rules ?? []).map((r) => `${r.satisfied === false ? '✗' : '✓'} ${r.requires} (${r.ref})`), ...(a.notes ?? [])].join('\n');
        s.appendChild(row);
        if (drives.length) { const dd = document.createElement('div'); dd.className = 'pp-accent-drives'; dd.textContent = drives.join(' · '); s.appendChild(dd); }
      }
    }
    const kits = piece.ext?.hardware ?? [];
    if (kits.length) {
      const s = section('pp-hardware', 'Hardware kits');
      const ul = document.createElement('ul');
      for (const k of kits) { const li = document.createElement('li'); li.dataset.kit = k.id; li.textContent = `${k.qty && k.qty > 1 ? `${k.qty} × ` : ''}${k.name}${k.vendor ? ` · ${vendorText(k.vendor)}` : ''}${k.items?.length ? ` — ${k.items.map((i) => `${i.qty}× ${i.name}${i.sku ? ` (${i.sku})` : ''}`).join(', ')}` : ''}`; ul.appendChild(li); }
      s.appendChild(ul);
    }
    const allCons = [...piece.constraints.map((c) => ({ ...c, source: undefined as string | undefined })), ...(piece.ext?.constraints ?? [])];
    if (allCons.length) {
      const s = section('pp-constraints', 'Constraints (descriptive)');
      const ul = document.createElement('ul');
      for (const c of allCons) { const li = document.createElement('li'); const refs = 'refs' in c && c.refs ? c.refs.map((r) => `${r.part}${r.face ? `.${r.face}` : ''}`) : c.parts ?? []; li.textContent = `${c.type}${refs.length ? ` · ${refs.join(', ')}` : ''}${c.value !== undefined ? ` = ${c.value}${'unit' in c && c.unit ? ` ${c.unit}` : ''}` : ''}${c.text ? ` — ${c.text}` : ''}${c.source ? ` [${c.source}]` : ''}`; ul.appendChild(li); }
      s.appendChild(ul);
    }
    const bom = piece.ext?.bom ?? [];
    if (bom.length) {
      const d = document.createElement('details');
      d.className = 'pp-bom';
      d.dataset.testid = 'bom';
      d.innerHTML = `<summary>Bill of materials · ${bom.length} lines</summary><ul>${bom.map((b) => `<li>${escHtml(b.description)}${b.quantity !== undefined ? ` — ${b.quantity}${b.unit ? ` ${escHtml(b.unit)}` : ''}` : ''}</li>`).join('')}</ul>`;
      section('pp-bom-wrap').appendChild(d);
    }
    const rows = cutListOf(state.parts ?? [], piece.ext, piece.materials);
    if (rows.length) {
      const d = document.createElement('details');
      d.className = 'pp-cutlist';
      d.dataset.testid = 'cut-list';
      d.innerHTML = `<summary>Cut list · ${rows.reduce((n, r) => n + r.qty, 0)} pieces${piece.ext?.cutList?.length ? ' (from the source)' : ' (from the parts)'}</summary>`;
      const t = document.createElement('table');
      const u = ctx.units();
      // source rows follow edits (model.cutListOf, the same rule as the export): `resized` rows show the new size and the
      // cut list stays current; `stale` rows (an edit the row can't follow) keep the imported size, as the export does
      const byId = new Map((state.parts ?? []).map((p) => [p.id, p]));
      // host rows: the inlay pockets cut into their parts (live recess[], so they follow edits; else the source row's)
      const pocketsOf = (r: (typeof rows)[number]) => {
        const live = r.parts.flatMap((id) => (byId.get(id)?.ext?.recess ?? []).map((x) => ({ inlay: x.inlay, face: x.face, depth: x.depth, shape: x.outline.kind, width: x.outline.width, height: x.outline.height })));
        const ps = live.length ? live : r.pockets ?? [];
        if (!ps.length) return '';
        const uniq = [...new Map(ps.map((x) => [`${x.inlay}|${x.face}|${x.depth}|${x.width}|${x.height}`, x])).values()];
        return `<div class="pp-pockets" data-testid="cut-pockets">pockets: ${uniq.map((x) => `${escHtml(x.inlay)} ${escHtml(x.face)} ${x.shape === 'ring' ? `Ø${fmtLen(x.width, u)}` : `${fmtLen(x.width, u)} × ${fmtLen(x.height, u)}`} × ${fmtLen(x.depth, u)} deep`).join('; ')}</div>`;
      };
      const was = (r: (typeof rows)[number]) => (r.edit ? [r.edit.from.length, r.edit.from.width, r.edit.from.thickness].map((v) => fmtLen(v, u)).join(' × ') : '');
      const resizedN = rows.filter((r) => r.edit?.state === 'resized').length, staleN = rows.filter((r) => r.edit?.state === 'stale').length;
      t.innerHTML = `<tr><th>Qty</th><th>Part</th><th>L × W × T</th><th>Material</th></tr>` + rows.map((r) => {
        const st = r.edit?.state, dims = r.finished ? [r.finished.length, r.finished.width, r.finished.thickness] : null;
        const title = st === 'resized' ? ` title="Resized by an edit (the source row said ${was(r)}); the cut list stays current"` : st === 'stale' ? ` title="This edit can't be carried into the row (the source row's ${was(r)} is kept); Export design JSON marks the cut list stale"` : '';
        const tag = st === 'resized' ? ' <span class="pp-resized">resized · current</span>' : st === 'stale' ? ' <span class="pp-stale">stale</span>' : '';
        return `<tr data-cut="${escHtml(r.parts.join(' '))}" class="${[r.precision === 'estimated' ? 'est' : '', st ?? ''].filter(Boolean).join(' ')}"${title}><td>${r.qty}</td><td>${escHtml(r.label)}${r.stock ? ` · ${escHtml(r.stock)}` : ''}${pocketsOf(r)}</td><td>${dims ? dims.map((v) => fmtLen(v, u)).join(' × ') : '—'}${r.shoulderLength !== undefined ? `<div class="pp-shoulder" data-testid="cut-shoulder">${cutLineText(r.finished?.length, r.shoulderLength, r.tenonAllowance, u)}</div>` : ''}${tag}</td><td>${escHtml(piece.materials.find((m) => m.id === r.materialId)?.name ?? '')}</td></tr>`;
      }).join('');
      if (resizedN) d.querySelector('summary')!.insertAdjacentHTML('beforeend', ` · <span class="pp-resized">${resizedN} row${resizedN === 1 ? '' : 's'} resized · current (changed by edits; Export design JSON writes them)</span>`);
      if (staleN) d.querySelector('summary')!.insertAdjacentHTML('beforeend', ` · <span class="pp-stale">${staleN} row${staleN === 1 ? '' : 's'} stale (an edit these rows can't follow; Export design JSON marks the cut list stale)</span>`);
      d.appendChild(t);
      // drawn tenon ends (tcf.parts[id].tenonEndOf) are tenon stock of a rail, so they have no row of their own
      const ends = (state.parts ?? []).filter((p) => p.ext?.tenonEndOf && !rows.some((r) => r.parts.includes(p.id)));
      if (ends.length) d.insertAdjacentHTML('beforeend', `<div class="pp-tenon-ends" data-testid="cut-tenon-ends">${ends.length} drawn tenon end${ends.length === 1 ? '' : 's'} (${ends.map((p) => `${escHtml(p.id)} on ${escHtml(p.ext!.tenonEndOf!)}`).join(', ')}): part of the rails' tenon stock, no row of their own</div>`);
      section('pp-cutlist-wrap').appendChild(d);
    }
    void state;
  };

  const renderTree = (state: DocumentState, section: (c: string, l?: string) => HTMLElement) => {
    const parts = state.parts ?? [];
    const sel = new Set(state.selectedPartIds ?? []);
    const s = section('pp-tree', `Parts · ${parts.length}`);
    s.dataset.testid = 'group-tree';
    const groups = new Map<string, typeof parts>();
    for (const p of parts) { const g = p.group || 'Ungrouped'; (groups.get(g) ?? groups.set(g, []).get(g)!).push(p); }
    for (const [g, ps] of groups) {
      const d = document.createElement('details');
      d.open = !closedGroups.has(g);
      d.dataset.group = g;
      d.addEventListener('toggle', () => { if (d.open) closedGroups.delete(g); else closedGroups.add(g); });
      const sum = document.createElement('summary');
      const gb = document.createElement('button');
      gb.className = `pp-group${ps.every((p) => sel.has(p.id)) ? ' active' : ''}`;
      gb.dataset.groupSelect = g;
      gb.textContent = `${g} (${ps.length})`;
      gb.title = 'Select the whole group';
      gb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); ctx.sketch().selectParts(ps.map((p) => p.id)); });
      sum.appendChild(gb);
      d.appendChild(sum);
      const ul = document.createElement('ul');
      for (const p of ps) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.className = `pp-part kind-${p.kind}${sel.has(p.id) ? ' active' : ''}${p.ext?.accents?.length ? ' has-accent' : ''}${p.ext?.lowConfidence ? ' low-confidence' : ''}`;
        b.dataset.part = p.id;
        b.dataset.kind = p.kind;
        b.textContent = `${p.kind === 'extrusion' ? '⬒ ' : ''}${p.name}`;
        b.title = `${p.kind}${p.kind === 'extrusion' ? ` (${p.profile.outer.length}-point profile × ${p.dimensions.depth} mm)` : ''} · ${p.id}${p.estimated || p.ext?.precision === 'estimated' ? ' · estimated' : p.ext?.precision ? ` · ${p.ext.precision}` : ''}${p.ext?.accents?.length ? ` · accent: ${p.ext.accents.join(', ')}` : ''}${p.ext?.lowConfidence ? ' · LOW CONFIDENCE (image fit)' : ''}`;
        b.addEventListener('click', (e) => {
          const cur = ctx.sketch().state.selectedPartIds ?? [];
          ctx.sketch().selectParts(e.shiftKey ? (cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]) : [p.id]);
        });
        li.appendChild(b);
        ul.appendChild(li);
      }
      d.appendChild(ul);
      s.appendChild(d);
    }
  };

  const fail = (r: ReadResult, source: string) => {
    errors = r.errors;
    warnings = r.warnings;
    errorSource = source;
    render(ctx.sketch().state, true);
    ctx.hint(`Import failed (${source}): ${r.errors[0] ?? 'unknown error'}${r.errors.length > 1 ? ` (+${r.errors.length - 1} more in the panel)` : ''}`, true);
  };

  const importText: ImportUI['importText'] = (text, opts = {}) => phase('import: read + apply', () => commitImport(readImport(text, { baseUrl: opts.baseUrl, name: opts.name, ...(opts.maps ? { maps: opts.maps } : {}) }), opts));
  /** after reading: report errors, ask before replacing unsaved work, apply */
  const commitImport = (r: ReadResult, opts: Parameters<ImportUI['importText']>[1] = {}): ReadResult & { applied: boolean } => {
    const source = opts.name ?? opts.baseUrl ?? 'file';
    if (!r.ok || !r.parts || !r.piece) { fail(r, source); return { ...r, applied: false }; }
    if (opts.confirm !== false && ctx.isDirty()) {
      const ok = timedConfirm(`Replace the current document with “${r.piece.meta.title}” (${r.parts.length} parts)? Your unsaved changes can be brought back with Undo.`);
      if (!ok) {
        // Gauge r47 H: the address bar must not name a piece the view isn't showing: a declined ?import= drops it now
        if (opts.baseUrl) dropImportParam();
        pending = { r, source };
        render(ctx.sketch().state, true);
        ctx.hint(`Import of “${r.piece.meta.title}” cancelled — document unchanged · the piece panel offers Replace or Import beside`, true);
        return { ...r, applied: false };
      }
    }
    applyImport(r);
    return { ...r, applied: true };
  };
  const applyImport = (r: ReadResult) => {
    errors = [];
    warnings = r.warnings;
    ctx.sketch().setDocument({ shapes: [], solids: [], selectedId: null, parts: r.parts, piece: r.piece }, true);
    ctx.markClean();
    ctx.onImported(ctx.sketch().state);
    ctx.hint(`Imported “${r.piece!.meta.title}” · ${r.parts!.length} parts${r.adaptedFrom ? ` · converted from ${r.adaptedFrom}` : ''}${r.warnings.length ? ` · ${r.warnings.length} note(s)` : ''} · Undo reverts`); // persistent: the status line keeps showing the result
    render(ctx.sketch().state, true);
  };
  /** Add an import's parts next to the current document: ids made unique, placed 200 mm to the right of what's
   * there, bindings dropped (its parameters aren't merged), materials added where the id is new. */
  const importBeside = (r: ReadResult) => {
    const st = ctx.sketch().state, cur = st.parts ?? [];
    const taken = new Set(cur.map((p) => p.id)), ren = new Map<string, string>();
    for (const p of r.parts!) { let id = p.id, k = 2; while (taken.has(id)) id = `${p.id}~${k++}`; taken.add(id); ren.set(p.id, id); }
    const xMax = cur.length ? Math.max(...cur.map((p) => worldBox(p).max[0])) : 0, xMin = Math.min(...r.parts!.map((p) => worldBox(p).min[0]));
    const dx = cur.length ? xMax - xMin + 200 : 0;
    const added = r.parts!.map((p) => {
      const q = structuredClone(p) as typeof p & { bind?: unknown; joinery?: { with?: string }[]; ext?: unknown };
      q.id = ren.get(p.id)!; delete q.bind; delete q.ext;
      q.transform = { ...q.transform, position: { ...q.transform.position, x: q.transform.position.x + dx } };
      for (const j of q.joinery ?? []) if (j.with && ren.has(j.with)) j.with = ren.get(j.with)!;
      return q;
    });
    const piece = st.piece ? { ...st.piece, materials: [...st.piece.materials, ...r.piece!.materials.filter((m) => !st.piece!.materials.some((x) => x.id === m.id))] } : r.piece!;
    ctx.sketch().setDocument({ ...st, parts: [...cur, ...added], piece }, true);
    ctx.onImported(ctx.sketch().state);
    ctx.hint(`Added “${r.piece!.meta.title}” beside the current document · ${added.length} parts (fixed sizes) · Undo reverts`);
    render(ctx.sketch().state, true);
  };

  /** the address bar without ?import= (after a load's import is applied, declined or failed: a reload must neither
   * re-import over edits nor name a piece the view isn't showing) */
  const dropImportParam = () => {
    try { const u = new URL(location.href); if (!u.searchParams.has('import')) return; u.searchParams.delete('import'); history.replaceState(history.state, '', u.href); } catch { /* ignore */ }
  };
  const importUrl: ImportUI['importUrl'] = async (url) => {
    let abs: string;
    try { abs = new URL(url, location.href).href; } catch { const r = { ok: false, errors: [`(url): “${url}” is not a valid URL`], warnings: [] }; fail(r, url); return { ...r, applied: false }; }
    ctx.hint(`Importing ${abs} …`, true); // transient: must not become the base status line once the result is in
    try {
      const { text, via } = await fetchImport(abs);
      // read, (ask,) apply as separate tasks: one long task after the fetch froze the page for seconds
      await yieldToMain();
      const r = phase('import: read', () => readImport(text, { baseUrl: abs }));
      await yieldToMain();
      return { ...phase('import: apply', () => commitImport(r, { baseUrl: abs })), via };
    } catch (e) {
      const r = { ok: false, errors: [`(fetch): ${(e as Error).message}`], warnings: [] };
      fail(r, abs);
      return { ...r, applied: false };
    }
  };

  // Button + file picker.
  btn.addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (f) importText(await f.text(), { name: f.name });
  });

  // Drag and drop (.json → project if it is one, else an import).
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...(e.dataTransfer.types ?? [])].includes('Files');
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); document.body.classList.add('drop-target'); } });
  window.addEventListener('dragleave', () => document.body.classList.remove('drop-target'));
  window.addEventListener('drop', async (e) => {
    document.body.classList.remove('drop-target');
    const f = [...(e.dataTransfer?.files ?? [])].find((x) => /\.json$/i.test(x.name) || x.type === 'application/json');
    if (!f) return;
    e.preventDefault();
    const text = await f.text();
    let fmt: unknown;
    try { fmt = (JSON.parse(text) as { format?: unknown }).format; } catch { /* readImport reports it */ }
    if (fmt === 'maker-cad-project') ctx.openProject(text, `Opened ${f.name}`);
    else importText(text, { name: f.name });
  });

  // postMessage from the TCF site (opener or parent frame), origin-allowlisted.
  window.addEventListener('message', async (e: MessageEvent) => {
    const d = e.data as { type?: string; payload?: unknown; url?: string; requestId?: unknown } | null;
    if (!d || typeof d !== 'object' || d.type !== 'maker-cad.import') return;
    const reply = (msg: object) => { try { (e.source as Window | null)?.postMessage({ type: 'maker-cad.import.result', requestId: d.requestId, ...msg }, e.origin); } catch { /* source gone */ } };
    if (!MESSAGE_ORIGINS.includes(e.origin)) { ctx.hint(`Ignored an import message from ${e.origin || 'an unknown origin'} (not allowlisted)`, true); return; }
    const payload = d.payload;
    let r: ReadResult & { applied: boolean };
    if (payload && typeof payload === 'object' && typeof (payload as { url?: unknown }).url === 'string' && !(payload as { format?: unknown }).format) r = await importUrl((payload as { url: string }).url);
    else if (typeof payload === 'string') r = importText(payload, { name: `message from ${e.origin}` });
    else r = importText(JSON.stringify(payload ?? null), { name: `message from ${e.origin}` });
    reply({ ok: r.ok && r.applied, applied: r.applied, errors: r.errors, warnings: r.warnings, parts: r.parts?.length ?? 0, title: r.piece?.meta.title });
  });
  for (const target of [window.opener as Window | null, window.parent !== window ? window.parent : null]) {
    if (!target) continue;
    for (const origin of MESSAGE_ORIGINS) { try { target.postMessage({ type: 'maker-cad.ready', format: 'maker-cad.import', formatVersion: IMPORT_VERSION }, origin); } catch { /* cross-origin mismatch is silent */ } }
  }

  // ?import=<url> on load (then drop it from the address bar so a reload doesn't re-import over edits).
  const q = new URLSearchParams(location.search).get('import');
  const ready = q
    ? importUrl(q).then(dropImportParam, dropImportParam)
    : Promise.resolve();

  return { update: (s) => render(s), importText, importUrl, ready, exportFile: () => toImportFile(ctx.sketch().state.parts ?? [], ctx.sketch().state.piece) };
}

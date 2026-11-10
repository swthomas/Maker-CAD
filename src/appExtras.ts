import { docSummary } from './docSummary';
/**
 * Toolbar features layered on main.ts: New / Open / Save project, localStorage autosave + restore,
 * Export STEP, and Fabrication export (zip). Kept out of main.ts so its edits stay small.
 */
import { perfOff } from './perfFlags';
import { csgReady } from './csg';
import { fabPackageForEditor } from './fab';
import { AUTOSAVE_CLEAN_KEY, AUTOSAVE_KEY, emptyDocument, parseProject, serializeProject, storage, tabStorage, type ProjectSettings } from './project';
import type { PosedPart } from './recliner';
import { bodiesFor } from './sceneBodies';
import type { SketchCanvas } from './sketchCanvas';
import { sceneSTEP } from './stepScene';

export interface ExtrasContext {
  toolbar: HTMLElement;
  sketch: () => SketchCanvas;
  hint: (text: string, transient?: boolean) => void;
  download: (name: string, data: BlobPart, type: string) => void;
  getSettings: () => ProjectSettings;
  applySettings: (s: ProjectSettings) => void;
  /** Posed recliner parts if the recliner is shown, else null. */
  chairParts: () => PosedPart[] | null;
}

export interface Extras {
  changed(): void;
  saveNow(): void;
  /** Open project text exactly as the Open button does. */
  open(text: string, label: string): boolean;
  /** Unsaved changes since the last Save / Open / New / Import (an empty document is never dirty). */
  isDirty(): boolean;
  markClean(): void;
}

export function installExtras(ctx: ExtrasContext): Extras {
  const tb = ctx.toolbar;
  const mk = (html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as HTMLElement; };
  // File group goes at the front of the toolbar; STEP + Fabrication after the existing exports.
  const fileGroup = [
    mk(`<button class="tool" data-x="new" title="New empty project (undoable)">New</button>`),
    mk(`<button class="tool" data-x="open" title="Open a .makercad.json project">Open</button>`),
    mk(`<button class="tool" data-x="save" title="Save the project as .makercad.json (Ctrl/Cmd+S)">Save</button>`),
    mk(`<span class="sep"></span>`),
  ];
  for (const el of fileGroup.reverse()) tb.prepend(el);
  const fileInput = mk(`<input type="file" id="project-file" accept=".json,.makercad.json,application/json" hidden />`) as HTMLInputElement;
  tb.appendChild(fileInput);
  tb.appendChild(mk(`<button class="tool export" data-x="step" title="AP214 STEP of the solids (+ recliner if shown), mm, Z up — faceted planar B-rep">Export STEP</button>`));
  tb.appendChild(mk(`<button class="tool export" data-x="fab" title="Fabrication package: one DXF per flat part (layer CUT, mm), STEP + STL per part, manifest.csv, README — as a zip">Fabrication</button>`));

  let timer = 0;
  let restoring = false;
  const docKey = () => { const st = ctx.sketch().state; return JSON.stringify([st.shapes, st.solids, st.parts ?? [], st.piece ?? null]); };
  let cleanKey = JSON.stringify([[], [], [], null]);
  const markClean = () => { cleanKey = docKey(); };
  const isDirty = () => { const st = ctx.sketch().state; const empty = !st.shapes.length && !st.solids.length && !(st.parts ?? []).length; return !empty && docKey() !== cleanKey; };
  // Autosave per tab: each tab keeps its own document in sessionStorage (a reload — HMR, a dev-server restart, the
  // snapshot loop — restores that tab's own document), and also writes the shared localStorage copy, which only a
  // fresh tab reads (last write wins on a fresh load). Nothing listens for another tab's writes.
  const saveNow = () => {
    if (restoring) return;
    const text = serializeProject(ctx.sketch().state, ctx.getSettings()), clean = isDirty() ? '' : '1';
    // with it, whether it had unsaved changes: a restored document that had none (just imported, opened or saved) is
    // clean, so a ?import= on the next load replaces it without asking (Gauge r47 H: the view and the URL agree)
    for (const st of [tabStorage(), storage()]) { if (st) try { st.setItem(AUTOSAVE_KEY, text); st.setItem(AUTOSAVE_CLEAN_KEY, clean); } catch { /* quota */ } }
  };
  const changed = () => {
    if (restoring || perfOff('autosave')) return;
    clearTimeout(timer);
    timer = window.setTimeout(saveNow, 400);
  };

  const load = (text: string, undoable: boolean, label: string, clean = undoable): boolean => {
    try {
      const { doc, settings, migratedFrom } = parseProject(text);
      restoring = true;
      ctx.applySettings(settings);
      ctx.sketch().setDocument(doc, undoable);
      restoring = false;
      if (clean) markClean();
      saveNow();
      ctx.hint(`${label} · ${docSummary(doc)}${migratedFrom ? ` · upgraded from project v${migratedFrom}` : ''}${undoable ? ' · Undo reverts' : ''}`, true);
      return true;
    } catch (e) {
      restoring = false;
      ctx.hint(`Couldn't open project: ${(e as Error).message}`, true);
      return false;
    }
  };

  // Restore the autosave from the last session.
  const own = tabStorage()?.getItem(AUTOSAVE_KEY);
  const saved = own ?? storage()?.getItem(AUTOSAVE_KEY);
  const savedClean = (own != null ? tabStorage() : storage())?.getItem(AUTOSAVE_CLEAN_KEY) === '1';
  if (saved) load(saved, false, own ? 'Restored autosave (this tab) · New starts an empty project' : 'Restored autosave from your last session · New starts an empty project', savedClean);

  const save = () => {
    const text = serializeProject(ctx.sketch().state, ctx.getSettings());
    ctx.download('project.makercad.json', text, 'application/json');
    markClean();
    saveNow();
    ctx.hint(`Saved project.makercad.json · ${docSummary(ctx.sketch().state)}`, true);
  };
  const exportStep = () => {
    if (!csgReady()) return ctx.hint('Geometry engine still loading — try again in a moment', true);
    const bodies = bodiesFor(ctx.sketch().state) ?? [];
    const chair = ctx.chairParts();
    const parts = ctx.sketch().state.parts ?? [];
    if (!bodies.length && !chair && !parts.length) return ctx.hint('Nothing to export — extrude a profile, import a piece or show the recliner', true);
    const { text, solids } = sceneSTEP(bodies, chair, 'maker-cad-scene', parts);
    ctx.download('maker-cad-scene.step', text, 'model/step');
    ctx.hint(`Exported maker-cad-scene.step · AP214 · ${solids} solid(s) (${bodies.length} sketch bodies${parts.length ? ` + ${parts.length} parts` : ''}${chair ? ' + recliner parts' : ''}) · mm, Z up`, true);
  };
  const exportFab = () => {
    if (!csgReady()) return ctx.hint('Geometry engine still loading — try again in a moment', true);
    const state = ctx.sketch().state;
    const withChair = !!ctx.chairParts();
    if (!bodiesFor(state)?.length && !withChair && !(state.parts ?? []).length && !(state.sheetMetal ?? []).length) return ctx.hint('Nothing to fabricate — extrude a profile, make a sheet-metal part, import a piece or show the recliner', true);
    const pkg = fabPackageForEditor(state, withChair);
    const n = (c: string) => pkg.groups.filter((g) => g.category === c).reduce((s, g) => s + g.qty, 0);
    const flat = pkg.groups.filter((g) => g.flat).length, bent = pkg.groups.filter((g) => g.bends?.length);
    ctx.download(`${pkg.name}-fab.zip`, pkg.zip as BlobPart, 'application/zip');
    ctx.hint(`Exported ${pkg.name}-fab.zip · ${pkg.groups.length} part kinds (${flat} flat DXF) · metal ${n('metal')} · wood ${n('wood')} · hardware ${n('hardware')} pcs${bent.length ? ` · ${bent.length} bent sheet-metal part${bent.length > 1 ? 's' : ''} (${bent.reduce((k, g) => k + g.bends!.length, 0)} bends, see manifest)` : ''}${pkg.warnings.length ? ` · ${pkg.warnings.length} warning(s) in README.txt` : ''}`, true);
  };

  tb.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-x]');
    if (!btn) return;
    switch (btn.dataset.x) {
      case 'new':
        ctx.sketch().setDocument(emptyDocument(), true);
        { // a new project starts without the recliner preview; its panel collapses to the "Recliner" toggle
          const chair = document.querySelector<HTMLInputElement>('#show-chair');
          if (chair?.checked) { chair.checked = false; chair.dispatchEvent(new Event('change', { bubbles: true })); }
        }
        markClean();
        ctx.hint('New project · Undo brings the previous one back', true);
        return;
      case 'open': fileInput.value = ''; fileInput.click(); return;
      case 'save': return save();
      case 'step': return exportStep();
      case 'fab': return exportFab();
    }
  });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    load(await f.text(), true, `Opened ${f.name}`);
  });
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(); }
  });
  // Settings that live outside the sketch document also autosave.
  for (const sel of ['#lever', '#show-chair', '#units', '#depth', '#extrude-op']) document.querySelector(sel)?.addEventListener(sel === '#lever' ? 'input' : 'change', changed);
  return { changed, saveNow, open: (text, label) => load(text, true, label), isDirty, markClean };
}

/** For tests: open a project text exactly as the Open button does. */
export { parseProject };

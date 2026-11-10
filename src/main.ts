import { phase, yieldToMain } from './mainThread';
import { perfOff } from './perfFlags';
import './style.css';
import { sketchToDXF, type DxfFlavor } from './dxf';
import { sceneItems, trianglesOf } from './exportMesh';
import { ExtrudeView } from './extrudeView';
import { makeDump, type MakerCadDump } from './dimDump';
import { moveShape, sizeLabel } from './geometry';
import { shapeBox } from './sketch/geom2';
import { PropsPanel } from './propsPanel';
import { LEVER_MAX_DEG, partSizeText, poseLever, RatchetLever } from './recliner';
import { posePaneled, renderParts } from './recliner-paneled';
import { defaultAppearance, type MeshInfo } from './extrudeView';
import { appearanceForDensity, appearanceById } from './render/materials';
import { importPartLook } from './partLook';
import { RenderPanel } from './ui/renderPanel';
import { submitRender } from './render/client';
import { appearanceDialog, exportGLB, renderDialog, type PhotorealCtx } from './ui/photorealUI';
import type { DisplayMode } from './render/realisticView';
/** Chair model: rev 7 (default) or the paneled variant (rev 7-P), chosen with ?model=paneled or the picker. */
const CHAIR_MODEL: 'rev7' | 'paneled' = new URLSearchParams(location.search).get('model') === 'paneled' ? 'paneled' : 'rev7';
const poseChair = (deg: number, lock?: { sigma?: number }) => {
  if (CHAIR_MODEL !== 'paneled') return poseLever(deg, lock);
  const p = posePaneled(deg, lock);
  return { ...p, parts: renderParts(p) };
};
const ratchet = new RatchetLever(); // lever lock state machine: engaged on the way out, held off after full, reset at upright
import { SAMPLE_SHAPES } from './sampleSketch';
import { SketchCanvas } from './sketchCanvas';
import { toBinarySTL } from './stl';
import type { DocumentState, Tool } from './types';
import { installExtras, type Extras } from './appExtras';
import { csgReady, onCSGReady } from './csg';
import { installImport, type ImportUI } from './importUI';
import { exactPartBox, partExportItems } from './parts3d';
import { loadCSG } from './manifoldLoader';
import type { ProjectSettings } from './project';
import { bodiesFor, bodyExportItems } from './sceneBodies';
import { fmtLen, fmtParamLen, type Units } from './units';
import { lengthField, relabelLengthFields } from './lengthField';
import { buildRibbon, CheatSheet, ContextMenu, installTooltips, Palette, type MenuItem } from './ui/shell';
import { byId, keyOf, shortcutMap } from './ui/commands';
import { loadSolver } from './solverLoader';
import { solverReady } from './sketch/solverEngine';
import { isDimension } from './sketch/constraints';
import { formDialog, num, type Field } from './ui/dialog';
import { effectiveParameters, parameterLock } from './importFormat/model';
import { KernelClient } from './kernel/client';
import type { KernelOut } from './kernel/mesh';
import { TimelinePanel } from './ui/timeline';
import { featureDialog, paramsDialog, parseParams } from './ui/featureDialogs';
import { ViewCube, type ViewName } from './ui/viewCube';
import { emptyTimeline, type Feature, type FeatureType, type Timeline } from './features/types';
import * as THREE from 'three';
import { csg } from './csg';
import { InspectPanel, type InspectBody } from './ui/inspectPanel';
import { DrawingWorkspace } from './ui/drawingWorkspace';
import { SheetMetalPanel, smBuild, newPartDialog, flangeDialog, bendDialog, rulesDialog } from './ui/sheetMetalPanel';
import type { SheetMetalPart } from './sheetmetal/model';
import type { BodyMesh } from './kernel/mesh';
import { fabPartOf } from './fab/fromSheetMetal';
import { flatPartDXF } from './fab/dxf';
import { bendNote } from './fab/export';
import { Dock } from './ui/dock';
import { BrowserPanel } from './ui/browserPanel';
import { VersionsDialog } from './ui/versionsDialog';
import { idbBackend, VersionStore } from './versions';
import { besideOffset, unionBox, type Box3, type Placement } from './importers/placement';
import { Tutorial, type TutorialStep } from './ui/tutorial';
import { meshBodyFromSTL, meshBodyMesh, openEdges, translateMeshBody, type MeshBody } from './importers/stlMesh';
import { dxfToSketch } from './importers/dxfSketch';
import { serializeProject, parseProject, storage } from './project';
import { holeCallout, viewSpecs } from './drawing/layout';
import type { BodySpec } from './drawing/projectKernel';
import { materialById } from './inspect/materials';
import { guessMaterial } from './inspect/materials';
import { insetsFrom } from './viewMath';
import { AssemblyPanel } from './ui/assemblyPanel';
import { componentDialog, instanceDialog, jointDialog } from './ui/assemblyDialogs';
import { addComponent, addInstance, addJoint, removeInstance, removeJoint, setJointValue, updateInstance } from './assembly/ops';
import { explodePoses, solveAssembly } from './assembly/solve';
import { InterferenceChecker, sweepSummary, type Clash, type SweepStep } from './assembly/interference';
import { bomCsv, bomRows } from './assembly/bom';
import type { Assembly, Instance, Joint } from './assembly/types';

const DEG = Math.PI / 180;
const root = document.querySelector<HTMLDivElement>('#app')!;

root.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">Maker <span>CAD</span></div>
      <div class="toolbar ribbon" id="toolbar"></div>
    </header>
    <div class="hintbar" id="hint"></div>
    <div class="workspace">
      <section class="pane" id="sketch-pane">
        <div class="pane-label">2D Sketch · mm · +Y up</div>
      </section>
      <section class="pane" id="view3d-pane">
        <div class="pane-label">3D View</div>
        <div class="chair-controls" id="chair-controls">
          <label class="check"><input type="checkbox" id="show-chair" checked /> Recliner</label>
          <select id="chair-model" title="Chair model (also ?model=paneled)"><option value="rev7">rev 7</option><option value="paneled">Paneled (rev 7-P)</option></select>
          <div class="row">
            <span class="ctl-label">Lever</span>
            <input id="lever" type="range" min="0" max="${LEVER_MAX_DEG.toFixed(2)}" step="0.25" value="0" title="One side lever: pull (→/↑) to recline the back and raise the footrest together; push (←/↓) to return upright" />
            <span class="ctl-value" id="lever-value">upright</span>
          </div>
          <div class="row"><span class="ctl-value small" id="lever-readout"></span></div>
        </div>
        <div class="empty-3d hidden" id="empty-3d">
          Draw a rectangle or circle, select it, then Extrude.<br/>
          Orbit with drag · scroll to zoom.
        </div>
      </section>
    </div>
    <footer class="status">
      <div><span class="label">Selection</span> · <span class="value size" id="size-readout">Nothing selected</span></div>
      <div><span class="label">Shapes</span> · <span class="value" id="shape-count">0</span></div>
      <div><span class="label">Solids</span> · <span class="value" id="solid-count">0</span></div>
      <div><span class="label">Cursor</span> · <span class="value" id="cursor">–</span></div>
      <div><span class="label">Snap</span> · <span class="value" id="snap">grid · endpoints</span></div>
      <div><span class="label">Constraints</span> · <span class="value" id="constraint-state">–</span></div>
      <div class="help-hint"><kbd>/</kbd> search · <kbd>?</kbd> shortcuts</div>
    </footer>
  </div>
`;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
/** Phase 5 drawing workspace (created further down; null until then). */
let dwg = null as unknown as DrawingWorkspace;
/** Phase 6 sheet-metal panel (created further down) and the flat / folded display switch. */
let smPanel = null as unknown as SheetMetalPanel;
let smFlat = false;
/** Phase 7 browser (model tree) and tutorial (created further down). */
let browser = null as unknown as BrowserPanel;
let tutorial = null as unknown as Tutorial;
const sketchPane = $('#sketch-pane');
const view3dPane = $('#view3d-pane');
const hintEl = $('#hint');
const sizeEl = $('#size-readout');
const toolbar = $('#toolbar');
const ribbon = buildRibbon(toolbar, {
  Solid: [{ section: 'Create', html: `<label class="field" data-tip="Extrude depth — type a number (mm or in per Units, or 3/4in)">Depth <input id="depth" type="text" inputmode="decimal" value="19" /></label><select id="extrude-op" data-tip="New body adds a solid (inner profiles become through-holes) · Cut subtracts this profile from the solids it overlaps"><option value="new">New body</option><option value="cut">Cut</option></select>` }],
  Inspect: [{ section: 'View', html: `<label class="field" data-tip="Display/entry units (geometry is always stored in mm)">Units <select id="units"><option value="mm">mm</option><option value="in">in</option></select></label>` }],
  Drawing: [{ section: '2D', html: `<select id="dxf-flavor" data-tip="DXF flavour: R12 (opens everywhere) or R2000 LWPOLYLINE"><option value="r12">R12</option><option value="lw">R2000 (LWPOLYLINE)</option></select>` }],
});
installTooltips(document.body);
const palette = new Palette((id) => runCommand(id));
const menu = new ContextMenu();
const cheats = new CheatSheet();
const depthInput = $<HTMLInputElement>('#depth');
const unitsSel = $<HTMLSelectElement>('#units');
const flavorSel = $<HTMLSelectElement>('#dxf-flavor');
const showChair = $<HTMLInputElement>('#show-chair');
const chairModel = $<HTMLSelectElement>('#chair-model');
chairModel.value = CHAIR_MODEL;
chairModel.addEventListener('change', () => { const u = new URL(location.href); if (chairModel.value === 'paneled') u.searchParams.set('model', 'paneled'); else u.searchParams.delete('model'); location.href = u.toString(); });
const leverInput = $<HTMLInputElement>('#lever');
const leverValue = $('#lever-value');
const leverReadout = $('#lever-readout');
const emptyEl = $('#empty-3d');

const view3d = new ExtrudeView(view3dPane);
// Gauge's read-only dimensional hook: per part the world bbox of the mesh as drawn, rotation, material, cut row; the
// displayed overall size and the piece type (src/dimDump.ts; `npm run dump -- <file>` is the same code in node)
(window as unknown as { __makerCadDump: () => MakerCadDump }).__makerCadDump = () => {
  // bboxes from the exact analytic geometry at the drawn placement, never from the display tessellation
  const st = sk().state, mats = view3d.partWorldMatrices();
  const parts = (st.parts ?? []).filter((p) => mats.has(p.id));
  return makeDump(parts, st.piece, (p) => exactPartBox(p, mats.get(p.id)), 'viewport', (p) => view3d.partWorldQuaternion(p.id), (p) => view3d.partDrawnLook(p.id));
};
/** Phase 7: the right-hand dock column — the 3D view shrinks for it, panels are sections (not overlays). */
const dock = new Dock($('.workspace'), () => { window.dispatchEvent(new Event('resize')); view3d.refreshInsets(); });
const dockBrowser = dock.section('browser'), dockInspect = dock.section('inspect'), dockAsm = dock.section('assembly'), dockBom = dock.section('bom'), dockSm = dock.section('sheetmetal');
let units: Units = 'mm';
let depthMm = 19;
let leverDeg = 0;
let assemblyLabel: string | null = null;
let baseHint = '';
let hintTimer = 0;

function hint(text: string, transient = false): void {
  hintEl.textContent = text;
  if (!transient) baseHint = text;
  else {
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => (hintEl.textContent = baseHint), 4000);
  }
}

function sizeFromState(state: DocumentState): void {
  const shape = state.shapes.find((sh) => sh.id === state.selectedId);
  if (shape) {
    const solid = state.solids.find((s) => s.sourceShapeId === shape.id);
    sizeEl.textContent = sizeLabel(shape) + (solid ? `  · extruded ${fmtLen(solid.depth, units)} ${units}` : '');
    return;
  }
  const sel = (state.parts ?? []).filter((p) => state.selectedPartIds?.includes(p.id));
  if (sel.length) {
    const d = sel[0].dimensions as unknown as Record<string, number>;
    sizeEl.textContent = sel.length > 1 ? `${sel.length} parts` : `${sel[0].name} · ${['width', 'height', 'depth', 'diameter', 'length'].filter((k) => k in d).map((k) => fmtLen(d[k], units)).join(' × ')} ${units}`;
    return;
  }
  sizeEl.textContent = assemblyLabel ?? 'Nothing selected';
}

function updateEmpty(state: DocumentState): void {
  emptyEl.classList.toggle('hidden', state.solids.length > 0 || (state.parts ?? []).length > 0 || showChair.checked);
}

// Declared before construction: SketchCanvas emits onChange from its constructor.
let sketch: SketchCanvas | undefined;
let tlReady = false; // the timeline section below is initialised (onChange fires before it during start-up)
let extras: Extras | undefined;
let importUI: ImportUI | undefined;
const props = new PropsPanel(sketchPane, {
  onShape: (next) => sk().updateShape(next),
  onDepth: (id, d) => sk().setSolidDepth(id, d),
  onMaterial: (id, m) => sk().setSolidMaterial(id, m),
  onExtrude: () => void addFeature('extrude'),
  onError: (msg) => hint(msg, true),
  onPart: (next) => sk().updatePart(next),
  onParts: (next) => sk().updateParts(next),
});

// ?import= on load: the autosave restore (appExtras) and then the import would each build the 3D view's parts (two
// builds, ~1–2 s each on a slow GPU). Hold the view's parts until the import has settled, then build once.
let framedByImport = false;
let holdViewParts = typeof location !== 'undefined' && new URLSearchParams(location.search).has('import');
sketch = new SketchCanvas(sketchPane, {
  onChange(state) {
    sizeFromState(state);
    $('#shape-count').textContent = String(state.shapes.length);
    if (tlReady) updateSolidCount(); else $('#solid-count').textContent = String(state.solids.length);
    view3d.setSolids(state.solids, bodiesFor(state));
    if (!holdViewParts) view3d.setParts(state.parts ?? [], state.piece, state.selectedPartIds ?? []);
    importUI?.update(state);
    extras?.changed();
    props.update(state, units);
    updateEmpty(state);
    (toolbar.querySelector('[data-action="undo"]') as HTMLButtonElement).disabled = !sketch?.doc.canUndo;
    (toolbar.querySelector('[data-action="redo"]') as HTMLButtonElement).disabled = !sketch?.doc.canRedo;
    if (sketch) $('#constraint-state').textContent = sketch.constraintStatus();
    if (sketch && tlReady) { timelineChanged(state.shapes, state.timeline ?? emptyTimeline()); refreshAssembly(); inspPanel.applySettings(sketch.doc.inspect); }
    tutorial?.refresh();
    if (sketch) view3d.setAppearanceResolver(appearanceOf); // re-apply looks (realistic mode) after undo / load
  },
  onToolHint: (h) => hint(h),
  onMessage: (m) => hint(m, true),
  onToolDone: () => markTool('select'),
  onContextMenu: (at, target) => openMenu(at, target),
  onCursor(p, snap) {
    $('#cursor').textContent = p ? `${fmtLen(p.x, units)}, ${fmtLen(p.y, units)} ${units}` : '–';
    $('#snap').textContent = snap === 'none' ? 'grid · endpoints' : snap;
  },
});
const sk = (): SketchCanvas => sketch!;

view3d.setPartPickHandler((id, shift) => {
  const cur = sk().state.selectedPartIds ?? [];
  sk().selectParts(!id ? [] : shift ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id]);
});
let selChairPart: string | null = null;
view3d.setPickHandler((part) => {
  selChairPart = part?.id ?? null;
  assemblyLabel = part ? partSizeText(part) : null;
  if (part) sizeEl.textContent = assemblyLabel;
  else sizeFromState(sk().state);
});

// ——— Recliner: one lever drives back + footrest ———
function leverText(): string {
  const p = poseChair(leverDeg, { sigma: ratchet.sigma });
  const foot = p.footAngle / DEG;
  return `lever ${leverDeg.toFixed(1)}° · back ${(p.backAngle / DEG).toFixed(1)}° · footrest ${foot <= 0.5 ? 'level' : foot >= 89.5 ? 'stowed' : `${foot.toFixed(0)}° below level`} · lock ${ratchet.state === 'engaged' ? 'engaged (push to full to release)' : 'held off (returns freely; resets at upright)'}`;
}
function applyChair(): void {
  view3d.setChairVisible(showChair.checked);
  view3d.setChair(poseChair(leverDeg, { sigma: ratchet.sigma }).parts);
  leverInput.value = String(leverDeg);
  leverValue.textContent = leverDeg <= 0.01 ? 'upright' : leverDeg >= LEVER_MAX_DEG - 0.01 ? 'full' : `${Math.round((leverDeg / LEVER_MAX_DEG) * 100)}%`;
  leverReadout.textContent = leverText();
  $('#chair-controls').classList.toggle('off', !showChair.checked);
  updateEmpty(sk().state);
}
function setLever(deg: number): void {
  leverDeg = ratchet.move(Math.max(0, Math.min(LEVER_MAX_DEG, deg))); // the pawl stops a return unless it is held off
  applyChair();
}
leverInput.addEventListener('input', () => setLever(Number(leverInput.value)));
showChair.addEventListener('change', () => {
  applyChair();
  view3d.frame(showChair.checked, sk().state.solids.length > 0);
});

// ——— Depth / units ———
// the toolbar depth goes through the shared length field (stored precision, unit remembered, redrawn on a switch)
const depthField = lengthField(depthInput, { units, mm: () => depthMm, label: 'Depth', positive: true, applyOnChange: true,
  commit: (v) => { depthMm = v; }, onError: (m) => hint(m, true) });
function readDepth(): number | null {
  const r = depthField.read();
  depthInput.classList.toggle('bad', r.kind === 'error');
  if (r.kind === 'error') return null;
  if (r.kind === 'value') { depthMm = r.mm; depthField.draw(); }
  return depthMm;
}
depthInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') doExtrude();
});
unitsSel.addEventListener('change', () => {
  units = unitsSel.value as Units;
  sk().setUnits(units);
  // every length field redraws in the new unit at once (each parses in the unit it shows)
  props.update(sk().state, units);
  importUI?.update(sk().state);
  relabelLengthFields(units); // and any box still open (toolbar depth, dimension box, popovers) redraws in the new unit
  sizeFromState(sk().state);
});

function doExtrude(): void {
  const v = readDepth();
  if (!v) return hint('Depth must be a positive length', true);
  depthMm = v;
  const op = ($<HTMLSelectElement>('#extrude-op').value === 'cut' ? 'cut' : 'new') as 'new' | 'cut';
  const err = sk().extrudeSelected(depthMm, op);
  hint(err ?? `Extruded ${fmtLen(depthMm, units)} ${units} — edit depth in the properties panel`, true);
  if (!err && sk().state.solids.length === 1) view3d.frame(showChair.checked, true);
}

// ——— Export ———
function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function exportSTL(): void {
  const chair = showChair.checked ? poseChair(leverDeg, { sigma: ratchet.sigma }).parts : null;
  const bodies = bodiesFor(sk().state);
  const items = bodies ? [...bodyExportItems(bodies), ...sceneItems([], chair)] : sceneItems(sk().state.solids.filter((s) => s.op !== 'cut'), chair);
  const parts3d = sk().state.parts ?? [];
  items.push(...partExportItems(parts3d, csgReady()));
  if (!items.length) return hint('Nothing to export — extrude a profile, import a piece or show the recliner', true);
  const tris = trianglesOf(items);
  download('maker-cad-scene.stl', toBinarySTL(tris), 'model/stl');
  const parts = [`${sk().state.solids.length} solid(s)`, parts3d.length ? `${parts3d.length} part(s)` : '', chair ? `recliner @ ${leverText()}` : ''].filter(Boolean).join(' + ');
  hint(`Exported maker-cad-scene.stl · ${tris.length / 9} triangles · ${parts} · mm, Z up`, true);
}
function exportDXF(): void {
  const shapes = sk().state.shapes;
  if (!shapes.length) return hint('Nothing to export — the sketch is empty', true);
  const flavor = flavorSel.value as DxfFlavor;
  download('maker-cad-sketch.dxf', sketchToDXF(shapes, flavor), 'application/dxf');
  hint(`Exported maker-cad-sketch.dxf · ${shapes.length} entities · ${flavor === 'r12' ? 'R12 LINE/CIRCLE/POLYLINE' : 'R2000 LINE/CIRCLE/LWPOLYLINE'} · mm`, true);
}

// ——— Toolbar, commands, keys, menus ———
function markTool(tool: Tool): void {
  toolbar.querySelectorAll<HTMLButtonElement>('button[data-tool]').forEach((btn) => btn.classList.toggle('active', btn.dataset.tool === tool));
}
function setActiveTool(tool: Tool): void {
  sk().setTool(tool);
  markTool(sk().activeTool);
}
async function askPattern(kind: 'rect' | 'circ'): Promise<void> {
  if (!sk().doc.selection.length) return hint('Select the shapes to pattern first', true);
  const u = units;
  // spacing / centre: shared length fields — OK on the text as shown stores the default exactly (50, not 49.9999)
  const L = (mm: number) => fmtParamLen(mm, u), lf = (mm: number, label: string) => ({ units: u, mm, label });
  const len = (v: string | boolean) => (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  if (kind === 'rect') {
    const v = await formDialog('Rectangular pattern', [
      { key: 'nx', label: 'Columns', type: 'text', value: '3' },
      { key: 'ny', label: 'Rows', type: 'text', value: '1' },
      { key: 'dx', label: `Column spacing (${u})`, type: 'text', value: L(50), hint: 'Centre to centre; negative goes left', length: lf(50, 'Column spacing') },
      { key: 'dy', label: `Row spacing (${u})`, type: 'text', value: L(50), length: lf(50, 'Row spacing') },
    ], { ok: 'Pattern', validate: (v) => { const nx = num(v.nx), ny = num(v.ny); if (!nx || !ny || nx < 1 || ny < 1 || !Number.isInteger(nx) || !Number.isInteger(ny)) return 'Columns and rows must be whole numbers of 1 or more.'; if (nx * ny < 2) return 'That makes only one copy — use 2 or more columns or rows.'; if (len(v.dx) === null || len(v.dy) === null) return 'Spacing must be a length, e.g. 50 or 2in.'; return null; } });
    if (v) sk().pattern({ kind: 'rect', nx: num(v.nx)!, ny: num(v.ny)!, dx: len(v.dx)!, dy: len(v.dy)! });
  } else {
    const v = await formDialog('Circular pattern', [
      { key: 'n', label: 'Count', type: 'text', value: '6', hint: 'Including the original' },
      { key: 'cx', label: `Centre X (${u})`, type: 'text', value: L(0), length: lf(0, 'Centre X') },
      { key: 'cy', label: `Centre Y (${u})`, type: 'text', value: L(0), length: lf(0, 'Centre Y') },
      { key: 'deg', label: 'Total angle (°)', type: 'text', value: '360', hint: '360 spreads copies all the way round' },
    ], { ok: 'Pattern', validate: (v) => { const n = num(v.n); if (!n || n < 2 || !Number.isInteger(n)) return 'Count must be a whole number of 2 or more.'; if (len(v.cx) === null || len(v.cy) === null) return 'Centre must be lengths.'; const d = num(v.deg); if (d === null || d === 0 || Math.abs(d) > 360) return 'Total angle must be between −360 and 360°, not 0.'; return null; } });
    if (v) sk().pattern({ kind: 'circular', n: num(v.n)!, cx: len(v.cx)!, cy: len(v.cy)!, totalDeg: num(v.deg)! });
  }
}
function runCommand(id: string): void {
  const c = byId.get(id);
  if (c?.tool) return setActiveTool(c.tool);
  if (id.startsWith('f-')) { void addFeature(id.slice(2) as FeatureType); return; }
  switch (id) {
    case 'extrude': return doExtrude();
    case 'undo': return sk().undo();
    case 'redo': return sk().redo();
    case 'delete': return sk().deleteSelected();
    case 'select-all': return sk().selectAll();
    case 'fit': return sk().fit();
    case 'construction': { if (!sk().doc.selection.length) return hint('Select geometry first, then toggle Construction', true); sk().toggleConstruction(); return; }
    case 'pattern-rect': void askPattern('rect'); return;
    case 'pattern-circ': void askPattern('circ'); return;
    case 'sample': return sk().loadShapes(structuredClone(SAMPLE_SHAPES).map((s) => ({ ...s, id: `${s.id}_${Math.random().toString(36).slice(2, 6)}` })));
    case 'stl': return exportSTL();
    case 'dxf': return exportDXF();
    case 'palette': return palette.show();
    case 'params': void editParams(); return;
    case 'asm-component': void newComponent(); return;
    case 'asm-insert': void insertInstance(); return;
    case 'asm-joint': void newJoint(); return;
    case 'asm-bom': asmPanel.toggleBom(); return;
    case 'asm-bom-csv': exportBomCsv(); return;
    case 'asm-sweep': { const j = sk().doc.assembly.joints.find((x) => x.type !== 'rigid'); if (j) runSweep(j); else hint('Add a revolute or slider joint first (Assemble → Joint).', true); return; }
    case 'step-brep': void exportBrepStep(); return;
    case 'sm-new': void (async () => { const n = await newPartDialog(sk().doc.sheetMetal); if (n) { setSheetMetal([...sk().doc.sheetMetal, n], `Sheet-metal part “${n.name}”`); view3d.frameKernel(); } })(); return;
    case 'sm-flange': void smEdit('flange'); return;
    case 'sm-bend': void smEdit('bend'); return;
    case 'sm-rules': void smEdit('rules'); return;
    case 'sm-flat': smFlat = !smFlat; refreshAssembly(); return hint(smFlat ? 'Flat pattern (unfolded with the bend allowance)' : 'Folded', true);
    case 'sm-dxf': { const p = smTarget(); if (p) smDXF(p); return; }
    case 'imp-step': void importFile('step'); return;
    case 'imp-stl': void importFile('stl'); return;
    case 'imp-dxf': void importFile('dxf'); return;
    case 'render': void startRender(); return;
    case 'render-queue': dock.setCollapsed(false); renderPanel.el.scrollIntoView?.({ block: 'nearest' }); void renderPanel.refresh(); return;
    case 'disp-shaded': return setDisplay('shaded');
    case 'disp-edges': return setDisplay('edges');
    case 'disp-real': return setDisplay('realistic');
    case 'appearance': void pickAppearance(); return;
    case 'ver-save': void saveVersion(); return;
    case 'ver-history': return versions.show();
    case 'tutorial': return tutorial.start();
    case 'dock': return dock.setCollapsed(!dock.collapsed);
    case 'dwg-open': return openDrawing();
    case 'dwg-new-part': openDrawing(); void dwg.newSheetDialog('part'); return;
    case 'dwg-new-asm': openDrawing(); void dwg.newSheetDialog('assembly'); return;
    case 'dwg-pdf': void dwg.exportPDF(); return;
    case 'dwg-dxf': void dwg.exportDXF(); return;
    case 'insp-measure': return inspPanel.open('measure');
    case 'insp-section': return inspPanel.open('section');
    case 'insp-mass': return inspPanel.open('mass');
    case 'insp-clash': inspPanel.open('clash'); return inspPanel.checkAll();
    case 'view-home': case 'view-front': case 'view-top': case 'view-right': case 'view-iso': return view3d.setView(id.slice(5) as ViewName);
    case 'view-front-ortho': case 'view-side-ortho': case 'view-top-ortho': { const n = id.slice(5, -6); return view3d.orthoView((n === 'side' ? 'right' : n) as ViewName); }
    case 'view-ortho': return view3d.setOrtho(!view3d.ortho);
    case 'nav-orbit': case 'nav-pan': case 'nav-zoom': return view3d.setNavMode(id.slice(4) as 'orbit');
    case 'shortcuts': return cheats.toggle();
  }
  // Commands added by other modules (Save, Open, STEP, Import…) are plain buttons: click them.
  (toolbar.querySelector(`[data-x="${id}"]`) as HTMLButtonElement | null)?.click();
}

function openMenu(at: { x: number; y: number }, target: { shapeId: string | null; cid: string | null }): void {
  const s = sk();
  const items: MenuItem[] = [];
  const cmd = (id: string, label?: string, disabled = false): MenuItem => ({ label: label ?? byId.get(id)?.label ?? id, id, keys: byId.get(id)?.keys, disabled, run: () => runCommand(id) });
  if (target.cid) {
    const c = s.doc.constraints.find((k) => k.cid === target.cid);
    if (c && isDimension(c)) items.push({ label: 'Edit dimension…', id: 'edit-dim', run: () => s.editDimension(c.cid) });
    items.push({ label: 'Delete constraint', id: 'delete-constraint', keys: 'Del', run: () => s.deleteSelected() });
  } else if (target.shapeId) {
    const sel = s.doc.selection.map((id) => s.state.shapes.find((x) => x.id === id)).filter(Boolean);
    const lines = sel.filter((x) => x!.kind === 'line').length;
    const allConstr = sel.every((x) => x!.construction);
    items.push({ label: allConstr ? 'Normal geometry' : 'Make construction', id: 'construction', keys: 'X', run: () => runCommand('construction') });
    items.push(cmd('f-extrude', 'Extrude…'), cmd('extrude', 'Quick extrude (mesh)'));
    items.push({ label: '', sep: true });
    if (lines >= 1) items.push(cmd('horizontal'), cmd('vertical'));
    if (lines === 2) items.push(cmd('parallel'), cmd('perpendicular'));
    if (sel.length >= 2) items.push(cmd('equal'));
    if (sel.length === 2) items.push(cmd('tangent'));
    items.push(cmd('fix'), cmd('dimension', 'Add dimension'));
    items.push({ label: '', sep: true });
    items.push(cmd('offset'), cmd('mirror'), cmd('pattern-rect'), cmd('pattern-circ'));
    items.push({ label: '', sep: true });
    items.push(cmd('delete'));
  } else {
    items.push(cmd('line'), cmd('rect'), cmd('circle'), cmd('arc'), { label: '', sep: true }, cmd('select-all'), cmd('fit'), cmd('undo', 'Undo', !s.doc.canUndo), cmd('redo', 'Redo', !s.doc.canRedo), { label: '', sep: true }, cmd('palette', 'Search commands…'), cmd('shortcuts'));
  }
  menu.show(at.x, at.y, items);
}

toolbar.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button');
  if (!btn || btn.classList.contains('ribbon-tab')) return;
  const tool = btn.dataset.tool as Tool | undefined;
  if (tool) return setActiveTool(tool);
  if (btn.dataset.action) runCommand(btn.dataset.action);
});

function typing(e: KeyboardEvent): boolean {
  const t = e.target;
  return t instanceof HTMLInputElement && t.type !== 'range' && t.type !== 'checkbox' || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

const SHORTCUTS = shortcutMap();
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && (e.key === 'z' || e.key === 'Z')) {
    if (typing(e)) return;
    e.preventDefault();
    return e.shiftKey ? sk().redo() : sk().undo();
  }
  if (mod && (e.key === 'y' || e.key === 'Y')) {
    if (typing(e)) return;
    e.preventDefault();
    return sk().redo();
  }
  if (mod && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); return palette.show(); }
  if (mod && (e.key === 'a' || e.key === 'A') && !typing(e)) { e.preventDefault(); return sk().selectAll(); }
  if (typing(e) || mod) return;
  if (dwg?.open && e.key !== '/') return; // the drawing workspace handles its own keys
  if (e.key === 'Escape' && cheats.open) return cheats.close();
  if (e.key === 'Escape' && inspPanel.picks.length) return inspPanel.clearMeasure();
  if (e.key === 'Escape') {
    // deselect in the 3D view: imported parts (document selection) and a picked chair part
    const hadParts = (sk().state.selectedPartIds ?? []).length > 0;
    const hadChair = view3d.clearSelection();
    if (hadParts) sk().selectParts([]);
    if (hadParts || hadChair) { e.preventDefault(); return; }
  }
  if (e.key === '/') { e.preventDefault(); return palette.show(); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    // a focused slider (joint drive, Explode, …) keeps its own arrow keys; only the page-level keys drive the lever
    if (e.target instanceof HTMLInputElement && e.target.type === 'range' && e.target.id !== 'lever') return;
    e.preventDefault();
    const pull = e.key === 'ArrowRight' || e.key === 'ArrowUp';
    return setLever(leverDeg + (pull ? 1 : -1) * LEVER_MAX_DEG / 10);
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    return sk().deleteSelected();
  }
  const id = SHORTCUTS.get(keyOf(e));
  if (id) { e.preventDefault(); runCommand(id); }
});

setActiveTool('select');
applyChair();

// ——— Parametric timeline: B-rep kernel in a worker (loaded on first feature) ———
const kernel = new KernelClient();
let kernelOut: KernelOut | null = null;
let kernelKey = '';
let kernelTimer = 0;
const timelinePanel = new TimelinePanel(view3dPane, {
  set: (t, what) => { sk().doc.setTimeline(t); sk().refresh(); hint(`${what} · Undo reverts`, true); },
  edit: (f) => void editFeature(f),
  params: () => void editParams(),
  menu: (x, y, items) => menu.show(x, y, items),
});
const viewCube = new ViewCube(view3dPane, { view: (v) => view3d.setView(v), nav: (m) => view3d.setNavMode(m), fit: () => view3d.fit(), orbitBy: (dx, dy) => view3d.orbitBy(dx, dy), step: (s) => view3d.stepView(s) });
if (!perfOff('viewcube')) view3d.onCamera((q) => viewCube.update(q));
/** Footer "Solids": quick-extrude solids plus timeline (B-rep) bodies. */
function updateSolidCount(): void {
  const asm = sk().doc.assembly, used = new Set(asm.components.map((c) => c.body));
  const legacy = sk().state.solids.length, brep = (kernelOut?.bodies.filter((b) => !used.has(b.id)).length ?? 0) + asm.instances.length;
  const el = $('#solid-count');
  el.textContent = String(legacy + brep);
  el.title = `${legacy} quick extrude${legacy === 1 ? '' : 's'} + ${brep} timeline bod${brep === 1 ? 'y' : 'ies'} / instance${brep === 1 ? '' : 's'}`;
}
function featureCtx() {
  const st = sk().state;
  return { shapes: st.shapes, selection: sk().doc.selection, bodies: (kernelOut?.bodies ?? []).map((b) => ({ id: b.id, name: b.name, bbox: b.bbox })), timeline: sk().doc.timeline };
}
let kernelGen = 0;
function timelineChanged(shapes: DocumentState['shapes'], tl: Timeline): void {
  const key = JSON.stringify([tl, tl.features.length ? shapes : []]);
  if (key === kernelKey) return;
  kernelKey = key;
  timelinePanel.update(tl);
  clearTimeout(kernelTimer);
  const gen = ++kernelGen; // a reply for an older timeline (e.g. still in flight when New was pressed) is dropped
  if (!tl.features.length) { kernelOut = null; refreshAssembly(); timelinePanel.update(tl, [], ''); return; }
  timelinePanel.update(tl, undefined, kernel.state === 'idle' || kernel.state === 'loading' ? 'loading solid kernel…' : 'rebuilding…');
  kernelTimer = window.setTimeout(async () => {
    try {
      const out = await kernel.evaluate(shapes, tl);
      if (!out || gen !== kernelGen) return;
      const hadBodies = (kernelOut?.bodies.length ?? 0) > 0;
      kernelOut = out;
      kernelSeq++;
      refreshAssembly();
      updateSolidCount();
      // The first timeline body would otherwise sit wherever the camera isn't looking (e.g. behind the recliner).
      if (!hadBodies && out.bodies.length) view3d.frameKernel();
      const errs = out.status.filter((s) => s.state === 'error');
      timelinePanel.update(tl, out.status, `${out.bodies.length} bod${out.bodies.length === 1 ? 'y' : 'ies'} · ${Math.round(kernel.lastMs)} ms${errs.length ? ` · ${errs.length} problem${errs.length > 1 ? 's' : ''}` : ''}${out.notes.length ? ` · ${out.notes.map((n) => n.text).join(' · ')}` : ''}`);
      if (errs.length) hint(`${sk().doc.timeline.features.find((f) => f.id === errs[0].id)?.name}: ${errs[0].message}`, true);
      emptyEl.classList.add('hidden');
    } catch (e) {
      timelinePanel.update(tl, undefined, `kernel unavailable: ${(e as Error).message}`);
      hint(`Solid kernel: ${(e as Error).message}`, true);
    }
  }, 60);
}
async function addFeature(type: FeatureType): Promise<void> {
  let f: Feature | null;
  try { f = await featureDialog(type, featureCtx()); } catch (e) { return hint((e as Error).message, true); }
  if (!f) return;
  const tl = sk().doc.timeline;
  const at = tl.rollback ?? tl.features.length;
  const features = tl.features.slice();
  features.splice(at, 0, f);
  sk().doc.setTimeline({ ...tl, features, rollback: tl.rollback === null ? null : at + 1 });
  sk().refresh();
  hint(`Added ${f.name} to the timeline · click it to edit · Undo reverts`, true);
}
async function editFeature(f: Feature): Promise<void> {
  let next: Feature | null;
  try { next = await featureDialog(f.type, featureCtx(), f); } catch (e) { return hint((e as Error).message, true); }
  if (!next) return;
  const tl = sk().doc.timeline;
  sk().doc.setTimeline({ ...tl, features: tl.features.map((x) => (x.id === f.id ? next! : x)) });
  sk().refresh();
}
/** fx Parameters: an imported design's own parameters (with their limits, step, options and locks) first; the
 * timeline's name = value list after it. */
async function editParams(): Promise<void> {
  const tl = sk().doc.timeline, piece = sk().state.piece;
  const prm = piece ? effectiveParameters(piece.parameters ?? {}, piece.ext) : {};
  const names = Object.keys(prm).filter((n) => prm[n].value !== undefined);
  if (names.length) {
    const meta = piece!.ext?.parameterMeta ?? {};
    const locked = names.filter((n) => parameterLock(n, piece!.ext, piece!.parameters));
    const free = names.filter((n) => !locked.includes(n));
    // lengths (unit mm or none) show and read in the current units through the shared length field; other units
    // (deg, count…) are plain numbers at the same precision
    const isLen = (n: string) => !prm[n].unit || prm[n].unit === 'mm';
    const unit = (n: string) => (isLen(n) ? ` ${units}` : ` ${prm[n].unit}`);
    const show = (n: string, mm: number) => (isLen(n) ? fmtParamLen(mm, units) : String(+mm.toFixed(3)));
    const fields: Field[] = free.map((n) => {
      const d = prm[n], m = meta[n] ?? {}, label = `${d.label ?? n}${m.group ? ` · ${m.group}` : ''}`;
      const lim = [d.min !== undefined || d.max !== undefined ? `${d.min !== undefined ? show(n, d.min) : '…'}–${d.max !== undefined ? show(n, d.max) : '…'}${unit(n)}` : '', m.step ? `step ${show(n, m.step)}${unit(n)}` : '', m.default !== undefined ? `default ${show(n, m.default)}${unit(n)}` : '', d.description ?? ''].filter(Boolean).join(' · ');
      return m.options?.length
        ? { key: `d:${n}`, label, type: 'select', value: String(d.value), options: [...new Set([...m.options, d.value!])].sort((a, b) => a - b).map((o) => [String(o), `${show(n, o)}${unit(n)}`] as [string, string]), hint: lim || undefined }
        : { key: `d:${n}`, label: `${label} (${unit(n).trim()})`, type: 'text', value: show(n, d.value!), hint: lim || undefined, length: { units, mm: d.value!, label: d.label ?? n, min: d.min, max: d.max, unitless: !isLen(n) } };
    });
    fields.push({ key: 'tl', label: 'Timeline parameters (name = value; …)', type: 'text', value: Object.entries(tl.params).map(([k, v]) => `${k} = ${v}`).join('; '), hint: 'For sketch / timeline features (e.g. thick*2)' });
    const note = `“${piece!.meta.title}” — ${free.length} editable parameter(s)${locked.length ? `; locked: ${locked.map((n) => `${prm[n].label ?? n} = ${prm[n].value} (${parameterLock(n, piece!.ext, piece!.parameters)})`).join('; ')}` : ''}`;
    // shared parse: shown text back = the stored number exactly; lengths accept unit suffixes (in mm otherwise)
    // the dialog hands back each field's stored number (lengthField: the text as shown → the stored value exactly)
    const fxValue = (_n: string, t: string | boolean): number => (typeof t === 'string' && t.trim() !== '' ? Number(t) : NaN);
    const v = await formDialog('Parameters', fields, {
      ok: 'Apply', note,
      validate: (v) => {
        for (const n of free) { const x = fxValue(n, v[`d:${n}`]); if (!Number.isFinite(x)) return `${prm[n].label ?? n}: enter a number`; if ((prm[n].min !== undefined && x < prm[n].min!) || (prm[n].max !== undefined && x > prm[n].max!)) return `${prm[n].label ?? n} must be between ${prm[n].min !== undefined ? show(n, prm[n].min!) : '…'} and ${prm[n].max !== undefined ? show(n, prm[n].max!) : '…'}${unit(n)}`; }
        return String(v.tl).trim() && !parseParams(String(v.tl)) ? 'Timeline parameters: write each as name = number, separated by “;”.' : null;
      },
    });
    if (!v) return;
    const changed: string[] = [], errs: string[] = [];
    for (const n of free) { const x = fxValue(n, v[`d:${n}`]); if (x === prm[n].value) continue; const e = sk().setParameter(n, x); if (e) errs.push(`${n}: ${e}`); else changed.push(`${n} = ${x}`); }
    const tp = String(v.tl).trim() ? parseParams(String(v.tl))! : {};
    if (JSON.stringify(tp) !== JSON.stringify(tl.params)) { sk().doc.setTimeline({ ...sk().doc.timeline, params: tp }); changed.push('timeline parameters'); }
    sk().refresh();
    hint(errs.length ? `Parameters: ${errs.join('; ')}` : changed.length ? `Parameters: ${changed.join(', ')} · Undo reverts` : 'Parameters unchanged', true);
    return;
  }
  const p = await paramsDialog(tl);
  if (!p) return;
  sk().doc.setTimeline({ ...tl, params: p });
  sk().refresh();
  hint(`Parameters: ${Object.entries(p).map(([k, v]) => `${k} = ${v}`).join(', ') || 'none'}`, true);
}
async function exportBrepStep(): Promise<void> {
  const st = sk().state;
  const tl = st.timeline ?? emptyTimeline();
  if (!tl.features.length) return hint('Nothing to export — add a timeline feature (Solid → Extrude) first. Export STEP (faceted) covers quick extrudes.', true);
  hint('Exporting solid STEP…', true);
  try {
    const blob = await kernel.step(st.shapes, tl);
    download('maker-cad-solids.step', blob, 'model/step');
    hint(`Exported maker-cad-solids.step · ${kernelOut?.bodies.length ?? '?'} B-rep bod${kernelOut?.bodies.length === 1 ? 'y' : 'ies'} · mm`, true);
  } catch (e) { hint(`STEP export failed: ${(e as Error).message}`, true); }
}

// ——— Phase 3: assembly (components, instances, joints, interference, BOM) ———
const asmPanel = new AssemblyPanel(dockAsm, {
  newComponent: () => void newComponent(),
  insert: () => void insertInstance(),
  newJoint: () => void newJoint(),
  editInstance: (i) => void editInstance(i),
  deleteInstance: (i) => { commitAsm(removeInstance(sk().doc.assembly, i.id), `Deleted ${i.name}`); },
  editJoint: (j) => void newJoint(j),
  deleteJoint: (j) => { commitAsm(removeJoint(sk().doc.assembly, j.id), `Deleted ${j.name}`); },
  drive: (j, v, commit) => liveAsm(setJointValue(dragBase ?? sk().doc.assembly, j.id, v), commit),
  sweep: (j) => runSweep(j),
  explode: (f, commit) => { liveAsm({ ...(dragBase ?? sk().doc.assembly), explode: f }, commit); if (commit) view3d.fit(); }, // re-fit: the exploded parts spread out
  exportCsv: () => exportBomCsv(),
  layout: () => view3d.refreshInsets(),
}, dockBom);
// ——— Phase 4: inspection (measure, section, mass properties, interference across bodies) ———
let lastPoses = new Map<string, THREE.Matrix4>();
/** Bodies as they are on screen, kernel frame: timeline bodies that aren't components, plus posed instances. */
function inspectBodies(): InspectBody[] {
  const smB: InspectBody[] = [...smBodies().map((b) => ({ ...b, material: guessMaterial(sk().doc.sheetMetal.find((p) => `sm:${p.id}` === b.id)?.rules.material) })), ...meshBodies()];
  if (!kernelOut) return smB;
  const asm = sk().doc.assembly, used = new Set(asm.components.map((c) => c.body));
  const out: InspectBody[] = kernelOut.bodies.filter((b) => !used.has(b.id));
  for (const i of asm.instances) {
    const comp = asm.components.find((c) => c.id === i.component), b = comp && kernelOut.bodies.find((x) => x.id === comp.body), m = lastPoses.get(i.id);
    if (!b || !m) continue;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    const tp = (src: Float32Array, normal = false) => { const o = new Float32Array(src.length); for (let k = 0; k < src.length; k += 3) { v.set(src[k], src[k + 1], src[k + 2]); if (normal) v.applyMatrix3(nm).normalize(); else v.applyMatrix4(m); o[k] = v.x; o[k + 1] = v.y; o[k + 2] = v.z; } return o; };
    const position = tp(b.position), bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = 0; k < position.length; k += 3) for (let j = 0; j < 3; j++) { bbox[j] = Math.min(bbox[j], position[k + j]); bbox[j + 3] = Math.max(bbox[j + 3], position[k + j]); }
    out.push({ ...b, id: i.id, name: i.name, position, normal: tp(b.normal, true), edges: tp(b.edges), bbox, material: guessMaterial(comp!.material) });
  }
  return [...out, ...smB];
}
const inspPanel = new InspectPanel(dockInspect, view3d, {
  bodies: inspectBodies,
  materials: () => sk().doc.materials,
  setMaterial: (id, m) => { sk().doc.setMaterial(id, m); hint('Material saved with the project · Undo reverts', true); },
  csg: () => (csgReady() ? csg() : null),
  hint: (m) => hint(m, true),
  layout: () => view3d.refreshInsets(),
  names: (id) => sk().doc.assembly.instances.find((i) => i.id === id)?.name ?? kernelOut?.bodies.find((b) => b.id === id)?.name ?? sk().doc.meshes.find((m) => m.id === id)?.name ?? id,
  settings: (st) => { sk().doc.setInspect(st); sk().refresh(); },
});
inspPanel.applySettings(sk().doc.inspect);
// ——— Phase 5: drawings ———
let kernelSeq = 0;
function sheetBodies(sheet: { kind: 'part' | 'assembly'; body: string }): BodySpec[] {
  if (sheet.kind === 'part') return sheet.body === 'all' ? (kernelOut?.bodies ?? []).map((b) => ({ body: b.id })) : [{ body: sheet.body }];
  const asm = sk().doc.assembly, poses = solveAssembly(asm).poses, out: BodySpec[] = [];
  for (const i of asm.instances) {
    const comp = asm.components.find((c) => c.id === i.component), m = poses.get(i.id);
    if (!comp || !m || !kernelOut?.bodies.some((b) => b.id === comp.body)) continue;
    const t = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    m.decompose(t, q, sc);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w))), sn = Math.sqrt(1 - Math.min(1, q.w * q.w)), sg = q.w < 0 ? -1 : 1;
    const axis: [number, number, number] = sn < 1e-9 ? [0, 0, 1] : [(sg * q.x) / sn, (sg * q.y) / sn, (sg * q.z) / sn];
    out.push({ body: comp.body, pose: { axis, angle: (ang * 180) / Math.PI, t: [t.x, t.y, t.z] } });
  }
  return out;
}
dwg = new DrawingWorkspace($('.workspace'), {
  drawing: () => sk().doc.drawing,
  setDrawing: (d, preview) => { sk().doc.setDrawing(d, preview); if (!preview) sk().refresh(); },
  modelKey: () => `${kernelSeq}|${JSON.stringify(sk().doc.assembly)}`,
  bodySpecs: sheetBodies,
  project: (bodies, sheet) => { const st = sk().state; return kernel.drawing(st.shapes, st.timeline ?? emptyTimeline(), bodies, viewSpecs(sheet)); },
  bodies: () => (kernelOut?.bodies ?? []).map((b) => ({ id: b.id, name: b.name })),
  bom: () => bomRows(sk().doc.assembly, asmBodies()).map((r) => ({ item: r.item, partNo: r.partNo, name: r.name, qty: r.qty, material: r.material })),
  holeText: (d) => holeCallout(sk().state.timeline, d),
  material: (body) => { const m = sk().doc.materials[body]; return m ? materialById(m).name : ''; },
  centre: (sheet) => {
    const ids = sheet.kind === 'part' ? new Set(sheetBodies(sheet).map((b) => b.body)) : null;
    const bs = ids ? (kernelOut?.bodies ?? []).filter((b) => ids.has(b.id)) : inspectBodies();
    if (!bs.length) return [0, 0, 0];
    const lo = [0, 1, 2].map((j) => Math.min(...bs.map((b) => b.bbox[j]))), hi = [0, 1, 2].map((j) => Math.max(...bs.map((b) => b.bbox[j + 3])));
    return [0, 1, 2].map((j) => (lo[j] + hi[j]) / 2) as [number, number, number];
  },
  download: (name, data, type) => download(name, data, type),
  hint: (m) => hint(m, true),
  close: () => { dwg.hide(); hint('Back to the model', true); },
});
function openDrawing(): void {
  if (!kernelOut?.bodies.length) hint('Drawings project the solid bodies — build one first (Solid → Extrude).', true);
  dwg.show();
}
// ——— Phase 6: sheet metal ———
/** Sheet-metal parts as display bodies (kernel frame, mm, Z up), laid out in a row in front of the origin (−Y). */
function smBodies(): BodyMesh[] {
  const out: BodyMesh[] = [];
  let x = 0;
  for (const p of sk().doc.sheetMetal) {
    const b = smBuild(p, smFlat);
    if (!b.ok) continue;
    const dx = x - b.bbox[0], dy = -60 - b.bbox[4];
    const position = new Float32Array(b.mesh.positions), edges = new Float32Array(b.edges);
    for (const a of [position, edges]) for (let i = 0; i < a.length; i += 3) { a[i] += dx; a[i + 1] += dy; }
    out.push({ id: `sm:${p.id}`, name: p.name, feature: 'sheet-metal', position, normal: b.normal, index: b.mesh.indices, edges, volume: b.volume,
      bbox: [b.bbox[0] + dx, b.bbox[1] + dy, b.bbox[2], b.bbox[3] + dx, b.bbox[4] + dy, b.bbox[5]], faces: 0 });
    x += b.bbox[3] - b.bbox[0] + 40;
  }
  return out;
}
function setSheetMetal(next: SheetMetalPart[], msg: string): void { sk().doc.setSheetMetal(next); sk().refresh(); refreshAssembly(); hint(`${msg} · Undo reverts`, true); }
const smTarget = (): SheetMetalPart | null => { const ps = sk().doc.sheetMetal; if (!ps.length) { hint('Make a sheet-metal part first (Sheet metal → Sheet-metal part).', true); return null; } return ps[ps.length - 1]; };
async function smEdit(kind: 'flange' | 'bend' | 'rules'): Promise<void> {
  const p = smTarget(); if (!p) return;
  const n = await (kind === 'flange' ? flangeDialog(p) : kind === 'bend' ? bendDialog(p) : rulesDialog(p));
  if (n) setSheetMetal(sk().doc.sheetMetal.map((x) => (x.id === n.id ? n : x)), `${kind === 'rules' ? 'Rules' : kind === 'bend' ? 'Bend' : 'Flange'} on ${p.name}`);
}
function smDXF(p: SheetMetalPart): void {
  const b = smBuild(p);
  if (!b.ok) return hint(`${p.name}: ${b.errors[0]}`, true);
  const fp = fabPartOf(p, b), name = `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part'}-flat.dxf`;
  download(name, flatPartDXF(fp.flat!, (fp.bends ?? []).map((x) => ({ line: x.line, note: bendNote(x) }))), 'application/dxf');
  hint(`Exported ${name} · flat ${b.flatSize.map((v) => v.toFixed(1)).join(' × ')} mm · layer CUT + ${b.bends.length} bend line${b.bends.length === 1 ? '' : 's'} on BEND`, true);
}
smPanel = new SheetMetalPanel(dockSm, {
  parts: () => sk().doc.sheetMetal,
  set: setSheetMetal,
  dxf: smDXF,
  flat: () => smFlat,
  toggleFlat: () => { smFlat = !smFlat; refreshAssembly(); hint(smFlat ? 'Flat pattern (unfolded with the bend allowance)' : 'Folded', true); },
  layout: () => view3d.refreshInsets(),
});
// ——— Phase 7: imports, browser, versions, tutorial ———
/** STL mesh bodies (kernel frame, mm, Z up), as imported. */
function meshBodies(): BodyMesh[] { return sk().doc.meshes.map(meshBodyMesh); }
function pickFile(accept: string): Promise<File | null> {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.dataset.testid = `file-${accept.replace(/[^a-z]/gi, '')}`;
    inp.addEventListener('change', () => { res(inp.files?.[0] ?? null); inp.remove(); });
    inp.style.display = 'none'; document.body.append(inp); inp.click();
  });
}
const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'import';
/** STEP text → an Import feature on the timeline (the kernel reads it with OpenCascade); one undo step. */
function importSTEPText(name: string, text: string, place: Placement = 'beside'): string | null {
  if (!/ISO-10303-21/.test(text.slice(0, 2000))) { hint(`${name}: not a STEP file (no ISO-10303-21 header).`, true); return null; }
  const tl = sk().doc.timeline, at = tl.rollback ?? tl.features.length, features = tl.features.slice();
  const f: Feature = { id: `imp_${Math.random().toString(36).slice(2, 8)}`, name: baseName(name), type: 'import', format: 'step', file: name, data: text, place };
  features.splice(at, 0, f);
  sk().doc.setTimeline({ ...tl, features, rollback: tl.rollback === null ? null : at + 1 });
  sk().refresh();
  hint(`Importing ${name} into B-rep bodies (OpenCascade)… · Undo reverts`, true);
  return f.id;
}
/** Boxes of everything in the 3D scene (timeline bodies + mesh bodies), for import placement. */
function sceneBox(): Box3 | null {
  return unionBox([...(kernelOut?.bodies ?? []).map((b) => b.bbox as Box3), ...sk().doc.meshes.map((m) => meshBodyMesh(m).bbox as Box3)]);
}
function importSTLBytes(name: string, bytes: Uint8Array, units: 'mm' | 'in', place: Placement = 'beside'): MeshBody | null {
  try {
    const raw = meshBodyFromSTL(bytes, baseName(name), units);
    const m = translateMeshBody(raw, besideOffset(sceneBox(), meshBodyMesh(raw).bbox as Box3, place));
    sk().doc.setMeshes([...sk().doc.meshes, m]); sk().refresh(); refreshAssembly(); view3d.frameKernel();
    const open = openEdges(m), b = meshBodyMesh(m);
    hint(`Imported ${name} as a mesh body · ${m.tris.toLocaleString()} triangles · ${(b.bbox[3] - b.bbox[0]).toFixed(1)} × ${(b.bbox[4] - b.bbox[1]).toFixed(1)} × ${(b.bbox[5] - b.bbox[2]).toFixed(1)} mm${open ? ` · ⚠ ${open} open edges (not watertight: volume / mass are approximate)` : ' · watertight'} · Undo reverts`, true);
    return m;
  } catch (e) { hint(`${name}: ${(e as Error).message}`, true); return null; }
}
function importDXFText(name: string, text: string, place: Placement = 'beside'): number {
  try {
    const r = dxfToSketch(text);
    const box2 = (list: ReturnType<typeof dxfToSketch>['shapes']) => unionBox(list.map((x) => { const b = shapeBox(x); return [b.x0, b.y0, 0, b.x1, b.y1, 0] as Box3; }));
    const [dx, dy] = besideOffset(box2(sk().state.shapes), box2(r.shapes), place);
    if (dx || dy) r.shapes = r.shapes.map((x) => moveShape(x, dx, dy));
    sk().doc.addShapes(r.shapes); sk().fit(); sk().refresh();
    const skipped = Object.entries(r.skipped).map(([t, c]) => `${c} ${t}`).join(', ');
    hint(`Imported ${name} into the sketch · ${Object.entries(r.counts).map(([t, c]) => `${c} ${t}`).join(', ')} → ${r.shapes.length} curves · units ${r.units}${skipped ? ` · skipped ${skipped}` : ''} · Undo reverts`, true);
    return r.shapes.length;
  } catch (e) { hint(`${name}: ${(e as Error).message}`, true); return 0; }
}
async function importFile(kind: 'step' | 'stl' | 'dxf'): Promise<void> {
  const f = await pickFile(kind === 'step' ? '.step,.stp' : kind === 'stl' ? '.stl' : '.dxf');
  if (!f) return;
  const placeField = { key: 'place', label: 'Placement', type: 'select' as const, value: 'beside', options: [['beside', kind === 'dxf' ? 'Beside the existing sketch' : 'Beside the existing bodies'], ['origin', 'File coordinates (origin)']] as [string, string][], hint: 'Beside keeps a gap of 20 mm on the +X side; the import can be moved or re-placed later' };
  const v = await formDialog(`Import ${f.name}`, kind === 'stl' ? [{ key: 'units', label: 'STL units', type: 'select', value: 'mm', options: [['mm', 'Millimetres'], ['in', 'Inches (× 25.4)']], hint: 'STL files carry no units; most printers / scanners write mm' }, placeField] : [placeField], { ok: 'Import' });
  if (!v) return;
  const place: Placement = v.place === 'origin' ? 'origin' : 'beside';
  if (kind === 'stl') importSTLBytes(f.name, new Uint8Array(await f.arrayBuffer()), v.units === 'in' ? 'in' : 'mm', place);
  else if (kind === 'step') importSTEPText(f.name, await f.text(), place);
  else importDXFText(f.name, await f.text(), place);
}
browser = new BrowserPanel(dockBrowser, {
  state: () => sk().state,
  bodies: () => (kernelOut?.bodies ?? []).map((b) => ({ id: b.id, name: b.name, feature: b.feature })),
  smInfo: (p) => { const b = smBuild(p); return { ok: b.ok, text: b.ok ? `${b.bends.length} bend${b.bends.length === 1 ? '' : 's'} · flat ${b.flatSize.map((v) => v.toFixed(1)).join(' × ')}` : '⚠ ' + b.errors[0].slice(0, 60), bends: b.ok ? b.bends.map((x) => `${x.label} ${x.up ? 'UP' : 'DOWN'} ${+x.angle.toFixed(1)}° R${+x.radius.toFixed(2)}`) : [] }; },
  editSheetMetal: (p) => void (async () => { const n = await rulesDialog(p); if (n) setSheetMetal(sk().doc.sheetMetal.map((x) => (x.id === n.id ? n : x)), `Rules on ${p.name}`); })(),
  deleteSheetMetal: (p) => setSheetMetal(sk().doc.sheetMetal.filter((x) => x.id !== p.id), `Deleted ${p.name}`),
  deleteMesh: (m) => { sk().doc.setMeshes(sk().doc.meshes.filter((x) => x.id !== m.id)); sk().refresh(); refreshAssembly(); hint(`Removed ${m.name} · Undo reverts`, true); },
  editFeature: (id) => { const f = sk().doc.timeline.features.find((x) => x.id === id); if (f) void editFeature(f); },
  frame: () => view3d.frameKernel(),
  layout: () => view3d.refreshInsets(),
  selectPart: (id) => sk().selectParts([id]),
});
// IndexedDB keeps large STEP / STL models out of the ~5 MB localStorage quota; older localStorage versions move over.
const versionStore = new VersionStore(typeof indexedDB !== 'undefined' ? idbBackend(indexedDB, storage()) : storage());
const versions = new VersionsDialog({
  store: versionStore,
  project: () => serializeProject(sk().state, getSettings()),
  doc: () => sk().state,
  parse: (t) => parseProject(t).doc,
  restore: (d, v) => { sk().doc.restore(d); sk().refresh(); refreshAssembly(); hint(`Restored version “${v.name}” · Undo returns to what you had`, true); },
  hint: (m) => hint(m, true),
});
versionStore.onError = (m) => versions.problem(m);
versionStore.onLoad = () => versions.refresh();
async function saveVersion(): Promise<void> {
  const v = await formDialog('Save version', [{ key: 'name', label: 'Name', type: 'text', value: `Version ${versionStore.list().length + 1}`, hint: 'Kept in this browser with the whole model; Version history restores or compares it' }], { ok: 'Save version' });
  if (v) versions.save(String(v.name));
}
// ——— Photoreal: appearance per body, display modes, Blender / Cycles render jobs ———
/** Look of a mesh in the 3D view: the user's pick, else the mass-properties material, else the model's own. */
function appearanceOf(m: MeshInfo): string {
  const a = sk().doc.appearance;
  if (a[m.id]) return a[m.id];
  if (m.kind === 'body' || m.kind === 'instance') { const mat = sk().doc.materials[m.id]; if (mat) return appearanceForDensity(mat); }
  if (m.kind === 'body' && m.id.startsWith('sm:')) return 'steel-powder';
  if (m.kind === 'part') { const st = sk().state; const p = st.parts?.find((x) => x.id === m.id); if (p) return importPartLook(p, st.piece, st.parts); } // src/partLook.ts (shared with the dump / audit)
  return defaultAppearance(m);
}
view3d.setAppearanceResolver(appearanceOf);
function setDisplay(mode: DisplayMode): void {
  view3d.setDisplayMode(mode);
  for (const [id, m] of [['disp-shaded', 'shaded'], ['disp-edges', 'edges'], ['disp-real', 'realistic']] as const) toolbar.querySelector(`[data-action="${id}"]`)?.classList.toggle('active', m === mode);
  hint(mode === 'realistic' ? 'Realistic: PBR materials, HDRI lighting, soft shadows, ambient occlusion, ACES tone mapping · Appearance… changes a body’s material' : mode === 'edges' ? 'Shaded with edge highlight' : 'Shaded', true);
}
const photoCtx: PhotorealCtx = {
  items: () => view3d.renderItems(),
  camera: () => view3d.cameraState(),
  chair: () => ({ visible: showChair.checked, maxDeg: LEVER_MAX_DEG, pose: (deg) => poseChair(deg).parts as never }),
  selection: () => [...(selChairPart ? [selChairPart] : []), ...(sk().state.selectedPartIds ?? [])],
};
const renderPanel = new RenderPanel(dock.section('render'), { fetch: (u, i) => fetch(u, i), hint: (m) => hint(m, true), render: () => void startRender() });
async function startRender(): Promise<void> {
  const s = await renderDialog(photoCtx);
  if (!s) return;
  try {
    const glb = exportGLB(photoCtx, s);
    hint(`Exporting ${(glb.byteLength / 1e6).toFixed(1)} MB glTF and starting Cycles…`, true);
    const job = await submitRender((u, i) => fetch(u, i), glb, s);
    dock.setCollapsed(false);
    renderPanel.track(job);
    hint(`Render “${job.name}” ${job.state === 'queued' ? 'queued' : 'started'} · progress in the dock (Photoreal render)`, true);
  } catch (e) { hint(`Render: ${(e as Error).message}`, true); }
}
async function pickAppearance(): Promise<void> {
  const items = view3d.renderItems();
  const seen = new Set<string>(), targets: { id: string; name: string; current: string }[] = [];
  for (const it of items) { const id = it.id.replace(/^(body|instance|part|solid):/, ''); if (seen.has(id) || it.id.startsWith('solid:')) continue; seen.add(id); targets.push({ id, name: it.name, current: it.appearance }); }
  if (!targets.length) return hint('Nothing to dress: the 3D view has no bodies or parts.', true);
  const r = await appearanceDialog(targets, photoCtx.selection().filter((id) => seen.has(id)));
  if (!r) return;
  sk().doc.setAppearance(r.ids, r.look);
  sk().refresh();
  view3d.setAppearanceResolver(appearanceOf);
  hint(`${r.ids.length === 1 ? targets.find((t) => t.id === r.ids[0])?.name ?? r.ids[0] : `${r.ids.length} parts`} → ${r.look ? appearanceById(r.look).label : 'default look'}${view3d.displayMode === 'realistic' ? '' : ' · switch to Inspect → Realistic to see it'} · Undo reverts`, true);
}
const firstRect = () => sk().state.shapes.find((x) => x.kind === 'rect');
const tutSteps: TutorialStep[] = [
  { id: 'sketch', title: '1 · Sketch a profile', target: '[data-tool="rect"]', tab: 'Sketch', how: 'This is <b>Rectangle</b> on the Sketch tab. Click it (or press R), then drag in the sketch pane.', body: 'Pick <b>Rectangle</b> (R) on the Sketch tab and drag two corners in the sketch pane. Type a width ⇥ height while drawing for exact sizes.',
    done: () => !!firstRect(), demo: () => { sk().loadShapes([{ id: `tut_${Math.random().toString(36).slice(2, 6)}`, kind: 'rect', x: 0, y: 0, w: 120, h: 80 }]); } },
  { id: 'constrain', title: '2 · Constrain it', target: '[data-tool="dimension"]', tab: 'Sketch', how: 'This is <b>Dimension</b> in the Constrain group. Click it (or press D), click the rectangle’s bottom edge and type 120.', body: 'Pick <b>Dimension</b> (D) and click an edge of the rectangle, then type its length. Dimensions drive the geometry: change the number later and the shape follows.',
    done: () => (sk().state.constraints ?? []).some((c) => 'value' in c), demo: () => { const r = firstRect(); if (!r) return; const err = sk().doc.addConstraint({ cid: `tut_w_${r.id}`, type: 'hdistance', p1: { id: r.id, pt: 'p0' }, p2: { id: r.id, pt: 'p1' }, value: Math.round(r.w) } as never); if (err) hint(err, true); sk().refresh(); } },
  { id: 'extrude', title: '3 · Extrude to a solid', target: '[data-action="f-extrude"]', tab: 'Solid', how: 'This is <b>Extrude</b> on the Solid tab (I switched to it). Select the rectangle first, then click it and enter a depth.', body: 'Select the rectangle, then <b>Solid → Extrude</b>. Enter a depth (e.g. 20) and press Extrude: the feature lands on the timeline under the 3D view.',
    done: () => sk().doc.timeline.features.some((f) => f.type === 'extrude'), demo: () => { const r = firstRect(); if (!r) return; const tl = sk().doc.timeline; sk().doc.setTimeline({ ...tl, features: [...tl.features, { id: `tut_e_${Math.random().toString(36).slice(2, 6)}`, name: 'Extrude 1', type: 'extrude', profile: r.id, depth: 20, op: 'new' }] }); sk().refresh(); } },
  { id: 'fillet', title: '4 · Round the edges', target: '[data-action="f-fillet"]', tab: 'Solid', how: 'This is <b>Edge fillet</b> in the Modify group of the Solid tab. Click it, pick edges “Vertical” and radius 6.', body: '<b>Solid → Modify → Edge fillet</b>, edges <i>Vertical</i>, radius 6. Click any timeline chip later to change it — everything after it rebuilds.',
    done: () => sk().doc.timeline.features.some((f) => f.type === 'fillet'), demo: () => { const tl = sk().doc.timeline; sk().doc.setTimeline({ ...tl, features: [...tl.features, { id: `tut_f_${Math.random().toString(36).slice(2, 6)}`, name: 'Fillet 1', type: 'fillet', radius: 6, edges: 'vertical' }] }); sk().refresh(); } },
  { id: 'drawing', title: '5 · Make a drawing', target: '[data-action="dwg-new-part"]', tab: 'Drawing', how: 'This is <b>New part sheet</b> on the Drawing tab. Click it and pick the body.', body: '<b>Drawing → New part sheet</b>: front, top, right and iso views are projected from the solid, with a title block. Add dimensions, then export PDF or DXF.',
    done: () => sk().doc.drawing.sheets.length > 0, demo: () => { runCommand('dwg-new-part'); } },
];
tutorial = new Tutorial(tutSteps, storage(), {
  // warm the B-rep kernel while the user sketches, so step 3 doesn't sit on "loading solid kernel…"
  onOpen: () => { void kernel.warm(); },
  reveal: (s) => { if (s.tab) ribbon.show(s.tab as Parameters<typeof ribbon.show>[0]); },
});
/** Overlays that cover the 3D view (the ViewCube is small and ignored); Fit / framing use the rest. */
view3d.setInsetProvider(() => {
  const pane = view3dPane.getBoundingClientRect();
  const rects = [timelinePanel.el, $('#chair-controls')]
    .filter((e) => e && !e.classList.contains('hidden') && e.offsetParent !== null)
    .map((e) => { const r = e.getBoundingClientRect(); return { x: r.left - pane.left, y: r.top - pane.top, w: r.width, h: r.height }; });
  return insetsFrom(pane.width, pane.height, rects);
});
/** Slider drags preview without undo steps; the release commits one step from the pre-drag state. */
let dragBase: Assembly | null = null;
function liveAsm(next: Assembly, commit: boolean): void {
  if (!commit) { dragBase ??= sk().doc.assembly; sk().doc.previewAssembly(next); refreshAssembly(); return; }
  if (dragBase) { sk().doc.previewAssembly(dragBase); dragBase = null; }
  commitAsm(next);
}
let checker: InterferenceChecker | null = null, checkerFor: KernelOut | null = null;
let lastClashes: Clash[] = [];
function interference(): InterferenceChecker | null {
  if (!csgReady()) return null;
  if (!checker) checker = new InterferenceChecker(csg());
  if (checkerFor !== kernelOut) { checker.reset(); checkerFor = kernelOut; }
  return checker;
}
const instName = (id: string) => sk().doc.assembly.instances.find((i) => i.id === id)?.name ?? id;
function commitAsm(next: Assembly, msg?: string): void {
  sk().doc.setAssembly(next);
  sk().refresh();
  refreshAssembly();
  if (msg) hint(`${msg} · Undo reverts`, true);
}
function asmBodies() { return (kernelOut?.bodies ?? []).map((b) => ({ id: b.id, name: b.name, volume: b.volume, bbox: b.bbox })); }
function refreshAssembly(): void {
  const asm = sk().doc.assembly;
  const used = new Set(asm.components.map((c) => c.body));
  // bodies that became components are shown through their instances only
  const shown = kernelOut && used.size ? { ...kernelOut, bodies: kernelOut.bodies.filter((b) => !used.has(b.id)) } : kernelOut, sm = [...smBodies(), ...meshBodies()];
  view3d.setKernelBodies(sm.length ? { bodies: [...(shown?.bodies ?? []), ...sm], status: shown?.status ?? [], notes: shown?.notes ?? [] } : shown);
  smPanel?.update();
  browser?.update();
  const solved = solveAssembly(asm);
  let poses = solved.poses;
  if (asm.explode && kernelOut) {
    const centres = new Map(asm.instances.map((i) => { const b = kernelOut!.bodies.find((x) => x.id === asm.components.find((c) => c.id === i.component)?.body); return [i.id, b ? new THREE.Vector3((b.bbox[0] + b.bbox[3]) / 2, (b.bbox[1] + b.bbox[4]) / 2, (b.bbox[2] + b.bbox[5]) / 2) : new THREE.Vector3()]; }));
    poses = explodePoses(poses, centres, asm.explode);
  }
  const chk = kernelOut && asm.instances.length > 1 ? interference() : null;
  lastClashes = chk ? chk.clashes(asm, kernelOut!.bodies, poses) : []; // the positions on screen (exploded or not)
  const clashing = new Set(lastClashes.flatMap((c) => [c.a, c.b]));
  const inst = asm.instances.map((i) => ({ id: i.id, name: i.name, body: asm.components.find((c) => c.id === i.component)?.body ?? '' }));
  view3d.setAssembly(kernelOut, inst, poses, clashing);
  lastPoses = poses;
  const missing = inst.filter((i) => !kernelOut?.bodies.some((b) => b.id === i.body)).map((i) => i.name);
  const text = !asm.instances.length ? '' :
    [lastClashes.length ? `⚠ Interference: ${lastClashes.map((c) => `${instName(c.a)} ↔ ${instName(c.b)} ${(c.volume / 1000).toFixed(2)} cm³`).join(' · ')}` : asm.instances.length > 1 ? (chk ? '✓ No interference' : 'Interference check loading…') : '',
      ...solved.issues.map((x) => x.message), missing.length ? `${missing.join(', ')}: body not built (check the timeline)` : ''].filter(Boolean).join(' · ');
  asmPanel.update(asm, solved.values, { text, clash: lastClashes.length > 0 }, clashing, bomRows(asm, asmBodies()));
  updateSolidCount();
  inspReady && inspPanel.refresh();
  dwg?.refresh();
}
let inspReady = false;
async function newComponent(): Promise<void> {
  try {
    const asm = sk().doc.assembly;
    const v = await componentDialog((kernelOut?.bodies ?? []).map((b) => ({ id: b.id, name: b.name })), new Set(asm.components.map((c) => c.body)));
    if (!v) return;
    let { asm: next, component } = addComponent(asm, v.body, v.name);
    next = { ...next, components: next.components.map((c) => (c.id === component.id ? { ...c, ...(v.partNo ? { partNo: v.partNo } : {}), ...(v.material ? { material: v.material } : {}) } : c)) };
    if (v.insert) next = addInstance(next, component.id).asm;
    commitAsm(next, `Component ${v.name}${v.insert ? ' + 1 instance' : ''}`);
  } catch (e) { hint((e as Error).message, true); }
}
async function insertInstance(): Promise<void> {
  try {
    const asm = sk().doc.assembly;
    const v = await instanceDialog(asm);
    if (!v) return;
    const r = addInstance(asm, v.component, v.pos);
    commitAsm(updateInstance(r.asm, r.instance.id, { rot: v.rot, grounded: v.grounded }), `Inserted ${r.instance.name}`);
  } catch (e) { hint((e as Error).message, true); }
}
async function editInstance(i: Instance): Promise<void> {
  const v = await instanceDialog(sk().doc.assembly, i);
  if (v) commitAsm(updateInstance(sk().doc.assembly, i.id, { component: v.component, pos: v.pos, rot: v.rot, grounded: v.grounded, name: v.name || i.name }), `Updated ${v.name || i.name}`);
}
async function newJoint(existing?: Joint): Promise<void> {
  try {
    const v = await jointDialog(sk().doc.assembly, existing);
    if (!v) return;
    const r = addJoint(sk().doc.assembly, v);
    commitAsm(r.asm, `${existing ? 'Updated' : 'Added'} ${r.joint.name}`);
  } catch (e) { hint((e as Error).message, true); }
}
function runSweep(j: Joint): void {
  const chk = interference();
  if (!chk || !kernelOut) return hint('Interference check needs the geometry engine — try again in a moment.', true);
  const t0 = performance.now();
  const steps = chk.sweep(sk().doc.assembly, kernelOut.bodies, j, 36);
  lastSweep = { joint: j.id, steps };
  hint(`${sweepSummary(steps, j, instName)} · ${Math.round(performance.now() - t0)} ms`, true);
}
let lastSweep: { joint: string; steps: SweepStep[] } | null = null;
function exportBomCsv(): void {
  const rows = bomRows(sk().doc.assembly, asmBodies());
  if (!rows.length) return hint('The BOM is empty — insert component instances first.', true);
  download('maker-cad-bom.csv', bomCsv(rows), 'text/csv');
  hint(`Exported maker-cad-bom.csv · ${rows.length} line${rows.length > 1 ? 's' : ''}, ${rows.reduce((n, r) => n + r.qty, 0)} parts`, true);
}

tlReady = true;
inspReady = true;

// ——— Projects, autosave, STEP + fabrication export, CSG engine ———
function getSettings(): ProjectSettings {
  return { units, depthMm, extrudeOp: $<HTMLSelectElement>('#extrude-op').value === 'cut' ? 'cut' : 'new', recliner: { visible: showChair.checked, leverDeg } };
}
function applySettings(s: ProjectSettings): void {
  if (s.units !== units) { unitsSel.value = s.units; unitsSel.dispatchEvent(new Event('change')); }
  depthMm = s.depthMm;
  depthField.draw();
  $<HTMLSelectElement>('#extrude-op').value = s.extrudeOp;
  showChair.checked = s.recliner.visible;
  setLever(s.recliner.leverDeg);
}
extras = installExtras({ toolbar, sketch: sk, hint, download, getSettings, applySettings, chairParts: () => (showChair.checked ? poseChair(leverDeg).parts : null) });
// the piece panel is a dock section (first), so it never covers the 3D view's controls (Fit, view cube)
const dockPiece = dock.section('piece');
dock.body.prepend(dockPiece);
importUI = installImport({
  toolbar, host: dockPiece, sketch: sk, hint, units: () => units,
  isDirty: () => extras!.isDirty(), markClean: () => extras!.markClean(), openProject: (t, l) => extras!.open(t, l),
  download: (name, text, type) => download(name, text, type),
  onImported(state) {
    dock.setCollapsed(false);
    showChair.checked = false;
    applyChair();
    view3d.frameParts(state.parts ?? []);
    framedByImport = true;
  },
});
importUI.update(sk().state);
// after the load settles (the ?import= done, or the autosave restored): build the view's parts once and fit the camera
// to them (a restored session used to keep the start-up camera, close in)
{
  void importUI.ready.catch(() => {}).then(async () => {
    await yieldToMain(); // the 3D build is its own task, not part of the import's
    holdViewParts = false;
    const st = sk().state;
    phase('view: first build', () => view3d.setParts(st.parts ?? [], st.piece, st.selectedPartIds ?? []));
    if (!framedByImport && (st.parts ?? []).length) view3d.frameParts(st.parts ?? []);
    // ?view=front|side|top|back|left|right|iso|home [&ortho=1]: start in that preset, fitted to the model (Gauge's ortho views)
    const q = new URLSearchParams(location.search), v = q.get('view'), name = (v === 'side' ? 'right' : v) as ViewName | null;
    const ortho = q.get('ortho') === '1' || q.get('ortho') === 'true';
    if (name && ['home', 'iso', 'front', 'back', 'left', 'right', 'top', 'bottom'].includes(name)) { if (ortho) view3d.orthoView(name); else view3d.setView(name); }
    else if (ortho) view3d.setOrtho(true);
  });
}
// Buttons other modules added go into their ribbon groups (File stays at the front of the bar).
ribbon.adopt(toolbar.querySelector('[data-x="import"]'), 'Assemble', 'Parts');
ribbon.adopt(toolbar.querySelector('[data-x="step"]'), 'Export', 'Solid');
ribbon.adopt(toolbar.querySelector('[data-x="fab"]'), 'Export', 'Fabrication');
for (const b of toolbar.querySelectorAll<HTMLElement>('[data-x]')) if (b.title && !b.dataset.tip) { b.dataset.tip = b.title; b.removeAttribute('title'); }
(window as unknown as { __maker?: object }).__maker = { runCommand, palette, menu, cheats, sketch: sk, solverReady, kernel, timelinePanel, viewCube, kernelOut: () => kernelOut, view3d, asmPanel, inspPanel, dwg, smPanel, dock, browser, versions, versionStore, tutorial, renderPanel, photoCtx, setDisplay, appearanceOf, importSTEPText, importSTLBytes, importDXFText, meshBodies, getSettings, smFlat: () => smFlat, smBodies, lastClashes: () => lastClashes, lastSweep: () => lastSweep };
timelineChanged(sk().state.shapes, sk().doc.timeline);
refreshAssembly();
tutorial.maybeStart();
loadSolver().then(() => sk().refresh()).catch((e) => hint(`Constraint solver failed to load (sketch still works, without constraints): ${e}`, true));
(window as unknown as { __makerImport?: ImportUI }).__makerImport = importUI; // tests / automation hook
// dev-only: live snapshots of the real view for look checks (scripts/snap.mts); never in a production build
if (import.meta.env?.DEV && /[?&](debug=view|snap=1)\b/.test(location.search)) void import('./devSnap').then((m) => m.startDevSnap(view3d));
onCSGReady(() => view3d.setSolids(sk().state.solids, bodiesFor(sk().state)));
loadCSG().catch((e) => hint(`Geometry engine failed to load (holes/cuts/STEP/fabrication disabled): ${e}`, true));

# Maker CAD architecture

A map of the modules, for someone opening the repo for the first time. Everything named here exists in the tree; file headers
carry the detail. For the file format see [`import-format.md`](import-format.md); for history see [`CHANGELOG.md`](CHANGELOG.md).

## Shape of the app

Vite + TypeScript single-page app (`index.html`, `src/main.ts`). The document is plain data (`src/sketchDoc.ts`, DOM-free: sketch
shapes, extruded solids, imported parts, selection, undo/redo). The 3D viewport (`src/extrudeView.ts`) draws it with three.js. Heavy
geometry runs in two engines: manifold-3d (WASM, synchronous once loaded; `src/csg.ts`, loaded by `manifoldLoader.ts` in the browser and
`csgNode.ts` in node) for booleans and watertight meshes, and replicad / OpenCascade (`src/kernel/`, a web worker that loads on first
use) for B-rep features and precise STEP. The pure modules (no DOM, no three.js renderer) run unchanged in node, which is how the
tests use them.

## `src/` layout

| Area | Files | Role |
|---|---|---|
| Boot, UI | `main.ts`, `mainThread.ts`, `appExtras.ts`, `ui/` (`shell`, `commands`, `dock`, panels, dialogs), `propsPanel.ts`, `partProps.ts`, `style.css` | application shell, command table, side panels, autosave per tab |
| Document | `sketchDoc.ts`, `project.ts`, `history.ts`, `versions.ts`, `types.ts`, `units.ts`, `docSummary.ts` | state, undo, `*.makercad.json` save/load, local version history (IndexedDB) |
| Sketch | `sketch/` (`geom2`, `ops`, `profiles`, `constraints`, `solver*`), `sketchCanvas.ts`, `snap.ts`, `lengthField.ts` | 2D sketching, constraints (planegcs solver), typed dimensions |
| Solids | `bodies.ts`, `sceneBodies.ts`, `geometry.ts`, `tess.ts`, `features/`, `kernel/`, `sheetmetal/` | sketch → bodies with holes and cuts, feature timeline, sheet-metal presets and flat patterns |
| Import | `importFormat/`, `importers/`, `importUI.ts` | see "Import pipeline" |
| 3D view | `extrudeView.ts`, `parts3d.ts`, `viewMath.ts`, `viewLights.ts`, `viewCube.ts` (in `ui/`), `decoGeometry.ts` | viewport, per-part geometry, camera helpers |
| Depth and clipping | `clipPlanes.ts`, `sceneClip.ts`, `innerParts.ts`, `buriedEdges.ts` | see "Depth and clip planes" |
| Materials | `render/materials.ts`, `threeMaterials.ts`, `importLooks.ts`, `partLook.ts`, `texGen.ts`, `texWorker.ts`, `realisticView.ts`, `job.ts` | appearance library, look choice per slot, realistic mode (HDRI, AO), photoreal job settings |
| Export | `exportMesh.ts`, `stl.ts`, `step.ts`, `stepScene.ts`, `dxf.ts`, `fab/` | see "Export pipeline" |
| Inspect, assembly, drawing | `inspect/`, `assembly/`, `drawing/` | measure, section, mass properties, joints and interference, 2D sheets |
| Recliner (parked) | `recliner.ts`, `recliner-parts.ts`, `recliner-paneled.ts`, `mechanism.ts`, `linkage.ts`, `mechParams.ts`, `clearance.ts` | the Mission recliner demo model and its kinematics |
| Dev only | `devSnap.ts`, `dimDump.ts` | the live snapshot client (`?snap=1`), a read-only dimensional dump |

## Import pipeline (`src/importFormat/`)

`readImport(text)` in `index.ts`: parse, detect Bench's interim `tcf-cad-neutral-0.x` (`bench.ts` adapts it to 1.0), validate
against `docs/import-format.schema.json` plus the rules a schema cannot say (`validate.ts`), evaluate parameters and bindings
(`expr.ts`), resolve parametric profile shapes (`shape.ts`: rect, rounded rect, ring, arc, top-rounded, with holes), then read the
`tcf` extension blocks into the internal model (`extensions.ts` is the only reader of wire names; `model.ts` is the model: cut list,
accents, precision, suppliers, per-part tags). The result is `parts` and a `piece` that `SketchDoc` holds. `toImportFile` /
`serializeImportFile` and `tcfWrite.ts` write it back (new revision, updated cut list). `describe.ts` makes the one-line texts
the panels show.

`shape.ts` also owns `flushInlays`: it decides which parts sit let into a bigger part (inlays: drawn with a depth bias) and
which are buried inside it (leg ends inside a copper sleeve, which are not inlays).

## Viewport and materials

`ExtrudeView.setParts` → `buildParts` builds, per part, three.js geometry from `parts3d.viewGeometry` (extruded profile, pockets,
declared edge profiles), assigns a material from `importLooks.ts` → the appearance library → `threeMaterials.ts`, makes edge lines,
instances identical parts, and sets the polygon offsets for inlays and inner parts. Display modes: plain shaded (the default, and what
tests expect), and `realisticView.ts` (HDRI image-based lighting, soft shadow, ground-truth AO, ACES tone mapping). Photoreal stills go
through `render/job.ts` and `tools/blender/photoreal.py` using the same material table as JSON.

## Depth and clip planes

- `clipPlanes.ts` (pure): near and far planes that follow the scene on every render, from the scene's oriented part boxes, with a
  minimum separation rule (`resolvableSeparation`) so two surfaces that close still resolve in the depth buffer. `sceneClip.ts` is the
  scene side that `ExtrudeView.syncClip` calls from `scene.onBeforeRender`; it is kept free of the DOM and renderer so tests run it.
- `innerParts.ts`: an "inner" part (a wood end block inside a 0.6 mm copper sleeve) draws only the faces not buried inside another
  solid; the solids that bury it are its covers. While the eye is inside a cover's box the whole part is drawn (`syncTrims`).
- `buriedEdges.ts`: edge-line segments lying inside another part's solid are left out (no dotted lines through a sleeve corner).

## Export pipeline

`exportMesh.ts` turns the scene into triangles for STL (`stl.ts`, Z up). `stepScene.ts` → `step.ts` writes STEP AP214 (faceted
`MANIFOLD_SOLID_BREP`, one per body, coplanar triangles merged into planar faces). DXF: `dxf.ts` for sketches (R12 or R2000) and
`fab/dxf.ts`, `fab/exactDxf.ts` for flat parts (single closed outline, holes as circles). `fab/` builds the fabrication package:
`fromSketch.ts`, `fromParts.ts` (imported pieces; metal parts get supplier and stock notes), `fromSheetMetal.ts`, `fromPosed.ts` /
`recliner.ts` produce `FabPart`s; `export.ts` groups identical parts, writes DXF + STEP + STL per part, `manifest.csv`, a shop README
and one zip (`fflate`). It is pure: the browser button and `scripts/export-fab.ts` produce the same bytes. The cut list of an imported
piece follows parameter edits (`cutListOf`).

## Tests (`scripts/`)

`npm test` chains the `test-*`, `ui-*` and validation scripts listed in `package.json`: unit and round-trip tests (sketch, import,
STEP parse-back with occt-import-js, every fab DXF through dxf-parser), jsdom UI tests that drive the real app, the dimensional audit
(`dim-audit.mts`), and the headless-gl view tests:

- `scripts/lib/glView.ts` runs the real `ExtrudeView` under jsdom with a headless-gl WebGL2 context, renders ID-colour passes into a 24-bit
  depth target at the app's own pane size (`appPane.ts`), and compares them with an exact slice-based reference. `glBackend.ts` can switch
  ANGLE to SwiftShader (`GL_BACKEND=swiftshader`) using the library from an installed Chrome; no browser process is started.
- `test-gl-view.mts`, `test-gl-swiftshader.mts`: the depth rule, inlays, inner parts, key views and poses (`scripts/fixtures/gl-view/`).
- `test-clip-planes.mts`, `test-buried-edges.mts`, `test-shell-sleeve.mts`: clip planes, buried edges, the thin-shell rule for sleeves.
- Fixtures are in `scripts/fixtures/design-json/` (named `qa-<name>`: no real session ids; see its README).
- `scripts/check-protected.sh` verifies the hash-locked recliner and media files; `scripts/audit-upload.sh` audits what would go to GitHub.

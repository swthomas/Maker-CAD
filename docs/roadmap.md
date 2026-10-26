# Maker CAD roadmap: toward Fusion/AutoCAD parity, staying friendly

*2026-10-13. Companion to [gap-audit.md](gap-audit.md). Every phase must keep `tsc` and `npm test` green. Every phase must leave the Rev 7 and 7-P recliner files byte-identical: `npm run check:protected` checks 343 SHA-256 hashes in `docs/hashes/rev7-protected.sha256`. Do **not** run `npm run check`/`export:samples`/`render*` during these phases, because they regenerate `media/`.*

"Realistic" means what one focused pass can ship with tests. "Stretch" is worth attempting but shouldn't be promised.

## Kernel spike results (decision input)

Spike code is in `spikes/brep/` (isolated; `npm run spike:brep`, `npm run spike:brep:web`). The test part was a 300 × 200 × 19 mm plate with R6 vertical-edge fillets, a Ø30 through hole, an 80 × 40 × 6 pocket and a 1.5 mm top chamfer. Numbers are from node 3 runs on the box. The browser bundle was built with Vite. It was **not** timed in a real browser, because none was available to the spike.

| Measure | replicad + OCCT | current manifold-3d |
|---|---|---|
| WASM size | 23.0 MB raw / **7.3 MB gzip** | 0.54 MB / 0.21 MB gzip |
| JS glue (spike page) | 367 kB / 112 kB gzip | (app total 955 kB / 272 kB gzip) |
| Init (node, wasm compile) | **241–282 ms** | ~ 30 ms |
| Extrude | 21–26 ms | |
| Fillet (4 edges) | 52–67 ms | ❌ not possible |
| Boolean cut ×2 | 94–142 ms | |
| Chamfer (top loop) | 23 ms | ❌ |
| Mesh for display (0.1 mm) | 23 ms, 446 triangles | |
| STEP export | 58–78 ms, 81 kB, **AP242, 1 MANIFOLD_SOLID_BREP, CYLINDRICAL_SURFACE present** | faceted AP214 |
| Independent read-back (occt-import-js) | ✅ 1 solid, 29 B-rep faces, bbox 300 × 200 × 19 | |
| Volume | 1 105 289 mm³ (hand estimate ≈ 1.107 M ✓) | |
| Vite build | ✅ builds; needs `?url` wasm import + `optimizeDeps.exclude`; warns on `node:module` (harmless) | |
| License | replicad MIT, OCCT wasm **LGPL-2.1** (ship as unmodified separate asset: OK) | Apache-2.0 |

| 2D solver | planegcs 1.3 (FreeCAD) |
|---|---|
| WASM | 484 kB / 176 kB gzip, LGPL-2.0+ |
| Init (node) | 484–536 ms (one-time; can be lazy/off-thread) |
| Sloppy quad → 300 × 200 rectangle (4 H/V + 2 distances, 1 fixed point) | Success, exact to 1e-6, 8.5–12 ms |
| Conflicting extra dimension | Status Failed; it **names the conflicting constraints** (`v1 v2 w w2`), which is what we need for plain-language errors |
| 200-segment chain, 400 constraints | Success, 99–126 ms (first solve; drags are incremental) |

**Decisions**

- **Solver: planegcs.** It is a proven solver (FreeCAD's) with tangency, arcs, ellipses, B-splines and conflict/redundancy reports out of the box. Writing our own would take months to match it. To keep the UI from stalling, we'll keep the solver behind a small `Solver` interface, load it lazily on the first constraint, and run it in a worker if drags stutter.
- **Kernel: replicad/OCCT, added beside manifold, not replacing it.** Manifold stays the fast always-loaded path for the recliner, fab meshes and existing tests. OCCT loads lazily the first time a user adds a B-rep feature (fillet, chamfer, hole feature, or "Export STEP (precise)"). That's a 7.3 MB download, cached by the service worker / HTTP cache, plus an estimated 1–3 s first load on a typical connection (estimate, not measured in a browser). Run it in a Web Worker so the UI never freezes.
- Open risks: browser memory (OCCT heap 100–300 MB on big models), real browser timing (measure in Phase 2 with the UI smoke harness plus a real Chromium if one becomes available), and the fact that fillets can fail on bad geometry (must surface as a friendly message, not a crash).

## UX track (runs through every phase)

| Item | Phase | Realistic | Stretch |
|---|---|---|---|
| Grouped toolbar with tabs **Sketch · Solid · Assemble · Inspect · Drawing · Make** (Make = fab/export) | 1 | ✅ | |
| Command search (press `S` or `/`; fuzzy, shows shortcut + one-line help) | 1 | ✅ | Recent and suggested commands |
| Consistent tooltips: name, shortcut, one-sentence "what it does" | 1 | ✅ | Animated GIF tooltips |
| Plain-language error catalog (`src/messages.ts`): every thrown error maps to *what happened + how to fix* | 1 → all | ✅ | |
| Shortcut cheat sheet (`?`) | 1 | ✅ | User-rebindable keys |
| Right-click context menu (per selection type) | 1 | ✅ | Marking menu |
| ViewCube plus Home/Front/Top/Right/Iso and ortho/persp toggle | 2 | ✅ | Click-a-face to align sketch |
| Browser tree (sketches, bodies, components, joints) with visibility eye | 2–3 | ✅ | Drag to reorder |
| First-run tutorial: "Make a shelf bracket" 6-step overlay that uses the real tools | 3 | ✅ | Per-tab mini tutorials |
| Move/rotate gizmo in 3D | 3 | 🟡 | Snap to faces |

Tests for this track: jsdom UI tests (tab switching, search finds every command, every toolbar button has a tooltip, the context menu shows the right items, every error message key in the catalog). Plus a lint test that fails if a `throw new Error` in `src/` bypasses the catalog.

## Phase 1: sketch tools, constraints and the solver

- **Scope.** Sketch entities: arc (3-pt, center, tangent), polyline, center/3-pt rectangle, slot, polygon and construction lines. Edit tools: trim, extend, offset, sketch fillet/chamfer, mirror and pattern. Snaps: midpoint, center, intersection, perpendicular, tangent and nearest. Profile detection from any closed loop of lines and arcs, so that loops become extrudable. The planegcs-backed constraints are coincident, H/V, parallel, perpendicular, tangent, equal, concentric, midpoint, symmetric and fix. Driving dimensions are drawn on the canvas and are click-to-edit with typed units and expressions. DOF colouring shows blue for under- and black for fully constrained geometry, and conflicts are named in plain language. Existing H, V and lock-length migrate to real constraints (project v3, with a v2 → v3 migration).
- **Tests.** Solver unit tests: rectangle, tangent arc-line, symmetric slot, conflict reporting, and 500-entity performance under 200 ms. Trim/offset geometry tests. Profile detection with nested loops. v2 → v3 migration. DXF export of arcs as true ARC entities. A UI test that drags a constrained point, checks that the solver keeps the constraints, and checks undo.
- **Realistic.** All of the above, but only for lines, arcs and circles.
- **Stretch.** Splines/ellipses, sketch on a face, a sketch text tool and auto-constrain on draw.

## Phase 2: parametric timeline with B-rep features and holes

- **Scope.** A feature list (timeline) made of Sketch, Extrude (new/join/cut/intersect, distance, symmetric, to-object), Revolve, Fillet, Chamfer, Hole (simple, counterbore, countersink, with standard metric/imperial sizes), Shell, Mirror, Pattern and Combine. Edit any feature, roll back, suppress, and get a friendly error when a downstream feature fails. Model parameters with expressions, reusing the import `expr.ts`. OCCT runs in a worker. Precise AP242 STEP export (the faceted exporter stays as a fallback). Fab export keeps working: B-rep solids are meshed for STL, and the flat-face profile gives the DXF with true arcs.
- **Persistent references (topological naming)** are the hard problem. The plan is to pick edges by geometric query (for example "vertical edges of feature 3", replicad-style finders) rather than raw indices, and to report "this fillet lost its edges" instead of guessing.
- **Tests.** For each feature: volume, face count and STEP read-back through occt-import-js. Timeline replay is deterministic, so the same doc gives the same STEP hash. Editing an early sketch dimension regenerates a downstream fillet. Suppress/unsuppress. A failing fillet produces a friendly message. Worker message protocol. Memory ceiling on a 50-feature model.
- **Realistic.** Extrude/cut/join, fillet, chamfer, simple and counterbore holes, mirror, a rectangular pattern, rollback/suppress and precise STEP.
- **Stretch.** Sweep/loft, shell/draft, to-face extents, robust topological naming across big edits, and STEP/IGES import into editable bodies.

## Phase 3: assemblies, joints and BOM

- **Scope.** Components (a body group with its own origin), instances (linked copies), and joints: rigid, revolute, slider, cylindrical and planar, with limits. Drive a joint with a slider and animate it. A general interference check, reusing the clearance machinery, across a joint sweep. A live BOM panel with qty, material and size, exported to CSV and fed into the fab manifest. Imported TCF pieces become components grouped by `group`, and `joinery[]` is shown on joints.
- **Tests.** Joint math (a revolute keeps its axis and a slider keeps its direction, including at limits). Instance edits propagate. BOM counts, including identical-part grouping that matches the fab export. An interference sweep on a 4-bar test linkage. Save/load v4 migration.
- **Realistic.** Rigid, revolute and slider joints, instances, BOM, and joint drive plus interference.
- **Stretch.** A loop solver for closed linkages (re-expressing the recliner generically; the recliner files themselves stay untouched), contact sets and exploded views.

## Phase 4: inspection

- **Scope.** Measure (pick two: distance, angle, radius, area, min distance between bodies). Section plane/cutaway. Mass properties from material density (oak 0.75, A36 7.85 g/cm³), with volume, mass and centre of gravity. Interference across all bodies.
- **Tests.** Measure against known geometry. Mass properties of a known box/cylinder within 0.1 %. Section produces a closed cap.
- **Realistic.** All of the above. **Stretch.** Draft/curvature analysis (low value for furniture).

## Phase 5: drawings with PDF and DXF output

- **Scope.** A drawing sheet (A4–A1, Letter–D) with a title block. Base, projected and iso views use hidden-line removal from the B-rep (OCCT HLR). Section views. Dimensions: linear, radial, angular and ordinate. Hole callouts, center marks, a parts list with balloons, scale, and a units choice that includes fractional inches. Output is vector PDF and DXF (layered: VISIBLE/HIDDEN/DIM/TEXT; a separate layout from the fab CUT-only DXF).
- **Tests.** View projection golden tests (SVG path counts and bboxes). PDF parses with exact page size. DXF parses with the expected layers. Dimension values match the model. Associativity: change a model parameter, regenerate, and the dimension updates.
- **Realistic.** Views plus HLR, manual dimensions, title block, PDF and DXF.
- **Stretch.** Automatic dimensioning, detail views, DWG (needs a licensed library, so likely never).

## Phase 6: sheet metal tied to the SendCutSend export

- **Scope.** Sheet-metal rules (material, thickness, bend radius, K-factor, relief), using SendCutSend's published gauge and bend tables as presets. Flange, bend-on-line, hem, unfold/refold, and a flat pattern. The fab export gets a flat DXF with bend lines on a separate BEND layer (SendCutSend's bending service format), plus a bend table in the README. Bend-radius checks are reported in plain language ("3 mm A36 needs ≥ 3 mm inside radius").
- **Tests.** Flat-pattern length matches the K-factor formula for 90° and 45° bends. Unfold → refold round-trip. The DXF has a closed CUT outline plus a BEND layer. The existing fab validator passes.
- **Realistic.** Single-wall flanges and bends on planar plates, unfold, and the DXF with bend lines.
- **Stretch.** Corner reliefs and seams, a contour flange and a lofted flange.

## Phase 7: import, versioning and undo everywhere

- **Scope.** Import STEP/IGES (OCCT) as solid bodies, DXF import into a sketch, SVG export. Named versions plus a local version history (IndexedDB) with diff summaries. Undo/redo covers every action, including timeline edits, joint drive positions, units and view toggles where sensible. Crash-safe autosave. The `maker-cad.import` format grows to carry components/joints (formatVersion 1.1).
- **Tests.** STEP round-trip (export → import → same volume). DXF import of R12/R2000 samples. Version restore. Undo invariants: a fuzz test of random command sequences where undo-all returns the initial doc.
- **Realistic.** STEP and DXF import, local versions, and full undo.
- **Stretch.** Cloud sync / sharing (needs a backend; out of scope without Seth's sign-off) and 3MF.

## Honest overall call

Phases 1, 2 and 4 are realistic and give the most value: real outlines, fillets and holes, and measuring. Phases 3 and 5 are realistic in a reduced form. Phase 6 is realistic only for simple bends. Full Fusion parity (robust topological naming, sweeps and lofts, CAM, simulation, cloud collaboration) is **not** realistic for this codebase. The goal is "Fusion-class for furniture and simple metalwork, and easier to use."

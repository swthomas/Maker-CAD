# Maker CAD parity summary (after Phase 7, 2026-10-14)

This compares Maker CAD with Autodesk Fusion (3D) and AutoCAD (2D), tool by tool.
- **Done** means the tool works end to end in the app, has tests (jsdom and/or node with the real kernel), and was checked in Chrome where a browser check applies.
- **Partial** means a useful subset works and the gap is named.
- **Not done** means it doesn't exist.

Phase 7 passed in Chrome on 2026-10-14. The polish pass after it (tutorial Show me / Do it for me, import placement, IndexedDB versions) has jsdom and node tests only so far.

## Sketch (2D)

| Tool | Fusion / AutoCAD | Maker CAD | Notes |
|---|---|---|---|
| Line, rectangle, circle, 3-point arc | ✔ / ✔ | **Done** | Typed lengths and angles through the HUD. |
| Polygon, slot | ✔ / ✔ | **Done** | |
| Spline, ellipse, conic | ✔ / ✔ | **Not done** | DXF import reports SPLINE and ELLIPSE entities as skipped. |
| Construction geometry | ✔ / ✔ | **Done** | |
| Trim, extend, offset, fillet, chamfer, mirror | ✔ / ✔ | **Done** | |
| Rectangular and circular pattern | ✔ / ✔ | **Done** | |
| Geometric constraints (coincident, H/V, parallel, perpendicular, tangent, equal, fix, midpoint, symmetric) | ✔ / partial | **Done** | planegcs solver; conflicts are named in plain words. |
| Driving dimensions (distance, length, radius, diameter, angle) | ✔ / ✔ | **Done** | |
| Text, hatch, blocks, layers in the sketch | ✔ / ✔ | **Not done** | |
| DXF import (lines, arcs, circles, polylines with bulges, $INSUNITS) | ✔ / ✔ | **Done** (Phase 7) | Blocks/INSERT, SPLINE, ELLIPSE and TEXT are counted and reported. DWG and binary DXF are not read. |
| DXF export (R12 and R2000 LWPOLYLINE) | ✔ / ✔ | **Done** | |
| Sketch on a face or another plane | ✔ | **Partial** | Features use XY sketches; Mirror and Split work on XY, YZ and XZ. |

## Solid modelling

| Tool | Fusion | Maker CAD | Notes |
|---|---|---|---|
| Parametric timeline (edit, suppress, rollback, reorder) | ✔ | **Done** | Plus parameters and expressions. |
| Extrude (new, join, cut, intersect; symmetric; start offset) | ✔ | **Done** | |
| Revolve | ✔ | **Done** | |
| Fillet, chamfer | ✔ | **Partial** | Edge sets are all / vertical / top / bottom. Single edges can't be picked. |
| Hole (simple, counterbore, countersink, tapped with cosmetic thread) | ✔ | **Done** | |
| Shell, mirror, pattern, combine, split | ✔ | **Done** | |
| Sweep, loft, rib, web, thread (modelled) | ✔ | **Not done** | |
| Topological naming (robust references after upstream edits) | ✔ | **Partial** | Features reference bodies and sketch ids, not faces or edges. |
| STEP import into B-rep bodies | ✔ | **Done** (Phase 7) | OpenCascade STEPControl_Reader. Each solid becomes a body that later features (hole, fillet, cut…) work on. The file is saved in the project, placed beside existing bodies or at file coordinates. A round-trip test (export → import) keeps the volume, faces and bounding box. |
| IGES / Parasolid / SAT import | ✔ | **Not done** | |
| STL import as a mesh body | ✔ | **Done** (Phase 7) | Display, measure, section, mass and interference work. Watertightness is reported. Mesh → B-rep conversion is not done. |
| STEP export (AP242 B-rep) | ✔ | **Done** | |
| STL export | ✔ | **Done** | |
| 3MF / OBJ / SVG export | ✔ | **Not done** | |
| Direct editing (push/pull faces) | ✔ | **Not done** | |
| Move/rotate gizmo in 3D | ✔ | **Not done** | Instances are positioned numerically in a dialog. |

## Sheet metal

| Tool | Fusion | Maker CAD | Notes |
|---|---|---|---|
| Rules (thickness, bend radius, K-factor) and stock presets | ✔ | **Done** | SendCutSend A36 .250 / .313 (cut only), 11 ga, 16 ga, 5052 .125. |
| Flange from an edge (angle, length, direction, bend radius) | ✔ | **Done** | The bend radius is now in the Flange and Bend dialogs. |
| Bend along a line | ✔ | **Done** | |
| Flat pattern with bend allowance; DXF with a BEND layer | ✔ | **Done** | Matches the SCS table to within 0.002″. |
| Minimum-radius / flange-length refusals | ✔ | **Done** | Plain messages. |
| Flange on a flange, corner reliefs, hems, jogs, non-rectangular base | ✔ | **Not done** | |
| Convert a solid to sheet metal | ✔ | **Not done** | |

## Assembly

| Tool | Fusion | Maker CAD | Notes |
|---|---|---|---|
| Components and instances | ✔ | **Done** | |
| Joints: rigid, revolute, slider, with limits and drive | ✔ | **Done** | |
| Cylindrical, pin-slot, planar, ball joints | ✔ | **Not done** | |
| Motion sweep with interference | ✔ | **Done** | |
| Interference check (static) | ✔ | **Done** | Exact mesh booleans (manifold). |
| Exploded view | ✔ | **Partial** | A radial explode slider; no per-part explode steps. |
| BOM (live, CSV) | ✔ | **Done** | Its own dock section, or a floating window. |

## Inspect

| Tool | Fusion | Maker CAD | Notes |
|---|---|---|---|
| Measure (point, edge, face; distance and angle) | ✔ | **Done** | |
| Section analysis (movable capped plane) | ✔ | **Done** | Settings are now saved and undoable. |
| Mass properties with a density library, CoG and bounding box | ✔ | **Done** | |
| Curvature, draft and zebra analysis | ✔ | **Not done** | |

## Drawings (Fusion drawings / AutoCAD layouts)

| Tool | Fusion / AutoCAD | Maker CAD | Notes |
|---|---|---|---|
| Sheets (Letter, Tabloid, A4, A3) with a title block | ✔ / ✔ | **Done** | |
| Standard orthographic views + iso, auto layout and scale | ✔ / ✔ | **Done** | The user's scale is kept, with a warning if it doesn't fit. |
| Section views | ✔ / ✔ | **Done** | |
| Detail, broken and auxiliary views | ✔ / ✔ | **Not done** | |
| Linear, radial, diameter and angle dimensions; hole callouts; notes | ✔ / ✔ | **Done** | |
| GD&T, surface finish, weld symbols | ✔ / ✔ | **Not done** | |
| Assembly sheet with a BOM table and balloons | ✔ / ✔ | **Partial** | BOM table yes, balloons no. |
| PDF and DXF output | ✔ / ✔ | **Done** | |
| Drawings of sheet-metal parts and mesh bodies | ✔ | **Not done** | Drawings project timeline B-rep bodies only, including imported STEP. |

## Fabrication

| Tool | Fusion | Maker CAD | Notes |
|---|---|---|---|
| Fab package (flat DXF per part, STEP and STL, manifest, README) | partial (CAM) | **Done** | Rev 7 outputs are byte-identical (check:protected). |
| CAM / toolpaths / nesting | ✔ | **Not done** | |

## Project, history and UX

| Tool | Fusion / AutoCAD | Maker CAD | Notes |
|---|---|---|---|
| Undo/redo across every area | ✔ / ✔ | **Done** (Phase 7) | One history covers sketch, timeline, assembly, drawing, sheet metal, imports, materials, Inspect settings and version restores. A fuzz test checks that undoing everything returns the empty model. Creating a drawing sheet is now one step. View-only toggles (flat pattern, camera) are not on the history. |
| Save / open project files, autosave, migration of old files | ✔ / ✔ | **Done** | Project format v8. |
| Named versions with restore and compare | ✔ (cloud) / partial | **Done** (Phase 7) | Stored locally in IndexedDB (falls back to localStorage). Compare lists sketch, timeline, parameters, assembly, sheets, sheet metal, meshes and materials. There's no cloud sync or sharing. If storage fills up, the app says so plainly. |
| Browser / model tree | ✔ | **Partial** | Lists sketch, timeline, bodies, sheet metal (with bends), meshes, components and drawings. There's no visibility eye and no drag to reorder. |
| Docked panels | ✔ | **Done** (Phase 7) | A right-hand dock that the 3D view shrinks for, with collapsible sections. The ViewCube and Iso/Fit stay clear. |
| Command search, shortcuts, tooltips, context menu, ViewCube | ✔ | **Done** | Tooltips sit beside, above or below the panel, not on its text. |
| First-run guided tutorial | ✔ | **Done** (Phase 7) | Covers sketch → constrain → extrude → fillet → drawing. It can be skipped and reopened from Help → Tutorial. |
| Cloud collaboration, comments, sharing | ✔ | **Not done** | Needs a backend. |
| Simulation / generative design | ✔ | **Not done** | |

## Overall

Tool by tool, the friendly core is covered:
- sketch with constraints
- a parametric B-rep timeline with holes
- simple sheet metal tied to SendCutSend
- joints and BOM
- inspection
- 2D drawings
- STEP / STL / DXF import
- full undo and local versions

Fusion's gap is in breadth:
- sweeps and lofts
- robust face/edge references
- more joint types
- detail views and GD&T
- CAM and simulation
- the cloud

AutoCAD's gap is in 2D drafting depth:
- blocks and layers
- text and hatch
- DWG

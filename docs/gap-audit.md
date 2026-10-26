# Maker CAD gap audit: AutoCAD and Fusion 360 core tools vs. today

*2026-10-13. This is an honest inventory of what is built and tested today, not what the code could do. Legend: ✅ have · 🟡 partial · ❌ missing.*

Maker CAD today is a 2D sketcher plus extrude, built on manifold-3d mesh CSG. It has export to STL, DXF and faceted STEP, a fabrication package for SendCutSend, an importer for TCF pieces, and a hand-coded parametric recliner. It has **no B-rep kernel, no constraint solver, no feature timeline, and no assemblies** in the CAD sense. Those four gaps drive the roadmap.

## 1. Sketch

| Tool (Fusion / AutoCAD) | Maker CAD | Notes |
|---|---|---|
| Line / polyline (LINE, PLINE) | 🟡 | Lines chain, but a chain is not a profile, so it can't extrude. |
| Rectangle (2-pt, 3-pt, center) | 🟡 | 2-point only. |
| Circle (center-dia, 2-pt, 3-pt, tangent) | 🟡 | Center + Ø only. |
| Arc (3-pt, center, tangent) | ❌ | |
| Spline / fit-point spline | ❌ | |
| Ellipse, slot, polygon | ❌ | |
| Fillet / chamfer in sketch | ❌ | |
| Trim / extend / break | ❌ | |
| Offset | ❌ | |
| Mirror / rectangular + circular pattern | ❌ | |
| Construction geometry, centerlines | ❌ | |
| Project / include 3D edges | ❌ | |
| Text | ❌ | |
| Typed dimensions while drawing | ✅ | `150`, `2in`, `3/4"`, arithmetic. |
| Snaps (endpoint, mid, center, intersection, perpendicular, tangent, nearest) | 🟡 | Grid + endpoint only. |
| Sketch on any face / plane | ❌ | One fixed floor plane. |
| Units (mm / in, fractions) | 🟡 | Display/entry only; grid steps stay metric. |

## 2. Constraints and solver

| | Maker CAD | Notes |
|---|---|---|
| Geometric: coincident, H/V, parallel, perpendicular, tangent, equal, concentric, midpoint, symmetric, fix | 🟡 | Per-line H, V, lock-length only, enforced by edit rules, not a solver. |
| Driving dimensions (linear, aligned, angular, radial, diameter) shown on canvas | ❌ | The numbers live in the props panel only. |
| Over / under-constrained feedback (DOF, colouring, conflict list) | ❌ | |
| Parameters + expressions (Fusion "Change Parameters") | 🟡 | Exists for imported pieces (`parameters` + `bind`), not for sketches. |
| Solver | ❌ | Spike: planegcs solves and reports conflicts (see roadmap). |

## 3. 3D features and timeline

| | Maker CAD | Notes |
|---|---|---|
| Extrude (new / join / cut / intersect, distance, to-face, symmetric, taper) | 🟡 | Rect/circle only; new + cut (cut from top); no join/intersect, no taper or to-face. |
| Holes from inner loops | ✅ | Through holes. |
| Hole feature (counterbore, countersink, tapped, standard sizes) | ❌ | |
| Revolve, sweep, loft | ❌ | |
| Fillet / chamfer (edges) | ❌ | Imported edge profiles are attributes only. Spike: OCCT fillet works. |
| Shell, draft, rib, web | ❌ | |
| Patterns / mirror (bodies, features) | ❌ | |
| Combine (join/cut/intersect bodies) | 🟡 | Mesh CSG internally, no UI. |
| Split body / face, press-pull | ❌ | |
| Parametric timeline (reorder, suppress, edit feature, rollback) | ❌ | Solids re-sync to their sketch profile; no history tree. |
| Construction planes / axes / points | ❌ | |
| True solids (B-rep, analytic faces) | ❌ | Meshes (manifold). Spike: replicad/OCCT. |
| Free 3D parts with position/rotation | ✅ | Box / cylinder / extrusion (import model), editable with undo. |
| Move / rotate gizmo in 3D | ❌ | Numeric fields only. |

## 4. Assemblies and joints

| | Maker CAD | Notes |
|---|---|---|
| Components vs. bodies, instances | ❌ | Imported parts are flat; groups are labels. |
| Joints (rigid, revolute, slider, cylindrical, pin-slot, planar, ball), as-built joints | ❌ | The recliner's linkage is custom TypeScript, not a general joint system. |
| Joint limits, drive / animate joints, motion study | 🟡 | Recliner only: one lever drives a solved linkage. |
| Contact / interference | 🟡 | Recliner-specific OBB all-pairs clearance check; not a general tool. |
| BOM / parts list | 🟡 | Fabrication manifest CSV groups identical parts; no live BOM panel. |
| Exploded view | ❌ | |

## 5. Inspection

| | Maker CAD | Notes |
|---|---|---|
| Measure (distance, angle, edge length, area) | 🟡 | The status bar shows sizes; no pick-two measure. |
| Section analysis / section view | ❌ | |
| Interference | 🟡 | Recliner only. |
| Mass properties (volume, mass from density, CoG) | ❌ | Volume exists internally (meshVolume). |
| Curvature / zebra / draft analysis | ❌ | Out of scope for furniture. |

## 6. Drawings

| | Maker CAD | Notes |
|---|---|---|
| Base / projected views (front, top, side, iso) | ❌ | One-off scripted side drawing for the recliner only. |
| Section and detail views | ❌ | |
| Dimensions, center marks, hole callouts | ❌ | |
| Title block, sheet sizes, scale | ❌ | |
| Parts list / balloons | ❌ | |
| PDF / DXF / DWG output | 🟡 | Sketch DXF and fab DXF (no annotation); no PDF, no DWG. |

## 7. Sheet metal

| | Maker CAD | Notes |
|---|---|---|
| Sheet-metal rules (thickness, K-factor, bend radius, relief) | ❌ | |
| Flange, hem, bend, unfold / refold | ❌ | |
| Flat pattern with bend lines | ❌ | |
| Laser-ready flat DXF per part | ✅ | Flat plates (no bends): single CUT layer, validated, SendCutSend naming, manifest, zip. |

## 8. File I/O

| | Maker CAD | Notes |
|---|---|---|
| Native project save / open / autosave | ✅ | `.makercad.json` v2 with migration. |
| Version history / named versions (Fusion) | ❌ | |
| STL export | ✅ | Binary, watertight (CSG meshes). |
| STEP export | 🟡 | Faceted AP214 (planar faces only). Spike: OCCT writes true AP242 B-rep. |
| STEP / IGES import | ❌ | `occt-import-js` is a dev-only test reader today. |
| DXF export | ✅ | Sketch R12/R2000 + fab DXF. |
| DXF / DWG import | ❌ | DWG would need a licensed library. |
| SVG / PDF export | ❌ | |
| 3MF / OBJ | ❌ | |
| TCF piece import (`maker-cad.import`) | ✅ | URL, file, drop, postMessage. |

## 9. UX

| | Maker CAD | Notes |
|---|---|---|
| Grouped toolbar (Fusion tabs: Sketch / Solid / Assemble / Inspect / Drawing) | ❌ | One flat toolbar of ~25 controls. It's already crowded. |
| Command search (Fusion S-key, AutoCAD command line) | ❌ | |
| ViewCube / named views / home | ❌ | Orbit + a Fit button; no views. |
| Context (right-click) menu | ❌ | Right-drag pans. |
| Marking menu | ❌ | |
| First-run tutorial / sample walkthrough | ❌ | A "Sample" button only. |
| Shortcuts | 🟡 | V L R C E F, Ctrl-Z/Y/S, arrows. No cheat sheet. |
| Tooltips | 🟡 | Native `title` tooltips on most toolbar items; not consistent. |
| Plain-language errors | 🟡 | Good in the import/extrude paths ("Cut needs to overlap an existing solid…"); others are raw. |
| Browser tree (bodies, sketches, components) | 🟡 | Group tree for imported pieces only. |
| Selection filters, window/crossing select | ❌ | Single pick. |
| Undo everywhere | 🟡 | Sketch, solids and parts edits are undoable; recliner lever, units and view are not (by design). |
| Accessibility / keyboard-only, dark/light | 🟡 | Dark only. |

## Where Maker CAD is ahead

These are worth keeping as differentiators:

- **Shop-ready fabrication export**: per-part validated DXF, STEP and STL, a manifest and a README, which Fusion needs plugins or manual steps for.
- **Typed fractions and inches everywhere.**
- **Direct import of a customer's piece** from the TCF site.
- **Clearance checks across a whole mechanism's travel.**

## Biggest gaps, ranked by value to a furniture maker

1. Solver plus on-canvas dimensions, and profiles from lines and arcs: you can't draw a real part outline today.
2. B-rep features (fillet, chamfer, hole) on a timeline you can edit.
3. Components plus joints plus a BOM, so that a chair is an assembly, not a pile of parts.
4. Drawings (views plus dimensions to PDF) for the shop wall.
5. UX: grouped toolbar, command search and ViewCube, without which the growing tool count becomes unusable.

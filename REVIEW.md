# Maker CAD — a maker's review (Oct 2026)

I measured the app against what I actually need for a shop project: sketch → precise numbers → snap → undo → a file my laser, CNC or slicer will take.

## Before this pass: ranked gaps
1. **No typed numbers. The biggest problem.** You could only drag shapes on a 10 px grid. "Screen pixels" were the units, Y pointed down, and there was no zoom. You couldn't draw a 300 × 19 mm board on purpose.
2. **No export.** No STL, no DXF, nothing left the browser.
3. **One coupled Recline slider.** The back and footrest moved together, which isn't how a Morris chair works. Only the demo sweep was collision-checked.
4. **Recliner detail.** Horizontal back slats rather than Mission vertical slats, no corbels, and the stay's stop tab wasn't really attached.
5. No constraints of any kind.

## What works, and is worth keeping
- Line, rectangle, circle, select/move/delete and undo/redo were simple and quick to use.
- Snapping to grid and endpoints.
- Extrude to box or cylinder, with an orbit 3D view.
- The recliner is a real kinematic model (Morris back pin + rod notches, piano-hinged leaf, folding lid-stays), with an all-pairs OBB clearance check behind it.

## What changed (in priority order)
1. **Typed dimensions everywhere.**
   - The sketch is now in real **mm, +Y up**, with pan (middle/right/Alt-drag), zoom about the cursor, **Fit**, an adaptive grid and a scale bar.
   - While drawing, a HUD at the cursor takes **line L ⇥ ∠**, **rect W ⇥ H** and **circle Ø ⇥ r**. Typing a digit opens it. Enter commits and Esc cancels. Lines chain until Esc.
   - Inputs accept `2in`, `3/4"`, `5cm` and `300/2`.
   - A **properties panel** edits position and size of the selection, plus extrude depth. Each edit is one undo step, and linked solids follow the profile.
   - **Depth** box for extrude. **Units** mm/in toggle.
2. **Real export.**
   - **Export STL**: binary, mm, Z up. Contains the solids, plus the recliner at the current Back/Footrest pose when shown.
   - **Export DXF**: true R12 (LINE / CIRCLE / closed POLYLINE), or R2000 LWPOLYLINE. LWPOLYLINE isn't legal in R12, so it's a separate option.
   - `npm run export:samples` writes `media/sample-sketch.dxf` and `media/recliner.stl` through the same functions the buttons use. The jsdom UI test confirms the in-app STL is byte-identical to the sample.
   - Validation runs in `npm test`, which `npm run check` calls:
     - STL: header count = record count = model triangles, normals finite and unit, bbox in mm.
     - DXF: parsed with **dxf-parser**, entity counts and sizes match the sketch.
3. **Recliner controls split.**
   - **Back** buttons snap to the 15/24/33/42° notches. **Footrest** slider goes from stowed to level.
   - The check now also covers 28 back angles × 51 footrest positions. All 1428 combinations pass, so no UI blocking was needed.
4. **Recliner detail.**
   - Mission slat back: stiles, top and bottom rails, 5 vertical slats with 37.7 mm gaps.
   - A C-bracket **over-centre stop** on the leaf-side link. Its ear bears on the frame-side link when straight and never penetrates it.
   - Upper and lower **corbels** under each arm extension.
   - All of these are in the cut-list and hardware CSVs, which are now generated from the model. They pass the existing ≥3 mm rule unchanged. The minimum clearance is now 3.5 mm.
5. **Basic constraints.** **H**, **V** and **Lock length** on lines, enforced on every edit. STEP was skipped.

## Import from TCF (this pass)
- Spec `docs/import-format.md` + schema + examples; loader (`?import=`, Import button, drop, postMessage); full 3D parts with position/rotation; project v2; piece panel + group tree; props for parts; STL/STEP/fab include them. Edge profiles and joinery are attributes (not rendered / not cut).

## Still missing (ranked)
1. ~~No save/load~~ — done (project JSON + autosave + New).
2. ~~No holes or booleans~~ — through-holes and Cut done (manifold-3d). Still no arcs, fillets, offsets, trims, or polyline (line-chain) profiles, so only rects and circles extrude.
3. **No constraint solver.** Constraints are per-line only; nothing relates one shape to another (coincident, parallel, equal, dimension between shapes).
4. **No DXF import.** STEP export exists but is faceted (planar faces only), not analytic B-rep.
5. **The inch toggle is display-only.** Grid steps stay metric (1/2/5/10 mm …), not 1/16".
6. **The recliner STL is a set of separate watertight boxes and cylinders** that overlap at the joints, not one boolean-unioned shell. Slicers accept it, but it isn't a manufacturing model for the wood parts. The footrest slider can show positions between stowed and level that the real stay only passes through.
7. **The side drawing (`media/recliner-linkage-side.png`) predates rev 4.** It doesn't show the corbels or the stop bracket. The slats sit behind the stile in that view anyway.

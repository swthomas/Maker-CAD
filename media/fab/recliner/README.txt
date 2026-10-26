recliner — fabrication package (Maker CAD)
Generated 2026-10-12T14:23:41 · the Mission recliner at the stowed pose

UNITS AND FILES
  All files are 1:1 in millimetres.
  *.dxf  AutoCAD R12 ASCII, $INSUNITS = 4 (mm), single layer CUT. Outer profile = one closed polyline (or a
         circle), holes = circles or closed polylines. No dimensions, text, title block or construction lines.
         Every DXF was checked: exactly one closed outer loop, all holes inside it, no open or crossing
         segments, no duplicate entities.
  *.step ISO 10303-21 AP214, one solid per file, mm (faceted planar B-rep; round holes are 96-sided).
  *.stl  binary STL, mm, Z up.
  File name = <part>_<material>_<thickness>mm_qty<N>. The DXF is ONE part; cut <N> of it.
  manifest.csv lists every part with qty, material, thickness, process, bounding box and files.

CONTENTS
  metal/       24 distinct parts, 40 pieces (20 flat → laser/waterjet DXF)
  wood/        24 distinct parts, 54 pieces (board DXFs = largest face + through holes)
  hardware/    46 purchased items, 81 pieces (STEP/STL for reference, no DXF)
  upholstery/  3 items (reference meshes)

FOR THE SHOP
  - Flat metal: laser (≤ 12.7 mm) or waterjet. Cut holes at the Ø in the DXF; ream bushing bores to a press
    fit if your process leaves taper. Deburr all edges.
  - Wood parts are listed for the wood shop; joinery (tenons, mortises, grooves) is NOT in the DXFs.

APPROXIMATIONS / CHECK BEFORE CUTTING
  - Flat steel profiles come from the model (src/recliner-parts.ts): the 2D union of the modelled bars, plates and round bosses, with every pin/bolt/shaft hole at its finished size and role. Arcs are written as polylines (72 segments per boss/end, chord error ≈ 0.01 mm on a Ø25 end).
  - Rev 7: every plate is SendCutSend stock A36/A1018 HRP&O — .250" (6.35 mm) for links and plates, .313" (7.95 mm) for the ratchet sector and pawl. The link stack is laid out at 6.35 mm + 3 mm thrust gaps, so no washer change is needed.
  - Holes for screws that are not modelled (e.g. front-post bracket screws, footrest-bracket M6 inserts) are NOT in the DXFs — drill on assembly.
  - Wood DXFs are the largest face of each board with through bores only; tenons, mortises, grooves and arm notches are not in them (see media/recliner-cut-list.csv for joinery).
  - Weldment round stock and “(weldment, reference)” files are 3D only; purchased hardware (pins, bolts, shaft, tube, gas spring) is listed in manifest.csv with STEP/STL for reference, never as DXF.
  - Parts were taken at the stowed (upright) pose; mirrored left/right parts share one file with qty 2 unless they differ.

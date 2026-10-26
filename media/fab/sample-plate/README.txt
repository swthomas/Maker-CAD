sample-plate — fabrication package (Maker CAD)
Generated 2026-10-12T14:23:41 · sketch bodies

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
  metal/       1 distinct parts, 1 pieces (1 flat → laser/waterjet DXF)
  wood/        1 distinct parts, 1 pieces (board DXFs = largest face + through holes)

FOR THE SHOP
  - Flat metal: laser (≤ 12.7 mm) or waterjet. Cut holes at the Ø in the DXF; ream bushing bores to a press
    fit if your process leaves taper. Deburr all edges.
  - Wood parts are listed for the wood shop; joinery (tenons, mortises, grooves) is NOT in the DXFs.

# Dimensional audit (Gauge's specs 1–9)

Generated Oct 19, 2026, 4:43 PM MDT by `npm run dim:audit` (scripts/dim-audit.mts). The pieces are imported through the real reader and SketchDoc. Each one is dumped as `window.__makerCadDump()` and `npm run dump` do (bboxes from the exact analytic geometry, `parts3d.exactPartBox`), then compared with truth computed here from the JSON after its bindings (box corners, cylinder discs, curved profiles sampled densely from their exact arcs). The display meshes (`parts3d.viewGeometry`) must also reach every exact extreme. Tolerances: ±0.5 mm and ±0.1°; curved parts' bboxes and the dump's overall mm to ±0.002 mm. Overall shown to 1 mm and 1/16 in.

**Side:** *maker-cad* means Maker CAD draws or shows something other than the JSON. *json* means the JSON is internally inconsistent; forward those to Bench.

| piece | parts | checks | Maker CAD-side | JSON-side | result |
|---|---|---|---|---|---|
| qa-sofa (fresh) | 56 | 1016 | 0 | 40 | PASS (Maker CAD) |
| sofa qa-sofa (Gauge r4 copy: arched crest rail) | 54 | 816 | 0 | 0 | PASS (Maker CAD) |
| sofa r2 (image-to-cad, 38 parts) | 38 | 530 | 0 | 2 | PASS (Maker CAD) |
| rb1 metal-throughout table | 17 | 360 | 0 | 9 | PASS (Maker CAD) |
| cherry-copper dresser | 32 | 570 | 0 | 7 | PASS (Maker CAD) |
| example-1b-coffee-rounded | 14 | 320 | 0 | 5 | PASS (Maker CAD) |
| qa-bed-walnut (live) | 43 | 667 | 0 | 21 | PASS (Maker CAD) |
| qa-rb1-table (live) | 17 | 360 | 0 | 9 | PASS (Maker CAD) |
| qa-rb1-table (Bench re-export: shop copper bar) | 14 | 317 | 0 | 0 | PASS (Maker CAD) |
| qa-bed (Bench r17, the far-plane repro) | 117 | 1487 | 0 | 73 | PASS (Maker CAD) |
| example-1b-chair | 19 | 384 | 0 | 10 | PASS (Maker CAD) |
| example-1b-table-stone | 14 | 307 | 0 | 5 | PASS (Maker CAD) |
| example-1b-table-stone-accent | 14 | 320 | 0 | 5 | PASS (Maker CAD) |

## Fix log (live on the dev server at 127.0.0.1:5173, times MDT)

- 00:09 · adaptive tessellation: rings, arcs, top-rounded and rounded-rect corners, cylinders and fillets (src/tess.ts arcSegments), chord error ≤ 0.2 mm (was a fixed 64 / 32 / 8 segments; a Ø1200 ring had 0.72 mm error).
- 00:09 · declared edge profiles drawn exactly in the viewport (box chamfers, roundovers and breaks on the named edges; cylinder end chamfers) by CSG. They used to be “attributes (not rendered)”. The generic 4 mm / 20 mm looks round-over is off by default (?bevel=look restores it), so undeclared edges are sharp as the JSON says. This also removes the cream deck strip under the r2 cushion.
- 01:17 · round 4: extrusion cap-edge profiles (roundover / chamfer on named top / bottom edges) drawn as real geometry (parts3d extrusionWithEdges) and measured here (inset and drop on every named side); rb1 top 3 mm roundover = 3.000 / 3.000.
- 01:17 · round 4: export passes unknown top-level fields (axes, …) through verbatim and writes unedited parts, piece header and overall back as they came in (inline outer / holes byte-exact); only edited parts are regenerated. The round-trip check is a deep-equal of the whole JSON.
- 01:17 · round 4: typed values and spinner / arrow increments apply exactly (2438 + 100 = 2538); nothing snaps to parameterMeta.step (the snap option is dormant: no control uses it). Checked here (9 edit: typed value exact; overall within 0.5 mm) and in scripts/test-param-exact.ts.
- 01:33 · real tab: the viewport mesh of the rb1 top is the CSG build with the 3 mm roundover (snap meta.drawn, measured on the scene geometry: inset 3.000 / drop 3.000 on all four sides). It is enclosed by the 3 mm top bands (full 51 mm height, no edge profile), so the edge customers see is square: JSON-side, “4 edge profiles visible”.
- 01:33 · each tab keeps its own document (sessionStorage autosave; the shared localStorage copy is read only by a fresh tab). A reload of the snapshot tab used to restore whichever tab wrote last. Snapshot --import always loads (no “same path” skip), checks the path exists and sends files outside the root inline.
- 01:50 · round 5: an edit recomputes each board-feet BOM line from its own rows (fromCutList / slot), not the cut list total into every line; revision createdAt is UTC with Z; parameter fields show the stored precision (≤ 3 decimals) and Enter on the shown text changes nothing; the export keeps the source key order, indent, EOL and trailing newline (9 round trip bytes); viewport material kind = JSON material kind (6 viewport material).
- 00:09 · npm run dump -- <file> (src/dimDump.ts), with partToCutRow; overall W × D × H in the piece panel in mm and in to 1/16. About 00:20 · window.__makerCadDump() in the page.
- About 00:20 · ortho presets (checked with a real-tab front ortho snap, media-dev/snaps/r2-front-ortho.png): Front / Side / Top ortho commands, the Ortho / perspective toggle, and ?view=front|side|top&ortho=1 (fitted to the model's box along the axis).
- 00:36 · inline outlines are checked against profile.shape by geometry (symmetric Hausdorff ≤ 0.5 mm), not point counts. The shape is the source of truth. docs/import-format.md § Tessellation.
- 00:45 · inspector sizes and measure readings show inches (to 1/16) next to mm.
- 03:01 · round 7: one shared length field (src/lengthField.ts) for the parameter panel, inspector, sketch properties, dimension box, tool options and toolbar depth: stored precision (≤ 3 dp mm / 4 in), the unit it shows remembered, open boxes redrawn on a unit switch, Enter on the shown text a no-op, a typed value equal to the stored one redrawn canonically; parameter min / max enforced (nothing stored, range shown).
- 03:07 · copper identity: warm metals with a dark slot hex (rb1 brown-patina copper) get a stronger studio reflection in the default view; waxed aged-copper roughness 0.32; patina isotropic and lower contrast (no grain streaks).
- Bench r5: cutList[].shoulderLengthMm / tenonAllowanceMm read, shown, carried by edits and audited (8d matches the part to the shoulder length, 8e checks cut = shoulder + tenons); tcf.parts[id].tenonEndOf parts have no row (8a / 8b); wrapped edges: a quarter-ring band corner eases its outer arc only (inner arc flush, ends butt the strips); the covered-edge check skips points in a ring band's hole.
- 15:46 request · Gauge r18: camera near / far follow the scene bounds before every render (src/clipPlanes.ts): perspective far = the bounds' far side + margin, near = their near side − margin, floored at far / 20000 and 2 % of the target distance; ortho encloses the bounds. The fixed 5 … 8000 mm frustum dropped 36 of the r17 bed's 117 parts (head stile at 8.16 m) from Gauge's fitted camera. scripts/test-clip-planes.mts.
- 16:26 request · Gauge r18b: near never passes the nearest geometry in view (a lower bound over the part boxes that do not hold the eye); for precision it wants ≥ 5 mm, ≥ far / 1000 and ≥ 2 % of the target distance, capped by that geometry (0.9 × its distance); hard floor 1 mm. Gauge's poses: rb1 eye inside (target 1 mm ahead) near 460 (was 0.09), bed 160 mm from the foot with the target 40 m behind near 194 (was 800). Buried part edge lines (inside another part's solid) are not drawn: the rb1 sleeve-corner dots. scripts/test-clip-planes.mts, test-buried-edges.mts, clip-regress.mts (real tab).

## Hooks for Gauge

- `window.__makerCadDump()` (read-only): `{ schema, source, title, category, pieceType, partCount, parts[{ id, name, kind, bbox{min,max,size,center}, rotationDeg, quaternion, materialId, material{name,kind,species,finish,vendor,hex,look}, cutRow }], overall{ mm, in, text, worldBox }, cutRows[{ id, label, qty, parts, mm, in }], partToCutRow }`. Boxes come from the live meshes (instance matrices included).
- `npm run dump -- <file> [--out f.json]`: the same object from node (reader + SketchDoc + parts3d.viewGeometry, the viewport's builder).
- Ortho: `http://127.0.0.1:5173/?import=<url>&view=front&ortho=1` (also `side`, `top`). Commands: Front ortho, Side ortho, Top ortho, Ortho / perspective.
- `npm run snap -- --import <file> --eye x,y,z --target x,y,z --fov deg`: a real-tab snap from an explicit (fitted) camera; meta.camera carries near / far.
- measure_json.py `ext()` ignores part rotation. For rotated parts (the r2 sofa's back is raked −11°), compare with the rotated box from the dump.

## qa-sofa (fresh)

`/workspace/maker-cad/media-dev/qa/qa-sofa.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 57 | 0 |
| 2 bbox | 56 | 0 |
| 2 rotation | 56 | 0 |
| 2 literal = bind | 320 | 0 |
| 2 display extremes | 1 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 3 overall = title | 1 | 0 |
| 3 heights = parameters | 2 | 0 |
| 4 edge profiles | 40 | 0 |
| 4 profile chord | 1 | 0 |
| 4 profile | 3 | 0 |
| 5 slats | 3 | 0 |
| 6 materials | 56 | 0 |
| 6 viewport material | 56 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 56 | 0 |
| 8c identical parts per row | 15 | 0 |
| 8d row dims = parts | 69 | 40 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 76 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 56 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 15 | 0 |
| 9 edit: export = meshes | 56 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| cl-post ← post-fl | L × W × T | part 582 × 76 × 76 | row 605 × 76 × 76 | 23 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-post ← post-fr | L × W × T | part 582 × 76 × 76 | row 605 × 76 × 76 | 23 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail ← rail-front | L × W × T | part 2210 × 125 × 45 | row 2286 × 125 × 45 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail ← rail-back | L × W × T | part 2210 × 125 × 45 | row 2286 × 125 × 45 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail-2 ← rail-left | L × W × T | part 1016 × 125 × 45 | row 1092 × 125 × 45 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail-2 ← rail-right | L × W × T | part 1016 × 125 × 45 | row 1092 × 125 × 45 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm ← arm-left | L × W × T | part 1092 × 76 × 38 | row 1130 × 76 × 38 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm ← arm-right | L × W × T | part 1092 × 76 × 38 | row 1130 × 76 × 38 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-1 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-2 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-3 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-4 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-5 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-6 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-7 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-8 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-9 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-left-10 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-1 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-2 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-3 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-4 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-5 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-6 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-7 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-8 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-9 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-arm-slat-left ← arm-slat-right-10 | L × W × T | part 253 × 50 × 16 | row 303 × 50 × 16 | 50 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-crest-rail ← crest-rail | L × W × T | part 2210 × 175 × 38 | row 2286 × 175 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-rail-low ← back-rail-low | L × W × T | part 2210 × 64 × 38 | row 2286 × 64 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-stile ← back-stile-left | L × W × T | part 227 × 45 × 38 | row 273 × 45 × 38 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-stile ← back-stile-right | L × W × T | part 227 × 45 × 38 | row 273 × 45 × 38 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-1 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-2 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-3 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-4 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-5 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-6 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-7 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-slat ← back-slat-8 | L × W × T | part 227 × 50 × 16 | row 273 × 50 × 16 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- crest-rail: top-rounded drawn with 55 boundary edges, max chord error 0.019 mm
- slats arm-slat-left: 10 along z, pitch 96.9 mm
- slats arm-slat-right: 10 along z, pitch 96.9 mm
- slats back-slat: 8 along x, pitch 89 mm
- edit width +100: 56 parts changed (56 bound to it); overall width 2362 → 2462

## sofa qa-sofa (Gauge r4 copy: arched crest rail)

`/workspace/maker-cad/scripts/fixtures/design-json/gauge-r11/qa-sofa-crest-arch.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 55 | 0 |
| 2 bbox | 54 | 0 |
| 2 rotation | 54 | 0 |
| 2 literal = bind | 182 | 0 |
| 2 display extremes | 1 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 3 overall = title | 3 | 0 |
| 4 profile chord | 1 | 0 |
| 4 profile | 3 | 0 |
| 5 slats | 6 | 0 |
| 6 materials | 54 | 0 |
| 6 viewport material | 54 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 54 | 0 |
| 8c identical parts per row | 17 | 0 |
| 8d row dims = parts | 69 | 0 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 64 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 53 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 17 | 0 |
| 9 edit: export = meshes | 54 | 0 |

- crest-rail: top-rounded drawn with 55 boundary edges, max chord error 0.019 mm
- slats arm-slat-1-row: 9 along z, pitch 105.5 mm
- slats arm-slat-2-row: 9 along z, pitch 105.5 mm
- slats back-slat-row: 8 along x, pitch 80.4 mm
- edit width +100: 53 parts changed (53 bound to it); overall width 2368 → 2468

## sofa r2 (image-to-cad, 38 parts)

`/workspace/maker-cad/media-dev/qa/sofa-r2.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 39 | 0 |
| 2 bbox | 38 | 0 |
| 2 rotation | 38 | 0 |
| 2 literal = bind | 82 | 0 |
| 2 display extremes | 1 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 1 |
| 3 overall = title | 3 | 0 |
| 4 profile chord | 1 | 0 |
| 4 profile | 3 | 0 |
| 5 slats | 4 | 0 |
| 6 materials | 38 | 0 |
| 6 viewport material | 38 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 38 | 0 |
| 8c identical parts per row | 13 | 1 |
| 8d row dims = parts | 49 | 0 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 46 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 27 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 13 | 0 |
| 9 edit: export = meshes | 38 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| (overall) | parameter depth | 930 | parts 992.4 | 62.4 | json |  |
| cl-back-rail-low-10 | grouping | back-rail-low crest | 2 different part signatures (size / material / profile / edges / joinery / grain) |  | json | Lower back rail (behind the cushion) ×2 |

- crest: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- stile-l: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- stile-r: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- back-slats-1: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- back-slats-2: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- back-slats-3: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- back-slats-4: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- back-slats-5: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- back-slats-6: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- stone-panel-l: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- stone-panel-r: rotated {"x":-11,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- cushion: rounded-rect drawn with 112 boundary edges, max chord error 0.019 mm
- slats arm-slats-l: 6 along z, pitch 107.1 mm
- slats arm-slats-r: 6 along z, pitch 107.1 mm
- slats back-slats: 6 along x, pitch 88 mm
- edit width +100: 27 parts changed (27 bound to it); overall width 2362 → 2462

## rb1 metal-throughout table

`/workspace/maker-cad/media-dev/qa/table-metal-throughout.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 18 | 0 |
| 2 bbox | 17 | 0 |
| 2 rotation | 17 | 0 |
| 2 literal = bind | 89 | 0 |
| 2 display extremes | 1 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 4 leg tapers | 1 | 1 |
| 4 profile chord | 5 | 0 |
| 4 profile | 3 | 0 |
| 4 edge profiles | 24 | 0 |
| 4 edge profiles visible | 4 | 4 |
| 5 overhang / insets | 4 | 0 |
| 6 materials | 17 | 0 |
| 6 viewport material | 17 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 17 | 0 |
| 8c identical parts per row | 8 | 0 |
| 8d row dims = parts | 25 | 4 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 30 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 17 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 8 | 0 |
| 9 edit: export = meshes | 17 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| leg-fl leg-fr leg-bl leg-br | taper | title / construction says tapered | cylinder parts, straight (no taper in the part data) |  | json |  |
| top | edge roundover right | 3 on top | enclosed by top-band-right (no edge profile) |  | json | the right edge customers see is top-band-right's square corner; declare the roundover on top-band-right, or drop it from top |
| top | edge roundover left | 3 on top | enclosed by top-band-left (no edge profile) |  | json | the left edge customers see is top-band-left's square corner; declare the roundover on top-band-left, or drop it from top |
| top | edge roundover front | 3 on top | enclosed by top-band-front (no edge profile) |  | json | the front edge customers see is top-band-front's square corner; declare the roundover on top-band-front, or drop it from top |
| top | edge roundover back | 3 on top | enclosed by top-band-back (no edge profile) |  | json | the back edge customers see is top-band-back's square corner; declare the roundover on top-band-back, or drop it from top |
| cl-apron ← apron-front | L × W × T | part 2274 × 89 × 22 | row 2312 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron ← apron-back | L × W × T | part 2274 × 89 × 22 | row 2312 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-left | L × W × T | part 903 × 89 × 22 | row 941 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-right | L × W × T | part 903 × 89 × 22 | row 941 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- top: rotated {"x":90,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- top: rounded-rect drawn with 144 boundary edges, max chord error 0.019 mm
- top: extrusion edge profiles measured on the drawn mesh: edge roundover right (cap z-) inset = 3.000; edge roundover right (cap z-) drop = 3.000; edge roundover left (cap z-) inset = 3.000; edge roundover left (cap z-) drop = 3.000; edge roundover front (cap z-) inset = 3.000; edge roundover front (cap z-) drop = 3.000; edge roundover back (cap z-) inset = 3.000; edge roundover back (cap z-) drop = 3.000
- top overhang over the legs (drawn): left 47, right 47, front 47, back 47 mm
- edit width +100: 17 parts changed (17 bound to it); overall width 2438 → 2538

## cherry-copper dresser

`/workspace/maker-cad/media-dev/qa/dresser-cherry-copper.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 33 | 0 |
| 2 bbox | 32 | 0 |
| 2 rotation | 32 | 0 |
| 2 literal = bind | 150 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 1 |
| 3 overall = title | 1 | 0 |
| 4 edge profiles | 36 | 0 |
| 6 materials | 32 | 0 |
| 6 viewport material | 32 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 32 | 0 |
| 8c identical parts per row | 10 | 1 |
| 8d row dims = parts | 42 | 5 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 46 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 29 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 10 | 0 |
| 9 edit: export = meshes | 32 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| (overall) | parameter depth | 508 | parts 510 | 2 | json |  |
| cl-leg ← leg-fl | L × W × T | part 150 × 57 × 57 | row 162 × 57 × 57 | 12 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-leg ← leg-fr | L × W × T | part 150 × 57 × 57 | row 162 × 57 × 57 | 12 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-leg ← leg-bl | L × W × T | part 150 × 57 × 57 | row 162 × 57 × 57 | 12 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-leg ← leg-br | L × W × T | part 150 × 57 × 57 | row 162 × 57 × 57 | 12 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-case-bottom ← case-bottom | L × W × T | part 1466 × 488 × 19 | row 1602 × 488 × 19 | 136 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-mullion | grouping | mullion-1 mullion-2 mullion-3 | 2 different part signatures (size / material / profile / edges / joinery / grain) |  | json | Centre partition 1 ×3 |

- top overhang over the legs (drawn): left 10, right 10, front 10, back 10 mm
- edit width +100: 29 parts changed (29 bound to it); overall width 1524 → 1624

## example-1b-coffee-rounded

`/workspace/maker-cad/media-dev/qa/example-1b-coffee-rounded.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 15 | 0 |
| 2 bbox | 14 | 0 |
| 2 rotation | 14 | 0 |
| 2 literal = bind | 78 | 0 |
| 2 display extremes | 2 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 4 leg tapers | 1 | 1 |
| 4 profile chord | 2 | 0 |
| 4 profile | 6 | 0 |
| 4 edge profiles | 32 | 0 |
| 5 overhang / insets | 4 | 0 |
| 6 materials | 14 | 0 |
| 6 viewport material | 14 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 14 | 0 |
| 8c identical parts per row | 7 | 0 |
| 8d row dims = parts | 21 | 4 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 26 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 14 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 7 | 0 |
| 9 edit: export = meshes | 14 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| leg-fl leg-fr leg-bl leg-br | taper | title / construction says tapered | box parts, straight (no taper in the part data) |  | json |  |
| cl-apron ← apron-front | L × W × T | part 1043 × 102 × 38 | row 1089 × 102 × 38 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron ← apron-back | L × W × T | part 1043 × 102 × 38 | row 1089 × 102 × 38 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-left | L × W × T | part 434 × 102 × 38 | row 480 × 102 × 38 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-right | L × W × T | part 434 × 102 × 38 | row 480 × 102 × 38 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- top: rotated {"x":90,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- top-stone: rotated {"x":90,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- top: rounded-rect drawn with 144 boundary edges, max chord error 0.019 mm
- top-stone: rounded-rect drawn with 144 boundary edges, max chord error 0.019 mm
- top overhang over the legs (drawn): left 50, right 50, front 50, back 50 mm
- edit width +100: 14 parts changed (14 bound to it); overall width 1219 → 1319

## qa-bed-walnut (live)

`/workspace/maker-cad/media-dev/qa/qa-bed-walnut-live.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 44 | 0 |
| 2 bbox | 43 | 0 |
| 2 rotation | 43 | 0 |
| 2 literal = bind | 205 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 2 |
| 4 edge profiles | 38 | 0 |
| 5 slats | 4 | 0 |
| 6 materials | 43 | 0 |
| 6 viewport material | 43 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 43 | 0 |
| 8c identical parts per row | 18 | 0 |
| 8d row dims = parts | 61 | 19 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 63 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| (overall) | parameter width | 1930 | parts 2123 | 193 | json |  |
| (overall) | parameter depth | 2032 | parts 2225 | 193 | json |  |
| cl-post-hl ← post-hl | L × W × T | part 1018 × 76 × 76 | row 1090 × 76 × 76 | 72 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-post-hl ← post-hr | L × W × T | part 1018 × 76 × 76 | row 1090 × 76 × 76 | 72 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-post ← post-fl | L × W × T | part 500 × 76 × 76 | row 534 × 76 × 76 | 34 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-post ← post-fr | L × W × T | part 500 × 76 × 76 | row 534 × 76 × 76 | 34 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-1 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-2 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-3 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-4 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-5 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-6 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-7 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-8 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-9 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-10 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-11 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-12 | L × W × T | part 1955 × 75 × 19 | row 2001 × 75 × 19 | 46 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-head-rail-low ← head-rail-low | L × W × T | part 1955 × 102 × 38 | row 2031 × 102 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-foot-rail-low ← foot-rail-low | L × W × T | part 1955 × 100 × 32 | row 2031 × 100 × 32 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-foot-rail-low ← foot-rail-top | L × W × T | part 1955 × 100 × 32 | row 2031 × 100 × 32 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- leg-hl: rotated {"x":4,"y":0,"z":-4} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-hr: rotated {"x":4,"y":0,"z":4} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-fl: rotated {"x":-4,"y":0,"z":-4} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-fr: rotated {"x":-4,"y":0,"z":4} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- slats cleat-left: 1 along x, pitch — mm
- slats cleat-right: 1 along x, pitch — mm
- slats slat: 12 along z, pitch 166.9 mm
- edit: width +100 refused: Mattress width must be between 970 and 2000 mm (range 970–2000); nothing changed

## qa-rb1-table (live)

`/workspace/maker-cad/media-dev/qa/qa-rb1-table-live.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 18 | 0 |
| 2 bbox | 17 | 0 |
| 2 rotation | 17 | 0 |
| 2 literal = bind | 89 | 0 |
| 2 display extremes | 1 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 4 leg tapers | 1 | 1 |
| 4 profile chord | 5 | 0 |
| 4 profile | 3 | 0 |
| 4 edge profiles | 24 | 0 |
| 4 edge profiles visible | 4 | 4 |
| 5 overhang / insets | 4 | 0 |
| 6 materials | 17 | 0 |
| 6 viewport material | 17 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 17 | 0 |
| 8c identical parts per row | 8 | 0 |
| 8d row dims = parts | 25 | 4 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 30 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 17 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 8 | 0 |
| 9 edit: export = meshes | 17 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| leg-fl leg-fr leg-bl leg-br | taper | title / construction says tapered | cylinder parts, straight (no taper in the part data) |  | json |  |
| top | edge roundover right | 3 on top | enclosed by top-band-right (no edge profile) |  | json | the right edge customers see is top-band-right's square corner; declare the roundover on top-band-right, or drop it from top |
| top | edge roundover left | 3 on top | enclosed by top-band-left (no edge profile) |  | json | the left edge customers see is top-band-left's square corner; declare the roundover on top-band-left, or drop it from top |
| top | edge roundover front | 3 on top | enclosed by top-band-front (no edge profile) |  | json | the front edge customers see is top-band-front's square corner; declare the roundover on top-band-front, or drop it from top |
| top | edge roundover back | 3 on top | enclosed by top-band-back (no edge profile) |  | json | the back edge customers see is top-band-back's square corner; declare the roundover on top-band-back, or drop it from top |
| cl-apron ← apron-front | L × W × T | part 2274 × 89 × 22 | row 2312 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron ← apron-back | L × W × T | part 2274 × 89 × 22 | row 2312 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-left | L × W × T | part 903 × 89 × 22 | row 941 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-right | L × W × T | part 903 × 89 × 22 | row 941 × 89 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- top: rotated {"x":90,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- top: rounded-rect drawn with 144 boundary edges, max chord error 0.019 mm
- top: extrusion edge profiles measured on the drawn mesh: edge roundover right (cap z-) inset = 3.000; edge roundover right (cap z-) drop = 3.000; edge roundover left (cap z-) inset = 3.000; edge roundover left (cap z-) drop = 3.000; edge roundover front (cap z-) inset = 3.000; edge roundover front (cap z-) drop = 3.000; edge roundover back (cap z-) inset = 3.000; edge roundover back (cap z-) drop = 3.000
- top overhang over the legs (drawn): left 47, right 47, front 47, back 47 mm
- edit width +100: 17 parts changed (17 bound to it); overall width 2438 → 2538

## qa-rb1-table (Bench re-export: shop copper bar)

`/workspace/maker-cad/scripts/fixtures/design-json/gauge-r18/qa-rb1-table.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 15 | 0 |
| 2 bbox | 14 | 0 |
| 2 rotation | 14 | 0 |
| 2 literal = bind | 49 | 0 |
| 2 display extremes | 2 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 3 overall = title | 3 | 0 |
| 4 profile chord | 2 | 0 |
| 4 profile | 6 | 0 |
| 4 edge profiles | 56 | 0 |
| 4 edge profiles visible | 4 | 0 |
| 6 materials | 14 | 0 |
| 6 viewport material | 14 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 14 | 0 |
| 8c identical parts per row | 10 | 0 |
| 8d row dims = parts | 24 | 0 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 17 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 14 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 10 | 0 |
| 9 edit: export = meshes | 14 | 0 |

- top: rotated {"x":90,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- top-band: rotated {"x":90,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- top: rounded-rect drawn with 144 boundary edges, max chord error 0.019 mm
- top-band: rounded-rect drawn with 288 boundary edges, max chord error 0.020 mm
- top-band: extrusion edge profiles measured on the drawn mesh: edge roundover right (cap z-) inset = 1.500; edge roundover right (cap z-) drop = 1.500; edge roundover left (cap z-) inset = 1.500; edge roundover left (cap z-) drop = 1.500; edge roundover front (cap z-) inset = 1.500; edge roundover front (cap z-) drop = 1.500; edge roundover back (cap z-) inset = 1.500; edge roundover back (cap z-) drop = 1.500
- top overhang over the legs (drawn): left 47, right 47, front 44, back 44 mm
- edit width +100: 14 parts changed (14 bound to it); overall width 2438 → 2538

## qa-bed (Bench r17, the far-plane repro)

`/workspace/maker-cad/scripts/fixtures/design-json/gauge-r18/qa-bed.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 118 | 0 |
| 2 bbox | 117 | 0 |
| 2 rotation | 117 | 0 |
| 2 literal = bind | 241 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 3 overall = title | 3 | 0 |
| 6 materials | 117 | 0 |
| 6 viewport material | 117 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 1 |
| 8b one row per part | 117 | 68 |
| 8c identical parts per row | 36 | 0 |
| 8e cut length = shoulder + tenons | 12 | 0 |
| 8d row dims = parts | 85 | 4 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 120 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 113 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 36 | 0 |
| 9 edit: export = meshes | 117 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| (cut list) | Σ qty | 117 parts | 49 pieces in 36 rows | -68 | json | Bench rows (shown as given) |
| leg-foot-l-top-cap-2 | rows | 1 | none | -1 | json |  |
| leg-foot-l-top-cap-3 | rows | 1 | none | -1 | json |  |
| leg-foot-l-top-cap-4 | rows | 1 | none | -1 | json |  |
| leg-foot-l-top-cap-5 | rows | 1 | none | -1 | json |  |
| leg-foot-l-foot-cap-1 | rows | 1 | none | -1 | json |  |
| leg-foot-l-foot-cap-2 | rows | 1 | none | -1 | json |  |
| leg-foot-l-foot-cap-3 | rows | 1 | none | -1 | json |  |
| leg-foot-l-foot-cap-4 | rows | 1 | none | -1 | json |  |
| leg-foot-l-foot-cap-5 | rows | 1 | none | -1 | json |  |
| leg-foot-l-face-xo | rows | 1 | none | -1 | json |  |
| leg-foot-l-face-xi | rows | 1 | none | -1 | json |  |
| leg-foot-l-face-zi | rows | 1 | none | -1 | json |  |
| leg-foot-l-face-zo | rows | 1 | none | -1 | json |  |
| leg-foot-l-core-xo-zi | rows | 1 | none | -1 | json |  |
| leg-foot-l-core-xo-zo | rows | 1 | none | -1 | json |  |
| leg-foot-l-core-xi-zi | rows | 1 | none | -1 | json |  |
| leg-foot-l-core-xi-zo | rows | 1 | none | -1 | json |  |
| leg-foot-r-top-cap-2 | rows | 1 | none | -1 | json |  |
| leg-foot-r-top-cap-3 | rows | 1 | none | -1 | json |  |
| leg-foot-r-top-cap-4 | rows | 1 | none | -1 | json |  |
| leg-foot-r-top-cap-5 | rows | 1 | none | -1 | json |  |
| leg-foot-r-foot-cap-1 | rows | 1 | none | -1 | json |  |
| leg-foot-r-foot-cap-2 | rows | 1 | none | -1 | json |  |
| leg-foot-r-foot-cap-3 | rows | 1 | none | -1 | json |  |
| leg-foot-r-foot-cap-4 | rows | 1 | none | -1 | json |  |
| leg-foot-r-foot-cap-5 | rows | 1 | none | -1 | json |  |
| leg-foot-r-face-xi | rows | 1 | none | -1 | json |  |
| leg-foot-r-face-xo | rows | 1 | none | -1 | json |  |
| leg-foot-r-face-zi | rows | 1 | none | -1 | json |  |
| leg-foot-r-face-zo | rows | 1 | none | -1 | json |  |
| leg-foot-r-core-xi-zi | rows | 1 | none | -1 | json |  |
| leg-foot-r-core-xi-zo | rows | 1 | none | -1 | json |  |
| leg-foot-r-core-xo-zi | rows | 1 | none | -1 | json |  |
| leg-foot-r-core-xo-zo | rows | 1 | none | -1 | json |  |
| leg-head-l-top-cap-2 | rows | 1 | none | -1 | json |  |
| leg-head-l-top-cap-3 | rows | 1 | none | -1 | json |  |
| leg-head-l-top-cap-4 | rows | 1 | none | -1 | json |  |
| leg-head-l-top-cap-5 | rows | 1 | none | -1 | json |  |
| leg-head-l-foot-cap-1 | rows | 1 | none | -1 | json |  |
| leg-head-l-foot-cap-2 | rows | 1 | none | -1 | json |  |
| leg-head-l-foot-cap-3 | rows | 1 | none | -1 | json |  |
| leg-head-l-foot-cap-4 | rows | 1 | none | -1 | json |  |
| leg-head-l-foot-cap-5 | rows | 1 | none | -1 | json |  |
| leg-head-l-face-xo | rows | 1 | none | -1 | json |  |
| leg-head-l-face-xi | rows | 1 | none | -1 | json |  |
| leg-head-l-face-zo | rows | 1 | none | -1 | json |  |
| leg-head-l-face-zi | rows | 1 | none | -1 | json |  |
| leg-head-l-core-xo-zo | rows | 1 | none | -1 | json |  |
| leg-head-l-core-xo-zi | rows | 1 | none | -1 | json |  |
| leg-head-l-core-xi-zo | rows | 1 | none | -1 | json |  |
| leg-head-l-core-xi-zi | rows | 1 | none | -1 | json |  |
| leg-head-r-top-cap-2 | rows | 1 | none | -1 | json |  |
| leg-head-r-top-cap-3 | rows | 1 | none | -1 | json |  |
| leg-head-r-top-cap-4 | rows | 1 | none | -1 | json |  |
| leg-head-r-top-cap-5 | rows | 1 | none | -1 | json |  |
| leg-head-r-foot-cap-1 | rows | 1 | none | -1 | json |  |
| leg-head-r-foot-cap-2 | rows | 1 | none | -1 | json |  |
| leg-head-r-foot-cap-3 | rows | 1 | none | -1 | json |  |
| leg-head-r-foot-cap-4 | rows | 1 | none | -1 | json |  |
| leg-head-r-foot-cap-5 | rows | 1 | none | -1 | json |  |
| leg-head-r-face-xi | rows | 1 | none | -1 | json |  |
| leg-head-r-face-xo | rows | 1 | none | -1 | json |  |
| leg-head-r-face-zo | rows | 1 | none | -1 | json |  |
| leg-head-r-face-zi | rows | 1 | none | -1 | json |  |
| leg-head-r-core-xi-zo | rows | 1 | none | -1 | json |  |
| leg-head-r-core-xi-zi | rows | 1 | none | -1 | json |  |
| leg-head-r-core-xo-zo | rows | 1 | none | -1 | json |  |
| leg-head-r-core-xo-zi | rows | 1 | none | -1 | json |  |
| cl-leg-foot-32 ← leg-foot-l | L × W × T | part 72.5 × 72.5 × 2 | row 228 × 94 × 94 (shoulder 216) | 143.5 | json | Bench row |
| cl-leg-foot-32 ← leg-foot-r | L × W × T | part 72.5 × 72.5 × 2 | row 228 × 94 × 94 (shoulder 216) | 143.5 | json | Bench row |
| cl-leg-head-33 ← leg-head-l | L × W × T | part 72.5 × 72.5 × 2 | row 247 × 94 × 94 (shoulder 216) | 143.5 | json | Bench row |
| cl-leg-head-33 ← leg-head-r | L × W × T | part 72.5 × 72.5 × 2 | row 247 × 94 × 94 (shoulder 216) | 143.5 | json | Bench row |

- side-lower-rail-l: rotated {"x":0,"y":90,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- side-lower-rail-r: rotated {"x":0,"y":90,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-face-xo: rotated {"x":90,"y":84.973032,"z":-90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-face-xi: rotated {"x":-90,"y":-76.966644,"z":-90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-face-zi: rotated {"x":-13.033356,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-face-zo: rotated {"x":174.973032,"y":0,"z":-180} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-core-xo-zi: rotated {"x":-103.033356,"y":4.898106,"z":159.753059} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-core-xo-zo: rotated {"x":-95.026968,"y":5.00773,"z":135.219963} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-core-xi-zi: rotated {"x":-103.033356,"y":12.708644,"z":136.457617} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-l-core-xi-zo: rotated {"x":-95.026968,"y":12.984926,"z":111.379234} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-face-xi: rotated {"x":-90,"y":76.966644,"z":90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-face-xo: rotated {"x":90,"y":-84.973032,"z":90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-face-zi: rotated {"x":-13.033356,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-face-zo: rotated {"x":174.973032,"y":0,"z":-180} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-core-xi-zi: rotated {"x":-103.033356,"y":-12.708644,"z":-136.457617} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-core-xi-zo: rotated {"x":-95.026968,"y":-12.984926,"z":-111.379234} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-core-xo-zi: rotated {"x":-103.033356,"y":-4.898106,"z":-159.753059} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-foot-r-core-xo-zo: rotated {"x":-95.026968,"y":-5.00773,"z":-135.219963} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-face-xo: rotated {"x":90,"y":84.973032,"z":-90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-face-xi: rotated {"x":-90,"y":-76.966644,"z":-90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-face-zo: rotated {"x":5.026968,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-face-zi: rotated {"x":-166.966644,"y":0,"z":180} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-core-xo-zo: rotated {"x":-84.973032,"y":5.00773,"z":44.780037} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-core-xo-zi: rotated {"x":-76.966644,"y":4.898106,"z":20.246941} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-core-xi-zo: rotated {"x":-84.973032,"y":12.984926,"z":68.620766} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-l-core-xi-zi: rotated {"x":-76.966644,"y":12.708644,"z":43.542383} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-face-xi: rotated {"x":-90,"y":76.966644,"z":90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-face-xo: rotated {"x":90,"y":-84.973032,"z":90} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-face-zo: rotated {"x":5.026968,"y":0,"z":0} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-face-zi: rotated {"x":-166.966644,"y":0,"z":180} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-core-xi-zo: rotated {"x":-84.973032,"y":-12.984926,"z":-68.620766} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-core-xi-zi: rotated {"x":-76.966644,"y":-12.708644,"z":-43.542383} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-core-xo-zo: rotated {"x":-84.973032,"y":-5.00773,"z":-44.780037} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- leg-head-r-core-xo-zi: rotated {"x":-76.966644,"y":-4.898106,"z":-20.246941} — measure_json.py ext() ignores rotation; the drawn box is the rotated one
- edit width +100: 113 parts changed (113 bound to it); overall width 2112 → 2212

## example-1b-chair

`/workspace/maker-cad/media-dev/qa/example-1b-chair.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 20 | 0 |
| 2 bbox | 19 | 0 |
| 2 rotation | 19 | 0 |
| 2 literal = bind | 99 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 3 overall = title | 1 | 0 |
| 3 heights = parameters | 1 | 0 |
| 4 edge profiles | 27 | 0 |
| 5 slats | 2 | 0 |
| 6 materials | 19 | 0 |
| 6 viewport material | 19 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 19 | 0 |
| 8c identical parts per row | 10 | 1 |
| 8d row dims = parts | 27 | 9 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 34 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 18 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 10 | 0 |
| 9 edit: export = meshes | 19 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| cl-rail | grouping | rail-front rail-back | 2 different part signatures (size / material / profile / edges / joinery / grain) |  | json | Front seat rail ×2 |
| cl-rail ← rail-front | L × W × T | part 419 × 75 × 22 | row 457 × 75 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail ← rail-back | L × W × T | part 419 × 75 × 22 | row 457 × 75 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail-2 ← rail-left | L × W × T | part 469 × 75 × 22 | row 507 × 75 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-rail-2 ← rail-right | L × W × T | part 469 × 75 × 22 | row 507 × 75 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-back-rail-low ← back-rail-low | L × W × T | part 419 × 50 × 22 | row 457 × 50 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-crest-rail ← crest-rail | L × W × T | part 419 × 75 × 22 | row 457 × 75 × 22 | 38 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-1 | L × W × T | part 294 × 45 × 12 | row 320 × 45 × 12 | 26 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-2 | L × W × T | part 294 × 45 × 12 | row 320 × 45 × 12 | 26 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-slat ← slat-3 | L × W × T | part 294 × 45 × 12 | row 320 × 45 × 12 | 26 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- slats slat: 3 along x, pitch 116 mm
- edit width +100: 18 parts changed (19 bound to it); overall width 483 → 583

## example-1b-table-stone

`/workspace/maker-cad/media-dev/qa/example-1b-table-stone.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 15 | 0 |
| 2 bbox | 14 | 0 |
| 2 rotation | 14 | 0 |
| 2 literal = bind | 76 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 4 leg tapers | 1 | 1 |
| 4 edge profiles | 32 | 0 |
| 5 overhang / insets | 4 | 0 |
| 6 materials | 14 | 0 |
| 6 viewport material | 14 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 14 | 0 |
| 8c identical parts per row | 7 | 0 |
| 8d row dims = parts | 21 | 4 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 25 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 14 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 7 | 0 |
| 9 edit: export = meshes | 14 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| leg-fl leg-fr leg-bl leg-br | taper | title / construction says tapered | box parts, straight (no taper in the part data) |  | json |  |
| cl-apron ← apron-front | L × W × T | part 1753 × 102 × 38 | row 1829 × 102 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron ← apron-back | L × W × T | part 1753 × 102 × 38 | row 1829 × 102 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-left | L × W × T | part 788 × 102 × 38 | row 864 × 102 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-right | L × W × T | part 788 × 102 × 38 | row 864 × 102 × 38 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- top overhang over the legs (drawn): left 50, right 50, front 50, back 50 mm
- edit width +100: 14 parts changed (14 bound to it); overall width 1981 → 2081

## example-1b-table-stone-accent

`/workspace/maker-cad/media-dev/qa/example-1b-table-stone-accent.tcf.json`

| spec | checks | mismatches |
|---|---|---|
| 1 part set | 15 | 0 |
| 2 bbox | 14 | 0 |
| 2 rotation | 14 | 0 |
| 2 literal = bind | 72 | 0 |
| 3 overall dump mm | 3 | 0 |
| 3 overall shown | 6 | 0 |
| 3 overall = declared | 3 | 0 |
| 3 overall = parameter | 3 | 0 |
| 4 leg tapers | 1 | 1 |
| 4 edge profiles | 48 | 0 |
| 5 overhang / insets | 4 | 0 |
| 6 materials | 14 | 0 |
| 6 viewport material | 14 | 0 |
| 7 category | 1 | 0 |
| 8a Σqty = parts | 1 | 0 |
| 8b one row per part | 14 | 0 |
| 8c identical parts per row | 7 | 0 |
| 8d row dims = parts | 21 | 4 |
| 9 round trip JSON | 1 | 0 |
| 9 round trip bytes | 1 | 0 |
| 9 round trip | 26 | 0 |
| 9 edit: typed value exact | 1 | 0 |
| 9 edit: only driven parts change | 14 | 0 |
| 9 edit: overall follows | 1 | 0 |
| 9 edit: export = panel | 7 | 0 |
| 9 edit: export = meshes | 14 | 0 |

| part | field | JSON | Maker CAD | Δ | side | note |
|---|---|---|---|---|---|---|
| leg-fl leg-fr leg-bl leg-br | taper | title / construction says tapered | box parts, straight (no taper in the part data) |  | json |  |
| cl-apron ← apron-front | L × W × T | part 1753 × 89 × 22 | row 1829 × 89 × 22 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron ← apron-back | L × W × T | part 1753 × 89 × 22 | row 1829 × 89 × 22 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-left | L × W × T | part 788 × 89 × 22 | row 864 × 89 × 22 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |
| cl-apron-2 ← apron-right | L × W × T | part 788 × 89 × 22 | row 864 × 89 × 22 | 76 | json | Bench row without shoulderLengthMm (tenon-inclusive length?) |

- top overhang over the legs (drawn): left 50, right 50, front 50, back -866 mm
- edit width +100: 14 parts changed (14 bound to it); overall width 1981 → 2081

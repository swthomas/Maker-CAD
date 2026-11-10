# `maker-cad.import` — format for handing a piece to Maker CAD

**Format:** `maker-cad.import` · **Current version:** `1.3` · **Schema:** [`import-format.schema.json`](./import-format.schema.json)

Thomas Custom Furniture hands a piece a customer likes over to Maker CAD as editable parametric parts. The site opens `http://127.0.0.1:5173/?import=<absolute url>` (or posts a message / drops a file). This document is the contract. Maker CAD also still accepts the site's interim `tcf-cad-neutral-0.x` export through a built-in adapter; the adapter is a stop-gap. New exports should match this format exactly.

## Frame and units

| | |
|---|---|
| Units | **millimetres only** (`"units": "mm"`). No imperial values in the file. |
| Handedness | Right-handed. |
| +X | To the sitter's / piece's **right**. |
| +Y | **Up** (height above the floor). Floor is y = 0. |
| +Z | Toward the **front** of the piece (toward the viewer when looking at it straight on). |
| Part origin | The **centre** of the part. `transform.position` is that centre in world millimetres. |

The same frame is used by the three.js view and the recliner, so a tabletop at `y = height − thickness/2` with legs whose top is at `y = height − thickness` sits flush.

## Versioning

- `formatVersion` is `"MAJOR.MINOR"` (the integer `1` is accepted as `"1.0"`).
- Within the same major: **unknown fields are ignored** (forward compatible). Importers of 1.0 must accept 1.x files and may warn that the file is newer.
- A different major is a **breaking change** and is refused ("re-export as 1.x").
- Reserved kinds, enums and field meanings that would change how an existing file is interpreted require a major bump.
- **1.1** (2026-10-17) is strictly additive: `part.profile.shape` (below) and the optional top-level `makerCad` block. Every 1.0 file is a valid 1.1 file (all 926 saved Bench exports pass the 1.1 schema). Maker CAD writes `"1.1"` only when a file uses one of these, otherwise `"1.0"`. A 1.0 reader ignores both and uses the inline `profile.outer`, so keep writing a full outline next to a shape.
- **1.2** (2026-10-18) is strictly additive over 1.1: three more `profile.shape` kinds, `ring`, `arc` and `top-rounded`, and their two new numbers `thickness` and `rise` (bindable). Every 1.0 / 1.1 file is a valid 1.2 file. Maker CAD writes the lowest version a file needs: `"1.2"` only when one of the new kinds is used, `"1.1"` for rect / rounded-rect shapes or a `makerCad` block, else `"1.0"`. A 1.1 reader warns about the unknown kind and uses the inline `profile.outer`; a 1.0 reader just uses `profile.outer`.
- **1.3** (2026-11-01) is strictly additive over 1.2: `part.profile.loft` (a **lofted extrusion**: the outline at `+depth/2`, so one part can taper or change section along its length — a tapered leg as one solid, below). Every 1.0–1.2 file is a valid 1.3 file. Maker CAD writes `"1.3"` only when a part has a `loft`. A 1.0–1.2 reader ignores `profile.loft` (unknown fields under `profile` are not even warned about) and draws a straight prism of `profile.outer`, so put the section that should stand in for the part there (for a leg: the top / stock section).
- Schema: `docs/import-format.schema.json` (`definitions.part.properties.profile.properties.loft`, `definitions.profileShape`, `definitions.part.properties.profile.properties.shape`, `definitions.part.properties.bind.propertyNames`, top-level `properties.makerCad`).

## Top level

```jsonc
{
  "format": "maker-cad.import",
  "formatVersion": "1.0",
  "units": "mm",
  "axes": "x-right,y-up,z-front",   // optional, informative
  "piece": { /* metadata */ },
  "overall": { "width": 900, "height": 720, "depth": 500 },
  "materials": [ /* … */ ],
  "parameters": { /* named driving dimensions */ },
  "parts": [ /* … */ ],
  "constraints": [ /* descriptive only in 1.x */ ]
}
```

### `piece`

| Field | Required | Notes |
|---|---|---|
| `id` | yes | Stable id (e.g. the site's session + version). |
| `title` | yes | Human title shown in the panel. |
| `category` | | `chair` / `table` / `bench` / `bed` / `cabinet` / `shelf` / `desk` / `stool` / `other` (free text; these are the known values). |
| `source` | | `{ app, url, sessionId, version, exportedAt }` — `exportedAt` is ISO 8601. |
| `brief` | | Free text describing the piece (shown in the side panel). |
| `imageUrls` | | Renders / photos. Relative URLs resolve against the import file's own URL. |
| `estimated` | | `true` = dimensions are estimates (e.g. from a brief), not measured. Default `false`. |
| `notes` | | Free-text notes for the maker. |

### `materials[]`

| Field | Required | Notes |
|---|---|---|
| `id` | yes | Referenced by `part.materialId`. |
| `name` | yes | Display name. |
| `kind` | yes | `wood` / `metal` / `stone` / `upholstery` / `other`. |
| `species` | | Wood species (scientific or common). |
| `finish` | | Finish description. |
| `color` | | `#RRGGBB` hex. Used for the 3D view colour when present. For wood, the reference photo wins when it and this colour disagree (docs/photoreal.md, colour targets). |

### `parameters{}`

Named driving dimensions. Keys are `[A-Za-z_][A-Za-z0-9_]*`. Each entry has either a `value` (number) or an `expression` over other parameter names (`+ - * / ( )`, `min`/`max`/`round`/`floor`/`ceil`/`abs`). Optional: `unit` (`mm`/`deg`/`count`/`ratio`), `min`/`max`, `label`, `description`. Parts bind to them with `part.bind` (below). Maker CAD re-evaluates bindings when the maker edits a parameter.

### `constraints[]` (descriptive only in 1.x)

Shown in the piece panel; **not solved**. `{ type, parts?, value?, text? }` with `type` one of `on-top-of`, `flush`, `centered`, `symmetric`, `equal`, `distance`, `text`.

## Parts

Every part:

| Field | Required | Notes |
|---|---|---|
| `id` | yes | Unique within the file. |
| `name` | yes | Display name (e.g. "Front left leg"). |
| `group` | | Group for the tree / the source app's selector (`Legs`, `Frame`, `Seat`, `Back`, …). |
| `kind` | yes | `box` / `cylinder` / `extrusion`. `mesh` is reserved and refused in 1.x. |
| `dimensions` | yes | Shape depends on `kind` (below). |
| `transform` | yes | `{ position, rotation?, quaternion? }`. |
| `materialId` | | Must be in `materials[]` when set. |
| `grain` | | Local axis the wood grain runs along: `x` / `y` / `z`. |
| `edges` | | Edge profiles (roundover / fillet / chamfer / named profile). Stored and shown; **not rendered as true fillets in 1.x**. |
| `joinery` | | Joinery descriptors; stored and shown; **not cut into DXF/STEP**. |
| `bind` | | Field path → expression over parameters. |
| `estimated` | | Per-part estimate flag. |
| `locked` | | Hint: don't edit (e.g. a purchased part). The UI disables fields until unlocked. |
| `editable` | | Hint: field paths the source expects the maker to adjust (highlighted in the props panel). |
| `notes` | | Free-text notes. |

### Dimensions by kind

- **box** — `{ width, height, depth }` (local X, Y, Z extents). Origin at the box centre.
- **cylinder** — `{ diameter, length, axis? }` with `axis` `x` / `y` / `z` (default `y`). Origin at the cylinder centre.
- **extrusion** — `{ depth }` plus a `profile`: `{ outer: [[x,y],…], holes?: (polyline | {cx,cy,diameter})[] }`. The profile is in the part's local XY, about the origin; it is extruded along local Z from `−depth/2` to `+depth/2`. Outer must be a closed polygon (≥ 3 vertices); holes must lie fully inside it. 1.3: an extrusion may add `profile.loft` (below).

### Transform

- `position` — world millimetres of the part's centre. `y` is height above the floor.
- `rotation` — Euler degrees, order **XYZ**: `R = Rx · Ry · Rz` (three.js Euler `'XYZ'`).
- `quaternion` — unit quaternion `{x,y,z,w}`. **When both are present, the quaternion wins.** Editing a rotation field in Maker CAD drops the quaternion so Euler becomes the source of truth.

### Edges

```jsonc
{ "edges": "top" | "all" | "top-front" | ["top", "front"], "type": "roundover"|"fillet"|"chamfer"|"profile"|"break", "radius"?: 6, "size"?: 3, "profile"?: "roundover-6" }
```

Faces are in the part's local frame (`+Y` top, `+Z` front, `+X` right). A face name means every edge of that face. Named profiles (`roundover-6`, `chamfer-3`, `ogee-10`, …) are free text for the shop; Maker CAD lists them as attributes and does **not** cut them into the geometry in 1.x.

### Joinery

```jsonc
{ "type": "mortise-tenon"|"through-tenon"|"dowel"|"domino"|"pocket-screw"|"bolt"|"screw"|"biscuit"|"dado"|"rabbet"|"dovetail"|"finger"|"half-lap"|"bridle"|"glue"|"other",
  "with": "<mating-part-id>", "role"?: "male"|"female"|"both", "count"?: 2,
  "params"?: { "tenonLength": 25, "diameter": 10, "size": "M8", "length": 60 }, "notes"?: "…" }
```

Listed in the properties panel and the fabrication README; **not modelled as cutouts**.

### Bindings

`bind` maps a field path to an expression over parameters. Allowed paths: `dimensions.width|height|depth|diameter|length`, `transform.position.x|y|z`, `transform.rotation.x|y|z`, and (extrusions with a `profile.shape`) `profile.shape.width|height|radius|cx|cy` (1.1), `profile.shape.thickness|rise` (1.2), and the same names under `profile.shape.holes.<n>.`. Binding a `profile.shape.*` path on a part without a shape (or a hole index it doesn't have) is an error. Typing a value in Maker CAD for a bound field replaces the binding with that value.

### `profile.shape` (1.1)

An optional parametric outline for an `extrusion`: `{kind: "rect" | "rounded-rect", width, height, radius?, cx?, cy?, holes?: [shape…]}`, in the profile's local XY (mm), centred on `(cx, cy)` (default 0, 0). `radius` (rounded-rect; a larger value is clamped to half the shorter side, with a warning) is the same on all four corners; holes are shapes too (`rect` or `rounded-rect`).

- When present, the shape **is** the profile: Maker CAD regenerates `outer` (and `holes`, when `shape.holes` is given) from it after bindings and draws that, with the segment counts of **Tessellation** below (corners counter-clockwise from (−w/2, −h/2)). The exact profile (true lines and quarter arcs) and the `.exact.dxf` follow it.
- Still write the inline `outer` (and `holes`) as the tessellated shape, for 1.0 readers. Maker CAD compares it with the shape by geometry (see **Tessellation**) and warns if they are more than 0.5 mm apart, or if a file with a shape says `formatVersion` 1.0. A different point count alone is not a warning.
- Sample that validates: `docs/examples/profile-shape-1.1.json`:

```json
"profile": {
  "shape": { "kind": "rounded-rect", "width": 1830, "height": 915, "radius": 6,
             "holes": [{ "kind": "rect", "width": 1630, "height": 715 }] },
  "outer": [ …36 points… ], "holes": [ [ …4 points… ] ]
},
"bind": {
  "profile.shape.width": "width",
  "profile.shape.height": "depth",
  "profile.shape.radius": "cornerRadius",
  "profile.shape.holes.0.width": "width - 2 * border",
  "profile.shape.holes.0.height": "depth - 2 * border"
}
```

### `profile.shape` kinds `ring`, `arc`, `top-rounded` (1.2)

All in the profile's local XY (mm), about `(cx, cy)` (default 0, 0); every number is bindable (`profile.shape.<field>`).

| kind | fields | outline |
|---|---|---|
| `ring` | `width` (outer diameter along x), `height` (along y; = width for a circle), `thickness?` | A circle (ellipse when width ≠ height). With `thickness`, a band: the inner edge (`width − 2·thickness` × `height − 2·thickness`) becomes a hole, so a round tabletop's edge band or a round frame is one part. Without it, a solid disc (a round top). `0 < thickness < min(width, height)/2`. |
| `arc` | `width` (chord between the outer edge's ends), `rise` (sagitta: apex height above the chord), `thickness` (radial band thickness) | A band of constant thickness under a circular arc: the outer edge runs from `(cx − width/2, cy)` up through `(cx, cy + rise)` to `(cx + width/2, cy)`; the inner edge is concentric, `thickness` closer to the centre. Arched aprons, crest rails, bent rails. `0 < rise ≤ width/2` (at most a half circle), `thickness <` the arc radius `(width²/4 + rise²) / (2·rise)`. |
| `top-rounded` | `width`, `height`, `rise?` (default `width/2`) | A rectangle whose top edge is a circular arch: straight bottom and sides up to `cy + height/2 − rise`, then an arc through `(cx, cy + height/2)`. Arched headboards, chair backs, cabinet doors. `0 < rise ≤ min(width/2, height)`; `rise = width/2` is a half-round top. |

- Point order of the inline `outer`: a `ring` starts at angle 0 (+x) and runs counter-clockwise. `arc`: the outer edge from its right end to its left end, then the inner edge from left to right. `top-rounded`: bottom-left, bottom-right, then the arch from right to left. A ring band's inner edge is the first hole, with the same start. Point counts follow **Tessellation** below (at least 64 for a ring, 32 pieces per arc edge). Reference implementation: `src/importFormat/shape.ts` (`RING_SEGMENTS`, `ARC_SEGMENTS`, `shapePolygon`, `shapeHolePolygons`).
- Exact profile / `.exact.dxf`: true arcs (R12 bulges) for all three; a circular ring hole is a circle. An elliptical ring has no exact form (tessellated only).
- Holes: `shape.holes[]` may use any kind; each must fit inside the shape's bounding box.
- Errors: missing / non-positive fields, `rise` out of range, a band too thick. An unknown kind (from a newer writer) is a warning and the inline outline is used.
- Sample that validates (schema + importer, 0 warnings): `docs/examples/profile-shape-1.2.json` (a round top edge band, an arched rail, an arched back panel, each with bindings).

### `profile.loft` (1.3): lofted / tapered extrusions

`profile.loft: { outer: [[x,y],…] }` is the part's section at local `z = +depth/2`; `profile.outer` is then the section at `z = −depth/2` (in 1.0–1.2 it was the section all the way along). Point *i* of `outer` is joined to point *i* of `loft.outer` by a straight line, so the sides are ruled surfaces and the ends are flat caps. The result is **one closed solid**: a tapered, splayed or chamfered-to-the-foot leg with no seam between face slabs and no separate foot cap.

- Same number of points, same order and the same winding as `profile.outer` (≥ 3). Use the same polygon type at both ends: a square leg is 4 points at each end; a round taper is the same N-gon at two diameters (at least 48 points; Maker CAD smooths normals across facets under 30°, so it reads round, while a square leg keeps crisp arrises).
- No `profile.holes` and no `profile.shape` on a lofted part (errors); `edges` are stored and listed but not cut on a loft.
- Orientation is the part's `transform`, as for any extrusion. For a vertical leg, `rotation: {x: 90}` turns local `+z` down, so `profile.outer` is the top of the leg and `loft.outer` its foot; add a few degrees on `x` / `z` for splay.
- Bounding box, overall size and cut-list stock come from both sections (a 45 → 28 mm leg 700 long is 700 × 45 × 45 stock). STL / STEP / the viewport carry the true taper; the flat fabrication profile (DXF) is `profile.outer` with a note that the part is lofted.
- Errors: `…profile.loft.outer: has 3 points; it must have the same count (and order) as profile.outer (4)`, `…winds the other way round from profile.outer (a twisted loft) …`, `…profile.holes: a lofted extrusion (profile.loft) has no holes in 1.3`, `…profile.shape: a lofted extrusion (profile.loft) takes the inline outlines, not profile.shape`. Declaring `"formatVersion"` below 1.3 with a loft warns (`is a 1.3 field; set "formatVersion": "1.3" …`).
- Sample that validates (schema + importer, 0 warnings): `docs/examples/tapered-legs-1.3.json` (a side table on four splayed square tapered legs and a round taper), generated and checked by `scripts/test-loft.ts`.

### `makerCad` (1.1, written by Maker CAD)

`{version: 1, offFeatureParts: {<featureId>: [part…]}}`: the parts of a feature (accent) that is switched off in this file, so the feature can be switched back on after a re-import. Only Maker CAD writes it; other producers may ignore or drop it. Without it, switching such a feature on says which parts are missing instead of silently doing nothing.

## Validation rules and error messages

Validation is JSON Schema ([`import-format.schema.json`](./import-format.schema.json)) plus semantic checks. Errors block the import; warnings don't. Messages look like `parts[2](leg-fr).dimensions.width: must be greater than 0`.

| Rule | Severity | Typical message |
|---|---|---|
| `format` ≠ `maker-cad.import` | error | `format: missing — not a maker-cad.import file …` / `… expected "maker-cad.import"` |
| Major version ≠ 1 | error | `formatVersion: 2.0 is a different major version — this Maker CAD reads 1.x` |
| Minor version > current | warning | `formatVersion: 1.4 is newer than 1.3; fields this version doesn't know are ignored` |
| Unknown field | warning | `futureField: unknown field (ignored)` |
| `units` ≠ `mm` | error | `units: must be "mm"` |
| Empty / missing `parts` | error | `parts: needs at least 1 item(s)` |
| Dimension ≤ 0 | error | `…dimensions.width: must be greater than 0` |
| Duplicate `id` | error | `parts[i].id: duplicate part id "…"`, same for materials |
| `materialId` not in `materials[]` | error | `…materialId: "teak" is not in materials[]` |
| `kind: "mesh"` | error | `…kind: "mesh" is reserved for a later major version and is not supported in 1.x` |
| Zero / missing transform | error | `…: missing required field "transform"` / `…quaternion: must be non-zero` |
| Both rotation and quaternion | warning | `…transform: both rotation and quaternion given — the quaternion wins` |
| Extrusion hole outside outer | error | `…profile.holes[k]: is not fully inside profile.outer` |
| Zero-area profile | error | `…profile.outer: has zero area` |
| Loft section (1.3) not matching `profile.outer` | error | `…profile.loft.outer: has 3 points; it must have the same count (and order) as profile.outer (4)` |
| Parameter cycle / unknown name | error | `parameters: parameter cycle through "a"` / `… unknown parameter "tableHieght"` |
| Bind on a non-numeric path | error | `…bind.materialId: can't be bound (allowed: dimensions.*, …)` |
| Bound dimension ≤ 0 | error | `…bind: a bound dimension evaluates to ≤ 0` |
| Joinery mates with a missing id | warning | `…joinery: mates with "…", which is not a part in this file` |
| Mating both rotation+quaternion | — | see above |

## Mapping from the TCF interim format (`tcf-cad-neutral-0.x`)

Detected when `version` matches `/^tcf-cad-neutral/` and `parts` is an array. Converted by the built-in adapter before validation.

| TCF field | `maker-cad.import` | Notes |
|---|---|---|
| `version` | (adapter note) | Kept in `piece.notes` as "Converted from …". |
| `source.sessionId` / `versionId` / `exportedAt`←`createdAt` | `piece.source.{sessionId,version,exportedAt}` | `piece.source.app = "tcf-site"`. |
| `source.image` | `piece.imageUrls[0]` | Resolved against the import URL. |
| `source.answers` | `piece.brief` | Flattened as `key: value · …`. |
| `piece` / `answers.piece` | `piece.category` | |
| `overall.{width,height,depth}` | `overall` | Extra fields (`seatHeight`, `form`, `style`, …) become `parameters.seatHeight` (informational) and contribute to `piece.title`. |
| `estimated` | `piece.estimated` + every `part.estimated` | |
| `notes[].text` | `piece.notes[]` | |
| `parts[].id` | `parts[].id` | Deduped if needed. |
| `parts[].label` | `parts[].name` | Falls back to `name`, then `id`. |
| `parts[].name` | `parts[].group` | The selector group (`Legs`, `Frame`, …). |
| `parts[].kind: "box"` | `kind: "box"` + `dimensions.{width,height,depth}` from `size` | |
| `parts[].kind: "cylinder"` | `kind: "cylinder"` + `dimensions.{diameter: max(width,depth), length: height, axis: "y"}` | Warns if width ≠ depth. |
| `parts[].position` | `transform.position` | Same centre convention. |
| `parts[].rotation` | `transform.rotation` | Degrees XYZ when present. |
| `parts[].material.{id,label,kind,finish,color}` | `materials[]` + `part.materialId` | Deduped by `id`. `kind: "leather"` → `upholstery`. Named colours (`cognac`, …) → `#RRGGBB`. |

## Extension blocks (1.x forward compatibility) and `tcf.design` 2.x

Any extra **top-level object** (or an extra key on a part or material) is an *extension block*. A 1.x reader ignores it and loads the 1.0 fields as usual. If Maker CAD has a mapping for the block, it also reads it into its internal model. Bench's `tcf.design` 2.x is such a file: it is a complete `maker-cad.import` 1.x file plus a top-level `"tcf"` block. Bench owns that block and its schema (`tcf-site/docs/design-json.schema.json`, draft-07).

| Situation | Result |
|---|---|
| No extension block | Plain 1.0 load, same as before. |
| `"tcf"` block present | Read by the `tcf.design-2` mapping. Anything it can't map becomes a warning; it never refuses the file. |
| A block with no mapping (e.g. `"x-acme"`, or `tcf` in a build without the map) | Exactly **one** message: `x-acme: extension block (<its format> <version>) not mapped by this Maker CAD yet; ignored (the 1.x fields load as usual)`. |
| Block present but malformed | Warnings only. The 1.x geometry still loads. |
| `axes` is not the exact string `"x-right,y-up,z-front"` | **Warning, not an error** (`axes: … is informative only; Maker CAD reads every 1.x file as "x-right,y-up,z-front"`). The frame is fixed by this document. The schema still lists the const, so exporters should send it exactly. |

### What Maker CAD reads from `tcf` (2.0 draft)

| `tcf` field | Becomes (internal) | Shown in |
|---|---|---|
| `format`, `formatVersion` | `piece.ext.source` | Piece badge (`tcf.design 2.0.0`) |
| `precision`, `parts{id}.precision` | precision `estimated` / `derived` / `precise`. Lookup order: field, then part, then piece, then the 1.0 `estimated` flag | Inspector *Precision* row, badges |
| `provenance` (`defaults`, `entries` keyed by `overall`, `parameters.<name>`, `parts[<id>\|<prefix>*]`, `parts[<id>].<field>`, `@tcf.manufacturing.cutList[<id>]`; the longest path wins, then `defaults`) | precision + source / ref / tolerance per parameter, part, part field and cut row; piece `overall` | Inspector *Precision* / *Provenance* rows; parameter tooltips (`~` marks estimated) |
| `design.revision` (incl. `customerNotes`), `.status`, `.history[]` | revision line + history | Piece meta; *Design history* section (customer notes quoted) |
| `renders[]` | status `current` / `stale` / `legacy`. A `current` render is checked against the revision id and the tcf-prompt-1 hash and is shown as stale (with a warning) if they don't match. | *Renders* section |
| `manufacturing.joints[]` | physical joints (type, `makerCadType`, parts with role/face, tenon params, fastener `kitId`, glue). They take precedence over the per-part 1.0 `joinery`, which is only the fallback. | Inspector *Joinery*; fabrication notes |
| `profiles{id}.exact` (`line`, `arc`, `arc3`, circle holes) | exact profile (arc3 → arc through the via point) | Inspector *Outline*. The fabrication export adds `<stem>.exact.dxf` (true arcs as polyline bulges) beside the standard polyline DXF. |
| `slots{materialId}.catalogId` → `catalog{…}` | material vendor (`thinslabz`; metal: `vivid-copper` = default for a **copper sheet** entry or a copper entry with no `form`; `hn-deco-metal` / `hn-deco` = accepted alternate, also via `aliases[]`; a copper `form` of bar / rod / tube, or any non-copper metal, defaults to `generic` = any supplier; Vivid Copper / HN Deco named for bar or rod stock gives a warning), `productId`, thickness, gauge, grade, cut, finish, fume, tier, bookmatch, slot alternates | Materials list (vendor line), inspector *Supplier*; fabrication `manifest.csv` notes “stock · supplier” per metal part (see **Metal suppliers**) |
| `slots{materialId}.appearance` (optional string) | a Maker look id from `src/render/materials.ts` `APPEARANCES` (e.g. `steel-brushed`): a **visual render choice only**, never a material, alloy or finish claim. It wins the name / catalog keyword rules; the slot's JSON `color` still tints it. Missing → unchanged behaviour; an unknown id is ignored with a warning (`tcf.slots.<id>.appearance: "…" is not a known look`). Works with or without `catalogId` | 3D view / photoreal look of that slot (resolver reason “source appearance hint”) |
| `profiles{id}` (`outer`, `radii`, `holes`, `label`) | profile library. A part with `parts{id}.profileId` gets the library outline with tangent-arc fillets (segments per **Tessellation**: at least 8 per radius). It replaces the inline 1.0 polygon, with a warning if the extents differ by more than 1 mm. | Extrusion mesh, inspector *Profile* |
| `features[]` (`id`, `label`, `enabled`, `slot`, `parts`, `accent.kind/treatment`, `type`, `creates`, `drives{param:{value\|expression, offValue, reason}}`, `rules[]`) | accents | *Accents* section: one checkbox per accent. Turning one off removes its `creates` parts and applies each `offValue`. While an accent is on, the parameters it drives are read-only (◆). Toggling is one undo step. |
| `parts{id}` (`role`, `assembly`, `mirrorOf`, `process`, `finish`, `grain`, `hardwareKit`, `fabricatedAs`, `notes`) | part ext | Inspector rows |
| `assemblies` | assemblies | Inspector *Role* (`… in Top`) |
| `hardware{kit}` | hardware kits | Hardware section, inspector *Hardware* |
| `relations[]` | constraints (descriptive; not solved) | Constraints list |
| `manufacturing.cutList[]` (`name`, `parts`, `qty`, `slot`, `stock`, `grain`, `finished`/`rough` `{lengthMm,widthMm,thicknessMm,nominal}`, `boardFeet`, `precision`) | cut list. Without one, Maker CAD derives a cut list per part, grouping identical parts. | *Cut list* table |
| `manufacturing.bom[]` | BOM | *BOM* section |
| `parameters{name}` (`group`, `step`, `editableBy`, `ownedBy`, `options`) | parameter meta | Tooltips. **Locks:** `ownedBy: "feature:<id>"` is read-only (edit the feature instead), and so is an `editableBy` list without `maker`. `options` become a picker and other values are refused. A value is rounded to a multiple of `step`. |

Read but not used yet: `migration`, `design.origin`, `manufacturing.allowances`, and the provenance paths not listed above.

### Parts buried in, or part of, another part (tags first, geometry second)

When a part sits inside a thin shell (a copper sleeve round a leg's turned-down end) it must not be drawn as an inlay let into that shell. Maker CAD decides in this order, per candidate host `h`; the first rule that fires makes the part buried in / part of `h`:

| # | Source | Rule |
|---|---|---|
| 1 | `tcf.parts[<id>].bodyOf = "<host>"` (Bench r15) | The part is one body of `<host>` (a lofted post's prisms, a sleeve's closed hem, a leg end's foot). It belongs to the host, so it is never an inlay of it. Works for any host, with or without holes. |
| 2 | `tcf.parts[<id>].turnedEndOf = "<leg>"` (Bench r17) and `tcf.parts[<leg>].shape.turnedEnd.sleeve = "<host>"` | The part is the leg's turned-down end block or its rebated foot inside that sleeve. Buried, whatever the sleeve's wall (no 6 mm limit) and wherever the end sits in the hole (no centring needed). |
| 3 | `turnedEndOf` is given but the leg names no sleeve, or another one | Buried when the part's centre lies in one of `<host>`'s profile holes (the host must be an extrusion with holes). |
| 4 | no tag (older files) | The geometric `inHole` fallback: the host is an extrusion with holes, the part's centre is within the host's depth, its centre is in a hole, and the host's wall round it is at most 6 mm (`SHELL_WALL_MAX_MM`) on every side. A picture-frame top with wide rails round a stone field stays an inlay. |

A tag naming a part id that is not in `parts[]` is ignored with a warning (`tcf.parts.<id>: turnedEndOf “…” is not in parts[] (ignored)`). The tags only decide how the part is drawn (buried, not inlaid). They never change its size, position or joinery.

**Cut list:** a part with `tenonEndOf`, `turnedEndOf` or `bodyOf` is stock of another part. Maker CAD's derived cut list (used when the file has no `manufacturing.cutList[]`) gives it no row of its own, as with Bench's own list. A source cut list is shown as written.

**What Bench has to do:** nothing new. Files that already carry these tags (r15 `bodyOf`, r17 `turnedEndOf`, `shape.turnedEnd.sleeve`) use rules 1–3. Files without them keep working through rule 4, but only for walls of 6 mm or less. Add the tags for any thicker shell.

### Metal suppliers (fabrication parts list)

Seth's rule (2026-10-19): Vivid Copper, with HN Deco Metal as the accepted alternate, supplies copper **sheet** only. Solid copper bar, rod and tube, such as legs, bands and sabots, can come from any generic supplier. The fabrication export notes each metal part's stock form and supplier in `manifest.csv` (`stock: rod · supplier: any copper rod supplier (generic)`), and the README states the rule (`importFormat/describe.fabMetalSupplier`).

- **Stock form:** the catalog `form` when it names one other than sheet (bar, rod, tube, casting …). Otherwise a cylinder is rod, a flat part at most 6.35 mm (1/4 in) thick is sheet (any part is sheet when the catalog says sheet), and anything thicker is bar.
- **Supplier:**
  - Copper sheet: Vivid Copper, alternate HN Deco Metal, unless the entry names another vendor.
  - Bar, rod or tube: the named vendor (e.g. `shop`), or a generic supplier.
  - A sheet-only supplier named for bar or rod, or for a non-copper metal, is replaced by a generic supplier, with a note.

### Round trip (export)

**Export design JSON** (piece panel) writes a `maker-cad.import` 1.0 file. If the piece came with a `tcf` block, the export carries it back out:

- **Base layer:** the numbers as they are now, with accent overrides folded into `parameters`. Parts removed with an accent are left out, along with any 1.0 joinery that points at them.
- **No edits:** the `tcf` block is written unchanged.
- **After an edit** (a parameter, part geometry, or an accent switch):
  - a new `design.revision` is created, with id `<old>-mc<n>`, `parent` = the old id, author `maker`, and `changes[]` listing the paths with from/to;
  - the old revision is appended to `history`, and `piece.source.version` is set to the new id;
  - `features[].enabled` is synced;
  - edited parameters get `provenance.entries["parameters.<name>"] = {precise, maker}`;
  - `current` renders become `stale` (with a note);
  - `manufacturing.derivedFrom` keeps the old id, which per Bench's §9 marks the cut list stale.
- **Validity:** both kinds of output pass Maker CAD's schema and Bench's schema (see `scripts/test-tcf-design.ts`).

The writer is `src/importFormat/tcfWrite.ts`. It and `extensions.ts` are the only files that know `tcf` field names.

The internal model (`PieceExt` / `PartExt`) is Maker CAD's own and is saved in Maker CAD projects. It is never written onto the 1.x parts. Only the source's own block goes back out, through its map's writer. The reader `src/importFormat/extensions.ts` and the writer `src/importFormat/tcfWrite.ts` are the only files that know `tcf` field names, so a new Bench draft touches those two. See [`import-format-changes-for-bench.md`](./import-format-changes-for-bench.md) for what Bench's exporter must match.

### Extrusions in the browser

Extrusions (1.0 `kind: "extrusion"`) render as solid meshes with their holes and fillets. They can be picked in 3D and in the browser tree, where they are marked `⬒` and their tooltip gives the profile. The inspector shows the outline extents, depth, library profile, supplier, grain figure, process, cut-list row and shop notes.

## Examples

- Dining chair (parameters, bindings, extrusion splat, edges, joinery, constraints): [`examples/dining-chair.json`](./examples/dining-chair.json)
- Small side table (top on legs, notched shelf extrusion, locked hardware): [`examples/small-table.json`](./examples/small-table.json)
- Side table on tapered legs, each leg one lofted extrusion (1.3 `profile.loft`): [`examples/tapered-legs-1.3.json`](./examples/tapered-legs-1.3.json)
- Stone-top table with five extrusions (rounded frame with a stone pocket, arched aprons, stretcher with a hole), pure 1.0: [`../public/examples/stone-table-extrusion.json`](../public/examples/stone-table-extrusion.json). Open it at `http://127.0.0.1:5173/?import=/examples/stone-table-extrusion.json`
- Bench `tcf.design` 2.0 draft examples (served copies): `http://127.0.0.1:5173/?import=/examples/dining-table-stone.tcf.json`, `…/dining-chair.tcf.json`
- Live TCF sample (adapted): [`samples/qa-sofa-v1.json`](./samples/qa-sofa-v1.json)

## How Maker CAD loads a file

1. `?import=<url>` — fetch (CORS), then fall back through the Vite proxy `GET /__import?url=…` (loopback hosts only).
2. Import button / drag-and-drop of a `.json` file.
3. `postMessage({ type: 'maker-cad.import', payload })` from an opener/parent, origin-allowlisted to `http://localhost:3000` and `http://127.0.0.1:3000`. `payload` may be the JSON object, a JSON string, or `{ url }`. Maker CAD replies `{ type: 'maker-cad.import.result', ok, parts, title, errors, warnings, requestId }` and announces readiness with `{ type: 'maker-cad.ready', format: 'maker-cad.import', formatVersion: '1.3' }` (the newest version this Maker CAD reads).

Importing replaces the document as **one undo step**, after a confirm if there are unsaved changes. Sketch solids keep working alongside imported parts; both go into Save / STL / STEP / Fabrication.

## Limits of 1.x

- Edge profiles and joinery are **attributes** (shown, exported as notes) — not true fillets or cut joinery in the mesh / DXF / STEP.
- Constraints are descriptive, not solved (this includes `tcf.relations`).
- Profile vertices can't be bound to parameters (an extrusion's outline is fixed; only its depth/transform bind).
- `kind: "mesh"` is reserved.
- A loft (1.3) is ruled between two sections: no intermediate sections, no holes, no curved (e.g. entasis) or twisted sides. A leg that needs a curved profile along its length is still several parts in 1.x.
- Curved parts from TCF are approximated as boxes/cylinders (the interim export already notes this).

## Tessellation

One definition for arcs, rings and fillets, used by Maker CAD's viewport, the inline-outline check and the dimension audit (`src/tess.ts`, `arcSegments`).

1. **The shape is the source of truth.** When a part has `profile.shape` (or a library profile with `radii`), Maker CAD builds the geometry from that shape after bindings. The inline `outer` / `holes` are only for 1.0 readers.
2. **Inline outlines are checked by geometry, not by point count.** The check passes when every inline vertex lies within **0.5 mm** of the shape's outline and every vertex of Maker CAD's outline lies within 0.5 mm of the inline polygon (a symmetric Hausdorff distance of 0.5 mm or less). Any point count passes when that holds. Otherwise the importer warns. It never fails the import.
3. **Segment count.** Put every vertex on the true curve. For an arc of radius R mm that spans θ radians, use n = max(n_min, ⌈θ / (2·acos(1 − 0.2 / R))⌉) straight pieces. That keeps the chord (sagitta) error at 0.2 mm or less, well inside 0.5 mm. n_min is 8 per fillet or rounded corner, 32 per `arc` / `top-rounded` edge, and 64 for a full `ring` circle. A full circle rounds n up to a multiple of 4, so the ±x and ±y extremes are vertices and the bounding box is exact.
4. **Worked examples** (each checked against the formula in rule 3; chord error in brackets). A 90° corner of R 25 → 8 segments (0.12 mm; the formula asks for 7, so n_min wins). A 90° corner of R 75 → 11 (0.19 mm; 8 would be 0.36 mm off, which passes rule 2 but is not what the formula gives). A 90° corner of R 150 → 16 (0.18 mm). A ring of Ø 1200 (R 600) → 124 points (0.19 mm; 122 rounded up to a multiple of 4). An arc of R 1306 over 40° → 32 (0.08 mm; the formula asks for 20, so the 32 minimum per `arc` edge wins).

Any tessellation whose vertices lie on the curve and whose chord error is 0.5 mm or less also passes rule 2. The formula in rule 3 is what Maker CAD itself writes.


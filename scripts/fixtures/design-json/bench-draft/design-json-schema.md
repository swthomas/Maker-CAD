# tcf.design 2.0: design JSON spec (DRAFT, Phase 1A)

Status: **draft for review by Maker CAD (Mill)**. Owner: Bench (tcf-site). Schema: `docs/design-json.schema.json`
(JSON Schema draft-07). Examples: `docs/examples/dining-chair.tcf.json`, `docs/examples/dining-table-stone.tcf.json`.
Validator: `node scripts/design-json/check-design-json.mjs` (run `scripts/design-json/prepare-mc-reader.sh` first).
Proposed importer map: `docs/maker-cad-fieldmap.tcf-design-2.0.ts`.

The design JSON is the **source of truth** for a piece. Images are only visualizations derived from it (§10).

---

## 1. The key decision: a tcf.design file *is* a maker-cad.import 1.0 file

```jsonc
{
  "format": "maker-cad.import", "formatVersion": "1.0", "units": "mm",   // ← Maker CAD 1.0, unchanged
  "piece": {…}, "overall": {…}, "materials": [ /* slots */ ], "parameters": {…},
  "parts": [ /* box | cylinder | extrusion, with grain, edges, joinery, bind */ ], "constraints": [ /* projection */ ],
  "tcf": { "format": "tcf.design", "formatVersion": "2.0.0", … }        // ← everything else, one block
}
```

* **Embedding, not projection.** The top level is a complete, valid maker-cad.import 1.0 document: real geometry, final
  numbers, bindings, per-part grain, edges and joinery. A Maker CAD 1.x build that knows nothing about tcf loads the
  piece fully and reports one warning: `tcf: extension block not mapped … ignored`. Nothing is lost on the way in.
* **Why not `"format": "tcf.design"` at the top?** Maker CAD refuses any other `format` and any major ≠ 1. The format name
  `tcf.design` and its semver therefore live in `tcf.format` / `tcf.formatVersion`.
* **Why one top-level key `tcf`, and not `extensions["tcf.design"]`?** Maker CAD's `FieldMap` addresses blocks with dotted
  paths, so a key containing a dot can't be addressed. With a single key, there's one unknown-field warning, and Maker CAD
  claims it once it has a map.
* **Per-part extras live in maps inside `tcf`, keyed by part id** (`tcf.parts["leg-fl"]`), not on the 1.0 part objects.
  That keeps every 1.0 part free of unknown fields (no per-part warnings), and keeps diffs of the base layer clean.
* **Invariant (validator-enforced):** the base layer is never stale. When a feature drives a parameter, the 1.0
  `parameters[*].value`, bound dimensions and part transforms already hold the as-designed number.

## 2. Versioning

| field | meaning |
|---|---|
| `formatVersion` (top) | maker-cad.import version the base layer targets. Always `1.x` (we emit `"1.0"`). |
| `tcf.formatVersion` | tcf.design semver. **2.0.0**. Major 2 because it supersedes `tcf-cad-neutral-0.1` and the `maker-cad-1.0` adapter output (together "v1"). Minor = optional fields added (readers ignore unknowns); major = a breaking rename or removal. |
| `tcf.design.revision` | `{id, parent, createdAt, author{kind: customer/designer/maker/system}, summary, customerNotes[], changes[{path, from, to}]}`. The id is stable and unique per design. `parent` = the revision it was edited from (null for the first). |
| `tcf.design.history[]` | earlier revisions, oldest first (the current one is *not* repeated). Customer notes live here verbatim. |
| `tcf.migration` | `{from: tcf-cad-neutral-0.1 / maker-cad-1.0 / none, tool, at, notes[]}` (§11). |
| `piece.source.version` | = current revision id (lets a 1.x reader show which revision it loaded). |

## 3. Frame and units

Maker CAD's frame, unchanged: mm, right-handed, +X right, +Y up, +Z toward the front, floor at y = 0.
`transform.position` = part centre. Rotation is Euler XYZ in degrees (a quaternion wins). An extrusion's profile is local XY
about the origin, extruded along local Z from −depth/2 to +depth/2. All tcf numbers are mm unless the field name says
otherwise (`…M2`, `boardFeet`, `…Pct`).

## 4. Provenance: precision + source for every number

```jsonc
"provenance": {
  "defaults": { "precision": "derived", "source": "rule" },
  "entries": {
    "parameters.seatHeight":   { "precision": "precise", "source": "customer", "toleranceMm": 3, "ref": "history r2 note" },
    "overall":                 { "precision": "estimated", "source": "size-table", "ref": "PIECE_DEFAULT_IN.chair" },
    "parts[slat-*]":           { "precision": "derived", "source": "rule", "ref": "r-slats-spaced" },
    "parts[crest-rail].profile": { "precision": "estimated", "source": "brief" },
    "@tcf.manufacturing.cutList[cl-stone]": { "precision": "estimated", "source": "rule", "toleranceMm": 1 }
  }
}
```

* `precision`: `estimated` (read off a brief or render), `derived` (computed from a rule, expression or feature),
  `precise` (customer-fixed or measured).
  `source`: `brief`, `size-table`, `rule`, `customer`, `measured`, `maker`, `default`. Optional: `ref` (answer id, size-table
  key, rule id such as `accent-rules.LIMITS.stoneRailMm`, `feature:<id>`), `toleranceMm`, `by`, `at`, `note`.
* **Path grammar.** Dotted fields from the file root. `[id]` selects an array element by its `id` (never by index). A
  trailing `*` inside `[…]` is a prefix glob. A path may stop at an object, in which case it covers every number below it.
  `@tcf.` roots the path at the tcf block. **The longest matching path wins**, then `defaults`.
* **Why a parallel map and not `{value, precision, source}` wrappers?**
  1. The base layer must stay plain 1.0. Wrapping numbers would break Maker CAD's schema (dimensions must be numbers).
  2. It's compact: defaults plus exceptions. A typical file needs 10–20 entries, not one per number.
  3. It survives reordering (id-keyed, not index-keyed), and it diffs cleanly.
  4. It's cheap for a reader to resolve: longest-prefix lookup.
* **Summaries for simple readers:** `tcf.precision` (whole piece) and `tcf.parts[id].precision` (the least certain entry
  covering the part). Maker CAD's map reads both today. The 1.0 `piece.estimated` / `part.estimated` flags are set when
  anything is still `estimated`.

## 5. Parts, hierarchy, profiles

Geometry is the 1.0 part (`box {width,height,depth}`, `cylinder {diameter,length,axis}`, `extrusion {depth} + profile`).
`group` is the display grouping. Everything else lives in `tcf.parts[<id>]`, and **every part must have an entry**:

| field | |
|---|---|
| `role` | leg, post, rail, apron, stretcher, top, top-frame, substrate, panel, slat, stile, crest-rail, back-rail, seat, seat-board, door, drawer-front, drawer-box, case-side, shelf, back, cushion, inlay-field, frame, edge-band, cleat, block, foot, hardware, other |
| `assembly` | id in `tcf.assemblies[]` = the part's parent. Assemblies nest (`parent`, exactly one root) and carry an optional `glueUp` order. Assembly ids never collide with part ids. |
| `slot` | must equal the part's 1.0 `materialId` (redundant on purpose, so the tcf block is self-describing) |
| `mirrorOf`, `featureOwned` | the part this one mirrors, and the feature that created or sizes it |
| `grain` | `{axis: x/y/z/none, figure, match}`. `axis` must equal the 1.0 `grain` (local axis the grain runs along). |
| `profileId`, `process[]`, `hardwareKit`, `finish`, `fabricatedAs[]`, `notes[]` | profile library ref, shop processes, kit, finish override, and the cut-list rows when one modelled part is built from several pieces (e.g. a mitred border) |

**Profile library** `tcf.profiles[<id>] = {label, outer, radii?, holes?, exact?, notes}`:
* `outer` + per-vertex `radii` (0 = sharp) is the form Maker CAD already understands (it fillets with 8 segments per corner).
* `exact` is the true 2D geometry: loops built from `line`, `arc {to, center, cw?}`, `arc3 {via, to}`, with circle holes.
  This is for Phase 2 (DXF/CNC). Arcs that are not corner fillets (e.g. an arched crest rail) go here; `outer` then holds
  their tessellation.
* **Contract:** the part's inline 1.0 `profile` equals the library profile as Maker CAD resolves it (filleted `outer`), or
  the tessellated `exact` loop, within 0.1 mm. The validator checks both.

## 6. Materials: slots → catalog

* `materials[]` (1.0) are the **slots** a design uses: `wood-primary`, `seat-cover`, `stone-top`… Parts reference slots
  through `materialId`. Swapping walnut for cherry changes one slot, not 20 parts.
* `tcf.slots[<materials[].id>] = {catalogId, label, usage, customerSelectable, alternates[]}`.
* `tcf.catalog[<catalogId>]`: concrete material with a **stable id** `<kind>:<id>[.<product>]`, e.g. `wood:walnut`,
  `stone:thinslabz.stone-calacatta-gold`, `metal:hn-deco-metal.aged_copper`, `leather:cognac-full-grain`.

| kind | fields (required **bold**) |
|---|---|
| wood | **name, speciesId, grade** (FAS, select, 1-common, 2-common, rustic, figured, veneer, plywood), **cut** (flat, quarter, rift, rift-quarter, live-edge, any), **finish** {**system**, sheen, productId}, fume (none, light, medium, heavy), stain (id or null), species (botanical), color, sheetGood |
| stone | **name, vendor = `thinslabz`, productId** = ThinSlabz stone id (`stone-carrara`…, data/materials-launch.json), **thickMm** (8), finish (honed, polished, leathered), tier (launch, commission), bookmatch |
| metal | **name, vendor** (`vivid-copper`, `hn-deco-metal`, `shop`…), **alloy, finish** (vendor finish id, e.g. `copper_bright`, `aged_copper`, `ss_pvd`), form (sheet, bar, tube, casting, fastener), gauge, thickMm, sealed |
| leather / fabric | **name, vendor, color, grade**, productId, colorHex, foam {type, thickMm, density} |
| other | **name**, vendor, productId |

Note: data/materials-launch.json says HN Deco Metal replaced Vivid Copper for panel sheets. The schema accepts both
vendor ids and doesn't hard-code either.

**Hardware kits** are slots too, but they have no surface, so they live in `tcf.hardware[<kitId>] = {name, vendor,
productId, qty, items[{name, qty, sku, finish}], parts[]}`. Parts (`hardwareKit`), joints (`fastener.kitId`) and BOM lines
(`kitId`) reference them.

## 7. Parameters, bindings, relations

* **Parameters** are 1.0 `parameters` (value or expression, unit, min, max, label, description), evaluated by Maker CAD's
  expression grammar (`+ - * / ( )`, min, max, round, floor, ceil, abs). Parts bind to them with 1.0 `bind`
  (`dimensions.*`, `transform.position.x|y|z`, `transform.rotation.x|y|z`). Invariant: the bindings reproduce the
  exported numbers exactly (checked by evaluating them with Maker CAD's own code).
* `tcf.parameters[<name>] = {default, step, group, editableBy[customer, designer, maker], ownedBy, options[]}`.
  `ownedBy: "feature:<id>"` means the value comes from that feature (§8). Edit the feature, not the number.
* **Relations** `tcf.relations[]` are declarative. There is one flat shape, `{id, type, parts[], value | param, unit,
  axis, axes, plane, face, faces, between, fields, reveal, refs[], text, source}`. The meaning of `parts[]` depends on
  the type:

| type | parts[] | also | projected to 1.0 `constraints[]` as |
|---|---|---|---|
| symmetric | all parts, mirror pairs about `plane` | plane | symmetric |
| mirror | [source, target] | plane | symmetric |
| rests-on | [part, …supports] | | on-top-of |
| flush | coplanar parts | face | flush |
| inset-by | [part, container] | faces, value/param | distance (value) |
| frames | [panel, …frame members] | value/param = recess, reveal | text |
| equal-spacing | spaced parts | axis, between [a, b], value = gap | equal |
| centered | [part, container] | axes | centered |
| distance | [a, b] | axis, value/param | distance |
| equal | parts | fields | equal |

In 2.0 relations are **descriptive** (Maker CAD 1.x doesn't solve). The validator checks that each one actually holds in
the geometry. A future solver can use them unchanged.

## 8. Features: accent plans own their dimension changes

```jsonc
{ "id": "stone-top-inset", "type": "stone-top-inset", "label": "Stone top inset (accent)", "enabled": true,
  "accent": { "kind": "stone", "level": "accent", "treatment": "top_inset", "surface": "top", "rulesRef": "ACCENT_RULES.table.stone.accent[0]" },
  "slot": "stone-top", "parts": ["top-frame", "top-substrate", "stone-field", "apron-front", …], "creates": ["top-substrate", "stone-field"],
  "drives": { "topThickness": { "value": 38, "offValue": 32, "reason": "LIMITS.stoneTopMinMm" },
              "railHeight":   { "value": 102, "offValue": 89, "reason": "LIMITS.stoneRailMm" },
              "railThickness":{ "value": 38, "offValue": 22, "reason": "LIMITS.stoneRailThickMm" }, … },
  "owns": ["topThickness", "railHeight", "railThickness", "top-substrate", "stone-field", …],
  "rules": [{ "ref": "accent-rules.LIMITS.stoneTopMinMm", "requires": "topThickness >= 38", "satisfied": true }] }
```

* `accent` follows `src/lib/accent-rules.ts` one-to-one: `kind` stone or metal, `level` accent or throughout,
  `treatment` (inset_panel, top_inset, full_top, clad, panel_inlay, edge_band, inlay_band, metal_legs, sabots), and
  `surface` (the rule table's surface key).
* Feature `type` ↔ treatment: stone-top-inset = top_inset, stone-full-top = full_top, stone-panel-frame = inset_panel,
  stone-clad = clad, metal-panel-inlay = panel_inlay, metal-edge-band = edge_band, metal-inlay-band = inlay_band,
  metal-legs = metal_legs, metal-sabots = sabots. Non-accent features: upholstered-seat, wood-only, custom.
* `drives` = the parameters the feature sets while enabled (`value` or `expression`) and when disabled (`offValue`, else
  the parameter's own value). Every driven parameter must be in `owns`, and its `tcf.parameters[*].ownedBy` points back.
  `creates` = parts that exist only while the feature is on. `rules` records which accent-rules limits were checked.
* A **throughout** plan is just more features, or one feature with more `parts` (e.g. a stone-full-top plus
  stone-panel-frame aprons plus stone-clad legs). A chair back at stone accent level would be:
  `{type: "stone-panel-frame", accent: {kind: "stone", level: "accent", treatment: "inset_panel", surface: "back_panel"},
  drives: {backRailHeight: {value: 102, offValue: 64}, backRailThickness: {value: 38, offValue: 22}, panelRecess: {value: 8}},
  creates: ["back-panel-stone"]}`.

## 9. Manufacturing

* **Per part (1.0 fields):** `grain` (local axis); `edges[]` {type: roundover, fillet, chamfer, profile or break;
  radius/size/profile; edges: "all", a face, an edge such as "top-front", or a list}; `joinery[]` (one entry per mating side).
* **Joints** `tcf.manufacturing.joints[]` are the authoritative list. Each physical joint appears once:
  `{id, type, parts: [{part, role: male/female/both, face}], count, params{tenonLengthMm, tenonThicknessMm, tenonWidthMm,
  shoulderMm, haunchMm, drawbore, pegDiaMm, …}, fastener{kitId, spec, qty}, glue, makerCadType}`. Types: mortise-tenon,
  through-tenon, haunched-tenon, loose-tenon, dowel, domino, biscuit, dado, groove, rabbet, half-lap, dovetail,
  through-dovetail, half-blind-dovetail, sliding-dovetail, bridle, finger, miter, splined-miter, pocket-screw,
  metal-fastener, glue, other.
  Each joint is **projected onto both parts' 1.0 `joinery[]`** using Maker CAD's enum (`makerCadType`). Mapping:
  haunched-tenon → mortise-tenon; loose-tenon → domino; groove → dado; the dovetail variants → dovetail;
  metal-fastener → bolt or screw; miter and splined-miter → other. The rest map 1:1.
* **Cut list** `cutList[]` is *derived*: `{id, parts[], qty, name, slot, stock (lumber, sheet, slab, metal-sheet,
  metal-bar, upholstery, purchased), grain (length, width, none), finished{lengthMm, widthMm, thicknessMm}, rough{…, nominal},
  boardFeet | sheetAreaM2 | slabAreaM2, precision, notes}`. Rules (`allowances`):
  * finished length includes tenons;
  * rough = finished + 25 mm length + 6 mm width;
  * rough thickness = the next nominal quarter (4/4, 5/4, 6/4, 8/4, 10/4, 12/4, 16/4) that leaves ≥ 4.8 mm to mill;
  * board feet = T × W × L (in) / 144 × qty, from the rough dims.

  Every part is covered exactly once, except parts with `fabricatedAs`.
* **BOM** `bom[]`: `{id, kind (lumber, sheet, slab, metal, upholstery, hardware, finish, consumable), slot, catalogId, kitId,
  description, quantity, unit (bf, m2, m, ea, kit, l, kg), wastePct, fromCutList[]}`. Lumber bf = Σ cut-list bf × (1 + waste).
* `manufacturing.derivedFrom` = the revision the cut list was derived from. If it isn't the current revision, the cut list
  is stale.

## 10. Renders and the prompt-derivation contract

`tcf.renders[] = {id, url, revisionId, promptHash, contractVersion, view, generator, createdAt, status, notes}`. `status` is
current, stale or legacy. `legacy` = made before design JSON existed (revisionId and promptHash are null).

**Contract `tcf-prompt-1`** (recorded in `tcf.promptContract`):
1. Prompts are **derived from the design** and never authored by hand. The image never writes back into the design.
2. **Projection P(design)** = `{contract, category, title, overallCm (each overall dim rounded to 10 mm), materials:
   for each slot (sorted) the catalog entry's kind, name, cut, finish, fume, color, colorHex and grade, features:
   [{type, accent{kind, level, treatment, surface}, slot}] sorted by canonical string, style}`. Rounding to 10 mm means
   sub-centimetre edits don't invalidate renders.
3. **Canonicalization `tcf-canonical-json-1`:** keys sorted (code-point order), no whitespace, JSON number formatting,
   UTF-8, undefined dropped. `promptHash = "sha256:" + hex(sha256(canonical(P)))`.
4. Prompt text = `renderPrompt(P, view)`: a versioned template (Phase 1B, src/lib/prompts). Changing the template bumps
   `tcf-prompt-N`.
5. A render is **current** iff `revisionId == design.revision.id` and `promptHash == hash(P(current file))`. Otherwise
   it's stale. The validator recomputes the hash in JavaScript and compares it with the one written by the Python
   worksheet, which proves the canonicalization is portable.

## 11. Migration from v1 (tcf-cad-neutral-0.1 and the maker-cad-1.0 adapter output)

| v1 (neutral 0.1) | tcf.design 2.0 |
|---|---|
| `version: "tcf-cad-neutral-0.1"` | `format: "maker-cad.import"`, `formatVersion: "1.0"`, `tcf.formatVersion: "2.0.0"`, `tcf.migration.from` |
| `source {sessionId, conceptId, versionId, image, answers}` | `piece.source {app, sessionId, version = revision id}` + `tcf.design.origin {sessionId, conceptId, versionId, answers}`. `image` → `tcf.renders[]` with status `legacy` |
| `piece` (string) | `piece.category` + `piece.id/title` |
| `overall {width, depth, height, seatHeight, sizeOption, sizeSource, form, style, round}` | `overall {width, height, depth}`; seatHeight → `parameters.seatHeight`; sizeSource → provenance (size_note→brief, size_option→size-table, piece_default→size-table); style → origin.answers |
| `parts[] {id, name, label, kind, size, position, rotation, material, accent}` | 1.0 part `{id, name = label, group, kind, dimensions = size, transform}` + `tcf.parts[id].role` (from `name`). `material` → slot (`materials[]` + `tcf.slots` + `tcf.catalog`). `accent {placement, material}` → a `tcf.features[]` entry (§8) |
| `notes[] {source, text}` | `piece.notes[]` (text); version/bench notes → `tcf.design.history[].customerNotes` |
| `estimated: true` | `piece.estimated` + `tcf.provenance.defaults = {estimated, size-table}` |
| maker-cad-1.0 adapter output | already the base layer. Add the `tcf` block. Its kept bindings stay; its descriptive constraints are regenerated from `tcf.relations` |

## 12. Changes requested of Maker CAD (Mill)

**Already loads in a stock Maker CAD 1.x** (no work): all geometry including extrusions with holes, materials (slots),
parameters and bindings, grain, edges, per-part joinery, descriptive constraints, piece metadata and images. Only warning:
`tcf … not mapped`.

**Loads with a FieldMap only** (`docs/maker-cad-fieldmap.tcf-design-2.0.ts`; Mill's `TCF_DESIGN_2` is equivalent): the
profile library with radii, features as accents (drives and offValue), cut list, hardware kits, relations as structured
constraints, per-part precision, grain figure, process, profileId and hardwareKit.

**Needs importer work** (in priority order):
1. **Whitelist `tcf`** as a known top-level key when no map claims it, so the one warning goes away.
2. **Slots → catalog** (`materials[].id` → `tcf.slots` → `tcf.catalog`) for vendor, productId, thickMm, gauge, grade,
   cut and finish. Mill's `post` hook already does this.
3. **Global provenance map:** resolve `tcf.provenance.entries` with longest-prefix lookup into part `fieldPrecision`,
   parameters and cut rows, and show `source`/`ref` in the inspector.
4. **Precision enum:** add `derived` (computed by rule) next to `nominal` (stock size). The interim map is derived → nominal.
5. **Hierarchy:** `tcf.assemblies` + `tcf.parts[].assembly`, `role` and `mirrorOf` → the tree (nesting, glue-up order) and
   inspector.
6. **Feature `creates`:** hide or remove those parts when the accent is toggled off (offValue alone can't remove a part).
7. **Joints:** read `tcf.manufacturing.joints` (one record per physical joint, richer type and params) instead of the
   duplicated per-part 1.0 joinery. 1.0 joinery stays the fallback.
8. **Exact profiles:** keep `tcf.profiles[*].exact` (arcs) for DXF/STEP export. Use `outer` for display.
9. **Parameter meta:** step, default, group, editableBy, ownedBy (lock owned parameters behind their feature) and options.
10. **Round-trip:** `toImportFile` should carry the `tcf` block back out. Edits should update `tcf.design.revision`
    (new id, parent = old) and mark renders and the cut list stale (§2, §10). Until then a Maker CAD save drops the
    extras.
11. **Nice to have:** bindable profile parameters (rect or rounded-rect profile primitives), so an extrusion's outline can
    follow `width`/`depth`. In 1.0, a profile change needs a re-export.

## 13. Validation

`scripts/design-json/prepare-mc-reader.sh` copies Maker CAD's `src/importFormat` and schema **read-only** into
`tmp/mc-reader`, and compiles them with tcf-site's existing TypeScript. Ajv is tcf-site's existing ajv 6 (via eslint),
behind a 10-line local shim. No new packages are installed. `check-design-json.mjs` then runs:
1. our schema;
2. Maker CAD's schema;
3. Maker CAD's `readImport` with no map, with Maker CAD's current map, and with the proposed map;
4. semantic checks: ids, slots, kits, profiles, provenance paths, feature drives and ownership, joint projection, cut
   list and board feet, BOM, revisions, render hash;
5. geometry checks: every relation holds, no overlaps (hole-aware), nothing floating, and the bbox equals `overall`.

The Python worksheet that produced the example numbers is `scripts/design-json/build-examples.py`.

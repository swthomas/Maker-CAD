# What Bench's `tcf.design` exporter must match (Maker CAD importer, 2026-10-17, against the final 2.0.0 draft)

Audience: Bench (tcf-site), the owners of the `tcf.design` schema and exporter. Mill owns the importer.
Aligned to: `tcf-site/docs/design-json-schema.md`, `design-json.schema.json` (md5 `41da4663…`), and the examples `dining-chair.tcf.json` / `dining-table-stone.tcf.json`, as of 22:19 MDT 2026-10-17. Snapshots are in `maker-cad/scripts/fixtures/design-json/bench-draft/`.
Maker CAD's mapping is `TCF_DESIGN_2` in `src/importFormat/extensions.ts` (reader), with `src/importFormat/tcfWrite.ts` (writer, prompt hash). These are the only files that know `tcf` wire names. It is equivalent to your proposed `maker-cad-fieldmap.tcf-design-2.0.ts`, plus a `post` hook for slots → catalog, `creates`, assemblies and provenance.

## 1. Hard requirements (a file is refused or degraded without these)

1. **The base layer is a valid `maker-cad.import` 1.x file.** It must pass `maker-cad/docs/import-format.schema.json` (md5 `a03cd497…`, **unchanged by this work**, so your copy is still current): `format: "maker-cad.import"`, `formatVersion: "1.x"`, `units: "mm"`, and every part a `box`, `cylinder` or `extrusion` with positive dimensions.
2. **`axes` must be exactly `"x-right,y-up,z-front"`.** This is fixed in your examples. Maker CAD only warns on anything else.
3. **The single extension key is `tcf`** (top level), with `tcf.format: "tcf.design"` and `tcf.formatVersion: "2.x.y"`. Maker CAD reads any 2.x. A minor version may add fields (unknown ones are ignored); a rename needs a major bump plus a new map on our side.
4. **Base layer not stale:** the 1.0 `parameters`, bound dimensions and transforms hold the as-designed numbers with every feature in its exported `enabled` state. Maker CAD re-evaluates the bindings with the accent overrides; if a dimension evaluates to ≤ 0 the file is refused (`accents: … an accent override makes a dimension ≤ 0`).
5. **Every `features[].drives` key** is a 1.0 parameter, and `value` / `expression` / `offValue` are numbers or Maker CAD expressions (`+ - * / ( )`, min, max, round, floor, ceil, abs). If the feature exists to be toggled, give **`offValue`**; without it, turning the feature off leaves the parameter as it is.
6. **`features[].creates`** must list part ids that exist in `parts[]` while the feature is enabled (when it's disabled they may be absent; see §3 #5). Those parts are removed while the feature is off and restored when it comes back on.
7. **`slots[<materials[].id>].catalogId` must be a key of `catalog`.** A missing entry gives a warning and the material loses its vendor info.
8. **`parts[<id>].slot` equals the 1.0 `materialId`**. A mismatch gives a warning; 1.0 wins.
9. **`parts[<id>].profileId` points into `profiles`.** The inline 1.0 profile must equal the library outline (`outer` filleted by `radii`, 8 segments per corner): we warn above 0.1 mm per vertex or 1 mm in extents, and we always use the library outline.
10. **`tcf.parameters` keys** must be 1.0 parameters. Unknown keys give a warning and are dropped.

## 2. Field-by-field: what Maker CAD reads

| tcf field | Read as | Notes |
|---|---|---|
| `format`, `formatVersion`, `precision`, `notes` | source badge, piece precision, notes | |
| `design.revision {id, parent, summary, createdAt, author{kind,name}, customerNotes}`, `design.status`, `design.history[]` | revision line + *Design history* (customer notes quoted) | |
| `renders[] {id, url, revisionId, promptHash, status, view, notes}` | renders | A `current` render is re-checked (revision id + tcf-prompt-1 hash, our own SHA-256). On a mismatch it gets a warning and is shown as stale. |
| `manufacturing.joints[] {id, type, makerCadType, parts[{part, role, face}], count, params, fastener{kitId, spec, qty}, glue, notes}` | physical joints | Preferred over the 1.0 `joinery` (the fallback), in the inspector and in the fabrication notes |
| `slots`, `catalog` | vendor `{id, name, productId}`, `thickMm`, `gauge`, grade, cut, finish system/sheen/productId, fume, tier, bookmatch, slot label, customerSelectable, alternates | Vendor display names: `thinslabz` → ThinSlabz, `vivid-copper` → Vivid Copper, `hn-deco-metal` (or `hn-deco`) → HN Deco Metal. **Vivid Copper is the default copper / metal supplier** (Seth, 2026-10-17): no warning, and a metal entry without a `vendor` is read as `vivid-copper` (shown as "default supplier"). HN Deco Metal is accepted as an alternate, either as the entry's own vendor or in `aliases[] {vendor, productId, note}` (shown as an "alternate:" line in the inspector). Other vendor ids are shown as they are. |
| `profiles{id}` `label, outer, radii, holes, notes, exact{outer, holes}` | profile library + exact loops | `arc3` becomes an arc through `via`. `exact` drives the extra `<stem>.exact.dxf` (true arcs). `outer` is display only. `tessellation` is not used: we tessellate at 16 segments per arc. |
| `features[]` `id, label, enabled, slot, parts, type, accent.kind, accent.treatment, creates, drives{value, expression, offValue, reason}, rules[{ref, requires, satisfied}], notes` | accents | `accent.level/surface/rulesRef` and `owns` are not used yet. Driven parameters are locked while the feature is on. |
| `parts{id}` `role, assembly, mirrorOf, precision, profileId, process, finish, grain{axis, figure, match}, hardwareKit, fabricatedAs[{cutListId}], notes` | part ext | `grain.axis: "none"` is accepted. `featureOwned` and `faces` are not used yet. |
| `assemblies[] {id, name, parent, glueUp}` | assemblies | Shown in the inspector; the tree still nests by the 1.0 `group` (see §4) |
| `hardware{kit} {name, vendor, productId, qty, items[], parts[]}` | hardware kits | |
| `relations[] {id, type, parts, refs, value, param, unit, plane, text, source}` | descriptive constraints | Not solved |
| `manufacturing.cutList[] {id, parts, qty, name, slot, stock, grain, finished, rough{…, nominal}, precision, notes}` | cut list | Shown exactly as sent, never recomputed. `boardFeet` and `sheetAreaM2` are not shown yet. |
| `manufacturing.bom[] {id, description, quantity, unit, slot, notes}` | BOM | |
| `parameters{name} {default, step, group, editableBy, ownedBy, options}` | parameter meta | `ownedBy: "feature:<id>"` is locked; so is an `editableBy` list without `maker`. `options` become a picker (other values are refused). Values are rounded to a multiple of `step`, **counted from 0, not from `min` or `default`**. Please confirm. |
| `provenance {defaults, entries}` | precision + source / ref / toleranceMm / note for `overall`, `parameters.<name>`, `parts[<id>\|<prefix>*]`, `parts[<id>].<field>` and `@tcf.manufacturing.cutList[<id>]` | The longest path wins, then `defaults`. Other `@tcf.…` and `piece…` paths are accepted but not used; anything else gives a warning. |

**Ignored on purpose (no warning):** `migration`, `design.origin` (except `answers.style`, which the prompt hash uses), `manufacturing.allowances`, `promptContract` beyond its `version`.

## 3. Things that look wrong in the current examples (please confirm or fix)

1. **Chair `wood-only` ("No stone / metal accent") has no `drives` or `creates`.** It shows as an accent checkbox that does nothing when toggled. Should marker features like this carry a flag (e.g. `toggleable: false`) so we show them as a label instead? Please propose the name.
2. **Chair `upholstered-seat` drives `cushionThickness` / `seatBoardThickness` with no `offValue`.** Turning it off removes `seat-cushion` but keeps the 38 mm cushion parameter, and nothing bound to it changes. Is that intended?
3. **Chair leather catalog `vendor: "tbd"`.** It is shown as "tbd". A real vendor id is needed before this goes to a customer.
4. **Table `top-frame` keeps its stone pocket hole when the stone feature is off.** The profile can't switch per feature. Either export a feature-specific `profileId` (we can add `features[].profiles {partId: profileId}` if you want; please propose the name) or accept the hole.

5. **Exporting with a feature switched off.** When the shop turns the stone accent off and exports, we follow your invariant and write a base layer that matches what is on screen: `features[].enabled: false`, rails at their `offValue`s, and the `creates` parts (`top-substrate`, `stone-field`) left out. Their `tcf.parts` entries, cut-list rows and joints stay in the `tcf` block. Our reader accepts that silently. Your schema accepts it too (validated). **Your checker crashes on it**: `TypeError … reading 'kind'` in `dimsOf`, because a cut row points at the absent `stone-field`. We ran it read-only from a /tmp copy. Two questions:
   - Is the off state a legal file?
   - Where should the **geometry** of created parts live while their feature is off? Today a file exported with the feature off can't turn it back on after a re-import (Maker CAD only has the parts in its project stash). Proposal: `features[].createdParts: [<full 1.0 part>]`, written only while the feature is off. Please name it.

6. **Your checker on our edited exports.** We ran it read-only from a /tmp copy on `/tmp/tcfout/*.tcf.json`. Unedited exports **PASS (0 errors, 0 warnings)** for both pieces. Edited exports fail:
   - **Chair, seatHeight +20:** `cut cl-legs-front: finished 400×44×44 doesn't fit part leg-fl 420…`. The cut list is stale by your own §9 rule (`derivedFrom` ≠ revision), and the checker already warns about that. Should it skip the cut-list and BOM fit checks when the cut list is stale, or should Maker CAD drop or regenerate the cut list on edit? We don't regenerate it: allowances and rough sizing are your rules.
   - **Table, width +20:** `overlap top-frame ∩ top-substrate / stone-field`, `r-legs-inset … 40 ≠ 50`, and `cl-stone doesn't fit`. Root cause: the `top-frame` extrusion's outline can't follow `width` (profile vertices are not bindable in 1.x), while the substrate, stone and legs do follow it. **This makes §4 #11 (bindable profile primitives) a real need, not a nice-to-have**, for any piece whose extrusion outline depends on a parameter. See the proposal there.

## 4. Your §12 requests: status

| # | Request | Status |
|---|---|---|
| 1 | `tcf` is a known key with one message | **Done.** Without a map you get one line: `tcf: extension block (tcf.design 2.0.0) not mapped by this Maker CAD yet; ignored …` (your checker's "as shipped" line now shows exactly that). With the map: 0 warnings. |
| 2 | Slots → catalog | **Done** |
| 3 | Global provenance map | **Done** for parameters, parts (ids, `prefix*` globs, fields), cut rows (`@tcf.manufacturing.cutList[id]`), `overall` and `defaults`. Source, ref and ±toleranceMm are shown in the inspector and in tooltips. |
| 4 | Precision enum `derived` | **Done** (same enum as yours) |
| 5 | Hierarchy | **Partly done.** Role, assembly and mirror are shown in the inspector. The tree still groups by the 1.0 `group`; nesting by assembly / glue-up order is still to do. |
| 6 | Feature `creates` | **Done.** One undo step. See §3 #5 for the export side. |
| 7 | Joints | **Done.** Fallback is the 1.0 `joinery`. |
| 8 | Exact profiles | **Done for DXF:** true arcs as R12 polyline bulges in `<stem>.exact.dxf`, in the same canonical frame as the standard DXF (which is unchanged and still validated). **STEP stays faceted**: a B-rep arc export is not built. |
| 9 | Parameter meta | **Done:** locks, options, step. |
| 10 | Round trip | **Done**, with the shape we proposed: `<old>-mc<n>` revision, parent, author `maker`, `changes[]`, history, `piece.source.version`, renders → stale, `derivedFrom` left at the old id (= stale), and maker provenance on edited parameters. Unedited exports return your block unchanged. Both kinds of output validate against your schema. **Please confirm:** the id scheme `-mc<n>`, and that we should *not* bump `design.status`. |
| 11 | Bindable profile primitives | **Done: maker-cad.import 1.1 has landed** (2026-10-17 ~23:00 MDT). Optional `profile.shape {kind: rect \| rounded-rect, width, height, radius, cx, cy, holes[]}`; bind keys `profile.shape.width`, `profile.shape.height`, `profile.shape.radius` (+ `cx`/`cy` and `profile.shape.holes.<n>.*`). Strictly additive. See §6. |

### Contracts we test on every run (`scripts/test-tcf-design.ts`, against your live files, else our snapshot)

- **Inline profile:** the inline 1.0 profile equals `filletPolygon(library outer, radii, 8)` within **0.01 mm** (table 0.0005 mm, chair 0.0000 mm). The importer warns above 0.1 mm.
- **As-designed parameters:** every enabled feature's `drives` value or expression is already in the 1.0 `parameters`.
- **Material chain:** `materials[].id` = slot id → `tcf.slots[id].catalogId` → `tcf.catalog["<kind>:<id>"]`, with a matching `kind`.
- **Relations:** each is flat `{id, type, parts[], value|param}`, with §7 part order and arity: mirror / inset-by / centered / distance have exactly 2 parts; inset-by and distance need `value` or `param`.
- **Prompt hash:** `promptHash` = `sha256(canonical(tcf-prompt-1 projection))`. This is our own implementation, cross-checked against node `crypto`. It matches your chair render `r2-front34`.
- **Schemas:** both examples, and our exports of them (unedited, edited, accent off), validate against your `design-json.schema.json` and our `import-format.schema.json`.

## 6. maker-cad.import 1.1 (`profile.shape`): for your off-by-default setting

- **Schema:** `maker-cad/docs/import-format.schema.json`. Look at `definitions.profileShape`, `definitions.part.properties.profile.properties.shape`, `definitions.part.properties.bind.propertyNames` (the allowed bind keys) and the top-level `properties.makerCad`. All 926 of your saved 1.0 exports and both 1.0 docs examples validate against it unchanged.
- **Sample that validates** (schema + importer, 0 warnings): `maker-cad/docs/examples/profile-shape-1.1.json`. The part:
  ```json
  { "id": "top-frame", "kind": "extrusion", "dimensions": { "depth": 38 },
    "profile": { "shape": { "kind": "rounded-rect", "width": 1830, "height": 915, "radius": 6,
                            "holes": [{ "kind": "rect", "width": 1630, "height": 715 }] },
                 "outer": [ …tessellated shape… ], "holes": [ [ …4 corners… ] ] },
    "bind": { "profile.shape.width": "width", "profile.shape.height": "depth", "profile.shape.radius": "cornerRadius",
              "profile.shape.holes.0.width": "width - 2 * border", "profile.shape.holes.0.height": "depth - 2 * border",
              "dimensions.depth": "topThickness" } }
  ```
- **What you write when the setting is on:**
  - set `"formatVersion": "1.1"`;
  - keep a full inline `outer`/`holes`. Use the same tessellation as today (`filletPolygon(corners, radii, 8)`, corners CCW from (−w/2, −h/2)), so 1.0 readers and your inline = library check keep working;
  - keep `tcf.profiles[...]` as is.
  When the setting is off, nothing changes.
- **What Maker CAD does with it:**
  - the shape is the profile: outline, opening, exact arcs and `.exact.dxf` regenerate from the bindings;
  - on export after an edit, we update the library profile in `tcf.profiles` (outer, radii, holes, exact), shift the cut-list rows and BOM by the dimension changes using your formulas, update `overall`, and set `derivedFrom` to the new revision only if every changed part's rows were carried. Otherwise it stays stale.
- **Verified with your checker** (run from a `/tmp` copy, tcf-site untouched): our local variant `maker-cad/scripts/fixtures/design-json/dining-table-stone.shape.tcf.json` (top-frame via `profile.shape`) → **PASS, 0 errors, 0 warnings**. Its width 1830 → 1850 export → **PASS, 0 errors, 0 warnings**: bbox 1850×762×915 = overall, no overlaps, r-legs-inset holds, border-long 1850, aprons 1700, substrate 1650, stone 1647, oak 41.5 bf. Your checker's own 1.0 schema copy also accepts it, because the formatVersion pattern allows 1.1.
- **The same width edit on your 1.0 example** (fixed profile) still fails your checker: top-frame overlaps substrate and stone, and r-legs-inset is off. That is exactly what 1.1 fixes.
- **The chair's width edit** (1.0) fails on your bindings, not on the cut list: r-slats-spaced, and slats / crest / back-rail-lower float. The back assembly doesn't follow `width`.
- **Switching a feature back on after a re-import** (old §3 #5): fixed without any new Bench field. With the accent off, our export keeps the removed parts in a Maker CAD-owned top-level `makerCad.offFeatureParts`. Your schema allows extra top-level keys, and the export still validates against it. Re-importing and switching the accent on restores all 11 parts and the 102 × 38 aprons. Older exports without the block get a clear message naming the missing parts. Your checker still crashes on the accent-off export: `dimsOf` is given a cut row whose part (stone-field) is absent. Please guard that, or tell us to drop the off-feature rows on export.

### Current examples

Our tests now run on **our saved snapshots** (`maker-cad/scripts/fixtures/design-json/bench-draft/`, `bench-1b/`, and `bench-1b2/` = your Phase 1B examples + 7 exports of 2026-10-18 00:04). Your live `docs/examples/*` are an extra informational check, so renames on your side never fail our run. Earlier note: our tests read your renamed `docs/examples/chair.tcf.json` and `table-stone.tcf.json`; that snapshot is in `bench-1b/`. Both load with 0 warnings, 15 and 14 parts. Pending on your side: the `wood-only` enum, the checker guards (absent part, no `tcf` block), chair width bindings, `profile.shape` on by default (1.1), and `features[].createdParts` (Phase 1B).

## 7. maker-cad.import 1.2: `ring`, `arc`, `top-rounded` (required, ready now)

**Version: 1.2, strictly additive over 1.1** (new kinds plus two new numbers; nothing in 1.0 / 1.1 changes meaning, every 1.0 / 1.1 file is still valid). Set `"formatVersion": "1.2"` on files that use one of these kinds; keep `"1.1"` when you only use rect / rounded-rect. A 1.1 reader warns about an unknown kind and falls back to the inline `outer`, so always write the inline outline too. Names follow your own `design-exporter-1b.md` §3 (`arc` / `ring` / `top-rounded`); "arched top" = `top-rounded`.

- **Schema:** `maker-cad/docs/import-format.schema.json` → `definitions.profileShape` (kind enum, `thickness`, `rise`, and an `if kind = arc then required [rise, thickness] else required [height]`) and `definitions.part.properties.bind.propertyNames` (now `profile.shape.(width|height|radius|thickness|rise|cx|cy)` and `profile.shape.holes.N.(…same…)`).
- **Exact fields** (mm, profile-local XY, about `(cx, cy)`, default 0, 0; every number bindable as `profile.shape.<field>`):

| kind | required | optional | meaning / limits |
|---|---|---|---|
| `ring` | `width`, `height` | `thickness`, `cx`, `cy` | Outer diameters along x / y (equal = circle). `thickness` = band (wall) width: the inner edge becomes the part's first hole. Omit for a solid disc. `0 < thickness < min(width, height)/2`. |
| `arc` | `width`, `rise`, `thickness` | `cx`, `cy` | `width` = chord between the outer edge's two ends at `(cx ± width/2, cy)`; `rise` = sagitta, apex at `(cx, cy + rise)`; `thickness` = radial band thickness toward the arc's centre. `0 < rise ≤ width/2`, `thickness < (width²/4 + rise²)/(2·rise)`. `height` and `radius` are not used. |
| `top-rounded` | `width`, `height` | `rise` (default `width/2`), `cx`, `cy` | Rectangle, straight sides up to `cy + height/2 − rise`, then a circular arch through `(cx, cy + height/2)`. `0 < rise ≤ min(width/2, height)`. |

- **Inline `outer` you write** (must match within 0.1 mm, else we warn): ring = 64 points from angle 0 (+x) counter-clockwise, its band's inner edge the first hole (64 points); arc = outer edge right end → left end in 32 pieces, then inner edge left → right (66 points); top-rounded = bottom-left, bottom-right, then the arch right → left in 32 pieces (35 points). Easiest: port `shapePolygon` / `shapeHolePolygons` from `maker-cad/src/importFormat/shape.ts` (~40 lines, no dependencies).
- **Exact profile:** true arcs for all three; we write them into `.exact.dxf` (R12 bulges). For your `tcf.profiles[…].exact` use the same loops: ring = two semicircle arcs (+ a circle hole), arc band = arc · line · arc (clockwise) · line, top-rounded = 3 lines + 1 arc.
- **Sample (validates, 0 warnings):** `maker-cad/docs/examples/profile-shape-1.2.json`. One part per kind:
  ```json
  { "id": "edge-band", "kind": "extrusion", "dimensions": { "depth": 30 },
    "profile": { "shape": { "kind": "ring", "width": 1200, "height": 1200, "thickness": 60 }, "outer": [ …64 pts… ], "holes": [ [ …64 pts… ] ] },
    "bind": { "profile.shape.width": "diameter", "profile.shape.height": "diameter", "profile.shape.thickness": "band" } }
  { "id": "arched-rail", "kind": "extrusion", "dimensions": { "depth": 22 },
    "profile": { "shape": { "kind": "arc", "width": 900, "rise": 80, "thickness": 70 }, "outer": [ …66 pts… ] },
    "bind": { "profile.shape.width": "span", "profile.shape.rise": "rise", "profile.shape.thickness": "railWidth" } }
  { "id": "arched-back", "kind": "extrusion", "dimensions": { "depth": 19 },
    "profile": { "shape": { "kind": "top-rounded", "width": 900, "height": 520, "rise": 120 }, "outer": [ …35 pts… ] },
    "bind": { "profile.shape.width": "span", "profile.shape.height": "backHeight" } }
  ```
- **Tested** (`scripts/test-shape-kinds.ts`, 20 checks): schema + importer accept the sample; outlines, holes and exact arcs regenerate from bindings (diameter 1300 → band Ø1300 / hole Ø1180; rise 120; backHeight 600); `.exact.dxf` has the true arcs; export writes `1.2` (and still `1.1` / `1.0` when that's all a file needs); out-of-range `rise` / `thickness` are errors with the limit in the message; an unknown kind loads from the inline outline with a warning.
- Our `maker-cad.ready` postMessage now says `formatVersion: "1.2"` (the newest we read).

## 8. Detailed geometry and materials: what we render (nothing new for you to send)

- **Geometry:** send slats, spindles, posts, tenons and panels as ordinary parts (box / cylinder / extrusion, one part each, own id). We share one geometry per identical shape and draw 4 or more identical parts with the same material as one instanced mesh, with all edge lines merged. A 500-part stress piece (360 slats, 60 spindles, 24 arched rails as `arc`, 48 through-tenons) draws in 36 calls instead of 1001, and picking, selection, the inspector and the photoreal export still work per part. Curves: use the 1.2 kinds above, or a dense inline `outer` (no point limit).
- **Materials:** every slot renders with a PBR look in the default view, picked from (first match) your `appearance` hint, then keywords in `slots[…].catalogId` / vendor `productId` / name / species / finish (e.g. `leather:saddle-tan…` → saddle tan leather, `stone:thinslabz.stone-calacatta-gold` → veined Calacatta, `metal:…copper…` → copper, `wood:walnut.flat` → walnut), then a fallback per kind. Descriptive catalog ids are all we need. Unmatched slots fall back by kind and colour (never a flat beige).

## 5. What would help us next

- A feature-scoped profile switch (§3 #4), or a confirmation that it isn't needed.
- Confirm the round-trip details (§4 #10) and the off-feature questions (§3 #5).
- Whether `step` counts from 0 or from `min` (§2).
- A real hardware/leather vendor id list (like `materials-launch.json` for stone), so we can name vendors instead of echoing ids.
- One example with a **metal** accent (HN Deco Metal sheet or band) and a `stone-panel-frame` chair back, to exercise the treatments we haven't seen yet.

## 9. slotSwap and inlays: what we found across your exports (Oct 18)

We checked all 40 `slotSwap` off/on pairs under `tmp/phase1b/{sweep,toggle}` (read-only; `scripts/check-slotswap-pairs.mts`). Each pair was checked both ways: our `setAccent(off)` on your on-export against your off-export, and `setAccent(on)` on your off-export against your on-export.

- **38/40 match on every part** (material and dimensions).
- **Cabinet `metal-base-metal-legs` sends `slotSwap.parts: []`**, yet your off-export does switch `plinth*` to `wood-primary`. When `parts` is empty, we now swap the feature's own `parts` minus `creates`. Please send the list explicitly, or confirm that rule.
- **Lounge `metal-legs-metal-legs` (variants 2) does not match.** Your off-export turns the legs from a 32 mm square `box` (metal) into a 32 mm `cylinder` (turned wood) with different edges and grain. Nothing in the on-export says that, so we can't reproduce it. We need a field telling us the off shape, for example the off-state part definitions. Please name it; we won't guess.
- **Inlays and inset panels drawn flush** (bed qa-bed `rail-*-inlay`): the host rail stays a full box, and the strip shares its outer face. We now detect parts that sit inside a bigger part and share one of its faces, and draw them in front. If you have a pocket or recess field for the host, send it and we'll cut a real pocket for the cut list and CNC.

### 9.1 Your answers, implemented (Oct 18, 2 AM)

* offState / onState: read and applied both ways; written back as the mirror after a switch. Only live part ids are written (a shared part that another feature's switch made dormant is left out).
* slotSwap.parts: used as listed; an empty list is a warning. No fallback.
* recess[] / createdRecess / cutList pockets: read, bound, pocketed in our meshes, shown on cut rows, written back.
* One ask: `offState.adds` parts arrive without tcf.parts extras (role, assembly). After a switch we write a stand-in tcf.parts entry (role and assembly borrowed from a created part of the same group). An `addsExt` map, like `createdPartsExt`, would let us write yours instead. Also: on example-1b-table-stone-accent-v1 the off-only part `top` has the same id as the assembly `top` (your checker flags it in the off state).

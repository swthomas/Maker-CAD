# Maker CAD

A browser CAD tool: a sketch + extrude editor, a viewer and editor for furniture pieces handed over as parametric parts
(the `maker-cad.import` format), and a fabrication exporter (STEP, STL, DXF, and one zip for a laser-cutting shop such as
SendCutSend). Vite + TypeScript + three.js, with manifold-3d for booleans and replicad / OpenCascade for the optional B-rep
kernel. Everything runs in the browser; there is no server component beyond the Vite dev server. Not affiliated with any
furniture brand.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc + vite build into dist/
```

`npm install` also installs the dev-only test dependencies (headless-gl, jsdom, occt-import-js ...). Developed on Node 20 (the version this was last run with).

## Folder map

| Path | What is in it |
|---|---|
| `src/` | the app. `main.ts` boots it; `extrudeView.ts` is the three.js viewport; `sketch*`, `bodies.ts`, `csg*.ts` are the sketcher and booleans; `importFormat/` reads `maker-cad.import`; `fab/` is the fabrication export; `render/` is materials and the realistic / photoreal paths; `kernel/` is the OpenCascade worker; `recliner*.ts`, `mechanism.ts`, `linkage.ts` are the Mission recliner |
| `docs/` | `import-format.md` (the file contract), `ARCHITECTURE.md`, `CHANGELOG.md`, roadmap and audits, `hashes/` (protected-file lists) |
| `scripts/` | tests (`test-*`, `ui-*`), exporters (`export-fab.ts`, `export-samples.ts`), `snap.mts`, `check-protected.sh`, `audit-upload.sh`, `make-upload-branch.sh`; `scripts/lib/` the headless-gl and jsdom harness; `scripts/fixtures/` test inputs (including `design-json/`) |
| `public/` | served as is: `examples/` (importable pieces), `hdri/` (image-based lighting) |
| `media/` | the recliner's published outputs (fab packages, STL, DXF, stills); hash-locked, see below |
| `tools/` | offline generators (design notes, renders, Blender photoreal script in `tools/blender/`) |
| `spikes/brep/` | the OpenCascade kernel spike |

## Sketcher and exports


- Line / Rectangle / Circle. Drag, or click then type: **line** = length ⇥ angle, **rect** = W ⇥ H, **circle** = Ø ⇥ r. Enter commits, Esc cancels. Lines chain until Esc. Fields accept `120`, `2in`, `3/4"`, `5cm`, `300/2`.
- Snap to an adaptive grid (scale bar bottom-right) and to endpoints. Middle/right/Alt-drag pans, the wheel zooms, **Fit** (F) frames the sketch.
- Properties panel for the selection: line X1/Y1/X2/Y2/Length/Angle, rect X/Y/W/H, circle centre/Ø, plus extrude depth. Every edit is one undo step.
- Line constraints: **H**, **V**, **Lock length**.
- **Depth** box + **Extrude** (closed rect → box, circle → cylinder). Edit depth afterwards in the panel.
- **Units** mm / in (display and entry only; geometry is stored in mm).
- **Export STL**: binary, mm, Z up. Covers the extruded solids, plus the recliner at its current pose when shown.
- **Export DXF**: R12 (LINE / CIRCLE / closed POLYLINE) or R2000 (LWPOLYLINE), mm, `$INSUNITS 4`.
- **Sample** adds a 300 × 200 board sketch.
- **Holes and cuts** (manifold-3d CSG): closed rects/circles fully inside an extruded profile become through-holes. The **New body / Cut** choice next to Extrude makes a Cut prism (typed depth, from the top face) that subtracts from every body it overlaps. STL, STEP and fab exports all use the boolean result.
- **New / Open / Save**: projects save as versioned `*.makercad.json` (shapes, constraints, solids with op/depth/material, units, depth box, op choice, recliner on/off and lever). Open is one undo step. The document autosaves to localStorage and is restored on reload.
- **Export STEP**: AP214 ASCII, faceted B-rep (one `MANIFOLD_SOLID_BREP` per connected shell, coplanar triangles merged into polygonal planar faces). Opens in FreeCAD/Fusion/SolidWorks as solids, but curved faces are facets (cylinders are 48-gons), not true analytic surfaces.
- **Fabrication export**: one zip with `metal/` (DXF + STEP + STL per flat part, filename `name_material_T.Tmm_qtyN.dxf`, single closed outline + hole circles on layer CUT, R12, mm), `wood/` (largest-face DXF + STEP + STL), `hardware/`, `upholstery/`, `manifest.csv` and `README.txt`. Identical parts are grouped (rigid motion + mirror). Works on any sketch; includes the recliner when shown. Set each solid's material in the properties panel.

## Import a piece from Thomas Custom Furniture

Open `http://127.0.0.1:5173/?import=<absolute url>` (files on :3000 at `/exports/cad/*.json`), use **Import**, drop a `.json` on the window, or `postMessage({type:'maker-cad.import', payload})` from the site. Spec: [`docs/import-format.md`](docs/import-format.md). The site's interim `tcf-cad-neutral-0.x` format is accepted through a built-in adapter.

## The `maker-cad.import` format and Bench's `tcf.design`

A piece arrives as JSON: millimetres, +Y up, +Z to the front, each part positioned by its centre, with materials, parameters,
joinery and (from 1.1) parametric profile shapes. The full contract is [`docs/import-format.md`](docs/import-format.md), with
a JSON Schema in `docs/import-format.schema.json`. Ways in: `http://127.0.0.1:5173/?import=<absolute url>` (direct fetch, then
the dev server's loopback proxy `/__import`), the **Import** button, dropping a `.json` on the window, or
`postMessage({type:'maker-cad.import', payload})` from an allowlisted opener. The older `tcf-cad-neutral-0.x` interim format is
read through a built-in adapter (`src/importFormat/bench.ts`).

Bench (the furniture site) writes `tcf.design` 2.x, a strict superset of the import format: extra blocks (cut list, BOM, accents,
precision, suppliers, per-part tags such as `tenonEndOf`) sit under a `tcf` extension that 1.x readers ignore. All wire names for
those blocks live in `src/importFormat/extensions.ts` (reader) and `tcfWrite.ts` (what Maker CAD writes back after an edit: a new
revision, updated cut list and dimensions). See "Extension blocks" in the format doc.

## STEP, DXF and the SendCutSend flow

- **STEP** (`src/step.ts`): AP214 ASCII, one faceted `MANIFOLD_SOLID_BREP` per body, coplanar triangles merged into planar faces.
- **DXF**: the sketch (`src/dxf.ts`, R12 or R2000) and flat parts (`src/fab/dxf.ts`).
- **Fabrication zip** (`src/fab/`, the Fabrication export button, or `scripts/export-fab.ts`): one DXF per flat metal part, sized to
  the stock thickness it was designed for (the sheet-metal presets in `src/sheetmetal/rules.ts` carry SendCutSend's A36 .250" / .313"
  and other stock), plus STEP and STL per part; wood, hardware and upholstery folders; `manifest.csv` (the parts list: material,
  thickness, quantity, notes, supplier / stock for metal); the cut list for imported pieces (cut lengths follow parameter edits,
  `cutListOf`); a shop README; all in one zip. Identical parts are grouped. `media/sendcutsend/` and `media/fab/` are the recliner's
  published package. No prices are quoted: the SendCutSend uploader gives the instant quote.

## How the renderer works

The viewport is a three.js scene (`src/extrudeView.ts`, `src/parts3d.ts`). Each imported part becomes a mesh with the material of its
JSON slot, chosen by `src/render/importLooks.ts` (the part's own hint, then keyword rules over catalog id, species, finish) from the
shared appearance library (`src/render/materials.ts`, built into three.js physical materials by `threeMaterials.ts`; the same table
feeds the Blender script for photoreal renders). The camera's near and far clip planes follow the scene on every render
(`src/clipPlanes.ts`, `src/sceneClip.ts`, called from `ExtrudeView.syncClip`), so thin parts do not z-fight and close-ups are not cut.
Parts let flush into a bigger part (inlays) are drawn with a polygon offset (`flushInlays`, `src/importFormat/shape.ts`); parts buried
inside another solid (leg end blocks in a copper sleeve) draw only their exposed faces (`src/innerParts.ts`, `src/buriedEdges.ts`).
Details are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

The tests draw the real view in node: `scripts/lib/glView.ts` runs `ExtrudeView` under jsdom with a headless-gl (`gl` package, ANGLE)
context, renders ID-colour passes into a 24-bit depth target and compares them with an exact reference. `GL_BACKEND=swiftshader` uses
SwiftShader's CPU rasteriser taken from an installed Chrome / Chromium (as a library, no browser is started).

## Tests

```bash
# The outer npm CLI writes a compile cache before it reads the repo
# (lib/cli.js → module.enableCompileCache() on its first lines).
# Disable that, or point the cache at a private dir:
NODE_DISABLE_COMPILE_CACHE=1 npm test
# or: NODE_COMPILE_CACHE=/tmp/private-ncc npm test
npm test                # same suite without the env (the wrapper still disables the cache for its inner run)
npx tsc --noEmit        # type check
npm run check:protected # the hash lock below
sh scripts/audit-upload.sh   # what would go to GitHub: size, secrets, session ids
npm run snap -- --import <file> --view iso --name foo   # the snap loop
```

A relative `TMPDIR` is resolved against the current working directory, so
`cd` into this repo and `TMPDIR=rel-npm-nodis npm test` would write that
cache *into the tree*. The wrapper (`scripts/run-npm-test.sh`) then refuses
the relative path (exit 1), but npm has already written the files: that
write cannot be stopped from inside the repo. A `package.json` script prefix
(`NODE_DISABLE_COMPILE_CACHE=1 …`), a repo `.npmrc` (including `node-options`),
and any preflight in the wrapper all run too late. Proven 2026-11-10
(America/Denver), Node v24.22.1, npm 11.21.1, `NODE_DISABLE_COMPILE_CACHE`
and `NODE_COMPILE_CACHE` unset:

- `TMPDIR=rel-ver npm --version` from this repo → `$PWD/rel-ver/node-compile-cache/v24.22.1-x64-*/` (79 files, 81 entries, 2 cache directories). The same command from a non-repo cwd writes 70 files (72 entries). Relative-TMPDIR compile cache is npm's own behaviour before any of our code runs.
- `TMPDIR=rel-npm-nodis npm test` (even with a script-prefix disable or a repo `.npmrc`) → `$PWD/rel-npm-nodis/node-compile-cache/v24.22.1-x64-*/` (95 files, 97 entries).
- `NODE_DISABLE_COMPILE_CACHE=1 TMPDIR=rel-dis npm --version` → nothing written.

Only the caller's environment set *before* invoking npm prevents it. This is
not claimed fixed. Interim: plain `npm test` with an absolute `TMPDIR` still
adds ~96 entries to `$TMPDIR/node-compile-cache` for the same reason; use
`NODE_DISABLE_COMPILE_CACHE=1` (or a private `NODE_COMPILE_CACHE`).

The `npm test` wrapper kills a leftover suite group only when it can prove
the group is this run's: a per-run `MAKER_RUN_NONCE` in the process
environment (set on spawn) or a watchdog HMAC of the recorded pid and
`/proc` start time (stat field 22). Cwd and "any env value under the owned
folder" are not enough. The nonce is also the HMAC key, and it is held in
three places a same-user actor can read: the environment of every run
process (`MAKER_RUN_NONCE` / `MAKER_NPM_TOKEN`, readable from
`/proc/<pid>/environ`), and the owned folder's marker file
`<TMPDIR>/maker-npm-*/.maker-npm-run`, which stores it in plain text
(mode 0600, so only the same uid can read it; it lives until the wrapper
removes the owned folder at exit). With the key, such an actor can start a
process carrying `MAKER_RUN_NONCE=<nonce>`, write a forged
`pid starttime HMAC(nonce, pid:starttime)` record, or rewrite
`/proc/self/environ` through `/proc/self/mem`, and the wrapper will then
group-kill that process as its own (Gauge r143 E5 / E6). That residual is
accepted; the wrapper does not try to close it.

**The snap loop**: with `npm run dev` running, open `http://127.0.0.1:5173/?snap=1` in a browser. `npm run snap` then asks that tab for a
real-GPU snapshot of an imported file at a view / focus / zoom / orbit and saves it in `media-dev/snaps/` (git-ignored; loopback only).

**Protected files**: the Rev 7 recliner sources, `media/` and the fab zips are hash-locked (`docs/hashes/rev7-protected.sha256`,
346 files; `npm run check:protected`). Two of them, `media/import-sample.json` and `media/import-live-table.json`, had a real customer
session id in a `source` path. The public copy on the `upload-clean` branch carries them with that id replaced by `qa-sofa`;
`docs/hashes/rev7-scrubbed.sha256` pins those two scrubbed files, and `scripts/check-protected.sh` accepts only the
scrubbed hash for them (and refuses a scrubbed copy that still holds a UUID). The unscrubbed originals are
sha256-denylisted in `docs/hashes/rev7-denied.sha256` and fail the check if they come back. The same two hashes are also
pinned as compiled-in constants in `scripts/test-import.ts`, which checks them against the `e0f642f` blobs in git (in
memory; the originals are never written to disk). That suite needs the `e0f642f` git history, so without it
`test-import` fails and `npm test` is 63/64, by design. Editing the denylist file alone cannot switch the guard off:
`scripts/check-protected.sh`, `scripts/test-import.ts`, and `docs/hashes/rev7-denied.sha256` are themselves in the hash
lock, and a constants+file edit still fails because the pins must match `e0f642f`. The denylist parser normalises CRLF,
trailing space and `media/./` paths, and fails on a malformed line. Every other file must match its lock.

The lock file itself is pinned too (Gauge r146 #1): `check-protected.sh` and `test-import.ts` both compile in
`OFFICIAL_LOCK_FILE_SHA256`, the sha256 of `rev7-protected.sha256` byte for byte, so editing a protected file and its own
lock line together, or a whitespace-only lock edit (trailing space, tab, CRLF, blank line), fails with
`FAILED (lock file hash mismatch)`. The one exception is the 64-hex hash field of the two lines that lock those two
scripts: it is read as 64 zeros for the pin. A script that holds a hash of the lock can't also have its own hash inside
that pinned lock (each edit would change the other). Those two lines are still held by the per-file check. To change
either script, edit it, update its lock line and commit both in one reviewed commit; the pin stays the same. Changing
any other lock line means updating the pin in both scripts (and so their own lock lines) in that same commit.

## Scripts

- `npm run export:fab` regenerates the recliner fab package under `media/` (a hash-locked folder: do not run it casually).
  `npx tsx scripts/fab-preview.ts` plots every recliner flat DXF (parsed back) to `media/fab-preview.png`.
- `npx tsx scripts/render-import.mts` writes a still of an imported piece to `media/import-sample.png`.
- `npm run dim:audit` compares the drawn geometry with the JSON dimensions.
- `npm run check`, `export:samples` and `render*` regenerate `media/`; run them only when you mean to.
- `sh scripts/make-upload-branch.sh` builds the single-commit `upload-clean` branch (never pushes).

## Mission recliner (parked)

This is the original demo model and is parked: no new work, its sources and published files are hash-locked. The 3D view opens on a Mission / Morris chair. **Back** buttons put the rod in one of the 4 notches (15/24/33/42°, ←/→). The **Footrest** slider goes from stowed to level (↑/↓). **Recliner** shows or hides it, and that also controls whether it goes into the STL. The geometry lives in `src/recliner.ts`. Design notes, cut list and hardware list are in `media/`.

```bash
npm run check           # recliner kinematics + all-pairs clearance, export:samples, npm test
npm run export:samples  # media/sample-sketch.dxf, media/recliner.stl, recliner CSVs
npm test                # sketch unit tests, STL/DXF validation (dxf-parser), jsdom UI smoke test
npm run render          # headless-gl stills/orbit video + DXF plot (needs `gl` in /tmp/render-deps)
```

## License

Copyright (c) Seth Thomas. All rights reserved. No licence is granted to use, copy, modify or distribute this code or its media
without written permission.

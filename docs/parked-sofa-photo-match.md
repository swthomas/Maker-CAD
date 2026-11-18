# Parked: sofa photo-match work (Seth, Nov 16 2026, 9:20 PM MT)

Seth ruled: "Accept the sofa look as good enough at roughly master's level."
All sofa photo-match work is stopped. Nothing below is merged; merging any of it
needs a separate call from Seth via Grok Bot. Branches and worktrees are kept.

## R23 face-direction shading (sofa cherry + saddle-tan leather)
- Branch `mill/r23-sofa-face-shading-try6` @ `6d25e69` (worktree /tmp/mill-wt-r23try6), from try5 `de5cc45`.
- Scope: FACE_SHADE_LOOKS = cherry #5b3524 and leather-saddle-tan #9b5b33 only; all other parts bit-identical.
- Gates at 6d25e69: tsc 0, npm test 64/64, gl-view 100/0, test-import 131/0, build 0, check:protected 346.
- Last grade: Gauge r168 FAIL (/workspace/qa/r168/section.md).
  - Passed: far arm dE 1.11, uprights 1.52, crest held, mutants 5/5, locality.
  - Failed: leather reads as grey tweed speckle (front dE 11.63; try5 was 0.97);
    rg-seth.cache dE 12.51; seat-top highlight speckle; no crease lines;
    right front leg dE 5.31; back slats dE 23.49; all-cherry dE 2.33.
- If resumed: start from try5's leather colour (de5cc45 leather was dE 0.97 front),
  keep try6's cherry commit 9f3d067 (arm/uprights), then real creases and a front sheen band.
- Earlier tries: try5 de5cc45 (r164), try4 42bff34, try3 9d902ca, try2 a830e02, try1 771e57e.

## Calacatta v7c / Nero panel seeding
- Branch `mill/r143-panel-seed-try4` @ `5ae449a` (worktree /tmp/mill-wt-panel-r158).
  5ae449a reverts 433d168 (v7c irregular fracture). Frame matches r161's 0cbdce0.
- Includes: top-level `photoTarget` gate (import format 1.4, off by default; Bench mirrored
  on tcf-site sofa-hook 859995b), Nero master-pattern cuts anchored with stoneCutAt,
  Nero thin-edge UV nudge, F19-F26 tests.
- Gates at 5ae449a: tsc OK, npm test 64/64, gl-view 108/0, build 0, check:protected 346.
- Last grade: Gauge r169 FAIL (/workspace/qa/r169/section.md).
  - Passed: seams gone, catalogue 26/26 byte-identical, photoTarget on/off, right gold.
  - Failed: crossing gold/grey lattice is back (left coherence 0.567 vs photo 0.322),
    pooled dE00 2.27 (master 2.08), left/right dark too light.
  - ec03786 (r166) broke up the lattice but added hard seams. A next try would need
    ec03786's de-latticing without straight fracture edges.
- Accepted deviations (Grok Bot interim): dining right inlay lit p95 and 1.21x bright share;
  v7c left grey (~23 vs 18.5) is a known gap, F9 not loosened.

# Changelog

All notable changes to Maker CAD. Dates are America/Denver.

## 2026-11-16 02:50 MST · The lock file is pinned byte-exact (Gauge r146 #1)

- Gauge r146 found two edits that passed check:protected (346) and test-import (131/0). One was editing
  src/fab/recliner.ts and updating only its own lock line. The other was a whitespace-only edit of
  rev7-protected.sha256. Both now fail with `FAILED (lock file hash mismatch)`. The new pin is
  `OFFICIAL_LOCK_FILE_SHA256` (fca1548d…). It is compiled into check-protected.sh and test-import.ts, alongside the
  lock-path pin (9d3bf7ed…) and the denylist pin (cb048ed4…), and is checked after them (87c4e11).
- Chicken-and-egg: the two scripts that carry the pin are themselves in the lock. So the pin covers every lock byte
  except the hash field of those two lines, which is read as 64 zeros. The per-file check still holds both scripts to
  their lines. To change either script, edit it and update its lock line in one reviewed commit. Changing any other
  lock line means updating the pin in both scripts, and their two lock lines, in that same commit.
- Canary on synthetic /tmp trees, all three as Gauge asked:
  - file + its lock line → FAIL;
  - whitespace-only lock edit (trailing space, tab, CRLF, blank line) → FAIL;
  - untouched → PASS.
  On temp copies of the official hash lists: the recliner.ts line rewritten → FAIL, and a trailing space → FAIL.
  test-import: 131 → 143 checks. Still 346 locked files, root hash unchanged, recliner files untouched.

## 2026-11-02 23:45 MST · No red shift in a low bay (v7 right-wall wedge back to 35f323f)

- Gauge r61 (a21418f): the albedo^6 red shift took v7's right-wall wedge from ΔE00 2.08 to 2.80 (L 1.09 against the
  photo's 3.53), and its bay-rear hue from 45.6° to 40.2°, past the photo's 45.0°. In liteAO.ts, a case side wall in
  a low bay (`cavLowBay`, the CAVITY_FLOOR_BAY_MM closed niche the light barely enters) now keeps the albedo² tint;
  elsewhere the shift is unchanged. Program key case-ao-14n6k1.4.
- Tab-relative only, not Gauge numbers: on real-tab snaps of all 13 pieces, v7 is pixel-identical to 35f323f (0 px)
  and bsv2 is pixel-identical to a21418f (0 px), so the bsv2 inner side R gain is kept. The other 11 pieces are 0 px
  against e024fdf. Gauge-table rows: 0 worse against 35f323f, a21418f or e024fdf. Gauge's own figures for this commit
  are still to come.

## 2026-11-02 23:24 MST · Case-side bounce shifts toward red at the same luminance (bsv2 inner side R hue)

- Gauge r60: the photo's lit faces read 71.5–76.6° and its shaded faces 51–63°. Ours held about 70° everywhere,
  because a bounce tinted by the wood's own colour keeps the wood's hue. Repeated bounces off wood saturate toward
  its dominant channel, so in liteAO.ts the case-side tint now uses albedo^CASE_BOUNCE_N (6). The tinted indirect
  light is then rescaled to the luminance the albedo² tint gives, so mostly the hue moves (Gauge r61: L 33.47 → 33.35). The tint applies
  only where `caseSide()` and occlusion already pass. The base material is unchanged. Program key case-ao-12n6k1.4.
- Gauge r61 (Chrome renders; lr61 / m61 / hue61). 0 rows are worse against 35f323f or e024fdf:

  | bsv2 inner side R | photo | 35f323f | this |
  |---|---|---|---|
  | L (hue box) / a* / b* / hue | 22.3 / 19.48 / 24.41 / 51.4° | 33.47 / 10.14 / 27.34 / 69.7° | 33.35 / 12.77 / 27.84 / 65.4° |
  | ΔE00 | – | 11.91 | 10.36 |
  | ratio / matched-L | – | +78.2% / 7.96 | +76.2% / 5.94 |

  | total | 35f323f | this |
  |---|---|---|
  | sum of abs ratio error | 603.3 | 601.3 |
  | sum of matched-L | 75.93 | 73.91 |

  The face still fails strict (it is 14.0° too yellow). The other shaded bsv2 faces (top shadow 71.2°, lower bay 70.1°,
  side panel 70.4°) and the lit faces are unchanged.
- v7 is not unchanged. The bay-rear row keeps +60.9% / 1.38, but its hue moves from 45.6° to 40.2°, overshooting the
  photo's 45.0°. The right-wall wedge's ΔE00 goes from 2.08 to 2.80 (L 1.09 against the photo's 3.53, hue 26.7° → 19.5°,
  r61 method). This is a regression, being worked on.
- Pixel diff (Gauge r61, any RGB > 0):
  - the 11 non-case pieces are 0 px against both e024fdf and 35f323f;
  - bsv2 changes 21,833 px (c45) / 51,204 (full frame), on the two upper-bay right walls and their floor-edge strip;
  - v7 changes 7,679 / 22,250, on the right inner-wall wedge.
- Tab-relative only (not Gauge): an earlier try matched luminance on the tint, before multiplying by the light. It
  raised L and made the inner side R ratio worse, so it was not kept.

## 2026-11-02 22:59 MST · Case-side tint only on real case interiors, piece-frame normal, two-bounce colour

- Gauge r59 (32929f0 FAIL): the in-case tint leaked onto parts that are not case interiors (Gauge r60 any-diff
  counts vs e024fdf, sheet / full frame: sofa29 61 / 138, sofalive 387 / 882, qasofar17 809 / 2016, lounge
  597 / 1371 on the spindle sides, dresser 679 / 1511 on the drawer side edges, bed 679 / 1454 on the head-panel
  edge, qabed 55 / 96; r59's L>2 counts were too low),
  and it weighted by world |n.x|, so a piece turned 90° would lose it. In liteAO.ts, `inCase()` × |n.x| is replaced by
  `caseSide()`, which finds a side wall from the occluder boxes alone, in the piece's own frame. A face qualifies when:
  - its main axis is horizontal, and the point CASE_PROBE_MM (40) into the bay is in the open;
  - an occluder wall at least CASE_BAY_MM (150) deep lies within CASE_WALL_MM (20) behind the face. This rules out
    spindles, stiles and door edges, while keeping a side frame's rails;
  - there is a box straight above and below the probe point;
  - the opposite wall is CASE_BAY_MM–CASE_BAY_MAX_MM (150–1000) across. This rules out drawer sides, bed posts and
    settee arms;
  - there is a back on exactly one side along the face, at least CASE_DEPTH_MM (40) away.
- The tint is now two bounces: indirect × mix(1, albedo², …). CASE_BOUNCE_K stays 1.4. Program key case-ao-10.
- Fixes the 22:31 entry: its v7 gain is the right side wall, not the bay rear. The back panel is unchanged.
- Gauge r60 (Chrome renders; lr60 / m60). 0 rows are worse vs 32929f0 or e024fdf:

  | row | e024fdf | 32929f0 | this |
  |---|---|---|---|
  | bsv2 inner side R, ratio / matched-L | +121.5% / 9.06 | +88.6% / 8.26 | +78.2% / 7.96 |
  | bsv2 inner side R, ΔE00 (L) | 18.16 (42.0) | 13.28 (35.7) | 11.91 (33.3) |
  | v7 bay rear, ratio / matched-L | +450.0% / 10.17 | +82.6% / 4.12 | +60.9% / 1.38 (passes) |
  | v7 bay rear, ΔE00 (L) | 10.99 (9.4) | 4.16 (3.1) | 1.40 (2.7) |
  | sum of abs ratio error | 1035.7 | 635.4 | 603.3 |
  | sum of matched-L | 85.82 | 78.97 | 75.93 |

- Pixel diff (Gauge r60, any RGB > 0). Against e024fdf, 11 of the 13 pieces are 0 px over the full frame: lounge,
  dresser, bed, qabed, sofalive, qasofar17, sofa29, ct6, rb1, r22rb1 and qarb1steel. What changes:
  - bsv2: the upper bays' two right walls (11,629 px at ΔL −8.05 and 10,806 px at ΔL −7.77) and a 56 px strip at the
    upper-bay floor edge (ΔL −0.58). The door gaps are unchanged from e024fdf (0 px);
  - v7: the right inner wall wedge, 8,150 px at ΔL −8.44. Under it, L reads 0.8 against the photo's 3.5, so it is now
    slightly darker than the photo. The rest of the bay-rear box (median L 2.75) is unchanged.
- Hue barely moves (Gauge r60: inner side R a* 10.1 / b* 27.3, 69.7°, against the photo's 51.4°). The wall's colour there is mostly
  direct light on the albedo; raising K to 3.0 changed it by under 0.5 on tab snaps (tab-relative). Turning it further would take a hue shift
  that is not the wood's own colour, so it is left.

## 2026-11-02 22:31 MST · Case side walls bounce their own colour (bsv2 inner side R, v7 right side wall)

- Gauge r57 (e024fdf FAIL): bsv2's inner side R read +121.5% / matched-L 9.06 (render L 42, a* 9 against the
  photo's L 22, a* 20). Two causes in liteAO.ts:
  - The inside-a-case test (a box straight above and below) ran 2 mm off the face. bsv2's framed side has its panel
    face at x 441 and the shelves stop at 419, and its 19–22 mm rails fall under AO_MIN_MM, so the side read as
    outside the case. The new `inCase()` probes CASE_PROBE_MM (40) along the face's main axis instead.
  - Inside a case, a side wall's (normal ±x) occluded indirect light now takes the wood's colour:
    indirect × mix(1, albedo, min(1, occ × CASE_BOUNCE_K) × |n.x|), with CASE_BOUNCE_K 1.4. Program key case-ao-8.
- The back panel is left alone. Applying the bounce to every in-case face took bsv2's top shadow from +109.2% to
  +59.0%, but mid-lit went from −4.5% to −15.3% (matched-L 3.40 → 4.48), so that version was not kept.
- Measured on real-tab snaps (`npm run snap`, ?debug=view, all 13 pieces, Gauge r57 lr57 boxes), against a fresh
  e024fdf snap from the same tab session (tab-relative; see the 22:59 entry for Gauge r60's numbers):

  | row | e024fdf | this |
  |---|---|---|
  | bsv2 inner side R upper, ratio / matched-L | +120.0% / 9.06 | +87.1% / 8.50 |
  | bsv2 inner side R upper, ΔE00 (L) | 17.66 (42.0) | 13.42 (35.7) |
  | v7 bay rear (wall/back), ratio / matched-L | +451.6% / 10.27 | +60.9% / 3.59 |
  | sum of abs ratio error | 1087.0 | 663.4 |

  Correction (r59): the v7 gain is the bay's right side wall, which the "bay rear (wall/back)" box takes in; the back
  panel is unchanged.

  No row is worse at 2 dp: 0 for ΔE00, ratio and matched-L. bsv2 top shadow (+109.2% / 6.91), mid-lit
  (−4.5% / 3.40) and v7 bay floor (−46.4% / 3.49) are unchanged. Lounge is unchanged at R 3.39 / L 3.38.
- A bsv2-only snap from the reopened tab showed copper L 2.72 → 2.88 even at clean e024fdf. That was tab drift:
  the full fresh baseline matched the old one exactly.

## 2026-11-02 20:48 MST · Cavity light keeps the wall's colour (bsv2 top-shadow matched-L)

- The near-cavity term (a1084d1) darkened a case back toward grey: under bsv2's top the median a* fell 8.9 → 8.5
  against the photo's 15.5, so top-shadow matched-L went 6.93 → 7.23. The light a cavity takes away is now partly
  given back by its walls, which are the same material: the diffuse terms keep 1 − cN + cN × CAVITY_BOUNCE × albedo
  (CAVITY_BOUNCE 1.0, liteAO.ts). It is off in a low bay (the CAVITY_FLOOR_BAY_MM niche), because v7's near-black
  bay rear got worse with it on. Specular is unchanged.
- Measured on real-tab snaps (`npm run snap`, ?debug=view, all 13 pieces, Gauge r54 boxes with his 20:27 bsv2 stile
  correction: render (433,150,443,400), photo (433,150,448,400)). bsv2 top-shadow matched-L 7.23 → 6.91 (11d5822:
  6.93), top-shadow ΔE00 15.23 → 15.16. Every other table, ratio and matched-L row is unchanged at 2 dp.
- Correction to the 20:21 entry: Gauge has confirmed that the stile "edge" darkening was his box overlapping the bay
  (cavity faces at x 444–454), not the stile. He withdrew the three bsv2 ratio regressions.
- Still open on snaps since 11d5822: lounge stone R panel ΔE00 3.10 → 3.39 (b92f4dd Calacatta cast). Gauge's Chrome
  sheets have it 3.54 → 3.39, i.e. better; the snaps disagree at 11d5822.

## 2026-11-02 20:21 MST · CHANGELOG corrections after Gauge r54

- Struck the last tolerance wording: the r47 E/F entry (2026-11-01 17:58) said shifts "within 0.5 ΔE" were accepted.
  Withdrawn the same way as the 6b75f3b bullet; there is no tolerance.
- Corrected numbers for a1084d1 (the 20:02 entry below). Those figures came from headless-gl renders and do not match
  Gauge's Chrome renders (r54): bed head-panel-low is 2.82 at 11d5822, b92f4dd and a1084d1 alike (not 2.49 → 2.82 →
  2.49), and bsv2 top-shadow matched-L went 6.93 → 7.23, i.e. worse, not 7.53 → 7.23. r54 grades a1084d1 FAIL: the
  cavity term also darkens the bsv2 front stile's edge (x 443–446, L* 62.7 → 62.4), which moves the side, lower-bay
  and inner-R ratios the wrong way. From now on absolute numbers are reported only from real-tab snaps (`npm run snap`).

## 2026-11-02 20:02 MST · Lite view cavity term: proud neighbours, low-bay floors (fixes 6b75f3b's two regressions)

- Bed head-panel-low was darkened because the bed passes the case gate (its top rail is straight above the panel and its
  bottom rail straight below) and the panel is wide, so the rail rule let it through; the in-plane rays then found the
  rails/posts framing the panel within 60 mm. Tightened: a neighbour darkens a face only as far as it stands proud of
  it (`CAVITY_PROUD_MM` 100: smoothstep of how far the hit panel extends in front of the face), so a frame rail a few
  mm proud of a panel does nothing, while a case's shelves and sides (300+ mm deep) keep the full term.
- bsv2 upper-bay back was darkened along its floor strip (the shelf below). A floor now darkens a face only in a low bay
  (`CAVITY_FLOOR_BAY_MM` 250–300: ceiling-to-floor distance through the point): the v7 155 mm niche keeps it, a 400 mm
  bookcase bay where the key light reaches the floor strip does not. Ceiling and side terms unchanged.
- Gauge boxes vs 11d5822 (`.scratch/g52/gauge.py p9c fc`): absolute ΔE worse 0, ratio worse 0, matched-L worse 0. bsv2
  back panel (upper bay) 2.98 → 2.74 (= base), bed head-panel-low 2.82 → 2.49 (= base); kept: v7 bay rear +718.8 % →
  +423.1 % (matched-L 13.11 → 9.91), bsv2 top shadow +115.3 % → +113.2 % (7.53 → 7.23); sum |ratio error| 1314.6 →
  1016.8. Shader cache key case-ao-6.

## 2026-11-02 19:50 MST · Calacatta: neutral stone tone (Gauge r51 #12)

- New optional look field `tintCast` (materials.ts): a linear-RGB cast on the tint target, normalised so luminance is unchanged. Calacatta gets `[0.952, 1, 1.025]`: the photo's stone reads neutral-cool (a* −1.2, b* 2.3); ours was warm (a* ≈ 0, b* ≈ 4). Material colour from the photo, not a lighting change; no other look is affected.
- Gauge box swap: the lounge 'stone L' box (191,270,360,371) is withdrawn (Gauge, 19:40 MST — in our render it lands on the crest rail). Replaced, median measurement, by lounge 'stone R panel' (600,270,740,320) in both images and lounge 'stone L panel', photo (190,250,330,300) vs render stone strip (115,333,175,348). (Gauge's own values: 3.59 / 3.62; our repro of the base: 3.43 / 3.25.)
- Gauge boxes, abs ΔE00 before → after: sofalive stone L 3.46 → 2.65, stone R 2.63 → 1.44; qasofar17 stone L 3.61 → 3.03, stone R 2.93 → 0.63; sofa29 stone L 3.46 → 2.65; lounge stone R panel 3.43 → 3.35, stone L panel 3.25 → 2.83. ct6 (quartzite) and rb1 (carrara) unchanged. 0 rows worse on abs ΔE, ratio or matched-L.
- Not done: vein branching (still a diagonal lattice) and broader/more defined clouds — doubling cloud width fixed the L boxes but darkened the R boxes (sofalive R 2.63 → 3.58), so it was dropped.

## 2026-11-02 19:37 MST · Gauge r51 lighting: near-cavity darkening inside cases

- Default (lite) view, wood looks: a distance-limited cavity term (`liteAO.ts` `cavNear`, CAVITY_MM 60, CAVITY_K 0.5).
  Rays along the face's in-plane world axes find the nearest occluding panel; within 60 mm the light falls by up to 50 %
  (1 − smoothstep), so a case back is dark right under its top / shelf and recovers within a hand's width. Only inside
  a case (a panel straight above and below), and not on a rail's own faces (middle side < 100 mm). Geometry and
  orientation only, no per-material rule; stone and metal unchanged.
- Measured with Gauge's r51 boxes and methods (`.scratch/g52/gauge.py`, reproduces table51 on his images): ratio rows
  worse 0, matched-L rows worse 0, sum |ratio error| 1314.6 → 1016.8 (v7 bay rear +718.8 % → +423.1 %, matched-L
  13.11 → 9.91; bsv2 top shadow +115.3 % → +113.2 %, matched-L 7.53 → 7.23).
- ~~Taken under a +0.5 ΔE visibility tolerance~~ — withdrawn: Gauge (r54) allows no tolerance, any worse row is a
  regression. This commit made two absolute-ΔE rows worse: bsv2 back panel (upper bay) 2.74 → 2.98 and bed oak
  head-panel-low 2.49 → 2.82. Both fixed in the follow-up below ("cavity term: proud neighbours, low-bay floors").

## 2026-11-02 18:42 MST · Gauge r49/r50: Calacatta clouds and gold veins, low-confidence badge; lighting changes not taken

Harness: Gauge's r49/r50 boxes, the 13 r47 pieces, headless-gl, CIEDE2000, against the real per-commit baselines (`.scratch/g50/table-baselines.txt`, r50 item 13). The no-worse check is against 33d007d (`.scratch/g50/cmp.sh gb-33d`, worse = +0.05). Renders are in `.scratch/g47/p9c/`. Headless numbers sit a little off Gauge's tab numbers; the before→after differences are what count.

- **Calacatta (272b5e7, r50 #9):** the photo's slab is clean white with a few broad grey clouds and fine gold-brown veins (L spread 9.9 / 6.9). Ours was a uniform grey criss-cross net (spread 3.9). Changes: sparse broad drifts along the main fracture veins, a second gold accent vein family, a cooler and brighter field (`#f9fafa`, tint chroma 0.05) and a lighter net (0.5). The rule is texture only, on marble-calacatta; lighting is unchanged. L spread is now 7.1 / 7.6 and b* 4.6 → 3.4 (photo 2.3). Every Calacatta box got closer: sofalive L 4.37 → 3.46, R 2.95 → 2.63; qasofar17 L 4.50 → 3.61, R 3.08 → 2.93; sofa29 4.37 → 3.46; lounge 20.14 → 20.07. No other box moved.
- **Import panel (7c97058, r50 #11):** "the render does not confirm" notes now count as low-confidence parts. The header badge reads LOW CONFIDENCE, with a count of distinct members. The banner says "⚠ Low confidence — check this design before you build it" and lists how many parts to check. The Wood tone note is highlighted like the other design flags.
- **v7 lower bay (r50 #7), not changed:** the photo's shadowed bay floor is L 1–4. 33d's floor (L 2.7) matches it better than 0f9's (L 8.2). The chg3 box's photo L 18 comes from the grey wall seen through the open back (photo L 54.5, render 3.1) and the lit front-left floor (18.4 vs 2.7). Every variant tried made other boxes worse: a softer key shadow, a distance fade, a lower key, and more key with less env.
- **Dresser gap band (r50 #6), not changed:** the band is the key shadow from a near occluder. With no key shadow the box is 39.49, and the fade and cone variants leave it the same. The render's gap is a tall see-through where the photo shows a thin reveal, so this is a fit and geometry difference, not lighting.
- **Key/fill rig (r50 #1–#5, #8), not changed:** a global key/env ratio failed no-worse. Key 2.5 / env 0.45, key 2.3 / env 0.5 and key 3.0 / env 0.38 each improve some boxes (bsv2 top shadow 15.98 → 11.41, the v7 change boxes, the lounge change boxes, dresser drawer 6.06 → 5.30), but each makes a dozen others worse (ct6 left end 10.34 → 12.26, rb1 top 4.19 → 6.46, bsv2 inner side 18.16 → 21.45, stone mid 1.59 → 2.43). No single shared rig fits all 13 photos, and per-material rules were ruled out.
- **Regression:** tsc, npm test and check:protected pass; the recliner is byte-identical; docs/images restored.

## 2026-11-02 17:35 MST · Gauge r47 B: key-light shadow inside cases; A and the key move not taken

Under Seth's rule ("The photo wins on wood colour.") wood is judged against the photo. Harness: 13 r47 pieces, headless-gl, CIEDE2000; tables `.scratch/g48/table-*.txt`, renders `.scratch/g47/p1/`.

- **Key-light shadow (fd1baae, r47 B):** wood fragments inside a case (a box straight above and straight below) lose the key light where a box within 400 mm blocks it (`KEY_SHADOW` 1.0, `KEY_SHADOW_MM` 400). bsv2 vs the photo: top shadow 30.53 → 18.47 (L 56.1 → 43.5, photo 22.0), lower bay 11.33 → 10.97, upper bay 2.77 → 2.74. No other box moved: no wood box got worse against the photo, and stone, metal and leather are unchanged. The case test keeps the ct6 legs and the rb1 top lit (without it, FR leg +0.24 and rb1 top +0.10). A longer reach (450 mm and up) or a softer edge darkens more of the top band but pushes the upper bay and mid-lit boxes worse, because the render's lit back (L 54.9) is darker than the photo's (67.8). Wood looks move away from the JSON colour (now allowed): lounge plywood 0.59 → 11.82, bsv2 oak 7.16 → 12.35, v7 plywood 14.70 → 20.03.
- **Wood lift (r47 A), not changed:** a4, a5 and the no-lift variant all make wood worse against the photo (qarb1steel top 8.33 / 6.92 / 8.66 against 4.12 now, sofa crest 20.39 / 19.18 / 20.75 against 16.11, rb1 top 4.52 / 4.28 / 7.91 against 4.19; measured on the pre-E/F code). A wood-only key gain (×1.1, ×1.2) lifts the tops but also lightens what the photo shows darker (dresser drawer 6.06 → 6.56 / 7.25, rb1 leg 11.69 → 12.29 / 12.98, bed head panel 2.49 → 2.91 / 3.27). The tops and legs of one tint (rb1 top L 32.5 vs photo 37.3, its leg 27.8 vs 11.8) pull opposite ways, so no per-tint lift helps.
- **Front/side contrast and the ct6 left end face (r47 B), not changed:** a wood-only key direction (front-right, frontal, higher) brings the ct6 end face 10.34 → 4.05–8.73 and the dresser 6.06 → 4.22, but makes the ct6 legs (FR 3.24 → 5.46–10.28), the bsv2 front stile and the rb1 top worse, and shifts the lounge stone and rb1 copper boxes. Moving the shared key would also move stone and metal.
- **Regression:** tsc, npm test and check:protected pass; the recliner is byte-identical.

## 2026-11-02 17:29 MST · Wood colour: the photo wins (Seth's ruling)

- **Rule:** Seth ruled on 2026-11-02: "The photo wins on wood colour." When a wood look's design JSON colour and the photo disagree, the render is matched to the photo. Moving a wood look away from its JSON colour is now acceptable; making a wood box measured against the photo worse is not. Stone, metal, fabric and leather must not move, and copper patina is still parked. Written down in docs/photoreal.md ("Default-view colour targets") and at the `color` field in docs/import-format.md.

## 2026-11-01 17:58 MST · Gauge r47 E and F committed

- **Wide grain (f8edd19, r47 E) and walnut figure (386bd06, r47 F):** committed from `.scratch/g47/e1.patch` and `f4.patch` (this replaces the "not committed" notes below). ~~With both applied, every measured shift is within 0.5 ΔE of 7cffa32 (largest +0.47, dresser walnut "~wide" look vs JSON; rb1 top vs JSON 1.79 → 2.12, vs the photo 3.85 → 4.19; table `.scratch/g47/table-ef.txt`). We accepted these because 0.3–0.5 ΔE is about one RGB step and not visible~~ — withdrawn: Gauge (r54) allows no tolerance, any worse row is a regression, so these shifts (rb1 top vs the photo 3.85 → 4.19 among them) count as regressions and are not "accepted". What E and F set out to fix stands: E fixes a visible FAIL (rb1 top patchwork, dresser side moiré) and F replaces the oak-like walnut ring lines with walnut's streaky figure.

## 2026-11-01 17:42 MST · Gauge r47 C–F, I: Calacatta, end grain (B, E, F and I open; A held)

ΔE is CIEDE2000 (`qa/tools/deltae.py`) on headless-gl renders of the 13 r47 pieces, base 1ef818a. Full tables: `.scratch/g47/table-*.txt`.

- **Calacatta (d98c8a3, r47 C, also sofa-r17):** a neutral white field with dense branching grey veins (fracture network on a 0.6 m tile). A new per-look `tintChroma` lets the tint keep 35 % of the slot's chroma (88 % elsewhere). Sofa stone vs the photo: L 5.87 → 4.37, R 5.39 → 2.95. sofa-r17 stone vs the photo: L 5.71 → 4.50, R 5.59 → 3.08. Calacatta look vs JSON 2.44–2.58 → 1.09–1.24; lounge 4.96 → 4.09. No piece got worse.
- **End grain (7cffa32, r47 D):** end-grain faces keep 60 % of their chroma at the same luminance (`END_GRAIN_SAT`). ct6 rail end grain vs the photo 6.64 → 4.02 (L 21.2, photo 23.9). No piece got worse. Gauge's old "corner end grain" box sits on our front rail's long-grain face (which rail overlaps is geometry). The left end face is long grain lit by the upper-left key (lighting), not changed.
- **Interior shading (r47 B), not changed:** the box form factor cannot separate the shadow under a case top from the lit middle (bsv2 AO 0.56 / 0.58 / 0.68). A key-light shadow in the shader brings bsv2 vs the photo top shadow 30.48 → 18.81 and lower bay 11.33 → 8.13. It also moves the upper bay 2.88 → 5.48 and mid lit 11.96 → 12.70. Look medians move away from the JSON colour: lounge plywood 0.59 → 9.24, ct6 walnut 4.50 → 8.97, v7 oak 9.04 → 13.70. A softer version had 15 WORSE flags. This is the same JSON-vs-photo conflict as A. Matching the photo's front/side contrast would need the key light moved to the front-right for every piece; not tried.
- **"~wide" grain artefacts (r47 E), not committed (patch `.scratch/g47/e1.patch`):** the wide tile at 1536 × 768 has the same mm per texel as the default wood tile, and the pore and late-wood noise periods scale with the tile. The rb1 top patchwork and the dresser side moiré and bullseye are gone (`.scratch/g47/e1/zoom-*.png`). The texture mean does not change (< 0.4 %). The rb1 top box vs JSON 1.79 → 2.12 and vs the photo 3.85 → 4.19, and the dresser side box vs the photo 5.06 → 5.46, which is one RGB unit in the box mean. A wider region of the same faces measures the same (rb1 9.97 → 9.95, dresser 6.06 → 6.15). Held because of the no-regression rule.
- **Walnut figure (r47 F), not committed (patch `.scratch/g47/f4.patch`):** a `streaks` option draws long soft dark and light streaks with the grain, with the ring lines at lower contrast (walnut 0.5). Four tunings each left 6–11 WORSE flags of 0.3–0.5. These are 1-unit shifts in the median: the softer ring lines skew the median against the mean that the tint aims at. Best (f4): rb1 top vs JSON 1.79 → 2.15; sofa walnut 0.56 → 1.02; dresser drawer vs the photo 5.75 → 6.06.
- **Tapered ct6 legs from `tcf.parts[id].loft` (r47 I), not done:** a loft from that metadata would need a new part kind in the import model, a mesh path and the cut list, so it is not cheap. The fix belongs to Bench, which should emit `profile.loft` (1.3).
- **Wood lift (r47 A):** held until Seth decides whether the JSON colour or the photo wins.
- **Regression:** tsc, npm test and check:protected pass on each commit; the recliner is byte-identical.

## 2026-11-01 17:11 MST · Gauge r47: piece panel notes, URL import (A–F open)

- **Notes panel (8b28a3d, r47 G):** each note shows once, banner warnings are not repeated in the list, and the per-part `tcf.imageFit.lowConfidence` is shown.
- **URL import (725719c, r47 H):** a declined `?import=` drops the parameter at once. An autosave with no unsaved changes is replaced without asking, and other URL parameters are kept. Test: `scripts/ui-import-url.mts` (9 checks).
- **Wood lift (r47 A), not changed:** a luminance cap on the walnut/cherry lift (an experiment, not committed) brings the qarb1steel top vs JSON 3.96 → 0.76 and the dresser drawer vs the photo 5.75 → 3.76. It also moves the qarb1steel top vs the photo 4.51 → 8.33, the sofa crest 16.43 → 20.39 and the rb1 top 3.85 → 4.52. The JSON colour (L 27.8) and the photo (L 37.3) of the qarb1steel top pull in opposite directions, so the 1ef818a value vs JSON is reached only by losing the photo match. At cap 1.12 the results fall between the two and are still worse vs the photo.

## 2026-11-01 16:13 MST · Gauge r36–r45: walnut / stone / copper tone, case shading and grain, tapered legs (format 1.3), design notes and LOW CONFIDENCE

ΔE is CIEDE2000 with Gauge's method (`qa/tools/deltae.py`). All changes in the lite view's looks are lite-only; the realistic view keeps its own path.

- **Walnut (8e1da1d):** too dark and red. ct6 front border ΔE vs the JSON colour 3.87 → 0.51, vs the photo 4.39 → 3.54; ct6 walnut look vs JSON 4.70 → 1.57; sofa walnut 5.03 → 0.56. Small shifts elsewhere: rb1 steel 2.34 → 3.09, cherry 2.50 → 3.13, qa-bed oak 2.24 → 2.77.
- **Stone (3f62bcf, 8e1da1d):** soft linear clouds instead of dark wavy veins; a little lighter. ct6 stone vs the photo 3.63 → 2.02 (L 75.1 → 80.9), vs JSON 4.77 → 1.87; sofa Calacatta 3.31 → 2.40; lounge-mission 3.67 → 3.13; sofa-r17 2.44 → 2.99 (worse). Volakas stays on the Carrara look: the material pairing table is in tcf-site (not edited here).
- **Copper (5931814):** the render mismatch only (F0 lift and warm desaturation), no lift policy or patina change; no patina is drawn (the JSON has none). bsv2 look vs JSON 5.28 → 1.71, bsv2 panel vs JSON 5.31 → 2.77, vs the photo 5.68 → 4.02; rb1 table 6.02 → 4.10.
- **Cases:**
  - Grain tile (22b5bab, r45 #14): the grain no longer repeats on a long back: one cathedral on the bsv2 back instead of about 10.5 repeats.
  - Interior shading (b6dbed6, `src/render/liteAO.ts`): an analytic box form factor darkens the back and sides inside a case. bsv2 back vs Gauge's r38 reference 5.53 → 3.04 (vs the lighter photo box 4.97 → 9.62: that box sits in the photo's bright area). Metal, stone, fabric and leather unchanged.
  - End grain (9b2a36b): faces across a part's grain draw at 0.62 albedo. ct6 corner end grain L 30.8 → 23.0 (photo ≈ 17.6). The ct6 left-end face is long grain and its darkness in the photo is lighting; not changed.
  - Front post (r45 #13): render vs JSON ΔE 2.85; the rest of the gap to the photo is the JSON colour itself (JSON vs photo 10.54). Not changed.
- **Tapered legs (5db8f7c): import format 1.3, `profile.loft`.** An extrusion with `profile.loft.outer` is ruled from `profile.outer` (at −depth/2) to the loft section (+depth/2) as one closed solid: no seam, no foot-cap ledge. Validation, JSON schema, `docs/import-format.md` section, example `docs/examples/tapered-legs-1.3.json`, `scripts/test-loft.ts` (21 checks). Backward compatible: a 1.0–1.2 reader draws the prism of `profile.outer`.
- **Design notes and LOW CONFIDENCE (40565a9, Gauge r40 #16):** `tcf.notes` (read into ext.notes, never shown) and `piece.notes` are one Design notes list high in the piece panel. A LOW CONFIDENCE (or "⚠ / WARNING:") note also shows as a banner at the top of the panel and a LOW CONFIDENCE badge in its header, so it can be seen with the panel collapsed. Part notes include `tcf.parts[id].notes`. `scripts/ui-design-notes.mts` (10 checks); on Gauge's r43 coffee-table file the banner is first in the panel (the note was item 7 of 29).
- **Regression:** dim-audit 13 pieces, 0 Maker CAD-side mismatches; the clip-plane and edge tests pass; check:protected OK.

## 2026-10-26 08:02 MDT · Gauge round 18g (tag-first buried parts, eye-inside and edge tests, union-buried edge rule, two-reference depth check)

- **Sleeve fix:** the copper-sleeve fix itself (r22, "copper leg sleeves drew as wood") first landed in ff86028. This round makes it tag-first and guards it.
- **Buried parts, tags first (331d592, f7b6b10, docs in this round):** `bodyOf`, `turnedEndOf` and `shape.turnedEnd.sleeve` decide before the geometric `inHole` fallback (depth, hole, wall measure, 6 mm cap); parts with `tenonEndOf` / `turnedEndOf` / `bodyOf` get no cut-list row. Described in `docs/import-format.md`; Bench needs no change. The 18-mutant guard table has 17 caught and 1 equivalent mutant (no observable difference); mutants that first survived got fixtures.
- **Eye-inside tests (9215de5):** GL poses with the eye inside a covering solid, M50g–M55g (incl. M54g on the rb1, M52g margin), the STEP coordinate check M63g, and trim guards M36, M38, M41, M42, M56g, M58g, M62g. All caught.
- **Edge residue and the dotted leg line (c330e0b):**
  - **Cause:** the rb1 leg's core edge runs 1 mm under the corner of the 1.5 mm face slabs. No single slab holds the whole edge, so the one-solid test kept it, and its 2.6 mm stretches at the foot cap and the top showed as dots through the faces.
  - **Fix:** `dropBuried(…, union=true)` samples each edge finely (every 1.5 mm, at most 400 samples) against all near solids. An edge with no open sample goes. One with at most 20 % open samples is cut back to its uncovered runs (grown by 1.5 mm each side). Anything else stays whole. Inner parts do not use it.
  - **Result:** rb1 flagged px 56 → 19 (SwiftShader) / 21 (default); bed 18 → 0. Every undrawn point lies inside another part's real mesh (rb1 13,888 points, 0 bad). The 19–21 left on the rb1 are leg-box rims hidden by `top`, a one-pixel silhouette leak that stays; the test allows 24.
  - **Mutants M71g–M84g:** all caught (M80g and M83g first survived; the start-stretch and self-holder tests were added).
- **The 48 px rb1 allowance is gone (d6ae163):** the 43 px (16 pinstripe, 9 background / top, 4 + 4 rail / top, 3 top / top stone, the rest on leg faces) were one-pixel boundary shifts that depend on the slice ratio of the exact reference: ratios 4, 8 and 16 give 43, ratios 5–7 and 9–12 give 0 and the app frame is the same each time. They were reference jitter, not depth errors. A px is now wrong only if it differs from both the ratio-8 and the ratio-7 reference, and a per-part check requires every one of the 30 parts to draw the same px count as the reference (the pinstripe, 414 px, by name). The allowance is 0. M43 (`INLAY_OFFSET` factor 0) is still caught by the per-part check and by the stripe check.
- **Not done:** the lounge eye-inside item (342 px where `tenon-front-r` draws instead of `tenon-back-l`) was not reproduced. Gauge's pose isn't in the repo. The lounge's own eye-inside sample (48 poses) is clean. Eye at the centre of `post-bl` looking +z shows 5,768 px of `seat-deck` for `seat-cushion` (coplanar faces); not investigated.

## 2026-10-19 23:27 MDT · Gauge r22: copper leg sleeves drew as wood (r20c rb1)

- **Cause:** in Bench's r20c rb1 the wood leg end stops 6 mm short of the bottom of its 0.56 mm copper sleeve. The hem fills the rebate. `flushInlays` therefore took the end (and the end foot and the hem) for inlays let into the sleeve: they sat inside its box, flush with one end and short of the other. The view then drew them in front of the sleeve with the inlay depth bias. The sleeves read as wood, with a copper line at the floor.
- **Fix:** a part whose centre lies in a holed extrusion's hole, with the shell's wall at most `SHELL_WALL_MAX_MM` (6 mm) thick round it on every side, is enclosed by a thin shell. It is never an inlay of that shell: the shell shows and the part inside is buried.
  - The r10 rule (a part flush with both faces of a holed host fills a hole) still stands.
  - So do `pocketHoldsInlay`, the inner / buried trims and the inlay bias.
  - Picture-frame tops (wide rails round a stone field) stay inlays.
- **Classification across every tracked fixture plus the r20c file:** only the r20c rb1 changed. It lost 12 inlay pairs: the 4 leg ends, 4 end feet and 4 hems from their sleeves. Its 12 pinstripes and its top stone are still inlays.
- **New fixture:** `gauge-r22/qa-rb1-r20c.tcf.json`, with the session UUID replaced by `qa-rb1-r20c`.
- **New test:** `scripts/test-shell-sleeve.mts` (in npm test) checks the classification and the drawn look (copper, metalness 1). It also renders, through headless-gl, a close view of each leg foot and a whole-table view.
  - **Close leg views:** the sleeves draw 79,836 px, and the same with the parts inside hidden (before: 54,195).
  - **Whole-table view:** 8,297 px (before: 97).
  - No buried part is drawn over anything else, and the sleeve's base colour is copper.

## 2026-10-19 23:05 MDT · Gauge round 18f (depth rule on SwiftShader, inner-part face trims, export / inlay / eye-inside tests, kept-edge control)

- **Sofa h5 at 45–70°: only Gauge's synthetic quads fought.** No real faces did. On SwiftShader, against the exact slice reference:
  - the sofa h5 / h5b poses have 0 wrong px;
  - Gauge's 188 sofa poses have 246 wrong px in total: grid lines, depth ties, and isolated seam or silhouette pixels.
- **The cause was vertex snapping, not depth.** SwiftShader snaps vertices to 1/16 px, so a slanted triangle's whole depth plane moves by slope × snap. The depth rule now has a snap term:
  - `resolvableSeparation(z, near, θ, px) = 3 · z² / (near · 2^24) / √cos θ + px · tan θ / 8`, for θ ≤ 85°, where px is one pixel's footprint at depth z.
  - It covers Gauge's 17 configurations × 7 tilt bins, worst of 3 seeds: worst 0.27 % on headless-gl's ANGLE and 0.27 % on SwiftShader (the tests allow 1.5 %).
  - Without the snap term, SwiftShader reaches 10 %. Without either term, 38 %.
  - Facing reach is unchanged in the app's pane (near 5, fov 50). Gaps of 0.06 / 0.18 / 0.6 mm resolve out to:

    | Tilt | 0.06 mm | 0.18 mm | 0.6 mm |
    |---|---|---|---|
    | 0° | 1.29 m | 2.24 m | 4.1 m |
    | 45° | 0.49 m | 1.19 m | 2.75 m |
    | 80° | 0.10 m | 0.30 m | 0.92 m |

    `test-gl-view` checks these figures.
- **SwiftShader runs in npm test.** `scripts/lib/glBackend.ts` loads Chrome's `libvk_swiftshader.so` and `libvulkan.so.1` as libraries into a cached copy of headless-gl's ANGLE. No browser process runs.
  - The new `scripts/test-gl-swiftshader.mts` (18 checks) covers the depth rule, the real scenes, the inner parts and the inlays.
  - Without Chrome / Chromium it skips, and the rule rests on ANGLE plus Gauge's numbers.
- **Inner-part dots on SwiftShader (199 MSAA samples) are gone.**
  - A box face of an inner part that lies inside an opaque solid, or under the union of several, is no longer drawn (`innerParts.buriedBoxFaces`).
  - The offset itself is unchanged.
- **Eye-inside-host holes:** while the eye is inside a covering solid's box, a trimmed part is drawn as its whole box (`syncTrims`).
- **Tests for Gauge's mutations, all now caught:**
  - M37: the GLB export has 12 triangles and the whole box per trimmed part.
  - M44: the stripe exports 0.3 mm proud (608.8). STEP writes the true solids, with no nudge, by design.
  - M43: the `INLAY_OFFSET` constants are checked, plus the stripe rendered on SwiftShader at 35° / 60° / 82° (factor 0 shows only 5520 of 7873 px).
- **Kept-edge detector proven:** `glView.edgeShow` flags 27 / 37 px on an rb1 sleeve + end block control drawn with the buried edges kept, and 0 with them dropped.
- **Mutations:** M0 clean; M1–M30, M37, M43, M44 and the new M45–M49 all caught.
- **Known limits (SwiftShader only):**
  - a ~42 k px hole with the eye inside the rb1 leg core, independent of near (a triangle-clipping quirk);
  - grid-line rasterisation differences;
  - 16 px less coverage on the ~1 px-tall pinstripe in the rb1 key view, the same at any offset.

## 2026-10-19 20:00 MDT · Gauge round 18e (the app's pane in the tests, a slope term for depth, inner-offset coverage, stripe rim)

- **Corrected: the near numbers.** The rule is unchanged and held on Gauge's 5,855 in-app poses: near ≥ max(1, min(5, 0.9 · cosE · d)). But the numbers r18d quoted came from a test harness with a centred frustum. The app moves the camera axis for its panels (`ExtrudeView.refreshInsets`: a 35.5 px view offset with the timeline strip over the bottom 71 px of the 884 × 1152 pane), which widens the frustum's lower corners. The numbers the app really gives (now in `src/clipPlanes.ts`):

  | | r18d quoted (centred frustum) | The app |
  |---|---|---|
  | cosE at fov 50 | 0.862 | 0.8534 |
  | S1 (6.40 mm from the sleeve wall) | 4.97 | 4.916 |
  | Near reaches 5 mm from d = | 6.44 mm | 6.51 mm (6.16 mm at fov 40) |
  | Gauge's front6 poses | 4.66–4.77 | 4.61–4.72 |
  | Panels at their 60 % cap | — | cosE 0.7285, 5 mm from d = 7.63 mm (the widest frustum the app can have) |

- **Tests now use the app's pane.** The new `scripts/lib/appPane.ts` sets the pane up through the app's own `insetsFrom` → `insetFrame`. It also has an independent cosE that works from the shifted window's geometry.
  - **`test-gl-view`** draws at the app's size (884 × 1152, was half size), and the view's own inset provider sets the offset.
  - **`test-clip-planes`** builds every camera the same way (137 checks, was 117). New checks:
    - S1 / S2 / front6 again, with the panels at the cap;
    - the quoted numbers themselves;
    - every pose's nearest bound, near and far must be exactly the documented ones, computed in the test from its own oriented boxes, cosE and the stated constants;
    - a pose with the eye in the floor grid's plane.
- **Corrected: the depth claim** (Gauge r18e: "3× resolves" failed on SwiftShader for near-facing fitted views, 1.59 / 1.63 %, and at 60–80° tilt, up to 8.5 %).
  - **The claim now has a slope term:** `resolvableSeparation(z, near, θ) = 3 · z² / (near · 2^24) / √cos θ`, for faces whose normal is θ from the view axis, up to 85°.
    - Measured where the slope matters, in units of the formula step: on ANGLE at full size, faces 3× apart fight on up to 13 % of samples at 80–85°.
    - The z² / (near · 2^24) base is also larger than the formula step: 2.4× on the fitted bed.
  - **`test-gl-view` asserts the claim** on 11 configurations (Gauge's) × 7 tilt bins up to 85°, worst of 3 seeds:
    - **With the slope term:** ≤ 1.5 % of samples fight (measured ≤ 0.23 %).
    - **Without it:** 27 of the 33 bins at 70–85° exceed 1.5 % (up to 13 %), so the test also shows the term is needed.
  - **Measurement fix:** the method now counts only the pixels the nearer face covers. A farther face's projection is shifted towards the view centre and shows past the nearer face's centre-side edge; that is perspective, not depth. It added up to 0.7 points to r18d's numbers.
  - Consequences, facing, near ≥ 5 mm: 0.06 mm resolves out to 1.29 m, 0.18 mm to 2.24 m and the 0.6 mm sleeve wall to 4.1 m (at 80°: 0.84 / 1.45 / 2.64 m).
  - Not re-measured on SwiftShader.
- **Inner-offset coverage** (Gauge r18e M23: factor 0 / units 1 brought the sleeve-corner dots back on SwiftShader, 94–96 px, and passed every test).
  - `test-gl-view` asserts the stated offset on all 20 inner parts: factor and units both ≥ 1.
  - New rendered near-coplanar check: the end block's material is drawn on a different, smaller quad (its own vertices) in the sleeve material's plane, at tilts 0 / 45 / 70 / 80 / 85 / 88 / 89°, both at z 1.5 m and at a close z 300 mm with near 5. It must win 0 px at every tilt; M23 wins 0.4–28 %. The inlay bias gets the same check (the stripe must win 100 %).
  - 33 of Gauge's views (key, close sleeve, ring, sleeve-corner, sleeve-top) are rendered single-sampled and with MSAA ×4. On this ANGLE they show no dots even for M23, so the checks above are what catch it.
- **Fixed: the ~2 px rim above an unpocketed, biased stripe** (Gauge r18e, cosmetic).
  - The stripe's top face is buried in the rail and seen almost edge-on, so the slope-scaled bias pulled it past the rail's face.
  - A biased flush inlay now draws only the faces that can show. `parts3d.buriedInlayFaces` leaves out a box inlay's faces that lie inside an opaque box host, except faces in the plane of a host face and faces in or on one of the host's cut pockets.
  - **rb1:** the front and back stripes draw their flush face and ends. The end stripes, which the end rails' misplaced pockets cut into, draw every face.
  - **Other fixtures with biased inlays** (coffee-rounded aprons, bed-stone-throughout rails, dining-chair / lounge tenons) draw their flush face only; dining-table-stone's holed frame is untouched. The edge lines are the whole box's.
  - The photoreal export still gets the whole box (nudged 0.3 mm proud).
  - In Gauge's 3 close views of the front stripe, 0 stripe px lie off its flush face (it was 884 px, a whole row, at mid-d350).
- **`pocketHoldsInlay` coverage:** made-up pockets check that an inlay sunk past the pocket's floor, proud of the face or wider than the outline is not held (Gauge's M16, pocket depth ignored, now fails).
- **Mutation check:** every one of Gauge's 26 r18e mutations plus M1+M2, and 4 new ones, were run on scratch copies, and each fails at least one test. The new ones: M27 (rim fix off), M28 (slope term dropped), M29 (the face trim ignoring pockets), M30 (the trim dropping flush faces).
  - **Now caught that weren't:** M16 (gl 1), M20 (cosE without the view offset: clip 115, gl 3), M23 (gl 3), M24 (grid inside distance: clip 2), M25 (inside distance × √cosE: clip 25, gl 2).
  - **Caught by a check, not a render:** M29 is caught only by the stated face lists, not by a rendered fault.
- Copper colour is parked, unchanged.

## 2026-10-19 18:41 MDT (4eb088d · 0823c05 · 4ee7c96) · Gauge round 18d (honest near and depth claims, real-WebGL tests, pinstripe bias, example label)

- **Corrected: the near claim.** r18c said "near ≥ 5 mm unless the surface is under 5.6 mm"; Gauge measured 4.97 with the eye 6.4 mm from the rb1 sleeve wall and 4.6–4.7 at 6 mm from the rb1 leg face and the sofa panel. No rule that keeps a surface visible can promise that: a surface 5.6 mm away towards a frustum corner is only 4.8 mm deep. The code is unchanged (0.9 is now the named `NEAR_BACKOFF`); `src/clipPlanes.ts` now states what it guarantees, in terms of the clearance d the view measures (distance to each part's oriented box, or to its surface when the box holds the eye, and to the grid) and cosE (the frustum's widest ray): **near ≥ max(1, min(5, 0.9 · cosE · d))**, so near ≥ 5 mm whenever d ≥ 5 / (0.9 · cosE), which is 6.45 mm on Gauge's 884 × 1152 canvas at fov 50 and 6.1 mm at fov 40.
  - `scripts/test-clip-planes.mts` checks exactly that, with d and cosE computed in the test, on every pose (117 checks, was 86). It adds Gauge's S1 / S2 / S2b poses (eye in the rb1 end block, 6.4 and 3 mm from the sleeve wall: near 4.97 and 2.33), his front6 poses (rb1 leg face and sofa panel at 6 mm: near 4.66–4.77 and 4.65–5.4) and a pose 2 mm above the raked panel's world AABB but 147 mm from its oriented box (near 91; an AABB bound gives 1.8).
- **Corrected: the depth step.** The formula z² (far − near) / (far · near · 2^24) is the typical step, not a bound. On the real WebGL pipeline (`scripts/test-gl-view.mts`, Gauge's eight configurations), faces one formula step apart fight on 21–33 % of samples and on 0.5–8 % at 2× (8 % on the fitted bed). At 3×, `DEPTH_RESOLVE_K`, it is ≤ 1.1 % (the fitted bed; the test allows 1.5 %). So the separation that reliably resolves is 3 · z² / (near · 2^24): with near ≥ 5 mm, 0.06 mm out to 1.29 m and 0.18 mm at 2.24 m, and the 0.6 mm sleeve wall out to 4.1 m (checked: 0.15 %). At the 1 mm floor it is 0.18 mm at 1 m and 0.95 mm at the far rb1 sleeve, so with the eye within about 1 mm of a part the far sleeve can fight.
- **New: `scripts/test-gl-view.mts` (in `npm test`, 50 checks): the app's real ExtrudeView in real WebGL2.** It runs in node through jsdom and headless-gl (the `gl` dev dependency: ANGLE in-process, no browser), via `scripts/lib/glView.ts`. The view's own buildParts and syncClip run unchanged. Each pass swaps materials for flat ID colours that keep their depth state (polygon offset, side) and renders into a 24-bit depth target.
  - **Clip:** each pose is compared with a reference drawn without syncClip in depth slices (far/near 8, depth cleared between), with the grid rasterised in both. Poses: S1 / S2 / S2b / S4, front6, sofa h5 / h5b, the rb1 / sofa / bed key views, the apron joint views, a low view over the grid, and the bed's 1 mm-floor pose. Touching coplanar faces (the rb1 leg's internal cores, a depth tie) are told apart by raycast.
  - **Depth step:** measured as above.
  - **Polygon offsets, rendered:** the depth state of the materials the view built, on a quad coplanar with its host's (facing and tilted 69°). The end block's material never wins over the sleeve's; the pinstripe's always wins over its rail's. The inner parts win 0 MSAA ×4 samples in Gauge's rb1 key and sleeve close-up views.
  - **Pinstripes:** see below.
- `scripts/test-buried-edges.mts` now renders too (17 checks): in the rb1 and bed key views at 884 × 1152, the dropped segments drawn with the view's depth would light 132 / 53 px that the view's own edge frame leaves dark.
- **Mutation check.** Gauge's 13 mutations plus M1+M2, and M14 (the pinstripe fix reverted), were run on a scratch copy. Each one now fails at least one of the three tests (log: Gauge r18d's list).
  - Caught only by the near-claim check: M1 (world AABBs), which costs precision only.
  - Caught only by the coplanar check: M9 (inner offset 0). Headless ANGLE shows no dots without the offset; Gauge's dots were SwiftShader MSAA.
- **Fixed: the rb1 copper pinstripes flickered or vanished in close views** (Gauge r18d issue 3; it predates r18c). A host with a pocket (`recess[]`) dropped its inlay's depth bias. But Bench's rb1 pockets don't hold the stripes: the front rail's pocket is centred at y ≈ 923.5 while the stripe sits at 930–933, and the end rails' 3 × 920 outline runs across the rail. So stripe and rail faces were coplanar and fought.
  - The inlay now keeps its bias unless its pocket holds it: `parts3d.pocketHoldsInlay` checks that the inlay's footprint lies in the pocket outline and its depth range in the pocket's depth, in the host's frame, to within 0.05 mm.
  - On the rb1 this keeps the bias on all 4 stripes; the top's stone pocket still holds the stone. All the other fixtures' pockets hold their inlays.
  - In Gauge's apron-leg-joint views (y30 / y225 / y315), 0 interior stripe or rail px flip under 7 camera jitters ≤ 0.05 mm. With the old rule it was 475–958 px at half size; Gauge measured 2.5–5.2 k at full size.
  - The misplaced pockets are still cut as the data says (empty slots beside the stripes): Bench should fix the recess cx / cy and axes.
  - The Blender export now also nudges these stripes 0.3 mm proud, like any other flush inlay.
- Example label: `bench-1b2/bed-stone-accent` (fixture and `public/examples` copy) came from the sofa's session, so r18c's per-session mapping labelled it `qa-sofa`; it is now `qa-bed-accent`.
- Copper colour is parked, unchanged.

## 2026-10-19 17:38 MDT · Gauge round 18c (oriented clip boxes, honest depth bound, render check, sleeve-corner dots, id scrub)

- **Fixed: the view went blank with the eye inside a rotated part's axis-aligned box.** The sofa's raked (−16°) stone panel has an AABB that holds Gauge's h5 eye (−600, 700, −340), though the eye is 56 mm clear of the stone. r18b skipped that box as "eye inside" and took the next one, so near became 186 mm and nothing was drawn (0 of 63 648 px).
  - The near rule (`src/clipPlanes.ts`, `src/sceneClip.ts`): every drawn part (one per instance) and the grid is measured in its own oriented box (the geometry's box under its world matrix). A box the eye is outside gives its depth lower bound as before. A box the eye is inside is measured by the exact distance from the eye to the part's triangles. *nearest* is the smallest of those. near wants ≥ 5 mm, ≥ far / 1000 and ≥ 2 % of the target distance, and is nearest − margin when that meets the wish, otherwise the smaller of the wish and 0.9 × nearest. Hard floor 1 mm: only geometry within 1 mm of the eye can be cut. far is unchanged.
  - Gauge's sofa poses now: h5 (eye (−600, 700, −340)) nearest surface 56.2 mm; near 12.9 mm with the target 30 mm ahead, 43.6 with it 3 m or 10 m ahead; far 896. h5b nearest 27.3 mm, near 5 / 21.2 / 21.2, far 866. 0 wrong pixels in every pose. The real tab draws 11.8 / 42.7 … 895.6 mm and shows the marble (`media-dev/snaps/r18c-sofa-h5-t30.png`, `-t3000.png`).
- **Corrected: the depth-step bound.** r18b said ≤ 0.06 mm everywhere; that is false at the 1 mm floor. The real bound is step ≤ z² / (near · 2^24): ≤ 0.06 mm out to 2.24 m when near ≥ 5 mm; at the 1 mm floor ≤ 0.06 mm out to 1 m, and 0.31 mm at the far rb1 sleeve (2.3 m, eye 1 mm from the top). The test checks that bound, and that near is ≥ 5 mm unless the nearest surface is under 5.6 mm.
- `scripts/test-clip-planes.mts` (86 checks) now uses the app's own scene: the same meshes, instancing and grid as `buildParts` (`scripts/lib/appScene.ts`) and the same `sceneClip` call. It renders each of Gauge's r18b / r18c poses (rb1 sleeve, sofa h5 / h5b, bed) headless with a 24-bit software rasterizer (`scripts/lib/raster.ts`) and compares against a float64 reference: not blank, ≤ 2 stray silhouette px, nothing drawn in front of near. Rotated parts and eye-inside-box cases are included. Negative controls fail the same checks: the r18b AABB rule on sofa h5 (blank), near 0.09 on rb1 (1370 wrong px), the fixed 8000 mm far on the bed (381 wrong px).
- `scripts/test-buried-edges.mts` (15 checks) now covers rb1 (304 of 2676 segments dropped), the bed (236 of 1404), the sofa (0 of 588) and the mitre table (0 of 280). Every dropped segment is re-checked on 41 samples against the real part mesh (inside by ray parity and ≥ 0.05 mm from its surface). Seams, laps, mitres and slat edges keep all their edges (bed head / side stones, rails, deck slats and seam rail, foot stile, leg faces; sofa stone panel, back slats, crest).
- **Fixed: the rb1 sleeve-corner dots in beauty renders** (r18b removed the edge line; the dots stayed). Cause: the wood end block's sharp corner sits 0.35 mm inside the sleeve's rounded (0.6 mm) corner. At a sub-pixel corner the two faces are not parallel, so under SwiftShader MSAA the block won 1–2 samples per pixel along the corner. Near / far and geometry were fine (sleeve-only renders were clean; an end block coloured green showed up exactly in the dots). Fix: box parts with an edge buried in another solid (`src/innerParts.ts`; on rb1 the 4 end blocks and 16 caps, on the sofa and mitre table none) draw with a slope-scaled polygon offset (factor 1, units 1), so the enclosing part wins its own corner. rb1 beauty render: 315 px change, all on sleeve corners; bed 13 px. Before / after: `media-dev/snaps/r18c-sleeve-dots-before-after.png`.
- Privacy (item 4): no tracked file outside the protected set holds a session UUID or its 8-hex prefix any more. Each session got a qa id (`qa-rb1`, `qa-bed`, `qa-sofa`, `qa-walnut-dining-table`, `qa-oak-sofa`, `qa-walnut-bench`, `qa-walnut-chair`, `qa-lounge-chair`) in the docs, scripts, fixtures and `public/examples/bench-1b2/*`. Renamed: the six `bench-1.0/session-*.json` (now `qa-walnut-dining-table`, `qa-hickory-bed`, `qa-oak-sofa`, `qa-walnut-bench`, `qa-walnut-chair`, `qa-lounge-chair`), `gauge-r11/qa-sofa-crest-arch.tcf.json` and `bench-r5/qa-rb1-r5.tcf.json`. New fixtures `gauge-r18c/qa-sofa-r17.tcf.json` and `qa-bed-r17.tcf.json`.
  - Not touched: the rev7 hash-locked `media/import-sample.json` and `media/import-live-table.json`. Their `source` field still names the sample's old path with the sofa session UUID. Nothing loads that path, so no copy was kept there; it would add the UUID back as a file name.
  - Git history before these commits still has the old names and ids; it was not rewritten.
- Copper colour is parked, unchanged.

## 2026-10-19 16:47 MDT · Gauge round 18b (near plane, depth precision, sleeve-corner dots, qa- fixture names)

- **Fixed: the r18 near plane z-fought, and could cut the nearest geometry.** Gauge r18b found two faults in the r18 rule:
  - Its far/near cap of 20000 let near fall to 0.09 mm with the eye inside the bounds and the orbit target 1 mm ahead. The rb1 leg end then fought through its 0.6 mm sleeve (52 k wrong pixels).
  - Its 2 % of target distance floor also applied outside the bounds, contrary to the r18 entry. With the eye 160 mm in front of the bed's foot and the target 15 / 40 m behind, near became 300 / 800 mm and cut away the foot board, foot stone and bottom rail.
- The new rule (`src/clipPlanes.ts`; this text matches the code comment):
  - far = the bounds' far side + margin (2 % of the half-diagonal, at least 10 mm), as in r18.
  - *nearest* is a lower bound on the depth of the closest geometry the eye can see. It is taken over every drawn mesh box (one per instance) that does not contain the eye: the larger of the box's nearest corner depth and its distance × the cosine of the frustum's widest ray angle (view offset included).
  - For precision, near wants to be at least 5 mm (the old fixed value, never seen to z-fight), at least far / 1000, and at least 2 % of the target distance.
  - near is never past the nearest geometry. It is nearest − margin when that already meets the precision wish, otherwise the smaller of the wish and 0.9 × nearest, and never under 1 mm. Only geometry within 1 mm of the eye, or the inside of a part box the eye is in, can be cut.
  - Ortho is unchanged: near and far enclose the bounds.
- Gauge's poses now:
  - rb1, eye inside the table, target 1 mm ahead (tsweep t1): near 460 mm, was 0.09. The real tab draws 448 / 2107 mm, grid included.
  - rb1, far leg (inside-far-t1): 59 mm, was 0.14.
  - Bed, eye 160 mm from the foot: near 194 mm with the target 15 or 40 m behind (was 300 / 800), 177 with it 300 mm ahead.
  - Fitted bed: 4873 … 8201 mm.
- `scripts/test-clip-planes.mts` now checks clipping and precision on samples of every part box's surface (11 × 11 per face). It uses Gauge's own poses at his 884 × 1152 canvas:
  - No clipping: every sample inside the lateral frustum lies between near and far, except samples of a box holding the eye.
  - Depth precision: the 24-bit step z² (far − near) / (far · near · 2^24) at every visible sample is ≤ 0.06 mm, a tenth of the 0.6 mm sleeve gap. The threshold comes from Gauge's sweep: near 0.09 / 0.4 / 1 mm (a 1.4 / 0.33 / 0.13 mm step at the leg) gave 52 k / 134 / 70 wrong pixels, and near ≥ 4 (≤ 0.033) gave about 0.
  - Results: rb1 tsweep t1–t1000 and stress poses ≤ 0.0013 mm; the bed's fitted, closer, orbit-out and far-target poses ≤ 0.0022 mm; 20 m bounds out to 1.66 km ≤ 0.0017 mm. The worst far-side step is 0.062 mm, with the eye inside the 20 m bounds; that is the limit of a 24-bit buffer over 20 m.
  - The test also covers close-ups (3 mm from a part with the target 40 m behind: near 2.7, 0 clipped) and the old r18 bug (the fixed 8000 mm far cut 36 of 117 bed parts). 32 checks.
- New real-tab regression `scripts/clip-regress.mts` (needs the open dev tab; not part of `npm test`). Each group is one eye and direction with targets at different distances, so the pictures must match:
  - Now: 0 px differ in every group: rb1 front-left leg t1 / t5 / t50 vs t1000, rb1 far leg t1 vs t1000, and the bed's tgt15000 / tgt40000 vs tgt300.
  - With the ec2521f rule swapped in, the same run shows 896 / 896 / 63, 3954, and 458 171 / 479 798 px, so the test catches both faults.
  - Snaps: `media-dev/snaps/clip-*.png` (now) and `clipold-*.png` (ec2521f).
- Fixed: a dotted line along the rb1 sleeve corners (Gauge r18b item 4; it was in old and new renders alike). It was the wood end block's own corner edge line. The block is 122.8 mm square, so its corner sits 0.35 mm under the sleeve's rounded outer corner. A 1-px line keeps its depth across its width while the faces beside it recede, so it showed through in dots at any depth precision.
  - Part edge segments whose body lies strictly inside (by 0.05 mm) another opaque part's box, cylinder or extrusion solid are no longer drawn (`src/buriedEdges.ts`). Pocket hosts and parts with drawn edge profiles are not used as solids.
  - On rb1, 304 of 2676 segments are buried: the end blocks' corner edges, plus the leg caps' and cores' internal lines. The default view changes in 271 px, all of them those dashes; visible edges stay.
  - Test: `scripts/test-buried-edges.mts` (in `npm test`).
- Privacy: fixture and sample names no longer carry real session UUIDs. Renamed (and, inside our copies, the session UUID replaced by the same qa id in `source.sessionId`, `source.url` and the `tcf-…` design id):
  - `gauge-r18/<session uuid>{,.brief}.tcf.json` → `gauge-r18/qa-rb1-table{,.brief}.tcf.json`
  - `gauge-r18/<session prefix>-bed-for-gauge.tcf.json` → `gauge-r18/qa-bed.tcf.json`
  - `gauge-r5/<session uuid>.tcf.json` → `gauge-r5/qa-bed-walnut.tcf.json`
  - `docs/samples/<session uuid>-v1{,.live-2026-10-11-table}.json` → `docs/samples/qa-sofa-v1{,.live-2026-10-11-table}.json`
  - New fixture `gauge-r18b/qa-rb1-sleeve.tcf.json`: Gauge's r17 rb1 build with the 0.6 mm sleeves.
  - All references are updated: dim-audit fixtures and QA list (local `media-dev/qa/qa-*.tcf.json` copies), the tests, `render-import`, `ui-import`, `import-format.md` and `dim-audit.md`. `import-live.ts` no longer defaults to a real session URL.
  - Rule, from now on: a real session is copied to a `qa-<name>` id before it becomes a fixture (`scripts/fixtures/design-json/README.md`). Git history before this commit still has the old names; it was not rewritten.
- Copper colour, wood, leather and stone looks are unchanged.

## 2026-10-19 16:05 MDT · Gauge round 18 (camera clip planes, rb1 re-export)

- **Fixed: the camera's far plane clipped at 8000 mm.** The view camera used a fixed 5 … 8000 mm frustum, so anything farther than 8 m was not drawn. From Gauge's fitted customer camera on Bench's r17 bed (`qa/r18/out/bed-fartest.json`), 36 of the 117 parts reach past 8000 mm. That includes the left head stile, whose farthest corner is 8.16 m away; it drew 0 px.
  - Near and far now follow the scene bounds and the camera before every render (`src/clipPlanes.ts`, applied by `ExtrudeView.syncClip` from `scene.onBeforeRender`). Orbit, zoom, fit, presets, tweens, `snapshot()`, the chair pose path, the realistic rig and its GTAO pass (which reads near and far per render) all get it. The bounds are every visible root plus the grid while it shows.
  - (Superseded at 16:47 MDT by Gauge round 18b above: the near floor described here applied outside the bounds too, and the 20000 ratio z-fought.) Perspective: far = the bounds' far side along the view axis + a margin (2 % of the bounds' half-diagonal, at least 10 mm). near = the bounds' near side − the same margin. near is never under far / 20000, and never under 2 % of the distance to the orbit target (that only matters when the camera is inside the bounds).
  - Ortho: near and far enclose the bounds from the camera position. near may be negative.
  - Depth precision: the far/near ratio is ≤ 20000, and close-ups resolve better than 0.01 mm at the target. For example, 300 mm from a part in a 20 m scene, near is 6 mm and the 24-bit depth step at the target is 0.0009 mm (the old 5 mm near gave 0.0011). The fitted bed is 4149 … 8298 mm, a step of 0.0006 mm (the old range gave 0.5 mm). No logarithmic depth buffer was needed, so the custom metal shaders are untouched.
  - The realistic rig's shadow camera already follows the bounds (`RealisticRig.fit`: key light 2.7 r from the centre, near 0.2 r, far 6 r, ±1.2 r, with r = 0.6 × the diagonal), so it was left alone.
  - New test `scripts/test-clip-planes.mts` (in `npm test`, 19 checks):
    - 20 m bounds, perspective and ortho, with the camera at 1, 1.5, 3, 10 and 40 × the fit distance (41.6 m to 1.66 km) in 4 directions: every part corner is inside the frustum.
    - The camera 2.5 m from targets inside the bounds: every part corner beyond near is in depth range.
    - Close-up depth precision.
    - The r17 bed from Gauge's fitted pose, 1 m closer, and orbited out ×4 (27.8 m): all 117 parts in range. The fixed 8000 mm far clipped 36, 0 and 117 of them.
- Snap tool: `npm run snap -- --eye x,y,z --target x,y,z [--fov deg]` sets an explicit camera, such as a fitted customer pose. `--orbit` and `--zoom` then apply to it, and the snap's `meta.camera` now includes near, far, fov and the target.
- Fixed: perspective `--zoom` in snaps collapsed the camera onto the orbit target. `position.copy(target).add(position − target)` read the position after it had been overwritten. This bug dates from the baseline: earlier perspective `--zoom` snaps, such as `copper-regress-snaps.sh`'s `-dresser-34z`, were taken from the target. Ortho zoom was not affected.
- Fixtures `gauge-r18/`:
  - `qa-bed.tcf.json`: Bench's r17 bed, byte copy of `qa/r17/serve`.
  - `qa-rb1-table{,.brief}.tcf.json`: Bench's rb1 re-export (its image-first export folder). Its legs, top band and apron inlays are `metal:shop.copper-bar.copper-bright`.
  - Both are in the dim-audit fixtures and QA list: 0 Maker CAD-side mismatches. The bed has 73 JSON-side mismatches, all from Bench's cut list (68 parts without a row, plus 4 L × W × T and the Σ qty); those are for Bench.
  - The rb1 re-export's `manifest.csv` carries "stock: bar · supplier: shop · product copper-bar" on all 6 copper rows, with no Vivid Copper and no sheet-only warning (new checks in `test-metal-vendor`, 24). This supersedes the r11 note that rb1's copper listed generic suppliers: that came from Bench's earlier vivid-copper/steel export.
- `scripts/fixtures/design-json/dining-table-stone.shape.tcf.json` was refreshed to Bench's regenerated `docs/examples/dining-table-stone.tcf.json` (tcf-site cfc469b, 08:29 MDT), and `test-profile-shape` was updated to its new numbers: 18 parts with a plywood core, long aprons 1753 + 64 and end aprons 788 + 66.
- Copper colour (patina lift, pull brightness), wood, leather and stone looks are unchanged.

## 2026-10-19 08:00 MDT · Gauge round 11 (exact bboxes, steel, pulls, fab sourcing)

- **Regression fixed: dump bboxes came from display geometry.** The qa-sofa sofa's crest rail is a top-rounded arch with its apex at y = 732.594. The r10 display arcs split the arch into an odd number of segments, so no vertex sat on the apex, and the dump read 101.981 tall (overall height 732.575). The r10 note said the dump and audit bboxes were unchanged; that was wrong.
  - Display arcs are now split at every 0/90/180/270° crossing inside the arc's span before they are subdivided (`model.tessellateExact` with a segment function, `arcQuadrantAngles`), so endpoints and axis-aligned extremes are always vertices. Circle holes use a multiple of 4 segments.
  - The dump (`window.__makerCadDump`, `npm run dump`) takes its bboxes from the exact analytic geometry (`parts3d.exactPartBox`), at the placement the viewport draws. Box corners, cylinder end discs, and each exact arc's extreme along every world axis (correct under any rotation). Display segment counts can no longer move it. The qa-sofa crest rail dumps 102 tall again, overall 732.594, before and after the +100 width edit.
  - Why dim-audit missed it: it compared against a 4096-segment sampling of the exact loop, which is right, but with the general ±0.5 mm tolerance, so a 0.019 mm error passed. Curved parts' bboxes and the dump's overall mm are now held to ±0.002 mm against truth computed in the audit from the JSON. That truth uses its own code, not the dump's. A new check ("2 display extremes") requires the display mesh to reach every exact extreme. With the quadrant split disabled, the audit now fails the crest rail.
  - New test `scripts/test-exact-bbox.mts` (in `npm test`): the qa-sofa crest rail (fixture `gauge-r11/qa-sofa-crest-arch.tcf.json`, also in dim-audit), before and after +100 width, plus arcs, arches, rings and rounded rects at four rotations against a 20000-segment sampling.
- Inch cut lines keep trailing zeros at the fixed 3 dp: "cut 32.756 · shoulder-to-shoulder 31.260 · tenons 1.496" (it showed 31.26). mm lines are unchanged ("cut 507 · shoulder-to-shoulder 469 · tenons 38"). `test-cutlist-live` checks Gauge's row and 2000 random rows for exactly 3 decimals.
- Fixture `gauge-r9/rb1-bright.tcf.json`: its catalog entry `metal:shop.copper-bar.copper-bright` now reads "Copper, bright" (finish copper_bright, #c97a40), and so does the BOM line. Both still said "Copper, brown patina" / copper_brown / #7d4a2a. The drawn look was already copper from the slot (unchanged). The design answers (`metal_finish: copper_brown`) are left as they were, because they record the original brief.
- Metal suppliers follow Seth's rule (2026-10-19): Vivid Copper, with HN Deco Metal as the alternate, is for copper **sheet** only. Solid copper bar, rod and tube (legs, bands, sabots) come from any generic supplier.
  - Vendor defaults: a metal catalog entry with no vendor gets `vivid-copper` only if it is copper sheet, or copper with no `form`. Copper bar, rod or tube, and any non-copper metal, get `generic` ("Any supplier (generic stock)"). The dump's `material.vendor` changes accordingly for such entries. Naming Vivid Copper or HN Deco for bar or rod stock gives a reader warning.
  - Fab parts list: every metal part's `manifest.csv` notes carry "stock: <form> · supplier: <who>", and the README states the rule. On the rb1, Bench named vivid-copper for steel; its legs, band and inlay now list generic suppliers, with a note. rb1 keeps its explicit `shop`, and the dresser pulls keep `hardware-vendor` (casting). Docs: `import-format.md` §Metal suppliers. Tests: `test-metal-vendor` (21).
- Blackened steel: dark cool metals (hex luminance < 0.1, metallic) now reflect their hex × 1.8 (`liteLights.METAL_DARK_LIFT`). Before this they used their near-black hex as F0, unlifted. r9 had drawn it right only by accident, through the copper~tint path and its copper lift; once r10 fixed the label, the faces mirrored the studio's dim walls and drew 5–6.7 ΔE00 below #2b2d30. Gauge's method on the final snaps (qa-rb1-steel), ΔE00 vs #2b2d30:
  - Default view: legs 0.3–2.3 and front band 1.5 (they were 5.3–6.2 and 6.3).
  - Lit faces now draw lighter than the hex: the band's side face in the default view is 8.6, and front ortho is 7.5 on the band and 0.6–1.1 on the legs. In the orbited 3/4 views, legs are 0.7–4.0 and band faces 1.5–8.7.
  - Warm metals, brushed steel, wood, leather and stone are unchanged: non-metal probe faces match the previous snaps exactly (max channel difference 0).
- Pull symmetry: for small metal parts, the pixel's offset from the part's own centre along the screen's horizontal is folded before the studio-sphere lookup (`extrudeView.cuProject`, weight 1 − k/0.6, so large parts are unchanged). A part therefore mirrors the same side of the studio at both ends. Gauge's method, front ortho ×1.2:
  - Each pull's end bins are now 2.4–2.5 ΔE00 from its median, and left vs right end 0.0–0.3. They were 16.0–16.4 and 15.0–15.3.
  - At ×2.2 (pulls cut by the frame), the visible halves have equal medians (#f79f56 / #f79f56; they were #f79f56 / #cd7b21), and the mirrored pair's inner ends are 0.2 apart.
  - The pulls now draw a little brighter overall (front ortho #f7a15b, 15.8 above #b87333). New tool: `scripts/pull-ends.mts`.
- Claim accuracy:
  - The r10 entry's "band front now draws #8d4d1c" was our own sampler's median, not Gauge's method. Gauge measured #995522 (ΔE00 3.3 from it). On this round's snaps, a deltae.py patch on the one-piece band's front face in the default view reads #804413, and the four-piece band's front #a95f28. Patch placement on a graded face moves the figure by several ΔE00.
  - The r10 entry didn't say this: the 60% parallax cap (`METAL_PARALLAX_MAX`) also moved the rb1's metal by up to 5.2 ΔE00 (Gauge r11).
  - From this round on, the colour figures we report come from Gauge's `qa/tools/deltae.py`, run on our final snaps. `scripts/gauge-patches.mts` places the patches; `--metal` includes steel.

## 2026-10-19 06:38 MDT · Gauge round 9 follow-up (r10 ring band, display arcs)

- One-piece ring band (Bench's rb1-table-metal-throughout): the wood core filling the band's hole was classed as a flush inlay (its box lies inside the band's box and shares the top and bottom faces), so its depth bias drew the walnut edge over the copper band's straight sides (#5e3513, ΔE00 2.7 from walnut). `flushInlays` now skips a part that fills a through-hole host (extrusion with holes) flush on both faces. The band front now draws #8d4d1c, the same as the four-piece band (our sampler; Gauge's method reads #995522, see r11). Only ring-band cores change across the 1050 fixture and QA files.
- Large metal parts use at most 60% of the model-centred studio projection (`METAL_PARALLAX_MAX`). Fully model-centred, rb1's side bands sit near the sphere wall and mirrored a gap between panels whenever they faced the camera (34left / 34right #733c0f, ΔE00 7–8 from walnut). Fully part-centred, long bands drew flat.
- Viewport arcs are drawn finer: 0.02 mm chord error or at most 4° per segment, whichever gives more, capped at 256 per arc (`tess.displayArcSegments`, `parts3d.displayPart`). A 78 mm corner now has 35 segments (it had 11). Exports, the import-format outlines, the dump and audit bounding boxes and the round trip are unchanged; dim-audit now includes both r10 files.
- `copper-sample` pixel ownership is exact: the snap's import file is read, each part's geometry is z-buffered with the snap's camera (`scripts/lib/idBuffer.ts`), and then eroded by 1 px. Bounding boxes could not separate a ring band from its core.
- Inch cut lines: the tenons figure is its own rounding moved by at most one last digit (largest remainder). The test asserts it.
- `scripts/gauge-patches.mts` finds patches for Gauge's `deltae.py patch` on our snaps.

## 2026-10-19 06:03 MDT · Gauge round 9 (finish fidelity, units, cut lines)

- Sketch lengths are rounded to 1e-6 mm wherever they enter the doc: draw, snap, typed dims, the pattern dialog and tools (`sketchDoc.mm6` / `roundShape`). A 2 × 1 in rectangle at x = 100 stored 50.80000000000001 × 25.400000000000006, because the solver read back w = (100 + 50.8) − 100; it now stores exactly 50.8 × 25.4. `ui-sketch` draws rectangles, a line, a circle and a pattern in inches and checks every stored value.
- Inch cut lines add up as shown. Cut and shoulder are each rounded; tenons is the shown cut minus the shown shoulder, so it stays within one unit of the true value (`units.cutLineText`). `test-cutlist-live` checks the fixtures plus 4000 random rows; rounding each number separately missed 974 of those rows.
- ΔE is true CIEDE2000 (`scripts/lib/deltaE.ts`). `test-deltae` checks it against Sharma's pairs and against Gauge's `qa/tools/deltae.py` values (17.78, 15.46). `snap-colors` and `copper-sample` label the metric ΔE00, and copper-sample's walnut gate is ΔE00 ≥ 10.
- Warm metals get one common gain on the slot hex (×1.85, `metalHexGain`), so patina #7d4a2a stays darker than bright copper #c97a40: they now draw ΔE00 14–27 apart (they were 2). The tone map's toe is partly undone per channel, which holds the hue. A ×1.6 studio for warm metals, with F90 held at ×1/1.6, gives bright copper headroom below F0 0.95 without extra white Fresnel.
- Small metal parts (< 150 mm; blending to full studio parallax by 900 mm):
  - Reflections are projected from the part's own bounding-box centre onto a sphere sized to the part, and mirror the camera's view of the model centre.
  - The dresser's six pulls draw ΔE00 ≤ 0.2 apart (front ortho) and ≤ 2.4 apart (3/4 front faces), at hue 27–28°.
  - The Lounge legs are graded: p90 − p10 is 45–47 of 255 (leg-fl was 23–28).
- A metal slot's own name, species or finish is matched before its catalog id: Gauge's blackened-steel rb1 (copper-brown catalog id) now draws `steel-blackened~tint=#2b2d30`, not `copper~tint`.
- New tools: `scripts/finish-compare.mts` (`--pair`: per-face finish separation; `--same`: identical parts, with `--front` for front faces only) and `scripts/copper-r9-snaps.sh`. Fixtures are in `scripts/fixtures/design-json/gauge-r9/`.
- Woods, leather and stone are unchanged: probe hexes are within 1 of the r8 snaps.

## 2026-10-19 04:21 MDT · Gauge round 8 (fields, wording)

- fx Parameters now uses the shared length field. Lengths show and read in the current unit (95.9843 in, not 2438). Range, step, default and option labels are in that unit too. Apply on the text as shown stores nothing. An out-of-range value keeps the dialog open and gives the range in the shown unit. Non-length parameters are plain numbers. Form dialogs take a `length` field spec (`ui/dialog.ts`).
- Pattern dialogs: spacing and centre are length fields. OK on the shown 1.9685 in stores 50 mm exactly (it stored 49.9999).
- Tool options keep typed-but-not-entered text through a unit switch: it is converted, not rebuilt away. Any length field's converted text then stores exactly what was typed (12 mm → "0.4724" in → 12).
- Cut-list panel: "cut 507 · shoulder-to-shoulder 469 · tenons 38" (was "cut length · 469 between shoulders + 38 tenons").

## 2026-10-19 04:11 MDT · Copper identity (Gauge r8)

- Metal studio (default view): no dark regions any more. Faces that mirrored the old dark side drew walnut-brown (the rb1 front band #542903, the shaded back leg). Every direction from the floor edge to +30° now reflects at least 0.34 (0.50 round the side-face ring). The surround is still structured: a broad key lobe, four large softbox panels 90° apart that reach up the walls, a vertical gradient and an overhead softbox.
- Finite studio sphere: metal reflections are looked up where they meet a sphere round the model (1.1 × its half-diagonal; `metalStudioSphere` / `metalStudioProject`, GLSL in `extrudeView.studioProjected`). One flat face (a 2.4 m band, even in an ortho view) therefore grades along its length instead of drawing one flat value.
- Warm-metal boost is now an F0 lift (`metalF0Lift`, colour × the slot map, no channel above 0.95). It replaces the envMap-intensity boost, which also tripled the white Fresnel term and turned lit faces salmon (#ecab8c).
- `scripts/copper-sample.mts`: a per-part check on real-tab snaps. It uses the dump's bboxes projected with the snap's camera (`meta.camera`) and refined by the ray-cast probe grid (`meta.probeGrid`). Each warm-metal part must be at least as bright as the walnut, orange-copper (hue 12–40°, s ≥ 0.55, v ≥ 0.5), ΔE ≥ 15 from the walnut, and graded (p90 − p10 ≥ 30). `scripts/copper-snaps.sh` takes the rb1 view set and `scripts/copper-regress-snaps.sh` the dresser, Lounge and blackened-steel views.
- Woods, leather and stone are unchanged (identical probe hexes before and after).

## 2026-10-19 03:20 MDT · Bench r5 bench updates

- Fixture: `scripts/fixtures/design-json/dining-table-stone.shape.tcf.json` (and its public/examples copy) is now Bench's `docs/examples/dining-table-stone.tcf.json`. The old profile.shape variant is built in memory (`scripts/lib/shapeVariant.ts`). Bench's r5 dining chair, coffee table and the rb1 r5 ring-band table are audit fixtures (`scripts/fixtures/design-json/bench-r5/`).
- Cut list: `cutList[].finished.lengthMm` is the cut length (tenons included). `shoulderLengthMm` and `tenonAllowanceMm` are read, shown in the panel ("cut length · S between shoulders + A tenons"), and carried by edits: the shoulder follows the length and the row's note is rewritten. `tcf.parts[id].tenonEndOf` marks a drawn tenon end with no row of its own. Rows built from the parts group by size, material and joinery set. dim-audit 8d matches the part to the shoulder length (or to the part plus its drawn tenon ends), and the new 8e checks cut = shoulder + tenons.
- Wrapped edges: a quarter-ring band corner (outer R + bt / inner R) eases only its outer arc. The inner arc stays flush with the core and the ends butt the strips. A ring band's hole wall was already straight. The covered-edge check ignores points in a ring band's hole.
- docs/import-format.md §Tessellation: the worked examples were rechecked against the formula. A 90° R 75 corner gives 11 segments, not 8.

## 2026-10-19 00:45 MDT · dimensions (Gauge's specs)

- Import: `profile.shape` is the source of truth. Inline outlines are compared by geometry (symmetric Hausdorff ≤ 0.5 mm), not point counts, in validate.ts and in library profiles. The tessellation definition is in docs/import-format.md § Tessellation. Adaptive arc, ring, fillet and cylinder segments (src/tess.ts, chord error ≤ 0.2 mm). `filletPolygon(…, seg)` stays exact unless asked to adapt (Bench's inline format).
- test-shape-kinds writes its sample to os.tmpdir(). `--write-example` regenerates docs/examples/profile-shape-1.2.json on purpose; it was regenerated once with the new tessellation (its 64-point Ø1200 ring was 0.72 mm off).
- Viewport: declared edge profiles are drawn exactly (CSG). The generic looks round-over is off unless ?bevel=look is set.
- `window.__makerCadDump()`, `npm run dump`, overall W × D × H in mm and in (1/16); inches in the inspector and the measure readings.
- Ortho presets (Front / Side / Top ortho, a toggle, `?view=…&ortho=1`); `npm run snap -- --ortho`.
- scripts/dim-audit.mts runs in npm test on our fixtures. `npm run dim:audit` writes docs/dim-audit.md for Gauge's pieces.

## [Unreleased]

- tcf.design (Bench §8/§9 answers): `features[].offState` {parts, adds?, removes} on on-files and `onState` {parts, removes} on off-files are read and applied both ways by a feature switch (shared parts replaced by id, other-state-only parts added, now-only parts removed); the export writes the mirror (offState ↔ onState) with only live part ids. `slotSwap.parts` is taken as listed; an empty list is a reader warning (the "feature parts minus creates" fallback is gone). Inlay recesses `tcf.parts[host].recess[]` (face ±x/±y/±z, depth, rect/ring outline, bind on depth / outline.width / outline.height) are read, follow the parameters, are cut into the host in the 3D view, the Cycles export and STL/STEP meshes (manifold), listed as "pockets" on cut-list host rows and in the inspector, and written back; `features[].createdRecess` carries a created inlay's pockets while the feature is off. Hosts with a real pocket no longer use the flush-inlay depth bias / nudge. Bench's single-feature off/on pairs: 311 of 311 match on every part and pocket (40 of 40 slotSwap pairs).
- View performance instrumentation (`?debug=view`): per-frame JS and render() time, rAF gap, shader programs and new programs/s, textures, setParts / rebuild / resize counts per second, long tasks. `setParts` with unchanged parts and selection, resizes to the same size, and view-cube updates for an unchanged camera are now no-ops.
- Copper: base colour linear (0.955, 0.60, 0.47) (#facbb6), roughness 0.27, metal roughness map ±0.03 (was ±0.08). The metal studio is a light-grey room (floor 0.12, walls 0.2, ceiling 0.29) with wider softboxes, envMap ×1.0. `copper-sanity` uses three's exact ACESFilmic.
- Walnut is a cooler, darker chocolate (#3f2c23, grain #4f3a2e / #261a15) so it no longer reads as copper next to copper legs.
- Leather / cloth lobes (clearcoat, sheen) are set explicitly after the material is built; the overlay shows sheen roughness and colour and flags a stale module if the material disagrees with its look.
- Escape (nothing being typed) clears the part selection in the 3D view.

- Metals in the default view use their own environment, a generated studio (`liteLights.METAL_STUDIO`: two horizontal softbox rings and a top light over a dark room, a half-float equirect DataTexture → PMREM, no file). Before, vertical faces seen from above reflected the evenly lit room floor and read as matte paint. Copper is roughness 0.25 at metalness 1 with envMap ×1.35. The box bevel is 10% of the thinnest side, at most 4 mm. `scripts/copper-sanity.mts` (CPU ray march with the same BRDF and studio, PNG through @napi-rs/canvas) checks the highlight and is part of npm test.
- `?debug=view` adds a corner overlay: env, metal env, tone mapping, spec lights, mode, draw calls, WebGL version + UNMASKED_RENDERER, pixel ratio, FPS, and the selected part's material (type, look, metalness, roughness, clearcoat, sheen, envMap). Console lines: `[maker-cad] view renderer: …` and `[maker-cad] view env: …` (console.log).
- Software WebGL (SwiftShader, llvmpipe): pixel ratio 1, and an idle view redraws at most 4×/s; orbiting renders every frame.

- Default view with looks: a camera-relative key and rim light pair for specular highlights, on top of the RoomEnvironment PMREM. The active environment is logged once per change as `[maker-cad] view env: …`. Copper is roughness 0.3 at metalness 1, and metal envMapIntensity is 1.3. Box parts get a 1.5 mm rounded edge (at most 8% of the thinnest side) so edges catch light; edge lines stay the sharp box's.
- Leather has a clearcoat and sheen lobe (cognac clearcoat 0.7 @ 0.22, sheen 0.5).
- Unreachable brief images show an "image unavailable offline" placeholder instead of a broken-image icon.

- Default-view metals: metal looks take the environment as their own envMap at METAL_LITE_ENV 2.2, so they no longer pick up the dimmed room light. Copper is now #f2a07a at roughness 0.16 with near-zero bump, and reads as salmon-orange metal instead of walnut.
- Leather: cognac #7a3a1a with clearcoat 0.45 and sheen 0.22; saddle tan gets clearcoat and sheen too. Linen: a visible plain weave with slubs and heathered mottling, and a pale sheen.
- Reader notes appear expanded at the top of the piece panel, with a warning style.
- Photoreal export: flush inlays sit 0.3 mm proud (flushInlayNudge).
- public/examples/bench-1b2 now holds every fixture: the root examples were missing, so the dev server fell back to app HTML. A test checks the copies are byte-identical.
- New test scripts/test-tcf-1b-items.ts: createdParts and fallback, tcf-prompt-2, Save → reopen → export.

- fx Parameters on an imported design lists the design's own parameters: a dropdown for options, a min–max / step / default hint, and locked ones named in the note with their reason. The timeline name = value field is kept below.
- Flush inlays (stone strip let into a bed side rail, shared coplanar face) are drawn in front of their host; `flushInlays()` lives in importFormat/shape.
- `slotSwap` with empty `parts` falls back to the feature's parts minus `creates` (matches Bench's cabinet off-export). 38/40 Bench off/on pairs match; lounge round-leg is a Bench data gap.

- **maker-cad.import 1.2 (2026-10-18 00:40 MDT), additive:** `profile.shape` kinds `ring` (disc or band, `thickness`), `arc` (band under an arc: `width` chord, `rise`, `thickness`) and `top-rounded` (arched top: `width`, `height`, `rise`), with bindable `profile.shape.thickness|rise`. Outlines, holes, exact arcs and `.exact.dxf` regenerate from bindings. Export writes the lowest version a file needs (1.0 / 1.1 / 1.2). Unknown kinds from newer writers are a warning, and the inline outline is used. Sample: `docs/examples/profile-shape-1.2.json`. Tests: `scripts/test-shape-kinds.ts` (20). The `maker-cad.ready` message reports 1.2.
- **Imported pieces look like their materials in the default view (2026-10-18 00:40 MDT):** every slot maps to a PBR look by appearance hint → catalog id / product / name keywords → per-kind fallback (`src/render/importLooks.ts`). New looks: saddle tan and cognac leather, plain-sawn oak, Calacatta / Carrara / Nero marble with procedural veins (three.js and Blender), bronze, aged copper, verdigris. Copper, brass and steel are metallic 1. Shaded and edge modes use a generated room environment and ACES tone mapping when an imported piece is shown, with the view's own lights dimmed. Realistic mode is unchanged. Fallback to flat colours: `?looks=flat`, WebGL1 or small max texture size, or more than 2500 parts. Tests: `scripts/test-import-looks.ts` (40).
- **Many-part pieces render fast:** identical part shapes share one geometry, 4+ identical parts with one look are one InstancedMesh, and edges are merged into one LineSegments. A 500-part stress piece goes from 1001 to 36 draw calls; picking, selection and photoreal export stay per part. Manual check: `scripts/perf-import.mts` (needs the dev server and Chrome).
- **Tests use saved fixtures first:** `test-design-json` / `test-tcf-design` read `scripts/fixtures/design-json/{bench-draft,bench-1b,bench-1b2}`. Bench's live tcf-site files are only an informational extra, so renames can't break the run. `bench-1b2` = Bench's Phase 1B examples, schema and 7 exports, also served at `/examples/bench-1b2/`. `test-profile-shape` now expects `features[].createdParts` for tcf files.

- **Bench's current examples (2026-10-17 23:35 MDT):**
  - tests now use Bench's renamed `chair.tcf.json` / `table-stone.tcf.json` (from tcf-site when present, else the `scripts/fixtures/design-json/bench-1b/` snapshot, which includes the schema);
  - the earlier `dining-*` drafts stay as saved copies in `bench-draft/` for the arcs, options and history they cover;
  - both new files are served at `/examples/chair.tcf.json` and `/examples/table-stone.tcf.json` for `?import=`.

- **Metal supplier (2026-10-17 23:30 MDT):** Vivid Copper (`vivid-copper`) is now the default copper/metal vendor. The old "dropped" warning is gone, and a metal catalog entry without a vendor is read as Vivid Copper (default). HN Deco Metal (`hn-deco-metal`, `hn-deco`) is accepted as an alternate, as the vendor or in `aliases[]`, and is shown as an alternate supplier line. Tests: `scripts/test-metal-vendor.ts` (9).

## maker-cad.import 1.1 (2026-10-17 ~23:00 MDT)

- **Format 1.1, strictly additive:**
  - optional bindable `part.profile.shape {kind: rect | rounded-rect, width, height, radius, cx, cy, holes[]}`;
  - bind keys `profile.shape.width|height|radius|cx|cy` and `profile.shape.holes.<n>.*`;
  - an optional top-level `makerCad {version, offFeatureParts}` block.
  All 1.0 files (926-export corpus) validate and load unchanged. Exports say `"1.1"` only when they use a 1.1 feature. Schema: `docs/import-format.schema.json`; sample: `docs/examples/profile-shape-1.1.json`.
- **Extrusions:** the outline and opening regenerate from the shape bindings (`src/importFormat/shape.ts`); the exact profile and `.exact.dxf` follow.
- **Round trip (tcf):** after an edit, the export updates the shaped library profile, carries the cut list (finished/rough sizes, board feet, areas) and BOM along with the dimension changes, updates `overall`, and sets `manufacturing.derivedFrom` to the new revision only when every change was carried.
- **Features:** a feature switched off can be switched back on after export → re-import, via `makerCad.offFeatureParts`. Older files get a message naming the missing parts.
- **UI:**
  - the piece panel is now the first dock section instead of floating over the 3D view, so it no longer covers Fit or the view cube;
  - the inspector's Supplier row shows the resolved vendor name (id), product, catalog entry and slot;
  - the Provenance row shows precision · source · ref · ±tolerance for the part (or the piece default), plus per-field entries;
  - piece images load on demand ("Show N images"), so an unreachable concept image no longer logs a network error on import.
- **Fixture:** `scripts/fixtures/design-json/dining-table-stone.shape.tcf.json` (served at `/examples/dining-table-stone.shape.tcf.json`), built by `scripts/make-shape-fixture.mts`. Tests: `scripts/test-profile-shape.ts` (37).

## Design JSON workstream (2026-10-17): Bench `tcf.design` 2.x import, extrusion/profile support

- **Import:** new extension-block layer (`src/importFormat/extensions.ts`, the only file with `tcf` wire names) maps Bench's `tcf` block into Maker CAD's internal model (`src/importFormat/model.ts`, `PieceExt`/`PartExt`). It reads:
  - slots → catalog material vendors (ThinSlabz, HN Deco Metal, …);
  - the profile library with fillet radii;
  - features as accents (`drives` / `offValue` / `creates`);
  - cut list, BOM, hardware kits, relations, assemblies/roles, parameter meta, revision;
  - provenance (longest-path lookup).
  Unknown blocks or fields produce warnings, never errors. Plain `maker-cad.import` 1.0 files (incl. 926 saved Bench exports) load unchanged.
- **Accents:** a checkbox per accent. Toggling is one undo step and adds or removes the parts the accent creates. Parameters driven by an enabled accent are locked (◆).
- **Inspector / browser:**
  - extrusions are marked `⬒` in the tree and can be picked;
  - inspector rows: Role, Precision/Provenance, Supplier, Accent, Profile, Grain, Process, Cut list, Hardware, Shop notes;
  - panel sections: materials with vendor line, accents, hardware, cut-list table, BOM, revision and source badge.
- **Lenient `axes`:** a non-canonical `axes` string is now a warning (the frame is fixed by the spec).
- **Photoreal looks:** these now follow imported materials (`src/render/importLooks.ts`).
- **Fixtures:** `public/examples/stone-table-extrusion.json` (five extrusions, pure 1.0) and Bench's two draft examples (served copies).
- **Docs:** `docs/import-format.md` (extension blocks, `tcf` mapping) and `docs/import-format-changes-for-bench.md`. `docs/import-format.schema.json` is byte-identical.
- **tcf.design 2.0 final draft (22:22 MDT):**
  - **Provenance:** resolved for parameters, parts (with globs), part fields, cut rows and `overall` (the longest path wins).
  - **Physical joints:** read from `manufacturing.joints`, with the 1.0 joinery as fallback.
  - **Exact profiles:** arcs, including arc3. Fabrication adds `<stem>.exact.dxf` with true arcs (polyline bulges); the standard DXF is unchanged.
  - **Design history:** shown with customer notes.
  - **Renders:** current / stale / legacy, with the tcf-prompt-1 hash checked (built-in SHA-256).
  - **Parameter locks:** `ownedBy: feature:*` and `editableBy` without maker are locked; `options` become a picker; values follow `step`.
  - **Single message:** a `tcf` block with no reader gives one clear line.
  - **Round trip:** new **Export design JSON** button. The `tcf` block goes back out unchanged, or after an edit gets a new revision (`<id>-mc<n>`, parent, `changes[]`, history), stale renders and a stale cut list. Accent overrides are folded into the 1.0 parameters.
  - **New files:** `src/importFormat/tcfWrite.ts`, `sha256.ts`, `src/fab/exactDxf.ts`.
- **Tests:**
  - `scripts/test-design-json.ts` (80);
  - `scripts/test-tcf-design.ts` (62): Bench contracts, plus schema validation of our exports against Bench's schema;
  - `scripts/ui-design-json.mts` (36, jsdom).
  All three run in `npm test`.

## Photoreal workstream (2026-10-14)
- **Offline photoreal (Blender 4.5 LTS / Cycles, CPU + OpenImageDenoise):**
  - Export → Photoreal → **Render…** exports the visible model as .glb (grain-oriented UVs, materials in `extras.maker`, recline keyframes) and renders it in the background with `tools/blender/photoreal.py`.
  - Options:
    - camera presets;
    - lighting: a studio cyclorama with key / fill / rim lights, or room HDRIs on a shadow catcher;
    - depth of field, a 1.2 mm edge bevel shader, stills, turntable, and the recline animation (encoded to H.264).
  - The dock shows progress and the result. Times are logged to `media-dev/render-jobs/render-log.jsonl`.
  - The dev server also follows jobs started from the CLI, and marks a job "interrupted" only when its process is gone.
- **Material library (17 looks):**
  - woods: quartersawn white oak with ray fleck, walnut, maple, cherry, plywood;
  - leathers and fabrics; slate and limestone;
  - metals: blackened, brushed and powder-coated steel, brass, copper;
  - clay.
  - Wood grain follows each part's long axis.
- **Realistic display mode (three.js):**
  - PBR materials that match the Blender ones, with procedural textures;
  - HDRI environment, VSM soft shadows on a shadow-catcher ground, GTAO, ACES tone mapping.
  - Inspect → Display → Shaded / Edges / Realistic. **Appearance…** sets a body's material; it is saved in the project as `appearance` (optional, no version bump) and can be undone.
- Showcase renders of recliner 7-P are in `media-dev/photoreal/`:

  | output | size | samples | time |
  |---|---|---|---|
  | front three-quarter | 1800×1200 | 192 | 209 s |
  | side | 1800×1200 | 192 | 194 s |
  | close-up of slate and lever | 1800×1200 | 256 | 587 s |
  | recline video | 960×600, 96 frames (4 s) | 32 | 1200 s (12.5 s/frame) |

  Machine: 8× Xeon vCPU, 16 GB.
- Tests: scripts/test-photoreal.ts (49) and scripts/ui-photoreal.mts (13), both added to `npm test`. Docs: docs/photoreal.md and docs/photoreal-progress.md.

## Phase 7 polish (2026-10-14)
- The autosave restore and save messages now count every kind of item: shapes, constraints, solids, timeline features, parts, sheet-metal parts, mesh bodies, components, joints and drawing sheets. An empty model says "empty".
- Tutorial:
  - Opening it starts loading the solid kernel in the background.
  - Each step switches to its ribbon tab, so the highlighted control is visible.
  - "Show me" now highlights the control and explains it first. A second click ("Do it for me") does the step.
- Imports are placed beside existing geometry by default: STEP and STL go 20 mm to the +X side of the bodies, DXF to the +X side of the sketch. Each import asks for a placement ("Beside" or "File coordinates"). STEP placement can be changed later in the Import feature's dialog. Older projects keep file coordinates.
- STEP round-trip test: export, import, same volume (relative error ~1e-14), same faces and bounding box, done twice.
- Versions are now stored in IndexedDB, with localStorage as the fallback. Existing localStorage versions move over once. Writes persist in the background, and a failed write is rolled back with a plain message. Tested with fake-indexeddb (new dev dependency), including an 8 MB version.

## Phase 7: import, versions, undo everywhere, tutorial (2026-10-14)

### Fixes from the Phase 6 Chrome pass
- Real docking: a right-hand dock column (320 px; 30 px when collapsed). The 3D canvas shrinks for it, so the ViewCube and Iso/Fit are never covered. It holds collapsible Browser, Inspect, Assembly, BOM and Sheet metal sections.
- Sheet-metal parts (and their bends) now appear in the new Browser tree. They can be selected and deleted there.
- Bend radius is now a field in the Flange and Bend dialogs. Changing it gives the part custom rules, and it is still checked against the minimum radius.
- Tooltips no longer cover panel text. They sit beside, above or below the whole panel, dock, timeline or dialog.

### Phase 7
- STEP import: each solid in the file becomes a B-rep body on the timeline ("Import STEP"). Later features work on it, and the file is stored in the project. Plain messages for files that aren't STEP or have no geometry.
- STL import (binary/ASCII, mm or inch) as a mesh body. It works with display, measure, section, mass, interference and the Browser, and reports open edges.
- DXF import into the sketch: lines, arcs, circles, LWPOLYLINE/POLYLINE with bulges, and $INSUNITS. Other entities are counted and reported. One undo step.
- Named versions in local browser storage, with save, restore (undoable), compare against current or previous, and delete.
- Undo/redo now covers Inspect settings, meshes and version restores, as well as the existing areas. Creating a drawing sheet is one step. A fuzz test checks that undoing everything returns the empty model.
- First-run guided tutorial (sketch → constrain → extrude → fillet → drawing), with Skip, Back and Show me. It can be reopened from Help → Tutorial.
- Project format v8 (meshes, inspect). Older files migrate.
- docs/parity-summary.md: tool-by-tool status against Fusion and AutoCAD.
- Tests: scripts/test-phase7.ts (41) and scripts/ui-phase7.mts (59). Screenshots are in media-dev/phase7/.


### Added — Phase 6 (sheet metal, realistic scope) — 2026-10-14
- **Sheet-metal rules** (`src/sheetmetal/rules.ts`): thickness, inside bend radius, K-factor, minimum radius, minimum flange and max angle.
  - Presets from SendCutSend's bending calculator: A36 .250″ (R .150″, K .36), A36 .313″ (cut only, since SCS doesn't bend it), 11 ga steel (R .063″, K .38), 16 ga steel (R .063″, K .40) and 5052 aluminium .125″ (R .125″, K .44). Custom rules are also available. The default is 11 ga.
  - Bend maths: BA = θ(R + K·T), OSSB = tan(θ/2)(R + T), BD = 2·OSSB − BA. The 90° BD matches the SCS table to within 0.002″.
- **Parts** (`src/sheetmetal/model.ts`):
  - A rectangular base plate (outside dimensions) with optional holes.
  - **Flanges** on any free edge, with an angle (up to the stock's limit), an outside length, and up or down.
  - **Bends** along X or Y at a position on the flat, with an angle, up or down.
  - The folded solid is built on cylinders through each bend zone. **Flat pattern / Folded** toggle.
- **Refusals in plain words.** Each one keeps the dialog open:
  - a radius under the material minimum ("A 0.3 mm inside bend radius is too tight for 3.02 mm steel A36 — the minimum is 1.51 mm. Set the bend radius to 1.51 mm or more.")
  - cut-only stock
  - an angle past the limit
  - a flange too short to form
  - flanges crossing a bend line
  - mixed bend directions
  - overlapping zones
  - holes in a bend zone (holes near a bend get a warning)
- **Bend-line DXF**: the outline and holes stay on CUT; dashed bend lines go on their own **BEND** layer, and labels such as "B1 UP 90° R1.6" go on **BEND_NOTES**. The validator checks that each bend line sits inside the outline. A part with no bends writes the same CUT-only DXF as before.
- **Fab export**: sheet-metal parts go into the Fabrication zip. The flat DXF and STEP/STL come from the folded solid. When bent parts are present, the manifest gains `bends` and `bend_details` columns (count and direction) and the README gets a press-brake note. Packages without bends keep the rev 7 columns and README.
- UI: a **Sheet metal** ribbon group (part, rules, flange, bend, flat pattern, flat DXF) and a sheet-metal panel in the 3D view (rules, flat size, bends, warnings, feature list with ✕). All of it supports Undo/Redo and is saved in the project (project format v7).
- Tests: `scripts/test-sheetmetal.ts` (35) and `scripts/ui-sheetmetal.mts` (25), both in `npm test`. Screenshots and sample DXF/zip are in `media-dev/phase6/`.

### Fixed — after Phase 5 review
- Faces seen from below are lit: the hemisphere ground colour is now a warm mid-grey, and an under-fill light was added (`src/viewLights.ts`). Bottom-face irradiance went from about 0.12 to 0.73.
- The popped BOM is a fixed window clamped to the viewport, with no page scrollbar. It can be dragged anywhere and stays clamped where it's dropped, including after a window resize.
- New sheets default to Letter.
- Adding a section keeps a scale you picked, and warns ("the views don't all fit at 2:1 — Scale → Auto would use 1:1") when the views no longer fit. Sheets left on Auto still re-scale.
- Dimension text slides clear of the section arrows and letters.

### Added — Phase 5 (drawings, realistic scope)
- **Drawing workspace** (Drawing → Drawing workspace; `src/ui/drawingWorkspace.ts`). A full-pane sheet editor with a side panel.
  - Sheets: + Part sheet (one body or all bodies) and + Assembly sheet. Each has a sheet list, Delete (Undo restores it) and an empty state.
  - Sizes: Letter, Tabloid, A4 and A3, all landscape. Scale is Auto (the largest standard scale that fits) or fixed from 4:1 to 1:20.
  - **Title block:** THOMAS CUSTOM FURNITURE CO., the part name, scale, date, material (from Mass properties), rev, sheet n/m, drawing number, drawn by and size, plus "UNITS mm · THIRD-ANGLE PROJECTION · DO NOT SCALE". A dialog edits every field.
  - Sheets save with the project (project format v6) and every edit is one undo step. A view or annotation drag is a single step.
- **Views from the B-rep** (`src/drawing/projectKernel.ts`, a new `drawing` request in the kernel worker).
  - Front, top, right and iso views come from OpenCascade hidden-line removal. Hidden lines are dashed on their own layer, and hidden lines that lie on visible edges are dropped.
  - Full circles get centre marks. Third-angle auto layout (`src/drawing/layout.ts`) places the sections either in a column or under the front view, whichever allows the larger scale.
  - If the iso doesn't fit at the sheet scale, it drops to the next standard scale and is labelled "SCALE 1:n".
  - Views can be dragged. Their dimensions are stored in view-local model mm, so they follow the view and keep exact values.
- **Section views:** X, Y or Z plane at an offset (default: through the middle).
  - The kept half is projected, and the cut faces (the planar faces on the cut plane) are hatched at 45°, even-odd so holes stay open.
  - The cutting line, with arrows and letters, is drawn on the top view (the front view for Z sections). Views are labelled "SECTION A-A".
- **Annotations:** linear dimensions (Auto, Horizontal, Vertical or Aligned; points snap to vertices, edge ends and hole centres), radius, diameter, angle (between two edges), notes (multi-line, optional leader) and **hole callouts**.
  - Callout text comes from the Hole feature: "2× Ø6 THRU / CBORE Ø11 DP 6", "Ø10 DP 12", "4× M8 TAP THRU".
  - Select mode drags annotations; Delete removes them.
- **BOM table** on assembly sheets: ITEM / PART NO. / NAME / QTY / MATERIAL, from the assembly BOM. Instances are projected in their solved poses.
- **Export:** a PDF of all sheets, one page each (`src/drawing/writers.ts`). It is hand-written PDF 1.4 with Helvetica and real text you can search.
  - DXF of the active sheet: R12, mm, with layers BORDER, VISIBLE, HIDDEN (DASHED), CENTER, HATCH, DIM, TEXT, TITLE and BOM.
- Tests: `scripts/test-drawing.ts` (40 checks: projection, sections, layout, snapping, callouts, page content, and SVG/PDF/DXF with poppler) and `scripts/ui-drawing.mts` (59 checks), both in `npm test`.
- Screenshots: `media-dev/phase5/01–04` are real PDF pages rendered with `pdftoppm` from `media-dev/phase5/apron-set.pdf` (Tabloid part, Letter part, A4 sections, A3 assembly with BOM). A sample DXF is included (`tools/shots-phase5.mts`).

### Fixed — Phase 4 Chrome check
- **BOM pop-out** is now a floating window of its own. It opens beside the Assembly panel, never on top of it, and stays on screen in a narrow pane. Drag its title bar to move it and its corner to resize it. Dock puts it back.
- **ViewCube:** faces turned away from the viewer no longer take clicks (Chrome hit-tested the hidden RIGHT face over BOTTOM), so BOTTOM is clickable.
- **Selection highlights are depth-tested.** A picked face or edge no longer shows through the body (for example in the bottom view). The CoG marker, dimension lines and clash solids are deliberately drawn on top.
- **Tooltips** for controls inside the Inspect, Assembly, floating BOM and Drawing panels open beside the panel instead of covering it.
- **Mass-properties materials are saved in the project** (v6, migrated from v5) and are undoable.

### Added — Phase 4 (inspection, realistic scope)
- **3D picking** (`src/inspect/pick.ts`). Kernel meshes now carry their B-rep face and edge groups (`faceGroups`, `edgeGroups`).
  - A click snaps to a vertex (9 px), then an edge (7 px), then the face under the cursor. Snapping skips anything hidden behind the hit face.
  - Works on timeline bodies and posed assembly instances. Results are in the kernel frame (mm, Z up).
  - Filters: Any / Point / Edge / Face.
- **Measure** (Inspect → Measure, **Shift+M**; `src/inspect/measure.ts`).
  - One item: vertex coordinates; edge length, plus radius and diameter for arcs and circles; face area, plus radius for cylinders.
  - Two items: distance with ΔX/ΔY/ΔZ, minimum distance between any combination of items (exact on the tessellation), centre distance for circular edges, and the angle between edges, faces or edge and face. Parallel faces also give the plane separation.
  - The picked items are highlighted, and a dashed dimension line is drawn on top of the model. Esc or Clear starts over.
- **Section** (`src/inspect/section.ts`).
  - X, Y or Z plane with an offset slider (live, in-place) plus a number box, and Flip.
  - Cuts use manifold `trimByPlane`, so every cut is a closed, capped solid. Caps are drawn orange, with a translucent plane quad. The total cut area is reported.
  - Solids are cached while the plane moves.
- **Mass properties** (`src/inspect/massProps.ts`, `materials.ts`).
  - Density library: red, white and European oak; hard and soft maple; black walnut; mild and stainless steel; aluminium 6061; slate.
  - Per-body material picker. Free-text component materials are matched to the library ("Oak" → red oak).
  - Volume is the exact B-rep volume. The centre of gravity is mass-weighted across bodies. Bounding box size is shown.
  - The CoG marker and the box are drawn in 3D.
- **Interference across all bodies.** "Check all bodies" runs an exact boolean between every pair of bodies on screen (timeline bodies and assembly instances). The overlap solids are drawn red, with volumes listed. The result is cleared when anything moves.
- The Inspect panel sits at the right of the 3D view. It is collapsible, and Fit leaves room for it.
- Tests: `scripts/test-inspect.ts` (48 checks) and `scripts/ui-inspect.mts` (41 checks), both in `npm test`.
- Screenshots: `media-dev/phase4/01–06` (`tools/shots-phase4.mts`).

### Changed — Phase 3 polish (2026-10-13 Chrome re-check)
- **BOM:** the assembly panel widens while the BOM is docked, and the BOM cells no longer wrap. **⇱ Pop out** opens the BOM wide across the view; **⇲ Dock** puts it back.
- **Explode:** the view re-fits when you release the Explode slider.
- **Fit centring:** a collapsed panel header was counted as covering the whole left side of the view, which pushed Fit right of centre. Panels under 4 % of the pane are now ignored, and each panel claims whichever strip (side or band) costs the least view area. A test checks that the Fit target projects to the centre of the free area.
- **Assembly panel:** the header reads "Assembly ▸ · empty" or "· 2 parts, 1 joint". It is dashed and muted when empty. Opened while empty, it shows a clear empty state with a "+ Component from a body" button.

### Fixed — Phase 3 browser test (2026-10-13)
- **New didn't clear the timeline or bodies.** A kernel reply still in flight when New was pressed landed afterwards and re-rendered the old bodies and timeline. Kernel results now carry a generation number and stale ones are dropped. An empty timeline clears the bodies, assembly and BOM. Undo still restores everything.
- **The extruded 100×20 rectangle never appeared ("1 body").** There were three causes:
  - The Operation defaulted to *Join* whenever any body existed, so a disjoint profile was fused into the existing body.
  - With nothing selected, the default profile was the oldest one, not the new one.
  - The obvious **E** key and the props button ran the mesh quick extrude, which is not on the timeline.
  - Fix: *Join* is now the default only when the profile overlaps a body, otherwise *New body* (`defaultBodyOp`). The default profile is the newest one no feature uses. **E** and the props **Extrude…** button open the timeline Extrude; Quick extrude moved to **Shift+E**.
- **Range sliders barely moved, and arrow keys did nothing.** Every drive `input` rebuilt the Assembly panel rows, which replaced the slider under the pointer. The page-level arrow keys also called `preventDefault` and drove the recliner lever. Rows now rebuild only when the structure changes, and values are patched in place. A focused slider keeps its own arrow keys. A drag is one undo step.
- **Exploded parts stayed red.** The clash check used the assembled poses. It now uses the exploded positions.
- **Layout:**
  - The Assembly panel is collapsible: collapsed when empty, expanded once components exist.
  - The BOM is docked inside the Assembly panel.
  - Joint rows use two lines (name and ✕, then the slider).
  - The sketch props panel folds and is narrower.
  - Tooltips appear after 600 ms, below the control and flipped or clamped to stay on screen. They never show while a button is held and hide on any press, key or scroll.
  - Fit and auto-framing use `insetsFrom` / `insetFrame` with a camera view offset, so the model is framed in the area the panels leave uncovered.
- Tests: new `scripts/ui-regress-p3.mts` (38 checks) is added to `npm test`.

### Added — Phase 3 (assemblies, realistic scope)
- **Components and instances** (`src/assembly/*`, Assemble tab → Assembly panel in the 3D view).
  - *+ Component* makes a reusable part from a timeline body, with an optional part number and material.
  - *Insert* places instances by position and rotation; the first instance is grounded (⚓).
  - Editing the body updates every instance. A body that becomes a component is drawn only through its instances.
- **Joints**: rigid, revolute (hinge) and slider, each with an origin, an axis, optional lower and upper limits, and a current value.
  - The solver treats joints as a tree hanging off the grounded and free parts. Each child keeps its as-placed offset at 0, and limits clamp the drive.
  - Refused with a plain-language message: two joints moving one part, a grounded child, parent = child, a deleted instance, and joint loops (reported).
- **Joint drive**: each moving joint gets a slider spanning its limits.
  - Dragging previews live with no undo step; releasing commits exactly one undo step.
  - Interference is rechecked while the joint moves, and clashing instances turn red in the panel and the 3D view.
- **Interference sweep** (*Sweep* per joint, or Assemble → Interference sweep): drives the joint through its range at 37 positions and reports where and how much it clashes, e.g. "Pivot: interference at 12/37 positions, −90°…90° (Base:1 ↔ Arm:1; worst 4.00 cm³)".
  - Uses exact mesh booleans (manifold-3d) on the welded kernel meshes. A pair counts as clashing only if the overlap is over 1 mm³, so parts that just touch don't count.
- **Live BOM** panel: one row per component with part number, name, quantity, material, size and volume. *Export CSV* (also under Export) writes `maker-cad-bom.csv` with totals; cells are quoted properly.
- **Exploded view**: an Explode slider pushes instances out from the assembly centre.
- Project format **v5** adds `assembly` (components, instances, joints, explode), validated on load. v4 files migrate to an empty assembly.
- Tests:
  - `scripts/test-assembly.ts` (33 checks): kinematics, limits, rigid follow-through, interference volumes, sweeps, BOM/CSV, explode, validation and the duplicate-id repair.
  - `scripts/ui-assembly.mts` (38 checks): the real app in jsdom with the real kernel and manifold.
- Screenshots: `tools/shots-phase3.mts` writes `media-dev/phase3/01–06`. The software rasteriser is now shared (`tools/lib-softRender.mts`).

### Fixed
- **Duplicate shape ids crashed the solver** ("object with id r.p0 already exists"). Documents are repaired on load, and a shape added with an existing id gets a fresh one (`src/sketch/uniqueIds.ts`). The solver also refuses duplicates with a message instead of throwing.
- **ViewCube**: the cube now has margin and the button bar sits above it, so in Iso the RIGHT face no longer covers the Fit button.
- **New** turns the recliner preview off, so its panel collapses to the "Recliner" toggle. The lever readout now wraps at the panel's full width instead of a 44 px column.
- **Header**: New, Open and Save each get their own auto-width column, so Open no longer stretches across the header.
- **Fillet** defaults to All edges.
- **The first timeline body** is framed with more margin (1.6× the bounding sphere, was 1.1×).

### Fixed — Phase 2 browser test (Oct 13)
- **Timeline solids missing from the 3D view.** The kernel meshes were in the scene, at the sketch origin (x 650), but the camera stayed framed on the recliner or the restored model, so the body was off-screen or hidden behind it. The footer only counted quick-extrude solids. Now the first timeline body is framed (later rebuilds keep the camera where it is), and the "Solids" count includes timeline bodies. Building the scene objects moved to `src/kernel/sceneGroup.ts`, so it can be tested without WebGL.
- **ViewCube FRONT/RIGHT.** The face-to-camera mapping was correct (+Z front, +X right, +Y up; now covered by tests). The real problem: in a straight-on view the neighbouring faces are edge-on, so clicking where "RIGHT" was hit FRONT again. Added ▲▼◀▶ arrows that turn the view 90° to the adjacent face. The cube also moved off the recliner panel.
- **Fit** now zooms to fit along the current direction. It used to jump to the Home view. The camera maths lives in `src/viewMath.ts`, which also accounts for tall panes.
- **Default hole position** is the profile's centroid: the selected profile, else the first extrude's profile. It used to be 0,0 (`src/features/placement.ts`).
- Added `/favicon.ico` (made from favicon.svg by `tools/make-favicon.mts`), linked in index.html.
- The model at start-up comes from the localStorage autosave, not a built-in preload. The hint now says so: "Restored autosave from your last session · New starts an empty project".
- Tests: `scripts/test-view.ts` (33 checks) covers the scene graph, framing, the ViewCube mapping and arrows, Fit, hole placement and the favicon. `ui-solid.mts` gained checks that the solid count, kernel framing, Fit and the arrows are wired up, and that the hole default is right.

### Added — Phase 2 (B-rep solid modelling, realistic scope)
- **Parametric timeline** (`src/ui/timeline.ts`, `src/features/*`): an ordered feature history under the 3D view. Click a chip to re-edit it in its dialog. The right-click menu offers Suppress, Roll back to here / Roll forward, Move earlier/later and Delete; chips also reorder by drag. A rollback bar and *Roll to end* are included. Editing the sketch or a parameter rebuilds the whole history. Every timeline change is one undo step.
- **Parameters** (Solid → Parameters): `name = value; …`. Any feature value can be a parameter or an arithmetic expression (`thick*2`), parsed by a safe parser (`src/features/expr.ts`) that gives plain-language errors.
- **B-rep kernel**: replicad + OpenCascade, loaded lazily in a Web Worker (`src/kernel/worker.ts`, `client.ts`) on first use. The latest edit wins. `src/kernel/evaluate.ts` evaluates the timeline, and `profile.ts` turns sketch profiles into exact lines and arcs, with nested closed profiles becoming holes.
- Features:
  - Extrude: new, join, cut or intersect, with symmetric and start-offset options.
  - Revolve around a sketch line, at any angle.
  - Fillet and chamfer on vertical, top, bottom or all edges.
  - Holes: simple, counterbore, countersink and tapped. Tapped holes drill to the tap-drill size, add a note (e.g. "M6 × 1 tapped 12 deep · tap drill Ø5") and draw a dashed cosmetic thread.
  - Mirror and rectangular or circular pattern, as separate bodies or merged.
  - Combine (join, cut or intersect) and split a body by a plane.
  - **Shell** (open top or bottom).
- Failures leave the model intact. The chip turns red and the message explains what to change.
- **Export solid STEP** (Export tab): a real B-rep STEP (MANIFOLD_SOLID_BREP with cylindrical faces) from the timeline. The faceted STEP for quick extrudes is unchanged.
- **ViewCube**: click a face for that view, or drag to orbit. Buttons for Home, Iso and Fit. Navigation presets: Orbit, Pan and Zoom (left-drag mode). Shortcuts: 1 front, 2 top, 3 right, 4 iso, Shift+H home.
- Commands: Extrude (Shift+E), Revolve (Shift+R), Edge fillet, Edge chamfer, Hole, Shell, Mirror, Pattern, Combine, Split, Parameters. The old mesh extrude is now "Quick extrude" (E).
- Tests:
  - `scripts/test-kernel.ts` (42 checks): every feature's volume is checked against closed forms in Node.
  - `scripts/ui-solid.mts` (46 checks): the real app in jsdom drives the real kernel through the dialogs, the timeline menu, parameters, undo, STEP, the ViewCube, nav presets and the project v4 save.
- Both test scripts are in `npm test`.
- Screenshots: `tools/shots-phase2.mts` uses a software z-buffer rasteriser over the kernel meshes (no browser) and writes `media-dev/phase2/01–08`.

### Changed
- Project format **v4** adds `timeline` (features, params, rollback). Older files migrate to an empty timeline.
- 3D fillet/chamfer commands are labelled "Edge fillet" / "Edge chamfer", so the palette's "fill" still finds the sketch Fillet first.
- replicad / replicad-opencascadejs are now used by the app bundle, in the worker, loaded lazily.

### Added — Phase 1 follow-ups
- The pattern commands use a real dialog (`src/ui/dialog.ts`, a reusable form dialog with inline validation) instead of `prompt()`.
- Constraint-glyph declutter: constraints are grouped by connected shapes, and a cluster with more than 6 glyphs collapses to one badge. Hovering or selecting one of its shapes, or clicking the badge, expands it. Dimensions always show.

### Added
- `docs/gap-audit.md`: Fusion 360 / AutoCAD core tools compared with Maker CAD today.
- `docs/roadmap.md`: seven-phase plan plus a UX track, with realistic and stretch calls, and the kernel spike numbers.
- `spikes/brep/`: isolated feasibility spike for replicad + OpenCascade.js (extrude, fillet, chamfer, boolean cut, AP242 STEP) and planegcs (2D constraint solver). Scripts: `npm run spike:brep`, `npm run spike:brep:web`.
- `npm run check:protected` with `docs/hashes/rev7-protected.sha256`: guards the Rev 7 / 7-P recliner sources, `media/` and the fab zips (343 files) against changes.
- Dev dependencies: `replicad`, `replicad-opencascadejs`, `@salusoft89/planegcs` (spike only; not in the app bundle).

### Added — Phase 1 (sketcher core; partial)
- Constraint solver: planegcs (`src/sketch/solver.ts`) with coincident, point-on-curve, horizontal, vertical, parallel, perpendicular, tangent, equal, fix, midpoint, symmetric, and driving dimensions (length, distance, horizontal/vertical distance, radius, diameter, angle). Conflicting and redundant constraints are refused with plain-language messages. Fully-constrained detection (DOF and per-shape).
- New shape: arc (CCW, 3-point drawing). Construction geometry flag: drawn dashed, never a profile, skipped by DXF. DXF now writes ARC entities.
- Sketch tools (`src/sketch/ops.ts`): polygon (stays regular), slot, offset (closed chains re-joined; outward/inward by click side), trim, extend, 2D fillet, chamfer, mirror (adds symmetric constraints), rectangular and circular pattern, construction toggle.
- Snaps and inference (`src/sketch/infer.ts`): endpoint > centre > midpoint > intersection > on-curve > alignment guides > grid; Alt turns snaps off. Snaps while drawing become coincident / point-on constraints, near-level lines become H/V, typed sizes become driving dimensions.
- Closed chains of lines and arcs are extrudable profiles (`src/sketch/profiles.ts`); an open chain says where the gap is.
- Sketch canvas rewrite: multi-select and box select, point drag through the solver, constraint glyphs and on-canvas dimensions (double-click to edit), constrained (white) / free (blue) colouring, tool options bar (offset distance, fillet radius, chamfer distance), right-click context-menu hook, constraint commands that act on the current selection.
- Tests: `scripts/test-sketch2.ts` (37 checks, one or more per tool/constraint), wired into `npm test`.
- Screenshots: `tools/shots-phase1.mts` renders the real canvas in jsdom with `@napi-rs/canvas` (no browser) into `media-dev/phase1/`. New dev dependency: `@napi-rs/canvas`.

### Added — Phase 1 completion (2026-10-13)
- App wiring: `main.ts` loads the planegcs solver (`src/solverLoader.ts`, `new URL(…, import.meta.url)` asset) and exposes every new tool; the status bar shows constraint state (shapes free / DOF / fully constrained) and the canvas colours free geometry blue, fully constrained white.
- UX shell (`src/ui/commands.ts` registry, `src/ui/shell.ts`): grouped ribbon toolbar (Sketch · Solid · Modify · Assemble · Inspect · Drawing · Export); command search on `/` and Ctrl+K; tooltips with name, shortcut and hint; a real right-click context menu (shape / constraint / empty-canvas menus); shortcut cheat sheet on `?`; single-key shortcuts from the registry (A arc, P polygon, S slot, H/Shift+V, D dimension, O/T/W/G/K/M modify, X construction…).
- Project format v3: saves constraints and driving dimensions, arcs and construction geometry; validates constraint references. v1 and v2 files still load (migrated, no constraints).
- Typed sizes on polygon (R → radius dimension) and slot (L → length, W → diameter) become driving dimensions.
- Solver console output silenced (planegcs's hard-coded "Sketcher…/Solving with…" logs are filtered during solves).
- Tests: `scripts/ui-sketch.mjs` (31 checks, jsdom, real solver WASM) wired into `npm test`; `scripts/test-sketch2.ts` now 41 checks (adds project v1/v2/v3). Existing tests updated for project v3.
- Screenshots: `tools/shots-phase1-ui.mts` (app in jsdom, canvas via @napi-rs/canvas, shell painted from the live DOM — approximate layout) → `media-dev/phase1/08…13`.

### Still open after Phase 1
- Pattern asks via `window.prompt`; a proper pattern dialog is pending.
- Constraint glyphs pile up on dense shapes (polygon "=" marks); needs grouping/declutter.
- `npm run check:paneled` (Rev 7-P harness, protected, not edited) bundles `main.ts` without the solver stub; the app falls back to solver-less mode there.

## 2026-10-11: TCF import
- `maker-cad.import` format 1.0 (spec, JSON Schema, examples), validator, Bench `tcf-cad-neutral-0.x` adapter.
- 3D parts (box / cylinder / extrusion) with position and rotation; piece panel; group tree; `?import=`, file drop, Import button, `postMessage`.
- Project format v2 with v1 migration. STL/STEP/fab exports include imported parts.

## Earlier
- Fabrication export (per-part DXF/STEP/STL, manifest CSV, README, zip), STEP (faceted AP214), STL and DXF export.
- Project save/open/autosave, holes from inner loops, cut operation, typed dimensions.
- Parametric Mission recliner (Rev 5 → Rev 7, 7-P paneled variant) with lever lock, return spring and clearance checks.

### View performance + metal studio (2:20 AM round)
- Render on demand: the view draws only when the camera moves, a tween runs, or something changes (public setters, pointer / wheel, OrbitControls `change`), plus a 2 s heartbeat. A still view costs no GPU time.
- Adaptive quality (`QualityGovernor`, `QUALITY_TIERS`): a frame's real cost is the rAF gap after it. While moving, two frames over 50 ms step down a tier: T1 ¾ res; T2 ½ res and clearcoat / sheen / anisotropy off on plain looks (leather and metal keep theirs), with shadows and GTAO off; T3 also drops the 3 rig directional lights; T4 ⅜ res. Under 20 ms for 1 s steps back up. When the view comes to rest it renders one refining frame at the best tier whose measured cost is under 250 ms. MSAA can't change on a live context, so from T2 it's persisted off for the next load (`maker-cad.view.aa`); `?aa=0|1` and `?quality=N` override. The overlay shows the tier, the per-tier cost, the steps, MSAA, draws, tris and lights.
- perf-baseline.html knobs: `?lights=6&lobes=1&count=40&aa=0&scale=0.5`.
- Metal studio, high contrast: dark floor and walls, a strong vertical gradient, an overhead softbox, and a horizon band with one key lobe on the viewer's right plus a bright strip behind the camera. It turns with the camera yaw (`envMapRotation`, `metalEnvYaw`). Rounded box edges use 3 segments, and the overlay reports the bevel on the selected part.
- copper-sanity: a square 32 mm leg at yaw −20°/0°/+20°, giving docs/images/copper-leg-angle-{1,2,3}.png and copper-sanity.png. Each angle must have a bright face, a mid face and highlighted edges.
- Copper is now linear (0.93, 0.38, 0.22), `#f7a681`, roughness 0.27, and the metal studio's key lobe is 1.0. The bright face reads saturated copper-orange and the mid face dark copper. In Blender, polished metals without a patina get near-constant roughness (±0.02) and a 0.02 bump, matching the view. copper-sanity now requires (R − B) / R ≥ 0.33 on the bright face.

### 2:59 AM round
- Governor: frames that build geometry, resize, change the pixel ratio or compile shaders (and anything within 500 ms of those) aren't sampled. New materials are warmed with `renderer.compileAsync`. A tier learned in the first 2 s after a load isn't persisted. Storage keys moved to `.v2`, so the mis-calibrated T2/T3 is dropped. A slow sample of the tier above is retried after 5 s of fast frames.
- Double build after import: hosts with recess pockets were built before the CSG engine was ready and then rebuilt once it was. They now build once when it's ready, with a 1.5 s fallback. Resize-observer callbacks are debounced by 120 ms, because panel layout settling fired several in a row.
- Still frame: once the view is still, it renders at full resolution with anti-aliasing. That's the canvas MSAA when available, otherwise a 4× MSAA half-float target plus OutputPass. Realistic mode's composer gets MSAA targets too. Shading (lobes and lights) stays at the moving tier, so stopping and starting doesn't recompile shaders.
- Metal studio: the dim side is now mid grey (band base 0.4), and the band runs down to −48° with a broad peak at −18°. Key lobe is 0.8. copper-sanity adds the lounge's two front legs at the default framing (docs/images/copper-front-legs.png) and a sweep over 7 yaws.
- Quartersawn white oak: warmer and deeper (#946232, light #ad773d, dark #4f2d12). Growth bands (12 mm, 0.85) and larger, brighter ray fleck (38 × 7 mm, #e2bb80, mix 0.95), in both the view and Blender. New scripts/oak-sanity.mts measures the contrast at 4 mm/px: 2.05× the old look. It writes docs/images/oak-sanity.png.

### 3:24 AM round
- Governor: only camera-moving frames (orbit, pan, zoom, tween) are sampled. Kicks (content or selection changes, a click that didn't drag), still frames and idle heartbeats render but never feed a tier. A kick while still renders a still-quality frame. No tier is persisted any more, and the old tier and MSAA keys are cleared on load. Every load starts at T0 and adapts in a few interactive frames. MSAA-off is remembered only after ≥ 60 interactive frames at T2 or below (key `maker-cad.view.aa.v3`).
- Builds: the empty start-up document no longer triggers a build. With `?import=` the view holds its parts until the import settles, so the autosave restore and the import no longer build twice. After a plain reload, the camera fits the restored parts. New jsdom tests cover a reload with and without `?import=` after a session (1 build each, camera fitted).
- Oak: CPU lit model (`scripts/lib/liteShade.ts`) of the default view. The top, lit by the overhead room light and the key, was washing out to straw: before, sRGB (0.85, 0.71, 0.51). It's now base `#86562a`, light `#9c6532`, dark `#45260e`, fleck `#d6a96c`, giving a warm top (0.79, 0.57, 0.36) with grain contrast 0.24 after tone mapping (was 0.09). oak-sanity asserts this.
- Calacatta: veins slightly lighter and softer (`#97866d`, amount 0.8).
- Overlay: a selected part without a mesh now says so (e.g. while waiting for the geometry engine) instead of showing the generic prompt.

## Oct 18, 3:49 round — orbit settles, textures off the main thread, fit, woods, fracture marble

- **Orbit settles.** The camera counts as moving only while it travels more than 0.15 screen px per tick (relative to the view, measured tick to tick instead of against the last rendered frame). OrbitControls damping now scales with real frame time (0.12 per 60 Hz frame), so a 10 fps orbit settles in about the same 0.6–0.7 s as a 60 fps one. Before, the damping factor applied per call, which left the camera drifting for 7 s. 200 ms after the camera settles, one full-res, full-look, anti-aliased still frame is drawn, then nothing more (the 2 s heartbeat now runs only in realistic mode). Resizes and pixel-ratio changes request a frame but don't count as movement. The controls' 'change' event no longer requests frames.
- **Tier sampling and stepping.** Only pointer- or wheel-driven motion is sampled (drag, wheel, and up to 1.2 s of damping tail). Framing at load, view presets and tweens are not sampled. A step needs 4 samples at the current tier (median over 50 ms) and 600 ms since the last step. The governor won't step down to a tier it measured as not clearly cheaper (≥ 85 % of the current cost); the overlay shows this as "holding". Tiers are now 1 → ¾ → ½ (plain looks) → ⅜. The tier that hid the rig lights is gone: changing a light's visibility changes NUM_DIR_LIGHTS and recompiles every program, which is why T3 measured slower than T2.
- **Full looks on still frames, no compiles on tier changes.** `warmVariants()` compiles never-drawn clones of each lobed look in both variants, full and trimmed (instanced and non-instanced). Their programs stay cached, so switching variants costs no synchronous compile. Without canvas MSAA it also compiles the variants for the AA render target. This is the likely source of the 0.6 s orbit LoAFs.
- **Textures in a worker.** `src/render/texGen.ts` holds the pure generator; `texWorker.ts` runs it. In the browser a look starts with a 4×4 placeholder in its base colour; the worker's data then goes into the same texture objects (new TextureSource, so clones and programs are unaffected) and a frame is requested. Node and tests keep the synchronous path; `?texworker=0` forces it. The overlay shows "textures: N building".
- **Framing.** frameParts fits the whole bounding sphere for the pane's real aspect and insets (vertical and horizontal FOV, margin 1.08) along the same view direction. The table now sits about 20 % further back in a 360×470 pane.
- **Woods.** Wood looks in the default view use the room environment as their own envMap at 0.7 × LITE_ENV_INTENSITY. scene.environmentIntensity would otherwise override a material's own intensity, and the bright room had pushed the oak towards straw. white-oak-flat: `#8e5c2e`, light `#a46a36`, dark `#4a2a10`, 4.5 mm rings, new **cathedral** figure (rings as nested arches) with growth bands that follow the arches. Walnut, cherry and maple also gained bands and cathedral figure; maple is deeper (`#bc9460`). New `scripts/wood-sanity.mts` (in npm test) shades every wood with the CPU lite model and checks warmth, brightness and grain. Sheet: docs/images/wood-sanity.png.
- **Marble.** Veins are now fracture lines: lightly warped Voronoi-cell edges, each switched on or off, so they run long and nearly straight, branch and cross at angles. Thin secondary cracks and hairlines only branch off main veins. Nero: 3.2 % coverage, straightness (coherence) 0.77 (new test). The dark veined band under the dining table's top is the design's stone apron inlays (`apron-*-inlay`, Nero), not a wrong look.
- **Overlay.** The ?debug=view overlay is collapsible (▸ view) and collapsed by default (remembered), with a one-line summary: fps · now moving at tier N / at rest: still frame · motion tier. Font is smaller and height is capped.

## Oct 18, 4:17 round: textures back, import split into tasks, governor threshold

- **No textures (regression from 3:49).** The worker delivered its data, but the swap only replaced each texture's source. three allocates DataTexture storage with texStorage2D, which is immutable, at the placeholder's 4×4 size. The re-upload then failed (texStorage on an immutable texture, a 512×128 sub-image into 4×4), so every look kept its flat placeholder colour. Fix (`swapTextureData`): dispose the texture first, while the old source is still attached so the renderer frees that storage, then set the new source and `needsUpdate`. The next draw allocates the real size. Clones share the texture objects. If the worker errors or delivers nothing for 10 s while jobs are queued, the textures are built on the main thread. New test `scripts/test-tex-worker.mts` (fake Worker) checks the placeholder → real maps, that each texture is disposed with the placeholder source attached, the version bump, clones, the redraw requests and the fallback. The overlay always shows a `textures:` line (worker / main thread · N ready · N building · last ms).
- **Import long task.** The continuation after `Response.text()` used to run read → confirm → apply → (in microtasks) the 3D build and shader warm-up as one task. Read, ask/apply and the 3D build are now separate tasks (`yieldToMain`, scheduler.yield or setTimeout 0). Time spent in the "Replace current document?" dialog (`timedConfirm`) is now subtracted from long tasks and LoAF in the overlay; it was probably most of the 5–7 s. Compiling the other lobe variants is deferred to idle time at least 1.5 s after a build: queued at build time, they sat ahead of the shaders the first frame needed. The overlay keeps a "longest frame since load" line with its top script. In jsdom (stub view) the import's longest block measures 42–205 ms. The real-GL part can only be measured in the browser.
- **Governor.** A lower tier must now be at least 25 % cheaper (it was 15 %). After a step that saved less than 25 %, it holds ("lower resolution isn't helping"). T0 155 → T1 128 ms now stops at T1.

## Oct 18, 4:42 round: long tasks found, textures faster, Nero / oak / copper / linen, contact shadow

- **Unattributed 1.6–1.8 s long tasks.** The idle shader warm-up compiled every lobe variant (and the still-target programs) in one task. It ran while the view was still, so no frame was waiting and LoAF never reported it, but the longtask API did. The warm now issues one look per step, each step in its own idle slice (cancelled by a rebuild). The redundant whole-scene compile is gone; the drawn materials' still-target programs get one proxy each. New phase markers (`mainThread.markPhase` / `phase`) cover import read / apply, view set-parts / first build, each warm step, texture quick / full swaps, and any frame over 16 ms (new programs, after a build). The overlay adds a `longest task since load: N ms at T s · during <phases>` line. If no marked phase overlaps, it says so (page load, GC, browser or GPU process).
- **Faster textures.** There is now a pool of up to 3 texture workers (`hardwareConcurrency − 1`; `?texworkers=N` overrides). Every look gets a quarter-size quick pass first (oak 25–50 ms, Nero about 180 ms including its noise fields), and all quick jobs are dispatched before any full-size job. The full-size set replaces the quick one. Hoisting per-pixel field lookups and colour parsing out of the loop, plus a 128² haze field, cut the Nero full set from about 270 to 210 ms. The fallback builds only full sets. The overlay shows `worker ×N · quick N (first ms)`. `test-tex-worker` has 16 checks, covering the pool, quick-before-full ordering, the 128 → 512 swap, dispose per swap, and full-size fallback.
- **Nero Marquina.** The vein bend is gentler: low-frequency amplitude 0.3 (was 0.5), and the fine wander is 9 per tile. Veins are long and thin, run one way at about 25°, swell, fade, and have occasional fine branches, soft edges and a faint halo, all at mm scale on the 1.6 m tile. In the default view, veined stones use their own env scale (`STONE_LITE_ENV` 0.45), so the polished black stays black. Clearcoat 0.5 / 0.06 shows at rest.
- **White oak.** `white-oak-flat` is `#8a6846`, with light `#9c7a52` and dark `#5e442c`: less orange, golden-greyish tan. In the CPU model the lit top is sRGB 0.74/0.60/0.42 and the apron 0.61/0.45/0.27, with grain contrast 0.09 / 0.12. Legs use straight grain.
- **Copper.** Anisotropy is now 0.15 (0.3 flattened the faces at yaw −20°). The model keeps the hairline roughness map and `#d9905a`. CPU model: bright face sRGB 0.77/0.54/0.34, dim face 0.50/0.29/0.15, light-to-dark run along the leg ×1.04 / ×1.08. All 7 copper checks pass.
- **Linen.** Mottling is now about 1 cm (12 per 12 cm tile, amplitude halved), so the tile repeat no longer shows as blotches. The weave has more contrast close up and evens out at 2 mm/px (contrast 0.009). Fabric bump is 0.7 (was 1.6) so the 0.6 mm threads can't alias into a grid.
- **Contact shadow** (`render/contactShadow.ts`). The default view with looks gets a soft plan-view footprint under the parts. Each part box is darkest where it touches the floor and fades over about 220 mm of height, with soft edges that widen with height. It is computed once per build on the CPU and drawn as a static texture on a floor plane, so there is no per-frame cost and it adds one tiny program. It is hidden in realistic mode; `?perfoff=contact` turns it off.
- **CPU previews.** `scripts/looks-preview.mts`, now in `npm test`, writes `docs/images/looks-table.png` (Nero top, apron with inlay, leg, 0.5 mm/px crops) and `docs/images/looks-linen.png`. Tests are updated for the new copper, Calacatta and Nero veins, plain metals, and the contact shadow.

## 2026-10-18 23:20 MDT: cut list follows edits
- `cutListOf(parts, ext, materials)` now resizes the source rows by each part's change since import (same rule as the export), so the panel and the exported cut list agree after parameter edits. Unedited rows are returned unchanged.
- The panel marks edited rows from that result. New test `scripts/test-cutlist-live.mts` (lounge width +100: front and crest rails 2286 to 2384 in the panel and the export).

## Oct 18 (late) — colour fidelity, looks, dev loop
- Default view: Neutral tone mapping × 0.88 (was ACES × 1); every look is tinted to its slot's JSON hex (`~tint=`), non-metals at 88 % chroma. Real-GPU probes (`npm run snap` + `scripts/snap-colors.mts`): sofa / table / lounge lit faces within ΔE2000 1.1–7.2 of the JSON hex (copper judged on its brightest face).
- Leather: clearcoat 0.3–0.35, sheen 0.15 in its own colour (the near-white sheen read as a pale peach coat). Linen: coarse slub bands + stronger heather visible at room distance, sheen 0.5; upholstery boxes get a 20 mm round-over (≤ ¼ of the thinnest side).
- Nero Marquina: fracture veins (warped level lines: irregular spacing / width / brightness, kinks, crossing veins, faint secondary network); `~honed` variant from the slot's finish (roughness ≥ 0.55, no clearcoat). Inlays use the same look and metre UVs as the top.
- Copper: the metal studio's mid-grey fill and bright strip behind the camera made both faces of a leg one flat orange; now one face mirrors the key, the other is dark copper; roughness 0.2.
- Oak a touch less honey; contact shadow stronger (α 210) with an ambient pad, drawn over the grid.
- Texture worker watchdog no longer falls back to the main thread when its timer fired late behind a blocked main thread.
- Dev server: vite.config no longer imports src/render (renderServer is loaded through ssrLoadModule), so src edits hot-reload instead of restarting the server; the snapshot page reloads itself if the server restarts anyway; `npm run snap` waits up to 30 s for a reloading tab.

# Mission recliner rev 7: manufacturability review (one-off build)

_Generated Oct 12, 2026 (MT) from `/workspace/maker-cad` at rev 7. The model, checks and fab export are current:_
- _`npm run check` passes: the all-pairs ≥3 mm check over 201 poses in both pawl states (min **3.00 mm**), the leg and lever/knob rules, the lock state machine, and every test (sketch, export validation, CAD 508, import 97, UI smoke and import)._
- _`tsc` is clean._
- _`npm run export:fab` gives **0 warnings**._
- _The 300 lb hand check passes every pin and member._

## Verdict

**Buildable as a one-off in a home or small shop** with a drill press, H7 reamers, a MIG/TIG welder and normal woodworking tools. **Rev 7 clears the 300 lb sitter.** All three rev 6.1 blockers are fixed in the model itself, not just on paper:
- every pin meets service FoS ≥ 3 and abuse FoS ≥ 1.5 at McMaster's 140 ksi rating;
- every plate is SendCutSend stock;
- the side-rail tenons are glued and drawbored.

The issues left are shop-practice items plus a few part numbers to confirm.

### Resolved in rev 7
1. **Pins upsized.** G1 and P go to Ø12; N, V and Q go to Ø16 ISO 7379. A clamped hardened spacer closes P's 13 mm cantilever gap. P abuse bending drops from 378 to 73 MPa.
   - The Ø16 eyes are R17. The coupler webs (ef, eq, fq) were widened to 21 mm so the Ø16 V pin, which sweeps inside the coupler window, keeps ≥3.5 mm.
2. **Derated to McMaster's listing.** 92981A alloy steel is 140 ksi (965 MPa) tensile, so the hand checks use 869 MPa yield (limits 290 service / 580 abuse).
   - Worst pin: **J Ø10 at 549 MPa abuse** (FoS 1.58).
3. **Stock thicknesses.** `BAR_T` = 6.35 (.250") and the sector/pawl are 7.95 (.313").
   - The layer pitch was re-spaced to BAR_T + 3.01, so the 3.0 mm thrust gaps hold with the standard washers. No thinner washers are needed.
   - The back pivot plate moved outboard and its stand-off head was faced to 7.3 mm, to keep the 12 mm leg rule.
   - The gas-anchor base plate and cheeks, which were 6.0 mm and not stock, are now .250".
   - `build-sendcutsend.py` now rejects any non-stock thickness.
4. **Side-rail tenons glued and drawbored.** 8 × Ø9.5 oak pegs go through post and tenon. The front pegs sit below the apron (y 285/315) to clear the seat rail; the rear pegs are at y 300/350. They are in the cut list and hardware list.
5. **Cross-shaft end.** The model now has a turned **M16 × 1.5 stub with a shoulder** on the Ø20 shaft, an **M16 × 1.5 nylon-insert locknut (94645A116, verified)** and a Ø16/30 washer. The washer clamps on the shoulder, so the nut never loads the bearing.

### Still open (in priority order)
1. **The laser can't hold the press fits.** Every precision bore is cut 0.4 mm undersize as a pilot and must be reamed (≈70 bores). Reamer set (H7): 8, 10, 12, 16, 20, 26, 28.
2. **Pawl tip contact.** Service Hertz FoS is **3.21** with the R60 crown and a case-hardened A36 tip (target 3). It passes, but only just. Grind the crown to the template, case-harden (Kasenit) after reaming, and check the hardness with a file.
3. **Countersinks by hand.** SendCutSend countersinks aluminium and plastic only. Countersink the 3 × Ø9 back-bracket holes yourself, 90° to Ø16.
4. **Part numbers still UNVERIFIED:**
   - the Ø12 and Ø16 shoulder-screw lengths, except 92981A916;
   - 16 × 20 hardened sleeves (no McMaster PN found);
   - 2685T11 PTFE bushings;
   - 99437A215 inserts;
   - the keyed shaft and torsion spring.

   See §5.
5. **SendCutSend per-thickness minimums** (hole, bridge, hole-to-edge) load dynamically in their uploader, so I couldn't read them. The smallest feature here is a Ø7.6 pilot and the thinnest web is ≥6.35 mm, so they should pass. Confirm at upload.
6. **Gas spring.** No McMaster strut matches. Use WDS 550-0819075EE (50–700 N adjustable) and bleed it to 450 N in small steps (bleeding can't be undone).

---

## 1. Per-part review

Tolerances: laser ±0.13 mm. Reamed bores H7 (sleeves and bushings) or H8 (shoulder-bolt seats). Pin-hole centre distances ±0.1 mm (laser-cut, both holes in one part, so link lengths are accurate). Oak ±0.5 mm on length, ±0.2 mm on tenon thickness.

### Steel: laser cut (SendCutSend, A36/A1018 HRP&O). Bore sizes per rev 7: G1/P Ø12 pins, N/V/Q Ø16 pins in 16 × 20 sleeves (Ø20 H7 bores); exact pilots are in `manifest.csv`
| Part | Qty | Stock | Process | Critical tolerances | Feasible? | Fixes / notes |
|---|---|---|---|---|---|---|
| Side plate L / R | 1+1 | .250" | laser, ream, weld (R: Ø36 × 5 housing tube) | O bore: R Ø36.5 tube seat, L Ø28 H7 bushing; G1/G2 Ø10 H8 | Yes | Weld the housing tube square to the plate on a Ø20 mandrel through both plates (alignment!). Ream G1/G2 after welding. |
| Crank | 2 | .250" | laser, weld to Ø32 tube | N Ø16 H7 sleeve; K bore (Ø14 H7, or Ø12 H7 with the thin bushing) | Yes | R26 hub (9.75 mm wall round the Ø32.5 socket). Weld both cranks on the tube in a jig with the cross-shaft fitted, so the two sides are in phase (±0.25°). |
| Drive link | 2 | .250" | laser, ream | N Ø16 H7, J Ø14 H7 | Yes | — |
| Swing link S (4-hole) | 2 | .250" | laser, ream | 4 bores | Yes | Interior window: keep the bridge ≥ 6.35 mm (OK). |
| Swing link R | 2 | .250" | laser, ream | G2 Ø12 H7 (thin PTFE bushing), F Ø14 H7 | Yes | G2 eye stays R12.5 for clearance, hence the thin-wall bushing. |
| Coupler (3-hole) | 2 | .250" | laser, ream | E1/Q sleeves | Yes | The floating-island hole was removed in rev 6. |
| Fold link | 2 | .250" | laser, ream | V/W Ø16 H7 | Yes | Most loaded member (8.8 kN abuse per side at 300 lb): net stress 134 MPa vs 250 yield, Euler buckling FoS 2.4. OK. |
| Footrest bracket | 2 | .250" | laser, ream, wood screws to board | Q Ø18 H7 | Yes | — |
| Back link | 2 | .250" | laser, ream | K Ø12 (thin bushing), P Ø12 H8 | Yes | P eye R17; the hardened spacer closes the gap (rev 7). |
| Back bracket | 2 | .250" | laser, ream, countersink by hand | H Ø16 H8; 3 × Ø9 csk | Yes | Countersink 90° to Ø16 on the outer face. |
| Back pivot plate | 2 | .250" | laser, ream, weld 2 × Ø18 stand-offs | Ø16 H8 | Yes | Weld the stand-offs perpendicular (square + clamp). |
| Ratchet sector | 1 | .313" | laser, file keyway, weld/key to lever hub | Tooth faces: radial within 0.2 mm (laser OK) | Yes | A36 is fine at 300 lb (abuse tooth-bearing FoS 1.90). Deburr the tooth faces; no hardening needed. |
| Pawl | 1 | .313" | laser, ream, case-harden tip (R60 crown) | Ø10 H8 pivot, Ø8 H7 follower pin | Yes, with heat treat | R12.5 follower eye (1.5 × d edge distance). Case-harden (Kasenit) after reaming; then re-check that the pivot pin turns freely. |
| Pawl bracket | 1 | .250" | laser, ream | Ø10 H8, 2 × Ø9 | Yes | — |
| Lock shield (cam plate) | 1 | .250" | laser, ream Ø26 | cam lobe profile ±0.13 OK | Yes | Polish the cam lobe and slot. |
| Recline lever | 1 | .250" | laser, keyway, Ø8 drive pin | Ø20 keyed | Yes | — |
| Spring arm / anchor cheeks / base plate | 2 / 2 / 1 | .250" | laser, weld | Ø8.3 clearance | Yes | The cheeks are 29 × 26 mm. That is above the SendCutSend minimum part size (.25 × .375"), but confirm the tumbling minimum at upload, or skip tumbling on these. |

### Steel: bought / machined
| Part | Qty | Source | Process | Notes |
|---|---|---|---|---|
| Cross-shaft Ø20 × 731, keyed | 1 | Ø20 h7 ground shaft (McMaster keyed shafts, PN unverified) | cut, mill 6 mm keyways, turn a 16 mm M16 × 1.5 stub with a square shoulder | Lathe work (or a local shop). Nut: 94645A116 nyloc plus a Ø16/30 washer clamped on the shoulder. |
| Torque tube Ø32 × 570 | 1 | DOM/ERW tube Ø32 × 3 | cut, weld cranks | — |
| Housing tube Ø36 × 5 × 70 | 1 | DOM tube | cut, bore Ø20 H7 bushings | — |
| Back stand-offs Ø18 × 20 | 4 | Ø18 bar | lathe/saw, face | — |

### Oak (quartersawn white oak, Mission)
| Part | Qty | Joinery | Feasible | Notes |
|---|---|---|---|---|
| Front / rear posts 48 × 48 × 620 | 4 | through mortises, pegs | Yes | 12/4, or glue up 2 × 6/4 (quartersawn faces out). M6 inserts for the G1 bracket. |
| Arm 92 × 28 × 850 | 2 | through tenons on the posts | Yes | — |
| Deep side rail 110 × 32 × 548 | 2 | 28 mm tenons, glued + drawbored | Yes | Carries the plate; **glue + drawbore** (issue 5). Right rail bored Ø36 for the housing tube. |
| Plate spacer block 240 × 102 × 38 | 2 | glued + 4 × M8 through | Yes | Grain horizontal. Ø36.5 notch in the right block. |
| Aprons, stretchers | 4+2 | 28 mm tenons | Yes | — |
| Seat board 672 × 547 × 18 | 1 | glued panel, cleats | Yes | Can be oak-veneer ply under the cushion (saves ~7 BF). |
| Back stiles 34 × 28 × 720 | 2 | slat/rail mortises; Ø16 bronze bushing at the pivot | Yes | End distance from the pivot bore to the stile end ≥ 2.5 d (40 mm). Check at layout. |
| Back rails / slats | 2 / 5 | 16 mm stub tenons | Yes | — |
| Footrest board 240 × 522 × 18 | 1 | screws to the brackets | Yes | — |
| Corbels, knob, pegs | — | — | Yes | Turn the knob on an M8 stud. |

---

## 2. Assembly order, tool access, serviceability

1. **Steel sub-assemblies (bench)**
   - Ream all bores.
   - Weld: housing tube to the right plate (on a mandrel); both cranks to the torque tube (jig with the shaft in); spring arm to the tube; stand-offs to the back pivot plates; sector to the lever hub.
   - Press in the bushings and sleeves (arbor press or a vise with a drawbolt).
   - Paint, masking the bores.
2. **Linkage on the bench**
   - Build each side's footrest pantograph (G1, G2, N, J, E1, V, F, Q, W) flat on the bench with the side plate. Check free motion through full travel before it goes near wood.
   - Shoulder bolts take Loctite 243. Nyloc nut at K; P is a Ø12 shoulder screw clamping the hardened spacer between back link and back arm (torque the screw, the spacer carries the load).
3. **Oak frame**
   - Dry-fit, then glue up the two side frames (posts, deep rail, stretcher, arm), then the cross members.
   - Drawbore the deep-rail tenons.
   - Glue the plate spacer blocks to the deep rails.
4. **Install the mechanism**
   - Bolt the side plates through the spacer blocks and rails (4 × M8 per side).
   - Feed the cross-shaft through the right housing, the torque tube and the left bushing, then fit the Ø16/30 washer and M16 × 1.5 nyloc on the turned stub (it clamps on the shoulder).
   - Bolt the back pivot plates to the rear posts.
   - **Tool access:** the K and P bolt heads face outboard. Fit them before the seat board goes on: there is ~35 mm between the K nut and the rail, so use a 17 mm stubby or ratcheting wrench.
5. **Back**
   - Bolt the steel back brackets to the stiles (countersunk M8), then drop the back in on the Ø16 shoulder bolts at H.
6. **Lock** (outside the right rail)
   - Fit the pawl bracket on its 2 stand-offs, then the pawl with its torsion spring, then the shield on the shaft end, then the lever, sector and drive pin.
   - Test the state machine by hand: clicks going out; full recline holds the pawl off; back at upright it resets.
7. **Gas spring last** (it is preloaded), then the seat board, cushions and footrest board.

**Serviceability**
- Every pivot is a removable shoulder bolt with a replaceable bushing or sleeve.
- The lock (pawl, spring, shield) is fully outside the right rail: no disassembly is needed to service it.
- The gas spring comes off with two pins (M8). Unload it at upright first.
- The seat board lifts out (screwed to cleats) for access to the torque tube and spring.
- Wear items: the pawl tip, the oilite bushings, and the gas spring (expect 5–10 years).

---

## 3. Hand calculations at a 300 lb sitter (136 kg, 1334 N)

Run with `npx tsx tools/hand-check-300lb.mts` (output in `media/hand-check-300lb.txt`, rev 7 model).
- The base loads (400 N foot / 280 N·m back service, 1000 N foot abuse) correspond to about 100 kg.
- **300 lb case:**
  - service: foot 544 N, back 381 N·m;
  - abuse: foot 1334 N (whole sitter on the extended footrest tip) plus back 381 N·m.
- **Pin yield is 869 MPa** (McMaster 92981A, 140 ksi), so the limits are 290 MPa service and 580 MPa abuse.

### Pins (per side, worst pose over travel)
| Pin | Ø (rev 7) | Cantilever gap (mm) | Service F (N) | Abuse F (N) | Bend service / abuse (MPa) | Bearing abuse (MPa) | Result |
|---|---|---|---|---|---|---|---|
| G1 | 12 | 12.4 | 1845 | 4524 | 204 / 499 | 59 | OK |
| G2 | 10 | 12.4 | 691 | 1694 | 132 / 323 | 27 | OK |
| N | 16 | 12.4 | 2350 | 5764 | 109 / 268 | 57 | OK |
| J | 10 | 3 | 2350 | 5764 | 224 / **549** | 91 (limit 100) | OK, worst (abuse FoS 1.58) |
| E1 | 12 | 3 | 3736 | 9161 | 206 / 505 | 120 | OK |
| V | 16 | 12.4 | 3607 | 8845 | 168 / 412 | 87 | OK |
| F | 10 | 3 | 691 | 1694 | 66 / 162 | 27 | OK |
| Q | 16 | 12.4 | 3848 | 9437 | 179 / 439 | 93 | OK |
| W | 12 | 3 | 3607 | 8845 | 199 / 488 | 116 | OK |
| K | 10 | 3 | 1955 | 1955 | 186 / 186 | 31 | OK |
| P | 12 | 0 (spacer) | 1955 | 1955 | 73 / 73 | 26 | OK |

### Ratchet lock (worst station, holding direction toward upright; sector and pawl .313" A36 in the model)
- Holding torque: service 358 N·m, abuse 877 N·m.
- Tooth force at R 120 mm: 2.98 kN service, 7.31 kN abuse.

| Check | FoS service | FoS abuse |
|---|---|---|
| Tooth bearing | 4.67 | 1.90 |
| Tooth shear | 9.4 | 3.83 |
| Tooth bending | 8.2 | 3.34 |
| Pawl compression (A36 core) | 10.7 | 4.35 |
| Pawl pivot pin shear | 26.6 | 10.8 |
| Pawl pivot pin bending (869 MPa) | 5.78 | 2.36 |
| Pin bearing in pawl | 6.67 | 2.72 |
| Pawl tip Hertz (R60 crown, case-hardened) | **3.21** | 2.05 |
| Rail embedment | 3.71 | **1.51** |
| Pawl buckling | — | 57 |

The pawl spring tip force is 10.6 N.

### Plates and links (.250" A36, Fy 250)
- **Fold link:** 8.85 kN per side abuse, net stress 127 MPa (FoS 1.97). Euler buckling FoS 2.83.
- **Drive link:** 5.76 kN, 83 MPa, buckling FoS 5.6.
- **Swing R:** 1.69 kN, buckling FoS 8.5.
- **Back link:** 1.96 kN, buckling FoS 5.3.
- **Side plate:** the abuse shaft torque is 1231 N·m (615 N·m per plate) through 4 × M8. That is ≈1.7 kN per bolt: shear ≈47 MPa, plate bearing 33 MPa. OK.
- **Ligaments:** every web is ≥ plate thickness; the export has 0 thin-web warnings.

### Wood joints (white oak: shear ∥ grain ≈ 13.8 MPa, compression ⟂ ≈ 7.4 MPa, embedment ∥ ≈ 30 MPa)
- **Deep side rail → post M&T** (assumed tenon 10 × 80 × 28):
  - Per-joint vertical ≈ 615 N·m / 0.492 m + 1334/4 + 1334/2 ≈ 2.25 kN.
  - Tenon section shear 2.8 MPa → FoS 4.9.
  - Tenon bearing across the grain 8.0 MPa → FoS 0.92 dry. **With glue:** cheek shear area 2 × 80 × 28 = 4480 mm² → 0.5 MPa, FoS > 5 (PVA/Titebond III ≥ 3 MPa in oak).
  - **Rev 7:** modelled glued and drawbored, with 2 × Ø9.5 oak pegs per joint (offset the peg hole ~1.5 mm toward the shoulder). Glue governs: FoS > 5. The pegs add mechanical backup if the glue line fails: 2 × Ø9.5 double shear in oak ≈ 2 × 2 × 71 mm² × 13.8 MPa ≈ 3.9 kN > 2.25 kN.
- **Plate bolts in oak** (M8 through 32 + 38 mm): bearing 1.7 kN/(8 × 70) = 3.0 MPa ∥ grain → FoS 10.
- **Back bracket → stile** (3 × M8):
  - Back moment per side 190 N·m service; the bolt couple over ~105 mm gives ≈ 1.8 kN on the worst bolt.
  - Bearing in the 28 mm stile: 8 MPa → FoS 3.7; abuse (2×) FoS 1.9.
  - **Use through-bolts with barrel nuts** rather than wood-thread inserts (pull-out is the weak mode).
- **Back pivot** Ø16 in the stile with a bronze bushing: about 2 kN → bearing on oak via the Ø22 bushing OD × 28 = 3.2 MPa ⟂ grain, FoS 2.3. OK.
- **Footrest board screws:** 1334 N abuse on 2 brackets × 4 × #10 screws ≈ 170 N per screw in shear. Trivial.

### Return spring
The 450 N gas spring gives the empty chair (51.4 kg, rev 7) **10.3 N·m** of net return at upright (rule ≥ 8). The sitter reclines with body weight; the lever only releases the lock.

---

## 4. SendCutSend package

**Zip: `media/recliner-sendcutsend.zip`** (folder `media/sendcutsend/`: `dxf/` × 20, `manifest.csv`, `README.md`; built by `python3 tools/build-sendcutsend.py` from `npm run export:fab`).

**Guidelines checked on sendcutsend.com (Oct 2026):**
- **Stock:** A36/A1018 HRP&O at .187 / .250 / .313 / .375 / .500". 4130 at .050–.250" only. Laser ±.005".
- **Part size:** min .25 × .375"; instant-quote max 30 × 44".
- **Holes:** all holes and cutouts ≥ 50 % of material thickness (laser preflight). Min hole / bridge / hole-to-edge values per thickness are shown in the uploader's Design Considerations panel (they load dynamically, so I couldn't read them from here). **Confirm at upload.** This package's smallest hole is a Ø7.6 pilot (≥ 3.2 mm), and its thinnest web is ≥ 6.35 mm.
- **Tapping:** offered on mild steel, perpendicular only; tapped hole centre ≥ (tap hole/2 + min tap hole-to-edge). None is used here; the spring base plate uses Ø7 clearance holes and wood screws.
- **Countersinking:** **aluminium and plastics only** (≥ .125"); 90° for metric. The steel countersinks are done by hand.
- **Bending:** available on HRP&O, but none is needed (all parts are flat).
- **Finishing:** plating, powder coat and tumbling are available on HRP&O. Powder coat adds .002–.005"/side, which would ruin the reamed fits, so **order laser + tumble only** and finish after welding and reaming.

**Manifest finish column:** "none from SCS (raw tumbled HRP&O); after reaming/welding: degrease + satin-black enamel or cold blue; keep bores bare + oiled." Every DXF is mm, 1:1, layer CUT, closed outline, holes as CIRCLE. Precision bores are drawn 0.4 mm under nominal as reaming pilots; clearance holes and weld sockets are nominal. **No SendCutSend price is given; use their instant quote.**

| File | Qty | Stock |
|---|---|---|
| back-bracket, back-link, back-pivot-plate, coupler, crank, drive-link, fold-link, footrest-bracket, swing-link-r, swing-link-s, spring-arm, spring-anchor-cheek | 2 each | .250" |
| side-plate-left, side-plate-right, pawl-bracket, lock-shield, recline-lever, spring-anchor-base-plate | 1 each | .250" |
| ratchet-sector, pawl | 1 each | .313" |

The builder rejects any manifest thickness that isn't .250" or .313" A36.
| **Total** | **20 kinds / 32 pcs** | |

---

## 5. McMaster-Carr buy list

"Verified" means the PN appeared in a McMaster product table (via search snapshots; mcmaster.com blocks direct fetches) with matching specs. Anything else is **UNVERIFIED**: confirm on mcmaster.com before ordering. Quantities include the issue-1 upgrades.

| Item | Spec | Qty | McMaster PN | Status |
|---|---|---|---|---|
| Shoulder screw | ISO 7379 Ø10 × 10, M8, alloy 140 ksi | 6 (J, F, K) | **92981A299** | Verified |
| Shoulder screw | Ø10 × 25, M8 | 2 (G2) | **92981A304** | Verified |
| Shoulder screw (pawl pivot) | Ø10 × 50, M8 | 1 | **92981A307** | Verified |
| Shoulder screw | Ø12, M10 (G1 ×2, P ×2, E1 ×2, W ×2) | 8 | 92981A153 (Ø12 × 10); other lengths in the 92981A series | UNVERIFIED: pick the length to grip + 0.3 mm |
| Shoulder screw | Ø16, M12 (N, V, Q ×2 each; back pivot H ×2) | 8 | **92981A916** (Ø16 × 10, 140 ksi via reseller mirror); 92981A930 (× 30) | A916 confirmed; other lengths UNVERIFIED |
| Hardened clamped spacer (P) | Ø12 ID × 20 OD, length to the gap | 2 | DIN 179 drill-bushing family 96990A, or turn from 12L14 and case-harden | UNVERIFIED |
| Sleeve bearing, 841 bronze | 10 × 14 × 10 | 12 | **6658K741** | Verified |
| PTFE-lined wrapped bushing | 10 × 12 × 10 (G2, K) | 4 | 2685T11 | UNVERIFIED |
| Hardened press-fit sleeve | 12 × 16 (E1, W, G1) and **16 × 20** (N, V, Q) | 6 + 6 | no PN found; alt Carr Lane PM series | UNVERIFIED |
| Nylon-insert locknut | **M16 × 1.5**, class 10 (cross-shaft end) | 1 | **94645A116** | Verified |
| Nylon-insert locknut | M10 × 1.5, class 10 | 8 | **94205A155** | Verified (table snapshot) |
| Washer | Ø16 ID × 30 OD (shaft end) | 1 | DIN 125 line | commodity |
| Hex shoulder screw M8 | spring pins A/B | 2 | **97713A103** | Verified |
| Threaded insert for wood | M8 × 1.25, 13 mm | 8 | 99437A215 | UNVERIFIED |
| Gas spring | 450 N, 200 mm, 75 mm stroke | 1 | none matches | WDS 550-0819075EE, $33.67, bleed to 450 N |
| Torsion spring (pawl) | Ø1.6 wire, ~0.6 N·m | 1 + 1 | no PN chosen | UNVERIFIED |
| Ground keyed shaft | Ø20 h7 × 750 | 1 | McMaster keyed rotary shaft | UNVERIFIED |
| Thrust washers | 10/12/16, 0.8 mm (rev 7 keeps the standard thickness) | lot | commodity | — |
| Drawbore pegs | Ø9.5 × 60 riven white oak (made from the cut list, or a 3/8" oak dowel) | 8 | shop-made | — |
| Hex bolts, nuts and washers (M8 × 90 cl. 8.8), M6 wood screws | — | lot | DIN 933/125 lines | commodity |

### Cost range (hardware + oak only, sourced)
- **Shoulder screws:** about 25 pcs (Ø16 run ≈ $20–$30) at $12–$30 (Carr Lane equivalent Ø10 × 10 at $15.37, allindustrial.com) → **$330–$560**.
- **Bushings and sleeves:** about 36 pcs at $2.80–$8 (Isostatic 10 × 14 sleeve $2.84, mrosupply.com) → **$100–$290**.
- **Gas spring** $34 (WDS). **Nuts, bolts, inserts, washers, torsion spring, shaft and tube stock:** $120–$220 (estimate; not individually sourced).
- **Hardware total ≈ $585–$1,105.**
- **Oak:** 37 BF quartersawn white oak at $12.50–$20/BF (Hearne Hardwoods, Woodworkers Source $14.99 4/4, Plywood Company TX $13.51 8/4, Estate Millwork $20) → **$458–$733.**
- **Hardware + oak ≈ $1,045–$1,840.** This excludes the SendCutSend steel (get their instant quote), finishes, upholstery and reamers.

---

## 6. Oak lumberyard cut list (board feet)

Rough-stock rule: finished length +25 mm, width +6 mm, nominal thickness ≥ finished + 3 mm (18 → 4/4, 20–24 → 5/4, 28–32 → 6/4, 38 → 8/4, 48 → 12/4). Buy quartersawn white oak, FAS/Select.

| Part | Qty | Finished L×W×T mm | Rough stock | BF (incl. +25 mm L, +6 mm W) |
|---|---|---|---|---|
| Front post | 2 | 620×48×48 | 12/4 | 2.25 |
| Rear post | 2 | 620×48×48 | 12/4 | 2.25 |
| Arm | 2 | 850×92×28 | 6/4 | 2.77 |
| Side seat rail (deep) | 2 | 548×110×32 | 8/4 | 2.86 |
| Seat cleat | 2 | 244×18×32 | 8/4 | 0.28 |
| Plate spacer block | 2 | 240×102×38 | 8/4 | 1.23 |
| Front seat rail (apron) | 1 | 740×50×48 | 12/4 | 1.38 |
| Rear seat rail (dropped) | 1 | 740×50×48 | 12/4 | 1.38 |
| Side stretcher | 2 | 548×48×28 | 6/4 | 1.00 |
| Front stretcher | 1 | 740×36×28 | 6/4 | 0.52 |
| Rear stretcher | 1 | 740×36×28 | 6/4 | 0.52 |
| Seat board | 1 | 547×672×18 | 4/4 | 4.17 |
| Back stile | 2 | 720×34×28 | 6/4 | 0.96 |
| Back rail | 2 | 578×60×20 | 5/4 | 1.07 |
| Back slat (vertical) | 5 | 577×64×12 | 4/4 | 2.27 |
| Arm corbel, upper | 2 | 140×40×28 | 6/4 | 0.25 |
| Arm corbel, lower | 2 | 70×50×28 | 6/4 | 0.17 |
| Footrest board | 1 | 240×522×18 | 4/4 | 1.51 |
| Lever knob | 1 | 42×30×30 | 6/4 | 0.04 |
| Through tenon peg | 12 | 72×14×14 | 4/4 | 0.25 |
| Drawbore peg (side-rail tenons, rev 7) | 8 | 60×10×10 | 4/4 (offcut) | 0.10 |

- 4/4: 8.3 BF net → buy **11.2 BF** with 35 % yield/defect allowance
- 5/4: 1.1 BF net → buy **1.4 BF** with 35 % yield/defect allowance
- 6/4: 6.2 BF net → buy **8.4 BF** with 35 % yield/defect allowance
- 8/4: 4.4 BF net → buy **5.9 BF** with 35 % yield/defect allowance
- 12/4: 7.3 BF net → buy **9.8 BF** with 35 % yield/defect allowance
- **Total to buy: 37 BF** (net 27.2 BF; the drawbore pegs come from 4/4 offcuts)
- Cost at $12.50–$20/BF quartersawn white oak (2026 retail listings): **$458–$733**; 12/4 often +20–40 %, or glue up the 48 mm posts/rails from two 6/4 boards.

---

## 7. What changed in rev 7 (this pass)
- **Pins:** G1 and P go to Ø12; N, V and Q go to Ø16. The big eyes are R(pin/2 + 9). A clamped spacer at P. Coupler webs are 21 mm wide.
- **Hand checks:** derated to McMaster 140 ksi (869 MPa yield).
- **Stock:** BAR_T is 6.35 and the lock plates are 7.95. Layer pitch is 9.36. Back pivot plate and head moved, gas clevis at ±11.25, gas-anchor base plate and cheeks at .250".
- **Tenons:** drawbore pegs are modelled (8), with allowed contacts and cut and hardware rows.
- **Cross-shaft:** M16 × 1.5 turned stub, nyloc 94645A116 and a washer on the shoulder.
- **Tooling fixes:**
  - `validate-exports` knob filter moved to x > 428, because the shaft stub reaches x 425.2.
  - The SendCutSend builder now enforces stock thicknesses.
  - The cutaway label for P is corrected.
- **Results:**
  - check, tsc and all tests pass; min clearance 3.00 mm;
  - export:fab gives 0 warnings;
  - the 300 lb hand check passes;
  - the SendCutSend zip has 20 kinds / 32 pcs, all .250"/.313";
  - the stills were re-rendered and inspected.

## 8. What changed in rev 6.1 (this pass)
- **Eyes:** the `boss()` default went from R12.5 to **R13.25** (the R13.25 default at the small-pin eyes), so Ø14 bushing bores keep a **6.25 mm** web on 6 mm plate. The swing-R G2 and back-link K eyes stay R12.5 (they pass 3.0 mm apart at full recline) and take thin-wall **10/12 PTFE-lined bushings** (Ø12 bore, 6.5 mm web). This is `THIN_BUSH` in `src/recliner.ts` and the hole rule in `src/recliner-parts.ts`.
- **Pawl:** new **R12.5 follower eye** (`lock-pawl-eye`): 12.5 mm edge distance on the Ø8 hole (≥ 1.5 d).
- **Results:** `npm run export:fab` has 0 warnings (it was 8 thin-web warnings). `npm run check` and `tsc` pass. The STL, renders and fab preview were regenerated.

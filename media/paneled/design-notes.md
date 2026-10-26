# Mission recliner, paneled: rev 7-P (design notes)

_Second model, built on rev 7 without changing it. Source: `src/recliner-paneled.ts`. Check: `npm run check:paneled`. Renders: `npm run render:paneled`. In the app: `?model=paneled` or the model picker next to the Recliner checkbox._

## What it is
Rev 7's one-lever mechanism, the same steel and the same oak frame, with three additions:
- stone-paneled side screens, outboard of the legs under wide Morris-style arms;
- a lever hand-hold that comes out through an arc slot;
- Arts & Crafts detailing.

The kinematics, lock, pins and hand checks are exactly rev 7's.

## Stone side screens
- **Stone:** Honed Vermont slate (unfading gray-green / black), **10 mm (3/8")**, honed and sealed with a penetrating sealer.
  - Why slate: its dark, quiet colour suits fumed or quartersawn Mission oak, the way Arts & Crafts hearths and Grueby-style tile did.
  - Slate is dense, low-absorption and strong in thin section. It is much tougher than soapstone, which is soft and usually sold 2–3 cm thick, so heavier.
  - One piece per side: **414 × 512 mm** (16.3" × 20.2"). That includes a 10 mm rebate all round.
- **Backer and frame:**
  - The slate is bonded with polyurethane construction adhesive to a **12 mm Baltic birch backer**; finish its inside face dark.
  - Slate and backer sit in a **10 mm rebate** in an oak frame:
    - stiles 50 × 48 mm;
    - top and bottom rails 48 mm tall, with 30 mm tenons;
    - opening 394 × 492 mm;
    - 3 mm chamfers.
  - 8 brass turnbuttons hold the backer in the rebate from the inside.
- **Where it sits:** the frame's outer face is at x = ±455.
  - It stands off the legs on 15 mm oak packers, which leave a 15 mm shadow reveal and clear rev 7's through-tenon peg heads and back-pivot stand-off nuts.
  - It spans from 110 mm up to 600 mm, leaving a 20 mm reveal under the arm.
  - It hides the side plates, linkage, ratchet, pawl, shield and gas spring from the side. The check verifies this at every pose.
  - On the right side the backer clears the turned M16 shaft end by 4.3 mm.
- **Weight added (computed):**

  | Item | kg |
  |---|---|
  | Slate | 11.64 total (**5.82 per side**) |
  | Birch backers | 3.39 |
  | Screen frames, packers and corbels (oak envelope) | 6.15 |
  | Wider arms | 2.41 |
  | Copper | 0.13 |
  | Stub | 0.15 |
  | **Total** | **23.88** |

  That takes rev 7's 51.4 kg chair to roughly **75 kg**. Each side screen with its slate is about 10.6 kg, which one person can lift.
- **Removable side (right, the lock side, for service):**
  - The right screen hangs on two **French cleats** (45° split; the top packers) and is locked down by **2 brass ¼-20 thumbscrews** through the bottom packers.
  - **To remove it:**
    1. Unscrew the oak knob from the stub (by hand; it sits on an M8 insert).
    2. Back out the two thumbscrews.
    3. Lift the screen 12 mm. The 20 mm reveal under the arm allows this, and the corbels are on the screen, not the arm.
    4. Pull it straight out. The stub slides out of the slot and the brush seal.
  - With the screen off, the pawl, spring, sector, shield and shaft-end nut are fully exposed.
  - The left screen is screwed on permanently (#10 screws through the packers).

## Lever slot and escutcheon
- **Stub:** a Ø16 steel stub is screwed (M10, Loctite 270) into the rev 7 lever bar at **R170** from the cross-shaft. It runs out to an oak knob (Ø32 × 45, x 486–531).
  - The lever, sector and lock are rev 7's, unchanged. The rev 7 tip knob is removed.
- **Slot:** the stub follows an R170 arc over the full 56.4° travel. The arc slot is:
  - 28 mm wide in a 1.6 mm **hammered copper escutcheon**, screwed through the slate into the backer;
  - 39 mm wide in the slate and backer, so the stone edges never see the stub. Waterjet-cut.
  - A **nylon brush seal** (two strips) closes the slot visually. Its bristles part round the stub. It is soft, so it is not in the collision set.
- **Checked over the full arc, both pawl states:**
  - stub ↔ escutcheon **4.85 mm**;
  - stub ↔ slate **10.34 mm** (rule: 10 mm to stone and oak);
  - stub ↔ backer **10.34 mm**;
  - knob ↔ nearest oak or stone **34.5 mm** (rule: 30 mm hand clearance).

  The measured values are conservative: the strip cover of the slotted panels never removes material outside the slot.

## Arts & Crafts definition (all woodshop-buildable)
- **Arms:** 159 mm wide at the front, sweeping in to 119 mm at the back.
  - The rounded front is a half-ellipse, 105 mm deep.
  - There's an 8 mm stepped roundover on top and a 2 mm chamfer underneath.
  - Make them by bandsaw, spokeshave and roundover bit. They are 870 mm long and overhang the screen by 20 mm.
- **Corbels:** the rear corbel is one coved piece (28 × 90 × 140) in place of rev 7's two blocks. Four coved corbels go on the screen stiles, under the arm overhang.
- **Chamfers:**
  - legs: 3 mm on the vertical edges;
  - rails and stretchers: 2.5 mm;
  - back stiles and rails: 2 mm;
  - slats: 1.5 mm.
  - The through-tenon peg heads are pillowed.
- **Legs:** tapered on the two inner faces, from 48 to 40 mm, over the bottom 110 mm.
- **Crest rail:** arched, rising 25 mm at the centre, cut from 85 mm stock.
- **Front valance or skirt: not fitted. It doesn't clear.**
  - Under the seat rail, a 20 mm valance already touches the footrest leather as it swings out.
  - On the front stretcher, even a 6 mm skirt comes within 0.3 mm of the footboard's sweep.
  - The check carries a 10 mm skirt as a bad variant, and it is rejected.

## Clearance check (`scripts/check-paneled.ts`)
- **Poses:** 402 poses: 201 lever positions × 2 pawl states (engaged on the way out, held off on the way back).
- **Collision set:** 928 parts (240 moving). That's rev 7's parts plus:
  - the screen frames, packers and corbels;
  - strip covers of the slotted slate, backer and escutcheon;
  - the new arms, corbels and crest-rail envelopes;
  - the stub and knob.
- **Pair tests:** 124735 exact pair tests; 962 justified allowed contacts, each of which must actually touch.
- **Min clearance:** **3 mm** (peg-r-f-355 ↔ screen-stile-f-r @ lever 0.00° out/engaged).
- **Lever:** ≥ 3.5 mm to anything; 10.34 mm to oak or stone (rule 10); knob 34.5 mm (rule 30).
- **Footrest:** stays 95.49 mm from the side screens. It still extends from under the front.
- **Sculpted shapes:** all 57 render-only shapes lie inside their collision envelopes (worst 3.0e-6 mm), so clearance on the envelopes is conservative.
- **Bad variants rejected:**
  - slot 4 mm narrower;
  - 10 mm front skirt;
  - backer 2 mm further inboard.
- **Hiding:** side-plate, lock and spring steel stays behind the screens in side view at every pose. Excluded: the back-link P joint, which peeks up to 2 mm past the rear leg line and is part of the back mechanism.

## Oak cut list (variant)
| Part | Qty | L × W × T mm | Note |
|---|---|---|---|
| Front post | 2 | 620 × 48 × 48 | continuous floor to arm; 4 × M6 inserts on inner face for G1 bracket |
| Rear post | 2 | 620 × 48 × 48 | no pivot bore (rev 6): 2 × Ø11 cross-bores at 469.9 and 509.9 from floor for the back-pivot-plate stand-off bolts (M10, washers + nyloc on the outer face) |
| Arm | 2 | 870 × 159 × 28 | swept plan 119 → 159 mm, rounded front, stepped roundover; bandsaw + spokeshave |
| Side seat rail (deep) | 2 | 548 × 110 × 32 | tenons glued (Titebond III) and drawbored with 2 × Ø9.5 oak pegs each; carries the steel side plate (through-bolted); right rail bored Ø36 for the shaft housing tube; 3 × M8/M10 threaded inserts on the outer face for the pawl bracket |
| Seat cleat | 2 | 244 × 18 × 32 | glued + screwed to side rail inner face behind the spacer block; carries the rear of the seat board |
| Plate spacer block | 2 | 240 × 102 × 37 | glued + through-bolted (4 × M8) to the deep side rail inner face; carries the side plate 37.474999999999966 mm inboard of the rail so all steel stays ≥ 29 mm inside the legs; runs up to the seat board (carries it in place of the cleat); right block: Ø36.5 bore for the shaft housing tube (22 mm below the top); left block: Ø22 blind bore for the shaft end |
| Front seat rail (apron) | 1 | 740 × 50 × 48 |  |
| Rear seat rail (dropped) | 1 | 740 × 50 × 48 | at 200–250 from floor, below the back arms and back links |
| Side stretcher | 2 | 548 × 48 × 28 |  |
| Front stretcher | 1 | 740 × 36 × 28 |  |
| Rear stretcher | 1 | 740 × 36 × 28 |  |
| Seat board | 1 | 547 × 672 × 18 | rests on seat cleats + apron; rear edge clear of back arms |
| Back stile | 2 | 720 × 34 × 28 | Ø16 bronze bushing for the back pivot shoulder-bolt end; steel back bracket bolted to the outer face (3 × M8 countersunk at 55 / 110 / 160 mm above the pivot) |
| Back rail | 2 | 578 × 60 × 20 | bottom rail ripped to 50; 5 slat mortises each · crest rail cut from 85 mm wide stock with a 25 mm arch |
| Back slat (vertical) | 5 | 577 × 64 × 12 | 38 mm gaps; stub tenons into both rails |
| Rear corbel (coved) | 2 | 140 × 90 × 28 | one piece replaces upper + lower; bandsawn cove |
| Footrest board | 1 | 240 × 519 × 18 | steel brackets bolted to both edges; pad 478.77 × 210 × 30 leather over foam |
| Through tenon peg | 12 | 72 × 14 × 14 |  |
| Drawbore peg (side-rail tenons) | 8 | 60 × 10 × 10 | riven white oak, shaved to Ø9.5; 2 per side-rail tenon, holes drawbored 1.5 mm toward the shoulder; + 4 spares |
| Screen stile | 4 | 490 × 48 × 50 | 10 mm rebate for the slate + backer; 3 mm chamfers |
| Screen rail (top/bottom) | 4 | 552 × 48 × 29 | 30 mm tenons into the stiles; rebated |
| Screen corbel (coved) | 4 | 120 × 36 × 18 | screwed + glued to the stile face |
| Packer / French cleat | 8 | 48 × 40 × 11 | right top pair split at 45° (lift-out cleats) |
| Lever knob | 1 | 45 × 32 × 32 | turned; threaded insert onto the Ø16 stub |

## Added hardware and stone
| Item | Qty | Spec |
|---|---|---|
| Slate panel | 2 | Honed Vermont slate (unfading gray-green / black), 10 mm, 414 × 512 mm, honed, sealed (penetrating sealer) |
| Baltic birch backer | 2 | 12 mm, 414 × 512; slate bonded with polyurethane construction adhesive |
| Copper escutcheon | 1 | 0.064" (1.6 mm) copper sheet, hammered + patinated, 4 × #6 brass oval-head screws into the backer |
| Lever stub | 1 | Ø16 × 96.60000000000002 1045 / 12L14 bar, M10 male end, Loctite 270; knob on an M8 insert |
| Turnbuttons (panel retention) | 8 | brass turnbuttons, #6 screws into the frame back; hold the backer in the rebate |
| Brass thumbscrews ¼-20 + threaded inserts | 2 | lock the removable right screen down on its French cleats |
| Screws #10 × 2" (packers to posts / stiles) | 16 | brass or black-oxide |

## Stone cost range (ESTIMATE, with sourced anchors)
Two one-piece panels, 414 × 512 × 10 mm: 4.6 sq ft net. The right one has a waterjet arc slot.

| Item | Range | Basis |
|---|---|---|
| Slate material | **$25–$60** | Vermont flooring slate is $5–$12/sq ft material in 2026 (found.rocks Vermont slate guide); Vermont Slate Depot lists $7/sq ft. Vermont Structural Slate makes 3/8" gauged tile in all their colours and cuts honed custom sizes on request (price not listed). |
| Custom cut, honed, edges dressed | **$75–$200** | UK cut-to-size services: tradepricestone £59 bespoke cut (20 mm), Bluesky Stone £125 cutting charge (20/30 mm). Assumes a US fabricator charges similarly for a 10 mm piece. *Estimate.* |
| Waterjet arc slot (right panel) | **$75–$200** | *Estimate; not sourced* (one short waterjet program plus setup at a local shop). |
| Sealer, adhesive, 12 mm Baltic birch | **$40–$80** | *Estimate.* |
| Copper sheet 0.064" for the escutcheon, brush seal strip | **$30–$60** | *Estimate.* |
| **Total for the stone panels** | **≈ $245–$600** | Shipping slate is extra. Ask a local countertop or monument shop for remnant offcuts: honed slate remnants list around $300 for a 66 × 32" piece (CountertopSmart). |

## Still open
- **Slot see-through:** the slot is visually closed only by the brush seal. Its bristles aren't modelled for collision (they're soft by design).
- **Front view:** the steel inboard of the front legs is still visible under the seat rail, because no valance clears the footrest.
- **Width:** the knob now stands out to x 531, so the chair is 101 cm wide at the knob (rev 7: 441 + 408).
- **Slate supply:** a 10 mm honed one-piece panel needs a custom cut. The standard 3/8" tiles top out at 18 × 18".
- **Not done for the variant:** steel fab, DXF and SendCutSend packages weren't regenerated (the steel is unchanged from rev 7, apart from the stub, which is lathe work).

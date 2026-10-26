/** Writes media/paneled/design-notes.md from media/paneled/check.json + the variant module. */
import { readFileSync, writeFileSync } from 'node:fs';
import { ARM, KNOB, OPENING, SCREEN, SLOT, STONE, STUB, paneledCutList, paneledHardware } from '../src/recliner-paneled.ts';
const c = JSON.parse(readFileSync('media/paneled/check.json', 'utf8'));
const w = c.weightsKg;
const rows = paneledCutList().filter((r) => r.qty > 0);
const hw = paneledHardware().slice(-7);
const md = `# Mission recliner, paneled: rev 7-P (design notes)

_Second model, built on rev 7 without changing it. Source: \`src/recliner-paneled.ts\`. Check: \`npm run check:paneled\`. Renders: \`npm run render:paneled\`. In the app: \`?model=paneled\` or the model picker next to the Recliner checkbox._

## What it is
Rev 7's one-lever mechanism, the same steel and the same oak frame, with three additions:
- stone-paneled side screens, outboard of the legs under wide Morris-style arms;
- a lever hand-hold that comes out through an arc slot;
- Arts & Crafts detailing.

The kinematics, lock, pins and hand checks are exactly rev 7's.

## Stone side screens
- **Stone:** ${STONE.name}, **${STONE.t} mm (3/8")**, honed and sealed with a penetrating sealer.
  - Why slate: its dark, quiet colour suits fumed or quartersawn Mission oak, the way Arts & Crafts hearths and Grueby-style tile did.
  - Slate is dense, low-absorption and strong in thin section. It is much tougher than soapstone, which is soft and usually sold 2–3 cm thick, so heavier.
  - One piece per side: **${STONE.h} × ${STONE.w} mm** (${(STONE.h / 25.4).toFixed(1)}" × ${(STONE.w / 25.4).toFixed(1)}"). That includes a 10 mm rebate all round.
- **Backer and frame:**
  - The slate is bonded with polyurethane construction adhesive to a **12 mm Baltic birch backer**; finish its inside face dark.
  - Slate and backer sit in a **10 mm rebate** in an oak frame:
    - stiles ${SCREEN.faceX - SCREEN.stileX0} × 48 mm;
    - top and bottom rails ${SCREEN.railH} mm tall, with 30 mm tenons;
    - opening ${OPENING.y1 - OPENING.y0} × ${OPENING.z1 - OPENING.z0} mm;
    - 3 mm chamfers.
  - 8 brass turnbuttons hold the backer in the rebate from the inside.
- **Where it sits:** the frame's outer face is at x = ±${SCREEN.faceX}.
  - It stands off the legs on 15 mm oak packers, which leave a 15 mm shadow reveal and clear rev 7's through-tenon peg heads and back-pivot stand-off nuts.
  - It spans from ${SCREEN.y0} mm up to ${SCREEN.y1} mm, leaving a 20 mm reveal under the arm.
  - It hides the side plates, linkage, ratchet, pawl, shield and gas spring from the side. The check verifies this at every pose.
  - On the right side the backer clears the turned M16 shaft end by 4.3 mm.
- **Weight added (computed):**

  | Item | kg |
  |---|---|
  | Slate | ${w.stone} total (**${w.stonePerSide} per side**) |
  | Birch backers | ${w.backer} |
  | Screen frames, packers and corbels (oak envelope) | ${w.oakScreens} |
  | Wider arms | ${w.armExtra} |
  | Copper | ${w.copper} |
  | Stub | ${w.knobStub} |
  | **Total** | **${w.total}** |

  That takes rev 7's 51.4 kg chair to roughly **${(51.4 + w.total).toFixed(0)} kg**. Each side screen with its slate is about ${(w.stonePerSide + w.backer / 2 + w.oakScreens / 2).toFixed(1)} kg, which one person can lift.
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
- **Stub:** a Ø16 steel stub is screwed (M10, Loctite 270) into the rev 7 lever bar at **R${STUB.R}** from the cross-shaft. It runs out to an oak knob (Ø32 × 45, x ${KNOB.x0}–${KNOB.x1}).
  - The lever, sector and lock are rev 7's, unchanged. The rev 7 tip knob is removed.
- **Slot:** the stub follows an R${STUB.R} arc over the full 56.4° travel. The arc slot is:
  - ${2 * SLOT.escHW} mm wide in a 1.6 mm **hammered copper escutcheon**, screwed through the slate into the backer;
  - ${2 * SLOT.stoneHW} mm wide in the slate and backer, so the stone edges never see the stub. Waterjet-cut.
  - A **nylon brush seal** (two strips) closes the slot visually. Its bristles part round the stub. It is soft, so it is not in the collision set.
- **Checked over the full arc, both pawl states:**
  - stub ↔ escutcheon **${c.slot.escutcheonMm} mm**;
  - stub ↔ slate **${c.slot.slateMm} mm** (rule: 10 mm to stone and oak);
  - stub ↔ backer **${c.slot.backerMm} mm**;
  - knob ↔ nearest oak or stone **${c.lever.knobMm} mm** (rule: 30 mm hand clearance).

  The measured values are conservative: the strip cover of the slotted panels never removes material outside the slot.

## Arts & Crafts definition (all woodshop-buildable)
- **Arms:** ${ARM.x1 - ARM.x0} mm wide at the front, sweeping in to 119 mm at the back.
  - The rounded front is a half-ellipse, 105 mm deep.
  - There's an 8 mm stepped roundover on top and a 2 mm chamfer underneath.
  - Make them by bandsaw, spokeshave and roundover bit. They are ${ARM.z1 - ARM.z0} mm long and overhang the screen by 20 mm.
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

## Clearance check (\`scripts/check-paneled.ts\`)
- **Poses:** ${c.poses} poses: 201 lever positions × 2 pawl states (engaged on the way out, held off on the way back).
- **Collision set:** ${c.collisionParts} parts (${c.moving} moving). That's rev 7's parts plus:
  - the screen frames, packers and corbels;
  - strip covers of the slotted slate, backer and escutcheon;
  - the new arms, corbels and crest-rail envelopes;
  - the stub and knob.
- **Pair tests:** ${c.pairTests} exact pair tests; ${c.allowedContacts} justified allowed contacts, each of which must actually touch.
- **Min clearance:** **${c.minClearanceMm} mm** (${c.minPair}).
- **Lever:** ≥ ${c.lever.anyMm} mm to anything; ${c.lever.oakMm} mm to oak or stone (rule 10); knob ${c.lever.knobMm} mm (rule 30).
- **Footrest:** stays ${c.footrest.screensMm} mm from the side screens. It still extends from under the front.
- **Sculpted shapes:** all ${c.sculpted.parts} render-only shapes lie inside their collision envelopes (worst ${c.sculpted.worstOutsideMm.toExponential(1)} mm), so clearance on the envelopes is conservative.
- **Bad variants rejected:**
  - slot 4 mm narrower;
  - 10 mm front skirt;
  - backer 2 mm further inboard.
- **Hiding:** side-plate, lock and spring steel stays behind the screens in side view at every pose. Excluded: the back-link P joint, which peeks up to 2 mm past the rear leg line and is part of the back mechanism.

## Oak cut list (variant)
| Part | Qty | L × W × T mm | Note |
|---|---|---|---|
${rows.map((r) => `| ${r.name} | ${r.qty} | ${r.L.toFixed(0)} × ${r.W.toFixed(0)} × ${r.T.toFixed(0)} | ${r.note ?? ''} |`).join('\n')}

## Added hardware and stone
| Item | Qty | Spec |
|---|---|---|
${hw.map((r) => `| ${r.name} | ${r.qty} | ${r.spec} |`).join('\n')}

## Stone cost range (ESTIMATE, with sourced anchors)
Two one-piece panels, ${STONE.h} × ${STONE.w} × 10 mm: ${(2 * STONE.h * STONE.w / 92903).toFixed(1)} sq ft net. The right one has a waterjet arc slot.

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
- **Width:** the knob now stands out to x ${KNOB.x1}, so the chair is ${((KNOB.x1 + 475) / 10).toFixed(0)} cm wide at the knob (rev 7: 441 + 408).
- **Slate supply:** a 10 mm honed one-piece panel needs a custom cut. The standard 3/8" tiles top out at 18 × 18".
- **Not done for the variant:** steel fab, DXF and SendCutSend packages weren't regenerated (the steel is unchanged from rev 7, apart from the stub, which is lathe work).
`;
writeFileSync('media/paneled/design-notes.md', md);
console.log('media/paneled/design-notes.md');

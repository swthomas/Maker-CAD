/**
 * Mission recliner, PANELED (rev 7-P) — a second model built on top of rev 7 without changing it.
 * posePaneled() poses the rev 7 chair (src/recliner.ts, untouched) and then:
 *  · adds a stone-paneled side screen on each side, outboard of the legs and of the right-hand lock, under a wide Morris arm:
 *    oak frame (stiles + rails, rebated) holding 10 mm honed slate on a 12 mm Baltic-birch backer; hides the side plates,
 *    linkage, ratchet/pawl/shield and the gas spring from the side
 *  · moves the lever's hand-hold: a Ø16 steel stub screwed into the lever at R170 runs out through an arc slot
 *    (hammered-copper escutcheon) to an oak knob outboard of the screen; the rev 7 tip knob is removed
 *  · Arts & Crafts definition: wide swept arms with a rounded front and stepped roundover, coved corbels, chamfers,
 *    inner-face tapered feet, arched crest rail
 * Every sculpted part keeps a box envelope for collision (the sculpting is render-only and lies inside it); panels with the
 * slot are represented in collision by a conservative cover of strips that never removes material outside the slot.
 */
import { Q_ID, qAxisAngle, qRotate, v3 } from './geom3';
import { allowedContacts, hardwareList, LEVER_MAX_DEG, LEVER0_DEG, mech, oakCutList, poseLever, type AllowedContact, type PosedPart, type ReclinePose } from './recliner';
import { chamferRect, type Deco, type DecoPart, type DecoPiece, type UV } from './decoGeometry';

export const MODEL_NAME = 'Mission recliner, paneled';
export const REV = '7-P';
const DEG = Math.PI / 180;
const PIN_ROT = qAxisAngle(v3(0, 0, 1), -Math.PI / 2);

// ——— side screen layout (right side; left is mirrored in X) ———
export const SCREEN = {
  stileX0: 405, // 15 mm reveal off the post's outer face (x 390): clears the rev 7 through-tenon peg heads (to x 402) and stand-off nuts (to x 398)
  faceX: 455, // outer face of the oak frame
  railX0: 426,
  backer: [429.5, 441.5] as const, // 12 mm Baltic birch; ≥ 4.3 mm off the turned shaft end (x 425.2)
  stone: [441.5, 451.5] as const, // 10 mm honed slate
  esc: [451.5, 453.1] as const, // 1.6 mm (16 oz-ish, 0.064") hammered copper escutcheon
  y0: 110, y1: 600, railH: 48, stileZ: [246, 294] as const, rebate: 10,
  packerX: [390, 405] as const, packerY: [[140, 180], [540, 580]] as const,
};
export const OPENING = { y0: SCREEN.y0 + SCREEN.railH, y1: SCREEN.y1 - SCREEN.railH, z0: -SCREEN.stileZ[0], z1: SCREEN.stileZ[0] };
export const STONE = { name: 'Honed Vermont slate (unfading gray-green / black)', t: 10, density: 2800, backerT: 12, backerDensity: 680,
  w: OPENING.z1 - OPENING.z0 + 2 * SCREEN.rebate, h: OPENING.y1 - OPENING.y0 + 2 * SCREEN.rebate };
// lever hand-hold
export const STUB = { R: 170, r: 8, x0: 399.4, x1: 496 };
export const KNOB = { x0: 486, x1: 531, r: 16 };
export const SLOT = { stoneHW: STUB.r + 11.5, escHW: STUB.r + 6, escPad: 18 };
// arms
export const ARM = { x0: 316, x1: 475, y0: 620, y1: 648, z0: -540, z1: 330 };
// front skirt on the front stretcher (only if it clears: see check)
export const SKIRT = { enabled: false, // probed: no height clears the footboard sweep (under the seat rail ≥ 20 mm, on the stretcher ≥ 6 mm → contact)
  y0: 60, h: 28, z: [260, 280] as const };

const slotA0 = () => LEVER0_DEG; // lever direction from vertical toward +z at upright (deg)
const slotA1 = () => LEVER0_DEG - LEVER_MAX_DEG;
/** Point in the arc slot of half-width hw (square ends, hw past the end positions of the stub centre). */
export function inSlot(y: number, z: number, hw: number): boolean {
  const dy = y - mech.O.y, dz = z - mech.O.z, r = Math.hypot(dy, dz);
  if (Math.abs(r - STUB.R) >= hw) return false;
  const a = Math.atan2(dz, dy) / DEG, ext = Math.asin(hw / STUB.R) / DEG;
  return a > slotA1() - ext && a < slotA0() + ext;
}
/** Slot outline polygon (y, z) for rendering, exact arcs sampled at n per arc. */
export function slotOutline(hw: number, n = 64): { y: number; z: number }[] {
  const ext = Math.asin(hw / STUB.R) / DEG, a0 = slotA1() - ext, a1 = slotA0() + ext, out: { y: number; z: number }[] = [];
  const P = (r: number, a: number) => ({ y: mech.O.y + r * Math.cos(a * DEG), z: mech.O.z + r * Math.sin(a * DEG) });
  for (let i = 0; i <= n; i++) out.push(P(STUB.R + hw, a0 + ((a1 - a0) * i) / n));
  for (let i = n; i >= 0; i--) out.push(P(STUB.R - hw, a0 + ((a1 - a0) * i) / n));
  return out;
}

// ——— part builders ———
type Part = DecoPart;
function box(id: string, name: string, material: PosedPart['material'], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, extra: Partial<Part> = {}): Part {
  return { id, name, kind: 'box', material, size: v3(x1 - x0, y1 - y0, z1 - z0), position: v3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), rotation: Q_ID, ...extra };
}
const mirrorX = (p: Part, side: 'l'): Part => ({ ...p, id: p.id.replace(/-r$/, `-${side}`).replace(/-r-/, `-${side}-`), position: v3(-p.position.x, p.position.y, p.position.z), deco: p.deco ? mirrorDeco(p.deco) : undefined });
function mirrorDeco(d: Deco): Deco {
  // mirror local x: axis y/z pieces have u = x; axis x pieces are unaffected
  const mu = (pc: DecoPiece): DecoPiece => pc.axis === 'x' ? pc : {
    ...pc, profile: pc.profile.map(([u, v]) => [-u, v] as UV), holes: pc.holes?.map((h) => h.map(([u, v]) => [-u, v] as UV)),
    end0: pc.end0 ? { ...pc.end0, du: -(pc.end0.du ?? 0) } : undefined, end1: pc.end1 ? { ...pc.end1, du: -(pc.end1.du ?? 0) } : undefined,
  };
  return { ...d, pieces: d.pieces.map(mu) };
}
const along = (axis: DecoPiece['axis'], profile: UV[], look?: Deco['look']): Deco => ({ pieces: [{ axis, profile }], look });

/** Conservative strip cover of a region (in y, z) at x0..x1: a strip cell is dropped only if all its corners are outside `solid`. */
function stripCover(idBase: string, name: string, material: PosedPart['material'], x0: number, x1: number, yA: number, yB: number, zA: number, zB: number, solid: (y: number, z: number) => boolean, h = 1, dz = 0.5): Part[] {
  const bands: { y0: number; y1: number; runs: [number, number][] }[] = [];
  for (let y = yA; y < yB - 1e-9; y += h) {
    const yb = Math.min(yB, y + h), runs: [number, number][] = [];
    let start: number | null = null;
    for (let z = zA; z < zB - 1e-9; z += dz) {
      const zb = Math.min(zB, z + dz);
      const any = solid(y, z) || solid(yb, z) || solid(y, zb) || solid(yb, zb) || solid((y + yb) / 2, (z + zb) / 2);
      if (any && start === null) start = z;
      if (!any && start !== null) { runs.push([start, z]); start = null; }
    }
    if (start !== null) runs.push([start, zB]);
    const last = bands[bands.length - 1];
    if (last && JSON.stringify(last.runs) === JSON.stringify(runs)) last.y1 = yb; else bands.push({ y0: y, y1: yb, runs });
  }
  const out: Part[] = [];
  bands.forEach((b, i) => b.runs.forEach(([z0, z1], j) => out.push({ ...box(`${idBase}-c${i}-${j}`, name, material, x0, x1, b.y0, b.y1, z0, z1), render: false, body: idBase })));
  return out;
}

/** Arm plan profile (u = local x, v = local z) inset by d; right arm (inner edge at −u). */
function armProfile(d: number): UV[] {
  const W = ARM.x1 - ARM.x0, L = ARM.z1 - ARM.z0, hx = W / 2, hz = L / 2;
  const pts: UV[] = [];
  const zFrontStart = hz - 105; // start of the rounded nose
  const outer = (z: number) => { const s = (z + hz) / (zFrontStart + hz); const e = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, s))); return -hx + 119 + 40 * e; }; // 119 wide at the back → 159 at the front: the sweep
  const rr = 14; // rear corner radius
  // rear edge (inner → outer), with rounded corners
  for (let i = 0; i <= 4; i++) { const a = Math.PI + (i / 4) * (Math.PI / 2); pts.push([-hx + rr + (rr - d) * Math.cos(a) + d * 0, -hz + rr + (rr - d) * Math.sin(a)]); }
  for (let i = 0; i <= 4; i++) { const a = -Math.PI / 2 + (i / 4) * (Math.PI / 2); pts.push([outer(-hz) - rr + (rr - d) * Math.cos(a), -hz + rr + (rr - d) * Math.sin(a)]); }
  for (let k = 1; k <= 24; k++) { const z = -hz + rr + ((zFrontStart - (-hz + rr)) * k) / 24; pts.push([outer(z) - d, z]); }
  // rounded front: half-ellipse from the outer edge to the inner edge
  const cx = 0, a = hx - d, b = 105 - d;
  for (let i = 1; i < 24; i++) { const t = (i / 24) * Math.PI; pts.push([cx + a * Math.cos(t), zFrontStart + b * Math.sin(t)]); }
  pts.push([-hx + d, zFrontStart]);
  return pts;
}
function armDeco(): Deco {
  const h = (ARM.y1 - ARM.y0) / 2;
  const layer = (y0: number, y1: number, d: number): DecoPiece => ({ axis: 'y', profile: armProfile(d), from: y0 - h, to: y1 - h });
  return { pieces: [layer(0, 2, 2), layer(2, 18, 0), layer(18, 22, 1.2), layer(22, 25, 3.2), layer(25, 28, 6.5)] }; // bottom chamfer, body, stepped 8 mm roundover
}
/** Rear corbel (inboard, behind the rear post) with a cove; axis x profile (u = y, v = z), post face at +v. */
function corbelDeco(hY: number, hZ: number, mirrorZ = false): Deco {
  const pts: UV[] = [[hY, -hZ], [hY, hZ], [-hY, hZ]];
  for (let i = 1; i <= 16; i++) { const t = (i / 16) * (Math.PI / 2); pts.push([-hY + (2 * hY - 10) * Math.sin(t), hZ - 2 * hZ * (1 - Math.cos(t))]); }
  return { pieces: [{ axis: 'x', profile: mirrorZ ? pts.map(([u, v]) => [u, -v] as UV).reverse() : pts }] };
}
/** Outer corbel on a screen stile: axis z profile (u = x, v = y), stile face at −u, arm side at +v. */
function outerCorbelDeco(hx: number, hy: number): Deco {
  const pts: UV[] = [[-hx, -hy], [-hx, hy], [hx, hy]];
  for (let i = 1; i <= 16; i++) { const t = (i / 16) * (Math.PI / 2); pts.push([hx - 2 * hx * (1 - Math.cos(t)), hy - 12 - (2 * hy - 12) * Math.sin(t)]); }
  return { pieces: [{ axis: 'z', profile: pts }] };
}

let staticCache: Part[] | null = null;
/** Drop cached static parts (after changing SCREEN / SLOT / SKIRT for a bad-variant test). */
export const resetPaneledCache = () => { staticCache = null; };
function staticParts(): Part[] {
  if (staticCache) return staticCache;
  const S = SCREEN, out: Part[] = [];
  const right: Part[] = [];
  const ch = (w: number, h: number, c = 3) => chamferRect(w, h, c);
  // frame
  for (const [k, z0, z1] of [['f', S.stileZ[0], S.stileZ[1]], ['b', -S.stileZ[1], -S.stileZ[0]]] as const)
    right.push(box(`screen-stile-${k}-r`, 'Screen stile', 'oak', S.stileX0, S.faceX, S.y0, S.y1, z0, z1, { deco: along('y', ch(S.faceX - S.stileX0, z1 - z0, 3)) }));
  right.push(box('screen-rail-top-r', 'Screen top rail', 'oak', S.railX0, S.faceX, S.y1 - S.railH, S.y1, -S.stileZ[0], S.stileZ[0], { deco: along('z', ch(S.faceX - S.railX0, S.railH, 3)) }));
  right.push(box('screen-rail-bottom-r', 'Screen bottom rail', 'oak', S.railX0, S.faceX, S.y0, S.y0 + S.railH, -S.stileZ[0], S.stileZ[0], { deco: along('z', ch(S.faceX - S.railX0, S.railH, 3)) }));
  // packers (post → stile), the top pair on the removable side are French cleats
  for (const [k, z0, z1] of [['f', S.stileZ[0], S.stileZ[1]], ['b', -S.stileZ[1], -S.stileZ[0]]] as const)
    for (const [i, [y0, y1]] of S.packerY.entries()) right.push(box(`screen-packer-${k}${i}-r`, i ? 'French cleat (post half + screen half)' : 'Packer block', 'oak', S.packerX[0], S.packerX[1], y0, y1, z0, z1));
  // outer corbels on the stiles, under the arm overhang (20 mm reveal to the arm, so the screen can lift out)
  for (const [k, zc] of [['f', 270], ['b', -270]] as const)
    right.push(box(`screen-corbel-${k}-r`, 'Screen corbel (coved)', 'oak', S.faceX, S.faceX + 18, 480, S.y1, zc - 18, zc + 18, { deco: outerCorbelDeco(9, 60) }));
  // stone + backer (render parts with the slot; collision as strip covers), escutcheon
  const sy0 = OPENING.y0 - S.rebate, sy1 = OPENING.y1 + S.rebate, sz0 = OPENING.z0 - S.rebate, sz1 = OPENING.z1 + S.rebate;
  const slotHole = (hw: number) => slotOutline(hw).map((p) => [p.y - (sy0 + sy1) / 2, p.z - (sz0 + sz1) / 2] as UV);
  const rectUV = (w: number, h: number): UV[] => [[-h / 2, -w / 2], [h / 2, -w / 2], [h / 2, w / 2], [-h / 2, w / 2]];
  for (const [layer, [x0, x1], look, mat] of [['stone', S.stone, 'slate', 'oak'], ['backer', S.backer, 'ply', 'oak']] as const) {
    const name = layer === 'stone' ? `${STONE.name}, ${STONE.t} mm` : 'Baltic birch backer, 12 mm';
    for (const side of ['r', 'l'] as const) {
      const hasSlot = side === 'r';
      const xs: [number, number] = side === 'r' ? [x0, x1] : [-x1, -x0];
      const render = box(`side-${layer}-${side}`, name, mat, xs[0], xs[1], sy0, sy1, sz0, sz1, { collide: false, deco: { look, pieces: [{ axis: 'x', profile: rectUV(sz1 - sz0, sy1 - sy0), holes: hasSlot ? [slotHole(SLOT.stoneHW)] : [] }] } });
      out.push(render);
      if (hasSlot) out.push(...stripCover(`side-${layer}-${side}`, name, mat, xs[0], xs[1], sy0, sy1, sz0, sz1, (y, z) => !inSlot(y, z, SLOT.stoneHW - 0.05)));
      else out.push({ ...box(`side-${layer}-${side}-c`, name, mat, xs[0], xs[1], sy0, sy1, sz0, sz1), render: false, body: `side-${layer}-${side}` });
    }
  }
  {
    const outerHW = SLOT.escHW + SLOT.escPad;
    const plate = (y: number, z: number) => inSlot(y, z, outerHW + 0.05) && !inSlot(y, z, SLOT.escHW - 0.05);
    const ol = slotOutline(outerHW), yy = ol.map((p) => p.y), zz = ol.map((p) => p.z);
    const y0 = Math.floor(Math.min(...yy)) - 1, y1 = Math.ceil(Math.max(...yy)) + 1, z0 = Math.floor(Math.min(...zz)) - 1, z1 = Math.ceil(Math.max(...zz)) + 1;
    const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const toUV = (p: { y: number; z: number }) => [p.y - cy, p.z - cz] as UV;
    out.push(box('lever-escutcheon', 'Hammered copper escutcheon 1.6 mm', 'steel', S.esc[0], S.esc[1], y0, y1, z0, z1, { collide: false, deco: { look: 'copper', pieces: [{ axis: 'x', profile: ol.map(toUV), holes: [slotOutline(SLOT.escHW).map(toUV)] }] } }));
    out.push(...stripCover('lever-escutcheon', 'Hammered copper escutcheon 1.6 mm', 'steel', S.esc[0], S.esc[1], y0, y1, z0, z1, plate));
  }
  {
    // nylon brush seal in the slot (two strips, bristles meeting on the slot centreline; the stub parts them) — render-only:
    // soft bristles deflect round the stub, so they are not in the collision set (see design notes)
    const ext = Math.asin(SLOT.escHW / STUB.R) / DEG, a0 = slotA1() - ext, a1 = slotA0() + ext;
    const band = (r0: number, r1: number): { y: number; z: number }[] => { const pts = [] as { y: number; z: number }[]; const P = (r: number, a: number) => ({ y: mech.O.y + r * Math.cos(a * DEG), z: mech.O.z + r * Math.sin(a * DEG) }); for (let i = 0; i <= 48; i++) pts.push(P(r1, a0 + ((a1 - a0) * i) / 48)); for (let i = 48; i >= 0; i--) pts.push(P(r0, a0 + ((a1 - a0) * i) / 48)); return pts; };
    for (const [k, r0, r1] of [['in', STUB.R - SLOT.escHW, STUB.R - 0.5], ['out', STUB.R + 0.5, STUB.R + SLOT.escHW]] as const) {
      const b = band(r0, r1), yy = b.map((p) => p.y), zz = b.map((p) => p.z);
      const y0 = Math.min(...yy), y1 = Math.max(...yy), z0 = Math.min(...zz), z1 = Math.max(...zz), cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
      out.push(box(`lever-brush-${k}`, 'Nylon brush seal strip (slot)', 'pad', SCREEN.esc[0] - 3, SCREEN.esc[0], y0, y1, z0, z1, { collide: false, deco: { look: 'brush', pieces: [{ axis: 'x', profile: b.map((p) => [p.y - cy, p.z - cz] as UV) }] } }));
    }
  }
  if (SKIRT.enabled) out.push(box('front-skirt', 'Front skirt (arched, on the stretcher)', 'oak', -338, 338, SKIRT.y0, SKIRT.y0 + SKIRT.h, SKIRT.z[0], SKIRT.z[1], { deco: skirtDeco() }));
  for (const p of right) { out.push(p); out.push(mirrorX(p, 'l')); }
  staticCache = out;
  return out;
}
function skirtDeco(): Deco {
  // arched top edge: full height at the legs, 10 mm lower at the centre; axis z profile (u = x, v = y)
  const hx = 338, hy = SKIRT.h / 2, pts: UV[] = [[-hx, -hy], [hx, -hy]];
  for (let i = 0; i <= 32; i++) { const x = hx - (2 * hx * i) / 32; pts.push([x, hy - 10 * (1 - (x / hx) ** 2)]); }
  return { pieces: [{ axis: 'z', profile: pts }] };
}

const REPLACED = new Set(['lever-knob', 'corbel-lower-r', 'corbel-lower-l']);
/** Rev 7 parts that get render-only sculpting (same envelope, same id). */
function sculpt(p: PosedPart): Part {
  const d = (deco: Deco): Part => ({ ...p, deco });
  const id = p.id;
  if (/^(front|rear)-post-[rl]$/.test(id)) {
    const right = id.endsWith('-r'), front = id.startsWith('front');
    const prof = chamferRect(48, 48, 3);
    const yT = 110 - 310; // taper starts 110 mm above the floor (local y)
    return d({ pieces: [
      { axis: 'y', profile: prof, from: yT, to: 310 },
      { axis: 'y', profile: prof, from: -310, to: yT, end0: { su: 40 / 48, sv: 40 / 48, du: right ? 4 : -4, dv: front ? 4 : -4 } },
    ] });
  }
  if (/^side-stretcher-/.test(id)) return d(along('z', chamferRect(28, 48, 2.5)));
  if (/^seat-rail-side-/.test(id)) return d(along('z', chamferRect(32, 110, 2.5)));
  if (id === 'front-stretcher' || id === 'rear-stretcher') return d(along('x', chamferRect(36, 28, 2.5)));
  if (id === 'seat-rail-front' || id === 'seat-rail-rear') return d(along('x', chamferRect(50, 48, 3)));
  if (/^back-stile-/.test(id)) return d(along('y', chamferRect(34, 28, 2)));
  if (/^back-slat-/.test(id)) return d(along('y', chamferRect(64, 12, 1.5)));
  if (id === 'back-rail-bottom') return d(along('x', chamferRect(50, 20, 2)));
  if (/^peg-/.test(id)) return d({ pieces: [{ axis: 'x', profile: chamferRect(14, 14, 0), from: -30, to: 26 }, { axis: 'x', profile: chamferRect(14, 14, 0), from: 26, to: 30, end1: { su: 0.6, sv: 0.6 } }] }); // pillowed peg head
  return p;
}
function crestRail(p: PosedPart): Part {
  // arched crest: envelope 85 tall (60 at the stiles + 25 rise), shifted up its local Y by 12.5
  const H = 85, rise = 25, W = p.size.x;
  const up = qRotate(p.rotation, v3(0, 12.5, 0));
  const pts: UV[] = [[-W / 2, -H / 2], [W / 2, -H / 2]];
  for (let i = 0; i <= 40; i++) { const x = W / 2 - (W * i) / 40; pts.push([x, H / 2 - rise * (x / (W / 2)) ** 2]); }
  return { ...p, size: v3(W, H, p.size.z), position: v3(p.position.x + up.x, p.position.y + up.y, p.position.z + up.z), deco: { pieces: [{ axis: 'z', profile: pts }] }, name: 'Crest rail (arched)' };
}
function armPart(p: PosedPart): Part {
  const right = p.id.endsWith('-r');
  const a = box(p.id, 'Arm (swept, rounded front, 8 mm stepped roundover)', 'oak', ARM.x0, ARM.x1, ARM.y0, ARM.y1, ARM.z0, ARM.z1, { deco: armDeco() });
  return right ? a : mirrorX(a, 'l');
}
function corbel(p: PosedPart): Part {
  // the rev 7 upper corbel's footprint grows down over the old lower corbel: one coved corbel, 28 × 90 × 140
  const x = p.position.x;
  return box(p.id, 'Corbel (coved)', 'oak', x - 14, x + 14, 530, 620, -434, -294, { deco: corbelDeco(45, 70, true) });
}

export function posePaneled(leverDeg: number, lock?: { sigma?: number }): ReclinePose {
  const base = poseLever(leverDeg, lock);
  const parts: Part[] = [];
  let tip: PosedPart | undefined;
  for (const p of base.parts) {
    if (p.id === 'lever-tip') tip = p;
    if (REPLACED.has(p.id)) continue;
    if (p.id === 'arm-r' || p.id === 'arm-l') parts.push(armPart(p));
    else if (p.id === 'corbel-upper-r' || p.id === 'corbel-upper-l') parts.push(corbel(p));
    else if (p.id === 'back-rail-top') parts.push(crestRail(p));
    else parts.push(sculpt(p));
  }
  // hand-hold on the lever: stub at R170 along the lever, knob outboard of the screen
  const O = mech.O, dy = tip!.position.y - O.y, dz = tip!.position.z - O.z, L = Math.hypot(dy, dz);
  const c = { y: O.y + (STUB.R * dy) / L, z: O.z + (STUB.R * dz) / L };
  parts.push({ id: 'lever-stub', name: 'Lever stub Ø16 (M10 into the lever at R170)', kind: 'cylinder', material: 'steel', size: v3(STUB.r, STUB.x1 - STUB.x0, 0), position: v3((STUB.x0 + STUB.x1) / 2, c.y, c.z), rotation: PIN_ROT });
  const kl = KNOB.x1 - KNOB.x0, circ = (r: number, n = 28): UV[] => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)] as UV);
  parts.push({ ...box('lever-knob-p', 'Oak knob Ø32 × 45', 'oak', KNOB.x0, KNOB.x1, c.y - KNOB.r, c.y + KNOB.r, c.z - KNOB.r, c.z + KNOB.r),
    deco: { pieces: [
      { axis: 'x', profile: circ(11), from: -kl / 2, to: -kl / 2 + 10 },
      { axis: 'x', profile: circ(16), from: -kl / 2 + 10, to: kl / 2 - 6, end0: { su: 0.8, sv: 0.8 } },
      { axis: 'x', profile: circ(16), from: kl / 2 - 6, to: kl / 2, end1: { su: 0.7, sv: 0.7 } },
    ] } });
  parts.push(...staticParts());
  return { ...base, parts };
}
export const poseRecliner = (t: number) => posePaneled(LEVER_MAX_DEG * t);
/** Parts that take part in collision (envelopes + strip covers). */
export const collisionParts = (p: ReclinePose) => (p.parts as Part[]).filter((q) => q.collide !== false);
/** Parts that are drawn. */
export const renderParts = (p: ReclinePose) => (p.parts as Part[]).filter((q) => q.render !== false);

/** Collision group of a part: strip cells report as their panel (body), everything else as itself. */
export const groupOf = (p: { id: string; body?: string }) => (p.body && /^(side-|lever-escutcheon)/.test(p.body) ? p.body : p.id);
export function paneledAllowedContacts(groups: Set<string>): AllowedContact[] {
  const out: AllowedContact[] = allowedContacts().filter((c) => groups.has(c.a) && groups.has(c.b));
  const add = (a: string, b: string, reason: string) => { if (groups.has(a) && groups.has(b)) out.push({ a, b, reason }); };
  for (const s of ['r', 'l']) {
    for (const k of ['f', 'b']) {
      add(`screen-rail-top-${s}`, `screen-stile-${k}-${s}`, 'screen frame mortise-and-tenon (glued)');
      add(`screen-rail-bottom-${s}`, `screen-stile-${k}-${s}`, 'screen frame mortise-and-tenon (glued)');
      add(`screen-corbel-${k}-${s}`, `screen-stile-${k}-${s}`, 'corbel glued + screwed to the screen stile');
      for (const i of [0, 1]) {
        add(`screen-packer-${k}${i}-${s}`, `screen-stile-${k}-${s}`, 'packer / French cleat half fixed to the screen stile');
        add(`screen-packer-${k}${i}-${s}`, `${k === 'f' ? 'front' : 'rear'}-post-${s}`, 'packer / French cleat half screwed to the post outer face');
      }
    }
    for (const layer of ['stone', 'backer']) for (const f of ['screen-rail-top', 'screen-rail-bottom', 'screen-stile-f', 'screen-stile-b']) add(`side-${layer}-${s}`, `${f}-${s}`, `${layer} seated in the frame rebate (10 mm)`);
    add(`side-stone-${s}`, `side-backer-${s}`, 'slate bonded to the birch backer (polyurethane construction adhesive)');
    add('corbel-upper-' + s, 'arm-' + s, 'corbel glued under the arm'); add('corbel-upper-' + s, 'rear-post-' + s, 'corbel glued + pegged to the rear post');
    add('arm-' + s, 'front-post-' + s, 'arm through-tenon on the post'); add('arm-' + s, 'rear-post-' + s, 'arm through-tenon on the post');
    add('back-rail-top', `back-stile-${s}`, 'crest rail tenoned into the stile');
  }
  add('lever-escutcheon', 'side-stone-r', 'escutcheon screwed through the slate into the backer (face-mounted)');
  add('lever-stub', 'lever', 'stub threaded M10 into the lever bar at R170 (rigid joint)');
  add('lever-stub', 'lever-knob-p', 'knob on the stub end (M8 insert)');
  add('front-skirt', 'front-stretcher', 'skirt glued + biscuited to the stretcher top');
  for (let i = 0; i < 5; i++) add('back-rail-top', `back-slat-${i}`, 'slat tenoned into the crest rail');
  const seen = new Set<string>();
  return out.filter((c) => { const k = [c.a, c.b].sort().join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
}

// ——— weights, cut list, hardware ———
export const DENSITY = { oak: 770, slate: STONE.density, ply: STONE.backerDensity, copper: 8960, steel: 7850 };
export function slotArea(hw: number): number { const ext = Math.asin(hw / STUB.R); return (LEVER_MAX_DEG * DEG + 2 * ext) * 2 * STUB.R * hw; }
export function paneledWeights() {
  const stoneA = STONE.w * STONE.h * 1e-6, slotA = slotArea(SLOT.stoneHW) * 1e-6;
  const stone = (2 * stoneA - slotA) * STONE.t * 1e-3 * DENSITY.slate;
  const backer = (2 * stoneA - slotA) * STONE.backerT * 1e-3 * DENSITY.ply;
  const P = staticParts().filter((p) => p.material === 'oak' && p.render !== false && p.collide !== false);
  const oakNew = P.reduce((s, p) => s + p.size.x * p.size.y * p.size.z, 0) * 1e-9 * DENSITY.oak;
  const escA = (slotArea(SLOT.escHW + SLOT.escPad) - slotArea(SLOT.escHW)) * 1e-6;
  const copper = escA * 1.6e-3 * DENSITY.copper;
  const armExtra = 2 * ((ARM.x1 - ARM.x0) * (ARM.z1 - ARM.z0) - 92 * 850) * 28 * 1e-9 * DENSITY.oak * 0.93; // swept plan ≈ 93 % of its envelope
  const knobStub = Math.PI * STUB.r ** 2 * (STUB.x1 - STUB.x0) * 1e-9 * DENSITY.steel;
  return { stonePerSide: stone / 2, stone, backer, oakScreens: oakNew, armExtra, copper, knobStub, total: stone + backer + oakNew + armExtra + copper + knobStub };
}
export function paneledCutList() {
  const base = oakCutList().filter((r) => !/Arm corbel, lower|Lever knob/.test(r.name)).map((r) =>
    /^Arm$/.test(r.name) ? { ...r, L: ARM.z1 - ARM.z0, W: ARM.x1 - ARM.x0, note: 'swept plan 119 → 159 mm, rounded front, stepped roundover; bandsaw + spokeshave' }
    : /Arm corbel, upper/.test(r.name) ? { ...r, name: 'Rear corbel (coved)', L: 140, W: 90, T: 28, note: 'one piece replaces upper + lower; bandsawn cove' }
    : /Back rail/.test(r.name) ? { ...r, note: r.note + ' · crest rail cut from 85 mm wide stock with a 25 mm arch' } : r);
  const S = SCREEN;
  return [...base,
    { name: 'Screen stile', qty: 4, L: S.y1 - S.y0, W: 48, T: S.faceX - S.stileX0, tenonMm: 0, note: '10 mm rebate for the slate + backer; 3 mm chamfers' },
    { name: 'Screen rail (top/bottom)', qty: 4, L: 2 * S.stileZ[0] + 2 * 30, W: S.railH, T: S.faceX - S.railX0, tenonMm: 30, note: '30 mm tenons into the stiles; rebated' },
    { name: 'Screen corbel (coved)', qty: 4, L: 120, W: 36, T: 18, tenonMm: 0, note: 'screwed + glued to the stile face' },
    { name: 'Packer / French cleat', qty: 8, L: 48, W: 40, T: 11, tenonMm: 0, note: 'right top pair split at 45° (lift-out cleats)' },
    { name: 'Front skirt (arched)', qty: SKIRT.enabled ? 1 : 0, L: 684 + 2 * 15, W: SKIRT.h, T: 20, tenonMm: 15, note: '10 mm arch' },
    { name: 'Lever knob', qty: 1, L: KNOB.x1 - KNOB.x0, W: 32, T: 32, tenonMm: 0, note: 'turned; threaded insert onto the Ø16 stub' },
  ];
}
export function paneledHardware() {
  return [
    ...hardwareList().filter((r) => !/knob/i.test(r.name)),
    { name: 'Slate panel', qty: 2, section: 'side screens', holes: 'right panel: arc slot', spec: `${STONE.name}, ${STONE.t} mm, ${STONE.h} × ${STONE.w} mm, honed, sealed (penetrating sealer)` },
    { name: 'Baltic birch backer', qty: 2, section: 'side screens', holes: 'right: arc slot', spec: `${STONE.backerT} mm, ${STONE.h} × ${STONE.w}; slate bonded with polyurethane construction adhesive` },
    { name: 'Copper escutcheon', qty: 1, section: 'lever', holes: `slot ${2 * SLOT.escHW} wide, R${STUB.R}`, spec: '0.064" (1.6 mm) copper sheet, hammered + patinated, 4 × #6 brass oval-head screws into the backer' },
    { name: 'Lever stub', qty: 1, section: 'lever', holes: 'M10 into the lever bar', spec: `Ø16 × ${STUB.x1 - STUB.x0} 1045 / 12L14 bar, M10 male end, Loctite 270; knob on an M8 insert` },
    { name: 'Turnbuttons (panel retention)', qty: 8, section: 'side screens', holes: '', spec: 'brass turnbuttons, #6 screws into the frame back; hold the backer in the rebate' },
    { name: 'Brass thumbscrews ¼-20 + threaded inserts', qty: 2, section: 'side screens', holes: 'bottom packers (right side)', spec: 'lock the removable right screen down on its French cleats' },
    { name: 'Screws #10 × 2" (packers to posts / stiles)', qty: 16, section: 'side screens', holes: '', spec: 'brass or black-oxide' },
  ];
}

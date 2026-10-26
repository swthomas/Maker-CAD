/**
 * Dimensional self-audit (Gauge's specs 1–9): import through the real reader + SketchDoc, build the meshes the viewport
 * draws (parts3d.viewGeometry: profile shapes, pockets, declared edge profiles) and compare them with the JSON.
 *   tsx scripts/dim-audit.mts              our fixtures; exit 1 on any Maker CAD-side mismatch (part of npm test)
 *   tsx scripts/dim-audit.mts --qa         Gauge's pieces (media-dev/qa mirrors of /workspace/qa/json + rb1) → docs/dim-audit.md
 *   tsx scripts/dim-audit.mts <file…>      just these files (report on stdout)
 * Side: “maker-cad” = Maker CAD draws / shows something other than what the JSON (after its bindings) says;
 *       “json” = the JSON is internally inconsistent (literal vs bind, parts vs declared overall / parameters / title,
 *       Bench cut rows that group unlike parts, tapered legs named in the title on straight boxes …).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import * as THREE from 'three';
import { initCSGNode } from '../src/csgNode';
import { readImport, serializeImportFile, toImportFile } from '../src/importFormat';
import { cutListOf, tessellateExact, type CutListEntry } from '../src/importFormat/model';
import { shapeExact } from '../src/importFormat/shape';
import type { PartDef, PieceState } from '../src/importFormat/types';
import { emptyDocument } from '../src/project';
import { SketchDoc } from '../src/sketchDoc';
import { makeDump, dumpBoxOf, viewBoxOf, type MakerCadDump } from '../src/dimDump';
import { extrusionEdgeSites, measureExtrusionEdgesOn } from '../src/edgeMeasure';
import { cylSegments, extrusionEdgeCaps, hasDrawnEdges, partMatrix, partQuaternion, profileLoops, viewGeometry } from '../src/parts3d';
import { fmtIn16, MM_PER_IN } from '../src/units';

type Side = 'maker-cad' | 'json';
interface Mismatch { part: string; field: string; json: string; mc: string; delta: string; side: Side; note?: string }
interface Result { name: string; file: string; parts: number; checks: Record<string, { n: number; bad: number }>; mm: Mismatch[]; info: string[] }
type Obj = Record<string, any>;
const TOL = 0.5, ROT_TOL = 0.1;
const f1 = (v: number) => (Math.round(v * 10) / 10 + 0).toString();
const v3 = (a: number[]) => `(${a.map(f1).join(', ')})`;

export async function auditFile(file: string, name = basename(file)): Promise<Result> {
  const text = readFileSync(file, 'utf8'), raw = JSON.parse(text) as Obj;
  const R: Result = { name, file, parts: 0, checks: {}, mm: [], info: [] };
  const check = (k: string, ok: boolean) => { const c = (R.checks[k] ??= { n: 0, bad: 0 }); c.n++; if (!ok) c.bad++; return ok; };
  const bad = (k: string, m: Mismatch) => { check(k, false); R.mm.push(m); };
  const r = readImport(text, { name });
  if (!r.ok) { bad('import', { part: '—', field: 'import', json: '', mc: r.errors.join('; '), delta: '', side: 'json' }); return R; }
  const sd = new SketchDoc(); sd.load({ ...emptyDocument(), parts: r.parts, piece: r.piece });
  const parts = (sd.state.parts ?? []) as PartDef[], piece = sd.state.piece as PieceState;
  const dump = makeDump(parts, piece, dumpBoxOf, 'node');
  R.parts = dump.partCount;
  const dById = new Map(dump.parts.map((p) => [p.id, p]));
  const rawParts = raw.parts as Obj[];

  // 1 · part set: nothing dropped, merged, duplicated or invented
  {
    const ids = rawParts.map((p) => p.id as string), dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    for (const d of new Set(dup)) bad('1 part set', { part: d, field: 'id', json: 'duplicate id', mc: '', delta: '', side: 'json' });
    for (const id of new Set(ids)) if (!dById.has(id)) bad('1 part set', { part: id, field: 'present', json: 'in JSON', mc: 'not drawn', delta: '', side: 'maker-cad' }); else check('1 part set', true);
    for (const id of dById.keys()) if (!ids.includes(id)) bad('1 part set', { part: id, field: 'present', json: 'not in JSON', mc: 'drawn', delta: '', side: 'maker-cad' });
    check('1 part set', dump.partCount === new Set(ids).size) || R.mm.push({ part: '—', field: 'count', json: String(new Set(ids).size), mc: String(dump.partCount), delta: '', side: 'maker-cad' });
  }

  // 2 · per-part world bbox (size + position) and rotation
  for (const p of parts) {
    const d = dById.get(p.id); if (!d) continue;
    const exp = exactBox(p), got = d.bbox;
    let worst = 0, field = '';
    for (let i = 0; i < 3; i++) for (const [k, e, g] of [['min', exp.min[i], got.min[i]], ['max', exp.max[i], got.max[i]]] as const) { const dv = Math.abs(e - g); if (dv > worst) { worst = dv; field = `bbox.${k}.${'xyz'[i]}`; } }
    // curved parts to the µm against the dense JSON truth: a ±0.5 mm gate hid the qa-sofa crest rail's 0.019 mm (r11)
    if (worst > (curved(p) ? CURVE_TOL : TOL)) bad('2 bbox', { part: p.id, field, json: `${v3(exp.min)}–${v3(exp.max)}`, mc: `${v3(got.min)}–${v3(got.max)}`, delta: curved(p) ? worst.toFixed(3) : f1(worst), side: 'maker-cad' }); else check('2 bbox', true);
    const q = new THREE.Quaternion(d.quaternion.x, d.quaternion.y, d.quaternion.z, d.quaternion.w).normalize(), qe = partQuaternion(p);
    const ang = THREE.MathUtils.radToDeg(q.angleTo(qe));
    if (ang > ROT_TOL) bad('2 rotation', { part: p.id, field: 'rotation', json: JSON.stringify(p.transform.rotation ?? p.transform.quaternion ?? {}), mc: JSON.stringify(d.rotationDeg), delta: `${ang.toFixed(2)}°`, side: 'maker-cad' }); else check('2 rotation', true);
    // JSON literal vs its own bind (the reader applies the bind; a disagreeing literal is a JSON-side inconsistency)
    const rp = rawParts.find((x) => x.id === p.id);
    if (rp?.bind) for (const path of Object.keys(rp.bind)) {
      const lit = getPath(rp, path), now = getPath(p, path);
      if (typeof lit === 'number' && typeof now === 'number') { if (Math.abs(lit - now) > TOL) bad('2 literal = bind', { part: p.id, field: path, json: `literal ${f1(lit)}`, mc: `bind ${rp.bind[path]} = ${f1(now)}`, delta: f1(now - lit), side: 'json', note: 'Maker CAD uses the bind value' }); else check('2 literal = bind', true); }
    }
    // Gauge's measure_json ignores rotation: note where its box will differ from the drawn one
    if ((p.transform.rotation && (p.transform.rotation.x || p.transform.rotation.y || p.transform.rotation.z)) || p.transform.quaternion) R.info.push(`${p.id}: rotated ${JSON.stringify(p.transform.rotation ?? p.transform.quaternion)} — measure_json.py ext() ignores rotation; the drawn box is the rotated one`);
  }

  // 2b · display mesh bbox must reach the same extremes as the exact box (display arcs put vertices at 0/90/180/270)
  for (const p of parts) {
    if (!curved(p)) continue;
    const exp = exactBox(p), mesh = viewBoxOf(p);
    let underShot = 0, field = '';
    for (let i = 0; i < 3; i++) {
      const dMin = exp.min[i] - mesh.min.getComponent(i), dMax = exp.max[i] - mesh.max.getComponent(i);
      if (dMin > underShot) { underShot = dMin; field = `display.min.${'xyz'[i]}`; }
      if (dMax > underShot) { underShot = dMax; field = `display.max.${'xyz'[i]}`; }
    }
    if (underShot > CURVE_TOL) bad('2 display extremes', { part: p.id, field, json: `${v3(exp.min)}–${v3(exp.max)}`, mc: `${v3([mesh.min.x, mesh.min.y, mesh.min.z])}–${v3([mesh.max.x, mesh.max.y, mesh.max.z])}`, delta: underShot.toFixed(3), side: 'maker-cad' });
    else check('2 display extremes', true);
  }


  // 3 · overall W/D/H: displayed vs parts, vs declared overall, parameters and title
  {
    const pts = parts.map((p) => exactBox(p));
    const X0 = Math.min(...pts.map((b) => b.min[0])), X1 = Math.max(...pts.map((b) => b.max[0])), Z0 = Math.min(...pts.map((b) => b.min[2])), Z1 = Math.max(...pts.map((b) => b.max[2]));
    const Y1 = Math.max(...pts.map((b) => b.max[1])), Y0 = Math.min(0, ...pts.map((b) => b.min[1]));
    const exp = { width: X1 - X0, depth: Z1 - Z0, height: Y1 - Y0 };
    // the dump's overall mm (3 dp) must equal the JSON truth to the µm — Gauge's +100 edit check compares at 3 dp
    for (const k of ['width', 'depth', 'height'] as const) { const g = dump.overall.mm[k]; if (Math.abs(g - exp[k]) > CURVE_TOL) bad('3 overall dump mm', { part: '(overall)', field: k, json: exp[k].toFixed(3), mc: g.toFixed(3), delta: (g - exp[k]).toFixed(3), side: 'maker-cad' }); else check('3 overall dump mm', true); }
    for (const k of ['width', 'depth', 'height'] as const) {
      const shown = dump.overall.mm[k];
      if (Math.abs(shown - exp[k]) > 1) bad('3 overall shown', { part: '(overall)', field: k, json: f1(exp[k]), mc: f1(shown), delta: f1(shown - exp[k]), side: 'maker-cad' }); else check('3 overall shown', true);
      const inTxt = dump.overall.in[k], inVal = parseIn(inTxt);
      if (Math.abs(inVal - exp[k] / MM_PER_IN) > 1 / 32 + 1e-9) bad('3 overall shown', { part: '(overall)', field: `${k} (in)`, json: `${(exp[k] / MM_PER_IN).toFixed(4)} in`, mc: inTxt, delta: `${(inVal - exp[k] / MM_PER_IN).toFixed(4)} in`, side: 'maker-cad' }); else check('3 overall shown', true);
      const dec = raw.overall?.[k];
      if (typeof dec === 'number') { if (Math.abs(dec - exp[k]) > 1) bad('3 overall = declared', { part: '(overall)', field: k, json: `declared ${f1(dec)}`, mc: `parts ${f1(exp[k])}`, delta: f1(exp[k] - dec), side: 'json', note: 'the parts span a different size than overall{} says' }); else check('3 overall = declared', true); }
      const pv = paramValue(piece, k) ?? paramValue(piece, `overall${k[0].toUpperCase()}${k.slice(1)}`);
      if (pv !== undefined) { if (Math.abs(pv - exp[k]) > 1) bad('3 overall = parameter', { part: '(overall)', field: `parameter ${k}`, json: f1(pv), mc: `parts ${f1(exp[k])}`, delta: f1(exp[k] - pv), side: 'json' }); else check('3 overall = parameter', true); }
    }
    const title = `${raw.piece?.name ?? ''} ${raw.piece?.title ?? ''}`;
    for (const m of title.matchAll(/(\d+(?:\.\d+)?)\s*(?:in|inch|inches|″|")\s+(wide|deep|high|tall)/gi)) {
      const k = ({ wide: 'width', deep: 'depth', high: 'height', tall: 'height' } as const)[m[2].toLowerCase() as 'wide'];
      const t = +m[1] * MM_PER_IN;
      if (Math.abs(t - exp[k]) > MM_PER_IN / 2) bad('3 overall = title', { part: '(title)', field: k, json: `“${m[0]}” = ${f1(t)} mm`, mc: `parts ${f1(exp[k])} (${fmtIn16(exp[k])})`, delta: f1(exp[k] - t), side: 'json' }); else check('3 overall = title', true);
    }
    for (const [prm, rx, how] of [['seatHeight', /cushion|seat(?!-rail)/i, 'top of the seat / cushion'], ['armHeight', /^arm|arm-(board|cap|rest|top)/i, 'top of the arms']] as const) {
      const v = paramValue(piece, prm); if (v === undefined) continue;
      const ps = parts.filter((p) => rx.test(p.id)); if (!ps.length) continue;
      const top = Math.max(...ps.map((p) => exactBox(p).max[1]));
      if (Math.abs(top - v) > 1) bad('3 heights = parameters', { part: ps.map((p) => p.id).join(' '), field: prm, json: f1(v), mc: `${how} ${f1(top)}`, delta: f1(top - v), side: 'json' }); else check('3 heights = parameters', true);
    }
    if (/taper/i.test(title) || /taper/i.test(JSON.stringify(raw.tcf?.construction ?? ''))) {
      const legs = parts.filter((p) => /^(leg|post)/i.test(p.id));
      if (legs.length && legs.every((p) => p.kind === 'box' || p.kind === 'cylinder')) bad('4 leg tapers', { part: legs.map((p) => p.id).join(' '), field: 'taper', json: 'title / construction says tapered', mc: `${legs[0].kind} parts, straight (no taper in the part data)`, delta: '', side: 'json' });
    }
  }

  // 4 · profiles: shape measured on the drawn mesh vs the shape; chord error; cylinders; declared edge profiles
  for (const p of parts) {
    if (p.kind === 'extrusion' && p.profile.shape) {
      const s = p.profile.shape, g = viewGeometry(p, { edges: false, pockets: false });
      const cap = capOutline(g); g.dispose();
      const ex = shapeExact(p.profile);
      if (ex) {
        // every boundary edge of the drawn cap (its vertices and its midpoint, where the chord error peaks) on the exact outline
        const loops = [tessellateExact(ex.outer, 2048), ...(ex.holes ?? []).map((h) => ('circle' in h ? Array.from({ length: 4096 }, (_, i) => [h.circle.cx + (h.circle.diameter / 2) * Math.cos((i / 4096) * 2 * Math.PI), h.circle.cy + (h.circle.diameter / 2) * Math.sin((i / 4096) * 2 * Math.PI)] as [number, number]) : tessellateExact(h, 2048)))];
        let dv = 0;
        for (const [a, b] of cap.edges) for (const q of [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number]]) dv = Math.max(dv, Math.min(...loops.map((l) => pointToLoop(q, l))));
        if (dv > TOL) bad('4 profile chord', { part: p.id, field: `${s.kind} outline`, json: 'exact shape', mc: `${cap.edges.length} boundary edges`, delta: f1(dv), side: 'maker-cad' }); else check('4 profile chord', true);
        R.info.push(`${p.id}: ${s.kind} drawn with ${cap.edges.length} boundary edges, max chord error ${dv.toFixed(3)} mm`);
      }
      const meas = measureShape(s, cap);
      for (const [k, jv, mv] of meas) { if (Math.abs(jv - mv) > TOL) bad('4 profile', { part: p.id, field: `${s.kind}.${k}`, json: f1(jv), mc: f1(mv), delta: f1(mv - jv), side: 'maker-cad' }); else check('4 profile', true); }
      const rs = rawParts.find((x) => x.id === p.id)?.profile?.shape;
      if (rs) for (const k of ['width', 'height', 'radius', 'rise', 'thickness'] as const) if (typeof rs[k] === 'number' && typeof s[k] === 'number' && Math.abs(rs[k] - s[k]) > TOL) bad('4 profile', { part: p.id, field: `shape.${k} literal`, json: f1(rs[k]), mc: `bound ${f1(s[k]!)}`, delta: f1(s[k]! - rs[k]), side: 'json' });
    }
    if (p.kind === 'cylinder') {
      const n = cylSegments(p.dimensions.diameter), sag = (p.dimensions.diameter / 2) * (1 - Math.cos(Math.PI / n));
      if (sag > TOL) bad('4 profile chord', { part: p.id, field: 'cylinder', json: `Ø${f1(p.dimensions.diameter)}`, mc: `${n} segments`, delta: f1(sag), side: 'maker-cad' }); else check('4 profile chord', true);
    }
    if (p.kind === 'extrusion' && p.edges?.length) {
      for (const e of p.edges) if (!extrusionEdgeCaps(p, e).length) bad('4 edge profiles', { part: p.id, field: `edge ${e.type} ${JSON.stringify(e.edges ?? 'all')}`, json: f1(e.radius ?? e.size ?? 0), mc: 'not drawn', delta: '', side: 'maker-cad' });
      for (const [field, jv, mv] of measureExtrusionEdges(p)) { if (Math.abs(jv - mv) > TOL) bad('4 edge profiles', { part: p.id, field, json: f1(jv), mc: f1(mv), delta: f1(mv - jv), side: 'maker-cad' }); else check('4 edge profiles', true); }
      // a profiled edge another part encloses can't be seen: the visible edge is that part's, and it declares none
      const M4 = partMatrix(p), d = p.dimensions.depth;
      // a point in a ring band's hole isn't inside the band (its box holds the hole too)
      const inHoleOf = (id: string, w: number[]) => {
        const o = parts.find((x) => x.id === id); if (!o || o.kind !== 'extrusion' || !o.profile.holes?.length) return false;
        const l = new THREE.Vector3(w[0], w[1], w[2]).applyMatrix4(partMatrix(o).clone().invert());
        return profileLoops(o).holes.some((h) => { let c = false; for (let i = 0, j = h.length - 1; i < h.length; j = i++) { const a = h[i], b = h[j]; if ((a.y > l.y) !== (b.y > l.y) && l.x < ((b.x - a.x) * (l.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; });
      };
      // at each profiled side's site (a band corner's ends and inner arc are seams, not visible edges)
      for (const { cap, name, u, at, size, type } of extrusionEdgeSites(p)) {
        const q = new THREE.Vector3(at[0] + u.x * 0.5, at[1] + u.y * 0.5, (cap * d) / 2 - cap * 0.5).applyMatrix4(M4).toArray();
        const cover = dump.parts.find((o) => o.id !== p.id && [0, 1, 2].every((i) => q[i] >= o.bbox.min[i] && q[i] <= o.bbox.max[i]) && !inHoleOf(o.id, q));
        if (cover) bad('4 edge profiles visible', { part: p.id, field: `edge ${type} ${name}`, json: `${f1(size)} on ${p.id}`, mc: `enclosed by ${cover.id} (no edge profile)`, delta: '', side: 'json', note: `the ${name} edge customers see is ${cover.id}'s square corner; declare the ${type} on ${cover.id}, or drop it from ${p.id}` });
        else check('4 edge profiles visible', true);
      }
      R.info.push(`${p.id}: extrusion edge profiles measured on the drawn mesh: ${measureExtrusionEdges(p).map(([f, , m]) => `${f} = ${m.toFixed(3)}`).join('; ')}`);
    }
    if (p.kind === 'box' && p.edges?.length) {
      if (!hasDrawnEdges(p)) { for (const e of p.edges) bad('4 edge profiles', { part: p.id, field: `edge ${e.type} ${JSON.stringify(e.edges ?? 'all')}`, json: f1(e.radius ?? e.size ?? 0), mc: 'not drawn', delta: '', side: 'maker-cad' }); continue; }
      for (const [field, jv, mv] of measureEdges(p)) { if (Math.abs(jv - mv) > TOL) bad('4 edge profiles', { part: p.id, field, json: f1(jv), mc: f1(mv), delta: f1(mv - jv), side: 'maker-cad' }); else check('4 edge profiles', true); }
    }
  }

  // 5 · slat families (count, pitch), overhangs / insets vs parameters
  {
    const fam = new Map<string, PartDef[]>();
    for (const p of parts) if (/slat|spindle|baluster/i.test(`${p.id} ${p.name}`)) { const k = p.id.replace(/-?\d+$/, ''); (fam.get(k) ?? fam.set(k, []).get(k)!).push(p); }
    for (const [k, ps] of fam) {
      const boxes = ps.map((p) => dById.get(p.id)!.bbox), ax = [0, 1, 2].reduce((a, b) => (spread(boxes, b) > spread(boxes, a) ? b : a), 0);
      const c = boxes.map((b) => b.center[ax]).sort((a, b) => a - b), pitch = c.slice(1).map((v, i) => v - c[i]);
      const uneven = pitch.length ? Math.max(...pitch) - Math.min(...pitch) : 0;
      R.info.push(`slats ${k}: ${ps.length} along ${'xyz'[ax]}, pitch ${pitch.length ? f1(pitch.reduce((s, v) => s + v, 0) / pitch.length) : '—'} mm${uneven > TOL ? ` (uneven by ${f1(uneven)})` : ''}`);
      const cnt = Object.entries(piece.parameters ?? {}).find(([n]) => new RegExp(`${k.replace(/s$/, '').replace(/[-_]/g, '.?')}.*count|count.*${k.replace(/s$/, '').replace(/[-_]/g, '.?')}`, 'i').test(n));
      if (cnt && typeof cnt[1].value === 'number') { if (cnt[1].value !== ps.length) bad('5 slats', { part: k, field: `count (${cnt[0]})`, json: String(cnt[1].value), mc: `${ps.length} parts`, delta: String(ps.length - cnt[1].value), side: 'json' }); else check('5 slats', true); }
      if (uneven > TOL) bad('5 slats', { part: k, field: 'pitch', json: 'even pitch', mc: pitch.map(f1).join(' / '), delta: f1(uneven), side: 'json', note: 'parts are placed this way in the JSON' }); else check('5 slats', true);
    }
    const legs = parts.filter((p) => /^(leg|post)/i.test(p.id)), top = parts.find((p) => /^top/i.test(p.id) || (p.group ?? '').toLowerCase() === 'top');
    if (legs.length && top) {
      const t = dById.get(top.id)!.bbox, L = legs.map((l) => dById.get(l.id)!.bbox);
      const ov = { left: Math.min(...L.map((b) => b.min[0])) - t.min[0], right: t.max[0] - Math.max(...L.map((b) => b.max[0])), front: t.max[2] - Math.max(...L.map((b) => b.max[2])), back: Math.min(...L.map((b) => b.min[2])) - t.min[2] };
      R.info.push(`top overhang over the legs (drawn): left ${f1(ov.left)}, right ${f1(ov.right)}, front ${f1(ov.front)}, back ${f1(ov.back)} mm`);
      const pv = paramValue(piece, 'overhang') ?? paramValue(piece, 'topOverhang');
      if (pv !== undefined) for (const [side, v] of Object.entries(ov)) { if (Math.abs(v - pv) > TOL) bad('5 overhang / insets', { part: top.id, field: `overhang ${side}`, json: `parameter ${f1(pv)}`, mc: `parts ${f1(v)}`, delta: f1(v - pv), side: 'json' }); else check('5 overhang / insets', true); }
    }
    const inset = paramValue(piece, 'legInset');
    if (inset !== undefined && legs.length) {
      const all = dump.overall.worldBox;
      for (const l of legs) { const b = dById.get(l.id)!.bbox, v = Math.min(b.min[0] - all.min[0], all.max[0] - b.max[0]); if (Math.abs(v - inset) > TOL && v > TOL) bad('5 overhang / insets', { part: l.id, field: 'legInset (x)', json: f1(inset), mc: f1(v), delta: f1(v - inset), side: 'json' }); else check('5 overhang / insets', true); }
    }
  }

  // 6 · materials (exact assignment) · 7 · category
  {
    const mats = new Map((raw.materials as Obj[] ?? []).map((m) => [m.id, m]));
    for (const p of rawParts) {
      const d = dById.get(p.id); if (!d) continue;
      const m = mats.get(p.materialId);
      const ok = d.materialId === (p.materialId ?? null) && (!m || (d.material?.kind === m.kind && (d.material?.species ?? null) === (m.species ?? null) && (!m.color || d.material?.hex === String(m.color).toLowerCase())));
      if (!ok) bad('6 materials', { part: p.id, field: 'material', json: `${p.materialId} ${m?.kind ?? ''} ${m?.species ?? ''} ${m?.color ?? ''}`, mc: `${d.materialId} ${d.material?.kind ?? ''} ${d.material?.species ?? ''} ${d.material?.hex ?? ''}`, delta: '', side: 'maker-cad' }); else check('6 materials', true);
      // the material it is drawn with: the look's kind fits the JSON material kind (copper → a metal look, not wood)
      const dr = d.drawn;
      if (m && dr && dr.matchesJson === false) bad('6 viewport material', { part: p.id, field: 'drawn look', json: `${p.materialId} (${m.kind})`, mc: `${dr.look} (${dr.kind})`, delta: '', side: 'maker-cad' });
      else if (m && dr && dr.matchesJson) check('6 viewport material', true);
    }
    const want = raw.tcf?.design?.piece ?? raw.piece?.category;
    if (want) { if (dump.category !== want && dump.pieceType !== want) bad('7 category', { part: '(piece)', field: 'category', json: want, mc: `${dump.category} / ${dump.pieceType}`, delta: '', side: 'maker-cad' }); else check('7 category', true); }
  }

  // 8 · cut list (a)–(d) on the rows the panel shows
  cutAudit(parts, piece, dump, raw, bad, check);

  // 9 · round trip, and a +100 width edit
  {
    const f = toImportFile(parts, piece, {}), r2 = readImport(JSON.stringify(f));
    // the whole file, unknown fields included, deep-equal to what came in
    const dd = deepDiff(raw, JSON.parse(JSON.stringify(f)));
    for (const [path, a, b] of dd.slice(0, 20)) bad('9 round trip JSON', { part: path.match(/^parts\[(\d+)\]/) ? String((raw.parts as Obj[])[+path.match(/^parts\[(\d+)\]/)![1]]?.id) : '—', field: path, json: JSON.stringify(a)?.slice(0, 60) ?? 'absent', mc: JSON.stringify(b)?.slice(0, 60) ?? 'absent', delta: typeof a === 'number' && typeof b === 'number' ? (b - a).toPrecision(3) : '', side: 'maker-cad' });
    if (dd.length > 20) bad('9 round trip JSON', { part: '—', field: `${dd.length - 20} more`, json: '', mc: '', delta: '', side: 'maker-cad' });
    if (!dd.length) check('9 round trip JSON', true);
    // and the bytes: key order, indent, line endings, trailing newline
    const bytes = serializeImportFile(f, piece);
    if (bytes !== text) { let i = 0; while (i < text.length && text[i] === bytes[i]) i++; const line = text.slice(0, i).split('\n').length; bad('9 round trip bytes', { part: '—', field: `byte ${i} (line ${line})`, json: JSON.stringify(text.slice(Math.max(0, i - 20), i + 20)), mc: JSON.stringify(bytes.slice(Math.max(0, i - 20), i + 20)), delta: `${bytes.length - text.length} bytes`, side: 'maker-cad' }); }
    else check('9 round trip bytes', true);
    if (!r2.ok) bad('9 round trip', { part: '—', field: 'export → import', json: '', mc: r2.errors.join('; '), delta: '', side: 'maker-cad' });
    else {
      const d2 = makeDump(r2.parts!, r2.piece!, dumpBoxOf, 'node'), m2 = new Map(d2.parts.map((p) => [p.id, p]));
      for (const a of dump.parts) {
        const b = m2.get(a.id);
        const dv = b ? Math.max(...[0, 1, 2].flatMap((i) => [Math.abs(a.bbox.min[i] - b.bbox.min[i]), Math.abs(a.bbox.max[i] - b.bbox.max[i])])) : Infinity;
        if (!b || dv > 1e-3 || a.materialId !== b.materialId || a.material?.hex !== b.material?.hex) bad('9 round trip', { part: a.id, field: !b ? 'missing' : dv > 1e-3 ? 'bbox' : 'material', json: 'before', mc: 'after export → import', delta: Number.isFinite(dv) ? dv.toFixed(3) : '', side: 'maker-cad' }); else check('9 round trip', true);
      }
      if (d2.partCount !== dump.partCount) bad('9 round trip', { part: '—', field: 'part count', json: String(dump.partCount), mc: String(d2.partCount), delta: '', side: 'maker-cad' });
      for (const [k, v] of Object.entries(piece.parameters ?? {})) { const w = r2.piece!.parameters[k]; if (!w || w.value !== v.value || w.expression !== v.expression) bad('9 round trip', { part: '(parameters)', field: k, json: JSON.stringify(v.value ?? v.expression), mc: JSON.stringify(w?.value ?? w?.expression), delta: '', side: 'maker-cad' }); else check('9 round trip', true); }
    }
    editAudit(sd, piece, dump, raw, bad, check, R);
  }
  return R;
}

// ——— geometry helpers ———
/**
 * JSON-derived truth, computed here independently of the dump's code (parts3d.exactPartBox): box corners, cylinder
 * end discs, and for a curved extrusion its profile.shape's exact loop densely sampled (4096 pieces an arc, an even
 * count so a symmetric arch's apex is a sample; sagitta ≤ 3e-6 mm on the qa-sofa crest rail) plus the stored outline.
 */
function exactBox(p: PartDef): { min: number[]; max: number[] } {
  const q = partQuaternion(p), t = p.transform.position, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const add = (v: THREE.Vector3) => { v.applyQuaternion(q); const a = [v.x + t.x, v.y + t.y, v.z + t.z]; for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], a[i]); max[i] = Math.max(max[i], a[i]); } };
  if (p.kind === 'box') { const { width: w, height: h, depth: d } = p.dimensions; for (const a of [-w / 2, w / 2]) for (const b of [-h / 2, h / 2]) for (const c of [-d / 2, d / 2]) add(new THREE.Vector3(a, b, c)); }
  else if (p.kind === 'cylinder') {
    // exact: the two end discs; along world axis i a disc of radius R with normal n spans ±R·√(1 − n_i²)
    const { diameter: D, length: L, axis = 'y' } = p.dimensions, R = D / 2;
    const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0).applyQuaternion(q);
    for (const s of [-1, 1]) { const c = [t.x + n.x * s * L / 2, t.y + n.y * s * L / 2, t.z + n.z * s * L / 2], nn = [n.x, n.y, n.z]; for (let i = 0; i < 3; i++) { const e = R * Math.sqrt(Math.max(0, 1 - nn[i] ** 2)); min[i] = Math.min(min[i], c[i] - e); max[i] = Math.max(max[i], c[i] + e); } }
  } else {
    const ex = shapeExact(p.profile), d = p.dimensions.depth;
    for (const [x, y] of [...p.profile.outer, ...(ex ? tessellateExact(ex.outer, 4096) : [])]) for (const z of [-d / 2, d / 2]) add(new THREE.Vector3(x, y, z));
  }
  return { min, max };
}
/** curved = an extrusion whose shape declares exact arcs; its bbox is held to µm, not the ±0.5 mm general tolerance */
const curved = (p: PartDef) => p.kind === 'extrusion' && !!p.profile.shape && !!shapeExact(p.profile);
const CURVE_TOL = 0.002;
function capOutline(g: THREE.BufferGeometry): { edges: [[number, number], [number, number]][]; all: [number, number][] } {
  const pos = g.getAttribute('position'); let zmax = -Infinity;
  for (let i = 0; i < pos.count; i++) zmax = Math.max(zmax, pos.getZ(i));
  const seen = new Map<string, [number, number]>();
  for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i) - zmax) < 1e-4) { const x = pos.getX(i), y = pos.getY(i); seen.set(`${x.toFixed(4)},${y.toFixed(4)}`, [x, y]); }
  const all = [...seen.values()];
  // boundary edges of the cap: edges of exactly one cap triangle
  const idx = g.getIndex(), tri = (k: number) => (idx ? idx.getX(k) : k), key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)}`;
  const count = new Map<string, number>(), ends = new Map<string, [[number, number], [number, number]]>();
  const n = idx ? idx.count : pos.count;
  for (let k = 0; k + 2 < n; k += 3) {
    const v = [tri(k), tri(k + 1), tri(k + 2)];
    if (!v.every((i) => Math.abs(pos.getZ(i) - zmax) < 1e-4)) continue;
    for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3], ka = key(a), kb = key(b); if (ka === kb) continue; const kk = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`; count.set(kk, (count.get(kk) ?? 0) + 1); ends.set(kk, [[pos.getX(a), pos.getY(a)], [pos.getX(b), pos.getY(b)]]); }
  }
  const edges = [...count].filter(([, c]) => c === 1).map(([k]) => ends.get(k)!);
  return { edges, all };
}
function measureShape(s: Obj, cap: { all: [number, number][] }): [string, number, number][] {
  const P = cap.all, xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), out: [string, number, number][] = [];
  if (s.kind === 'rect' || s.kind === 'rounded-rect') {
    out.push(['width', s.width, x1 - x0], ['height', s.height, y1 - y0]);
    const r = Math.max(0, Math.min(s.radius ?? 0, s.width / 2, s.height / 2));
    if (s.kind === 'rounded-rect') { const flat = Math.max(...P.filter((p) => Math.abs(p[1] - y1) < 1e-3).map((p) => p[0])); out.push(['radius', r, x1 - flat]); }
  } else if (s.kind === 'ring') {
    const cx = s.cx ?? 0, cy = s.cy ?? 0, rr = P.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
    out.push(['OD', s.width, 2 * Math.max(...rr)]);
    if (s.thickness) out.push(['ID', s.width - 2 * s.thickness, 2 * Math.min(...rr)]);
  } else if (s.kind === 'arc') {
    const ends = P.filter((p) => Math.abs(Math.abs(p[0]) - Math.max(Math.abs(x0), Math.abs(x1))) < 1e-3);
    out.push(['chord', s.width, x1 - x0], ['rise', s.rise ?? 0, y1 - Math.min(...ends.map((p) => p[1]))]);
    const ch = s.width, rise = s.rise ?? 0; if (rise > 0) { const Rj = ch * ch / (8 * rise) + rise / 2, rm = (x1 - x0), hm = y1 - Math.min(...ends.map((p) => p[1])); out.push(['radius', Rj, rm * rm / (8 * hm) + hm / 2]); }
  } else if (s.kind === 'top-rounded') {
    out.push(['width', s.width, x1 - x0], ['height', s.height, y1 - y0]);
    const shoulder = Math.max(...P.filter((p) => Math.abs(p[0] - x1) < 1e-3).map((p) => p[1]));
    if (s.rise) out.push(['rise', s.rise, y1 - shoulder]);
  }
  return out;
}
/** every leaf where two JSON values differ (path, before, after) */
function deepDiff(a: unknown, b: unknown, path = '', out: [string, unknown, unknown][] = []): [string, unknown, unknown][] {
  const obj = (x: unknown) => !!x && typeof x === 'object';
  if (Array.isArray(a) && Array.isArray(b)) { for (let i = 0; i < Math.max(a.length, b.length); i++) deepDiff(a[i], b[i], `${path}[${i}]`, out); return out; }
  if (obj(a) && obj(b) && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a as Obj), ...Object.keys(b as Obj)])) deepDiff((a as Obj)[k], (b as Obj)[k], path ? `${path}.${k}` : k, out);
    return out;
  }
  if (a !== b) out.push([path || '(root)', a, b]);
  return out;
}
function measureExtrusionEdges(p: Extract<PartDef, { kind: 'extrusion' }>): [string, number, number][] {
  return measureExtrusionEdgesOn(p, viewGeometry(p, { pockets: false, edges: true }));
}
/** declared box edge profiles, measured on the drawn mesh: on face b the extreme c coordinate is (half c − size) */
function measureEdges(p: Extract<PartDef, { kind: 'box' }>): [string, number, number][] {
  const g = viewGeometry(p, { pockets: false, edges: true }), pos = g.getAttribute('position'), h = [p.dimensions.width / 2, p.dimensions.height / 2, p.dimensions.depth / 2];
  const out: [string, number, number][] = [];
  const FACES: Record<string, [number, number]> = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1] };
  for (const e of p.edges ?? []) {
    const size = e.radius ?? e.size ?? 0; if (!(size > 0)) continue;
    const list = (Array.isArray(e.edges) ? e.edges : [e.edges ?? 'all']).flatMap((s) => String(s).split(/\s*,\s*/));
    for (const name of list) {
      const toks = name.split('-').filter((t) => t in FACES);
      const pairs: [[number, number], [number, number]][] = [];
      if (toks.length === 2) pairs.push([FACES[toks[0]], FACES[toks[1]]]);
      else if (toks.length === 1) { const [a] = FACES[toks[0]]; for (const [k, f] of Object.entries(FACES)) if (f[0] !== a) { void k; pairs.push([FACES[toks[0]], f]); } }
      for (const [[b, sb], [c, sc]] of pairs) {
        let ext = -Infinity;
        for (let i = 0; i < pos.count; i++) { const v = [pos.getX(i), pos.getY(i), pos.getZ(i)]; if (Math.abs(v[b] - sb * h[b]) < 1e-3) ext = Math.max(ext, sc * v[c]); }
        out.push([`edge ${e.type} ${name} (${'xyz'[b]}${sb > 0 ? '+' : '-'} face, ${'xyz'[c]}${sc > 0 ? '+' : '-'})`, size, h[c] - ext]);
      }
    }
  }
  g.dispose();
  return out;
}
function pointToLoop(p: number[], Q: number[][]): number {
  let best = Infinity;
  for (let i = 0; i < Q.length; i++) { const q0 = Q[i], q1 = Q[(i + 1) % Q.length], dx = q1[0] - q0[0], dy = q1[1] - q0[1], L = dx * dx + dy * dy; const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - q0[0]) * dx + (p[1] - q0[1]) * dy) / L)) : 0; best = Math.min(best, Math.hypot(p[0] - q0[0] - t * dx, p[1] - q0[1] - t * dy)); }
  return best;
}
const spread = (b: { center: number[] }[], ax: number) => Math.max(...b.map((x) => x.center[ax])) - Math.min(...b.map((x) => x.center[ax]));
function getPath(o: Obj, path: string): unknown { return path.split('.').reduce((a: any, k) => (a == null ? a : a[k]), o); }
function paramValue(piece: PieceState, name: string): number | undefined { const p = piece.parameters?.[name] as Obj | undefined; return typeof p?.value === 'number' ? p.value : typeof p?.resolved === 'number' ? p.resolved : undefined; }
function parseIn(t: string): number { const m = /^(-)?(?:(\d+)\s)?(?:(\d+)\/(\d+)|(\d+))″$/.exec(t.trim()); if (!m) return NaN; const v = (m[2] ? +m[2] : 0) + (m[3] ? +m[3] / +m[4] : m[5] ? +m[5] : 0); return m[1] ? -v : v; }
function sorted3(p: PartDef): number[] { const d = p.kind === 'box' ? [p.dimensions.width, p.dimensions.height, p.dimensions.depth] : p.kind === 'cylinder' ? [p.dimensions.length, p.dimensions.diameter, p.dimensions.diameter] : (() => { const xs = p.profile.outer.map((q) => q[0]), ys = p.profile.outer.map((q) => q[1]); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), p.dimensions.depth]; })(); return d.sort((a, b) => b - a); }

// ——— 8 · cut list ———
function cutAudit(parts: PartDef[], piece: PieceState, dump: MakerCadDump, raw: Obj, bad: (k: string, m: Mismatch) => void, check: (k: string, ok: boolean) => boolean) {
  const rows = dump.cutRows, fromSrc = rows.some((r) => r.source === 'source'), side: Side = fromSrc ? 'json' : 'maker-cad';
  const mats = new Map((piece.materials ?? []).map((m) => [m.id, m]));
  const uph = (id: string | undefined) => mats.get(id ?? '')?.kind === 'upholstery';
  // a drawn tenon end (tcf.parts[id].tenonEndOf) is a rail's tenon stock: no row of its own (Bench r5)
  const tparts0 = raw.tcf?.parts ?? {};
  const tenonEnd = (p: PartDef) => !!(tparts0[p.id]?.tenonEndOf ?? (p as PartDef & { ext?: { tenonEndOf?: string } }).ext?.tenonEndOf);
  const counted = parts.filter((p) => !p.locked && !tenonEnd(p));
  // (a) Σqty = part count
  const q = rows.reduce((s, r) => s + r.qty, 0);
  if (q !== counted.length) bad('8a Σqty = parts', { part: '(cut list)', field: 'Σ qty', json: `${counted.length} parts`, mc: `${q} pieces in ${rows.length} rows`, delta: String(q - counted.length), side, note: fromSrc ? 'Bench rows (shown as given)' : undefined }); else check('8a Σqty = parts', true);
  // (b) each part in exactly one row
  for (const p of counted) {
    const hit = rows.filter((r) => r.parts.includes(p.id));
    if (hit.length !== 1) bad('8b one row per part', { part: p.id, field: 'rows', json: '1', mc: hit.length ? hit.map((r) => r.id).join(', ') : 'none', delta: String(hit.length - 1), side }); else check('8b one row per part', true);
    if (dump.partToCutRow[p.id] !== (hit.length ? hit.map((r) => r.id).join(' + ') : null)) bad('8b one row per part', { part: p.id, field: 'partToCutRow', json: hit.map((r) => r.id).join(' + '), mc: String(dump.partToCutRow[p.id]), delta: '', side: 'maker-cad' });
  }
  const byId = new Map(parts.map((p) => [p.id, p]));
  const tparts = raw.tcf?.parts ?? {};
  // a part's length with the drawn tenon ends in line with it (in its cross-section, beyond its ends, within 60 mm)
  const boxOf = (id: string) => dump.parts.find((q) => q.id === id)?.bbox;
  const ends = parts.filter(tenonEnd).map((p) => boxOf(p.id)).filter((b): b is NonNullable<typeof b> => !!b);
  const withDrawnTenons = (id: string): number | null => {
    const B = boxOf(id); if (!B || !ends.length) return null;
    const ax = [0, 1, 2].reduce((a, i) => (B.size[i] > B.size[a] ? i : a), 0), oth = [0, 1, 2].filter((i) => i !== ax);
    let lo = B.min[ax], hi = B.max[ax], hit = false;
    for (const T of ends) {
      if (!oth.every((i) => T.min[i] >= B.min[i] - 0.5 && T.max[i] <= B.max[i] + 0.5)) continue;
      if (T.min[ax] >= B.max[ax] - 0.5 && T.min[ax] - B.max[ax] <= 60) { hi = Math.max(hi, T.max[ax]); hit = true; }
      else if (T.max[ax] <= B.min[ax] + 0.5 && B.min[ax] - T.max[ax] <= 60) { lo = Math.min(lo, T.min[ax]); hit = true; }
    }
    return hit ? hi - lo : null;
  };
  for (const r of rows) {
    const ps = r.parts.map((id) => byId.get(id)).filter((p): p is PartDef => !!p);
    if (r.qty !== r.parts.length) bad('8a Σqty = parts', { part: r.id, field: 'qty vs parts[]', json: `${r.parts.length} part ids`, mc: `qty ${r.qty}`, delta: String(r.qty - r.parts.length), side });
    if (ps.length < 1) continue;
    // (c) a row groups only identical parts
    const sig = (p: PartDef) => JSON.stringify({ d: sorted3(p).map((v) => Math.round(v * 2) / 2), m: p.materialId, s: p.kind === 'extrusion' ? p.profile.shape ?? null : p.kind, e: p.edges ?? null, j: (p.joinery ?? []).map((j) => j.type).sort(), g: tparts[p.id]?.grain ?? null });
    const sigs = new Set(ps.map(sig));
    const mirrored = /\bL\b.*\bR\b|mirror|left.*right|pair/i.test(r.label);
    if (sigs.size > 1 && !mirrored) bad('8c identical parts per row', { part: r.id, field: 'grouping', json: r.parts.join(' '), mc: `${sigs.size} different part signatures (size / material / profile / edges / joinery / grain)`, delta: '', side, note: r.label });
    else check('8c identical parts per row', true);
    // (e) r5: the cut length = the length between the shoulders + the tenon allowance
    if (r.mm && r.shoulderMm !== undefined && r.tenonAllowanceMm !== undefined) {
      const dl = Math.abs(r.mm.length - (r.shoulderMm + r.tenonAllowanceMm));
      if (dl > 0.5) bad('8e cut length = shoulder + tenons', { part: r.id, field: 'lengthMm', json: `shoulder ${f1(r.shoulderMm)} + tenons ${f1(r.tenonAllowanceMm)}`, mc: `cut length ${f1(r.mm.length)}`, delta: f1(dl), side: 'json' });
      else check('8e cut length = shoulder + tenons', true);
    }
    // (d) row dims (mm + in) = every covered part's L × W × T; the length is matched to the row's shoulder length when it
    // has one (Bench r5: lengthMm includes the tenons), else to the part plus its drawn tenon ends
    if (r.mm && !uph(r.materialId)) {
      const rd = [r.mm.length, r.mm.width, r.mm.thickness];
      for (const p of ps) {
        const pd = sorted3(p), ext = r.shoulderMm === undefined ? withDrawnTenons(p.id) : null;
        const want = r.shoulderMm !== undefined ? [r.shoulderMm, rd[1], rd[2]] : rd;
        const dv0 = Math.max(...want.map((v, i) => Math.abs(v - pd[i]))), dvT = ext !== null ? Math.max(Math.abs(rd[0] - ext), ...[1, 2].map((i) => Math.abs(rd[i] - pd[i]))) : Infinity;
        const dv = Math.min(dv0, dvT);
        if (dv > TOL) bad('8d row dims = parts', { part: `${r.id} ← ${p.id}`, field: 'L × W × T', json: `part ${pd.map(f1).join(' × ')}${ext !== null ? ` (with drawn tenons ${f1(ext)})` : ''}`, mc: `row ${rd.map(f1).join(' × ')}${r.shoulderMm !== undefined ? ` (shoulder ${f1(r.shoulderMm)})` : ''}`, delta: f1(dv), side, note: fromSrc ? (r.shoulderMm === undefined ? 'Bench row without shoulderLengthMm (tenon-inclusive length?)' : 'Bench row') : undefined });
        else check('8d row dims = parts', true);
      }
      const it = [r.in!.length, r.in!.width, r.in!.thickness].map(parseIn);
      if (it.some((v, i) => Math.abs(v - rd[i] / MM_PER_IN) > 1 / 32 + 1e-9)) bad('8d row dims = parts', { part: r.id, field: 'inches', json: rd.map((v) => (v / MM_PER_IN).toFixed(3)).join(' × '), mc: [r.in!.length, r.in!.width, r.in!.thickness].join(' × '), delta: '', side: 'maker-cad' }); else check('8d row dims = parts', true);
    }
  }
}

// ——— 9b · one edit: +100 on the width parameter ———
function editAudit(sd: SketchDoc, piece: PieceState, dump: MakerCadDump, raw: Obj, bad: (k: string, m: Mismatch) => void, check: (k: string, ok: boolean) => boolean, R: Result) {
  const W = dump.overall.mm.width;
  const cand = Object.entries(piece.parameters ?? {}).filter(([, v]) => typeof v.value === 'number' && v.expression === undefined);
  const name = (cand.find(([k]) => k === 'width') ?? cand.find(([k]) => /^(overall)?width$/i.test(k)) ?? cand.find(([, v]) => Math.abs((v.value as number) - W) < 1))?.[0];
  if (!name) { R.info.push('edit: no width parameter (skipped)'); return; }
  const before = new Map(dump.parts.map((p) => [p.id, p.bbox]));
  const err = sd.setParameter(name, (piece.parameters[name].value as number) + 100);
  if (err) { R.info.push(`edit: ${name} +100 refused: ${err}`); return; }
  const parts = (sd.state.parts ?? []) as PartDef[], p2 = sd.state.piece as PieceState;
  const typed = (piece.parameters[name].value as number) + 100, stored = p2.parameters[name].value as number;
  if (stored !== typed) bad('9 edit: typed value exact', { part: '(parameters)', field: name, json: f1(typed), mc: f1(stored), delta: f1(stored - typed), side: 'maker-cad', note: 'typed / spinner values must not snap to the step grid' }); else check('9 edit: typed value exact', true);
  const d2 = makeDump(parts, p2, dumpBoxOf, 'node');
  // expected: parts with a bind that (transitively) uses the parameter
  const deps = new Set([name]); let grew = true;
  while (grew) { grew = false; for (const [k, v] of Object.entries(p2.parameters ?? {})) if (!deps.has(k) && typeof v.expression === 'string' && [...deps].some((d) => new RegExp(`\\b${d}\\b`).test(v.expression!))) { deps.add(k); grew = true; } }
  const rawB = new Map((raw.parts as Obj[]).map((p) => [p.id, p.bind as Record<string, string> | undefined]));
  const driven = new Set([...rawB].filter(([, b]) => b && Object.values(b).some((ex) => [...deps].some((d) => new RegExp(`\\b${d}\\b`).test(ex)))).map(([id]) => id));
  const changed = d2.parts.filter((p) => { const b = before.get(p.id); return !b || [0, 1, 2].some((i) => Math.abs(b.min[i] - p.bbox.min[i]) > 1e-3 || Math.abs(b.max[i] - p.bbox.max[i]) > 1e-3); }).map((p) => p.id);
  for (const id of changed) { if (!driven.has(id)) bad('9 edit: only driven parts change', { part: id, field: `${name} +100`, json: 'not bound to it', mc: 'changed', delta: '', side: 'maker-cad' }); else check('9 edit: only driven parts change', true); }
  R.info.push(`edit ${name} +100: ${changed.length} parts changed (${driven.size} bound to it); overall width ${f1(W)} → ${f1(d2.overall.mm.width)}`);
  if (Math.abs(d2.overall.mm.width - W - 100) > TOL) bad('9 edit: overall follows', { part: '(overall)', field: `width after ${name} +100`, json: f1(W + 100), mc: f1(d2.overall.mm.width), delta: f1(d2.overall.mm.width - W - 100), side: 'json', note: 'the binds don\'t move every part that sets the width' }); else check('9 edit: overall follows', true);
  // export ↔ panel ↔ meshes after the edit
  const ex = toImportFile(parts, p2, {}) as Obj, panel: CutListEntry[] = cutListOf(parts as never, p2.ext, p2.materials);
  const exRows = (ex.tcf?.manufacturing?.cutList ?? []) as Obj[];
  for (const r of panel) {
    if (!r.sourceId || !r.finished) continue;
    const e = exRows.find((x) => x.id === r.sourceId)?.finished; if (!e) continue;
    const dv = Math.max(Math.abs(e.lengthMm - r.finished.length), Math.abs(e.widthMm - r.finished.width), Math.abs(e.thicknessMm - r.finished.thickness));
    if (dv > 1e-6) bad('9 edit: export = panel', { part: r.sourceId, field: 'finished', json: `export ${e.lengthMm} × ${e.widthMm} × ${e.thicknessMm}`, mc: `panel ${r.finished.length} × ${r.finished.width} × ${r.finished.thickness}`, delta: f1(dv), side: 'maker-cad' }); else check('9 edit: export = panel', true);
  }
  const ex1 = ex.parts as Obj[];
  for (const p of parts) { const e = ex1.find((x) => x.id === p.id); if (!e) { bad('9 edit: export = meshes', { part: p.id, field: 'exported', json: '', mc: 'missing', delta: '', side: 'maker-cad' }); continue; } const ok = JSON.stringify(e.dimensions) === JSON.stringify(p.dimensions) && JSON.stringify(e.transform.position) === JSON.stringify(p.transform.position); if (!ok) bad('9 edit: export = meshes', { part: p.id, field: 'dims / position', json: JSON.stringify([e.dimensions, e.transform.position]), mc: JSON.stringify([p.dimensions, p.transform.position]), delta: '', side: 'maker-cad' }); else check('9 edit: export = meshes', true); }
}

const FIX_LOG = [
  '00:09 · adaptive tessellation: rings, arcs, top-rounded and rounded-rect corners, cylinders and fillets (src/tess.ts arcSegments), chord error ≤ 0.2 mm (was a fixed 64 / 32 / 8 segments; a Ø1200 ring had 0.72 mm error).',
  '00:09 · declared edge profiles drawn exactly in the viewport (box chamfers, roundovers and breaks on the named edges; cylinder end chamfers) by CSG. They used to be “attributes (not rendered)”. The generic 4 mm / 20 mm looks round-over is off by default (?bevel=look restores it), so undeclared edges are sharp as the JSON says. This also removes the cream deck strip under the r2 cushion.',
  '01:17 · round 4: extrusion cap-edge profiles (roundover / chamfer on named top / bottom edges) drawn as real geometry (parts3d extrusionWithEdges) and measured here (inset and drop on every named side); rb1 top 3 mm roundover = 3.000 / 3.000.',
  '01:17 · round 4: export passes unknown top-level fields (axes, …) through verbatim and writes unedited parts, piece header and overall back as they came in (inline outer / holes byte-exact); only edited parts are regenerated. The round-trip check is a deep-equal of the whole JSON.',
  '01:17 · round 4: typed values and spinner / arrow increments apply exactly (2438 + 100 = 2538); nothing snaps to parameterMeta.step (the snap option is dormant: no control uses it). Checked here (9 edit: typed value exact; overall within 0.5 mm) and in scripts/test-param-exact.ts.',
  '01:33 · real tab: the viewport mesh of the rb1 top is the CSG build with the 3 mm roundover (snap meta.drawn, measured on the scene geometry: inset 3.000 / drop 3.000 on all four sides). It is enclosed by the 3 mm top bands (full 51 mm height, no edge profile), so the edge customers see is square: JSON-side, “4 edge profiles visible”.',
  '01:33 · each tab keeps its own document (sessionStorage autosave; the shared localStorage copy is read only by a fresh tab). A reload of the snapshot tab used to restore whichever tab wrote last. Snapshot --import always loads (no “same path” skip), checks the path exists and sends files outside the root inline.',
  '01:50 · round 5: an edit recomputes each board-feet BOM line from its own rows (fromCutList / slot), not the cut list total into every line; revision createdAt is UTC with Z; parameter fields show the stored precision (≤ 3 decimals) and Enter on the shown text changes nothing; the export keeps the source key order, indent, EOL and trailing newline (9 round trip bytes); viewport material kind = JSON material kind (6 viewport material).',
  '00:09 · npm run dump -- <file> (src/dimDump.ts), with partToCutRow; overall W × D × H in the piece panel in mm and in to 1/16. About 00:20 · window.__makerCadDump() in the page.',
  'About 00:20 · ortho presets (checked with a real-tab front ortho snap, media-dev/snaps/r2-front-ortho.png): Front / Side / Top ortho commands, the Ortho / perspective toggle, and ?view=front|side|top&ortho=1 (fitted to the model\'s box along the axis).',
  '00:36 · inline outlines are checked against profile.shape by geometry (symmetric Hausdorff ≤ 0.5 mm), not point counts. The shape is the source of truth. docs/import-format.md § Tessellation.',
  '00:45 · inspector sizes and measure readings show inches (to 1/16) next to mm.',
  '03:01 · round 7: one shared length field (src/lengthField.ts) for the parameter panel, inspector, sketch properties, dimension box, tool options and toolbar depth: stored precision (≤ 3 dp mm / 4 in), the unit it shows remembered, open boxes redrawn on a unit switch, Enter on the shown text a no-op, a typed value equal to the stored one redrawn canonically; parameter min / max enforced (nothing stored, range shown).',
  '03:07 · copper identity: warm metals with a dark slot hex (rb1 brown-patina copper) get a stronger studio reflection in the default view; waxed aged-copper roughness 0.32; patina isotropic and lower contrast (no grain streaks).',
  'Bench r5: cutList[].shoulderLengthMm / tenonAllowanceMm read, shown, carried by edits and audited (8d matches the part to the shoulder length, 8e checks cut = shoulder + tenons); tcf.parts[id].tenonEndOf parts have no row (8a / 8b); wrapped edges: a quarter-ring band corner eases its outer arc only (inner arc flush, ends butt the strips); the covered-edge check skips points in a ring band\'s hole.',
  '15:46 request · Gauge r18: camera near / far follow the scene bounds before every render (src/clipPlanes.ts): perspective far = the bounds\' far side + margin, near = their near side − margin, floored at far / 20000 and 2 % of the target distance; ortho encloses the bounds. The fixed 5 … 8000 mm frustum dropped 36 of the r17 bed\'s 117 parts (head stile at 8.16 m) from Gauge\'s fitted camera. scripts/test-clip-planes.mts.',
  '16:26 request · Gauge r18b: near never passes the nearest geometry in view (a lower bound over the part boxes that do not hold the eye); for precision it wants ≥ 5 mm, ≥ far / 1000 and ≥ 2 % of the target distance, capped by that geometry (0.9 × its distance); hard floor 1 mm. Gauge\'s poses: rb1 eye inside (target 1 mm ahead) near 460 (was 0.09), bed 160 mm from the foot with the target 40 m behind near 194 (was 800). Buried part edge lines (inside another part\'s solid) are not drawn: the rb1 sleeve-corner dots. scripts/test-clip-planes.mts, test-buried-edges.mts, clip-regress.mts (real tab).',
];
const HOOKS = [
  '`window.__makerCadDump()` (read-only): `{ schema, source, title, category, pieceType, partCount, parts[{ id, name, kind, bbox{min,max,size,center}, rotationDeg, quaternion, materialId, material{name,kind,species,finish,vendor,hex,look}, cutRow }], overall{ mm, in, text, worldBox }, cutRows[{ id, label, qty, parts, mm, in }], partToCutRow }`. Boxes come from the live meshes (instance matrices included).',
  '`npm run dump -- <file> [--out f.json]`: the same object from node (reader + SketchDoc + parts3d.viewGeometry, the viewport\'s builder).',
  'Ortho: `http://127.0.0.1:5173/?import=<url>&view=front&ortho=1` (also `side`, `top`). Commands: Front ortho, Side ortho, Top ortho, Ortho / perspective.',
  '`npm run snap -- --import <file> --eye x,y,z --target x,y,z --fov deg`: a real-tab snap from an explicit (fitted) camera; meta.camera carries near / far.',
  'measure_json.py `ext()` ignores part rotation. For rotated parts (the r2 sofa\'s back is raked −11°), compare with the rotated box from the dump.',
];
// ——— runner ———
const FIXTURES = ['scripts/fixtures/design-json/cutlist-live/lounge-mission-walnut.tcf.json', 'scripts/fixtures/design-json/bench-1b2/coffee-table-rounded-stone.shape.tcf.json', 'scripts/fixtures/design-json/bench-1b2/dining-table-stone.tcf.json', 'docs/examples/profile-shape-1.2.json',
  // Bench r5 (shoulder lengths, drawn tenon ends, the rounded ring band)
  'scripts/fixtures/design-json/dining-table-stone.shape.tcf.json', 'scripts/fixtures/design-json/bench-r5/dining-chair.tcf.json', 'scripts/fixtures/design-json/bench-r5/coffee-table-rounded-stone.shape.tcf.json', 'scripts/fixtures/design-json/bench-r5/qa-rb1-r5.tcf.json',
  'scripts/fixtures/design-json/gauge-r10/rb1-table-metal-throughout.tcf.json', 'scripts/fixtures/design-json/gauge-r10/rb1-table-metal-throughout.shape-off.tcf.json',
  // Gauge r11: the qa-sofa sofa with the arched crest rail (apex must be exact: 102 tall, overall 732.594)
  'scripts/fixtures/design-json/gauge-r11/qa-sofa-crest-arch.tcf.json',
  // Gauge r18: Bench's r17 bed (the far-plane repro) and the qa-rb1 re-export with vendor shop copper bar
  'scripts/fixtures/design-json/gauge-r18/qa-bed.tcf.json', 'scripts/fixtures/design-json/gauge-r18/qa-rb1-table.tcf.json'];
const QA: [string, string][] = [
  ['qa-sofa (fresh)', 'media-dev/qa/qa-sofa.tcf.json'], ['sofa qa-sofa (Gauge r4 copy: arched crest rail)', 'scripts/fixtures/design-json/gauge-r11/qa-sofa-crest-arch.tcf.json'], ['sofa r2 (image-to-cad, 38 parts)', 'media-dev/qa/sofa-r2.tcf.json'],
  ['rb1 metal-throughout table', 'media-dev/qa/table-metal-throughout.tcf.json'], ['cherry-copper dresser', 'media-dev/qa/dresser-cherry-copper.tcf.json'],
  ['example-1b-coffee-rounded', 'media-dev/qa/example-1b-coffee-rounded.tcf.json'], ['qa-bed-walnut (live)', 'media-dev/qa/qa-bed-walnut-live.tcf.json'],
  ['qa-rb1-table (live)', 'media-dev/qa/qa-rb1-table-live.tcf.json'], ['qa-rb1-table (Bench re-export: shop copper bar)', 'scripts/fixtures/design-json/gauge-r18/qa-rb1-table.tcf.json'], ['qa-bed (Bench r17, the far-plane repro)', 'scripts/fixtures/design-json/gauge-r18/qa-bed.tcf.json'], ['example-1b-chair', 'media-dev/qa/example-1b-chair.tcf.json'],
  ['example-1b-table-stone', 'media-dev/qa/example-1b-table-stone.tcf.json'], ['example-1b-table-stone-accent', 'media-dev/qa/example-1b-table-stone-accent.tcf.json'],
];
const args = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('dim-audit.mts')) {
  await initCSGNode();
  const qa = args.includes('--qa'), files = args.filter((a) => !a.startsWith('--'));
  const list: [string, string][] = files.length ? files.map((f) => [basename(f), f]) : qa ? QA : FIXTURES.map((f) => [basename(f), f]);
  const results: Result[] = [];
  for (const [n, f] of list) { if (!existsSync(f)) { console.log(`skip ${n}: ${f} missing`); continue; } results.push(await auditFile(resolve(f), n)); }
  let mcBad = 0;
  for (const r of results) {
    const mc = r.mm.filter((m) => m.side === 'maker-cad').length, js = r.mm.length - mc; mcBad += mc;
    console.log(`${mc ? 'FAIL' : 'ok  '} ${r.name}: ${r.parts} parts · ${Object.values(r.checks).reduce((s, c) => s + c.n, 0)} checks · Maker CAD-side ${mc} · JSON-side ${js}`);
    if (!qa) for (const m of r.mm.filter((x) => x.side === 'maker-cad').slice(0, 20)) console.log(`     ${m.part} ${m.field}: json ${m.json} · maker-cad ${m.mc} · Δ ${m.delta}`);
  }
  if (qa) { writeFileSync('docs/dim-audit.md', report(results)); console.log('wrote docs/dim-audit.md'); }
  console.log(`dim-audit: ${results.length} pieces, ${mcBad} Maker CAD-side mismatches`);
  if (!qa && mcBad) process.exit(1);
}

function report(rs: Result[]): string {
  const now = new Date(), stamp = `${now.toLocaleString('en-US', { timeZone: 'America/Denver', dateStyle: 'medium', timeStyle: 'short' })} MDT`;
  const L: string[] = [`# Dimensional audit (Gauge's specs 1–9)`, '', `Generated ${stamp} by \`npm run dim:audit\` (scripts/dim-audit.mts). The pieces are imported through the real reader and SketchDoc. Each one is dumped as \`window.__makerCadDump()\` and \`npm run dump\` do (bboxes from the exact analytic geometry, \`parts3d.exactPartBox\`), then compared with truth computed here from the JSON after its bindings (box corners, cylinder discs, curved profiles sampled densely from their exact arcs). The display meshes (\`parts3d.viewGeometry\`) must also reach every exact extreme. Tolerances: ±0.5 mm and ±0.1°; curved parts' bboxes and the dump's overall mm to ±0.002 mm. Overall shown to 1 mm and 1/16 in.`, '', '**Side:** *maker-cad* means Maker CAD draws or shows something other than the JSON. *json* means the JSON is internally inconsistent; forward those to Bench.', '', '| piece | parts | checks | Maker CAD-side | JSON-side | result |', '|---|---|---|---|---|---|'];
  for (const r of rs) { const mc = r.mm.filter((m) => m.side === 'maker-cad').length; L.push(`| ${r.name} | ${r.parts} | ${Object.values(r.checks).reduce((s, c) => s + c.n, 0)} | ${mc} | ${r.mm.length - mc} | ${mc ? 'FAIL' : 'PASS (Maker CAD)'} |`); }
  L.push('', '## Fix log (live on the dev server at 127.0.0.1:5173, times MDT)', '', ...FIX_LOG.map((f) => `- ${f}`));
  L.push('', '## Hooks for Gauge', '', ...HOOKS.map((f) => `- ${f}`));
  for (const r of rs) {
    L.push('', `## ${r.name}`, '', `\`${r.file}\``, '', '| spec | checks | mismatches |', '|---|---|---|');
    for (const [k, c] of Object.entries(r.checks)) L.push(`| ${k} | ${c.n} | ${c.bad} |`);
    if (r.mm.length) { L.push('', '| part | field | JSON | Maker CAD | Δ | side | note |', '|---|---|---|---|---|---|---|'); for (const m of r.mm) L.push(`| ${m.part} | ${m.field} | ${m.json.replace(/\|/g, '/')} | ${m.mc.replace(/\|/g, '/')} | ${m.delta} | ${m.side} | ${(m.note ?? '').replace(/\|/g, '/')} |`); }
    if (r.info.length) L.push('', ...r.info.map((i) => `- ${i}`));
  }
  return L.join('\n') + '\n';
}

/**
 * ISO 10303-21 (STEP) AP214 writer: one MANIFOLD_SOLID_BREP per body, built from the body's watertight triangle
 * mesh. Coplanar, edge-connected triangles are merged into one planar ADVANCED_FACE (outer bound + inner bounds),
 * so a box is 6 faces and a plate with holes is 2 caps + its side walls. Curved surfaces stay faceted (a cylinder
 * becomes N planar strips). Every face edge is a shared EDGE_CURVE on a LINE, used once in each direction.
 * Units: mm. Also: a small parser used to read files back for validation.
 */
import type { IndexedMesh } from './csg';

export interface StepSolid { name: string; mesh: IndexedMesh }

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dt = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function real(v: number): string {
  if (Object.is(v, -0) || Math.abs(v) < 1e-9) return '0.';
  const s = Number(v.toFixed(6)).toString();
  if (/e/i.test(s)) return Number(v).toExponential(6).replace(/e/i, 'E').replace(/^(-?\d+)E/, '$1.E');
  return s.includes('.') ? s : s + '.';
}
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]/g, '_');

export interface MergedFace { normal: V3; loops: number[][] /* vertex ids; [0] = outer */ }

/** Merge coplanar, edge-adjacent triangles into faces and trace their boundary loops. */
export function mergeFaces(mesh: IndexedMesh, tol = 1e-3): MergedFace[] {
  const P = mesh.positions, I = mesh.indices;
  const vp = (i: number): V3 => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const nt = I.length / 3;
  const tn: V3[] = [], td: number[] = [];
  for (let t = 0; t < nt; t++) {
    const a = vp(I[t * 3]), b = vp(I[t * 3 + 1]), c = vp(I[t * 3 + 2]);
    const n = nrm(crs(sub(b, a), sub(c, a)));
    tn.push(n); td.push(dt(n, a));
  }
  const parent = Array.from({ length: nt }, (_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const half = new Map<string, number>();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) half.set(`${I[t * 3 + k]},${I[t * 3 + (k + 1) % 3]}`, t);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const o = half.get(`${I[t * 3 + (k + 1) % 3]},${I[t * 3 + k]}`);
    if (o === undefined) continue;
    if (dt(tn[t], tn[o]) > 1 - 1e-6 && Math.abs(td[t] - td[o]) < tol) parent[find(t)] = find(o);
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) { const r = find(t); (groups.get(r) ?? groups.set(r, []).get(r)!).push(t); }
  const faces: MergedFace[] = [];
  for (const tris of groups.values()) {
    const inGroup = new Set(tris);
    const out = new Map<number, number[]>(); // boundary half-edges a→b keyed by a
    let count = 0;
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const a = I[t * 3 + k], b = I[t * 3 + (k + 1) % 3];
      const o = half.get(`${b},${a}`);
      if (o !== undefined && inGroup.has(o)) continue;
      (out.get(a) ?? out.set(a, []).get(a)!).push(b);
      count++;
    }
    const n = tn[tris[0]];
    const loops: number[][] = [];
    let guard = 0;
    while (count > 0 && guard++ < 1e6) {
      const start = out.keys().next().value as number;
      const loop: number[] = [start];
      let prev = -1, cur = start;
      for (;;) {
        const nexts = out.get(cur)!;
        let pick = 0;
        if (nexts.length > 1 && prev >= 0) {
          // pinch vertex: take the sharpest left turn so loops stay simple
          const din = nrm(sub(vp(cur), vp(prev)));
          let best = Infinity;
          nexts.forEach((cand, i) => {
            const d = nrm(sub(vp(cand), vp(cur)));
            const ang = Math.atan2(dt(n, crs(din, d)), dt(din, d));
            if (-ang < best) { best = -ang; pick = i; }
          });
        }
        const nx = nexts.splice(pick, 1)[0];
        if (!nexts.length) out.delete(cur);
        count--;
        if (nx === start) break;
        loop.push(nx);
        prev = cur; cur = nx;
      }
      loops.push(dropCollinear(loop, vp));
    }
    // outer loop = largest projected area
    const area = (l: number[]) => { let s: V3 = [0, 0, 0]; for (let i = 0; i < l.length; i++) { const c = crs(vp(l[i]), vp(l[(i + 1) % l.length])); s = [s[0] + c[0], s[1] + c[1], s[2] + c[2]]; } return dt(s, n) / 2; };
    loops.sort((a, b) => area(b) - area(a));
    faces.push({ normal: n, loops });
  }
  return faces;
}

/** Collinear boundary vertices (e.g. from fan triangulation) are kept: they are shared with the neighbouring face. */
function dropCollinear(loop: number[], _vp: (i: number) => V3): number[] {
  return loop;
}

/** Connected components of a mesh (triangles sharing vertices). */
export function components(mesh: IndexedMesh): IndexedMesh[] {
  const I = mesh.indices, nv = mesh.positions.length / 3;
  const parent = Array.from({ length: nv }, (_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < I.length; t += 3) { parent[find(I[t])] = find(I[t + 1]); parent[find(I[t + 1])] = find(I[t + 2]); }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < I.length; t += 3) { const r = find(I[t]); (groups.get(r) ?? groups.set(r, []).get(r)!).push(t); }
  if (groups.size <= 1) return [mesh];
  return [...groups.values()].map((tris) => {
    const remap = new Map<number, number>();
    const pos: number[] = [];
    const idx = new Uint32Array(tris.length * 3);
    tris.forEach((t, j) => { for (let k = 0; k < 3; k++) { const v = I[t + k]; let m = remap.get(v); if (m === undefined) { m = remap.size; remap.set(v, m); pos.push(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]); } idx[j * 3 + k] = m; } });
    return { positions: new Float32Array(pos), indices: idx };
  });
}

export interface StepOptions { fileName?: string; product?: string; timestamp?: string }

/** Write an AP214 STEP file with one MANIFOLD_SOLID_BREP per solid, all in one shape representation. */
export function toSTEP(solids: StepSolid[], opts: StepOptions = {}): string {
  const lines: string[] = [];
  let id = 0;
  const e = (s: string) => { id++; lines.push(`#${id}=${s};`); return `#${id}`; };
  const product = esc(opts.product ?? 'maker-cad');
  const ts = opts.timestamp ?? new Date().toISOString().slice(0, 19);

  const appCtx = e(`APPLICATION_CONTEXT('core data for automotive mechanical design processes')`);
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${appCtx})`);
  const prodCtx = e(`PRODUCT_CONTEXT('',${appCtx},'mechanical')`);
  const pdCtx = e(`PRODUCT_DEFINITION_CONTEXT('part definition',${appCtx},'design')`);
  const prod = e(`PRODUCT('${product}','${product}','',(${prodCtx}))`);
  e(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${prod}))`);
  const pdf = e(`PRODUCT_DEFINITION_FORMATION('','',${prod})`);
  const pd = e(`PRODUCT_DEFINITION('design','',${pdf},${pdCtx})`);
  const pds = e(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
  const lenU = e(`(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))`);
  const angU = e(`(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))`);
  const solU = e(`(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())`);
  const unc = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),${lenU},'distance_accuracy_value','confusion accuracy')`);
  const ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${lenU},${angU},${solU}))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))`);
  const o = e(`CARTESIAN_POINT('',(0.,0.,0.))`);
  const dz = e(`DIRECTION('',(0.,0.,1.))`);
  const dx = e(`DIRECTION('',(1.,0.,0.))`);
  const origin = e(`AXIS2_PLACEMENT_3D('',${o},${dz},${dx})`);

  const items: string[] = [];
  // A MANIFOLD_SOLID_BREP is one closed shell: split meshes into connected components first.
  const split: StepSolid[] = solids.flatMap((s) => { const parts = components(s.mesh); return parts.length === 1 ? [s] : parts.map((m, i) => ({ name: `${s.name}-${i + 1}`, mesh: m })); });
  for (const s of split) {
    const P = s.mesh.positions;
    const vp = (i: number): V3 => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    const faces = mergeFaces(s.mesh);
    const vtx = new Map<number, string>();
    const vref = (i: number) => {
      let r = vtx.get(i);
      if (!r) { const p = vp(i); r = e(`VERTEX_POINT('',${e(`CARTESIAN_POINT('',(${real(p[0])},${real(p[1])},${real(p[2])}))`)})`); vtx.set(i, r); }
      return r;
    };
    const edges = new Map<string, string>(); // key "a,b" with a<b → EDGE_CURVE oriented a→b
    const edge = (a: number, b: number) => {
      const lo = Math.min(a, b), hi = Math.max(a, b), key = `${lo},${hi}`;
      let r = edges.get(key);
      if (!r) {
        const pa = vp(lo), pb = vp(hi), d = sub(pb, pa), L = Math.hypot(d[0], d[1], d[2]), u = nrm(d);
        const line = e(`LINE('',${e(`CARTESIAN_POINT('',(${real(pa[0])},${real(pa[1])},${real(pa[2])}))`)},${e(`VECTOR('',${e(`DIRECTION('',(${real(u[0])},${real(u[1])},${real(u[2])}))`)},${real(L)})`)})`);
        r = e(`EDGE_CURVE('',${vref(lo)},${vref(hi)},${line},.T.)`);
        edges.set(key, r);
      }
      return `ORIENTED_EDGE('',*,*,${r},${a === lo ? '.T.' : '.F.'})`;
    };
    const faceRefs: string[] = [];
    for (const f of faces) {
      const bounds = f.loops.map((loop, li) => {
        const oes = loop.map((a, k) => e(edge(a, loop[(k + 1) % loop.length])));
        const el = e(`EDGE_LOOP('',(${oes.join(',')}))`);
        return e(`${li === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${el},.T.)`);
      });
      const p0 = vp(f.loops[0][0]);
      const n = f.normal;
      const ref = nrm(Math.abs(n[0]) < 0.9 ? crs(n, [1, 0, 0]) : crs(n, [0, 1, 0]));
      const plane = e(`PLANE('',${e(`AXIS2_PLACEMENT_3D('',${e(`CARTESIAN_POINT('',(${real(p0[0])},${real(p0[1])},${real(p0[2])}))`)},${e(`DIRECTION('',(${real(n[0])},${real(n[1])},${real(n[2])}))`)},${e(`DIRECTION('',(${real(ref[0])},${real(ref[1])},${real(ref[2])}))`)})`)})`);
      faceRefs.push(e(`ADVANCED_FACE('',(${bounds.join(',')}),${plane},.T.)`));
    }
    const shell = e(`CLOSED_SHELL('',(${faceRefs.join(',')}))`);
    items.push(e(`MANIFOLD_SOLID_BREP('${esc(s.name)}',${shell})`));
  }
  const rep = e(`ADVANCED_BREP_SHAPE_REPRESENTATION('${product}',(${[origin, ...items].join(',')}),${ctx})`);
  e(`SHAPE_DEFINITION_REPRESENTATION(${pds},${rep})`);

  const fileName = esc(opts.fileName ?? `${product}.step`);
  return [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('Maker CAD faceted B-rep export (planar faces, mm)'),'2;1');`,
    `FILE_NAME('${fileName}','${ts}',('Maker CAD'),(''),'Maker CAD','Maker CAD','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
}

// ——— Parse-back (validation) ———
export interface StepEntity { id: number; type: string; args: string }
export interface StepCheck {
  ok: boolean;
  errors: string[];
  schema: string;
  counts: Record<string, number>;
  solids: { name: string; faces: number; edges: number; vertices: number; loops: number; genus: number; bbox: { min: V3; max: V3 } }[];
}

export function parseSTEPEntities(text: string): { header: string; entities: Map<number, StepEntity> } {
  const h = text.indexOf('HEADER;'), d = text.indexOf('DATA;'), end = text.lastIndexOf('ENDSEC;');
  if (!text.startsWith('ISO-10303-21;') || h < 0 || d < 0 || !text.trimEnd().endsWith('END-ISO-10303-21;')) throw new Error('Not an ISO-10303-21 file');
  const header = text.slice(h, d);
  const body = text.slice(d + 5, end);
  const entities = new Map<number, StepEntity>();
  const re = /#(\d+)\s*=\s*([\s\S]*?);\s*(?=#\d+\s*=|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const idn = Number(m[1]);
    const def = m[2].trim();
    const tm = /^([A-Z0-9_]+)\s*\(([\s\S]*)\)$/.exec(def);
    const type = tm ? tm[1] : '(complex)';
    if (entities.has(idn)) throw new Error(`Duplicate entity #${idn}`);
    entities.set(idn, { id: idn, type, args: tm ? tm[2] : def });
  }
  return { header, entities };
}

const refs = (args: string) => [...args.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

/** Read a STEP file back: every reference resolves, every solid's shell is closed (each edge used once per direction), Euler–Poincaré holds. */
export function checkSTEP(text: string): StepCheck {
  const errors: string[] = [];
  const { header, entities } = parseSTEPEntities(text);
  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(header)?.[1] ?? '';
  if (!/AUTOMOTIVE_DESIGN|AP242/i.test(schema)) errors.push(`unexpected schema ${schema}`);
  const counts: Record<string, number> = {};
  for (const en of entities.values()) {
    counts[en.type] = (counts[en.type] ?? 0) + 1;
    for (const r of refs(en.args)) if (!entities.has(r)) errors.push(`#${en.id} ${en.type} references missing #${r}`);
  }
  if (!/SI_UNIT\(\.MILLI\.,\.METRE\.\)/.test(text)) errors.push('length unit is not mm');
  const get = (r: number) => entities.get(r)!;
  const point = (r: number): V3 => { const m = /\(\s*([-\d.E+]+)\s*,\s*([-\d.E+]+)\s*,\s*([-\d.E+]+)\s*\)/.exec(get(r).args)!; return [Number(m[1]), Number(m[2]), Number(m[3])]; };
  const solids: StepCheck['solids'] = [];
  for (const en of entities.values()) {
    if (en.type !== 'MANIFOLD_SOLID_BREP') continue;
    const name = /^'((?:[^']|'')*)'/.exec(en.args)?.[1] ?? '';
    const shell = get(refs(en.args)[0]);
    if (shell.type !== 'CLOSED_SHELL') { errors.push(`${name}: shell is ${shell.type}`); continue; }
    const faceIds = refs(shell.args);
    const use = new Map<number, { t: number; f: number }>();
    const verts = new Set<number>();
    let loops = 0;
    const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
    for (const fid of faceIds) {
      const face = get(fid);
      if (face.type !== 'ADVANCED_FACE') errors.push(`${name}: face #${fid} is ${face.type}`);
      const r = refs(face.args);
      const plane = get(r[r.length - 1]);
      if (plane.type !== 'PLANE') errors.push(`${name}: face #${fid} surface ${plane.type}`);
      for (const bid of r.slice(0, -1)) {
        const bound = get(bid);
        if (bound.type !== 'FACE_OUTER_BOUND' && bound.type !== 'FACE_BOUND') { errors.push(`${name}: bad bound ${bound.type}`); continue; }
        loops++;
        const loop = get(refs(bound.args)[0]);
        let prevEnd = -1, firstStart = -1;
        for (const oid of refs(loop.args)) {
          const oe = get(oid);
          const ecId = refs(oe.args)[0];
          const sense = /\.T\.\s*$/.test(oe.args.trim());
          const ec = get(ecId);
          const [v1, v2] = refs(ec.args);
          const [s, t] = sense ? [v1, v2] : [v2, v1];
          if (prevEnd >= 0 && prevEnd !== s) errors.push(`${name}: loop #${loop.id} not connected`);
          if (firstStart < 0) firstStart = s;
          prevEnd = t;
          verts.add(v1); verts.add(v2);
          const u = use.get(ecId) ?? { t: 0, f: 0 };
          if (sense) u.t++; else u.f++;
          use.set(ecId, u);
        }
        if (prevEnd !== firstStart) errors.push(`${name}: loop #${loop.id} not closed`);
      }
    }
    for (const [ec, u] of use) if (u.t !== 1 || u.f !== 1) { errors.push(`${name}: edge #${ec} used ${u.t}× forward / ${u.f}× reversed`); break; }
    for (const v of verts) {
      const p = point(refs(get(v).args)[0]);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
    }
    const V = verts.size, E = use.size, F = faceIds.length;
    // Euler–Poincaré for one shell: V − E + F − (L − F) = 2(1 − G)
    const g = 1 - (V - E + F - (loops - F)) / 2;
    if (!Number.isInteger(g) || g < 0) errors.push(`${name}: Euler–Poincaré gives genus ${g}`);
    solids.push({ name, faces: F, edges: E, vertices: V, loops, genus: g, bbox: { min, max } });
  }
  if (!solids.length) errors.push('no MANIFOLD_SOLID_BREP');
  return { ok: errors.length === 0, errors: errors.slice(0, 20), schema, counts, solids };
}

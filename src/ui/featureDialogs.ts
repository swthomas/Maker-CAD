import { defaultHolePoint } from '../features/placement';
const roundPt = (p: { x: number; y: number }) => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3) });
/** Create / edit dialogs for timeline features. Values are mm (or degrees) and may use timeline parameters. */
import { closedFor, closedProfiles } from '../bodies';
import { evalNum } from '../features/expr';
import { FEATURE_LABEL, TAP_DRILL, type Feature, type FeatureType, type Num, type Timeline } from '../features/types';
import type { Shape } from '../types';
import { formDialog, type Field, type Values } from './dialog';

export interface FeatureCtx { shapes: Shape[]; selection: string[]; bodies: { id: string; name: string; bbox?: number[] }[]; timeline: Timeline }

/** Join only when the profile actually overlaps a body (in plan); a separate sketch becomes a New body. */
export function defaultBodyOp(ctx: FeatureCtx, profileId: string): 'new' | 'join' {
  if (!ctx.bodies.length) return 'new';
  const box = shapeBox(ctx.shapes, profileId);
  if (!box) return 'join';
  return ctx.bodies.some((b) => b.bbox && box[0] < b.bbox[3] && box[2] > b.bbox[0] && box[1] < b.bbox[4] && box[3] > b.bbox[1]) ? 'join' : 'new';
}
function shapeBox(shapes: Shape[], id: string): [number, number, number, number] | null {
  const sh = shapes.find((x) => x.id === id);
  if (!sh) return null;
  if (sh.kind === 'rect') return [Math.min(sh.x, sh.x + sh.w), Math.min(sh.y, sh.y + sh.h), Math.max(sh.x, sh.x + sh.w), Math.max(sh.y, sh.y + sh.h)];
  if (sh.kind === 'circle') return [sh.cx - sh.r, sh.cy - sh.r, sh.cx + sh.r, sh.cy + sh.r];
  return null; // outlines: keep the old behaviour (join)
}
const s = (v: Num | undefined, d: string) => (v === undefined ? d : String(v));
const asNum = (v: string | boolean): Num => { const t = String(v).trim(); return /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(t) ? Number(t) : t; };
const newId = (t: string) => `${t}_${Math.random().toString(36).slice(2, 8)}`;

export async function featureDialog(type: FeatureType, ctx: FeatureCtx, existing?: Feature): Promise<Feature | null> {
  const ex = existing as (Feature & Record<string, unknown>) | undefined;
  const P = ctx.timeline.params;
  const profiles = closedProfiles(ctx.shapes);
  const profOpts: [string, string][] = profiles.map((p, i) => [p.kind === 'loop' ? p.members[0] : p.id, `${p.kind === 'loop' ? `Outline (${p.members.length} curves)` : p.kind === 'rect' ? 'Rectangle' : 'Circle'} ${i + 1}`]);
  const selProfile = ctx.selection.map((id) => closedFor(ctx.shapes, id, profiles)).find(Boolean);
  // No selection: the newest profile no feature uses yet (not the first / oldest one).
  const usedProfiles = new Set(ctx.timeline.features.flatMap((f) => ('profile' in f ? [f.profile] : [])));
  const fresh = [...profOpts].reverse().find(([id]) => !usedProfiles.has(id));
  const defProfile = (ex?.profile as string | undefined) ?? (selProfile ? (selProfile.kind === 'loop' ? selProfile.members[0] : selProfile.id) : fresh?.[0] ?? profOpts.at(-1)?.[0] ?? '');
  const defOp = (): string => defaultBodyOp(ctx, defProfile);
  const lines = ctx.shapes.filter((x) => x.kind === 'line');
  const lineOpts: [string, string][] = lines.map((l, i) => [l.id, `${l.construction ? 'Construction line' : 'Line'} ${i + 1}`]);
  const bodyOpts: [string, string][] = [['', 'Last body'], ...ctx.bodies.map((b) => [b.id, b.name] as [string, string])];
  const target: Field = { key: 'target', label: 'Body', type: 'select', value: (ex?.target as string) ?? '', options: bodyOpts };
  const name: Field = { key: 'name', label: 'Name', type: 'text', value: (ex?.name as string) ?? `${FEATURE_LABEL[type]} ${ctx.timeline.features.filter((f) => f.type === type).length + 1}` };
  const opField = (v: string): Field => ({ key: 'op', label: 'Operation', type: 'select', value: v, options: [['new', 'New body'], ['join', 'Join'], ['cut', 'Cut'], ['intersect', 'Intersect']] });
  const edgeField: Field = { key: 'edges', label: 'Edges', type: 'select', value: (ex?.edges as string) ?? 'vertical', options: [['vertical', 'Vertical edges'], ['top', 'Top edges'], ['bottom', 'Bottom edges'], ['all', 'All edges']] };
  const numF = (key: string, label: string, v: string, hint?: string): Field => ({ key, label, type: 'text', value: v, hint });
  let fields: Field[] = [];
  const note = 'Values are mm (angles in °). You can type a parameter or expression, e.g. thick*2.';
  const selCircles = ctx.selection.map((id) => ctx.shapes.find((x) => x.id === id)).filter((x): x is Extract<Shape, { kind: 'circle' }> => x?.kind === 'circle');
  switch (type) {
    case 'import':
      if (!ex) return Promise.reject(new Error('Use File → Import STEP… to add a STEP file.'));
      fields = [name, { key: 'place', label: 'Placement', type: 'select', value: (ex?.place as string) ?? 'origin', options: [['beside', 'Beside the bodies before it'], ['origin', 'File coordinates (origin)']] }];
      break;
    case 'extrude':
      if (!profOpts.length) return Promise.reject(new Error('Draw a closed profile (rectangle, circle or closed outline) first.'));
      fields = [name, { key: 'profile', label: 'Profile', type: 'select', value: defProfile, options: profOpts }, numF('depth', 'Depth', s(ex?.depth as Num, '19')), opField((ex?.op as string) ?? defOp()), { ...target, when: (v) => v.op !== 'new' }, { key: 'symmetric', label: 'Symmetric', type: 'check', value: !!ex?.symmetric }, numF('start', 'Start offset', s(ex?.start as Num, '0'), 'Distance from the sketch plane')];
      break;
    case 'revolve':
      if (!profOpts.length || !lineOpts.length) return Promise.reject(new Error('Revolve needs a closed profile and a line to use as the axis.'));
      fields = [name, { key: 'profile', label: 'Profile', type: 'select', value: defProfile, options: profOpts }, { key: 'axis', label: 'Axis line', type: 'select', value: (ex?.axis as string) ?? (ctx.selection.find((id) => lines.some((l) => l.id === id)) ?? lines.find((l) => l.construction)?.id ?? lines[0].id), options: lineOpts }, numF('angle', 'Angle (°)', s(ex?.angle as Num, '360')), opField((ex?.op as string) ?? (ctx.bodies.length ? 'join' : 'new')), { ...target, when: (v) => v.op !== 'new' }];
      break;
    case 'fillet': fields = [name, target, numF('radius', 'Radius', s(ex?.radius as Num, '3')), { ...edgeField, value: (ex?.edges as string) ?? 'all' }]; break;
    case 'chamfer': fields = [name, target, numF('distance', 'Distance', s(ex?.distance as Num, '2')), edgeField]; break;
    case 'hole': {
      const pts = (ex?.points as { x: Num; y: Num }[] | undefined) ?? (selCircles.length ? selCircles.map((c) => ({ x: c.cx, y: c.cy })) : [roundPt(defaultHolePoint(ctx.shapes, ctx.selection, ctx.timeline.features) ?? { x: 0, y: 0 })]);
      fields = [name, target,
        { key: 'kind', label: 'Type', type: 'select', value: (ex?.kind as string) ?? 'simple', options: [['simple', 'Simple'], ['counterbore', 'Counterbore'], ['countersink', 'Countersink'], ['tapped', 'Tapped (cosmetic thread)']] },
        numF('points', 'Positions (x,y; …)', pts.map((p) => `${p.x},${p.y}`).join('; '), selCircles.length ? 'From the selected circles' : 'Defaults to the profile’s centre · select circles in the sketch to place holes at their centres'),
        { ...numF('diameter', 'Diameter', s(ex?.diameter as Num, selCircles[0] ? String(+(selCircles[0].r * 2).toFixed(3)) : '6')), when: (v) => v.kind !== 'tapped' },
        { key: 'thread', label: 'Thread', type: 'select', value: (ex?.thread as string) ?? 'M6', options: Object.keys(TAP_DRILL).map((k) => [k, `${k} (tap drill Ø${TAP_DRILL[k].drill})`]), when: (v) => v.kind === 'tapped' },
        numF('depth', 'Depth', s(ex?.depth as Num, 'through'), 'A length, or “through”'),
        { ...numF('cbDiameter', 'Counterbore Ø', s(ex?.cbDiameter as Num, '11')), when: (v) => v.kind === 'counterbore' },
        { ...numF('cbDepth', 'Counterbore depth', s(ex?.cbDepth as Num, '6')), when: (v) => v.kind === 'counterbore' },
        { ...numF('csDiameter', 'Countersink Ø', s(ex?.csDiameter as Num, '12')), when: (v) => v.kind === 'countersink' },
        { ...numF('csAngle', 'Countersink angle (°)', s(ex?.csAngle as Num, '90')), when: (v) => v.kind === 'countersink' }];
      break;
    }
    case 'mirror': fields = [name, target, { key: 'plane', label: 'Mirror plane', type: 'select', value: (ex?.plane as string) ?? 'YZ', options: [['YZ', 'YZ (left ↔ right)'], ['XZ', 'XZ (front ↔ back)'], ['XY', 'XY (top ↔ bottom)']] }, numF('offset', 'Plane offset', s(ex?.offset as Num, '0')), { key: 'merge', label: 'Join to the original', type: 'check', value: (ex?.merge as boolean) ?? true }]; break;
    case 'pattern': fields = [name, target, { key: 'kind', label: 'Pattern', type: 'select', value: (ex?.kind as string) ?? 'rect', options: [['rect', 'Rectangular'], ['circular', 'Circular']] },
      { ...numF('nx', 'Columns', s(ex?.nx as Num, '3')), when: (v) => v.kind === 'rect' }, { ...numF('ny', 'Rows', s(ex?.ny as Num, '1')), when: (v) => v.kind === 'rect' },
      { ...numF('dx', 'Column spacing', s(ex?.dx as Num, '50')), when: (v) => v.kind === 'rect' }, { ...numF('dy', 'Row spacing', s(ex?.dy as Num, '50')), when: (v) => v.kind === 'rect' },
      { ...numF('count', 'Count', s(ex?.count as Num, '6')), when: (v) => v.kind === 'circular' }, { ...numF('cx', 'Centre X', s(ex?.cx as Num, '0')), when: (v) => v.kind === 'circular' },
      { ...numF('cy', 'Centre Y', s(ex?.cy as Num, '0')), when: (v) => v.kind === 'circular' }, { ...numF('totalDeg', 'Total angle (°)', s(ex?.totalDeg as Num, '360')), when: (v) => v.kind === 'circular' },
      { key: 'merge', label: 'Join copies into one body', type: 'check', value: (ex?.merge as boolean) ?? false }]; break;
    case 'combine':
      if (ctx.bodies.length < 2) return Promise.reject(new Error('Combine needs at least two bodies.'));
      fields = [name, { ...target, options: bodyOpts.slice(1), value: (ex?.target as string) ?? ctx.bodies[0].id, label: 'Target body' }, { key: 'op', label: 'Operation', type: 'select', value: (ex?.op as string) ?? 'join', options: [['join', 'Join'], ['cut', 'Cut'], ['intersect', 'Intersect']] },
        numF('tools', 'Tool bodies', ((ex?.tools as string[]) ?? ctx.bodies.slice(1).map((b) => b.id)).map((id) => ctx.bodies.find((b) => b.id === id)?.name ?? id).join(', '), `Names, comma-separated (${ctx.bodies.map((b) => b.name).join(', ')})`), { key: 'keepTools', label: 'Keep tool bodies', type: 'check', value: !!ex?.keepTools }];
      break;
    case 'split': fields = [name, target, { key: 'plane', label: 'Split plane', type: 'select', value: (ex?.plane as string) ?? 'YZ', options: [['YZ', 'YZ (vertical, across X)'], ['XZ', 'XZ (vertical, across Y)'], ['XY', 'XY (horizontal)']] }, numF('offset', 'Plane offset', s(ex?.offset as Num, '0'))]; break;
    case 'shell': fields = [name, target, numF('thickness', 'Wall thickness', s(ex?.thickness as Num, '2')), { key: 'openFace', label: 'Open face', type: 'select', value: (ex?.openFace as string) ?? 'top', options: [['top', 'Top'], ['bottom', 'Bottom']] }]; break;
  }
  const check = (v: Values): string | null => {
    for (const f of fields) {
      if (f.type !== 'text' || (f.when && !f.when(v)) || ['name', 'points', 'tools'].includes(f.key)) continue;
      if (f.key === 'depth' && String(v.depth).trim() === 'through') continue;
      try { evalNum(asNum(v[f.key]), P, f.label); } catch (e) { return (e as Error).message; }
    }
    if (type === 'hole' && !parsePoints(String(v.points), P)) return 'Positions must be “x,y” pairs separated by “;”, e.g. 20,20; 80,20.';
    if (type === 'combine' && !toolIds(String(v.tools), ctx).length) return 'Name at least one other body as a tool.';
    return null;
  };
  const v = await formDialog(`${existing ? 'Edit' : 'New'} ${FEATURE_LABEL[type].toLowerCase()}`, fields, { ok: existing ? 'Update' : 'Add', note, validate: check });
  if (!v) return null;
  const id = existing?.id ?? newId(type);
  const base = { id, name: String(v.name) || FEATURE_LABEL[type], ...(existing?.suppressed ? { suppressed: true } : {}), ...(v.target ? { target: String(v.target) } : {}) };
  const n = (k: string) => asNum(v[k]);
  switch (type) {
    case 'import': return { ...(ex as unknown as Feature & { type: 'import' }), name: base.name, place: v.place === 'beside' ? 'beside' : 'origin' };
    case 'extrude': return { ...base, type, profile: String(v.profile), depth: n('depth'), op: v.op as 'new', ...(v.symmetric ? { symmetric: true } : {}), ...(String(v.start) !== '0' ? { start: n('start') } : {}) };
    case 'revolve': return { ...base, type, profile: String(v.profile), axis: String(v.axis), angle: n('angle'), op: v.op as 'new' };
    case 'fillet': return { ...base, type, radius: n('radius'), edges: v.edges as 'all' };
    case 'chamfer': return { ...base, type, distance: n('distance'), edges: v.edges as 'all' };
    case 'hole': return { ...base, type, kind: v.kind as 'simple', points: parsePoints(String(v.points), P)!, diameter: n('diameter'), depth: String(v.depth).trim() === 'through' ? 'through' : n('depth'), ...(v.kind === 'counterbore' ? { cbDiameter: n('cbDiameter'), cbDepth: n('cbDepth') } : {}), ...(v.kind === 'countersink' ? { csDiameter: n('csDiameter'), csAngle: n('csAngle') } : {}), ...(v.kind === 'tapped' ? { thread: String(v.thread) } : {}) };
    case 'mirror': return { ...base, type, plane: v.plane as 'YZ', offset: n('offset'), merge: !!v.merge };
    case 'pattern': return v.kind === 'rect' ? { ...base, type, kind: 'rect', nx: n('nx'), ny: n('ny'), dx: n('dx'), dy: n('dy'), merge: !!v.merge } : { ...base, type, kind: 'circular', count: n('count'), cx: n('cx'), cy: n('cy'), totalDeg: n('totalDeg'), merge: !!v.merge };
    case 'combine': return { ...base, type, op: v.op as 'join', tools: toolIds(String(v.tools), ctx), ...(v.keepTools ? { keepTools: true } : {}) };
    case 'split': return { ...base, type, plane: v.plane as 'YZ', offset: n('offset') };
    case 'shell': return { ...base, type, thickness: n('thickness'), openFace: v.openFace as 'top' };
  }
}

function parsePoints(t: string, P: Record<string, number>): { x: Num; y: Num }[] | null {
  const parts = t.split(';').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const out: { x: Num; y: Num }[] = [];
  for (const p of parts) {
    const xy = p.split(',').map((q) => asNum(q.trim()));
    if (xy.length !== 2) return null;
    try { evalNum(xy[0], P); evalNum(xy[1], P); } catch { return null; }
    out.push({ x: xy[0], y: xy[1] });
  }
  return out;
}
function toolIds(t: string, ctx: FeatureCtx): string[] {
  return t.split(',').map((x) => x.trim()).filter(Boolean).map((n) => ctx.bodies.find((b) => b.name.toLowerCase() === n.toLowerCase() || b.id === n)?.id).filter((x): x is string => !!x);
}

/** Parameters table dialog: "name = value" lines. */
export async function paramsDialog(tl: Timeline): Promise<Record<string, number> | null> {
  const text = Object.entries(tl.params).map(([k, v]) => `${k} = ${v}`).join('; ');
  const v = await formDialog('Parameters', [{ key: 'p', label: 'name = value; …', type: 'text', value: text || 'thick = 18', hint: 'Features can use these names in their values (e.g. thick*2)' }], {
    ok: 'Apply',
    validate: (v) => (parseParams(String(v.p)) ? null : 'Write each parameter as name = number, separated by “;” (names start with a letter).'),
  });
  return v ? parseParams(String(v.p)) : null;
}
export function parseParams(t: string): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const part of t.split(/[;\n]/).map((p) => p.trim()).filter(Boolean)) {
    const m = /^([A-Za-z_]\w*)\s*=\s*(-?\d*\.?\d+(?:e[-+]?\d+)?)$/i.exec(part);
    if (!m) return null;
    out[m[1]] = Number(m[2]);
  }
  return out;
}

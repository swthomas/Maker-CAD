/** Dialogs for assembly edits: make a component, insert / edit an instance, create / edit a joint. */
import { formDialog, type Field } from './dialog';
import type { Assembly, Axis, Instance, Joint, JointType, Vec3 } from '../assembly/types';

const vec = (s: string, what: string): Vec3 => {
  const p = s.split(/[\s,;]+/).filter(Boolean).map(Number);
  if (p.length !== 3 || p.some((x) => !Number.isFinite(x))) throw new Error(`${what}: type three numbers, e.g. 0, 0, 10`);
  return p as Vec3;
};
const optNum = (s: string, what: string): number | undefined => { if (!s.trim()) return undefined; const n = Number(s); if (!Number.isFinite(n)) throw new Error(`${what}: not a number`); return n; };
const tryV = <T>(fn: () => T): string | null => { try { fn(); return null; } catch (e) { return (e as Error).message; } };

export async function componentDialog(bodies: { id: string; name: string }[], used: Set<string>): Promise<{ body: string; name: string; partNo: string; material: string; insert: boolean } | null> {
  if (!bodies.length) throw new Error('No bodies yet — build one with Solid → Extrude first, then make it a component.');
  const free = bodies.filter((b) => !used.has(b.id));
  const def = (free[0] ?? bodies[0]);
  const v = await formDialog('New component', [
    { key: 'body', label: 'From body', type: 'select', value: def.id, options: bodies.map((b) => [b.id, `${b.name}${used.has(b.id) ? ' (already a component)' : ''}`]) },
    { key: 'name', label: 'Name', type: 'text', value: def.name.replace(/^Body/, 'Part') },
    { key: 'partNo', label: 'Part number', type: 'text', value: '', hint: 'Optional · shown in the BOM' },
    { key: 'material', label: 'Material', type: 'text', value: '', hint: 'Optional · shown in the BOM' },
    { key: 'insert', label: 'Insert an instance now', type: 'check', value: true },
  ], { ok: 'Create', note: 'A component is a reusable part made from a timeline body. Instances place copies of it; edits to the body update every instance.', validate: (x) => (String(x.name).trim() ? null : 'Give the component a name.') });
  return v && { body: String(v.body), name: String(v.name).trim(), partNo: String(v.partNo).trim(), material: String(v.material).trim(), insert: !!v.insert };
}

export async function instanceDialog(a: Assembly, existing?: Instance): Promise<{ component: string; pos: Vec3; rot: Vec3; grounded: boolean; name: string } | null> {
  if (!a.components.length) throw new Error('No components yet — use Assemble → New component first.');
  const v = await formDialog(existing ? `Edit ${existing.name}` : 'Insert instance', [
    ...(existing ? [{ key: 'name', label: 'Name', type: 'text', value: existing.name } as Field] : []),
    { key: 'component', label: 'Component', type: 'select', value: existing?.component ?? a.components.at(-1)!.id, options: a.components.map((c) => [c.id, c.name]) },
    { key: 'pos', label: 'Position x, y, z (mm)', type: 'text', value: (existing?.pos ?? [0, 0, 0]).join(', ') },
    { key: 'rot', label: 'Rotation x, y, z (°)', type: 'text', value: (existing?.rot ?? [0, 0, 0]).join(', ') },
    { key: 'grounded', label: 'Grounded (fixed in place)', type: 'check', value: existing?.grounded ?? !a.instances.length },
  ], { ok: existing ? 'Apply' : 'Insert', validate: (x) => tryV(() => { vec(String(x.pos), 'Position'); vec(String(x.rot), 'Rotation'); }) });
  return v && { component: String(v.component), pos: vec(String(v.pos), 'Position'), rot: vec(String(v.rot), 'Rotation'), grounded: !!v.grounded, name: String(v.name ?? existing?.name ?? '').trim() };
}

export async function jointDialog(a: Assembly, existing?: Joint, pick: string[] = []): Promise<Omit<Joint, 'id'> & { id?: string } | null> {
  if (a.instances.length < 2) throw new Error('A joint connects two instances — insert at least two first.');
  const opts: [string, string][] = a.instances.map((i) => [i.id, i.name]);
  const freeChild = a.instances.find((i) => !i.grounded && !a.joints.some((j) => j.child === i.id && j.id !== existing?.id));
  const parent = existing?.parent ?? pick[0] ?? a.instances.find((i) => i.grounded)?.id ?? a.instances[0].id;
  const child = existing?.child ?? pick[1] ?? (freeChild?.id !== parent ? freeChild?.id : a.instances.find((i) => i.id !== parent)!.id) ?? a.instances[1].id;
  const moving = (x: Record<string, unknown>) => x.type !== 'rigid';
  const v = await formDialog(existing ? `Edit ${existing.name}` : 'New joint', [
    { key: 'name', label: 'Name', type: 'text', value: existing?.name ?? `Joint ${a.joints.length + 1}` },
    { key: 'type', label: 'Type', type: 'select', value: existing?.type ?? 'revolute', options: [['rigid', 'Rigid (glued)'], ['revolute', 'Revolute (hinge)'], ['slider', 'Slider (linear)']] },
    { key: 'parent', label: 'Parent (stays)', type: 'select', value: parent, options: opts },
    { key: 'child', label: 'Child (moves)', type: 'select', value: child, options: opts },
    { key: 'origin', label: 'Origin x, y, z (parent mm)', type: 'text', value: (existing?.origin ?? [0, 0, 0]).join(', '), hint: 'Hinge pivot, or the slider’s start', when: moving },
    { key: 'axis', label: 'Axis', type: 'select', value: existing?.axis ?? 'Z', options: [['X', 'X'], ['Y', 'Y'], ['Z', 'Z (up)']], when: moving },
    { key: 'min', label: 'Lower limit', type: 'text', value: existing?.min != null ? String(existing.min) : '', hint: '° for hinges, mm for sliders · blank = none', when: moving },
    { key: 'max', label: 'Upper limit', type: 'text', value: existing?.max != null ? String(existing.max) : '', when: moving },
    { key: 'value', label: 'Current value', type: 'text', value: String(existing?.value ?? 0), when: moving },
  ], {
    ok: existing ? 'Apply' : 'Create',
    validate: (x) => {
      if (x.parent === x.child) return 'Parent and child must be different instances.';
      return tryV(() => { if (x.type !== 'rigid') { vec(String(x.origin), 'Origin'); optNum(String(x.min), 'Lower limit'); optNum(String(x.max), 'Upper limit'); if (optNum(String(x.value), 'Current value') === undefined) throw new Error('Current value: type a number'); const lo = optNum(String(x.min), ''), hi = optNum(String(x.max), ''); if (lo != null && hi != null && lo > hi) throw new Error('The lower limit is above the upper limit.'); } });
    },
  });
  if (!v) return null;
  const type = String(v.type) as JointType;
  const rigid = type === 'rigid';
  return { ...(existing ? { id: existing.id } : {}), name: String(v.name).trim() || 'Joint', type, parent: String(v.parent), child: String(v.child), origin: rigid ? [0, 0, 0] : vec(String(v.origin), 'Origin'), axis: String(v.axis) as Axis, min: rigid ? undefined : optNum(String(v.min), ''), max: rigid ? undefined : optNum(String(v.max), ''), value: rigid ? 0 : Number(v.value) };
}

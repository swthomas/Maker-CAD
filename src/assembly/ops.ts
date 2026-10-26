/** Pure assembly edits (each becomes one undo step in the document). */
import { createId } from '../types';
import type { Assembly, Component, Instance, Joint } from './types';

export function addComponent(a: Assembly, body: string, name: string): { asm: Assembly; component: Component } {
  const component: Component = { id: createId('comp'), name, body };
  return { asm: { ...a, components: [...a.components, component] }, component };
}
/** New instance of a component; the first instance in the assembly is grounded. Copies are offset so they don't overlap. */
export function addInstance(a: Assembly, componentId: string, at?: Instance['pos']): { asm: Assembly; instance: Instance } {
  const comp = a.components.find((c) => c.id === componentId);
  if (!comp) throw new Error('That component no longer exists.');
  const n = a.instances.filter((i) => i.component === componentId).length;
  const instance: Instance = { id: createId('inst'), name: `${comp.name}:${n + 1}`, component: componentId, pos: at ?? [0, 0, 0], rot: [0, 0, 0], grounded: a.instances.length === 0 };
  return { asm: { ...a, instances: [...a.instances, instance] }, instance };
}
export function updateInstance(a: Assembly, id: string, patch: Partial<Instance>): Assembly {
  return { ...a, instances: a.instances.map((i) => (i.id === id ? { ...i, ...patch, id } : i)) };
}
export function addJoint(a: Assembly, j: Omit<Joint, 'id'> & { id?: string }): { asm: Assembly; joint: Joint } {
  if (j.parent === j.child) throw new Error('Pick two different instances for a joint.');
  if (a.joints.some((x) => x.child === j.child && x.id !== j.id)) throw new Error(`${a.instances.find((i) => i.id === j.child)?.name ?? 'That part'} already has a joint moving it — edit that joint, or pick it as the parent instead.`);
  if (a.instances.find((i) => i.id === j.child)?.grounded) throw new Error('The child is grounded, so it can’t move. Swap parent and child, or unground it.');
  if (j.min != null && j.max != null && j.min > j.max) throw new Error('The lower limit is above the upper limit.');
  const joint: Joint = { ...j, id: j.id ?? createId('joint') } as Joint;
  const exists = a.joints.some((x) => x.id === joint.id);
  return { asm: { ...a, joints: exists ? a.joints.map((x) => (x.id === joint.id ? joint : x)) : [...a.joints, joint] }, joint };
}
export function setJointValue(a: Assembly, id: string, value: number): Assembly {
  return { ...a, joints: a.joints.map((j) => (j.id === id ? { ...j, value } : j)) };
}
export function removeInstance(a: Assembly, id: string): Assembly {
  return { ...a, instances: a.instances.filter((i) => i.id !== id), joints: a.joints.filter((j) => j.parent !== id && j.child !== id) };
}
export function removeJoint(a: Assembly, id: string): Assembly { return { ...a, joints: a.joints.filter((j) => j.id !== id) }; }
export function removeComponent(a: Assembly, id: string): Assembly {
  let next = { ...a, components: a.components.filter((c) => c.id !== id) };
  for (const i of a.instances.filter((x) => x.component === id)) next = removeInstance(next, i.id);
  return next;
}
/** Validation for project files (plain-language). */
export function checkAssembly(x: unknown): string | null {
  if (x == null) return null;
  const a = x as Assembly;
  if (!Array.isArray(a.components) || !Array.isArray(a.instances) || !Array.isArray(a.joints)) return 'assembly must have components, instances and joints lists';
  const ids = new Set<string>();
  for (const o of [...a.components, ...a.instances, ...a.joints]) { if (typeof o?.id !== 'string') return 'assembly item without an id'; if (ids.has(o.id)) return `assembly id “${o.id}” is used twice`; ids.add(o.id); }
  for (const i of a.instances) if (!a.components.some((c) => c.id === i.component)) return `instance ${i.name} refers to a missing component`;
  for (const j of a.joints) if (!['rigid', 'revolute', 'slider'].includes(j.type)) return `joint ${j.name} has an unknown type “${j.type}”`;
  return null;
}

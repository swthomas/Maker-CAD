/** Phase 3 assembly model: components (made from timeline bodies), instances of them, and joints between instances.
 * Everything is in kernel coordinates: mm, sketch XY, +Z up. Angles in degrees. */
export type Vec3 = [number, number, number];
export type Axis = 'X' | 'Y' | 'Z';
export type JointType = 'rigid' | 'revolute' | 'slider';

export interface Component {
  id: string;
  name: string;
  /** Timeline body id the geometry comes from. */
  body: string;
  partNo?: string;
  material?: string;
}
export interface Instance {
  id: string;
  name: string;
  component: string;
  /** Placement (applied as rotate X, then Y, then Z, then translate). */
  pos: Vec3;
  rot: Vec3;
  /** Grounded instances never move (the first instance is grounded by default). */
  grounded?: boolean;
}
export interface Joint {
  id: string;
  name: string;
  type: JointType;
  /** The child moves relative to the parent. */
  parent: string;
  child: string;
  /** Joint origin in the parent's local frame (pivot for revolute, start for slider). */
  origin: Vec3;
  axis: Axis;
  /** Current drive value: degrees (revolute) or mm (slider). Ignored for rigid. */
  value: number;
  min?: number;
  max?: number;
}
export interface Assembly { components: Component[]; instances: Instance[]; joints: Joint[]; explode?: number }
export const emptyAssembly = (): Assembly => ({ components: [], instances: [], joints: [] });
export const JOINT_LABEL: Record<JointType, string> = { rigid: 'Rigid', revolute: 'Revolute', slider: 'Slider' };

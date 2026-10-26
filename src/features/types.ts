/**
 * Parametric timeline (Phase 2). Features run in order on the B-rep kernel (replicad / OpenCascade, in a worker).
 * Numbers can be plain values or expressions over the timeline parameters ("thick", "thick*2 + 3").
 * Sketch-based features reference sketch shape ids, so editing the sketch re-runs everything after it.
 */
export type Num = number | string;
export type BodyOp = 'new' | 'join' | 'cut' | 'intersect';
export type EdgeSel = 'all' | 'vertical' | 'top' | 'bottom';
export type PlaneName = 'XY' | 'YZ' | 'XZ';
export type HoleKind = 'simple' | 'counterbore' | 'countersink' | 'tapped';

interface Base { id: string; name: string; suppressed?: boolean }
export interface ExtrudeF extends Base { type: 'extrude'; profile: string; depth: Num; op: BodyOp; target?: string; start?: Num; symmetric?: boolean }
export interface RevolveF extends Base { type: 'revolve'; profile: string; axis: string; angle: Num; op: BodyOp; target?: string }
export interface FilletF extends Base { type: 'fillet'; radius: Num; edges: EdgeSel; target?: string }
export interface ChamferF extends Base { type: 'chamfer'; distance: Num; edges: EdgeSel; target?: string }
export interface HoleF extends Base {
  type: 'hole'; kind: HoleKind; points: { x: Num; y: Num }[]; diameter: Num; depth: Num | 'through'; target?: string;
  cbDiameter?: Num; cbDepth?: Num; csDiameter?: Num; csAngle?: Num; thread?: string;
}
export interface MirrorF extends Base { type: 'mirror'; plane: PlaneName; offset: Num; target?: string; merge: boolean }
export interface PatternF extends Base {
  type: 'pattern'; kind: 'rect' | 'circular'; target?: string; merge: boolean;
  nx?: Num; ny?: Num; dx?: Num; dy?: Num; count?: Num; cx?: Num; cy?: Num; totalDeg?: Num;
}
export interface CombineF extends Base { type: 'combine'; target?: string; tools: string[]; op: 'join' | 'cut' | 'intersect'; keepTools?: boolean }
export interface SplitF extends Base { type: 'split'; target?: string; plane: PlaneName; offset: Num }
export interface ShellF extends Base { type: 'shell'; thickness: Num; openFace: 'top' | 'bottom' | 'none'; target?: string }
/** Phase 7: a STEP file read into B-rep bodies by OpenCascade (the file text is kept, so it saves and undoes). */
export interface ImportF extends Base { type: 'import'; format: 'step'; file: string; data: string; /** 'beside' (new imports) places it next to the bodies before it; missing = file coordinates */ place?: 'beside' | 'origin' }
export type Feature = ImportF | ExtrudeF | RevolveF | FilletF | ChamferF | HoleF | MirrorF | PatternF | CombineF | SplitF | ShellF;
export type FeatureType = Feature['type'];

export interface Timeline {
  features: Feature[];
  params: Record<string, number>;
  /** Features at index ≥ rollback are not evaluated (the rollback bar sits before them). null = end. */
  rollback: number | null;
}
export const emptyTimeline = (): Timeline => ({ features: [], params: {}, rollback: null });

/** ISO metric coarse tap drills (mm) for the cosmetic-thread note. */
export const TAP_DRILL: Record<string, { major: number; drill: number; pitch: number }> = {
  M3: { major: 3, drill: 2.5, pitch: 0.5 }, M4: { major: 4, drill: 3.3, pitch: 0.7 }, M5: { major: 5, drill: 4.2, pitch: 0.8 },
  M6: { major: 6, drill: 5, pitch: 1 }, M8: { major: 8, drill: 6.8, pitch: 1.25 }, M10: { major: 10, drill: 8.5, pitch: 1.5 },
  M12: { major: 12, drill: 10.2, pitch: 1.75 }, '1/4-20': { major: 6.35, drill: 5.1, pitch: 1.27 }, '5/16-18': { major: 7.94, drill: 6.6, pitch: 1.41 },
};

export const FEATURE_LABEL: Record<FeatureType, string> = {
  extrude: 'Extrude', revolve: 'Revolve', fillet: 'Fillet', chamfer: 'Chamfer', hole: 'Hole', mirror: 'Mirror',
  pattern: 'Pattern', combine: 'Combine', split: 'Split', shell: 'Shell', import: 'Import STEP',
};

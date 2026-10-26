/** Phase 5 drawings: sheets with projected views, dimensions, notes, hole callouts, BOM and a title block.
 * Sheet coordinates are mm from the bottom-left corner (y up, like PDF); view-local coordinates are the projected
 * model plane in mm (y up), so a dimension keeps its exact model value whatever the sheet scale. */
export type SheetSize = 'Letter' | 'Tabloid' | 'A4' | 'A3';
/** Landscape sheet sizes, mm. */
export const SHEET_MM: Record<SheetSize, [number, number]> = { Letter: [279.4, 215.9], Tabloid: [431.8, 279.4], A4: [297, 210], A3: [420, 297] };
export const SHEET_SIZES = Object.keys(SHEET_MM) as SheetSize[];
export type ViewKind = 'front' | 'top' | 'right' | 'iso' | 'section';
export type Axis = 'X' | 'Y' | 'Z';
export type P2 = [number, number];
export interface DView {
  id: string; kind: ViewKind;
  /** Centre of the view on the sheet (mm). */
  x: number; y: number;
  /** Section: cutting plane (model frame) and its letter; the cut is viewed looking at the kept side. */
  section?: { axis: Axis; offset: number; label: string };
  /** Per-view scale override (else the sheet scale). */
  scale?: number;
}
export type Dim =
  | { id: string; type: 'linear'; view: string; a: P2; b: P2; dir: 'h' | 'v' | 'aligned'; offset: number }
  | { id: string; type: 'radial'; view: string; c: P2; r: number; at: P2; diameter: boolean }
  | { id: string; type: 'angle'; view: string; v: P2; a: P2; b: P2; r: number }
  | { id: string; type: 'hole'; view: string; c: P2; r: number; at: P2; text: string }
  | { id: string; type: 'note'; x: number; y: number; text: string; leader?: P2 };
export interface TitleBlock { company: string; part: string; material: string; rev: string; date: string; drawnBy: string; number: string }
export interface Sheet {
  id: string; name: string; size: SheetSize;
  /** Model mm → sheet mm (0.5 = 1:2). */
  scale: number;
  /** 'part' shows one body (or all timeline bodies); 'assembly' shows the posed instances and a BOM table. */
  kind: 'part' | 'assembly';
  body: string | 'all';
  views: DView[]; dims: Dim[];
  bom: { x: number; y: number } | null;
  title: TitleBlock;
}
export interface DrawingDoc { sheets: Sheet[]; active: string | null }
export const emptyDrawing = (): DrawingDoc => ({ sheets: [], active: null });
export const COMPANY = 'Thomas Custom Furniture Co.';
/** Common drawing scales, largest first. */
export const SCALES = [4, 2, 1, 0.5, 0.25, 0.2, 0.1, 0.05];
export const scaleLabel = (s: number): string => (s >= 1 ? `${+s.toFixed(3)}:1` : `1:${+(1 / s).toFixed(3)}`);

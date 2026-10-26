/** Command registry: every toolbar button, palette entry, shortcut and context-menu item comes from here. */
import type { Tool } from '../types';

export const GROUPS = ['Sketch', 'Solid', 'Modify', 'Sheet metal', 'Assemble', 'Inspect', 'Drawing', 'Export'] as const;
export type Group = (typeof GROUPS)[number];

export interface Command {
  id: string;
  label: string;
  group: Group;
  /** Short hint for the tooltip / palette. */
  hint: string;
  /** Display form of the shortcut, e.g. "L", "Ctrl+Z", "Shift+H". */
  keys?: string;
  /** Selects a canvas tool (button gets data-tool). Otherwise it's an action (data-action). */
  tool?: Tool;
  /** Sub-heading inside the group panel. */
  section?: string;
  /** Extra search words. */
  words?: string;
  /** Hidden from the toolbar (palette / menu / keys only). */
  hidden?: boolean;
}

const T = (tool: Tool, label: string, group: Group, section: string, keys: string | undefined, hint: string, words = ''): Command => ({ id: tool, tool, label, group, section, keys, hint, words });
const A = (id: string, label: string, group: Group, section: string, keys: string | undefined, hint: string, words = '', hidden = false): Command => ({ id, label, group, section, keys, hint, words, hidden });

export const COMMANDS: Command[] = [
  T('select', 'Select', 'Sketch', 'Draw', 'V', 'Pick, box-select and drag shapes and points', 'pointer move'),
  T('line', 'Line', 'Sketch', 'Draw', 'L', 'Click points; type length ⇥ angle', 'polyline segment'),
  T('rect', 'Rectangle', 'Sketch', 'Draw', 'R', 'Two corners; type W ⇥ H', 'box square'),
  T('circle', 'Circle', 'Sketch', 'Draw', 'C', 'Centre then radius; type Ø', 'round hole'),
  T('arc', 'Arc', 'Sketch', 'Draw', 'A', 'Start, end, then bend (3-point)', 'curve'),
  T('polygon', 'Polygon', 'Sketch', 'Draw', 'P', 'Centre then corner; type R ⇥ sides', 'hexagon regular'),
  T('slot', 'Slot', 'Sketch', 'Draw', 'S', 'Two centres then width', 'stadium oblong'),
  A('construction', 'Construction', 'Sketch', 'Draw', 'X', 'Toggle selected geometry as construction (dashed guide)', 'reference guide'),
  T('coincident', 'Coincident', 'Sketch', 'Constrain', 'Shift+C', 'Join two points, or a point onto a curve', 'join connect'),
  T('horizontal', 'Horizontal', 'Sketch', 'Constrain', 'H', 'Make a line level', 'level'),
  T('vertical', 'Vertical', 'Sketch', 'Constrain', 'Shift+V', 'Make a line plumb', 'plumb upright'),
  T('parallel', 'Parallel', 'Sketch', 'Constrain', 'Shift+P', 'Two lines run the same way'),
  T('perpendicular', 'Perpendicular', 'Sketch', 'Constrain', 'Shift+L', 'Two lines at 90°', 'square right angle'),
  T('tangent', 'Tangent', 'Sketch', 'Constrain', 'Shift+T', 'Line/arc touch smoothly'),
  T('equal', 'Equal', 'Sketch', 'Constrain', '=', 'Same length or same radius', 'same'),
  T('fix', 'Fix', 'Sketch', 'Constrain', 'Shift+F', 'Pin a point where it is', 'lock anchor ground'),
  T('dimension', 'Dimension', 'Sketch', 'Constrain', 'D', 'Driving size: line, circle, arc, two points, or two lines (angle)', 'measure size distance angle'),
  A('f-extrude', 'Extrude', 'Solid', 'Create', 'E', 'Timeline extrude of a closed profile: new body, join, cut or intersect', 'pad extrusion boss feature'),
  A('f-revolve', 'Revolve', 'Solid', 'Create', 'Shift+R', 'Spin a closed profile around a sketch line', 'lathe turn axis'),
  A('extrude', 'Quick extrude', 'Solid', 'Create', 'Shift+E', 'Fast mesh extrude of the selected profile by Depth (not in the timeline)', 'pad extrusion mesh'),
  A('f-fillet', 'Edge fillet', 'Solid', 'Modify', undefined, 'Round body edges (vertical, top, bottom or all)', 'round edge radius 3d'),
  A('f-chamfer', 'Edge chamfer', 'Solid', 'Modify', undefined, 'Bevel body edges', 'bevel edge 3d'),
  A('f-hole', 'Hole', 'Solid', 'Modify', undefined, 'Simple, counterbore, countersink or tapped holes (select circles to place them)', 'drill tap thread counterbore countersink'),
  A('f-shell', 'Shell', 'Solid', 'Modify', undefined, 'Hollow a body, leaving a wall and an open face', 'hollow wall'),
  A('f-mirror', 'Mirror body', 'Solid', 'Copy', undefined, 'Mirror a body across a plane', 'flip 3d symmetric'),
  A('f-pattern', 'Pattern body', 'Solid', 'Copy', undefined, 'Copy a body in a grid or around an axis', 'array 3d'),
  A('f-combine', 'Combine', 'Solid', 'Bodies', undefined, 'Join, cut or intersect bodies', 'boolean union subtract merge'),
  A('f-split', 'Split', 'Solid', 'Bodies', undefined, 'Split a body with a plane into two', 'cut slice'),
  A('params', 'Parameters', 'Solid', 'Timeline', undefined, 'Named values for feature dimensions', 'variables fx'),
  T('offset', 'Offset', 'Modify', 'Curves', 'O', 'Copy shapes a set distance to one side', 'parallel copy'),
  T('trim', 'Trim', 'Modify', 'Curves', 'T', 'Cut away the piece between crossings', 'cut'),
  T('extend', 'Extend', 'Modify', 'Curves', 'W', 'Lengthen to the next curve', 'stretch'),
  T('fillet', 'Fillet', 'Modify', 'Corners', 'G', 'Round a corner between two lines', 'round radius'),
  T('chamfer', 'Chamfer', 'Modify', 'Corners', 'K', 'Bevel a corner between two lines', 'bevel'),
  T('mirror', 'Mirror', 'Modify', 'Copy', 'M', 'Reflect the selection across a line', 'flip symmetric'),
  A('pattern-rect', 'Rect pattern', 'Modify', 'Copy', undefined, 'Copy the selection in a grid (columns × rows, spacing)', 'array grid'),
  A('pattern-circ', 'Circular pattern', 'Modify', 'Copy', undefined, 'Copy the selection around a centre (count, centre, angle)', 'array polar radial'),
  A('undo', 'Undo', 'Modify', 'Edit', 'Ctrl+Z', 'Undo the last change'),
  A('redo', 'Redo', 'Modify', 'Edit', 'Ctrl+Shift+Z', 'Redo'),
  A('delete', 'Delete', 'Modify', 'Edit', 'Del', 'Delete the selected shapes or constraint', 'remove erase'),
  A('select-all', 'Select all', 'Modify', 'Edit', 'Ctrl+A', 'Select every sketch shape', '', true),
  A('asm-component', 'New component', 'Assemble', 'Assembly', undefined, 'Make a reusable component from a timeline body', 'part make'),
  A('asm-insert', 'Insert instance', 'Assemble', 'Assembly', undefined, 'Place another copy of a component', 'copy instance place'),
  A('asm-joint', 'Joint', 'Assemble', 'Assembly', 'J', 'Connect two instances: rigid, revolute (hinge) or slider, with limits', 'hinge revolute slider rigid mate'),
  A('asm-sweep', 'Interference sweep', 'Assemble', 'Check', undefined, 'Drive a joint through its range and report clashes', 'collision clash interference'),
  A('asm-bom', 'BOM', 'Assemble', 'Check', undefined, 'Show the live bill of materials', 'bill of materials parts list'),
  A('asm-bom-csv', 'Export BOM CSV', 'Export', 'Assembly', undefined, 'Download the bill of materials as CSV', 'bill of materials spreadsheet'),
  A('sample', 'Sample', 'Assemble', 'Parts', undefined, 'Add the 300 × 200 sample board sketch', 'example demo'),
  A('fit', 'Fit', 'Inspect', 'View', 'F', 'Zoom the sketch to fit', 'zoom extents'),
  A('view-home', 'Home view', 'Inspect', '3D view', 'Shift+H', '3D view: home (three-quarter)', 'camera reset'),
  A('view-front', 'Front', 'Inspect', '3D view', '1', '3D view from the front', 'camera'),
  A('view-top', 'Top', 'Inspect', '3D view', '2', '3D view from the top', 'camera plan'),
  A('view-right', 'Right', 'Inspect', '3D view', '3', '3D view from the right', 'camera side'),
  A('view-iso', 'Iso', 'Inspect', '3D view', '4', 'Isometric 3D view', 'camera'),
  A('view-front-ortho', 'Front ortho', 'Inspect', '3D view', undefined, 'Orthographic front view, fitted to the model (no perspective: sizes read true)', 'camera orthographic elevation'),
  A('view-side-ortho', 'Side ortho', 'Inspect', '3D view', undefined, 'Orthographic side view (from the right), fitted to the model', 'camera orthographic elevation right'),
  A('view-top-ortho', 'Top ortho', 'Inspect', '3D view', undefined, 'Orthographic top view (plan), fitted to the model', 'camera orthographic plan'),
  A('view-ortho', 'Ortho / perspective', 'Inspect', '3D view', undefined, 'Toggle orthographic projection', 'camera orthographic perspective projection'),
  A('insp-measure', 'Measure', 'Inspect', 'Inspect', 'Shift+M', 'Click points, edges or faces in 3D: distance, angle, radius, edge length, area', 'dimension distance angle radius diameter length ruler'),
  A('insp-section', 'Section', 'Inspect', 'Inspect', undefined, 'Cut the bodies with a movable plane (cut faces capped)', 'section cut plane clip cross'),
  A('insp-mass', 'Mass properties', 'Inspect', 'Inspect', undefined, 'Volume, mass (material density), centre of gravity and bounding box', 'weight density cog centre gravity volume bbox'),
  A('insp-clash', 'Interference', 'Inspect', 'Inspect', undefined, 'Check every pair of bodies for overlap', 'clash collision interference overlap'),
  A('nav-orbit', 'Orbit', 'Inspect', 'Navigate', undefined, 'Left-drag orbits the 3D view', 'rotate'),
  A('nav-pan', 'Pan', 'Inspect', 'Navigate', undefined, 'Left-drag pans the 3D view', 'move'),
  A('nav-zoom', 'Zoom', 'Inspect', 'Navigate', undefined, 'Left-drag zooms the 3D view', 'dolly'),
  A('palette', 'Command search', 'Inspect', 'Help', '/ or Ctrl+K', 'Find any command by typing', 'search find', true),
  A('shortcuts', 'Shortcuts', 'Inspect', 'Help', '?', 'Show every keyboard shortcut', 'help keys cheat sheet'),
  A('tutorial', 'Tutorial', 'Inspect', 'Help', undefined, 'Guided tour: sketch → constrain → extrude → fillet → drawing', 'help learn getting started tour walkthrough'),
  A('dock', 'Panel dock', 'Inspect', 'Help', undefined, 'Show or hide the right-hand panel dock (Browser, Inspect, Assembly, BOM, Sheet metal)', 'panels sidebar browser tree', true),
  A('imp-dxf', 'Import DXF…', 'Sketch', 'Import', undefined, 'Read lines, arcs, circles and polylines from a DXF into the sketch', 'dxf import autocad drawing open'),
  A('imp-step', 'Import STEP…', 'Solid', 'Import', undefined, 'Read a STEP file into B-rep bodies (OpenCascade) — fillet, cut and draw them like your own', 'step stp import open brep solid'),
  A('imp-stl', 'Import STL…', 'Solid', 'Import', undefined, 'Add an STL as a mesh body (view, measure, section, mass)', 'stl mesh import open scan print'),
  A('render', 'Render…', 'Export', 'Photoreal', undefined, 'Photoreal still, turntable or recline video: glTF + materials rendered with Blender Cycles in the background', 'render photoreal blender cycles image picture video turntable'),
  A('render-queue', 'Render queue', 'Export', 'Photoreal', undefined, 'Progress and results of photoreal renders (dock)', 'render progress result'),
  A('disp-shaded', 'Shaded', 'Inspect', 'Display', undefined, '3D view: plain shaded (fast)', 'display mode'),
  A('disp-edges', 'Edges', 'Inspect', 'Display', undefined, '3D view: shaded with edge highlight', 'display mode outline lines'),
  A('disp-real', 'Realistic', 'Inspect', 'Display', undefined, '3D view: PBR materials, HDRI, soft shadows, ambient occlusion, ACES tone mapping', 'display mode pbr photoreal'),
  A('appearance', 'Appearance…', 'Inspect', 'Display', undefined, 'Pick the material look (oak, walnut, leather, slate, steel…) of a body or part', 'material look color finish'),
  A('ver-save', 'Save version…', 'Export', 'Versions', undefined, 'Keep a named snapshot of the whole model in this browser', 'version snapshot history checkpoint'),
  A('ver-history', 'Version history', 'Export', 'Versions', undefined, 'List saved versions: restore one, or compare it with the current model', 'version history restore compare diff'),
  A('sm-new', 'Sheet-metal part', 'Sheet metal', 'Part', undefined, 'New sheet-metal part: rules (thickness, bend radius, K-factor) + base plate with holes', 'sheet metal plate bracket gauge brake'),
  A('sm-rules', 'Rules', 'Sheet metal', 'Part', undefined, 'Thickness, bend radius and K-factor: SendCutSend A36 .250″/.313″, 16 ga / 11 ga steel, 0.125″ aluminium, or custom', 'gauge thickness k factor radius material sendcutsend'),
  A('sm-flange', 'Flange', 'Sheet metal', 'Bend', undefined, 'Flange on an edge of the base plate: angle, outside length, up or down', 'flange edge lip leg'),
  A('sm-bend', 'Bend', 'Sheet metal', 'Bend', undefined, 'Bend across the plate along a line: position, angle, up or down', 'fold brake bend line'),
  A('sm-flat', 'Flat pattern', 'Sheet metal', 'Unfold', undefined, 'Show the parts unfolded (bend allowance from the K-factor) / folded', 'unfold flatten blank developed'),
  A('sm-dxf', 'Flat DXF', 'Sheet metal', 'Unfold', undefined, 'Flat pattern DXF: layer CUT + bend centre lines on layer BEND', 'dxf laser flat pattern bend lines'),
  A('dwg-open', 'Drawing workspace', 'Drawing', 'Sheets', undefined, 'Sheets with projected views, dimensions, title block and BOM', 'drawing sheet blueprint print views 2d documentation'),
  A('dwg-new-part', 'New part sheet', 'Drawing', 'Sheets', undefined, 'Drawing sheet for one body: standard views, title block', 'drawing sheet part'),
  A('dwg-new-asm', 'New assembly sheet', 'Drawing', 'Sheets', undefined, 'Drawing sheet of the assembly with a BOM table', 'drawing sheet assembly bom'),
  A('dwg-pdf', 'Drawing PDF', 'Drawing', 'Export', undefined, 'All drawing sheets as a PDF, one page per sheet', 'print pdf drawing'),
  A('dwg-dxf', 'Drawing DXF', 'Drawing', 'Export', undefined, 'The active drawing sheet as DXF (mm, layered)', 'cad dxf drawing sheet'),
  A('dxf', 'Export DXF', 'Drawing', '2D', undefined, 'DXF of the 2D sketch, mm (construction geometry left out)', 'cad drawing'),
  A('stl', 'Export STL', 'Export', 'Mesh', undefined, 'Binary STL of the 3D scene, mm, Z up', 'print mesh'),
  A('step-brep', 'STEP (solids)', 'Export', 'Solid', undefined, 'Exact B-rep STEP of the timeline bodies (fillets, holes, revolves), mm', 'brep cad exchange ap214'),
];

export const byId = new Map(COMMANDS.map((c) => [c.id, c]));

/** Normalised key string for a KeyboardEvent ("Shift+C", "Ctrl+K", "L", "?"). */
export function keyOf(e: KeyboardEvent): string {
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const shifted = e.shiftKey && /^[A-Z]$/.test(k);
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${shifted ? 'Shift+' : ''}${k}`;
}

/** Single-key shortcuts → command id (only simple ones; Ctrl combos are handled by the app). */
export function shortcutMap(): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of COMMANDS) if (c.keys && !c.keys.includes(' ') && !c.keys.startsWith('Ctrl')) m.set(c.keys === 'Del' ? 'Delete' : c.keys, c.id);
  return m;
}

/** Fuzzy palette search: every query word must match label / id / group / words; label-prefix ranks first. */
export function searchCommands(q: string): Command[] {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return COMMANDS.slice();
  const scored = COMMANDS.map((c) => {
    const hay = `${c.label} ${c.id} ${c.group} ${c.section ?? ''} ${c.words ?? ''}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) return null;
    const lab = c.label.toLowerCase();
    return { c, s: lab.startsWith(words[0]) ? 0 : lab.includes(words[0]) ? 1 : 2 };
  }).filter((x): x is { c: Command; s: number } => !!x);
  return scored.sort((a, b) => a.s - b.s).map((x) => x.c);
}

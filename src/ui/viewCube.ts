/** ViewCube + view/navigation presets for the 3D pane (DOM + CSS 3D; follows the camera every frame). */
import { cubeMatrix, type ViewName } from '../viewMath';
export type { ViewName };
export type NavMode = 'orbit' | 'pan' | 'zoom';
export type ViewStep = 'left' | 'right' | 'up' | 'down';
export interface ViewCubeHooks { view: (v: ViewName) => void; nav: (m: NavMode) => void; fit: () => void; orbitBy?: (dx: number, dy: number) => void; step?: (s: ViewStep) => void }

export const FACES: [ViewName, string, string][] = [
  ['front', 'FRONT', 'translateZ(28px)'], ['back', 'BACK', 'rotateY(180deg) translateZ(28px)'],
  ['right', 'RIGHT', 'rotateY(90deg) translateZ(28px)'], ['left', 'LEFT', 'rotateY(-90deg) translateZ(28px)'],
  ['top', 'TOP', 'rotateX(90deg) translateZ(28px)'], ['bottom', 'BOTTOM', 'rotateX(-90deg) translateZ(28px)'],
];

/** Outward face normals in the cube's CSS frame (x right, y down, z towards the viewer). */
export const FACE_NORMALS: Record<string, [number, number, number]> = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, -1, 0], bottom: [0, 1, 0] };

export class ViewCube {
  readonly el: HTMLDivElement;
  private cube: HTMLDivElement;
  private nav: NavMode = 'orbit';
  constructor(host: HTMLElement, hooks: ViewCubeHooks) {
    this.el = document.createElement('div');
    this.el.className = 'viewcube-wrap';
    this.el.dataset.testid = 'viewcube';
    const scene = document.createElement('div');
    scene.className = 'viewcube';
    this.cube = document.createElement('div');
    this.cube.className = 'vc-cube';
    for (const [name, label, tf] of FACES) {
      const f = document.createElement('button');
      f.className = `vc-face vc-${name}`;
      f.textContent = label;
      f.dataset.view = name;
      f.dataset.tip = `Look at the ${label.toLowerCase()} of the model`;
      f.style.transform = tf;
      this.cube.append(f);
    }
    scene.append(this.cube);
    // In a straight-on view the neighbouring faces are edge-on (unclickable), so arrows step to the adjacent face.
    const arrows: [ViewStep, string, string][] = [['up', '▲', 'Turn the view up 90°'], ['down', '▼', 'Turn the view down 90°'], ['left', '◀', 'Turn the view left 90°'], ['right', '▶', 'Turn the view right 90°']];
    for (const [st, glyph, tip] of arrows) {
      const a = document.createElement('button');
      a.className = `vc-arrow vc-arrow-${st}`;
      a.textContent = glyph;
      a.dataset.step = st;
      a.dataset.tip = tip;
      a.addEventListener('click', (e) => { e.stopPropagation(); hooks.step?.(st); });
      scene.append(a);
    }
    // Drag the cube to orbit.
    let drag: { x: number; y: number; moved: boolean } | null = null;
    scene.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; });
    window.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 2) { drag.moved = true; hooks.orbitBy?.(dx * 0.01, dy * 0.01); drag.x = e.clientX; drag.y = e.clientY; } });
    window.addEventListener('pointerup', () => { setTimeout(() => (drag = null), 0); });
    scene.addEventListener('click', (e) => { if (drag?.moved) return; const v = (e.target as HTMLElement).closest<HTMLElement>('[data-view]')?.dataset.view as ViewName | undefined; if (v) hooks.view(v); });
    const bar = document.createElement('div');
    bar.className = 'vc-bar';
    const mk = (label: string, tip: string, data: Record<string, string>, run: () => void) => {
      const b = document.createElement('button');
      b.className = 'vc-btn';
      b.textContent = label;
      b.dataset.tip = tip;
      Object.assign(b.dataset, data);
      b.addEventListener('click', run);
      bar.append(b);
      return b;
    };
    mk('⌂', 'Home view', { view: 'home' }, () => hooks.view('home'));
    mk('Iso', 'Isometric view', { view: 'iso' }, () => hooks.view('iso'));
    mk('Fit', 'Zoom to fit everything', { action3d: 'fit' }, () => hooks.fit());
    const modes: [NavMode, string, string][] = [['orbit', 'Orbit', 'Left-drag orbits (default)'], ['pan', 'Pan', 'Left-drag pans the view'], ['zoom', 'Zoom', 'Left-drag zooms in and out']];
    const btns = modes.map(([m, label, tip]) => mk(label, `${tip} · wheel zooms, right-drag pans`, { nav: m }, () => { this.nav = m; hooks.nav(m); sync(); }));
    const sync = () => btns.forEach((b) => b.classList.toggle('active', b.dataset.nav === this.nav));
    sync();
    this.el.append(scene, bar);
    host.append(this.el);
  }
  get navMode(): NavMode { return this.nav; }
  /** Camera orientation quaternion (three.js world, Y up) → cube shows the world axes as the camera sees them. */
  private lastTf = '';
  update(q: { x: number; y: number; z: number; w: number }): void {
    const m = cubeMatrix(q);
    const tf = `matrix3d(${m.map((v) => +v.toFixed(5)).join(',')})`;
    if (tf === this.lastTf) return; // called every frame: only touch the DOM (style, classes) when the camera turned
    this.lastTf = tf;
    this.cube.style.transform = tf;
    // Only faces turned towards the viewer take clicks. Chrome still hit-tests back-facing (backface-hidden) faces in
    // a preserve-3d cube, so a hidden RIGHT face sat over BOTTOM and swallowed its clicks.
    for (const f of this.cube.querySelectorAll<HTMLElement>('.vc-face')) {
      const n = FACE_NORMALS[f.dataset.view as ViewName];
      const z = m[2] * n[0] + m[6] * n[1] + m[10] * n[2]; // CSS view-space z of the face normal (column-major)
      const front = z > 0.08;
      f.classList.toggle('vc-back', !front);
      f.tabIndex = front ? 0 : -1;
    }
  }
}

/** Right-side dock column (Phase 7 fix): Browser, Inspect, Assembly, BOM and Sheet metal live here as collapsible
 * sections instead of floating over the 3D view. The 3D canvas shrinks to make room (it is a grid column, not an
 * overlay), so nothing covers the ViewCube, Iso / Fit or the model. The dock itself collapses to a thin strip. */
export class Dock {
  readonly el = document.createElement('aside');
  readonly body = document.createElement('div');
  private toggle = document.createElement('button');
  collapsed = false;
  private onLayout: () => void;
  constructor(workspace: HTMLElement, onLayout: () => void) {
    this.onLayout = onLayout;
    this.el.className = 'dock';
    this.el.dataset.testid = 'dock';
    this.el.setAttribute('aria-label', 'Panels');
    const head = document.createElement('div');
    head.className = 'dock-head';
    this.toggle.className = 'dock-toggle';
    this.toggle.dataset.dock = 'toggle';
    this.toggle.addEventListener('click', () => this.setCollapsed(!this.collapsed));
    head.append(this.toggle);
    this.body.className = 'dock-body';
    this.el.append(head, this.body);
    workspace.append(this.el);
    workspace.classList.add('with-dock');
    this.setCollapsed(false);
  }
  /** A section host, in the order they are added. */
  section(name: string): HTMLElement {
    const s = document.createElement('div');
    s.className = 'dock-section';
    s.dataset.section = name;
    this.body.append(s);
    return s;
  }
  setCollapsed(c: boolean): void {
    this.collapsed = c;
    this.el.classList.toggle('collapsed', c);
    this.el.parentElement?.classList.toggle('dock-collapsed', c);
    this.toggle.textContent = c ? '◀' : 'Panels ▶';
    this.toggle.dataset.tip = c ? 'Show the panel dock (Browser, Inspect, Assembly, BOM, Sheet metal)' : 'Hide the panel dock — the 3D view gets the room';
    this.toggle.setAttribute('aria-expanded', String(!c));
    this.onLayout();
  }
}

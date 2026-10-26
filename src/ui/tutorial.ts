/** First-run guided tutorial (Phase 7): sketch → constrain → extrude → fillet → drawing. A small card in the corner
 * (not modal: the app stays usable), each step ticks itself off when the model shows it was done, "Show me" first opens the
 * right ribbon tab, highlights the control and explains it; a second click ("Do it for me") does the step, Skip ends it, and Help → Tutorial reopens it. Completion / skip is remembered in browser storage. */
export interface TutorialStep { id: string; title: string; body: string; /** element(s) to highlight */ target?: string; /** ribbon tab holding the target */ tab?: string; /** extra explanation shown by "Show me" */ how?: string; done(): boolean; demo(): void | Promise<void> }
export const TUTORIAL_KEY = 'maker-cad.tutorial.v1';

export interface TutorialHooks {
  /** called whenever the tutorial opens (e.g. start loading the solid kernel in the background) */
  onOpen?(): void;
  /** make the step's control visible (switch ribbon tab) */
  reveal?(step: TutorialStep): void;
}

export class Tutorial {
  el: HTMLElement | null = null;
  index = 0;
  private steps: TutorialStep[];
  private storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private glow: Element[] = [];
  /** "Show me" was pressed once on this step: the control is highlighted and the next press does the step. */
  shown = false;
  private hooks: TutorialHooks;
  private revealedAt = -1;
  constructor(steps: TutorialStep[], storage: Pick<Storage, 'getItem' | 'setItem'> | null, hooks: TutorialHooks = {}) { this.steps = steps; this.storage = storage; this.hooks = hooks; }
  get seen(): boolean { try { return !!this.storage?.getItem(TUTORIAL_KEY); } catch { return true; } }
  get open(): boolean { return !!this.el; }
  get step(): TutorialStep { return this.steps[this.index]; }
  /** First run: open unless already finished or skipped. */
  maybeStart(): void { if (!this.seen) this.start(); }
  start(at = 0): void {
    this.index = at; this.shown = false; this.revealedAt = -1;
    try { this.hooks.onOpen?.(); } catch { /* warm-up is best effort */ }
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.className = 'tut-card'; this.el.dataset.testid = 'tutorial';
      this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-label', 'Tutorial');
      this.el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tut]'); if (b) void this.act(b.dataset.tut!); });
      document.body.append(this.el);
    }
    this.render();
  }
  private remember(v: string): void { try { this.storage?.setItem(TUTORIAL_KEY, v); } catch { /* private mode */ } }
  close(how: 'skipped' | 'finished'): void { this.remember(how); this.unglow(); this.el?.remove(); this.el = null; }
  /** Re-check the current step (called on every model change). */
  refresh(): void { if (this.el) this.render(); }
  async act(a: string): Promise<void> {
    if (a === 'skip') return this.close('skipped');
    if (a === 'finish') return this.close('finished');
    if (a === 'back') { this.index = Math.max(0, this.index - 1); this.shown = false; return this.render(); }
    if (a === 'next') { if (this.index < this.steps.length - 1) { this.index++; this.shown = false; this.render(); } return; }
    if (a === 'demo') {
      if (!this.shown) { this.shown = true; this.revealedAt = -1; this.render(); for (const g of this.glow) (g as HTMLElement).scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); return; }
      this.shown = false; await this.step.demo(); this.render();
    }
  }
  private unglow(): void { for (const g of this.glow) g.classList.remove('tut-glow', 'tut-glow-strong'); this.glow = []; }
  /** The step's highlighted controls (visible ones), for tests and the card. */
  targets(): HTMLElement[] { return this.glow as HTMLElement[]; }
  private render(): void {
    if (!this.el) return;
    const s = this.step, done = s.done(), last = this.index === this.steps.length - 1;
    this.unglow();
    // reveal (switch ribbon tab) once per step, or again after Show me, so the user can still browse other tabs
    if (!done && this.revealedAt !== this.index) { this.revealedAt = this.index; try { this.hooks.reveal?.(s); } catch { /* ignore */ } }
    if (s.target && !done) { this.glow = [...document.querySelectorAll(s.target)]; for (const g of this.glow) g.classList.add('tut-glow', ...(this.shown ? ['tut-glow-strong'] : [])); }
    this.el.dataset.step = s.id;
    this.el.innerHTML = `<div class="tut-step">Step ${this.index + 1} of ${this.steps.length}</div><h4>${s.title}</h4><div class="tut-body">${s.body}</div>${this.shown && !done ? `<div class="tut-how" data-tut="how">👉 ${s.how ?? 'The highlighted control does this step.'} Press <b>Do it for me</b> to have it done.</div>` : ''}
      <div class="tut-done" data-tut-state="${done ? 'done' : 'todo'}">${done ? '✓ Done' : ''}</div>
      <div class="tut-btns"><button data-tut="skip">Skip tutorial</button>${this.index ? '<button data-tut="back">Back</button>' : ''}<button data-tut="demo" ${done ? 'disabled' : ''}>${this.shown ? 'Do it for me' : 'Show me'}</button>${last ? `<button class="primary" data-tut="finish" ${done ? '' : 'disabled'}>Finish</button>` : `<button class="primary" data-tut="next" ${done ? '' : 'disabled'}>Next ▶</button>`}</div>`;
  }
}

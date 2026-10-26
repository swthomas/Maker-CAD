import type { DocumentState } from './types';

function cloneState(state: DocumentState): DocumentState {
  return structuredClone(state);
}

export class HistoryStack {
  private past: DocumentState[] = [];
  private future: DocumentState[] = [];
  private current: DocumentState;

  constructor(initial: DocumentState) {
    this.current = cloneState(initial);
  }

  get state(): DocumentState {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Commit a new document state (pushes previous onto undo stack). */
  commit(next: DocumentState): DocumentState {
    this.past.push(cloneState(this.current));
    this.current = cloneState(next);
    this.future = [];
    return this.current;
  }

  /** Mutate without creating history (e.g. live drag preview via replace). */
  replace(next: DocumentState): DocumentState {
    this.current = cloneState(next);
    return this.current;
  }

  undo(): DocumentState | null {
    if (!this.canUndo) return null;
    this.future.push(cloneState(this.current));
    this.current = this.past.pop()!;
    return this.current;
  }

  redo(): DocumentState | null {
    if (!this.canRedo) return null;
    this.past.push(cloneState(this.current));
    this.current = this.future.pop()!;
    return this.current;
  }
}

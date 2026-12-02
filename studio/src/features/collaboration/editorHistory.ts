import type * as Y from 'yjs';
import { getEditorRole, type EditorRole } from '../roles/roleStore';
import { noteToastEvent } from '../../../vendor/stacki/src/ui/toastRelevance';
interface Command {
  readonly role?: EditorRole;
  readonly undo: () => unknown;
  readonly redo: () => unknown;
  readonly coalesceKey?: string;
  /** The step's name when an app named it (docs/apps.md, "Undo labels"); shown when it is undone or redone. */
  label?: string;
}
/** Which steps the person could take now. */
export interface HistoryAvailability {
  readonly undo: boolean;
  readonly redo: boolean;
}
export class EditorHistory {
  private readonly past: Command[] = [];
  private readonly future: Command[] = [];
  private readonly listeners = new Set<() => void>();
  // One object per state, so a component reading it re-renders only when the answer changes.
  private available: HistoryAvailability = { undo: false, redo: false };
  private restoring = false;
  private last = 0;
  constructor(
    private readonly manager: Y.UndoManager,
    /** Resolves when no structural action is waiting for the server, so its undo step exists before one is taken. */
    private readonly settled: () => Promise<void> = () => Promise.resolve(),
  ) {
    manager.on('stack-item-added', (event) => {
      if (!this.restoring && event.type === 'undo') {
        this.record({ undo: () => manager.undo(), redo: () => manager.redo() }, true);
      }
    });
  }
  record(command: Command, source = false) {
    if (this.restoring) {
      return;
    }
    command = { ...command, role: getEditorRole() };
    if (!source) {
      this.manager.stopCapturing();
    }
    const previous = this.past.at(-1);
    if (command.coalesceKey && previous?.role === command.role && previous?.coalesceKey === command.coalesceKey && Date.now() - this.last < 600) {
      this.past[this.past.length - 1] = { ...command, undo: previous.undo };
    } else {
      this.past.push(command);
    }
    if (this.past.length > 200) {
      this.past.shift();
    }
    this.future.length = 0;
    this.last = Date.now();
    // A toast about an earlier step no longer describes the document (toastRelevance.ts).
    noteToastEvent('edit');
    this.announce();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  /** What Undo and Redo would do now, for their buttons. Stable between changes, so it is safe to read on every render. */
  availability(): HistoryAvailability {
    return this.available;
  }
  /**
   * Whether `direction` has a step to take and this role may take it: the same refusal `step` makes, known before it is asked for,
   * so a button is disabled instead of failing. A client never takes an admin's step back.
   */
  canStep(direction: 'undo' | 'redo'): boolean {
    const next = (direction === 'undo' ? this.past : this.future).at(-1);
    if (next === undefined || this.restoring) {
      return false;
    }
    return getEditorRole() !== 'client' || next.role === 'client';
  }
  /** Recomputes the answer, and tells the buttons when it changed. The role changing is one of the reasons it can. */
  announce() {
    const undo = this.canStep('undo');
    const redo = this.canStep('redo');
    if (undo === this.available.undo && redo === this.available.redo) {
      return;
    }
    this.available = { undo, redo };
    for (const listener of this.listeners) {
      listener();
    }
  }
  /** The newest step, so an edit can tell whether it made one. */
  newest(): object | undefined {
    return this.past.at(-1);
  }
  /** Names the newest step when it is not `before`: the edit just run made it. A step it folded into keeps its name. */
  labelNewest(before: object | undefined, label: string) {
    const newest = this.past.at(-1);
    if (newest === undefined || newest === before) {
      return;
    }
    newest.label = label;
  }
  /** Undoes or redoes one step; resolves with the step's label, when it has one. */
  async step(direction: 'undo' | 'redo'): Promise<string | undefined> {
    if (this.restoring) {
      return undefined;
    }
    await this.settled();
    if (this.restoring) {
      return undefined;
    }
    const from = direction === 'undo' ? this.past : this.future;
    const to = direction === 'undo' ? this.future : this.past;
    const command = from.pop();
    if (!command) {
      return undefined;
    }
    if (getEditorRole() === 'client' && command.role !== 'client') {
      from.push(command);
      throw new Error('Switch to Admin to undo or redo Admin changes.');
    }
    this.restoring = true;
    // Every route to undo and redo comes here (⌘Z, the buttons, a toast's Undo): a toast about the step is now untrue.
    noteToastEvent(direction);
    this.announce();
    try {
      await command[direction]();
      to.push(command);
      return command.label;
    } catch (error) {
      from.push(command);
      throw error;
    } finally {
      this.restoring = false;
      this.announce();
    }
  }
}

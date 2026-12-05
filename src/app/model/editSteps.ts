// Whether an edit of the open page continues the last undo step or starts its
// own (useHistoryPush in appHistory.ts records through here). Pure, so the rule
// that decides "one undo step or two" is the same in the app and in the tests
// that count steps (test/renderer/apps/appShortcutsOverrides.test.js).
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { AppHistory, StepFiles, UndoCommand } from '../appTypes';

/** Consecutive edits with one coalesce key closer together than this share a step. */
export const EDIT_COALESCE_WINDOW_MS = 800;

export type EditStepPlacement = 'continue' | 'new';

/**
 * `continue` when the edit joins the last step: the same coalesceKey within
 * EDIT_COALESCE_WINDOW_MS (typing bursts, dropdown hover-scrubs) and the last
 * step is a page edit. Structural edits (no key) always get their own step, and
 * so does a step that made files beside its page writes.
 */
export function editStepPlacement(
  history: Pick<AppHistory, 'past' | 'lastKey' | 'lastPush'>,
  coalesceKey: string | undefined,
  files: StepFiles | undefined,
  nowMs: number,
): EditStepPlacement {
  assert(files === undefined || coalesceKey === undefined, 'A step that made files is a step of its own');
  assert(Number.isFinite(nowMs), 'An edit is timed by a finite clock');
  if (coalesceKey === undefined) {
    return 'new';
  }
  if (coalesceKey !== history.lastKey) {
    return 'new';
  }
  if (nowMs - history.lastPush < EDIT_COALESCE_WINDOW_MS) {
    return history.past[history.past.length - 1]?.kind === 'edits' ? 'continue' : 'new';
  }
  return 'new';
}

/**
 * Records an already-performed change from outside the page model (useHistoryPush's
 * pushCommand) in the history `historyRef` holds. Consecutive commands sharing a coalesceKey
 * inside one burst (the same key, EDIT_COALESCE_WINDOW_MS apart at most, the last step a command
 * with that key) are one step: a slider drag or a run of live CSS writes is a single ⌘Z. A
 * command with `fold` says itself what the two make; one without keeps the first undo (the
 * oldest state) and takes the newest redo. Outside the hook so tests count steps with the rule
 * the editor uses.
 */
export function recordCommand(historyRef: { readonly current: AppHistory }, command: Omit<UndoCommand, 'kind'>, nowMs: number): void {
  assert(Number.isFinite(nowMs), 'A command is timed by a finite clock');
  const history = historyRef.current; // The history's owner hands its cell: the one place a step is recorded.
  const last = history.past.length - 1;
  const previous = commandBurst(history, command.coalesceKey, nowMs);
  history.future = [];
  history.lastKey = command.coalesceKey;
  history.lastPush = nowMs;
  if (previous !== undefined) {
    if (command.fold === undefined) {
      previous.redo = command.redo;
      if (command.label !== undefined) {
        previous.label = command.label;
        previous.labelRef = command.labelRef;
      }
      return;
    }
    const folded = command.fold(previous);
    if (folded !== undefined) {
      history.past[last] = { kind: 'cmd', coalesceKey: command.coalesceKey, fold: command.fold, ...folded };
      return;
    }
  }
  history.past.push({ kind: 'cmd', ...command });
  if (history.past.length > LIMITS.undoEntriesMax) {
    history.past.shift();
  }
}

// The last step, when a command with `coalesceKey` at `nowMs` continues its burst: the same key,
// inside the window, and the last step a command of that key.
function commandBurst(history: AppHistory, coalesceKey: string | undefined, nowMs: number): UndoCommand | undefined {
  if (coalesceKey === undefined) {
    return undefined;
  }
  if (coalesceKey !== history.lastKey) {
    return undefined;
  }
  if (nowMs - history.lastPush < EDIT_COALESCE_WINDOW_MS) {
    const previous = history.past[history.past.length - 1];
    if (previous?.kind === 'cmd') {
      return previous.coalesceKey === coalesceKey ? previous : undefined;
    }
  }
  return undefined;
}

// One undo step an app opens around several changes (`stacki.history.step`,
// docs/apps.md "Undo steps"): every file change and every project-scope storage
// write between `history.begin` and `history.end` is one step. Undo puts back
// the files and the stored values together, redo makes them again, and a step
// that fails or is aborted puts back what it had already changed, so the
// project never keeps half a step.
//
// Why storage joins undo only inside a step: an app that keeps settings in
// project storage and writes files from them needs the two to move together,
// but an app that uses storage for its own bookkeeping (pins, a cache) would be
// surprised to see ⌘Z change it. A bare `storage.set` stays outside undo.
//
// The step's state lives here, keyed by the app's session (one frame), and is
// gone with it: a frame that closes, reloads or crashes mid-step has its step
// put back (`abandonAppStep`). Changes inside a step run one at a time, in the
// order they arrived, so each path's state before the step is the first one
// seen and its state after is the last.
//
// Each host records the finished step its own way (`AppHostCommands.recordStep`):
// Desktop as a command in the editor's history, whose burst rule folds steps
// with one `merge` key into one (useHistoryPush, appHistory.ts). Studio keeps no
// step for app changes (its history is the shared document's), so there a step
// still groups and rolls back, and is not undoable.
import { assert } from '../../../shared/core/assert';
import { APP_FILE_LIMITS, type AppFileAnswer, type AppFileOperation, type AppFileState } from '../../../shared/properties/appFiles';
import type { AppsResult } from '../../../shared/properties/apps';
import type { AppEditOutcome, AppStepBegin, AppStepOutcome } from '../../../shared/properties/appsRpc';
import type { AppHostCommands, AppSession } from './appRpcHost';

/** A finished step as a host records it. */
export interface AppHostStep {
  readonly label: string;
  /** Steps with one key fold under the host's burst rule; undefined never folds. Namespaced by app. */
  readonly mergeKey: string | undefined;
  /** The base64 characters the step's file states hold, for the host's undo memory bound. */
  readonly snapshotChars: number;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

/** What a change inside a step answers when it ran: the step records it. */
type StepFileAnswer = AppsResult<AppFileAnswer>;

/** A path's or a key's value before the step and after it. */
interface Span<T> {
  readonly before: T;
  readonly after: T;
}

/** What a step changed, by path and by project storage key: everything undo and redo need. */
interface StepChanges {
  readonly files: ReadonlyMap<string, Span<AppFileState>>;
  readonly storage: ReadonlyMap<string, Span<string | undefined>>;
}

/** An open step. Its maps and `failure` change as the step's changes run, one at a time. */
interface OpenStep {
  readonly appId: string;
  readonly begin: AppStepBegin;
  readonly host: AppHostCommands;
  readonly files: Map<string, Span<AppFileState>>;
  readonly storage: Map<string, Span<string | undefined>>;
  /** The first change that failed: the step is put back at its end, and later changes are refused. */
  failure: string | undefined;
  /** The step's changes, chained so they run in order; `history.end` waits for the last. */
  queue: Promise<unknown>;
}

/** A recorded step's identity, for folding: which app made it, its name, and what it changed. */
interface RecordedStep {
  readonly appId: string;
  readonly host: AppHostCommands;
  readonly begin: AppStepBegin;
  readonly changes: StepChanges;
}

const openSteps = new WeakMap<AppSession, OpenStep>();
/** Each recorded step's undo function, to what it undoes: how `foldAppSteps` knows the two steps it joins. */
const recordedSteps = new WeakMap<() => unknown, RecordedStep>();

/** Whether the app has a step open: node edits and the app's own undo wait for it to end. */
export function stepOpen(session: AppSession): boolean {
  return openSteps.has(session);
}

/** `history.begin`. A step does not nest: one already open is the app's mistake, answered as an error. */
export function beginAppStep(session: AppSession, host: AppHostCommands, begin: AppStepBegin): AppEditOutcome {
  if (openSteps.has(session)) {
    throw new Error('A step is already open: history.step does not nest, and one frame runs one step at a time');
  }
  openSteps.set(session, {
    appId: session.app.manifest.id,
    begin,
    host,
    files: new Map(),
    storage: new Map(),
    failure: undefined,
    queue: Promise.resolve(),
  });
  return { applied: true };
}

/**
 * `history.end`. `commit` keeps the step (recorded by the host when it records steps), unless a
 * change in it failed: then everything is put back and the answer says why. `abort` puts
 * everything back. Either way the step is closed.
 */
export async function endAppStep(session: AppSession, outcome: AppStepOutcome): Promise<AppEditOutcome> {
  const step = openSteps.get(session);
  if (step === undefined) {
    throw new Error('No step is open: call history.begin first');
  }
  // Closed before waiting, so the step is ended once even when the frame goes while it ends; a
  // change that arrives from now on is outside the step.
  openSteps.delete(session);
  await step.queue.catch(() => undefined); // A change's own error was already answered to the app.
  const changes: StepChanges = { files: step.files, storage: step.storage };
  switch (outcome) {
    case 'abort':
      await putBack(step.host, step.appId, changes);
      return { applied: true };
    case 'commit': {
      if (step.failure !== undefined) {
        await putBack(step.host, step.appId, changes);
        return { applied: false, reason: step.failure };
      }
      if (changes.files.size + changes.storage.size === 0) {
        return { applied: true }; // Nothing changed: no step to undo.
      }
      step.host.recordStep?.(recordedStep(step.appId, step.host, step.begin, changes));
      return { applied: true };
    }
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

/** A change the app asked for inside the open step was refused before it ran: the step fails, as if it had run and been refused. */
export function failOpenStep(session: AppSession, reason: string): void {
  const step = openSteps.get(session);
  if (step !== undefined) {
    step.failure ??= reason;
  }
}

/** The project is closing: an open step is dropped without a write, since the host may already be the next project's. */
export function forgetAppStep(session: AppSession): void {
  openSteps.delete(session);
}

/** The app's frame went (closed, reloaded, crashed) with a step open: it is put back, as an abort would. */
export async function abandonAppStep(session: AppSession): Promise<void> {
  if (openSteps.has(session)) {
    await endAppStep(session, 'abort');
  }
}

/**
 * A file change inside the open step: run without an undo step of its own (the host's `run`
 * with `undo: none`), then recorded into the step. Undefined when no step is open.
 */
export function stepFileChange(session: AppSession, operation: AppFileOperation, run: () => Promise<StepFileAnswer>): Promise<StepFileAnswer> | undefined {
  assert(operation.kind !== 'list', 'A listing is not a change');
  assert(operation.kind !== 'read', 'A read is not a change');
  const step = openSteps.get(session);
  if (step === undefined) {
    return undefined;
  }
  return inOrder(session, async () => {
    if (step.failure !== undefined) {
      return { ok: false, message: earlierFailure(step.failure) };
    }
    const answer = await run();
    if (!answer.ok) {
      step.failure = answer.message;
      return answer;
    }
    assert(answer.value.kind === 'changed', 'A change answers with the change');
    const change = answer.value.change;
    assert(change.before.length === change.after.length, 'A change records each path before and after');
    const touched = new Set([...step.files.keys(), ...change.paths]);
    if (touched.size > APP_FILE_LIMITS.restorePathsMax) {
      // Past the bound one undo step restores: this change is put back now (it alone is within
      // the bound), so the step's own put-back stays within it too.
      await restoreNow(step, change.before);
      step.failure = `One step changes at most ${APP_FILE_LIMITS.restorePathsMax} paths; this one reached ${touched.size}`; // i18n-ignore: refusal returned to the app over the SDK for its developer, never drawn by Stacki.
      return { ok: false, message: step.failure };
    }
    for (const [index, before] of change.before.entries()) {
      const after = change.after[index];
      assert(after !== undefined, 'Each path has its state after the change');
      assert(after.path === before.path, 'A change records one path before and after at one index');
      step.files.set(before.path, { before: step.files.get(before.path)?.before ?? before, after });
    }
    assert(step.files.size <= APP_FILE_LIMITS.restorePathsMax, 'An open step holds at most the paths one undo step restores');
    return answer;
  });
}

/**
 * A project-scope storage write inside the open step: the key's value before the step is read
 * the first time the step writes it. Undefined when no step is open; local values never join a
 * step (they are this person's, not the project's).
 */
export function stepStorageSet(session: AppSession, key: string, value: string | undefined): Promise<AppEditOutcome> | undefined {
  const step = openSteps.get(session);
  if (step === undefined) {
    return undefined;
  }
  return inOrder(session, async () => {
    if (step.failure !== undefined) {
      return { applied: false, reason: earlierFailure(step.failure) };
    }
    const before = step.storage.has(key) ? step.storage.get(key)?.before : await step.host.storage.get(step.appId, 'project', key);
    const outcome = await step.host.storage.set(step.appId, 'project', key, value, 'app');
    if (!outcome.applied) {
      step.failure = outcome.reason;
      return outcome;
    }
    step.storage.set(key, { before, after: value });
    return outcome;
  });
}

// Runs one change after the step's earlier ones. A change that throws marks the step failed,
// so it is put back at its end, and the error still reaches the app.
function inOrder<T>(session: AppSession, change: () => Promise<T>): Promise<T> {
  const step = openSteps.get(session);
  assert(step !== undefined, 'A change joins a step that is open');
  const next = step.queue.then(change, change);
  step.queue = next.catch((error: unknown) => {
    step.failure ??= error instanceof Error ? error.message : String(error);
  });
  return next;
}

async function restoreNow(step: OpenStep, states: readonly AppFileState[]): Promise<void> {
  const files = step.host.files;
  assert(files !== undefined, 'A change that ran has the host that ran it');
  const restored = await files.run(step.appId, { kind: 'restore', states }, { kind: 'none' });
  if (!restored.ok) {
    throw new Error(restored.message);
  }
}

function earlierFailure(reason: string): string {
  return `An earlier change in this step failed, so it will be put back: ${reason}`; // i18n-ignore: refusal returned to the app over the SDK for its developer, never drawn by Stacki.
}

// A finished step as the host records it: undo puts back each path and key as the step found
// it, redo makes them as the step left them.
function recordedStep(appId: string, host: AppHostCommands, begin: AppStepBegin, changes: StepChanges): AppHostStep {
  const undo = (): Promise<void> => putBack(host, appId, changes);
  const redo = (): Promise<void> => apply(host, appId, changes, 'after');
  recordedSteps.set(undo, { appId, host, begin, changes });
  return {
    label: begin.label,
    mergeKey: begin.merge === undefined ? undefined : `app-step:${appId}:${begin.merge}`,
    snapshotChars: snapshotChars(changes),
    undo,
    redo,
  };
}

/**
 * `later` folded after the step whose `undo` is `earlierUndo`, when the host's burst rule joins
 * them: one step that undoes both and redoes both, named as the later one. Undefined when either
 * is not an app step, they are two apps' steps, or together they touch more paths than one undo
 * step restores: then `later` stands on its own.
 */
export function foldAppSteps(later: AppHostStep, earlierUndo: () => unknown): AppHostStep | undefined {
  const earlier = recordedSteps.get(earlierUndo);
  const last = recordedSteps.get(later.undo);
  if (earlier === undefined) {
    return undefined;
  }
  if (last === undefined) {
    return undefined;
  }
  if (earlier.appId !== last.appId) {
    return undefined;
  }
  const folded = foldChanges(earlier.changes, last.changes);
  if (folded.files.size > APP_FILE_LIMITS.restorePathsMax) {
    return undefined;
  }
  return recordedStep(last.appId, last.host, last.begin, folded);
}

/** Two steps, one after the other, as one: each path's first state before and last state after. */
function foldChanges(earlier: StepChanges, later: StepChanges): StepChanges {
  return { files: foldSpans(earlier.files, later.files), storage: foldSpans(earlier.storage, later.storage) };
}

function foldSpans<T>(earlier: ReadonlyMap<string, Span<T>>, later: ReadonlyMap<string, Span<T>>): ReadonlyMap<string, Span<T>> {
  const folded = new Map(earlier);
  for (const [name, span] of later) {
    const first = earlier.get(name);
    folded.set(name, first === undefined ? span : { before: first.before, after: span.after });
  }
  assert(folded.size >= earlier.size, 'A fold keeps every earlier path');
  assert(folded.size >= later.size, 'A fold keeps every later path');
  return folded;
}

function putBack(host: AppHostCommands, appId: string, changes: StepChanges): Promise<void> {
  return apply(host, appId, changes, 'before');
}

// Sets every path and key to its state on one side of the step. Written as the history, not as
// the app, so the app hears the change as `origin: 'other'` and reloads what it shows.
async function apply(host: AppHostCommands, appId: string, changes: StepChanges, side: keyof Span<unknown>): Promise<void> {
  if (changes.files.size > 0) {
    const files = host.files;
    assert(files !== undefined, 'A step that changed files has the host that changed them');
    const states = [...changes.files.values()].map((span) => span[side]);
    const restored = await files.run(appId, { kind: 'restore', states }, { kind: 'none' });
    if (!restored.ok) {
      throw new Error(restored.message);
    }
  }
  for (const [key, span] of changes.storage) {
    const outcome = await host.storage.set(appId, 'project', key, span[side], 'history');
    if (!outcome.applied) {
      throw new Error(outcome.reason);
    }
  }
}

function snapshotChars(changes: StepChanges): number {
  let chars = 0;
  for (const span of changes.files.values()) {
    for (const state of [span.before, span.after]) {
      if (state.kind === 'file') {
        chars += state.base64.length;
      }
    }
  }
  assert(chars >= 0, 'A snapshot has a size');
  return chars;
}

// One change to a project's text files, written as one step and undone as one. A step names each file with
// its text before and after (undefined: the file is not there), is written only while every file still holds
// its "before", and is read back to confirm it holds its "after". A step that fails part way is put back in
// reverse. Undo runs the same step backwards under the same checks. The host keeps the steps; a screen holds
// only a name for one, so undo can never write chosen text. Shared by the site settings and redirects
// services; the host's port is how text reaches disk (the document actors on Desktop).
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';

export const TEXT_STEP_LIMITS = {
  /** Files one step writes: a setting is one file, a redirect is one file. */
  filesMax: 4,
} as const satisfies Record<string, number>;

export interface TextChange {
  readonly file: string;
  readonly before: string | undefined;
  readonly after: string | undefined;
}

export type PortFailure = 'changed' | 'exists' | 'filesystem';

/** The host's way to a project's text files. */
export interface TextFilePort {
  /** The text the host holds for a file; undefined when there is none. Throws for a file that cannot be edited. */
  readonly readText: (file: string) => string | undefined;
  /** Replaces a text only while it still holds `before`. */
  readonly writeText: (file: string, before: string, after: string) => Result<void, PortFailure>;
  /** Makes a text file only where there is none. */
  readonly createText: (file: string, text: string) => Result<void, PortFailure>;
  /** Removes a text file only while it still holds `text`. */
  readonly removeText: (file: string, text: string) => Result<void, PortFailure>;
}

export type StepFailure = 'changed' | 'filesystem';

function failureOf(failure: PortFailure): StepFailure {
  return failure === 'filesystem' ? 'filesystem' : 'changed';
}

function move(port: TextFilePort, file: string, from: string | undefined, to: string | undefined): Result<void, PortFailure> {
  if (from === to) {
    return ok(undefined);
  }
  if (from === undefined) {
    assert(to !== undefined, 'A move between two texts has a target');
    return port.createText(file, to);
  }
  return to === undefined ? port.removeText(file, from) : port.writeText(file, from, to);
}

function run(port: TextFilePort, changes: readonly TextChange[], direction: 'forward' | 'back'): Result<void, StepFailure> {
  assert(changes.length > 0, 'A step changes something');
  assert(changes.length <= TEXT_STEP_LIMITS.filesMax, 'A step is a few files');
  const ordered = direction === 'forward' ? changes : [...changes].reverse();
  const from = (change: TextChange): string | undefined => (direction === 'forward' ? change.before : change.after);
  const to = (change: TextChange): string | undefined => (direction === 'forward' ? change.after : change.before);
  for (const change of ordered) {
    if (port.readText(change.file) !== from(change)) {
      return err('changed');
    }
  }
  const done: TextChange[] = [];
  for (const change of ordered) {
    const result = move(port, change.file, from(change), to(change));
    if (!result.ok) {
      let failures = 0;
      for (const previous of done.reverse()) {
        if (!move(port, previous.file, to(previous), from(previous)).ok) {
          failures += 1;
        }
      }
      if (failures > 0) {
        console.warn(`A change failed at ${change.file} and ${failures} earlier files could not be put back.`);
      }
      return err(failureOf(result.error));
    }
    done.push(change);
  }
  // Read back: what is on disk is what the step wrote.
  for (const change of ordered) {
    if (port.readText(change.file) !== to(change)) {
      return err('changed');
    }
  }
  return ok(undefined);
}

export function applyTextStep(port: TextFilePort, changes: readonly TextChange[]): Result<void, StepFailure> {
  return run(port, changes, 'forward');
}

export function revertTextStep(port: TextFilePort, changes: readonly TextChange[]): Result<void, StepFailure> {
  return run(port, changes, 'back');
}

export interface TextUndoStep {
  readonly root: string;
  readonly changes: readonly TextChange[];
}

/** The steps a host can undo, the oldest dropped past the bound. */
export class TextUndoStore {
  private readonly steps = new Map<string, TextUndoStep>();

  constructor(private readonly entriesMax: number) {
    assert(entriesMax > 0, 'An undo store keeps at least one step');
  }

  record(step: TextUndoStep): string {
    assert(step.changes.length > 0, 'An undo step changes something');
    const token = randomUUID();
    this.steps.set(token, step);
    for (const oldest of this.steps.keys()) {
      if (this.steps.size <= this.entriesMax) {
        break;
      }
      this.steps.delete(oldest);
    }
    assert(this.steps.size <= this.entriesMax, 'The undo store is bounded');
    return token;
  }

  get(token: string): TextUndoStep | undefined {
    return this.steps.get(token);
  }
}

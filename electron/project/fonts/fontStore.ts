// Writing one font setup, and undoing it as one step. A step is new font files (binary, created only where
// nothing is) and text edits (astro.config, a head component), each with its text before and after. It is
// written in a safe order, files first and text after, only while every text still holds its "before"; a step
// that fails part way is put back in reverse. Undo runs the same step backwards: texts restored, then the
// files it made removed, each only while it still holds the bytes the step wrote. The host keeps the steps;
// a screen holds only a name for one, so undo can never write chosen bytes.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import type { Digest } from '../../../shared/core/brand';
import { err, ok, type Result } from '../../../shared/core/result';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type { FontError } from '../../../shared/properties/fonts/fontsContract';

export type FontFileChange =
  | { readonly kind: 'text'; readonly file: string; readonly before: string; readonly after: string }
  | { readonly kind: 'binary'; readonly file: string; readonly bytes: Uint8Array; readonly digest: Digest };

export type PortFailure = 'changed' | 'exists' | 'filesystem';

/** The host's way to the project's files: Desktop writes text through its document actors. */
export interface FontFilePort {
  /** The text the host holds for a file; undefined when there is none. Throws for a file that cannot be edited. */
  readonly readText: (file: string) => string | undefined;
  /** Replaces a text only while it still holds `before`. */
  readonly writeText: (file: string, before: string, after: string) => Result<void, PortFailure>;
  /** Makes a file only where there is none. */
  readonly createFile: (file: string, bytes: Uint8Array) => Result<void, PortFailure>;
  /** Removes a file only while it still holds the bytes with this digest. */
  readonly removeFile: (file: string, digest: Digest) => Result<void, PortFailure>;
}

/** The step in the order it is written: files first, then texts in the order given. */
function ordered(changes: readonly FontFileChange[]): readonly FontFileChange[] {
  return [...changes.filter((change) => change.kind === 'binary'), ...changes.filter((change) => change.kind === 'text')];
}

function forward(port: FontFilePort, change: FontFileChange): Result<void, PortFailure> {
  return change.kind === 'binary' ? port.createFile(change.file, change.bytes) : port.writeText(change.file, change.before, change.after);
}

function backward(port: FontFilePort, change: FontFileChange): Result<void, PortFailure> {
  return change.kind === 'binary' ? port.removeFile(change.file, change.digest) : port.writeText(change.file, change.after, change.before);
}

function failureOf(failure: PortFailure): FontError {
  return { code: failure === 'filesystem' ? 'filesystem' : 'changed' };
}

export function applyStep(port: FontFilePort, changes: readonly FontFileChange[]): Result<void, FontError> {
  assert(changes.length > 0, 'A step changes something');
  assert(changes.length <= FONT_LIMITS.batchFilesMax + 4, 'A step is one setup');
  for (const change of changes) {
    if (change.kind === 'text' && port.readText(change.file) !== change.before) {
      return err({ code: 'changed' });
    }
  }
  return run(port, ordered(changes), forward, backward);
}

export function revertStep(port: FontFilePort, changes: readonly FontFileChange[]): Result<void, FontError> {
  assert(changes.length > 0, 'A step changes something');
  for (const change of changes) {
    if (change.kind === 'text' && port.readText(change.file) !== change.after) {
      return err({ code: 'changed' });
    }
  }
  return run(port, [...ordered(changes)].reverse(), backward, forward);
}

function run(
  port: FontFilePort,
  changes: readonly FontFileChange[],
  apply: (port: FontFilePort, change: FontFileChange) => Result<void, PortFailure>,
  undo: (port: FontFilePort, change: FontFileChange) => Result<void, PortFailure>,
): Result<void, FontError> {
  const done: FontFileChange[] = [];
  for (const change of changes) {
    const result = apply(port, change);
    if (!result.ok) {
      let failures = 0;
      for (const previous of done.reverse()) {
        if (!undo(port, previous).ok) {
          failures += 1;
        }
      }
      if (failures > 0) {
        console.warn(`A font step failed at ${change.file} and ${failures} earlier changes could not be put back.`);
      }
      return err(failureOf(result.error));
    }
    done.push(change);
  }
  return ok(undefined);
}

export interface FontUndoStep {
  readonly root: string;
  readonly changes: readonly FontFileChange[];
}

export class FontUndoStore {
  private readonly steps = new Map<string, FontUndoStep>();

  record(step: FontUndoStep): string {
    assert(step.changes.length > 0, 'An undo step changes something');
    const token = randomUUID();
    this.steps.set(token, step);
    for (const oldest of this.steps.keys()) {
      if (this.steps.size <= FONT_LIMITS.undoEntriesMax) {
        break;
      }
      this.steps.delete(oldest);
    }
    assert(this.steps.size <= FONT_LIMITS.undoEntriesMax, 'The undo store is bounded');
    return token;
  }

  get(token: string): FontUndoStep | undefined {
    return this.steps.get(token);
  }
}

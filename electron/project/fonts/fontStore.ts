// Writing one font setup, and undoing it as one step. A step is new font files (binary, created only where
// nothing is) and text edits (astro.config, a head component), each with its text before and after. It is
// written in a safe order, files first and text after, only while every text still holds its "before"; a step
// that fails part way is put back in reverse. Undo runs the same step backwards: texts restored, then the
// files it made removed, each only while it still holds the bytes the step wrote. A step may also delete font
// files (a removed font, a replaced face): deletions run last, and their bytes are kept in the step so undo can
// make them again. Every step is noted in the recovery journal (fontJournal.ts) before its first write and the
// note is removed after its last, so a crash midway is found next time. The host keeps the steps; a screen holds
// only a name for one, so undo can never write chosen bytes.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import type { Digest } from '../../../shared/core/brand';
import { err, ok, type Result } from '../../../shared/core/result';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type { FontError } from '../../../shared/properties/fonts/fontsContract';
import { textDigest } from '../seo/seoFiles';
import type { JournalInput, StepJournal } from './fontJournal';

export type FontFileChange =
  | { readonly kind: 'text'; readonly file: string; readonly before: string; readonly after: string }
  | { readonly kind: 'binary'; readonly file: string; readonly bytes: Uint8Array; readonly digest: Digest }
  /** A font file taken out; its bytes are kept to put it back. */
  | { readonly kind: 'delete'; readonly file: string; readonly bytes: Uint8Array; readonly digest: Digest };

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

/** The step in the order it is written: new files first, then texts in the order given, then deletions. */
function ordered(changes: readonly FontFileChange[]): readonly FontFileChange[] {
  return [
    ...changes.filter((change) => change.kind === 'binary'),
    ...changes.filter((change) => change.kind === 'text'),
    ...changes.filter((change) => change.kind === 'delete'),
  ];
}

function forward(port: FontFilePort, change: FontFileChange): Result<void, PortFailure> {
  switch (change.kind) {
    case 'binary':
      return port.createFile(change.file, change.bytes);
    case 'delete':
      return port.removeFile(change.file, change.digest);
    case 'text':
      return port.writeText(change.file, change.before, change.after);
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

function backward(port: FontFilePort, change: FontFileChange): Result<void, PortFailure> {
  switch (change.kind) {
    case 'binary':
      return port.removeFile(change.file, change.digest);
    case 'delete':
      return port.createFile(change.file, change.bytes);
    case 'text':
      return port.writeText(change.file, change.after, change.before);
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
}

/** How a step is noted in the journal, written forwards or backwards. */
function journalEntries(changes: readonly FontFileChange[], direction: 'forward' | 'backward'): readonly JournalInput[] {
  return changes.map((change): JournalInput => {
    const creates = (change.kind === 'binary') === (direction === 'forward');
    switch (change.kind) {
      case 'text':
        return direction === 'forward'
          ? { file: change.file, before: { kind: 'text', text: change.before }, after: textDigest(change.after) }
          : { file: change.file, before: { kind: 'text', text: change.after }, after: textDigest(change.before) };
      case 'binary':
      case 'delete':
        return creates
          ? { file: change.file, before: { kind: 'absent' }, after: change.digest }
          : { file: change.file, before: { kind: 'bytes', bytes: change.bytes, digest: change.digest }, after: 'absent' };
      default: {
        const exhaustive: never = change;
        return exhaustive;
      }
    }
  });
}

function failureOf(failure: PortFailure): FontError {
  return { code: failure === 'filesystem' ? 'filesystem' : 'changed' };
}

export function applyStep(port: FontFilePort, changes: readonly FontFileChange[], journal: StepJournal): Result<void, FontError> {
  assert(changes.length > 0, 'A step changes something');
  assert(changes.length <= FONT_LIMITS.changesMax, 'A step is one bounded change');
  for (const change of changes) {
    if (change.kind === 'text' && port.readText(change.file) !== change.before) {
      return err({ code: 'changed' });
    }
  }
  return run(port, ordered(changes), { apply: forward, undo: backward }, journal, journalEntries(ordered(changes), 'forward'));
}

export function revertStep(port: FontFilePort, changes: readonly FontFileChange[], journal: StepJournal): Result<void, FontError> {
  assert(changes.length > 0, 'A step changes something');
  for (const change of changes) {
    if (change.kind === 'text' && port.readText(change.file) !== change.after) {
      return err({ code: 'changed' });
    }
  }
  const reversed = [...ordered(changes)].reverse();
  return run(port, reversed, { apply: backward, undo: forward }, journal, journalEntries(reversed, 'backward'));
}

interface Direction {
  readonly apply: (port: FontFilePort, change: FontFileChange) => Result<void, PortFailure>;
  readonly undo: (port: FontFilePort, change: FontFileChange) => Result<void, PortFailure>;
}

function run(
  port: FontFilePort,
  changes: readonly FontFileChange[],
  direction: Direction,
  journal: StepJournal,
  entries: readonly JournalInput[],
): Result<void, FontError> {
  assert(entries.length === changes.length, 'Every change is noted in the journal');
  // A step that cannot be noted is not started: without the note a crash could not be recovered.
  if (!journal.begin(entries).ok) {
    return err({ code: 'filesystem' });
  }
  const done: FontFileChange[] = [];
  for (const change of changes) {
    const result = direction.apply(port, change);
    if (!result.ok) {
      let failures = 0;
      for (const previous of done.reverse()) {
        if (!direction.undo(port, previous).ok) {
          failures += 1;
        }
      }
      if (failures === 0) {
        journal.finish();
      } else {
        // The note stays, so the next visit offers to put the rest back.
        console.warn(`A font step failed at ${change.file} and ${failures} earlier changes could not be put back.`);
      }
      return err(failureOf(result.error));
    }
    done.push(change);
  }
  journal.finish();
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

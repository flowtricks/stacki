// Writing a CMS source change, and undoing it. A step is every file it touches with the text before and after (no
// text: the file is absent), so adding a source (config, loader, new table) and one table gesture (a CSV and, for a
// column, the config's schema) are each one step. A step is written only while every file still holds its "before":
// a file changed elsewhere in the meantime (Excel, another editor, a collaborator) is never overwritten, and a step
// that fails part way puts back what it wrote.
//
// The host keeps the steps; the panel holds only a token, so undo can never be used to write chosen text. Paths are
// project-relative, so Studio's server, which answers each call in a fresh staging copy of the project, can undo a
// step another call wrote. The texts are the step's witness: a token applied to a project that does not hold its
// "after" is refused as changed.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

import { assert } from '../../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { err, ok, type Result } from '../../../shared/core/result';
import type { StepDirection } from '../../../shared/properties/cmsSources/csvSourceContract';
import { createProjectText, writeProjectText } from '../../documents/documentWrites';

export const SOURCE_STEP_LIMITS = {
  /** Steps kept for undo, oldest dropped first: as many as the app's own undo history keeps. */
  stepsMax: 100,
  filesPerStepMax: 4,
} as const satisfies Record<string, number>;

/** One file a step changes. `undefined` text is the file being absent. */
export interface FileChange {
  readonly file: string;
  readonly before: string | undefined;
  readonly after: string | undefined;
}

/** Why a step was not written: a file no longer holds what the step expects, or the disk refused. */
export type StepProblem = 'changed' | 'filesystem';

/** The text a project file holds now, or undefined when there is none. A file of any size a string can hold. */
export function readProjectFile(root: string, file: string): string | undefined {
  const absolute = insideProject(root, file);
  let size: number;
  try {
    size = fs.statSync(absolute).size;
  } catch {
    return undefined;
  }
  if (size > PLATFORM_LIMITS.stringUnitsMax) {
    throw new Error(`${file} is too large to change here.`);
  }
  return fs.readFileSync(absolute, 'utf8');
}

/** Writes every change, or none: refused when any file moved on, put back when the disk fails part way. */
export function writeStep(root: string, changes: readonly FileChange[]): Result<void, StepProblem> {
  assert(changes.length > 0, 'A step changes something');
  assert(changes.length <= SOURCE_STEP_LIMITS.filesPerStepMax, 'A step changes a few files');
  for (const change of changes) {
    if (readProjectFile(root, change.file) !== change.before) {
      return err('changed');
    }
  }
  const written: FileChange[] = [];
  try {
    for (const change of changes) {
      written.push(change);
      applyChange(root, change);
    }
  } catch (failure: unknown) {
    console.warn('A CMS source change could not be written.', String(failure));
    for (const change of written.reverse()) {
      try {
        applyChange(root, { file: change.file, before: readProjectFile(root, change.file), after: change.before });
      } catch (error: unknown) {
        console.warn('A file could not be put back.', change.file, String(error));
      }
    }
    return err('filesystem');
  }
  for (const change of changes) {
    assert(readProjectFile(root, change.file) === change.after, 'A written step reads back as written');
  }
  return ok(undefined);
}

function applyChange(root: string, change: FileChange): void {
  const absolute = insideProject(root, change.file);
  if (change.after === undefined) {
    // Removing is only ever the undo of a file a step created, and only while it holds what the step wrote.
    fs.rmSync(absolute);
    return;
  }
  if (change.before === undefined) {
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    createProjectText(absolute, change.after);
    return;
  }
  writeProjectText(absolute, change.after, change.before);
}

function insideProject(root: string, file: string): string {
  assert(path.isAbsolute(root), 'A step writes a project by its full path');
  const absolute = path.resolve(root, file);
  assert(absolute.startsWith(`${path.resolve(root)}${path.sep}`), 'A step writes only inside its project');
  return absolute;
}

// Loader files as earlier releases wrote them, by the SHA-256 of their text: they stopped at a fixed number of rows or
// posts. A project still holding one unchanged gets today's text; an edited one is the person's and stays.
const EARLIER_LOADERS: ReadonlySet<string> = new Set([
  'ea9e196c18381a0fb6494504d1212d9442f527ad3fe4cd6ec0921fa4696b9b30', // table-file v1
  'd1632d22f6d2c9abbf125435c953bca97f856d2c8a34e9d31996698c4b0aeaf2', // rest-json v1
  '59eca83f6e66380dc486d87dc76362115d41eb6ef65837a19cf9df9023631669', // rss-feed v1
]);

/** Whether a loader file's text is exactly what an earlier release of Stacki wrote. */
export function isEarlierLoader(text: string): boolean {
  return EARLIER_LOADERS.has(createHash('sha256').update(text).digest('hex'));
}

/** The changes that put a step back. */
export function inverted(changes: readonly FileChange[]): readonly FileChange[] {
  return [...changes].reverse().map((change) => ({ file: change.file, before: change.after, after: change.before }));
}

// The steps written in this process, by token. One store for every project: a token is a random name, and the step's
// texts are its own witness.
const steps = new Map<string, readonly FileChange[]>();

/** Keeps a written step for undo and redo; the token is all the panel holds. */
export function recordStep(changes: readonly FileChange[]): string {
  assert(changes.length > 0, 'An undo step changes something');
  const token = randomUUID();
  steps.set(token, changes);
  for (const oldest of steps.keys()) {
    if (steps.size <= SOURCE_STEP_LIMITS.stepsMax) {
      break;
    }
    steps.delete(oldest);
  }
  assert(steps.size <= SOURCE_STEP_LIMITS.stepsMax, 'The undo steps stay bounded');
  return token;
}

/** Undoes or redoes a recorded step. A step no longer kept, or files changed since, is refused in words. */
export function replayStep(root: string, token: string, direction: StepDirection): Result<void, StepProblem | 'gone'> {
  const changes = steps.get(token);
  if (changes === undefined) {
    return err('gone');
  }
  return writeStep(root, direction === 'undo' ? inverted(changes) : changes);
}

/** Changes that leave out files a step would not change (the same text before and after). */
export function realChanges(changes: readonly FileChange[]): readonly FileChange[] {
  return changes.filter((change) => change.before !== change.after);
}

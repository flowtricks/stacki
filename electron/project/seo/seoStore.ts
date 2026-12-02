// Writing a step of the editors, and undoing it. A step is every file it changes with the text before and
// after. It is written only while each file still holds its "before", so a file edited elsewhere in the
// meantime is never overwritten, and a step that fails part way is put back. The host keeps the undo steps:
// a screen holds only a name for one, so undo can never be used to write chosen text.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { SeoError, SeoTarget } from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import type { SeoFileChange } from './seoFiles';

/** A file that is there but cannot be edited safely (a link, not text, too large). An operating failure. */
export class UnreadableFileError extends Error {
  override readonly name = 'UnreadableFileError';
}

export interface SeoFilePort {
  /** The text the host holds for a file; undefined when there is none. */
  readonly read: (file: string) => Promise<string | undefined>;
  /** Writes or, with no text, removes a file. */
  readonly write: (file: string, text: string | undefined) => Promise<void>;
}

export async function writeStep(port: SeoFilePort, changes: readonly SeoFileChange[]): Promise<Result<void, SeoError>> {
  assert(changes.length <= 8, 'A step changes a few files');
  for (const change of changes) {
    if ((await port.read(change.file)) !== change.before) {
      return err({ code: 'changed' });
    }
  }
  const written: SeoFileChange[] = [];
  try {
    for (const change of changes) {
      written.push(change);
      await port.write(change.file, change.after);
    }
  } catch (failure: unknown) {
    console.warn('A robots.txt or sitemap change could not be written.', String(failure));
    for (const change of written.reverse()) {
      await port.write(change.file, change.before).catch((error: unknown) => console.warn('A file could not be put back.', change.file, String(error)));
    }
    return err({ code: 'filesystem' });
  }
  return ok(undefined);
}

export interface SeoUndoStep {
  readonly root: string;
  readonly target: SeoTarget;
  readonly changes: readonly SeoFileChange[];
  /** Whether making it needed code permission; undoing and redoing it need the same. */
  readonly needsCode: boolean;
}

export class SeoUndoStore {
  private readonly steps = new Map<string, SeoUndoStep>();

  record(step: SeoUndoStep): string {
    assert(step.changes.length > 0, 'An undo step changes something');
    const token = randomUUID();
    this.steps.set(token, step);
    for (const oldest of this.steps.keys()) {
      if (this.steps.size <= SEO_LIMITS.undoEntriesMax) {
        break;
      }
      this.steps.delete(oldest);
    }
    return token;
  }

  get(token: string): SeoUndoStep | undefined {
    return this.steps.get(token);
  }
}

export function inverted(changes: readonly SeoFileChange[]): readonly SeoFileChange[] {
  return [...changes].reverse().map((change) => ({ file: change.file, before: change.after, after: change.before }));
}

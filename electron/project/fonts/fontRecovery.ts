// "Undo the unfinished change": a font change the journal (fontJournal.ts) says did not finish is put back, file
// by file, last written first. A file is put back only while it holds exactly what the change wrote; one that
// already holds what it held before is left alone, and one that holds something else (edited since) is left
// alone too and reported, so recovery never overwrites someone's later work.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { FontError } from '../../../shared/properties/fonts/fontsContract';
import { textDigest } from '../seo/seoFiles';
import type { FontJournal, JournalEntry } from './fontJournal';
import type { FontFilePort } from './fontStore';

export interface RecoveryContext {
  readonly root: string;
  readonly port: FontFilePort;
  readonly journal: FontJournal;
  readonly exists: (file: string) => boolean;
}

type Outcome = 'restored' | 'already' | 'conflict';

function restoreText(port: FontFilePort, entry: JournalEntry, text: string): Outcome {
  const current = port.readText(entry.file);
  if (current === text) {
    return 'already';
  }
  if (current === undefined || entry.after === 'absent' || textDigest(current) !== entry.after) {
    return 'conflict';
  }
  return port.writeText(entry.file, current, text).ok ? 'restored' : 'conflict';
}

function restoreEntry(context: RecoveryContext, entry: JournalEntry): Outcome {
  const { port } = context;
  switch (entry.before.kind) {
    case 'text':
      return restoreText(port, entry, entry.before.text);
    case 'absent': {
      if (!context.exists(entry.file)) {
        return 'already';
      }
      if (entry.after === 'absent') {
        return 'conflict';
      }
      return port.removeFile(entry.file, entry.after).ok ? 'restored' : 'conflict';
    }
    case 'bytes': {
      if (context.exists(entry.file)) {
        // Removing it is what the change did; a file there now either was never removed or is someone else's.
        return 'already';
      }
      const bytes = context.journal.backup(context.root, entry.before);
      if (bytes === undefined) {
        return 'conflict';
      }
      return port.createFile(entry.file, bytes).ok ? 'restored' : 'conflict';
    }
    default: {
      const exhaustive: never = entry.before;
      return exhaustive;
    }
  }
}

/** Puts back an unfinished change. The note is removed once every file is back; a conflict keeps it. */
export function recoverUnfinished(context: RecoveryContext): Result<{ readonly restored: number }, FontError> {
  const read = context.journal.read(context.root);
  if (read.kind === 'none') {
    return err({ code: 'nothing-to-recover' });
  }
  assert(read.entries.length > 0, 'An unfinished change names its files');
  let restored = 0;
  let conflicts = 0;
  for (const entry of [...read.entries].reverse()) {
    const outcome = restoreEntry(context, entry);
    restored += outcome === 'restored' ? 1 : 0;
    conflicts += outcome === 'conflict' ? 1 : 0;
  }
  if (conflicts > 0) {
    return err({ code: 'changed' });
  }
  context.journal.clear(context.root);
  assert(context.journal.read(context.root).kind === 'none', 'A recovered change leaves no note');
  return ok({ restored });
}

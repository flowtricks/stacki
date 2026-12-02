// The recovery journal: a font change writes several files, and each is written safely on its own, but a crash
// between two of them would leave the project half changed. So before the first file is touched, the change is
// written down (what each file held before, and a digest of what it will hold after; the bytes of a font file it
// deletes are copied beside the note), and the note is removed once every file is written or put back. A note
// found when the Fonts screen next opens means a change did not finish: the screen offers "Undo the unfinished
// change", which puts back each file that still holds what the change wrote, or "Keep as it is".
//
// The journal lives in the app's own data folder, one small folder per project, never in the project: it is the
// app's bookkeeping, not part of the site. It is bounded by the change it describes (FONT_LIMITS.changesMax files,
// FONT_LIMITS.deletedBytesMax of copied font files) and holds at most one change per project.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { err, ok, type Result } from '../../../shared/core/result';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';

/** What a file held before the change, as the journal keeps it. */
export type JournalBefore =
  | { readonly kind: 'absent' }
  | { readonly kind: 'text'; readonly text: string }
  /** A font file the change deletes: its bytes are copied to `backup` in the journal's folder. */
  | { readonly kind: 'bytes'; readonly backup: string; readonly digest: Digest };

export interface JournalEntry {
  readonly file: string;
  readonly before: JournalBefore;
  /** What the change writes: a digest of the new text or bytes, or absent for a deletion. */
  readonly after: Digest | 'absent';
}

/** An entry as the change hands it over: a deleted file's bytes still in memory. */
export type JournalInput =
  | {
      readonly file: string;
      readonly before: { readonly kind: 'absent' } | { readonly kind: 'text'; readonly text: string };
      readonly after: Digest | 'absent';
    }
  | { readonly file: string; readonly before: { readonly kind: 'bytes'; readonly bytes: Uint8Array; readonly digest: Digest }; readonly after: 'absent' };

export type JournalRead = { readonly kind: 'none' } | { readonly kind: 'unfinished'; readonly entries: readonly JournalEntry[] };

/** One project's journal, as the change runner sees it. */
export interface StepJournal {
  readonly begin: (entries: readonly JournalInput[]) => Result<void, 'filesystem'>;
  readonly finish: () => void;
}

export interface FontJournal {
  readonly forProject: (root: string) => StepJournal;
  readonly read: (root: string) => JournalRead;
  /** The bytes of a deleted file kept for recovery; undefined when they are gone or no longer match. */
  readonly backup: (root: string, entry: Extract<JournalBefore, { readonly kind: 'bytes' }>) => Uint8Array | undefined;
  readonly clear: (root: string) => void;
}

const NOTE = 'journal.json';
const VERSION = 1;

function digestOfBytes(bytes: Uint8Array): Digest {
  return toDigest(createHash('sha256').update(bytes).digest('hex'));
}

/** A journal that writes nothing: for hosts and tests that do not keep one. */
export const NO_JOURNAL: FontJournal = {
  forProject: () => ({ begin: () => ok(undefined), finish: () => undefined }),
  read: () => ({ kind: 'none' }),
  backup: () => undefined,
  clear: () => undefined,
};

export function fileJournal(base: string): FontJournal {
  assert(path.isAbsolute(base), 'The journal folder is absolute');
  const folderOf = (root: string): string => path.join(base, createHash('sha256').update(root).digest('hex').slice(0, 32));
  const clear = (root: string): void => {
    fs.rmSync(folderOf(root), { recursive: true, force: true });
  };
  return {
    forProject: (root) => ({
      begin: (entries) => begin(folderOf(root), entries),
      finish: () => clear(root),
    }),
    read: (root) => readNote(folderOf(root)),
    backup: (root, entry) => {
      try {
        const bytes = fs.readFileSync(path.join(folderOf(root), entry.backup));
        return bytes.length <= FONT_LIMITS.fileBytesMax && digestOfBytes(bytes) === entry.digest ? bytes : undefined;
      } catch {
        return undefined;
      }
    },
    clear,
  };
}

function begin(folder: string, entries: readonly JournalInput[]): Result<void, 'filesystem'> {
  assert(entries.length > 0, 'A journal notes a change');
  assert(entries.length <= FONT_LIMITS.changesMax, 'A journal notes one bounded change');
  const copied = entries.reduce((sum, entry) => sum + (entry.before.kind === 'bytes' ? entry.before.bytes.length : 0), 0);
  assert(copied <= FONT_LIMITS.deletedBytesMax, 'A journal copies a bounded amount of font files');
  try {
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder, { recursive: true });
    const noted: JournalEntry[] = entries.map((entry, index) => {
      if (entry.before.kind !== 'bytes') {
        return { file: entry.file, before: entry.before, after: entry.after };
      }
      const backup = `backup-${index}.bin`;
      syncWrite(path.join(folder, backup), entry.before.bytes);
      return { file: entry.file, before: { kind: 'bytes', backup, digest: entry.before.digest }, after: entry.after };
    });
    // The note is written last and synced: without it the folder means nothing, so a crash before here is harmless.
    syncWrite(path.join(folder, NOTE), new TextEncoder().encode(JSON.stringify({ version: VERSION, entries: noted })));
    return ok(undefined);
  } catch (failure: unknown) {
    console.warn('The font change journal could not be written.', failure);
    fs.rmSync(folder, { recursive: true, force: true });
    return err('filesystem');
  }
}

function syncWrite(file: string, bytes: Uint8Array): void {
  const handle = fs.openSync(file, 'wx');
  try {
    fs.writeSync(handle, bytes);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
}

function readNote(folder: string): JournalRead {
  let raw: string;
  try {
    const file = path.join(folder, NOTE);
    // A note holds at most every text a change edits.
    if (fs.statSync(file).size > FONT_LIMITS.changesMax * FONT_LIMITS.fileCharsMax * 4) {
      return { kind: 'none' };
    }
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { kind: 'none' };
  }
  const entries = parseNote(raw);
  return entries === undefined ? { kind: 'none' } : { kind: 'unfinished', entries };
}

/** The note, parsed like any file: one Stacki wrote, but a damaged one is ignored rather than trusted. */
export function parseNote(raw: string): readonly JournalEntry[] | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Reflect.get(parsed, 'version') !== VERSION) {
    return undefined;
  }
  const list: unknown = Reflect.get(parsed, 'entries');
  if (!Array.isArray(list) || list.length === 0 || list.length > FONT_LIMITS.changesMax) {
    return undefined;
  }
  const values: readonly unknown[] = list;
  const entries: JournalEntry[] = [];
  for (const value of values) {
    const entry = parseEntry(value);
    if (entry === undefined) {
      return undefined;
    }
    entries.push(entry);
  }
  return entries;
}

const DIGEST = /^[0-9a-f]{64}$/;

function parseEntry(value: unknown): JournalEntry | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const file: unknown = Reflect.get(value, 'file');
  const after: unknown = Reflect.get(value, 'after');
  const before: unknown = Reflect.get(value, 'before');
  if (typeof file !== 'string' || file.length === 0 || file.length > 500 || file.startsWith('/') || file.split('/').includes('..')) {
    return undefined;
  }
  if (typeof after !== 'string' || (after !== 'absent' && !DIGEST.test(after))) {
    return undefined;
  }
  const afterValue = after === 'absent' ? after : toDigest(after);
  if (typeof before !== 'object' || before === null) {
    return undefined;
  }
  const kind: unknown = Reflect.get(before, 'kind');
  if (kind === 'absent') {
    return { file, before: { kind }, after: afterValue };
  }
  if (kind === 'text') {
    const text: unknown = Reflect.get(before, 'text');
    return typeof text === 'string' && text.length <= FONT_LIMITS.fileCharsMax ? { file, before: { kind, text }, after: afterValue } : undefined;
  }
  const backup: unknown = Reflect.get(before, 'backup');
  const digest: unknown = Reflect.get(before, 'digest');
  if (kind === 'bytes' && typeof backup === 'string' && /^backup-\d{1,3}\.bin$/.test(backup) && typeof digest === 'string' && DIGEST.test(digest)) {
    return { file, before: { kind, backup, digest: toDigest(digest) }, after: afterValue };
  }
  return undefined;
}

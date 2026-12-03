// Reading a file's text as the last commit holds it, for the Files editor's change markers (shared/ipc/fileExplorer.ts,
// "Committed text").
//
// Two git runs, both read-only: `ls-tree -l` names the entry HEAD holds at the path, with its type and size, so a folder,
// a link, a submodule or a file too large to open is refused before a byte of it is read; then `cat-file blob` reads it.
// Paths are given from the project folder (ls-tree reads them from the working directory), so a project in a subfolder
// of a repository needs no prefix, and `--literal-pathspecs` keeps a name holding `*` or `:` from matching anything else.
import { assert } from '../../shared/core/assert';
import { toRecord } from '../../shared/core/record';
import { FILE_EXPLORER_LIMITS, isProtectedPath, type ExplorerPath, type FileCommittedText } from '../../shared/ipc/fileExplorer';
import { gitErrorDetail, type Git } from './git';

const NONE: FileCommittedText = { kind: 'none' };

/** The mode git gives a plain file and an executable one; a link (120000) holds its target, not the file's text. */
const FILE_MODES: ReadonlySet<string> = new Set(['100644', '100755']);

/** One record of `ls-tree -l -z`: mode, type, object name, size, then the path after a tab. */
const TREE_RECORD = /^(\d{6}) ([a-z]+) ([0-9a-f]{40}|[0-9a-f]{64}) +(\d+|-)\t(.*)$/s;

/** The text HEAD holds at `file`, or `none` when there is no text to compare with. Any other git failure throws. */
export async function readCommittedText(git: Git, projectPath: string, file: ExplorerPath): Promise<FileCommittedText> {
  assert(file !== '', 'readCommittedText: the project folder is not a file');
  if (isProtectedPath(file)) {
    return NONE;
  }
  let listing: string;
  try {
    listing = (await git(projectPath, ['--literal-pathspecs', 'ls-tree', '-l', '-z', 'HEAD', '--', file])).stdout;
  } catch (error: unknown) {
    // No repository, no commit yet, or no git on this machine: nothing to compare with.
    if (/not a git repository|must be run in a work tree|not a valid object name/i.test(gitErrorDetail(error))) {
      return NONE;
    }
    if (toRecord(error)?.['code'] === 'ENOENT') {
      return NONE;
    }
    throw error;
  }
  const entry = committedEntry(listing, file);
  if (entry === undefined) {
    return NONE;
  }
  // The blob is as large as the user's file, which may be any size: room for it is the size ls-tree gave, not a fixed cap.
  const blob = (await git(projectPath, ['cat-file', 'blob', entry.object], { maxBuffer: entry.sizeBytes + 1 })).stdout;
  assert(blob.length <= entry.sizeBytes, 'readCommittedText: the blob is within the size ls-tree gave');
  // The same test the editor's own read makes (explorerOps.ts readExplorerFile): a NUL byte near the start is binary.
  if (blob.slice(0, FILE_EXPLORER_LIMITS.sniffBytesMax).includes('\0')) {
    return NONE;
  }
  // The editor shows a file's text without its byte-order mark, so the comparison does too.
  return { kind: 'text', text: blob.startsWith('﻿') ? blob.slice(1) : blob };
}

/** The object HEAD holds at `file`, and its size, when it is a file that would open as text; undefined otherwise. */
export function committedEntry(listing: string, file: ExplorerPath): { readonly object: string; readonly sizeBytes: number } | undefined {
  const records = listing.split('\0').filter((record) => record !== '');
  for (const record of records) {
    const match = TREE_RECORD.exec(record);
    if (match === null) {
      throw new Error('readCommittedText: unexpected ls-tree record');
    }
    const [, mode = '', type = '', object = '', size = '', path = ''] = match;
    // A pathspec matches the entry itself and nothing else, but the path is checked rather than trusted.
    if (path === file) {
      if (type !== 'blob') {
        return undefined;
      }
      if (!FILE_MODES.has(mode)) {
        return undefined;
      }
      assert(/^\d+$/.test(size), 'committedEntry: a blob has a size');
      const sizeBytes = Number(size);
      assert(Number.isSafeInteger(sizeBytes), 'committedEntry: a blob size is a safe integer');
      return sizeBytes <= FILE_EXPLORER_LIMITS.textBytesMax ? { object, sizeBytes } : undefined;
    }
  }
  return undefined;
}

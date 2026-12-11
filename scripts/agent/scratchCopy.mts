#!/usr/bin/env node
// The safe way to get an isolated copy of the checkout:
//
//   node scripts/agent/scratchCopy.mts <new-folder-outside-the-repo>
//
// It copies what git sees (tracked files plus uncommitted and untracked files
// that are not ignored) and nothing else, so `.claude/` and its hundreds of
// agent worktrees stay behind. A plain recursive copy of the checkout takes
// them along; that once made millions of files and hung this Mac for hours.
//
// The copy is its own git repository at the same HEAD, borrowing the source's
// objects (git alternates) instead of duplicating them, so `git status` and
// `git diff` work there. `node_modules` folders are symlinks to the source's.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { repositoryRoot } from '../policy/checks.mts';
import { runChild } from '../policy/child.mts';
import { POLICY_LIMITS } from '../policy/limits.mts';

const NODE_MODULES_FOLDERS = ['node_modules', 'studio/node_modules'] as const;

export type ScratchCopy =
  { readonly ok: true; readonly target: string; readonly files: number; readonly linked: readonly string[] } | { readonly ok: false; readonly error: string };

export function scratchCopy(root: string, target: string): ScratchCopy {
  assert(path.isAbsolute(root), 'scratchCopy: the root is absolute');
  assert(path.isAbsolute(target), 'scratchCopy: the target is absolute');
  const source = realPath(root);
  const destination = realPath(target);
  if (isWithin(source, destination)) {
    return { ok: false, error: `The target is inside the repository: ${target}. Pick a folder outside it.` };
  }
  if (isWithin(destination, source)) {
    return { ok: false, error: `The target contains the repository: ${target}. Pick a new folder.` };
  }
  const existing = fs.statSync(destination, { throwIfNoEntry: false });
  if (existing !== undefined) {
    if (!existing.isDirectory() || fs.readdirSync(destination).length > 0) {
      return { ok: false, error: `The target already has content: ${target}. Pick a new or empty folder.` };
    }
  }
  // The pathspec keeps git from even looking inside `.claude`.
  const listing = git(source, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate', '--', '.', ':(exclude).claude']);
  const listed = listing.split('\0').filter((file) => file.length > 0);
  assert(listed.length <= POLICY_LIMITS.scanFilesMax, 'scratchCopy: more files than a checkout holds; check what git is not ignoring');
  fs.mkdirSync(destination, { recursive: true });
  let files = 0;
  for (const file of listed) {
    files += copyEntry(source, destination, file);
  }
  initializeRepository(source, destination);
  const linked = NODE_MODULES_FOLDERS.filter((folder) => linkModules(source, destination, folder));
  return { ok: true, target: destination, files, linked };
}

// Copies one listed path and says how many files that made: none for a file
// deleted in the working tree, or for a nested repository git lists as a folder.
function copyEntry(source: string, destination: string, file: string): number {
  const from = path.join(source, file);
  const to = path.join(destination, file);
  const status = fs.lstatSync(from, { throwIfNoEntry: false });
  if (status === undefined) {
    return 0;
  }
  if (status.isSymbolicLink()) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.symlinkSync(fs.readlinkSync(from), to);
    return 1;
  }
  if (!status.isFile()) {
    return 0;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  // A clone where the file system can (APFS): no bytes are duplicated.
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
  return 1;
}

function initializeRepository(source: string, destination: string): void {
  const objects = path.resolve(source, git(source, ['rev-parse', '--git-path', 'objects']).trim());
  const head = runChild('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: source });
  git(destination, ['init', '--quiet']);
  const gitDirectory = path.join(destination, '.git');
  fs.mkdirSync(path.join(gitDirectory, 'objects', 'info'), { recursive: true });
  fs.writeFileSync(path.join(gitDirectory, 'objects', 'info', 'alternates'), `${objects}\n`);
  fs.mkdirSync(path.join(gitDirectory, 'info'), { recursive: true });
  // No trailing slash: the copy's node_modules are symlinks, not folders.
  fs.writeFileSync(path.join(gitDirectory, 'info', 'exclude'), 'node_modules\n.claude/\n');
  // A repository with no commit yet has no HEAD to point at.
  if (head.status === 0) {
    git(destination, ['update-ref', 'HEAD', head.stdout.trim()]);
    git(destination, ['read-tree', 'HEAD']);
    // Tracked files under `.claude` are left out on purpose; without this they read as deleted.
    const withheld = git(destination, ['ls-files', '-z', '--', '.claude'])
      .split('\0')
      .filter((file) => file.length > 0);
    if (withheld.length > 0) {
      git(destination, ['update-index', '--skip-worktree', '--', ...withheld]);
    }
  }
}

function linkModules(source: string, destination: string, folder: string): boolean {
  const from = path.join(source, folder);
  const to = path.join(destination, folder);
  if (!fs.existsSync(from) || !fs.existsSync(path.dirname(to))) {
    return false;
  }
  if (fs.lstatSync(to, { throwIfNoEntry: false }) !== undefined) {
    return false;
  }
  fs.symlinkSync(from, to, 'junction');
  return true;
}

function git(cwd: string, arguments_: readonly string[]): string {
  const result = runChild('git', arguments_, { cwd });
  assert(result.status === 0, `git ${arguments_[0] ?? ''} failed: ${result.stderr}`);
  return result.stdout;
}

// The path with symlinks resolved, for a path that need not exist yet. Two
// spellings (`/tmp/x`, `/private/tmp/x`) are one folder, and a link into the
// repository must read as inside it.
function realPath(file: string): string {
  let existing = path.resolve(file);
  const missing: string[] = [];
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    missing.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  return path.join(fs.realpathSync.native(existing), ...missing);
}

// Compared without case, as macOS and Windows file names are.
function isWithin(folder: string, file: string): boolean {
  const relative = path.relative(folder.toLowerCase(), file.toLowerCase());
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = process.argv[2];
  if (target === undefined) {
    console.error('Usage: node scripts/agent/scratchCopy.mts <new-folder-outside-the-repo>');
    process.exitCode = 1;
  } else {
    const copy = scratchCopy(repositoryRoot(), path.resolve(target));
    if (copy.ok) {
      console.log(`scratchCopy: ${copy.files} files copied to ${copy.target}`);
      if (copy.linked.length > 0) {
        console.log(`Symlinked from the source (do not npm install in the copy): ${copy.linked.join(', ')}`);
      }
    } else {
      console.error(`scratchCopy: ${copy.error}`);
      process.exitCode = 1;
    }
  }
}

// The Variables panel's tree view: the same files the list shows, grouped by the project's folders. Nothing here
// reads, searches or edits variables; it only arranges the `files` the panel already holds, so a file is in the
// tree exactly when it is in the list (a file the scan could not read included: a broken file is never hidden).
//
// Only folders that lead to a listed file exist, because the folders come from the files' own paths. The folders
// every file shares are left out (all files under `src/styles/` start from there), so the tree never opens on a
// chain of wrapper rows. Everything is iterative and linear in the files and their path segments, so a project of
// any size builds in one pass (AGENTS.md rule 11: no cap on user content).
import { assert } from '../../../shared/core/assert';
import type { VariableFile } from '../../ipc/variablesBridge';

/** A folder of the tree: its project-relative path (POSIX), the name its row shows, and every variable under it. */
export interface VariableFolder {
  readonly path: string;
  readonly name: string;
  /** The variables of every file under this folder, at any depth. */
  readonly count: number;
  /** Subfolders, by name. */
  readonly folders: readonly VariableFolder[];
  /** Files directly in this folder, in the order the panel lists them. */
  readonly files: readonly VariableFile[];
}

/** One row of the tree as drawn: a folder (open or closed) or a file, at its depth below the shown root. */
export type VariableTreeRow =
  | { readonly kind: 'folder'; readonly folder: VariableFolder; readonly depth: number; readonly open: boolean }
  | { readonly kind: 'file'; readonly file: VariableFile; readonly depth: number };

/**
 * Whether a tree would show anything the list does not: true when the files do not all sit in one folder. A project
 * whose files share one folder keeps today's list, with no toggle, so a simple project sees no change.
 */
export function variableTreeApplies(files: readonly Pick<VariableFile, 'rel'>[]): boolean {
  const first = files[0];
  if (first === undefined) {
    return false;
  }
  const folder = folderOf(first.rel);
  return files.some((file) => folderOf(file.rel) !== folder);
}

/** The files grouped by folder, starting below the folders every file shares. */
export function buildVariableTree(files: readonly VariableFile[]): VariableFolder {
  const shared = sharedFolderSegments(files);
  const rootPath = shared.join('/');
  const root: FolderDraft = { path: rootPath, name: shared.at(-1) ?? '', folders: new Map(), files: [] };
  // Drafts in the order they were made: a parent is always made before its children, so walking the list backwards
  // finishes every child before its parent, with no recursion.
  const drafts: FolderDraft[] = [root];
  for (const file of files) {
    const segments = file.rel.split('/');
    let folder = root;
    // The last segment is the file's name; the shared ones are the root.
    for (let index = shared.length; index < segments.length - 1; index++) {
      const name = segments[index] ?? '';
      let child = folder.folders.get(name);
      if (child === undefined) {
        child = { path: folder.path === '' ? name : `${folder.path}/${name}`, name, folders: new Map(), files: [] };
        folder.folders.set(name, child);
        drafts.push(child);
      }
      folder = child;
    }
    folder.files.push(file);
  }
  const finished = new Map<FolderDraft, VariableFolder>();
  for (let index = drafts.length - 1; index >= 0; index--) {
    const draft = drafts[index];
    assert(draft !== undefined, 'buildVariableTree: a draft at every index');
    const folders = [...draft.folders.values()].map((child) => finishedFolder(finished, child)).sort(byName);
    const count = folders.reduce((sum, child) => sum + child.count, 0) + draft.files.reduce((sum, file) => sum + (file.count ?? 0), 0);
    finished.set(draft, { path: draft.path, name: draft.name, count, folders, files: draft.files });
  }
  return finishedFolder(finished, root);
}

/**
 * The folders open when the tree is first shown. Levels open from the top, one at a time, while the tree stays no
 * longer than twice the list it replaces: a tree with few folders for its files opens whole, and one whose folders
 * would outnumber its files opens only as deep as that allows, so its first view is an overview rather than a wall of
 * folder rows. The rule is the content's own size, never a fixed count, and every row stays one click away.
 */
export function variableTreeOpenAtStart(root: VariableFolder, fileCount: number): ReadonlySet<string> {
  const open = new Set<string>();
  const rowsMax = fileCount * 2;
  let rows = root.folders.length + root.files.length;
  let level: readonly VariableFolder[] = root.folders;
  // Each pass opens a deeper level, and there are no more levels than folders: the walk ends at the deepest one.
  while (level.length > 0) {
    const added = level.reduce((sum, folder) => sum + folder.folders.length + folder.files.length, 0);
    if (rows + added <= rowsMax) {
      rows += added;
      for (const folder of level) {
        open.add(folder.path);
      }
      level = level.flatMap((folder) => folder.folders);
    } else {
      level = [];
    }
  }
  return open;
}

/** The rows to draw: depth first, each folder's subfolders before its files (as the Files panel lists them). */
export function variableTreeRows(root: VariableFolder, isOpen: (path: string) => boolean): readonly VariableTreeRow[] {
  const rows: VariableTreeRow[] = [];
  // A stack of rows still to draw, pushed in reverse so they pop in order; each folder is pushed once, so the walk
  // visits at most every folder and file of the tree.
  const pending: VariableTreeRow[] = [];
  pushChildren(pending, root, 0, isOpen);
  for (let row = pending.pop(); row !== undefined; row = pending.pop()) {
    rows.push(row);
    if (row.kind === 'folder') {
      if (row.open) {
        pushChildren(pending, row.folder, row.depth + 1, isOpen);
      }
    }
  }
  return rows;
}

/** The folders that hold a file, outermost first (`src/styles/a.css` → `src`, `src/styles`): opened to reveal it. */
export function variableFileFolders(rel: string): readonly string[] {
  const segments = rel.split('/').slice(0, -1);
  return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
}

interface FolderDraft {
  readonly path: string;
  readonly name: string;
  readonly folders: Map<string, FolderDraft>;
  readonly files: VariableFile[];
}

function finishedFolder(finished: ReadonlyMap<FolderDraft, VariableFolder>, draft: FolderDraft): VariableFolder {
  const folder = finished.get(draft);
  assert(folder !== undefined, 'buildVariableTree: a folder is finished before its parent');
  return folder;
}

function pushChildren(pending: VariableTreeRow[], folder: VariableFolder, depth: number, isOpen: (path: string) => boolean): void {
  for (let index = folder.files.length - 1; index >= 0; index--) {
    const file = folder.files[index];
    assert(file !== undefined, 'variableTreeRows: a file at every index');
    pending.push({ kind: 'file', file, depth });
  }
  for (let index = folder.folders.length - 1; index >= 0; index--) {
    const child = folder.folders[index];
    assert(child !== undefined, 'variableTreeRows: a folder at every index');
    pending.push({ kind: 'folder', folder: child, depth, open: isOpen(child.path) });
  }
}

// The leading folders every file is in. A lone file's whole folder is shared, but the panel shows a tree only when
// the files span folders (variableTreeApplies), so the tree it draws always branches at its root.
function sharedFolderSegments(files: readonly Pick<VariableFile, 'rel'>[]): readonly string[] {
  const first = files[0];
  if (first === undefined) {
    return [];
  }
  let shared = first.rel.split('/').slice(0, -1);
  for (const file of files) {
    const segments = file.rel.split('/');
    let length = 0;
    // Within the shorter of the two folder paths: the file's own name is never a folder.
    while (length < shared.length && length < segments.length - 1 && shared[length] === segments[length]) {
      length++;
    }
    if (length < shared.length) {
      shared = shared.slice(0, length);
    }
  }
  return shared;
}

function folderOf(rel: string): string {
  const slash = rel.lastIndexOf('/');
  return slash < 0 ? '' : rel.slice(0, slash);
}

// Names sort as people read them (`2` before `10`), the same way on every machine: the options are spelled out.
const NAME_ORDER = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
function byName(left: VariableFolder, right: VariableFolder): number {
  return NAME_ORDER.compare(left.name, right.name);
}

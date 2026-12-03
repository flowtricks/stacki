// Who decides what happens to the Files editor's unsaved text before it is replaced or closed. The editor view
// registers a settler while it is mounted; switching files, closing the editor, leaving the project and closing the
// window all ask it first, so unsaved text is never dropped without the person choosing to (save, discard or stay).
import { assert } from '../../../shared/core/assert';
import { FILE_EXPLORER_LIMITS, isWithinPath, parentPath, type ExplorerPath } from '../../../shared/ipc/fileExplorer';
import type { CodeReveal } from '../../lib/codeReveal';
import { filesView, updateFilesView, type FileEditorReveal } from './filesState';

export type Settled = 'proceed' | 'cancel';
type Settler = () => Promise<Settled>;

let settler: Settler | undefined;
// Counts every file opened in the editor, so a new opening (a new editor) is told from the same file renamed or moved
// (the same editor, its unsaved text kept): the host keys the editor view by it.
let openings = 0;
// Counts every reveal asked of the editor, so asking for the same lines twice reveals twice.
let reveals = 0;

/** The editor's settler while it is mounted; returns the unregister. */
export function registerEditorSettler(next: Settler): () => void {
  settler = next;
  return () => {
    if (settler === next) {
      settler = undefined;
    }
  };
}

/** Asks the open editor to settle its unsaved text; `proceed` when there is none or the person saved or discarded it. */
export async function settleOpenEditor(): Promise<Settled> {
  return settler === undefined ? 'proceed' : settler();
}

/**
 * The editor's save while it is mounted: answers whether its text now matches the disk (nothing to save counts). Opening
 * a file on the canvas saves through it, as the Components panel writes pending edits before its canvas opens.
 */
type Saver = () => Promise<boolean>;
let saver: Saver | undefined;

/** The editor's saver while it is mounted; returns the unregister. */
export function registerEditorSaver(next: Saver): () => void {
  saver = next;
  return () => {
    if (saver === next) {
      saver = undefined;
    }
  };
}

/**
 * Opens `path` on the canvas through `open` once the editor's unsaved text for that file is saved, so the canvas reads
 * what was typed. A save that fails or is turned down (a conflict the person cancels) leaves the canvas as it is and
 * the text in the editor: answers whether `open` ran. Another file's unsaved text stays in its editor, which is kept
 * mounted while the canvas shows.
 */
export async function openInCanvas(projectPath: string, path: ExplorerPath, open: () => void): Promise<boolean> {
  assert(path !== '', 'openInCanvas: the root is not a file');
  const shown = filesView(projectPath).editor?.path === path;
  if (shown && saver !== undefined) {
    const saved = await saver();
    if (!saved) {
      return false;
    }
  }
  open();
  return true;
}

/**
 * Opens `path` in the editor once the file it shows now is settled; with `at`, centred on those lines and banded. The
 * file already open is not settled again: it only reveals, keeping its unsaved text.
 */
export async function openInEditor(projectPath: string, path: ExplorerPath, at?: CodeReveal): Promise<void> {
  assert(path !== '', 'openInEditor: the root is not a file');
  const reveal = at === undefined ? undefined : editorReveal(at);
  if (filesView(projectPath).editor?.path === path) {
    if (reveal !== undefined) {
      updateFilesView(projectPath, (view) => (view.editor?.path === path ? { ...view, editor: { ...view.editor, reveal } } : view));
    }
    return;
  }
  if ((await settleOpenEditor()) === 'cancel') {
    return;
  }
  openings += 1;
  const opening = openings;
  updateFilesView(projectPath, (view) => ({ ...view, editor: { path, dirty: false, opening, reveal } }));
}

/** The editor's reveal for a place, with a serial no earlier ask has had. */
export function editorReveal(at: Pick<CodeReveal, 'line' | 'lineLast'>): FileEditorReveal {
  assert(Number.isSafeInteger(at.line), 'editorReveal: a line is a whole number');
  assert(at.line >= 1, 'editorReveal: a line is 1-based');
  assert(at.lineLast === undefined || at.lineLast >= at.line, 'editorReveal: a range ends on or after its first line');
  reveals += 1;
  return { line: at.line, lineLast: at.lineLast, serial: reveals };
}

/** Opens every folder above `path` in the tree and selects it; a file also opens in the editor, at `at` when given. */
export function revealInFiles(projectPath: string, path: ExplorerPath, kind: 'file' | 'folder', at?: CodeReveal): void {
  updateFilesView(projectPath, (view) => {
    const open = new Set(view.open);
    let parent = parentPath(path);
    // Bounded by the path's own segment bound.
    for (let depth = 0; depth < FILE_EXPLORER_LIMITS.pathSegmentsMax && parent !== undefined && parent !== ''; depth++) {
      open.add(parent);
      parent = parentPath(parent);
    }
    if (kind === 'folder') {
      open.add(path);
    }
    return { ...view, open, selected: new Set([path]), focused: path, anchor: path };
  });
  if (kind === 'file') {
    void openInEditor(projectPath, path, at);
  }
}

/** Closes the editor once its text is settled; answers whether it closed. */
export async function closeEditor(projectPath: string): Promise<boolean> {
  if ((await settleOpenEditor()) === 'cancel') {
    return false;
  }
  updateFilesView(projectPath, (view) => ({ ...view, editor: undefined }));
  return true;
}

/** Closes the editor without asking: its file was moved to the Trash with the person's confirmation. */
export function dropEditorWithin(projectPath: string, removed: readonly ExplorerPath[]): void {
  updateFilesView(projectPath, (view) => {
    const editor = view.editor;
    if (editor === undefined || !removed.some((path) => isWithinPath(path, editor.path))) {
      return view;
    }
    return { ...view, editor: undefined };
  });
}

/** Records whether the editor's text differs from the disk, for the tree's dot and the close guard. */
export function noteEditorDirty(projectPath: string, path: ExplorerPath, { dirty }: { readonly dirty: boolean }): void {
  updateFilesView(projectPath, (view) => {
    if (view.editor?.path !== path || view.editor.dirty === dirty) {
      return view;
    }
    return { ...view, editor: { ...view.editor, dirty } };
  });
}

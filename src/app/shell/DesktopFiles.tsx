// The Files panel in Desktop: the panel and the file editor over the canvas, wired to the app around them. Composed
// here, in the app layer, because the reference-updating moves belong to other features (eslint `stacki/source-layers`):
//
//   - a page file or page folder under the pages folder moves through the Pages panel's planner (`movePageTo`,
//     `renamePageFolder`): internal links, imports and `.stacki/pages.json` follow it;
//   - a component file under a component folder moves through the Components panel's rename (imports, tags and the
//     `.stacki/components.json` recipe keys follow it, with its own Undo);
//   - anything else is a plain move, and nothing in the project's code is rewritten.
//
// An `.astro` file the canvas has a place for gets Open in canvas, in the tree's menu and the editor's header: the
// place is filesCanvasTarget.ts's, and the open is the one the Components and Pages panels already use.
//
// A file the canvas has open is edited in the Code panel's editor, inside the file editor's frame: the page editor is
// that file's one writer, so the two can never write over each other.
import { useCallback, useMemo, useRef } from 'react';
import { isComponentFileName } from '../../../shared/properties/componentNaming';
import { baseName, parentPath, parseExplorerPath, type ExplorerPath } from '../../../shared/ipc/fileExplorer';
import { revealInFiles } from '../../features/files/fileEditorControl';
import { can, type RoleView } from '../../../shared/properties/projectRoles';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import { canPanel, canRailTab } from '../../lib/roleAccess';
import { useComponentCanvas, type ComponentCanvasControl } from '../../features/preview/componentCanvas/componentCanvasSession';
import FilesPanel from '../../features/files/FilesPanel';
import FileEditorView from '../../features/files/FileEditorView';
import { codeIntelAnswers } from '../../features/codeIntel/codeIntelSession';
import { useCodeIntel } from '../../features/codeIntel/useCodeIntel';
import type { CanvasOpener, FilesHost, ReferenceMove } from '../../features/files/filesHost';
import { useFilesView } from '../../features/files/filesState';
import { useCurrentRole } from '../../lib/useCurrentRole';
import type { ShellView } from '../App';
import { CodeTab } from './AppShell';
import { filesCanvasTargetOf } from './filesCanvasTarget';
import { useComponentManagement } from './useComponentManagement';

const PAGE_FILE = /\.(astro|md|mdx)$/i;

/**
 * What the Git panel's list of changes takes from the Files panel: a signal that moves when the marks do (so the list
 * follows an edit or a commit made anywhere), and a way to open a changed file there, for a role that has that panel.
 */
export function useGitChangesHost(app: ShellView): { readonly changesSignal: string; readonly onOpenFile: ((path: string) => void) | undefined } {
  const changesSignal = useFilesView(app.project.path).git.answer;
  return { changesSignal, onOpenFile: useOpenInFiles(app) };
}

/**
 * Opens a project file, named project-relative, in the Files panel: the panel takes the left side, the tree opens down
 * to the file and the editor shows it from its first line. The panel the person came from keeps its state, so its rail
 * button takes them back. Absent for a role without the Files panel, so the controls that would call it are not drawn.
 */
export function useOpenInFiles(app: ShellView): ((path: string) => void) | undefined {
  const role = useCurrentRole();
  const projectPath = app.project.path;
  const { setLeftTab } = app;
  if (!canRailTab(role, 'files')) {
    return undefined;
  }
  return (path: string): void => {
    setLeftTab('files');
    revealInFiles(projectPath, parseExplorerPath(path), 'file');
  };
}

export function FilesTab({ app }: { readonly app: ShellView }) {
  const host = useFilesHost(app);
  return <FilesPanel host={host} />;
}

/** The open file over the canvas, shown while the Files panel is the left panel and kept mounted otherwise. */
export function FilesCover({ app }: { readonly app: ShellView }) {
  const projectPath = app.project.path;
  const view = useFilesView(projectPath);
  const editor = view.editor;
  const intelligence = useCodeIntel(projectPath, editor?.path);
  const canvasOpener = useCanvasOpener(app);
  // Which editor a file gets is decided when it opens and kept: switching it later would unmount the other with its
  // unsaved text. Both writers are witnessed by the bytes they read, so neither can write over the other.
  const decided = useRef<{ readonly opening: number; readonly live: boolean } | undefined>(undefined);
  if (editor === undefined) {
    decided.current = undefined;
    return undefined;
  }
  if (decided.current?.opening !== editor.opening) {
    decided.current = { opening: editor.opening, live: isCanvasFile(app, editor.path) };
  }
  const live = decided.current.live;
  return (
    <FileEditorView
      key={`${projectPath}|${editor.opening}`}
      projectPath={projectPath}
      platform={window.avb.platform}
      path={editor.path}
      hidden={app.leftTab !== 'files'}
      showToast={app.showToast}
      // Only a file there is something to ask about: a config or a note keeps the plain editor.
      codeExtensions={codeIntelAnswers(editor.path) ? intelligence : undefined}
      // The Code panel's editor carries the change markers itself (CodeTab).
      liveEditor={live ? <CodeTab app={app} /> : undefined}
      canvasOpener={canvasOpener}
    />
  );
}

function useFilesHost(app: ShellView): FilesHost {
  const management = useComponentManagement(app);
  const canvasOpener = useCanvasOpener(app);
  const { project, showToast, pushCommand } = app;
  // The latest app state, read when a move runs rather than when the host was made.
  const latest = useRef(app);
  latest.current = app;
  return useMemo<FilesHost>(
    () => ({
      projectPath: project.path,
      platform: window.avb.platform,
      showToast,
      recordUndo: (command) => pushCommand({ label: command.label, undo: command.undo, redo: command.redo }),
      referenceMove: (from, to) => referenceMoveFor(latest.current, management.rename, { from, to }),
      canvasOpener,
    }),
    [project.path, showToast, pushCommand, latest, management.rename, canvasOpener],
  );
}

/**
 * Open in canvas for the Files panel. A component opens in the component canvas (the Components panel's Open in
 * canvas); a layout, which that canvas does not take, opens as the edited document (the Components panel's open); a
 * page opens as the open page. The editor covering the canvas gives way to the Navigator, so the canvas is in view.
 * A role that may not edit components gets the page open only, as the Components panel leaves its item out.
 */
function useCanvasOpener(app: ShellView): CanvasOpener {
  const canvas = useComponentCanvas();
  const role = useCurrentRole();
  // The latest app state, read when the menu or the header asks rather than when the opener was made.
  const latest = useRef(app);
  latest.current = app;
  return useCallback(
    (path: ExplorerPath) => {
      const shell = latest.current;
      const target = filesCanvasTargetOf({ scan: shell.scan, projectPath: shell.project.path, platform: window.avb.platform }, path);
      if (target === undefined) {
        return undefined;
      }
      switch (target.kind) {
        case 'page':
          return () => {
            showCanvas(shell, role);
            shell.onSelectPage(target.page);
          };
        case 'layout':
          return can(role, 'component:edit') ? () => openAsDocument(shell, role, target.component) : undefined;
        case 'component':
          return can(role, 'component:edit') ? componentOpen(shell, role, canvas, target.component) : undefined;
        default: {
          const exhaustive: never = target;
          return exhaustive;
        }
      }
    },
    [canvas, role],
  );
}

// The component canvas when it can take the component; otherwise the Components panel's plain open.
function componentOpen(app: ShellView, role: RoleView, canvas: ComponentCanvasControl | undefined, component: ScanComponent): () => void {
  if (canvas !== undefined && canvas.canOpen(component)) {
    // The canvas shows the Navigator itself (useDesktopComponentCanvas.ts openCanvas).
    return () => canvas.open(component);
  }
  return () => openAsDocument(app, role, component);
}

function openAsDocument(app: ShellView, role: RoleView, component: ScanComponent): void {
  showCanvas(app, role);
  void app.openComponent(component.name, undefined, 0, component.path, 'jump').catch(app.reportFailure);
}

// The Files editor covers the canvas while the Files panel is shown: the Navigator takes the left side, or, for a role
// without it, the left panel closes.
function showCanvas(app: ShellView, role: RoleView): void {
  app.setLeftTab(canPanel(role, 'navigator') ? 'navigator' : undefined);
}

function referenceMoveFor(
  app: ShellView,
  rename: ReturnType<typeof useComponentManagement>['rename'],
  move: { readonly from: ExplorerPath; readonly to: ExplorerPath },
): ReferenceMove | undefined {
  const pages = (app.scan.pagesFolder ?? 'src/pages').replace(/\/+$/, '');
  const within = (path: string): string | undefined => (path.startsWith(`${pages}/`) ? path.slice(pages.length + 1) : undefined);
  const fromPage = within(move.from);
  const toPage = within(move.to);
  if (fromPage !== undefined && toPage !== undefined) {
    const page = app.scan.pages.find((each) => samePath(each.path, absoluteOf(app.project.path, move.from)));
    if (page !== undefined && PAGE_FILE.test(move.to)) {
      return async () => {
        try {
          await app.movePageTo(page, toPage);
          return true;
        } catch (error: unknown) {
          app.showToast(error instanceof Error ? error.message : String(error), 'error');
          return false;
        }
      };
    }
    if ((app.scan.pageFolders ?? []).includes(fromPage)) {
      return async () => {
        try {
          await app.renamePageFolder(fromPage, toPage);
          return true;
        } catch (error: unknown) {
          app.showToast(error instanceof Error ? error.message : String(error), 'error');
          return false;
        }
      };
    }
  }
  if (rename === undefined || !/\.astro$/i.test(move.from) || !/\.astro$/i.test(move.to)) {
    return undefined;
  }
  const component = app.scan.components.find((each) => each.file === move.from) ?? app.scan.layouts.find((each) => each.file === move.from);
  const inRoots = (path: string): boolean => rename.roots.some((root) => path.startsWith(`${root.replace(/\/+$/, '')}/`));
  if (component === undefined || !inRoots(move.from) || !inRoots(move.to) || !isComponentFileName(baseName(move.to).replace(/\.astro$/i, ''))) {
    return undefined;
  }
  const sameFolder = parentPath(move.from) === parentPath(move.to);
  const sameName = baseName(move.from) === baseName(move.to);
  const change = sameFolder ? 'rename' : sameName ? 'move' : 'both';
  return () => rename.apply(component, { from: move.from, to: move.to }, change);
}

// Whether `path` is the file the canvas edits: the page, or the component drilled into.
function isCanvasFile(app: ShellView, path: ExplorerPath): boolean {
  const open = app.currentPage;
  if (open === undefined || open.kind === 'route' || app.pageState === undefined) {
    return false;
  }
  return samePath(open.path, absoluteOf(app.project.path, path));
}

function absoluteOf(projectPath: string, path: ExplorerPath): string {
  const separator = window.avb.platform === 'win32' ? '\\' : '/';
  return `${projectPath.replace(/[\\/]+$/, '')}${separator}${path.split('/').join(separator)}`;
}

// macOS and Windows folders usually ignore case, so the canvas's path and the panel's may differ only in it.
function samePath(left: string, right: string): boolean {
  const normal = (value: string): string => {
    const slashes = value.replace(/\\/g, '/');
    return window.avb.platform === 'linux' ? slashes : slashes.toLowerCase();
  };
  return normal(left) === normal(right);
}

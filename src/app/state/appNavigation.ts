// Moving around the project: selecting a page, the project menu, going to a
// URL, reloading, opening a component, previewing a commit, git info, and
// composing the lifecycle (App.tsx).

import { isComponentCanvasPage } from '../../features/preview/componentCanvas/componentCanvasSession';
import { markRenderer } from '../startupMarks';
import { bootSnapshotFor } from '../../lib/bootSeed';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScanResult } from '../../../shared/properties/projectScan';
import type { WireCommitInfo, WireInjectedRoute } from '../../../shared/ipc/ipcResults';
import { readPage } from '../../ipc/bridge';
import { readGitInfo } from '../../features/git/gitChipBridge';
import { assert } from '../../../shared/core/assert';
import { openFileExists } from '../../editor/pagePersistence';
import { saveStateBase } from '../../editor/saveState';
import { createCoalescedRun } from '../../lib/coalescedRun';
import { onWindowReturn } from '../../lib/windowReturn';
import { cleanError } from '../../lib/cleanError';
import { toEditorPageState, carriedParse, type OpenFile } from '../../editor/pageState';
import { checkProjectDependencies } from '../../features/dependencies/dependencyBridge';
import { addRecentProject, pendingProject, previewProjectCommit, resolveProjectImport, stopProjectCommitPreview, watchProject } from '../../ipc/appBridge';
import { chooseSiteFolder } from '../../features/welcome/welcomeBridge';
import { receiveOpenedFolder } from '../../features/welcome/FolderDropHost';
import { findLandingPage, takeLandingPage } from '../../features/deepLink/landingPage';
import { componentEntry } from '../model/pageGestures';
import { homeOpeningOf, projectOpeningOf } from '../model/previewPage';
import { offerStyleMoveRecovery } from './styleMoveRecovery';
import { windowHeld } from '../../ui/busyLock';
import { savedForNavigation, componentAtPath, componentNamed, stackAfterJump, stackWith, type ComponentNavigation } from '../model/appKeys';
import {
  useCoreState,
  useAssetPick,
  useToasts,
  useDevEvents,
  useScans,
  usePreviewStart,
  useBranchPreview,
  useSavers,
  useFlushing,
  useOpenFile,
} from './appLifecycle';
import { usePreviewServer } from './appPreviewServer';
import { addressPath, addressTarget } from './addressTarget';
import { useComponentPickPanel } from './componentPickPanel';

// Notices, the dev server and the project’s lifecycle.
export function useLifecycle(coreState: ReturnType<typeof useCoreState>) {
  const assetPickScope = useAssetPick(coreState);
  // A Switch component… from the Frontmatter manager opens the Components panel to choose (componentPickPanel.ts).
  useComponentPickPanel(coreState.setLeftTab);
  const toasts = useToasts();
  const devEvents = useDevEvents(coreState, assetPickScope);
  const scans = useScans(coreState);
  const previewStart = usePreviewStart(coreState, toasts, assetPickScope);
  const withBranchChange = useBranchPreview(coreState, previewStart.startPreview);
  // Start, Stop, Restart and the restart after a config or package change (appPreviewServer.ts).
  usePreviewServer(coreState, toasts, previewStart.startPreview);
  const savers = useSavers(toasts, coreState);
  const flushing = useFlushing(savers, coreState, toasts);
  const openFileScope = useOpenFile(flushing, toasts, coreState, scans);
  return {
    ...assetPickScope,
    ...toasts,
    ...devEvents,
    ...scans,
    ...previewStart,
    withBranchChange,
    ...savers,
    ...flushing,
    ...openFileScope,
  };
}

// Opening a page, and opening a project.
export function useSelectPage(lifecycle: ReturnType<typeof useLifecycle>, coreState: ReturnType<typeof useCoreState>) {
  const translate = useTranslate();
  const { openFile, rescan, showToast, startPreview } = lifecycle;
  const { setDevice, setLeftTab, setLinkedEntry, setProject } = coreState;

  // What's typed in the URL bar while it's being edited; undefined means "show the
  // real one". Kept separate so the bar keeps tracking the canvas until you
  // actually start typing.
  const [urlDraft, setUrlDraft] = useState<string | undefined>(undefined);

  const selectPage = useCallback(
    async (page: ScanResult['pages'][number]) => {
      // Opening a page from the switcher leaves any component drill-down.
      const entry: OpenFile = { ...page, kind: 'page' };
      await openFile(entry, { nextStack: [entry], selectionPath: undefined });
    },
    [openFile],
  );

  const loadProject = useCallback(
    async (projectPath: string, options: { readonly keepLayout?: boolean } = {}) => {
      const name = projectPath.split(/[\\/]/).filter(Boolean).pop() ?? projectPath;
      setProject({ path: projectPath, name });
      // A window that opened with its last layout (src/lib/bootSeed.ts) keeps it; any other open starts on the
      // navigator, on desktop: a panel or breakpoint left over from the last project isn't a choice made about this one.
      if (options.keepLayout !== true) {
        setLeftTab('navigator');
        setDevice('desktop');
      }
      void addRecentProject(projectPath).catch(() => {});
      // Starting the watch records the open project in the main process, which
      // allows file access only inside it. It goes out before the first await, so
      // it reaches main before any panel that mounts with the project reads a file.
      void watchProject(projectPath)
        .then((started) => {
          if (!started) {
            showToast(translate('shell.navigation.watchFailedHint'), 'error');
          }
          // Once main knows the open project: its packages are checked, and installed when missing or out of date.
          // Every open asks, View › Reload Stacki included (features/dependencies).
          void checkProjectDependencies(projectPath).catch((error: unknown) => showToast(cleanError(error), 'error'));
        })
        .catch((error: unknown) => {
          showToast(translate('shell.navigation.watchFailed', { message: cleanError(error) }), 'error');
        });
      // Enter loading before the scan yields so opening never flashes offline.
      // Main owns dependency installation and reports the final startup failure.
      void startPreview(projectPath);
      const result = await rescan(projectPath);
      markRenderer('stacki:project-ready');
      // A "Move styles" this project left part way is offered to finish or undo before anything else is edited.
      void offerStyleMoveRecovery(projectPath, { translate, showToast, rescan });

      const last = options.keepLayout === true ? bootSnapshotFor(projectPath) : undefined;
      // A `stacki://` link may name the page to land on (features/deepLink/landingPage.ts); one it names that is not here is said.
      const landing = takeLandingPage(projectPath);
      const linked = landing === undefined ? undefined : findLandingPage(result.pages, landing);
      if (landing !== undefined && linked === undefined) {
        showToast(translate('deepLink.page.missing'), 'info');
      }
      const opening = projectOpeningOf(result.pages, { linked, last });
      if (opening) {
        // A home page made by a template: the canvas loads `/` at once, and the entry is picked when the entries arrive.
        if (opening.entry !== undefined) {
          setLinkedEntry({ pagePath: opening.page.path, route: opening.entry, onlyIfListed: true });
        }
        // Opening a page reports its own failures as toasts.
        void selectPage(opening.page);
      }
    },
    [rescan, startPreview, selectPage, showToast, setDevice, setLeftTab, setLinkedEntry, setProject, translate],
  );

  // A window can come up owing a project: one was picked from the menu and the
  // window reloaded to let go of the last one, or (in dev) the code was reloaded
  // under a project that was open. Nothing on a cold start and after a window
  // somebody closed, both of which belong on the welcome screen.
  const reopenedRef = useRef(false);
  useEffect(() => {
    if (reopenedRef.current || !window.avb.pendingProject) {
      return;
    }
    reopenedRef.current = true;
    pendingProject()
      .then((path) => {
        if (path) {
          return loadProject(path, { keepLayout: true });
        }
        return undefined;
      })
      .catch(() => {});
  }, [loadProject]);
  return { loadProject, selectPage, setUrlDraft, urlDraft };
}

// The project menu, and pointing the canvas at an injected route.
export function useProjectMenu(
  coreState: ReturnType<typeof useCoreState>,
  lifecycle: ReturnType<typeof useLifecycle>,
  selectPageScope: ReturnType<typeof useSelectPage>,
) {
  const translate = useTranslate();
  const { projectRef, setCurrentPage, setEditStack, setHoverNodeId, setPageState } = coreState;
  const { setSelectedId } = coreState;
  const { flushSave, leaveProject, pageLoadRef, reportFailure, showToast } = lifecycle;
  const { loadProject } = selectPageScope;

  useEffect(() => {
    // Leaving or switching the project waits while a cover holds the window: the work under it is this project's.
    const offClose = window.avb.onMenu('closeProject', () => {
      if (projectRef.current && !windowHeld()) {
        void leaveProject();
      }
    });
    const openFromMenu = async (): Promise<void> => {
      const picked = await chooseSiteFolder();
      if (!picked.ok) {
        throw new Error(picked.error);
      }
      const choice = picked.value;
      if (choice.kind === 'canceled') {
        return;
      }
      // Anything but a project of its own is answered by the screen on show, as for a dropped folder.
      if (choice.kind !== 'astro') {
        receiveOpenedFolder(choice);
        return;
      }
      const next = choice.projectPath;
      // Nothing open yet: this IS the welcome screen's own button.
      if (!projectRef.current) {
        await loadProject(next);
        return;
      }
      await leaveProject(next);
    };
    const offOpen = window.avb.onMenu('openProject', () => {
      if (!windowHeld()) {
        void openFromMenu().catch(reportFailure);
      }
    });
    return () => {
      offClose?.();
      offOpen?.();
    };
  }, [leaveProject, loadProject, reportFailure, projectRef]);

  // An injected route has no file in this project to open — its source lives
  // in a dependency — so this points the canvas at it and leaves the editor
  // empty rather than pretending there is a model behind it.
  const selectRoute = useCallback(
    async (entry: WireInjectedRoute) => {
      const request = {};
      pageLoadRef.current = request;
      const latestRequest = () => request === pageLoadRef.current;
      if (!(await savedForNavigation(translate, flushSave, latestRequest, showToast))) {
        return;
      }
      setEditStack([]);
      setCurrentPage({ kind: 'route', name: entry.route, route: entry.route, from: entry.from });
      setPageState(undefined);
      setSelectedId(undefined);
      setHoverNodeId(undefined);
    },
    [flushSave, showToast, pageLoadRef, setCurrentPage, setEditStack, setHoverNodeId, setPageState, setSelectedId, translate],
  );
  return { selectRoute };
}

// Enter in the URL bar.
export function useGoToUrl(
  selectPageScope: ReturnType<typeof useSelectPage>,
  projectMenu: ReturnType<typeof useProjectMenu>,
  coreState: ReturnType<typeof useCoreState>,
  lifecycle: ReturnType<typeof useLifecycle>,
) {
  const translate = useTranslate();
  const { selectPage, setUrlDraft } = selectPageScope;
  const { selectRoute } = projectMenu;
  const { scan, injectedRoutes } = coreState;
  const { reportFailure, showToast } = lifecycle;

  // Enter in the URL bar. A route names a page file, so this switches the
  // editor to it rather than pointing the canvas somewhere the panels know
  // nothing about — the model and the canvas showing different pages is the
  // one state the app can't represent.
  const goToUrl = useCallback(
    (typed: string) => {
      setUrlDraft(undefined);
      const route = addressPath(String(typed || ''));
      if (route === undefined) {
        return;
      }
      const target = addressTarget(route, scan.pages || [], injectedRoutes);
      switch (target.kind) {
        case 'page':
          // Opening a page reports its own failures.
          void selectPage(target.page);
          return;
        case 'injected':
          // An integration's page: no file to open, so the canvas shows it preview-only, as its Pages entry does.
          void selectRoute(target.route).catch(reportFailure);
          return;
        case 'none':
          showToast(translate('shell.navigation.noPageMatches', { route: target.route }), 'error');
          return;
        default: {
          const exhaustive: never = target;
          return exhaustive;
        }
      }
    },
    [scan.pages, injectedRoutes, reportFailure, showToast, selectPage, selectRoute, setUrlDraft, translate],
  );
  return { goToUrl };
}

// Reading the open file again from disk.
export function useReload(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>) {
  const { pageStateRef, projectRef, setCodeWin, setCurrentPage, setEditStack } = coreState;
  const { setPageState, setRefreshKey, setSelectedId } = coreState;
  const { dropPageHistory, editDrafts, openFile, pageLoadRef, rescan } = lifecycle;
  const { setConflictReason } = lifecycle;

  // Re-reads whatever is open straight from disk. A git checkout rewrites the
  // working tree wholesale, and the file watcher can't be relied on for it:
  // events for files the app itself wrote moments earlier are suppressed (so
  // its own save isn't echoed back), which is exactly the case when you edit,
  // switch branch, and expect to see the other branch's content.
  const reloadFromDisk = useCallback(async () => {
    const proj = projectRef.current;
    const { currentPage: open, pageState: state } = pageStateRef.current;
    const request = pageLoadRef.current;
    const stillCurrent = () => request === pageLoadRef.current && pageStateRef.current.currentPage === open && pageStateRef.current.pageState === state;
    if (!proj) {
      return;
    }
    const result = await rescan(proj.path);
    if (!open || open.kind === 'route' || !stillCurrent()) {
      return;
    }
    // The open file may not exist on the branch just switched to.
    const stillThere = await openFileExists(result, open.path, readPage);
    if (!stillCurrent()) {
      return;
    }
    if (stillThere) {
      const read = await readPage(open.path);
      if (!stillCurrent()) {
        return;
      }
      // Deliberate: this discards local edits, including a conflicted page's.
      // Handles still carry where the bytes allow, so the selection stays.
      editDrafts.discard(open.path);
      setConflictReason(undefined);
      setPageState((current) => toEditorPageState(carriedParse(current, read)));
      dropPageHistory(); // page snapshots don't apply to another page; commands stay
    } else {
      const next = homeOpeningOf(result.pages)?.page;
      if (next) {
        const entry: OpenFile = { ...next, kind: 'page' };
        await openFile(entry, { nextStack: [entry], selectionPath: undefined });
      } else {
        setEditStack([]);
        setCurrentPage(undefined);
        setPageState(undefined);
        setSelectedId(undefined);
      }
    }
    setRefreshKey((count) => count + 1); // the preview is showing the old branch too
  }, [
    rescan,
    openFile,
    editDrafts,
    dropPageHistory,
    pageLoadRef,
    pageStateRef,
    projectRef,
    setConflictReason,
    setCurrentPage,
    setEditStack,
    setPageState,
    setRefreshKey,
    setSelectedId,
  ]);

  const completePropertySave = useCallback(async () => {
    // A floating source window may hold a pre-rename consumer. It was flushed
    // before the transaction; close it so later typing cannot restore stale source.
    setCodeWin(undefined);
    await reloadFromDisk();
  }, [reloadFromDisk, setCodeWin]);
  return { completePropertySave, reloadFromDisk };
}

// Drilling into a component.
export function useOpenComponent(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>) {
  const translate = useTranslate();
  const { editStackRef, pageStateRef, projectRef, scan } = coreState;
  const { openFile, pageLoadRef, showToast } = lifecycle;

  // Drill into a component: its own file becomes the edited document, and the
  // stack remembers what to come back to (pages and components alike, so
  // nesting works to any depth). A jump (an audit finding, a panel that lists
  // files) replaces the components above the page instead (stackAfterJump).
  const openComponent = useCallback(
    async (name: string, hostPath: string | undefined, hostOcc = 0, filePath: string | undefined = undefined, navigation: ComponentNavigation = 'drill') => {
      // A tag is only a local binding — `import Layout from
      // '@/layouts/BaseLayout.astro'` renders as <Layout> — so follow the
      // page's own import first, and fall back to matching by filename.
      const { currentPage: host, pageState: state } = pageStateRef.current;
      // The defaults canvas edits its instance in place; the component canvas's page opens its instances as any page does.
      if (host?.path?.includes('/.stacki/canvas/') && !isComponentCanvasPage(host.path)) {
        showToast(translate('shell.navigation.editDefaults'), 'info');
        return;
      }
      const request = pageLoadRef.current;
      const spec = (state?.editable ? state.model.imports : []).find((item) => item.name === name)?.path;
      let comp = undefined;
      // A caller that already knows the file means THAT file — the instances
      // popup names a component by where it lives, and two folders can hold
      // the same basename.
      if (filePath) {
        comp = componentAtPath(scan, name, filePath);
      }
      if (!comp && spec && host?.path) {
        const projectPath = projectRef.current?.path;
        if (!projectPath) {
          return;
        }
        const file = await resolveProjectImport(projectPath, host.path, spec);
        if (request !== pageLoadRef.current || pageStateRef.current.currentPage !== host) {
          return;
        }
        if (file && /\.astro$/i.test(file)) {
          const fileName = file.split('/').pop();
          assert(fileName !== undefined, 'Resolved component path has a filename');
          comp = { name: fileName.replace(/\.astro$/i, ''), path: file };
        } else if (file) {
          // A framework island (.jsx/.svelte/…) has no Astro tree to show.
          showToast(translate('shell.navigation.islandComponent', { name, extension: file.split('.').pop() ?? '' }), 'error');
          return;
        }
      }
      comp = comp || componentNamed(scan, name);
      if (!comp) {
        showToast(translate('shell.navigation.noComponentFile', { name }), 'error');
        return;
      }
      const nodes = state?.editable ? state.model.nodes : [];
      const instance = { path: hostPath, occurrence: hostOcc };
      if (navigation === 'jump') {
        assert(hostPath === undefined, 'A jump opens a component by its file, not from an instance');
        // The focus is worked out against the page alone: the components the jump replaces are not around it.
        const entry = componentEntry(editStackRef.current.slice(0, 1), nodes, comp, instance);
        await openFile(entry, { nextStack: stackAfterJump(entry), selectionPath: undefined });
        return;
      }
      const entry = componentEntry(editStackRef.current, nodes, comp, instance);
      await openFile(entry, { nextStack: stackWith(entry), selectionPath: undefined });
    },
    [scan, openFile, showToast, editStackRef, pageLoadRef, pageStateRef, projectRef, translate],
  );
  // Opens a component that no node of the open file names, through the component that renders it: each level goes on
  // the stack, so back steps out through them (a block renderer, then the block it drew).
  const openRenderedComponent = useCallback(
    async (levels: readonly RenderedLevel[]) => {
      const { pageState: state } = pageStateRef.current;
      const projectPath = projectRef.current?.path;
      if (!projectPath) {
        return;
      }
      const nodes = state?.editable ? state.model.nodes : [];
      let stack = editStackRef.current;
      let top: OpenFile | undefined;
      for (const level of levels) {
        const component = componentAtPath(scan, level.name, `${projectPath}/${level.file}`) ?? { name: level.name, path: `${projectPath}/${level.file}` };
        top = componentEntry(stack, nodes, component, { path: level.hostPath, occurrence: level.occurrence });
        stack = stackWith(top)(stack);
      }
      assert(top !== undefined, 'openRenderedComponent: there is a component to open');
      const nextStack = stack;
      await openFile(top, { nextStack: () => nextStack, selectionPath: undefined });
    },
    [scan, openFile, editStackRef, pageStateRef, projectRef],
  );
  return { openComponent, openRenderedComponent };
}

/** One component to open on the way to a rendered one: its name, project file, and the instance it was reached by. */
export interface RenderedLevel {
  readonly name: string;
  readonly file: string;
  readonly hostPath: string | undefined;
  readonly occurrence: number;
}

// Backing out of a component, and previewing an earlier version.
export function useCommitPreview(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>) {
  const translate = useTranslate();
  const { editStackRef, project, setBusy, setPreviewInfo, setPreviewRef } = coreState;
  const { openFile, showToast } = lifecycle;

  // Back out one level: to the parent component if nested, else to the page.
  const closeComponent = useCallback(async () => {
    const stack = editStackRef.current;
    if (stack.length < 2) {
      return;
    }
    const closing = stack.at(-1);
    assert(closing, 'Component stack must contain the component being closed');
    const next = stack.slice(0, -1);
    const parent = next.at(-1);
    assert(parent, 'Component stack must retain its parent');
    await openFile(parent, {
      nextStack: next,
      selectionPath: closing.hostKey ?? undefined,
    });
  }, [openFile, editStackRef]);

  // ----------------------------------------------------------------
  // Undo / redo
  //
  // One stack for the whole app, so ⌘Z means "undo the last thing I did"
  // wherever focus happens to be. Two kinds of entry live in it:
  //
  //   snapshot — the page model (or raw source) before an edit. Cheap to take
  //              and restores structure exactly, but only meaningful for the
  //              page it came from, so these are dropped when a page closes.
  //   command  — an {undo, redo} pair for anything outside the page model:
  //              a CSS file, a CMS entry, an asset rename. Each records how to
  //              put things back, so these survive page switches.
  // ----------------------------------------------------------------

  // Previewing an old version points the canvas at a second dev server running
  // against a checkout of that commit, and makes the editor read-only. The
  // read-only part is not decoration: the files behind that server are a
  // disposable checkout, so anything typed into them would be thrown away the
  // moment the preview ends, with nothing to say it had happened.
  const previewCommit = useCallback(
    async (commit: WireCommitInfo) => {
      if (!project) {
        return;
      }
      assert(commit.hash, 'Previewed commit must have a hash');
      setBusy(translate('shell.navigation.versionReady'));
      try {
        const preview = await previewProjectCommit(project.path, commit.hash);
        setPreviewRef(commit.hash);
        setPreviewInfo({ url: preview.url, subject: commit.subject, when: commit.when });
      } catch (error: unknown) {
        showToast(cleanError(error), 'error');
      } finally {
        setBusy(undefined);
      }
    },
    [project, showToast, setBusy, setPreviewInfo, setPreviewRef, translate],
  );

  // Named apart from exitPreview below, which is the app's own interactive
  // preview mode — a different thing entirely.
  const exitCommitPreview = useCallback(async () => {
    setPreviewRef(undefined);
    setPreviewInfo(undefined);
    if (project) {
      await stopProjectCommitPreview(project.path).catch(() => {});
    }
  }, [project, setPreviewInfo, setPreviewRef]);

  // Leaving the project (or closing it) must not leave a second server and a
  // checkout behind inside it.
  const openProjectPath = project?.path;
  useEffect(() => {
    if (openProjectPath === undefined) {
      return undefined;
    }
    return () => {
      void stopProjectCommitPreview(openProjectPath).catch(() => {});
    };
  }, [openProjectPath]);
  return { closeComponent, exitCommitPreview, previewCommit };
}

// The git state the History panel and the branch chip share.
export function useGitInfo(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>) {
  const { project, projectRef, refreshKey, setGitInfo, pageState } = coreState;
  const { showToast } = lifecycle;
  const requestRefresh = useRef<() => void>(() => undefined);
  // The refresh runs every 15 seconds; a failure that stays (git missing, a folder git refuses) must be said once, not at every tick.
  const lastFailure = useRef<string | undefined>(undefined);
  const savedChecksum = pageState === undefined ? undefined : saveStateBase(pageState.save);

  const refreshGit = useCallback(async () => {
    if (!project) {
      return undefined;
    }
    const result = await readGitInfo(project.path);
    if (!result.ok) {
      if (lastFailure.current !== result.error) {
        lastFailure.current = result.error;
        showToast(result.error, 'error');
      }
      return undefined;
    }
    lastFailure.current = undefined;
    if (projectRef.current?.path === project.path) {
      setGitInfo(result.value);
    }
    return result.value;
  }, [project, projectRef, showToast, setGitInfo]);

  useEffect(() => {
    let closed = false;
    const reader = createCoalescedRun(async () => {
      if (!closed) {
        await refreshGit();
      }
    });
    const refresh = () => {
      if (!document.hidden) {
        void reader.request();
      }
    };
    requestRefresh.current = () => void reader.request();
    // Git changes need not touch source files; keep branch and HEAD current independently.
    const offReturn = onWindowReturn(refresh);
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      closed = true;
      requestRefresh.current = () => undefined;
      offReturn();
      window.clearInterval(timer);
    };
  }, [refreshGit]);
  useEffect(() => {
    // Self writes skip filesystem notifications. Read Git after the save advances its
    // checksum, including undo/redo, without reading on every unsaved keystroke.
    requestRefresh.current();
  }, [refreshGit, refreshKey, savedChecksum]);
  return { refreshGit };
}

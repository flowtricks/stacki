// What the canvas is drawn from: its gate and notices, the breadcrumbs'
// labels, the marks on rendered nodes, the selection's paths and the
// overlay's info (appViewModel.ts).

import { selectedCopy } from '../../features/dynamicBlocks/dynamicCopies';
import { isCanvasRoot, isComponentCanvasPage } from '../../features/preview/componentCanvas/componentCanvasSession';
import { CANVAS_FRAME_TAG, CANVAS_GROUP_TAG, canvasBoxLabel } from '../../features/preview/componentCanvas/canvasPage';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { requestCanvasReports } from '../../editor/canvasQuery';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isFragmentNode, liveClassesById as classesByNodeId } from '../../editor/liveClasses';
import { isDataBound } from '../../editor/bindings';
import { thenBranch } from '../../editor/branches';
import { canvasEventSelectsSource, type CanvasEventRequest } from '../../editor/canvasClick';
import { nodeAtPath } from '../../editor/editorTree';
import { classLabel, elementLabel } from '../../editor/classNames';
import type { OverlayInfo } from '../../features/preview/PreviewOverlays';
import type { PreviewCrumb } from '../../features/preview/PreviewToolbar';
import type { SpacingHover } from '../../features/preview/PreviewOverlays';
import { projectRelativePath } from '../../lib/projectPath';
import { isOpenFile } from '../../editor/pageState';
import { type EditorNode } from '../../editor/pageView';
import { writeProjectFile, checkPreviewRender } from '../../ipc/appBridge';
import { judgeCanvasEvent, type CheckRender, type ShownFile } from '../../features/preview/previewGate';
import { type PreviewVerdict } from '../../../shared/page/previewToken';
import { PreviewOrigins, judgeRememberedClick } from '../../features/preview/previewSelection';
import type { JudgeCanvasEvent } from '../../features/preview/previewRuntime';
import { describePreviewReload, type PreviewReloadReason } from '../../features/preview/previewMessages';
import type { CanvasNoticeEvent } from '../../features/preview/canvasClickRetry';
import type { CanvasNotice } from '../../features/preview/canvasClickRecovery';
import { canvasClickLogText } from '../../features/preview/canvasClickLog';
import { dismissErrorToast, reportActionToast } from '../../ui/errorNotices';
import { TOAST_KEYS } from '../model/toastKeys';
import type { Translator } from '../../lib/i18n/localeContext';
import { trailOf } from '../model/pageGestures';
import { emptyNodeIdsOf } from '../model/pageQueries';
import { nodeStateIds } from '../model/canvasNodeStates';
import { useCoreState } from './appLifecycle';
import { useLifecycle } from './appNavigation';
import { useShortcuts } from './appPageOps';
import type { useCodeWindow, usePageOps } from './appViewModel';
import { pageDisplayLabel } from '../../lib/pageName';

// Asset file edits, and the preview-token gate.
export function useCanvasGate(
  coreState: ReturnType<typeof useCoreState>,
  lifecycle: ReturnType<typeof useLifecycle>,
  codeWindow: ReturnType<typeof useCodeWindow>,
) {
  const { codeWin, pageStateRef, projectRef, setCodeWin, setFileText } = coreState;
  const { fileSaverRef } = lifecycle;
  const { codeWinValue, isFileWin } = codeWindow;
  const origins = usePreviewOrigins(coreState);

  // File edits stream to disk (debounced) — the dev server picks them up.
  const setAssetFileText = useCallback(
    (text: string) => {
      setFileText(text);
      if (!codeWin || codeWin.kind !== 'file') {
        return;
      }
      const { rel, area } = codeWin;
      if (!rel) {
        return;
      }
      // Source files live anywhere in the project; assets are rooted in public/.
      const projectPath = projectRef.current?.path;
      const saver = fileSaverRef.current;
      if (!projectPath || !saver) {
        return;
      }
      saver.schedule(`${projectPath}|${area || 'public'}|${rel}`, () => writeProjectFile(area ?? 'public', projectPath, rel, text));
    },
    [codeWin, fileSaverRef, projectRef, setFileText],
  );

  // Close the window if its target disappears (page switch, node deleted).
  useEffect(() => {
    if (codeWin && !isFileWin && codeWinValue === undefined) {
      setCodeWin(undefined);
    }
  }, [codeWin, isFileWin, codeWinValue, setCodeWin]);

  // The preview-token gate (plan §9, step 7): a click selects only when the
  // canvas's rendering is the bytes the editor shows and the disk still holds
  // every file it came from. Read through refs at decision time, not captured.
  const judgeEvent = useCallback<JudgeCanvasEvent>(
    (token, render, request) => {
      const shown = (): ShownFile | undefined => {
        const { currentPage: open, pageState: state } = pageStateRef.current;
        const projectPath = projectRef.current?.path;
        if (!isOpenFile(open) || !state || !projectPath) {
          return undefined;
        }
        const file = projectRelativePath(projectPath, open.path, window.avb.platform);
        if (!eventSelectsShownFile(request, open, file)) {
          return undefined;
        }
        return {
          file,
          state,
          scope: open.kind === 'component' ? `${file}|` : '',
        };
      };
      const projectPath = projectRef.current?.path;
      const check: CheckRender = (checked) =>
        projectPath ? checkPreviewRender(projectPath, checked) : Promise.resolve<PreviewVerdict>({ tag: 'stale', reason: 'no-render', file: undefined });
      return request.kind === 'click'
        ? judgeRememberedClick(token, render, request.path, origins.current, check, shown)
        : judgeCanvasEvent(token, render, check, shown);
    },
    [pageStateRef, projectRef, origins],
  );
  return { judgeEvent, setAssetFileText };
}

// Retain only this file session's saved models while its canvas catches up.
function usePreviewOrigins({ currentPage, pageState }: Pick<ReturnType<typeof useCoreState>, 'currentPage' | 'pageState'>) {
  const origins = useRef(new PreviewOrigins());
  origins.current.remember(currentPage?.path, pageState?.editable ? pageState.origin : undefined);
  return origins;
}

function eventSelectsShownFile(
  request: CanvasEventRequest,
  open: { readonly kind: 'page' | 'component'; readonly focusPath?: string | undefined },
  file: string,
): boolean {
  const component = open.kind === 'component';
  return canvasEventSelectsSource(request, {
    focusPath: component ? (open.focusPath ?? undefined) : undefined,
    scope: component ? `${file}|` : '',
  });
}

// Canvas notices, and the classes the page rendered with.
export function useCanvasNotices(
  lifecycle: ReturnType<typeof useLifecycle>,
  coreState: ReturnType<typeof useCoreState>,
  shortcuts: ReturnType<typeof useShortcuts>,
) {
  const { showToast } = lifecycle;
  const translate = useTranslate();
  const { editStack, nodeClasses, project, setRefreshKey } = coreState;
  const { model } = shortcuts;

  // A click the canvas could not recover by itself (canvasClickRecovery.ts):
  // said once, in plain words, with what to do about it — and taken down as
  // soon as a click selects again.
  const noticeId = useRef<string | undefined>(undefined);
  const onCanvasNotice = useCallback(
    (event: CanvasNoticeEvent) => {
      const shown = noticeId.current;
      if (shown !== undefined) {
        dismissErrorToast(shown);
        noticeId.current = undefined;
      }
      if (event.kind === 'recovered') {
        return;
      }
      noticeId.current = reportActionToast(
        describeCanvasNotice(event.notice, translate),
        'warning',
        [
          { label: translate('shell.canvas.reload'), run: () => setRefreshKey((count) => count + 1) },
          { label: translate('shell.canvas.copyDetails'), run: () => navigator.clipboard.writeText(canvasClickLogText()) },
        ],
        { key: TOAST_KEYS.canvasClick },
      );
    },
    [setRefreshKey, translate],
  );

  // Past the patcher's caps the canvas reloads instead of patching (step 7):
  // honest about it, so a scroll position or an open menu lost to a reload is
  // explained. The reloads a patch could never avoid — a script that changed —
  // are what the canvas always did, and stay quiet.
  const onPreviewReload = useCallback(
    (reason: PreviewReloadReason) => {
      const why = describePreviewReload(reason, translate);
      if (why !== undefined) {
        showToast(why);
      }
    },
    [showToast, translate],
  );

  const editedRel =
    editStack.length > 1 && project?.path ? projectRelativePath(project.path, editStack[editStack.length - 1]?.path ?? '', window.avb.platform) : undefined;

  // The reported classes, keyed by node id — same walk as the render report,
  // so a path only has to be resolved once.
  const liveClassesById = React.useMemo(
    () => (nodeClasses && model ? classesByNodeId(nodeClasses, model.nodes, editedRel ? `${editedRel}|` : '') : undefined),
    [nodeClasses, model, editedRel],
  );

  // A class the source can't resolve — `class:list={["button_wrap", …]}` —
  // leaves a node named after its tag, or after a variable in the case of a
  // dynamic `<Tag>`. The page reports what each node rendered with, so the
  // breadcrumb and the canvas chip can say the same thing the navigator does.
  const liveLabel = (node: EditorNode, fromSource: string): string => {
    if (fromSource && fromSource !== node.name) {
      return fromSource;
    }
    const live = liveClassesById?.get(node.id)?.[0];
    return live === undefined ? fromSource : classLabel(live);
  };
  return { editedRel, liveClassesById, liveLabel, onCanvasNotice, onPreviewReload };
}

// Breadcrumb labels and the file being edited.
export function useCrumbLabels(
  pageOps: ReturnType<typeof usePageOps>,
  canvasNotices: ReturnType<typeof useCanvasNotices>,
  coreState: ReturnType<typeof useCoreState>,
  shortcuts: ReturnType<typeof useShortcuts>,
) {
  const { currentLayoutName, tree } = pageOps;
  const { dynamicTags } = shortcuts;
  const { liveLabel } = canvasNotices;
  const { currentPage, editStack, project, setNodeClasses, setNodeStates } = coreState;
  const { setRenderedPaths } = coreState;

  // Breadcrumb trail for the canvas toolbar: page → ancestors → selection.
  const crumbLabel = (node: EditorNode): string => {
    // The component canvas's root is its page's own <html>, not a layout; its boxes are named by their captions.
    if (node.kind === 'element' && isComponentCanvasPage(currentPage?.path)) {
      if (node.name === 'html') {
        return 'html'; // i18n-ignore: the element's own tag name, as elements are named everywhere.
      }
      if (isCanvasBoxTag(node.name)) {
        return canvasBoxLabel(node);
      }
    }
    if (node.id === 'layout') {
      return currentLayoutName || node.name || 'layout';
    }
    // A loop item's `<Block>` is named by the component the selected copy renders, as its Navigator row is.
    const dynamicPath = dynamicTags.size === 0 ? undefined : tree.path(node.id);
    const dynamicTag = dynamicPath === undefined ? undefined : dynamicTags.get(dynamicPath);
    if (dynamicTag !== undefined) {
      const copy = selectedCopy(dynamicTag, coreState.canvasCopy?.nodeId === node.id ? coreState.canvasCopy.occurrence : undefined);
      if (copy?.copy.outcome.kind === 'component') {
        return copy.copy.outcome.component.name;
      }
    }
    switch (node.kind) {
      case 'text':
        return 'text';
      case 'comment':
        return 'comment';
      case 'expr':
      case 'function':
        return 'code';
      case 'map': {
        const at = node.head.indexOf('.map');
        return at > 0 ? node.head.slice(0, at + 4) : 'loop';
      }
      case 'cond':
        return `if ${node.test}`;
      case 'branch':
        return node.name === 'else' ? 'else' : 'then';
      case 'element':
      case 'raw':
        // First class wins; fall back to the bare tag when the element has
        // none. Reads `class:list` too, so a component's inner elements are
        // named the same way the navigator names them.
        return liveLabel(node, elementLabel(node));
      case 'component':
      case 'raw-line':
      case 'chunk-group':
        // `<Tag>` from `const Tag = tag` renders a real element and its name
        // is a variable, so the class it rendered with names it better.
        if (node.dynamicTag) {
          return liveLabel(node, elementLabel(node));
        }
        return node.name || node.kind;
    }
  };

  // The file being edited, relative to src/ — how the CMS addresses a page's
  // own data (`pages/index.astro#rotatingWords`).
  const openEditableFile = editStack[editStack.length - 1] ?? (currentPage?.kind === 'route' ? undefined : currentPage);
  const openFileSourceRel = (() => {
    const path = openEditableFile?.path;
    if (!path || !project?.path) {
      return undefined;
    }
    const rel = projectRelativePath(project.path, path, window.avb.platform);
    return rel.startsWith('src/') ? rel.slice(4) : rel;
  })();
  // An edit that renumbers paths leaves a report from before it describing
  // nodes that have since moved. Drop it and show nothing until the page has
  // re-rendered and said so again — a marker on the wrong row is worse than
  // none. An edit that keeps every path (a style, a text, an attribute) keeps
  // the report: the canvas only re-sends what changed, so dropping it there
  // lost the navigator's ::before rows, and its hidden and inert marks, until
  // something else changed.
  const structure = React.useMemo(() => [...tree.byPath.keys()].join('|'), [tree]);
  useEffect(() => {
    setRenderedPaths(undefined);
    setNodeStates(undefined);
    setNodeClasses(undefined);
    // The canvas sends a report only when it changes, so one dropped here was
    // never sent again when the page's answer stayed the same: ask for all of
    // them. They arrive after the page has re-rendered to the new tree.
    requestCanvasReports();
  }, [structure, setNodeClasses, setNodeStates, setRenderedPaths]);

  // What the spacing box is pointing at, drawn over the selected element on the
  // canvas — see spacingBands.js.
  const [spacingHover, setSpacingHover] = useState<SpacingHover | undefined>(undefined);
  return { crumbLabel, openEditableFile, openFileSourceRel, setSpacingHover, spacingHover };
}

// The breadcrumb trail, and what the navigator marks.
export function useCanvasMarks(
  coreState: ReturnType<typeof useCoreState>,
  shortcuts: ReturnType<typeof useShortcuts>,
  pageOps: ReturnType<typeof usePageOps>,
  crumbLabels: ReturnType<typeof useCrumbLabels>,
  canvasNotices: ReturnType<typeof useCanvasNotices>,
) {
  const { currentPage, nodeStates, renderedPaths, selectedId } = coreState;
  const translate = useTranslate();
  const { model } = shortcuts;
  const { selectedAncestors, tree } = pageOps;
  const { crumbLabel } = crumbLabels;
  const { editedRel } = canvasNotices;

  const crumbs: PreviewCrumb[] = [];
  if (currentPage) {
    const page = coreState.scan.pages.find((entry) => entry.path === currentPage.path);
    crumbs.push({
      id: undefined,
      label: page ? pageDisplayLabel(page, translate) : currentPage.name.replace(/\.(astro|mdx?)$/i, ''),
    });
  }
  if (model && selectedId === 'frontmatter') {
    crumbs.push({ id: 'frontmatter', label: 'Frontmatter' }); // i18n-ignore: the file format's own word, shown as written.
  } else if (model && selectedId) {
    // On the component canvas's page the page's scaffolding (its <body>) is not the person's markup: the trail names the
    // canvas root (<html>), the boxes and the frame's instance, as the Navigator lists them.
    const chain = isComponentCanvasPage(currentPage?.path)
      ? selectedAncestors.filter((node) => node.kind === 'component' || (node.kind === 'element' && (node.name === 'html' || isCanvasBoxTag(node.name))))
      : selectedAncestors;
    // A then has no row in the navigator, so the trail doesn't name it either —
    // "if command › then › hero-command" said "then" to no one (see
    // branches.js).
    crumbs.push(...chain.filter((node, i) => node !== thenBranch(chain[i - 1])).map((node) => ({ id: node.id, label: crumbLabel(node) })));
  }

  // Canvas outlines: nodes are addressed by their index path in the tree
  // (matching the marker paths the dev server's plugin injects).
  // While a component is open the tree is that component's file, not the
  // page, so ask in that file's namespace — the plugin marks every .astro
  // under src with one. The canvas still shows the page, where those markers
  // appear once per instance, so every instance outlines.
  // Which nodes put nothing on the page, as ids. A node counts as rendering if
  // it rendered something itself OR anything under it did: a layout wraps
  // <html>, so its own markers are split across <head> and <body> and never
  // pair up, but its children measure fine — without the ancestor closure it
  // would read as empty. Everything left over really did produce nothing,
  // including nodes inside a component that never evaluated its slot, whose
  // markers were never emitted at all.
  const emptyNodeIds = React.useMemo(
    () => (renderedPaths && model ? emptyNodeIdsOf(renderedPaths, model.nodes, editedRel) : undefined),
    [renderedPaths, model, editedRel],
  );

  // The reported paths as node ids, so the navigator can mark rows without
  // knowing anything about index paths.
  const stateIds = React.useMemo(() => {
    const empty = { hidden: new Set<string>(), inert: new Set<string>(), before: new Set<string>(), after: new Set<string>() };
    if (!nodeStates || !model) {
      return empty;
    }
    // A ::before or ::after is kept only for a node that is one HTML element (canvasNodeStates.ts).
    return nodeStateIds(nodeStates, tree.byPath, editedRel ? `${editedRel}|` : '');
  }, [nodeStates, model, editedRel, tree]);
  return { crumbs, emptyNodeIds, stateIds };
}

// Marker paths, the selection trail, and the tab highlight.
export function useSelectionPaths(
  shortcuts: ReturnType<typeof useShortcuts>,
  pageOps: ReturnType<typeof usePageOps>,
  canvasNotices: ReturnType<typeof useCanvasNotices>,
  coreState: ReturnType<typeof useCoreState>,
) {
  const { model } = shortcuts;
  const { tree } = pageOps;
  const { editedRel } = canvasNotices;
  const { currentPage, editStack, project } = coreState;
  const { selectedId, selectionKeysRef, canvasPathForRef } = coreState;

  const pathFor = (id: string | undefined): string | undefined => {
    if (!model || !id) {
      return undefined;
    }
    const path = tree.path(id);
    if (path === undefined) {
      return undefined;
    }
    return editedRel ? `${editedRel}|${path}` : path;
  };
  // Read by edits bound before this tree existed (appState.ts).
  canvasPathForRef.current = pathFor;
  // The right panel stays on whichever tab the user picked, whatever gets
  // selected next. (S / D switch it by hand.)

  // What ⇧⌘C copies: the route an editor would take to reach the selection —
  // the page, the instance of each component drilled into on the way down,
  // then the node itself — so an agent reading it lands on the markup the user
  // is looking at, not on some other use of the same component. With nothing
  // selected the open file alone still says where the user is.
  //
  // Deliberately "<file>#<index path>" rather than a marker path: a marker is
  // namespaced only when it names a component, and every entry here needs to
  // say which file it belongs to. The file is the one open at that level of the
  // stack, so it's read from the stack rather than parsed out of the key.
  // Through a ref because the menu handler is bound long before this is in scope.
  const relOf = (abs: string | undefined): string | undefined =>
    abs && project?.path ? projectRelativePath(project.path, abs, window.avb.platform) : undefined;
  const openRel = relOf(currentPage?.path);
  const leafPath = selectedId ? tree.path(selectedId) : undefined;
  selectionKeysRef.current = !openRel
    ? []
    : [
        ...editStack
          .slice(1)
          .map((entry, i) => {
            const host = relOf(editStack[i]?.path);
            return entry.hostKey && host ? `${host}#${trailOf(entry.hostKey).join('.')}` : undefined;
          })
          .filter((key): key is string => key !== undefined),
        selectedId === 'frontmatter' ? `${openRel}#frontmatter` : leafPath !== undefined ? `${openRel}#${leafPath}` : `${openRel}#`,
      ];

  return { openRel, pathFor };
}

// What a canvas outline says about its node.
export function useOverlayInfo(
  shortcuts: ReturnType<typeof useShortcuts>,
  pageOps: ReturnType<typeof usePageOps>,
  crumbLabels: ReturnType<typeof useCrumbLabels>,
) {
  const { model, dynamicTags } = shortcuts;
  const { currentLayoutName } = pageOps;
  const { crumbLabel } = crumbLabels;

  const overlayInfo = (path: string, occurrence?: number): OverlayInfo | undefined => {
    const base = nodeOverlayInfo(path);
    // A loop item's `<Block>` is the component its item resolves to: named and coloured as that component's instance.
    const tag = base === undefined ? undefined : dynamicTags.get(path.split('|').pop() ?? path);
    const copy = tag === undefined ? undefined : selectedCopy(tag, occurrence);
    if (base === undefined || copy?.copy.outcome.kind !== 'component') {
      return base;
    }
    return { ...base, label: copy.copy.outcome.component.name, kind: 'component', dynamicTag: false, nodeKind: 'component', bound: false };
  };
  const nodeOverlayInfo = (path: string): OverlayInfo | undefined => {
    if (!model || !path) {
      return undefined;
    }
    const node = nodeAtPath(model.nodes, trailOf(path));
    if (!node) {
      return undefined;
    }
    // The component canvas's root is its page's own <html>, not a layout.
    const canvasRoot = isCanvasRoot(path);
    const label = node.id === 'layout' && !canvasRoot ? currentLayoutName || node.name || 'layout' : crumbLabel(node);
    // Fragments group inline content rather than referring to another component.
    // Their outlines use ordinary element styling, as dynamic tags already do.
    const kind = isFragmentNode(node)
      ? 'element'
      : node.kind === 'component' && !node.dynamicTag
        ? 'component'
        : node.kind === 'map' || node.kind === 'cond' || node.kind === 'branch'
          ? 'map'
          : 'element';
    // The tag drives the overlay's icon, so it matches the Navigator row: a component canvas box is listed as a div.
    const tag = node.kind === 'element' && isCanvasBoxTag(node.name) ? 'div' : node.kind === 'element' || node.kind === 'raw' ? node.name : undefined;
    return {
      label,
      kind,
      tag,
      astroAsset: !!node.astroAsset,
      dynamicTag: !!node.dynamicTag,
      nodeKind: node.kind,
      childCount: 'children' in node && Array.isArray(node.children) ? node.children.length : 0,
      isLayout: node.id === 'layout' && !canvasRoot,
      bound: kind === 'element' && isDataBound(node),
      hostContent: node.kind === 'element' && node.name === 'slot',
    };
  };
  return { overlayInfo };
}

/** What the person reads when a click could not be applied: what happened, never whose fault. */
export function describeCanvasNotice(notice: CanvasNotice, translate: Translator): string {
  switch (notice.kind) {
    case 'out-of-step':
      return translate('shell.canvas.outOfStep');
    case 'other-page':
      return translate('shell.canvas.otherPage', { file: notice.file });
    case 'unmarked':
      return translate('shell.canvas.unmarked', { file: notice.file });
    case 'too-large':
      return translate('shell.canvas.tooLarge');
    case 'unreachable':
      return translate('shell.canvas.unreachable');
    default: {
      const exhaustive: never = notice;
      return exhaustive;
    }
  }
}

// Whether an element of the component canvas's page is one of its boxes (canvasPage.ts), selected and named as a div.
function isCanvasBoxTag(name: string): boolean {
  return name === CANVAS_FRAME_TAG || name === CANVAS_GROUP_TAG;
}

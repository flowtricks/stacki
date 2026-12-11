// Inserting items, the keyboard and menu shortcuts, the interactive preview,
// escape keys, routes, collections and their sample entries, cleaning up
// queries, and composing the node edits (App.tsx).

import { stepRichHistory } from '../../editor/canvasTextFocus';
import { PREVIEW_SHORTCUT } from '../railShortcuts';
import { editingOffFor } from '../../lib/editorGate';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useCallback, useEffect, useRef } from 'react';
import { assert } from '../../../shared/core/assert';
import { data, type Data } from '../../../shared/core/boundary';
import type { ImportDecl } from '../../../shared/page/pageNode';
import { previewReloadAsked } from '../../features/preview/previewSupervisorBus';
import { loadCatalog } from '../../features/props/loopCatalog';
import { loadSanitySample } from '../../features/props/loopSettingsData';
import { insertTargetFor as placeInsert } from '../../editor/insertTarget';
import { showInsertOnCanvas } from '../../editor/canvasInsertShow';
import { editTrace } from '../../lib/editTrace';
import { documentOfPath, placementNodeOfItem } from '../../editor/placementCheck';
import { gatePlacement, placementNotice } from '../model/placementGate';
import { frontmatterGesture, insertGesture } from '../../editor/editGestures';
import {
  collectionsInScope,
  type ImportedCall,
  importedCallsInScope,
  sanityFetchesInScope,
  type SanityFetch,
  markedQueries,
  QUERY_MARK,
  referencesInScope,
  removeMarkedQuery,
} from '../../editor/dataSuggest';
import type { InsertChoice, InsertItem } from '../../features/palette/InsertSearch';
import type { InsertTarget } from '../../editor/insertTarget';
import { toRecord } from '../../../shared/core/record';
import { identifierMention } from '../../../shared/page/identifierMention';
import { type EditorModel } from '../../editor/pageView';
import {
  onCmsInventoryChanged,
  readContentCollections,
  readDynamicPaths,
  readInjectedRoutes,
  readSampleEntry,
  readSampleValue,
  runNativeEdit,
} from '../../ipc/appBridge';
import { appShortcutRoute } from '../../features/apps/appsRuntime';
import { newId, routeToPath } from '../model/nodeFactory';
import { dynamicEntryIndexOf, previewNeedsPath, previewPageFor, previewPathOfPage } from '../model/previewPage';
import { astroAssetGesture, insertedNode } from '../model/pageGestures';
import { trackDeleteKeyZone } from '../model/deleteKeyZone';
import { type AppKeys, handleAppKeyDown, copySelectionTrail, inEditable, type MenuEdits, menuCopy, menuPaste } from '../model/appKeys';
import { useCoreState } from './appLifecycle';
import { useLifecycle } from './appNavigation';
import { useNavigation } from './appHistory';
import { useWrapNode } from './appWrapNode';
import { windowHeld } from '../../ui/busyLock';
import { historyStepOfPress } from '../../../shared/properties/keyPress';
import {
  useHistory,
  useAddComponent,
  useComponentQueries,
  useCreateComponent,
  useMoveNode,
  useRemoveNode,
  useCopyNode,
  usePasteNode,
  useInsertPalette,
  useCanvasMessages,
} from './appNodeEdits';

// Editing nodes from the navigator and the palette.
export function useNodeEdits(coreState: ReturnType<typeof useCoreState>, lifecycle: ReturnType<typeof useLifecycle>, history: ReturnType<typeof useHistory>) {
  const addComponentScope = useAddComponent(coreState, history, lifecycle);
  const componentQueries = useComponentQueries(coreState);
  const createComponent = useCreateComponent(coreState, componentQueries, lifecycle, history);
  const moveNodeScope = useMoveNode(coreState, history, lifecycle);
  const wrapNodeScope = useWrapNode(coreState, history);
  const removeNodeScope = useRemoveNode(coreState, lifecycle, history);
  const copyNodeScope = useCopyNode(coreState, removeNodeScope, lifecycle, history);
  const pasteNodeScope = usePasteNode(removeNodeScope, coreState, addComponentScope, lifecycle, history);
  const insertPalette = useInsertPalette(coreState);
  useCanvasMessages(coreState, insertPalette);
  return {
    ...addComponentScope,
    ...componentQueries,
    ...createComponent,
    ...moveNodeScope,
    ...wrapNodeScope,
    ...removeNodeScope,
    ...copyNodeScope,
    ...pasteNodeScope,
    ...insertPalette,
  };
}

// Inserting what the palette picked.
export function useInsertItem(
  coreState: ReturnType<typeof useCoreState>,
  nodeEdits: ReturnType<typeof useNodeEdits>,
  lifecycle: ReturnType<typeof useLifecycle>,
  history: ReturnType<typeof useHistory>,
) {
  const { cmsRel, contentName, insertables, leftTab, pageStateRef, selectedIdRef } = coreState;
  const { canvasPathForRef, setSelectedId } = coreState;
  const { addComponent, setInsertOpen, warmComponent } = nodeEdits;
  const { reportFailure, showToast } = lifecycle;
  const { commitEdit } = history;
  const translate = useTranslate();

  // Where a new node goes — see insertTarget.js. The rule lives there so the
  // "why did that land next to the section instead of in it?" answer can be
  // read, and tested, without a running app.
  const insertTargetFor = useCallback(
    (model: EditorModel, selectionId: string | undefined, item: InsertItem) => placeInsert(model, selectionId, item, insertables),
    [insertables],
  );

  // Inserts `item` where `aimed` points: the selection's place for the palette and the panel's click, the drop's
  // place for a drag from the Add elements panel. One path, so a drop and a click write the same node.
  const insertItemAt = useCallback(
    (item: InsertChoice, aimed: InsertTarget) => {
      editTrace.begin(`insert ${item.type}`);
      setInsertOpen(false);
      const refusedFor = editingOffFor('insert');
      if (refusedFor !== undefined) {
        showToast(translate('studio.collab.roleCannot', { role: refusedFor }), 'error');
        return;
      }
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        return;
      }

      // A component is placed (and refused, or moved with a note) by addComponent, which asks the same rule once it has read the component.
      if (item.type === 'component') {
        void addComponent(item.path ?? item.name, aimed).catch(reportFailure);
        return;
      }
      // The one placement rule: a refusal writes nothing; the nearest valid place is used, with a note saying so.
      const pagePath = pageStateRef.current.currentPage?.path;
      const subject = placementNodeOfItem(item, { insertables, document: documentOfPath(pagePath) });
      const gate = subject === undefined ? undefined : gatePlacement(state.model, { kind: 'new', node: subject }, aimed, { insertables, pagePath });
      const notice = gate === undefined ? undefined : placementNotice(gate, translate);
      if (notice !== undefined) {
        showToast(notice.text, notice.tone);
      }
      if (gate?.kind === 'stop') {
        return;
      }
      const target = gate === undefined ? aimed : gate.target;

      // <Image>/<Picture> need `import { … } from 'astro:assets'` — a named
      // import of a virtual module, so there is no file path to resolve the
      // way a project component's is.
      if (item.type === 'astroAsset') {
        const assetId = newId();
        commitEdit(astroAssetGesture(state.model, { id: assetId, name: item.name }, target));
        setSelectedId(assetId);
        return;
      }

      const id = newId();
      const node = insertedNode(item, id);
      if (!node) {
        return;
      }
      // Step 6, insert: a new node needs no import, so it is one request.
      editTrace.mark('placed');
      if (commitEdit(insertGesture(state.model, node, target, { urgency: true }))) {
        editTrace.mark('committed');
        // Drawn on the canvas at once, planned against the tree as it stood; the rebuilt page replaces it.
        showInsertOnCanvas(state.model, target, node, (nodeId) => canvasPathForRef.current(nodeId));
        editTrace.mark('canvas told');
      }
      editTrace.finish();
      setSelectedId(id);
    },
    [addComponent, commitEdit, canvasPathForRef, reportFailure, showToast, translate, insertables, pageStateRef, setInsertOpen, setSelectedId],
  );

  // The palette's pick, and the Add elements panel's click: where the selection points (insertTarget.ts).
  const insertItem = useCallback(
    (item: InsertItem) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable) {
        setInsertOpen(false);
        return;
      }
      insertItemAt(item, insertTargetFor(state.model, selectedIdRef.current, item));
    },
    [insertItemAt, insertTargetFor, pageStateRef, selectedIdRef, setInsertOpen],
  );

  // Why the palette cannot put an item where the selection points: the refusal, or undefined when it can (or lands beside, with a note).
  const placementForItem = useCallback(
    (item: InsertItem) => {
      const state = pageStateRef.current.pageState;
      if (!state?.editable || item.type === 'component' || item.type === 'astroAsset') {
        return undefined;
      }
      const pagePath = pageStateRef.current.currentPage?.path;
      const subject = placementNodeOfItem(item, { insertables, document: documentOfPath(pagePath) });
      if (subject === undefined) {
        return undefined;
      }
      const gate = gatePlacement(state.model, { kind: 'new', node: subject }, insertTargetFor(state.model, selectedIdRef.current, item), {
        insertables,
        pagePath,
      });
      return gate.kind === 'stop' ? gate.refusal : undefined;
    },
    [insertTargetFor, insertables, pageStateRef, selectedIdRef],
  );

  // True while the CMS covers the canvas: the page-editing shortcuts below
  // would act on a selection the user can't see.
  const cmsOpenRef = useRef(false);
  cmsOpenRef.current = leftTab === 'cms' && (!!cmsRel || !!contentName);
  // The palette is on this item: a component's reads start now, so choosing it finds them done.
  const warmInsertItem = useCallback(
    (item: InsertItem): void => {
      if (item.type === 'component') {
        warmComponent(item.path ?? item.name);
      }
    },
    [warmComponent],
  );
  return { cmsOpenRef, insertItem, insertItemAt, placementForItem, warmInsertItem };
}

// The app’s keyboard shortcuts.
export function useKeyboard(
  lifecycle: ReturnType<typeof useLifecycle>,
  coreState: ReturnType<typeof useCoreState>,
  nodeEdits: ReturnType<typeof useNodeEdits>,
  insertItemScope: ReturnType<typeof useInsertItem>,
  history: ReturnType<typeof useHistory>,
) {
  const { historyRef, reportFailure } = lifecycle;
  const { openCodeWindowRef, pageStateRef, pseudoPickRef, selectedIdRef, setClassFocus } = coreState;
  const { setCreateRequest, setLeftTab, setRightTab } = coreState;
  const { copyNode, duplicateNode, nodeClipboardRef, pasteNode, removeNode, wrapNode } = nodeEdits;
  const { setInsertOpen } = nodeEdits;
  const { cmsOpenRef } = insertItemScope;
  const { redo, undo } = history;

  // Keyboard: ⌘Z undoes, ⇧⌘Z / ⌘Y redoes (app-wide, even inside fields —
  // field edits live in the same history); Delete/Backspace removes, ⌘C
  // copies, ⌘D duplicates, ⌘V pastes, ⌘⌥G / ⌘⌥A wrap in a div / an <a> —
  // unless the user is typing in a field.
  useEffect(() => {
    const keys: AppKeys = {
      historyRef,
      pageStateRef,
      selectedIdRef,
      pseudoPickRef,
      openCodeWindowRef,
      nodeClipboardRef,
      cmsOpenRef,
      undo,
      redo,
      setInsertOpen,
      setLeftTab,
      setCreateRequest,
      setRightTab,
      setClassFocus,
      removeNode,
      copyNode,
      duplicateNode,
      wrapNode,
      pasteNode,
      reportFailure,
    };
    const onKeyDown = (event: KeyboardEvent): void => handleAppKeyDown(event, keys);
    document.addEventListener('keydown', onKeyDown);
    const stopZone = trackDeleteKeyZone(document, window);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      stopZone();
    };
  }, [
    removeNode,
    copyNode,
    duplicateNode,
    wrapNode,
    pasteNode,
    undo,
    redo,
    reportFailure,
    cmsOpenRef,
    historyRef,
    nodeClipboardRef,
    openCodeWindowRef,
    pageStateRef,
    pseudoPickRef,
    selectedIdRef,
    setClassFocus,
    setCreateRequest,
    setInsertOpen,
    setLeftTab,
    setRightTab,
  ]);
}

// A field whose undo is the app's (data-app-undo).
function appUndoField(target: unknown): boolean {
  return target instanceof Element && target.closest('[data-app-undo]') !== null;
}

// Application-menu shortcuts.
export function useMenuShortcuts(
  lifecycle: ReturnType<typeof useLifecycle>,
  coreState: ReturnType<typeof useCoreState>,
  insertItemScope: ReturnType<typeof useInsertItem>,
  nodeEdits: ReturnType<typeof useNodeEdits>,
  history: ReturnType<typeof useHistory>,
) {
  const { flushSave, reportFailure, showToast } = lifecycle;
  const translate = useTranslate();
  const { pageStateRef, projectRef, pseudoPickRef, selectedIdRef, selectionKeysRef, setRefreshKey } = coreState;
  const { cmsOpenRef } = insertItemScope;
  const { copyNode, nodeClipboardRef, pasteNode } = nodeEdits;
  const { redo, undo } = history;

  // Application-menu shortcuts: on macOS the native menu consumes ⌘Z/⌘C/⌘V
  // before the DOM sees them, so those arrive here via IPC instead. Copy and
  // paste route to the focused text field when one is active, otherwise to
  // the selected node.
  useEffect(() => {
    const copying = { flushSave, showToast, projectRef, selectionKeysRef, translate };
    const copySelection = (): Promise<void> => copySelectionTrail(copying);
    const menu: MenuEdits = {
      selectedIdRef,
      pseudoPickRef,
      pageStateRef,
      cmsOpenRef,
      nodeClipboardRef,
      copyNode,
      pasteNode,
      reportFailure,
    };
    // The Content field writes the page at every keystroke, so its undo is the page's: the browser's own history of
    // the box loses every step whenever the page's content is put back into it, and never held a typed line break.
    // The key, where it reaches the page, is taken here; where the menu takes it first, below.
    const onFieldUndo = (event: KeyboardEvent) => {
      // Named by the editor's one rule (shared/properties/keyPress.ts), as handleHistoryKey names it.
      const step = historyStepOfPress(event);
      if (step === undefined || !appUndoField(event.target) || windowHeld()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void (step === 'redo' ? redo() : undo());
    };
    document.addEventListener('keydown', onFieldUndo, true);
    const offs = [
      // ⌘Z is a menu accelerator, so the key never reaches the page: whatever
      // this decides is the only undo there is.
      //
      // Typing has its own, and the field is the only thing that knows what was
      // typed — a rename half-finished in a text box is not an entry on the
      // app's stack. So a field gets its own undo handed back to it.
      //
      // Everything else is the app's. It used to run only while a page was open
      // and the CMS was closed, which left every view that ISN'T a page unable
      // to undo anything it had recorded: the variables panel, the assets
      // panel, the CMS itself. A command carries its own inverse and needs no
      // page — and a snapshot without one is dropped rather than applied, which
      // undo already does.
      //
      // Focus in an app's frame (docs/apps.md, "Undo, redo and shortcuts"): the
      // menu takes ⌘Z before the frame sees it, so it is routed here. A text
      // field in the app undoes its own typing, an app that keeps the shortcut
      // hears `shortcut.press`, and otherwise this is Stacki's undo, once: the
      // frame never saw the key, so its SDK forwarded nothing.
      // Commands that change the project do nothing while a cover holds the window (src/ui/busyLock.ts); copying does.
      window.avb.onMenu('undo', () => {
        if (windowHeld()) {
          return;
        }
        if (appUndoField(document.activeElement ?? undefined)) {
          void undo();
          return;
        }
        if (stepRichHistory('undo')) {
          return;
        }
        const route = appShortcutRoute('Mod+Z', document.activeElement ?? undefined);
        if (route === 'app') {
          return;
        }
        // A text field in the app's frame: the field's own undo, as for a field of Stacki's.
        if (route === 'native') {
          runNativeEdit('undo');
          return;
        }
        if (inEditable()) {
          runNativeEdit('undo');
          return;
        }
        // Undo reports its own failures.
        void undo();
      }),
      window.avb.onMenu('redo', () => {
        if (windowHeld()) {
          return;
        }
        if (appUndoField(document.activeElement ?? undefined)) {
          void redo();
          return;
        }
        if (stepRichHistory('redo')) {
          return;
        }
        const route = appShortcutRoute('Mod+Shift+Z', document.activeElement ?? undefined);
        if (route === 'app') {
          return;
        }
        // A text field in the app's frame: the field's own redo, as for a field of Stacki's.
        if (route === 'native') {
          runNativeEdit('redo');
          return;
        }
        if (inEditable()) {
          runNativeEdit('redo');
          return;
        }
        // Redo reports its own failures.
        void redo();
      }),
      window.avb.onMenu('copy', () => menuCopy(menu)),
      window.avb.onMenu('paste', () => {
        if (!windowHeld()) {
          menuPaste(menu);
        }
      }),
      // ⇧⌘C — the selection's file:line trail, for pasting into an AI chat.
      // Copies markup coordinates, not markup: ⌘C already does the node.
      window.avb.onMenu('copySelection', () => {
        void copySelection().catch(reportFailure);
      }),
      // ⌘R and ⇧⌘R, wherever focus is: the menu accelerator runs before any page key handling, so a focused text field cannot swallow
      // it, and the main process sends it here (electron/app/reloadRouting.ts) only while a project is open. The same bump as the
      // toolbar's refresh button; with no site loaded it remounts nothing visible.
      window.avb.onMenu('refreshPreview', () => {
        if (!windowHeld()) {
          setRefreshKey((count) => count + 1);
          previewReloadAsked();
        }
      }),
    ];
    return () => {
      document.removeEventListener('keydown', onFieldUndo, true);
      offs.forEach((off) => off());
    };
  }, [
    translate,
    setRefreshKey,
    undo,
    redo,
    copyNode,
    pasteNode,
    flushSave,
    showToast,
    reportFailure,
    cmsOpenRef,
    nodeClipboardRef,
    pageStateRef,
    projectRef,
    pseudoPickRef,
    selectedIdRef,
    selectionKeysRef,
  ]);
}

// The interactive preview mode.
export function useInteractivePreview(coreState: ReturnType<typeof useCoreState>, navigation: ReturnType<typeof useNavigation>) {
  const { devUrl, inPreview, inPreviewRef, livePathRef, pageStateRef, previewIframeRef } = coreState;
  const { currentPage, dynamicIndex, dynamicPaths, editStack, previewPathRef, scan, setInPreview, setPreviewSource, trailingSlash } = coreState;
  const { selectPage } = navigation;

  // ----------------------------------------------------------------
  // Interactive preview mode — browse the site inside the app. The page
  // switcher and the preview drive each other (previewPage.ts): a page
  // picked while previewing loads in the preview, and a link followed in
  // the preview opens its page in the editor, preview mode staying on.
  // ----------------------------------------------------------------

  // Whatever the canvas is showing — which for a dynamic page is one entry's
  // URL, not its pattern. Opening /blog/[...id] asks the dev server for a
  // route no page produces, and it answers with the site's 404, while the
  // URL field (built from the same entry) went on claiming otherwise.
  const canvasPath = useCallback(
    () => livePathRef.current || routeToPath(pageStateRef.current.currentPage?.route || '/', trailingSlash),
    [livePathRef, pageStateRef, trailingSlash],
  );

  const enterPreview = useCallback(() => {
    if (!devUrl) {
      return;
    }
    const path = canvasPath();
    previewPathRef.current = path;
    setPreviewSource(devUrl + path);
    setInPreview(true);
  }, [devUrl, canvasPath, previewPathRef, setInPreview, setPreviewSource]);

  // The editor already follows the preview's page as it goes, so leaving only closes it.
  const exitPreview = useCallback(() => {
    setInPreview(false);
  }, [setInPreview]);

  // The switcher drives the preview: a page opened while previewing loads in it,
  // unless the preview is already there (it opened the page itself, below).
  const openPath = currentPage?.path;
  // The page the canvas renders, as canvasRouteOf reads it: a component shows its page.
  const canvasRoute = (editStack[0] ?? currentPage)?.route;
  // A dynamic page's entries arrive after the page opens, and name where it loads.
  const entryRoute = dynamicPaths[dynamicIndex]?.route;
  useEffect(() => {
    if (!inPreview || !devUrl) {
      return;
    }
    const page = canvasRoute === undefined ? undefined : { route: canvasRoute, path: routeToPath(canvasRoute, trailingSlash) };
    const path = previewPathOfPage(page, canvasPath());
    if (previewNeedsPath(previewPathRef.current, path)) {
      previewPathRef.current = path;
      setPreviewSource(devUrl + path);
    }
  }, [inPreview, devUrl, openPath, canvasRoute, entryRoute, canvasPath, previewPathRef, setPreviewSource, trailingSlash]);

  // The preview drives the switcher: the preload posts avb:navigated from every
  // loaded frame and after each client-side navigation, and the page it names opens.
  const follow = useRef({ pages: scan.pages, selectPage, pageStateRef });
  follow.current = { pages: scan.pages, selectPage, pageStateRef };
  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>): void => {
      const message = toRecord(event.data);
      if (message?.['type'] !== 'avb:navigated' || !inPreviewRef.current) {
        return;
      }
      const ifr = previewIframeRef.current;
      if (!ifr || event.source !== ifr.contentWindow) {
        return;
      }
      const path = message['path'];
      if (typeof path !== 'string' || !path.startsWith('/')) {
        return;
      }
      previewPathRef.current = path;
      const { pages, selectPage: open, pageStateRef: state } = follow.current;
      const page = previewPageFor(pages, path);
      if (page && page.path !== state.current.currentPage?.path) {
        // Opening a page reports its own failures.
        void open(page);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [inPreviewRef, previewIframeRef, previewPathRef]);
  return { enterPreview, exitPreview };
}

// Escape out of a preview or a component.
export function useEscapeKeys(
  coreState: ReturnType<typeof useCoreState>,
  navigation: ReturnType<typeof useNavigation>,
  interactivePreview: ReturnType<typeof useInteractivePreview>,
) {
  const { editStack, inPreview, previewRef } = coreState;
  const { closeComponent, exitCommitPreview } = navigation;
  const { exitPreview } = interactivePreview;

  // Escape exits preview mode.
  useEffect(() => {
    // Escape leaves either kind of looking-not-working. An older version takes
    // precedence: it is the one covering everything, so it is the one Escape
    // is about while it is up.
    if (!inPreview && !previewRef) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (previewRef) {
          // Leaving the old version cannot fail: a server that will not stop is ignored.
          void exitCommitPreview();
        } else {
          exitPreview();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [inPreview, exitPreview, previewRef, exitCommitPreview]);

  // Escape backs out of a drilled-into component, one level at a time.
  useEffect(() => {
    if (inPreview || editStack.length < 2) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      const target = event.target;
      // Let fields, menus, and dialogs consume their own Escape first.
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select, [contenteditable="true"]') || target.closest('.popup-surface, .dd-popup, .insert-overlay, .code-window'))
      ) {
        return;
      }
      event.preventDefault();
      // Opening the parent file reports its own failures.
      void closeComponent();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [inPreview, editStack.length, closeComponent]);
}

// ⌥⇧P toggles the interactive preview: into it from the editor, back out of it
// (or out of an older version) from either. Matched on the physical key, because
// Option rewrites `event.key` on a Mac ("π" for P). A field keeps the key, so
// typing ⌥⇧P there still types its character.
export function usePreviewKey(
  navigation: ReturnType<typeof useNavigation>,
  interactivePreview: ReturnType<typeof useInteractivePreview>,
  coreState: ReturnType<typeof useCoreState>,
) {
  const { inPreview, previewRef } = coreState;
  const { exitCommitPreview } = navigation;
  const { enterPreview, exitPreview } = interactivePreview;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!isPreviewKey(event)) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) {
        return;
      }
      event.preventDefault();
      if (previewRef) {
        // Leaving the old version cannot fail: a server that will not stop is ignored.
        void exitCommitPreview();
      } else if (inPreview) {
        exitPreview();
      } else {
        enterPreview();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [inPreview, previewRef, enterPreview, exitPreview, exitCommitPreview]);
}

// Option, Shift and P (railShortcuts.ts PREVIEW_SHORTCUT): no Command or Control. ⌥P alone opens Pages.
export function isPreviewKey(event: Pick<KeyboardEvent, 'altKey' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'code'>): boolean {
  if (!event.altKey) {
    return false;
  }
  if (event.metaKey || event.ctrlKey) {
    return false;
  }
  return event.shiftKey === PREVIEW_SHORTCUT.shift && event.code === `Key${PREVIEW_SHORTCUT.letter.toUpperCase()}`;
}

// Injected routes and a dynamic page’s entries.
export function useRoutes(coreState: ReturnType<typeof useCoreState>) {
  const { currentPage, devStatus, devUrl, editStack, linkedEntry, pageState, project, scan } = coreState;
  const { setDynamicError, setDynamicIndex, setDynamicPaths, setInjectedRoutes, setLinkedEntry } = coreState;
  // Read when the entries arrive, not a reason to read them again.
  const linkedRef = useRef(linkedEntry);
  linkedRef.current = linkedEntry;

  // The route list is written by the dev server as it resolves its routes, so
  // it is read once the server is up — and again after a rescan, since adding
  // a page of your own changes what the list holds.
  useEffect(() => {
    if (!project || devStatus !== 'on') {
      setInjectedRoutes([]);
      return;
    }
    let live = true;
    readInjectedRoutes(project.path)
      .then((routes) => live && setInjectedRoutes(routes))
      .catch(() => live && setInjectedRoutes([]));
    return () => {
      live = false;
    };
  }, [project, devStatus, scan.pages.length, setInjectedRoutes]);

  // The open page's model, when it has one, and the frontmatter it declares.
  const model = pageState?.editable ? pageState.model : undefined;
  const pageFrontmatter = model?.extraFrontmatter;

  // A dynamic page ([slug].astro) has a route pattern, not a URL. Ask the dev
  // server which concrete paths its getStaticPaths produces, so the canvas can
  // show one of them instead of a 404. Static pages never reach the fetch.
  useEffect(() => {
    const entry = editStack[0] || currentPage;
    const route = entry?.route;
    if (!project || !entry || !route?.includes('[') || devStatus !== 'on' || !devUrl) {
      setDynamicPaths([]);
      return undefined;
    }
    let live = true;
    if (!entry.path) {
      return undefined;
    }
    readDynamicPaths(project.path, entry.path, devUrl)
      .then((result) => {
        if (!live) {
          return;
        }
        const entries = result?.entries || [];
        setDynamicPaths(entries);
        // Keep showing the same entry across reloads where we can — the
        // params are what identify it, not its position in the list. An entry a
        // canvas link landed on is shown instead, and from now on by its index.
        const linked = linkedRef.current;
        const landed = linked?.pagePath === entry.path ? dynamicEntryIndexOf(entries, linked.route) : undefined;
        setDynamicIndex((i) => landed ?? (i < entries.length ? i : 0));
        // A home entry the list turns out not to have is let go, so the canvas shows an entry that exists.
        const missing = linked?.pagePath === entry.path && linked.onlyIfListed === true && entries.length > 0;
        if (landed !== undefined || missing) {
          setLinkedEntry(undefined);
        }
        if (result?.error) {
          setDynamicError(result.error);
        } else {
          setDynamicError(undefined);
        }
      })
      .catch(() => live && setDynamicPaths([]));
    return () => {
      live = false;
    };
    // Frontmatter rather than the whole pageState: getStaticPaths lives there,
    // and depending on the model would re-run a collection query on every
    // keystroke in the page body.
  }, [project, editStack, currentPage, devStatus, devUrl, pageFrontmatter, setDynamicError, setDynamicIndex, setDynamicPaths, setLinkedEntry]);
  return { model, pageFrontmatter };
}

// The project’s collections.
export function useCollections(coreState: ReturnType<typeof useCoreState>) {
  const { project, sampleAskedRef, setCollectionSamples, setCollections } = coreState;

  // What one entry of each collection this file reads actually holds — the
  // sample values the binding picker shows beside a field's name. Only the dev
  // server can run the project's loaders, so without one the picker falls back
  // to whatever the source alone says.
  useEffect(() => {
    setCollectionSamples({});
    sampleAskedRef.current = new Set();
  }, [project?.path, sampleAskedRef, setCollectionSamples]);
  useEffect(() => {
    if (!project?.path) {
      return undefined;
    }
    let live = true;
    readContentCollections(project.path)
      .then((value) => live && setCollections(value))
      .catch(() => {});
    const off = onCmsInventoryChanged(() => {
      readContentCollections(project.path)
        .then((value) => live && setCollections(value))
        .catch(() => {});
    });
    return () => {
      live = false;
      off?.();
    };
  }, [project?.path, setCollections]);
}

// Sample entries for the collections the open file reads.
export function useSampleEntries(coreState: ReturnType<typeof useCoreState>, routes: ReturnType<typeof useRoutes>) {
  const { collectionSamples, currentPage, devStatus, devUrl, dynamicIndex } = coreState;
  const { dynamicPaths, setCollectionSamples } = coreState;
  const { pageFrontmatter } = routes;

  useEffect(() => {
    if (!devUrl || devStatus !== 'on') {
      return undefined;
    }
    const frontmatter = pageFrontmatter ?? '';
    // The entry on the canvas, which is what a reference in this file resolves
    // AGAINST — this post's author, not the collection's first.
    const props = currentPage?.kind === 'component' ? undefined : dynamicPaths[dynamicIndex]?.props || undefined;
    const wanted: { readonly key: string; readonly name: string; readonly id?: string }[] = [
      ...collectionsInScope(frontmatter).map((name) => ({ key: name, name })),
      ...referencesInScope(frontmatter, props).map((reference) => ({
        key: reference.key,
        name: reference.collection,
        id: reference.id,
      })),
    ].filter((want) => !(want.key in collectionSamples));
    if (!wanted.length) {
      return undefined;
    }
    let live = true;
    Promise.all(wanted.map((want) => readSampleEntry(devUrl, want.name, want.id).then((entry) => [want.key, entry] as const)))
      .then((pairs) => {
        if (live) {
          setCollectionSamples((previous) => ({ ...previous, ...Object.fromEntries(pairs) }));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pageFrontmatter, devUrl, devStatus, collectionSamples, dynamicPaths, dynamicIndex, currentPage, setCollectionSamples]);
}

// What the open file's calls to its imports return — a CMS query's entries —
// sampled once per value, by the dev server, for the binding picker.
export function useSampleValues(coreState: ReturnType<typeof useCoreState>, routes: ReturnType<typeof useRoutes>) {
  const { currentPage, devStatus, devUrl, project, setValueSamples, valueSamples } = coreState;
  const { model, pageFrontmatter } = routes;
  const pagePath = currentPage?.path;
  useEffect(() => {
    if (!devUrl || devStatus !== 'on' || !project || !pagePath) {
      return undefined;
    }
    const imports = model?.imports ?? [];
    const wanted = importedCallsInScope(pageFrontmatter, imports).filter((call) => !(`${pagePath}|${call.name}` in valueSamples));
    const fetches = sanityFetchesInScope(pageFrontmatter, imports).filter((fetch) => !(`${pagePath}|${fetch.name}` in valueSamples));
    if (!wanted.length && !fetches.length) {
      return undefined;
    }
    let live = true;
    const ask = (call: ImportedCall) =>
      readSampleValue({
        projectPath: project.path,
        devUrl,
        pagePath,
        spec: call.spec,
        name: call.exportName,
      })
        .catch(() => undefined)
        .then((value) => [`${pagePath}|${call.name}`, value] as const);
    // A Sanity query's documents, as one of them read through the CMS
    // connection: a list of one, so a loop over the value offers its fields.
    const fetched = fetches.length === 0 ? Promise.resolve([]) : sampleSanityFetches(project.path, pagePath, fetches);
    void Promise.all([Promise.all(wanted.map(ask)), fetched]).then(([called, read]) => {
      const pairs = [...called, ...read];
      if (live) {
        setValueSamples((previous) => ({ ...previous, ...Object.fromEntries(pairs) }));
      }
    });
    return () => {
      live = false;
    };
  }, [devUrl, devStatus, project, pagePath, pageFrontmatter, model, valueSamples, setValueSamples]);
}

/** One document of each fetched Sanity type, keyed as useSampleValues stores
 * values; a value with no connection or no document keeps `undefined`, so it
 * is asked for once. */
async function sampleSanityFetches(projectPath: string, pagePath: string, fetches: readonly SanityFetch[]): Promise<readonly (readonly [string, Data])[]> {
  assert(fetches.length > 0, 'Only fetches are sampled');
  const catalog = await loadCatalog(projectPath).catch(() => undefined);
  const answers = await Promise.all(
    fetches.map(async (fetch) => {
      const sample = catalog === undefined ? undefined : await loadSanitySample(projectPath, catalog, fetch.type).catch(() => undefined);
      // Field values come from the CMS: parsed as any sampled value is.
      return [`${pagePath}|${fetch.name}`, sample === undefined ? undefined : data([sample])] as const;
    }),
  );
  assert(answers.length === fetches.length, 'Every fetch has an answer');
  return answers;
}

// Taking back queries the page stopped using.
export function useQueryCleanup(routes: ReturnType<typeof useRoutes>, history: ReturnType<typeof useHistory>) {
  const { model } = routes;
  const { commitEdit } = history;

  // Takes back the queries it wrote, once the page stops using them: delete the
  // last chip reading a collection and its `const … = await getCollection(…)`
  // goes too, rather than leaving a query fetching content for nobody.
  //
  // Three things keep this safe. Only queries carrying Stacki's own marker are
  // considered, so a hand-written one is never touched. "Used" is tested
  // against the whole node tree as text, which over-detects rather than
  // under-detects — the wrong answer here is deleting something live. And it
  // waits for a pause in typing, because a half-typed name reads as unused.
  useEffect(() => {
    const current = model;
    if (!current?.extraFrontmatter?.includes(QUERY_MARK)) {
      return undefined;
    }
    const timer = setTimeout(() => {
      const focused = document.activeElement;
      if (focused?.closest?.('.props-field, .rich-content, .bind-input, .expr-input, .attr-editor')) {
        return;
      }
      const fm = current.extraFrontmatter || '';
      const markup = JSON.stringify(current.nodes || []);
      const dead = markedQueries(fm).filter((query) => {
        const word = identifierMention(query.name);
        const elsewhere = fm.slice(0, query.start) + fm.slice(query.end);
        return !word.test(elsewhere) && !word.test(markup);
      });
      if (!dead.length) {
        return;
      }
      // Step 6, frontmatter: the dead queries, and the import only they needed.
      const cleaned = (pageModel: EditorModel): EditorModel => {
        let next = pageModel.extraFrontmatter || '';
        for (const query of dead) {
          next = removeMarkedQuery(next, query.name);
        }
        // The import goes with the last query that needed it — but only when
        // nothing else in the file mentions it, so an import someone else put
        // there and still uses stays put.
        let imports = pageModel.imports;
        const markup = JSON.stringify(pageModel.nodes || []);
        // `getEntry` goes the same way as `getCollection`: an entry chosen for a prop is a marked query too (entryQuery.ts).
        for (const reader of ['getCollection', 'getEntry']) {
          const mentions = (text: string) => new RegExp(`\\b${reader}\\b`).test(text);
          if (!mentions(next) && !mentions(markup)) {
            const needed = (i: ImportDecl) => !(i.name === reader && i.path === 'astro:content');
            imports = imports.filter(needed);
          }
        }
        return { ...pageModel, extraFrontmatter: next, imports };
      };
      commitEdit(frontmatterGesture(current, { coalesceKey: undefined, urgency: false }, cleaned));
    }, 2000);
    return () => clearTimeout(timer);
  }, [model, commitEdit]);
}

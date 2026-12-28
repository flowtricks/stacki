// The app's state, held at its root: the project, the canvas's reports, the
// dev server, data, panels, the window, and the session's refs. The hooks in
// this folder build on it in order; useAppScope (appComposers.ts) composes
// them (App.tsx).

import { usePropertySaveGuard } from '../usePropertySaveGuard';
import type { RemoteCmsSelection } from '../../features/cms/remoteCmsShared';
import type { CmsFileSettingsTarget } from '../../features/cms/CmsPanel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { templateCodeOf, templateCodeOwnerOf, templateCodeRowId } from '../../editor/templateCodeRow';
import { assert } from '../../../shared/core/assert';
import type { PseudoLayer } from '../../../shared/page/pseudoPath';
import { parsePseudoLayerTarget } from '../../../shared/page/pseudoElements';
import type { ScanResult } from '../../../shared/properties/projectScan';
import { followedNode } from '../../editor/editorTree';
import type { DevDiagnosis } from '../../features/preview/DevOffline';
import type { PreviewDevice } from '../../features/preview/PreviewToolbar';
import { usePreviewDimensions, type CanvasWidthRequest } from '../../features/preview/usePreviewSizing';
import type { VariableSelection } from '../../ipc/variablesBridge';
import { bootSeed, bootSnapshotFor } from '../../lib/bootSeed';
import { requestSettingsSection } from '../../lib/settingsSections';
import { seededLeftTabOf, type SeededLeftTab } from '../model/seededLeftTab';
import { type CodeWindowState } from '../../features/code/codeWindowTarget';
import { type CodeReveal } from '../../features/code/codePanelModel';
import {
  type AssetPick,
  type CollectionSamples,
  type ValueSamples,
  type DevStatus,
  type DynamicEntry,
  type GitInfo,
  type InjectedRoute,
  type CanvasCopy,
  type ItemPaging,
  type LeftTab,
  type NodeStates,
  type PseudoPick,
  type PreviewCommitInfo,
  type ProjectIdentity,
  type RightTab,
} from '../appTypes';
import {
  findEditorNodeById as findNodeById,
  type CurrentPage,
  type EditorPageState,
  type OpenFile,
  type PageStateSnapshot,
  type TrailingSlash,
} from '../../editor/pageState';
import { type EditorModel } from '../../editor/pageView';
import type { PickerCollection } from '../../editor/entryFields';
import type { DevContentChange } from '../../../shared/ipc/devContentChange';
import { createCollectionSampler } from '../../lib/collectionSampler';
import { createLiveValue } from '../../ui/liveValue';
import type { PendingSave } from '../model/nodeFactory';

// The open project, its scan, and the page and selection being edited.
export function useProjectState() {
  const propertySave = usePropertySaveGuard();
  // The project this window opens and what the last session knew of it (src/lib/bootSeed.ts), so the first
  // render is the real shell with its real page list; the scan that follows replaces it in place.
  const seeded = bootSeed();
  const [project, setProject] = useState<ProjectIdentity | undefined>(seeded.project);

  // ----------------------------------------------------------------
  // Model operations
  // ----------------------------------------------------------------

  const projectRef = useRef<ProjectIdentity | undefined>(seeded.project);
  projectRef.current = project;
  const [scan, setScan] = useState<ScanResult>(
    () =>
      (seeded.project === undefined ? undefined : bootSnapshotFor(seeded.project.path)?.scan) ?? {
        pages: [],
        pageFolders: [],
        layouts: [],
        components: [],
      },
  );
  const [projectClasses, setProjectClasses] = useState<readonly string[]>([]);
  const [currentPage, setCurrentPage] = useState<CurrentPage | undefined>(undefined);
  // Drill-down trail: [page, component, nested component, …]. The last entry
  // is what's on screen; anything before it is what Back/Escape returns to.
  const [editStack, setEditStack] = useState<readonly OpenFile[]>([]);
  const [pageState, setPageState] = useState<EditorPageState | undefined>(undefined);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  return {
    currentPage,
    editStack,
    pageState,
    project,
    projectClasses,
    projectRef,
    propertySave,
    scan,
    selectedId,
    setCurrentPage,
    setEditStack,
    setPageState,
    setProject,
    setProjectClasses,
    setScan,
    setSelectedId,
  };
}

// What the canvas reports about the selection and the rendered page.
export function useCanvasReportState() {
  // Classes the selected element actually carries on the page, reported by the
  // preview. An expression-valued class attribute (`class:list={[…]}`,
  // `class={x}`) has no readable text in the source, so this is what lets the
  // style panel show the classes this instance resolved to.
  const [selectedClasses, setSelectedClasses] = useState<readonly string[]>([]);
  // Navigator selection is an action even when the row is already selected:
  // it resets a canvas-picked loop occurrence to the first rendered copy.
  const [navigatorSelectionTick, setNavigatorSelectionTick] = useState(0);
  // The element an audit last went to; while it is the selection, the canvas shows whatever hides it.
  const [revealedId, setRevealedId] = useState<string | undefined>(undefined);
  // Which selection the classes above describe, and a counter that lets the
  // effect below re-check the moment a report lands rather than on a timer.
  const classesForRef = useRef<string | undefined>(undefined);
  const [classesTick, setClassesTick] = useState(0);
  // The navigator row under the pointer: a live value, read by the canvas pane
  // alone, so crossing rows does not re-render the app (src/ui/liveValue.ts).
  const [hoverNode] = useState(() => createLiveValue<string | undefined>(undefined));
  // The ::before or ::after row under the pointer, of the hovered node above.
  const [hoverPseudo] = useState(() => createLiveValue<PseudoLayer | undefined>(undefined));
  // Paths the page reports as having actually rendered something. Null until
  // the page has said anything, which is not the same as "nothing rendered".
  const [renderedPaths, setRenderedPathsState] = useState<readonly string[] | undefined>(undefined);
  // Nodes the page says are there but taking no part: display:none, and
  // pointer-events:none. Marked in the navigator (see StructurePanel).
  const [nodeStates, setNodeStatesState] = useState<NodeStates | undefined>(undefined);
  // Path to the classes that node rendered with, for labelling rows whose
  // class is an expression the source can't resolve.
  const [nodeClasses, setNodeClassesState] = useState<Readonly<Record<string, readonly string[]>> | undefined>(undefined);
  // The ::before or ::after last picked in the navigator (see PseudoPick).
  const [pseudoPick, setPseudoPick] = useState<PseudoPick | undefined>(undefined);
  // The same pick for the keys, which read it at keypress time (see AppKeys).
  const pseudoPickRef = useRef<PseudoPick | undefined>(undefined);
  pseudoPickRef.current = pseudoPick;
  // The canvas re-reports after every walk of the page, mostly with what it
  // said last time. A report equal to the one held keeps the held one, and
  // React skips the render a new array or object would have cost the app.
  const setRenderedPaths = useCallback((next: readonly string[] | undefined) => setRenderedPathsState((held) => (sameReport(held, next) ? held : next)), []);
  const setNodeStates = useCallback((next: NodeStates | undefined) => setNodeStatesState((held) => (sameReport(held, next) ? held : next)), []);
  const setNodeClasses = useCallback(
    (next: Readonly<Record<string, readonly string[]>> | undefined) => setNodeClassesState((held) => (sameReport(held, next) ? held : next)),
    [],
  );
  return {
    classesForRef,
    classesTick,
    hoverNode,
    hoverPseudo,
    navigatorSelectionTick,
    revealedId,
    setRevealedId,
    nodeClasses,
    nodeStates,
    pseudoPick,
    pseudoPickRef,
    renderedPaths,
    selectedClasses,
    setClassesTick,
    setHoverNodeId: hoverNode.set,
    setNodeClasses,
    setNodeStates,
    setNavigatorSelectionTick,
    setPseudoPick,
    setRenderedPaths,
    setSelectedClasses,
  };
}

// Two canvas reports say the same thing: the same object, or the same content.
// Reports are built in a fixed order, so equal content serializes equally; a
// report that differs only in order reads as changed and costs one render,
// never a wrong one.
export function sameReport(held: unknown, next: unknown): boolean {
  if (held === next) {
    return true;
  }
  if (held === undefined || next === undefined) {
    return false;
  }
  return JSON.stringify(held) === JSON.stringify(next);
}

// The dev server, the busy overlay and the toast.
export function useDevState() {
  const [devUrl, setDevUrl] = useState<string | undefined>(undefined);
  const [trailingSlash, setTrailingSlash] = useState<TrailingSlash>('ignore');
  const [devStatus, setDevStatus] = useState<DevStatus>('off');
  // Dev-server output arrives a chunk at a time and is shown in two corners
  // (DevOffline, the parse-error view): a live value they read, so a chunk
  // re-renders them rather than the app (src/ui/liveValue.ts).
  const [devLog] = useState(() => createLiveValue(''));
  const setDevLog = devLog.set;
  const [devDiag, setDevDiag] = useState<DevDiagnosis | undefined>(undefined);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [refreshKey, setRefreshKey] = useState(0);
  return {
    busy,
    devDiag,
    devLog,
    devStatus,
    devUrl,
    refreshKey,
    setBusy,
    setDevDiag,
    setDevLog,
    setDevStatus,
    setDevUrl,
    setRefreshKey,
    setTrailingSlash,
    trailingSlash,
  };
}

// Dynamic routes, injected routes and the data the binding picker samples.
export function useDataState() {
  // Concrete paths behind a dynamic route, and which one the canvas is showing.
  const [dynamicPaths, setDynamicPaths] = useState<readonly DynamicEntry[]>([]);
  // Routes the dev server serves that aren't files here — pages an integration
  // injected. A project can consist entirely of these (a site whose pages ship
  // in a package), in which case they are the only pages there are to show.
  const [injectedRoutes, setInjectedRoutes] = useState<readonly InjectedRoute[]>([]);
  // One sampled entry per collection the open file reads by name, and the ones
  // the binding picker opened, by sample key. The sampler alone writes it: it
  // knows what was asked, and asks again when the content changes.
  const [collectionSamples, setCollectionSamples] = useState<CollectionSamples>({});
  const [collectionSampler] = useState(() => createCollectionSampler(setCollectionSamples));
  // The dev server's last word that new content is in place: what a page's own render and its entries hold is read again.
  const [contentChange, setContentChange] = useState<DevContentChange | undefined>(undefined);
  // What the open file's calls to its imports returned (`await getCampusPastors()`),
  // sampled by the dev server; a key present with no value has no answer.
  const [valueSamples, setValueSamples] = useState<ValueSamples>({});
  // What the open file's frontmatter values held on the canvas's last render,
  // keyed as value samples are. Kept apart so they win over a value sampled
  // some other way, whichever answer arrives last (scopeSamples.ts).
  const [scopeSamples, setScopeSamples] = useState<ValueSamples>({});
  // Every collection the project has, so data anywhere in the site is
  // reachable from the picker — not only what this page already reads.
  const [collections, setCollections] = useState<readonly PickerCollection[]>([]);
  const [dynamicIndex, setDynamicIndex] = useState(0);
  // Which item of each loop's list the person stepped the data picker to, as
  // `service`, `post`, … — keyed by the item's own name, and only for the
  // selection it was done under: a new selection starts from the item the
  // canvas copy is in again. See bindContext (ProjectWindow.tsx).
  const [itemPaging, setItemPaging] = useState<ItemPaging>({ key: '', pages: {} });
  // The copy of the selected node the last canvas click landed on, so the picker
  // reads the loop item that copy was made from (editor/loopSelection.ts).
  const [canvasCopy, setCanvasCopy] = useState<CanvasCopy | undefined>(undefined);
  const [dynamicError, setDynamicError] = useState<string | undefined>(undefined);
  // The entry of a dynamic page a link in the canvas landed on (`/projects/p1` of
  // `/projects/[slug]`), shown while that page's entries are read and kept until one
  // of them is picked: the canvas stays where the visitor went (canvasLandingFor).
  const [linkedEntry, setLinkedEntry] = useState<LinkedEntry | undefined>(undefined);
  return {
    collectionSampler,
    collectionSamples,
    collections,
    dynamicError,
    dynamicIndex,
    dynamicPaths,
    injectedRoutes,
    itemPaging,
    canvasCopy,
    linkedEntry,
    contentChange,
    setContentChange,
    setCollections,
    setValueSamples,
    valueSamples,
    scopeSamples,
    setScopeSamples,
    setDynamicError,
    setDynamicIndex,
    setDynamicPaths,
    setInjectedRoutes,
    setItemPaging,
    setCanvasCopy,
    setLinkedEntry,
  };
}

/** A dynamic page's entry to show before its entries are read (a canvas link, or the home page): the page's file and the entry's route. */
export interface LinkedEntry {
  readonly pagePath: string;
  readonly route: string;
  /** Dropped when the entries arrive without it: the home page is a guess, a followed link is where the person went. */
  readonly onlyIfListed?: true;
}

// The panel the last session left open for the project this window opens (model/seededLeftTab.ts).
function seededLeft(): SeededLeftTab {
  const seeded = bootSeed().project;
  return seededLeftTabOf(seeded === undefined ? undefined : bootSnapshotFor(seeded.path)?.leftTab);
}

// The left panel, the CMS views and the interactive preview.
export function usePanelState(canvasReportState: ReturnType<typeof useCanvasReportState>, projectState: ReturnType<typeof useProjectState>) {
  const { setHoverNodeId } = canvasReportState;
  const { currentPage } = projectState;

  const [seededPanel] = useState(seededLeft);
  const [leftTab, setLeftTab] = useState<LeftTab>(seededPanel.tab);
  useEffect(() => {
    if (seededPanel.showInstructions) {
      requestSettingsSection('instructions');
    }
  }, [seededPanel]);
  useEffect(() => {
    if (leftTab !== 'navigator') {
      setHoverNodeId(undefined);
    }
  }, [leftTab, setHoverNodeId]);
  const componentPropertiesOpen = currentPage?.kind === 'component';
  useEffect(() => {
    if (!componentPropertiesOpen) {
      setLeftTab((tab) => (tab === 'properties' ? 'navigator' : tab));
    }
  }, [componentPropertiesOpen]);
  const [cmsRel, setCmsRel] = useState<string | undefined>(undefined);
  // Content collection open in the schema-driven editor. Only one of the two
  // is ever open: they edit the same kind of thing in two different ways.
  const [contentName, setContentName] = useState<string | undefined>(undefined);
  // A connected CMS's document open in the main view; never open beside the two above.
  const [cmsRemote, setCmsRemote] = useState<RemoteCmsSelection | undefined>(undefined);
  // A data file's settings (its variables) open in the main view; never open beside the three above.
  const [cmsFileSettings, setCmsFileSettings] = useState<CmsFileSettingsTarget | undefined>(undefined);
  // Which stylesheet group the variables sheet is showing: { file, index }.
  const [varsGroup, setVarsGroup] = useState<VariableSelection | undefined>(undefined);
  const [cmsTick, setCmsTick] = useState(0); // bumped on save, refreshes counts
  const [cmsSettings, setCmsSettings] = useState(false); // editing that collection's fields
  const [inPreview, setInPreview] = useState(false); // interactive full-site preview
  const [previewSource, setPreviewSource] = useState<string | undefined>(undefined);
  // A piece of code a refusal pointed at ('Show in code'): the Code panel shows it
  // instead of the whole selected element, while that element stays selected and
  // the source still holds that code there (CodeTab checks both).
  const [codeReveal, setCodeReveal] = useState<CodeReveal | undefined>(undefined);
  return {
    codeReveal,
    setCodeReveal,
    cmsRemote,
    setCmsRemote,
    cmsFileSettings,
    setCmsFileSettings,
    cmsRel,
    cmsSettings,
    cmsTick,
    componentPropertiesOpen,
    contentName,
    inPreview,
    leftTab,
    previewSource,
    setCmsRel,
    setCmsSettings,
    setCmsTick,
    setContentName,
    setInPreview,
    setLeftTab,
    setPreviewSource,
    setVarsGroup,
    varsGroup,
  };
}

// The canvas route, the code window, the breakpoint and the right panel.
export function useWindowState(projectPath: string | undefined) {
  // The path the canvas is on, kept where the preview toggle can read it: it's
  // derived at the bottom of this component (a dynamic page's entry is picked
  // there), long after the callbacks up here are defined.
  const livePathRef = useRef<string | undefined>(undefined);
  // A node's path on the canvas, for the edits that show themselves there
  // before the source rebuilds. Set where the page tree is (appCanvasModel.ts),
  // which is built after the edit callbacks that read it.
  const canvasPathForRef = useRef<(id: string) => string | undefined>(() => undefined);
  const [termOpen, setTermOpen] = useState(false); // bottom terminal dock
  const [codeWin, setCodeWin] = useState<CodeWindowState | undefined>(undefined);
  const openCodeWindowRef = useRef<(() => boolean) | undefined>(undefined);
  const selectionKeysRef = useRef<readonly string[]>([]);
  const [fileText, setFileText] = useState(''); // loaded text for kind:'file'
  // Breakpoint lives here, not in PreviewPane: a re-mount of that pane must
  // not silently drop the user out of the view they picked (which would
  // reload every preview iframe and flash the canvas white).
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  // The custom width and height dragged or typed on the canvas, here beside the device for the
  // same reason, and because the preview mode draws the page at that size too: a resize in
  // either mode is the size the other opens on (AppShell PreviewModeView).
  const previewDimensions = usePreviewDimensions(projectPath);
  // A width the style panel asks the canvas for (a picked media query, see
  // features/style/model/queryWidth.ts). Counted, so asking for the same width
  // twice still applies it after the canvas was resized by hand in between.
  const [canvasWidthRequest, setCanvasWidthRequest] = useState<CanvasWidthRequest | undefined>(undefined);
  // The width the canvas is actually drawn at (fit, device and custom alike), reported by the
  // preview, which the style panel's context dropdown follows (style/embed/contextFollow.ts).
  const [canvasWidthPx, setCanvasWidthPx] = useState<number | undefined>(undefined);
  // The device moves to `custom` in the same update as the request, so the toolbar's
  // active device, the readout and the frame change in one commit; the pane applies the
  // width while rendering it (PreviewPane useCanvasWidthRequest), not an effect later.
  const requestCanvasWidth = useCallback((widthPx: number) => {
    setCanvasWidthRequest((previous) => ({ widthPx, serial: (previous?.serial ?? 0) + 1 }));
    setDevice('custom');
  }, []);
  // A device somebody asked for outside the toolbar (an app, the style panel's Base): a pick, as the button's is, so
  // Desktop shows the desktop layout even in a narrow pane. Code that only restores a view calls setDevice.
  const { setDesktopPick } = previewDimensions;
  const pickDevice = useCallback(
    (next: PreviewDevice) => {
      if (next === 'desktop') {
        setDesktopPick('asked');
      }
      setDevice(next);
    },
    [setDesktopPick],
  );
  // The toolbar's desktop device, for the style panel's Base (model/baseWidth.ts): the
  // same state update the device button makes, so the two can never land differently.
  const showDesktopCanvas = useCallback(() => pickDevice('desktop'), [pickDevice]);
  // Bumped every time the page itself makes the selection, so the navigator
  // scrolls the row into view — a counter, not the id, so clicking the same
  // element twice still reveals it.
  const [revealTick, setRevealTick] = useState(0);
  const [rightTab, setRightTab] = useState<RightTab>('style');
  // ⌘Enter asks the props panel to open Settings and take the caret into the
  // class field — a counter, so pressing it again re-focuses.
  // Git state, read here so the History panel and the title-bar chip cannot
  // disagree about which branch is checked out. The chip still refreshes it on
  // its own schedule; this is the copy the panel reads.
  const [gitInfo, setGitInfo] = useState<GitInfo | undefined>(undefined);
  // The commit being previewed, or undefined for the working tree. See phase 4:
  // while this is set the canvas points at a separate server and the editor is
  // read-only.
  const [previewRef, setPreviewRef] = useState<string | undefined>(undefined);
  const [previewInfo, setPreviewInfo] = useState<PreviewCommitInfo | undefined>(undefined);
  const [classFocus, setClassFocus] = useState(0);
  const [contentFocus, setContentFocus] = useState(0);
  // Sliding highlight behind the active Style/Settings tab, measured from the
  // buttons so it tracks their real geometry (and any panel resize).
  // The asset request a field is waiting on, and the tab to go back to once
  // it's answered — "Choose Image…" borrows the left panel rather than
  // opening a window over the canvas.
  const [assetPick, setAssetPick] = useState<AssetPick | undefined>(undefined);
  const tabBeforePick = useRef<LeftTab>(undefined);
  // Bumped by ⌘⇧A: the Components panel opens its naming dialog when it changes.
  const [createRequest, setCreateRequest] = useState(0);
  return {
    assetPick,
    classFocus,
    codeWin,
    contentFocus,
    createRequest,
    device,
    fileText,
    gitInfo,
    livePathRef,
    canvasPathForRef,
    openCodeWindowRef,
    previewDimensions,
    previewInfo,
    previewRef,
    revealTick,
    rightTab,
    selectionKeysRef,
    setAssetPick,
    setClassFocus,
    setCodeWin,
    setContentFocus,
    setCreateRequest,
    setDevice,
    pickDevice,
    canvasWidthRequest,
    canvasWidthPx,
    setCanvasWidthPx,
    requestCanvasWidth,
    showDesktopCanvas,
    setFileText,
    setGitInfo,
    setPreviewInfo,
    setPreviewRef,
    setRevealTick,
    setRightTab,
    setTermOpen,
    tabBeforePick,
    termOpen,
  };
}

// Components, the page snapshot refs, and the selection that follows its node.
export function useSessionRefs(projectState: ReturnType<typeof useProjectState>) {
  const { currentPage, pageState, scan, setSelectedId } = projectState;

  // A layout is just a component that lives in src/layouts — it can be
  // placed on a page like any other. Every lookup that answers "what do we
  // know about the component named X" has to search both lists, or a placed
  // layout would come back with no props, no slots and no rest support.
  // Components win a name collision: they're the more likely intent.
  const insertables = useMemo(() => [...scan.components, ...scan.layouts], [scan.components, scan.layouts]);

  const saveTimer = useRef<PendingSave | undefined>(undefined);
  const devLogRef = useRef('');
  const pageStateRef = useRef<PageStateSnapshot>({ currentPage: undefined, pageState: undefined });
  pageStateRef.current = { currentPage, pageState };

  // The selection follows the node it names across every model the page
  // shows: by its handle, which parses carry by span mapping (plan §4). A
  // selected node whose own bytes changed has no handle left to carry, and the
  // selection moves to the node at the same place, of the same kind. Selection
  // is interaction state, and never names a node to main.
  const shownModelRef = useRef<EditorModel | undefined>(undefined);
  useEffect(() => {
    const model = pageState?.editable ? pageState.model : undefined;
    const before = shownModelRef.current;
    shownModelRef.current = model;
    if (!model || !before || before === model) {
      return;
    }
    setSelectedId((id) => {
      if (!id || id === 'layout' || id === 'frontmatter') {
        return id;
      }
      // A loop's Code row follows its loop, and is kept while the loop still has code before its markup.
      const codeOwner = templateCodeOwnerOf(id);
      if (codeOwner !== undefined) {
        const owner = followedNode(before.nodes, model.nodes, codeOwner);
        return owner !== undefined && templateCodeOf(owner) !== undefined ? templateCodeRowId(owner.id) : owner?.id;
      }
      return followedNode(before.nodes, model.nodes, id)?.id;
    });
  }, [pageState, setSelectedId]);
  return { devLogRef, insertables, pageStateRef, saveTimer };
}

// Typed code awaiting its parse, and the refs event handlers read.
export function useTypedCodeRefs(
  sessionRefs: ReturnType<typeof useSessionRefs>,
  projectState: ReturnType<typeof useProjectState>,
  canvasReportState: ReturnType<typeof useCanvasReportState>,
  panelState: ReturnType<typeof usePanelState>,
) {
  const { pageStateRef } = sessionRefs;
  const { editStack, selectedId } = projectState;
  const { classesForRef, setClassesTick, setSelectedClasses } = canvasReportState;
  const { inPreview } = panelState;

  // Typed code waiting for its parse (step 8). While the page shows that text,
  // its model is the parse of older text, and a gesture on it would save that
  // model over the typing: gestures wait until the parse lands.
  const typedSourceRef = useRef<string | undefined>(undefined);
  const typedCodeUnparsed = useCallback((): boolean => {
    const typed = typedSourceRef.current;
    return typed !== undefined && typed === pageStateRef.current.pageState?.source;
  }, [pageStateRef]);
  const selectedIdRef = useRef<string | undefined>(undefined);
  selectedIdRef.current = selectedId;

  // A report from the canvas about what the selected element's classes really
  // are. It is always about whatever is selected right now — the canvas is
  // asked for the tracked path — so this records which element it answered
  // for, which is what lets the panel tell a fresh answer from a stale one.
  const receiveClasses = useCallback(
    (list: readonly string[]) => {
      classesForRef.current = selectedIdRef.current;
      setSelectedClasses(list);
      setClassesTick((count) => count + 1);
    },
    [classesForRef, setClassesTick, setSelectedClasses],
  );
  const editStackRef = useRef<readonly OpenFile[]>([]);
  editStackRef.current = editStack;
  const inPreviewRef = useRef(false);
  inPreviewRef.current = inPreview;
  const previewPathRef = useRef<string | undefined>(undefined);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);
  return {
    editStackRef,
    inPreviewRef,
    previewIframeRef,
    previewPathRef,
    receiveClasses,
    selectedIdRef,
    typedCodeUnparsed,
    typedSourceRef,
  };
}

/**
 * A ::before / ::after pick belongs to one selection. When the selection moves
 * to another node the pick is dropped, so coming back to the element later
 * selects the element, not its layer. The one move it survives is a remap: an
 * edit gave the same element a new id (see the selection effect above), and
 * its old id is gone from the page.
 */
export function usePseudoPickFollowsSelection(
  state: Pick<ReturnType<typeof useProjectState>, 'pageState' | 'selectedId'> & Pick<ReturnType<typeof useCanvasReportState>, 'setPseudoPick'>,
): void {
  const { pageState, selectedId, setPseudoPick } = state;
  useEffect(() => {
    const nodes = pageState?.editable ? pageState.model.nodes : undefined;
    setPseudoPick((held) => {
      if (held === undefined || held.nodeId === selectedId) {
        return held;
      }
      if (selectedId === undefined || nodes === undefined) {
        return undefined;
      }
      if (findNodeById(nodes, held.nodeId)) {
        return undefined; // The element is still there: the user moved on.
      }
      // The new node is asked again: an edit can hand the id to a loop or an
      // instance, which owns no pseudo-element (shared/page/pseudoElements.ts).
      const target = parsePseudoLayerTarget(findNodeById(nodes, selectedId), held.pseudo);
      if (!target.ok) {
        return undefined;
      }
      const moved = { ...held, nodeId: target.value.nodeId };
      assert(moved.nodeId !== held.nodeId, 'usePseudoPickFollowsSelection: a remap changes the id');
      return moved;
    });
  }, [pageState, selectedId, setPseudoPick]);
}

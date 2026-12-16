import { receiveLiveVariables } from './frameLiveVariables';
import { restoreUntracked, showTarget } from './frameUnhide';
import { receiveLiveRules } from './frameLiveRules';
import { receiveAppCursor } from './frameAppCursor';
import { receivePointQuery } from './framePointQuery';
import { receiveOutlineMode } from './frameOutlineMode';
import { receiveAppScroll, receiveAppWheel } from './frameAppScroll';
import { receiveCanvasScrollbar } from './frameScrollbar';
import { parseCanvasInteraction, parseCanvasSitePages } from '../../shared/properties/canvasInteraction';
import { clearPendingDeletes, hidePendingDelete, listenForPendingDeletes } from './framePendingDelete';
import { listenForCanvasMoves, revertCanvasMoves, showCanvasMove } from './frameMove';
import { listenForCanvasEdits, revertCanvasEdits, showCanvasEdits } from './framePendingEdit';
import { listenForCanvasInserts, revertCanvasInserts, showCanvasInsert } from './framePendingInsert';
import { parseCanvasInsert } from '../../shared/page/canvasInsert';
import { parseCanvasMove } from '../../shared/page/canvasMove';
import { setCanvasInteraction, setCanvasSitePages } from './frameInteraction';
// The app asking the frame: a path's elements and computed values, the paths
// it tracks, scrolling a node into view and the viewport height to freeze; and
// starting the frame once the document is ready.

import { isElement, isText } from './frameBasics';
import { computeValues } from './frameColorProbe';
import { queryAuthoredStyles } from './frameStyleSources';
import { inspectScopedProperties, inspectWinningDeclarations, WINNING_LIMITS, type WinningDeclaration } from './frameAuthoredStyles';
import { pathText } from '../../shared/core/boundary';
import { renderedPageImage, renderedPageType } from './framePageMetadata';
import { renderedPageText } from './framePageText';
import { freezeViewportHeight, report } from './frameViewport';
import { startGuide, type GuideFrame } from './frameGuide';
import {
  PATH_ATTR,
  activeScope,
  elementsWithPath,
  focusOcc,
  focusPath,
  mapped,
  pathsOf,
  reportRender,
  resetFocusCache,
  runsOf,
  setTracking,
} from './frameRegions';
import { ownClasses, resetThinCache } from './frameMeasure';
import { forgetReportedKeys, paintOpened, scrollPathIntoView, sendClasses, sendRects, sendRendered } from './frameReports';
import { answerClickQuery, enterDesignMode, nodeAtPoint, setClosedPaths, startOutlines } from './frameTargets';
import { setWordHolders } from './frameUnionTarget';
import { LIMITS } from '../../shared/core/limits';
import { installCanvasDrag, receiveDragMessage } from './frameDrag';
import { resendSectionFailures } from './frameSectionFailures';

// Nodes that put nothing on the page: a component that returns null for the
// props it was given (an <Img> with no src, a grid with no children) still
// has its marker pair, with nothing between them. Structural only — no
// measuring — so this can cover every node in the file rather than the two
// or three whose rects are tracked. A node that renders only whitespace
// counts as empty; one that renders a zero-size element does not, because
// something IS there.
// What actually reached the page. Reported the positive way round, because
// a node can put nothing on screen in two ways: its markers are there with
// nothing between them (a component that returned null), or its markers
// never got emitted at all — everything inside a component that rendered
// nothing, whose slot content was never evaluated. Only the app knows the
// full node list, so it takes this set and treats the rest as unrendered.
//
// Structural only, no measuring, so it can cover every node in the file.
// The scope and instance the page-wide answers were last worked out for.
// `undefined` until the first track, so the first one always answers.
let lastQuestion: string | undefined;
// --- Asking the page itself ------------------------------------------------
//
// The style panel used to answer "does this selector target this element?"
// by walking the app's source tree, which stops at a component's edge: a
// rule hinging on a class the component renders (`.section > *`) looked like
// no match, and a class added by a script was invisible. The rendered page
// is right here, so ask it — Chromium's own selector engine, over the real
// DOM, knows every element and every class however it got there.
const elementsForPath = (nodePath: string): Element[] => {
  const out: Element[] = [];
  for (const run of runsOf(nodePath) || []) {
    for (const node of run) {
      if (!isElement(node)) {
        continue;
      }
      // A run holds everything between the marker pair, which includes the
      // markers of anything nested. Those are detached once collected, and a
      // <template> among them — from a page served before this app was
      // updated — never describes the element anyway: reporting one as the
      // node's identity tells the style panel the tag is `template` and there
      // are no classes. Same rule the rect measuring uses.
      if (!node.isConnected || node.tagName === 'TEMPLATE') {
        continue;
      }
      out.push(node);
    }
  }
  for (const element of elementsWithPath(nodePath)) {
    if (!out.includes(element)) {
      out.push(element);
    }
  }
  // A node that renders nothing of its own (a component wrapping a fragment,
  // `display: contents`) still has descendants that do — the first of those
  // stands in for it, the same fallback the rect measuring uses.
  if (!out.length) {
    const first = Array.from(document.querySelectorAll(`[${PATH_ATTR}]`)).find((element) => pathsOf(element).some((x) => x.startsWith(nodePath + '.')));
    if (first) {
      out.push(first);
    }
  }
  return out;
};

const identityOf = (element: Element) => ({
  tag: element.tagName.toLowerCase(),
  id: element.id || undefined,
  classes: ownClasses(element),
  attributes: Object.fromEntries(
    Array.from(element.attributes)
      .filter((attribute) => !attribute.name.startsWith('data-avb-'))
      .map((attribute) => [attribute.name, attribute.value]),
  ),
});

// The app posts these messages with structured payloads; anything else from
// its window — or from another frame entirely — is not ours to act on.
const recordPayload = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

// The app's questions and instructions, from its own window only.
export function listenForQueries(): void {
  // After the patch has swapped the nodes and their stamps (see the listener's note).
  listenForPendingDeletes();
  // A reorder shown at once, and reconciled by the patch that follows (frameMove.ts).
  listenForCanvasMoves();
  // A palette pick drawn at once, and reconciled the same way (framePendingInsert.ts).
  listenForCanvasInserts();
  listenForCanvasEdits();
  // Dragging on the canvas: the frame follows the pointer and the editor decides the drop (frameDrag.ts).
  installCanvasDrag({ locate: nodeAtPoint, send: (message) => window.parent.postMessage(message, '*') });
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window.parent) {
      return;
    }
    const data: unknown = event.data;
    if (!recordPayload(data)) {
      return;
    }
    const interaction = parseCanvasInteraction(data);
    if (interaction !== undefined) {
      setCanvasInteraction(interaction);
      return;
    }
    const pages = parseCanvasSitePages(data);
    if (pages !== undefined) {
      setCanvasSitePages(pages);
      return;
    }
    if (receiveLiveVariables(data)) {
      return;
    }
    if (receiveLiveRules(data)) {
      return;
    }
    if (receiveAppCursor(data)) {
      return;
    }
    if (receiveCanvasScrollbar(data)) {
      return;
    }
    if (data['type'] === 'avb:click-query') {
      receiveClickQuery(data);
      return;
    }
    if (receivePointQuery(data, nodeAtPoint, (message) => window.parent.postMessage(message, '*'))) {
      return;
    }
    if (receiveDragMessage(data)) {
      return;
    }
    if (receiveOutlineMode(data)) {
      return; // The next hover resolves in the new mode.
    }
    if (receiveAppScroll(data)) {
      return;
    }
    if (receiveAppWheel(data)) {
      return;
    }
    if (data['type'] === 'avb:query' && typeof data['id'] === 'number') {
      answerQuery(data, data['id']);
      return;
    }
    if (data['type'] === 'avb:class-patch') {
      applyClassPatch(data);
      return;
    }
    if (data['type'] === 'avb:request-render') {
      reportRender();
      resendSectionFailures();
      return;
    }
    if (data['type'] === 'avb:resend-reports') {
      // The app dropped what the page told it (its tree changed shape): say it all again.
      forgetReportedKeys();
      sendRendered();
      sendClasses();
      return;
    }
    if (data['type'] === 'avb:hide-pending') {
      hidePending(data['path']);
      return;
    }
    if (data['type'] === 'avb:optimistic-move') {
      const move = parseCanvasMove(data['move']);
      if (move !== undefined) {
        showCanvasMove(move);
        sendRects();
      }
      return;
    }
    if (data['type'] === 'avb:optimistic-insert') {
      const insert = parseCanvasInsert(data['insert']);
      if (insert !== undefined && showCanvasInsert(insert)) {
        sendRects();
      }
      return;
    }
    if (data['type'] === 'avb:optimistic-edit') {
      if (showCanvasEdits(data['edits']) > 0) {
        sendRects();
      }
      return;
    }
    if (data['type'] === 'avb:insert-revert') {
      revertCanvasEdits();
      revertCanvasInserts();
      clearPendingDeletes();
      sendRects();
      return;
    }
    if (data['type'] === 'avb:move-revert') {
      revertCanvasMoves();
      sendRects();
      return;
    }
    guideFrame?.receive(data);
    if (data['type'] === 'avb:track' && Array.isArray(data['paths'])) {
      track(data, data['paths']);
      restoreUntracked(data['paths'].filter((path): path is string => typeof path === 'string'));
    }
    if (data['type'] === 'avb:scroll-to' && typeof data['path'] === 'string') {
      // A go-to also shows what hides its element (frameUnhide.ts), before it is scrolled to.
      showTarget(data['path'], typeof data['occ'] === 'number' ? data['occ'] : 0, { unhide: data['unhide'] === true });
      scrollPathIntoView(data['path'], typeof data['occ'] === 'number' ? data['occ'] : 0);
    }
    if (data['type'] === 'avb:set-vh' && typeof data['px'] === 'number') {
      freezeViewportHeight(data['px']);
    }
  });
}

// A deleted node, hidden until the rebuilt page confirms it (framePendingDelete.ts).
function hidePending(input: unknown): void {
  let path: string;
  try {
    path = pathText(input);
  } catch {
    return;
  }
  hidePendingDelete(path);
  sendRects();
}

// Shown through the pending edits, so the patch takes it back before it applies the rendering
// (framePendingEdit.ts): a class this gets wrong would otherwise stay wrong until a refresh.
function applyClassPatch(data: Record<string, unknown>): void {
  showCanvasEdits([{ kind: 'classes', path: data['path'], add: data['add'], remove: data['remove'] }]);
  sendClasses();
  sendRects();
}

const answerQuery = (data: Record<string, unknown>, id: number) => {
  if (data['pageText'] === true) {
    window.parent.postMessage({ type: 'avb:query-result', id, found: true, pageText: renderedPageText(document) }, '*');
    return;
  }
  if (data['pageMetadata'] === true) {
    window.parent.postMessage(
      {
        type: 'avb:query-result',
        id,
        found: true,
        pageImage: renderedPageImage(document),
        pageType: renderedPageType(document),
      },
      '*',
    );
    return;
  }
  const path = typeof data['path'] === 'string' ? data['path'] : '';
  const els = path ? elementsForPath(path) : [];
  const styleHost = els[0] ?? answerQueryTextHost(path, data['textParentPath']);
  const wanted = (Array.isArray(data['compute']) ? data['compute'] : []).filter((value): value is string => typeof value === 'string');
  // No element named, or none found: the question is about the page rather
  // than about a node. That is what the variables panel asks — a value is
  // the same color wherever it is written, and the custom properties it
  // leans on are declared on :root, which is this element. Only `compute`
  // takes this: the reads below are ABOUT a node, and answering them from
  // the root would be answering a different question.
  const host = styleHost ?? document.documentElement;
  const computed = wanted.length && host ? computeValues(host, wanted) : {};
  const props = Array.isArray(data['props']) ? data['props'] : [];
  const computedProps = props.length && styleHost ? computeProperties(styleHost, props) : {};
  const selectors = (Array.isArray(data['selectors']) ? data['selectors'] : []).filter((value): value is string => typeof value === 'string');
  const winning = (Array.isArray(data['winning']) ? data['winning'] : []).filter((value): value is string => typeof value === 'string');
  const matched: Record<string, boolean | undefined> = {};
  for (const selector of selectors) {
    try {
      // Any of the element's occurrences matching counts — a loop child is
      // one node in the tree and many elements on the page.
      matched[selector] = els.some((element) => element.matches(selector));
    } catch {
      matched[selector] = undefined; // not a selector this engine accepts
    }
  }
  const answered = answerDeclarations(els[0], winning, { scoped: data['scoped'] === true });
  // The computed value of each scoped name, for the swatch and the validity filter.
  const scopedComputed = answered.scoped !== undefined && styleHost ? computeProperties(styleHost, Object.keys(answered.scoped)) : {};
  window.parent.postMessage(
    {
      type: 'avb:query-result',
      id,
      ready: mapped,
      found: styleHost !== undefined,
      computed,
      computedProps: { ...computedProps, ...scopedComputed },
      ...(styleHost
        ? queryAuthoredStyles(
            styleHost,
            props.filter((prop): prop is string => typeof prop === 'string'),
            els[0] ? 'element' : 'text',
          )
        : {}),
      // Which declaration of each asked custom property wins for the selected element, traced up its
      // parents (frameAuthoredStyles.ts): the picker's row text, never the computed value.
      ...(answered.winning === undefined ? {} : { winning: answered.winning }),
      // The custom properties declared in scope of the element (its own rules and its parents'): the picker lists
      // the ones the project's stylesheets do not hold, such as a component's own `--_mw`.
      ...(answered.scoped === undefined ? {} : { scoped: answered.scoped }),
      identity: els[0] ? identityOf(els[0]) : undefined,
      matched,
    },
    '*',
  );
};

// The winning declarations of the asked custom properties, and the ones declared in scope. The scoped names
// are traced too (bounded together), so a local row shows its winner as written like any other.
type Declared = Readonly<Record<string, WinningDeclaration>>;
function answerDeclarations(
  element: Element | undefined,
  asked: readonly string[],
  { scoped: wantScoped }: { readonly scoped: boolean },
): { readonly winning?: Declared; readonly scoped?: Declared } {
  if (element === undefined || (asked.length === 0 && !wantScoped)) {
    return {};
  }
  const scoped = wantScoped ? inspectScopedProperties(element) : undefined;
  const names = [...new Set([...asked, ...Object.keys(scoped ?? {})])].slice(0, WINNING_LIMITS.namesMax);
  return { winning: inspectWinningDeclarations(element, names), ...(scoped === undefined ? {} : { scoped }) };
}

// A text run inherits its rendered parent's style, including styles inside a
// component that the source tree cannot see. This host is only for computed
// reads: attributing its selectors or classes to the text would target edits
// at the parent instead of the selected node.
function answerQueryTextHost(path: string, parent: unknown): Element | undefined {
  const runs = runsOf(path) ?? [];
  // No node cap: each loop below walks a finite array the page already holds, so
  // its bound is that array's own length, and it stops at the first text node.
  for (const run of runs) {
    for (const node of run) {
      if (isText(node)) {
        if (node.isConnected) {
          if (node.data.trim().length > 0) {
            return node.parentElement ?? undefined;
          }
        }
      }
    }
  }
  return runs.length === 0 ? answerQueryTextParent(path, parent) : undefined;
}

// The renderer must opt in for a known text node. Merely failing to locate an
// element must never substitute some ancestor's styles or editing identity.
function answerQueryTextParent(path: string, input: unknown): Element | undefined {
  if (input === undefined) {
    return undefined;
  }
  let parent: string;
  try {
    parent = pathText(input);
  } catch {
    return undefined;
  }
  if (!path.startsWith(`${parent}.`)) {
    return undefined;
  }
  if (!/^\d+$/.test(path.slice(parent.length + 1))) {
    return undefined;
  }
  return elementsWithPath(parent)[0];
}

// What the element's style ACTUALLY is for a property nothing in the panel
// sets — inherited from a parent, painted by a `*` rule the panel can't see
// past a component edge, or a user-agent default. The panel highlights that
// value in its dropdowns so an unset control still shows what's on the page.
const computeProperties = (element: Element, props: unknown[]): Record<string, string | undefined> => {
  const computedProps: Record<string, string | undefined> = {};
  // Design mode paints `cursor: default !important` over everything (see the
  // top of this file), so the page's own cursor is hidden behind it. Lift that
  // sheet for the read and put it straight back — nothing paints in between,
  // and otherwise every element would report `default`.
  const designStyle = document.getElementById('avb-design-style');
  const designSheet = designStyle instanceof HTMLStyleElement ? designStyle : undefined;
  try {
    if (designSheet) {
      designSheet.disabled = true;
    }
    const cs = getComputedStyle(element);
    for (const prop of props) {
      if (typeof prop !== 'string') {
        continue;
      }
      computedProps[prop] = cs.getPropertyValue(prop) || undefined;
    }
  } catch {
    // A detached or cross-document element answers nothing; the panel
    // falls back to its own defaults.
  } finally {
    if (designSheet) {
      designSheet.disabled = false;
    }
  }
  return computedProps;
};

const track = (data: Record<string, unknown>, paths: unknown[]) => {
  enterDesignMode();
  // The open file's Fragments and loops, whose words select them (frameUnionTarget.ts). An app that names none keeps
  // words their element's. Strings only, and no more than a tree holds.
  const holders = Array.isArray(data['wordHolders']) ? data['wordHolders'].slice(0, LIMITS.treeNodesMax) : [];
  setWordHolders(holders.filter((nodePath): nodePath is string => typeof nodePath === 'string' && nodePath.length > 0));
  // The nodes shown closed (the component canvas's instances): a hit inside one is that node (frameTargets.ts).
  const closed = Array.isArray(data['closed']) ? data['closed'].slice(0, LIMITS.treeNodesMax) : [];
  setClosedPaths(closed.filter((nodePath): nodePath is string => typeof nodePath === 'string' && nodePath.length > 0));
  setTracking({
    paths: paths.filter((nodePath): nodePath is string => typeof nodePath === 'string'),
    scope: typeof data['scope'] === 'string' ? data['scope'] : '',
    focus: typeof data['focus'] === 'string' ? data['focus'] : '',
    occurrence: typeof data['focusOcc'] === 'number' ? data['focusOcc'] : 0,
  });
  resetFocusCache();
  resetThinCache(); // scope decides what's hit-testable
  paintOpened();
  sendRects();
  // The page-wide answers, but only when the QUESTION changed. Tracking a
  // different node does not change which nodes rendered — and the app
  // tracks a new node on every hover, so answering that here walked the
  // whole page each time the pointer moved.
  //
  // The scope and the focused instance do change it: both decide which
  // nodes are asked about at all.
  const question = `${activeScope}|${focusPath}|${focusOcc}`;
  if (question !== lastQuestion) {
    lastQuestion = question;
    forgetReportedKeys();
    sendRendered();
    sendClasses();
  }
};

// The editor's second look at a click it could not apply (frameTargets.ts
// answerClickQuery). Ids count up from 1 and points are viewport pixels; a
// malformed question is ours but answered by nobody, and the editor's own
// bound on waiting covers it.
const CLICK_QUERY_ID_MAX = 2 ** 31;
const CLICK_QUERY_COORDINATE_PX_MAX = 1_000_000;
function receiveClickQuery(data: Record<string, unknown>): void {
  const id = data['id'];
  const x = data['x'];
  const y = data['y'];
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || CLICK_QUERY_ID_MAX < id) {
    return;
  }
  if (typeof x !== 'number' || !Number.isFinite(x) || CLICK_QUERY_COORDINATE_PX_MAX < Math.abs(x)) {
    return;
  }
  if (typeof y !== 'number' || !Number.isFinite(y) || CLICK_QUERY_COORDINATE_PX_MAX < Math.abs(y)) {
    return;
  }
  answerClickQuery(id, x, y);
}

function reportNavigation(): void {
  try {
    window.parent.postMessage({ type: 'avb:navigated', path: location.pathname + location.search }, '*');
  } catch {
    /* no parent to tell */
  }
}

// The column guide's page side, once the frame has started.
let guideFrame: GuideFrame | undefined;

const start = () => {
  report();
  startOutlines();
  guideFrame = startGuide((message) => window.parent.postMessage(message, '*'));
  // Tell the app which route this frame is on (used by interactive
  // preview mode to follow link navigation): now, and after each
  // client-side navigation (Astro's <ClientRouter /> swaps pages without
  // loading a document), as Studio's frame client does.
  reportNavigation();
  document.addEventListener('astro:page-load', reportNavigation);
  window.addEventListener('popstate', reportNavigation);
  try {
    const ro = new ResizeObserver(report);
    ro.observe(document.documentElement);
    if (document.body) {
      ro.observe(document.body);
    }
  } catch {
    /* old engines: load event still reports */
  }
  window.addEventListener('load', report);
};
// Starts the frame now, or once the document has been parsed.
export function startWhenReady(): void {
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}

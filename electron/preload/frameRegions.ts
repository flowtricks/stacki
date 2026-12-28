// The page as the editor knows it: the regions its markers enclose, the paths
// tagged onto rendered elements, the instance being edited, and the preview
// token that says which rendering the frame shows. Lowest of the frame's
// modules; the measuring, reporting and hit-testing above it read this state.

import { assert } from '../../shared/core/assert';
import type { Box, Rect, TaggedPlace } from './frameBasics';
import { PRELOAD_LIMITS, isChildNode, isComment, isElement, isText } from './frameBasics';
import { isIterationData, recordIterationMarks } from './frameIterations';
import { parentPath } from './framePaths';
import { PREVIEW_STAMP_PREFIX, parseStampData, type FrameRenderProblem } from '../../shared/page/previewToken';

// --- Node outlines --------------------------------------------------------
// Pages served through the app's marker plugin wrap every model node in
// <!--avb-s:path--> / <!--avb-e:path--> comment pairs. Record each pair's
// run of sibling DOM nodes, then take the markers out.
//
// Comments, not elements: a <template> counts for :nth-child, :first-child,
// + and ~ like anything else, so the markers this replaced shifted the
// page's own structural selectors for as long as they were in the DOM —
// through first paint, since they can only be removed once the run has been
// recorded. A comment is invisible to all of those. A node in a named slot
// is marked the same way: its markers have to carry the `slot` attribute to
// travel with it, and a <Fragment slot="…" set:html> carries the attribute
// while putting nothing but the comment in the slot.
//
// A <template> is still READ as a marker below. Nothing writes one any more,
// but a page served by a dev server that started before this app was updated
// still has them, and a canvas that suddenly could not read its own markers
// would be a blank navigator with no way to tell why.
//
// The app tracks paths; their rects are pushed back on scroll/resize/DOM
// changes, and hovering the page reports the deepest node under the cursor.
export const regions = new Map<string, Node[][]>(); // path -> [ [node, ...], ... ]
export let trackedPaths: string[] = [];
// The file the app is addressing: empty for the page, or a component's
// namespace while one is open. Every .astro under src carries markers now,
// so hover and click must resolve within the file being edited.
export let activeScope = '';
export const inScope = (nodePath: string) => (activeScope ? nodePath.startsWith(activeScope) : !nodePath.includes('|'));

// Which rendered copy of the open component is being edited. A component
// used inside a loop renders once per item, and drilling into one card
// means THAT card — so everything below (outlines, hit testing, the classes
// the style panel reads) narrows to the nodes that one instance put on the
// page. Its siblings stay as dim and as unclickable as the rest of it.
export let focusPath = '';
export let focusOcc = 0;
// A run whose every node has left the document isn't an instance any more:
// a patched page collects fresh runs and leaves the old ones in the map.
// Content decides it when the run has any: a patch that removes a card can
// leave the blank text beside it in place, and that whitespace alone kept
// the removed card's run answering for its path. A run of nothing but
// whitespace (a comment's region) is live while that whitespace is.
const isLive = (run: Node[]) => {
  const content = run.filter((node) => isElement(node) || (isText(node) && node.textContent.trim() !== ''));
  if (content.length > 0) {
    return content.some((node) => node.isConnected);
  }
  return run.some((node) => node.isConnected);
};
// Undefined until asked, then the answer: no roots (nothing to narrow) or
// the run of nodes the focused instance rendered. Recomputed whenever the
// DOM moves — a patched page rebuilds the regions these come from.
let focusCache: { readonly roots: Node[] | undefined } | undefined;

// The focused instance is worked out again on its next read: the page moved,
// was rebuilt, or the app focused another.
export function resetFocusCache(): void {
  focusCache = undefined;
}

// What the app tracks, set as one by its `avb:track` message: the paths it
// watches, the scope that decides what is hit-testable, and the instance
// being edited.
export function setTracking(next: { readonly paths: string[]; readonly scope: string; readonly focus: string; readonly occurrence: number }): void {
  trackedPaths = next.paths;
  activeScope = next.scope;
  focusPath = next.focus;
  focusOcc = next.occurrence;
}
export const focusRoots = (): Node[] | undefined => {
  if (focusCache !== undefined) {
    return focusCache.roots;
  }
  focusCache = { roots: undefined };
  if (focusPath) {
    const runs = (regions.get(focusPath) || []).filter(isLive);
    // Any run at all is the instance that was opened, and everything below —
    // outlines, hit testing, what a scroll-to aims at — should mean THAT one.
    // This used to require two: with `<Button/>` written three times in a
    // page, each has its own path, so the one that was opened has a single
    // run, no narrowing happened, and the component's own paths resolved to
    // all three instances at once — three outlines on screen, and a scroll
    // that went to whichever came first in the document.
    //
    // Zero runs still doesn't narrow: a layout's marker pair is split across
    // <head> and <body> and never pairs up, and narrowing to nothing would
    // hide the page.
    if (runs.length) {
      focusCache = { roots: runs[focusOcc] || runs[0] };
    } else {
      // No marker pair at all: the instance is addressed by attribute — a
      // component rendered into another one's slot, or one whose root is a
      // conditional. Its places are the tagged elements, and the occurrence
      // picks the one that was opened, exactly as the click that opened it
      // counted them.
      //
      // Without this, nothing narrowed while such a component was open, and
      // every path inside it meant every instance on the page: 53 elements
      // answer to Button's `button_text`, so its outline was the union of all
      // of them — a box a thousand pixels tall — and the button itself
      // reported four boxes, one per copy, with the selected one among them
      // only by luck.
      //
      // The nested reads inside taggedPlaces ask focusRoots again; the cache
      // already holds no roots by then, so they narrow to nothing and this
      // decides the answer, rather than recurring.
      const places = taggedPlaces(focusPath);
      const one = places[focusOcc] || places[0];
      if (one) {
        focusCache = { roots: [one.el] };
      }
    }
  }
  return focusCache.roots;
};
export const inFocus = (node: Node): boolean => {
  const roots = focusRoots();
  if (!roots) {
    return true;
  }
  return roots.some((root) => root === node || (root.nodeType === 1 && root.contains(node)));
};
// The nodes of the one copy of `nodePath` that a selection of copy `occurrence` outlines, or undefined when every copy is meant:
// the selection names no copy, or there is only one. Copies are numbered as the boxes and the clicks number them (rectsForPath,
// occurrenceOf): marker runs, else tagged places. A number past the end is the first copy, as the outline draws it (copiesToDraw).
export const copyNodesOf = (nodePath: string, occurrence: number | undefined): readonly Node[] | undefined => {
  if (occurrence === undefined) {
    return undefined;
  }
  assert(Number.isSafeInteger(occurrence), 'copyNodesOf: a copy is a whole number');
  assert(occurrence >= 0, 'copyNodesOf: a copy is not negative');
  const runs = runsOf(nodePath);
  if (runs !== undefined && runs.length > 0) {
    return runs.length === 1 ? undefined : (runs[occurrence] ?? runs[0]);
  }
  const places = taggedPlaces(nodePath);
  if (places.length <= 1) {
    return undefined;
  }
  const place = places[occurrence] ?? places[0];
  return place === undefined ? undefined : [place.el];
};

// The occurrences of a path that are on the page, narrowed to the focused
// instance when there is one. Rects, classes and occurrence numbering all
// read this, so "the second copy" means the same thing to all of them.
export const runsOf = (nodePath: string): Node[][] | undefined => {
  const runs = regions.get(nodePath);
  if (!runs) {
    return runs;
  }
  const live = runs.filter(isLive);
  return focusRoots() ? live.filter((run) => run.some(inFocus)) : live;
};
// Whether the markers have been walked yet. The app can ask about a node
// before then — a selection made while the page is still parsing, or in the
// instant after a patch — and the honest answer is "not yet", not "no such
// element". Every answer carries this so the asker can tell the two apart,
// and the announcement below tells it when to try again.
export let mapped = false;
export const announceMapped = () => {
  mapped = true;
  try {
    window.parent.postMessage({ type: 'avb:canvas-ready' }, '*');
  } catch {
    /* no parent to tell */
  }
  announceRender();
};

// --- The preview token (plan §9, step 7) ----------------------------------
// Every file the dev plugin marks carries one stamp, <!--avb-d:<sha256>:<file>-->,
// naming the bytes it was marked from. The stamps on the page are the
// manifest of this rendering, and its token — the SHA-256 of the manifest's
// canonical text — rides on every located event, so the app can refuse a
// click from a rendering the files have since moved past. Each stamp is read
// with shared/page/previewToken.ts's own parser, so the frame and the app's
// boundary (parsePreviewRender) accept exactly the same stamps: a forged or
// malformed one is skipped here instead of making the app drop the whole
// announcement, which left every click refused as "still loading". The
// contract test (test/electron/previewServer/previewBridge.test.ts) pins the
// canonical text to the shared one. The patcher gathers the stamps at the
// document's end after each patch; the page arrives with them wherever each
// file rendered.
const STAMP_PREFIX = PREVIEW_STAMP_PREFIX;
export const STAMP_ATTRIBUTE = 'data-avb-d';
// No size limit: a page of any length, with any number of stamps and files, has
// a token. What scales instead is the walk: it works in slices of a few
// milliseconds and yields between them (readManifest), so a page of hundreds of
// thousands of nodes never freezes the canvas while its stamps are gathered.
export let renderToken: string | undefined = undefined;
let renderStamps: { readonly file: string; readonly checksum: string }[] | undefined;
let renderSeq = 0;
export function canvasTextSourceMatches(file: string, checksum: string): boolean {
  return renderStamps?.some((stamp) => stamp.file === file && stamp.checksum === checksum) ?? false;
}

/** Whether this rendering is known to come from other bytes. Until its stamps are read, nothing says it does. */
export function canvasTextSourceMoved(file: string, checksum: string): boolean {
  return renderStamps !== undefined && !canvasTextSourceMatches(file, checksum);
}

type ManifestReading =
  | { readonly kind: 'manifest'; readonly stamps: readonly { readonly file: string; readonly checksum: string }[] }
  | { readonly kind: 'problem'; readonly problem: FrameRenderProblem };

// How long one slice of the stamp walk runs before it hands the thread back,
// and how many elements it visits between looks at the clock (a clock read per
// element would cost more than the visit). Eight milliseconds leaves a frame's
// budget for input and paint at 60 Hz.
const MANIFEST_SLICE_MS = 8;
const MANIFEST_SLICE_CHECK_ELEMENTS = 512;

// One turn of the event loop, taken with a timer so a pending click or paint
// runs first; the walk resumes after them.
const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

// The page's stamps as one manifest, or why they cannot form one: one file
// stamped with two checksums (a rendering mixing versions of it). Undefined when
// a newer rendering announced itself during a yield: this walk's answer is moot.
const readManifest = async (seq: number): Promise<ManifestReading | undefined> => {
  const byFile = new Map<string, string>();
  const record = (data: string): FrameRenderProblem | undefined => {
    const stamp = parseStampData(data);
    if (stamp === undefined) {
      return undefined; // Not a stamp, or a forged one: never trusted, never fatal.
    }
    const seen = byFile.get(stamp.file);
    if (seen !== undefined && seen !== stamp.checksum) {
      return 'conflicting-stamps';
    }
    byFile.set(stamp.file, stamp.checksum);
    return undefined;
  };
  const stack: Node[] = [document];
  let sliceStartedMs = performance.now();
  for (let visited = 1; stack.length > 0; visited++) {
    if (visited % MANIFEST_SLICE_CHECK_ELEMENTS === 0) {
      if (MANIFEST_SLICE_MS < performance.now() - sliceStartedMs) {
        await yieldToEventLoop();
        if (seq !== renderSeq) {
          return undefined;
        }
        sliceStartedMs = performance.now();
      }
    }
    const parent = stack.pop();
    if (!parent) {
      break;
    }
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (isElement(node)) {
        const carried = node.getAttribute(STAMP_ATTRIBUTE);
        if (carried !== null) {
          // Newlines cannot occur in a stamped path, unlike spaces, so a file
          // such as `Hero Card.astro` remains one token while inherited stamps
          // can still travel together through component props.
          for (const token of carried.split('\n')) {
            if (token.length === 0) {
              continue;
            }
            const problem = record(token);
            if (problem !== undefined) {
              return { kind: 'problem', problem };
            }
          }
        }
        stack.push(node);
        continue;
      }
      if (!isComment(node) || !node.data.startsWith(STAMP_PREFIX)) {
        continue;
      }
      const problem = record(node.data);
      if (problem !== undefined) {
        return { kind: 'problem', problem };
      }
    }
  }
  const files = [...byFile.keys()].sort((left, right) => (left < right ? -1 : left === right ? 0 : 1));
  return { kind: 'manifest', stamps: files.map((file) => ({ file, checksum: byFile.get(file) ?? '' })) };
};

// Called each time a rendering's token becomes known (frameTargets.ts re-hit-tests
// a resting pointer then). One listener: the frame has one pointer.
let renderListener: (() => void) | undefined;
export function setRenderListener(listener: () => void): void {
  renderListener = listener;
}

// Said once per rendering that cannot be vouched for, so the app can heal the
// canvas instead of refusing every click on it — and again when the app asks
// (reportRender), since a report sent before its listener mounted is lost.
let renderProblem: FrameRenderProblem | undefined;
const reportRenderProblem = (problem: FrameRenderProblem): void => {
  renderProblem = problem;
  try {
    window.parent.postMessage({ type: 'avb:render-problem', problem }, '*');
  } catch {
    /* no parent to tell */
  }
};

const announceRender = (): void => {
  renderSeq += 1;
  const seq = renderSeq;
  renderToken = undefined; // Until this rendering's digest is known, events carry none.
  renderStamps = undefined;
  renderProblem = undefined;
  void finishRender(seq);
};

// The rest of an announcement, after the walk: the digest, then the report. Each
// step first asks whether a newer rendering has announced itself meanwhile, since
// the walk and the digest both yield.
const finishRender = async (seq: number): Promise<void> => {
  const reading = await readManifest(seq);
  if (reading === undefined || seq !== renderSeq) {
    return;
  }
  if (reading.kind === 'problem') {
    reportRenderProblem(reading.problem);
    return;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    reportRenderProblem('no-digest');
    return;
  }
  const stamps = [...reading.stamps];
  const canonical = stamps.map((stamp) => `${stamp.checksum} ${stamp.file}\n`).join('');
  let digest: ArrayBuffer;
  try {
    digest = await subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  } catch {
    if (seq === renderSeq) {
      reportRenderProblem('no-digest'); // No digest, no token: the app refuses this rendering's events.
    }
    return;
  }
  if (seq !== renderSeq) {
    return; // A newer rendering has announced itself.
  }
  const bytes = Array.from(new Uint8Array(digest));
  renderToken = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
  renderStamps = stamps;
  reportRender();
  renderListener?.();
};

// The first announcement can precede the editor's message listener on a fast
// iframe load. Re-send the verified rendering when the editor registers the
// frame, without rehashing or briefly clearing its token.
export function reportRender(): void {
  if (renderToken === undefined || renderStamps === undefined) {
    if (renderProblem !== undefined) {
      reportRenderProblem(renderProblem);
    }
    return;
  }
  try {
    window.parent.postMessage({ type: 'avb:render', token: renderToken, stamps: renderStamps }, '*');
  } catch {
    /* no parent to tell */
  }
}

// Element nodes also carry their path as an attribute, because the node
// references above go stale: the page's own scripts are free to rebuild
// the DOM, and text-animation libraries do exactly that — GSAP SplitText
// rewrites a paragraph as one clone per line, leaving the original element
// (the one recorded here) holding just the last line. Attributes ride
// along on clones, so the path can be re-resolved live. It has to be an
// attribute rather than leaving marker *nodes* in the DOM: an element marker
// would change what :first-child/:nth-child match.
export const PATH_ATTR = 'data-avb-p';

// An element can carry more than one path, space separated. The page
// addresses a slotted element by its page path (written into the markup by
// the serializer, since a slotted node can't be wrapped in markers); the
// component that renders the slot addresses that same element by its own
// path. Whichever file is open picks its namespace out of the list.
export const pathsOf = (element: Element): string[] => (element.getAttribute(PATH_ATTR) || '').split(' ').filter(Boolean);
// Which tags this file put on an element itself, as opposed to the ones the
// page arrived with. The serializer writes a tag into the markup wherever a
// marker pair can't go — a slotted node, a word in an inline run, a component
// whose root is a conditional — and those belong to the file. The ones added
// here are bookkeeping, and only bookkeeping is ours to withdraw.
const ourTags = new WeakMap<Element, Set<string>>();
// The shortest path this element carries in each component file — a marker
// run tags every element it holds, so one element can carry several paths in
// the same file, and the shortest of them is the highest node it stands for.
const nsOf = (element: Element): Map<string, string> => {
  const out = new Map<string, string>();
  for (const nodePath of pathsOf(element)) {
    const bar = nodePath.indexOf('|');
    if (bar === -1) {
      continue;
    }
    const file = nodePath.slice(0, bar + 1);
    const inner = nodePath.slice(bar + 1);
    const had = out.get(file);
    if (had === undefined || inner.length < had.length) {
      out.set(file, inner);
    }
  }
  return out;
};

// The paths the markup was served with: not the ones a marker run or a promotion put on the element here.
const writtenPaths = (element: Element): string[] => {
  const mine = ourTags.get(element);
  return pathsOf(element).filter((nodePath) => !mine?.has(nodePath));
};

// The nearest ancestor that stands for a node this one is nested UNDER, in
// the same file. Undefined means this element is where that file's rendering
// begins — the root of a component instance.
//
// An ancestor answering to a node this element was itself written as ends the
// search: no node of a file contains itself, so that ancestor belongs to an
// OUTER use of the component, and this element begins its own. Without this a
// Section inside a Section read as an inner part of the outer one.
const nsParent = (element: Element, file: string, inner: string): Element | undefined => {
  const own = writtenPaths(element).filter((nodePath) => nodePath.startsWith(file));
  let up = taggedAncestor(element);
  while (up) {
    const carried = pathsOf(up);
    if (own.some((nodePath) => carried.includes(nodePath))) {
      return undefined;
    }
    const theirs = nsOf(up).get(file);
    if (theirs !== undefined && inner.startsWith(`${theirs}.`)) {
      return up;
    }
    up = taggedAncestor(up);
  }
  return undefined;
};
// The nearest strict ancestor that carries a path, if any.
export const taggedAncestor = (element: Element): Element | undefined => element.parentElement?.closest(`[${PATH_ATTR}]`) ?? undefined;

// What the page calls a component instance belongs on the element the
// instance rendered as its root. It does not always land there: the
// serializer hands the page's path to the component as a prop, and the
// component decides where its `...rest` goes. A form field forwards it to the
// <select>, so a FormSelect was named on the control and not on the <label>
// around it — and everything downstream meant the control. The outline drew
// around the box and left the field's own label outside it, and a click on
// that label reached past the component to whatever contained it.
//
// Only for an element that is inside a component's rendering and is not the
// root of any of them. An element that IS a root already answers for its own
// instance, and its page path is its own name: a page section is the root of
// Section.astro and sits inside the layout's slot, so it carries a path in
// the layout's namespace too — climbing that would put the section's name on
// <body>.
//
// The path is added to the root rather than moved off the element the
// component put it on: that element still answers to it in the component's
// own file, and the outermost of the two is what the boxes and the hit
// testing already prefer.
// Whether a page path on this element ARRIVED here — the caller's name for an
// instance, riding in on `{...rest}` — as opposed to being the element's own
// name.
//
// The serializer writes an element's own path first and whatever came in on
// the spread after it, and the tags this file adds are known (`ourTags`), so
// what is left is what the page was served with. A page path at the head of
// that list is the element's own name: the page wrote `<section>` and the
// serializer tagged that very element, and there is nothing to work out.
//
// Without this, a plain section slotted into a layout was promoted — it
// carries a path in the LAYOUT's namespace, because the collector tags
// everything inside a marker run, and it is not the root of that namespace,
// so the climb ran all the way to <html>. A Webflow export is exactly that
// shape: nine sections, all nine names ending up on <html>, and selecting
// any one of them outlined the entire page.
const rodeIn = (element: Element, path: string): boolean => {
  const mine = ourTags.get(element);
  const written = pathsOf(element).filter((nodePath) => !mine?.has(nodePath));
  const at = written.indexOf(path);
  return at > 0 && written.slice(0, at).some((nodePath) => nodePath.includes('|'));
};

const promoteInstanceTags = () => {
  for (const element of Array.from(document.querySelectorAll(`[${PATH_ATTR}]`))) {
    const page = pathsOf(element).filter((nodePath) => !nodePath.includes('|') && rodeIn(element, nodePath));
    if (!page.length) {
      continue;
    }
    const ns = nsOf(element);
    if (!ns.size) {
      continue;
    }
    let file: string | undefined = undefined;
    for (const [candidateFile, inner] of ns) {
      if (!nsParent(element, candidateFile, inner)) {
        file = undefined;
        break;
      } // a root: leave it alone
      if (!file) {
        file = candidateFile;
      }
    }
    if (!file) {
      continue;
    }
    // nsParent returns a strict ancestor, so the climb ends within the
    // element's depth in the document.
    let at = element;
    let innerOf = nsOf(at).get(file);
    let up = innerOf === undefined ? undefined : nsParent(at, file, innerOf);
    while (up) {
      at = up;
      innerOf = nsOf(at).get(file);
      up = innerOf === undefined ? undefined : nsParent(at, file, innerOf);
    }
    if (at === element) {
      continue;
    }
    // An element the page already named is another instance: a name is never moved onto it, whatever its markup
    // says (two uses of a component through different branches of its template share no node to tell them by).
    if (writtenPaths(at).some((nodePath) => !nodePath.includes('|'))) {
      continue;
    }
    for (const nodePath of page) {
      addPath(at, nodePath);
    }
  }
};

const addPath = (element: Element, nodePath: string): void => {
  const list = pathsOf(element);
  if (list.includes(nodePath)) {
    return;
  }
  list.push(nodePath);
  element.setAttribute(PATH_ATTR, list.join(' '));
  let mine = ourTags.get(element);
  if (!mine) {
    ourTags.set(element, (mine = new Set()));
  }
  mine.add(nodePath);
};
// The elements a path is on, one per copy — outermost only. A path can land
// on an element AND on something inside it: inside slot content the marker
// is written onto the markup (see serializeNodeMarked), and a component that
// spreads its rest props puts it on whatever element it spreads onto, which
// may sit inside the one the collector tagged. Those are one copy addressed
// twice, and counting them as two made a node with a single instance report
// "copy 2" for a click in the wrong half of itself — and the classes and
// spacing lists, which are one entry per occurrence, disagree with the boxes.
export const elementsWithPath = (nodePath: string): Element[] => {
  const all: Element[] = Array.from(elementsTaggedForPath(nodePath)).filter((element) => pathsOf(element).includes(nodePath) && inFocus(element));
  return outermostElements(all);
};

/**
 * The first element each path is on, from one walk of the document: `elementsWithPath(path)[0]` for
 * every path at once. A pass over the whole page asks this, never elementsWithPath per path: each
 * of those searches the whole document, and on a page of 3,700 elements the node states took 280 ms
 * after every patch, which held back the frame that shows a hovered variant.
 */
export const firstElementsByPath = (): ReadonlyMap<string, Element> => {
  const first = new Map<string, Element>();
  for (const element of Array.from(document.querySelectorAll(`[${PATH_ATTR}]`))) {
    if (!inFocus(element)) {
      continue;
    }
    for (const nodePath of pathsOf(element)) {
      if (!first.has(nodePath)) {
        first.set(nodePath, element);
      }
    }
  }
  return first;
};

// The elements none of the others contain. `all` is in document order, which is
// what makes one pass enough: a container comes before everything inside it, and
// whatever sits between a kept container and its last descendant is inside it too,
// so the last element kept is the only candidate that can contain the next one.
// (The obvious `some(contains)` per element is quadratic: a loop of a few hundred
// thousand copies would stall the frame for minutes.)
function outermostElements(all: readonly Element[]): Element[] {
  const outermost: Element[] = [];
  let container: Element | undefined;
  for (const element of all) {
    if (container !== undefined && container.contains(element)) {
      continue;
    }
    outermost.push(element);
    container = element;
  }
  assert(outermost.length <= all.length, 'The outermost elements are a subset');
  return outermost;
}

// A source class edit changes every rendering of that node, including loop
// copies outside the focused instance. Measurement still uses the focused set.
export const allElementsWithPath = (nodePath: string): Element[] => {
  const all: Element[] = [];
  const tagged = elementsTaggedForPath(nodePath);
  for (let index = 0; index < tagged.length; index += 1) {
    const element = tagged.item(index);
    if (!element) {
      continue;
    }
    if (!pathsOf(element).includes(nodePath)) {
      continue;
    }
    all.push(element);
  }
  return outermostElements(all);
};

function elementsTaggedForPath(nodePath: string): NodeListOf<Element> {
  // Let the browser filter ordinary paths before allocating arrays or parsing
  // tags in JavaScript. This stays live, so clones and morphs need no cache
  // invalidation. Unusual file names use the original exact-token filter rather
  // than interpolating untrusted quotes, escapes or whitespace into a selector.
  const selector = /[^A-Za-z0-9_./:|@-]/.test(nodePath) ? `[${PATH_ATTR}]` : `[${PATH_ATTR}~="${nodePath}"]`;
  return document.querySelectorAll(selector);
}

// The path a node marks, or undefined when it isn't a marker. `kind` is 's'/'e'.
const markerPath = (node: Node, kind: 's' | 'e'): string | undefined => {
  if (isComment(node)) {
    const tag = `avb-${kind}:`;
    return node.data.startsWith(tag) ? node.data.slice(tag.length) : undefined;
  }
  if (isElement(node) && node.tagName === 'TEMPLATE') {
    return node.getAttribute(`data-avb-${kind}`) ?? undefined;
  }
  return undefined;
};

// The document order of the start marker that opened each run, counted up
// across passes: two runs holding exactly the same nodes (a component's root
// inside the marker pair of the instance that renders it) are told apart by
// it, the later start being the inner run. The markers themselves are gone
// once collected, so this is the one place that order is kept. Runs from an
// earlier pass have lower numbers than this pass's, which reads them as
// outer: right for the page-script survivors pruneRegions keeps.
const runOrders = new WeakMap<readonly Node[], number>();
let runOrderNext = 0;

/** Where the marker that opened `run` stood in document order; undefined for a run no marker opened. */
export const runOrder = (run: readonly Node[]): number | undefined => runOrders.get(run);

export const collectRegions = () => {
  forgetHollowRegions();
  forgetLostCopies();
  pruneRegions();
  const { starts, markers, iterations } = findMarkers();
  // What each path was found to hold this pass, so a tag left on an element
  // the region no longer contains can be taken off again (untagStale).
  const collected = new Map<string, Set<Node>>();
  // This pass's runs, gathered apart from what earlier passes recorded and
  // then put in their place whole (see replaceRuns).
  const fresh = new Map<string, Node[][]>();
  for (const start of starts) {
    const nodePath = markerPath(start, 's');
    if (nodePath === undefined) {
      continue;
    } // a start marker always carries a path
    const run = runAfter(start, nodePath);
    runOrders.set(run, runOrderNext);
    runOrderNext += 1;
    assert(Number.isSafeInteger(runOrderNext), 'collectRegions: run order stays a safe integer');
    let set = collected.get(nodePath);
    if (!set) {
      set = new Set();
      collected.set(nodePath, set);
    }
    for (const node of run) {
      set.add(node);
    }
    recordRun(fresh, nodePath, run);
  }
  replaceRuns(fresh, collected);
  untagStale(collected);
  // Where each pass of a loop began, kept before the comments that say so go with the markers.
  recordIterationMarks(iterations);
  for (const node of [...markers, ...iterations]) {
    if (isChildNode(node)) {
      node.remove();
    }
  }
  promoteInstanceTags();
  collectHollowRegions();
  collectLostCopies();
  focusCache = undefined; // new runs — the focused instance may be among them
};

// --- Nodes whose markers were stripped -------------------------------------
// A loop, a condition or a fragment puts no element of its own on the page: its
// markers are all that say where it is. A component that renders its slot to a
// string and strips the comments out (`slots.render()` then a regex, the usual way
// to ask "is my slot empty?") takes those markers with it. The items the loop
// rendered keep their `data-avb-p`, though, and each one's path is the loop's path
// plus its own index. So a path that no element carries and no marker pair
// encloses, but that is an ancestor of paths elements do carry, with only such
// paths between, is a node with no element: its runs are those elements, grouped
// by the element holding them, one run per rendered copy, in document order.
// Markers stay the first answer: a path with a marker pair is never derived.
// Derived runs tag nothing (a tag would make the path look carried by an element
// on the next pass) and are recollected each pass, so a page whose markers come
// back drops them.
//
// Every hollow ancestor, not only the parent: a `<Fragment slot>` holding a loop
// and a button has the button as its child but the loop's items as grandchildren
// (the loop is hollow too), and a fragment inside a fragment likewise. Taking only
// the parent outlined such a fragment around the button and left the loop out.
const hollowPaths = new Set<string>();

const forgetHollowRegions = () => {
  for (const nodePath of hollowPaths) {
    regions.delete(nodePath);
  }
  hollowPaths.clear();
};

const collectHollowRegions = () => {
  const elements = Array.from(document.querySelectorAll(`[${PATH_ATTR}]`));
  const carried = new Set<string>();
  for (const element of elements) {
    for (const nodePath of pathsOf(element)) {
      carried.add(nodePath);
    }
  }
  // Path -> one copy (see hollowCopyKey) -> that copy's elements, all in document order.
  const found = new Map<string, Map<string, Node[]>>();
  const holders = new Map<Node, number>();
  const callers = new Map<Node, ReadonlySet<string>>();
  for (const element of elements) {
    const holder = element.parentNode;
    if (holder === null) {
      continue;
    }
    for (const nodePath of pathsOf(element)) {
      // Climbs one level per step, so the cap is the depth a path can have; nearly always
      // the parent is carried and this stops at once.
      let child = nodePath;
      for (let level = 0; level < PRELOAD_LIMITS.domDepthMax; level++) {
        const parent = parentPath(child);
        if (parent === undefined || carried.has(parent) || regions.has(parent)) {
          break;
        }
        assert(parent.length < child.length, 'collectHollowRegions: a parent path is shorter than its child');
        const copies = found.get(parent) ?? new Map<string, Node[]>();
        found.set(parent, copies);
        const holderIndex = holders.get(holder) ?? holders.size;
        holders.set(holder, holderIndex);
        const key = hollowCopyKey(holderIndex, nodePath, pathsOf(element), callerNamespaces(holder, callers));
        const run = copies.get(key) ?? [];
        copies.set(key, run);
        // The last element pushed is the only one that can repeat: an element visits
        // its paths one after another, so a second path of the same copy comes right
        // behind the first. (`includes` over the whole run is quadratic in a loop's size.)
        if (run.at(-1) !== element) {
          run.push(element);
        }
        child = parent;
      }
    }
  }
  for (const [nodePath, copies] of found) {
    const runs = Array.from(copies.values(), hollowRunSpan);
    assert(runs.length > 0, 'collectHollowRegions: a derived path has at least one run');
    regions.set(nodePath, runs);
    hollowPaths.add(nodePath);
  }
};

// A copy's run is everything from its first element to its last, the text and untagged
// markup between them included: a fragment's children are siblings, and the bare text
// among them (which carries no tag) is as much the fragment as the elements around it.
// Elements of one copy share a holder (hollowCopyKey), so this walks siblings only.
// Linear in the nodes it returns, and a copy's elements are found in document order.
function hollowRunSpan(elements: readonly Node[]): Node[] {
  const first = elements[0];
  const last = elements.at(-1);
  assert(first !== undefined, 'hollowRunSpan: a derived copy has an element');
  assert(last !== undefined, 'hollowRunSpan: a derived copy has a last element');
  const span: Node[] = [];
  for (let node: Node | undefined = first; node !== undefined; node = node.nextSibling ?? undefined) {
    span.push(node);
    if (node === last) {
      return span;
    }
  }
  // The last element was not a later sibling of the first: the copy is not one run of
  // siblings after all, so it stays the elements alone rather than a guessed range.
  return [...elements];
}

// The files whose paths sit on the holder or above it: the files that CALL whatever
// renders in the holder. Memoized per holder, so a loop of thousands of items in one
// holder walks its ancestors once.
function callerNamespaces(holder: Node, memo: Map<Node, ReadonlySet<string>>): ReadonlySet<string> {
  const known = memo.get(holder);
  if (known !== undefined) {
    return known;
  }
  // The page is the outermost file: it calls everything and nothing calls it.
  const namespaces = new Set<string>(['']);
  let up: Element | undefined = isElement(holder) ? (holder.closest(`[${PATH_ATTR}]`) ?? undefined) : undefined;
  for (let depth = 0; up !== undefined && depth < PRELOAD_LIMITS.domDepthMax; depth++) {
    for (const nodePath of pathsOf(up)) {
      namespaces.add(namespaceOf(nodePath));
    }
    up = taggedAncestor(up);
  }
  assert(namespaces.has(''), 'callerNamespaces: the page is always a caller');
  memo.set(holder, namespaces);
  return namespaces;
}

const namespaceOf = (nodePath: string): string => nodePath.slice(0, nodePath.lastIndexOf('|') + 1);

// Which copy of a derived node an element belongs to. Elements in one holder are
// one copy, unless they are the roots of separate component instances: five
// <Button>s side by side all carry `Button.astro|0.0.0`, and each is a copy of
// its own, told apart by the paths the calling file gave them (`0.1`, `0.2`…).
// A loop's items carry the same paths as each other, so they stay one copy.
// Grouping the buttons as one would put the open instance's siblings inside it.
//
// Only the CALLING files' paths tell instances apart. An element also carries the
// path of its own component's root (`Paragraph.astro|0` on the paragraph a
// `<Paragraph>` renders), and that names the file rendered inside it, not which copy
// it is: a `<Fragment slot>` holding a Paragraph and a ButtonWrapper split in two by
// those paths, and its outline wrapped the paragraph alone. A file is a caller when
// its paths sit on the holder or above it (callerNamespaces); a file rendered inside
// the element never does.
function hollowCopyKey(holderIndex: number, nodePath: string, paths: readonly string[], callers: ReadonlySet<string>): string {
  const namespace = namespaceOf(nodePath);
  assert(callers.has(''), 'hollowCopyKey: the page is a caller');
  const others = paths
    .filter((other) => namespaceOf(other) !== namespace)
    .filter((other) => callers.has(namespaceOf(other)))
    .sort();
  return `${holderIndex} ${others.join(' ')}`;
}

// --- Copies that lost their markers while another kept them -------------------
// One node of a component file renders once per instance. An instance written into
// a slot that its component renders to a string (`slotContent`) loses its marker
// comments; another instance of the same component, rendered directly, keeps
// them. The path then has ONE marker run and several tagged elements, which read
// as one split element (a text animation's clones), so every copy was unioned into
// one box: opening a Button and selecting its root outlined a rectangle from the
// skip link to the footer, around nothing. A copy that lost its markers is told
// apart from a clone by the paths the calling files gave it (a clone carries the
// same ones), and gets a run of its own, so it is outlined, counted, revealed and
// clicked as the separate copy it is. Derived on every pass, like the hollow runs.
const lostRuns = new Set<Node[]>();

const forgetLostCopies = () => {
  if (lostRuns.size === 0) {
    return;
  }
  for (const [nodePath, runs] of regions) {
    const kept = runs.filter((run) => !lostRuns.has(run));
    if (kept.length === runs.length) {
      continue;
    }
    if (kept.length > 0) {
      regions.set(nodePath, kept);
    } else {
      regions.delete(nodePath);
    }
  }
  lostRuns.clear();
};

// What a marked path's runs hold: their nodes, and every ancestor of one.
interface MarkedReach {
  readonly held: ReadonlySet<Node>;
  readonly around: ReadonlySet<Node>;
  /** The callers' names for the copies the markers hold; empty when no held element carries the path. */
  readonly keys: Set<string>;
  readonly strays: { readonly element: Element; readonly key: string }[];
}

function markedReach(runs: readonly (readonly Node[])[]): MarkedReach {
  const held = new Set<Node>(runs.flat());
  const around = new Set<Node>();
  for (const node of held) {
    let up: Node | undefined = node.parentNode ?? undefined;
    for (let depth = 0; up !== undefined && !around.has(up) && depth < PRELOAD_LIMITS.domDepthMax; depth++) {
      around.add(up);
      up = up.parentNode ?? undefined;
    }
  }
  return { held, around, keys: new Set(), strays: [] };
}

// Whether the element is a marked node or inside one.
function insideHeld(element: Element, held: ReadonlySet<Node>): boolean {
  let at: Node | undefined = element;
  for (let depth = 0; at !== undefined && depth < PRELOAD_LIMITS.domDepthMax; depth++) {
    if (held.has(at)) {
      return true;
    }
    at = at.parentNode ?? undefined;
  }
  return false;
}

// The names the calling files gave the instance this element belongs to, from the markup as served.
function copyCallerKey(element: Element, nodePath: string, callers: ReadonlySet<string>): string {
  const namespace = namespaceOf(nodePath);
  return writtenPaths(element)
    .filter((other) => namespaceOf(other) !== namespace)
    .filter((other) => callers.has(namespaceOf(other)))
    .sort()
    .join(' ');
}

const collectLostCopies = () => {
  const reaches = new Map<string, MarkedReach>();
  const callers = new Map<Node, ReadonlySet<string>>();
  for (const element of Array.from(document.querySelectorAll(`[${PATH_ATTR}]`))) {
    const holder = element.parentNode;
    if (holder === null) {
      continue;
    }
    for (const nodePath of writtenPaths(element)) {
      const runs = regions.get(nodePath);
      if (runs === undefined || hollowPaths.has(nodePath)) {
        continue;
      }
      const reach = reaches.get(nodePath) ?? markedReach(runs);
      reaches.set(nodePath, reach);
      const key = copyCallerKey(element, nodePath, callerNamespaces(holder, callers));
      if (insideHeld(element, reach.held) || reach.around.has(element)) {
        reach.keys.add(key);
      } else {
        reach.strays.push({ element, key });
      }
    }
  }
  for (const [nodePath, reach] of reaches) {
    // With nothing to compare against, a tagged element outside the runs stays a piece of the marked node.
    const separate = reach.keys.size === 0 ? [] : reach.strays.filter((stray) => !reach.keys.has(stray.key));
    if (separate.length > 0) {
      addLostCopies(nodePath, separate);
    }
  }
};

// One run per lost copy (a holder and its callers' names), among the marked ones in document order.
function addLostCopies(nodePath: string, strays: MarkedReach['strays']): void {
  const holders = new Map<Node, number>();
  const copies = new Map<string, Element[]>();
  for (const { element, key } of strays) {
    const holder = element.parentNode ?? element;
    const holderIndex = holders.get(holder) ?? holders.size;
    holders.set(holder, holderIndex);
    const copy = `${holderIndex} ${key}`;
    const elements = copies.get(copy) ?? [];
    copies.set(copy, elements);
    if (!elements.some((outer) => outer.contains(element))) {
      elements.push(element);
    }
  }
  const added = Array.from(copies.values(), hollowRunSpan);
  for (const run of added) {
    lostRuns.add(run);
  }
  const all = [...(regions.get(nodePath) ?? []), ...added].sort(compareRuns);
  assert(all.length > added.length, 'addLostCopies: the marked copies stay');
  regions.set(nodePath, all);
}

function compareRuns(left: readonly Node[], right: readonly Node[]): number {
  const [first] = left;
  const [second] = right;
  if (first === undefined || second === undefined) {
    return 0;
  }
  const following = (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  return following ? -1 : 1;
}

export { parentPath } from './framePaths';

// Runs that have left the document go first. A patched page collects
// again, and what it collected last time is either the same nodes (the
// patch morphed them in place) or nodes that are gone — never a second
// copy of the node, however many times the page is edited.
const pruneRegions = () => {
  for (const [nodePath, runs] of regions) {
    const live = runs.filter(isLive);
    if (live.length) {
      regions.set(nodePath, live);
    } else {
      regions.delete(nodePath);
    }
  }
};

// One pass in document order over both marker forms — the deeper path has
// to be seen last so that it wins the tag on an element they share.
// Walked by hand rather than with a TreeWalker: this runs in the preload's
// isolated world, and depending on nothing but firstChild/nextSibling
// keeps it working whatever that world does or doesn't expose. It is also
// the only thing standing between the page and no outlines at all —
// startOutlines gives up entirely when nothing is recorded.
const findMarkers = (): { starts: Node[]; markers: Node[]; iterations: Comment[] } => {
  const starts: Node[] = [];
  const markers: Node[] = [];
  const iterations: Comment[] = [];
  const visit = (parent: Node, depth: number) => {
    if (depth > PRELOAD_LIMITS.domDepthMax) {
      return;
    }
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      const isStart = markerPath(node, 's') !== undefined;
      if (isStart) {
        starts.push(node);
      }
      if (isStart || markerPath(node, 'e') !== undefined) {
        markers.push(node);
      }
      if (isComment(node) && isIterationData(node.data)) {
        iterations.push(node);
      }
      if (isElement(node)) {
        visit(node, depth + 1);
      }
    }
  };
  visit(document, 0);
  return { starts, markers, iterations };
};

// The run a start marker opens, tagging each element in it with the path.
//
// The run ends at the matching close marker, and a run with no close
// marker among its siblings is EMPTY — never "everything after it".
// Both markers are written as siblings around the node, so a start
// whose end isn't there has lost it, and the honest reading of that is
// that the region holds nothing. Swallowing instead put the following
// element inside the region, which then answered for clicks on it: the
// docs footer reported a comment when its fine print was clicked.
const runAfter = (start: Node, nodePath: string): Node[] => {
  let end: Node | undefined = undefined;
  for (let node = start.nextSibling; node; node = node.nextSibling) {
    if (markerPath(node, 'e') === nodePath) {
      end = node;
      break;
    }
  }
  const run: Node[] = [];
  for (let node = start.nextSibling; node && node !== end; node = node.nextSibling) {
    if (!end) {
      break;
    }
    run.push(node);
    // A chunk group's run contains its members, which are marked too —
    // document order puts the deeper path last, so it wins the tag.
    if (isElement(node) && node.tagName !== 'TEMPLATE') {
      addPath(node, nodePath);
    }
  }
  return run;
};

// The same place, collected again in one pass: it replaces itself.
// Appending would make one node look like many — the same box drawn over
// and over (and the overlays are translucent, so a node hovered after
// fourteen edits was painted fourteen times, an opaque wash over the
// page), and every count of "which copy" off by however many edits had
// been made.
// Which run holds each node of a path's runs, so that finding the run a new one
// replaces costs the new run's length, not a scan of every run recorded so far (a
// loop of a few hundred thousand copies records that many runs under one path).
const runOwners = new WeakMap<Node[][], Map<Node, number>>();

const recordRun = (fresh: Map<string, Node[][]>, nodePath: string, run: Node[]) => {
  const runs = fresh.get(nodePath) ?? [];
  if (!fresh.has(nodePath)) {
    fresh.set(nodePath, runs);
  }
  let owners = runOwners.get(runs);
  if (owners === undefined) {
    owners = new Map<Node, number>();
    runOwners.set(runs, owners);
  }
  let again = -1;
  for (const node of run) {
    const owner = owners.get(node);
    if (owner !== undefined && (again < 0 || owner < again)) {
      again = owner;
    }
  }
  let index = again;
  if (again >= 0) {
    for (const node of runs[again] ?? []) {
      if (owners.get(node) === again) {
        owners.delete(node);
      }
    }
    runs[again] = run;
  } else {
    index = runs.length;
    runs.push(run);
  }
  for (const node of run) {
    owners.set(node, index);
  }
  if (run.length > 0) {
    assert(runs[index] === run, 'recordRun: a collected run is recorded for its path');
  }
};

// A path this pass found markers for is exactly the runs it found: what an
// earlier pass recorded for it is dropped, not merged in. Merging assumed a
// patch either morphs a node in place as the same place or takes it away,
// but a patch reuses nodes by position. Moving two cards into a loop, or
// taking them out again, turned cards into copies of other loop children;
// the old runs stayed live and kept their paths, and the loop's second
// child answered with the "43%" card, a copy of the FIRST child.
//
// A path with no markers this pass keeps its live runs (pruneRegions): a
// page script may have moved its nodes where the anchor sync could not put
// markers back, and an old run is still the best answer for those. Not a
// run whose nodes this pass placed somewhere else, though: those nodes now
// stand for another place, and the path they were is gone from the page.
// Its narrowed node set goes into `collected`, so the tags it put on them
// come off too (untagStale).
const replaceRuns = (fresh: ReadonlyMap<string, Node[][]>, collected: Map<string, Set<Node>>) => {
  const claimed = new Set<Node>();
  for (const nodes of collected.values()) {
    for (const node of nodes) {
      claimed.add(node);
    }
  }
  for (const [nodePath, runs] of regions) {
    if (fresh.has(nodePath)) {
      continue;
    }
    const kept = runs.filter((run) => !run.some((node) => claimed.has(node)));
    if (kept.length === runs.length) {
      continue;
    }
    if (kept.length > 0) {
      regions.set(nodePath, kept);
    } else {
      regions.delete(nodePath);
    }
    collected.set(nodePath, new Set(kept.flat()));
  }
  for (const [nodePath, runs] of fresh) {
    regions.set(nodePath, runs);
  }
  for (const [nodePath, runs] of fresh) {
    assert(regions.get(nodePath) === runs, 'replaceRuns: a path collected this pass holds only this pass runs');
  }
  for (const runs of regions.values()) {
    assert(runs.length > 0, 'replaceRuns: a recorded path has at least one run');
  }
};

// A tag WE added is only good while the region still holds the element. They
// used to accumulate and never come off, so one bad pass — a marker briefly
// out of place — left an element permanently answering to a path it wasn't
// in.
//
// The tags the markup came with are not ours to withdraw, and taking them
// meant a click landing nowhere. Five buttons on a page all carry
// `Button.astro|0.0.0` — the component's own root, the same path in every
// instance — and only the ones a marker pair happened to wrap counted as
// collected, so the rest lost the tag. Open Button.astro, click one of
// those, and the canvas could not place the click at all: no path in the
// open file, but something under the pointer, which reads as "looked away"
// and closed the component you were editing.
const untagStale = (collected: Map<string, Set<Node>>) => {
  for (const element of Array.from(document.querySelectorAll(`[${PATH_ATTR}]`))) {
    const mine = ourTags.get(element);
    const kept = pathsOf(element).filter((nodePath) => !mine?.has(nodePath) || !collected.has(nodePath) || (collected.get(nodePath)?.has(element) ?? false));
    if (kept.length === pathsOf(element).length) {
      continue;
    }
    for (const nodePath of pathsOf(element)) {
      if (!kept.includes(nodePath)) {
        mine?.delete(nodePath);
      }
    }
    if (kept.length) {
      element.setAttribute(PATH_ATTR, kept.join(' '));
    } else {
      element.removeAttribute(PATH_ATTR);
    }
  }
};

// Grows `acc` (a left/top/right/bottom box, or undefined) by one node's box.
// `depth` counts the `display: contents` elements descended through.
export const addNode = (acc: Box | undefined, node: Node, depth = 0): Box | undefined => {
  if (!node.isConnected) {
    return acc;
  }
  if (depth > PRELOAD_LIMITS.domDepthMax) {
    return acc;
  }
  let rect: DOMRect | undefined = undefined;
  if (isElement(node)) {
    if (node.tagName === 'TEMPLATE') {
      return acc;
    }
    rect = node.getBoundingClientRect();
    // `display: contents` generates no box of its own, so the element
    // measures zero however big its content is. Astro sets it on
    // <astro-island>/<astro-slot>, which is every client: component — they
    // selected fine (hover walks the DOM) but drew no outline. Fall back to
    // the children, which do generate boxes.
    if (rect.width === 0 && rect.height === 0) {
      let grown = acc;
      for (const child of Array.from(node.childNodes)) {
        grown = addNode(grown, child, depth + 1);
      }
      return grown;
    }
  } else if (isComment(node)) {
    return acc; // a marker still sitting in a recorded run — no box to add
  } else if (isText(node) && node.textContent.trim()) {
    const range = document.createRange();
    range.selectNode(node);
    rect = range.getBoundingClientRect();
  }
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    return acc;
  }
  if (!acc) {
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  }
  return {
    left: Math.min(acc.left, rect.left),
    top: Math.min(acc.top, rect.top),
    right: Math.max(acc.right, rect.right),
    bottom: Math.max(acc.bottom, rect.bottom),
  };
};

export const toRect = (box: Box): Rect => ({
  x: box.left,
  y: box.top,
  w: box.right - box.left,
  h: box.bottom - box.top,
});

// The tagged elements that are really PLACES, each with its box.
//
// No marker pair — a slotted element, or a word inside an inline run, carries
// its path as an attribute instead: a marker beside either would land in the
// wrong slot or add a space between words. Inside a loop that means one
// tagged element per item, and they are the occurrences of that node.
//
// One list, read by the boxes AND by the click that picks one of them, so
// "the second copy" means the same thing to both. It didn't: the outlines
// counted tagged elements and the click counted marker runs, of which a
// tagged node has none — so clicking the second link in a list reported
// occurrence 0 and the first one lit up.
export const taggedPlaces = (nodePath: string): TaggedPlace[] => placesOf(elementsWithPath(nodePath));

/** The places of elements already found for a path (elementsWithPath), for a caller that needs the elements too. */
export const placesOf = (elements: readonly Element[]): TaggedPlace[] => {
  const out: TaggedPlace[] = [];
  for (const element of elements) {
    const acc = addNode(undefined, element);
    if (acc) {
      out.push({ el: element, rect: toRect(acc) });
    }
  }
  // A line splitter leaves hollow copies of an element behind; they are not
  // places, and counting them would shift every occurrence after them.
  const real = out.filter((place) => place.rect.w > 0 && place.rect.h > 0);
  return real.length ? real : out;
};

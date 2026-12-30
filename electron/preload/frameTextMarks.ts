// Text a page hands to a component instance — its slot content, or one of its
// props — marked on the canvas with a dashed outline while that instance is
// selected, so it reads as editable before anything is clicked. A double
// click types in it (frameText.ts).
//
// An instance in a loop renders once per item and every copy has the same path,
// so the selection also names its copy, the number the solid selection outline
// is drawn on: only that copy's words are marked (copyNodesOf).
//
// Under the pointer it behaves like an element: the app draws its hover
// outline, and once clicked its selection outline, with the instance's own
// outline stepping back to a parent's (PreviewOverlays.tsx). The text has no
// page node for the app to measure — a component may even strip the markers
// around it — so this reports the hovered and picked boxes itself
// (`avb:text-marks`). The dashed marks at rest are drawn here, in the page, so
// they sit on the element exactly and move with it; they take no clicks, step
// aside for the text being typed in, and are hidden whenever the canvas is
// not selecting.
//
// Prop text with no string to write to (a computed value, one other loop items
// share) is selected the same way: being read only decides what a double click
// does, never whether the words can be clicked.

import type { CanvasTextBlocked, CanvasTextCatalog, CanvasTextTarget } from '../../shared/properties/canvasText';
import { assert } from '../../shared/core/assert';
import { ownershipOf, type Ownership } from '../../shared/properties/outlineOwnership';
import { isEditableThroughProps, textReach } from '../../shared/properties/closedComponentReach';
import { copyNodesOf, elementsWithPath, pathsOf, runsOf } from './frameRegions';
import { inlineTextRuns } from './inlineText';
import { ownClasses } from './frameMeasure';
import { elementsAt, inCopy, matchCanvasText } from './frameTextMatch';
import { pointOnWords } from './frameTextSelection';
import {
  NO_PICK,
  isPickedWords,
  keyOf,
  pickAfterClick,
  pickAfterRedraw,
  preferredWords,
  sameKey,
  scopeOf,
  type PickState,
  type RefusedWords,
  type TextMatchAt,
  type Words,
  type WordsPick,
} from './frameTextPick';

// Matches made at most per question; a page with more marked text marks the first ones.
const MATCHES_MAX = 200;
const OWN_TEXT_NODES_MAX = 64;

interface MarkSource {
  readonly catalog: () => CanvasTextCatalog | undefined;
  readonly editing: () => string | undefined;
  /** The element of the text being typed in: its words no longer match the catalog's. */
  readonly editingElement: () => Element | undefined;
  readonly focus: () => ReadonlySet<string>;
  /** The selected copy of the focused node, numbered as its outline is; undefined means every copy. */
  readonly focusCopy: () => number | undefined;
  readonly visible: () => boolean;
  readonly post: (message: unknown) => void;
}

export function installTextMarks(source: MarkSource): () => void {
  const layer = document.createElement('div');
  layer.setAttribute('data-avb-text-marks', '');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;contain:strict;';
  let frame = 0;
  let pointer: { readonly x: number; readonly y: number } | undefined;
  // A button held while the pointer moves is a drag or a resize in flight: nothing is hovered until it ends. (The interaction
  // module's own drag flag stays set after a click's pointer has moved on, so it cannot say whether a drag is going on now.)
  let held = false;
  // The picked words. Only frameTextPick.ts decides what this becomes.
  let pick: PickState = NO_PICK;
  let reported = '';
  const draw = () => {
    frame = 0;
    const shown = markedNow(source);
    // The text being typed in is the picked one for as long as the editor is
    // open: the app draws it and its parent in their editing look.
    const editing = source.editing();
    const typing = shown.find(({ target }) => sameKey(target.key, editing));
    // Prop text printed from data (a loop item's title) is marked like any prop text, though it is read only.
    const readOnly = refusedNow(source);
    const redrawn = pickAfterRedraw(pick, {
      typing,
      keptAmongMarked: (picked) => keptPick([...shown, ...readOnly], picked),
      // Words clicked in a copy that is not the selection yet: shown as picked there, never in the copy still marked.
      clickedAnywhere: (picked) => wordsClicked(source.catalog(), picked),
      selectsElsewhere: (scope) => source.focus().size > 0 && !source.focus().has(scope),
      selectsCopy: (scope, element) => isSelected(source, scope, element),
    });
    pick = redrawn.state;
    const kept = redrawn.drawn;
    const at = held ? undefined : pointer;
    // The selected instance's marked words first; otherwise any prop or slot text under the pointer that answers a hover.
    const marked = at ? markedUnder(shown, at) : undefined;
    const hover = marked ?? (at ? reachedUnder(source, at, answersHover(source)) : undefined);
    // Words a closed component writes itself (no prop or slot of the instance reaches them) get nothing: the pointer on them
    // is the component's own hover (closedComponentReach.ts).
    const refused = at && hover === undefined ? refusedAt(source, at) : undefined;
    if (!layer.isConnected) {
      document.documentElement.appendChild(layer);
    }
    layer.replaceChildren(
      ...[...shown, ...readOnly]
        .filter((words) => !sameWords(words, hover) && !sameWords(words, refused) && !sameWords(words, kept))
        .map((words) => dashedMark(boxOf(words))),
    );
    // The words under the pointer are reported whether or not their instance is selected: a dashed mark turns solid and named,
    // and prop or slot text inside an unselected instance draws its own hover outline and tag, so the element a single click
    // picks is the one that lights up (docs/canvas-closed-component-text.md). The instance around them takes the faint field look.
    // The one exception is another copy of the selected instance (`answersHover`): the pointer there is that copy's own hover.
    const message = { type: 'avb:text-marks', hover: report(refused ?? hover), picked: report(kept) };
    const text = JSON.stringify(message);
    if (text !== reported) {
      reported = text;
      source.post(message);
    }
  };
  const schedule = () => {
    if (!frame) {
      frame = requestAnimationFrame(draw);
    }
  };
  window.addEventListener('pointermove', (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    held = event.buttons !== 0;
    schedule();
  });
  // The release ends it: a press that drifted a pixel or two would otherwise stay "held" until the pointer moved again,
  // with the words under it drawn as if the pointer had left them.
  window.addEventListener('pointerup', () => {
    held = false;
    schedule();
  });
  // The preload installs this before the page has a root element, so leaving
  // the page is heard on the window: a pointer out with nowhere to go.
  window.addEventListener('pointerout', (event) => {
    if (event.relatedTarget === null) {
      pointer = undefined;
      schedule();
    }
  });
  window.addEventListener(
    'click',
    (event) => {
      const hit = wordsToPick(source, { x: event.clientX, y: event.clientY });
      pick = pickAfterClick(hit, (scope, element) => isSelected(source, scope, element));
      schedule();
    },
    true,
  );
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  document.addEventListener('avb:morphed', schedule);
  return schedule;
}

// The marked text of the selected instance, one match per element.
function markedNow(source: MarkSource): TextMatchAt[] {
  const focus = source.focus();
  if (!source.visible()) {
    return [];
  }
  // Typing changes the words, so the text being edited is found by the editor's
  // own element rather than by matching what the catalog says it reads.
  const editing = source.editing();
  const element = source.editingElement();
  const typed = source.catalog()?.targets.find((target) => sameKey(target.key, editing));
  // Whether its instance is the selection yet or not (the app's selection can arrive after the editor opens), the words being typed in are picked.
  const typing = typed && element ? [{ kind: 'text' as const, target: typed, element, nodes: [] }] : [];
  const others = matchesWhere(source.catalog(), (target) => marked(target, focus) && !sameKey(target.key, editing), selectedCopy(source));
  // Text whose element is the instance's own root — a Heading's words in its
  // <h2> — is the selection itself, not something inside it: no second
  // outline or tag is drawn over the selection's. A root that frames its words
  // (a Button's `<a>` with padding around its slot) is not its words: they get
  // their own outline, hugging them.
  return [...typing, ...others].filter((match) => !isInstanceRoot(match.element, match.target.scope) || drawnAsRun(match));
}

// Whether an element lies in the selected copy of the focused instance `scope`. Each path's copy is looked up once per use.
function selectedCopy(source: MarkSource): (element: Element, scope: string | undefined) => boolean {
  const copies = new Map<string, readonly Node[] | undefined>();
  return (element, scope) => {
    if (scope === undefined) {
      return true;
    }
    if (!copies.has(scope)) {
      copies.set(scope, copyNodesOf(scope, source.focusCopy()));
    }
    const nodes = copies.get(scope);
    return nodes === undefined || nodes.some((node) => node === element || node.contains(element));
  };
}

function isSelected(source: MarkSource, scope: string, element: Element): boolean {
  return source.focus().has(scope) && selectedCopy(source)(element, scope);
}

// The marked words under the pointer, the ones preferredWords names where several hold it.
function markedUnder(shown: readonly TextMatchAt[], at: { readonly x: number; readonly y: number }): TextMatchAt | undefined {
  const top = elementsAt(at.x, at.y)[0];
  let best: TextMatchAt | undefined;
  for (const match of shown) {
    if (drawnUnder(match, at, top) && reachable(match, at)) {
      best = preferredWords(best, match, top);
    }
  }
  return best;
}

// Whether the words are drawn at a point: inside their box, or on a line of their characters that runs outside it. A
// tight line height or a fixed height lets words spill past their element's box, and what a person sees is the words.
function drawnUnder(match: TextMatchAt, at: { readonly x: number; readonly y: number }, top: Element | undefined): boolean {
  return holds(wordsBox(match), at) || spilledUnder(match.element, match.nodes, at, top);
}

// A line past the box counts only where the browser itself hits the words' element there: lines that are clipped away
// still have boxes, and nobody can see or click them.
function spilledUnder(element: Element, nodes: readonly Text[], at: { readonly x: number; readonly y: number }, top: Element | undefined): boolean {
  return top !== undefined && element.contains(top) && pointOnWords(nodes, at.x, at.y);
}

// The words a single click picks: the selected instance's marked ones, else any editable prop text under the pointer, else
// read-only prop text. Read-only words that are their instance's own root are the instance itself, as editable ones are.
function wordsToPick(source: MarkSource, at: { readonly x: number; readonly y: number }): Words | undefined {
  const editable = markedUnder(markedNow(source), at) ?? reachedUnder(source, at);
  if (editable !== undefined) {
    return editable;
  }
  // Every copy answers a click, which moves the selection there: not the hover's rule of the selected copy only.
  const catalog = source.visible() ? source.catalog() : undefined;
  const readOnly = catalog === undefined ? undefined : refusedUnder(catalog, at);
  return readOnly === undefined || isInstanceRoot(readOnly.element, readOnly.scope) ? undefined : readOnly;
}

// The picked words among the marked ones: the element clicked, else (a patch replaced it) the first that reads the same text.
function keptPick(shown: readonly Words[], picked: WordsPick): Words | undefined {
  const same = shown.filter((words) => isPickedWords(words, picked));
  // A prop printed as HTML (`set:html={title}` with `<br>`s and an `<em>`) is one target per text node (`#0`, `#1`, ...), and
  // its element is marked once, by its first segment: the segment clicked before the selection arrived is that same element,
  // so it stays picked as it.
  const kept = same.find(({ element }) => element === picked.element) ?? same[0] ?? sameElementSegment(shown, picked);
  if (kept?.kind === 'refused' && isInstanceRoot(kept.element, kept.scope)) {
    return undefined;
  }
  return kept;
}

function sameElementSegment(shown: readonly Words[], picked: WordsPick): Words | undefined {
  const found = shown.find((words) => words.kind === picked.kind && words.element === picked.element && segmentBase(keyOf(words)) === segmentBase(picked.key));
  assert(found === undefined || found.element === picked.element, 'A segment kept is on the element clicked');
  return found;
}

// A key without its HTML segment (`...|0.0.0#2` names the third text node of the element at `...|0.0.0`).
function segmentBase(key: string): string {
  return key.replace(/#\d+$/, '');
}

function wordsClicked(catalog: CanvasTextCatalog | undefined, clicked: WordsPick): Words | undefined {
  if (clicked.kind === 'text') {
    return matchesWhere(
      catalog,
      (target) => sameKey(target.key, clicked.key),
      (element) => element === clicked.element,
    )[0];
  }
  const entry = catalog?.blocked?.find((blocked) => sameKey(blocked.key, clicked.key));
  const printed = entry !== undefined && blockedElements(entry, (element) => element === clicked.element).length > 0;
  return printed ? refusedWords(entry, clicked.element) : undefined;
}

function sameWords(words: Words, other: Words | undefined): boolean {
  return other !== undefined && other.element === words.element && other.kind === words.kind;
}

function refusedWords(entry: CanvasTextBlocked, element: Element): RefusedWords {
  return { kind: 'refused', key: entry.key, scope: entry.scope, element };
}

// Whether the pointer's real target (the browser's own hit test, which knows z-index, stacking, pointer-events, clipping and
// transforms) delivers to these words: the topmost element at the point is the words' element or inside it, or it lies inside the
// words' own instance (a stretched link laid over a card's words). Words a sibling covers, or that take no pointer, are not hovered.
function reachable(words: Words, at: { readonly x: number; readonly y: number }): boolean {
  // An engine with no hit test (a test DOM) cannot say what covers what, so nothing is covered.
  if (typeof document.elementsFromPoint !== 'function' && typeof document.elementFromPoint !== 'function') {
    return true;
  }
  const top = elementsAt(at.x, at.y)[0];
  if (top === undefined) {
    return false;
  }
  if (words.element.contains(top)) {
    return true;
  }
  const scope = scopeOf(words);
  return scope !== undefined && insideScope(top, scope);
}

// Whether an element's words answer a hover. While their instance is selected only the selected copy is marked, so only that
// copy's text does: the dash is drawn there alone, and a solid outline on another copy would name text that shows no mark. An
// unselected instance has no selected copy, so every copy answers. One rule for editable and read-only words: when each lookup
// decided for itself, the editable ones lost it.
function answersHover(source: MarkSource): (element: Element, scope: string | undefined) => boolean {
  const inSelectedCopy = selectedCopy(source);
  const focus = source.focus();
  return (element, scope) => scope === undefined || !focus.has(scope) || inSelectedCopy(element, scope);
}

// Prop or slot text under a point (a prop's words, or the words the page writes inside the instance), whether or not its instance is
// selected, among the elements `accept` allows: a click takes every copy, a hover the ones `answersHover` names. Only targets whose
// instance and element are on the pointer's own ancestor chain are matched, so a catalog of thousands costs a set lookup each and a
// match for the few that are near the pointer.
function reachedUnder(
  source: MarkSource,
  at: { readonly x: number; readonly y: number },
  accept: (element: Element, scope: string | undefined) => boolean = () => true,
): TextMatchAt | undefined {
  const catalog = source.catalog();
  if (!catalog || !source.visible()) {
    return undefined;
  }
  const ancestors = ancestorPaths(at);
  if (ancestors.size === 0) {
    return undefined;
  }
  const top = elementsAt(at.x, at.y)[0];
  let best: TextMatchAt | undefined;
  for (const target of catalog.targets) {
    if (target.from === undefined || target.scope === undefined || !ancestors.has(target.scope) || !ancestors.has(target.parent)) {
      continue;
    }
    if (!isEditableThroughProps(textReach({ loaded: true, covering: target }))) {
      continue;
    }
    for (const match of matchesWhere(catalog, (candidate) => candidate === target, accept)) {
      // Words held by an element that carries the instance's own path are the component itself (its hover is the hover),
      // unless that element is the instance's root and frames them: a Button's `<a><slot /></a>` with padding around the words.
      if (pathsOf(match.element).includes(target.scope) && !drawnAsRun(match)) {
        continue;
      }
      if (!drawnUnder(match, at, top) || !reachable(match, at)) {
        continue;
      }
      best = preferredWords(best, match, top);
    }
  }
  return best;
}

// Text a prop of the instance prints from code that leads to no one string (`body={entry.body}` printed as HTML): a prop
// decides it, so it is hovered, named and picked like any prop text, and its double click says where to edit it. Words no prop
// reaches are not looked for here or anywhere: the component writes them itself, and the canvas offers nothing for them.
function refusedAt(source: MarkSource, at: { readonly x: number; readonly y: number }): RefusedWords | undefined {
  const catalog = source.catalog();
  if (!catalog || !source.visible()) {
    return undefined;
  }
  return refusedUnder(catalog, at, answersHover(source));
}

// The read-only prop text drawn under a point, among the elements `accept` allows. Of nested words the innermost is named,
// and words something else covers are not under the pointer. Exported for the double click's refusal (frameText.ts).
export function refusedUnder(
  catalog: CanvasTextCatalog,
  at: { readonly x: number; readonly y: number },
  accept: (element: Element, scope: string | undefined) => boolean = () => true,
): RefusedWords | undefined {
  assert(isEditableThroughProps(textReach({ loaded: true, covering: { from: 'prop' } })), 'Text a prop prints is the instance’s to change');
  const top = elementsAt(at.x, at.y)[0];
  let best: RefusedWords | undefined;
  for (const entry of (catalog.blocked ?? []).filter(isPropBlocked)) {
    for (const element of blockedElements(entry, (candidate) => accept(candidate, entry.scope))) {
      const words = refusedWords(entry, element);
      const drawn = holds(element.getBoundingClientRect(), at) || spilledUnder(element, ownText(element), at, top);
      if (drawn && reachable(words, at)) {
        best = preferredWords(best, words, top);
      }
    }
  }
  return best;
}

function isPropBlocked(entry: CanvasTextBlocked): boolean {
  return /(^|:)prop:/.test(entry.key);
}

// The elements that print a blocked text, one per copy of its instance: found by the source path of the words, since the words
// themselves are unknown (data) or differ per copy (a loop).
function blockedElements(entry: CanvasTextBlocked, accept: (element: Element) => boolean = () => true): Element[] {
  const found: Element[] = [];
  const runs = [...(runsOf(entry.path) ?? []), ...inlineTextRuns(entry.path)];
  // Bounded by the page's own copies; the marks kept stop at their bound, counted after `accept`, so a late copy of a long loop is found.
  for (const run of runs) {
    if (found.length >= MATCHES_MAX) {
      break;
    }
    const element = run[0]?.parentElement;
    if (
      element &&
      accept(element) &&
      inCopy(entry.copy, element) &&
      element.getBoundingClientRect().width > 0 &&
      run.every((node) => node.parentElement === element) &&
      (entry.scope === undefined || insideScope(element, entry.scope)) &&
      !found.includes(element)
    ) {
      found.push(element);
    }
  }
  if (found.length === 0) {
    found.push(...elementsNamed(entry, accept));
  }
  assert(found.length <= MATCHES_MAX, 'Blocked marks stay within their bound');
  return found;
}

// A text worked out from a prop (a heading split into words, a loop over them) has no one run of its own: the element its path
// names is what shows it. The outermost element carrying the path in each copy; one nested in another is the same text.
function elementsNamed(entry: CanvasTextBlocked, accept: (element: Element) => boolean): Element[] {
  const named = elementsWithPath(entry.path).filter(
    (element) =>
      accept(element) &&
      inCopy(entry.copy, element) &&
      element.getBoundingClientRect().width > 0 &&
      (entry.scope === undefined || insideScope(element, entry.scope)),
  );
  const outermost = named.filter((element) => !named.some((other) => other !== element && other.contains(element)));
  assert(outermost.length <= named.length, 'elementsNamed: the outermost are among the named');
  return outermost.slice(0, MATCHES_MAX);
}

// The selected instance's read-only prop text, in the selected copy of it.
function refusedNow(source: MarkSource): RefusedWords[] {
  const catalog = source.catalog();
  if (!catalog?.blocked || !source.visible()) {
    return [];
  }
  const focus = source.focus();
  const inSelectedCopy = selectedCopy(source);
  const found: RefusedWords[] = [];
  for (const entry of catalog.blocked.filter(isPropBlocked)) {
    if (entry.scope === undefined || !focus.has(entry.scope)) {
      continue;
    }
    const scope = entry.scope;
    for (const element of blockedElements(entry, (candidate) => inSelectedCopy(candidate, scope))) {
      if (found.length < MATCHES_MAX) {
        found.push(refusedWords(entry, element));
      }
    }
  }
  return found;
}

// The paths of the element under a point and of everything around it.
function ancestorPaths(at: { readonly x: number; readonly y: number }): Set<string> {
  const paths = new Set<string>();
  for (const start of elementsAt(at.x, at.y)) {
    let element: Element | undefined = start;
    for (let depth = 0; element && depth < 64; depth++) {
      for (const path of pathsOf(element)) {
        paths.add(path);
      }
      element = element.parentElement ?? undefined;
    }
  }
  return paths;
}

// The text an element holds itself, a bounded number of nodes: the characters of read-only words.
function ownText(element: Element): readonly Text[] {
  return Array.from(element.childNodes)
    .slice(0, OWN_TEXT_NODES_MAX)
    .filter((node): node is Text => node instanceof Text);
}

// Whether an element is the instance's own root, the outermost element carrying its path. The path can also sit on an element
// inside it (a Card's stretched link carries the Card's path), and words in that element are still words inside the instance.
function isInstanceRoot(element: Element, scope: string | undefined): boolean {
  if (scope === undefined || !pathsOf(element).includes(scope)) {
    return false;
  }
  let ancestor = element.parentElement;
  for (let depth = 0; ancestor && depth < 64; depth++) {
    if (pathsOf(ancestor).includes(scope)) {
      return false;
    }
    ancestor = ancestor.parentElement;
  }
  return true;
}

function dashedMark(box: DOMRect): HTMLElement {
  const mark = document.createElement('div');
  mark.style.cssText =
    `position:absolute;left:${box.left}px;top:${box.top}px;` +
    `width:${box.width}px;height:${box.height}px;` +
    'border:1px dashed #30c158;border-radius:2px;box-sizing:border-box;';
  return mark;
}

// A hovered or picked text as the app draws it: its element's box, named for
// the component whose root it is, or else for its class or tag.
function report(words: Words | undefined) {
  if (!words) {
    return undefined;
  }
  const box = boxOf(words);
  // `scope` names the page instance the words belong to, so the app can draw that instance (and no other) as their owner.
  const scope = scopeOf(words);
  return {
    x: box.left,
    y: box.top,
    w: box.width,
    h: box.height,
    ...labelOf(words.element),
    ...(scope === undefined ? {} : { scope }),
    // The prop the words print, so the app can show its field when they are picked.
    ...propField(keyOf(words)),
    // Prop text with no string to write is the component's own. The app's parser requires an owner on every mark.
    ...(words.kind === 'refused' ? { kind: 'refused', owner: 'component' } : { owner: ownerOfWords(words) }),
  };
}

// The prop a catalog key names: `prop:<instance>:<name>:<path>`, after any content-scan prefix (`cms:1:`).
const PROP_KEY = /(?:^|:)prop:[^:]+:([A-Za-z_$][\w$-]{0,127}):/;
function propField(key: string): { readonly prop?: string } {
  const name = PROP_KEY.exec(key)?.[1];
  return name === undefined ? {} : { prop: name };
}

function boxOf(words: Words): DOMRect {
  return words.kind === 'text' ? wordsBox(words) : words.element.getBoundingClientRect();
}

function labelOf(element: Element): { readonly label: string; readonly kind: string } {
  // An element tagged from two files is a component's root, rendered by that
  // component and placed by the file that uses it: `Heading.astro|0` and
  // `Slider.astro|0.1` on one <h2>. The component's own is the file whose path
  // is a root (`|0`, no dots after the bar). A plain element a component's
  // template wrote deeper (`HomeHero.astro|0.2`) is no component's root, even
  // when another file tags it too: it is named by its class or, with none, its tag.
  const paths = pathsOf(element).filter((path) => path.lastIndexOf('|') > 0);
  const files = new Set(paths.map((path) => path.slice(0, path.lastIndexOf('|'))));
  const rootPath = paths.find((path) => /^\d+$/.test(path.slice(path.lastIndexOf('|') + 1)));
  if (rootPath !== undefined && files.size > 1) {
    const owner = rootPath.slice(0, rootPath.lastIndexOf('|'));
    return { label: owner.slice(owner.lastIndexOf('/') + 1).replace(/\.astro$/, ''), kind: 'component' };
  }
  // A class keeps its dot, as the canvas tag and the navigator spell it.
  const firstClass = ownClasses(element).find((name) => !name.startsWith('astro-'));
  return { label: firstClass === undefined ? element.localName : `.${firstClass}`, kind: 'text' };
}

// Where each accepted target's text renders: the element holding it, found
// the way a double click on the words finds it, once per element.
function matchesWhere(
  catalog: CanvasTextCatalog | undefined,
  accept: (target: CanvasTextTarget) => boolean,
  within: (element: Element, scope: string | undefined) => boolean = () => true,
): TextMatchAt[] {
  const found: TextMatchAt[] = [];
  const seen = new Set<Element>();
  for (const target of catalog?.targets ?? []) {
    if (!accept(target)) {
      continue;
    }
    for (const parent of elementsWithPath(target.parent)) {
      if (found.length >= MATCHES_MAX) {
        return found;
      }
      if (!withinScope(parent, target)) {
        continue;
      }
      const match = matchCanvasText(target, wordsIn(parent, target) ?? parent);
      const element = match?.element;
      if (!element || seen.has(element) || !hasBox(element) || !within(element, target.scope)) {
        continue;
      }
      seen.add(element);
      found.push({ kind: 'text', target, element, nodes: match.nodes });
    }
  }
  assert(found.length <= MATCHES_MAX, 'Marked text stays within its bound');
  return found;
}

// The element directly holding a text node that reads the target's words.
function wordsIn(parent: Element, target: CanvasTextTarget): Element | undefined {
  const words = folded(target.value);
  const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  for (let count = 0; node && count < 2_000; count++) {
    if (folded(node.textContent ?? '') === words) {
      return node.parentElement ?? undefined;
    }
    node = walker.nextNode();
  }
  return undefined;
}

function folded(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// Whether words sit directly in their instance's root while that root draws a box around them (padding or a border on any
// side): a Button's `<a class="button"><slot /></a>`. The root is then more than its words, so the words are outlined on
// their own, hugging them, and the pointer on the padding is the component's own hover. A root with neither (a Heading's
// `<h2><slot /></h2>`) is its words: the component's hover is the hover, as before.
function framesWords(match: TextMatchAt): boolean {
  if (match.nodes.length === 0 || !isInstanceRoot(match.element, match.target.scope)) {
    return false;
  }
  assert(
    match.nodes.every((node) => match.element.contains(node)),
    'The words of a match lie inside its element',
  );
  // The element's own window computes its style: the frame's, never another document's.
  const view = match.element.ownerDocument.defaultView;
  if (view === null) {
    return false;
  }
  const style = view.getComputedStyle(match.element);
  return FRAME_SIDES.some((side) => cssLength(style.getPropertyValue(`padding-${side}`)) > 0 || cssLength(style.getPropertyValue(`border-${side}-width`)) > 0);
}

// Whether the words are outlined as a run of their own (the range of their text) rather than as their element: the words a page
// writes into a slot, wherever the component puts them (they are the page's, whatever element draws them), and words a root
// frames (`framesWords`). The element around them stays the component's, drawn by the instance's own outline.
function drawnAsRun(match: TextMatchAt): boolean {
  return match.nodes.length > 0 && (pageWrote(match) || framesWords(match));
}

// Whether the words are text nodes the page wrote into a slot, which the canvas can tell because the preview records the run of
// nodes each page text renders (`runsOf`). Words a component prints from a string (a Button's `set:html={content}`, a prop) have no
// recorded run: they are the component's own output, even when the page's slot is where the string came from.
function pageWrote(match: TextMatchAt): boolean {
  const first = match.nodes[0];
  if (match.target.from !== 'slot' || first === undefined) {
    return false;
  }
  return (runsOf(match.target.path) ?? []).some((run) => run.includes(first));
}

// Who owns what the outline is drawn around (shared/properties/outlineOwnership.ts): the text nodes a page wrote into a slot are the
// page's; any other words are owned as the element that draws them is, by its paths.
function ownerOfWords(match: TextMatchAt): Ownership {
  return pageWrote(match) ? 'slot' : ownershipOf(pathsOf(match.element));
}

const FRAME_SIDES = ['top', 'right', 'bottom', 'left'] as const;

// A computed length in pixels; anything unreadable (a test DOM computes no styles) is no length at all.
function cssLength(value: string): number {
  const pixels = Number.parseFloat(value);
  return Number.isFinite(pixels) ? pixels : 0;
}

// The box the words are drawn in. Words drawn as a run (drawnAsRun) are measured as the words themselves (their range's box),
// never their element's, so the outline hugs the text and not the whole component; any other words are their element's box.
function wordsBox(match: TextMatchAt): DOMRect {
  const first = match.nodes[0];
  const last = match.nodes.at(-1);
  if (first === undefined || last === undefined || !drawnAsRun(match)) {
    return match.element.getBoundingClientRect();
  }
  const range = document.createRange();
  range.setStartBefore(first);
  range.setEndAfter(last);
  const box = range.getBoundingClientRect();
  assert(Number.isFinite(box.width), 'The words have a measurable box');
  return box;
}

function hasBox(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

function holds(box: DOMRect, point: { readonly x: number; readonly y: number }): boolean {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

/** Whether a target is marked: slot or prop text of the selected instance. */
export function marked(target: CanvasTextTarget, focus: ReadonlySet<string>): boolean {
  if (target.from === undefined || target.scope === undefined) {
    return false;
  }
  return focus.has(target.scope);
}

/** Whether an element sits inside the page instance a target belongs to. */
export function withinScope(element: Element, target: CanvasTextTarget): boolean {
  return target.scope === undefined || insideScope(element, target.scope);
}

// A copy of the same component elsewhere on the page carries the same template paths but not this instance's path, so the
// ancestor chain is what tells whose words an element holds.
function insideScope(element: Element, scope: string): boolean {
  let ancestor: Element | undefined = element;
  for (let depth = 0; ancestor && depth < 64; depth++) {
    if (pathsOf(ancestor).includes(scope)) {
      return true;
    }
    ancestor = ancestor.parentElement ?? undefined;
  }
  return false;
}

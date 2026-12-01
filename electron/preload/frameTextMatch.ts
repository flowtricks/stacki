// A source text region is authoritative. A fallback may ignore animation wrappers,
// but never an authored child element, duplicate text, or changed rendered words.
import { CANVAS_TEXT_LIMIT, type CanvasTextCatalog, type CanvasTextCopy, type CanvasTextTarget } from '../../shared/properties/canvasText';
import { assert } from '../../shared/core/assert';
import { elementsWithPath, pathsOf, runsOf } from './frameRegions';
import { textEditorRoot } from './frameTextSelection';

export interface TextMatch {
  readonly nodes: readonly Text[];
  readonly element: Element;
}
/**
 * The elements at a point, the clicked one first: everything the browser's hit test stacks there, not only its topmost. A
 * component may lay an element over its whole box (a card whose link is stretched by a `::after`), so the topmost element is
 * the link and the words the pointer is on lie beneath it in the stack.
 */
export function elementsAt(x: number, y: number, first?: Element): Element[] {
  const found: Element[] = first === undefined ? [] : [first];
  const stack: readonly (Element | undefined)[] =
    typeof document.elementsFromPoint === 'function'
      ? document.elementsFromPoint(x, y)
      : typeof document.elementFromPoint === 'function'
        ? [document.elementFromPoint(x, y) ?? undefined]
        : [];
  for (const element of stack) {
    if (element !== undefined && !found.includes(element) && found.length < 24) {
      found.push(element);
    }
  }
  return found;
}

/**
 * Whether `element` lies in the loop copy `copy` names. The copies are the outermost elements carrying the loop's path, in
 * document order; an element outside every copy, or in another one, is not. A page that draws another number of copies than the
 * editor counted (one hidden by a condition) cannot be told by position, so every copy passes and the words decide, as for any
 * text without a position.
 */
export function inCopy(copy: CanvasTextCopy | undefined, element: Element): boolean {
  if (copy === undefined) {
    return true;
  }
  const carriers = elementsWithPath(copy.path).slice(0, 2_000);
  const roots = carriers.filter((carrier) => !carriers.some((other) => other !== carrier && other.contains(carrier)));
  roots.sort((left, right) => (left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  if (roots.length !== copy.of) {
    return true;
  }
  return roots.findIndex((root) => root.contains(element)) === copy.index;
}

export function matchCanvasText(target: CanvasTextTarget, clicked: Element): TextMatch | undefined {
  // Every element carrying the path around the click is on the click's own
  // ancestor chain, so they nest: a component that passes its slot on to a
  // wrapper (a Section's container) tags each level. The innermost one is the
  // closest the instance comes to the words.
  const parents = elementsWithPath(target.parent).filter((parent) => parent.contains(clicked));
  const parent = parents.find((outer) => parents.every((inner) => inner === outer || !outer.contains(inner)));
  if (!parent || (target.kind === 'element' && parent.localName !== target.tag) || !inCopy(target.copy, parent)) {
    return undefined;
  }
  let ancestor: Element | undefined = clicked;
  for (let depth = 0; ancestor && ancestor !== parent && depth < 32; depth++) {
    if (pathsOf(ancestor).some((path) => target.siblings.includes(path))) {
      return undefined;
    }
    ancestor = ancestor.parentElement ?? undefined;
  }
  if (target.segment !== undefined) {
    return segmentMatch(parent, target, target.segment);
  }
  const mapped = (runsOf(target.path) ?? []).filter((run) => run.length > 0 && run.every((node) => node.isConnected && parent.contains(node)));
  const exact = mapped.filter((run) => run.every((node) => node instanceof Text));
  if (exact.length === 1) {
    const nodes = exact[0]?.filter((node): node is Text => node instanceof Text) ?? [];
    if (sameText(nodes, target.value)) {
      return { nodes, element: parent };
    }
  }
  if (target.siblings.some((path) => elementsWithPath(path).filter((element) => parent.contains(element)).length !== 1)) {
    return undefined;
  }
  // The words are looked for from the clicked element outwards: a component
  // may render other text of its own beside the slot (a slider's cards beside
  // its heading), which would join the slot's words in one run if the search
  // started at the instance's outermost element.
  let scope: Element | undefined = clicked;
  for (let depth = 0; scope && depth < 32; depth++) {
    const matches = textGroups(scope, target).filter((nodes) => sameText(nodes, target.value));
    if (matches.length === 1 && matches[0]) {
      return { nodes: matches[0], element: scope };
    }
    if (scope === parent || matches.length > 1) {
      return undefined;
    }
    // A component's own element that does not hold the words is a part the
    // component drew itself (a button's arrow, a slider's card): the click
    // landed on it, not on the slot, so it never reaches out to the slot's
    // text beside it. That click opens the component instead.
    if (textBoundaryOf(scope, target) === 'component') {
      return undefined;
    }
    scope = scope.parentElement ?? undefined;
  }
  return undefined;
}

// The text node at a position inside HTML a prop rendered (`set:html`), which
// carries no canvas paths. It must still read what the prop says it reads.
//
// A component that prints that HTML on a line of its own (`<Fragment set:html={content} />` between its tags) leaves
// its template's whitespace in the same element: the canvas markers kept those apart as text nodes of their own, and
// stay apart once the markers are gone. The prop's positions then start after them, so each count of leading blank
// nodes is tried, the most first, down to none (HTML that itself begins with a blank run before a tag).
function segmentMatch(parent: Element, target: CanvasTextTarget, segment: number): TextMatch | undefined {
  const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  let leading = 0;
  let node = walker.nextNode();
  for (let index = 0; node && index < SEGMENT_NODES_MAX && texts.length <= segment + leading; index++) {
    if (node instanceof Text) {
      if (leading === texts.length && leading < PADDING_NODES_MAX && node.data.trim() === '') {
        leading++;
      }
      texts.push(node);
    }
    node = walker.nextNode();
  }
  assert(leading <= PADDING_NODES_MAX, 'The blank nodes skipped stay within their bound');
  for (let skipped = leading; skipped >= 0; skipped--) {
    const found = texts[segment + skipped];
    if (found !== undefined && sameText([found], target.value)) {
      return { nodes: [found], element: parent };
    }
  }
  return undefined;
}

const SEGMENT_NODES_MAX = 1_000;
const PADDING_NODES_MAX = 4;

// How an element inside the searched scope bears on the words looked for:
// `authored` — a child the caller wrote, or one that never holds slot text
// (a script, an unknown element of the page's own) — ends a run and is not
// entered; `component` — an element the component itself drew — ends a run
// but is entered, since it may wrap the slot; `transparent` — an untagged
// wrapper such as an animation's split spans — joins the runs either side.
type TextBoundary = 'authored' | 'component' | 'transparent';

function textGroups(parent: Element, target: CanvasTextTarget): Text[][] {
  const groups: Text[][] = [[]];
  // A component element's children are followed by a marker that starts a
  // new run once they are read, so its own words (a button's arrow) never
  // join the slot's words that sit beside it.
  const queue: (Node | 'break')[] = Array.from(parent.childNodes).reverse();
  let count = 0;
  while (queue.length > 0 && count++ < 1_000) {
    const node = queue.pop();
    if (node === 'break') {
      groups.push([]);
    } else if (node instanceof Text) {
      groups[groups.length - 1]?.push(node);
    } else if (node instanceof Element) {
      const boundary = textBoundaryOf(node, target);
      switch (boundary) {
        case 'authored':
          groups.push([]);
          break;
        case 'component':
          groups.push([]);
          queue.push('break', ...Array.from(node.childNodes).reverse());
          break;
        case 'transparent':
          queue.push(...Array.from(node.childNodes).reverse());
          break;
        default: {
          const exhaustive: never = boundary;
          return exhaustive;
        }
      }
    }
  }
  assert(count <= 1_001, 'The text run walk stays within its node bound');
  return queue.length ? [] : groups.filter((nodes) => nodes.length > 0);
}

function textBoundaryOf(element: Element, target: CanvasTextTarget): TextBoundary {
  const paths = pathsOf(element);
  const namespace = target.parent.slice(0, target.parent.lastIndexOf('|') + 1);
  // Component-owned wrappers are not authored children of the slot. Their own
  // namespace can be crossed, while every child authored by the caller stays protected.
  const authored = paths.some((path) => {
    if (path === target.parent || path === target.path) {
      return false;
    }
    if (target.kind === 'element' || target.siblings.includes(path)) {
      return true;
    }
    return path.slice(0, path.lastIndexOf('|') + 1) === namespace;
  });
  if (authored) {
    return 'authored';
  }
  if (target.kind === 'element') {
    return ['SPAN', 'DIV'].includes(element.tagName) ? 'transparent' : 'authored';
  }
  if (['SCRIPT', 'STYLE', 'TEXTAREA', 'SELECT', 'SVG'].includes(element.tagName)) {
    return 'authored';
  }
  // The instance's own elements (tagged with its path) hold the slot; other
  // tagged elements were drawn by the component; untagged ones are runtime
  // wrappers the component's script added around the words.
  // An element inside the text's own region (an expression's markup) belongs
  // to the words, not beside them.
  if (paths.includes(target.parent) || paths.includes(target.path)) {
    return 'transparent';
  }
  return paths.length > 0 ? 'component' : 'transparent';
}

function sameText(nodes: readonly Text[], expected: string): boolean {
  const actual = nodes.map((node) => node.data).join('');
  // HTML collapses ASCII whitespace, but NBSP and other meaningful characters remain exact.
  const normalize = (value: string) => value.replace(/[\t\r\n ]+/g, ' ').trim();
  return normalize(actual) === normalize(expected);
}

export function canvasTextRect(match: TextMatch): DOMRect | undefined {
  const first = match.nodes[0];
  const last = match.nodes.at(-1);
  if (!first || !last) {
    return undefined;
  }
  const range = document.createRange();
  range.setStartBefore(first);
  range.setEndAfter(last);
  return range.getBoundingClientRect();
}

// One heading can hold several source texts: `Messaging with<br />actual wings.`
// is two, and a drag across the break selects from both. The editor therefore
// knows the literal texts beside the opened one, so such a selection can be
// replaced as one edit. An element with words in it is authored content, and a
// selection may never replace it: its words end the list, as any others do.
export interface TextRun {
  readonly target: CanvasTextTarget;
  readonly match: TextMatch;
}

// Text nodes read inside one editor, matching the buffer's structure bound.
const RUN_NODES_MAX = 1_000;
const ANCESTORS_MAX = 32;

/**
 * The opened run and its neighbours, in document order: literal texts of the
 * same element. Any other words end the list, be they a child's, a shared
 * variable's or a component's, so a selection reaching them falls outside the
 * editor and typing over it is refused.
 */
export function textRunsAround(catalog: CanvasTextCatalog, opened: TextRun): readonly TextRun[] {
  const root = textEditorRoot(opened.match);
  if (!root || opened.target.literal !== true) {
    return [opened];
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const claimed = new Set<Node>();
  let runs: TextRun[] = [];
  let found = false;
  let node = walker.nextNode();
  for (let count = 0; node; count++) {
    if (count >= RUN_NODES_MAX) {
      return [opened];
    }
    if (!claimed.has(node)) {
      const run = node instanceof Text && opened.match.nodes.includes(node) ? opened : neighbourRun(catalog, opened, node);
      if (run) {
        found ||= run === opened;
        runs.push(run);
        run.match.nodes.forEach((text) => claimed.add(text));
      } else if (node.textContent?.trim()) {
        if (found) {
          break;
        }
        runs = [];
      }
    }
    node = walker.nextNode();
  }
  assert(runs.includes(opened), 'The opened run is among its neighbours');
  // The buffer bounds all of its words: too many and the opened run stays alone.
  return runs.flatMap((run) => run.match.nodes).reduce((total, text) => total + text.length, 0) <= CANVAS_TEXT_LIMIT ? runs : [opened];
}

function neighbourRun(catalog: CanvasTextCatalog, opened: TextRun, node: Node): TextRun | undefined {
  const element = node.parentElement;
  if (!element || !(node instanceof Text)) {
    return undefined;
  }
  const around = pathsAround(element);
  for (const target of catalog.targets) {
    if (target.literal === true && target.key !== opened.target.key && target.parent === opened.target.parent) {
      if (target.scope === undefined || around.has(target.scope)) {
        const match = matchCanvasText(target, element);
        if (match?.nodes.includes(node)) {
          return { target, match };
        }
      }
    }
  }
  return undefined;
}

function pathsAround(element: Element): ReadonlySet<string> {
  const paths = new Set<string>();
  let current: Element | undefined = element;
  for (let depth = 0; current && depth < ANCESTORS_MAX; depth++) {
    pathsOf(current).forEach((path) => paths.add(path));
    current = current.parentElement ?? undefined;
  }
  return paths;
}

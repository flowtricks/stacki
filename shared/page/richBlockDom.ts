// How blocks go into rich text, for both editors: the canvas editor (electron/preload/frameRichText.ts) and the Edit
// rich text dialog (src/ui/HtmlField.tsx). The browser's own `insertHTML` cannot be used for this: in a contenteditable
// it nests an image, a rule or a list inside the paragraph the caret is in, and merges the paragraph that follows into
// it with `style` attributes of its own. So a block is placed by moving whole nodes: it becomes a sibling of the
// caret's block, replacing an empty one and splitting one the caret is inside. The nodes that stay are never rewritten,
// so the browser's own undo history still applies to them.
//
// These functions need the DOM's types, which the rest of shared/ does not: only the two editors import this file.
/// <reference lib="dom" />
import { assert } from '../core/assert';
import { withStableImages } from './paste/pendingImages';

/**
 * How many changes of the top level blocks the editor's own history keeps to take back. This is the one fixed bound in
 * this file, and it is not a cap on content: each entry holds two copies of the whole editor's markup, so an unbounded
 * queue would grow memory with every image placed. The oldest change is dropped, never the content. Every walk of the
 * content below is bounded by the content itself (AGENTS.md rule 11).
 */
const RICH_HISTORY_ENTRIES_MAX = 200;

/** Elements that are blocks of their own: none of them may sit inside a paragraph, a heading or a code block. */
const BLOCK_TAGS: ReadonlySet<string> = new Set([
  'P',
  'DIV',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'BLOCKQUOTE',
  'PRE',
  'HR',
  'TABLE',
  'FIGURE',
  'FIGCAPTION',
]);
/** Blocks that hold words only. */
const PHRASING_BLOCKS: ReadonlySet<string> = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE']);
/** Blocks the caret can be typed into. */
const TYPING_BLOCKS: ReadonlySet<string> = new Set([...PHRASING_BLOCKS, 'BLOCKQUOTE', 'UL', 'OL']);
/** What counts as content in a block that has no words. */
const CONTENT_SELECTOR = 'img, video, hr, table, iframe';
const MEDIA_TAGS: ReadonlySet<string> = new Set(['IMG', 'VIDEO', 'HR', 'TABLE', 'IFRAME']);

export function isBlockElement(node: Node): boolean {
  return node instanceof Element && (BLOCK_TAGS.has(node.tagName) || node.tagName === 'IMG' || node.tagName === 'VIDEO');
}

// Whether a node shows nothing: no words, no image, rule or video. A lone `<br>` holds a caret line open and shows nothing.
function isBlank(node: Node): boolean {
  if (node instanceof Element) {
    return !MEDIA_TAGS.has(node.tagName) && (node.textContent ?? '').replaceAll('​', '').trim() === '' && node.querySelector(CONTENT_SELECTOR) === null;
  }
  return (node.textContent ?? '').trim() === '';
}

/** One change of the editor's top level blocks, which the browser's undo history does not know: kept to take back. */
export interface RichHistory {
  /** Runs `change`, which may add, remove and replace the host's children but never edits a child it keeps. */
  readonly record: (change: () => void) => void;
  /** Takes the latest change back, once everything typed since has been undone. False: the undo is the browser's. */
  readonly undo: () => boolean;
  readonly redo: () => boolean;
}

interface Snapshot {
  readonly nodes: readonly ChildNode[];
  readonly html: string;
  readonly caret: readonly [Node, number, Node, number] | undefined;
}

export function createRichHistory(host: HTMLElement): RichHistory {
  const done: { readonly before: Snapshot; readonly after: Snapshot }[] = [];
  const undone: { readonly before: Snapshot; readonly after: Snapshot }[] = [];
  // An image arriving in its placeholder changes nothing the history tells apart.
  const written = () => withStableImages(host.innerHTML);
  const take = (): Snapshot => {
    const selection = host.ownerDocument.getSelection();
    // The caret as positions, not a Range: a range moves when the nodes it is in are taken out and put back.
    const anchor = selection?.anchorNode ?? undefined;
    const focus = selection?.focusNode ?? undefined;
    const caret =
      selection !== null && anchor !== undefined && focus !== undefined && host.contains(anchor)
        ? ([anchor, selection.anchorOffset, focus, selection.focusOffset] as const)
        : undefined;
    return { nodes: Array.from(host.childNodes), html: written(), caret };
  };
  const restore = (snapshot: Snapshot): void => {
    host.replaceChildren(...snapshot.nodes);
    if (snapshot.caret !== undefined) {
      host.ownerDocument.getSelection()?.setBaseAndExtent(...snapshot.caret);
    }
  };
  return {
    record: (change) => {
      const before = take();
      change();
      done.push({ before, after: take() });
      undone.length = 0;
      if (done.length > RICH_HISTORY_ENTRIES_MAX) {
        done.shift();
      }
      assert(done.length <= RICH_HISTORY_ENTRIES_MAX, 'The history of placed blocks is bounded');
    },
    undo: () => {
      const entry = done.at(-1);
      if (entry === undefined || written() !== entry.after.html) {
        return false;
      }
      done.pop();
      undone.push(entry);
      restore(entry.before);
      return true;
    },
    redo: () => {
      const entry = undone.at(-1);
      if (entry === undefined || written() !== entry.before.html) {
        return false;
      }
      undone.pop();
      done.push(entry);
      restore(entry.after);
      return true;
    },
  };
}

// The host's own child that is an image, a video or a rule.
function isMediaChild(host: HTMLElement, node: Node | undefined): node is Element {
  return node instanceof Element && node.parentNode === host && MEDIA_TAGS.has(node.tagName);
}

// The one image, video or rule the selection holds, and nothing else.
function selectedMedia(host: HTMLElement, range: Range): Element | undefined {
  assert(host.contains(range.commonAncestorContainer), 'The selection read is in the editor');
  if (range.startContainer !== host || range.endContainer !== host || range.endOffset !== range.startOffset + 1) {
    return undefined;
  }
  const node = host.childNodes[range.startOffset];
  return isMediaChild(host, node) ? node : undefined;
}

/**
 * Backspace and Delete beside an image, a video or a rule that is a block of its own, which the browser's keys get
 * wrong: Backspace after one unwraps the paragraph into loose words, Delete before one does nothing. An empty line goes
 * and the block stays; otherwise the key takes the block, as it does one that is selected. True when the key is spent.
 */
export function deleteBesideRichMedia(host: HTMLElement, history: RichHistory, key: 'Backspace' | 'Delete'): boolean {
  const selection = host.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (range === undefined || !host.contains(range.commonAncestorContainer)) {
    return false;
  }
  const back = key === 'Backspace';
  const selected = selectedMedia(host, range);
  if (selected !== undefined) {
    history.record(() => {
      assert(selected.parentNode === host, "A selected block is one of the editor's blocks");
      const next = selected.nextElementSibling ?? undefined;
      const previous = selected.previousElementSibling ?? undefined;
      selected.remove();
      caretBeside(host, previous, next);
    });
    return true;
  }
  if (!range.collapsed) {
    return false;
  }
  const position = topPosition(host, range.startContainer, range.startOffset);
  const block = position.top;
  if (block === undefined || MEDIA_TAGS.has(block.tagName)) {
    return false;
  }
  const rest = host.ownerDocument.createRange();
  rest.selectNodeContents(block);
  if (back) {
    rest.setEnd(range.startContainer, range.startOffset);
  } else {
    rest.setStart(range.startContainer, range.startOffset);
  }
  const neighbour = (back ? block.previousElementSibling : block.nextElementSibling) ?? undefined;
  const atEdge = rest.toString().trim() === '' && rest.cloneContents().querySelector(`${CONTENT_SELECTOR}, li ~ li`) === null;
  if (!atEdge || !isMediaChild(host, neighbour)) {
    return false;
  }
  history.record(() => {
    assert(block.parentNode === host, "The caret's block is one of the editor's blocks");
    if (isBlank(block)) {
      const beyond = (back ? neighbour.previousElementSibling : neighbour.nextElementSibling) ?? undefined;
      block.remove();
      caretBeside(host, back ? beyond : undefined, back ? undefined : beyond);
      if (beyond === undefined || MEDIA_TAGS.has(beyond.tagName)) {
        selectRichMedia(neighbour);
      }
    } else {
      neighbour.remove();
    }
  });
  return true;
}

// After a block went: the end of the block before, else the start of the one after.
function caretBeside(host: HTMLElement, previous: Element | undefined, next: Element | undefined): void {
  assert(previous === undefined || previous.parentNode === host, 'The block before stays in the editor');
  assert(next === undefined || next.parentNode === host, 'The block after stays in the editor');
  if (previous !== undefined && TYPING_BLOCKS.has(previous.tagName)) {
    const items = previous.querySelectorAll('li');
    const end = items[items.length - 1] ?? previous;
    collapseAt(end, end.childNodes.length);
  } else if (next !== undefined && TYPING_BLOCKS.has(next.tagName)) {
    collapseAt(next.querySelector('li') ?? next, 0);
  } else {
    collapseAt(host, 0);
  }
}

/** Selects an image, a video or a rule whole, as a press on it does. */
export function selectRichMedia(media: Element): void {
  assert(media.parentNode !== null, 'A selected block is in the content');
  const document = media.ownerDocument;
  const range = document.createRange();
  range.selectNode(media);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/**
 * Before words go in: a caret between two blocks (beside an image, or with one selected) gets a paragraph of its own
 * first, so nothing is ever typed loose among the blocks.
 */
export function keepTypingInBlocks(host: HTMLElement, history: RichHistory): void {
  const range = richCaret(host);
  if (range.startContainer !== host || host.children.length === 0) {
    return;
  }
  const media = selectedMedia(host, range);
  if (!range.collapsed && media === undefined) {
    return;
  }
  const index = media === undefined ? range.startOffset : range.startOffset + 1;
  assert(index <= host.childNodes.length, 'The new paragraph has a place among the blocks');
  const paragraph = host.ownerDocument.createElement('p');
  paragraph.setAttribute(SPARE_LINE, '');
  paragraph.append(host.ownerDocument.createElement('br'));
  history.record(() => {
    const next = host.childNodes[index];
    if (next === undefined) {
      host.append(paragraph);
    } else {
      next.before(paragraph);
    }
    collapseAt(paragraph, 0);
  });
}

const histories = new WeakMap<HTMLElement, RichHistory>();

/** The one history of an editor that outlives its edits (the dialog's field): made on first use. */
export function richHistoryOf(host: HTMLElement): RichHistory {
  const history = histories.get(host) ?? createRichHistory(host);
  histories.set(host, history);
  return history;
}

/** A horizontal rule, an image or a video as the editors write it. */
export function richElement(document: Document, kind: 'img' | 'video' | 'hr' | 'ul' | 'ol', address = ''): Element {
  const element = document.createElement(kind);
  if (kind === 'img') {
    element.setAttribute('src', address);
    element.setAttribute('alt', '');
  } else if (kind === 'video') {
    element.setAttribute('src', address);
    element.setAttribute('controls', '');
  } else if (kind !== 'hr') {
    const item = document.createElement('li');
    item.append(document.createElement('br'));
    element.append(item);
  }
  return element;
}

/** The editor's caret, or the end of its content when the selection is elsewhere. */
export function richCaret(host: HTMLElement): Range {
  const selection = host.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (range !== undefined && host.contains(range.commonAncestorContainer)) {
    return range.cloneRange();
  }
  const end = host.ownerDocument.createRange();
  end.selectNodeContents(host);
  end.collapse(false);
  return end;
}

/**
 * The content as it is saved: without empty paragraphs at its end, which show nothing on the page (the line the editor
 * keeps open after an image, or after Enter).
 */
export function withoutTrailingEmptyBlocks(html: string): string {
  // One pass backwards from the end, so the work is the length of the empty tail, not the content times the number of
  // empty blocks: each step moves `end` back by at least one character, so `html.length` steps bound it.
  let cut = html.length;
  let end = html.length;
  for (let step = 0; step <= html.length; step++) {
    const start = emptyBlockStart(html, trimmedEnd(html, end));
    if (start === undefined) {
      break;
    }
    assert(start < end, 'Each empty block found moves the end back');
    end = start;
    cut = trimmedEnd(html, start);
  }
  const result = html.slice(0, cut);
  assert(result.length <= html.length, 'Trimming never adds content');
  return result;
}

const EMPTY_BLOCK_CLOSE = /^<\/(p|h[1-6]|blockquote|pre)>$/;
const EMPTY_BLOCK_BREAK = /^<br\s*\/?>$/;
const WHITESPACE = /\s/;

// The index after the last character before `end` that is not whitespace.
function trimmedEnd(html: string, end: number): number {
  assert(end <= html.length, 'The end is inside the content');
  let at = end;
  while (at > 0 && WHITESPACE.test(html.charAt(at - 1))) {
    at -= 1;
  }
  assert(at <= end, 'Trimming moves the end back');
  return at;
}

// Where the empty paragraph, heading, quote or code block that ends at `end` opens; undefined when the content does
// not end with one. Empty: nothing but whitespace, non-breaking spaces and line breaks inside.
function emptyBlockStart(html: string, end: number): number | undefined {
  if (html.charAt(end - 1) !== '>') {
    return undefined;
  }
  const closeAt = html.lastIndexOf('<', end - 1);
  const close = EMPTY_BLOCK_CLOSE.exec(html.slice(closeAt, end));
  if (closeAt < 0 || close === null) {
    return undefined;
  }
  let at = closeAt;
  // Each step moves `at` back by at least one character.
  for (let step = 0; at > 0 && step < closeAt; step++) {
    if (WHITESPACE.test(html.charAt(at - 1))) {
      at -= 1;
    } else if (html.endsWith('&nbsp;', at)) {
      at -= '&nbsp;'.length;
    } else if (html.charAt(at - 1) === '>') {
      const tagAt = html.lastIndexOf('<', at - 1);
      if (tagAt < 0 || !EMPTY_BLOCK_BREAK.test(html.slice(tagAt, at))) {
        break;
      }
      at = tagAt;
    } else {
      break;
    }
  }
  const openAt = html.lastIndexOf('<', at - 1);
  const tag = close[1];
  assert(tag !== undefined, 'A closing tag names its block');
  const open = new RegExp(`^<${tag}(?:\\s[^<>]*)?>$`);
  if (openAt < 0 || html.charAt(at - 1) !== '>' || !open.test(html.slice(openAt, at))) {
    return undefined;
  }
  assert(openAt < end, 'The block opens before it closes');
  return openAt;
}

/** On the empty paragraph made to go on typing after an image, a video or a rule: while still empty it is not saved. */
const SPARE_LINE = 'data-avb-line';

/** Whether a child of the editor is a line made for typing that nothing was typed into. */
export function isSpareRichLine(node: Node): boolean {
  return node instanceof Element && node.hasAttribute(SPARE_LINE) && isBlank(node);
}

/**
 * Puts `blocks` into `host`, the element whose children are the content's blocks, at `range`: before the caret's block
 * when the caret is at its start, after it at its end, in place of an empty one, and between the two halves of one the
 * caret is inside (a list splits between its items, or inside the one the caret is in). A selection is replaced. The
 * caret ends where typing goes on: inside the last block when it holds words or an empty list item, else in the block
 * after it, an empty paragraph made for it when there is none.
 */
export function insertRichBlocks(host: HTMLElement, range: Range, blocks: readonly Element[]): void {
  assert(blocks.length > 0, 'There is a block to insert');
  assert(host.contains(range.commonAncestorContainer), 'The caret is in the editor');
  const document = host.ownerDocument;
  const start = topPosition(host, range.startContainer, range.startOffset);
  const end = topPosition(host, range.endContainer, range.endOffset);
  let from = start.index;
  let to = end.top === undefined ? end.index : end.index + 1;
  const head = start.top === undefined ? undefined : halfOf(document, [host, start.index], [range.startContainer, range.startOffset], 'head');
  const tail = end.top === undefined ? undefined : halfOf(document, [range.endContainer, range.endOffset], [host, end.index + 1], 'tail');
  // An empty line the blocks take the place of: after an image, one is left to go on typing in.
  const replacesLine = start.top !== undefined && start.top === end.top && isBlank(start.top);
  const kept: Node[] = [];
  const after: Node[] = [];
  // A block the caret is only at the edge of stays as it is, the new blocks beside it.
  if (start.top !== undefined && head === undefined && tail !== undefined && range.collapsed) {
    to = from;
  } else if (end.top !== undefined && tail === undefined && head !== undefined && range.collapsed) {
    from = to;
  } else {
    if (head !== undefined) {
      kept.push(head);
    }
    if (tail !== undefined) {
      after.push(tail);
    }
  }
  const removed = Array.from(host.childNodes).slice(from, to);
  const next = host.childNodes[to];
  removed.forEach((node) => node.remove());
  const added = [...kept, ...blocks, ...after];
  for (const node of added) {
    if (next === undefined) {
      host.append(node);
    } else {
      host.insertBefore(node, next);
    }
  }
  const last = blocks.at(-1);
  assert(last !== undefined, 'There is a last block');
  placeCaretAfter(host, last, { newLine: replacesLine });
}

// The host's child a position is in, with its index; or, for a position between children (or in the whitespace between
// blocks), the index it is at.
function topPosition(host: HTMLElement, container: Node, offset: number): { readonly top: Element | undefined; readonly index: number } {
  assert(offset >= 0, 'A position has no negative offset');
  const children = Array.from(host.childNodes);
  if (container === host) {
    return { top: undefined, index: Math.min(offset, children.length) };
  }
  // Up the ancestors to the host's child: the DOM is a tree, so the walk is bounded by the container's own depth.
  let node: Node = container;
  while (node.parentNode !== host && node.parentNode !== null) {
    node = node.parentNode;
  }
  const index = children.findIndex((child) => child === node);
  assert(index >= 0, 'The position is inside the editor');
  return node instanceof Element ? { top: node, index } : { top: undefined, index: offset > 0 ? index + 1 : index };
}

// A copy of the part of a block before or after a position, without what shows nothing at the cut (an empty list item,
// an emptied inline element); undefined when nothing is left of it.
function halfOf(document: Document, start: readonly [Node, number], end: readonly [Node, number], side: 'head' | 'tail'): Element | undefined {
  const range = document.createRange();
  range.setStart(start[0], start[1]);
  range.setEnd(end[0], end[1]);
  const part = range.cloneContents().firstElementChild ?? undefined;
  if (part === undefined || isBlank(part)) {
    return undefined;
  }
  // Each level goes one element deeper into the copy, so its own element count bounds the descent.
  const elementsCount = part.getElementsByTagName('*').length + 1;
  let edge: Element | undefined = part;
  for (let depth = 0; edge !== undefined && depth < elementsCount; depth++) {
    let child: ChildNode | undefined = (side === 'head' ? edge.lastChild : edge.firstChild) ?? undefined;
    const childrenCount = edge.childNodes.length;
    for (let step = 0; child !== undefined && isBlank(child) && !(child instanceof Element && child.tagName === 'BR') && step < childrenCount; step++) {
      child.remove();
      child = (side === 'head' ? edge.lastChild : edge.firstChild) ?? undefined;
    }
    edge = child instanceof Element ? child : undefined;
  }
  return part;
}

function placeCaretAfter(host: HTMLElement, block: Element, options: { readonly newLine: boolean }): void {
  assert(block.parentNode === host, "The placed block is one of the editor's blocks");
  const document = host.ownerDocument;
  const items = block.querySelectorAll('li');
  const own = MEDIA_TAGS.has(block.tagName) ? undefined : (items[items.length - 1] ?? block);
  if (own !== undefined) {
    collapseAt(own, own.querySelector('br') !== null && isBlank(own) ? 0 : own.childNodes.length);
    return;
  }
  let following = block.nextElementSibling ?? undefined;
  if (options.newLine || following === undefined || !TYPING_BLOCKS.has(following.tagName)) {
    following = document.createElement('p');
    following.setAttribute(SPARE_LINE, '');
    following.append(document.createElement('br'));
    block.after(following);
  }
  collapseAt(following.querySelector('li') ?? following, 0);
}

function collapseAt(node: Node, offset: number): void {
  const document = node.ownerDocument;
  assert(document !== null, 'A node in the editor has a document');
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/**
 * Enter at the end of a quote goes on as a paragraph, as after a heading; the browser would start a second quote.
 * True when it did that, and the key is spent. A quote holding paragraphs or a list keeps the browser's own Enter.
 */
export function leaveQuoteOnEnter(host: HTMLElement, history: RichHistory): boolean {
  const selection = host.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (range === undefined || !range.collapsed || !host.contains(range.startContainer)) {
    return false;
  }
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const quote = start?.closest('blockquote') ?? undefined;
  if (quote === undefined || quote.parentElement !== host || quote.querySelector('p, ul, ol, div') !== null) {
    return false;
  }
  const rest = host.ownerDocument.createRange();
  rest.setStart(range.startContainer, range.startOffset);
  rest.setEnd(quote, quote.childNodes.length);
  if (rest.toString().trim() !== '') {
    return false;
  }
  const paragraph = host.ownerDocument.createElement('p');
  paragraph.append(host.ownerDocument.createElement('br'));
  history.record(() => {
    quote.after(paragraph);
    assert(paragraph.parentNode === host, 'The paragraph follows the quote among the blocks');
    collapseAt(paragraph, 0);
  });
  return true;
}

// What the browser leaves behind while typing that nobody asked for. Each is cleared only when the content as it opened
// had none of its kind, so the author's own (an empty paragraph, a non-breaking space, a <b>) is never rewritten.
const TYPED_EMPTY = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, pre';
const NON_BREAKING = /\u00a0|&nbsp;|&#160;|&#xa0;/i;
const RENAMED: readonly (readonly [string, string])[] = [
  ['b', 'strong'],
  ['i', 'em'],
];

/**
 * The content as it is saved after typing in it: no empty block an Enter left behind, no non-breaking space the browser
 * typed where a space shows the same, and bold and italic as <strong> and <em>.
 */
export function withoutTypingResidue(root: Element, opened: string): void {
  // A break at the end of a block shows nothing after it, and the browser keeps one in every line it opens.
  for (const element of [root, ...Array.from(root.querySelectorAll(TYPED_EMPTY))]) {
    for (let end = element.lastChild; element !== root && end instanceof Element && end.tagName === 'BR'; end = element.lastChild) {
      end.remove();
    }
  }
  for (const [from, to] of RENAMED) {
    if (!new RegExp(`<${from}[\\s>]`, 'i').test(opened)) {
      for (const element of Array.from(root.querySelectorAll(from))) {
        const renamed = root.ownerDocument.createElement(to);
        for (const attribute of Array.from(element.attributes)) {
          renamed.setAttribute(attribute.name, attribute.value);
        }
        renamed.append(...Array.from(element.childNodes));
        element.replaceWith(renamed);
      }
      assert(root.querySelector(from) === null, 'No element of the renamed kind is left');
    }
  }
  if (!NON_BREAKING.test(opened)) {
    const blocks = Array.from(root.querySelectorAll(TYPED_EMPTY));
    (blocks.length === 0 ? [root] : blocks).forEach(plainSpaces);
  }
  if (!/<(p|h[1-6]|li|blockquote|pre)(\s[^<>]*)?>\s*<\/\1>/i.test(opened)) {
    for (const block of Array.from(root.querySelectorAll(TYPED_EMPTY)).reverse()) {
      if (isBlank(block) && block.querySelector('br') === null) {
        const list = block.parentElement;
        block.remove();
        if (list !== null && (list.tagName === 'UL' || list.tagName === 'OL') && list.children.length === 0) {
          list.remove();
        }
      }
    }
  }
}

// In one block's words: a lone non-breaking space between two characters is a space, and one that ends the block shows
// nothing. A run of spaces keeps the ones that make it show.
function plainSpaces(block: Element): void {
  if (block.tagName === 'PRE') {
    return;
  }
  const walker = block.ownerDocument.createTreeWalker(block, 4);
  const texts: Text[] = [];
  // The walker yields each text node of the block once, then null: the block's own text nodes bound the walk.
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      texts.push(node);
    }
  }
  const whole = texts.map((node) => node.data).join('');
  const trimmed = whole.replace(/\u00a0+$/, '').length;
  let at = 0;
  for (const node of texts) {
    const next = Array.from(node.data, (character, index) => {
      const position = at + index;
      if (character !== '\u00a0') {
        return character;
      }
      if (position >= trimmed) {
        return '';
      }
      return /\S/.test(whole.charAt(position - 1)) && /\S/.test(whole.charAt(position + 1)) ? ' ' : character;
    }).join('');
    at += node.data.length;
    if (next !== node.data) {
      node.data = next;
    }
  }
  assert(at === whole.length, "Every one of the block's words was read");
}

/**
 * Makes a copy of the content valid HTML before it is written: a paragraph, heading or code block never holds another
 * block (the browser's list commands leave `<p><ul>`), so the inner block moves out between what was around it; and
 * the `style` attributes the browser writes while joining blocks go, with the bare `<span>`s that carried them. The
 * editors only open content without `style` attributes, so none of them is the author's.
 */
export function tidyRichContent(root: Element): void {
  for (const element of Array.from(root.querySelectorAll('[style]'))) {
    element.removeAttribute('style');
    if (element.tagName === 'SPAN' && element.attributes.length === 0) {
      element.replaceWith(...Array.from(element.childNodes));
    }
  }
  const wrappers = Array.from(root.querySelectorAll('*')).filter((element) => PHRASING_BLOCKS.has(element.tagName));
  for (const wrapper of wrappers.reverse()) {
    if (Array.from(wrapper.children).some((child) => BLOCK_TAGS.has(child.tagName))) {
      unnest(wrapper);
    }
  }
}

function unnest(wrapper: Element): void {
  const parts: Node[] = [];
  let run: Element | undefined;
  const close = () => {
    if (run !== undefined && !isBlank(run)) {
      parts.push(run);
    }
    run = undefined;
  };
  for (const child of Array.from(wrapper.childNodes)) {
    if (child instanceof Element && BLOCK_TAGS.has(child.tagName)) {
      close();
      parts.push(child);
    } else {
      const shallow = run ?? wrapper.cloneNode(false);
      assert(shallow instanceof Element, 'A cloned element is an element');
      run = shallow;
      run.append(child);
    }
  }
  close();
  assert(wrapper.parentNode !== null, 'A block being unnested is still in the content');
  wrapper.replaceWith(...parts);
}

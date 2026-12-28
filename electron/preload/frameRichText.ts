// Rich text typed on the canvas. A double click on the words of a block inside a component whose rich text setting is
// on (the catalog target says `breaks: 'rich'` and names the instance, `richRoot`) makes the element holding the
// instance's blocks editable, so the browser edits real blocks: Enter starts a new paragraph at once, Shift Enter types
// a line break, Enter on an empty list item leaves the list, Backspace in an empty block removes it and returns the
// caret to the block before. A `+` beside an empty block is drawn by the host (`avb:rich-plus`) and its choice comes
// back as `avb:rich-block`. Finishing reads the instance's blocks back as HTML (the frame's bookkeeping attributes and
// markers stripped) and posts one `avb:rich-save`, which the host checks and writes as the instance's content: one edit,
// one undo step. What was typed stays on screen until its rendering arrives. Escape finishes as a click elsewhere does.
import { assert } from '../../shared/core/assert';
import { pathsOf } from './frameRegions';
import { ownClasses } from './frameMeasure';
import { pasteRichText } from '../../shared/page/richPaste';
import { clipboardContent } from '../../shared/page/paste/pasteSource';
import { withoutPendingImages } from '../../shared/page/paste/pendingImages';
import type { PasteImportImage } from '../../shared/properties/pasteImport';
import { renderedAssetPath } from '../../shared/page/renderedAssetPath';
import { pastedMarkdownHTML } from '../../shared/page/paste/pasteMarkdown';
import { createFrameImagePaste, filledImages, holdPendingImages } from './frameRichImages';
import { holdTextEditing, styleTextEditor } from './frameTextEditing';
import { installRichPointer, openingCaret } from './frameRichCaret';
import {
  createRichHistory,
  deleteBesideRichMedia,
  keepTypingInBlocks,
  selectRichMedia,
  insertRichBlocks,
  isSpareRichLine,
  leaveQuoteOnEnter,
  withoutTypingResidue,
  richCaret,
  richElement,
  tidyRichContent,
  withoutTrailingEmptyBlocks,
  type RichHistory,
} from '../../shared/page/richBlockDom';
import type { RichBlockChoice } from '../../shared/properties/canvasText';

export interface RichTextCallbacks {
  /** Where the `+` goes (the empty block's box in the frame), or nothing when the caret is not in an empty block. */
  readonly plus: (box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined) => void;
  /** The content as HTML and where the caret's block is (element positions: a block, then a list item), said when
   *  either changes, for whoever shows the node being typed. Nothing is saved by it. */
  readonly draft: (html: string, caret: readonly number[]) => void;
  /** Names this edit: the host's answers about its save carry it. */
  readonly edit: string;
  /** The instance's content as HTML, posted once when an edit is saved; undefined when there is nothing to save. */
  readonly done: (html: string | undefined, base: string) => void;
  /** A paste's images to save into the project, and how many it had that are left out. */
  readonly images: (images: readonly PasteImportImage[], dropped: number) => void;
  /** The content again, with the images that arrived after a kept edit had been posted: written over `base`. */
  readonly later: (html: string, base: string) => void;
  /** A kept edit did not reach the page: the editor is to open again on what was typed, which is still on screen. */
  readonly unsaved: (kept: RichTextKept) => void;
  /** No rendering and no answer came for a kept edit. */
  readonly unconfirmed: () => void;
}

/**
 * Why an edit did not reach the page. `refused`: it was not written, and the same words would be refused again.
 * `unanswered`: no answer came, so nothing says the words cannot be saved.
 */
export type RichTextUnsaved = 'refused' | 'unanswered';

/** What an editor opened again after an unsaved edit starts from: what the first one opened on. */
export interface RichTextKept {
  readonly reason: RichTextUnsaved;
  readonly original: readonly ChildNode[];
  readonly snapshot: readonly Node[];
  readonly startHTML: string;
  readonly opened: string;
}

/** Elements a session reads back, and the depth it walks a block for, both bounded. */
const RICH_LIMITS = { childrenMax: 2_000, depthMax: 64 } as const;
/** How long a saved edit keeps showing what was typed when no rendering arrives: the canvas's bound for shown edits. */
const SHOWN_SAVE_MS_MAX = 20_000;
/** How long a blur waits for the host to say the press was on its `+`: one message across frames, well inside a frame. */
const HOLD_WAIT_MS = 120;

// Boxes still showing a saved edit as it was typed, until its rendering arrives and takes them back.
const awaiting = new Map<Element, () => void>();

/** Whether `element` is in (or holds) words still waiting for their rendering: an edit opened there now would be
 *  swept away when it lands, with what was typed into it. */
export function awaitingRichRender(element: Element): boolean {
  return Array.from(awaiting.keys()).some((box) => box.isConnected && (box.contains(element) || element.contains(box)));
}

// A kept edit on screen until the page answers: its rendering (the rendered nodes go back first, so the patch finds
// them) or the host's word that nothing changed; or its refusal, or silence past the bound, after which the editor is
// opened again on what was typed.
function showUntilRendered(entry: {
  readonly container: Element;
  readonly edit: string;
  readonly putBack: () => void;
  readonly unsaved: (reason: RichTextUnsaved) => void;
  readonly unconfirmed: () => void;
}): void {
  const { container, putBack, unsaved, unconfirmed } = entry;
  const shown = new AbortController();
  const end = () => {
    clearTimeout(timer);
    shown.abort();
    awaiting.delete(container);
  };
  const settle = () => {
    end();
    putBack();
  };
  const keep = (reason: RichTextUnsaved) => {
    end();
    unsaved(reason);
  };
  const timer = setTimeout(() => {
    unconfirmed();
    keep('unanswered');
  }, SHOWN_SAVE_MS_MAX);
  awaiting.set(container, settle);
  document.addEventListener('avb:before-morph', settle, { signal: shown.signal });
  window.addEventListener(
    'message',
    (event) => {
      const data: unknown = event.data;
      const type: unknown = typeof data === 'object' && data !== null && 'type' in data ? data.type : undefined;
      const mine = typeof data === 'object' && data !== null && 'edit' in data && data.edit === entry.edit;
      if (type === 'avb:rich-settled' && mine) {
        settle();
      } else if ((type === 'avb:rich-refused' && mine) || type === 'avb:insert-revert' || type === 'avb:move-revert') {
        keep('refused');
      }
    },
    { signal: shown.signal },
  );
}

/** Gives up on a rendering that has not come: the boxes holding `element` show the page's own nodes again. */
export function settleRichRender(element: Element): void {
  for (const [box, settle] of Array.from(awaiting)) {
    if (box.contains(element) || element.contains(box)) {
      settle();
    }
  }
}

// HTML as a reader compares it: no spacing at a tag's edges, runs of whitespace as one space.
function withoutSpacing(html: string): string {
  return html
    .replaceAll('&nbsp;', ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ?(<[^<>]*>) ?/g, '$1');
}

/**
 * Where the editor works: `rich`, the element holding a component instance's blocks (found from the block double
 * clicked); `line`, the element holding a run of inline words (text, `<br>` and inline markup only), all of it the
 * instance's content.
 */
export type RichTextPlace =
  { readonly kind: 'rich'; readonly block: Element; readonly richRoot: string } | { readonly kind: 'line'; readonly container: HTMLElement };

/** Elements a line of words may hold: inline markup the content field also writes. Anything else is not edited here. */
const INLINE_ELEMENTS: ReadonlySet<string> = new Set(['BR', 'STRONG', 'EM', 'B', 'I', 'A', 'SPAN', 'SUP', 'SUB', 'CODE', 'SMALL', 'MARK', 'U', 'S']);

/** Whether an element holds inline words only, so its whole content can be edited and read back as the instance's. */
export function holdsInlineWords(element: Element): boolean {
  const all = Array.from(element.querySelectorAll('*'));
  return all.length <= RICH_LIMITS.childrenMax && all.every((child) => INLINE_ELEMENTS.has(child.tagName));
}

export function openRichText(place: RichTextPlace, at: Pick<MouseEvent, 'clientX' | 'clientY' | 'target'>, callbacks: RichTextCallbacks, kept?: RichTextKept) {
  const container = place.kind === 'line' ? place.container : instanceBlock(place.block, place.richRoot)?.parentElement;
  if (!(container instanceof HTMLElement) || container.childNodes.length > RICH_LIMITS.childrenMax) {
    return undefined;
  }
  if (place.kind === 'line' && !holdsInlineWords(container)) {
    return undefined;
  }
  const original = kept?.original ?? Array.from(container.childNodes);
  const snapshot = kept?.snapshot ?? original.map((node) => node.cloneNode(true));
  const read = (pending: PendingImages = 'left-out') =>
    withoutTrailingCaretBreak(place.kind === 'line' ? readWholeHTML(container, pending) : readInstanceHTML(container, original, place.richRoot, pending));
  const opened = kept?.opened ?? read();
  const kind = place.kind;
  const saving = (html: string) => (kind === 'rich' ? savedRich(html, opened) : savedLine(html, opened));
  const written = () => saving(read());
  const startHTML = kept?.startHTML ?? written();
  // Opened again on refused words: Escape with nothing changed since drops them. Saving the same words again would be
  // refused again and open the editor again, with no key left to leave it by.
  const refusedHTML = kept?.reason === 'refused' ? written() : undefined;
  const history = createRichHistory(container);
  const attribute = container.getAttribute('contenteditable');
  container.setAttribute('contenteditable', 'true');
  container.setAttribute('data-avb-text-editor', '');
  container.setAttribute('data-avb-text-blocks', place.kind);
  styleTextEditor(undefined);
  // Presses inside are the browser's from here: a caret, a word, a drag across blocks.
  const release = holdTextEditing(container);
  document.execCommand('defaultParagraphSeparator', false, 'p');
  const controller = new AbortController();
  const listen = { capture: true, signal: controller.signal };
  let closed = false;
  // A rendering that arrived while this editor was open: the nodes it opened on are not the page's latest.
  let rendered = false;
  document.addEventListener(
    'avb:before-morph',
    () => {
      rendered = true;
    },
    { signal: controller.signal },
  );
  const finish = (action: 'apply' | 'cancel') => {
    if (closed) {
      return;
    }
    closed = true;
    controller.abort();
    release();
    callbacks.plus(undefined);
    const html = action === 'apply' ? written() : undefined;
    // What is written once pasted images still on their way have arrived.
    const held = action === 'apply' && pasted.pending() ? saving(read('held')) : undefined;
    // Whitespace alone is no change: the host writes nothing for it, so no rendering would ever take it back.
    const saved = html !== undefined && withoutSpacing(html) !== withoutSpacing(startHTML);
    // The rendered nodes go back before the preview patches (its patch knows its own nodes, and one made here would stay
    // beside the rendered one), but not before: a save keeps showing what was typed until its rendering arrives, so a
    // break or a paragraph shows at once. Bounded, as the canvas's other shown edits are.
    const putBack = () => container.replaceChildren(...snapshot);
    if (saved) {
      // The rendered nodes go back at the rendering, or when the host says nothing changed, so a break or a paragraph
      // shows at once. When the host refuses the save, or nothing comes at all, what was typed stays on screen and the
      // editor opens on it again: typed words are never taken away unsaved.
      showUntilRendered({
        container,
        edit: callbacks.edit,
        putBack,
        unsaved: (reason) => callbacks.unsaved({ reason, original, snapshot, startHTML, opened }),
        unconfirmed: callbacks.unconfirmed,
      });
    } else {
      putBack();
    }
    if (attribute === null) {
      container.removeAttribute('contenteditable');
    } else {
      container.setAttribute('contenteditable', attribute);
    }
    container.removeAttribute('data-avb-text-editor');
    container.removeAttribute('data-avb-text-blocks');
    container.blur();
    callbacks.done(saved ? html : undefined, startHTML);
    if (held !== undefined && html !== undefined) {
      const base = saved ? html : startHTML;
      void pasted.settled().then((addresses) => {
        const next = saving(filledImages(held, addresses));
        if (withoutSpacing(next) !== withoutSpacing(base)) {
          callbacks.later(next, base);
        }
      });
    }
    if (!saved && rendered && kept !== undefined) {
      // Unsaved words were left behind after the page had moved on: what went back is older than the page, and only
      // loading it again is sure to show it.
      window.location.reload();
    }
  };
  // Whether the latest press began in the editor: a drag is decided by where it began.
  let pressed = false;
  window.addEventListener(
    'mousedown',
    (event) => {
      pressed = event.target instanceof Node && container.contains(event.target);
    },
    listen,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (!(event.target instanceof Node) || !container.contains(event.target) || event.isComposing) {
        return;
      }
      event.stopImmediatePropagation();
      plainPaste = (event.metaKey || event.ctrlKey) && event.shiftKey && event.code === 'KeyV';
      // Escape saves, as a click elsewhere does (the session's dismiss). Enter: in rich text a new block (the
      // browser's own, a paragraph after a heading or quote, an item in a list, out of an empty one); in a line of words
      // a line break. ⌘/Ctrl Enter, and Shift Enter, a line break inside the block in both.
      if (place.kind === 'rich' && (event.key === 'Backspace' || event.key === 'Delete') && deleteBesideRichMedia(container, history, event.key)) {
        event.preventDefault();
        report();
        return;
      }
      if (undoneBlocks(history, event)) {
        event.preventDefault();
        report();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        finish(refusedHTML !== undefined && written() === refusedHTML ? 'cancel' : 'apply');
      } else if (
        event.key === 'Enter' &&
        place.kind === 'rich' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        leaveQuoteOnEnter(container, history)
      ) {
        event.preventDefault();
        report();
      } else if (event.key === 'Enter' && (place.kind === 'line' || event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        document.execCommand('insertLineBreak');
        report();
      }
    },
    listen,
  );
  const pasted = createFrameImagePaste(container, {
    send: (images, dropped) => callbacks.images(images, dropped),
    changed: () => {
      if (!closed) {
        report();
      }
    },
  });
  // A paste keeps its structure and none of its styles, blocks beside the caret's block, never inside it. Nothing is
  // dropped in: the browser would write what it is given, styles and all, wherever the pointer is.
  let plainPaste = false;
  window.addEventListener(
    'paste',
    (event) => {
      if (!(event.target instanceof Node) || !container.contains(event.target)) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const data = event.clipboardData ?? undefined;
      if (data !== undefined) {
        const clipboard = clipboardContent(data);
        const outcome = pasteRichText(
          {
            host: container,
            history,
            kind: place.kind,
            tables: 'html',
            markdown: false,
            // A line of words holds no images.
            images: place.kind === 'rich' ? { saves: true, keep: keptPageAddress } : undefined,
            markdownHTML: pastedMarkdownHTML,
          },
          { clipboard, plain: plainPaste },
        );
        report();
        if (outcome.pending.length > 0 || outcome.dropped > 0) {
          pasted.take(outcome, clipboard.files);
        }
      }
      plainPaste = false;
    },
    listen,
  );
  window.addEventListener(
    'drop',
    (event) => {
      if (event.target instanceof Node && container.contains(event.target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    listen,
  );
  if (place.kind === 'rich') {
    // A press on an image selects it, so the next Backspace takes it; words never go in loose between the blocks.
    window.addEventListener(
      'mouseup',
      (event) => {
        const pressed = event.target;
        if (event.button === 0 && pressed instanceof Element && container.contains(pressed) && pressed.matches('img, video, hr')) {
          selectRichMedia(pressed);
        }
      },
      listen,
    );
    container.addEventListener(
      'beforeinput',
      (event) => {
        if (event.inputType === 'insertText') {
          keepTypingInBlocks(container, history);
        }
      },
      { signal: controller.signal },
    );
  }
  // What is typed, said once the browser has finished the change that raised it, and only when it differs.
  let said = '';
  let saying: ReturnType<typeof setTimeout> | undefined;
  const say = () => {
    saying = undefined;
    if (closed) {
      return;
    }
    const html = read();
    const caret = place.kind === 'rich' ? caretPositions(container, original, place.richRoot) : [];
    const next = `${caret.join('.')}\n${html}`;
    if (next !== said) {
      said = next;
      callbacks.draft(html, caret);
    }
  };
  // The `+` belongs to rich text: a line of words has no blocks to choose.
  const report = () => {
    callbacks.plus(place.kind === 'rich' ? emptyBlockBox(container) : undefined);
    saying ??= setTimeout(say, 0);
  };
  document.addEventListener('selectionchange', report, { signal: controller.signal });
  container.addEventListener('input', report, { signal: controller.signal });
  // Leaving the frame saves, as a click elsewhere on the canvas does (the session's dismiss), unless the press that
  // took focus was on the host's `+` or its menu, which says so (`hold`) and gives focus back with its choice. The
  // host's word arrives a moment after the blur, so the blur waits that long before it saves.
  let held = false;
  window.addEventListener(
    'blur',
    () => {
      setTimeout(() => {
        if (!held) {
          finish('apply');
        }
      }, HOLD_WAIT_MS);
    },
    { signal: controller.signal },
  );
  const ownsContent = place.kind === 'line' ? () => true : ownedBy(original, place.richRoot);
  installRichPointer(container, ownsContent, controller.signal);
  container.focus({ preventScroll: true });
  // The caret where the double click was: focusing an editable element would otherwise put it at the element's start.
  // Opened again on unsaved words, it stays where the browser left it.
  if (kept === undefined) {
    openingCaret(container, ownsContent, at);
  }
  report();
  return {
    finish: () => finish('apply'),
    container,
    /** Whether a click is the editor's: on it, or ending a press that began in it. A drag that leaves the block ends
     *  with its click on whatever holds both ends, and dragging selected words out leaves them unselected. */
    contains: (event: MouseEvent) => pressed || (event.target instanceof Node && container.contains(event.target)),
    /** Says again where the `+` goes and what is typed, for a host that has rebuilt its catalog. */
    replus: () => {
      said = '';
      report();
    },
    hold: () => {
      held = true;
    },
    /** The menu's undo or redo: a placed block is the editor's to take back; everything typed is the browser's. */
    step: (step: 'undo' | 'redo') => {
      if (!closed) {
        if (!history[step]()) {
          document.execCommand(step);
        }
        report();
      }
    },
    /** The `+`'s menu or address field closed with nothing chosen: typing goes on where the caret was. */
    resume: () => {
      held = false;
      if (!closed) {
        focusKeepingCaret(container);
        report();
      }
    },
    choose: (choice: RichBlockChoice) => {
      held = false;
      if (!closed) {
        applyRichChoice(container, history, choice);
        report();
      }
    },
  };
}

// The instance's own block that holds `element`: the highest ancestor whose page path is a direct child of the instance.
function instanceBlock(element: Element, richRoot: string): Element | undefined {
  const own = new RegExp(`^${richRoot.replaceAll('.', '\\.')}\\.\\d+$`);
  let current: Element | undefined = element;
  for (let depth = 0; current && depth < RICH_LIMITS.depthMax; depth++) {
    if (pathsOf(current).some((path) => own.test(path))) {
      return current;
    }
    current = current.parentElement ?? undefined;
  }
  return undefined;
}

// Whether a child of the container is the instance's content, not something the component itself draws there: an
// element the page gave the instance (a path under it), or anything the session made.
function ownedBy(original: readonly Node[], richRoot: string): (node: Node) => boolean {
  return (node) => !original.includes(node) || (node instanceof Element && pathsOf(node).some((path) => path.startsWith(`${richRoot}.`)));
}

// The caret's block as element positions among the content: the block, then the item when the block is a list. Empty
// when the caret is in no block of the content.
function caretPositions(container: Element, original: readonly Node[], richRoot: string): readonly number[] {
  const anchor = window.getSelection()?.focusNode ?? undefined;
  if (anchor === undefined || !container.contains(anchor)) {
    return [];
  }
  const blocks = Array.from(container.children).filter(ownedBy(original, richRoot));
  const index = blocks.findIndex((block) => block.contains(anchor));
  const block = blocks[index];
  if (block === undefined) {
    return [];
  }
  const item = block.tagName === 'UL' || block.tagName === 'OL' ? Array.from(block.children).findIndex((child) => child.contains(anchor)) : -1;
  return item < 0 ? [index] : [index, item];
}

/**
 * The instance's blocks as HTML, in order: an element the page gave the instance (a path under it), or anything the
 * session made (not among the children the container started with). What the component itself draws in the same
 * element is left out, so it is never written into the content.
 */
export function readInstanceHTML(container: Element, original: readonly Node[], richRoot: string, pending: PendingImages = 'left-out'): string {
  const own = ownedBy(original, richRoot);
  const parts: string[] = [];
  for (const node of Array.from(container.childNodes)) {
    if (node instanceof Element && own(node) && !isSpareRichLine(node)) {
      parts.push(readElement(node, pending));
    } else if (node instanceof Text && own(node) && node.data.trim() !== '') {
      parts.push(escapeText(node.data));
    }
  }
  assert(parts.length <= RICH_LIMITS.childrenMax, 'Rich text reads a bounded number of blocks');
  return parts.join('');
}

/** What reading the content does with a pasted image still on its way. */
type PendingImages = 'left-out' | 'held';

// One block's copy as it is written. A pasted image not yet in the project is never part of it.
function readElement(node: Element, pending: PendingImages): string {
  const holder = node.ownerDocument.createElement('div');
  holder.append(node.cloneNode(true));
  if (pending === 'held') {
    holdPendingImages(holder);
  }
  withoutPendingImages(holder);
  const copy = holder.firstElementChild ?? undefined;
  return copy === undefined ? '' : tidied(cleanElement(copy));
}

// An image copied from this page keeps the file it shows: the address the preview serves it from, as the file writes it.
function keptPageAddress(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  if (url.origin !== window.location.origin) {
    return undefined;
  }
  const path = renderedAssetPath(`${url.pathname}${url.search}`);
  // An address with a query is one the development server made; the built site serves no such thing.
  return path.includes('?') || path.startsWith('/@') || path.startsWith('/_') ? undefined : path;
}

// What a rich text edit writes: the blocks without what typing leaves behind.
function savedRich(html: string, opened: string): string {
  return withoutTrailingEmptyBlocks(savedLine(html, opened));
}

function savedLine(html: string, opened: string): string {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const root = document.createElement('div');
  root.append(holder.content);
  withoutTypingResidue(root, opened);
  return root.innerHTML;
}

// One block's copy as valid HTML: it may become several (a list the browser left inside a paragraph moves out).
function tidied(copy: Element): string {
  const holder = copy.ownerDocument.createElement('div');
  holder.append(copy);
  tidyRichContent(holder);
  return holder.innerHTML;
}

// A copy without the preview's bookkeeping: its marker comments, the `data-avb-*` and `data-astro-*` attributes, the
// canvas's own classes (`stacki-opened`, ownClasses) and the `astro-*` classes Astro's scoped styles put on rendered
// elements. A canvas class saved into the page would mark the block as opened in every later preview.
function cleanElement(element: Element): Element {
  const copy = element.cloneNode(true);
  assert(copy instanceof Element, 'A cloned element is an element');
  const marked = [copy, ...Array.from(copy.querySelectorAll('*'))];
  for (const node of marked) {
    for (const attribute of Array.from(node.attributes)) {
      if (/^data-(?:avb|astro)/.test(attribute.name) || attribute.name === 'contenteditable') {
        node.removeAttribute(attribute.name);
      }
    }
    const kept = ownClasses(node).filter((name) => !name.startsWith('astro-'));
    if (node.hasAttribute('class')) {
      if (kept.length === 0) {
        node.removeAttribute('class');
      } else {
        node.setAttribute('class', kept.join(' '));
      }
    }
  }
  const all = [copy, ...Array.from(copy.querySelectorAll('*'))];
  // A break at the end of a block shows nothing after it (the browser leaves one after the last line's words go), so
  // none is written; breaks between words, a blank line in the middle included, stay.
  for (const node of all) {
    for (let end = node.lastChild; end instanceof Element && end.tagName === 'BR'; end = node.lastChild) {
      end.remove();
    }
  }
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_COMMENT);
  const comments: Node[] = [];
  for (let node = walker.nextNode(); node && comments.length < RICH_LIMITS.childrenMax; node = walker.nextNode()) {
    comments.push(node);
  }
  comments.forEach((comment) => comment.parentNode?.removeChild(comment));
  return copy;
}

/** The whole content of a line of words, as HTML without the preview's bookkeeping. */
function readWholeHTML(container: Element, pending: PendingImages): string {
  const parts: string[] = [];
  for (const node of Array.from(container.childNodes)) {
    if (node instanceof Element) {
      parts.push(readElement(node, pending));
    } else if (node instanceof Text) {
      parts.push(escapeText(node.data));
    }
  }
  assert(parts.length <= RICH_LIMITS.childrenMax, 'A line of words reads a bounded number of nodes');
  return parts.join('');
}

/**
 * Without the `<br>`s at the very end: a break with nothing after it shows nothing on the page (the browser leaves
 * one behind when the last line's words are deleted), so none is written; the next words typed bring it back.
 */
export function withoutTrailingCaretBreak(html: string): string {
  return html.replace(/(?:<br>\s*)+$/, '');
}

function escapeText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// The block the caret is in when it holds nothing yet: a direct child of the container, or a list item.
function emptyBlockBox(container: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) {
    return undefined;
  }
  let node: Node | undefined = selection.getRangeAt(0).startContainer;
  for (let depth = 0; node && depth < RICH_LIMITS.depthMax; depth++) {
    if (node instanceof HTMLElement && (node.parentElement === container || node.tagName === 'LI')) {
      const empty = (node.textContent ?? '').trim() === '' && !node.querySelector('img, hr, video') && !['HR', 'IMG', 'VIDEO'].includes(node.tagName);
      if (!empty) {
        return undefined;
      }
      const box = node.getBoundingClientRect();
      return { x: box.left, y: box.top, w: box.width, h: box.height };
    }
    node = node.parentNode ?? undefined;
  }
  return undefined;
}

// ⌘Z and ⇧⌘Z over a block the `+` placed, which the browser's own history does not know.
function undoneBlocks(history: RichHistory, event: KeyboardEvent): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) {
    return false;
  }
  const key = event.key.toLowerCase();
  if (key === 'z') {
    return event.shiftKey ? history.redo() : history.undo();
  }
  return key === 'y' && history.redo();
}

/**
 * One `+` choice on the block the caret is in. Words change with the browser's own editing commands (its undo history
 * keeps them); an image, a video, a rule or a list is placed as a block of its own (richBlockDom.ts), never inside the
 * paragraph the caret is in.
 */
export function applyRichChoice(container: HTMLElement, history: RichHistory, choice: RichBlockChoice): void {
  focusKeepingCaret(container);
  const place = (element: Element) => history.record(() => insertRichBlocks(container, richCaret(container), [element]));
  switch (choice.kind) {
    case 'block':
      document.execCommand('formatBlock', false, `<${choice.block}>`);
      return;
    case 'list':
      place(richElement(document, choice.list));
      return;
    case 'rule':
      place(richElement(document, 'hr'));
      return;
    case 'link': {
      const href = attributeText(choice.href);
      document.execCommand('insertHTML', false, `<a href="${href}">${escapeText(choice.href)}</a>`);
      return;
    }
    case 'media':
      place(richElement(document, choice.media === 'image' ? 'img' : 'video', choice.address));
      return;
    default: {
      const exhaustive: never = choice;
      return exhaustive;
    }
  }
}

// Focus comes back from the host's menu; the caret it left in the empty block is put back, not reset by the focus.
function focusKeepingCaret(container: HTMLElement): void {
  const selection = window.getSelection();
  const kept = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;
  container.focus({ preventScroll: true });
  if (kept !== undefined && container.contains(kept.startContainer)) {
    selection?.removeAllRanges();
    selection?.addRange(kept);
  }
}

function attributeText(value: string): string {
  return escapeText(value).replaceAll('"', '&quot;');
}

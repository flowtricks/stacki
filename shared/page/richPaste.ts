// What a paste brings into rich text, for both editors: the canvas editor (electron/preload/frameRichText.ts) and the
// rich text field (src/ui/HtmlField.tsx). The clipboard is read into the paste tree and written out of it again
// (paste/), so a paste keeps its structure and nothing else. Words and links go in where the caret is, with the
// browser's own command (its undo history keeps them); paragraphs, headings, lists, quotes, tables and images are
// placed as blocks of their own (richBlockDom.ts), never inside the paragraph the caret is in. A line of words (content
// that may sit inside a <p>) and a table cell take blocks as lines, and code takes the plain text as it is.
/// <reference lib="dom" />
import { assert } from '../core/assert';
import { PASTE_LIMITS, safePasteLink, type PasteImage } from './paste/pasteModel';
import { clipboardBlocks, plainBlocks, type ClipboardContent } from './paste/pasteSource';
import { writePaste, type PasteImageDecision, type PasteProfile, type PendingPasteImage } from './paste/pasteWrite';
import { insertRichBlocks, isBlockElement, richCaret, type RichHistory } from './richBlockDom';

export { safePasteLink as safeHTMLLink };

export interface RichPaste {
  readonly clipboard: ClipboardContent;
  /** ⇧⌘V: the words alone. */
  readonly plain: boolean;
}

/** What a surface does with images. */
export interface RichPasteImages {
  /** Whether pasted images can be saved into the project here. */
  readonly saves: boolean;
  /** The address to keep for an image the paste names by address, when it is one the project holds. */
  readonly keep: (address: string) => string | undefined;
}

export interface RichPasteTarget {
  readonly host: HTMLElement;
  readonly history: RichHistory;
  /** `rich` takes blocks; `line` is one line of words. */
  readonly kind: 'rich' | 'line';
  readonly tables: PasteProfile['tables'];
  /** A Markdown body, which also keeps task list boxes and column alignment. */
  readonly markdown: boolean;
  /** Undefined for a surface that holds no images at all. */
  readonly images: RichPasteImages | undefined;
  /** Markdown as the HTML the rich text editor shows it as. */
  readonly markdownHTML: (markdown: string) => string;
}

export interface RichPasteOutcome {
  /** Placeholders now in the editor, whose images are still to be saved. */
  readonly pending: readonly PendingPasteImage[];
  /** Images the paste had that were left out. */
  readonly dropped: number;
}

const NOTHING: RichPasteOutcome = { pending: [], dropped: 0 };

/** Puts a paste in at the caret, in one step of the editor's history. */
export function pasteRichText(target: RichPasteTarget, paste: RichPaste): RichPasteOutcome {
  assert(target.kind === 'rich' || target.images === undefined, 'A line of words holds no images');
  const document = target.host.ownerDocument;
  const text = paste.clipboard.text.slice(0, PASTE_LIMITS.textCharsMax);
  const address = text.trim();
  const range = richCaret(target.host);
  assert(target.host.contains(range.commonAncestorContainer), 'The paste goes into the editor');
  if (inLiteralCode(target.host, range)) {
    if (text !== '') {
      document.execCommand('insertText', false, text.replaceAll('\r\n', '\n'));
    }
    return NOTHING;
  }
  if (!paste.plain && !range.collapsed && /^(?:https?:\/\/|mailto:|tel:)\S+$/i.test(address)) {
    document.execCommand('createLink', false, address);
    return NOTHING;
  }
  const parser = document.defaultView?.DOMParser;
  assert(parser !== undefined, 'An editor lives in a window');
  const blocks = paste.plain ? plainBlocks(text) : clipboardBlocks(paste.clipboard, { parser: new parser(), markdownHTML: target.markdownHTML });
  const inline = target.kind === 'line' || inCell(target.host, range);
  const written = writePaste(blocks, profileOf(target, inline ? 'inline' : 'full'), pasteMark());
  assert(written.pending.length === 0 || target.images?.saves === true, 'Images are set aside only where they can be saved');
  const outcome: RichPasteOutcome = { pending: written.pending, dropped: written.dropped };
  if (written.html !== '') {
    place(target, range, written.html, text);
  } else if (paste.plain && text !== '') {
    document.execCommand('insertText', false, text);
  }
  return outcome;
}

function profileOf(target: RichPasteTarget, blocks: PasteProfile['blocks']): PasteProfile {
  const { images } = target;
  const image = (pasted: PasteImage): PasteImageDecision => {
    if (images === undefined) {
      return { kind: 'drop' };
    }
    if (pasted.source.kind === 'address') {
      const kept = images.keep(pasted.source.address);
      return kept === undefined ? { kind: 'drop' } : { kind: 'keep', address: kept };
    }
    return pasted.source.kind !== 'refused' && images.saves ? { kind: 'pending' } : { kind: 'drop' };
  };
  return { blocks, tables: target.tables, markdown: target.markdown, image };
}

// Tokens name placeholders for as long as an editor lives, so no two pastes share one.
function pasteMark(): string {
  const random = new Uint32Array(2);
  crypto.getRandomValues(random);
  const mark = `p${random[0]?.toString(36) ?? ''}${random[1]?.toString(36) ?? ''}`;
  assert(/^p[a-z0-9]{2,}$/.test(mark), 'A paste is named by a plain token');
  return mark;
}

// Places written HTML, which holds only what the paste writer spells out.
function place(target: RichPasteTarget, range: Range, html: string, text: string): void {
  assert(html !== '', 'There is something to place');
  const document = target.host.ownerDocument;
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const nodes = Array.from(holder.content.childNodes);
  const blocks = nodes.filter((node) => node instanceof Element && isBlockElement(node));
  const [only] = nodes;
  // One paragraph's words are words: they join the paragraph the caret is in, with the space the copy had at either
  // end, which keeps them apart from the words they land between.
  const joined = nodes.length === 1 && only instanceof Element && only.tagName === 'P' ? only.innerHTML : blocks.length === 0 ? html : undefined;
  if (joined !== undefined) {
    const before = /^[ \u00a0]/.test(text) ? '&nbsp;' : '';
    const after = /[ \u00a0]$/.test(text) ? '&nbsp;' : '';
    document.execCommand('insertHTML', false, `${before}${joined}${after}`);
    return;
  }
  assert(target.kind === 'rich', 'A line of words is written no blocks');
  // Into the editor's own document, where nothing of it loads: a placeholder has no address yet.
  const placed = asBlocks(document, Array.from(document.importNode(holder.content, true).childNodes));
  target.history.record(() => insertRichBlocks(target.host, range, placed));
}

// Loose words between pasted blocks become paragraphs of their own.
function asBlocks(document: Document, nodes: readonly ChildNode[]): readonly Element[] {
  const blocks: Element[] = [];
  let run: ChildNode[] = [];
  const close = () => {
    if (run.length > 0) {
      const paragraph = document.createElement('p');
      paragraph.append(...run);
      blocks.push(paragraph);
      run = [];
    }
  };
  for (const node of nodes) {
    if (node instanceof Element && isBlockElement(node)) {
      close();
      blocks.push(node);
    } else {
      run.push(node);
    }
  }
  close();
  assert(blocks.every(isBlockElement), 'Everything placed beside a block is a block');
  return blocks;
}

function ancestorWithin(host: HTMLElement, node: Node, selector: string): Element | undefined {
  const element = node instanceof Element ? node : (node.parentElement ?? undefined);
  const found = element?.closest(selector) ?? undefined;
  return found !== undefined && found !== host && host.contains(found) ? found : undefined;
}

function inLiteralCode(host: HTMLElement, range: Range): boolean {
  return ancestorWithin(host, range.startContainer, 'pre, code') !== undefined;
}

// A table cell holds a line or two of words: blocks placed there would break the table apart.
function inCell(host: HTMLElement, range: Range): boolean {
  return ancestorWithin(host, range.startContainer, 'td, th') !== undefined;
}

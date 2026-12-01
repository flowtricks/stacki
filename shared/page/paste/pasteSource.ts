// What of a clipboard is read, and as what. Apps put the same thing on it several ways at once: rich HTML beside plain
// text and a picture of the selection, a code editor's colouring beside the Markdown it shows, a screenshot as a file
// alone. One of them is chosen here and read into the paste tree.
/// <reference lib="dom" />
import { assert } from '../../core/assert';
import { PASTE_LIMITS, type PasteBlock, type PasteInline } from './pasteModel';
import { imageSource, readPastedHTML } from './pasteRead';

/** What a paste event holds, taken off it while the event is alive. */
export interface ClipboardContent {
  readonly html: string;
  readonly text: string;
  readonly rtf: string;
  /** The image files the clipboard holds. */
  readonly files: readonly File[];
  readonly types: readonly string[];
}

export interface PasteReaders {
  /** The window's own DOMParser, whose documents run and load nothing. */
  readonly parser: DOMParser;
  /** Markdown as the HTML the rich text editor shows it as. */
  readonly markdownHTML: (markdown: string) => string;
}

export function clipboardContent(data: DataTransfer): ClipboardContent {
  const files = Array.from(data.files ?? [])
    .filter((file) => file.type.startsWith('image/'))
    .slice(0, PASTE_LIMITS.imagesMax + 1);
  return {
    html: data.getData('text/html'),
    text: data.getData('text/plain'),
    rtf: data.getData('text/rtf'),
    files,
    types: Array.from(data.types ?? []),
  };
}

export function clipboardBlocks(clipboard: ClipboardContent, readers: PasteReaders): readonly PasteBlock[] {
  const text = clipboard.text.slice(0, PASTE_LIMITS.textCharsMax);
  const language = editorLanguage(clipboard);
  if (language !== undefined) {
    return sourceBlocks(text, language, readers);
  }
  const rich =
    clipboard.html !== '' && clipboard.html.length <= PASTE_LIMITS.htmlCharsMax
      ? readPastedHTML({ html: clipboard.html, rtf: clipboard.rtf }, readers.parser)
      : [];
  if (clipboard.files.length > 0 && (rich.length === 0 || isOneImage(rich))) {
    // A copied file's text is its name; words that are anything else are what was copied.
    if (rich.length > 0 || text.trim() === '' || namesFiles(text, clipboard.files)) {
      return fileImages(clipboard.files, rich);
    }
  }
  if (rich.length === 0) {
    return textBlocks(text, readers);
  }
  // Markdown copied out of an editor that colours it arrives as code: it is the Markdown that was meant.
  if (rich.every((block) => block.kind === 'code') && !/<(?:pre|code)\b/i.test(clipboard.html) && looksLikeMarkdown(text)) {
    return markdownBlocks(text, readers);
  }
  return rich;
}

// The language of text copied from a code editor, which names it beside the text; undefined for any other source.
function editorLanguage(clipboard: ClipboardContent): string | undefined {
  if (!clipboard.types.includes('vscode-editor-data') || clipboard.text === '') {
    return undefined;
  }
  const mode = /"mode"\s*:\s*"([\w#+.-]{1,64})"/.exec(clipboard.html)?.[1];
  return mode ?? '';
}

function sourceBlocks(text: string, language: string, readers: PasteReaders): readonly PasteBlock[] {
  if (language === 'markdown' || language === 'mdx' || looksLikeMarkdown(text)) {
    return markdownBlocks(text, readers);
  }
  if (!text.trim().includes('\n')) {
    return textBlocks(text, readers);
  }
  return [{ kind: 'code', text: text.replaceAll('\r\n', '\n').replace(/\n+$/, ''), language: language === '' ? undefined : language }];
}

function isOneImage(blocks: readonly PasteBlock[]): boolean {
  const [only] = blocks;
  if (blocks.length !== 1 || only?.kind !== 'paragraph') {
    return false;
  }
  return only.content.length === 1 && only.content[0]?.kind === 'image';
}

function namesFiles(text: string, files: readonly File[]): boolean {
  const names = new Set(files.map((file) => file.name));
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .every((line) => names.has(line));
}

// The clipboard's own image files, each a paragraph; the one beside a copied picture's markup keeps its alt text.
function fileImages(files: readonly File[], rich: readonly PasteBlock[]): readonly PasteBlock[] {
  assert(files.length > 0, 'Paste: the clipboard is read as files only when it holds some');
  const [first] = rich;
  const described = first?.kind === 'paragraph' && first.content[0]?.kind === 'image' ? first.content[0].image.alt : '';
  return files.map((_, index): PasteBlock => ({
    kind: 'paragraph',
    content: [{ kind: 'image', href: undefined, image: { alt: index === 0 ? described : '', source: { kind: 'file', index }, width: 0, height: 0 } }],
  }));
}

function textBlocks(text: string, readers: PasteReaders): readonly PasteBlock[] {
  return looksLikeMarkdown(text) ? markdownBlocks(text, readers) : plainBlocks(text);
}

/** Plain words: one line is a line of words; several are a paragraph each, blank lines only dividing them. */
export function plainBlocks(text: string): readonly PasteBlock[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line): PasteBlock => ({ kind: 'paragraph', content: [{ kind: 'text', text: line, marks: [], href: undefined }] }));
}

const MARKDOWN_SIGNS: readonly RegExp[] = [
  /^ {0,3}#{1,6} +\S/m,
  /^ {0,3}(?:```|~~~)[^\n]*\n[\s\S]*?^ {0,3}(?:```|~~~) *$/m,
  /^[^\n]*\|[^\n]*\n {0,3}\|? *:?-{3,}:? *(?:\| *:?-{3,}:? *)*\|? *$/m,
  /!?\[[^\][\n]{0,500}\]\((?:https?:\/\/|data:image\/|mailto:|\.{0,2}\/|#)[^()\s]{0,100000}(?: +"[^"\n]{0,500}")?\)/,
  /(?:^|[\s(])\*\*(?=\S)[^*\n]{1,500}(?<=\S)\*\*(?=$|[\s).,;:!?])/m,
  /^ {0,3}> \S/m,
];
const LIST_LINE = /^\s{0,12}(?:[-*+]|\d{1,9}[.)]) +\S/;

/** Whether plain text is written as Markdown. */
export function looksLikeMarkdown(text: string): boolean {
  if (MARKDOWN_SIGNS.some((sign) => sign.test(text))) {
    return true;
  }
  // One line that opens like a list item may be anything; two are a list.
  return text.split(/\r?\n/).filter((line) => LIST_LINE.test(line)).length >= 2;
}

// The Markdown reader the editors open a body with, its HTML read as any pasted HTML is: nothing it passes through
// reaches the editor unchecked.
function markdownBlocks(text: string, readers: PasteReaders): readonly PasteBlock[] {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const body = frontmatter === null ? text : text.slice(frontmatter[0].length);
  // The reader shows no `data:` address, so each stands aside under a name of its own while the text is read.
  const inline: string[] = [];
  const held = body.replace(/\]\(\s*(data:image\/[\w+.-]+;base64,[A-Za-z0-9+/=]+)/g, (_, address: string) => {
    inline.push(address);
    return `](/__stacki-paste-data/${inline.length - 1}`;
  });
  const read = readPastedHTML({ html: readers.markdownHTML(held), rtf: '' }, readers.parser);
  const blocks = inline.length === 0 ? read : read.map((block) => withInlineData(block, inline, 0));
  const meta: readonly PasteBlock[] = frontmatter === null ? [] : [{ kind: 'code', text: frontmatter[1] ?? '', language: 'yaml' }];
  return [...meta, ...blocks];
}

function withInlineData(block: PasteBlock, inline: readonly string[], depth: number): PasteBlock {
  assert(depth <= PASTE_LIMITS.treeDepthMax, 'Paste: the tree is within its depth bound');
  const content = (line: readonly PasteInline[]) =>
    line.map((part): PasteInline => {
      if (part.kind !== 'image' || part.image.source.kind !== 'address') {
        return part;
      }
      const index = /^\/__stacki-paste-data\/(\d+)$/.exec(part.image.source.address)?.[1];
      const source = index === undefined ? undefined : imageSource(inline[Number(index)] ?? '');
      return source === undefined ? part : { ...part, image: { ...part.image, source } };
    });
  const inner = (blocks: readonly PasteBlock[]) => blocks.map((child) => withInlineData(child, inline, depth + 1));
  switch (block.kind) {
    case 'paragraph':
    case 'heading':
      return { ...block, content: content(block.content) };
    case 'list':
      return { ...block, items: block.items.map((item) => ({ ...item, blocks: inner(item.blocks) })) };
    case 'quote':
      return { ...block, blocks: inner(block.blocks) };
    case 'table':
      return {
        ...block,
        caption: content(block.caption),
        rows: block.rows.map((row) => row.map((cell) => ({ ...cell, blocks: inner(cell.blocks) }))),
      };
    case 'code':
    case 'rule':
      return block;
    default: {
      const exhaustive: never = block;
      return exhaustive;
    }
  }
}

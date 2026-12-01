// Pasted HTML (Google Docs, Word, a web page, rendered Markdown) read into the paste tree (pasteModel.ts). The HTML is
// parsed with DOMParser into a document of its own, which runs no script and loads nothing, and is only ever read: no
// node of it reaches an editor. Formatting is told from tags and from the few inline styles the source apps say it
// with; everything else about a node is left behind.
//
// The walk is a stack of frames, not recursion over the source: a source nested past the depth bound is read as its
// words, never refused.
/// <reference lib="dom" />
import { assert } from '../../core/assert';
import {
  PASTE_LIMITS,
  PASTE_MARKS,
  safePasteLink,
  type PasteAlign,
  type PasteBlock,
  type PasteCell,
  type PasteImage,
  type PasteImageSource,
  type PasteInline,
  type PasteItem,
  type PasteMark,
} from './pasteModel';
import { wordPictures } from './wordPictures';

/** Elements whose content is not the document's words. */
const DROPPED: ReadonlySet<string> = new Set(
  (
    'script style meta link title head template iframe frame frameset object embed applet svg math noscript form input button select option ' +
    'textarea video audio canvas map area base dialog colgroup col source track picture-source xml'
  ).split(' '),
);
/** Elements that end the line before them and after them. */
const CONTAINERS: ReadonlySet<string> = new Set(
  'address article aside body center dd details div dl dt fieldset figcaption figure footer header hgroup main nav p section summary li caption'.split(' '),
);
const TAG_MARKS: Readonly<Record<string, PasteMark>> = {
  b: 'strong',
  strong: 'strong',
  i: 'em',
  em: 'em',
  cite: 'em',
  s: 's',
  strike: 's',
  del: 's',
  u: 'u',
  ins: 'u',
  sup: 'sup',
  sub: 'sub',
  code: 'code',
  kbd: 'code',
  samp: 'code',
  tt: 'code',
};
const MONOSPACE = /\b(?:courier|consolas|monaco|menlo|monospace|roboto mono|source code pro|fira code|fira mono|sf mono|ubuntu mono|inconsolata)\b/i;

/** What the text being walked is inside. */
interface Context {
  readonly marks: ReadonlySet<PasteMark>;
  readonly href: string | undefined;
  /** Set in a monospace face by a style: such a paragraph is a line of code. */
  readonly mono: boolean;
}

/** A Word list paragraph, before the paragraphs beside it are gathered into lists. */
interface ListLine {
  readonly kind: 'listLine';
  readonly list: string;
  readonly level: number;
  readonly ordered: boolean;
  readonly start: number;
  readonly content: readonly PasteInline[];
}

/** A paragraph set wholly in a monospace face, before the lines beside it are joined into one block. */
interface CodeLine {
  readonly kind: 'codeLine';
  readonly text: string;
}

type Raw = PasteBlock | ListLine | CodeLine;

// What one reading has used of its bounds.
class Reading {
  private nodes = 0;
  private cells = 0;

  constructor(readonly pictures: ReadonlyMap<Element, PasteImageSource>) {}

  /** Counts one node walked; false once the paste holds more than are read. */
  node(): boolean {
    this.nodes += 1;
    return this.nodes <= PASTE_LIMITS.nodesMax;
  }

  cellsLeft(): number {
    return PASTE_LIMITS.tableCellsMax - this.cells;
  }

  takeCells(count: number): void {
    this.cells += count;
    assert(this.cells <= PASTE_LIMITS.tableCellsMax, 'Paste: table cells are within their bound');
  }
}

export interface PasteHTML {
  readonly html: string;
  /** The clipboard's RTF, where Word keeps its pictures. */
  readonly rtf: string;
}

/** The blocks pasted HTML holds. `parser` is the window's own DOMParser, whose documents are inert. */
export function readPastedHTML(paste: PasteHTML, parser: DOMParser): readonly PasteBlock[] {
  assert(paste.html.length <= PASTE_LIMITS.htmlCharsMax, 'Paste: the HTML is within its bound');
  const document = parser.parseFromString(paste.html, 'text/html');
  const reading = new Reading(wordImageSources(document, paste.rtf));
  const plain: Context = { marks: new Set(), href: undefined, mono: false };
  return readBlocks(reading, Array.from(document.body.childNodes), plain, 0);
}

// Word's `<img>`s name files of this computer, which are never read; their pictures are the RTF's, in order. Unless the
// two agree on how many there are, none is guessed at.
function wordImageSources(document: Document, rtf: string): ReadonlyMap<Element, PasteImageSource> {
  const local = Array.from(document.querySelectorAll('img')).filter((image) => /^\s*file:/i.test(image.getAttribute('src') ?? ''));
  const sources = new Map<Element, PasteImageSource>();
  if (local.length === 0) {
    return sources;
  }
  const pictures = wordPictures(rtf);
  if (pictures.length === local.length) {
    local.forEach((image, index) => {
      const base64 = pictures[index];
      if (base64 !== undefined) {
        sources.set(image, { kind: 'data', base64 });
      }
    });
  }
  assert(sources.size <= local.length, 'Paste: only local images take RTF pictures');
  return sources;
}

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

/** The blocks gathered so far and the line being written. */
class Builder {
  private readonly raw: Raw[] = [];
  private line: PasteInline[] = [];

  add(inline: PasteInline): void {
    this.line.push(inline);
  }

  block(block: Raw): void {
    this.end();
    this.raw.push(block);
  }

  /** Ends the line being written, which becomes a paragraph if it shows anything. */
  end(): void {
    const content = tidyInline(this.line);
    this.line = [];
    if (content.length > 0) {
      this.raw.push({ kind: 'paragraph', content });
    }
  }

  take(): readonly Raw[] {
    this.end();
    return this.raw;
  }
}

type Task = { readonly kind: 'node'; readonly node: Node; readonly context: Context } | { readonly kind: 'end' };

function readBlocks(reading: Reading, nodes: readonly Node[], context: Context, depth: number): readonly PasteBlock[] {
  // This is the one recursion over the source: every caller stops at the bound and reads deeper content as words.
  assert(depth <= PASTE_LIMITS.depthMax, 'Paste: blocks are read no deeper than the bound');
  const builder = new Builder();
  walk(reading, builder, nodes, context, depth);
  return gathered(builder.take());
}

function walk(reading: Reading, builder: Builder, nodes: readonly Node[], context: Context, depth: number): void {
  const stack: Task[] = [];
  const push = (children: readonly Node[], inner: Context) => {
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const node = children[index];
      assert(node !== undefined, 'Paste: a child exists at its index');
      stack.push({ kind: 'node', node, context: inner });
    }
  };
  push(nodes, context);
  while (stack.length > 0) {
    const task = stack.pop();
    assert(task !== undefined, 'Paste: a task was queued');
    if (task.kind === 'end') {
      builder.end();
      continue;
    }
    if (!reading.node()) {
      return;
    }
    const { node } = task;
    if (node.nodeType === 3) {
      addText(builder, node.nodeValue ?? '', task.context);
      continue;
    }
    if (!isElement(node)) {
      continue;
    }
    const tag = node.localName;
    if (DROPPED.has(tag) || hidden(node)) {
      continue;
    }
    const inner = contextOf(node, task.context);
    if (ownBlock(reading, builder, node, inner, depth)) {
      continue;
    }
    if (CONTAINERS.has(tag)) {
      builder.end();
      if (containerLine(reading, builder, node, inner, depth)) {
        continue;
      }
      stack.push({ kind: 'end' });
    }
    push(Array.from(node.childNodes), inner);
  }
}

// Elements that are read whole rather than walked into: true when this one was.
function ownBlock(reading: Reading, builder: Builder, element: Element, context: Context, depth: number): boolean {
  const tag = element.localName;
  if (tag === 'br') {
    builder.add({ kind: 'break' });
    return true;
  }
  if (tag === 'img') {
    const image = imageOf(reading, element);
    if (image !== undefined) {
      builder.add({ kind: 'image', image, href: context.href });
    }
    return true;
  }
  if (tag === 'hr') {
    builder.block({ kind: 'rule' });
    return true;
  }
  if (tag === 'pre') {
    const code = codeBlock(element);
    if (code !== undefined) {
      builder.block(code);
    }
    return true;
  }
  if (depth >= PASTE_LIMITS.depthMax) {
    addText(builder, element.textContent ?? '', context);
    return true;
  }
  if (/^h[1-6]$/.test(tag)) {
    headingBlocks(reading, element, context, depth).forEach((block) => builder.block(block));
    return true;
  }
  if (tag === 'ul' || tag === 'ol') {
    const list = listBlock(reading, element, context, depth);
    if (list !== undefined) {
      builder.block(list);
    }
    return true;
  }
  if (tag === 'blockquote') {
    const blocks = readBlocks(reading, Array.from(element.childNodes), context, depth + 1);
    if (blocks.length > 0) {
      builder.block({ kind: 'quote', blocks });
    }
    return true;
  }
  if (tag === 'table') {
    tableBlocks(reading, element, context, depth).forEach((block) => builder.block(block));
    return true;
  }
  return false;
}

// A paragraph that is more than words in a line: Word's list paragraph, its heading or quote styles, or a line of code.
function containerLine(reading: Reading, builder: Builder, element: Element, context: Context, depth: number): boolean {
  const style = element.getAttribute('style') ?? '';
  const list = /mso-list:\s*(l\d+)\s+level(\d+)/i.exec(style);
  const named = element.getAttribute('class') ?? '';
  if (list === null && !/\bMso(?:Title|Subtitle|Quote|IntenseQuote)\b/.test(named) && !context.mono && !hasMonospace(element)) {
    return false;
  }
  if (element.querySelector('table, ul, ol, pre, blockquote') !== null || depth >= PASTE_LIMITS.depthMax) {
    return false;
  }
  const marker = list === null ? undefined : wordMarker(element);
  const line = new Builder();
  walk(reading, line, Array.from(element.childNodes), context, depth + 1);
  const blocks = line.take();
  const first = blocks[0];
  if (blocks.length !== 1 || first?.kind !== 'paragraph') {
    blocks.forEach((block) => builder.block(block));
    return true;
  }
  if (list !== null) {
    builder.block({
      kind: 'listLine',
      list: list[1] ?? 'l0',
      level: Math.min(Math.max(Number(list[2] ?? 1), 1), PASTE_LIMITS.nestingMax),
      ...markerKind(marker ?? ''),
      content: first.content,
    });
  } else if (/\bMsoTitle\b/.test(named)) {
    builder.block({ kind: 'heading', level: 1, content: unbolded(first.content) });
  } else if (/\bMso(?:Quote|IntenseQuote)\b/.test(named)) {
    builder.block({ kind: 'quote', blocks: [first] });
  } else if (monospaceOnly(element)) {
    builder.block({ kind: 'codeLine', text: plainText(first.content) });
  } else {
    builder.block(first);
  }
  return true;
}

function hasMonospace(element: Element): boolean {
  return (
    MONOSPACE.test(styleValue(element, 'font-family')) ||
    Array.from(element.querySelectorAll('[style]'))
      .slice(0, 200)
      .some((child) => MONOSPACE.test(styleValue(child, 'font-family')))
  );
}

// Whether every word of a paragraph is set in a monospace face.
function monospaceOnly(element: Element): boolean {
  const pending: { readonly node: Node; readonly mono: boolean }[] = [{ node: element, mono: MONOSPACE.test(styleValue(element, 'font-family')) }];
  let words = 0;
  for (let visited = 0; pending.length > 0 && visited < PASTE_LIMITS.nodesMax; visited += 1) {
    const next = pending.pop();
    assert(next !== undefined, 'Paste: a node was queued');
    if (next.node.nodeType === 3) {
      if ((next.node.nodeValue ?? '').trim() !== '') {
        if (!next.mono) {
          return false;
        }
        words += 1;
      }
    } else if (isElement(next.node)) {
      const family = styleValue(next.node, 'font-family');
      const mono = family === '' ? next.mono : MONOSPACE.test(family);
      pending.push(...Array.from(next.node.childNodes, (node) => ({ node, mono })));
    }
  }
  return words > 0;
}

// The bullet or number Word writes out as text, which a list draws itself.
function wordMarker(element: Element): string {
  const marker = Array.from(element.querySelectorAll('[style]')).find((child) => /mso-list:\s*ignore/i.test(child.getAttribute('style') ?? ''));
  return (marker?.textContent ?? '').replaceAll('\u00a0', ' ').trim();
}

function markerKind(marker: string): { readonly ordered: boolean; readonly start: number } {
  const numbered = /^\(?(\d{1,6}|[a-z]|[ivxlcdm]{1,8})[.)]$/i.exec(marker) ?? /^(?:\d{1,4}\.){1,8}(\d{1,6})\.?$/.exec(marker);
  if (numbered === null) {
    return { ordered: false, start: 1 };
  }
  const value = Number(numbered[1]);
  return { ordered: true, start: Number.isSafeInteger(value) && value >= 0 ? value : 1 };
}

function addText(builder: Builder, value: string, context: Context): void {
  const text = value.replace(/[ \t\r\n\f]+/g, ' ');
  assert(!text.includes('\n'), 'Paste: a run of words holds no line break; breaks are their own');
  if (text === '') {
    return;
  }
  const marks = PASTE_MARKS.filter((mark) => context.marks.has(mark) || (mark === 'code' && context.mono));
  builder.add({ kind: 'text', text, marks, href: context.href });
}

function styleValue(element: Element, property: string): string {
  const style = element.getAttribute('style') ?? '';
  let found = '';
  for (const declaration of style.split(';').slice(0, 200)) {
    const colon = declaration.indexOf(':');
    if (colon > 0 && declaration.slice(0, colon).trim().toLowerCase() === property) {
      found = declaration.slice(colon + 1).trim();
    }
  }
  return found;
}

function hidden(element: Element): boolean {
  if (element.hasAttribute('hidden') || styleValue(element, 'display').toLowerCase() === 'none') {
    return true;
  }
  // Word writes a list's marker as text of its own.
  return /mso-list:\s*ignore/i.test(element.getAttribute('style') ?? '');
}

function contextOf(element: Element, context: Context): Context {
  const marks = new Set(context.marks);
  const tag = element.localName;
  const own = TAG_MARKS[tag];
  if (own !== undefined) {
    marks.add(own);
  }
  styledMarks(element, marks, context);
  const family = styleValue(element, 'font-family');
  const mono = family === '' ? context.mono : MONOSPACE.test(family);
  let href = context.href;
  if (tag === 'a') {
    const address = element.getAttribute('href')?.trim() ?? '';
    // A document's own bookmarks, comments and footnotes name places that are not in the paste.
    href =
      address.length <= PASTE_LIMITS.addressCharsMax && safePasteLink(address) && !/^#(?:_|cmnt|ftnt|id\.|h\.|bookmark)/i.test(address) ? address : undefined;
  }
  return { marks, href, mono };
}

// What an element's style says of its words, which undoes what its tag says: Google Docs wraps a whole document in a
// `<b style="font-weight:normal">`.
function styledMarks(element: Element, marks: Set<PasteMark>, outer: Context): void {
  const weight = styleValue(element, 'font-weight').toLowerCase();
  if (/^(?:bold|bolder|[6-9]00)\b/.test(weight)) {
    marks.add('strong');
  } else if (/^(?:normal|lighter|[1-5]00)\b/.test(weight)) {
    marks.delete('strong');
  }
  const slant = styleValue(element, 'font-style').toLowerCase();
  if (/^(?:italic|oblique)/.test(slant)) {
    marks.add('em');
  } else if (slant.startsWith('normal')) {
    marks.delete('em');
  }
  const decoration = `${styleValue(element, 'text-decoration')} ${styleValue(element, 'text-decoration-line')}`.toLowerCase();
  if (decoration.includes('line-through')) {
    marks.add('s');
  }
  // A link's underline is the link's own.
  if (decoration.includes('underline') && element.localName !== 'a' && outer.href === undefined) {
    marks.add('u');
  }
  const align = styleValue(element, 'vertical-align').toLowerCase();
  if (align === 'super') {
    marks.add('sup');
  } else if (align === 'sub') {
    marks.add('sub');
  }
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

function headingBlocks(reading: Reading, element: Element, context: Context, depth: number): readonly PasteBlock[] {
  const level = headingLevel(element.localName);
  return readBlocks(reading, Array.from(element.childNodes), context, depth + 1).map((block): PasteBlock => {
    return block.kind === 'paragraph' ? { kind: 'heading', level, content: unbolded(block.content) } : block;
  });
}

function headingLevel(tag: string): 1 | 2 | 3 | 4 | 5 | 6 {
  assert(/^h[1-6]$/.test(tag), 'Paste: only a heading has a level');
  switch (tag) {
    case 'h1':
      return 1;
    case 'h2':
      return 2;
    case 'h3':
      return 3;
    case 'h4':
      return 4;
    case 'h5':
      return 5;
    default:
      return 6;
  }
}

// A heading is bold as a heading: one set wholly in bold says nothing more by it.
function unbolded(content: readonly PasteInline[]): readonly PasteInline[] {
  if (!content.every((inline) => inline.kind !== 'text' || inline.marks.includes('strong'))) {
    return content;
  }
  return content.map((inline) => (inline.kind === 'text' ? { ...inline, marks: inline.marks.filter((mark) => mark !== 'strong') } : inline));
}

function listBlock(reading: Reading, element: Element, context: Context, depth: number): PasteBlock | undefined {
  const items: PasteItem[] = [];
  let loose: Node[] = [];
  const close = () => {
    const blocks = loose.length === 0 ? [] : readBlocks(reading, loose, context, depth + 1);
    loose = [];
    if (blocks.length > 0) {
      // Content beside the items, which Google Docs does with nested lists, belongs to the item before it.
      const last = items.pop();
      items.push(last === undefined ? { blocks, task: undefined } : { ...last, blocks: [...last.blocks, ...blocks] });
    }
  };
  for (const child of Array.from(element.childNodes)) {
    if (isElement(child) && child.localName === 'li') {
      close();
      const blocks = readBlocks(reading, Array.from(child.childNodes), contextOf(child, context), depth + 1);
      if (blocks.length > 0) {
        items.push({ blocks, task: taskOf(child) });
      }
    } else {
      loose.push(child);
    }
  }
  close();
  assert(
    items.every((item) => item.blocks.length > 0),
    'Paste: a list holds no empty item',
  );
  if (items.length === 0) {
    return undefined;
  }
  const start = Number(element.getAttribute('start') ?? '1');
  return { kind: 'list', ordered: element.localName === 'ol', start: Number.isSafeInteger(start) && start >= 0 ? start : 1, items };
}

function taskOf(item: Element): 'open' | 'done' | undefined {
  const named = (item.getAttribute('class') ?? '').split(/\s+/);
  if (named.includes('task')) {
    return named.includes('done') ? 'done' : 'open';
  }
  const box = item.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
  return box === null ? undefined : box.hasAttribute('checked') ? 'done' : 'open';
}

function codeBlock(element: Element): PasteBlock | undefined {
  let text = '';
  const pending: Node[] = [element];
  for (let visited = 0; pending.length > 0 && visited < PASTE_LIMITS.nodesMax; visited += 1) {
    const node = pending.pop();
    assert(node !== undefined, 'Paste: a node was queued');
    if (node.nodeType === 3) {
      text += node.nodeValue ?? '';
    } else if (isElement(node) && node.localName === 'br') {
      text += '\n';
    } else if (isElement(node) && !DROPPED.has(node.localName) && !hidden(node)) {
      if ((node.localName === 'div' || node.localName === 'p') && text !== '' && !text.endsWith('\n')) {
        text += '\n';
      }
      pending.push(...Array.from(node.childNodes).reverse());
    }
  }
  const trimmed = text.replaceAll('\r\n', '\n').replaceAll('\u00a0', ' ').replace(/\n+$/, '');
  if (trimmed.trim() === '') {
    return undefined;
  }
  const named = `${element.getAttribute('class') ?? ''} ${element.querySelector('code')?.getAttribute('class') ?? ''}`;
  const language = /(?:^|\s)(?:language|lang)-([\w#+.-]{1,64})(?:\s|$)/.exec(named)?.[1];
  return { kind: 'code', text: trimmed, language };
}

// A table, or, for one that only lays a page out (a single cell, a table inside a table, one marked as presentation),
// the blocks of its cells.
function tableBlocks(reading: Reading, table: Element, context: Context, depth: number): readonly PasteBlock[] {
  assert(table.localName === 'table', 'Paste: only a table is read as one');
  const rows = Array.from(table.querySelectorAll('tr')).filter((row) => row.closest('table') === table);
  const cellsOf = (row: Element) => Array.from(row.children).filter((child) => child.localName === 'td' || child.localName === 'th');
  const count = rows.reduce((total, row) => total + cellsOf(row).length, 0);
  const layout = count <= 1 || table.getAttribute('role') === 'presentation' || table.querySelector('table') !== null || count > reading.cellsLeft();
  const readCell = (cell: Element) => readBlocks(reading, Array.from(cell.childNodes), contextOf(cell, context), depth + 1);
  if (layout) {
    const own = Array.from(table.children).filter((child) => child.localName !== 'tbody' && child.localName !== 'thead' && child.localName !== 'tfoot');
    const loose = own.filter((child) => child.localName !== 'tr').flatMap((child) => readBlocks(reading, [child], context, depth + 1));
    return [...loose, ...rows.flatMap((row) => cellsOf(row).flatMap(readCell))];
  }
  reading.takeCells(count);
  const written = rows
    .map((row) =>
      cellsOf(row).map((cell): PasteCell => ({
        blocks: readCell(cell),
        header: cell.localName === 'th' || row.parentElement?.localName === 'thead',
        columns: spanOf(cell, 'colspan'),
        rows: spanOf(cell, 'rowspan'),
        align: alignOf(cell),
      })),
    )
    .filter((row) => row.length > 0);
  const named = Array.from(table.children).find((child) => child.localName === 'caption');
  const [first] = named === undefined ? [] : readBlocks(reading, Array.from(named.childNodes), context, depth + 1);
  const caption = first?.kind === 'paragraph' ? first.content : [];
  return written.length === 0 ? [] : [{ kind: 'table', rows: written, caption }];
}

function spanOf(cell: Element, name: 'colspan' | 'rowspan'): number {
  const value = Number(cell.getAttribute(name) ?? '1');
  const span = Number.isSafeInteger(value) && value > 1 ? Math.min(value, PASTE_LIMITS.spanMax) : 1;
  assert(span >= 1, 'Paste: a cell covers at least its own place');
  assert(span <= PASTE_LIMITS.spanMax, 'Paste: a merged cell covers a bounded run');
  return span;
}

// Only a column set to the right or the middle says anything; left is how text sits anyway.
function alignOf(cell: Element): PasteAlign {
  const named = /(?:^|\s)align-(left|center|right)(?:\s|$)/.exec(cell.getAttribute('class') ?? '')?.[1];
  const paragraph = cell.querySelector('p');
  const value = (
    named ??
    (styleValue(cell, 'text-align') ||
      (cell.getAttribute('align') ?? '') ||
      (paragraph === null ? '' : styleValue(paragraph, 'text-align') || (paragraph.getAttribute('align') ?? '')))
  ).toLowerCase();
  if (value === 'center' || value === 'right') {
    return value;
  }
  return named === 'left' ? 'left' : undefined;
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

function imageOf(reading: Reading, element: Element): PasteImage | undefined {
  const size = (name: 'width' | 'height') => {
    const value = Number.parseFloat(element.getAttribute(name) ?? '');
    return Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value), 10_000) : undefined;
  };
  const width = size('width');
  const height = size('height');
  // A page's counting pixel is no picture.
  if ((width !== undefined && width <= 2) || (height !== undefined && height <= 2)) {
    return undefined;
  }
  // An image copied from this editor says the address it is written with beside the one it is shown at.
  const written = element.getAttribute('data-stacki-src') ?? element.getAttribute('src') ?? '';
  const alt = (element.getAttribute('alt') ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, PASTE_LIMITS.altCharsMax);
  const source = reading.pictures.get(element) ?? imageSource(written);
  return source === undefined ? undefined : { alt, source, width: width ?? 0, height: height ?? 0 };
}

/** What an image's address stands for. Undefined for an image with no address at all. */
export function imageSource(address: string): PasteImageSource | undefined {
  const text = address.trim();
  if (text === '') {
    return undefined;
  }
  if (/^data:/i.test(text)) {
    const data = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.exec(text);
    return data === null ? { kind: 'refused' } : { kind: 'data', base64: text.slice(data[0].length).replace(/\s+/g, '') };
  }
  if (text.length > PASTE_LIMITS.addressCharsMax) {
    return { kind: 'refused' };
  }
  if (/^https:\/\//i.test(text)) {
    return { kind: 'remote', url: text };
  }
  if (text.startsWith('//')) {
    return { kind: 'remote', url: `https:${text}` };
  }
  // `http:` may be the project's own preview, which the editor knows; every other scheme names nothing it may read.
  if (/^http:\/\//i.test(text)) {
    return { kind: 'address', address: text };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) || /[\u0000-\u001f]/.test(text)) {
    return { kind: 'refused' };
  }
  assert(!/^(?:file|data|blob|javascript):/i.test(text), 'Paste: an address kept for lookup names no other scheme');
  assert(!text.startsWith('//'), 'Paste: an address kept for lookup names no other host without a scheme');
  return { kind: 'address', address: text };
}

// ---------------------------------------------------------------------------
// Tidying
// ---------------------------------------------------------------------------

/** A line as it shows: runs of one kind joined, spaces collapsed, none at either end, no break with nothing after it. */
export function tidyInline(content: readonly PasteInline[]): readonly PasteInline[] {
  const joined: PasteInline[] = [];
  let spaced = true;
  for (const inline of content) {
    if (inline.kind !== 'text') {
      if (inline.kind === 'break') {
        trimEnd(joined);
      }
      joined.push(inline);
      spaced = inline.kind === 'break';
      continue;
    }
    // A non-breaking space beside a space is only how the source kept two spaces; on its own it is the writer's.
    let text = inline.text.replace(/ (?= )|(?<= ) /g, ' ').replace(/ {2,}/g, ' ');
    if (spaced) {
      text = text.replace(/^ /, '');
    }
    if (text === '') {
      continue;
    }
    spaced = text.endsWith(' ');
    const last = joined.at(-1);
    if (last?.kind === 'text' && last.href === inline.href && sameMarks(last.marks, inline.marks)) {
      joined.splice(-1, 1, { ...last, text: last.text + text });
    } else {
      joined.push({ ...inline, text });
    }
  }
  trimEnd(joined);
  while (joined[0]?.kind === 'break') {
    joined.shift();
  }
  while (joined.at(-1)?.kind === 'break') {
    joined.pop();
    trimEnd(joined);
  }
  assert(joined.at(-1)?.kind !== 'break', 'Paste: a line ends with no break');
  assert(
    joined.every((inline) => inline.kind !== 'text' || inline.text !== ''),
    'Paste: no run of words is empty, so neighbours always merge',
  );
  const shows = joined.some((inline) => inline.kind === 'image' || (inline.kind === 'text' && inline.text.replaceAll('\u00a0', ' ').trim() !== ''));
  return shows ? joined : [];
}

function trimEnd(joined: PasteInline[]): void {
  const last = joined.at(-1);
  if (last?.kind === 'text') {
    const text = last.text.replace(/ +$/, '');
    if (text === '') {
      joined.pop();
    } else {
      joined.splice(-1, 1, { ...last, text });
    }
  }
}

function sameMarks(left: readonly PasteMark[], right: readonly PasteMark[]): boolean {
  return left.length === right.length && left.every((mark, index) => right[index] === mark);
}

export function plainText(content: readonly PasteInline[]): string {
  return content.map((inline) => (inline.kind === 'text' ? inline.text : inline.kind === 'break' ? '\n' : '')).join('');
}

// Word's list paragraphs gathered into the lists they draw, and lines of code into their blocks.
function gathered(raw: readonly Raw[]): readonly PasteBlock[] {
  const blocks: PasteBlock[] = [];
  for (let index = 0; index < raw.length;) {
    const block = raw[index];
    assert(block !== undefined, 'Paste: a block exists at its index');
    if (block.kind === 'codeLine') {
      const lines: string[] = [];
      for (let next = raw[index]; next?.kind === 'codeLine'; next = raw[index]) {
        lines.push(next.text);
        index += 1;
      }
      blocks.push({ kind: 'code', text: lines.join('\n').replaceAll('\u00a0', ' '), language: undefined });
    } else if (block.kind === 'listLine') {
      const lines: ListLine[] = [];
      for (let next = raw[index]; next?.kind === 'listLine'; next = raw[index]) {
        lines.push(next);
        index += 1;
      }
      blocks.push(...listsOf(lines));
    } else {
      blocks.push(block);
      index += 1;
    }
  }
  return blocks;
}

interface OpenList {
  readonly level: number;
  readonly list: string;
  readonly block: { readonly kind: 'list'; readonly ordered: boolean; readonly start: number; readonly items: { blocks: PasteBlock[]; task: undefined }[] };
}

// Lines at their levels as nested lists: a deeper line opens a list inside the item before it.
function listsOf(lines: readonly ListLine[]): readonly PasteBlock[] {
  const top: PasteBlock[] = [];
  const open: OpenList[] = [];
  for (const line of lines) {
    while ((open.at(-1)?.level ?? 0) > line.level) {
      open.pop();
    }
    let current = open.at(-1);
    // Another list, or the other kind of marker, at the same level is a list of its own.
    if (
      current !== undefined &&
      current.level === line.level &&
      (current.block.ordered !== line.ordered || (open.length === 1 && current.list !== line.list))
    ) {
      open.pop();
      current = open.at(-1);
    }
    if (current === undefined || current.level < line.level) {
      const next: OpenList = { level: line.level, list: line.list, block: { kind: 'list', ordered: line.ordered, start: line.start, items: [] } };
      const parent = current?.block.items.at(-1);
      if (parent === undefined) {
        top.push(next.block);
      } else {
        parent.blocks.push(next.block);
      }
      open.push(next);
      current = next;
    }
    assert(current.level === line.level, 'Paste: a line joins the list of its own level');
    current.block.items.push({ blocks: [{ kind: 'paragraph', content: line.content }], task: undefined });
    assert(open.length <= PASTE_LIMITS.nestingMax, 'Paste: lists nest within their bound');
  }
  assert(top.length > 0, 'Paste: list lines make at least one list');
  return top;
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

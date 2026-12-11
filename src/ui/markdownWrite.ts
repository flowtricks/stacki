// The rich text editor's HTML written back as Markdown (markdownBlocks.ts reads
// it). The editor shows every block of the body as one element; each element it
// still shows exactly as it was rendered is written as that block's own bytes,
// with the blank lines that stood before it. Only the blocks the person changed,
// added or typed into are printed, in the style the rest of the document uses:
// its bullet, fence, emphasis marker, paragraph width and link spellings.
//
// Matching is by the element's HTML: the blocks as rendered and the elements as
// edited are both serialised by the same DOM, so an untouched block compares
// equal however the editor treated its neighbours. The longest common subsequence
// pairs them, so a block moved, inserted or removed leaves the others matched.
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import {
  ASTRO_IMAGE_ATTRIBUTE,
  NOTE_ATTRIBUTE,
  NOTE_CLASS,
  NOTE_REF_CLASS,
  astroImageTag,
  figureMarkdown,
  importNameFor,
  importedAddress,
  importsImage,
  parseAstroImageData,
} from '../../shared/page/markdownAstro';
import { alignedTable, isAlignedTable, type TableAlign } from './markdownTables';
import {
  HTML_BLOCK_CLASS,
  KEPT_CLASS,
  MDX_COMPONENT_CLASS,
  MDX_EXPRESSION_CLASS,
  MDX_IMPORTS_CLASS,
  MDX_INLINE_COMPONENT_CLASS,
  inlineComponentEnd,
  expressionEnd,
  TASK_CLASS,
  TASK_DONE_CLASS,
  imageKey,
  printDocument,
  tableShape,
  type MarkdownDocument,
  type MarkdownImage,
  type MarkdownItem,
  type MarkdownStyle,
} from './markdownBlocks';

export const MARKDOWN_WRITE_LIMITS = {
  /** The block pairs the exact matcher's table holds; a larger rewrite is matched in one pass instead. */
  matchCellsMax: 4_000_000,
} as const;

/** The edited HTML as Markdown, keeping every unchanged block of `base` byte for byte. */
export function markdownFromHTML(html: string, base: MarkdownDocument, document: Document): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const units = unitsOf([...template.content.childNodes]);
  const originals = base.blocks.map((placed) => normalizedHTML(placed.block.html, document));
  const matches = matchBlocks(
    originals,
    units.map((unit) => unit.key),
  );
  const imports: ImportPlan = { known: base.style.imports, added: new Map(), components: new Set() };
  const writer: Writer = { style: base.style, items: reusableItems(base, document), delimiters: tableDelimiters(base), replaced: '', imports };
  // A Windows file keeps its line endings in the blocks an edit rewrites too.
  const eol = printDocument(base).includes('\r\n') ? '\r\n' : '\n';
  const matchedOriginals = new Set(matches.values());
  let markdown = base.lead;
  let previous: number | undefined;
  // Set after a block that stood in no original's place: the next original is not "together" with the one before it.
  let afterNew = false;
  let written = 0;
  for (const [at, unit] of units.entries()) {
    const matched = matches.get(at);
    // An edited block in the place of an original one that matched nothing replaces it, and keeps its gap.
    const next = previous === undefined ? 0 : previous + 1;
    const replacing = matched === undefined && next < base.blocks.length && !matchedOriginals.has(next) ? next : undefined;
    const original = matched ?? replacing;
    const placed = original === undefined ? undefined : base.blocks[original];
    const rewriter: Writer = { ...writer, replaced: placed?.block.source ?? '' };
    const text = matched === undefined ? unheld(writeUnit(unit, rewriter, 0)).replace(/\r?\n/g, eol) : (placed?.block.source ?? '');
    if (text === '') {
      continue;
    }
    // Two blocks that stood together keep the lines between them; anything else is one blank line.
    const together =
      !afterNew && placed !== undefined && original !== undefined && (previous === undefined ? original === 0 && written === 0 : original === previous + 1);
    // A kept block ends on its own `\r`; the line break after it is only the `\n`.
    const ending = markdown.endsWith('\r');
    const gap =
      written === 0 ? '' : together ? (eol === '\r\n' && placed.gap.startsWith('\n') && !ending ? '\r' : '') + placed.gap : (ending ? '\n' : eol) + eol;
    markdown += gap + text;
    previous = original ?? previous;
    afterNew = original === undefined;
    written += 1;
  }
  assert(matchedOriginals.size === matches.size, 'Each original block matches at most one unit');
  // A rewritten last block of a Windows file ends its line as the block it replaced did.
  const carriage = eol === '\r\n' && base.trail.startsWith('\n') && written > 0 && !markdown.endsWith('\r') ? '\r' : '';
  const result = markdown + (base.blocks.length > 0 ? carriage + base.trail : written > 0 ? eol : '');
  assert(written > 0 || result.trim() === '', 'A body with no blocks writes no text');
  if (matches.size === base.blocks.length && matches.size === units.length) {
    assert(result === printDocument(base), 'An unchanged body writes back byte for byte');
  }
  return withImports(result, base, imports, eol);
}

// The imports an `<Image />` the edit wrote needs and the body lacks: Astro's component, and each file it shows. They go
// ahead of the body's first block, beside the imports it has.
function withImports(markdown: string, base: MarkdownDocument, imports: ImportPlan, eol: string): string {
  const lines: string[] = [];
  if (imports.components.has('Image')) {
    if (!importsImage(markdown)) {
      lines.push("import { Image } from 'astro:assets';");
    }
  }
  for (const [address, name] of imports.added) {
    lines.push(`import ${name} from ${singleQuoted(address)};`);
  }
  if (lines.length === 0) {
    return markdown;
  }
  const head = markdown.slice(0, base.lead.length);
  const body = markdown.slice(base.lead.length);
  const separator = /^import[ \t]/.test(body) ? eol : eol + eol;
  const result = head + lines.join(eol) + (body === '' ? eol : separator + body);
  assert(result.length > markdown.length, 'withImports: imports are added, never taken');
  assert(result.endsWith(body), 'withImports: the body follows its imports unchanged');
  return result;
}

// A JavaScript string literal in single quotes, the quote MDX imports are written with, that reads back as `text`.
// Every character that ends or bends the literal is escaped in one pass, the backslash first among them: escaping only
// the quote would let `a\'` close the string early, and `\b` in a path would read as a backspace.
const SINGLE_QUOTED_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  "'": "\\'",
  '\n': '\\n',
  '\r': '\\r',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

function singleQuoted(text: string): string {
  const body = text.replace(/[\\'\n\r\u2028\u2029]/g, (character) => SINGLE_QUOTED_ESCAPES[character] ?? character);
  assert(!/(?<!\\)(?:\\\\)*'/.test(body), 'singleQuoted: every quote in the body is escaped');
  return `'${body}'`;
}

/** HTML as the DOM serialises it, so rendered and edited blocks compare alike. */
export function normalizedHTML(html: string, document: Document): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.innerHTML;
}

// ---------------------------------------------------------------------------
// Units and matching
// ---------------------------------------------------------------------------

/** A top-level block element, or a run of loose inline content read as a paragraph. */
type Unit =
  | { readonly kind: 'block'; readonly element: Element; readonly key: string }
  | { readonly kind: 'inline'; readonly nodes: readonly Node[]; readonly key: string };

const BLOCK_TAGS = new Set('p div h1 h2 h3 h4 h5 h6 ul ol li blockquote pre hr table figure'.split(' '));

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function isText(node: Node): node is Text {
  return node.nodeType === 3;
}

function unitsOf(nodes: readonly Node[]): readonly Unit[] {
  const units: Unit[] = [];
  let inline: Node[] = [];
  const flush = (): void => {
    if (inline.some((node) => !isText(node) || node.data.trim() !== '')) {
      // An inline run never matches a block: the key cannot be an element's HTML.
      units.push({ kind: 'inline', nodes: inline, key: `\u0000${inline.map((node) => node.textContent ?? '').join('')}` });
    }
    inline = [];
  };
  for (const node of nodes) {
    if (isElement(node) && BLOCK_TAGS.has(node.localName)) {
      flush();
      units.push({ kind: 'block', element: node, key: node.outerHTML });
    } else if (isElement(node) || isText(node)) {
      inline.push(node);
    }
  }
  flush();
  assert(units.length <= nodes.length, 'Units never outnumber the nodes they group');
  return units;
}

/** Which original block each edited unit is, by the longest common subsequence. */
function matchBlocks(originals: readonly string[], edited: readonly string[]): ReadonlyMap<number, number> {
  const matches = new Map<number, number>();
  let head = 0;
  while (head < originals.length && head < edited.length && originals[head] === edited[head]) {
    matches.set(head, head);
    head += 1;
  }
  let tail = 0;
  while (tail < originals.length - head && tail < edited.length - head && originals[originals.length - 1 - tail] === edited[edited.length - 1 - tail]) {
    matches.set(edited.length - 1 - tail, originals.length - 1 - tail);
    tail += 1;
  }
  const middleOriginals = originals.slice(head, originals.length - tail);
  const middleEdited = edited.slice(head, edited.length - tail);
  const exact = middleOriginals.length * middleEdited.length <= MARKDOWN_WRITE_LIMITS.matchCellsMax;
  const pairs = exact ? longestCommon(middleOriginals, middleEdited) : inOrderCommon(middleOriginals, middleEdited);
  for (const [editedAt, originalAt] of pairs) {
    matches.set(head + editedAt, head + originalAt);
  }
  assert(matches.size <= Math.min(originals.length, edited.length), 'Each block matches at most once');
  return matches;
}

// Pairs (edited index, original index) for a body too large for the table: each edited block takes the next unused
// original that reads the same, so unchanged blocks keep their bytes however long the body is. Linear in both.
function inOrderCommon(originals: readonly string[], edited: readonly string[]): readonly (readonly [number, number])[] {
  const places = new Map<string, number[]>();
  for (let index = originals.length - 1; index >= 0; index -= 1) {
    const html = originals[index] ?? '';
    const held = places.get(html);
    if (held === undefined) {
      places.set(html, [index]);
    } else {
      held.push(index);
    }
  }
  const pairs: (readonly [number, number])[] = [];
  let used = -1;
  for (const [editedAt, html] of edited.entries()) {
    // Places are held last first, so the end of the list is the earliest still ahead.
    const held = places.get(html) ?? [];
    while (held.length > 0 && (held.at(-1) ?? 0) <= used) {
      held.pop();
    }
    const originalAt = held.pop();
    if (originalAt !== undefined) {
      pairs.push([editedAt, originalAt]);
      used = originalAt;
    }
  }
  return pairs;
}

// Pairs (edited index, original index) of a longest common subsequence.
function longestCommon(originals: readonly string[], edited: readonly string[]): readonly (readonly [number, number])[] {
  const rows = originals.length + 1;
  const columns = edited.length + 1;
  const lengths = new Uint32Array(rows * columns);
  for (let i = originals.length - 1; i >= 0; i -= 1) {
    for (let j = edited.length - 1; j >= 0; j -= 1) {
      lengths[i * columns + j] =
        originals[i] === edited[j]
          ? (lengths[(i + 1) * columns + j + 1] ?? 0) + 1
          : Math.max(lengths[(i + 1) * columns + j] ?? 0, lengths[i * columns + j + 1] ?? 0);
    }
  }
  const pairs: (readonly [number, number])[] = [];
  let i = 0;
  let j = 0;
  while (i < originals.length && j < edited.length) {
    if (originals[i] === edited[j]) {
      pairs.push([j, i]);
      i += 1;
      j += 1;
    } else if ((lengths[(i + 1) * columns + j] ?? 0) >= (lengths[i * columns + j + 1] ?? 0)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  assert(pairs.length <= Math.min(originals.length, edited.length), 'A common subsequence is no longer than either side');
  return pairs;
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

interface Writer {
  readonly style: MarkdownStyle;
  /** A top-level list item's or table row's HTML → its own lines, reused where it is unchanged. */
  readonly items: ReadonlyMap<string, MarkdownItem>;
  /** A table's column alignments (`tableKey`) → the delimiter row the document wrote for them. */
  readonly delimiters: ReadonlyMap<string, string>;
  /** The source of the block being rewritten, whose own spellings come first; empty for a new block. */
  readonly replaced: string;
  /** The imports an MDX body has, and the ones the edit adds: shared by every block of one write. */
  readonly imports: ImportPlan;
}

/** The one mutable part of a write: it is created by markdownFromHTML and filled as `<Image />`s are written. */
interface ImportPlan {
  /** Path → name, as the body imports them. */
  readonly known: ReadonlyMap<string, string>;
  /** Path → name, imports the write adds. */
  readonly added: Map<string, string>;
  /** Holds `Image` once a written `<Image />` needs Astro's component imported. */
  readonly components: Set<'Image'>;
}

// An image's own bytes pass through a paragraph's layout as one word: its spaces and
// line breaks are held as noncharacters no wrap or trim touches, then put back.
const HELD_SPACE = '\uFDD0';
const HELD_BREAK = '\uFDD1';

function held(source: string): string {
  return source.replace(/ /g, HELD_SPACE).replace(/\r?\n/g, HELD_BREAK);
}

function unheld(text: string): string {
  return text.replaceAll(HELD_SPACE, ' ').replaceAll(HELD_BREAK, '\n');
}

function tableDelimiters(base: MarkdownDocument): ReadonlyMap<string, string> {
  const delimiters = new Map<string, string>();
  for (const placed of base.blocks) {
    const delimiter = placed.block.kind === 'table' ? placed.block.items[1] : undefined;
    if (delimiter !== undefined) {
      const key = tableKey(tableShape(delimiter.source));
      if (!delimiters.has(key)) {
        delimiters.set(key, delimiter.source.replace(/\r$/, ''));
      }
    }
  }
  return delimiters;
}

function tableKey(aligns: readonly (string | undefined)[]): string {
  return aligns.map((align) => align ?? '-').join(',');
}

function reusableItems(base: MarkdownDocument, document: Document): ReadonlyMap<string, MarkdownItem> {
  const items = new Map<string, MarkdownItem>();
  for (const placed of base.blocks) {
    for (const item of placed.block.items) {
      const key = normalizedHTML(item.html, document);
      if (!items.has(key)) {
        items.set(key, item);
      }
    }
  }
  return items;
}

function writeUnit(unit: Unit, writer: Writer, depth: number): string {
  switch (unit.kind) {
    case 'inline':
      return paragraphMarkdown(unit.nodes, writer, 0);
    case 'block':
      return blockMarkdown(unit.element, writer, depth);
    default: {
      const exhaustive: never = unit;
      return exhaustive;
    }
  }
}

function blockMarkdown(element: Element, writer: Writer, depth: number): string {
  const children = [...element.childNodes];
  if (depth > LIMITS.treeDepthMax) {
    return paragraphText(escapeText(collapse(element.textContent ?? '')), writer.style, 0);
  }
  switch (element.localName) {
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return headingMarkdown(element, writer);
    case 'pre':
      return codeMarkdown(element, writer.style);
    case 'blockquote':
      return quoteMarkdown(children, writer, depth);
    case 'ul':
    case 'ol':
      return listMarkdown(element, writer, depth);
    case 'hr':
      return writer.style.rule;
    case 'table':
      return tableMarkdown(element, writer);
    case 'figure':
      return figureBlock(element, writer);
    case 'div':
      if (element.classList.contains(NOTE_CLASS)) {
        return noteMarkdown(element, writer);
      }
      return defaultBlock(element, children, writer, depth);
    default:
      return defaultBlock(element, children, writer, depth);
  }
}

// A paragraph, or a `div` the editor made: holding blocks, it is written as them.
function defaultBlock(element: Element, children: readonly Node[], writer: Writer, depth: number): string {
  assert(element.localName !== 'figure', 'defaultBlock: a figure is written as one');
  if (children.some((child) => isElement(child) && BLOCK_TAGS.has(child.localName))) {
    return blocksMarkdown(children, writer, depth + 1);
  }
  return paragraphMarkdown(children, writer, 0);
}

// A figure: its image as Markdown (or an `<Image />`) set apart by blank lines, then its caption as HTML text.
function figureBlock(figure: Element, writer: Writer): string {
  const caption = figure.querySelector('figcaption');
  const image = [...figure.childNodes].filter((node) => node !== caption);
  const written = unheld(inlineMarkdown(image, writer, 0)).trim();
  if (written === '') {
    return '';
  }
  const text = collapse(caption?.textContent ?? '').trim();
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[{}]/g, (brace) => `{'${brace}'}`);
  return figureMarkdown(written, escaped);
}

// A footnote's note: `[^label]: ` and its first paragraph, then each other paragraph indented four spaces.
function noteMarkdown(note: Element, writer: Writer): string {
  const label = note.getAttribute(NOTE_ATTRIBUTE) ?? '';
  assert(label !== '', 'A note has its label');
  const paragraphs = [...note.children].filter((child) => child.localName === 'p' || child.localName === 'div');
  const texts = (paragraphs.length === 0 ? [note] : paragraphs)
    .map((paragraph) => unheld(inlineMarkdown([...paragraph.childNodes], writer, 0)).trim())
    .filter((text) => text !== '');
  const [first = '', ...rest] = texts;
  const continued = rest.map((text) => text.replace(/^/gm, '    '));
  return [`[^${label}]: ${first}`.trimEnd(), ...continued].join('\n\n');
}

function blocksMarkdown(nodes: readonly Node[], writer: Writer, depth: number): string {
  return unitsOf(nodes)
    .map((unit) => writeUnit(unit, writer, depth))
    .filter((text) => text !== '')
    .join('\n\n');
}

function headingMarkdown(element: Element, writer: Writer): string {
  const { style } = writer;
  const level = Number.parseInt(element.localName.slice(1), 10);
  assert(level >= 1, 'A heading is level one or deeper');
  assert(level <= 6, 'A heading is level six or shallower');
  const text = inlineMarkdown([...element.childNodes], writer, 0)
    .replace(/\s*\n\s*/g, ' ')
    .trim();
  if (text === '') {
    return '';
  }
  if (style.setext && level <= 2) {
    return `${text}\n${(level === 1 ? '=' : '-').repeat(Math.max(3, Math.min(text.length, 80)))}`;
  }
  return `${'#'.repeat(level)} ${text}`;
}

// A kept block and a raw HTML block are their own text again. A code block is fenced as it was (`data-fence`, with its
// whole info string, `data-info`), or in the document's fence when it is new; a fence grows past any run of its
// character inside the code, so the code can never close it early.
function codeMarkdown(element: Element, style: MarkdownStyle): string {
  const text = codeText(element).replace(/\n$/, '');
  if (
    element.classList.contains(KEPT_CLASS) ||
    element.classList.contains(HTML_BLOCK_CLASS) ||
    element.classList.contains(MDX_COMPONENT_CLASS) ||
    element.classList.contains(MDX_IMPORTS_CLASS)
  ) {
    return text;
  }
  const code = element.querySelector('code');
  const language = /(?:^|\s)language-([\w#+.-]+)/.exec(`${code?.getAttribute('class') ?? ''} ${element.getAttribute('class') ?? ''}`)?.[1];
  const info = codeInfo(language, element.getAttribute('data-info') ?? undefined, style);
  const own = /^(`{3,}|~{3,})$/.exec(element.getAttribute('data-fence') ?? '')?.[1];
  const character = own === undefined ? style.fence : own.startsWith('~') ? '~' : '`';
  const longest = Math.max(0, ...[...text.matchAll(character === '`' ? /`+/g : /~+/g)].map((match) => match[0].length));
  const fence = character.repeat(Math.max(own?.length ?? 3, longest + 1));
  assert(fence.length >= 3, 'A fence is at least three marks');
  assert(!text.split('\n').some((line) => line.trim() === fence), 'No line of the code closes its fence');
  return text === '' ? `${fence}${info}\n${fence}` : `${fence}${info}\n${text}\n${fence}`;
}

/**
 * A code block's info string: its own (`data-info`) with the language the block now has in front, so a meta such as
 * `title="x"` outlives a change of language; a block without one takes the info the document wrote that language with.
 */
export function codeInfo(language: string | undefined, own: string | undefined, style: Pick<MarkdownStyle, 'infos'>): string {
  const written = own?.trim() ?? '';
  if (written === '') {
    return language === undefined ? '' : (style.infos.get(language) ?? language);
  }
  // The space the fence and its info were written apart with (`~~~ {1,3}`) stays.
  const leading = /^\s*/.exec(own ?? '')?.[0] ?? '';
  const first = written.split(/\s/, 1)[0] ?? '';
  // A meta with no language before it (`~~~ {1,3}`) is all meta.
  const named = !first.startsWith('{') && !first.includes('=');
  const meta = named ? written.slice(first.length).trimStart() : written;
  if (language === undefined) {
    // A named meta with its language gone would read as the language (`title="x"`), so it goes with it.
    return named ? '' : leading + meta;
  }
  return leading + (meta === '' ? language : `${language} ${meta}`);
}

// The text of a code block, with the line breaks the editor wrote as elements.
function codeText(node: Node, depth = 0): string {
  if (depth > LIMITS.treeDepthMax) {
    return node.textContent ?? '';
  }
  let text = '';
  for (const child of node.childNodes) {
    if (isText(child)) {
      text += child.data;
    } else if (isElement(child) && child.localName === 'br') {
      text += '\n';
    } else if (isElement(child)) {
      const inner = codeText(child, depth + 1);
      if ((child.localName === 'div' || child.localName === 'p') && text !== '' && !text.endsWith('\n')) {
        text += '\n';
      }
      text += inner;
    }
  }
  return text;
}

function quoteMarkdown(children: readonly Node[], writer: Writer, depth: number): string {
  const inner = blocksMarkdown(children, writer, depth + 1);
  if (inner === '') {
    return '';
  }
  return inner
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
}

function listMarkdown(list: Element, writer: Writer, depth: number): string {
  const { style } = writer;
  const ordered = list.localName === 'ol';
  const start = ordered ? Number.parseInt(list.getAttribute('start') ?? '1', 10) : 1;
  const first = Number.isSafeInteger(start) && start >= 0 ? start : 1;
  const items = [...list.children];
  const loose = items.some((item) => [...item.children].some((child) => child.localName === 'p'));
  const written = items.map((item, at) => {
    const marker = ordered ? `${first + at}${style.delimiter} ` : `${style.bullet} `;
    const reused = depth === 0 ? (reusedItem(item.outerHTML, marker, writer) ?? toggledItem(item, marker, writer)) : undefined;
    return reused ?? itemMarkdown(item, marker, writer, depth);
  });
  assert(written.length === items.length, 'Every item is written');
  return written.join(loose ? '\n\n' : '\n');
}

// An unchanged top-level item keeps its lines, when its marker is the one it would get.
function reusedItem(html: string, marker: string, writer: Writer): string | undefined {
  const item = writer.items.get(html);
  if (item === undefined) {
    return undefined;
  }
  const written = item.source.trimStart();
  return written.startsWith(marker.trimEnd()) && item.source.length - written.length === 0 ? item.source : undefined;
}

// A task item whose only change is its tick keeps its lines, with the box flipped.
function toggledItem(item: Element, marker: string, writer: Writer): string | undefined {
  if (!item.classList.contains(TASK_CLASS)) {
    return undefined;
  }
  const flipped = item.cloneNode(true);
  assert(isElement(flipped), 'A cloned item is an element');
  flipped.classList.toggle(TASK_DONE_CLASS);
  const original = reusedItem(flipped.outerHTML, marker, writer);
  if (original === undefined) {
    return undefined;
  }
  const done = item.classList.contains(TASK_DONE_CLASS);
  const toggled = original.replace(/^(\s*(?:[-+*]|\d{1,9}[.)])[ \t]+)\[[ xX]\]/, `$1[${done ? 'x' : ' '}]`);
  assert(toggled.length === original.length, 'Flipping a box keeps the item its length');
  return toggled;
}

function itemMarkdown(item: Element, marker: string, writer: Writer, depth: number): string {
  if (item.classList.contains(TASK_CLASS)) {
    // The box follows the marker; the item's content lines up under the marker as before.
    const box = item.classList.contains(TASK_DONE_CLASS) ? '[x] ' : '[ ] ';
    const plain = item.cloneNode(true);
    assert(isElement(plain), 'A cloned item is an element');
    plain.removeAttribute('class');
    const written = plainItemMarkdown(plain, marker, writer, depth);
    return written.length > marker.trimEnd().length ? marker + box + written.slice(marker.length) : `${marker}${box.trimEnd()}`;
  }
  return plainItemMarkdown(item, marker, writer, depth);
}

// An item without a task box: its blocks under its marker. Nesting is bounded by the writer's depth.
function plainItemMarkdown(item: Element, marker: string, writer: Writer, depth: number): string {
  assert(depth <= LIMITS.treeDepthMax + 1, 'An item is written inside the depth bound');
  const indent = ' '.repeat(marker.length);
  const children = item.localName === 'li' ? [...item.childNodes] : [item];
  const loose = [...item.children].some((child) => child.localName === 'p');
  const parts = unitsOf(children)
    .map((unit) => (unit.kind === 'inline' ? paragraphMarkdown(unit.nodes, writer, marker.length) : blockMarkdown(unit.element, writer, depth + 1)))
    .filter((text) => text !== '');
  if (parts.length === 0) {
    return marker.trimEnd();
  }
  const body = parts.join(loose ? '\n\n' : '\n');
  return body
    .split('\n')
    .map((line, at) => (at === 0 ? marker + line : line === '' ? '' : indent + line))
    .join('\n');
}

// An edited table: rows still shown as they were keep their bytes, and so does
// the delimiter row while the columns keep their alignment; the rest is printed
// as `| a | b |` rows. Pipes in a cell are escaped, line breaks are written as `<br>`.
function tableMarkdown(table: Element, writer: Writer): string {
  const rows = [...table.querySelectorAll('tr')].filter((row) => row.closest('table') === table);
  const header = rows[0];
  if (header === undefined) {
    return '';
  }
  const aligns = [...header.children].map((cell) => cellAlign(cell.getAttribute('class') ?? ''));
  const columns = aligns.length;
  assert(columns > 0, 'A table row has a cell');
  const line = (row: Element): string => {
    const reused = writer.items.get(row.outerHTML);
    if (reused !== undefined && !reused.source.includes('\n')) {
      return reused.source.replace(/\r$/, '');
    }
    const cells = [...row.children].slice(0, columns).map((cell) => cellMarkdown(cell, writer));
    while (cells.length < columns) {
      cells.push('');
    }
    return `| ${cells.join(' | ')} |`;
  };
  if (writer.replaced === '' || isAlignedTable(writer.replaced)) {
    // A new table, or one the document lines up: every row is printed again, padded to its columns.
    const cells = rows.map((row) => {
      const written = [...row.children].slice(0, columns).map((cell) => cellMarkdown(cell, writer));
      return [...written, ...Array.from({ length: columns - written.length }, () => '')];
    });
    return alignedTable(cells, aligns);
  }
  const delimiter =
    writer.delimiters.get(tableKey(aligns)) ??
    `| ${aligns.map((align) => (align === 'center' ? ':---:' : align === 'right' ? '---:' : align === 'left' ? ':---' : '---')).join(' | ')} |`;
  const lines = [line(header), delimiter, ...rows.slice(1).map(line)];
  assert(lines.length === rows.length + 1, 'Every row and the delimiter are written');
  return lines.join('\n');
}

function cellAlign(classes: string): TableAlign {
  const align = /(?:^|\s)align-(left|center|right)(?:\s|$)/.exec(classes)?.[1];
  return align === 'left' || align === 'center' || align === 'right' ? align : undefined;
}

// A cell is one line of Markdown: a break inside it is written as the `<br>` a cell may hold, so lines stay apart.
function cellMarkdown(cell: Element, writer: Writer): string {
  return inlineMarkdown([...cell.childNodes], writer, 0)
    .trim()
    .replace(/(?:\s*(?:\\\n|\n))+\s*/g, '<br>')
    .replace(/(?<!\\)\|/g, '\\|')
    .trim();
}

// ---------------------------------------------------------------------------
// Paragraphs and inline text
// ---------------------------------------------------------------------------

function paragraphMarkdown(nodes: readonly Node[], writer: Writer, indent: number): string {
  return paragraphText(inlineMarkdown(nodes, writer, 0), writer.style, indent);
}

// Inline Markdown laid out as a paragraph: hard breaks kept, wrapped as the document wraps.
function paragraphText(inline: string, style: MarkdownStyle, indent: number): string {
  const segments = inline.split('\n').map((segment) => segment.trim());
  while (segments.length > 0 && segments[segments.length - 1] === '') {
    segments.pop();
  }
  while (segments.length > 0 && segments[0] === '') {
    segments.shift();
  }
  if (segments.length === 0) {
    return '';
  }
  const width = style.wrapColumns === undefined ? undefined : Math.max(20, style.wrapColumns - indent);
  const lines = segments.map((segment) => wrapLine(segment, width).map(escapeLineStart).join('\n'));
  return lines.join('\\\n');
}

// A word that would start a block at the start of a line.
const BLOCK_WORD = /^(?:#{1,6}|[-+*]|\d{1,9}[.)]|=+|-+|>.*|`{3,}.*|~{3,}.*)$/;

function escapeLineStart(line: string): string {
  const word = line.split(' ')[0] ?? '';
  if (!BLOCK_WORD.test(word)) {
    return line;
  }
  const ordered = /^(\d{1,9})([.)])/.exec(line);
  return ordered === null ? `\\${line}` : `${ordered[1] ?? ''}\\${line.slice((ordered[1] ?? '').length)}`;
}

// Greedy wrapping at spaces; never before a word that would start a block.
function wrapLine(text: string, width: number | undefined): readonly string[] {
  if (width === undefined || text.length <= width) {
    return [text];
  }
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (line === '') {
      line = word;
    } else if (line.length + 1 + word.length <= width || BLOCK_WORD.test(word)) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  assert(lines.join(' ') === text, 'Wrapping only turns spaces into line breaks');
  return lines;
}

function collapse(text: string): string {
  return text.replace(/[\s\u00a0]+/g, ' ');
}

// A backslash Markdown would read as an escape: one followed by ASCII punctuation, or the last character of the text.
const ESCAPABLE = /^[!-/:-@[-`{-~]$/;

/** One pass over the characters Markdown formats with: a backslash is doubled only where it would read as an escape, the rest take a backslash. */
function escapeFormattingCharacter(character: string, offset: number, whole: string): string {
  if (character === '\\') {
    const following = whole.charAt(offset + 1);
    return following === '' || ESCAPABLE.test(following) ? '\\\\' : character;
  }
  return '\\' + character;
}

// Text as Markdown reads it literally: every character that would format is escaped.
function escapeText(text: string, options: { readonly mdx: boolean } = { mdx: false }): string {
  // MDX reads `{` as an expression and any `<` as a tag: typed text keeps both as text. Markdown reads `<` as a tag only
  // before a name, a closing slash, a comment or an instruction. Each `<` is escaped here, in the one pass that sees
  // it: a later pass could not tell a backslash this function wrote from one the text held (`\<` is `\\<`, a bare `<`).
  const tagOpen = options.mdx ? /</g : /<(?=[A-Za-z/!?])/g;
  const escaped = text
    // CommonMark keeps a backslash literal unless punctuation follows it, so only those are doubled. One that ends the
    // text meets whatever is written next: bold's `**`, a link's `[` or `]`, a hard break.
    .replace(/[\\*`[\]]/g, escapeFormattingCharacter)
    .replace(/~(?=~)/g, '\\~')
    .replace(tagOpen, '\\<')
    .replace(/&(?=#?[A-Za-z0-9]+;)/g, '\\&')
    .replace(/(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, '\\_');
  return options.mdx ? escaped.replace(/\{/g, '\\{') : escaped;
}

const RAW_TAGS = new Set('u sub sup mark small kbd'.split(' '));

function inlineMarkdown(nodes: readonly Node[], writer: Writer, depth: number): string {
  let text = '';
  for (const [at, node] of nodes.entries()) {
    const next = nodes[at + 1]?.textContent ?? '';
    text += inlineNode(node, writer, { depth, before: text.slice(-1), after: next.slice(0, 1) });
  }
  return text;
}

interface InlinePlace {
  readonly depth: number;
  /** The characters either side, which decide whether `_` can mark a word part. */
  readonly before: string;
  readonly after: string;
}

function inlineNode(node: Node, writer: Writer, place: InlinePlace): string {
  const { style } = writer;
  if (isText(node)) {
    return escapeText(collapse(node.data), style);
  }
  if (!isElement(node)) {
    return '';
  }
  if (place.depth > LIMITS.treeDepthMax) {
    return escapeText(collapse(node.textContent ?? ''));
  }
  const children = [...node.childNodes];
  const inner = (): string => inlineMarkdown(children, writer, place.depth + 1);
  const inWord = /[A-Za-z0-9]/.test(place.before) || /[A-Za-z0-9]/.test(place.after);
  switch (node.localName) {
    case 'strong':
    case 'b':
      return wrapMark(inner(), style.strong === '__' && inWord ? '**' : style.strong);
    case 'em':
    case 'i':
      return wrapMark(inner(), style.emphasis === '_' && inWord ? '*' : style.emphasis);
    case 's':
    case 'strike':
    case 'del':
      return wrapMark(inner(), '~~');
    case 'code':
      return codeSpan(node.textContent ?? '');
    case 'a':
      return linkMarkdown(node, inner(), style);
    case 'img':
      return node.hasAttribute(ASTRO_IMAGE_ATTRIBUTE) ? astroImageMarkdown(node, writer) : imageMarkdown(node, writer);
    case 'sup':
      if (node.classList.contains(NOTE_REF_CLASS)) {
        const label = node.getAttribute(NOTE_ATTRIBUTE) ?? '';
        return label === '' ? '' : `[^${label}]`;
      }
      return `<sup>${inner()}</sup>`;
    case 'br':
      return '\n';
    case 'span':
      if (node.classList.contains(MDX_EXPRESSION_CLASS)) {
        return expressionMarkdown(node.textContent ?? '', style);
      }
      return node.classList.contains(MDX_INLINE_COMPONENT_CLASS) ? inlineComponentMarkdown(node.textContent ?? '', style) : inner();
    default:
      if (RAW_TAGS.has(node.localName)) {
        return `<${node.localName}>${inner()}</${node.localName}>`;
      }
      return BLOCK_TAGS.has(node.localName) ? `${inner()}\n` : inner();
  }
}

// An MDX expression chip is its own source, as long as it is still one whole expression: braces that no longer pair
// (the person deleted one) would break the build, so that text is written as text.
function expressionMarkdown(text: string, style: MarkdownStyle): string {
  if (text.startsWith('{') && expressionEnd(text, 0) === text.length) {
    return text;
  }
  return escapeText(collapse(text), style);
}

// An inline component chip is its own source while it is still one whole self-closing component; anything else the
// person typed into it is text.
function inlineComponentMarkdown(text: string, style: MarkdownStyle): string {
  if (inlineComponentEnd(text, 0) === text.length) {
    return text;
  }
  return escapeText(collapse(text), style);
}

// Marks hug their text: spaces inside the element are written outside the markers.
function wrapMark(inner: string, marker: string): string {
  const core = inner.trim();
  if (core === '') {
    return inner;
  }
  const leading = inner.slice(0, inner.length - inner.trimStart().length);
  const trailing = inner.slice(inner.trimEnd().length);
  return `${leading}${marker}${core}${marker}${trailing}`;
}

function codeSpan(raw: string): string {
  const code = raw.replace(/\n/g, ' ');
  if (code === '') {
    return '';
  }
  const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((match) => match[0].length));
  const ticks = '`'.repeat(longest + 1);
  const pad = code.startsWith('`') || code.endsWith('`') || (code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') ? ' ' : '';
  return `${ticks}${pad}${code}${pad}${ticks}`;
}

function destination(address: string): string {
  const balanced = (address.match(/\(/g) ?? []).length === (address.match(/\)/g) ?? []).length;
  return /[\s<>]/.test(address) || !balanced ? `<${address.replace(/[<>]/g, (character) => `\\${character}`)}>` : address;
}

function titlePart(element: Element): string {
  const title = element.getAttribute('title');
  return title === null || title === '' ? '' : ` "${title.replace(/(["\\])/g, '\\$1')}"`;
}

function linkMarkdown(element: Element, inner: string, style: MarkdownStyle): string {
  const href = element.getAttribute('href') ?? '';
  const text = element.textContent ?? '';
  if (inner.trim() === '') {
    return inner;
  }
  if (href === '') {
    return inner;
  }
  const address = style.addresses.get(href) ?? href;
  // A bare link stays bare while its text is still the address it shows.
  if (style.literals.has(href) && (text === href || `http://${text}` === href || `mailto:${text}` === href)) {
    return text;
  }
  if (style.autolinks.has(href)) {
    if (text === href) {
      return `<${href}>`;
    }
    if (`mailto:${text}` === href) {
      return `<${text}>`;
    }
  }
  const label = style.references.get(address);
  if (label !== undefined && titlePart(element) === '') {
    return `[${inner}][${label}]`;
  }
  return `[${inner}](${destination(address)}${titlePart(element)})`;
}

// An image the person did not change is its own bytes again, a reference or an
// unusual title included. One whose alt text alone changed keeps everything after the
// alt text; any other is written inline.
function imageMarkdown(element: Element, writer: Writer): string {
  const source = element.getAttribute('src') ?? '';
  if (source === '') {
    return '';
  }
  const alt = element.getAttribute('alt') ?? '';
  const spellings = writer.style.images.get(imageKey(source, element.getAttribute('title') ?? '')) ?? [];
  const own = (image: MarkdownImage): number => Number(writer.replaced.includes(image.source));
  const ordered = [...spellings].sort((left, right) => own(right) - own(left));
  const unchanged = ordered.find((image) => image.alt === alt);
  if (unchanged !== undefined) {
    return held(unchanged.source);
  }
  const escaped = alt.replace(/([[\]\\])/g, '\\$1');
  const same = ordered[0];
  if (same !== undefined) {
    return `![${escaped}]${held(same.tail)}`;
  }
  return `![${escaped}](${destination(writer.style.addresses.get(source) ?? source)}${titlePart(element)})`;
}

// An MDX image written as Astro's `<Image />`: a file in the project is imported (once) and named, a public or remote
// address is written as a string. Its other settings stay in the order the body wrote them.
function astroImageMarkdown(element: Element, writer: Writer): string {
  const shown = element.getAttribute('src') ?? '';
  if (shown === '') {
    return '';
  }
  const data = parseAstroImageData(element.getAttribute(ASTRO_IMAGE_ATTRIBUTE) ?? '');
  assert(data !== undefined, 'An Astro image carries the settings the reader wrote');
  const address = writer.style.addresses.get(shown) ?? shown;
  const alt = element.getAttribute('alt') ?? '';
  writer.imports.components.add('Image');
  if (!importedAddress(address)) {
    return held(astroImageTag({ address }, alt, data.props));
  }
  const name = importName(address, data.importName, writer.imports);
  return held(astroImageTag({ name }, alt, data.props));
}

// The name a file is imported as: the body's own import of it, else a new one the write adds.
function importName(address: string, written: string | undefined, imports: ImportPlan): string {
  const known = imports.known.get(address) ?? imports.added.get(address);
  if (known !== undefined) {
    return known;
  }
  const taken = new Set([...imports.known.values(), ...imports.added.values()]);
  const name =
    written !== undefined && !taken.has(written) && [...imports.known.keys()].every((path) => imports.known.get(path) !== written)
      ? written
      : importNameFor(address, taken);
  imports.added.set(address, name);
  assert(imports.added.get(address) === name, 'importName: the new import is planned');
  return name;
}

// The paste tree written as the HTML an editor takes in. Every tag and attribute here is one this file spells out, and
// every word and address is escaped: nothing of the source's markup exists to be copied. What a surface cannot hold is
// written as what it can, never left out: a table where only lines go becomes a line per row, and blocks where only one
// line goes become lines of it.
import { assert } from '../../core/assert';
import {
  PASTE_LIMITS,
  PASTE_MARKS,
  type PasteAlign,
  type PasteBlock,
  type PasteCell,
  type PasteImage,
  type PasteInline,
  type PasteItem,
  type PasteMark,
} from './pasteModel';
import { pendingImageHTML } from './pendingImages';

/** What becomes of one image. */
export type PasteImageDecision =
  /** To be saved into the project: written as a placeholder the editor fills when the file is there. */
  | { readonly kind: 'pending' }
  /** Written with an address as it is: an image the project already holds. */
  | { readonly kind: 'keep'; readonly address: string }
  | { readonly kind: 'drop' };

export interface PasteProfile {
  /** `inline` is a surface that holds one run of words and its marks. */
  readonly blocks: 'full' | 'inline';
  /**
   * `html` keeps merged cells and blocks in a cell; `gfm` is what a Markdown table says (one line per cell, a header
   * row, every row as wide); `lines` is for content with no tables, a line per row.
   */
  readonly tables: 'html' | 'gfm' | 'lines';
  /** Markdown's task list boxes and column alignments, which the Markdown editor shows as classes. */
  readonly markdown: boolean;
  readonly image: (image: PasteImage) => PasteImageDecision;
}

/** An image to be saved, and the placeholder that stands where it will go. */
export interface PendingPasteImage {
  readonly token: string;
  readonly image: PasteImage;
}

export interface WrittenPaste {
  readonly html: string;
  readonly pending: readonly PendingPasteImage[];
  /** Images that were left out. */
  readonly dropped: number;
}

// One paste being written: what it has set aside to be saved, and what it left out.
class Writing {
  readonly pending: PendingPasteImage[] = [];
  private left = 0;

  constructor(
    readonly profile: PasteProfile,
    /** Starts every token of this paste, so two pastes never share one. */
    readonly mark: string,
  ) {}

  get dropped(): number {
    return this.left;
  }

  drop(): void {
    this.left += 1;
  }
}

export function writePaste(blocks: readonly PasteBlock[], profile: PasteProfile, mark: string): WrittenPaste {
  assert(/^[a-z0-9-]{1,64}$/i.test(mark), 'Paste: a token mark is a plain name');
  const writing = new Writing(profile, mark);
  const html =
    profile.blocks === 'inline'
      ? linesOf(blocks, 0)
          .map((line) => inlineHTML(writing, line))
          .filter((line) => line !== '')
          .join('<br>')
      : blocksHTML(writing, blocks, 0);
  assert(
    writing.pending.every((entry) => html.includes(`"${entry.token}"`)),
    'Paste: every image set aside has its placeholder in what was written',
  );
  return { html, pending: writing.pending, dropped: writing.dropped };
}

export function escapeText(text: string): string {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  assert(!escaped.includes('<'), 'Paste: written words open no element');
  return escaped;
}

function escapeAttribute(text: string): string {
  const escaped = escapeText(text).replaceAll('"', '&quot;');
  assert(!escaped.includes('"'), 'Paste: a written value cannot close its attribute');
  return escaped;
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

function blocksHTML(writing: Writing, blocks: readonly PasteBlock[], depth: number): string {
  return blocks.map((block) => blockHTML(writing, block, depth)).join('');
}

function blockHTML(writing: Writing, block: PasteBlock, depth: number): string {
  // Every level the reader made is written: the parser bounds how deep the tree goes, and with it this recursion.
  assert(depth <= PASTE_LIMITS.treeDepthMax, 'Paste: the tree is no deeper than the parser nests');
  switch (block.kind) {
    case 'paragraph':
      return wrapped('p', inlineHTML(writing, block.content));
    case 'heading':
      return wrapped(`h${block.level}`, inlineHTML(writing, block.content));
    case 'list': {
      // Written into the attribute as it is, so it must be a count.
      assert(Number.isSafeInteger(block.start), 'Paste: a list starts at a whole number');
      assert(block.start >= 0, 'Paste: a list never starts below zero');
      const tag = block.ordered ? 'ol' : 'ul';
      const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : '';
      const items = block.items.map((item) => itemHTML(writing, item, depth + 1)).join('');
      return items === '' ? '' : `<${tag}${start}>${items}</${tag}>`;
    }
    case 'quote':
      return wrapped('blockquote', blocksHTML(writing, block.blocks, depth + 1));
    case 'code': {
      const language = block.language === undefined ? '' : ` class="language-${escapeAttribute(block.language)}"`;
      return `<pre><code${language}>${escapeText(block.text)}</code></pre>`;
    }
    case 'rule':
      return '<hr>';
    case 'table':
      return tableHTML(writing, block, depth);
    default: {
      const exhaustive: never = block;
      return exhaustive;
    }
  }
}

function wrapped(tag: string, inner: string): string {
  assert(/^[a-z][a-z0-9]*$/.test(tag), 'Paste: a tag is one the writer spells out');
  return inner === '' ? '' : `<${tag}>${inner}</${tag}>`;
}

function paragraphs(writing: Writing, lines: readonly (readonly PasteInline[])[]): string {
  return lines.map((line) => wrapped('p', inlineHTML(writing, line))).join('');
}

// An item's first paragraph is its own words; anything more is a block inside it.
function itemHTML(writing: Writing, item: PasteItem, depth: number): string {
  const [first, ...rest] = item.blocks;
  const loose = item.blocks.filter((block) => block.kind === 'paragraph').length > 1;
  const inner =
    first?.kind === 'paragraph' && !loose ? inlineHTML(writing, first.content) + blocksHTML(writing, rest, depth) : blocksHTML(writing, item.blocks, depth);
  if (item.task === undefined || !writing.profile.markdown) {
    const box = item.task === undefined ? '' : item.task === 'done' ? '☑ ' : '☐ ';
    return wrapped('li', box + inner);
  }
  return `<li class="${item.task === 'done' ? 'task done' : 'task'}">${inner}</li>`;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

type Table = Extract<PasteBlock, { readonly kind: 'table' }>;

function tableHTML(writing: Writing, table: Table, depth: number): string {
  // A caption is written exactly once: writing it sets its images aside, so a second writing would orphan one.
  const caption = () => wrapped('p', inlineHTML(writing, table.caption));
  const lines = () => paragraphs(writing, linesOf([{ ...table, caption: [] }], 0));
  switch (writing.profile.tables) {
    case 'html':
      return htmlTable(writing, table, depth);
    case 'gfm': {
      const grid = tableGrid(table);
      return caption() + (grid === undefined ? lines() : gfmTable(writing, grid));
    }
    case 'lines':
      return caption() + lines();
    default: {
      const exhaustive: never = writing.profile.tables;
      return exhaustive;
    }
  }
}

function htmlTable(writing: Writing, table: Table, depth: number): string {
  let headed = 0;
  while (headed < table.rows.length && table.rows[headed]?.every((cell) => cell.header) === true) {
    headed += 1;
  }
  const row = (cells: readonly PasteCell[]) =>
    `<tr>${cells
      .map((cell) => {
        // Spans are written into attributes as they are.
        assert(Number.isSafeInteger(cell.columns), 'Paste: a cell covers a whole number of columns');
        assert(cell.columns >= 1, 'Paste: a cell covers at least its own column');
        assert(Number.isSafeInteger(cell.rows), 'Paste: a cell covers a whole number of rows');
        assert(cell.rows >= 1, 'Paste: a cell covers at least its own row');
        const tag = cell.header ? 'th' : 'td';
        const spans = `${cell.columns > 1 ? ` colspan="${cell.columns}"` : ''}${cell.rows > 1 ? ` rowspan="${cell.rows}"` : ''}`;
        const [only] = cell.blocks;
        const inner = cell.blocks.length === 1 && only?.kind === 'paragraph' ? inlineHTML(writing, only.content) : blocksHTML(writing, cell.blocks, depth + 1);
        return `<${tag}${spans}>${inner}</${tag}>`;
      })
      .join('')}</tr>`;
  const caption = wrapped('caption', inlineHTML(writing, table.caption));
  const head = table.rows.slice(0, headed).map(row).join('');
  const body = table.rows.slice(headed).map(row).join('');
  return `<table>${caption}${wrapped('thead', head)}${wrapped('tbody', body)}</table>`;
}

/**
 * How many empty places a Markdown table may pad for each place the source's own cells cover. A Markdown table makes
 * every row as wide as the widest, so a few wide rows among thousands of narrow ones would write millions of empty
 * cells: past this ratio the table is written as lines instead, every word kept. It is a ratio of the input, never a
 * cap on it: a table of any size whose rows are about as wide as each other is written as a table.
 */
const GRID_PADDING_RATIO_MAX = 16;

/**
 * The table's cells laid on a grid: a merged cell's content in its first place, the places it covers empty. Undefined
 * for a table whose grid would be mostly padding (GRID_PADDING_RATIO_MAX).
 */
export function tableGrid(table: Table): readonly (readonly (PasteCell | undefined)[])[] | undefined {
  const grid: (PasteCell | undefined)[][] = [];
  const taken: boolean[][] = [];
  // The places the source's cells cover, their own and the merged ones: what the grid is measured against.
  let covered = 0;
  let cellCount = 0;
  table.rows.forEach((cells, rowIndex) => {
    let column = 0;
    for (const cell of cells) {
      while (taken[rowIndex]?.[column] === true) {
        column += 1;
      }
      cellCount += 1;
      (grid[rowIndex] ??= [])[column] = cell;
      // A cell never reaches past the table's last row.
      const down = Math.min(cell.rows, table.rows.length - rowIndex);
      covered += down * cell.columns;
      for (let below = 0; below < down; below += 1) {
        const row = (taken[rowIndex + below] ??= []);
        for (let along = 0; along < cell.columns; along += 1) {
          row[column + along] = true;
        }
      }
      column += cell.columns;
    }
  });
  assert(covered >= cellCount, 'Paste: every cell covers at least its own place');
  // As wide as what is covered, so a merged cell at a row's end still has its columns.
  const width = taken.reduce((widest, row) => Math.max(widest, row?.length ?? 0), 0);
  if (width * table.rows.length - covered > covered * GRID_PADDING_RATIO_MAX) {
    return undefined;
  }
  const laid = table.rows.map((_, row) => Array.from({ length: width }, (_unused, column) => grid[row]?.[column]));
  assert(laid.reduce((total, row) => total + row.filter((cell) => cell !== undefined).length, 0) === cellCount, 'Paste: every cell has a place in the grid');
  return laid;
}

// A Markdown table: one header row, every row as wide as it, and one line of words in each cell.
function gfmTable(writing: Writing, grid: NonNullable<ReturnType<typeof tableGrid>>): string {
  const [header, ...body] = grid;
  if (header === undefined || header.length === 0) {
    return '';
  }
  assert(
    body.every((cells) => cells.length === header.length),
    'Paste: every row of a Markdown table is as wide as its header, or the writer would lose cells',
  );
  const aligns: readonly PasteAlign[] = header.map((_, column) => grid.map((row) => row[column]?.align).find((align) => align !== undefined));
  const row = (cells: readonly (PasteCell | undefined)[], tag: 'th' | 'td') =>
    `<tr>${cells
      .map((cell, column) => {
        const align = aligns[column];
        const named = align === undefined || !writing.profile.markdown ? '' : ` class="align-${align}"`;
        const lines = cell === undefined ? [] : linesOf(cell.blocks, 0);
        // A heading cell is bold as a heading.
        const shown = tag === 'th' ? lines.map(unbold) : lines;
        return `<${tag}${named}>${shown
          .map((line) => inlineHTML(writing, line))
          .filter((line) => line !== '')
          .join('<br>')}</${tag}>`;
      })
      .join('')}</tr>`;
  return `<table><thead>${row(header, 'th')}</thead>${wrapped('tbody', body.map((cells) => row(cells, 'td')).join(''))}</table>`;
}

function unbold(line: readonly PasteInline[]): readonly PasteInline[] {
  return line.map((inline) => (inline.kind === 'text' ? { ...inline, marks: inline.marks.filter((mark) => mark !== 'strong') } : inline));
}

// ---------------------------------------------------------------------------
// Lines: blocks where only words go
// ---------------------------------------------------------------------------

function words(text: string): PasteInline {
  return { kind: 'text', text, marks: [], href: undefined };
}

/** Blocks as lines of words, every word kept: list items under their bullets, a table's rows with their cells apart. */
export function linesOf(blocks: readonly PasteBlock[], depth: number): readonly (readonly PasteInline[])[] {
  const lines: (readonly PasteInline[])[] = [];
  // Every level the reader made is kept: the parser bounds how deep the tree goes, and with it this recursion.
  assert(depth <= PASTE_LIMITS.treeDepthMax, 'Paste: the tree is no deeper than the parser nests');
  for (const block of blocks) {
    switch (block.kind) {
      case 'paragraph':
      case 'heading':
        lines.push(...splitAtBreaks(block.content));
        break;
      case 'list':
        block.items.forEach((item, index) => {
          const marker = block.ordered ? `${block.start + index}. ` : '• ';
          const [first, ...rest] = linesOf(item.blocks, depth + 1);
          lines.push([words(marker), ...(first ?? [])]);
          lines.push(...rest.map((line) => [words('  '), ...line]));
        });
        break;
      case 'quote':
        lines.push(...linesOf(block.blocks, depth + 1));
        break;
      case 'code':
        lines.push(...block.text.split('\n').map((text): readonly PasteInline[] => [{ kind: 'text', text, marks: ['code'], href: undefined }]));
        break;
      case 'rule':
        break;
      case 'table': {
        lines.push(...splitAtBreaks(block.caption));
        for (const row of block.rows) {
          lines.push(
            row.flatMap((cell, index): readonly PasteInline[] => {
              const content = linesOf(cell.blocks, depth + 1).flatMap((line, at) => (at === 0 ? line : [words(' '), ...line]));
              return index === 0 ? content : [words(' | '), ...content];
            }),
          );
        }
        break;
      }
      default: {
        const exhaustive: never = block;
        return exhaustive;
      }
    }
  }
  assert(
    lines.every((line) => line.every((inline) => inline.kind !== 'break')),
    'Paste: a line holds no break, so joining lines is the only thing that parts them',
  );
  return lines;
}

function splitAtBreaks(content: readonly PasteInline[]): readonly (readonly PasteInline[])[] {
  const lines: PasteInline[][] = [[]];
  for (const inline of content) {
    if (inline.kind === 'break') {
      lines.push([]);
    } else {
      lines.at(-1)?.push(inline);
    }
  }
  return lines.filter((line) => line.length > 0);
}

// ---------------------------------------------------------------------------
// Inline
// ---------------------------------------------------------------------------

/** A line of words as HTML: neighbours that share a link or a mark share its element. */
function inlineHTML(writing: Writing, content: readonly PasteInline[]): string {
  let html = '';
  let href: string | undefined;
  const open: PasteMark[] = [];
  const closeTo = (count: number) => {
    while (open.length > count) {
      html += `</${open.pop()}>`;
    }
  };
  const link = (next: string | undefined) => {
    if (next !== href) {
      closeTo(0);
      html += href === undefined ? '' : '</a>';
      html += next === undefined ? '' : `<a href="${escapeAttribute(next)}">`;
      href = next;
    }
  };
  for (const inline of content) {
    if (inline.kind === 'break') {
      closeTo(0);
      html += '<br>';
      continue;
    }
    if (inline.kind === 'image') {
      const image = imageHTML(writing, inline.image);
      if (image !== '') {
        link(inline.href);
        closeTo(0);
        html += image;
      }
      continue;
    }
    link(inline.href);
    let kept = 0;
    // Code holds words alone, so it is always the innermost mark.
    while (kept < open.length && inline.marks.includes(open[kept] ?? 'code') && (open[kept] !== 'code' || inline.marks.length === kept + 1)) {
      kept += 1;
    }
    closeTo(kept);
    for (const mark of PASTE_MARKS) {
      if (inline.marks.includes(mark) && !open.includes(mark)) {
        open.push(mark);
        html += `<${mark}>`;
      }
    }
    assert(open.length === inline.marks.length, 'Paste: words sit inside their own marks and no others');
    assert(!open.includes('code') || open.at(-1) === 'code', 'Paste: code holds words alone');
    html += escapeText(inline.text);
  }
  link(undefined);
  closeTo(0);
  assert(open.length === 0, 'Paste: every mark opened in a line is closed in it');
  assert(href === undefined, 'Paste: every link opened in a line is closed in it');
  return html;
}

function imageHTML(writing: Writing, image: PasteImage): string {
  const decision = writing.profile.image(image);
  switch (decision.kind) {
    case 'keep':
      assert(decision.address !== '', 'Paste: a kept image has an address');
      return `<img src="${escapeAttribute(decision.address)}" alt="${escapeAttribute(image.alt)}">`;
    case 'pending': {
      // Every image is set aside, however many: the editor sends them to its host in batches (pasteImagePrepare.ts).
      // Only an image the host can be handed is set aside: a path or a refused source never goes to it.
      assert(image.source.kind !== 'address', 'Paste: an address is kept or left out, never saved');
      assert(image.source.kind !== 'refused', 'Paste: a refused image is never saved');
      const token = `${writing.mark}-${writing.pending.length + 1}`;
      writing.pending.push({ token, image });
      return pendingImageHTML(token, image, escapeAttribute(image.alt));
    }
    case 'drop':
      writing.drop();
      return '';
    default: {
      const exhaustive: never = decision;
      return exhaustive;
    }
  }
}

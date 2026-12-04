// Syntax colours on the code blocks and HTML blocks of a rich text body, painted without touching its DOM.
//
// Why the CSS Custom Highlight API and not coloured spans: the body is a contentEditable whose HTML is the document
// (markdownWrite.ts matches its blocks by their HTML), and typing inside a block of spans splits and merges them under
// the caret. A highlight is a set of ranges the browser paints over the text as it is, so editing inside a code block
// stays plain text editing and the HTML the field writes is exactly the text typed. The colours are the app's one code
// palette (codeHighlight.ts `CODE_TOKEN_RULES`), the same as every CodeBlock and editor.
//
// Where the API is missing (a test's DOM), nothing is painted and the text shows plain, as code did before.
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import {
  HTML_BLOCK_CLASS,
  KEPT_CLASS,
  MDX_COMPONENT_CLASS,
  MDX_EXPRESSION_CLASS,
  MDX_IMPORTS_CLASS,
  MDX_INLINE_COMPONENT_CLASS,
} from '../../shared/page/markdownRead';
import { astroCodeLinesNow } from './astroHighlight';
import { codeTokenLines, languageNamed, type CodeLanguage, type CodeLine, type CodeTokenStyle } from './codeHighlight';
import { blockLanguage, languageIdOf } from './richCodeLanguages';

export const CODE_PAINT_LIMITS = {
  /** The most blocks of one body that are painted; the rest show plain. */
  blocksMax: 200,
  /** The most distinct token looks; the palette has about twenty. */
  looksMax: 64,
} as const;

/** The text that is code: code, HTML and component blocks, imports and MDX chips; never a block kept as its source. */
export const PAINTED_BLOCKS = `pre:not(.${KEPT_CLASS}), .${MDX_EXPRESSION_CLASS}, .${MDX_INLINE_COMPONENT_CLASS}`;

// MDX text coloured as JSX: component blocks and chips, expressions, and import lines.
const MDX_CODE_CLASSES = [MDX_COMPONENT_CLASS, MDX_EXPRESSION_CLASS, MDX_IMPORTS_CLASS, MDX_INLINE_COMPONENT_CLASS] as const;

/**
 * The language a block is coloured as: HTML for an HTML block, JSX (the TSX grammar) for MDX's components, imports
 * and expressions, else the one a code block's fence names, if the app knows it.
 */
export function paintLanguage(block: Element): CodeLanguage | undefined {
  if (block.classList.contains(HTML_BLOCK_CLASS)) {
    return 'html';
  }
  if (MDX_CODE_CLASSES.some((name) => block.classList.contains(name))) {
    return 'typescript';
  }
  const name = blockLanguage(block);
  return name === '' ? undefined : (languageNamed(name) ?? languageNamed(languageIdOf(name)));
}

/** The lines of a block's text, coloured now or not at all: painting never waits on a grammar. */
export function paintLines(text: string, language: CodeLanguage | undefined): readonly CodeLine[] | undefined {
  if (language === undefined || text.length > LIMITS.syntaxHighlightSliceCharsMax) {
    return undefined;
  }
  return language === 'astro' ? astroCodeLinesNow(text) : codeTokenLines(text, language);
}

interface Painter {
  readonly sheet: CSSStyleSheet;
  readonly looks: Map<string, Highlight>;
}

// One registry per window: highlights are named document-wide, and every field adds its ranges to the same ones.
let painter: Painter | undefined;
const painted = new WeakMap<HTMLElement, readonly { readonly highlight: Highlight; readonly range: Range }[]>();

function painterFor(document: Document): Painter | undefined {
  const view = document.defaultView;
  if (view === null) {
    return undefined;
  }
  // A window without the CSS namespace, highlights or adoptable sheets (JSDOM) leaves code unpainted rather than throwing.
  const css: unknown = view.CSS;
  if (typeof css !== 'object' || css === null || !('highlights' in css) || typeof view.Highlight !== 'function') {
    return undefined;
  }
  if (!Array.isArray(view.document.adoptedStyleSheets)) {
    return undefined;
  }
  if (painter === undefined) {
    const sheet = new view.CSSStyleSheet();
    view.document.adoptedStyleSheets = [...view.document.adoptedStyleSheets, sheet];
    painter = { sheet, looks: new Map() };
  }
  return painter;
}

function highlightFor(current: Painter, style: CodeTokenStyle): Highlight | undefined {
  const key = `${style.color ?? ''}|${style.textDecoration ?? ''}`;
  const known = current.looks.get(key);
  if (known !== undefined) {
    return known;
  }
  if (current.looks.size >= CODE_PAINT_LIMITS.looksMax) {
    return undefined;
  }
  const name = `stacki-code-${String(current.looks.size)}`;
  const highlight = new Highlight();
  CSS.highlights.set(name, highlight);
  // Only colour and decoration: a highlight cannot change a glyph's font, so weight and slant are left to the text.
  const declarations = [
    style.color === undefined ? '' : `color: ${style.color};`,
    style.textDecoration === undefined ? '' : `text-decoration: ${style.textDecoration};`,
  ];
  current.sheet.insertRule(`::highlight(${name}) { ${declarations.join(' ')} }`, current.sheet.cssRules.length);
  current.looks.set(key, highlight);
  assert(current.looks.size <= CODE_PAINT_LIMITS.looksMax, 'Token looks are bounded');
  return highlight;
}

/** Paints every code and HTML block of `host` again, and takes down what it painted before. */
export function paintCodeBlocks(host: HTMLElement): void {
  const current = painterFor(host.ownerDocument);
  if (current === undefined) {
    return;
  }
  for (const { highlight, range } of painted.get(host) ?? []) {
    highlight.delete(range);
  }
  const ranges: { readonly highlight: Highlight; readonly range: Range }[] = [];
  const blocks = [...host.querySelectorAll(PAINTED_BLOCKS)].slice(0, CODE_PAINT_LIMITS.blocksMax);
  for (const block of blocks) {
    const texts = textPositions(block);
    const lines = paintLines(texts.text, paintLanguage(block));
    if (lines === undefined) {
      continue;
    }
    let offset = 0;
    for (const [index, line] of lines.entries()) {
      offset += index > 0 ? 1 : 0;
      for (const token of line) {
        const highlight = token.style === undefined ? undefined : highlightFor(current, token.style);
        if (highlight !== undefined) {
          const range = rangeAt(block.ownerDocument, texts, offset, offset + token.text.length);
          if (range !== undefined) {
            highlight.add(range);
            ranges.push({ highlight, range });
          }
        }
        offset += token.text.length;
      }
    }
  }
  painted.set(host, ranges);
}

/** Takes down what a field painted, when it goes. */
export function unpaintCodeBlocks(host: HTMLElement): void {
  for (const { highlight, range } of painted.get(host) ?? []) {
    highlight.delete(range);
  }
  painted.delete(host);
}

/** A block's text as the writer reads it, a `<br>` as a line break. */
export function blockText(block: Element): string {
  return textPositions(block).text;
}

interface TextPositions {
  /** The block's text, a `<br>` read as a line break as the writer reads it. */
  readonly text: string;
  /** Each text node and where its text starts in `text`. */
  readonly nodes: readonly { readonly node: Text; readonly start: number }[];
}

function textPositions(block: Element): TextPositions {
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const nodes: { readonly node: Text; readonly start: number }[] = [];
  let text = '';
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text) {
      nodes.push({ node, start: text.length });
      text += node.data;
    } else if (node instanceof Element && node.localName === 'br') {
      text += '\n';
    }
  }
  return { text, nodes };
}

function rangeAt(document: Document, texts: TextPositions, from: number, to: number): Range | undefined {
  const start = pointAt(texts, from, 'start');
  const end = pointAt(texts, to, 'end');
  if (start === undefined || end === undefined) {
    return undefined;
  }
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

// The text node a position falls in: at a boundary, a range starts in the later node and ends in the earlier one.
function pointAt(texts: TextPositions, position: number, side: 'start' | 'end'): { readonly node: Text; readonly offset: number } | undefined {
  for (const { node, start } of texts.nodes) {
    const end = start + node.data.length;
    const inside = side === 'start' ? position >= start && position < end : position > start && position <= end;
    if (inside) {
      return { node, offset: position - start };
    }
  }
  return undefined;
}

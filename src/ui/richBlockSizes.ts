// The height a covered block of a rich text body takes while its cover shows: an HTML block under its preview, a
// component block under its props card. The cover is drawn over the block, so the block must be as tall as the cover,
// not as tall as its own source, or the text below stands a source's height away from a one-line preview.
//
// Why a stylesheet and not a style on the block: the body's HTML is the document (markdownWrite.ts matches its blocks
// by their HTML), so nothing is written into it for looks. Each body gets a stylesheet of its own, adopted by the
// document, holding one rule per covered block by its place among the body's children; the body itself carries only
// the `data-rich-body` name the rules select it by, which is not part of its content.
import { assert } from '../../shared/core/assert';

export const BLOCK_SIZE_LIMITS = {
  /** The most covered blocks one body sizes; past it a block keeps its source's height. */
  blocksMax: 200,
  /** The tallest a cover is let make its block, in CSS pixels: a runaway measure never makes a page-tall gap. */
  heightPxMax: 4_000,
} as const;

interface Sheet {
  readonly name: string;
  readonly sheet: CSSStyleSheet;
}

const sheets = new WeakMap<HTMLElement, Sheet>();
let named = 0;

/**
 * The rules for the covered blocks (a block's place among the body's children → its cover's height, undefined until
 * the cover is measured), as text. A covered block is hidden at once, so its code never shows through a cover that
 * lets the field's tint through; it takes its cover's height once that is known.
 */
export function blockSizeRules(name: string, covered: ReadonlyMap<number, number | undefined>): string {
  assert(/^[\w-]+$/.test(name), 'A body is named by a plain word');
  const rules: string[] = [];
  for (const [index, heightPx] of [...covered].slice(0, BLOCK_SIZE_LIMITS.blocksMax)) {
    assert(Number.isSafeInteger(index), 'A block is placed by a whole index');
    assert(index >= 0, 'A block index is not negative');
    const height = heightPx === undefined ? '' : ` height: ${String(Math.min(Math.max(0, Math.ceil(heightPx)), BLOCK_SIZE_LIMITS.heightPxMax))}px;`;
    rules.push(`[data-rich-body="${name}"] > :nth-child(${String(index + 1)}) { visibility: hidden;${height} overflow: hidden; box-sizing: border-box; }`);
  }
  return rules.join('\n');
}

/** Sizes the covered blocks of `host` to `heights`, replacing what it sized before. */
export function sizeCoveredBlocks(host: HTMLElement, heights: ReadonlyMap<number, number | undefined>): void {
  const view = host.ownerDocument.defaultView;
  // A document that cannot adopt a constructed sheet (JSDOM has replaceSync but no adoptedStyleSheets) keeps its blocks unsized.
  if (view === null || typeof view.CSSStyleSheet !== 'function' || !('replaceSync' in view.CSSStyleSheet.prototype)) {
    return;
  }
  if (!Array.isArray(view.document.adoptedStyleSheets)) {
    return;
  }
  let own = sheets.get(host);
  if (own === undefined) {
    named += 1;
    own = { name: `b${String(named)}`, sheet: new view.CSSStyleSheet() };
    sheets.set(host, own);
    host.setAttribute('data-rich-body', own.name);
    const target = view.document;
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, own.sheet];
  }
  own.sheet.replaceSync(blockSizeRules(own.name, heights));
}

/** Takes a body's sizes away, when its tools go. */
export function unsizeCoveredBlocks(host: HTMLElement): void {
  const own = sheets.get(host);
  if (own === undefined) {
    return;
  }
  const target = host.ownerDocument;
  target.adoptedStyleSheets = target.adoptedStyleSheets.filter((sheet) => sheet !== own.sheet);
  sheets.delete(host);
}

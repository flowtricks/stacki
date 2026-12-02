import { assert } from '../../../../shared/core/assert';
import type { CssChipRange } from './cssValueChips';

// Where markup holds CSS: the inside of each `<style>` block, and the value of each quoted `style`
// attribute on a tag. An Astro file, an HTML file and the style tag setting are all read this way, so a
// code window on a whole component shows the same chips in `<div style="gap: var(--space-3)">` as the
// Settings panel's style field does.
//
// Read as text rather than through the editor's syntax tree, for the reason cssValueChips.ts gives: the
// tree of a mixed parse is only complete for the part on screen. What is left out, and why:
// - an Astro file's frontmatter and every `<script>` block: their `style = "…"` is a JavaScript
//   string, not an attribute, and its CSS is the script's to write;
// - `style={…}`: an expression the template computes, whose text is not the CSS the page gets.

/** The most `<style>` blocks read in one markup text. */
export const STYLE_BLOCKS_MAX = 256;
/** The most `style` attributes read in one markup text; a page has tens. */
export const STYLE_ATTRIBUTES_MAX = 2_048;

/** Every CSS region of markup, in document order, none overlapping another. */
export function markupCssRegions(text: string): readonly CssChipRange[] {
  const blocks = styleBlocks(text);
  const skipped = [...frontmatterRange(text), ...elementBodies(text, 'script'), ...blocks];
  const attributes = styleAttributes(text, skipped);
  const regions = [...blocks, ...attributes].sort((left, right) => left.from - right.from);
  for (let index = 1; index < regions.length; index++) {
    const previous = regions[index - 1];
    const current = regions[index];
    assert(previous !== undefined, 'markupCssRegions: a region precedes');
    assert(current !== undefined, 'markupCssRegions: a region follows');
    assert(previous.to <= current.from, 'markupCssRegions: regions never overlap');
  }
  return regions;
}

/** The CSS inside each `<style>` block of markup: between the opening tag's `>` and `</style`. */
export function styleBlocks(text: string): readonly CssChipRange[] {
  return elementBodies(text, 'style');
}

// The inside of each `<name>` element: from after its opening tag's `>` to its `</name`, or the end of
// the text when it never closes. `<styles>` or `<style-guide>` is another element and is passed over.
function elementBodies(text: string, name: 'script' | 'style'): readonly CssChipRange[] {
  const bodies: CssChipRange[] = [];
  const lower = text.toLowerCase();
  const opening = `<${name}`;
  let cursor = 0;
  for (let count = 0; count < STYLE_BLOCKS_MAX; count++) {
    const open = lower.indexOf(opening, cursor);
    if (open < 0) {
      break;
    }
    const nameEnd = lower.charAt(open + opening.length);
    if (nameEnd !== '>' && nameEnd !== '/' && !/\s/.test(nameEnd)) {
      cursor = open + 1;
      continue;
    }
    const openEnd = lower.indexOf('>', open);
    if (openEnd < 0) {
      break;
    }
    const close = lower.indexOf(`</${name}`, openEnd);
    const to = close < 0 ? text.length : close;
    if (to > openEnd + 1) {
      bodies.push({ from: openEnd + 1, to });
    }
    if (close < 0) {
      break;
    }
    cursor = close + 1;
  }
  assert(bodies.length <= STYLE_BLOCKS_MAX, 'elementBodies: the block count is bounded');
  return bodies;
}

// An Astro file's frontmatter: the script fenced by `---` lines at the top of the file.
function frontmatterRange(text: string): readonly CssChipRange[] {
  const open = /^\s*---[ \t]*\r?\n/.exec(text);
  if (open === null) {
    return [];
  }
  const close = text.indexOf('\n---', open[0].length - 1);
  const to = close < 0 ? text.length : close + '\n---'.length;
  assert(to >= open[0].length, 'frontmatterRange: the fence closes after it opens');
  return [{ from: 0, to }];
}

// `style="…"` or `style='…'` on a tag, preceded by whitespace (so `data-style=` and `el.style =` are not
// one), its value up to the matching quote.
const STYLE_ATTRIBUTE = /(?<=\s)style\s*=\s*(["'])/gi;

// The value of each quoted `style` attribute that sits inside a tag and outside every `skipped` range.
function styleAttributes(text: string, skipped: readonly CssChipRange[]): readonly CssChipRange[] {
  const attributes: CssChipRange[] = [];
  const pattern = new RegExp(STYLE_ATTRIBUTE.source, STYLE_ATTRIBUTE.flags);
  for (let count = 0; count < STYLE_ATTRIBUTES_MAX; count++) {
    const match = pattern.exec(text);
    if (match === null) {
      break;
    }
    const quote = match[1];
    assert(quote !== undefined, 'styleAttributes: the pattern captures the quote');
    const from = match.index + match[0].length;
    // In a script the quote opens a JavaScript string, which may hold the other quote: read on from it.
    if (insideAny(skipped, match.index)) {
      continue;
    }
    const close = text.indexOf(quote, from);
    if (close < 0) {
      break;
    }
    pattern.lastIndex = close + 1;
    if (insideTag(text, match.index)) {
      attributes.push({ from, to: close });
    }
  }
  assert(attributes.length <= STYLE_ATTRIBUTES_MAX, 'styleAttributes: the attribute count is bounded');
  return attributes;
}

function insideAny(ranges: readonly CssChipRange[], at: number): boolean {
  return ranges.some((range) => range.from <= at && at < range.to);
}

// Whether `at` is between a tag's `<` and its `>`: the last `<` before it is later than the last `>`.
function insideTag(text: string, at: number): boolean {
  const opened = text.lastIndexOf('<', at);
  if (opened < 0) {
    return false;
  }
  return text.lastIndexOf('>', at) < opened;
}

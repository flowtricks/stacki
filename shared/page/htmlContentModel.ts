// What HTML may go where a component writes a prop's HTML (`<h1 set:html={title} />`): the content model of the
// element that receives it, read from the HTML standard's content categories. A heading, a paragraph or a button takes
// phrasing content only (words and inline marks), so a paragraph, a list or an image written into one is invalid HTML
// the browser repairs by moving it out of the heading. Such a prop is edited as one run of words with inline marks
// (src/ui/InlineHtmlField.tsx); every other prop keeps the full rich text editor.
//
// The rule, applied to the host element and every element around it:
//   - any element whose content model is phrasing (or text) only makes the prop `inline`: the most restrictive wins,
//     so `<h1><a set:html={x} /></h1>` is inline although an <a> alone is transparent;
//   - flow containers (div, section, li, td …), transparent elements (a, ins, del, slot), components and elements
//     this list does not know decide nothing: with no phrasing-only element on the way up the prop is `block`, the
//     full editor it had before, which is the safe answer when the host cannot be told.
// Shared by the Desktop scan (electron/properties/propDefaults.ts) and Studio's (studio componentAnalysis.ts).
import { assert } from '../core/assert';

export type HtmlContentModel = 'inline' | 'block';

/**
 * Elements whose content model is phrasing content only (or text only), per the HTML standard. `dt`, `figcaption`,
 * `caption`, `legend`'s siblings and `summary`'s parent `details` take flow content and are not here; `legend` and
 * `summary` take phrasing (and heading) content and are.
 */
export const PHRASING_HOSTS: ReadonlySet<string> = new Set([
  'abbr',
  'b',
  'bdi',
  'bdo',
  'button',
  'cite',
  'code',
  'data',
  'dfn',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'i',
  'kbd',
  'label',
  'legend',
  'mark',
  'meter',
  'option',
  'output',
  'p',
  'pre',
  'progress',
  'q',
  'rp',
  'rt',
  'ruby',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'textarea',
  'time',
  'title',
  'u',
  'var',
]);

/** How far up the ancestry is read: deeper markup than this is not a component template the scan reads. */
export const HOST_ANCESTRY_MAX = 256;

/** Props one component reports as inline at most: as many as it may set as HTML (ScanComponent.htmlProps). */
export const INLINE_HTML_PROPS_MAX = 8;

/**
 * The content model of HTML written into `ancestry[0]`, read with the elements around it: `ancestry` runs from the host
 * outwards, tag names as written (a component's capitalised name, `Fragment` already left out by the caller).
 */
export function hostContentModel(ancestry: readonly string[]): HtmlContentModel {
  assert(ancestry.length <= HOST_ANCESTRY_MAX, 'hostContentModel: the ancestry is bounded');
  for (const tag of ancestry) {
    assert(tag.length > 0, 'hostContentModel: every host has a tag name');
    if (PHRASING_HOSTS.has(tag)) {
      return 'inline';
    }
  }
  return 'block';
}

/** The model of a prop written in several places: inline if any one place is, as HTML valid in every place must be. */
export function combinedContentModel(models: readonly HtmlContentModel[]): HtmlContentModel {
  assert(models.length <= HOST_ANCESTRY_MAX, 'combinedContentModel: the uses are bounded');
  return models.includes('inline') ? 'inline' : 'block';
}

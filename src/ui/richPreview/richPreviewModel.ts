// A rich-text value, read for a one-line preview: what each word looks like
// (italic, bold, underlined, struck, code, raised, lowered, a link), where a
// line breaks, where an image or a component sits, and the plain words for a
// tooltip. The value is markup a designer wrote (`every pet gets a
// <em>proper</em> hello`); the preview draws it as it reads on the page
// instead of as its tags.
//
// Safety is by construction: the model is a tree of a few node kinds built
// from an allowlist, and RichPreview.tsx draws each kind as a fixed element.
// No attribute, tag name or address from the value reaches the DOM as
// markup, and a link is styled, never followed. A link whose address is not
// one a reader could follow (`javascript:`) is drawn as plain words.
//
// Every input is bounded: its length, the number of nodes the tree holds and
// how deep tags nest. Past a bound the preview stops or flattens, and says it
// was clipped; it never throws for anything a value can hold.

import { assert } from '../../../shared/core/assert';
import { PreviewTreeBuilder } from './richPreviewBuilder';
import { RICH_PREVIEW_LIMITS, type PreviewNode, type RichPreviewModel } from './richPreviewNodes';
import { previewTokens } from './richPreviewTokens';

export { RICH_PREVIEW_LIMITS } from './richPreviewNodes';
export type { PreviewMark, PreviewNode, RichPreviewModel } from './richPreviewNodes';

/**
 * Whether `text` holds markup the preview would draw differently from its
 * characters: a tag, a comment or an entity. A plain string keeps its plain
 * row, so a list of words looks exactly as it did.
 */
export function hasRichMarkup(text: string): boolean {
  return MARKUP.test(text.slice(0, RICH_PREVIEW_LIMITS.inputCharsMax));
}

// The most nodes a finished tree holds: the bound, plus a space for each block closed after it.
const NODES_PER_PREVIEW_MAX = RICH_PREVIEW_LIMITS.nodesMax + 2 * RICH_PREVIEW_LIMITS.depthMax + 1;

const MARKUP = /<\/?[A-Za-z]|<!--|&(?:#[0-9]{1,8}|#[xX][0-9a-fA-F]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});/;

/** The preview of `source`. Total: any string is a preview, however broken its markup. */
export function richPreviewOf(source: string): RichPreviewModel {
  const inputClipped = source.length > RICH_PREVIEW_LIMITS.inputCharsMax;
  const builder = new PreviewTreeBuilder();
  const scanned = previewTokens(inputClipped ? source.slice(0, RICH_PREVIEW_LIMITS.inputCharsMax) : source);
  for (const token of scanned.tokens) {
    if (builder.full()) {
      break;
    }
    builder.read(token);
  }
  const { nodes, clipped } = builder.finish();
  assert(nodes.length <= NODES_PER_PREVIEW_MAX, 'richPreviewOf: the top level is within the node bound');
  return { nodes, plain: plainOf(nodes), clipped: inputClipped || !scanned.complete || clipped };
}

/** The plain words of a preview's nodes: text as it reads, breaks as new lines, an image as its alt text. */
export function plainOf(nodes: readonly PreviewNode[]): string {
  const parts: string[] = [];
  const pending: PreviewNode[] = [...nodes].reverse();
  let visits = 0;
  while (pending.length > 0) {
    visits += 1;
    assert(visits <= NODES_PER_PREVIEW_MAX * 2, 'plainOf: every node is visited once');
    const node = pending.pop();
    if (node === undefined) {
      break;
    }
    switch (node.kind) {
      case 'text':
        parts.push(node.text);
        break;
      case 'mark':
        pending.push(...[...node.children].reverse());
        break;
      case 'break':
        parts.push('\n');
        break;
      case 'image':
        parts.push(node.alt);
        break;
      case 'chip':
        break;
      default: {
        const exhaustive: never = node;
        return exhaustive;
      }
    }
  }
  const plain = parts
    .join('')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
  return plain.length > RICH_PREVIEW_LIMITS.plainCharsMax ? `${plain.slice(0, RICH_PREVIEW_LIMITS.plainCharsMax)}…` : plain;
}

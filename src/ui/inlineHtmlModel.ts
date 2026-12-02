// The HTML an inline rich text field holds (InlineHtmlField.tsx): words, line breaks and inline marks, the phrasing
// content valid inside a heading, a paragraph or a button (shared/page/htmlContentModel.ts). The same rule reads a
// stored value into the field and writes the field's content back, so what is written is always valid in the host.
//
// Reading a stored value never loses words. One <p> around the whole value is unwrapped quietly: it is the shape the
// full editor used to write, and the words are the same without it. Anything more (several paragraphs, a list, a
// heading, an image, a table) is `reshaped`: blocks become lines joined by <br>, an element the field cannot hold keeps
// its words, and media and scripts are left out. The field then says so in a tooltip and writes nothing until the
// person edits, so opening it never rewrites the stored value (InlineHtmlField `reshaped`).
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { safeHTMLLink } from './htmlFieldModel';

/** The inline marks and the line break the field keeps; every other element is unwrapped or left out. */
export const INLINE_HTML_TAGS: ReadonlySet<string> = new Set([
  'a',
  'b',
  'br',
  'code',
  'em',
  'i',
  'kbd',
  'mark',
  's',
  'small',
  'span',
  'strike',
  'strong',
  'sub',
  'sup',
  'u',
]);

/** Longer stored HTML is not opened inline: the full editor (and its code view) is the place for it. */
export const INLINE_HTML_CHARS_MAX = 20_000;

// Attributes each kept element keeps: a class is how a site styles a marked word; a link keeps where it goes.
const KEPT_ATTRIBUTES: ReadonlySet<string> = new Set(['class', 'title']);
const LINK_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'target', 'rel']);

// Blocks whose words become lines; elements gone with their content (media, code that runs, form controls).
const BLOCK_TAGS: ReadonlySet<string> = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'caption',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
]);
const DROPPED_TAGS: ReadonlySet<string> = new Set([
  'audio',
  'canvas',
  'embed',
  'hr',
  'iframe',
  'img',
  'input',
  'object',
  'picture',
  'script',
  'select',
  'source',
  'style',
  'svg',
  'template',
  'textarea',
  'video',
]);

export type InlineProjection =
  /** `reshaped`: the stored value held more than inline content, shown here as lines; written so only on an edit. */
  | { readonly kind: 'inline'; readonly html: string; readonly reshaped: boolean }
  /** Too long to open inline. */
  | { readonly kind: 'refused' };

/** The stored value as the field shows it. */
export function inlineProjection(value: string, document: Document): InlineProjection {
  if (value.length > INLINE_HTML_CHARS_MAX) {
    return { kind: 'refused' };
  }
  const template = document.createElement('template');
  template.innerHTML = value;
  const content = template.content;
  // One paragraph around everything is the full editor's own wrapper, unwrapped without a word lost.
  const only = onlyParagraph(content);
  const read = inlineNodes(only ?? content, document);
  assert(read.html.length <= value.length * 2 + 64, 'inlineProjection: the projection is bounded by its source');
  return { kind: 'inline', html: read.html, reshaped: read.reshaped };
}

/** The field's content as it is written: inline markup only, without a trailing line break the caret left. */
export function inlineWritten(html: string, document: Document): string {
  assert(html.length <= LIMITS.ipcFieldCharsMax, 'inlineWritten: the field content fits one field');
  const template = document.createElement('template');
  template.innerHTML = html;
  const written = inlineNodes(template.content, document).html.replace(/(?:<br>)+$/, '');
  assert(isInlineHTML(written, document), 'inlineWritten: what is written is inline content only');
  return written;
}

/** Whether `html` holds only the field's inline elements: the postcondition of every write. */
export function isInlineHTML(html: string, document: Document): boolean {
  const template = document.createElement('template');
  template.innerHTML = html;
  const elements = Array.from(template.content.querySelectorAll('*'));
  assert(elements.length <= LIMITS.treeNodesMax, 'isInlineHTML: the element count is bounded');
  return elements.every((element) => INLINE_HTML_TAGS.has(element.localName));
}

function onlyParagraph(content: DocumentFragment): Element | undefined {
  const meaningful = Array.from(content.childNodes).filter((node) => !(node.nodeType === 3 && (node.textContent ?? '').trim() === ''));
  const [first] = meaningful;
  return meaningful.length === 1 && first !== undefined && isElement(first) && first.localName === 'p' && first.attributes.length === 0 ? first : undefined;
}

// Rebuilds `root`'s children as inline content, iteratively (an explicit stack, bounded by the tree limits).
function inlineNodes(root: ParentNode, document: Document): { readonly html: string; readonly reshaped: boolean } {
  const target = document.createElement('div');
  let reshaped = false;
  let count = 0;
  type Step =
    { readonly kind: 'node'; readonly node: Node; readonly parent: Element; readonly depth: number } | { readonly kind: 'break'; readonly parent: Element };
  const stack: Step[] = Array.from(root.childNodes)
    .reverse()
    .map((node) => ({ kind: 'node', node, parent: target, depth: 0 }));
  while (stack.length > 0) {
    count += 1;
    assert(count <= LIMITS.treeNodesMax * 2, 'inlineNodes: the walk is bounded by the tree limit');
    const step = stack.pop();
    assert(step !== undefined, 'inlineNodes: the stack held a step');
    if (step.kind === 'break') {
      // A line between two blocks' words, never a second one in a row or one before any words.
      const last = step.parent.lastChild;
      if (last !== null && !isBreak(last)) {
        step.parent.append(document.createElement('br'));
      }
      continue;
    }
    const { node, parent, depth } = step;
    assert(depth <= LIMITS.treeDepthMax, 'inlineNodes: nesting is bounded');
    if (node.nodeType === 3) {
      parent.append(document.createTextNode(node.textContent ?? ''));
      continue;
    }
    if (!isElement(node)) {
      // A comment, or anything else that is not words: left out, which the field says (`reshaped`).
      reshaped = true;
      continue;
    }
    const name = node.localName;
    const children = Array.from(node.childNodes).reverse();
    if (INLINE_HTML_TAGS.has(name)) {
      const copy = document.createElement(name);
      reshaped = copyAttributes(node, copy) || reshaped;
      parent.append(copy);
      stack.push(...children.map((child): Step => ({ kind: 'node', node: child, parent: copy, depth: depth + 1 })));
      continue;
    }
    reshaped = true;
    if (DROPPED_TAGS.has(name)) {
      continue;
    }
    // A block's words, on a line of their own; any other element's words where it stood.
    const block = BLOCK_TAGS.has(name);
    if (block) {
      stack.push({ kind: 'break', parent });
    }
    stack.push(...children.map((child): Step => ({ kind: 'node', node: child, parent, depth: depth + 1 })));
    if (block) {
      stack.push({ kind: 'break', parent });
    }
  }
  // Breaks placed at either end of the content by its first and last blocks are layout, not lines.
  while (reshaped && target.firstChild !== null && isBreak(target.firstChild)) {
    target.firstChild.remove();
  }
  while (reshaped && target.lastChild !== null && isBreak(target.lastChild)) {
    target.lastChild.remove();
  }
  return { html: target.innerHTML, reshaped };
}

// By node type, not `instanceof`: a template's content lives in an inert document, and a test's DOM in another realm.
function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function isBreak(node: Node): boolean {
  return isElement(node) && node.localName === 'br';
}

// The attributes an inline element keeps; true when any was left out.
function copyAttributes(source: Element, copy: Element): boolean {
  let dropped = false;
  for (const attribute of Array.from(source.attributes)) {
    const link = source.localName === 'a' && LINK_ATTRIBUTES.has(attribute.name);
    const kept = KEPT_ATTRIBUTES.has(attribute.name) || (link && (attribute.name !== 'href' || safeHTMLLink(attribute.value)));
    if (kept) {
      copy.setAttribute(attribute.name, attribute.value);
    } else {
      dropped = true;
    }
  }
  return dropped;
}

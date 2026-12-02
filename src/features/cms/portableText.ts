// Sanity rich text (Portable Text) to and from the HTML Stacki's rich text field
// edits, so a CMS's rich text uses the same editor as a project's.
//
//   Blocks   a paragraph, heading or quote is one block with its style (a quote of
//            several paragraphs is a block each); a list item is a block with
//            `listItem` (bullet or number) and `level`, one deeper per nested list.
//   Marks    bold, italic, underline, strike and code are decorators; a link is
//            an annotation, a `markDefs` entry the text's marks point at.
//
// Anything else a rich text holds — an image or a custom block between the
// paragraphs — has no HTML here, so it is kept, after the edited blocks, rather
// than dropped when the text is saved.

import { assert } from '../../../shared/core/assert';
import { remoteList, remoteObject, type RemoteValue } from '../../../shared/properties/cmsRemoteSchema';

type Fields = { readonly [key: string]: RemoteValue };

const DECORATOR_TAGS: Readonly<Record<string, string>> = {
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  u: 'underline',
  s: 'strike-through',
  strike: 'strike-through',
  code: 'code',
};
const DECORATOR_HTML: Readonly<Record<string, string>> = {
  strong: 'strong',
  em: 'em',
  underline: 'u',
  'strike-through': 's',
  code: 'code',
};
const BLOCK_STYLES = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'];
// Blocks one rich text may hold, and elements read from one edit.
export const PORTABLE_TEXT_BLOCKS_MAX = 2000;
const NODES_MAX = 50_000;
// Sanity's lists nest a few levels; deeper ones are read as the deepest.
const LIST_LEVELS_MAX = 8;

/** Portable Text as HTML; list items are gathered into their lists, nested as their levels say. */
export function portableTextHTML(value: RemoteValue | undefined): string {
  const blocks = (remoteList(value) ?? []).flatMap((item) => {
    const block = remoteObject(item);
    return block?.['_type'] === 'block' ? [block] : [];
  });
  assert(blocks.length <= PORTABLE_TEXT_BLOCKS_MAX, 'Rich text stays within its block bound');
  let html = '';
  // The lists open around the next item, outermost first; each holds one open item.
  const open: ('ul' | 'ol')[] = [];
  const closeTo = (depth: number) => {
    while (open.length > depth) {
      html += `</li></${open.pop()}>`;
    }
  };
  for (const block of blocks) {
    const item = block['listItem'];
    const tag = item === 'number' ? 'ol' : item === 'bullet' ? 'ul' : undefined;
    const inner = spansHTML(block);
    if (tag === undefined) {
      closeTo(0);
      const style = typeof block['style'] === 'string' ? block['style'] : 'normal';
      const element = BLOCK_STYLES.includes(style) ? style : 'p';
      html += `<${element}>${inner}</${element}>`;
      continue;
    }
    const level = typeof block['level'] === 'number' ? Math.trunc(block['level']) : 1;
    // A list opens inside the item before it, so an item is at most one deeper than that one.
    const depth = Math.min(Math.max(level, 1), open.length + 1, LIST_LEVELS_MAX);
    closeTo(depth);
    if (open.length === depth && open[depth - 1] !== tag) {
      closeTo(depth - 1);
    }
    if (open.length === depth) {
      html += '</li>';
    } else {
      open.push(tag);
      html += `<${tag}>`;
    }
    html += `<li>${inner}`;
  }
  closeTo(0);
  return html;
}

/** HTML from the rich text field back to Portable Text, keeping non-text members. */
export function htmlPortableText(
  html: string,
  previous: RemoteValue | undefined,
  context: { readonly document: Document; readonly key: () => string },
): RemoteValue[] {
  const template = context.document.createElement('template');
  template.innerHTML = html;
  const blocks: RemoteValue[] = [];
  let nodes = 0;
  const tick = () => {
    nodes += 1;
    assert(nodes <= NODES_MAX, 'Rich text stays within its node bound');
  };
  let loose: Node[] = [];
  const flush = () => {
    if (loose.some((node) => (node.textContent ?? '').trim() !== '')) {
      blocks.push(blockOf(loose, { style: 'normal' }, { ...context, tick }));
    }
    loose = [];
  };
  for (const node of Array.from(template.content.childNodes)) {
    const tag = isElement(node) ? node.localName : undefined;
    if (isElement(node) && (tag === 'ul' || tag === 'ol')) {
      flush();
      blocks.push(...listBlocks(node, { ...context, tick }));
    } else if (tag !== undefined && ['p', 'div', 'pre', ...BLOCK_STYLES].includes(tag)) {
      flush();
      const style = BLOCK_STYLES.includes(tag) ? tag : 'normal';
      blocks.push(...styledBlocks(Array.from(node.childNodes), style, { ...context, tick }));
    } else {
      loose.push(node);
    }
  }
  flush();
  const kept = (remoteList(previous) ?? []).filter((item) => remoteObject(item)?.['_type'] !== 'block');
  assert(blocks.length <= PORTABLE_TEXT_BLOCKS_MAX, 'An edit stays within the block bound');
  return [...blocks, ...kept];
}

// A list's items in reading order, each nested list's items one level deeper, after the item that holds it.
function listBlocks(list: Element, reading: Reading): RemoteValue[] {
  const blocks: RemoteValue[] = [];
  const entries = (of: Element, level: number) => Array.from(of.childNodes, (node) => ({ node, level, listItem: of.localName === 'ol' ? 'number' : 'bullet' }));
  const queue = entries(list, 1);
  while (queue.length > 0) {
    const next = queue.shift();
    assert(next !== undefined, 'A queued list entry exists');
    reading.tick();
    const { node, level, listItem } = next;
    if (!isElement(node) && (node.textContent ?? '').trim() === '') {
      continue;
    }
    const children = isElement(node) ? Array.from(node.childNodes) : [node];
    const own = children.filter((child) => !isList(child));
    blocks.push(blockOf(inLines(own, reading), { style: 'normal', listItem, level }, reading));
    queue.unshift(...children.filter(isList).flatMap((nested) => entries(nested, Math.min(level + 1, LIST_LEVELS_MAX))));
  }
  return blocks;
}

// A quote (or any block) of several paragraphs is a block for each; its words alone are one.
function styledBlocks(nodes: readonly Node[], style: string, reading: Reading): RemoteValue[] {
  if (!nodes.some((node) => isParagraph(node) || isList(node))) {
    return [blockOf(nodes, { style }, reading)];
  }
  return nodes.flatMap((node): RemoteValue[] => {
    if (isList(node)) {
      return listBlocks(node, reading);
    }
    const words = isParagraph(node) ? Array.from(node.childNodes) : [node];
    return (node.textContent ?? '').trim() === '' ? [] : [blockOf(words, { style }, reading)];
  });
}

// An item's paragraphs read as lines of it, so the words of one never run into the next.
function inLines(nodes: readonly Node[], reading: Reading): readonly Node[] {
  return nodes.flatMap((node, index): Node[] => {
    if (!isParagraph(node)) {
      return [node];
    }
    const before = index > 0 && (nodes[index - 1]?.textContent ?? '').trim() !== '';
    return [...(before ? [reading.document.createElement('br')] : []), ...Array.from(node.childNodes)];
  });
}

function isList(node: Node): node is Element {
  return isElement(node) && (node.localName === 'ul' || node.localName === 'ol');
}

function isParagraph(node: Node): node is Element {
  return isElement(node) && node.localName === 'p';
}

function spansHTML(block: Fields): string {
  const definitions = new Map<string, string>();
  for (const entry of remoteList(block[MARK_DEFINITIONS]) ?? []) {
    const definition = remoteObject(entry);
    const key = definition?.['_key'];
    const href = definition?.['href'];
    if (typeof key === 'string' && typeof href === 'string') {
      definitions.set(key, href);
    }
  }
  return (remoteList(block['children']) ?? [])
    .map((child) => {
      const span = remoteObject(child);
      const text = typeof span?.['text'] === 'string' ? span['text'] : '';
      let html = escapeHTML(text).replace(/\n/g, '<br>');
      for (const mark of remoteList(span?.['marks']) ?? []) {
        const tag = typeof mark === 'string' ? DECORATOR_HTML[mark] : undefined;
        const href = typeof mark === 'string' ? definitions.get(mark) : undefined;
        if (tag !== undefined) {
          html = `<${tag}>${html}</${tag}>`;
        } else if (href !== undefined) {
          html = `<a href="${escapeHTML(href)}">${html}</a>`;
        }
      }
      return html;
    })
    .join('');
}

interface Reading {
  readonly document: Document;
  readonly key: () => string;
  /** Counts one node read against the edit's node limit. */
  readonly tick: () => void;
}

// Sanity's name for a block's annotation definitions (links), written as it spells it.
const MARK_DEFINITIONS = 'markDefs';

function blockOf(
  nodes: readonly Node[],
  shape: { readonly style: string; readonly listItem?: string; readonly level?: number },
  reading: Reading,
): RemoteValue {
  const children: Fields[] = [];
  const definitions: Fields[] = [];
  const queue: { readonly node: Node; readonly marks: readonly string[] }[] = nodes.map((node) => ({
    node,
    marks: [],
  }));
  // Depth first, in document order: each node's children go to the front.
  while (queue.length > 0) {
    const next = queue.shift();
    reading.tick();
    if (next === undefined) {
      break;
    }
    const { node, marks } = next;
    if (node.nodeType === node.TEXT_NODE) {
      children.push(span(node.textContent ?? '', marks, reading));
    } else if (isElement(node)) {
      const own = markOf(node, definitions, reading);
      const inner = own === undefined ? marks : [...marks, own];
      if (node.localName === 'br') {
        children.push(span('\n', marks, reading));
      }
      queue.unshift(...Array.from(node.childNodes).map((child) => ({ node: child, marks: inner })));
    }
  }
  return {
    _type: 'block',
    _key: reading.key(),
    style: shape.style,
    ...(shape.listItem === undefined ? {} : { listItem: shape.listItem, level: shape.level ?? 1 }),
    [MARK_DEFINITIONS]: definitions,
    children: children.length > 0 ? children : [span('', [], reading)],
  };
}

// An element's own mark: a decorator by tag, or a link annotation it defines.
function markOf(element: Element, definitions: Fields[], reading: Reading): string | undefined {
  const decorator = DECORATOR_TAGS[element.localName];
  if (decorator !== undefined) {
    return decorator;
  }
  const href = element.localName === 'a' ? element.getAttribute('href') : undefined;
  if (href === undefined || href === null) {
    return undefined;
  }
  const key = reading.key();
  definitions.push({ _type: 'link', _key: key, href });
  return key;
}

function span(text: string, marks: readonly string[], reading: Reading): Fields {
  return { _type: 'span', _key: reading.key(), text, marks: [...new Set(marks)] };
}

function escapeHTML(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// By node type rather than `instanceof`, which fails across documents and windows.
function isElement(node: Node): node is Element {
  return node.nodeType === node.ELEMENT_NODE;
}

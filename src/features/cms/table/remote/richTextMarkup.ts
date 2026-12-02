// A connected CMS's rich text (Sanity's Portable Text, Payload's Lexical) read
// into the few tags a cell's rich preview draws, so a body's emphasis, bold,
// code, links and paragraph breaks read in the table as they do on the page.
//
// Both formats are trees whose leaves carry `text`: Portable Text names a
// span's marks (`strong`, `em`, a key into its block's `markDefs` for a link);
// Lexical sets bits in a text node's `format` and wraps linked words in a
// `link` node. The walk is iterative, visits a bounded number of nodes and
// stops once the cell has enough words, so a huge body costs no more than a
// short one. Words are escaped: only the tags written here are markup, and
// the preview draws those from its allowlist.
import { assert } from '../../../../../shared/core/assert';
import { remoteList, remoteObject, type RemoteValue } from '../../../../../shared/properties/cmsRemoteSchema';
import { TABLE_LIMITS } from '../tableLimits';

export const RICH_TEXT_MARKUP_LIMITS = {
  /** Nodes of one body visited for its cell. */
  nodesMax: 2_000,
} as const satisfies Record<string, number>;

// Portable Text's decorators, by the tag each reads as.
const PORTABLE_MARKS: ReadonlyMap<string, string> = new Map([
  ['strong', 'strong'],
  ['em', 'em'],
  ['code', 'code'],
  ['underline', 'u'],
  ['strike-through', 's'],
]);

// Lexical's text format bits, by the tag each reads as (lexical's IS_BOLD, IS_ITALIC and the rest).
const LEXICAL_FORMATS: readonly (readonly [number, string])[] = [
  [1, 'strong'],
  [2, 'em'],
  [4, 's'],
  [8, 'u'],
  [16, 'code'],
  [32, 'sub'],
  [64, 'sup'],
];

// Lexical's block nodes: each starts a new line in the preview.
const LEXICAL_BLOCKS: ReadonlySet<string> = new Set(['paragraph', 'heading', 'quote', 'listitem', 'code']);
const LEXICAL_LINKS: ReadonlySet<string> = new Set(['link', 'autolink']);

type Pending = { readonly kind: 'node'; readonly node: RemoteValue } | { readonly kind: 'close'; readonly tag: string };

/** The start of a rich text body as markup for a cell's preview; '' when it holds no words. */
export function richTextMarkup(value: RemoteValue | undefined): string {
  const parts: string[] = [];
  let length = 0;
  // Every part counts toward the bound, tags and breaks included, so the markup stays near the cell's limit.
  const add = (part: string): void => {
    parts.push(part);
    length += part.length;
  };
  let words = false;
  let links: ReadonlyMap<string, string> = new Map();
  const pending: Pending[] = value === undefined ? [] : [{ kind: 'node', node: value }];
  let visited = 0;
  for (; visited < RICH_TEXT_MARKUP_LIMITS.nodesMax && pending.length > 0 && length < TABLE_LIMITS.previewSourceCharsMax; visited++) {
    const next = pending.pop();
    assert(next !== undefined, 'richTextMarkup: the loop runs only while nodes are pending');
    if (next.kind === 'close') {
      add(`</${next.tag}>`);
      continue;
    }
    const list = remoteList(next.node);
    if (list !== undefined) {
      // Only as many entries as the walk may visit: a list of thousands costs no more than the bound.
      const kept = list.slice(0, RICH_TEXT_MARKUP_LIMITS.nodesMax);
      for (let index = kept.length - 1; index >= 0; index--) {
        const node = kept[index];
        if (node !== undefined) {
          pending.push({ kind: 'node', node });
        }
      }
      continue;
    }
    const object = remoteObject(next.node);
    if (object === undefined) {
      continue;
    }
    if (startsBlock(object) && words) {
      add('<br>');
    }
    const markDefinitions = remoteList(object['markDefs']);
    if (markDefinitions !== undefined) {
      links = portableLinks(markDefinitions);
    }
    const text = object['text'];
    if (typeof text === 'string') {
      add(leafMarkup(object, text, links));
      words = words || text.trim() !== '';
      continue;
    }
    if (object['type'] === 'linebreak') {
      add('<br>');
      continue;
    }
    const children = object['children'] ?? object['root'];
    const url = object['url'] ?? remoteObject(object['fields'])?.['url'];
    if (typeof url === 'string' && LEXICAL_LINKS.has(String(object['type']))) {
      add(`<a href="${escapeAttribute(url)}">`);
      pending.push({ kind: 'close', tag: 'a' });
    }
    if (children !== undefined) {
      pending.push({ kind: 'node', node: children });
    }
  }
  // A visit adds a break and a leaf, or a link's opening: never more than two parts.
  assert(parts.length <= visited * 2, 'richTextMarkup: each visited node adds at most two parts');
  return words ? parts.join('') : '';
}

function startsBlock(object: { readonly [key: string]: RemoteValue }): boolean {
  if (object['_type'] === 'block') {
    return true;
  }
  const type = object['type'];
  return typeof type === 'string' && LEXICAL_BLOCKS.has(type);
}

// A span's words inside the tags its marks name: decorators, a Portable Text link by its key, Lexical's format bits.
function leafMarkup(object: { readonly [key: string]: RemoteValue }, text: string, links: ReadonlyMap<string, string>): string {
  const tags: string[] = [];
  let href: string | undefined;
  for (const mark of remoteList(object['marks']) ?? []) {
    if (typeof mark !== 'string') {
      continue;
    }
    const tag = PORTABLE_MARKS.get(mark);
    if (tag !== undefined) {
      tags.push(tag);
    } else {
      href = links.get(mark) ?? href;
    }
  }
  const format = object['format'];
  if (typeof format === 'number' && Number.isSafeInteger(format)) {
    for (const [bit, tag] of LEXICAL_FORMATS) {
      if ((format & bit) === bit) {
        tags.push(tag);
      }
    }
  }
  const inner = tags.reduce((words, tag) => `<${tag}>${words}</${tag}>`, escapeText(text));
  return href === undefined ? inner : `<a href="${escapeAttribute(href)}">${inner}</a>`;
}

// A block's link annotations by key, for the spans that name them.
function portableLinks(markDefinitions: readonly RemoteValue[]): ReadonlyMap<string, string> {
  const links = new Map<string, string>();
  for (const definition of markDefinitions) {
    const object = remoteObject(definition);
    const key = object?.['_key'];
    const href = object?.['href'];
    if (typeof key === 'string' && typeof href === 'string') {
      links.set(key, href);
    }
  }
  return links;
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttribute(text: string): string {
  return escapeText(text).replace(/"/g, '&quot;');
}

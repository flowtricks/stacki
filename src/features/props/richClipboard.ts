// The Content field's own clipboard format: a selection with its data chips kept.
//
// Left to the browser, a copy of words and chips writes what is drawn: each chip as its
// label ("title"), so a paste back gave the word, not the binding, and the chips were lost.
// A copy therefore writes three things: plain text and HTML for any other app, with each chip
// as the `{expression}` it stands for (its label alone would read as an ordinary word), and
// this format, the inline nodes themselves, which a paste into any Content field reads back
// as the same words, marks and chips. The clipboard is a boundary: whatever arrives under
// this type is parsed here, bounded, and refused whole when any part of it is unknown, and a
// refused payload leaves the paste to the field's ordinary handling of the text beside it.
import { assert } from '../../../shared/core/assert';
import { LIMITS, PLATFORM_LIMITS } from '../../../shared/core/limits';
import { toArray, toRecord } from '../../../shared/core/record';
import type { Attr } from '../../../shared/page/pageNode';
import { INLINE_TAGS, type InlineNode } from './richContentModel';

/** The clipboard type Stacki's inline payload travels under. */
export const RICH_CLIPBOARD_TYPE = 'application/x-stacki-inline+json';
const RICH_CLIPBOARD_FORMAT = 'stacki-inline';
const RICH_CLIPBOARD_VERSION = 1;

export const RICH_CLIPBOARD_LIMITS = {
  // A Content field holds a sentence or a few paragraphs; a payload past this is not one.
  payloadCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  // Nodes in one payload, every level counted.
  nodesMax: PLATFORM_LIMITS.arrayLengthMax,
  // Inline markup nests a few levels (<a><strong><em>); past this the payload is not inline content.
  depthMax: PLATFORM_LIMITS.htmlTreeDepthMax,
  // One text run, expression or attribute value.
  valueCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const satisfies Record<string, number>;

// The attributes the field reads off its own markup (richContentModel.ts richReadElement).
const ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'class', 'target', 'rel']);
// A link may go to a page, a site, an address or a number; a script or an inline document is never one.
const URL_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'mailto', 'tel']);
const URL_SCHEME_PATTERN = /^\s*([a-z][a-z0-9+.-]*):/i;
const EXPRESSION_PATTERN = /^\{[^{}]*\}$/;

/** The payload a copy of `nodes` writes under RICH_CLIPBOARD_TYPE, or undefined when it is past the bound. */
export function richClipboardPayload(nodes: readonly InlineNode[]): string | undefined {
  assert(nodes.length <= LIMITS.treeNodesMax, 'richClipboardPayload: the nodes are bounded');
  const payload = JSON.stringify({ format: RICH_CLIPBOARD_FORMAT, version: RICH_CLIPBOARD_VERSION, nodes: nodes.map(withoutPreview) });
  if (payload.length <= RICH_CLIPBOARD_LIMITS.payloadCharsMax) {
    return payload;
  }
  return undefined; // Too big to carry: the copy is the text and HTML alone, as any other app's.
}

/**
 * The inline nodes in a payload read off the clipboard, or undefined when it is not one this
 * version wrote: not JSON, another format or version, past a bound, or any node not exactly a
 * text run, a `{expression}` or inline markup with the field's own attributes.
 */
export function parseRichClipboard(raw: string): readonly InlineNode[] | undefined {
  if (raw.length === 0) {
    return undefined;
  }
  if (raw.length > RICH_CLIPBOARD_LIMITS.payloadCharsMax) {
    return undefined;
  }
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return undefined; // Not JSON: another app's data under the same type.
  }
  const record = toRecord(input);
  if (record === undefined) {
    return undefined;
  }
  if (record['format'] !== RICH_CLIPBOARD_FORMAT) {
    return undefined;
  }
  if (record['version'] !== RICH_CLIPBOARD_VERSION) {
    return undefined;
  }
  const budget = new NodeBudget(RICH_CLIPBOARD_LIMITS.nodesMax);
  const nodes = parseNodes(record['nodes'], budget, 0);
  assert(budget.left() >= 0, 'parseRichClipboard: the node budget is never overdrawn');
  return nodes;
}

// The nodes one payload may still hold, shared by every level of the parse.
class NodeBudget {
  private remaining: number;
  constructor(limit: number) {
    assert(Number.isSafeInteger(limit), 'NodeBudget: the limit is an integer');
    this.remaining = limit;
  }
  /** Takes `count` nodes; false, taking none, when fewer are left. */
  take(count: number): boolean {
    if (count <= this.remaining) {
      this.remaining -= count;
      return true;
    }
    return false;
  }
  left(): number {
    return this.remaining;
  }
}

// A list of nodes at `depth`. Recursion follows the markup's nesting, bounded by depthMax and the shared node budget.
function parseNodes(input: unknown, budget: NodeBudget, depth: number): InlineNode[] | undefined {
  if (depth > RICH_CLIPBOARD_LIMITS.depthMax) {
    return undefined;
  }
  const items = toArray(input);
  if (items === undefined) {
    return undefined;
  }
  if (!budget.take(items.length)) {
    return undefined;
  }
  const nodes: InlineNode[] = [];
  for (const item of items) {
    const node = parseNode(item, budget, depth);
    if (node === undefined) {
      return undefined; // One unknown node refuses the whole payload: a part of a paste would be a surprise.
    }
    nodes.push(node);
  }
  assert(nodes.length === items.length, 'parseNodes: every item became a node');
  return nodes;
}

function parseNode(input: unknown, budget: NodeBudget, depth: number): InlineNode | undefined {
  const record = toRecord(input);
  if (record === undefined) {
    return undefined;
  }
  const value = record['value'];
  switch (record['kind']) {
    case 'text':
      return typeof value === 'string' && value.length <= RICH_CLIPBOARD_LIMITS.valueCharsMax ? { kind: 'text', value } : undefined;
    case 'expr':
      return typeof value === 'string' && value.length <= RICH_CLIPBOARD_LIMITS.valueCharsMax && EXPRESSION_PATTERN.test(value)
        ? { kind: 'expr', value }
        : undefined;
    case 'element':
      return parseElement(record, budget, depth);
    default:
      return undefined;
  }
}

function parseElement(record: Record<string, unknown>, budget: NodeBudget, depth: number): InlineNode | undefined {
  const name = record['name'];
  if (typeof name !== 'string') {
    return undefined;
  }
  if (!INLINE_TAGS.has(name)) {
    return undefined;
  }
  const props = parseProps(record['props']);
  if (props === undefined) {
    return undefined;
  }
  if (name === 'br') {
    // A break holds nothing, and says so with no children at all.
    return record['children'] === undefined ? { kind: 'element', name, props, children: undefined } : undefined;
  }
  const children = parseNodes(record['children'], budget, depth + 1);
  if (children === undefined) {
    return undefined;
  }
  return { kind: 'element', name, props, children };
}

function parseProps(input: unknown): Readonly<Record<string, Attr>> | undefined {
  if (input === undefined) {
    return {};
  }
  const record = toRecord(input);
  if (record === undefined) {
    return undefined;
  }
  const parsed: [string, Attr][] = [];
  for (const [key, entry] of Object.entries(record)) {
    const attribute = parseAttribute(key, entry);
    if (attribute === undefined) {
      return undefined;
    }
    parsed.push([key, attribute]);
  }
  return Object.fromEntries(parsed);
}

function parseAttribute(key: string, input: unknown): Attr | undefined {
  if (!ATTRIBUTES.has(key)) {
    return undefined;
  }
  const record = toRecord(input);
  if (record === undefined) {
    return undefined;
  }
  const value = record['value'];
  if (record['type'] !== 'string') {
    return undefined;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  if (value.length > RICH_CLIPBOARD_LIMITS.valueCharsMax) {
    return undefined;
  }
  if (key === 'href') {
    const scheme = URL_SCHEME_PATTERN.exec(value)?.[1];
    if (scheme !== undefined && !URL_SCHEMES.has(scheme.toLowerCase())) {
      return undefined; // `javascript:`, `data:` and the like: never a link a paste may write.
    }
  }
  return { type: 'string', value };
}

// A chip's preview is what the page showed when it was copied; the binding is what is pasted.
function withoutPreview(node: InlineNode): InlineNode {
  if (node.kind === 'expr') {
    return { kind: 'expr', value: node.value };
  }
  if (node.kind === 'element' && node.children !== undefined) {
    return { ...node, children: node.children.map(withoutPreview) };
  }
  return node;
}

// The tree a rich preview draws, built from the scanner's tokens
// (richPreviewTokens.ts) one token at a time. The tables below are the
// allowlist: a tag is a mark (italic, bold, ...), a transparent wrapper, a
// block that becomes a space, a void that leaves nothing, a break, an image,
// or else a chip with its name. The builder owns its mutable state (the open
// elements, the node count, the white space) privately; richPreviewModel.ts
// drives it and reads the finished nodes.

import { assert } from '../../../shared/core/assert';
import { RICH_PREVIEW_LIMITS, type PreviewMark, type PreviewNode } from './richPreviewNodes';
import type { PreviewToken } from './richPreviewTokens';

// How each tag the preview knows is drawn. A tag in none of these lists is a chip.
const MARKS: ReadonlyMap<string, PreviewMark> = new Map([
  ['em', 'italic'],
  ['i', 'italic'],
  ['cite', 'italic'],
  ['var', 'italic'],
  ['dfn', 'italic'],
  ['strong', 'bold'],
  ['b', 'bold'],
  ['u', 'underline'],
  ['ins', 'underline'],
  ['s', 'strike'],
  ['del', 'strike'],
  ['strike', 'strike'],
  ['code', 'code'],
  ['kbd', 'code'],
  ['samp', 'code'],
  ['tt', 'code'],
  ['sup', 'sup'],
  ['sub', 'sub'],
]);
// Inline elements that change nothing a one-line preview can show: their words read as they are.
const TRANSPARENT: ReadonlySet<string> = new Set([
  'span',
  'font',
  'mark',
  'small',
  'big',
  'abbr',
  'q',
  'time',
  'data',
  'bdi',
  'bdo',
  'label',
  'nobr',
  'picture',
]);
// Block elements: one line has no blocks, so each becomes a space between its neighbours' words.
const BLOCKS: ReadonlySet<string> = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'nav',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
  'address',
  'details',
  'summary',
  'fieldset',
  'legend',
  'hgroup',
]);
// Void elements that leave nothing in a preview, and the source elements of media.
const NOTHING: ReadonlySet<string> = new Set(['wbr', 'meta', 'link', 'base', 'col', 'colgroup', 'param', 'source', 'track', 'area', 'input', 'embed', 'frame']);
// Link addresses a reader could follow. Anything else with a scheme (javascript:, data:, vbscript:) is not drawn as a link.
const LINK_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'mailto', 'tel']);

interface Frame {
  /** The tag as its closing tag must name it: lower case for HTML, as written for a component. */
  readonly name: string;
  readonly mark: PreviewMark | undefined;
  readonly block: boolean;
  readonly children: PreviewNode[];
}

interface FrameStart {
  readonly name: string;
  readonly mark: PreviewMark | undefined;
  readonly block: boolean;
  readonly selfClosing: boolean;
}

export class PreviewTreeBuilder {
  private readonly stack: Frame[] = [{ name: '', mark: undefined, block: false, children: [] }];
  private count = 0;
  private clippedByBound = false;
  /** Whether the last thing drawn ends in a space (or is the start), so the next run of spaces collapses into it. */
  private afterSpace = true;

  /** Whether the node bound is reached; the caller stops feeding tokens. */
  full(): boolean {
    return this.count >= RICH_PREVIEW_LIMITS.nodesMax;
  }

  /** The control flow of the tree: each token opens, closes or adds, by what its tag is. */
  read(token: PreviewToken): void {
    assert(!this.full(), 'PreviewTreeBuilder.read: no token is read past the node bound');
    switch (token.kind) {
      case 'text':
        this.addText(token.text);
        return;
      case 'close':
        this.closeNamed(tagKey(token.name));
        return;
      case 'open':
        this.open(token);
        return;
      default: {
        const exhaustive: never = token;
        return exhaustive;
      }
    }
  }

  /** Closes what was left open and hands over the nodes, and whether a bound cut them short. */
  finish(): { readonly nodes: readonly PreviewNode[]; readonly clipped: boolean } {
    while (this.stack.length > 1) {
      this.closeTop();
    }
    const root = this.stack[0];
    assert(root !== undefined, 'PreviewTreeBuilder.finish: the root frame outlives the tokens');
    assert(this.count <= RICH_PREVIEW_LIMITS.nodesMax + 2 * RICH_PREVIEW_LIMITS.depthMax + 1, 'PreviewTreeBuilder.finish: the node bound holds');
    return { nodes: trimmedEnd(root.children), clipped: this.clippedByBound || this.full() };
  }

  private open(token: Extract<PreviewToken, { kind: 'open' }>): void {
    const key = tagKey(token.name);
    const start = { name: key, mark: undefined, block: false, selfClosing: token.selfClosing };
    if (key === token.name && /^[A-Z]/.test(token.name)) {
      // A component (`<Greeting />`): its name in a chip, then any words it wraps.
      this.addChip(token.name);
      this.push(start);
      return;
    }
    if (key === 'br') {
      this.addNode({ kind: 'break' });
      this.afterSpace = true;
      return;
    }
    if (key === 'img') {
      this.addNode({ kind: 'image', alt: (token.attributes.get('alt') ?? '').replace(/\s+/g, ' ').trim() });
      this.afterSpace = false;
      return;
    }
    if (key === 'hr') {
      this.addText(' ');
      return;
    }
    if (NOTHING.has(key)) {
      return;
    }
    if (key === 'a') {
      this.push({ ...start, mark: linkMark(token.attributes.get('href')) });
      return;
    }
    const mark = MARKS.get(key);
    if (mark !== undefined) {
      this.push({ ...start, mark });
      return;
    }
    if (TRANSPARENT.has(key)) {
      this.push(start);
      return;
    }
    if (BLOCKS.has(key)) {
      this.addText(' ');
      this.push({ ...start, block: true });
      return;
    }
    // An element the preview cannot draw (`<video>`, `<my-widget>`): its name in a chip, then its words.
    this.addChip(key);
    this.push(start);
  }

  private push(start: FrameStart): void {
    if (start.selfClosing) {
      return;
    }
    if (this.stack.length > RICH_PREVIEW_LIMITS.depthMax) {
      // Past the depth bound, deeper tags read as their words: the frame is not kept.
      this.clippedByBound = true;
      return;
    }
    this.stack.push({ name: start.name, mark: start.mark, block: start.block, children: [] });
    assert(this.stack.length <= RICH_PREVIEW_LIMITS.depthMax + 1, 'PreviewTreeBuilder.push: the depth bound holds');
  }

  // A closing tag closes the nearest open element of its name and any left open inside it; a closing tag nothing opened is ignored.
  private closeNamed(name: string): void {
    let found = -1;
    for (let index = this.stack.length - 1; index > 0; index -= 1) {
      if (this.stack[index]?.name === name) {
        found = index;
        break;
      }
    }
    if (found === -1) {
      return;
    }
    while (this.stack.length > found) {
      this.closeTop();
    }
    assert(this.stack.length === found, 'PreviewTreeBuilder.closeNamed: the named frame is closed');
  }

  private closeTop(): void {
    assert(this.stack.length > 1, 'PreviewTreeBuilder.closeTop: the root frame is never closed');
    const frame = this.stack.pop();
    const parent = this.stack[this.stack.length - 1];
    assert(frame !== undefined, 'PreviewTreeBuilder.closeTop: a frame was open');
    assert(parent !== undefined, 'PreviewTreeBuilder.closeTop: a frame has a parent');
    if (frame.mark !== undefined && frame.children.length > 0) {
      parent.children.push({ kind: 'mark', mark: frame.mark, children: frame.children });
    } else {
      parent.children.push(...frame.children);
    }
    if (frame.block) {
      this.addText(' ');
    }
  }

  private addChip(name: string): void {
    this.addNode({ kind: 'chip', name });
    this.afterSpace = false;
  }

  private addNode(node: PreviewNode): void {
    const top = this.stack[this.stack.length - 1];
    assert(top !== undefined, 'PreviewTreeBuilder.addNode: a frame is open');
    top.children.push(node);
    this.count += 1;
  }

  // Words as a browser lays them out: every run of white space is one space, and none follows another.
  private addText(text: string): void {
    let words = text.replace(/[ \t\n\r\f]+/g, ' ');
    if (this.afterSpace && words.startsWith(' ')) {
      words = words.slice(1);
    }
    if (words === '') {
      return;
    }
    this.afterSpace = words.endsWith(' ');
    this.addNode({ kind: 'text', text: words });
  }
}

// A link is styled only when its address is one a reader could follow. The address itself is never kept.
function linkMark(href: string | undefined): PreviewMark | undefined {
  if (href === undefined) {
    return undefined;
  }
  // Browsers ignore tabs, new lines and controls inside a scheme (`java\tscript:`), so the check does too.
  const address = href.replace(/[\u0000- \u007f]+/g, '').toLowerCase();
  if (address === '') {
    return undefined;
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(address);
  if (scheme === null) {
    return 'link';
  }
  return LINK_SCHEMES.has(scheme[1] ?? '') ? 'link' : undefined;
}

// HTML tag names are read in lower case; a component's name (`Greeting`, `Icon.Star`) keeps its case.
function tagKey(name: string): string {
  const component = /^[A-Z]/.test(name) && /[a-z]/.test(name);
  return component ? name : name.toLowerCase();
}

// The nodes without the space a closing block or a trailing word left at the very end.
function trimmedEnd(nodes: readonly PreviewNode[]): readonly PreviewNode[] {
  const last = nodes[nodes.length - 1];
  if (last === undefined) {
    return nodes;
  }
  if (last.kind === 'text' && last.text.endsWith(' ')) {
    const text = last.text.trimEnd();
    return text === '' ? nodes.slice(0, -1) : [...nodes.slice(0, -1), { kind: 'text', text }];
  }
  return nodes;
}

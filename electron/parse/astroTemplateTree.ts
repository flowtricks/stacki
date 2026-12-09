// An .astro template read as a tree, by Stacki itself: elements, components,
// expressions, the text inside them and every attribute as written, each with
// its UTF-16 offset into the file. The Properties panel's walks (finding a
// prop's reads, renaming a prop or an option on every instance, removing a
// prop, listing the instances that pass one) and the component removal plan
// read pages through it.
//
// Why not the Astro compiler: @astrojs/compiler 4's synchronous parse copies
// the source for every node it builds, so its WebAssembly heap (2 GiB) ran out
// on pages of about 130 to 300 kilobytes. The exhausted Go runtime then threw
// from a timer after the call had returned, an uncaught error in Electron's
// main process. A page is user content and may be any size (AGENTS.md rule 11):
// this reader is one forward pass with an explicit stack, so its time and
// memory grow with the page and nothing else.
//
// What it reads the way the compiler does (test/electron/parse/astroTemplateTree.test.ts
// holds it to the compiler's tree on the property-edit fixtures):
//   - the frontmatter is skipped (astroFence.ts decides where it ends);
//   - `{…}` in markup is an expression; its code is text, and markup inside it
//     (`{items.map((item) => <Card />)}`) is elements again, at any depth;
//   - `<script>` and `<style>`, and any element marked `is:raw`, hold raw text;
//   - an attribute is `quoted`, `empty`, `expression`, `spread`, `shorthand`
//     or `template-literal`, with its value and its raw text as written;
//   - tags are elements, components (capitalised or dotted), custom elements
//     (with a dash) or fragments (`<>` and `<Fragment>`).
// It is tolerant where HTML is: a close tag with no open one is ignored, and an
// element left open closes with its parent. It refuses only text no reading
// could place: a tag, a comment, an attribute value or a `{` that never ends.
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { HTML_VOID_TAGS } from '../../shared/page/htmlTags';
import { readFence } from './astroFence';
import { findMatchingBrace, skipStringOrComment } from './astroLexical';

export type TemplateAttributeKind = 'quoted' | 'empty' | 'expression' | 'spread' | 'shorthand' | 'template-literal';

export interface TemplateAttribute {
  readonly kind: TemplateAttributeKind;
  /** The name as written; for a spread or a shorthand, the expression inside the braces. */
  readonly name: string;
  /** The value without its quotes, backticks or braces; '' for an empty attribute. */
  readonly value: string;
  /** A quoted or template-literal value with its quotes or backticks; undefined for the other kinds. */
  readonly raw: string | undefined;
  /** The UTF-16 offset of the name (of the expression, for a spread or a shorthand). */
  readonly start: number;
}

export type TemplateTagType = 'element' | 'component' | 'custom-element' | 'fragment';

export interface TemplateTag {
  readonly type: TemplateTagType;
  readonly name: string;
  readonly attributes: readonly TemplateAttribute[];
  readonly children: readonly TemplateNode[];
  /** The UTF-16 offset of the tag's `<`. */
  readonly start: number;
  /** The UTF-16 offset just past the opening tag's `>`: where its attributes end and its children begin. */
  readonly openEnd: number;
}

export type TemplateNode =
  | { readonly type: 'root'; readonly children: readonly TemplateNode[]; readonly start: number }
  | TemplateTag
  | { readonly type: 'expression'; readonly children: readonly TemplateNode[]; readonly start: number }
  | { readonly type: 'text' | 'comment' | 'doctype'; readonly value: string; readonly start: number };

export interface TemplateTree {
  readonly root: TemplateNode;
  /** Every node beneath and including the root: the bound of any walk over this tree. */
  readonly nodeCount: number;
}

/** The template's tree and its node count, or where and why it cannot be read. */
export function parseTemplateTree(source: string): Result<TemplateTree> {
  const fence = readFence(source);
  if (fence.kind === 'unreadable') {
    return err({ code: 'syntax', message: `The page has ${fence.what}.` });
  }
  const start = fence.kind === 'fence' ? fence.length : source.startsWith('﻿') ? 1 : 0;
  assert(start <= source.length, 'parseTemplateTree: the template starts inside the source');
  const built = buildTree(source, start);
  if (typeof built === 'string') {
    return err({ code: 'syntax', message: built });
  }
  assert(built.nodeCount >= 1, 'parseTemplateTree: the root is counted');
  return ok(built);
}

// A container being filled: the root, an open tag or an open expression. Its
// children array is the one the finished node holds; mutation stays inside
// this module and ends when the pass does.
interface Frame {
  readonly kind: 'markup' | 'code';
  readonly name: string;
  readonly children: TemplateNode[];
  /** Where the text not yet made a node begins. */
  textStart: number;
  /** Open braces, for an expression; the frame closes when they balance. */
  braces: number;
}

const DELIMITER = /[<{]/g;
const TAG_NAME = /[A-Za-z][\w.:$-]*/y;
const ATTRIBUTE_NAME = /[^\s"'<>/={}]+/y;
const UNQUOTED_VALUE = /[^\s>]+/y;
const CLOSE_TAG = /<\/([A-Za-z][\w.:$-]*)?\s*>/y;
// What may come before markup inside code: the start of the expression, an operator, an arrow, a bracket or a separator.
const JSX_AFTER = new Set(['{', '(', '[', ',', '=', '>', '?', ':', '&', '|', '!', ';']);

type Built = { readonly root: TemplateNode; readonly nodeCount: number } | string;

// The one pass: markup frames look for the next `<` or `{`, code frames move a character (or a string, comment or
// literal) at a time. Each step moves `position` forward, so the pass ends within the template's length.
function buildTree(source: string, start: number): Built {
  const root: Frame = { kind: 'markup', name: '', children: [], textStart: start, braces: 0 };
  const stack: Frame[] = [root];
  let nodeCount = 1;
  let position = start;
  // The text the innermost open frame holds from where its last node ended to `end`, made a node when there is any.
  const flush = (end: number): void => {
    const top = stack[stack.length - 1];
    assert(top !== undefined, 'buildTree: the root is never closed');
    assert(top.textStart <= end, 'buildTree: text ends after it starts');
    if (top.textStart < end) {
      top.children.push({ type: 'text', value: source.slice(top.textStart, end), start: top.textStart });
      nodeCount += 1;
    }
    top.textStart = end;
  };
  for (let steps = 0; position < source.length; steps += 1) {
    assert(steps <= source.length, 'buildTree: every step moves forward');
    const frame = stack[stack.length - 1];
    assert(frame !== undefined, 'buildTree: the root is never closed');
    const before = position;
    if (frame.kind === 'code') {
      const next = codeStep(source, position, frame.textStart);
      if (next.kind === 'brace') {
        frame.braces += next.delta;
        assert(frame.braces >= 0, 'buildTree: braces balance before they go negative');
        if (frame.braces > 0) {
          position += 1;
          continue;
        }
        flush(position);
        stack.pop();
        const parent = stack[stack.length - 1];
        assert(parent !== undefined, 'buildTree: an expression has a parent');
        parent.textStart = position + 1;
        position += 1;
        continue;
      }
      if (next.kind === 'advance') {
        position = next.to;
        continue;
      }
    } else {
      DELIMITER.lastIndex = position;
      const found = DELIMITER.exec(source);
      if (found === null) {
        break;
      }
      position = found.index;
      if (source.charAt(position) === '{') {
        flush(position);
        const expression: Frame = { kind: 'code', name: '', children: [], textStart: position + 1, braces: 1 };
        frame.children.push({ type: 'expression', children: expression.children, start: position });
        nodeCount += 1;
        stack.push(expression);
        position += 1;
        continue;
      }
    }
    // A `<` in markup, or one in code where markup may begin.
    const markup = markupAt(source, position, stack);
    if (typeof markup === 'string') {
      return markup;
    }
    if (markup.kind === 'text') {
      position += 1;
      continue;
    }
    flush(position);
    const applied = applyMarkup(markup, stack);
    nodeCount += applied.added;
    if (applied.closeTo !== undefined) {
      stack.length = applied.closeTo;
    }
    position = markup.end;
    const top = stack[stack.length - 1];
    assert(top !== undefined, 'buildTree: the root is never closed');
    top.textStart = position;
    assert(position > before, 'buildTree: a tag moves the pass forward');
  }
  const open = stack.find((frame) => frame.kind === 'code');
  if (open !== undefined) {
    return `A { is never closed, after line ${lineOf(source, open.textStart)}.`;
  }
  // Whatever is left open closes at the end of the file, as HTML closes it.
  flush(source.length);
  return { root: { type: 'root', children: root.children, start }, nodeCount };
}

type CodeStep = { readonly kind: 'brace'; readonly delta: 1 | -1 } | { readonly kind: 'advance'; readonly to: number } | { readonly kind: 'markup' };

// One step through an expression's code: a string, comment or template literal whole, a brace, or markup found.
function codeStep(source: string, position: number, codeStart: number): CodeStep {
  const skipped = skipStringOrComment(source, position);
  if (skipped > position) {
    return { kind: 'advance', to: skipped };
  }
  const character = source.charAt(position);
  if (character === '{') {
    return { kind: 'brace', delta: 1 };
  }
  if (character === '}') {
    return { kind: 'brace', delta: -1 };
  }
  if (character === '<' && jsxMayStart(source, position, codeStart)) {
    return { kind: 'markup' };
  }
  return { kind: 'advance', to: position + 1 };
}

// Markup starts in code only where an expression may: `<` after an operator, never after a value (`a < b`, `List<T>`).
function jsxMayStart(source: string, position: number, codeStart: number): boolean {
  const next = source.charAt(position + 1);
  if (next !== '>' && !/[A-Za-z]/.test(next)) {
    return false;
  }
  let before = position - 1;
  while (before >= codeStart && /\s/.test(source.charAt(before))) {
    before -= 1;
  }
  if (before < codeStart) {
    return true;
  }
  if (JSX_AFTER.has(source.charAt(before))) {
    return true;
  }
  return /(?:^|[^\w$])(?:return|yield|default)$/.test(source.slice(Math.max(codeStart, before - 7), before + 1));
}

type Markup =
  | { readonly kind: 'text' }
  | { readonly kind: 'leaf'; readonly node: TemplateNode; readonly end: number }
  | { readonly kind: 'open'; readonly tag: TemplateTag; readonly children: TemplateNode[]; readonly end: number }
  | { readonly kind: 'close'; readonly name: string; readonly end: number };

// What a `<` begins: a comment, a doctype, a close tag, a tag, or (followed by anything else) text.
function markupAt(source: string, position: number, stack: readonly Frame[]): Markup | string {
  assert(source.charAt(position) === '<', 'markupAt: markup starts at a <');
  if (source.startsWith('<!--', position)) {
    const end = source.indexOf('-->', position + 4);
    if (end < 0) {
      return `A <!-- comment on line ${lineOf(source, position)} is never closed.`;
    }
    return { kind: 'leaf', node: { type: 'comment', value: source.slice(position + 4, end), start: position }, end: end + 3 };
  }
  if (source.startsWith('<!', position)) {
    const end = source.indexOf('>', position);
    if (end < 0) {
      return `A <! declaration on line ${lineOf(source, position)} is never closed.`;
    }
    return { kind: 'leaf', node: { type: 'doctype', value: source.slice(position + 2, end), start: position }, end: end + 1 };
  }
  if (source.startsWith('</', position)) {
    CLOSE_TAG.lastIndex = position;
    const close = CLOSE_TAG.exec(source);
    return close === null ? { kind: 'text' } : { kind: 'close', name: close[1] ?? '', end: position + close[0].length };
  }
  const next = source.charAt(position + 1);
  if (next !== '>' && !/[A-Za-z]/.test(next)) {
    return { kind: 'text' };
  }
  const opened = readOpenTag(source, position);
  if (typeof opened === 'string') {
    return opened;
  }
  const leaf = opened.selfClosing || (opened.tag.type === 'element' && HTML_VOID_TAGS.has(opened.tag.name.toLowerCase()));
  if (leaf) {
    return { kind: 'leaf', node: opened.tag, end: opened.end };
  }
  if (rawContent(opened.tag)) {
    return rawElement(source, opened.tag, opened.end);
  }
  assert(stack.length >= 1, 'markupAt: a tag opens inside a frame');
  return { kind: 'open', tag: opened.tag, children: opened.children, end: opened.end };
}

interface Applied {
  readonly added: number;
  /** The stack length a close tag leaves: its open tag and any left open inside it are closed. */
  readonly closeTo: number | undefined;
}

// Puts finished markup in the tree: a leaf or an opened tag joins its frame; a close tag names the open tag it closes,
// within the nearest expression.
function applyMarkup(markup: Exclude<Markup, { kind: 'text' }>, stack: Frame[]): Applied {
  const frame = stack[stack.length - 1];
  assert(frame !== undefined, 'applyMarkup: there is a frame');
  switch (markup.kind) {
    case 'leaf':
      frame.children.push(markup.node);
      // A leaf's only children are a raw element's one text node: nothing below them.
      return { added: 'children' in markup.node ? 1 + markup.node.children.length : 1, closeTo: undefined };
    case 'open':
      frame.children.push(markup.tag);
      stack.push({ kind: 'markup', name: markup.tag.name, children: markup.children, textStart: markup.end, braces: 0 });
      return { added: 1, closeTo: undefined };
    case 'close': {
      // Only tags opened since the nearest expression can close: `</div>` never closes markup outside its `{`.
      for (let index = stack.length - 1; index >= 1; index -= 1) {
        const open = stack[index];
        assert(open !== undefined, 'applyMarkup: the stack is dense');
        if (open.kind === 'code') {
          return { added: 0, closeTo: undefined };
        }
        if (open.name === markup.name) {
          return { added: 0, closeTo: index };
        }
      }
      return { added: 0, closeTo: undefined };
    }
    default: {
      const exhaustive: never = markup;
      return exhaustive;
    }
  }
}

interface OpenTag {
  readonly tag: TemplateTag;
  readonly children: TemplateNode[];
  readonly selfClosing: boolean;
  /** Just past the tag's `>`. */
  readonly end: number;
}

// An opening tag from its `<` through its `>`, with each attribute as written.
function readOpenTag(source: string, start: number): OpenTag | string {
  let position = start + 1;
  let name = '';
  if (source.charAt(position) !== '>') {
    TAG_NAME.lastIndex = position;
    const matched = TAG_NAME.exec(source);
    assert(matched !== null, 'readOpenTag: a tag starts with a letter');
    name = matched[0];
    position += name.length;
  }
  const attributes: TemplateAttribute[] = [];
  // Each pass reads an attribute or a character of space, so the tag ends within the source's length.
  for (let steps = 0; position < source.length; steps += 1) {
    assert(steps <= source.length, 'readOpenTag: every pass moves forward');
    const character = source.charAt(position);
    if (character === '>') {
      return openTag(name, attributes, { start, end: position + 1 });
    }
    if (character === '/' && source.charAt(skipSpace(source, position + 1)) === '>') {
      return openTag(name, attributes, { start, end: skipSpace(source, position + 1) + 1, selfClosing: true });
    }
    if (/\s/.test(character) || character === '/') {
      position += 1;
      continue;
    }
    const attribute = readAttribute(source, position);
    if (typeof attribute === 'string') {
      return `${attribute} (the <${name}> tag on line ${lineOf(source, start)}).`;
    }
    assert(attribute.end > position, 'readOpenTag: an attribute moves forward');
    attributes.push(attribute.attribute);
    position = attribute.end;
  }
  return `The <${name}> tag on line ${lineOf(source, start)} is never closed with >.`;
}

function openTag(
  name: string,
  attributes: readonly TemplateAttribute[],
  { start, end, selfClosing = false }: { readonly start: number; readonly end: number; readonly selfClosing?: boolean },
): OpenTag {
  assert(end > start, 'openTag: a tag ends after its <');
  const children: TemplateNode[] = [];
  return { tag: { type: tagType(name), name, attributes, children, start, openEnd: end }, children, selfClosing, end };
}

function tagType(name: string): TemplateTagType {
  if (name === '' || name === 'Fragment') {
    return 'fragment';
  }
  if (/^[A-Z]/.test(name) || name.includes('.')) {
    return 'component';
  }
  return name.includes('-') ? 'custom-element' : 'element';
}

// One attribute from its first character: braces (a spread or a shorthand), or a name with an optional value.
function readAttribute(source: string, start: number): { readonly attribute: TemplateAttribute; readonly end: number } | string {
  if (source.charAt(start) === '{') {
    return readBracedAttribute(source, start);
  }
  ATTRIBUTE_NAME.lastIndex = start;
  const named = ATTRIBUTE_NAME.exec(source);
  if (named === null) {
    return `A ${source.charAt(start)} stands where an attribute should`;
  }
  const name = named[0];
  const afterName = start + name.length;
  const equals = skipSpace(source, afterName);
  if (source.charAt(equals) !== '=') {
    return { attribute: { kind: 'empty', name, value: '', raw: undefined, start }, end: afterName };
  }
  const at = skipSpace(source, equals + 1);
  const quote = source.charAt(at);
  if (quote === '"' || quote === "'") {
    const close = source.indexOf(quote, at + 1);
    if (close < 0) {
      return `The ${name} attribute's quote is never closed`;
    }
    return { attribute: { kind: 'quoted', name, value: source.slice(at + 1, close), raw: source.slice(at, close + 1), start }, end: close + 1 };
  }
  if (quote === '`') {
    const end = skipStringOrComment(source, at);
    if (end <= at || source.charAt(end - 1) !== '`') {
      return `The ${name} attribute's backtick is never closed`;
    }
    return { attribute: { kind: 'template-literal', name, value: source.slice(at + 1, end - 1), raw: source.slice(at, end), start }, end };
  }
  if (quote === '{') {
    const close = findMatchingBrace(source, at);
    if (close < 0) {
      return `The ${name} attribute's { is never closed`;
    }
    return { attribute: { kind: 'expression', name, value: source.slice(at + 1, close), raw: undefined, start }, end: close + 1 };
  }
  UNQUOTED_VALUE.lastIndex = at;
  const unquoted = UNQUOTED_VALUE.exec(source);
  if (unquoted === null) {
    return `The ${name} attribute has an = and no value`;
  }
  // `a=b/>`: the slash closes the tag, it is not part of the value.
  const value = unquoted[0].endsWith('/') && source.charAt(at + unquoted[0].length) === '>' ? unquoted[0].slice(0, -1) : unquoted[0];
  if (value === '') {
    return `The ${name} attribute has an = and no value`;
  }
  return { attribute: { kind: 'quoted', name, value, raw: value, start }, end: at + value.length };
}

// `{...expression}` or `{name}`: the attribute starts at the expression inside the braces.
function readBracedAttribute(source: string, start: number): { readonly attribute: TemplateAttribute; readonly end: number } | string {
  const close = findMatchingBrace(source, start);
  if (close < 0) {
    return 'A { in the tag is never closed';
  }
  const inner = skipSpace(source, start + 1);
  if (source.startsWith('...', inner)) {
    const expression = skipSpace(source, inner + 3);
    const name = source.slice(expression, close).trimEnd();
    return { attribute: { kind: 'spread', name, value: name, raw: undefined, start: expression }, end: close + 1 };
  }
  const name = source.slice(inner, close).trimEnd();
  if (name === '') {
    return 'An empty {} stands where an attribute should';
  }
  return { attribute: { kind: 'shorthand', name, value: name, raw: undefined, start: inner }, end: close + 1 };
}

// Script and style hold raw text, and so does any element marked is:raw: their braces and tags are not markup.
function rawContent(tag: TemplateTag): boolean {
  if (tag.type === 'element' && (tag.name.toLowerCase() === 'script' || tag.name.toLowerCase() === 'style')) {
    return true;
  }
  return tag.attributes.some((attribute) => attribute.name === 'is:raw');
}

// A raw element whole: its text runs to its own close tag, or to the end of the file when it has none.
function rawElement(source: string, tag: TemplateTag, contentStart: number): Markup {
  const closing = new RegExp(`</${tag.name.replace(/[.$]/g, '\\$&')}\\s*>`, 'gi');
  closing.lastIndex = contentStart;
  const found = closing.exec(source);
  const contentEnd = found === null ? source.length : found.index;
  const end = found === null ? source.length : found.index + found[0].length;
  const children: TemplateNode[] = contentEnd > contentStart ? [{ type: 'text', value: source.slice(contentStart, contentEnd), start: contentStart }] : [];
  assert(end >= contentEnd, 'rawElement: the element ends after its text');
  return { kind: 'leaf', node: { ...tag, children }, end };
}

function skipSpace(source: string, position: number): number {
  let index = position;
  while (index < source.length && /\s/.test(source.charAt(index))) {
    index += 1;
  }
  return index;
}

// The 1-based line of an offset, for a message: counted only when a message is written.
function lineOf(source: string, position: number): number {
  let line = 1;
  for (let index = source.indexOf('\n'); index >= 0 && index < position; index = source.indexOf('\n', index + 1)) {
    line += 1;
  }
  return line;
}

/**
 * The nodes beneath and including `root`. Every child array belongs to one
 * node, so each node is reached once and the walk ends after exactly the nodes
 * the tree holds.
 */
export function templateNodeCount(root: TemplateNode): number {
  const pending: TemplateNode[] = [root];
  for (let index = 0; index < pending.length; index += 1) {
    const node = pending[index];
    assert(node !== undefined, 'templateNodeCount: a queued node exists');
    if ('children' in node) {
      // A loop, not `push(...children)`: a root with hundreds of thousands of children overflows the argument limit.
      for (const child of node.children) {
        pending.push(child);
      }
    }
  }
  assert(pending[0] === root, 'templateNodeCount: the walk starts at the root');
  return pending.length;
}

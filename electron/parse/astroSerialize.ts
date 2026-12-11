// Printing the page model back to .astro source: each node kind, inline
// runs kept on one line, and text, expressions and blocks written as they
// were authored when the model left them unchanged.

import { parseSerializeNodes } from './astroParserValidation';
import { collapseText, encodeText, textValue } from '../../shared/page/htmlText';
import type { Attr, CondGuard } from '../../shared/page/pageNode';
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import type { ParserNode, MapNode, CondNode, FunctionNode, ValueNode } from './astroParserTypes';
import { serializeCodeWithMarkup, serializeMapCallback } from './astroMapSerialize';
import { attrsAsWritten, serializeAttrs, required } from './astroAttrs';
import { normalizeHead, blockHead, readBlockLoop } from './astroScan';
import { parseLoopHead } from '../../shared/page/loopSource';
import { asMarkupComment, branchParts, isScriptComment, scriptCommentText } from './astroCommentSerialize';

// The unit of a printed comparison. Edits compare two printings of a node and
// place the difference on the file's bytes, so these must stay the printer's own
// and never decide what a file looks like. Code that ends up in a file is
// printed with the unit it is going to: the file's own, or a tab in a new file.
const PRINT_INDENT_UNIT = '  ';

// Inline runs (text + simple tags like <strong>/<em>) serialize on a single
// line so the exact spacing between words and tags survives the round trip.
const INLINE_TAGS = new Set(['strong', 'em', 'b', 'i', 'sup', 'sub', 'code', 'a', 'span', 'br', 'small', 'mark', 'u', 's']);

// Simple {expr} interpolations (single braces, no JSX) count as inline.
function isSimpleExpr(node: ParserNode): boolean {
  return node.kind === 'expr' && /^\{[^{}]*\}$/.test(node.value) && !node.value.includes('<');
}

// `depth` is how deep `nodes` sit. The parser asks about trees still being built, which are
// bounded only once complete, so past the bound the answer is no: such a tree is refused whole.
export function isInlineRun(nodes: readonly ParserNode[], depth: number): boolean {
  if (depth > LIMITS.treeDepthMax) {
    return false;
  }
  return (
    nodes.length > 0 &&
    nodes.every(
      (node) =>
        node.kind === 'text' ||
        isSimpleExpr(node) ||
        (node.kind === 'element' &&
          INLINE_TAGS.has(node.name.toLowerCase()) &&
          (node.children === undefined || node.children.length === 0 || isInlineRun(node.children, depth + 1))),
    )
  );
}

function inlineString(nodes: readonly ParserNode[], depth: number): string {
  assert(depth <= LIMITS.treeDepthMax, 'inlineString: depth limit');
  let out = '';
  for (const node of nodes) {
    // Same rule as a text node on its own (see the 'text' case in
    // serializeNode): the file keeps its own spelling of a character until
    // somebody edits the words, and then the characters are what there is.
    if (node.kind === 'text') {
      out += textOut(node);
    } else if (node.kind === 'expr') {
      out += node.value;
    } else if (node.kind !== 'element') {
      assert(false, 'Inline runs contain only text, expressions, and elements');
    } else if (node.children === undefined) {
      // A void element keeps its attributes, `<br>` included: written bare, a
      // `<br class="hero_break" />` lost its class from the file and its path
      // tag from the preview, and the canvas then refused the text around it.
      out += `<${node.name}${serializeAttrs(node.props, node.attrOrder)}${node.openVoid === true ? '>' : ' />'}`;
    } else if (node.children.length === 0) {
      // Written as a pair with nothing between them. Closing it as `<span />`
      // says the same thing to a browser and a different thing to a diff.
      out += `<${node.name}${serializeAttrs(node.props, node.attrOrder)}></${node.name}>`;
    } else {
      out += `<${node.name}${serializeAttrs(node.props, node.attrOrder)}>` + inlineString(node.children, depth + 1) + `</${node.name}>`;
    }
  }
  return out;
}

// Paths for the nodes inside an inline run, written onto the tags themselves.
// A marker pair can't go there — the serializer puts each marker on its own
// line, and those newlines render as spaces, which moves the words — so until
// now nothing inside a run could be outlined or reported as rendered, and a
// link in a sentence read as a node that wasn't on the page at all. The
// collector already resolves a path from `data-avb-p` (it is how a slotted
// element is addressed), so the attribute does the whole job and adds nothing
// to the DOM. The stored `source` goes: it would put the run back verbatim,
// tags and all, without them.
export function tagInlineRun(
  nodes: readonly ParserNode[],
  path: string,
  { atRoot, depth }: { readonly atRoot: boolean; readonly depth: number },
): ParserNode[] {
  assert(depth <= LIMITS.treeDepthMax, 'tagInlineRun: depth limit');
  return nodes.map((node, i) => {
    if (node.kind !== 'element') {
      return node;
    }
    const childPath = `${path}.${i}`;
    const forwards = Object.keys(node.props || {}).some((key) => key.startsWith('...'));
    const pathProp: Attr =
      atRoot || forwards
        ? {
            type: 'expr',
            value: `[${JSON.stringify(childPath)}, Astro.props["data-avb-p"]]` + '.filter(Boolean).join(" ")',
          }
        : { type: 'string', value: childPath };
    const tagged: ParserNode = {
      ...node,
      source: undefined,
      // As on a block element, the explicit marker precedes a spread: HTML
      // keeps the first duplicate attribute, which must name this child too.
      props: forwards ? { 'data-avb-p': pathProp, ...node.props } : { ...node.props, 'data-avb-p': pathProp },
      attrOrder: forwards && node.attrOrder ? ['data-avb-p', ...node.attrOrder] : node.attrOrder,
    };
    if (Array.isArray(node.children) && node.children.length > 0) {
      tagged.children = tagInlineRun(node.children, childPath, { atRoot: false, depth: depth + 1 });
    }
    return tagged;
  });
}

// A node still saying exactly what the file said keeps the lines it was
// written on — the same bargain `headSource` strikes for a loop head. A text
// node without source still needs escaping before its new line breaks are preserved.
function textAsWritten(node: ValueNode): string | undefined {
  if (!node.source) {
    return encodeText(node.value);
  }
  return textValue(node.source) === node.value ? node.source : undefined;
}

// A text node on its way into the file. Untouched, the file keeps its own
// spelling of a character — `&copy;` goes back as `&copy;`, not as the © it was
// read as, which would be the editor rewriting a page it was only asked to
// open. Edited (or never read from a file at all), the characters are what
// there is, and the three that would otherwise be markup — plus the spaces a
// source file cannot show — become entities again.
function textOut(node: ValueNode): string {
  const source = node.source;
  return source !== undefined && textValue(source) === node.value ? collapseText(source) : encodeText(node.value);
}

// Whitespace inside an inline run is collapsed by the renderer, so the run can
// be shifted to a new indent without changing a thing about the page. Worth
// doing: an element that has been moved, or whose ancestor was re-indented,
// would otherwise hold the indentation of wherever it used to live. The last
// line of the stored inner is the whitespace before the closing tag, which is
// the indent the element was written at.
function reindentRun(source: string, indent: string): string {
  const lines = source.split('\n');
  const base = required(lines[lines.length - 1], 'Split source has a final line');
  if (lines.length < 2 || !/^[ \t]*$/.test(base) || base === indent) {
    return source;
  }
  let shift: (line: string) => string;
  if (indent.startsWith(base)) {
    const add = indent.slice(base.length);
    shift = (line) => (line.trim() ? add + line : line);
  } else if (base.startsWith(indent)) {
    const drop = base.slice(indent.length);
    shift = (line) => (line.startsWith(drop) ? line.slice(drop.length) : line);
  } else {
    return source; // tabs against spaces — no shift that isn't a guess
  }
  return [lines[0], ...lines.slice(1, -1).map(shift), indent].join('\n');
}

// Whitespace between two inline tags lives in text nodes the tree drops, so
// comparing runs has to ignore it entirely rather than merely collapse it.
const squash = (text: string) => text.replace(/\s+/g, '');

// Does an element's stored inner still describe the run hanging off it? Both
// sides collapse to the same words when nothing has been edited: a changed
// word, an added child or a rewritten inline tag all break the match, and the
// run is reflowed onto one line as before. Compared trimmed because the
// whitespace-only tail before a closing tag is in the source and not in the
// tree — which is the whole reason the source is kept.
function inlineRunUnchanged(node: ParserNode, depth: number): boolean {
  return (
    !!node.source &&
    node.source.includes('\n') &&
    // Compared in the file's own spelling on both sides: inlineString writes
    // `&rsquo;` back as `&rsquo;` for a node nobody has touched, and decoding
    // one side would call every hand-wrapped run with an entity in it changed
    // — reflowing the paragraph onto one line for having been looked at.
    squash(collapseText(node.source)) === squash(inlineString(node.children ?? [], depth + 1))
  );
}

// A block — a condition, a loop — as the file wrote it, or undefined once anything
// inside it has changed. It is rebuilt the way this file would write it from
// scratch and the two are compared with whitespace and this file's own
// brackets taken out, so the question is whether they say the same thing
// rather than whether they were laid out the same way. Rebuilding by running
// the serializer over a copy with the source removed means there is only one
// description of how these are written, and this cannot drift from it.
function blockAsWritten(node: ParserNode, indent: string, depth: number, unit: string): string[] | undefined {
  if (!node.source) {
    return undefined;
  }
  const probe = { ...node, source: undefined, blankBefore: 0, blankAfter: 0 };
  const rebuilt: string[] = [];
  serializeNode(probe, '', rebuilt, depth, unit);
  const flat = (text: string) => text.replace(/[\s(){}]+/g, '').trim();
  // A trailing callback comma belongs to `.map(...)`, not to the returned
  // conditional. The rebuilt form may omit that optional separator while the
  // untouched source must retain its original spelling.
  const comparedSource =
    node.kind === 'map' && node.children.length === 1 && node.children[0]?.kind === 'cond' ? conditionalMapCompared(node, node.source) : node.source;
  if (flat(rebuilt.join('\n')) !== flat(comparedSource)) {
    return undefined;
  }
  const sourceLines = node.source.split('\n');
  // A loop's steps after its call (MapNode.tail) may stand on lines of their own, indented under the call; the
  // line the call itself closes on is the one the loop is indented by.
  const tail = node.kind === 'map' ? (node.tail ?? '') : '';
  const callLines = node.source.slice(0, node.source.length - tail.length - 1).split('\n');
  assert(callLines.length <= sourceLines.length, 'A loop call is part of its source');
  const finalLine = required(callLines[callLines.length - 1], 'Source has a final line');
  const base = (finalLine.match(/^[ \t]*/) || [''])[0];
  return sourceLines.map((line, i) => (i === 0 ? indent + line : line.startsWith(base) ? indent + line.slice(base.length) : line));
}

// The comma a conditional loop's callback may end with, taken out of its source for the comparison above; the
// steps after the call (MapNode.tail) stay where they are, after the call's closing parenthesis.
function conditionalMapCompared(node: MapNode, source: string): string {
  const closing = (node.tail ?? '') + '}';
  if (!source.endsWith(closing)) {
    return source;
  }
  const call = source.slice(0, source.length - closing.length);
  assert(call.length + closing.length === source.length, 'A loop source is its call and what closes it');
  return call.replace(/,(\s*\)\s*)$/, '$1') + closing;
}

// A conditional without the { } that put it in markup context. An else-if
// chain is one of these directly inside another's else — writing the braces
// there would make it an object literal, not a nested condition.
// `depth` is the condition's own; its branches sit one below it and their contents two.
function serializeCondBody(node: CondNode, indent: string, lines: string[], depth: number, unit: string): void {
  assert(depth <= LIMITS.treeDepthMax, 'serializeCondBody: depth limit');
  const kidsOf = (i: number) => node.children?.[i]?.children || [];
  const thenKids = kidsOf(0);
  const elseKids = node.op === '&&' ? undefined : kidsOf(1);
  const elseParts = branchParts(elseKids ?? []);
  const chained = elseParts.body.length === 1 && elseParts.body[0]?.kind === 'cond' ? elseParts.body[0] : undefined;
  const comments = (kids: readonly ParserNode[], at: string) => {
    for (const comment of kids.filter(isScriptComment)) {
      lines.push(at + scriptCommentText(comment));
    }
  };
  // `()` is a syntax error, so a branch holding nothing is written as `null` —
  // the same thing a hand-written conditional does.
  const tail = elseKids === undefined ? '' : chained ? ' :' : elseKids.length ? ' : (' : ' : null';
  const head = `${node.test} ${node.op === '&&' ? '&&' : '?'} `;
  // A branch's parens are JS, not JSX: an expression goes in there as itself.
  // `{heading}` would be a block, and `{ a: 1 }` an object — neither is what
  // the author wrote.
  const branchOut = (all: readonly ParserNode[], at: string) => {
    const { lead, body, trail } = branchParts(all);
    comments(lead, at);
    // Comments left with nothing to stand beside still need a value: `( /* c */ )` does not parse.
    if (body.length === 0) {
      lines.push(at + 'null');
    } else {
      markupOut(body, at);
    }
    comments(trail, at);
  };
  const markupOut = (kids: readonly ParserNode[], at: string) => {
    if (kids.length === 1 && kids[0]?.kind === 'expr') {
      const raw = String(kids[0].value ?? '')
        .trim()
        .replace(/^\{/, '')
        .replace(/\}$/, '');
      raw.split('\n').forEach((line, i) => lines.push(i === 0 ? at + line : line));
      return;
    }
    // A function drawing the branch, `cond && (() => { … })()`, is JavaScript there too: written without its braces.
    const only = kids.length === 1 ? kids[0] : undefined;
    if (only?.kind === 'function') {
      const written: string[] = [];
      serializeNode(only, '', written, depth + 2, unit);
      withoutBraces(written.join('\n'))
        .split('\n')
        .forEach((line, i) => lines.push(i === 0 ? at + line : line));
      return;
    }
    for (const child of kids) {
      serializeNode(asMarkupComment(child), at, lines, depth + 2, unit);
    }
  };
  if (thenKids.length) {
    lines.push(indent + head + '(');
    branchOut(thenKids, indent + unit);
    lines.push(indent + ')' + tail);
  } else {
    lines.push(indent + head + 'null' + tail);
  }
  if (chained) {
    comments(elseParts.lead, indent);
    serializeCondBody(chained, indent, lines, depth + 2, unit);
    comments(elseParts.trail, indent);
  } else if (elseKids && elseKids.length) {
    branchOut(elseKids, indent + unit);
    lines.push(indent + ')');
  }
}

export function serializeNode(node: ParserNode, indent: string, lines: string[], depth: number, unit: string = PRINT_INDENT_UNIT): void {
  // Every caller hands over a validated tree (parseSerializePage, parseSerializeNodes), whose
  // depth is already within the bound.
  assert(depth <= LIMITS.treeDepthMax, 'serializeNode: depth limit');
  // Chunk containers: children live in external .html files (set:html),
  // never in the page — emit the component self-closing, skip the subtree.
  if (node.kind === 'chunk-group') {
    return;
  } // synthetic, not in page source
  // The gap the author left in front of this node.
  for (let i = 0; i < (node.blankBefore || 0); i++) {
    lines.push('');
  }
  if (node.chunkFile || node.chunkAggregate) {
    lines.push(`${indent}<${node.name}${serializeAttrs(node.props, node.attrOrder)} />`);
    return;
  }
  switch (node.kind) {
    case 'text':
      return serializeNodeText(node, indent, lines);
    case 'expr': {
      // Verbatim, multi-line safe: only the first line gets the tree indent
      // (subsequent lines carry their original indentation).
      const exprLines = node.value.split('\n');
      lines.push(indent + exprLines[0]);
      for (let i = 1; i < exprLines.length; i++) {
        lines.push(required(exprLines[i], 'Expression line index is in bounds'));
      }
      return;
    }
    case 'map':
      return serializeNodeMap(node, indent, lines, depth, unit);
    case 'function':
      return serializeNodeFunction(node, indent, lines, depth, unit);
    case 'cond': {
      const kept = blockAsWritten(node, indent, depth, unit);
      if (kept) {
        for (const line of kept) {
          lines.push(line);
        }
        return;
      }
      if (node.guard !== undefined) {
        return serializeGuard(node, node.guard, indent, lines, depth, unit);
      }
      lines.push(indent + '{');
      serializeCondBody(node, indent + unit, lines, depth, unit);
      lines.push(indent + '}');
      return;
    }
    case 'branch':
      // Written by the condition above; standing on its own it is just its
      // contents.
      for (const child of node.children || []) {
        serializeNode(child, indent, lines, depth + 1, unit);
      }
      return;
    case 'comment':
      if (isScriptComment(node)) {
        lines.push(indent + scriptCommentText(node));
        return;
      }
      lines.push(node.jsx ? `${indent}{/*${node.value}*/}` : `${indent}<!--${node.value}-->`);
      return;
    case 'raw-line':
      lines.push(indent + node.value);
      return;
    case 'raw':
      return serializeNodeRaw(node, indent, lines);
    case 'component':
    case 'element':
      return serializeNodeElement(node, indent, lines, depth, unit);
  }
}

// Serializes a plain node list (used for standalone HTML chunk files).
export function serializeNodes(input: readonly unknown[], unit: string = PRINT_INDENT_UNIT): string {
  const nodes = parseSerializeNodes(input);
  const lines: string[] = [];
  for (const node of nodes) {
    serializeNode(asMarkupComment(node), '', lines, 0, unit);
  }
  return lines.join('\n') + '\n';
}

// A callback is code the person wrote, kept as its parts. Its lines carry the
// indentation they had in the file, so they are written relative to the line the
// loop's closing `})}` sat on, exactly as blockAsWritten writes an unedited loop.
// Writing them as they were and then indenting the whole block to the loop's place
// (a replaced node, editRequests.ts) indented the person's statements a second time
// on every edit of a returned element: wrapping it moved every line of their code.
function serializeNodeCallback(node: MapNode, indent: string, lines: string[], depth: number, unit: string): void {
  const base = callbackBaseIndent(node);
  let written = '';
  const text = serializeMapCallback(
    node,
    (child) => {
      const rendered: string[] = [];
      serializeNode(asTemplateCondition(child), '', rendered, depth + 1, unit);
      // A condition the callback returns its markup through stands where JavaScript is: an expression without the
      // braces it prints in, a guard as the statements it prints as.
      const root = rootUnder(markupIsMarkup(child) || isGuard(child) ? rendered : withoutBraces(rendered.join('\n')).split('\n'), written);
      written += root;
      return root;
    },
    (part) => {
      const dedented = dedentContinuation(part, base);
      written += dedented;
      return dedented;
    },
  );
  pushWritten(lines, indent, text);
}

// A condition a callback returns keeps the text it was written as, without braces (astroTemplate.ts
// callbackCondition), so its span and its source agree; it prints as the template condition it reads as, in braces,
// which the callback then takes off again.
function asTemplateCondition(child: ParserNode): ParserNode {
  if (child.kind !== 'cond' || isGuard(child) || child.source === undefined) {
    return child;
  }
  return child.source.trimStart().startsWith('{') ? child : { ...child, source: `{${child.source}}` };
}

function isGuard(child: ParserNode): boolean {
  return child.kind === 'cond' && child.guard !== undefined;
}

// A condition written as an early return (CondNode.guard): `if (test) return then;` and `return else`, with the
// person's code between the pieces as it was read. A side holding nothing returns `null`, as a ternary's does; with
// no else (the else was switched off), the final return gives `null` too. The final `;` is the callback's own code.
function serializeGuard(node: CondNode, guard: CondGuard, indent: string, lines: string[], depth: number, unit: string): void {
  assert(depth <= LIMITS.treeDepthMax, 'serializeGuard: depth limit');
  const value = (index: number): string => {
    const kids = node.children[index]?.children ?? [];
    if (kids.length === 0) {
      return 'null';
    }
    const rendered: string[] = [];
    for (const child of kids) {
      serializeNode(child, '', rendered, depth + 2, unit);
    }
    const only = kids.length === 1 ? kids[0] : undefined;
    // A value or a nested condition is JavaScript after `return`: written without its braces.
    const text = only !== undefined && !markupIsMarkup(only) && !isGuard(only) ? withoutBraces(rendered.join('\n')) : rendered.join('\n');
    // Several pieces of markup are one value only in a fragment.
    return kids.length > 1 ? `<>${text}</>` : text;
  };
  const text = guard.open + node.test + guard.middle + value(0) + guard.gap + (node.op === '&&' ? 'null' : value(1));
  pushWritten(lines, indent, text);
}

// A function the template calls is the person's code with markup in it: the code is written as it was read, relative
// to the line it closes on (as a callback's is), and each piece of markup is printed where it stood. A root is markup
// wherever it stands; a loop, a condition or another function stands where JavaScript is, so it goes without the
// braces it is printed in. Unedited, blockAsWritten has already written the node as the file had it.
function serializeNodeFunction(node: FunctionNode, indent: string, lines: string[], depth: number, unit: string): void {
  const kept = blockAsWritten(node, indent, depth, unit);
  if (kept) {
    for (const line of kept) {
      lines.push(line);
    }
    return;
  }
  const base = closingLineIndent(node.parts);
  let written = '';
  const text = serializeCodeWithMarkup(
    node.parts,
    node.children,
    (child) => {
      const rendered: string[] = [];
      serializeNode(child, '', rendered, depth + 1, unit);
      const root = rootUnder(markupIsMarkup(child) ? rendered : withoutBraces(rendered.join('\n')).split('\n'), written);
      written += root;
      return root;
    },
    (part) => {
      const dedented = dedentContinuation(part, base);
      written += dedented;
      return dedented;
    },
  );
  pushWritten(lines, indent, text);
}

// Whether a piece of markup a function returns prints as markup where it stands: everything but a template
// expression, which prints in braces that JavaScript would read as a block.
function markupIsMarkup(child: ParserNode): boolean {
  return child.kind !== 'map' && child.kind !== 'cond' && child.kind !== 'function' && child.kind !== 'expr';
}

// `{…}` without its braces, which every expression node prints itself in, and without the line breaks inside them:
// after `return` a line break ends the statement, so the expression starts on the line it is written into.
function withoutBraces(text: string): string {
  const trimmed = text.trim();
  assert(trimmed.startsWith('{'), 'withoutBraces: an expression is printed in braces');
  assert(trimmed.endsWith('}'), 'withoutBraces: an expression is printed in braces');
  return trimmed.slice(1, -1).trim();
}

// The indentation of the line a piece of code closes on (`  })()}`), which every later line was written past.
function closingLineIndent(parts: readonly string[]): string {
  const last = parts[parts.length - 1] ?? '';
  const lineStart = last.lastIndexOf('\n');
  if (lineStart === -1) {
    return '';
  }
  return (last.slice(lineStart + 1).match(/^[ \t]*/) ?? [''])[0];
}

// Code written relative to the node's place: its first line goes at `indent`, and
// so does every later line, past the indentation it keeps relative to the first.
function pushWritten(lines: string[], indent: string, text: string): void {
  const textLines = text.split('\n');
  assert(textLines.length >= 1, 'Written code has at least one line');
  for (const [index, line] of textLines.entries()) {
    lines.push(index === 0 || line !== '' ? indent + line : line);
  }
}

// Markup rendered at no indent, its lines after the first set under the line it starts on in `written`.
function rootUnder(rendered: readonly string[], written: string): string {
  const lineStart = written.lastIndexOf('\n') + 1;
  const rootIndent = (written.slice(lineStart).match(/^[ \t]*/) ?? [''])[0];
  return rendered.map((line, index) => (index === 0 || line === '' ? line : rootIndent + line)).join('\n');
}

// A loop with declarations whose markup was edited: its own source around new markup. The person's code, from
// `{items.map(` to `return (` and from `);` to `})}`, is theirs, so it is written as it was read, lines and all;
// only the markup between is printed. Undefined when the head or the declarations changed (the Loop panel edits
// those), or the source no longer reads as this loop: then the loop is printed whole, as before.
function serializeFramedBlockMap(node: MapNode, indent: string, lines: string[], depth: number, unit: string): boolean {
  const source = node.source;
  const body = node.body;
  if (source === undefined || body === undefined || !source.startsWith('{') || !source.endsWith('}')) {
    return false;
  }
  const loop = readBlockLoop(source.slice(1, -1));
  if (loop === undefined || normalizeHead(loop.headRaw + '(') !== node.head) {
    return false;
  }
  if (loop.body.length !== body.length || loop.body.some((line, index) => line !== body[index])) {
    return false;
  }
  const markupStart = 1 + loop.markupAt;
  const markupEnd = markupStart + loop.markup.length;
  assert(markupEnd <= source.length - 1, 'A block loop’s markup ends inside its braces');
  const sourceLines = source.split('\n');
  const base = (required(sourceLines[sourceLines.length - 1], 'Source has a final line').match(/^[ \t]*/) ?? [''])[0];
  const before = dedentContinuation(source.slice(0, markupStart), base);
  const rendered: string[] = [];
  serializeLoopBody(node, '', rendered, depth, unit);
  const markup = rootUnder(rendered, before);
  const after = dedentContinuation(source.slice(markupEnd), base);
  pushWritten(lines, indent, before + markup + after);
  return true;
}

// The indentation of the line the callback closes on (`  })}`), which every line
// after its first was written past.
function callbackBaseIndent(node: MapNode): string {
  return closingLineIndent(node.bodyParts ?? []);
}

// The part with `base` taken off each line that starts after a line break.
function dedentContinuation(part: string, base: string): string {
  if (base === '') {
    return part;
  }
  return part
    .split('\n')
    .map((line, index) => (index > 0 && line.startsWith(base) ? line.slice(base.length) : line))
    .join('\n');
}

function serializeNodeText(node: ValueNode, indent: string, lines: string[]): void {
  // Prose the author wrapped by hand comes back on the lines they wrapped
  // it on. Each line already carries its own indentation; only the first
  // takes the tree's, the way a multi-line expression does.
  const written = textAsWritten(node);
  if (written === undefined || !written.includes('\n')) {
    // The space at either end of the value is the boundary space — the one
    // a browser renders where the source had any whitespace. On a line of
    // its own the line breaks either side already ARE that whitespace, and
    // writing it as well made saving twice differ from saving once: the
    // first save moved `>Join our Discord <svg` onto separate lines with
    // the space still on the words' line, and the second save, reading its
    // own output, dropped it. The value is unchanged either way — that is
    // what makes the space the layout's to draw rather than the text's.
    lines.push(indent + textOut(node).replace(/^ +| +$/g, ''));
    return;
  }
  const body = written.replace(/^[ \t]*\r?\n/, '').replace(/\s+$/, '');
  const [first, ...more] = body.split('\n');
  lines.push(indent + required(first, 'Split text has a first line').replace(/^[ \t]+/, ''));
  for (const line of more) {
    lines.push(line);
  }
  return;
}

function serializeNodeMap(node: MapNode, indent: string, lines: string[], depth: number, unit: string): void {
  if (node.tail !== undefined) {
    return serializeNodeMapTail(node, node.tail, indent, lines, depth, unit);
  }
  return serializeNodeMapCall(node, indent, lines, depth, unit);
}

// A loop with steps after its call (MapNode.tail): unedited, as the file had it; edited, the loop as any loop is
// written, then the steps, each on a line of its own as the file wrote them, and the closing brace after the last.
function serializeNodeMapTail(node: MapNode, tail: string, indent: string, lines: string[], depth: number, unit: string): void {
  const kept = blockAsWritten(node, indent, depth, unit) ?? listChangedAsWritten(node, indent, depth, unit);
  if (kept) {
    for (const line of kept) {
      lines.push(line);
    }
    return;
  }
  const call: string[] = [];
  serializeNodeMapCall({ ...node, tail: undefined, source: undefined }, indent, call, depth, unit);
  const last = call.pop();
  assert(last !== undefined, 'A loop is written on at least one line');
  assert(last.endsWith('}'), 'A loop is written in braces');
  let before = last.slice(0, -1);
  if (before.trim() === '') {
    before = call.pop() ?? before;
  }
  const steps = tail.split('\n');
  assert(steps.length <= LIMITS.treeNodesMax, 'A tail has a bounded number of lines');
  const written = steps.map((step, index) => (index === 0 ? before + step : step.trim() === '' ? '' : indent + unit + step.trimStart()));
  const final = written.pop();
  assert(final !== undefined, 'A tail has a line');
  for (const line of call) {
    lines.push(line);
  }
  for (const line of written) {
    lines.push(line);
  }
  lines.push(final.trimEnd() + '}');
}

// A loop whose list is all that changed (the Source field: `tokens` to `words`), written as the file had it with only
// the list's own text replaced, so a loop written across lines, a callback without parentheses around its markup or
// a trailing comma all stay as they were. blockAsWritten proves the result says what the model says; anything else
// it cannot prove is printed fresh, as before.
function listChangedAsWritten(node: MapNode, indent: string, depth: number, unit: string): string[] | undefined {
  const source = node.source;
  if (source === undefined || node.bodyParts !== undefined) {
    return undefined;
  }
  const written = parseLoopHead(sourceHead(source) ?? '');
  const after = parseLoopHead(node.head);
  if (written === undefined || after === undefined) {
    return undefined;
  }
  // A renamed item or index is a rename (loopScope.ts), carried into every binding; only the list is placed here.
  if (written.item !== after.item) {
    return undefined;
  }
  if (written.index !== after.index) {
    return undefined;
  }
  if (written.source === after.source) {
    return undefined;
  }
  const lead = source.length - source.slice(1).trimStart().length;
  if (!source.startsWith(written.source, lead)) {
    return undefined;
  }
  const replaced = source.slice(0, lead) + after.source + source.slice(lead + written.source.length);
  assert(replaced.length <= LIMITS.nodeValueCharsMax + source.length, 'A replaced list is bounded by the head it came from');
  return blockAsWritten({ ...node, source: replaced }, indent, depth, unit);
}

// The loop head a loop's source starts with, normalized: what `{list.map((item, i) =>` says, up to its arrow.
function sourceHead(source: string): string | undefined {
  const arrow = /^\{([\s\S]*?\.\s*map\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/.exec(source);
  const head = arrow?.[1];
  return head === undefined ? undefined : normalizeHead(head + ' (');
}

function serializeNodeMapCall(node: MapNode, indent: string, lines: string[], depth: number, unit: string): void {
  const keptMap = blockAsWritten(node, indent, depth, unit) ?? listChangedAsWritten(node, indent, depth, unit);
  if (keptMap) {
    for (const line of keptMap) {
      lines.push(line);
    }
    return;
  }
  if (node.bodyParts !== undefined) {
    return serializeNodeCallback(node, indent, lines, depth, unit);
  }
  if (serializeFramedBlockMap(node, indent, lines, depth, unit)) {
    return;
  }
  lines.push(indent + '{');
  // A loop whose body declares things keeps the statement form: the
  // declarations, then the markup inside `return ( … )`.
  if (node.body && node.body.length) {
    lines.push(indent + unit + blockHead(node.head));
    for (const line of node.body) {
      lines.push(indent + unit + unit + line);
    }
    lines.push(indent + '    return (');
    serializeLoopBody(node, indent + unit + unit + unit, lines, depth, unit);
    lines.push(indent + '    );');
    lines.push(indent + '  })');
    lines.push(indent + '}');
    return;
  }
  // A callback returning a ternary is one JavaScript expression. Writing the
  // conditional as a template `{...}` here would turn it into a block instead.
  const conditional = node.children.length === 1 ? node.children[0] : undefined;
  if (conditional?.kind === 'cond') {
    lines.push(indent + unit + node.head);
    serializeCondBody(conditional, indent + unit + unit, lines, depth + 1, unit);
    lines.push(indent + '  ))');
    lines.push(indent + '}');
    return;
  }
  // A loop written without parens around its body keeps that shape —
  // adding them would rewrite a line the user never edited.
  if (node.bare) {
    lines.push(indent + unit + node.head.replace(/\($/, '').trimEnd());
    serializeLoopBody(node, indent + unit + unit, lines, depth, unit);
    lines.push(indent + '  )');
    lines.push(indent + '}');
    return;
  }
  // Untouched heads keep the lines they were written on; an edited one is
  // written as the single line the Loop field holds.
  const kept = node.headSource && normalizeHead(node.headSource) === node.head ? node.headSource : undefined;
  // The body belongs under `.map(`, which on a chain written across lines
  // is indented past the head's own first line — so the loop's contents
  // hang off the LAST head line, not off the node.
  let inner = '';
  if (kept) {
    const headLines = kept.split('\n');
    for (const line of headLines) {
      lines.push(line ? indent + unit + line : '');
    }
    inner = required(headLines[headLines.length - 1], 'Loop head has a final line').match(/^[ \t]*/)?.[0] ?? '';
  } else {
    lines.push(indent + unit + node.head);
  }
  serializeLoopBody(node, indent + unit + inner + unit, lines, depth, unit);
  lines.push(indent + unit + inner + '))');
  lines.push(indent + '}');
  return;
}

// What a loop renders for each item. An arrow's parenthesized body cannot be
// empty: `(item) => ()` does not parse, and the page with it stops building,
// so a loop with nothing in it yet (one just inserted) renders `null`.
function serializeLoopBody(node: MapNode, indent: string, lines: string[], depth: number, unit: string): void {
  const children = node.children || [];
  if (children.length === 0) {
    lines.push(indent + 'null');
    return;
  }
  const wrapper = loopBodyWrapper(node);
  if (wrapper === undefined) {
    for (const child of children) {
      serializeNode(asMarkupComment(child), indent, lines, depth + 1, unit);
    }
    return;
  }
  lines.push(indent + (wrapper === '<>' ? '<>' : '<Fragment>'));
  for (const child of children) {
    serializeNode(asMarkupComment(child), indent + unit, lines, depth + 1, unit);
  }
  lines.push(indent + (wrapper === '<>' ? '</>' : '</Fragment>'));
}

// The wrapper a loop's body needs, if any. After `=>` the body is markup only
// while it is made of tags: Astro reads one element, or elements side by side
// with HTML comments among them (see mapSiblings), as the loop's template.
// Text written there is a JavaScript name instead: a Text element dropped into
// a new loop came out as `( Text )`, the identifier of the browser's Text
// class, and the loop read back as code with nothing in it. An expression, a
// `{/* */}` comment or a nested condition or loop is `{…}`, not a tag, and
// needs the wrapper too. A wrapper the file already had is kept in its spelling.
export function loopBodyWrapper(node: Pick<MapNode, 'children' | 'fragment'>): '<>' | 'Fragment' | undefined {
  if (node.fragment !== undefined) {
    return node.fragment;
  }
  assert(node.children.length > 0, 'loopBodyWrapper: an empty loop writes null, not a wrapper');
  return node.children.every(isLoopTag) ? undefined : '<>';
}

// Markup Astro accepts as a loop body without a wrapper: a tag.
function isLoopTag(child: ParserNode): boolean {
  switch (child.kind) {
    case 'element':
    case 'component':
    case 'raw':
      return true;
    case 'comment':
      return child.jsx !== true && child.script === undefined;
    case 'text':
    case 'expr':
    case 'raw-line':
    case 'map':
    case 'function':
    case 'cond':
    case 'branch':
    case 'chunk-group':
      return false;
    default: {
      const exhaustive: never = child;
      return exhaustive;
    }
  }
}

function serializeNodeRaw(node: Extract<ParserNode, { kind: 'raw' }>, indent: string, lines: string[]): void {
  const open = `${indent}<${node.name}${serializeAttrs(node.props, node.attrOrder)}>`;
  // Keep raw inner verbatim. Only the line break that ends the last line
  // goes, since the closing tag supplies its own — trimming all trailing
  // whitespace also took away a blank line the author left in the CSS.
  const inner = node.inner.replace(/^\r?\n/, '').replace(/\r?\n[ \t]*$/, '');
  // A block with nothing in it is one tag: `<script src="…"></script>`.
  // Putting the close on its own line made the block a line taller on
  // every save — the next parse reads that line as content, keeps it, and
  // adds another — so a Webflow export's three library <script>s grew by
  // three lines each time the page was opened and saved.
  if (!inner.trim()) {
    lines.push(`${open}</${node.name}>`);
    return;
  }
  lines.push(open);
  for (const line of inner.split('\n')) {
    lines.push(line);
  }
  lines.push(`${indent}</${node.name}>`);
  return;
}

function serializeNodeElement(
  node: Extract<ParserNode, { kind: 'element' | 'component' }>,
  indent: string,
  lines: string[],
  depth: number,
  unit: string,
): void {
  const kept = attrsAsWritten(node);
  const attrs = kept === undefined ? serializeAttrs(node.props, node.attrOrder) : kept;
  // A shorthand fragment has no attributes. If the editor adds one (for
  // example slot), use the equivalent named form that can carry it.
  const tagName = node.shorthand && node.name === 'Fragment' && !attrs ? '' : node.name;
  // The closing tag as written, when it was written across lines. Only
  // trusted while it still names this element: renaming the tag rebuilds
  // it the ordinary way.
  const closeTag = node.closeSource && node.closeSource.startsWith(`</${tagName}`) ? node.closeSource : `</${tagName}>`;
  const openTag = (close: string) => {
    // Preserved attributes carry their own trailing whitespace — the line
    // break before the closing bracket — so the usual leading space would
    // be one too many.
    const tail = kept !== undefined && /\s$/.test(attrs) ? close.replace(/^ /, '') : close;
    const text = `${indent}<${tagName}${attrs}${tail}`;
    for (const line of text.split('\n')) {
      lines.push(line);
    }
  };
  if (node.children === undefined) {
    openTag(node.openVoid === true ? '>' : node.tightClose ? '/>' : ' />');
    return;
  }
  // Inline runs stay on one line: <p>We're <strong>Acme</strong>.</p>
  if (node.children.length > 0 && isInlineRun(node.children, depth + 1)) {
    // Unless the file already wrote the run across several lines and
    // nothing has touched it since. Re-flowing a hand-wrapped paragraph
    // onto one long line is a diff on a page that was only opened, and
    // the stored inner puts the tag back whole — its line breaks, its
    // indentation, and the break before the closing tag.
    if (inlineRunUnchanged(node, depth)) {
      openTag(`>${reindentRun(required(node.source, 'Unchanged inline run has source'), indent)}` + closeTag);
      return;
    }
    // The run's boundary spaces are content, not layout. A text node on a
    // line of its own can trim them — the file's indent hands the boundary
    // whitespace back on reparse (see serializeNodeText) — but a run written
    // on one line has nothing but the value itself to hold them, and the
    // parse keeps exactly one space where the source had any (collapseText).
    // Trimming here made parse∘serialize lossy: a word typed followed by a
    // space came back from the save without it, and the Content field, seeing
    // its own edit echo back different, reset the caret to the start of the
    // line.
    openTag(`>${inlineString(node.children, depth + 1)}${closeTag}`);
    return;
  }
  // No children: the stored inner keeps `<div>\n</div>` as written — but only
  // while it is whitespace. An element whose last child was taken out still
  // carries the inner it was read with, and writing that back put the removed
  // child back (found by the step-6 gesture parity sweep: a deleted element's
  // only child stayed, a moved one appeared twice).
  if (node.children.length === 0) {
    const inner = node.source !== undefined && node.source.trim() === '' ? node.source : '';
    openTag(`>${inner ? reindentRun(inner, indent) : ''}${closeTag}`);
    return;
  }
  openTag('>');
  for (const child of node.children) {
    serializeNode(asMarkupComment(child), indent + unit, lines, depth + 1, unit);
  }
  for (let i = 0; i < (node.blankAfter || 0); i++) {
    lines.push('');
  }
  for (const line of `${indent}${closeTag}`.split('\n')) {
    lines.push(line);
  }
}

// Parsing a template into page nodes: tags, expressions, and the
// conditional and .map() markup inside them, recursing through the bounds
// astroParseState.ts holds.

import { textValue } from '../../shared/page/htmlText';
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import type { ParserNode, MapNode, CondNode, FunctionNode, ParsedTemplate } from './astroParserTypes';
import { VOID_ELEMENTS, RAW_ELEMENTS, makeId, assignPathIds, tagFields, required } from './astroAttrs';
import {
  findMatchingBrace,
  findMatchingParen,
  normalizeHead,
  dedentHead,
  readBlockLoop,
  topLevelOps,
  NOT_YET_FOUND,
  nextDelimiters,
  findMatchingClose,
  findMatchingFragmentClose,
} from './astroScan';
import {
  makeBranch,
  branchIsMarkup,
  exprBranch,
  parseState,
  bail,
  type TemplateTagResult,
  parseTemplateAt,
  type TemplateTagOpen,
  type PairedTagOpen,
  parseTemplateWithinBounds,
} from './astroParseState';
import { isInlineRun } from './astroSerialize';
import { scanTag } from './astroTag';
import { callbackParts, readMapSyntax, type CallbackCondition, type MapSyntax } from './astroMapSyntax';
import { splitMapTail } from './astroMapTail';
import { splitBranchComments, hasTrailingComment } from './astroBranchComments';
import { readFunctionSyntax, type FunctionHoleKind } from './astroFunctionSyntax';

function tryParseMap(exprText: string, base: number | undefined = undefined): MapNode | undefined {
  return tryParseMapWithTail(exprText, base) ?? tryParseMapCall(exprText, base);
}

// A loop followed by steps that leave each item as it renders (`.flatMap((n) => [n, " "])`, `.filter(Boolean)`):
// the call is read as any loop is, and the steps are kept on it as written. The loop must hold markup; a loop the
// call alone would not make visual leaves the whole expression to the readers below, exactly as before.
function tryParseMapWithTail(exprText: string, base: number | undefined): MapNode | undefined {
  const split = splitMapTail(exprText.slice(1, -1));
  if (split === undefined) {
    return undefined;
  }
  assert('{' + split.core + split.tail + '}' === exprText, 'A loop and its tail are the whole expression');
  const count = parseState.nodes;
  const previousBail = parseState.lastBail;
  // The call starts where the expression does, so the offsets of everything inside it are unchanged.
  const node = tryParseMapCall('{' + split.core + '}', base);
  if (node === undefined || node.children.length === 0) {
    parseState.nodes = count;
    parseState.lastBail = previousBail;
    return undefined;
  }
  node.tail = split.tail;
  return node;
}

function tryParseMapCall(exprText: string, base: number | undefined = undefined): MapNode | undefined {
  const inner = exprText.slice(1, -1); // strip the outer { }
  const syntax = readMapSyntax(inner);
  if (!syntax) {
    return undefined;
  }
  // The syntax tree chooses the callback form before the compact readers run.
  // Other forms preserve their code around independently editable markup roots.
  const inBase = base === undefined ? undefined : base + 1;
  return parseMapEmpty(syntax) || parseMapSimple(inner, syntax, inBase) || parseMapCallback(inner, syntax, inBase);
}

// A loop with nothing in it yet, as the serializer writes one: `.map((item) =>
// (null))`. It is an ordinary loop with no children, not hand-written code, so
// its settings stay editable; read as code, a just-inserted loop showed only
// its Code field.
function parseMapEmpty(syntax: MapSyntax): MapNode | undefined {
  const [part] = syntax.parts;
  if (syntax.markup.length !== 0 || syntax.parts.length !== 1 || part === undefined) {
    return undefined;
  }
  if (!/^\(?\s*null\s*\)\s*\)\s*\}?\s*$/.test(part)) {
    return undefined;
  }
  return { id: makeId(), kind: 'map', head: normalizeHead(syntax.head), headSource: syntax.head, children: [] };
}

function parseMapSimple(inner: string, syntax: MapSyntax, base: number | undefined) {
  switch (syntax.form) {
    case 'conditional':
      return tryParseConditionalMap(inner, base);
    case 'markup':
      return tryParseConciseMap(inner, base) || tryParseBareMap(inner, base);
    case 'block':
      return syntax.markup.length === 1 ? tryParseBlockMap(inner, base) : undefined;
    case 'general':
      return undefined;
    default: {
      const exhaustive: never = syntax.form;
      return exhaustive;
    }
  }
}

// A callback whose body is code: the person's statements kept as parts, each piece of markup it returns a child. A
// condition it returns its markup through (`return Block ? <Block /> : null;`, `if (!Block) return null; return
// <Block />;`) is one child, the condition, with the markup in its branches, as a condition written in the template
// is: the Navigator shows the test and both sides, an empty one included, instead of a tag with its test hidden in
// the code around it. A condition that does not read as one (a branch that is neither markup nor a value) leaves the
// callback read as before, root by root.
function parseMapCallback(inner: string, syntax: MapSyntax, base: number | undefined): MapNode | undefined {
  const conditional = syntax.conditions.length === 0 ? undefined : parseMapCallbackHoles(inner, syntax, base, syntax.conditions);
  return conditional ?? parseMapCallbackHoles(inner, syntax, base, []);
}

function parseMapCallbackHoles(inner: string, syntax: MapSyntax, base: number | undefined, conditions: readonly CallbackCondition[]): MapNode | undefined {
  // The roots inside a condition are its branches' business; the condition stands in their place.
  const roots = syntax.markup.filter((root) => !conditions.some((condition) => condition.span.start <= root.start && root.end <= condition.span.end));
  const holes = [...roots.map((span) => ({ span, condition: undefined })), ...conditions.map((condition) => ({ span: condition.span, condition }))].sort(
    (left, right) => left.span.start - right.span.start,
  );
  const children: ParserNode[] = [];
  const count = parseState.nodes;
  const previousBail = parseState.lastBail;
  for (const hole of holes) {
    const at = base === undefined ? undefined : base + hole.span.start;
    const child = hole.condition === undefined ? callbackRoot(inner.slice(hole.span.start, hole.span.end), at) : callbackCondition(inner, hole.condition, base);
    if (child === undefined) {
      parseState.nodes = count;
      parseState.lastBail = previousBail;
      return undefined;
    }
    children.push(child);
  }
  const parts =
    conditions.length === 0
      ? syntax.parts
      : callbackParts(
          inner,
          syntax.bodyStart,
          holes.map((hole) => hole.span),
        );
  assert(parts.length === children.length + 1, 'Callback code surrounds each markup root');
  return {
    id: makeId(),
    kind: 'map',
    head: normalizeHead(syntax.head),
    headSource: syntax.head,
    bodyParts: parts,
    children,
  };
}

function callbackRoot(text: string, at: number | undefined): ParserNode | undefined {
  const parsed = parseTemplate(text, at);
  return parsed.clean && parsed.nodes.length === 1 ? parsed.nodes[0] : undefined;
}

// One condition a callback returns its markup through, as a condition node. `inner` is the loop's source the
// condition's offsets are in, and `base` where that source starts in the file.
function callbackCondition(inner: string, condition: CallbackCondition, base: number | undefined): CondNode | undefined {
  const at = (offset: number): number | undefined => (base === undefined ? undefined : base + offset);
  const text = inner.slice(condition.span.start, condition.span.end);
  switch (condition.kind) {
    case 'expression': {
      // Read as the template expression it would be in braces, one character before the text, as a function's is.
      const start = at(condition.span.start);
      const node = tryParseCond(`{${text}}`, start === undefined ? undefined : start - 1);
      if (node !== undefined && start !== undefined) {
        node.start = start;
        node.end = start + text.length;
      }
      if (node !== undefined) {
        // Its source is the text its span covers, without the braces it was read in: the callback writes no braces
        // around it (astroSerialize.ts serializeNodeCallback puts them back to print it as a template condition).
        node.source = text;
      }
      return node;
    }
    case 'guard':
      return guardNode(inner, condition, at);
    default: {
      const exhaustive: never = condition;
      return exhaustive;
    }
  }
}

// `if (test) return early;` then `return final;` as a condition: `then` is the early value, `else` the final one,
// each read as a ternary's side is (branchNodes), a value beside markup included. Its code between the pieces is
// kept as written (CondNode.guard) so the statements print back as they were.
function guardNode(inner: string, guard: Extract<CallbackCondition, { kind: 'guard' }>, at: (offset: number) => number | undefined): CondNode | undefined {
  const earlyRaw = inner.slice(guard.early.start, guard.early.end);
  const finalRaw = inner.slice(guard.final.start, guard.final.end);
  let thenKids = branchNodes(earlyRaw, at(guard.early.start));
  let elseKids = branchNodes(finalRaw, at(guard.final.start));
  if (thenKids && !elseKids && branchIsMarkup(thenKids)) {
    elseKids = exprBranch(finalRaw, at(guard.final.start));
  } else if (elseKids && !thenKids && branchIsMarkup(elseKids)) {
    thenKids = exprBranch(earlyRaw, at(guard.early.start));
  }
  if (!thenKids || !elseKids) {
    return undefined;
  }
  if (!branchIsMarkup(thenKids) && !branchIsMarkup(elseKids)) {
    return undefined; // Two values are code, not markup.
  }
  // The gap's later lines are written relative to the line the `if` stands on, as every node's continuation lines are.
  const lineStart = inner.lastIndexOf('\n', guard.span.start - 1) + 1;
  const ifIndent = (inner.slice(lineStart, guard.span.start).match(/^[ \t]*/) ?? [''])[0];
  const gap = inner
    .slice(guard.early.end, guard.final.start)
    .split('\n')
    .map((line, index) => (index > 0 && line.startsWith(ifIndent) ? line.slice(ifIndent.length) : line))
    .join('\n');
  const node: CondNode = {
    id: makeId(),
    kind: 'cond',
    op: '?',
    test: inner.slice(guard.test.start, guard.test.end),
    guard: { open: inner.slice(guard.span.start, guard.test.start), middle: inner.slice(guard.test.end, guard.early.start), gap },
    children: [makeBranch('then', thenKids, earlyRaw, at(guard.early.start)), makeBranch('else', elseKids, finalRaw, at(guard.final.start))],
    source: inner.slice(guard.span.start, guard.span.end),
  };
  const start = at(guard.span.start);
  if (start !== undefined) {
    node.start = start;
    node.end = start + (guard.span.end - guard.span.start);
  }
  return node;
}

// A map callback can return a conditional directly, with or without parens
// around the ternary. Parse the conditional before treating its JSX branches
// as unrelated template text, so both rendered alternatives remain editable.
function tryParseConditionalMap(inner: string, base: number | undefined = undefined): MapNode | undefined {
  const arrow = inner.match(/^([\s\S]*?\.map\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*)/);
  if (!arrow) {
    return undefined;
  }
  const headRaw = required(arrow[1], 'Conditional loop header capture');
  const mapOpen = headRaw.lastIndexOf('.map(') + '.map'.length;
  const mapClose = findMatchingParen(inner, mapOpen);
  if (mapClose === -1 || inner.slice(mapClose + 1).trim()) {
    return undefined;
  }
  // A comma after the callback is a legal trailing argument separator, not
  // part of the conditional expression returned by the callback.
  const body = inner.slice(headRaw.length, mapClose).replace(/,\s*$/, '');
  const child = conditionalMapBody(body, base === undefined ? undefined : base + headRaw.length);
  if (!child) {
    return undefined;
  }
  return {
    id: makeId(),
    kind: 'map',
    head: normalizeHead(headRaw + '('),
    children: [child],
  };
}

function conditionalMapBody(raw: string, base: number | undefined): CondNode | undefined {
  let text = raw.trim();
  let at = base === undefined ? undefined : base + (raw.length - raw.trimStart().length);
  while (text.startsWith('(') && findMatchingParen(text, 0) === text.length - 1) {
    const inner = text.slice(1, -1);
    const trimmed = inner.trimStart();
    if (at !== undefined) {
      at += 1 + (inner.length - trimmed.length);
    }
    text = trimmed.trimEnd();
  }
  // Ordinary JSX callbacks belong to the existing concise-map parser. Avoid
  // parsing them speculatively, which would count their nodes twice.
  if (text.startsWith('<')) {
    return undefined;
  }
  const count = parseState.nodes;
  const previousBail = parseState.lastBail;
  const child = parseCondSource(text, at);
  if (!child) {
    parseState.nodes = count;
    parseState.lastBail = previousBail;
    return undefined;
  }
  if (at !== undefined) {
    child.start = at;
    child.end = at + text.length;
  }
  return child;
}

function tryParseConciseMap(inner: string, base: number | undefined = undefined): MapNode | undefined {
  // The callback's parameter list may be parenthesized — `(post)`, `(post, i)`,
  // `([k, v])` — or a bare name, which is how many people write a one-argument
  // arrow. Both are the same loop; only the first used to be recognized.
  const arrow = inner.match(/^([\s\S]*?\.map\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\()/);
  if (!arrow) {
    return undefined;
  }
  const headRaw = required(arrow[1], 'Loop header capture');
  const openIndex = arrow[0].length - 1; // the arrow-body '('
  const closeIndex = findMatchingParen(inner, openIndex);
  if (closeIndex === -1) {
    return undefined;
  }
  // After the body must come only the .map() close paren.
  if (!/^\s*\)\s*$/.test(inner.slice(closeIndex + 1))) {
    return undefined;
  }
  const body = inner.slice(openIndex + 1, closeIndex);
  // A comment around the markup is JavaScript: the callback reader keeps it as code.
  if (!body.trimStart().startsWith('<') || hasTrailingComment(body)) {
    return undefined;
  }
  // `inner` starts one char into exprText, and body one char past the arrow '('.
  const parsed = parseTemplate(body, base === undefined ? undefined : base + openIndex + 1);
  if (!parsed.clean) {
    return undefined;
  }
  return {
    id: makeId(),
    kind: 'map',
    head: normalizeHead(headRaw), // e.g. "stats.map((stat) => ("
    // A chain written across several lines — `posts` / `.sort(…)` / `.map(…)` —
    // is one line once normalized, and writing that back would flatten how the
    // page was written. Keep the original layout to re-emit while the head
    // still says the same thing; see serializeNode's 'map' case.
    headSource: dedentHead(headRaw),
    ...unwrappedLoopBody(body, parsed.nodes),
  };
}

// A loop body that is not one element is written inside `<>` or `<Fragment>`:
// text, an expression or several children side by side are not one JSX
// expression otherwise. The wrapper is how the body is written, not something
// the person placed, so it is unwrapped here and remembered in `fragment`,
// and the serializer writes it back. Read as a node, it stood between the loop
// and its contents in the Navigator, and what was dropped into the loop
// landed in a Fragment instead. A wrapper with attributes (`<Fragment set:html>`)
// does something, and stays a node.
function unwrappedLoopBody(body: string, nodes: ParserNode[]): { children: ParserNode[]; fragment?: '<>' | 'Fragment' } {
  const significant = nodes.filter((node) => node.kind !== 'comment');
  const only = significant.length === 1 && nodes.length === 1 ? significant[0] : undefined;
  if (only === undefined || only.kind !== 'component' || only.name !== 'Fragment') {
    return { children: nodes };
  }
  if (Object.keys(only.props ?? {}).length > 0) {
    return { children: nodes };
  }
  const fragment = body.trimStart().startsWith('<>') ? '<>' : 'Fragment';
  const children = only.children ?? [];
  assert(children !== nodes, 'unwrappedLoopBody: the children are the wrapper’s own');
  return { children, fragment };
}

// The same loop with no parentheses around its body — `.map((x) => <Tag/>)`,
// the shape an arrow function returning a single element is usually written in.
// The body runs to the `)` that closes `.map(`, so that paren is found rather
// than assumed. Normalized to the same node the parenthesized form produces,
// with `bare` remembering how it was written.
function tryParseBareMap(inner: string, base: number | undefined = undefined): MapNode | undefined {
  const arrow = inner.match(/^([\s\S]*?\.map\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*)</);
  if (!arrow) {
    return undefined;
  }
  const headRaw = required(arrow[1], 'Loop header capture');
  const mapOpen = headRaw.lastIndexOf('.map(') + '.map'.length;
  const mapClose = findMatchingParen(inner, mapOpen);
  if (mapClose === -1) {
    return undefined;
  }
  // After the body must come only the .map() close paren.
  if (inner.slice(mapClose + 1).trim()) {
    return undefined;
  }
  const bareBody = inner.slice(headRaw.length, mapClose);
  if (hasTrailingComment(bareBody)) {
    return undefined;
  }
  const parsed = parseTemplate(bareBody, base === undefined ? undefined : base + headRaw.length);
  if (!parsed.clean) {
    return undefined;
  }
  return {
    id: makeId(),
    kind: 'map',
    head: normalizeHead(headRaw + '('), // the Loop editor reads one shape
    bare: true,
    ...unwrappedLoopBody(bareBody, parsed.nodes),
  };
}

// The same loop, written with a statement body. Normalized to the same node
// the concise form produces — head ending in `=> (` so the Loop editor reads
// it unchanged — with the declarations parked in `body` for serializing back.
function tryParseBlockMap(inner: string, base: number | undefined = undefined): MapNode | undefined {
  const loop = readBlockLoop(inner);
  if (!loop || hasTrailingComment(loop.markup)) {
    return undefined;
  }
  const parsed = parseTemplate(loop.markup, base === undefined ? undefined : base + loop.markupAt);
  if (!parsed.clean) {
    return undefined;
  }
  return {
    id: makeId(),
    kind: 'map',
    head: normalizeHead(loop.headRaw + '('),
    body: [...loop.body],
    ...unwrappedLoopBody(loop.markup, parsed.nodes),
  };
}

// One side of a conditional, as child nodes. `undefined` means "this isn't markup",
// which sends the whole expression back to being opaque code.
// `base` is where `raw` starts in the file, or undefined when nobody is asking for
// offsets. Trimming and peeling move that start, so it is advanced as they go —
// without it every node inside a conditional came back unplaced, and a
// component written as `{render && ( … )}` (which is most of them) could not
// turn a selection into a line range at all.
// Comments around the markup become comment nodes beside it (astroBranchComments.ts).
// A comment beside anything else leaves the side a value, kept whole as code.
function branchNodes(raw: string, base: number | undefined = undefined): ParserNode[] | undefined {
  // The wrapping parens the JSX convention adds, `? ( <img/> ) :`, come off with the comments.
  const { lead, core, coreAt, trail } = splitBranchComments(String(raw), base);
  const nodes = branchMarkup(core, base === undefined ? undefined : base + coreAt);
  if (lead.length + trail.length === 0) {
    return nodes;
  }
  if (nodes === undefined || !branchIsMarkup(nodes)) {
    return undefined;
  }
  parseState.nodes += lead.length + trail.length;
  return [...lead, ...nodes, ...trail];
}

function branchMarkup(expression: string, at: number | undefined): ParserNode[] | undefined {
  // The ways of writing "render nothing here".
  if (expression === '' || /^(null|undefined|false|''|"")$/.test(expression)) {
    return [];
  }
  if (expression.startsWith('<')) {
    // A failed probe must not claim the page's bail message — the caller
    // falls back to an expression node and the page still parses.
    const saved = parseState.lastBail;
    const parsed = parseTemplate(expression, at);
    if (parsed.clean) {
      return parsed.nodes;
    }
    parseState.lastBail = saved;
    return undefined;
  }
  // `a ? (…) : b ? (…) : (…)` — an else-if chain, which reads as a condition
  // nested in the else branch. Or a function that draws the branch's markup,
  // `cond && (() => { … })()`, which is a node of its own (tryParseFunction).
  const nested = parseCondSource(expression, at) ?? tryParseFunction(`{${expression}}`, at === undefined ? undefined : at - 1);
  if (nested && at !== undefined) {
    nested.start = at;
    nested.end = at + expression.length;
  }
  return nested ? [nested] : undefined;
}

// `test ? ( … ) : ( … )` and `test && ( … )` as a structural node. Returns undefined
// for anything whose branches aren't markup (a ternary picking between two
// strings, say) — those stay code.
function parseCondSource(source: string, base: number | undefined = undefined): CondNode | undefined {
  if (parseState.conditions >= LIMITS.treeDepthMax) {
    return undefined;
  }
  parseState.conditions++;
  try {
    return parseCondSourceBody(source, base);
  } finally {
    parseState.conditions--;
    assert(parseState.conditions >= 0, 'Conditional recursion unwinds to its caller');
  }
}

function parseCondSourceBody(source: string, base: number | undefined): CondNode | undefined {
  const raw = String(source);
  const text = raw.trim();
  if (!text) {
    return undefined;
  }
  const from = base === undefined ? undefined : base + (raw.length - raw.trimStart().length);
  const ops = topLevelOps(text);
  const ternary = ops.find((operator) => operator.op === '?');
  if (ternary) {
    const colon = ops.find((operator) => operator.op === ':' && operator.at > ternary.at);
    if (!colon) {
      return undefined;
    }
    const test = text.slice(0, ternary.at).trim();
    if (!test) {
      return undefined;
    }
    const thenRaw = text.slice(ternary.at + 1, colon.at);
    const elseRaw = text.slice(colon.at + 1);
    let thenKids = branchNodes(thenRaw, from === undefined ? undefined : from + ternary.at + 1);
    let elseKids = branchNodes(elseRaw, from === undefined ? undefined : from + colon.at + 1);
    // One side is markup and the other is a value — the common shape of "wrap
    // this in a link when there's somewhere to go". The value side becomes an
    // expression child rather than sending the whole conditional back to code.
    // Both sides being values (`a ? "x" : "y"`) is a value, not markup, and
    // stays as it was.
    if (thenKids && !elseKids && branchIsMarkup(thenKids)) {
      elseKids = exprBranch(elseRaw, from === undefined ? undefined : from + colon.at + 1);
    } else if (elseKids && !thenKids && branchIsMarkup(elseKids)) {
      thenKids = exprBranch(thenRaw, from === undefined ? undefined : from + ternary.at + 1);
    }
    if (!thenKids || !elseKids) {
      return undefined;
    }
    return {
      id: makeId(),
      kind: 'cond',
      op: '?',
      test,
      children: [
        makeBranch('then', thenKids, thenRaw, from === undefined ? undefined : from + ternary.at + 1),
        makeBranch('else', elseKids, elseRaw, from === undefined ? undefined : from + colon.at + 1),
      ],
    };
  }
  // `a && b && (<x/>)`: everything up to the LAST && is the test.
  const ands = ops.filter((operator) => operator.op === '&&');
  const and = ands[ands.length - 1];
  if (!and) {
    return undefined;
  }
  const test = text.slice(0, and.at).trim();
  if (!test) {
    return undefined;
  }
  const thenRaw = text.slice(and.at + 2);
  const thenAt = from === undefined ? undefined : from + and.at + 2;
  const kids = branchNodes(thenRaw, thenAt);
  if (!kids || !kids.length) {
    return undefined;
  } // `x && null` is not worth a node
  return {
    id: makeId(),
    kind: 'cond',
    op: '&&',
    test,
    children: [makeBranch('then', kids, thenRaw, thenAt)],
  };
}

// Recognizes conditional markup — {cond ? ( … ) : ( … )}, {cond && ( … )} —
// and turns it into a 'cond' node whose branches are parsed child trees, so
// each side is navigable and editable instead of a wall of code.
function tryParseMapWithSource(exprText: string, base: number | undefined = undefined): MapNode | undefined {
  const node = tryParseMap(exprText, base);
  if (node) {
    node.source = exprText;
  }
  return node;
}

function tryParseCond(exprText: string, base: number | undefined = undefined): CondNode | undefined {
  const node = parseCondSource(exprText.slice(1, -1), base === undefined ? undefined : base + 1);
  // The text it was written as. A condition that has not been edited is
  // written back exactly, rather than reflowed onto the shape this file would
  // choose — `{x && <p/>}` is not improved by becoming four lines.
  if (node) {
    node.source = exprText;
  }
  return node;
}

// Parses a template string into a node tree.
// Returns {nodes, clean}; clean=false means unrepresentable content was found.
//
// `base` is the offset of `template` within the file it was read from; pass a
// number and every node comes back tagged with `start`/`end` source offsets
// (what locateSelection turns into line numbers). The editor's own parse
// leaves it undefined on purpose: offsets describe the file as it was on disk and
// go stale the moment the model is mutated, so only a fresh parse may use them.
export function parseTemplate(template: string, base: number | undefined = undefined): ParsedTemplate {
  if (typeof template !== 'string') {
    return bail([], '', 0, 'a non-string template');
  }
  if (template.length > LIMITS.ipcFieldCharsMax) {
    return bail([], '', 0, 'a template exceeding the source limit');
  }
  if (parseState.depth > LIMITS.treeDepthMax) {
    return bail([], template, 0, 'markup exceeding the nesting limit');
  }
  if (parseState.depth === 0) {
    parseState.nodes = 0;
  }
  parseState.depth++;
  try {
    const result = parseTemplateBody(template, base);
    if (parseState.depth === 1 && result.clean && !parseTemplateWithinBounds(result.nodes)) {
      return bail([], template, 0, 'markup exceeding the tree limits');
    }
    if (parseState.depth === 1) {
      assignPathIds(result.nodes, '', 0); // A template on its own is a tree too.
    }
    return result;
  } finally {
    parseState.depth--;
    assert(parseState.depth >= 0, 'Template recursion unwinds to its caller');
  }
}

// Element nesting is read with a stack of frames, not by recursion: a page as
// deep as a browser renders (LIMITS.treeDepthMax, 512) took about 650 KB of call
// stack when each paired tag recursed, too close to the 1 MB a thread has. A
// frame reads one template (the page's, or a paired tag's inner text); a paired
// tag pauses its parent and opens a frame for its inner text, and the finished
// frame becomes the tag's children. Expressions (loops, conditions, functions)
// still recurse through parseTemplate, as each adds its own layer of syntax.
function parseTemplateBody(template: string, base: number | undefined): ParsedTemplate {
  const root = new TemplateFrame(template, base, undefined);
  const stack: TemplateFrame[] = [root];
  let opened = 0;
  try {
    // Every turn opens a frame past a `<` its parent consumed, closes a frame,
    // or ends the parse, so the template's length bounds the turns.
    const turnsMax = template.length * 2 + 2;
    for (let turn = 0; turn < turnsMax; turn++) {
      const frame = required(stack[stack.length - 1], 'A template frame is open while the parse runs');
      const stop = frame.advance();
      switch (stop.kind) {
        case 'bail': {
          // The innermost frame names the problem; the page keeps what its own frame read.
          bail([], frame.template, stop.at, stop.what);
          return { nodes: root.partial(), clean: false };
        }
        case 'open': {
          // The depth a recursive parseTemplate call for the inner text checked.
          if (parseState.depth > LIMITS.treeDepthMax) {
            bail([], stop.inner, 0, 'markup exceeding the nesting limit');
            return { nodes: root.partial(), clean: false };
          }
          parseState.depth++;
          opened++;
          stack.push(new TemplateFrame(stop.inner, stop.open.base === undefined ? undefined : stop.open.base + stop.open.afterOpen, stop));
          break;
        }
        case 'done': {
          const finished = frame.finish();
          if (frame.paired === undefined) {
            assert(stack.length === 1, 'Only the template itself has no paired tag');
            return { nodes: finished.nodes, clean: true, trailingBlank: finished.trailingBlank };
          }
          stack.pop();
          parseState.depth--;
          opened--;
          const parent = required(stack[stack.length - 1], 'A paired tag has the frame it was read in');
          const closed = parseTemplateTagClose(frame.paired, finished.nodes, finished.trailingBlank);
          parent.placeClosed(closed.node, closed.end);
          break;
        }
        default: {
          const exhaustive: never = stop;
          return exhaustive;
        }
      }
    }
    throw new Error(`Assertion failed: the template parse ended within ${turnsMax} turns`);
  } finally {
    parseState.depth -= opened;
    assert(parseState.depth >= 0, 'Template frames unwind to their caller');
  }
}

type TemplateFrameStop = { readonly kind: 'done' } | { readonly kind: 'bail'; readonly at: number; readonly what: string } | PairedTagOpen;

// One template being read: its text, where it sits in the file, and what has
// been read of it so far. `paired` is the tag whose inner text it is.
class TemplateFrame {
  private readonly nodes: ParserNode[] = [];
  // Where whitespace-only text sat between two nodes. It carries no words, so
  // it is no node — except in an inline run, where the newline and indent
  // between `</a>` and `<span>` is the space the page shows between them. The
  // run's shape isn't known until every sibling is in, so the positions are
  // noted here and the spaces put back at the end.
  private readonly gaps: { readonly index: number; readonly from: number; readonly to: number }[] = [];
  // Blank lines between nodes are the author's paragraphing. They are not
  // nodes themselves — the whitespace they live in is dropped — so they are
  // counted here and carried on whatever comes next, to be written back out
  // in front of it. Without this a save closed up every gap in the file.
  private pendingBlank = 0;
  private position = 0;
  // Searching afresh every iteration rescanned the same text once per tag
  // whenever the next brace was far away — quadratic in a brace-free region.
  private found = NOT_YET_FOUND;
  private finished = false;

  constructor(
    readonly template: string,
    readonly base: number | undefined,
    readonly paired: PairedTagOpen | undefined,
  ) {}

  // Reads the template from where it stopped until it ends, fails, or meets a
  // paired tag whose inner text needs a frame of its own.
  advance(): TemplateFrameStop {
    assert(!this.finished, 'A finished frame reads no further');
    const { template, base } = this;
    // Tags a node with its source range and returns it — a no-op when offsets
    // weren't asked for.
    const at = (node: ParserNode, from: number, to: number): ParserNode => parseTemplateAt(node, base, from, to);
    // Each pass of the loop moves the position forward past text, an expression or a tag.
    while (this.position < template.length) {
      if (parseState.nodes >= LIMITS.treeNodesMax) {
        return { kind: 'bail', at: this.position, what: 'markup exceeding the node limit' };
      }
      const position = this.position;
      this.found = nextDelimiters(template, position, this.found);
      const { lt, br, next } = this.found;

      // Trailing / inter-tag text. Boundary whitespace collapses to a single
      // space rather than vanishing — "people <strong>" must keep its space
      // (HTML renders a newline+indent boundary as one space too).
      const textEnd = next === -1 ? template.length : next;
      const text = template.slice(position, textEnd);
      if (!text.trim() && text) {
        // Whitespace only: no node, but remember any blank line inside it.
        const breaks = (text.match(/\n/g) || []).length;
        if (breaks > 1) {
          this.pendingBlank = Math.max(this.pendingBlank, breaks - 1);
        }
        if (this.nodes.length) {
          this.gaps.push({ index: this.nodes.length, from: position, to: textEnd });
        }
      }
      if (text.trim()) {
        // `source` when the collapsed value isn't the whole truth: a slice that
        // spans lines (the serializer hands those lines back if nothing has
        // edited the node since), and one written with entities in it — `&copy;`
        // and `©` are the same character to a reader and not to a diff, and the
        // file's own spelling is the file's to keep.
        const node: ParserNode = { id: makeId(), kind: 'text', value: textValue(text) };
        if (text.includes('\n') || /&[#a-zA-Z]/.test(text)) {
          node.source = text;
        }
        this.emit(at(node, position, textEnd));
      }
      if (next === -1) {
        this.position = template.length;
        break;
      }

      // {expression} — a recognized .map() becomes a structural loop node and a
      // recognized ternary/&& becomes a condition; anything else is kept
      // verbatim as an opaque node (may contain JSX).
      if (next === br && (lt === -1 || br < lt)) {
        const close = findMatchingBrace(template, br);
        if (close === -1) {
          return { kind: 'bail', at: br, what: 'an unclosed { … } expression' };
        }
        const exprText = template.slice(br, close + 1);
        // `{/* … */}` is a comment that happens to be written the way markup
        // requires inside JSX. It is the same thing as `<!-- … -->` to everyone
        // reading the file — and to this app, where a comment above a node is
        // that node's note — so it is one here too, remembering which of the two
        // forms it was written in so it goes back the same way.
        const node = parseTemplateExpression(exprText, base === undefined ? undefined : base + br);
        this.emit(at(node, br, close + 1));
        this.position = close + 1;
        continue;
      }

      const tag = parseTemplateMarkup(template, lt, base);
      switch (tag.kind) {
        case 'bail':
          return { kind: 'bail', at: lt, what: tag.what };
        case 'open':
          return tag;
        case 'tag':
          this.emit(tag.node);
          assert(tag.end > position, 'A tag moves the parse forward');
          this.position = tag.end;
          break;
        default: {
          const exhaustive: never = tag;
          return exhaustive;
        }
      }
    }
    return { kind: 'done' };
  }

  // A paired tag this frame paused for, now read whole: the parse goes on after its closing tag.
  placeClosed(node: ParserNode, end: number): void {
    assert(!this.finished, 'A finished frame takes no more nodes');
    assert(end > this.position, 'A closed tag moves its frame forward');
    this.emit(node);
    this.position = end;
  }

  // What the frame read, once it has read everything: its nodes, with the
  // spaces of an inline run put back, and the blank lines it ended with. The
  // frame hands its list over and reads no further.
  finish(): { readonly nodes: ParserNode[]; readonly trailingBlank: number } {
    assert(!this.finished, 'A frame finishes once');
    assert(this.position >= this.template.length, 'A frame finishes at the end of its template');
    this.finished = true;
    parseTemplateGaps(this.nodes, this.gaps, this.base);
    return { nodes: this.nodes, trailingBlank: this.pendingBlank };
  }

  // What the frame read before the parse gave up.
  partial(): ParserNode[] {
    return [...this.nodes];
  }

  private emit(node: ParserNode): void {
    const placed = this.pendingBlank ? { ...node, blankBefore: this.pendingBlank } : node;
    this.pendingBlank = 0;
    this.nodes.push(placed);
    parseState.nodes++;
  }
}

function parseTemplateTag(template: string, lt: number, base: number | undefined): TemplateTagResult {
  const shorthand = template.startsWith('<>', lt);
  // i18n-ignore: the name of the HTML fragment shorthand <>, written in the syntax tree, not interface text.
  const match = shorthand ? { full: '<>', name: 'Fragment', attrs: '', selfClose: '' } : scanTag(template, lt);
  if (!match) {
    return { kind: 'bail', what: 'a stray < or unclosed tag attribute' };
  }
  const { full, name, attrs, selfClose } = match;
  const attributes = tagFields(attrs, base === undefined || shorthand ? undefined : base + lt + 1 + name.length);
  if (attributes.problem !== undefined) {
    return { kind: 'bail', what: attributes.problem };
  }
  const { fields } = attributes;
  const isComponent = /^[A-Z]/.test(name);
  const kind = isComponent ? 'component' : 'element';
  const afterOpen = lt + full.length;

  if (selfClose === '/' || (!isComponent && VOID_ELEMENTS.has(name.toLowerCase()))) {
    return {
      kind: 'tag',
      node: parseTemplateAt(
        {
          id: makeId(),
          kind,
          name,
          ...fields,
          // `<x/>` and `<x />` mean the same thing and are not the same text.
          ...(selfClose === '/' && !/\s\/>$/.test(full) ? { tightClose: true } : {}),
          // `<br>` and `<br />` too: an edit around a break prints it as the file wrote it, so the bytes still line up.
          ...(selfClose !== '/' ? { openVoid: true } : {}),
          children: undefined,
        },
        base,
        lt,
        afterOpen,
      ),
      end: afterOpen,
    };
  }

  // <style>/<script>: capture inner verbatim, no parsing.
  if (!isComponent && RAW_ELEMENTS.has(name.toLowerCase())) {
    const close = template.indexOf(`</${name}`, afterOpen);
    if (close === -1) {
      return { kind: 'bail', what: `an unclosed <${name}> block` };
    }
    const closeEnd = template.indexOf('>', close);
    if (closeEnd === -1) {
      return { kind: 'bail', what: `an unclosed <${name}> block` };
    }
    return {
      kind: 'tag',
      node: parseTemplateAt(
        {
          id: makeId(),
          kind: 'raw',
          name,
          ...fields,
          inner: template.slice(afterOpen, close),
        },
        base,
        lt,
        closeEnd + 1,
      ),
      end: closeEnd + 1,
    };
  }

  return parseTemplateTagPaired({ template, lt, base, name, attrs, fields, afterOpen, shorthand, kind });
}

function parseTemplateExpression(exprText: string, base: number | undefined): ParserNode {
  const jsxComment = exprText.match(/^\{\s*\/\*([\s\S]*?)\*\/\s*\}$/);
  // `{/* a */ show && <p /> /* b */}` opens and closes with a comment and is not one.
  if (jsxComment && !/\*\/\s*(?!\/\*)\S/.test(required(jsxComment[1], 'JSX comment capture'))) {
    return {
      id: makeId(),
      kind: 'comment',
      value: required(jsxComment[1], 'JSX comment capture'),
      jsx: true,
    };
  }
  const structural = tryParseMapWithSource(exprText, base) || tryParseCond(exprText, base) || tryParseFunction(exprText, base);
  return structural || { id: makeId(), kind: 'expr', value: exprText };
}

// A function the template calls where it stands, `{(() => { const x = …; return <p>{x}</p>; })()}`, as a node whose
// children are the markup it returns and whose `parts` are the person's code around each, braces included
// (astroFunctionSyntax.ts finds the holes). Undefined, with the node count and bail as they were, when any piece of
// markup does not parse as one node: the expression then stays code, as it always was.
// `exprText` is written with its braces; `base` is where its `{` is, or would be, in the file.
function tryParseFunction(exprText: string, base: number | undefined): FunctionNode | undefined {
  assert(exprText.startsWith('{'), 'tryParseFunction: an expression is read with its braces');
  assert(exprText.endsWith('}'), 'tryParseFunction: an expression is read with its braces');
  const inner = exprText.slice(1, -1);
  const syntax = readFunctionSyntax(inner);
  if (syntax === undefined) {
    return undefined;
  }
  const count = parseState.nodes;
  const previousBail = parseState.lastBail;
  const children: ParserNode[] = [];
  const parts: string[] = [];
  let position = 0;
  for (const hole of syntax.holes) {
    const child = functionHoleNode(inner.slice(hole.start, hole.end), hole.kind, base === undefined ? undefined : base + 1 + hole.start);
    if (child === undefined) {
      parseState.nodes = count;
      parseState.lastBail = previousBail;
      return undefined;
    }
    children.push(child);
    parts.push(inner.slice(position, hole.start));
    position = hole.end;
  }
  parts.push(inner.slice(position));
  parts[0] = '{' + required(parts[0], 'A function has code before its first piece of markup');
  parts[parts.length - 1] = required(parts[parts.length - 1], 'A function has code after its last piece of markup') + '}';
  assert(parts.length === children.length + 1, 'tryParseFunction: code surrounds each piece of markup');
  return { id: makeId(), kind: 'function', parts, children, source: exprText };
}

// One piece of markup a function returns: a root, parsed as markup, or a returned expression, which must read as a
// loop, a condition or another such function. `at` is where the piece starts in the file.
function functionHoleNode(text: string, kind: FunctionHoleKind, at: number | undefined): ParserNode | undefined {
  switch (kind) {
    case 'markup': {
      const parsed = parseTemplate(text, at);
      return parsed.clean && parsed.nodes.length === 1 ? parsed.nodes[0] : undefined;
    }
    case 'expression': {
      // Read as the template expression it would be in braces, one character before the text.
      const node = parseTemplateExpression(`{${text}}`, at === undefined ? undefined : at - 1);
      if (node.kind !== 'map' && node.kind !== 'cond' && node.kind !== 'function') {
        return undefined;
      }
      return at === undefined ? node : { ...node, start: at, end: at + text.length };
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function parseTemplateMarkup(template: string, lt: number, base: number | undefined): TemplateTagResult {
  if (template.startsWith('<!--', lt)) {
    const end = template.indexOf('-->', lt + 4);
    if (end === -1) {
      return { kind: 'bail', what: 'an unclosed <!-- comment' };
    }
    return {
      kind: 'tag',
      end: end + 3,
      node: parseTemplateAt(
        {
          id: makeId(),
          kind: 'comment',
          value: template.slice(lt + 4, end),
        },
        base,
        lt,
        end + 3,
      ),
    };
  }
  if (/^<!doctype/i.test(template.slice(lt))) {
    const end = template.indexOf('>', lt);
    if (end === -1) {
      return { kind: 'bail', what: 'an unclosed <!doctype>' };
    }
    return {
      kind: 'tag',
      end: end + 1,
      node: parseTemplateAt(
        {
          id: makeId(),
          kind: 'raw-line',
          value: template.slice(lt, end + 1),
        },
        base,
        lt,
        end + 1,
      ),
    };
  }
  return parseTemplateTag(template, lt, base);
}

// Each gap keeps the whitespace it stands for as its source range, so a
// located parse places it like any other node.
function parseTemplateGaps(
  nodes: ParserNode[],
  gaps: readonly { readonly index: number; readonly from: number; readonly to: number }[],
  base: number | undefined,
): void {
  if (gaps.length && isInlineRun(nodes, 0)) {
    for (let i = gaps.length - 1; i >= 0; i--) {
      const gap = required(gaps[i], 'Inline gap index is in bounds');
      if (gap.index >= nodes.length) {
        continue;
      }
      const space: ParserNode = { id: makeId(), kind: 'text', value: ' ' };
      nodes.splice(gap.index, 0, parseTemplateAt(space, base, gap.from, gap.to));
    }
  }
}
// A paired tag's open half: where it closes and the inner text a frame of its
// own reads (parseTemplateBody). parseTemplateTagClose builds the node.
function parseTemplateTagPaired(open: TemplateTagOpen): TemplateTagResult {
  const { template, name, afterOpen, shorthand } = open;
  const closeIndex = shorthand ? findMatchingFragmentClose(template, afterOpen) : findMatchingClose(template, afterOpen, name);
  if (closeIndex === -1) {
    return { kind: 'bail', what: `an unclosed <${shorthand ? '' : name}> tag` };
  }
  assert(closeIndex >= afterOpen, 'A closing tag follows its opening tag');
  return { kind: 'open', open, closeIndex, inner: template.slice(afterOpen, closeIndex) };
}

// A paired tag's node, from the children its frame read and the blank lines
// that ended its inner text.
function parseTemplateTagClose(paired: PairedTagOpen, children: ParserNode[], trailingBlank: number): { readonly node: ParserNode; readonly end: number } {
  const { open, closeIndex, inner } = paired;
  const { template, lt, base, name, fields, shorthand, kind } = open;
  // A run written across several lines keeps its raw inner. The tree can't
  // hold it: whitespace-only text between the tags is dropped, so the break
  // before a closing tag exists nowhere else, and the serializer needs it to
  // put a hand-wrapped paragraph back the way it found it.
  const source = inner.includes('\n') && (isInlineRun(children, 0) || children.length === 0) ? inner : undefined;
  const blankAfter = trailingBlank;
  // The close tag may contain whitespace: </Name >
  const closeEnd = template.indexOf('>', closeIndex) + 1;
  // Kept when it is written across lines — the style that hangs the bracket
  // on its own line, which several formatters produce and which is not this
  // file's to undo.
  const closeText = template.slice(closeIndex, closeEnd);
  return {
    node: parseTemplateAt(
      {
        id: makeId(),
        kind,
        name,
        ...(shorthand ? { shorthand: true } : {}),
        ...(source === undefined ? {} : { source }),
        ...(blankAfter ? { blankAfter } : {}),
        ...fields,
        ...(closeText.includes('\n') ? { closeSource: closeText } : {}),
        children,
      },
      base,
      lt,
      closeEnd,
    ),
    end: closeEnd,
  };
}

// Which component each dynamic tag on a page renders, per loop item
// (shared/page/dynamicComponents.ts has the contract and its reasons).
//
// For each dynamic tag (`<Block>`, `<section.component>`) the page tree holds:
//
//   1. find the tag in the code of the outermost loop around it, and the
//      loops (`.map`, `.flatMap`) and block-local declarations between them;
//   2. read each loop's list with the page's frontmatter in scope, and for each
//      item bind the callback's parameters (destructured or not) to it;
//   3. read the tag's value for that item (staticReader.ts follows the lookup)
//      and the props the tag is written with (spreads and expressions).
//
// A tag that is not inside a loop is read once, in the frontmatter's scope.
// A tag whose value never involves a component (`const Tag = isLink ? "a" :
// "button"`) is left out: it is an element, as the editor already shows it.

import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Attr } from '../../../shared/page/pageNode';
import type {
  DataOrigin,
  DynamicComponentRef,
  DynamicComponentsReply,
  DynamicCopy,
  DynamicOutcome,
  DynamicProp,
  DynamicTag,
} from '../../../shared/page/dynamicComponents';
import { parsePage } from '../../parse/astroParser';
import { readFence } from '../../parse/astroFence';
import type { MapNode, ParserNode } from '../../parse/astroParserTypes';
import type { ModuleHost } from './moduleHost';
import type { ReaderContext } from './staticValue';
import { StaticReader, itemsOf, type LookupTrace } from './staticReader';
import { UNDEFINED, childScope, componentsOf, dataValue, isNullish, lazy, unknown, valueThunk, type Scope, type StaticValue } from './staticValue';

export interface DynamicTagsInput {
  /** The page's text: the editor's live copy, which may be ahead of the file. */
  readonly source: string;
  /** The page's absolute path, which its imports resolve from. */
  readonly file: string;
  readonly host: ModuleHost;
  /** The collections the page reads and the props its instance is given, as the editor's CMS reads them. */
  readonly context?: ReaderContext | undefined;
}

// The attributes a wrapper component (`<Dynamic component={Block} />`) is told which component to render by.
const COMPONENT_ATTRS: readonly string[] = ['component', 'as', 'is'];

/** Each dynamic tag on the page that renders components, with its copies. */
export function readDynamicTags(input: DynamicTagsInput): DynamicComponentsReply {
  const parsed = parsePage(input.source);
  if (!parsed.editable) {
    return { tags: [] };
  }
  const reader = new StaticReader(input.host, input.context);
  const fence = readFence(input.source);
  const top = reader.topScope(input.file, fence.kind === 'fence' ? fence.code : '');
  const found = dynamicTagSites(parsed.model.nodes);
  const tags: DynamicTag[] = [];
  for (const site of found) {
    const tag = site.loop === undefined ? readLooseTag(reader, top, site) : readLoopTag(reader, top, site);
    if (tag !== undefined) {
      tags.push(tag);
    }
  }
  assert(tags.length <= found.length, 'readDynamicTags: at most one answer per tag');
  return { tags };
}

interface TagSite {
  readonly node: ParserNode;
  readonly name: string;
  readonly path: string;
  /** The outermost loop around the tag, and which of the components of the tag's name inside it this one is. */
  readonly loop: { readonly node: MapNode; readonly ordinal: number } | undefined;
}

// Every dynamic tag in the tree, in document order, with the outermost loop around it.
function dynamicTagSites(nodes: readonly ParserNode[]): readonly TagSite[] {
  const sites: TagSite[] = [];
  interface Pending {
    readonly node: ParserNode;
    readonly path: string;
    readonly loop: MapNode | undefined;
  }
  // Depth first, in document order: an explicit stack, popped from the end, pushed in reverse.
  const stack: Pending[] = nodes.map((node, index) => ({ node, path: String(index), loop: undefined })).reverse();
  // How many components of each name each loop holds so far, to match the tag to its place in the loop's code.
  const ordinals = new Map<MapNode, Map<string, number>>();
  // Each node is pushed once, by its parent: the walk ends with the tree's own size.
  while (stack.length > 0) {
    const item = stack.pop();
    assert(item !== undefined, 'dynamicTagSites: a pending node exists');
    const { node, path } = item;
    const loop = item.loop ?? (node.kind === 'map' ? node : undefined);
    const tagged = node.kind === 'component' || node.kind === 'element';
    if (tagged && loop !== undefined) {
      const counts = ordinals.get(loop) ?? new Map<string, number>();
      ordinals.set(loop, counts);
      const ordinal = counts.get(node.name) ?? 0;
      counts.set(node.name, ordinal + 1);
      if (isDynamicSite(node)) {
        sites.push({ node, name: node.name, path, loop: { node: loop, ordinal } });
      }
    } else if (tagged && isDynamicSite(node)) {
      sites.push({ node, name: node.name, path, loop: undefined });
    }
    const children = node.children ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      assert(child !== undefined, 'dynamicTagSites: a child index is in range');
      stack.push({ node: child, path: `${path}.${index}`, loop });
    }
  }
  return sites;
}

// A tag whose name is a variable: `<Block>` (a component name nothing imports) or `<section.component>` (a member, which
// the parser reads as an element because it starts lowercase).
function isDynamicSite(node: ParserNode): boolean {
  if (node.kind === 'component') {
    return node.dynamicTag === true || componentAttr(node) !== undefined;
  }
  return node.kind === 'element' && /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(node.name);
}

// The attribute a wrapper component takes the component to render by (`<Dynamic component={Block} />`), when the tag is one.
function componentAttr(node: ParserNode): { readonly name: string; readonly value: string } | undefined {
  for (const name of COMPONENT_ATTRS) {
    const attr = node.props?.[name];
    if (attr?.type === 'expr') {
      return { name, value: attr.value };
    }
  }
  return undefined;
}

// What names the component a site renders: its own tag, or the wrapper's attribute.
function tagExpressionOf(node: ParserNode): string {
  if (node.kind === 'component' && node.dynamicTag !== true) {
    return componentAttr(node)?.value ?? node.name;
  }
  return node.name ?? '';
}

// A tag outside any loop: one copy, read in the frontmatter's scope.
function readLooseTag(reader: StaticReader, top: Scope, site: TagSite): DynamicTag | undefined {
  const expression = parseExpression(tagExpressionOf(site.node));
  if (expression === undefined) {
    return undefined;
  }
  reader.takeLookups();
  const value = reader.evaluate(expression, top, 0);
  const copy = copyOf(reader, top, site.node, value, []);
  return tagOf(site, componentsOf(value), [copy]);
}

/** One step between a loop's outermost code and the tag: a loop to go through, or declarations to bind. */
type Step =
  | { readonly kind: 'loop'; readonly list: ts.Expression; readonly callback: ts.ArrowFunction | ts.FunctionExpression }
  | { readonly kind: 'locals'; readonly statements: readonly ts.Statement[] };

function readLoopTag(reader: StaticReader, top: Scope, site: TagSite): DynamicTag | undefined {
  assert(site.loop !== undefined, 'readLoopTag: the tag is inside a loop');
  const loopSource = site.loop.node.source;
  if (loopSource === undefined) {
    return undefined;
  }
  const code = loopSource.startsWith('{') && loopSource.endsWith('}') ? loopSource.slice(1, -1) : loopSource;
  const syntax = parseTsx(`(${code})`);
  if (syntax === undefined) {
    return undefined;
  }
  const element = jsxTagsNamed(syntax, site.name)[site.loop.ordinal];
  if (element === undefined) {
    return undefined;
  }
  const steps = stepsTo(element);
  if (!steps.some((step) => step.kind === 'loop')) {
    return undefined;
  }
  const written = tagExpressionOf(site.node);
  const ownTag = element.tagName;
  const tagName: ts.Expression | undefined =
    written !== site.name ? parseExpression(written) : ts.isIdentifier(ownTag) || ts.isPropertyAccessExpression(ownTag) ? ownTag : undefined;
  if (tagName === undefined) {
    return undefined;
  }
  // What the tag can be at all: every loop's item unknown, so a lookup lists its entries.
  const anyItem = scopeWithUnknownItems(reader, top, steps);
  const candidates = componentsOf(reader.evaluate(tagName, anyItem, 0));
  reader.takeLookups();
  const copies: DynamicCopy[] = [];
  const read = readCopies(reader, steps, { scope: top, iterations: [] }, 0, (scope, iterations) => {
    reader.takeLookups();
    const value = reader.evaluate(tagName, scope, 0);
    copies.push(copyOf(reader, scope, site.node, value, iterations));
  });
  const known: readonly DynamicCopy[] | undefined = read ? copies : undefined;
  const merged = new Map<string, DynamicComponentRef>(candidates.map((ref) => [ref.file, ref]));
  for (const copy of known ?? []) {
    if (copy.outcome.kind === 'component' && !merged.has(copy.outcome.component.file)) {
      merged.set(copy.outcome.component.file, copy.outcome.component);
    }
  }
  return tagOf(site, [...merged.values()], known);
}

// The answer for a tag, or undefined when nothing about it is a component: an element tag stays as it is.
function tagOf(site: TagSite, candidates: readonly DynamicComponentRef[], copies: readonly DynamicCopy[] | undefined): DynamicTag | undefined {
  const anyComponent = candidates.length > 0 || (copies ?? []).some((copy) => copy.outcome.kind === 'component');
  // A copy whose item names a key for a lookup the reader could not follow still says what it asks for: worth a hint.
  const anyKeyed = (copies ?? []).some((copy) => copy.key !== undefined && copy.outcome.kind !== 'component');
  if (!anyComponent && !anyKeyed) {
    return undefined;
  }
  return { path: site.path, name: site.name, candidates, copies };
}

// Reads every pass of the loops in `steps`, depth first, calling `visit` with each pass's scope. False when a list cannot be read.
function readCopies(
  reader: StaticReader,
  steps: readonly Step[],
  at: { readonly scope: Scope; readonly iterations: readonly number[] },
  depth: number,
  visit: (scope: Scope, iterations: readonly number[]) => void,
): boolean {
  if (depth > LIMITS.treeDepthMax) {
    return false;
  }
  const step = steps[depth];
  if (step === undefined) {
    visit(at.scope, at.iterations);
    return true;
  }
  if (step.kind === 'locals') {
    const scope = childScope(at.scope);
    reader.bindStatements(step.statements, scope, new Set());
    return readCopies(reader, steps, { scope, iterations: at.iterations }, depth + 1, visit);
  }
  const list = reader.evaluate(step.list, at.scope, 0);
  const items = itemsOf(list);
  if (items === undefined) {
    return false;
  }
  for (const [index, item] of items.entries()) {
    const scope = childScope(at.scope);
    bindLoopParameters(reader, step.callback, scope, [item, valueThunk(dataValue(index, undefined)), valueThunk(list)]);
    if (!readCopies(reader, steps, { scope, iterations: [...at.iterations, index] }, depth + 1, visit)) {
      return false;
    }
  }
  return true;
}

function scopeWithUnknownItems(reader: StaticReader, top: Scope, steps: readonly Step[]): Scope {
  let scope = top;
  for (const step of steps) {
    scope = childScope(scope);
    if (step.kind === 'locals') {
      reader.bindStatements(step.statements, scope, new Set());
    } else {
      bindLoopParameters(reader, step.callback, scope, [valueThunk(unknown('external')), valueThunk(unknown('external')), valueThunk(unknown('external'))]);
    }
  }
  return scope;
}

function bindLoopParameters(
  reader: StaticReader,
  callback: ts.ArrowFunction | ts.FunctionExpression,
  scope: Scope,
  values: readonly (() => StaticValue)[],
): void {
  for (const [place, parameter] of callback.parameters.entries()) {
    const given = values[place] ?? valueThunk(UNDEFINED);
    const fallback = parameter.initializer;
    const value = fallback === undefined ? given : lazy(() => (isNullish(given()) ? reader.evaluate(fallback, scope, 0) : given()));
    reader.bindPattern(parameter.name, value, scope, new Set());
  }
}

// The loops and local declarations between the outermost code and `element`, outermost first.
function stepsTo(element: ts.Node): readonly Step[] {
  const steps: Step[] = [];
  let child: ts.Node = element;
  // Each step moves to the node's parent: the walk ends at the root, after at most the tree's depth.
  const ancestors: ts.Node[] = [];
  // The parser links each node to the one above it, up to the root: the chain is the tree's own depth.
  for (let at: ts.Node = element; !ts.isSourceFile(at); at = at.parent) {
    ancestors.push(at.parent);
  }
  for (const parent of ancestors) {
    if (ts.isBlock(parent)) {
      const before = parent.statements.filter(
        (statement) => statement.end <= child.pos && (ts.isVariableStatement(statement) || ts.isFunctionDeclaration(statement)),
      );
      if (before.length > 0) {
        steps.push({ kind: 'locals', statements: before });
      }
    }
    if ((ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) && child !== parent.body) {
      // A parameter's default, not the body: not a loop pass.
    } else if (ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) {
      const call = parent.parent;
      if (ts.isCallExpression(call) && call.arguments[0] === parent && ts.isPropertyAccessExpression(call.expression)) {
        const method = call.expression.name.text;
        if (method === 'map' || method === 'flatMap') {
          steps.push({ kind: 'loop', list: call.expression.expression, callback: parent });
        }
      }
    }
    child = parent;
  }
  return steps.reverse();
}

// Every JSX tag in `root` written with `name`, in document order.
function jsxTagsNamed(root: ts.Node, name: string): readonly (ts.JsxOpeningElement | ts.JsxSelfClosingElement)[] {
  const found: (ts.JsxOpeningElement | ts.JsxSelfClosingElement)[] = [];
  const stack: ts.Node[] = [root];
  // Each node is pushed once, by its parent: the walk ends with the tree's own size.
  while (stack.length > 0) {
    const node = stack.pop();
    assert(node !== undefined, 'jsxTagsNamed: a pending node exists');
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === name) {
      found.push(node);
    }
    const children: ts.Node[] = [];
    node.forEachChild((child) => {
      children.push(child);
    });
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      assert(child !== undefined, 'jsxTagsNamed: a child index is in range');
      stack.push(child);
    }
  }
  return found;
}

// One copy: what the tag's value says it is, the key its lookup used, and the props the tag passes.
function copyOf(reader: StaticReader, scope: Scope, node: ParserNode, value: StaticValue, iterations: readonly number[]): DynamicCopy {
  const lookups = reader.takeLookups();
  const key = lookups.find((lookup) => lookup.key !== undefined)?.key;
  const outcome = outcomeOf(value, lookups);
  const { props, propsOrigin } = propsOf(reader, scope, node);
  return { iterations, key, outcome, props, propsOrigin };
}

function outcomeOf(value: StaticValue, lookups: readonly LookupTrace[]): DynamicOutcome {
  const keyed = lookups.find((lookup) => lookup.key !== undefined);
  if (value.kind === 'component') {
    return { kind: 'component', component: value.ref };
  }
  const components = componentsOf(value);
  const only = components[0];
  if (value.kind === 'oneOf' && only !== undefined && components.length === 1 && value.options.every((option) => option.kind === 'component')) {
    return { kind: 'component', component: only };
  }
  if (keyed === undefined) {
    return isNullish(value) ? { kind: 'none', reason: 'unknown-item' } : { kind: 'unresolved', reason: 'unknown-item' };
  }
  const reason = keyed.tableRead ? 'missing-key' : 'unreadable-lookup';
  return isNullish(value)
    ? { kind: 'none', reason }
    : { kind: 'unresolved', reason: keyed.tableRead && value.kind !== 'unknown' ? 'missing-key' : 'unreadable-lookup' };
}

// The props a copy passes: each spread's fields and each attribute's value, later ones winning, as JSX reads them.
function propsOf(
  reader: StaticReader,
  scope: Scope,
  node: ParserNode,
): { readonly props: readonly DynamicProp[]; readonly propsOrigin: DataOrigin | undefined } {
  const attrs = node.props ?? {};
  const order = node.attrOrder ?? Object.keys(attrs);
  const props = new Map<string, DynamicProp>();
  let propsOrigin: DataOrigin | undefined;
  // A wrapper's own attribute names the component; it is not one of the props it passes.
  const wrapperAttr = node.kind === 'component' && node.dynamicTag !== true ? componentAttr(node)?.name : undefined;
  for (const name of order) {
    const attr: Attr | undefined = attrs[name];
    if (attr === undefined || name.includes(':') || name === 'slot' || name === wrapperAttr) {
      continue;
    }
    switch (attr.type) {
      case 'spread': {
        const expression = parseExpression(attr.value);
        const value = expression === undefined ? unknown('syntax') : reader.evaluate(expression, scope, 0);
        if (value.kind === 'data' && value.origin !== undefined) {
          propsOrigin = value.origin;
        }
        for (const [field, read] of spreadFields(value)) {
          const fieldValue = read();
          if (fieldValue.kind === 'data') {
            props.set(field, { name: field, value: fieldValue.value, origin: fieldValue.origin });
          }
        }
        break;
      }
      case 'expr': {
        const expression = parseExpression(attr.value);
        const value = expression === undefined ? unknown('syntax') : reader.evaluate(expression, scope, 0);
        if (value.kind === 'data') {
          props.set(name, { name, value: value.value, origin: value.origin });
        }
        break;
      }
      case 'string':
        props.set(name, { name, value: attr.value, origin: undefined });
        break;
      case 'bare':
        props.set(name, { name, value: true, origin: undefined });
        break;
      default: {
        const exhaustive: never = attr;
        return exhaustive;
      }
    }
  }
  reader.takeLookups();
  return { props: [...props.values()], propsOrigin };
}

function spreadFields(value: StaticValue): ReadonlyMap<string, () => StaticValue> {
  if (value.kind === 'record') {
    return value.fields;
  }
  if (value.kind === 'data') {
    const raw = value.value;
    const origin = value.origin;
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      return new Map(
        Object.keys(raw).map((key) => [
          key,
          valueThunk(
            dataValue(
              Object.hasOwn(raw, key) ? raw[key] : undefined,
              origin === undefined ? undefined : { file: origin.file, pointer: [...origin.pointer, key] },
            ),
          ),
        ]),
      );
    }
  }
  return new Map();
}

function parseTsx(code: string): ts.SourceFile | undefined {
  // Parser recursion is a resource failure caused by the page's own code: only that library call is caught.
  try {
    return ts.createSourceFile('loop.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  } catch (error: unknown) {
    if (error instanceof RangeError) {
      return undefined;
    }
    throw error;
  }
}

function parseExpression(code: string): ts.Expression | undefined {
  const syntax = parseTsx(`(${code})`);
  const statement = syntax?.statements[0];
  if (statement === undefined || !ts.isExpressionStatement(statement)) {
    return undefined;
  }
  return statement.expression;
}

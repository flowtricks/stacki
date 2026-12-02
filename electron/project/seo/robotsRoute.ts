// A robots.txt endpoint (`src/pages/robots.txt.ts`) the editor can edit in place. Most sites keep the file Astro's
// starters write: a `lines` array of plain strings, an `if (site)` block that adds the sitemap's address, and a
// Response that joins them. That shape is read here without running anything, so the editor knows exactly what
// the route serves and can change it by rewriting only the strings it owns. Any other code is the site's own: it
// is not recognised, and the editor shows the file read-only and never rewrites it.
//
// Recognised, and nothing else:
//   - imports (`import type ...`, or from "astro"), `export const prerender = <true|false>`;
//   - `export const GET = ({ site }) => {...}` (typed, async or not) or `export function GET({ site }) {...}`;
//   - its body: `const lines = [<string>...]`, then any number of `lines.push(<string>...)` and
//     `if (site) { lines.push(<string or site address>...) }`, then `return new Response(<body>, ...)`, where
//     <body> is `${lines.join("\n")}\n`, `lines.join("\n") + "\n"` or `lines.join("\n")`;
//   - a string is a quoted string or a template with no substitutions; a site address is a template whose only
//     substitutions are `new URL(<string>, site).href`.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { hasControlCharacter } from '../../../shared/properties/seo/seoValues';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { syntaxErrorsIn } from '../astroConfig/configAst';

/** What the route adds after its list: plain lines, or lines only when the site's address is known. */
export interface RouteSegment {
  readonly kind: 'static' | 'site';
  /** The statement that adds them: `lines.push(...)` or the whole `if (site) {...}`. */
  readonly statement: ts.Statement;
  readonly pushes: readonly ts.CallExpression[];
}

export interface RobotsRoute {
  readonly source: ts.SourceFile;
  /** The `lines` array: the part an edit rewrites. */
  readonly array: ts.ArrayLiteralExpression;
  readonly arrayLines: readonly string[];
  readonly segments: readonly RouteSegment[];
  /** The route ends the file with a line break (`${lines.join("\n")}\n`). */
  readonly trailing: boolean;
  /** 1-based line of the `lines` array, for opening the code there. */
  readonly line: number;
  /** What the handler calls the site's address (`site`), when it takes it. */
  readonly siteName: string | undefined;
}

const LINES = 'lines';
const STATEMENTS_MAX = 64;

type Value = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'site'; readonly parts: readonly string[] };

function plainString(node: ts.Expression): string | undefined {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined;
}

// A line of robots.txt: one line, no control characters, within the editor's limits.
function lineText(value: string): string | undefined {
  return value.length <= SEO_LIMITS.urlCharsMax && !hasControlCharacter(value) ? value : undefined;
}

// `new URL(<string>, site).href`: the one substitution a site line may hold. Answers the string.
function siteAddress(node: ts.Expression, site: string): string | undefined {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'href' || !ts.isNewExpression(node.expression)) {
    return undefined;
  }
  const made = node.expression;
  if (!ts.isIdentifier(made.expression) || made.expression.text !== 'URL') {
    return undefined;
  }
  const [path, base, ...rest] = made.arguments ?? [];
  if (path === undefined || base === undefined || rest.length > 0 || !ts.isIdentifier(base) || base.text !== site) {
    return undefined;
  }
  return plainString(path);
}

function pushedValue(node: ts.Expression, site: string | undefined): Value | undefined {
  const plain = plainString(node);
  if (plain !== undefined) {
    const line = lineText(plain);
    return line === undefined ? undefined : { kind: 'text', text: line };
  }
  if (site === undefined || !ts.isTemplateExpression(node) || node.templateSpans.length > 8) {
    return undefined;
  }
  const parts: string[] = [node.head.text];
  for (const span of node.templateSpans) {
    const path = siteAddress(span.expression, site);
    if (path === undefined) {
      return undefined;
    }
    parts.push(path, span.literal.text);
  }
  return parts.every((part) => lineText(part) !== undefined) ? { kind: 'site', parts } : undefined;
}

/** `lines.push(...)` as a statement, or undefined. */
function linesPush(statement: ts.Statement): ts.CallExpression | undefined {
  if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) {
    return undefined;
  }
  const call = statement.expression;
  const callee = call.expression;
  const pushes = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === LINES && callee.name.text === 'push';
  return pushes ? call : undefined;
}

function joined(node: ts.Expression): boolean {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) {
    return false;
  }
  const callee = node.expression;
  const [separator] = node.arguments;
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === LINES &&
    callee.name.text === 'join' &&
    separator !== undefined &&
    plainString(separator) === '\n'
  );
}

// The Response's text: answers whether it ends with a line break, or undefined for anything else.
function bodyTrailing(node: ts.Expression): boolean | undefined {
  if (joined(node)) {
    return false;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return joined(node.left) && plainString(node.right) === '\n' ? true : undefined;
  }
  if (ts.isTemplateExpression(node) && node.head.text === '' && node.templateSpans.length === 1) {
    const [span] = node.templateSpans;
    return span !== undefined && joined(span.expression) && span.literal.text === '\n' ? true : undefined;
  }
  return undefined;
}

function responseBody(statement: ts.Statement): ts.Expression | undefined {
  if (!ts.isReturnStatement(statement) || statement.expression === undefined || !ts.isNewExpression(statement.expression)) {
    return undefined;
  }
  const made = statement.expression;
  const [body, init, ...rest] = made.arguments ?? [];
  if (!ts.isIdentifier(made.expression) || made.expression.text !== 'Response' || rest.length > 0 || body === undefined) {
    return undefined;
  }
  // The options are headers only: plain data, nothing that runs.
  return init === undefined || ts.isObjectLiteralExpression(init) ? body : undefined;
}

interface Handler {
  readonly site: string | undefined;
  readonly body: ts.Block;
}

// `({ site })`, `({ site }: APIContext)`, or no parameter.
function siteParameter(parameters: ts.NodeArray<ts.ParameterDeclaration>): { readonly site: string | undefined } | undefined {
  if (parameters.length === 0) {
    return { site: undefined };
  }
  const [only] = parameters;
  if (parameters.length > 1 || only === undefined || only.initializer !== undefined || !ts.isObjectBindingPattern(only.name)) {
    return undefined;
  }
  const [element, ...more] = only.name.elements;
  if (element === undefined || more.length > 0 || element.dotDotDotToken !== undefined || element.initializer !== undefined || !ts.isIdentifier(element.name)) {
    return undefined;
  }
  const property = element.propertyName;
  const named = property === undefined ? element.name.text : ts.isIdentifier(property) ? property.text : undefined;
  return named === 'site' ? { site: element.name.text } : undefined;
}

function handlerOf(statement: ts.Statement): Handler | undefined | 'other' {
  const exported = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  if (ts.isFunctionDeclaration(statement) && exported && statement.name?.text === 'GET' && statement.body !== undefined) {
    const parameter = siteParameter(statement.parameters);
    return parameter === undefined ? 'other' : { site: parameter.site, body: statement.body };
  }
  if (!ts.isVariableStatement(statement) || !exported || (statement.declarationList.flags & ts.NodeFlags.Const) === 0) {
    return undefined;
  }
  const [declaration, ...more] = statement.declarationList.declarations;
  if (declaration === undefined || more.length > 0 || !ts.isIdentifier(declaration.name)) {
    return 'other';
  }
  const value = declaration.initializer;
  if (declaration.name.text === 'prerender') {
    return value !== undefined && (value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword) ? undefined : 'other';
  }
  if (declaration.name.text !== 'GET' || value === undefined || !(ts.isArrowFunction(value) || ts.isFunctionExpression(value)) || !ts.isBlock(value.body)) {
    return 'other';
  }
  const parameter = siteParameter(value.parameters);
  return parameter === undefined ? 'other' : { site: parameter.site, body: value.body };
}

function findHandler(source: ts.SourceFile): Handler | undefined {
  let handler: Handler | undefined;
  for (const statement of source.statements.slice(0, STATEMENTS_MAX + 1)) {
    if (ts.isImportDeclaration(statement)) {
      const from = ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : '';
      // A type import runs nothing; Astro's own module is the only other one allowed.
      if (statement.importClause?.isTypeOnly !== true && from !== 'astro') {
        return undefined;
      }
      continue;
    }
    const found = handlerOf(statement);
    if (found === 'other' || (found === undefined && !ts.isVariableStatement(statement))) {
      return undefined;
    }
    if (found !== undefined) {
      if (handler !== undefined) {
        return undefined;
      }
      handler = found;
    }
  }
  return source.statements.length > STATEMENTS_MAX ? undefined : handler;
}

function linesArray(statement: ts.Statement): ts.ArrayLiteralExpression | undefined {
  if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) === 0) {
    return undefined;
  }
  const [declaration, ...more] = statement.declarationList.declarations;
  if (declaration === undefined || more.length > 0 || !ts.isIdentifier(declaration.name) || declaration.name.text !== LINES) {
    return undefined;
  }
  const value = declaration.initializer;
  return value !== undefined && ts.isArrayLiteralExpression(value) && declaration.type === undefined ? value : undefined;
}

// `if (site) { lines.push(...)... }` with no else.
function siteBlock(statement: ts.Statement, site: string | undefined): readonly ts.CallExpression[] | undefined {
  if (site === undefined || !ts.isIfStatement(statement) || statement.elseStatement !== undefined) {
    return undefined;
  }
  if (!ts.isIdentifier(statement.expression) || statement.expression.text !== site || !ts.isBlock(statement.thenStatement)) {
    return undefined;
  }
  const pushes = statement.thenStatement.statements.map(linesPush);
  return pushes.length > 0 && pushes.every((push) => push !== undefined) ? pushes.filter((push) => push !== undefined) : undefined;
}

function sourceOf(text: string): ts.SourceFile {
  return ts.createSourceFile('robots.txt.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** The route, when its code is the recognised shape; undefined for anything else. */
export function readRobotsRoute(text: string): RobotsRoute | undefined {
  if (text.length > SEO_LIMITS.fileCharsMax) {
    return undefined;
  }
  const source = sourceOf(text);
  const handler = findHandler(source);
  if (handler === undefined) {
    return undefined;
  }
  const [first, ...rest] = handler.body.statements;
  const last = rest.at(-1);
  const array = first === undefined ? undefined : linesArray(first);
  const body = last === undefined ? undefined : responseBody(last);
  const trailing = body === undefined ? undefined : bodyTrailing(body);
  if (array === undefined || trailing === undefined || rest.length > STATEMENTS_MAX || array.elements.length > SEO_LIMITS.robotsLinesMax) {
    return undefined;
  }
  const arrayLines: string[] = [];
  for (const element of array.elements) {
    const value = pushedValue(element, undefined);
    if (value?.kind !== 'text') {
      return undefined;
    }
    arrayLines.push(value.text);
  }
  const segments: RouteSegment[] = [];
  for (const statement of rest.slice(0, -1)) {
    const push = linesPush(statement);
    const block = push === undefined ? siteBlock(statement, handler.site) : undefined;
    if (push !== undefined) {
      segments.push({ kind: 'static', statement, pushes: [push] });
    } else if (block !== undefined) {
      segments.push({ kind: 'site', statement, pushes: block });
    } else {
      return undefined;
    }
  }
  for (const segment of segments) {
    const name = segment.kind === 'site' ? handler.site : undefined;
    const values = segment.pushes.flatMap((push) => push.arguments.map((argument) => pushedValue(argument, name)));
    if (values.some((value) => value === undefined) || values.length > SEO_LIMITS.robotsLinesMax) {
      return undefined;
    }
  }
  const line = source.getLineAndCharacterOfPosition(array.getStart(source)).line + 1;
  return { source, array, arrayLines, segments, trailing, line, siteName: handler.site };
}

// The parts alternate text and path (text first and last): each path is made an address against the site, as `new URL(path, site)` does.
function resolved(parts: readonly string[], site: string): string {
  assert(parts.length % 2 === 1, 'A site line alternates text and addresses');
  return parts.map((part, index) => (index % 2 === 0 ? part : new URL(part, site).href)).join('');
}

/** Each segment's lines as the route serves them for `site` (a site segment adds none without one). */
export function routeSegmentLines(route: RobotsRoute, site: string | undefined): readonly (readonly string[])[] {
  const name = route.siteName;
  return route.segments.map((segment) => {
    if (segment.kind === 'site' && site === undefined) {
      return [];
    }
    return segment.pushes.flatMap((push) =>
      push.arguments.map((argument) => {
        const value = pushedValue(argument, segment.kind === 'site' ? name : undefined);
        assert(value !== undefined, 'A recognised route reads the same way twice');
        return value.kind === 'text' ? value.text : resolved(value.parts, site ?? '');
      }),
    );
  });
}

/** Exactly what the route serves when the site's address is `site` (undefined: none is set). */
export function routeOutput(route: RobotsRoute, site: string | undefined): string {
  const lines = [...route.arrayLines, ...routeSegmentLines(route, site).flat()];
  assert(lines.length <= SEO_LIMITS.robotsLinesMax * 2, 'A route serves a bounded file');
  return `${lines.join('\n')}${route.trailing ? '\n' : ''}`;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

type Quote = '"' | "'" | '`';

function quoteOf(array: ts.ArrayLiteralExpression, source: ts.SourceFile): Quote {
  const first = array.elements[0];
  const mark = first === undefined ? '"' : first.getText(source).charAt(0);
  return mark === "'" || mark === '`' ? mark : '"';
}

/** `value` as a string literal in `quote`, escaped so it reads back as exactly `value`. */
export function quoted(value: string, quote: Quote): string {
  if (quote === '`') {
    return `\`${value.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${')}\``;
  }
  const json = JSON.stringify(value);
  if (quote === '"') {
    return json;
  }
  return `'${json.slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
}

// Which old elements each new line keeps (-1 for a new one): the same start and end are kept, and the middle
// is matched by the longest common subsequence when it is small enough, else replaced.
function matched(old: readonly string[], next: readonly string[]): readonly number[] {
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) {
    start += 1;
  }
  let end = 0;
  while (end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]) {
    end += 1;
  }
  const oldMiddle = old.slice(start, old.length - end);
  const nextMiddle = next.slice(start, next.length - end);
  const keep: number[] = next.map((_line, index) => (index < start ? index : -1));
  for (let index = 0; index < end; index += 1) {
    keep[next.length - 1 - index] = old.length - 1 - index;
  }
  if (oldMiddle.length * nextMiddle.length > 1_000_000) {
    return keep;
  }
  const width = nextMiddle.length + 1;
  const table = new Uint32Array((oldMiddle.length + 1) * width);
  for (let i = oldMiddle.length - 1; i >= 0; i -= 1) {
    for (let j = nextMiddle.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        oldMiddle[i] === nextMiddle[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  let i = 0;
  let j = 0;
  while (i < oldMiddle.length && j < nextMiddle.length) {
    if (oldMiddle[i] === nextMiddle[j]) {
      keep[start + j] = start + i;
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return keep;
}

/** The array's new source text: kept elements as they were written, new ones in the array's own style. */
function rewrittenArray(route: RobotsRoute, next: readonly string[]): string {
  const { array, source } = route;
  const text = source.text;
  const quote = quoteOf(array, source);
  const elements = array.elements;
  const open = array.getStart(source) + 1;
  const close = array.getEnd() - 1;
  assert(text.charAt(open - 1) === '[', 'An array starts with its bracket');
  assert(text.charAt(close) === ']', 'An array ends with its bracket');
  const inner = text.slice(open, close);
  const multiline = inner.includes('\n');
  const lastElement = elements.at(-1);
  // What follows the last element (its comma, comments, the closing line's indentation), kept as written.
  const lastEnd = lastElement === undefined ? open : lastElement.getEnd();
  const afterLast = text.slice(lastEnd, close).replace(/^\s*,/, '');
  const firstElement = elements[0];
  const indent = multiline
    ? firstElement !== undefined
      ? (/\n([ \t]*)[^\n]*$/.exec(text.slice(0, firstElement.getStart(source)))?.[1] ?? '  ')
      : `${/\n([ \t]*)[^\n]*$/.exec(text.slice(0, open))?.[1] ?? ''}  `
    : '';
  const keep = matched(route.arrayLines, next);
  const items = next.map((line, index) => {
    const kept = keep[index] ?? -1;
    const element = kept >= 0 ? elements[kept] : undefined;
    if (element !== undefined) {
      assert(route.arrayLines[kept] === line, 'A kept element says the line it stands for');
      const full = element.getFullText(source);
      // A kept element brings its own comments; its line break is made again where it now stands.
      return multiline ? `\n${indent}${full.replace(/^\s*\n[ \t]*/, '').trimStart()}` : index === 0 ? full.trimStart() : ` ${full.trimStart()}`;
    }
    return multiline ? `\n${indent}${quoted(line, quote)}` : `${index === 0 ? '' : ' '}${quoted(line, quote)}`;
  });
  if (!multiline) {
    return `[${items.join(',')}${afterLast.trimEnd()}]`;
  }
  const trailingComma = elements.hasTrailingComma || elements.length === 0;
  const closing = afterLast.includes('\n') ? afterLast : `\n${/\n([ \t]*)[^\n]*$/.exec(text.slice(0, open))?.[1] ?? ''}`;
  return `[${items.join(',')}${items.length > 0 && trailingComma ? ',' : ''}${closing}]`;
}

/** The route's text with its `lines` array holding exactly `next`. */
export function withArrayLines(route: RobotsRoute, next: readonly string[]): string {
  assert(next.length <= SEO_LIMITS.robotsLinesMax, 'A rewritten list stays within the line limit');
  const text = route.source.text;
  return text.slice(0, route.array.getStart(route.source)) + rewrittenArray(route, next) + text.slice(route.array.getEnd());
}

/** The route's text without one statement (and the blank line it leaves), for a sitemap block taken out. */
export function withoutStatement(route: RobotsRoute, statement: ts.Statement): string {
  const text = route.source.text;
  const start = statement.getFullStart();
  const end = statement.getEnd();
  const before = text.slice(0, start).replace(/\n[ \t]*\n[ \t]*$/, '\n');
  return before.replace(/[ \t]*$/, '') + text.slice(end);
}

/** The route's text with a site address's path replaced, its quotes kept. */
export function withSitePath(route: RobotsRoute, path: ts.Expression, value: string): string {
  const text = route.source.text;
  const mark = path.getText(route.source).charAt(0);
  const quote: Quote = mark === "'" || mark === '`' ? mark : '"';
  return text.slice(0, path.getStart(route.source)) + quoted(value, quote) + text.slice(path.getEnd());
}

/** The path literal of `new URL(<path>, site)` in a site segment's argument, when it holds exactly one. */
export function sitePathOf(argument: ts.Expression): ts.Expression | undefined {
  if (!ts.isTemplateExpression(argument) || argument.templateSpans.length !== 1) {
    return undefined;
  }
  const [span] = argument.templateSpans;
  const address = span?.expression;
  if (address === undefined || !ts.isPropertyAccessExpression(address) || !ts.isNewExpression(address.expression)) {
    return undefined;
  }
  return address.expression.arguments?.[0];
}

/** Whether `text` is still the recognised shape, without syntax errors, and serves exactly `expected`. */
export function servesExactly(text: string, site: string | undefined, expected: string): boolean {
  if (syntaxErrorsIn(text, 'robots.txt.ts')) {
    return false;
  }
  const route = readRobotsRoute(text);
  return route !== undefined && routeOutput(route, site) === expected;
}

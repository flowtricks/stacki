// The Frontmatter manager's read of one page: its imports, its top-level variables, its statements in order and
// where each name is used. One pass of the Lezer parser over the frontmatter and one walk of the page's own tree
// (readFile, shared with the variable rename), cached by the page's text and model, so a panel that redraws does
// not read the page again. Nothing here runs the page's code.
import { parser } from '@lezer/javascript';
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../../core/assert';
import { bindingScope, readModuleScope, type JsAnalysis } from '../jsScope';
import { readFile, type FileCode, type FileRead } from '../variableRename';
import { clauseAfter, maskImportAttributes } from './importAttributes';
import { importGroupOf } from './importGroup';
import { FRONTMATTER_MANAGER_LIMITS } from './managerLimits';
import { readStaticValue } from './staticValue';
import type { FrontmatterInventory, ImportBinding, ManagedImport, ManagedVariable, Span, TopStatement, Usage, VariableValue } from './managerTypes';

const frontmatterParser = parser.configure({ dialect: 'ts' });
const FUNCTION_NODES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration', 'ClassDeclaration', 'ClassExpression']);
const COMMENT_NODES = new Set(['LineComment', 'BlockComment']);

/** The frontmatter's code between its fences, in file offsets, or undefined when the page has none the manager reads. */
export function frontmatterSpan(file: FileCode): Span | undefined {
  if (!file.model.hadFrontmatter || file.model.format !== undefined) {
    return undefined; // Markdown's frontmatter is YAML: data, not code.
  }
  const fence = '---';
  const open = file.source.indexOf(fence);
  const close = file.source.lastIndexOf(fence, file.model.bodyStart ?? file.source.length);
  assert(open >= 0, 'A page with frontmatter has its opening fence');
  assert(close > open, 'A page with frontmatter has its closing fence');
  return { from: open + fence.length, to: close };
}

/**
 * The file with every import attribute clause masked (importAttributes.ts): what the scope readers are given, so a
 * page that imports JSON with `with { type: "json" }` reads as the valid code it is. Same length, same offsets.
 */
export function maskedFile(file: FileCode): FileCode {
  const span = frontmatterSpan(file);
  if (span === undefined) {
    return file;
  }
  const masked = maskImportAttributes(file.source.slice(span.from, span.to));
  if (masked.clauses.length === 0) {
    return file;
  }
  return { source: file.source.slice(0, span.from) + masked.text + file.source.slice(span.to), model: file.model };
}

const EMPTY: FrontmatterInventory = {
  frontmatter: undefined,
  valid: true,
  imports: [],
  variables: [],
  statements: [],
  importsOmitted: 0,
  variablesOmitted: 0,
  usages: new Map(),
  usageCounts: new Map(),
  codeTags: new Set(),
};

let cached: { readonly file: FileCode; readonly inventory: FrontmatterInventory } | undefined;

/** The page's inventory, read once per text and model. */
export function readInventory(file: FileCode): FrontmatterInventory {
  if (cached !== undefined && cached.file.source === file.source && cached.file.model === file.model) {
    return cached.inventory;
  }
  const inventory = readUncached(file);
  cached = { file, inventory };
  return inventory;
}

function readUncached(file: FileCode): FrontmatterInventory {
  const span = frontmatterSpan(file);
  if (span === undefined) {
    return EMPTY;
  }
  const text = file.source.slice(span.from, span.to);
  if (text.length > FRONTMATTER_MANAGER_LIMITS.frontmatterCharsMax) {
    return { ...EMPTY, frontmatter: span, valid: false };
  }
  const masked = maskImportAttributes(text);
  const analysis = readModuleScope(masked.text);
  const read = readFile(maskedFile(file));
  const context: StatementContext = { text: masked.text, original: text, offset: span.from, clauses: masked.clauses, analysis, read };
  const top = frontmatterParser.parse(masked.text).topNode;
  const statements = readStatements(top, context);
  const imports: ManagedImport[] = [];
  const variables: ManagedVariable[] = [];
  let importsSeen = 0;
  let variablesSeen = 0;
  for (const statement of statements) {
    if (statement.node.name === 'ImportDeclaration') {
      importsSeen += 1;
      if (imports.length < FRONTMATTER_MANAGER_LIMITS.importsMax) {
        imports.push(readImport(statement.node, { ...statement.span, order: imports.length }, context));
      }
    }
    const declaration = declarationOf(statement.node);
    if (declaration !== undefined) {
      for (const variable of readVariables(declaration, statement.span, context)) {
        variablesSeen += 1;
        if (variables.length < FRONTMATTER_MANAGER_LIMITS.variablesMax) {
          variables.push(variable);
        }
      }
    }
  }
  const usages = readUsages(file, read, span);
  return {
    frontmatter: span,
    valid: analysis.valid,
    imports,
    variables,
    statements: statements.map((statement) => statement.top),
    importsOmitted: importsSeen - imports.length,
    variablesOmitted: variablesSeen - variables.length,
    usages: usages.listed,
    usageCounts: usages.counts,
    codeTags: read.codeTags,
  };
}

interface StatementContext {
  /** The frontmatter with attribute clauses masked, which the parser read. */
  readonly text: string;
  /** The frontmatter as written. */
  readonly original: string;
  readonly offset: number;
  readonly clauses: readonly Span[];
  readonly analysis: JsAnalysis;
  readonly read: FileRead;
}

interface ReadStatement {
  readonly node: SyntaxNode;
  /** The statement with the comment directly above it, in file offsets. */
  readonly span: Span;
  readonly top: TopStatement;
}

// The top level in order. A comment directly above a statement (no blank line) belongs to it and moves with it.
function readStatements(top: SyntaxNode, context: StatementContext): readonly ReadStatement[] {
  const statements: ReadStatement[] = [];
  const functions = functionRanges(top);
  let comment: Span | undefined;
  for (let node = top.firstChild; node !== null; node = node.nextSibling) {
    if (COMMENT_NODES.has(node.name)) {
      comment =
        comment !== undefined && directlyAbove(context.text, comment.to, node.from) ? { from: comment.from, to: node.to } : { from: node.from, to: node.to };
      continue;
    }
    if (node.from === node.to) {
      continue; // Broken code can leave a node that holds nothing.
    }
    const from = comment !== undefined && directlyAbove(context.text, comment.to, node.from) ? comment.from : node.from;
    comment = undefined;
    const span = { from: from + context.offset, to: node.to + context.offset };
    statements.push({ node, span, top: topStatement(node, span, { context, functions }) });
  }
  return statements;
}

function directlyAbove(text: string, end: number, start: number): boolean {
  const between = text.slice(end, start);
  return between.trim() === '' && (between.match(/\n/g) ?? []).length <= 1;
}

function functionRanges(top: SyntaxNode): readonly Span[] {
  const ranges: Span[] = [];
  top.cursor().iterate((node) => {
    if (FUNCTION_NODES.has(node.name)) {
      ranges.push({ from: node.from, to: node.to });
      return false; // What is inside a function runs when it is called, whatever else is inside it.
    }
    return true;
  });
  return ranges;
}

function topStatement(node: SyntaxNode, span: Span, reading: { readonly context: StatementContext; readonly functions: readonly Span[] }): TopStatement {
  const { context, functions } = reading;
  const { analysis } = context;
  const local = { from: node.from, to: node.to };
  const declares = analysis.definitions
    .filter((definition) => definition.scope === analysis.root && definition.from >= local.from && definition.to <= local.to)
    .map((definition) => definition.name);
  const reads = new Set<string>();
  for (const reference of analysis.references) {
    if (reference.from < local.from || reference.to > local.to) {
      continue;
    }
    if (functions.some((range) => range.from <= reference.from && reference.to <= range.to)) {
      continue;
    }
    if (bindingScope(reference.scope, reference.name) === analysis.root) {
      reads.add(reference.name);
    }
  }
  return { kind: statementKind(node), span, declares, reads: [...reads] };
}

function statementKind(node: SyntaxNode): TopStatement['kind'] {
  if (node.name === 'ImportDeclaration') {
    return 'import';
  }
  if (declarationOf(node) !== undefined) {
    return 'declaration';
  }
  // A function declaration is hoisted; a class is not, so it orders like any other statement.
  if (node.name === 'FunctionDeclaration') {
    return 'function';
  }
  return 'other';
}

function declarationOf(node: SyntaxNode): SyntaxNode | undefined {
  if (node.name === 'VariableDeclaration') {
    return node;
  }
  if (node.name === 'ExportDeclaration') {
    const inner = node.getChild('VariableDeclaration');
    return inner ?? undefined;
  }
  return undefined;
}

// --- Imports -------------------------------------------------------------------------------

function readImport(node: SyntaxNode, at: Span & { readonly order: number }, context: StatementContext): ManagedImport {
  const { text, offset } = context;
  const bindings: ImportBinding[] = [];
  let typeOnly = false;
  let specNode: SyntaxNode | undefined;
  let namespace = false;
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    switch (child.name) {
      case 'type':
        typeOnly = true;
        break;
      case 'Star':
        namespace = true;
        break;
      case 'VariableDefinition':
        bindings.push({ local: text.slice(child.from, child.to), kind: namespace ? 'namespace' : 'default', imported: namespace ? '*' : 'default', typeOnly });
        break;
      case 'ImportGroup':
        bindings.push(...groupBindings(child, { text, typeOnly }));
        break;
      case 'String':
        specNode = child;
        break;
      default:
        break;
    }
  }
  const specText = specNode === undefined ? '""' : text.slice(specNode.from, specNode.to);
  const quote = specText.charAt(0) === "'" ? "'" : '"';
  const spec = specText.slice(1, -1);
  const specEnd = specNode?.to ?? node.to;
  const clause = clauseAfter(context.clauses, text, specEnd);
  const drawn = bindings.some((binding) => context.read.tags.has(binding.local));
  return {
    order: at.order,
    group: importGroupOf(spec, { drawnAsTag: drawn }),
    spec,
    specSpan: { from: (specNode?.from ?? node.to) + offset, to: specEnd + offset },
    quote,
    bindings,
    typeOnly,
    attributes: clause === undefined ? undefined : context.original.slice(clause.from, clause.to).trim(),
    statement: { from: at.from, to: at.to },
    text: context.original.slice(at.from - offset, at.to - offset),
  };
}

function groupBindings(group: SyntaxNode, reading: { readonly text: string; readonly typeOnly: boolean }): readonly ImportBinding[] {
  const { text, typeOnly } = reading;
  const bindings: ImportBinding[] = [];
  let imported: string | undefined;
  let memberType = false;
  for (let child = group.firstChild; child !== null; child = child.nextSibling) {
    const word = text.slice(child.from, child.to);
    switch (child.name) {
      case 'type':
        memberType = true;
        break;
      case 'VariableName':
      case 'String':
        imported = child.name === 'String' ? word.slice(1, -1) : word;
        break;
      case 'VariableDefinition':
        bindings.push({ local: word, kind: 'named', imported: imported ?? word, typeOnly: typeOnly || memberType });
        imported = undefined;
        memberType = false;
        break;
      default:
        break;
    }
  }
  return bindings;
}

// --- Variables -----------------------------------------------------------------------------

function readVariables(declaration: SyntaxNode, statement: Span, context: StatementContext): readonly ManagedVariable[] {
  const keywordNode = declaration.firstChild;
  const keyword = keywordNode === null ? 'const' : context.text.slice(keywordNode.from, keywordNode.to);
  assert(keyword === 'const' || keyword === 'let' || keyword === 'var', 'A declaration opens with its keyword');
  const declarators = declaratorsOf(declaration);
  const shared = declarators.length > 1;
  return declarators.map((declarator) => {
    const name = context.text.slice(declarator.target.from, declarator.target.to);
    const value = valueOf(declarator, { context, shared });
    return {
      name,
      keyword,
      statement,
      text: context.original.slice(statement.from - context.offset, statement.to - context.offset),
      valueSpan: declarator.value === undefined ? undefined : { from: declarator.value.from + context.offset, to: declarator.value.to + context.offset },
      value,
      shared,
    };
  });
}

interface Declarator {
  readonly target: SyntaxNode;
  readonly value: SyntaxNode | undefined;
}

function declaratorsOf(declaration: SyntaxNode): readonly Declarator[] {
  const declarators: Declarator[] = [];
  let target: SyntaxNode | undefined;
  let afterEquals = false;
  for (let child = declaration.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === 'VariableDefinition' || child.name === 'ObjectPattern' || child.name === 'ArrayPattern') {
      target = child;
      afterEquals = false;
      declarators.push({ target, value: undefined });
    } else if (child.name === 'Equals') {
      afterEquals = true;
    } else if (afterEquals && target !== undefined && child.name !== ',' && child.name !== ';') {
      declarators[declarators.length - 1] = { target, value: child };
      afterEquals = false;
    }
  }
  return declarators;
}

function valueOf(declarator: Declarator, reading: { readonly context: StatementContext; readonly shared: boolean }): VariableValue {
  if (declarator.target.name !== 'VariableDefinition') {
    return { kind: 'code', reason: 'destructured' };
  }
  if (reading.shared) {
    return { kind: 'code', reason: 'shared' };
  }
  if (declarator.value === undefined) {
    return { kind: 'code', reason: 'none' };
  }
  const read = readStaticValue(asserted(declarator.value), { source: reading.context.text, offset: reading.context.offset });
  return read.ok ? { kind: 'data', value: read.value } : { kind: 'code', reason: read.reason };
}

// `[…] as const` and `[…] satisfies T` are the data on their left: the type after it stays as written.
function asserted(value: SyntaxNode): SyntaxNode {
  if (value.name !== 'BinaryExpression') {
    return value;
  }
  const operator = value.firstChild?.nextSibling;
  if (operator !== null && operator !== undefined && (operator.name === 'as' || operator.name === 'satisfies')) {
    return value.firstChild ?? value;
  }
  return value;
}

// --- Usages --------------------------------------------------------------------------------

function readUsages(
  file: FileCode,
  read: FileRead,
  span: Span,
): { readonly listed: ReadonlyMap<string, readonly Usage[]>; readonly counts: ReadonlyMap<string, number> } {
  const lines = lineStarts(file.source);
  const listed = new Map<string, Usage[]>();
  const counts = new Map<string, number>();
  const add = (usage: Usage): void => {
    counts.set(usage.name, (counts.get(usage.name) ?? 0) + 1);
    const list = listed.get(usage.name) ?? [];
    if (list.length < FRONTMATTER_MANAGER_LIMITS.usagesListedMax) {
      list.push(usage);
      listed.set(usage.name, list);
    }
  };
  for (const use of read.uses) {
    const line = lineOf(lines, use.from);
    add({
      name: use.name,
      span: { from: use.from, to: use.to },
      line,
      place: use.from < span.to ? 'frontmatter' : 'template',
      form: 'read',
      nodeId: undefined,
      excerpt: excerptAt(file.source, lines, line),
    });
  }
  // A component is counted once per instance: its close tag is the same use as its open tag.
  const opened = new Set<string>();
  for (const site of read.tagSites) {
    const key = `${site.name}\u0000${site.nodeId}`;
    if (opened.has(key)) {
      continue;
    }
    opened.add(key);
    const line = lineOf(lines, site.from);
    add({
      name: site.name,
      span: { from: site.from, to: site.to },
      line,
      place: 'template',
      form: 'tag',
      nodeId: site.nodeId,
      excerpt: excerptAt(file.source, lines, line),
    });
  }
  return { listed, counts };
}

function lineStarts(source: string): readonly number[] {
  const starts = [0];
  for (let at = source.indexOf('\n'); at !== -1; at = source.indexOf('\n', at + 1)) {
    starts.push(at + 1);
  }
  return starts;
}

/** The 1-based line holding `offset`. */
function lineOf(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  // Binary search: each pass halves the range, so the line count bounds the loop logarithmically.
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((starts[middle] ?? 0) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  assert(low >= 0, 'A line index is never negative');
  return low + 1;
}

function excerptAt(source: string, starts: readonly number[], line: number): string {
  const from = starts[line - 1] ?? 0;
  const next = starts[line];
  const text = source.slice(from, next === undefined ? source.length : next - 1).trim();
  const max = FRONTMATTER_MANAGER_LIMITS.usageExcerptCharsMax;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

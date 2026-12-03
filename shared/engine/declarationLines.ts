// Where a module declares a name another file imports from it, as the lines to reveal: the Frontmatter panel's
// `{ getServices }  @/utils/content.ts` row opens content.ts on `export async function getServices()…`, its doc
// comment included, rather than at the top. The module's text crosses a boundary (it is read from disk), so its size
// and line count are bounded before it is parsed, and every answer it cannot give is `undefined`: the caller then
// opens the file at the top, quietly. A name re-exported from another module (`export { x } from './x'`, a barrel)
// is not followed: that would mean reading more files, and the opened file is still the right one.
//
// Lezer parses, for the reasons it does in jsScope.ts: it is already in the renderer for the code editors and in
// Studio, it reads TypeScript and JSX, and it never throws. The TypeScript compiler lives in the main process only.
import { parser } from '@lezer/javascript';
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../core/assert';

export const DECLARATION_LINES_LIMITS = {
  /** A module longer than this is opened at the top, not parsed. */
  sourceCharsMax: 1_000_000,
  /** A module with more lines than this is opened at the top, not parsed. */
  linesMax: 20_000,
  /** The longest name looked for; an identifier this long is not one a person wrote. */
  nameCharsMax: 256,
  /** Comments walked upward from a declaration, so a file of comments ends the walk. */
  leadingCommentsMax: 64,
  /** Top-level statements read; past it the rest of the module is not looked at. */
  statementsMax: 20_000,
  /** Names one export list or one destructuring pattern is read for. */
  namesPerStatementMax: 1_000,
} as const;

/** The lines a declaration spans, 1-based and inclusive, its leading comment included. */
export interface DeclarationLines {
  readonly line: number;
  readonly lineLast: number;
}

/** The name an import asks a module for: `default` for a default import, the exported name for `{ a as b }`. */
export type ImportedName = { readonly kind: 'default' } | { readonly kind: 'named'; readonly name: string };

const tsParser = parser.configure({ dialect: 'ts' });
const tsxParser = parser.configure({ dialect: 'ts jsx' });

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * The lines of the declaration `module` (a file's text at `path`) exports as `wanted`, or undefined when it cannot be
 * told: the name is not declared there, it comes from another module, the text is empty or too large, or the input
 * is not a name at all.
 */
export function declarationLines(module: { readonly text: unknown; readonly path: unknown }, wanted: ImportedName): DeclarationLines | undefined {
  const { text, path } = module;
  if (typeof text !== 'string' || typeof path !== 'string') {
    return undefined;
  }
  if (wanted.kind === 'named' && !validName(wanted.name)) {
    return undefined;
  }
  if (text.length === 0 || text.length > DECLARATION_LINES_LIMITS.sourceCharsMax) {
    return undefined;
  }
  if (lineCount(text) > DECLARATION_LINES_LIMITS.linesMax) {
    return undefined;
  }
  const jsx = /\.[jt]sx$/i.test(path);
  const top = (jsx ? tsxParser : tsParser).parse(text).topNode;
  const statement = exportedStatement(readModule(top, text), wanted);
  if (statement === undefined) {
    return undefined;
  }
  const from = leadingCommentStart(statement, text);
  const lines = lineSpan(text, from, statement.to);
  assert(lines.lineLast <= DECLARATION_LINES_LIMITS.linesMax, 'declarationLines: a declaration ends inside the bounded text');
  return lines;
}

/**
 * The name to look for when an import row opens its module: its first default or named binding, by the name the
 * module exports (`a` in `{ a as b }`). A namespace import (`* as icons`) or a side-effect import names no one
 * declaration, so the module opens at the top.
 */
export function importedNameOf(bindings: readonly { readonly kind: 'default' | 'namespace' | 'named'; readonly imported: string }[]): ImportedName | undefined {
  const first = bindings.find((binding) => binding.kind !== 'namespace');
  if (first === undefined) {
    return undefined;
  }
  if (first.kind === 'default' || first.imported === 'default') {
    return { kind: 'default' };
  }
  assert(first.kind === 'named', 'importedNameOf: a binding that is not a namespace is default or named');
  return { kind: 'named', name: first.imported };
}

/** The 1-based lines `text` holds from offset `from` to offset `to`; a line break at the end is not a line more. */
export function lineSpan(text: string, from: number, to: number): DeclarationLines {
  assert(Number.isSafeInteger(from), 'lineSpan: an offset is a whole number');
  assert(Number.isSafeInteger(to), 'lineSpan: an offset is a whole number');
  assert(from >= 0, 'lineSpan: a span starts inside the text');
  assert(from <= to, 'lineSpan: a span ends on or after its start');
  assert(to <= text.length, 'lineSpan: a span ends inside the text');
  const line = lineCount(text.slice(0, from));
  const end = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const lineLast = line + lineCount(text.slice(from, end)) - 1;
  assert(lineLast >= line, 'lineSpan: the last line is not before the first');
  return { line, lineLast };
}

/** The `local as exported` pairs of an export list's text, `{ a, b as c, type T }`; a quoted name is kept unquoted. */
export function exportPairs(group: string): readonly { readonly local: string; readonly exported: string }[] {
  const inner = group.replace(/^\s*\{/, '').replace(/\}\s*$/, '');
  const pairs: { readonly local: string; readonly exported: string }[] = [];
  for (const item of inner.split(',').slice(0, DECLARATION_LINES_LIMITS.namesPerStatementMax)) {
    const match = /^\s*(?:type\s+)?([\w$]+|"[^"]*"|'[^']*')(?:\s+as\s+([\w$]+|"[^"]*"|'[^']*'))?\s*$/.exec(item);
    if (match !== null) {
      const local = unquote(match[1] ?? '');
      pairs.push({ local, exported: unquote(match[2] ?? local) });
    }
  }
  assert(pairs.length <= DECLARATION_LINES_LIMITS.namesPerStatementMax, 'exportPairs: an export list is read up to its bound');
  return pairs;
}

/** Whether `name` could be an exported identifier. */
function validName(name: unknown): boolean {
  if (typeof name !== 'string') {
    return false;
  }
  if (name.length > DECLARATION_LINES_LIMITS.nameCharsMax) {
    return false;
  }
  return IDENTIFIER.test(name);
}

/** Lines in `text`: one more than its line breaks. */
function lineCount(text: string): number {
  let breaks = 0;
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
    breaks += 1;
  }
  return breaks + 1;
}

function unquote(name: string): string {
  return /^["'].*["']$/.test(name) ? name.slice(1, -1) : name;
}

/** What one module declares and exports, read from its top-level statements once. */
interface ModuleShape {
  /** Every top-level name, exported or not, and the statement that declares it (the first, when merged). */
  readonly declared: ReadonlyMap<string, SyntaxNode>;
  /** Exported names (`default` too) and what each is: a statement, a local name, or a name from another module. */
  readonly exported: ReadonlyMap<string, Export>;
}

type Export = { readonly kind: 'statement'; readonly node: SyntaxNode } | { readonly kind: 'local'; readonly name: string } | { readonly kind: 'elsewhere' };

function exportedStatement(shape: ModuleShape, wanted: ImportedName): SyntaxNode | undefined {
  const key = wanted.kind === 'default' ? 'default' : wanted.name;
  const exported = shape.exported.get(key);
  if (exported === undefined) {
    // Not exported by that name: a module that declares it anyway is still the place a person means.
    return wanted.kind === 'named' ? shape.declared.get(wanted.name) : undefined;
  }
  switch (exported.kind) {
    case 'statement':
      return exported.node;
    case 'local':
      return shape.declared.get(exported.name);
    case 'elsewhere':
      return undefined;
    default: {
      const exhaustive: never = exported;
      return exhaustive;
    }
  }
}

// Reads the module's top level once. This function owns the maps and all the branching; the helpers below only name
// what a node declares.
function readModule(top: SyntaxNode, text: string): ModuleShape {
  const declared = new Map<string, SyntaxNode>();
  const exported = new Map<string, Export>();
  const declare = (name: string, statement: SyntaxNode): void => {
    if (!declared.has(name)) {
      declared.set(name, statement);
    }
  };
  const note = (name: string, value: Export): void => {
    if (!exported.has(name)) {
      exported.set(name, value);
    }
  };
  let statement = top.firstChild;
  for (let count = 0; statement !== null && count < DECLARATION_LINES_LIMITS.statementsMax; count += 1) {
    const inner = declarationOf(statement);
    if (statement.name === 'ExportDeclaration') {
      if (statement.getChild('default') !== null) {
        const local = statement.getChild('VariableName');
        if (local === null) {
          // `export default function () {}`, `export default { … }`: the statement is the declaration.
          note('default', { kind: 'statement', node: statement });
        } else {
          note('default', { kind: 'local', name: text.slice(local.from, local.to) });
        }
        for (const name of inner === undefined ? [] : declaredNames(inner, text)) {
          declare(name, statement);
        }
      } else if (inner !== undefined) {
        for (const name of declaredNames(inner, text)) {
          declare(name, statement);
          note(name, { kind: 'statement', node: statement });
        }
      } else {
        const group = statement.getChild('ExportGroup');
        const elsewhere = statement.getChild('from') !== null;
        if (group !== null) {
          for (const pair of exportPairs(text.slice(group.from, group.to))) {
            note(pair.exported, elsewhere ? { kind: 'elsewhere' } : { kind: 'local', name: pair.local });
          }
        } else {
          // `export * as ns from './y'`: a namespace of another module.
          const alias = statement.getChild('VariableName');
          if (alias !== null) {
            note(text.slice(alias.from, alias.to), { kind: 'elsewhere' });
          }
        }
      }
    } else {
      for (const name of inner === undefined ? [] : declaredNames(inner, text)) {
        declare(name, statement);
      }
    }
    statement = statement.nextSibling;
  }
  return { declared, exported };
}

const DECLARATIONS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'ClassDeclaration',
  'VariableDeclaration',
  'InterfaceDeclaration',
  'TypeAliasDeclaration',
  'EnumDeclaration',
  'NamespaceDeclaration',
  'AmbientFunctionDeclaration',
]);

/**
 * The declaration a statement is or wraps: itself, the one under `export`, under `declare`, or under `export declare`.
 * The wrappers nest at most twice, so two steps down are enough.
 */
function declarationOf(statement: SyntaxNode): SyntaxNode | undefined {
  if (DECLARATIONS.has(statement.name)) {
    return statement;
  }
  let node: SyntaxNode | undefined = statement;
  for (let depth = 0; node !== undefined && depth < 2; depth += 1) {
    const children: readonly SyntaxNode[] = node.getChildren('AmbientDeclaration');
    const declaration = declarationChild(node);
    if (declaration !== undefined) {
      return declaration;
    }
    node = children[0];
  }
  return undefined;
}

function declarationChild(node: SyntaxNode): SyntaxNode | undefined {
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (DECLARATIONS.has(child.name)) {
      return child;
    }
  }
  return undefined;
}

/** The names a declaration binds: its own name, or each name its variable declarators and their patterns bind. */
function declaredNames(declaration: SyntaxNode, text: string): readonly string[] {
  if (declaration.name !== 'VariableDeclaration') {
    const name = declaration.getChild('VariableDefinition') ?? declaration.getChild('TypeDefinition');
    return name === null ? [] : [text.slice(name.from, name.to)];
  }
  const names: string[] = [];
  for (let child = declaration.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === 'VariableDefinition') {
      names.push(text.slice(child.from, child.to));
    } else if (child.name === 'ObjectPattern' || child.name === 'ArrayPattern') {
      names.push(...patternNames(child, text));
    }
  }
  return names.slice(0, DECLARATION_LINES_LIMITS.namesPerStatementMax);
}

// Every name a destructuring pattern binds, `{ a, b: c, ...rest }` and `[d, [e]]`: a walk over the pattern's own
// range, which holds nothing else that is a VariableDefinition but a default value's arrow parameters (rare, and
// a name too many only means a lookup that finds this same statement).
function patternNames(pattern: SyntaxNode, text: string): readonly string[] {
  const names: string[] = [];
  const cursor = pattern.cursor();
  const stepsMax = pattern.to - pattern.from + 1;
  for (let steps = 0; steps < stepsMax && names.length < DECLARATION_LINES_LIMITS.namesPerStatementMax; steps += 1) {
    if (cursor.name === 'VariableDefinition') {
      names.push(text.slice(cursor.from, cursor.to));
    } else if (cursor.name === 'PatternProperty') {
      // `{ alpha }` binds its key: a property with a name and no `: target`.
      const key = cursor.node.getChild('PropertyName');
      if (key !== null && cursor.node.getChild(':') === null) {
        names.push(text.slice(key.from, key.to));
      }
    }
    if (!cursor.next() || cursor.from >= pattern.to) {
      break;
    }
  }
  return names;
}

// The doc comment or comment lines directly above a statement belong to it: a blank line between ends them.
function leadingCommentStart(statement: SyntaxNode, text: string): number {
  let from = statement.from;
  let previous = statement.prevSibling;
  for (let count = 0; previous !== null && count < DECLARATION_LINES_LIMITS.leadingCommentsMax; count += 1) {
    if (previous.name !== 'BlockComment' && previous.name !== 'LineComment') {
      break;
    }
    const gap = text.slice(previous.to, from);
    if (gap.trim() !== '' || lineCount(gap) > 2) {
      break;
    }
    from = previous.from;
    previous = previous.prevSibling;
  }
  assert(from <= statement.from, 'leadingCommentStart: a comment starts before its statement');
  assert(from >= 0, 'leadingCommentStart: a comment starts inside the text');
  return from;
}

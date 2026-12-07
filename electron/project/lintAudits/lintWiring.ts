// "Needs wiring" (docs/lint-audits.md): a config written as code is never rewritten by Stacki on its own. When Stacki's
// include file is not read by it yet, this works out the exact one or two lines the person must approve: an import (or
// require) of the include, and one entry where the tool will read it. Stacki applies them only after an explicit
// approval (`wiring: 'approved'`), and only when the config has a shape this recognizes; anything else is `manual`, and
// the person adds the lines themselves.
//
// TypeScript's parser is used only to find WHERE the lines go (the exported array, the `extends` list), never to read
// a rule: the rules come from the tool (lintRead.ts).
import ts from 'typescript';
import type { Data } from '../../../shared/core/boundary';
import { toArray, toRecord } from '../../../shared/core/record';
import type { LintTool, LintWiring } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { LINT_MANAGED_FILES, packageJsonKey, type LintDataEdit } from '../../../shared/properties/lintAudits/lintRulePlan';

/** A wiring step: what the person is shown and, when Stacki can apply it, the config's text afterwards. */
export interface WiringStep {
  readonly wiring: LintWiring;
  /** The config's text with the lines added; absent when only the person can wire it (`mode: 'manual'`). */
  readonly after?: string;
}

/** A data config's wiring: one `extends` entry, as a key edit (Stylelint JSON, YAML or package.json). */
export interface DataWiringStep {
  readonly wiring: LintWiring;
  readonly edit: LintDataEdit;
  readonly prefix: readonly string[];
}

interface Insertion {
  readonly at: number;
  readonly text: string;
}

/** Oxlint has no include file, so it is never wired (lintRulePlan.ts LINT_MANAGED_FILES). */
type WiredTool = Exclude<LintTool, 'oxlint'>;

const IMPORT_NAMES: Readonly<Record<WiredTool, string>> = { eslint: 'stackiAudits', stylelint: 'stackiStyles', lighthouse: 'stackiLighthouse' };

type ModuleSystem = 'esm' | 'commonjs';

function moduleSystemOf(file: string, source: ts.SourceFile): ModuleSystem {
  if (/\.(mjs|mts)$/.test(file)) {
    return 'esm';
  }
  if (/\.(cjs|cts)$/.test(file)) {
    return 'commonjs';
  }
  return source.statements.some((statement) => ts.isImportDeclaration(statement) || ts.isExportAssignment(statement)) ? 'esm' : 'commonjs';
}

/** The exported config value: `export default <value>` or `module.exports = <value>`. */
function exportedValue(source: ts.SourceFile): ts.Expression | undefined {
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement)) {
      return statement.expression;
    }
    if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression)) {
      const { left, right, operatorToken } = statement.expression;
      if (operatorToken.kind === ts.SyntaxKind.EqualsToken && left.getText(source) === 'module.exports') {
        return right;
      }
    }
  }
  return undefined;
}

/** Unwraps `defineConfig(...)`/`tseslint.config(...)`'s parentheses and `satisfies`/`as` so the literal is found. */
function unwrapped(expression: ts.Expression): ts.Expression {
  let current = expression;
  // Each step removes one wrapper; a config is a handful deep at most, and the walk ends at a non-wrapper.
  for (let depth = 0; depth < 8; depth += 1) {
    if (ts.isParenthesizedExpression(current) || ts.isSatisfiesExpression(current) || ts.isAsExpression(current)) {
      current = current.expression;
    } else {
      return current;
    }
  }
  return current;
}

function indentOfLine(text: string, position: number): string {
  const lineStart = text.lastIndexOf('\n', position - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
}

/** Appends one entry at the end of a list (array elements or call arguments), keeping the list's own layout. */
function appendEntry(text: string, entries: ts.NodeArray<ts.Node>, closeAt: number, entry: string): Insertion {
  const last = entries[entries.length - 1];
  const closeLineStart = text.lastIndexOf('\n', closeAt - 1) + 1;
  const closeOnOwnLine = text.slice(closeLineStart, closeAt).trim().length === 0;
  if (last === undefined) {
    return closeOnOwnLine ? { at: closeLineStart, text: `${indentOfLine(text, closeAt)}  ${entry},\n` } : { at: closeAt, text: entry };
  }
  if (!closeOnOwnLine) {
    return { at: last.getEnd(), text: `, ${entry}` };
  }
  const indent = indentOfLine(text, last.getStart());
  if (entries.hasTrailingComma) {
    // After the list's own trailing comma, keeping the trailing-comma style for the new last entry.
    const comma = text.indexOf(',', last.getEnd());
    return { at: comma + 1, text: `\n${indent}${entry},` };
  }
  return { at: last.getEnd(), text: `,\n${indent}${entry}` };
}

/** Puts one property first in an object literal, keeping its layout. */
function prependProperty(text: string, object: ts.ObjectLiteralExpression, property: string): Insertion {
  const first = object.properties[0];
  if (first === undefined) {
    return { at: object.getEnd() - 1, text: ` ${property} ` };
  }
  const multiline = text.slice(object.getStart(), first.getStart()).includes('\n');
  return multiline ? { at: first.getStart(), text: `${property},\n${indentOfLine(text, first.getStart())}` } : { at: first.getStart(), text: `${property}, ` };
}

/** Where the import or require line goes: after the last import or require at the top, else at the very top. */
function importInsertion(source: ts.SourceFile, line: string): Insertion {
  let at = 0;
  for (const statement of source.statements) {
    const isImport = ts.isImportDeclaration(statement);
    const isRequire = ts.isVariableStatement(statement) && statement.getText(source).includes('require(');
    if (isImport || isRequire) {
      at = statement.getEnd();
    } else {
      break;
    }
  }
  return at === 0 ? { at: 0, text: `${line}\n\n` } : { at, text: `\n${line}` };
}

function applyInsertions(text: string, insertions: readonly Insertion[]): string {
  // From the end, so an earlier offset stays right.
  return [...insertions]
    .sort((first, second) => second.at - first.at)
    .reduce((result, item) => `${result.slice(0, item.at)}${item.text}${result.slice(item.at)}`, text);
}

function importLine(tool: WiredTool, system: ModuleSystem, relative: string): string {
  const name = IMPORT_NAMES[tool];
  if (relative.endsWith('.json')) {
    return system === 'esm' ? `import ${name} from '${relative}' with { type: 'json' };` : `const ${name} = require('${relative}');`;
  }
  return system === 'esm' ? `import ${name} from '${relative}';` : `const ${name} = require('${relative}').default;`;
}

function manual(file: string, managedFile: string, snippet: string): WiringStep {
  return { wiring: { file, managedFile, snippet, mode: 'manual' } };
}

/** The property of an object literal by name, when it is written out plainly. */
function propertyOf(object: ts.ObjectLiteralExpression, name: string, source: ts.SourceFile): ts.PropertyAssignment | undefined {
  return object.properties.find((property): property is ts.PropertyAssignment => {
    return ts.isPropertyAssignment(property) && property.name.getText(source).replace(/^['"]|['"]$/g, '') === name;
  });
}

/** The wiring a config written as code needs so the tool reads Stacki's include for `tool`. */
export function codeWiring(tool: WiredTool, file: string, text: string): WiringStep {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /\.(ts|mts|cts)$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const system = moduleSystemOf(file, source);
  const names = LINT_MANAGED_FILES[tool];
  const managedFile = tool === 'eslint' ? LINT_MANAGED_FILES.eslint.loader : names.include;
  const relative = `./${managedFile}`;
  const line = importLine(tool, system, relative);
  const name = IMPORT_NAMES[tool];
  const exported = exportedValue(source);
  const value = exported === undefined ? undefined : unwrapped(exported);
  switch (tool) {
    case 'eslint': {
      const entry = `...${name}`;
      const snippet = `${line}\n// …and, last in the exported config list:\n${entry},`;
      if (value === undefined) {
        return manual(file, managedFile, snippet);
      }
      let list: { readonly entries: ts.NodeArray<ts.Node>; readonly closeAt: number; readonly entry: string } | undefined;
      if (ts.isArrayLiteralExpression(value)) {
        list = { entries: value.elements, closeAt: value.getEnd() - 1, entry };
      } else if (ts.isCallExpression(value)) {
        const only = value.arguments.length === 1 ? value.arguments[0] : undefined;
        list =
          only !== undefined && ts.isArrayLiteralExpression(only)
            ? { entries: only.elements, closeAt: only.getEnd() - 1, entry }
            : // defineConfig() and tseslint.config() take configs and lists of configs as arguments.
              { entries: value.arguments, closeAt: value.getEnd() - 1, entry: name };
      }
      if (list === undefined) {
        return manual(file, managedFile, snippet);
      }
      const after = applyInsertions(text, [importInsertion(source, line), appendEntry(text, list.entries, list.closeAt, list.entry)]);
      return { wiring: { file, managedFile, snippet, mode: 'apply' }, after };
    }
    case 'stylelint': {
      const entry = `'${relative}'`;
      const snippet = `extends: [${entry}],`;
      if (value === undefined || !ts.isObjectLiteralExpression(value)) {
        return manual(file, managedFile, snippet);
      }
      const existing = propertyOf(value, 'extends', source);
      if (existing === undefined) {
        return { wiring: { file, managedFile, snippet, mode: 'apply' }, after: applyInsertions(text, [prependProperty(text, value, snippet.slice(0, -1))]) };
      }
      if (!ts.isArrayLiteralExpression(existing.initializer)) {
        // `extends: 'stylelint-config-standard'`: turning it into a list rewrites the person's value; they do it.
        return manual(file, managedFile, `// Add ${entry} to the extends list.`);
      }
      const list = existing.initializer;
      return {
        wiring: { file, managedFile, snippet: `${entry}, // last in extends`, mode: 'apply' },
        after: applyInsertions(text, [appendEntry(text, list.elements, list.getEnd() - 1, entry)]),
      };
    }
    case 'lighthouse': {
      const entry = `...${name}.ci.assert.assertions`;
      const snippet = `${line}\n// …and, first in ci.assert.assertions:\n${entry},`;
      let node: ts.Expression | undefined = value;
      for (const key of ['ci', 'assert', 'assertions']) {
        node = node !== undefined && ts.isObjectLiteralExpression(node) ? propertyOf(node, key, source)?.initializer : undefined;
      }
      if (node === undefined || !ts.isObjectLiteralExpression(node)) {
        return manual(file, managedFile, snippet);
      }
      // First, so an assertion the person writes in their own file wins over Stacki's.
      const after = applyInsertions(text, [importInsertion(source, line), prependProperty(text, node, entry)]);
      return { wiring: { file, managedFile, snippet, mode: 'apply' }, after };
    }
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

/** Stylelint's data config (JSON, YAML or package.json's key) reads the include through one more `extends` entry. */
export function stylelintDataWiring(file: string, format: 'json' | 'yaml' | 'package-json', data: unknown): DataWiringStep {
  const key = packageJsonKey('stylelint');
  const prefix: readonly string[] = format === 'package-json' && key !== undefined ? [key] : [];
  const container = toRecord(prefix.length === 0 ? data : toRecord(data)?.[prefix[0] ?? '']) ?? {};
  const relative = `./${LINT_MANAGED_FILES.stylelint.include}`;
  const managedFile = LINT_MANAGED_FILES.stylelint.include;
  const current = container['extends'];
  const items = toArray(current);
  let edit: LintDataEdit;
  if (items !== undefined) {
    edit = { path: ['extends', items.length], value: relative };
  } else if (typeof current === 'string') {
    const kept: Data = current;
    edit = { path: ['extends'], value: [kept, relative] };
  } else {
    edit = { path: ['extends'], value: [relative] };
  }
  return { wiring: { file, managedFile, snippet: `"extends": [..., "${relative}"]`, mode: 'apply' }, edit, prefix };
}

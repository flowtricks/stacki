// TypeScript owns syntax; source-range edits retain code outside the edited declaration.
import ts from 'typescript';
import { assert } from '../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../shared/core/limits';
import { refusal } from '../../shared/properties/propertyErrors';
import { err, ok, type Result } from '../../shared/core/result';
import { isAstroProps, syntaxNodes } from '../parse/astroSyntax';
import { frontmatterOf } from '../parse/astroFence';

export interface SourceEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}
export interface PropertySyntax {
  readonly source: string;
  readonly start: number;
  readonly end: number;
  readonly frontmatter: string;
  readonly syntax: ts.SourceFile;
}

export function readPropertySyntax(source: string): PropertySyntax {
  assert(source.length <= PLATFORM_LIMITS.stringUnitsMax, 'A component source is one string');
  const found = frontmatterOf(source);
  const frontmatter = found?.code ?? '';
  const start = found?.codeStart ?? 0;
  assert(start >= 0, 'Frontmatter starts inside source');
  return {
    source,
    start,
    end: start + frontmatter.length,
    frontmatter,
    syntax: ts.createSourceFile('component.ts', frontmatter, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
  };
}

export function replaceFrontmatter(document: PropertySyntax, frontmatter: string): string {
  assert(document.end <= document.source.length, 'Frontmatter ends inside source');
  assert(frontmatter.length <= PLATFORM_LIMITS.stringUnitsMax, 'New frontmatter is one string');
  if (document.start === 0) {
    return `---\n${frontmatter}\n---\n${document.source}`;
  }
  return document.source.slice(0, document.start) + frontmatter + document.source.slice(document.end);
}

/**
 * `source` with every edit applied. Edits are given in the source's own
 * offsets and never overlap; any number of them is applied in one pass, the
 * text between them copied once, so a rename across a large page stays linear
 * in the page instead of copying it once per edit.
 */
export function applySourceEdits(source: string, edits: readonly SourceEdit[]): string {
  // From the end back: an insertion at the start of a replaced range lands before it, edits at one offset in reverse order.
  const ordered = [...edits].sort((first, second) => second.start - first.start);
  const pieces: string[] = [];
  let boundary = source.length;
  for (const edit of ordered) {
    assert(edit.start >= 0, 'Source edit starts inside source');
    assert(edit.end >= edit.start, 'Source edit has a positive range');
    assert(edit.end <= boundary, 'Source edits never overlap');
    pieces.push(source.slice(edit.end, boundary), edit.text);
    boundary = edit.start;
  }
  pieces.push(source.slice(0, boundary));
  assert(pieces.length === 2 * edits.length + 1, 'applySourceEdits: every edit and every gap is written once');
  return pieces.reverse().join('');
}

export function syntaxError(source: string): string | undefined {
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      isolatedModules: true,
      jsx: ts.JsxEmit.Preserve,
    },
  });
  const diagnostic = result.diagnostics?.find((item) => item.category === ts.DiagnosticCategory.Error);
  return diagnostic ? ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n') : undefined;
}

export function validatePropertyCode(type: string, expression: string): Result<void> {
  if (!type.trim()) {
    return err(refusal('type', 'props.syntax.typeEmpty'));
  }
  const typeSource = `type PropertyType = ${type};`;
  const typeFile = ts.createSourceFile('type.ts', typeSource, ts.ScriptTarget.Latest, true);
  const declaration = typeFile.statements[0];
  if (typeFile.statements.length !== 1 || !declaration || !ts.isTypeAliasDeclaration(declaration)) {
    return err(refusal('type', 'props.syntax.typeSingle'));
  }
  const typeError = syntaxError(typeSource);
  if (typeError) {
    return err({ code: 'type', message: typeError });
  }
  if (expression.trim()) {
    const expressionSource = `const value = (${expression});`;
    const expressionFile = ts.createSourceFile('default.ts', expressionSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    if (expressionFile.statements.length !== 1) {
      return err(refusal('default', 'props.syntax.defaultSingle'));
    }
    const expressionError = syntaxError(expressionSource);
    if (expressionError) {
      return err({ code: 'default', message: expressionError });
    }
  }
  return ok(undefined);
}

// The syntax walk and the `Astro.props` test live with the parsers, which read props too.
export { isAstroProps, syntaxNodes };
export function propertyKey(node: ts.PropertyName | ts.BindingName | undefined): string | undefined {
  if (!node) {
    return undefined;
  }
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) {
    return node.text;
  }
  return undefined;
}

/** A prop name as a member or key is written: bare when it is an identifier, quoted when not (`"aria-label"`). */
export function propertyNameText(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

export function defaultExpression(source: string): string {
  const syntax = ts.createSourceFile('default.ts', `const value = (${source});`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const comma = syntaxNodes(syntax).some((node) => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken);
  return comma ? `(${source})` : source;
}

// Edits to an astro.config as small insertions and replacements at positions the parser reports, so every byte
// an edit does not own stays as it was. Nothing is reprinted. Generic: a feature says what it needs, reads the
// result back with configAst.ts and refuses anything it cannot confirm.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { effectiveProperty, hasSpread, integrationCalls, readConfigTree, settingOf, type ConfigTree } from './configAst';

export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface TextStyle {
  readonly eol: string;
  readonly quote: '"' | "'";
  /** One level of indentation. */
  readonly step: string;
  readonly semicolon: string;
  /** `,` when the file ends the last line of a multi-line object or list with a comma, as Prettier does; else none. */
  readonly trailingComma: ',' | '';
}

// The last item of each multi-line object or list: a comma before the closing line, or not. The file's majority
// wins; a file with none says nothing, and the comma (Prettier's default) is used.
function trailingCommaOf(text: string): ',' | '' {
  let withComma = 0;
  let without = 0;
  for (const match of text.matchAll(/([^\s])[ \t]*\r?\n[ \t]*[}\]]/g)) {
    const last = match[1];
    if (last === ',') {
      withComma += 1;
    } else if (last !== '{' && last !== '[' && last !== '/') {
      without += 1;
    }
  }
  return without > withComma ? '' : ',';
}

export function styleOf(text: string): TextStyle {
  const quote = /from\s+"/.test(text) ? '"' : "'";
  const step = /\n(\t|[ ]+)[A-Za-z]/.exec(text)?.[1] ?? '  ';
  const semicolon = /^import\s[^\n]*;\s*$/m.test(text) || !/^import\s/m.test(text) ? ';' : '';
  return { eol: text.includes('\r\n') ? '\r\n' : '\n', quote, step, semicolon, trailingComma: trailingCommaOf(text) };
}

export function quoted(value: string, style: TextStyle): string {
  const json = JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
  return style.quote === '"' ? json : `'${json.slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
}

export function applied(text: string, edits: readonly TextEdit[]): string {
  return [...edits]
    .sort((first, second) => second.start - first.start || second.end - first.end)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), text);
}

export function lineIndent(text: string, at: number): string {
  const from = text.lastIndexOf('\n', at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(from, at))?.[0] ?? '';
}

// Adds properties at the start of an object, in the object's own layout.
export function addProperties(text: string, object: ts.ObjectLiteralExpression, tree: ConfigTree, properties: readonly string[], style: TextStyle): TextEdit {
  const open = object.getStart(tree.source);
  const first = object.properties[0];
  if (first === undefined) {
    const indent = lineIndent(text, open);
    const inner = text.slice(open + 1, object.end - 1);
    const body = properties
      .map((property, index) => `${indent}${style.step}${property}${index === properties.length - 1 ? style.trailingComma : ','}`)
      .join(style.eol);
    // A comment inside empty braces is the person's: the properties go ahead of it.
    return inner.trim() === ''
      ? { start: open, end: object.end, text: `{${style.eol}${body}${style.eol}${indent}}` }
      : { start: open + 1, end: open + 1, text: `${style.eol}${body}` };
  }
  const start = first.getStart(tree.source);
  const multiline = text.slice(open, start).includes('\n');
  if (!multiline) {
    return { start, end: start, text: `${properties.join(', ')}, ` };
  }
  const indent = lineIndent(text, start);
  return { start: open + 1, end: open + 1, text: properties.map((property) => `${style.eol}${indent}${property},`).join('') };
}

export function removeProperty(text: string, object: ts.ObjectLiteralExpression, tree: ConfigTree, property: ts.ObjectLiteralElementLike): TextEdit {
  let start = property.getStart(tree.source);
  let end = property.end;
  const comma = /^\s*,/.exec(text.slice(end))?.[0];
  end += comma?.length ?? 0;
  const indent = lineIndent(text, start);
  const rest = /^[ \t]*\r?\n/.exec(text.slice(end))?.[0];
  const alone = text.slice(text.lastIndexOf('\n', start - 1) + 1, start) === indent;
  if (alone && rest !== undefined) {
    start -= indent.length;
    end += rest.length;
  } else if (comma !== undefined) {
    end += /^[ \t]*/.exec(text.slice(end))?.[0].length ?? 0;
  } else if (object.properties.length > 1) {
    const previous = object.properties[object.properties.indexOf(property) - 1];
    start = previous === undefined ? start : previous.end;
  }
  return { start, end, text: '' };
}

export function importInsertion(tree: ConfigTree, lines: readonly string[], style: TextStyle): TextEdit {
  const last = [...tree.source.statements].reverse().find(ts.isImportDeclaration);
  if (last !== undefined) {
    return { start: last.end, end: last.end, text: lines.map((line) => `${style.eol}${line}`).join('') };
  }
  return { start: 0, end: 0, text: `${lines.join(style.eol)}${style.eol}${style.eol}` };
}

// Appends `sitemap()` to a written-out integrations array, keeping its layout.
function appendedIntegration(text: string, tree: ConfigTree, array: ts.ArrayLiteralExpression, call: string, style: TextStyle): TextEdit {
  const last = array.elements.at(-1);
  if (last === undefined) {
    const inner = text.slice(array.getStart(tree.source) + 1, array.end - 1);
    return inner.trim() === ''
      ? { start: array.getStart(tree.source), end: array.end, text: `[${call}]` }
      : { start: array.getStart(tree.source) + 1, end: array.getStart(tree.source) + 1, text: call };
  }
  const multiline = array.getText(tree.source).includes('\n');
  const comma = /^\s*,/.exec(text.slice(last.end))?.[0];
  const at = last.end + (comma?.length ?? 0);
  if (!multiline) {
    return { start: at, end: at, text: `${comma === undefined ? ',' : ''} ${call}` };
  }
  const indent = lineIndent(text, last.getStart(tree.source));
  return { start: at, end: at, text: `${comma === undefined ? ',' : ''}${style.eol}${indent}${call}${comma === undefined ? '' : ','}` };
}

/**
 * Adds `name()` from `module` to the written-out `integrations` array (made when there is none), imports it
 * when the config does not, and, for an integration that `needsSite` (the sitemap), writes `site` when the
 * config states none and one is given. Undefined when that cannot be done with certainty: the array or the
 * object may be set by code, the package is already switched on, or the name is taken.
 */
export function addIntegration(
  text: string,
  integration: { readonly module: string; readonly name: string; readonly site: string | undefined; readonly needsSite: boolean },
): string | undefined {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined || integrationCalls(tree).some((each) => each.module === integration.module)) {
    return undefined;
  }
  const style = styleOf(text);
  const existing = tree.imports.find((each) => each.module === integration.module)?.local;
  // A name the config already declares for something else would be declared twice.
  if (existing === undefined && new RegExp(`\\b(?:const|let|var|function|class|import)\\s+${integration.name}\\b`).test(text)) {
    return undefined;
  }
  const call = `${existing ?? integration.name}()`;
  const edits: TextEdit[] =
    existing === undefined ? [importInsertion(tree, [`import ${integration.name} from ${quoted(integration.module, style)}${style.semicolon}`], style)] : [];
  const properties: string[] = [];
  if (integration.needsSite && settingOf(tree, options, 'site').kind === 'unset') {
    if (integration.site === undefined) {
      return undefined;
    }
    properties.push(`site: ${quoted(integration.site, style)}`);
  }
  const found = effectiveProperty(tree, options, 'integrations');
  if (found.kind === 'unset') {
    if (hasSpread(options)) {
      return undefined;
    }
    properties.push(`integrations: [${call}]`);
  } else if (found.kind === 'property' && ts.isPropertyAssignment(found.property) && ts.isArrayLiteralExpression(found.property.initializer)) {
    edits.push(appendedIntegration(text, tree, found.property.initializer, call, style));
  } else {
    return undefined;
  }
  if (properties.length > 0) {
    edits.push(addProperties(text, options, tree, properties, style));
  }
  const written = applied(text, edits);
  assert(written !== text, 'An added integration changes the config');
  // The result must read back as exactly one plain call of the integration.
  const after = readConfigTree(written);
  const calls = after === undefined ? [] : integrationCalls(after).filter((each) => each.module === integration.module);
  return calls.length === 1 && calls[0]?.direct === true ? written : undefined;
}

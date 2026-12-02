// Changes to one family already in astro.config's `fonts` list, as small splices at the positions the parser
// reports (configEdit.ts): its name, its CSS variable, its weights and styles, an uploaded font's files, the whole entry replaced
// by another font under the same CSS variable, or the entry taken out. Only a list where every entry is written
// out is edited, so a change can never alter an entry built by code; each result is read back and refused unless
// exactly the intended entry changed and every other entry reads as before.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { ADVANCED_LIMITS, type AdvancedEdit } from '../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { propertyName, readConfigTree, syntaxErrorsIn, type ConfigTree } from './configAst';
import { applied, lineIndent, quoted, styleOf, type TextEdit, type TextStyle } from './configEdit';
import { advancedEdit, expectedSetting } from './configFontAdvanced';
import { arrayOf, entryCode, fontEntryCode, providersImport, readConfigFonts, type ConfigFont, type FontEntry, type FontEntryVariant } from './configFonts';

export type EntryEdit =
  | { readonly kind: 'rename'; readonly name: string }
  /** The entry's `cssVariable`; the entry is then found under the new one. */
  | { readonly kind: 'variable'; readonly cssVariable: string }
  | { readonly kind: 'styles'; readonly weights: readonly number[]; readonly styles: readonly string[] }
  | { readonly kind: 'variants'; readonly variants: readonly FontEntryVariant[] }
  | { readonly kind: 'replace'; readonly entry: FontEntry }
  | { readonly kind: 'remove' }
  /** One advanced setting set or removed (fontAdvanced.ts); refused while the setting is code. */
  | { readonly kind: 'advanced'; readonly edit: AdvancedEdit }
  /** The whole entry as the person edited it in the code view, without the indentation of the line it starts on. */
  | { readonly kind: 'entry-code'; readonly code: string };

export type EntryEditResult =
  { readonly kind: 'written'; readonly text: string; readonly added: string; readonly removed: string } | { readonly kind: 'refused' };

interface Located {
  readonly tree: ConfigTree;
  readonly array: ts.ArrayLiteralExpression;
  readonly element: ts.ObjectLiteralExpression;
  readonly index: number;
  readonly entries: readonly ConfigFont[];
}

const REFUSED: EntryEditResult = { kind: 'refused' };

function locate(text: string, cssVariable: string): Located | undefined {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return undefined;
  }
  const read = readConfigFonts(tree);
  const array = arrayOf(tree, options, 'fonts');
  if (read.kind !== 'list' || read.where !== 'fonts' || typeof array === 'string' || read.entries.some((entry) => entry.kind === 'code')) {
    return undefined;
  }
  const matches = read.entries.flatMap((entry, index) => (entry.kind === 'plain' && entry.cssVariable === cssVariable ? [index] : []));
  const index = matches[0];
  // Two entries under one variable are merged or conflicting in Astro: which one to edit is not Stacki's guess.
  if (index === undefined || matches.length !== 1) {
    return undefined;
  }
  const element = array.elements[index];
  if (element === undefined || !ts.isObjectLiteralExpression(element)) {
    return undefined;
  }
  return { tree, array, element, index, entries: read.entries };
}

function propertyOf(object: ts.ObjectLiteralExpression, key: string): ts.PropertyAssignment | undefined {
  const found = object.properties.find((property) => propertyName(property) === key);
  return found !== undefined && ts.isPropertyAssignment(found) ? found : undefined;
}

/** Sets a key of the entry to `code`: its value replaced where written, else added after the last key. */
function setKey(text: string, located: Located, key: string, code: string, style: TextStyle): TextEdit {
  const { element, tree } = located;
  const existing = propertyOf(element, key);
  if (existing !== undefined) {
    return { start: existing.initializer.getStart(tree.source), end: existing.initializer.end, text: code };
  }
  const last = element.properties.at(-1);
  assert(last !== undefined, 'A plain entry has keys');
  const comma = /^\s*,/.exec(text.slice(last.end))?.[0];
  const at = last.end + (comma?.length ?? 0);
  const multiline = text.slice(element.getStart(tree.source), last.getStart(tree.source)).includes('\n');
  const indent = lineIndent(text, last.getStart(tree.source));
  const lead = multiline ? `${style.eol}${indent}` : ' ';
  return { start: at, end: at, text: `${comma === undefined ? ',' : ''}${lead}${key}: ${code}${comma === undefined ? '' : ','}` };
}

function weightCode(weight: string, style: TextStyle): string {
  return /^\d+$/.test(weight) ? weight : quoted(weight, style);
}

function variantsCode(variants: readonly FontEntryVariant[], style: TextStyle, base: string): string {
  assert(variants.length > 0, 'An uploaded font keeps at least one file');
  assert(variants.length <= FONT_LIMITS.facesMax, 'A font has a bounded number of files');
  const inner = base + style.step;
  const lines = variants.map(
    (variant) =>
      `${inner}{ weight: ${weightCode(variant.weight, style)}, style: ${quoted(variant.style, style)}, src: [${quoted(`./${variant.file}`, style)}] },`,
  );
  return `[${style.eol}${lines.join(style.eol)}${style.eol}${base}]`;
}

/** The `options.variants` array of a local entry, when it is written out. */
function variantsArray(located: Located): ts.ArrayLiteralExpression | undefined {
  const options = propertyOf(located.element, 'options');
  if (options === undefined || !ts.isObjectLiteralExpression(options.initializer)) {
    return undefined;
  }
  const variants = propertyOf(options.initializer, 'variants');
  return variants !== undefined && ts.isArrayLiteralExpression(variants.initializer) ? variants.initializer : undefined;
}

function elementRemoval(text: string, located: Located): TextEdit {
  const { element, tree, array } = located;
  let start = element.getStart(tree.source);
  let end = element.end;
  const comma = /^\s*,/.exec(text.slice(end))?.[0];
  end += comma?.length ?? 0;
  const indent = lineIndent(text, start);
  const alone = text.slice(text.lastIndexOf('\n', start - 1) + 1, start) === indent;
  const rest = /^[ \t]*\r?\n/.exec(text.slice(end))?.[0];
  if (alone && rest !== undefined) {
    start -= indent.length;
    end += rest.length;
  } else if (comma === undefined && located.index > 0) {
    // The last of several on one line: the comma before it goes with it.
    const previous = array.elements[located.index - 1];
    start = previous === undefined ? start : previous.end;
  }
  return { start, end, text: '' };
}

function editsFor(text: string, located: Located, edit: EntryEdit, style: TextStyle): readonly TextEdit[] | undefined {
  switch (edit.kind) {
    case 'rename':
      return [setKey(text, located, 'name', quoted(edit.name, style), style)];
    case 'variable':
      // A plain entry always writes its `cssVariable` (Astro requires it), so this replaces the value in place.
      return propertyOf(located.element, 'cssVariable') === undefined
        ? undefined
        : [setKey(text, located, 'cssVariable', quoted(edit.cssVariable, style), style)];
    case 'styles':
      return [
        setKey(text, located, 'weights', `[${edit.weights.map((weight) => String(weight)).join(', ')}]`, style),
        setKey(text, located, 'styles', `[${edit.styles.map((each) => quoted(each, style)).join(', ')}]`, style),
      ];
    case 'variants': {
      const array = variantsArray(located);
      if (array === undefined) {
        return undefined;
      }
      const base = lineIndent(text, array.getStart(located.tree.source));
      // The array's closing bracket sits at the indentation of the line that opens it.
      return [{ start: array.getStart(located.tree.source), end: array.end, text: variantsCode(edit.variants, style, base) }];
    }
    case 'replace': {
      const providers = providersImport(located.tree, text, style);
      if (providers === undefined) {
        return undefined;
      }
      const base = lineIndent(text, located.element.getStart(located.tree.source));
      const code = fontEntryCode(edit.entry, providers.name, { style, base });
      const replaced: TextEdit = { start: located.element.getStart(located.tree.source), end: located.element.end, text: code };
      return providers.edit === undefined ? [replaced] : [providers.edit, replaced];
    }
    case 'remove':
      return [elementRemoval(text, located)];
    case 'advanced': {
      const current = located.entries[located.index];
      if (current?.kind !== 'plain' || current.advanced[edit.edit.key].kind === 'code') {
        return undefined;
      }
      const splice = advancedEdit(text, located.tree, located.element, edit.edit, style);
      return splice === undefined ? undefined : [splice];
    }
    case 'entry-code': {
      if (!isOneObject(edit.code)) {
        return undefined;
      }
      const base = lineIndent(text, located.element.getStart(located.tree.source));
      const code = edit.code
        .split(/\r?\n/)
        .map((line, index) => (index === 0 || line.length === 0 ? line : `${base}${line}`))
        .join(style.eol);
      return [{ start: located.element.getStart(located.tree.source), end: located.element.end, text: code }];
    }
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

/** The variable the edited entry goes by once written: the new one for a variable rename, else its own. */
function variableAfter(edit: EntryEdit, cssVariable: string): string {
  return edit.kind === 'variable' ? edit.cssVariable : cssVariable;
}

// The result must read back with every other entry as it was, and the edited one changed as intended.
function confirmed(before: Located, written: string, edit: EntryEdit, cssVariable: string): boolean {
  const after = readConfigFonts(readConfigTree(written));
  if (after.kind !== 'list') {
    return false;
  }
  const target = variableAfter(edit, cssVariable);
  const mine = (entry: ConfigFont): boolean => entry.kind === 'plain' && (entry.cssVariable === cssVariable || entry.cssVariable === target);
  const others = (entries: readonly ConfigFont[]): string => JSON.stringify(entries.filter((entry) => !mine(entry)));
  if (others(after.entries) !== others(before.entries)) {
    return false;
  }
  if (target !== cssVariable && after.entries.some((entry) => entry.kind === 'plain' && entry.cssVariable === cssVariable)) {
    return false;
  }
  const edited = after.entries.filter((entry) => entry.kind === 'plain' && entry.cssVariable === target);
  if (edit.kind === 'remove') {
    return edited.length === 0 && after.entries.length === before.entries.length - 1;
  }
  const entry = edited[0];
  return edited.length === 1 && entry?.kind === 'plain' && after.entries.length === before.entries.length && matches(entry, edit);
}

/** Code that is one object literal by itself, so a splice of it cannot reach past the entry it replaces. */
function isOneObject(code: string): boolean {
  if (code.length > ADVANCED_LIMITS.entryCodeCharsMax || syntaxErrorsIn(`(${code}\n);`, 'entry.ts')) {
    return false;
  }
  const source = ts.createSourceFile('entry.ts', `(${code}\n);`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const statement = source.statements[0];
  const only = source.statements.length === 1 && statement !== undefined && ts.isExpressionStatement(statement);
  const expression = only && ts.isParenthesizedExpression(statement.expression) ? statement.expression.expression : undefined;
  return expression !== undefined && ts.isObjectLiteralExpression(expression);
}

function matches(entry: Extract<ConfigFont, { readonly kind: 'plain' }>, edit: Exclude<EntryEdit, { readonly kind: 'remove' }>): boolean {
  switch (edit.kind) {
    case 'advanced':
      return JSON.stringify(entry.advanced[edit.edit.key]) === JSON.stringify(expectedSetting(edit.edit));
    case 'entry-code':
      // The same font, still plain: what else the person changed in it is theirs, read back like any entry.
      return true;
    case 'rename':
      return entry.name === edit.name;
    case 'variable':
      return entry.cssVariable === edit.cssVariable;
    case 'styles':
      return JSON.stringify(entry.weights) === JSON.stringify(edit.weights.map(String)) && JSON.stringify(entry.styles) === JSON.stringify(edit.styles);
    case 'variants':
      return (
        entry.variants.length === edit.variants.length &&
        entry.variants.every((variant, index) => variant.sources[0] === `./${edit.variants[index]?.file ?? ''}`)
      );
    case 'replace':
      return entry.name === edit.entry.name && entry.provider === edit.entry.provider;
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

/** An entry's code as the review shows it: its later lines without the indentation of the line it starts on. */
function shown(located: Located): string {
  return entryCode(located.tree.source, located.element);
}

/** The config with one family changed; refused when the list or the entry is not plain data or the result does not read back. */
export function editFontEntry(text: string, cssVariable: string, edit: EntryEdit): EntryEditResult {
  const located = locate(text, cssVariable);
  if (located === undefined) {
    return REFUSED;
  }
  const style = styleOf(text);
  const edits = editsFor(text, located, edit, style);
  if (edits === undefined) {
    return REFUSED;
  }
  const written = applied(text, edits);
  if (written === text || !confirmed(located, written, edit, cssVariable)) {
    return REFUSED;
  }
  const removed = shown(located);
  const after = edit.kind === 'remove' ? undefined : locate(written, variableAfter(edit, cssVariable));
  return { kind: 'written', text: written, added: after === undefined ? '' : shown(after), removed };
}

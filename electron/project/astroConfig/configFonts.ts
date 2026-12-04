// The `fonts` list of an astro.config, read and appended to as text (configAst.ts, configEdit.ts). A provider
// is data only when it is an exact call of `fontProviders.<name>()` imported from `astro/config`, under any
// alias; any other provider, a variable, a spread or a computed entry is code, shown read-only and never
// rewritten. Appending is allowed only where it cannot change what an existing entry means: every entry
// already there must be written out, so a new CSS variable is known not to clash with one built by code.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { ADVANCED_LIMITS, type FontAdvancedView } from '../../../shared/properties/fonts/fontAdvanced';
import { FONT_PROVIDERS, type FontProvider, type OnlineChoice, type ProviderDetail } from '../../../shared/properties/fonts/fontsContract';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { effectiveProperty, hasSpread, literalOf, propertyName, readConfigTree, settingOf, type ConfigTree, type Literal } from './configAst';
import { applied, lineIndent, quoted, styleOf, type TextEdit, type TextStyle } from './configEdit';
import { isAdvancedEntryKey, readAdvanced } from './configFontAdvanced';
import { detailOf, providerCallCode, providerOptionsCode, sameDetail, type EntryOptions, type ProviderCall } from './configFontProviders';

export interface ConfigFontVariant {
  readonly weight: string | undefined;
  readonly style: string | undefined;
  /** As written: relative to the project root (`./src/…`), or a package path. */
  readonly sources: readonly string[];
}

export type ConfigFont =
  | {
      readonly kind: 'plain';
      readonly name: string;
      readonly cssVariable: string;
      readonly provider: FontProvider;
      /** The provider's own values: an Adobe web project, an npm package (fontsContract.ts). */
      readonly detail: ProviderDetail;
      readonly weights: readonly string[] | undefined;
      readonly styles: readonly string[] | undefined;
      readonly subsets: readonly string[] | undefined;
      readonly fallbacks: readonly string[] | undefined;
      /** Local fonts' files; empty for an online provider. */
      readonly variants: readonly ConfigFontVariant[];
      /** Each advanced setting as data, code or not written (configFontAdvanced.ts). */
      readonly advanced: FontAdvancedView;
      /** The entry as written, its later lines without the indentation of the line it starts on; undefined past the bound. */
      readonly code: string | undefined;
    }
  | { readonly kind: 'code' };

export type ConfigFonts =
  | { readonly kind: 'none' }
  | { readonly kind: 'code' }
  /** `where`: Astro 7's top-level list, or the experimental one older versions read. */
  | { readonly kind: 'list'; readonly where: 'fonts' | 'experimental'; readonly entries: readonly ConfigFont[] };

/** The name the config uses for `fontProviders` from `astro/config`; undefined when it does not import it. */
export function providersName(tree: ConfigTree): string | undefined {
  for (const statement of tree.source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== 'astro/config') {
      continue;
    }
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      const found = bindings.elements.find((element) => (element.propertyName ?? element.name).text === 'fontProviders');
      if (found !== undefined) {
        return found.name.text;
      }
    }
  }
  return undefined;
}

/** `fontProviders.<name>(…)` under the imported name; `other` for a name Astro does not export. */
function providerOf(expression: ts.Expression, providers: string | undefined): ProviderCall | undefined {
  if (!ts.isCallExpression(expression) || !ts.isPropertyAccessExpression(expression.expression)) {
    return undefined;
  }
  const access = expression.expression;
  if (providers === undefined || !ts.isIdentifier(access.expression) || access.expression.text !== providers) {
    return undefined;
  }
  const name = access.name.text;
  const provider = FONT_PROVIDERS.find((each) => each === name && each !== 'other') ?? 'other';
  const argument = expression.arguments[0];
  const unusual = expression.arguments.length > 1 || (argument !== undefined && ts.isSpreadElement(argument));
  return { provider, argument, unusual };
}

function isList(value: Literal | undefined): value is readonly Literal[] {
  return Array.isArray(value);
}

function isRecord(value: Literal | undefined): value is { readonly [key: string]: Literal } {
  return typeof value === 'object' && !Array.isArray(value);
}

function textList(value: Literal | undefined): readonly string[] | undefined {
  if (!isList(value)) {
    return undefined;
  }
  return value.slice(0, FONT_LIMITS.valuesMax).map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item) : '?'));
}

function sourcesOf(value: Literal | undefined): readonly string[] {
  if (!isList(value)) {
    return [];
  }
  return value.flatMap((item) => {
    if (typeof item === 'string') {
      return [item];
    }
    const url = isRecord(item) ? item['url'] : undefined;
    return typeof url === 'string' ? [url] : [];
  });
}

function variantsOf(options: Literal | undefined): readonly ConfigFontVariant[] {
  const variants = isRecord(options) ? options['variants'] : undefined;
  if (!isList(variants)) {
    return [];
  }
  return variants.slice(0, FONT_LIMITS.facesMax).flatMap((variant) => {
    if (!isRecord(variant)) {
      return [];
    }
    const weight = variant['weight'];
    const style = variant['style'];
    return [
      {
        weight: typeof weight === 'string' || typeof weight === 'number' ? String(weight) : undefined,
        style: typeof style === 'string' ? style : undefined,
        sources: sourcesOf(variant['src']),
      },
    ];
  });
}

/** An entry's code as the screens show it: its later lines without the indentation of the line it starts on. */
export function entryCode(source: ts.SourceFile, element: ts.Node): string {
  const base = lineIndent(source.text, element.getStart(source));
  return element
    .getText(source)
    .split(/\r?\n/)
    .map((line, index) => (index > 0 && line.startsWith(base) ? line.slice(base.length) : line))
    .join('\n');
}

/**
 * One entry of the list, when every key Astro reads is written as data and its provider is a known call. An
 * advanced setting written as code is code for that setting only (configFontAdvanced.ts); so are an online
 * font's `options`, which only hold provider options such as `variableAxis`.
 */
function fontOf(element: ts.Expression, providers: string | undefined, source: ts.SourceFile): ConfigFont {
  if (!ts.isObjectLiteralExpression(element) || hasSpread(element)) {
    return { kind: 'code' };
  }
  const fields = new Map<string, Literal>();
  let provider: ProviderCall | undefined;
  for (const property of element.properties) {
    const key = propertyName(property);
    if (key === undefined || !ts.isPropertyAssignment(property)) {
      return { kind: 'code' };
    }
    if (key === 'provider') {
      provider = providerOf(property.initializer, providers);
      continue;
    }
    const value = literalOf(property.initializer);
    if (value !== undefined) {
      fields.set(key, value.value);
    } else if (!isAdvancedEntryKey(key) && key !== 'options') {
      return { kind: 'code' };
    } else {
      fields.delete(key);
    }
  }
  const name = fields.get('name');
  const cssVariable = fields.get('cssVariable');
  if (provider === undefined || typeof name !== 'string' || typeof cssVariable !== 'string') {
    return { kind: 'code' };
  }
  // A local font's files are its options: they must be data for the entry to be.
  const optionsWritten = element.properties.some((property) => propertyName(property) === 'options');
  if (provider.provider === 'local' && optionsWritten && !fields.has('options')) {
    return { kind: 'code' };
  }
  const optionsValue = fields.get('options');
  // The entry's options for its provider's reader: data, code, or not written.
  let options: EntryOptions = { kind: 'unwritten' };
  if (optionsValue !== undefined) {
    options = { kind: 'data', value: optionsValue };
  } else if (optionsWritten) {
    options = { kind: 'code' };
  }
  const code = entryCode(source, element);
  return {
    kind: 'plain',
    name,
    cssVariable,
    provider: provider.provider,
    detail: detailOf(provider, options),
    weights: textList(fields.get('weights')),
    styles: textList(fields.get('styles')),
    subsets: textList(fields.get('subsets')),
    fallbacks: textList(fields.get('fallbacks')),
    variants: variantsOf(fields.get('options')),
    advanced: readAdvanced(element),
    code: code.length <= ADVANCED_LIMITS.entryCodeCharsMax ? code : undefined,
  };
}

export function arrayOf(tree: ConfigTree, object: ts.ObjectLiteralExpression, key: string): ts.ArrayLiteralExpression | 'unset' | 'code' {
  const found = effectiveProperty(tree, object, key);
  if (found.kind !== 'property') {
    return found.kind;
  }
  const property = found.property;
  return ts.isPropertyAssignment(property) && ts.isArrayLiteralExpression(property.initializer) ? property.initializer : 'code';
}

function listOf(tree: ConfigTree, array: ts.ArrayLiteralExpression, where: 'fonts' | 'experimental'): ConfigFonts {
  const providers = providersName(tree);
  const entries = array.elements.slice(0, FONT_LIMITS.familiesMax).map((element) => fontOf(element, providers, tree.source));
  return { kind: 'list', where, entries };
}

/** What the config says about fonts. */
export function readConfigFonts(tree: ConfigTree | undefined): ConfigFonts {
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { kind: 'code' };
  }
  const top = arrayOf(tree, options, 'fonts');
  if (top !== 'unset') {
    return top === 'code' ? { kind: 'code' } : listOf(tree, top, 'fonts');
  }
  const experimental = effectiveProperty(tree, options, 'experimental');
  if (experimental.kind === 'unset') {
    return { kind: 'none' };
  }
  if (experimental.kind === 'code' || !ts.isPropertyAssignment(experimental.property) || !ts.isObjectLiteralExpression(experimental.property.initializer)) {
    return { kind: 'code' };
  }
  const nested = arrayOf(tree, experimental.property.initializer, 'fonts');
  if (nested === 'unset') {
    return { kind: 'none' };
  }
  return nested === 'code' ? { kind: 'code' } : listOf(tree, nested, 'experimental');
}

// ---------------------------------------------------------------------------
// Appending a family
// ---------------------------------------------------------------------------

export interface FontEntryVariant {
  readonly weight: string;
  readonly style: string;
  /** Project-relative. */
  readonly file: string;
}

/** A new family, as data: the text is written in the config's own quoting and indentation. */
export type FontEntry = {
  readonly name: string;
  readonly cssVariable: string;
  readonly weights: readonly number[];
  readonly styles: readonly string[];
  /** Written only when the provider takes subsets and some are given. */
  readonly subsets: readonly string[];
  readonly fallbacks: readonly string[];
  /** The local provider's files; empty for every other provider. */
  readonly variants: readonly FontEntryVariant[];
} & ({ readonly provider: 'local' } | OnlineChoice);

function weightCode(weight: string): string {
  return /^\d+$/.test(weight) ? weight : `'${weight}'`;
}

/** The entry's code, its first line unindented and each further line at `base` and deeper. */
export function fontEntryCode(entry: FontEntry, providers: string, layout: { readonly style: TextStyle; readonly base: string }): string {
  const { style, base } = layout;
  const inner = base + style.step;
  const list = (values: readonly string[]): string => `[${values.map((value) => quoted(value, style)).join(', ')}]`;
  const lines = [
    `name: ${quoted(entry.name, style)}`,
    `cssVariable: ${quoted(entry.cssVariable, style)}`,
    `provider: ${providerCallCode(entry, providers, style)}`,
  ];
  if (entry.provider === 'local') {
    const variants = entry.variants.map((variant) => {
      const weight = /^\d+$/.test(variant.weight) ? variant.weight : quoted(variant.weight, style);
      return `${inner}${style.step}${style.step}{ weight: ${weight}, style: ${quoted(variant.style, style)}, src: [${quoted(`./${variant.file}`, style)}] },`;
    });
    lines.push(
      `options: {${style.eol}${inner}${style.step}variants: [${style.eol}${variants.join(style.eol)}${style.eol}${inner}${style.step}],${style.eol}${inner}}`,
    );
  } else {
    lines.push(`weights: [${entry.weights.map((weight) => weightCode(String(weight))).join(', ')}]`, `styles: ${list(entry.styles)}`);
    if (entry.subsets.length > 0) {
      lines.push(`subsets: ${list(entry.subsets)}`);
    }
    const options = providerOptionsCode(entry, style);
    if (options !== undefined) {
      lines.push(`options: ${options}`);
    }
  }
  lines.push(`fallbacks: ${list(entry.fallbacks)}`, `display: ${quoted('swap', style)}`);
  return `{${style.eol}${lines.map((line) => `${inner}${line},`).join(style.eol)}${style.eol}${base}}`;
}

export type AppendFont =
  { readonly kind: 'written'; readonly text: string; readonly added: string } | { readonly kind: 'refused'; readonly reason: 'unusual' | 'taken' };

// The import of `fontProviders`: the name already imported, or an edit adding it to `astro/config`'s import.
export function providersImport(tree: ConfigTree, text: string, style: TextStyle): { readonly name: string; readonly edit: TextEdit | undefined } | undefined {
  const existing = providersName(tree);
  if (existing !== undefined) {
    return { name: existing, edit: undefined };
  }
  if (/\bfontProviders\b/.test(text)) {
    // The name means something else here; importing it again would clash.
    return undefined;
  }
  for (const statement of tree.source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== 'astro/config') {
      continue;
    }
    const bindings = statement.importClause?.namedBindings;
    const last = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.at(-1) : undefined;
    if (last !== undefined) {
      return { name: 'fontProviders', edit: { start: last.end, end: last.end, text: ', fontProviders' } };
    }
  }
  const lastImport = [...tree.source.statements].reverse().find(ts.isImportDeclaration);
  const line = `import { fontProviders } from ${quoted('astro/config', style)}${style.semicolon}`;
  return lastImport === undefined
    ? { name: 'fontProviders', edit: { start: 0, end: 0, text: `${line}${style.eol}` } }
    : { name: 'fontProviders', edit: { start: lastImport.end, end: lastImport.end, text: `${style.eol}${line}` } };
}

function appendToArray(text: string, tree: ConfigTree, array: ts.ArrayLiteralExpression, style: TextStyle, code: (base: string) => string): TextEdit {
  const last = array.elements.at(-1);
  const open = array.getStart(tree.source);
  if (last === undefined) {
    const base = lineIndent(text, open);
    return { start: open, end: array.end, text: `[${style.eol}${base}${style.step}${code(base + style.step)},${style.eol}${base}]` };
  }
  const comma = /^\s*,/.exec(text.slice(last.end))?.[0];
  const at = last.end + (comma?.length ?? 0);
  const indent = lineIndent(text, last.getStart(tree.source));
  return { start: at, end: at, text: `${comma === undefined ? ',' : ''}${style.eol}${indent}${code(indent)}${comma === undefined ? '' : ','}` };
}

/**
 * The config with one more family in its top-level `fonts` list, made when there is none. Refused when the list
 * or the object may be set by code, an entry is code, or the CSS variable is taken.
 */
export function appendFont(text: string, entry: FontEntry): AppendFont {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { kind: 'refused', reason: 'unusual' };
  }
  const before = readConfigFonts(tree);
  if (before.kind === 'code' || (before.kind === 'list' && before.where !== 'fonts')) {
    return { kind: 'refused', reason: 'unusual' };
  }
  const entries = before.kind === 'list' ? before.entries : [];
  if (entries.some((each) => each.kind === 'code')) {
    return { kind: 'refused', reason: 'unusual' };
  }
  if (entries.some((each) => each.kind === 'plain' && each.cssVariable === entry.cssVariable)) {
    return { kind: 'refused', reason: 'taken' };
  }
  const style = styleOf(text);
  const providers = providersImport(tree, text, style);
  if (providers === undefined) {
    return { kind: 'refused', reason: 'unusual' };
  }
  const code = (base: string): string => fontEntryCode(entry, providers.name, { style, base });
  const edits: TextEdit[] = providers.edit === undefined ? [] : [providers.edit];
  const array = arrayOf(tree, options, 'fonts');
  if (typeof array !== 'string') {
    edits.push(appendToArray(text, tree, array, style, code));
  } else if (array === 'unset' && !hasSpread(options) && settingOf(tree, options, 'fonts').kind === 'unset') {
    edits.push(newFontsProperty(text, tree, options, style, code));
  } else {
    return { kind: 'refused', reason: 'unusual' };
  }
  const written = applied(text, edits);
  assert(written !== text, 'An added font changes the config');
  return confirmed(text, written, entry, code(''));
}

function newFontsProperty(text: string, tree: ConfigTree, options: ts.ObjectLiteralExpression, style: TextStyle, code: (base: string) => string): TextEdit {
  const open = options.getStart(tree.source);
  const first = options.properties[0];
  const multiline = first !== undefined && text.slice(open, first.getStart(tree.source)).includes('\n');
  const base = multiline ? lineIndent(text, first.getStart(tree.source)) : lineIndent(text, open) + style.step;
  const property = `fonts: [${style.eol}${base}${style.step}${code(base + style.step)},${style.eol}${base}]`;
  if (first === undefined) {
    const outer = lineIndent(text, open);
    return text.slice(open + 1, options.end - 1).trim() === ''
      ? { start: open, end: options.end, text: `{${style.eol}${base}${property},${style.eol}${outer}}` }
      : { start: open + 1, end: open + 1, text: `${style.eol}${base}${property},` };
  }
  // At the end of the object, after what is already there: a new list never takes the place of a spread's keys.
  const last = options.properties.at(-1);
  assert(last !== undefined, 'An object with a first property has a last one');
  const comma = /^\s*,/.exec(text.slice(last.end))?.[0];
  const at = last.end + (comma?.length ?? 0);
  if (!multiline) {
    return { start: at, end: at, text: `${comma === undefined ? ',' : ''} ${property}${comma === undefined ? '' : ','}` };
  }
  return { start: at, end: at, text: `${comma === undefined ? ',' : ''}${style.eol}${base}${property}${comma === undefined ? '' : ','}` };
}

// The result must read back with every entry that was there unchanged and the new one plain, once.
function confirmed(text: string, written: string, entry: FontEntry, added: string): AppendFont {
  const before = readConfigFonts(readConfigTree(text));
  const after = readConfigFonts(readConfigTree(written));
  if (after.kind !== 'list' || after.where !== 'fonts') {
    return { kind: 'refused', reason: 'unusual' };
  }
  const previous = before.kind === 'list' ? before.entries : [];
  const kept = JSON.stringify(after.entries.slice(0, previous.length)) === JSON.stringify(previous);
  const fresh = after.entries.at(-1);
  const plain =
    fresh?.kind === 'plain' &&
    fresh.cssVariable === entry.cssVariable &&
    fresh.provider === entry.provider &&
    fresh.name === entry.name &&
    sameDetail(fresh.detail, entry);
  const once = after.entries.length === previous.length + 1;
  return kept && plain && once ? { kind: 'written', text: written, added } : { kind: 'refused', reason: 'unusual' };
}

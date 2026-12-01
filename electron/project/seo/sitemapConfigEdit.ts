// Edits to `sitemap({...})` in astro.config, as small insertions and replacements at positions the parser
// reports, so every byte the edit does not own stays as it was. Nothing is reprinted. The result is parsed
// again and read back, and a config this cannot edit with certainty is left untouched (`undefined`).
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import type { ChangeFrequency } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import { hasSpread, integrationCalls, propertyName, propertyOf, readConfigTree, settingOf, type ConfigTree } from './configAst';
import { FILTER_BINDING, filterSource, isManagedExtra, isManagedFilter, SETTINGS_BINDING, type ConfigLanguage } from './sitemapManaged';
import { SITEMAP_PACKAGE } from './sitemapOptions';

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface Style {
  readonly eol: string;
  readonly quote: '"' | "'";
  /** One level of indentation. */
  readonly step: string;
  readonly semicolon: string;
}

function styleOf(text: string): Style {
  const quote = /from\s+"/.test(text) ? '"' : "'";
  const step = /\n(\t|[ ]+)[A-Za-z]/.exec(text)?.[1] ?? '  ';
  const semicolon = /^import\s[^\n]*;\s*$/m.test(text) || !/^import\s/m.test(text) ? ';' : '';
  return { eol: text.includes('\r\n') ? '\r\n' : '\n', quote, step, semicolon };
}

function quoted(value: string, style: Style): string {
  const json = JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
  return style.quote === '"' ? json : `'${json.slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
}

function applied(text: string, edits: readonly Edit[]): string {
  return [...edits]
    .sort((first, second) => second.start - first.start || second.end - first.end)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), text);
}

function lineIndent(text: string, at: number): string {
  const from = text.lastIndexOf('\n', at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(from, at))?.[0] ?? '';
}

// Adds properties at the start of an object, in the object's own layout.
function addProperties(text: string, object: ts.ObjectLiteralExpression, tree: ConfigTree, properties: readonly string[], style: Style): Edit {
  const open = object.getStart(tree.source);
  const first = object.properties[0];
  if (first === undefined) {
    const indent = lineIndent(text, open);
    const inner = text.slice(open + 1, object.end - 1);
    const body = properties.map((property) => `${indent}${style.step}${property},`).join(style.eol);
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

function removeProperty(text: string, object: ts.ObjectLiteralExpression, tree: ConfigTree, property: ts.ObjectLiteralElementLike): Edit {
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

interface Located {
  readonly tree: ConfigTree;
  readonly call: ts.CallExpression;
  readonly options: ts.ObjectLiteralExpression | undefined;
}

// The one direct `sitemap(...)` call whose argument is nothing or a plain object.
function locate(text: string): Located | undefined {
  const tree = readConfigTree(text);
  if (tree === undefined) {
    return undefined;
  }
  const calls = integrationCalls(tree).filter((each) => each.module === SITEMAP_PACKAGE);
  const [only] = calls;
  if (only === undefined || calls.length !== 1 || !only.direct || only.call.arguments.length > 1) {
    return undefined;
  }
  const [argument] = only.call.arguments;
  if (argument !== undefined && !ts.isObjectLiteralExpression(argument)) {
    return undefined;
  }
  return { tree, call: only.call, options: argument };
}

// `sitemap()` has no object yet: the call's parentheses get one.
function withOptions(text: string, located: Located, properties: readonly string[], style: Style): Edit {
  if (located.options !== undefined) {
    return addProperties(text, located.options, located.tree, properties, style);
  }
  const indent = lineIndent(text, located.call.getStart(located.tree.source));
  const body = properties.map((property) => `${indent}${style.step}${property},`).join(style.eol);
  const open = text.indexOf('(', located.call.expression.end) + 1;
  return { start: open, end: located.call.end - 1, text: `{${style.eol}${body}${style.eol}${indent}}` };
}

function checked(text: string, edits: readonly Edit[], expect: (located: Located) => boolean): string | undefined {
  const next = applied(text, edits);
  const located = locate(next);
  return located !== undefined && expect(located) ? next : undefined;
}

/** Sets or removes `changefreq` or `priority`. Only a plain value, or nothing, is replaced. */
export function setSitemapOption(text: string, name: 'changefreq' | 'priority', value: ChangeFrequency | number | undefined): string | undefined {
  const located = locate(text);
  // A value built by code is the site's own; so is anything a spread might set.
  if (located === undefined || (located.options !== undefined && settingOf(located.options, name).kind === 'code')) {
    return undefined;
  }
  const style = styleOf(text);
  const property = located.options === undefined ? undefined : propertyOf(located.options, name);
  const written = typeof value === 'string' ? quoted(value, style) : String(value);
  let edit: Edit;
  if (value === undefined) {
    if (property === undefined || located.options === undefined) {
      return text;
    }
    edit = removeProperty(text, located.options, located.tree, property);
  } else if (property !== undefined && ts.isPropertyAssignment(property)) {
    edit = { start: property.initializer.getStart(located.tree.source), end: property.initializer.end, text: written };
  } else {
    edit = withOptions(text, located, [`${name}: ${written}`], style);
  }
  return checked(text, [edit], (after) => {
    const setting = settingOf(after.options, name);
    return value === undefined ? setting.kind === 'unset' : setting.kind === 'value' && setting.value === value;
  });
}

/** Adds and removes addresses in a `customPages` list that is written out plainly. Kept items keep their text. */
export function setConfigAddresses(text: string, add: readonly string[], remove: readonly string[]): string | undefined {
  const located = locate(text);
  const property = located?.options === undefined ? undefined : propertyOf(located.options, 'customPages');
  if (located === undefined || property === undefined || !ts.isPropertyAssignment(property) || !ts.isArrayLiteralExpression(property.initializer)) {
    return undefined;
  }
  const array = property.initializer;
  const elements = array.elements.filter(ts.isStringLiteralLike);
  if (elements.length !== array.elements.length) {
    return undefined;
  }
  const style = styleOf(text);
  const gone = new Set(remove);
  const kept = elements.filter((element) => !gone.has(element.text));
  const added = add.filter((url) => !kept.some((element) => element.text === url));
  // A comment between items belongs to the person, and rebuilding the list would drop it.
  const between = elements.reduce((rest, element) => rest.replace(element.getText(located.tree.source), ''), array.getText(located.tree.source));
  if (/\/\/|\/\*/.test(between)) {
    return undefined;
  }
  const items = [...kept.map((element) => element.getText(located.tree.source)), ...added.map((url) => quoted(url, style))];
  const multiline = array.getText(located.tree.source).includes('\n');
  const indent = lineIndent(text, property.getStart(located.tree.source));
  const written =
    multiline && items.length > 0
      ? `[${style.eol}${items.map((item) => `${indent}${style.step}${item},`).join(style.eol)}${style.eol}${indent}]`
      : `[${items.join(', ')}]`;
  const expected = [...kept.map((element) => element.text), ...added];
  return checked(text, [{ start: array.getStart(located.tree.source), end: array.end, text: written }], (after) => {
    const setting = settingOf(after.options, 'customPages');
    return setting.kind === 'value' && JSON.stringify(setting.value) === JSON.stringify(expected);
  });
}

function importInsertion(tree: ConfigTree, lines: readonly string[], style: Style): Edit {
  const last = [...tree.source.statements].reverse().find(ts.isImportDeclaration);
  if (last !== undefined) {
    return { start: last.end, end: last.end, text: lines.map((line) => `${style.eol}${line}`).join('') };
  }
  return { start: 0, end: 0, text: `${lines.join(style.eol)}${style.eol}${style.eol}` };
}

function declares(tree: ConfigTree, name: string): boolean {
  return new RegExp(`\\b${name}\\b`).test(tree.source.text);
}

/**
 * Lets Stacki manage the pages and extra addresses of a sitemap: adds the filter and `customPages` only where
 * the config writes neither, so the site's own logic is never replaced. `specifier` is the path the config
 * imports the settings file by.
 */
export function connectSitemap(text: string, settings: { readonly specifier: string; readonly language: ConfigLanguage }): string | undefined {
  const located = locate(text);
  if (located === undefined || (located.options !== undefined && hasSpread(located.options))) {
    return undefined;
  }
  const { tree, options } = located;
  const names = options?.properties.map(propertyName) ?? [];
  const needsFilter = !names.includes('filter');
  const needsPages = !names.includes('customPages');
  if (!needsFilter && !needsPages) {
    return text;
  }
  const filterProperty = options === undefined ? undefined : propertyOf(options, 'filter');
  const pagesProperty = options === undefined ? undefined : propertyOf(options, 'customPages');
  const hasImport =
    (filterProperty !== undefined && ts.isPropertyAssignment(filterProperty) && isManagedFilter(tree, filterProperty.initializer)) ||
    (pagesProperty !== undefined && ts.isPropertyAssignment(pagesProperty) && isManagedExtra(tree, pagesProperty.initializer));
  // A name the config already uses for something else would be redeclared.
  if ((!hasImport && declares(tree, SETTINGS_BINDING)) || (needsFilter && declares(tree, FILTER_BINDING))) {
    return undefined;
  }
  const style = styleOf(text);
  const edits: Edit[] = [];
  const lines: string[] = [];
  if (!hasImport) {
    lines.push(`import ${SETTINGS_BINDING} from ${quoted(settings.specifier, style)} with { type: ${quoted('json', style)} }${style.semicolon}`);
  }
  if (needsFilter) {
    const body = filterSource(settings.language)
      .replaceAll("'", style.quote === '"' ? '"' : "'")
      .split('\n')
      .join(style.eol);
    lines.push('', body);
  }
  edits.push(importInsertion(tree, lines, style));
  const properties = [...(needsFilter ? [`filter: ${FILTER_BINDING}`] : []), ...(needsPages ? [`customPages: ${SETTINGS_BINDING}.extraUrls`] : [])];
  edits.push(withOptions(text, located, properties, style));
  return checked(text, edits, (after) => {
    const filter = after.options === undefined ? undefined : propertyOf(after.options, 'filter');
    const pages = after.options === undefined ? undefined : propertyOf(after.options, 'customPages');
    const filterOk = !needsFilter || (filter !== undefined && ts.isPropertyAssignment(filter) && isManagedFilter(after.tree, filter.initializer));
    return filterOk && (!needsPages || (pages !== undefined && ts.isPropertyAssignment(pages) && isManagedExtra(after.tree, pages.initializer)));
  });
}

export function newSitemapConfig(site: string): string {
  const style = styleOf('');
  return [
    "import { defineConfig } from 'astro/config';",
    "import sitemap from '@astrojs/sitemap';",
    '',
    'export default defineConfig({',
    `  site: ${quoted(site, style)},`,
    '  integrations: [sitemap()],',
    '});',
    '',
  ].join('\n');
}

// Appends `sitemap()` to a written-out integrations array, keeping its layout.
function appendedIntegration(text: string, tree: ConfigTree, array: ts.ArrayLiteralExpression, call: string, style: Style): Edit {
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

/** Switches `sitemap()` on, and writes `site` when the config names none and one is given. */
export function addSitemapIntegration(text: string, site: string | undefined): string | undefined {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return undefined;
  }
  if (integrationCalls(tree).some((each) => each.module === SITEMAP_PACKAGE)) {
    return undefined;
  }
  const style = styleOf(text);
  const existing = tree.imports.find((each) => each.module === SITEMAP_PACKAGE)?.local;
  // A name the config already declares for something else would be declared twice.
  if (existing === undefined && /\b(?:const|let|var|function|class|import)\s+sitemap\b/.test(text)) {
    return undefined;
  }
  const call = `${existing ?? 'sitemap'}()`;
  const edits: Edit[] =
    existing === undefined ? [importInsertion(tree, [`import sitemap from ${quoted(SITEMAP_PACKAGE, style)}${style.semicolon}`], style)] : [];
  const properties: string[] = [];
  const siteSetting = settingOf(options, 'site');
  if (siteSetting.kind === 'unset') {
    if (site === undefined) {
      return undefined;
    }
    properties.push(`site: ${quoted(site, style)}`);
  }
  const integrations = propertyOf(options, 'integrations');
  if (integrations === undefined) {
    if (hasSpread(options)) {
      return undefined;
    }
    properties.push(`integrations: [${call}]`);
  } else if (ts.isPropertyAssignment(integrations) && ts.isArrayLiteralExpression(integrations.initializer)) {
    edits.push(appendedIntegration(text, tree, integrations.initializer, call, style));
  } else {
    return undefined;
  }
  if (properties.length > 0) {
    edits.push(addProperties(text, options, tree, properties, style));
  }
  const written = applied(text, edits);
  assert(written !== text, 'An added integration changes the config');
  // The result must read back as one direct `sitemap()` call.
  return locate(written) === undefined ? undefined : written;
}

// The sitemap's own edits to astro.config, built on the generic ones (astroConfig/configEdit.ts). The result
// is parsed again and read back, and a config this cannot edit with certainty is left untouched (`undefined`).
import ts from 'typescript';
import type { ChangeFrequency } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import { effectiveProperty, hasSpread, integrationCalls, propertyName, readConfigTree, settingOf, type ConfigTree } from '../astroConfig/configAst';
import {
  addIntegration,
  addProperties,
  applied,
  importInsertion,
  lineIndent,
  quoted,
  removeProperty,
  styleOf,
  type TextEdit,
  type TextStyle,
} from '../astroConfig/configEdit';
import { FILTER_BINDING, filterSource, isManagedExtra, isManagedFilter, SETTINGS_BINDING, type ConfigLanguage } from './sitemapManaged';
import { SITEMAP_PACKAGE } from './sitemapOptions';

// The property Astro will see for a key, when one written property decides it.
function effective(tree: ConfigTree, object: ts.ObjectLiteralExpression, key: string): ts.ObjectLiteralElementLike | undefined {
  const found = effectiveProperty(tree, object, key);
  return found.kind === 'property' ? found.property : undefined;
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
function withOptions(text: string, located: Located, properties: readonly string[], style: TextStyle): TextEdit {
  if (located.options !== undefined) {
    return addProperties(text, located.options, located.tree, properties, style);
  }
  const indent = lineIndent(text, located.call.getStart(located.tree.source));
  const body = properties.map((property) => `${indent}${style.step}${property},`).join(style.eol);
  const open = text.indexOf('(', located.call.expression.end) + 1;
  return { start: open, end: located.call.end - 1, text: `{${style.eol}${body}${style.eol}${indent}}` };
}

function checked(text: string, edits: readonly TextEdit[], expect: (located: Located) => boolean): string | undefined {
  const next = applied(text, edits);
  const located = locate(next);
  return located !== undefined && expect(located) ? next : undefined;
}

/** Sets or removes `changefreq` or `priority`. Only a plain value, or nothing, is replaced. */
export function setSitemapOption(text: string, name: 'changefreq' | 'priority', value: ChangeFrequency | number | undefined): string | undefined {
  const located = locate(text);
  // A value built by code is the site's own; so is anything a spread might set.
  if (located === undefined || (located.options !== undefined && settingOf(located.tree, located.options, name).kind === 'code')) {
    return undefined;
  }
  const style = styleOf(text);
  const property = located.options === undefined ? undefined : effective(located.tree, located.options, name);
  const written = typeof value === 'string' ? quoted(value, style) : String(value);
  let edit: TextEdit;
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
    const setting = after.options === undefined ? { kind: 'unset' as const } : settingOf(after.tree, after.options, name);
    return value === undefined ? setting.kind === 'unset' : setting.kind === 'value' && setting.value === value;
  });
}

/** Adds and removes addresses in a `customPages` list that is written out plainly. Kept items keep their text. */
export function setConfigAddresses(text: string, add: readonly string[], remove: readonly string[]): string | undefined {
  const located = locate(text);
  const property = located?.options === undefined ? undefined : effective(located.tree, located.options, 'customPages');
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
    const setting = settingOf(after.tree, after.options, 'customPages');
    return setting.kind === 'value' && JSON.stringify(setting.value) === JSON.stringify(expected);
  });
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
  const filterProperty = options === undefined ? undefined : effective(tree, options, 'filter');
  const pagesProperty = options === undefined ? undefined : effective(tree, options, 'customPages');
  const hasImport =
    (filterProperty !== undefined && ts.isPropertyAssignment(filterProperty) && isManagedFilter(tree, filterProperty.initializer)) ||
    (pagesProperty !== undefined && ts.isPropertyAssignment(pagesProperty) && isManagedExtra(tree, pagesProperty.initializer));
  // A name the config already uses for something else would be redeclared.
  if ((!hasImport && declares(tree, SETTINGS_BINDING)) || (needsFilter && declares(tree, FILTER_BINDING))) {
    return undefined;
  }
  const style = styleOf(text);
  const edits: TextEdit[] = [];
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
    const filter = after.options === undefined ? undefined : effective(after.tree, after.options, 'filter');
    const pages = after.options === undefined ? undefined : effective(after.tree, after.options, 'customPages');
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

/** Switches `sitemap()` on, and writes `site` when the config names none and one is given. */
export function addSitemapIntegration(text: string, site: string | undefined): string | undefined {
  const written = addIntegration(text, { module: SITEMAP_PACKAGE, name: 'sitemap', site, needsSite: true });
  return written !== undefined && locate(written) !== undefined ? written : undefined;
}

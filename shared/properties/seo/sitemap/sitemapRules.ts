// Which pages are left out of a generated sitemap, and the small settings file that says so. When Stacki
// manages a site's @astrojs/sitemap, astro.config imports this file and filters with the same matching rule
// as `isLeftOut` below (the config's own copy of it is written by electron/project/seo/sitemapConnect.ts), so
// an editor changes data only, never configuration code.
//
// A rule is a path as the built address has it, base included. `/thanks` names one page; `/blog/*` names
// `/blog` and everything under it.
import { assert } from '../../../core/assert';
import { list, record } from '../../../core/boundary';
import { SEO_LIMITS } from '../seoLimits';
import { lineValue, webAddress } from '../seoValues';

export interface SitemapSettings {
  readonly exclude: readonly string[];
  readonly extraUrls: readonly string[];
}

export const EMPTY_SITEMAP_SETTINGS: SitemapSettings = { exclude: [], extraUrls: [] };

export function leaveOutRule(input: unknown): string {
  const value = lineValue(input, SEO_LIMITS.pathCharsMax);
  const body = value.endsWith('/*') ? value.slice(0, -2) : value;
  if (!value.startsWith('/') || /[\s*?#\\]/.test(body)) {
    throw new Error('A rule is a path that starts with /, optionally ending in /*');
  }
  return value;
}

export function ruleCovers(rule: string, path: string): boolean {
  assert(rule.startsWith('/'), 'A rule is a path');
  if (rule.endsWith('/*')) {
    return path === rule.slice(0, -2) || path.startsWith(rule.slice(0, -1));
  }
  return path === rule;
}

/** The path a rule is compared with: decoded, with no closing slash except for the root. */
export function rulePath(pathname: string): string {
  assert(pathname.length > 0, 'A compared path is never empty');
  let decoded = pathname;
  try {
    decoded = decodeURI(pathname);
  } catch {
    // A stray `%` is compared as written.
  }
  return decoded.replace(/(.)\/$/, '$1');
}

export function isLeftOut(rules: readonly string[], pathname: string): boolean {
  const path = rulePath(pathname);
  return rules.some((rule) => ruleCovers(rule, path));
}

/**
 * Whether an entry of a list the site keeps in its code (electron/project/seo/sitemapHideList.ts) names this page.
 * The site applies one normaliser to both; slashes aside is how the lists recognised there compare.
 */
export function listNames(entry: string, pathname: string): boolean {
  const trimmed = (value: string): string => value.replace(/^\/+|\/+$/g, '');
  return trimmed(rulePath(entry.startsWith('/') ? entry : `/${entry}`)) === trimmed(rulePath(pathname));
}

function bounded<T>(values: readonly T[]): readonly T[] {
  assert(SEO_LIMITS.rulesMax > 0, 'The settings limit is set');
  if (values.length > SEO_LIMITS.rulesMax) {
    throw new Error('The sitemap settings have too many entries');
  }
  return values;
}

/** The settings file's text as settings; throws when it holds anything the editor would not keep. */
export function parseSitemapSettings(source: string): SitemapSettings {
  if (source.length > SEO_LIMITS.fileCharsMax) {
    throw new Error('The sitemap settings file is too large');
  }
  const input: unknown = JSON.parse(source);
  const value = record(input);
  return {
    exclude: bounded(list(leaveOutRule)(value['exclude'] ?? [])),
    extraUrls: bounded(list(webAddress)(value['extraUrls'] ?? [])),
  };
}

/** The file with these settings; other keys a person added are kept. */
export function printSitemapSettings(source: string | undefined, settings: SitemapSettings): string {
  assert(
    settings.exclude.every((rule) => rule.startsWith('/')),
    'Every written rule is a path',
  );
  const previous: unknown = source === undefined ? {} : JSON.parse(source);
  const indent = source === undefined ? '  ' : (/\n([ \t]+)"/.exec(source)?.[1] ?? '  ');
  return `${JSON.stringify({ ...record(previous), exclude: settings.exclude, extraUrls: settings.extraUrls }, undefined, indent)}\n`;
}

export function changedList(current: readonly string[], add: readonly string[], remove: readonly string[]): readonly string[] {
  assert(add.length <= SEO_LIMITS.rulesMax, 'A change adds a bounded number of entries');
  const gone = new Set(remove);
  const kept = current.filter((value) => !gone.has(value));
  return bounded([...kept, ...add.filter((value) => !kept.includes(value))]);
}

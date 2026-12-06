// An audit's icon, chosen from the words in its name (docs/lint-audits.md, "How an audit's icon is chosen"). Nothing is
// written into the project for it and no rule is listed by id: the table below describes WORDS, and a rule's id (then
// its plugin, then its title) is split into words and matched against it. The first row that matches wins, so the
// rows run from the most specific idea to the most general. A name with no known word takes its category's icon.
//
// Words are whole tokens: `alt` matches `alt-text` and `image-alt`, never `default`; `tag` would never match `stage`.
// A token ending in `s` also matches its singular (`roles` → `role`). A phrase matches consecutive tokens (`z index`).
import type { LintAuditIcon, LintCategory, LintTool } from './lintAuditsTypes';

export interface LintAuditIconInput {
  readonly tool: LintTool;
  readonly ruleId: string;
  readonly plugin?: string;
  readonly category: LintCategory;
  readonly title?: string;
}

/** Which part of the name decided, so a test can tell a word match from the category's fallback. */
export type LintAuditIconSource = 'rule' | 'plugin' | 'title' | 'category';

export interface LintAuditIconChoice {
  readonly icon: LintAuditIcon;
  readonly source: LintAuditIconSource;
}

interface IconRow {
  readonly icon: LintAuditIcon;
  /** Single words. */
  readonly words: readonly string[];
  /** Runs of consecutive words, written with spaces. */
  readonly phrases: readonly string[];
}

// Most specific first; the first row with a match wins.
export const LINT_ICON_WORDS: readonly IconRow[] = [
  { icon: 'contrast', words: ['contrast'], phrases: [] },
  { icon: 'hide', words: ['hidden', 'hide', 'invisible'], phrases: ['aria hidden', 'visually hidden', 'display none'] },
  { icon: 'placeholder', words: ['placeholder', 'lorem', 'ipsum', 'todo', 'fixme', 'dummy'], phrases: [] },
  { icon: 'hash', words: ['id', 'hash'], phrases: ['duplicate id'] },
  { icon: 'image', words: ['alt', 'img', 'image', 'picture', 'figure', 'svg', 'media', 'video', 'caption', 'icon', 'favicon'], phrases: [] },
  { icon: 'droplet', words: ['color', 'colour', 'hex', 'hsl', 'hsla', 'rgb', 'rgba', 'swatch', 'palette', 'oklch', 'oklab'], phrases: [] },
  { icon: 'heading', words: ['heading', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'], phrases: [] },
  { icon: 'layers', words: ['zindex', 'layer', 'stack', 'stacking', 'important', 'specificity'], phrases: ['z index'] },
  { icon: 'variable', words: ['variable', 'token'], phrases: ['custom property', 'strict value', 'design token'] },
  { icon: 'clock', words: ['time', 'timing', 'latency', 'tbt', 'duration', 'delay', 'ttfb', 'cache'], phrases: [] },
  { icon: 'block', words: ['cls', 'layout', 'shift', 'reflow'], phrases: [] },
  { icon: 'chart', words: ['weight', 'byte', 'bytes', 'budget', 'kilobyte', 'resource'], phrases: [] },
  { icon: 'link', words: ['link', 'anchor', 'href', 'url', 'crawlable', 'redirect'], phrases: [] },
  { icon: 'target', words: ['target', 'blank', 'noopener', 'noreferrer', 'rel'], phrases: [] },
  { icon: 'globe', words: ['lang', 'language', 'locale', 'i18n', 'hreflang', 'crawl', 'indexable'], phrases: [] },
  { icon: 'form', words: ['form', 'input', 'label', 'field', 'autocomplete', 'select', 'textarea', 'fieldset'], phrases: [] },
  {
    icon: 'accessibility',
    words: [
      'accessibility',
      'a11y',
      'aria',
      'role',
      'tabindex',
      'focus',
      'focusable',
      'keyboard',
      'key',
      'accesskey',
      'autofocus',
      'screen',
      'reader',
      'iframe',
      'frame',
      'scope',
      'distracting',
      'landmark',
      'bypass',
      'interactive',
      'noninteractive',
      'activedescendant',
    ],
    phrases: [],
  },
  {
    icon: 'gauge',
    words: ['performance', 'speed', 'lcp', 'fcp', 'inp', 'render', 'blocking', 'defer', 'preload', 'bootup', 'insight', 'minified', 'unminified'],
    phrases: ['largest contentful paint', 'first contentful paint', 'speed index'],
  },
  { icon: 'tag', words: ['seo', 'meta', 'title', 'description', 'canonical', 'og', 'twitter', 'robots', 'structured', 'viewport'], phrases: [] },
  { icon: 'text', words: ['font', 'typography', 'text', 'letter', 'word', 'whitespace', 'typeface'], phrases: ['line height'] },
  {
    icon: 'ruler',
    words: ['unit', 'px', 'rem', 'em', 'size', 'width', 'height', 'length', 'spacing', 'margin', 'padding', 'gap', 'radius', 'dimension'],
    phrases: [],
  },
  { icon: 'file', words: ['file', 'filename', 'import', 'export', 'path', 'extension', 'module', 'txt', 'sitemap'], phrases: [] },
  {
    icon: 'braces',
    words: [
      'script',
      'js',
      'javascript',
      'eval',
      'console',
      'debugger',
      'alert',
      'unused',
      'directive',
      'selector',
      'nesting',
      'vendor',
      'prefix',
      'duplicate',
      'property',
      'properties',
      'code',
      'third',
    ],
    phrases: [],
  },
  { icon: 'star', words: ['quality', 'practice'], phrases: ['best practices'] },
];

const CATEGORY_ICONS: Readonly<Record<LintCategory, LintAuditIcon>> = {
  accessibility: 'accessibility',
  seo: 'tag',
  performance: 'gauge',
  'best-practices': 'star',
  css: 'variable',
  code: 'braces',
};

/**
 * The words of a name, lower-cased: split at `/ - _ . : @`, spaces and other punctuation, and where a lower-case
 * letter meets an upper-case one (`noAriaHidden` → no, aria, hidden). Digits stay with their letters (`h1`, `a11y`).
 */
export function lintNameWords(name: string): readonly string[] {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return spaced
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0);
}

function matches(row: IconRow, words: readonly string[], wordSet: ReadonlySet<string>): boolean {
  for (const word of row.words) {
    if (wordSet.has(word)) {
      return true;
    }
  }
  if (row.phrases.length === 0) {
    return false;
  }
  const joined = ` ${words.join(' ')} `;
  return row.phrases.some((phrase) => joined.includes(` ${phrase} `));
}

/** Each word, and each word ending in `s` without it, so `roles` meets `role` and `colors` meets `color`. */
function withStems(words: readonly string[]): ReadonlySet<string> {
  const set = new Set<string>();
  for (const word of words) {
    set.add(word);
    set.add(singularOf(word));
  }
  return set;
}

function singularOf(word: string): string {
  return word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
}

function rowFor(name: string): LintAuditIcon | undefined {
  const words = lintNameWords(name);
  if (words.length === 0) {
    return undefined;
  }
  const stems = withStems(words);
  // Phrases are matched on the singular words too, so `best practices` and `best practice` both read.
  const singular = words.map(singularOf);
  return LINT_ICON_WORDS.find((row) => matches(row, words, stems) || matches(row, singular, stems))?.icon;
}

/** The icon and which part of the name chose it. Total: any input gives one of the panel's icons. */
export function chooseLintAuditIcon(input: LintAuditIconInput): LintAuditIconChoice {
  const byRule = rowFor(input.ruleId);
  if (byRule !== undefined) {
    return { icon: byRule, source: 'rule' };
  }
  const byPlugin = input.plugin === undefined ? undefined : rowFor(input.plugin);
  if (byPlugin !== undefined) {
    return { icon: byPlugin, source: 'plugin' };
  }
  const byTitle = input.title === undefined ? undefined : rowFor(input.title);
  if (byTitle !== undefined) {
    return { icon: byTitle, source: 'title' };
  }
  return { icon: CATEGORY_ICONS[input.category], source: 'category' };
}

export function lintAuditIcon(input: LintAuditIconInput): LintAuditIcon {
  return chooseLintAuditIcon(input).icon;
}

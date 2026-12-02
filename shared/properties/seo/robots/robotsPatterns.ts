// Path rules in plain words (owner request, 2026-12-02): "A folder and everything inside it", "Starts with", "Ends
// with", "Contains" and "Exactly this page", each written as the robots.txt path Google and Bing honour. Their
// grammar has two marks only: `*` for any run of characters and a closing `$` for the end of the address; a path
// starts with `/`. A pattern is built from what a person types, and read back from a file's path to name it in the
// same words; a path no pattern says exactly is shown as itself. Pure, so the editor, the host and tests share it.
import { assert } from '../../../core/assert';
import { err, ok, type Result } from '../../../core/result';
import { SEO_LIMITS } from '../seoLimits';
import { pathMatches } from './robotsAccess';

export const RULE_PATTERNS = ['folder', 'starts', 'ends', 'contains', 'exact'] as const;
export type RulePattern = (typeof RULE_PATTERNS)[number];

/** How a rule's path reads: one of the patterns with the words it holds, the whole site, or a path said as itself. */
export type RuleShape =
  { readonly kind: 'pattern'; readonly pattern: RulePattern; readonly text: string } | { readonly kind: 'site' } | { readonly kind: 'custom' };

/** Why typed words make no path: nothing typed, a mark the pattern writes itself, or past the length bound. */
export type PatternRefusal = 'empty' | 'marks' | 'long' | 'space';

// The pattern's own marks are the pattern's to write: words typed for "Ends with" never hold `*` or `$`.
const MARKS = /[*$]/;
// A robots.txt value ends at a space or a comment mark.
const BREAKS = /[\s#]/;

function slashed(text: string): string {
  return text.startsWith('/') ? text : `/${text}`;
}

/** The robots.txt path for `pattern` and the words typed for it, or why there is none. */
export function patternPath(pattern: RulePattern, typed: string): Result<string, PatternRefusal> {
  const text = typed.trim();
  if (text.length === 0) {
    return err('empty');
  }
  if (MARKS.test(text)) {
    return err('marks');
  }
  if (BREAKS.test(text)) {
    return err('space');
  }
  let path: string;
  switch (pattern) {
    case 'folder': {
      const inner = text.replace(/^\/+/, '').replace(/\/+$/, '');
      if (inner.length === 0) {
        return err('empty');
      }
      path = `/${inner}/`;
      break;
    }
    case 'starts':
      path = slashed(text);
      break;
    case 'ends':
      path = `/*${text}$`;
      break;
    case 'contains':
      path = `/*${text}`;
      break;
    case 'exact':
      path = `${slashed(text)}$`;
      break;
    default: {
      const exhaustive: never = pattern;
      return exhaustive;
    }
  }
  if (path.length > SEO_LIMITS.pathCharsMax) {
    return err('long');
  }
  assert(path.startsWith('/'), 'patternPath: a path starts with a slash');
  assert(validPattern(path), 'patternPath: a built path keeps the grammar');
  return ok(path);
}

/**
 * Whether a path keeps the grammar crawlers honour: it starts with `/`, holds no space or `#`, has `$` only at its
 * end, and fits the length bound. A file may hold other paths; this is the bar for one the editor writes.
 */
export function validPattern(path: string): boolean {
  if (!path.startsWith('/')) {
    return false;
  }
  if (path.length > SEO_LIMITS.pathCharsMax) {
    return false;
  }
  if (BREAKS.test(path)) {
    return false;
  }
  const dollar = path.indexOf('$');
  return dollar < 0 || dollar === path.length - 1;
}

/** The plain words for a path: the pattern that writes exactly it, else the whole site, else itself. */
export function shapeOf(path: string): RuleShape {
  if (path === '/' || path === '/*') {
    return { kind: 'site' };
  }
  const ends = /^\/\*([^*$]+)\$$/.exec(path);
  if (ends?.[1] !== undefined) {
    return { kind: 'pattern', pattern: 'ends', text: ends[1] };
  }
  const contains = /^\/\*([^*$]+)$/.exec(path);
  if (contains?.[1] !== undefined) {
    return { kind: 'pattern', pattern: 'contains', text: contains[1] };
  }
  const exact = /^(\/[^*$]*)\$$/.exec(path);
  if (exact?.[1] !== undefined) {
    return { kind: 'pattern', pattern: 'exact', text: exact[1] };
  }
  if (/^\/[^*$]+\/$/.test(path)) {
    return { kind: 'pattern', pattern: 'folder', text: path };
  }
  if (/^\/[^*$]+$/.test(path)) {
    return { kind: 'pattern', pattern: 'starts', text: path };
  }
  return { kind: 'custom' };
}

/** The project pages a rule's path matches, counted in full and listed up to `shownMax`. */
export function pagesMatching(path: string, pages: readonly string[], shownMax: number): { readonly count: number; readonly shown: readonly string[] } {
  assert(Number.isSafeInteger(shownMax), 'pagesMatching: a whole number shown');
  assert(shownMax >= 0, 'pagesMatching: a count shown is never negative');
  const shown: string[] = [];
  let count = 0;
  if (path.length === 0) {
    return { count, shown };
  }
  for (const page of pages.slice(0, SEO_LIMITS.pagesMax)) {
    if (page.startsWith('/') && pathMatches(path, page)) {
      count += 1;
      if (shown.length < shownMax) {
        shown.push(page);
      }
    }
  }
  return { count, shown };
}

/** What a group's rules leave everything else at: its whole-site rule's kind, else allowed (no rule allows). */
export function groupBase(rules: readonly { readonly kind: 'allow' | 'disallow'; readonly path: string }[]): 'allow' | 'disallow' {
  // Of several whole-site rules, Allow wins a tie, as for any two matching rules of one length.
  const whole = rules.filter((rule) => rule.path === '/' || rule.path === '/*');
  return whole.length > 0 && whole.every((rule) => rule.kind === 'disallow') ? 'disallow' : 'allow';
}

/** The useful default for a new rule: the opposite of what the group already does with everything. */
export function defaultRuleKind(base: 'allow' | 'disallow'): 'allow' | 'disallow' {
  return base === 'allow' ? 'disallow' : 'allow';
}

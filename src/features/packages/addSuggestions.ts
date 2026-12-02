// What "Add a package" offers before anything is typed (owner, 2026-12-02): a short list of what designers add,
// grouped by what it is for, then Astro's own add-ons. Fonts are not installed from here: the Fonts screen chooses,
// downloads and wires them, so the Fonts entry opens it. A typed, bounded constant; the words are in i18n.
import { assert } from '../../../shared/core/assert';
import type { MessageKey } from '../../lib/i18n/localeContext';

export const SUGGESTION_GROUPS = ['animation', 'ui', 'icons', 'forms', 'images'] as const;
export type SuggestionGroup = (typeof SUGGESTION_GROUPS)[number];

export type Suggestion =
  /** A package from the public registry: opened like a search result, reviewed before it is installed. */
  | { readonly kind: 'package'; readonly name: string; readonly group: SuggestionGroup; readonly purpose: MessageKey }
  /** Opens another screen that does the job better than a bare install. */
  | { readonly kind: 'fonts'; readonly group: SuggestionGroup; readonly purpose: MessageKey };

/** The list stays short enough to read at a glance. */
export const SUGGESTIONS_MAX = 16;

export const SUGGESTIONS: readonly Suggestion[] = [
  { kind: 'package', name: 'gsap', group: 'animation', purpose: 'packages.suggest.gsap' },
  { kind: 'package', name: 'motion', group: 'animation', purpose: 'packages.suggest.motion' },
  { kind: 'package', name: 'lenis', group: 'animation', purpose: 'packages.suggest.lenis' },
  { kind: 'package', name: 'tailwindcss', group: 'ui', purpose: 'packages.suggest.tailwindcss' },
  { kind: 'package', name: 'sass', group: 'ui', purpose: 'packages.suggest.sass' },
  { kind: 'package', name: 'lucide', group: 'icons', purpose: 'packages.suggest.lucide' },
  { kind: 'fonts', group: 'icons', purpose: 'packages.suggest.fonts' },
  { kind: 'package', name: 'zod', group: 'forms', purpose: 'packages.suggest.zod' },
  { kind: 'package', name: 'sharp', group: 'images', purpose: 'packages.suggest.sharp' },
];

export const GROUP_KEYS: Readonly<Record<SuggestionGroup, MessageKey>> = {
  animation: 'packages.suggest.group.animation',
  ui: 'packages.suggest.group.ui',
  icons: 'packages.suggest.group.icons',
  forms: 'packages.suggest.group.forms',
  images: 'packages.suggest.group.images',
};

/** The suggestions of each group, in the groups' order; a group with none is left out. */
export function suggestionsByGroup(
  list: readonly Suggestion[] = SUGGESTIONS,
): readonly { readonly group: SuggestionGroup; readonly items: readonly Suggestion[] }[] {
  assert(list.length <= SUGGESTIONS_MAX, 'suggestionsByGroup: the list is bounded');
  const groups = SUGGESTION_GROUPS.flatMap((group) => {
    const items = list.filter((item) => item.group === group);
    return items.length === 0 ? [] : [{ group, items }];
  });
  assert(groups.reduce((total, each) => total + each.items.length, 0) === list.length, 'suggestionsByGroup: every suggestion is in its group');
  return groups;
}

/**
 * Packages known to need their own setup step (an install script) to work: a native binary is fetched or built
 * there. With scripts blocked they install but fail at build time, so the review says so and offers to allow the
 * step for that one install (off by default).
 */
export const NEEDS_SETUP: ReadonlySet<string> = new Set(['sharp', 'esbuild', '@swc/core', 'better-sqlite3', 'puppeteer', 'canvas', 'bcrypt', 'sqlite3']);

/** Few weekly downloads: told as a quiet caution, never a block. */
export const FEW_DOWNLOADS_WEEKLY_MAX = 500;

/** First published less than this long ago: told as a quiet caution, never a block. */
export const VERY_NEW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** True when `firstPublished` (ISO 8601) is under VERY_NEW_DAYS before `now`; an unknown or unreadable date is not new. */
export function isVeryNew(firstPublished: string | undefined, now: number): boolean {
  assert(Number.isFinite(now), 'isVeryNew: now is a time');
  if (firstPublished === undefined) {
    return false;
  }
  const at = Date.parse(firstPublished);
  if (Number.isNaN(at)) {
    return false;
  }
  const ageMs = now - at;
  assert(Number.isFinite(ageMs), 'isVeryNew: the age is a number');
  return ageMs >= 0 && ageMs < VERY_NEW_DAYS * DAY_MS;
}

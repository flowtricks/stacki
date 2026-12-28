// The bounds of the Frontmatter manager (AGENTS.md §10). A page past one of them still opens and edits as code: the
// manager lists what fits and says the rest is in the code, it never truncates what it writes.
import { PLATFORM_LIMITS } from '../../core/limits';

export const FRONTMATTER_MANAGER_LIMITS = {
  /** Imports listed across the Assets, Components and Other files sections: every one (AGENTS.md rule 11). */
  importsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Top-level declarations listed in the Variables section. */
  variablesMax: 200,
  /** How deep a value is read as data: `[{ links: [{ label }] }]` is three. Deeper is "Set in code". */
  valueDepthMax: 4,
  /**
   * How deep a value a prop holds is lined up with its new value (mergedValueText). The user's own data, so nothing is
   * refused past it: a literal nested deeper is one piece of code, kept as written. It only keeps the recursion's stack
   * small, and is far past what a person writes in an attribute.
   */
  mergeDepthMax: 200,
  /** How deep code kept as a cell sits in such a value: one level below the deepest literal, mergeDepthMax + 1. */
  mergeCellDepthMax: 201,
  /** Items or fields one literal may hold and still be read as data. */
  valueEntriesMax: 500,
  /** Characters in one string value read as data. */
  valueCharsMax: 20_000,
  /** Characters of frontmatter read: any length (AGENTS.md rule 11), the string ceiling. */
  frontmatterCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Places one name is listed as used, for a tooltip or a consent; the count stays exact. */
  usagesListedMax: 50,
  /** Thumbnails drawn at once: rows past this show their file icon until the list is expanded. */
  thumbnailsVisibleMax: 24,
  /** Characters of a variable's source shown in a tooltip. */
  sourceExcerptCharsMax: 400,
  /** Characters of one line quoted in a usage list. */
  usageExcerptCharsMax: 80,
  /** Names tried when a new binding needs one that is not taken. */
  uniqueNameAttemptsMax: 1000,
} as const satisfies Record<string, number>;

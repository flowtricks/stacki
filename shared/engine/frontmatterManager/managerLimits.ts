// The bounds of the Frontmatter manager (AGENTS.md §10). A page past one of them still opens and edits as code: the
// manager lists what fits and says the rest is in the code, it never truncates what it writes.

export const FRONTMATTER_MANAGER_LIMITS = {
  /** Imports listed across the Assets, Components and Other files sections. */
  importsMax: 500,
  /** Top-level declarations listed in the Variables section. */
  variablesMax: 200,
  /** How deep a value is read as data: `[{ links: [{ label }] }]` is three. Deeper is "Set in code". */
  valueDepthMax: 4,
  /** Items or fields one literal may hold and still be read as data. */
  valueEntriesMax: 500,
  /** Characters in one string value read as data. */
  valueCharsMax: 20_000,
  /** Characters of frontmatter read at all: past this the manager shows nothing and Edit code stays. */
  frontmatterCharsMax: 200_000,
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

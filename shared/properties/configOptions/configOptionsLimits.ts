// The bounds of the Config screen (Settings > Config), each checked where its values enter: the option catalog,
// what the host reads from a project's astro.config, and what a request or a reply may carry. They bound Stacki's own
// catalog and history only: what a project's config holds (values, lists, code) has no limit (AGENTS.md rule 11).
export const CONFIG_OPTIONS_LIMITS = {
  /** Options the catalog lists: Astro's schema leaves (93 in 7.4.13) and the curated Vite options, with room to grow. */
  optionsMax: 256,
  /** Segments of an option's path: `vite.build.cssTarget` is three. */
  pathSegmentsMax: 4,
  /** An option's id, its dotted path. */
  pathCharsMax: 128,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
  /** Synonyms one option may be found by. */
  synonymsMax: 12,
} as const satisfies Record<string, number>;

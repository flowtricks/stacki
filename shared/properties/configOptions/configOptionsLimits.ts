// The bounds of the Config screen (Settings > Config), each checked where its values enter: the option catalog,
// what the host reads from a project's astro.config, and what a request or a reply may carry. AGENTS.md §10: a
// value past a bound is refused at the door, never trimmed silently into something else.
export const CONFIG_OPTIONS_LIMITS = {
  /** Options the catalog lists: Astro's schema leaves (93 in 7.4.13) and the curated Vite options, with room to grow. */
  optionsMax: 256,
  /** A typed value: an address, a path, a browser target, one alias. */
  valueCharsMax: 2048,
  /** Items of a written list: hosts, packages, browser targets. */
  listItemsMax: 64,
  /** Entries of a key/value setting: aliases, fallbacks. */
  mapEntriesMax: 64,
  /** One key of a key/value setting. */
  keyCharsMax: 256,
  /** Segments of an option's path: `vite.build.cssTarget` is three. */
  pathSegmentsMax: 4,
  /** An option's id, its dotted path. */
  pathCharsMax: 128,
  /** The code shown for one option or group ("Set in code" and the `{}` view): longer code is cut with "…". */
  snippetCharsMax: 4000,
  /**
   * Options changed by one request. A section dialog sends every edit made in it, or its "Reset section", as one
   * request (one review, one undo step); the largest section, Vite, has 17 options the screen writes.
   */
  changesMax: 24,
  /** Vite plugin calls listed by name. */
  pluginsMax: 64,
  /** Environment variable names listed from `env.schema`. */
  envNamesMax: 128,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
  /** The whole-file `{}` view's text. */
  sourceCharsMax: 1_000_000,
  /** How deeply a value written as code is followed (a list inside an object inside a list). */
  depthMax: 8,
  /** Synonyms one option may be found by. */
  synonymsMax: 12,
} as const satisfies Record<string, number>;

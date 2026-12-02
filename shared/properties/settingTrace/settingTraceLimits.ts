// The bounds of tracing a setting to its source, each checked where its values enter: what the host reads while
// following names through a project's files, and what a request or a reply may carry.
export const SETTING_TRACE_LIMITS = {
  /** Names followed from a setting to its value: `site` → `SITE_URL` → its import → its declaration is three. */
  hopsMax: 8,
  /** Files read while following one setting, astro.config included. */
  filesReadMax: 12,
  /** One source file read while following names; a larger file stops the trace as `too-large`. */
  sourceCharsMax: 512_000,
  /** The deepest path any settings screen asks for (`['i18n', 'routing', 'prefixDefaultLocale']`). */
  pathSegmentsMax: 4,
  keyCharsMax: 128,
  /** A label on a chip: a name or a key path. */
  labelCharsMax: 200,
  /** A project-relative file named in a reply or request. */
  filePathCharsMax: 500,
  /** A value shown, and a value a literal may be changed to. */
  valueCharsMax: 2048,
  /** A literal token as written, quotes and escapes included. */
  literalCharsMax: 8192,
  /** A list or object shown as one line. */
  summaryCharsMax: 200,
  /** Environment files read for one variable: .env and its mode and local variants. */
  envFilesMax: 6,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

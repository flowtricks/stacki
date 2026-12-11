// The few numbers the CSV/TSV codec uses. None bounds a file: a person's table of any size is read, edited and
// written (AGENTS.md rule 11); the only ceiling is the longest string the platform holds (PLATFORM_LIMITS).

export const CSV_LIMITS = {
  /** Characters read to guess the delimiter: a guess needs a prefix, and the whole file is then read with it. */
  sniffCharsMax: 64 * 1024,
  /** Rows read to guess the delimiter. */
  sniffRecordsMax: 50,
  /** Characters a value may average before its column reads as long text. */
  longTextCharsMin: 200,
  /** UTF-8 bytes of the generated loader file written into a project (about 12 KB today). */
  loaderSourceBytesMax: 16 * 1024,
} as const satisfies Record<string, number>;

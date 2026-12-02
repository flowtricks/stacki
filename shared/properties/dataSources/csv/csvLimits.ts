// Every bound the CSV/TSV codec enforces, beside the code that enforces it (AGENTS.md §10).
//
// These live here rather than in `shared/core/limits.ts` because only this codec reads them,
// and the numbers match the data-source plan's DATA_SOURCE_LIMITS so a file Stacki can edit is
// a file a sheet link or the generated loader can also read. The generated loader
// (csvLoaderSource.ts) states the same numbers in its own text; the parity test pins them.

export const CSV_LIMITS = {
  /** UTF-8 bytes in one file, BOM included. Matches the guarded fetch's body cap. */
  bytesMax: 8 * 1024 * 1024,
  /** Data rows, header excluded. Past it parsing fails; a build is never silently truncated. */
  rowsMax: 5_000,
  /** Fields in any one row, header included. Matches the CMS table's column cap. */
  columnsMax: 64,
  /** Characters in one cell's value (after quotes are removed). */
  cellCharsMax: 10_000,
  /** Characters in one column name, after trimming. */
  headerCharsMax: 128,
  /** Empty lines anywhere in the file. They are kept on write, but each costs a record. */
  blankLinesMax: 1_000,
  /** Characters read to guess the delimiter. */
  sniffCharsMax: 64 * 1024,
  /** Rows read to guess the delimiter. */
  sniffRecordsMax: 50,
  /** Non-empty values read to guess a column's type. */
  typeSampleValuesMax: 200,
  /** Characters a value may average before its column reads as long text. */
  longTextCharsMin: 200,
  /** Edits in one batch. One undo step is one batch. */
  editsMax: 10_000,
  /** UTF-8 bytes of the generated loader file written into a project (about 12.4 KB today). */
  loaderSourceBytesMax: 16 * 1024,
} as const satisfies Record<string, number>;

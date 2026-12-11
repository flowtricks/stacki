// The bounds of the Fonts screen. There is none on the person's own fonts: any number of families, files, uses and
// styles, of any size, is read, shown and written (AGENTS.md rule 11). What is left is not their content: how long
// the separate reading process may take and how much memory it has, the guard against a file that decompresses
// without end, how long app-held copies are kept, and the size past which the screen says a file slows the page.
export const FONT_LIMITS = {
  /** A file this large still works but slows the page: the screen says so. */
  fileBytesSlow: 500 * 1024,
  /**
   * What a WOFF2 or WOFF file may expand to while its tables are read: this many times its own size, and never
   * less than `inflatedBytesFloor`. Real fonts expand a few times over; far past that is a decompression bomb.
   */
  inflatedRatioMax: 200,
  inflatedBytesFloor: 64 * 1024 * 1024,
  /** Undo steps the host keeps, oldest forgotten first. */
  undoEntriesMax: 32,
  /** How long an uploaded file waits to be confirmed. */
  stagedMsMax: 30 * 60 * 1000,
  /** How long a font file may take to read in the separate reading process before it is stopped. */
  parseMsMax: 4_000,
  /** The reading process's heap. */
  parseHeapMegabytesMax: 256,
} as const satisfies Record<string, number>;

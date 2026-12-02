// The bounds of the Fonts screen, beside the parsers that enforce them (AGENTS.md §10). The upload limits are
// the owner's approved choices (docs/fonts.md): 20 MB a file matches hosted Studio's asset upload limit.
export const FONT_LIMITS = {
  /** One uploaded font file. */
  fileBytesMax: 20 * 1024 * 1024,
  /** Files added in one go. */
  batchFilesMax: 20,
  /** All the files added in one go. */
  batchBytesMax: 100 * 1024 * 1024,
  /** A file this large still works but slows the page: the screen says so. */
  fileBytesSlow: 500 * 1024,
  /** What a WOFF2 or WOFF file may expand to while its tables are read. */
  inflatedBytesMax: 64 * 1024 * 1024,
  /** Tables of one font file; real fonts have a few dozen. */
  tablesMax: 128,
  /** Name records read from one font's name table. */
  nameRecordsMax: 1_024,
  /** Variation axes read from one font. */
  axesMax: 32,
  /** A family name, a style name, a CSS variable. */
  nameCharsMax: 100,
  /** License text kept from inside a font file. */
  licenseCharsMax: 2_000,
  /** Families one astro.config lists that are described. */
  familiesMax: 200,
  /** Faces (files) of one family. */
  facesMax: 64,
  /** Weights, styles, subsets or fallbacks one family lists. */
  valuesMax: 32,
  /** `<Font>` tags, places a font is used and problems listed. */
  usesMax: 2_000,
  problemsMax: 500,
  /** Files read while looking for fonts and their uses, and one file's size. */
  filesScannedMax: 20_000,
  fileCharsMax: 1_000_000,
  folderDepthMax: 16,
  /** Imports followed from a page to the component that writes its head. */
  importDepthMax: 12,
  /** Undo steps the host keeps, oldest forgotten first. */
  undoEntriesMax: 32,
  /** Uploaded files waiting to be confirmed, and how long they wait. */
  stagedFilesMax: 40,
  stagedMsMax: 30 * 60 * 1000,
  /** Files one change writes: a setup's uploads plus the config, a head, stylesheets and files taken out. */
  changesMax: 64,
  /** Notes one review lists (styles that still name a font, weights in use). */
  notesMax: 200,
  /** Font files one change deletes; their bytes are kept for undo and for the recovery journal. */
  deletedFilesMax: 64,
  deletedBytesMax: 100 * 1024 * 1024,
  /** Role variables described. */
  rolesMax: 200,
  /** How long a font file may take to read in the separate reading process before it is stopped. */
  parseMsMax: 4_000,
  /** The reading process's heap. */
  parseHeapMegabytesMax: 256,
} as const satisfies Record<string, number>;

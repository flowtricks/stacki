// The bounds of the Redirects screen, each checked where its values enter: a hosting file is read only up to
// these, and a request or reply that names more is refused at the boundary. A person's redirects are never cut to a
// count (AGENTS.md: never cap user content): the one real bound is a file's size, and the counts below follow from it.
// A line is at least its line break, so a 512 KiB file holds at most 524,289 lines; the shortest rule, `/a /b` and its
// break, is 6 characters, so it holds at most 87,382 rules. The counts are set there, so any file that can be read is
// listed whole.
const FILE_CHARS_MAX = 512 * 1024;
const LINES_MAX = FILE_CHARS_MAX + 1;
const RULES_MAX = Math.ceil(FILE_CHARS_MAX / 6) + 1;

export const REDIRECT_LIMITS = {
  /** Rules read from one source: every rule a readable file can hold. */
  rulesMax: RULES_MAX,
  /** Lines read from one `_redirects` file (comments and blank lines count): every line a readable file can hold. */
  linesMax: LINES_MAX,
  /** Characters of one hosting file read (`_redirects`, vercel.json, netlify.toml, .htaccess). */
  fileCharsMax: FILE_CHARS_MAX,
  /** An old or new address. */
  addressCharsMax: 2048,
  /** One line of `_redirects` as written, extras included. */
  lineCharsMax: 4096,
  /** Read-only sources shown beside the editable one. */
  otherSourcesMax: 6,
  /** Problems reported for one list: at most one of each kind for every rule. */
  problemsMax: RULES_MAX * 7,
  /** Page addresses handed to the screen for the "no page here" check. */
  pagesMax: 2000,
  /** Steps followed through a chain of redirects before it is called a loop. */
  chainStepsMax: 64,
  /** Rules one pasted list may add at once: every rule a readable file can hold. */
  importRowsMax: RULES_MAX,
  /** Characters of one pasted list. */
  importCharsMax: 256 * 1024,
  /** Pattern pages (`/blog/[slug]`) handed to the screen. */
  routesMax: 500,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

// The bounds of the Redirects screen, each checked where its values enter: a hosting file is read only up to
// these, and a request or reply that names more is refused at the boundary.
export const REDIRECT_LIMITS = {
  /** Rules read from one source; a longer file is shown up to here and edited only in code. */
  rulesMax: 2000,
  /** Lines read from one `_redirects` file (comments and blank lines count). */
  linesMax: 4000,
  /** Characters of one hosting file read (`_redirects`, vercel.json, netlify.toml, .htaccess). */
  fileCharsMax: 512 * 1024,
  /** An old or new address. */
  addressCharsMax: 2048,
  /** One line of `_redirects` as written, extras included. */
  lineCharsMax: 4096,
  /** Read-only sources shown beside the editable one. */
  otherSourcesMax: 6,
  /** Problems reported for one list. */
  problemsMax: 500,
  /** Page addresses handed to the screen for the "no page here" check. */
  pagesMax: 2000,
  /** Steps followed through a chain of redirects before it is called a loop. */
  chainStepsMax: 64,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

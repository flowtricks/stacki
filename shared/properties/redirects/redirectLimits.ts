// The bounds of the Redirects screen. A person's redirects are never cut to a count or a size (AGENTS.md: never cap
// user content): a `_redirects` file, a hosting file or a pasted list is read whole, however long, and every loop over
// it is bounded by the input itself. What stays bounded is what is not their content: the length of one address a
// host can serve, the read-only sources listed beside the list, and the undo steps kept.
export const REDIRECT_LIMITS = {
  /** An old or new address: a host refuses longer ones, so a longer typed one is refused where it is typed. */
  addressCharsMax: 2048,
  /** One line of `_redirects` read as a rule; a longer line is kept exactly as written, never cut. */
  lineCharsMax: 4096,
  /** Read-only sources shown beside the editable one: one per kind of hosting file, of which there are five. */
  otherSourcesMax: 6,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

// The bounds of the Redirects screen. A person's redirects are never cut to a count or a size (AGENTS.md rule 11):
// a `_redirects` file, a hosting file or a pasted list is read whole, however long, and every loop over it is bounded
// by the input itself. What stays bounded is what is not their content: the longest address a browser can follow, the
// read-only sources listed beside the list, and the undo steps kept.
import { PLATFORM_LIMITS } from '../../core/limits';

export const REDIRECT_LIMITS = {
  /** An old or new address: 2 MiB, the longest URL Chromium opens (a browser can follow no longer redirect). */
  addressCharsMax: 2 * 1024 * 1024,
  /** One line of `_redirects` read as a rule, extras included: the string ceiling, so no line is too long to read. */
  lineCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Read-only sources shown beside the editable one: one per kind of hosting file, of which there are five. */
  otherSourcesMax: 6,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

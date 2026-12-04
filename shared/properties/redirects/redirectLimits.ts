// The bounds of the Redirects screen, each checked where its values enter. A project's redirects are its own content,
// so a file, its lines, its rules and its problems are read whole, of any size (AGENTS.md rule 11): those bounds are
// the platform's own ceilings. The rest are a screen's choices (how many other sources it shows) or a history's depth.
import { PLATFORM_LIMITS } from '../../core/limits';

export const REDIRECT_LIMITS = {
  /** Rules read from one source: as many as an array holds. */
  rulesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Lines read from one `_redirects` file (comments and blank lines count): as many as an array holds. */
  linesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Characters of one hosting file read (`_redirects`, vercel.json, netlify.toml, .htaccess): the string ceiling. */
  fileCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** An old or new address: 2 MiB, the longest URL Chromium opens (a browser can follow no longer redirect). */
  addressCharsMax: 2 * 1024 * 1024,
  /** One line of `_redirects` as written, extras included: the string ceiling. */
  lineCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Read-only sources shown beside the editable one. */
  otherSourcesMax: 6,
  /** Problems reported for one list: every one there is. */
  problemsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Page addresses handed to the screen for the "no page here" check: every page of the site. */
  pagesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

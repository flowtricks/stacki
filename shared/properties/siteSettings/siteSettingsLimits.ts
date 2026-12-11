import { PLATFORM_LIMITS } from '../../core/limits';

// The bounds of the Site settings screen, each checked where its values enter: what the host reads from a
// project, and what a request or a reply may carry.
export const SITE_SETTINGS_LIMITS = {
  /** Example addresses shown before a change to how addresses are made. */
  examplesMax: 4,
  /** Files read while looking for what a change affects: every page and public file of the project (AGENTS.md rule 11). */
  filesScannedMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
  /** The `{}` view's text: the whole config, of any size, up to the string ceiling. */
  sourceCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const satisfies Record<string, number>;

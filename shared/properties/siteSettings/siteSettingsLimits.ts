import { PLATFORM_LIMITS } from '../../core/limits';

// The bounds of the Site settings screen, each checked where its values enter: what the host reads from a
// project, and what a request or a reply may carry.
export const SITE_SETTINGS_LIMITS = {
  /** A typed value: the site's address, a base path, a locale or an image domain. */
  valueCharsMax: 2048,
  /** Items of a written list: locales, image domains. */
  listItemsMax: 64,
  /** Settings changed by one request: a language setup writes its default and its list together. */
  changesMax: 8,
  /** Add-ons listed by name. */
  integrationsMax: 64,
  /** Environment variable names listed from `env.schema`. */
  envNamesMax: 128,
  /** Example addresses shown before a change to how addresses are made. */
  examplesMax: 4,
  /** Files named as affected by a change, before "and more". */
  affectedFilesMax: 40,
  /** Files read while looking for what a change affects: every page and public file of the project (AGENTS.md rule 11). */
  filesScannedMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
  /** The `{}` view's text: the whole config, of any size, up to the string ceiling. */
  sourceCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const satisfies Record<string, number>;

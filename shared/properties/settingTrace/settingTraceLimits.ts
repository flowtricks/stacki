// The bounds of tracing a setting to its source, each checked where its values enter: what the host reads while
// following names through a project's files, and what a request or a reply may carry.
import { LIMITS, PLATFORM_LIMITS } from '../../core/limits';

export const SETTING_TRACE_LIMITS = {
  /** Names followed from a setting to its value, which also stops names that lead back to themselves. */
  hopsMax: 256,
  /** Files read while following one setting, astro.config included. */
  filesReadMax: PLATFORM_LIMITS.arrayLengthMax,
  /** One source file read while following names: any file that fits in a string. */
  sourceCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  pathSegmentsMax: PLATFORM_LIMITS.arrayLengthMax,
  keyCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** A label on a chip: a name or a key path. */
  labelCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** A project-relative file named in a reply or request. */
  filePathCharsMax: LIMITS.ipcPathCharsMax,
  /** A value shown, and a value a literal may be changed to. */
  valueCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** A literal token as written, quotes and escapes included. */
  literalCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** A list or object shown as one line. */
  summaryCharsMax: 200,
  /** Environment files read for one variable: .env and its mode and local variants. */
  envFilesMax: 6,
  /** Undo steps the host keeps. */
  undoEntriesMax: 32,
} as const satisfies Record<string, number>;

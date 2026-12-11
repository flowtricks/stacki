// The bounds of the Packages screen (Settings > Packages), each checked where its values enter: what the host reads
// from a project's package.json, lockfile and installed packages, what the public registry sends back, and what a
// request or a reply may carry (AGENTS.md §10). Why each number is what it is sits beside it.
import { PLATFORM_LIMITS } from '../../core/limits';

export const PACKAGES_LIMITS = {
  /** A package name: npm's own limit is 214 characters. */
  nameCharsMax: 214,
  /** A version or a version range as package.json writes it: the project's own text. */
  specCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Direct packages in one package.json: every one is listed (AGENTS.md rule 11); the screen draws a long list a window at a time. */
  directPackagesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Every package a lockfile records, direct and indirect: all of them. */
  lockPackagesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** package.json is the project's own file, read whole. */
  manifestBytesMax: PLATFORM_LIMITS.stringUnitsMax,
  /** A lockfile is read whole once. */
  lockfileBytesMax: PLATFORM_LIMITS.stringUnitsMax,
  /** A plain description, from the installed package or the registry, shown in one line or two. */
  descriptionCharsMax: 300,
  /** Files a package is found in: all of them. The opened row shows six, then the rest on request. */
  useFilesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Places named in one file for one package or part: all of them. */
  spotsPerFileMax: PLATFORM_LIMITS.arrayLengthMax,
  /** A line or a column a place names: inside a source file, which is one string. */
  spotPositionMax: PLATFORM_LIMITS.stringUnitsMax,
  /** The parts of one package a project imports: all of them. */
  partsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Files named for one part: all of them. */
  partFilesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** A part's name as written in an import. */
  partCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Source files whose imports are read for parts: all of them. */
  partsFilesScannedMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Source files read while looking for imports: all of them. */
  sourceFilesScannedMax: PLATFORM_LIMITS.arrayLengthMax,
  /** One source file read while looking for imports. */
  sourceFileBytesMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Warnings shown for one package (missing peers, engines). */
  warningsMax: 12,
  /** Registry answers for "Check for updates": one request per direct package, paced by safeFetch's own limits. */
  latestChecksMax: 120,
  /** Security warnings kept for one check. */
  advisoriesMax: 400,
  /** Package names sent in one security check; more are marked "Not checked". */
  advisoryPackagesMax: 4000,
  /** Search results shown when adding a package. */
  searchResultsMax: 20,
  /** What a person types to search the registry. */
  searchCharsMax: 120,
  /** Maintainers named for one package. */
  maintainersMax: 8,
  /** The output kept from one run, from its end: where an error is. */
  logCharsMax: 64 * 1024,
  /** The output a status reply carries. */
  logReplyCharsMax: 16 * 1024,
  /** Undo steps the host keeps. */
  undoEntriesMax: 16,
  /** The package manager adding, removing or updating: a slow network on a large site takes minutes. */
  installMsMax: 10 * 60_000,
  /** One test build: a large site builds in minutes. */
  buildMsMax: 10 * 60_000,
  /** Asking a tool its version (`node --version`, `npm --version`). */
  versionMsMax: 10_000,
  /** One registry reply: a package's latest manifest or a search page. */
  registryReplyBytesMax: 2 * 1024 * 1024,
  /**
   * A package's full registry document, read only for the one package about to be added, for its first publish
   * date: a young package's is small; past this the history is long, and the package is not "very new".
   */
  packumentBytesMax: 4 * 1024 * 1024,
  /** The README summary a package's details show: one paragraph, a few sentences. */
  readmeCharsMax: 600,
  /** The README text read for that summary, from its start: the opening paragraph sits near the top. */
  readmeScanCharsMax: 64 * 1024,
  /** A homepage or repository address. */
  linkCharsMax: 500,
  /** Looking up the search results on screen (deprecated or not): past this the rest stay unknown. */
  flagsMsMax: 10_000,
  /** The security service's reply for every package at once. */
  advisoryReplyBytesMax: 4 * 1024 * 1024,
  /** Packages changed by one gesture: an Astro integration brings a framework's own packages with it. */
  changeNamesMax: 6,
  /**
   * Packages one "Update all" may take: every direct package (AGENTS.md rule 11, user content is never capped below
   * what the project holds). One command names at most updateCommandNamesMax of them.
   */
  updateNamesMax: PLATFORM_LIMITS.arrayLengthMax,
  /**
   * Packages named by one manager command: keeps a command line well under Windows' 8,191 characters (cmd.exe runs
   * it there) at npm's 214-character name limit for real names, which are a few tens of characters.
   */
  updateCommandNamesMax: 40,
} as const satisfies Record<string, number>;

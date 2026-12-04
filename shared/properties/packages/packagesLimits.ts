// The bounds of the Packages screen (Settings > Packages), each checked where its values enter: what the host reads
// from a project's package.json, lockfile and installed packages, what the public registry sends back, and what a
// request or a reply may carry (AGENTS.md §10). Why each number is what it is sits beside it.
import { PLATFORM_LIMITS } from '../../core/limits';

export const PACKAGES_LIMITS = {
  /** A package name: npm's own limit is 214 characters. */
  nameCharsMax: 214,
  /** A version or a version range as package.json writes it ("^7.4.13", ">=22.12.0 <23", "workspace:*"). */
  specCharsMax: 256,
  /**
   * Direct packages read from one package.json: a runaway guard, never a display cap (AGENTS.md rule 11: every
   * package listed is shown). The shortest entry, `"a":"1",`, is 8 bytes, so a package.json within manifestBytesMax
   * can never list more; the screen draws a long list a window at a time.
   */
  directPackagesMax: Math.floor((1024 * 1024) / 8),
  /** Every package a lockfile records, direct and indirect: large sites reach a few thousand. */
  lockPackagesMax: 20_000,
  /** package.json is read whole; a real one is a few KiB. */
  manifestBytesMax: 1024 * 1024,
  /** A lockfile is read whole once; npm's for a large site is several MiB. */
  lockfileBytesMax: 48 * 1024 * 1024,
  /** A plain description, from the installed package or the registry, shown in one line or two. */
  descriptionCharsMax: 300,
  /** Places a package is found in use, by file, before "and more": the opened row shows six, then the rest on request. */
  useFilesMax: 40,
  /** Places named in one file for one package or part ("line 13, line 40"): enough to step through a real file's uses. */
  spotsPerFileMax: 20,
  /** A line or a column a place names: a source file is at most sourceFileBytesMax long. */
  spotPositionMax: 512 * 1024,
  /** The parts of one package a project imports ("SplitText", "ScrollTrigger"), before the rest are left out. */
  partsMax: 40,
  /** Files named for one part, before "and more". */
  partFilesMax: 8,
  /** A part's name as written in an import: a subpath or a binding. */
  partCharsMax: 120,
  /** Source files whose imports are read for parts, from the same pass as uses: the first this many. */
  partsFilesScannedMax: 500,
  /** Source files read while looking for imports. */
  sourceFilesScannedMax: 3000,
  /** One source file read while looking for imports. */
  sourceFileBytesMax: 512 * 1024,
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

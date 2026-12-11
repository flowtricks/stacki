// The bounds of the robots.txt and sitemap editors, beside the parsers that enforce them (AGENTS.md §10). A person's
// files, pages and rules are never cut to a count or a size (AGENTS.md rule 11): those bounds are the platform's, and
// every loop over them is bounded by the input itself. What stays smaller is not their content: time limits, undo
// steps, a drawing batch, and the longest address a browser can follow.
import { PLATFORM_LIMITS } from '../../core/limits';

export const SEO_LIMITS = {
  /** A robots.txt, sitemap, settings file, endpoint or astro.config the editors read, in characters. */
  fileCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Lines of one robots.txt. */
  robotsLinesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** One path rule or one URL: 2 MiB, the longest URL Chromium opens. */
  pathCharsMax: 2 * 1024 * 1024,
  urlCharsMax: 2 * 1024 * 1024,
  /** One crawler name. */
  agentCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Path rules one change adds. */
  rulesPerEditMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Crawlers one change names. */
  agentsPerEditMax: PLATFORM_LIMITS.arrayLengthMax,
  /** URL entries of one static sitemap file that are read and edited. */
  sitemapEntriesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Entries a reply lists. */
  entriesShownMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Pages of the project listed for picking and preview. */
  pagesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Files walked under src/pages and public. */
  filesWalkedMax: PLATFORM_LIMITS.arrayLengthMax,
  folderDepthMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Sources found for one of the two files. */
  sourcesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Rules and extra addresses in the sitemap settings file. */
  rulesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** How deeply a value in astro.config is followed. */
  configDepthMax: 8,
  /** Undo steps the host keeps, oldest forgotten first. */
  undoEntriesMax: 64,
  /** Files of one generated result: a sitemap index and the sitemaps it names that are read. */
  generatedFilesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Characters of one generated result, every file together. */
  generatedCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** How long the project's preview has to answer one request for a generated file. */
  previewAnswerMsMax: 8_000,
  /** Redirects followed on the project's own preview, which never leave it. */
  previewRedirectsMax: 3,
  /** Page files that make many pages, listed with what they make. */
  routesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Paths one such file is listed with. */
  routePathsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** How long a build into a temporary folder may run before it is stopped. */
  buildMsMax: 300_000,
  /** Files and bytes of the project copied for that build (node_modules is linked, not copied). */
  buildCopyFilesMax: PLATFORM_LIMITS.arrayLengthMax,
  buildCopyBytesMax: PLATFORM_LIMITS.safeIntegerMax,
  /** Entries of a content collection counted to say how many pages a route makes. */
  collectionEntriesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Lines of one generated file the "View file" view draws at a time; more come as it is scrolled. */
  fileViewLinesMax: 2_000,
} as const satisfies Record<string, number>;

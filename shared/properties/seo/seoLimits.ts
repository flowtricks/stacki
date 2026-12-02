// The bounds of the robots.txt and sitemap editors, beside the parsers that enforce them (AGENTS.md §10).
export const SEO_LIMITS = {
  /** A robots.txt, sitemap, settings file, endpoint or astro.config the editors read, in characters. */
  fileCharsMax: 1_000_000,
  /** Lines of one robots.txt. Google reads the first 500 KiB, far fewer lines than this. */
  robotsLinesMax: 5_000,
  /** One path rule, one URL, one crawler name. */
  pathCharsMax: 2_000,
  urlCharsMax: 2_000,
  agentCharsMax: 120,
  /** Path rules one change adds: the pages picked at once in the editor, with room to spare. */
  rulesPerEditMax: 500,
  /** Crawlers one change names: every listed crawler at once, with room to grow. */
  agentsPerEditMax: 64,
  /** URL entries of one static sitemap file that are read and edited (the sitemap protocol allows 50,000). */
  sitemapEntriesMax: 50_000,
  /** Entries a reply lists; the count beyond them is still stated. */
  entriesShownMax: 5_000,
  /** Pages of the project listed for picking and preview. */
  pagesMax: 5_000,
  /** Files walked under src/pages and public. */
  filesWalkedMax: 50_000,
  folderDepthMax: 16,
  /** Sources found for one of the two files. */
  sourcesMax: 40,
  /** Rules and extra addresses in the sitemap settings file. */
  rulesMax: 2_000,
  /** How deeply a value in astro.config is followed. */
  configDepthMax: 8,
  /** Undo steps the host keeps, oldest forgotten first. */
  undoEntriesMax: 64,
  /** Files of one generated result: a sitemap index and the sitemaps it names that are read. */
  generatedFilesMax: 24,
  /** Characters of one generated result, every file together. */
  generatedCharsMax: 4_000_000,
  /** How long the project's preview has to answer one request for a generated file. */
  previewAnswerMsMax: 8_000,
  /** Redirects followed on the project's own preview, which never leave it. */
  previewRedirectsMax: 3,
  /** Page files that make many pages, listed with what they make. */
  routesMax: 64,
  /** Paths one such file is listed with. */
  routePathsMax: 5_000,
  /** How long a build into a temporary folder may run before it is stopped. */
  buildMsMax: 300_000,
  /** Files and bytes of the project copied for that build (node_modules is linked, not copied). */
  buildCopyFilesMax: 40_000,
  buildCopyBytesMax: 1_000_000_000,
  /** Entries of a content collection counted to say how many pages a route makes. */
  collectionEntriesMax: 5_000,
  /** Lines of one generated file the "View file" view draws; the rest is one "Open file" away. */
  fileViewLinesMax: 2_000,
} as const satisfies Record<string, number>;

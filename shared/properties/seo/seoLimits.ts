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
} as const satisfies Record<string, number>;

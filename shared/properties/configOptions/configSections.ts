// What each Config section's dialog shows first and what it keeps under "More options" (docs/config-options.md).
// Owner feedback (2026-12-02): a section drawn as a dozen labelled controls was "still pretty busy and complex", so
// a dialog leads with the few settings most sites change and folds the rest; owner feedback (2026-12-03): dialogs
// held too much, so topics are small (Languages, Hosting, Folders and Building are sections of their own) and a
// dialog is one row per option, with no sub-group headings or folds inside it. Every option of a group is reachable
// exactly once: an option of the catalog not named here (a newer Astro's, an uncurated one) joins "More options" on
// its own, so no option can be hidden by this list. The one exception is an option another panel owns (fonts,
// redirects: settingHomes.ts): no section draws it, because a setting is edited in one place only.
import { assert } from '../../core/assert';
import { isConfigHomed } from '../settingHomes';
import { CONFIG_OPTIONS } from './configCatalog';
import { CONFIG_GROUPS, type ConfigGroupId } from './configGroups';

/**
 * One row of a section: one option. Owner feedback (2026-12-03): a dialog holds no sub-group headings or folds of its
 * own, so a topic that needs them is split into its own section instead.
 */
export interface ConfigCluster {
  /** The option's id. */
  readonly id: string;
  readonly options: readonly [string];
}

export interface ConfigSection {
  readonly group: ConfigGroupId;
  /** Shown when the dialog opens: the settings most sites change. */
  readonly primary: readonly ConfigCluster[];
  /** Under "More options", folded until opened. */
  readonly more: readonly ConfigCluster[];
}

/** The most rows a dialog leads with while it folds the rest; more than this is the busy list the owner turned down. */
export const SECTION_PRIMARY_ROWS_MAX = 5;

/**
 * The fewest settings a "More options" fold may hide. Owner feedback (2026-12-03): a fold that opens onto two or
 * three settings makes the person click to reveal almost nothing, so a section with fewer than this shows them inline
 * after what it leads with. A smaller fold is allowed only for settings that are rare AND risky, named with the reason
 * in `SMALL_FOLD_REASONS`.
 */
export const MORE_OPTIONS_FIELDS_MIN = 4;

/** Sections whose "More options" may hide fewer than `MORE_OPTIONS_FIELDS_MIN` settings, and why. None today. */
export const SMALL_FOLD_REASONS: Readonly<Partial<Record<ConfigGroupId, string>>> = {};

const one = (id: string): ConfigCluster => ({ id, options: [id] });

interface SectionSpec {
  readonly primary: readonly ConfigCluster[];
  readonly more: readonly ConfigCluster[];
}

// Chosen by what a site owner changes first (Astro's docs and the starter templates set these), not by schema order.
const SPECS: Readonly<Record<ConfigGroupId, SectionSpec>> = {
  // Where the site lives and how its addresses look (the old Site screen's basics, and how page files are named).
  site: { primary: [one('site'), one('base'), one('trailingSlash'), one('build.format')], more: [] },
  // Every language setting, in one place.
  i18n: {
    primary: [
      one('i18n.locales'),
      one('i18n.defaultLocale'),
      one('i18n.routing.prefixDefaultLocale'),
      one('i18n.routing.redirectToDefaultLocale'),
      one('i18n.routing.fallbackType'),
    ],
    more: [one('i18n.fallback'), one('i18n.domains')],
  },
  // How the site runs: each row reviews and writes its own change.
  hosting: { primary: [one('output'), one('adapter'), one('integrations')], more: [] },
  folders: {
    primary: [one('outDir'), one('publicDir'), one('srcDir'), one('build.assets'), one('cacheDir')],
    more: [one('root')],
  },
  building: {
    primary: [one('build.inlineStylesheets'), one('compressHTML'), one('scopedStyleStrategy'), one('build.concurrency'), one('build.redirects')],
    more: [one('prerenderConflictBehavior')],
  },
  server: {
    primary: [one('server.port'), one('server.host'), one('server.open'), one('devToolbar.enabled')],
    more: [one('devToolbar.placement'), one('server.allowedHosts'), one('server.headers')],
  },
  images: {
    primary: [one('image.domains'), one('image.remotePatterns'), one('image.layout'), one('image.responsiveStyles'), one('image.objectFit')],
    more: [one('image.objectPosition'), one('image.breakpoints'), one('image.dangerouslyProcessSVG'), one('image.service')],
  },
  markdown: {
    primary: [
      one('markdown.gfm'),
      one('markdown.smartypants'),
      one('markdown.shikiConfig.theme'),
      one('markdown.shikiConfig.wrap'),
      one('markdown.syntaxHighlight'),
    ],
    more: [one('markdown.remarkPlugins'), one('markdown.rehypePlugins')],
  },
  prefetch: { primary: [one('prefetch')], more: [] },
  security: {
    primary: [one('security.checkOrigin'), one('security.csp')],
    more: [one('security.actionBodySizeLimit'), one('security.serverIslandBodySizeLimit'), one('security.allowedDomains')],
  },
  experimental: {
    primary: [one('experimental.clientPrerender'), one('experimental.incrementalBuild'), one('experimental.parallelPrerender')],
    more: [],
  },
  vite: {
    primary: [one('vite.build.target'), one('vite.build.cssTarget'), one('vite.build.minify'), one('vite.resolve.alias')],
    more: [
      one('vite.build.sourcemap'),
      one('vite.build.cssMinify'),
      one('vite.build.cssCodeSplit'),
      one('vite.build.assetsInlineLimit'),
      one('vite.build.chunkSizeWarningLimit'),
      one('vite.build.reportCompressedSize'),
      one('vite.server.allowedHosts'),
      one('vite.server.proxy'),
      one('vite.css.devSourcemap'),
      one('vite.css.transformer'),
      one('vite.optimizeDeps.include'),
      one('vite.optimizeDeps.exclude'),
      one('vite.ssr.noExternal'),
      one('vite.ssr.external'),
      one('vite.plugins'),
    ],
  },
  more: { primary: [], more: [] },
};

// Keeps only the options the catalog has in this group, so an Astro without an option draws no empty row.
function present(clusters: readonly ConfigCluster[], inGroup: ReadonlySet<string>): readonly ConfigCluster[] {
  return clusters.filter((each) => inGroup.has(each.id));
}

function buildSection(group: ConfigGroupId): ConfigSection {
  const spec = SPECS[group];
  // Options another panel owns are left out whole (settingHomes.ts); naming one in a spec is a mistake.
  const ids = CONFIG_OPTIONS.filter((option) => option.group === group && isConfigHomed(option.id)).map((option) => option.id);
  const named = [...spec.primary, ...spec.more].flatMap((each) => each.options);
  assert(
    named.every((id) => isConfigHomed(id)),
    `configSections: ${group} names no option another panel owns`,
  );
  const inGroup = new Set(ids);
  const leading = present(spec.primary, inGroup);
  const listed = present(spec.more, inGroup);
  const placed = new Set([...leading, ...listed].flatMap((each) => each.options));
  // Whatever the list does not name joins "More options" on its own, in catalog order.
  const folded = [...listed, ...ids.filter((id) => !placed.has(id)).map(one)];
  // A fold over too few settings is no fold: they show inline after the leading rows.
  const foldedCount = folded.flatMap((each) => each.options).length;
  const keepFold = foldedCount >= MORE_OPTIONS_FIELDS_MIN || SMALL_FOLD_REASONS[group] !== undefined;
  const primary = keepFold ? leading : [...leading, ...folded];
  const more = keepFold ? folded : [];
  const reached = [...primary, ...more].flatMap((each) => each.options);
  assert(reached.length === ids.length, `configSections: every ${group} option is reachable exactly once`);
  assert(new Set(reached).size === reached.length, `configSections: no ${group} option is reachable twice`);
  assert(leading.length <= SECTION_PRIMARY_ROWS_MAX, `configSections: ${group} leads with at most ${SECTION_PRIMARY_ROWS_MAX} rows`);
  assert(
    more.length === 0 || foldProblem({ group, primary, more }) === undefined,
    `configSections: ${group} folds at least ${MORE_OPTIONS_FIELDS_MIN} settings`,
  );
  return { group, primary, more };
}

/** Why a section's "More options" breaks the fold rule; undefined when it holds (or the section folds nothing). */
export function foldProblem(section: ConfigSection): 'too-few' | undefined {
  const hidden = section.more.flatMap((each) => each.options).length;
  if (hidden === 0 || hidden >= MORE_OPTIONS_FIELDS_MIN) {
    return undefined;
  }
  return SMALL_FOLD_REASONS[section.group] === undefined ? 'too-few' : undefined;
}

/** Every section, in the groups' order; built once from the catalog. */
export const CONFIG_SECTIONS: readonly ConfigSection[] = CONFIG_GROUPS.map(buildSection);

/** Every option Config draws, in the order the index and the dialogs show them: the settings Config is home to. */
export const CONFIG_SCREEN_OPTIONS: readonly string[] = CONFIG_SECTIONS.flatMap((section) =>
  [...section.primary, ...section.more].flatMap((each) => each.options),
);

export function configSection(group: ConfigGroupId): ConfigSection {
  const section = CONFIG_SECTIONS.find((each) => each.group === group);
  assert(section !== undefined, 'configSection: every group has a section');
  return section;
}

/** Where an option sits in its section: the cluster that holds it, and whether it is under "More options". */
export function placeOfOption(group: ConfigGroupId, id: string): { readonly cluster: ConfigCluster; readonly inMore: boolean } | undefined {
  const section = configSection(group);
  const primary = section.primary.find((each) => each.options.includes(id));
  if (primary !== undefined) {
    return { cluster: primary, inMore: false };
  }
  const more = section.more.find((each) => each.options.includes(id));
  return more === undefined ? undefined : { cluster: more, inMore: true };
}

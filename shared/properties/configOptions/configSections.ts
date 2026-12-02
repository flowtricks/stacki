// What each Config section's dialog shows first and what it keeps under "More options" (docs/config-options.md).
// Owner feedback (2026-12-02): a section drawn as a dozen labelled controls was "still pretty busy and complex", so
// a dialog leads with the few settings most sites change and folds the rest. Options that belong together (the
// image domains and address patterns, the four image layout options, Vite's two browser targets) form one cluster,
// drawn as one row with a plain-words preview that opens into its controls. Every option of a group is reachable
// exactly once: an option of the catalog not named here (a newer Astro's, an uncurated one) joins "More options" on
// its own, so no option can be hidden by this list.
import { assert } from '../../core/assert';
import type { MessageKey } from '../i18n/messageRef';
import { CONFIG_OPTIONS } from './configCatalog';
import { CONFIG_GROUPS, type ConfigGroupId } from './configGroups';

/** One row of a section: a single option, or a named cluster of options drawn as one row that opens into each. */
export interface ConfigCluster {
  /** The single option's id, or the cluster's own name for tests and requests. */
  readonly id: string;
  /** A cluster's name; undefined for a single option (its row carries the option's own label). */
  readonly label: MessageKey | undefined;
  readonly options: readonly string[];
}

export interface ConfigSection {
  readonly group: ConfigGroupId;
  /** Shown when the dialog opens: the settings most sites change. */
  readonly primary: readonly ConfigCluster[];
  /** Under "More options", folded until opened. */
  readonly more: readonly ConfigCluster[];
}

/** The most rows a dialog leads with; more than this and the dialog is the busy list the owner turned down. */
export const SECTION_PRIMARY_ROWS_MAX = 5;

const one = (id: string): ConfigCluster => ({ id, label: undefined, options: [id] });
const cluster = (id: string, label: MessageKey, options: readonly string[]): ConfigCluster => ({ id, label, options });

interface SectionSpec {
  readonly primary: readonly ConfigCluster[];
  readonly more: readonly ConfigCluster[];
}

// Chosen by what a site owner changes first (Astro's docs and the starter templates set these), not by schema order.
const SPECS: Readonly<Record<ConfigGroupId, SectionSpec>> = {
  site: {
    primary: [one('site'), one('base'), one('trailingSlash')],
    more: [one('compressHTML'), one('scopedStyleStrategy'), one('redirects')],
  },
  build: {
    primary: [one('output'), one('build.format'), one('build.inlineStylesheets')],
    more: [
      cluster('folders', 'configSection.cluster.folders', ['outDir', 'publicDir', 'srcDir', 'cacheDir', 'build.assets', 'root']),
      cluster('building', 'configSection.cluster.building', ['build.concurrency', 'build.redirects', 'prerenderConflictBehavior']),
      cluster('elsewhere', 'configSection.cluster.elsewhere', ['adapter', 'integrations']),
    ],
  },
  server: {
    primary: [one('server.port'), one('server.host'), one('server.open'), one('devToolbar.enabled')],
    more: [one('devToolbar.placement'), one('server.allowedHosts'), one('server.headers')],
  },
  images: {
    primary: [
      cluster('remoteImages', 'configSection.cluster.remoteImages', ['image.domains', 'image.remotePatterns']),
      cluster('layoutFit', 'configSection.cluster.layoutFit', ['image.layout', 'image.responsiveStyles', 'image.objectFit', 'image.objectPosition']),
    ],
    more: [one('image.breakpoints'), one('image.dangerouslyProcessSVG'), one('image.service')],
  },
  markdown: {
    primary: [
      one('markdown.gfm'),
      one('markdown.smartypants'),
      cluster('codeBlocks', 'configSection.cluster.codeBlocks', ['markdown.shikiConfig.theme', 'markdown.shikiConfig.wrap']),
    ],
    more: [one('markdown.syntaxHighlight'), cluster('markdownPlugins', 'configSection.cluster.plugins', ['markdown.remarkPlugins', 'markdown.rehypePlugins'])],
  },
  i18n: {
    primary: [one('i18n.locales'), one('i18n.defaultLocale'), one('i18n.routing.prefixDefaultLocale')],
    more: [one('i18n.routing.redirectToDefaultLocale'), one('i18n.routing.fallbackType'), one('i18n.fallback'), one('i18n.domains')],
  },
  prefetch: { primary: [one('prefetch')], more: [] },
  security: {
    primary: [one('security.checkOrigin'), one('security.csp')],
    more: [
      cluster('bodyLimits', 'configSection.cluster.bodyLimits', ['security.actionBodySizeLimit', 'security.serverIslandBodySizeLimit']),
      one('security.allowedDomains'),
    ],
  },
  env: { primary: [one('env.schema'), one('env.validateSecrets')], more: [] },
  experimental: {
    primary: [one('experimental.clientPrerender'), one('experimental.incrementalBuild'), one('experimental.parallelPrerender')],
    more: [],
  },
  vite: {
    primary: [
      cluster('browserTargets', 'configSection.cluster.browserTargets', ['vite.build.target', 'vite.build.cssTarget']),
      one('vite.build.minify'),
      one('vite.resolve.alias'),
    ],
    more: [
      cluster('buildOutput', 'configSection.cluster.buildOutput', [
        'vite.build.sourcemap',
        'vite.build.cssMinify',
        'vite.build.cssCodeSplit',
        'vite.build.assetsInlineLimit',
        'vite.build.chunkSizeWarningLimit',
        'vite.build.reportCompressedSize',
      ]),
      cluster('devServer', 'configSection.cluster.devServer', ['vite.server.allowedHosts', 'vite.server.proxy', 'vite.css.devSourcemap']),
      one('vite.css.transformer'),
      cluster('dependencies', 'configSection.cluster.dependencies', [
        'vite.optimizeDeps.include',
        'vite.optimizeDeps.exclude',
        'vite.ssr.noExternal',
        'vite.ssr.external',
      ]),
      one('vite.plugins'),
    ],
  },
  more: { primary: [], more: [] },
};

// Keeps only the options the catalog has in this group: a cluster left with none is dropped, so an Astro without an
// option draws no empty row.
function present(clusters: readonly ConfigCluster[], inGroup: ReadonlySet<string>): readonly ConfigCluster[] {
  return clusters.flatMap((each) => {
    const options = each.options.filter((id) => inGroup.has(id));
    if (options.length === 0) {
      return [];
    }
    return [options.length === 1 && each.label !== undefined ? one(options[0] ?? each.id) : { ...each, options }];
  });
}

function buildSection(group: ConfigGroupId): ConfigSection {
  const spec = SPECS[group];
  const ids = CONFIG_OPTIONS.filter((option) => option.group === group).map((option) => option.id);
  const inGroup = new Set(ids);
  const primary = present(spec.primary, inGroup);
  const named = present(spec.more, inGroup);
  const placed = new Set([...primary, ...named].flatMap((each) => each.options));
  // Whatever the list does not name joins "More options" on its own, in catalog order.
  const more = [...named, ...ids.filter((id) => !placed.has(id)).map(one)];
  const reached = [...primary, ...more].flatMap((each) => each.options);
  assert(reached.length === ids.length, `configSections: every ${group} option is reachable exactly once`);
  assert(new Set(reached).size === reached.length, `configSections: no ${group} option is reachable twice`);
  assert(primary.length <= SECTION_PRIMARY_ROWS_MAX, `configSections: ${group} leads with at most ${SECTION_PRIMARY_ROWS_MAX} rows`);
  return { group, primary, more };
}

/** Every section, in the groups' order; built once from the catalog. */
export const CONFIG_SECTIONS: readonly ConfigSection[] = CONFIG_GROUPS.map(buildSection);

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

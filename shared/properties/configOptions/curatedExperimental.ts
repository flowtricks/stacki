// Curated words for Astro's experimental flags and legacy switches: features that may change or go away between
// versions, so their group is folded and labelled as such. A flag the installed Astro adds later still appears
// (by its key) from the schema; one newer than the project's Astro is shown but cannot be turned on.
import type { CuratedOption } from './curatedOption';

export const CURATED_EXPERIMENTAL: readonly CuratedOption[] = [
  {
    path: 'experimental.clientPrerender',
    group: 'experimental',
    label: 'configExperimental.clientPrerender',
    help: 'configExperimental.clientPrerenderHelp',
    synonyms: ['speculation rules', 'prefetch'],
  },
  {
    path: 'experimental.contentIntellisense',
    group: 'experimental',
    label: 'configExperimental.contentIntellisense',
    help: 'configExperimental.contentIntellisenseHelp',
    synonyms: ['autocomplete', 'collections'],
  },
  {
    path: 'experimental.chromeDevtoolsWorkspace',
    group: 'experimental',
    label: 'configExperimental.chromeDevtools',
    help: 'configExperimental.chromeDevtoolsHelp',
    synonyms: ['devtools'],
  },
  {
    path: 'experimental.incrementalBuild',
    group: 'experimental',
    label: 'configExperimental.incrementalBuild',
    help: 'configExperimental.incrementalBuildHelp',
    synonyms: ['cache', 'faster builds'],
  },
  {
    path: 'experimental.redirectPage',
    group: 'experimental',
    label: 'configExperimental.redirectPage',
    help: 'configExperimental.redirectPageHelp',
    synonyms: ['3xx'],
  },
  {
    path: 'experimental.parallelPrerender',
    group: 'experimental',
    label: 'configExperimental.parallelPrerender',
    help: 'configExperimental.parallelPrerenderHelp',
    type: { kind: 'boolean' },
    fallback: false,
    synonyms: ['workers', 'cpu', 'faster builds'],
  },
  {
    path: 'experimental.collectionStorage',
    group: 'experimental',
    label: 'configExperimental.collectionStorage',
    help: 'configExperimental.collectionStorageHelp',
    type: { kind: 'choice', choices: ['single-file', 'chunked'] },
    fallback: 'single-file',
    choiceLabels: { 'single-file': 'configExperimental.collectionStorage.single', chunked: 'configExperimental.collectionStorage.chunked' },
  },
  {
    path: 'experimental.svgOptimizer',
    group: 'experimental',
    label: 'configExperimental.svgOptimizer',
    help: 'configExperimental.svgOptimizerHelp',
  },
  {
    path: 'legacy.collectionsBackwardsCompat',
    group: 'experimental',
    label: 'configExperimental.legacyCollections',
    help: 'configExperimental.legacyCollectionsHelp',
  },
];

// French `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Espace de travail Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp':
    'Permet aux outils de développement de Chrome d’enregistrer les modifications directement dans vos fichiers de projet pendant l’aperçu.',
  'configExperimental.clientPrerender': 'Prérendre les pages liées',
  'configExperimental.clientPrerenderHelp':
    'Les navigateurs compatibles chargent entièrement les pages préchargées à l’avance, qui s’ouvrent alors instantanément. Fonctionne avec Préchargement.',
  'configExperimental.collectionStorage': 'Fichiers du magasin de contenu',
  'configExperimental.collectionStorage.chunked': 'Découpé en parties',
  'configExperimental.collectionStorage.single': 'Un seul fichier',
  'configExperimental.collectionStorageHelp':
    'Découpe un très gros magasin de contenu en fichiers plus petits, pour les hébergeurs qui limitent la taille des fichiers.',
  'configExperimental.contentIntellisense': 'Suggestions dans l’éditeur de contenu',
  'configExperimental.contentIntellisenseHelp': 'Les éditeurs de code suggèrent des champs pendant que vous écrivez des fichiers de contenu comme Markdown.',
  'configExperimental.incrementalBuild': 'Builds incrémentaux',
  'configExperimental.incrementalBuildHelp': 'Ignore les pages dont les données et le code n’ont pas changé depuis le dernier build.',
  'configExperimental.legacyCollections': 'Anciennes collections de contenu',
  'configExperimental.legacyCollectionsHelp': 'Garde en état de marche les collections de contenu écrites pour Astro 4 pendant que vous les migrez.',
  'configExperimental.parallelPrerender': 'Construire sur plusieurs cœurs',
  'configExperimental.parallelPrerenderHelp':
    'Construit les pages sur plusieurs cœurs de processeur à la fois. Plus rapide pour les grands sites, mais consomme plus de mémoire.',
  'configExperimental.redirectPage': 'Page de redirection personnalisée',
  'configExperimental.redirectPageHelp': 'Utilise votre propre src/pages/3xx.astro pour les pages que créent les redirections.',
  'configExperimental.svgOptimizer': 'Optimiseur SVG',
  'configExperimental.svgOptimizerHelp': 'Allège les fichiers SVG quand le site est construit. Écrit en code.',
} as const satisfies CatalogOf<MessageKey>;

// French `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'Le paquet qui exécute votre site chez son hébergeur. Il est configuré à la publication.',
  'configSite.buildAssets': 'Nom du dossier des ressources',
  'configSite.buildAssetsHelp': 'Le dossier où vont les styles et scripts construits, comme _astro. Ne le changez que si votre hébergeur exige un autre nom.',
  'configSite.buildConcurrency': 'Pages construites en même temps',
  'configSite.buildConcurrencyHelp':
    'Combien de pages sont construites en parallèle. Laissez 1, sauf si les builds sont lents et que votre ordinateur a de la mémoire en réserve.',
  'configSite.buildRedirects': 'Construire des pages de redirection',
  'configSite.buildRedirectsHelp':
    'Crée une petite page pour chaque redirection à la construction du site. Désactivez-le si votre hébergeur gère lui-même les redirections.',
  'configSite.cacheDir': 'Dossier de cache',
  'configSite.cacheDirHelp': 'L’endroit où Astro garde des fichiers entre les builds pour que le suivant soit plus rapide.',
  'configSite.compressHtml': 'Compresser le HTML',
  'configSite.compressHtml.jsx': 'Garder les espaces entre les mots',
  'configSite.compressHtmlHelp': 'Supprime les espaces superflus du HTML de vos pages pour qu’elles se chargent un peu plus vite.',
  'configSite.integrationsHelp': 'Des extensions qui enrichissent Astro, comme le plan du site ou React.',
  'configSite.outDir': 'Dossier de build',
  'configSite.outDirHelp': 'L’endroit où le site construit est enregistré, comme ./dist. C’est ce qui est publié.',
  'configSite.outputHelp': 'Si les pages sont construites à l’avance ou générées à la visite. C’est défini par la façon dont le site est publié.',
  'configSite.prerenderConflict': 'Quand deux pages partagent une adresse',
  'configSite.prerenderConflict.error': 'Arrêter le build',
  'configSite.prerenderConflict.ignore': 'L’ignorer',
  'configSite.prerenderConflict.warn': 'Avertir et continuer',
  'configSite.prerenderConflictHelp': 'Ce qui se passe quand une page construite et une page générée à la demande ont la même adresse.',
  'configSite.publicDir': 'Dossier public',
  'configSite.publicDirHelp': 'Les fichiers placés ici sont copiés tels quels dans le site, comme favicon.ico ou robots.txt.',
  'configSite.redirectsHelp': 'Des adresses qui envoient les visiteurs vers d’autres pages.',
  'configSite.root': 'Dossier du projet',
  'configSite.rootHelp': 'Le dossier qu’Astro considère comme le projet. Stacki ouvre le projet depuis son propre dossier.',
  'configSite.scopedStyleStrategy': 'Méthode des styles de composant',
  'configSite.scopedStyleStrategy.attribute': 'Attributs de données',
  'configSite.scopedStyleStrategy.class': 'Noms de classe',
  'configSite.scopedStyleStrategy.where': 'Sélecteurs à faible priorité',
  'configSite.scopedStyleStrategyHelp':
    'Comment Astro limite les styles d’un composant à ce composant. Ne le changez que si des styles s’écrasent de façon inattendue.',
  'configSite.srcDir': 'Dossier source',
  'configSite.srcDirHelp': 'L’endroit où se trouvent vos pages, composants et mises en page, comme ./src.',
} as const satisfies CatalogOf<MessageKey>;

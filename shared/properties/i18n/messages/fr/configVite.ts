// French `configVite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configVite';

export const messages = {
  'configVite.alias': 'Raccourcis d’import',
  'configVite.aliasHelp': 'Des noms courts pour des dossiers, comme @components → /src/components, pour garder des imports courts.',
  'configVite.allowedHosts': 'Adresses autorisées du serveur de développement',
  'configVite.allowedHostsHelp': 'D’autres noms auxquels répond le serveur de développement de Vite, comme mysite.test.',
  'configVite.assetsInlineLimit': 'Intégrer les petits fichiers (octets)',
  'configVite.assetsInlineLimitHelp':
    'Les images et polices plus petites que cette taille sont intégrées au CSS ou au script au lieu d’être des fichiers séparés.',
  'configVite.chunkSizeWarning': 'Avertissement de script volumineux (kB)',
  'configVite.chunkSizeWarningHelp': 'Le build avertit pour tout script plus grand que cette taille. Cela ne change rien au site.',
  'configVite.cssCodeSplit': 'Découper le CSS par page',
  'configVite.cssCodeSplitHelp': 'Chaque page ne charge que les styles qu’elle utilise. Désactivé regroupe tous les styles dans un seul fichier.',
  'configVite.cssMinify': 'Minifier le CSS',
  'configVite.cssMinifyHelp': 'Allège les feuilles de style. Lightning CSS est l’outil par défaut.',
  'configVite.cssTarget': 'Compatibilité CSS des navigateurs',
  'configVite.cssTargetDefault': 'Comme JavaScript',
  'configVite.cssTargetHelp':
    'Les anciens navigateurs pour lesquels écrire le CSS, comme safari15.4. Le CSS plus récent est réécrit pour que ces navigateurs le comprennent.',
  'configVite.cssTransformer': 'Processeur CSS',
  'configVite.cssTransformerHelp': 'L’outil qui traite votre CSS pendant le build : PostCSS ou Lightning CSS.',
  'configVite.devSourcemap': 'Source maps CSS dans l’aperçu',
  'configVite.devSourcemapHelp': 'Les outils du navigateur montrent de quel fichier et de quelle ligne vient chaque style pendant l’aperçu.',
  'configVite.minify': 'Minifier le JavaScript',
  'configVite.minifyHelp': 'Allège les scripts. Oxc est l’outil par défaut.',
  'configVite.optimizeExclude': 'Ignorer le pré-bundling',
  'configVite.optimizeExcludeHelp': 'Les paquets que l’aperçu doit charger tels quels. À utiliser quand un paquet ne fonctionne plus après le pré-bundling.',
  'configVite.optimizeInclude': 'Pré-bundler des paquets',
  'configVite.optimizeIncludeHelp': 'Les paquets à préparer à l’avance, pour que l’aperçu démarre et se recharge plus vite.',
  'configVite.plugins': 'Plugins Vite',
  'configVite.pluginsHelp': 'Les plugins que votre astro.config ajoute à Vite, comme Tailwind. Ce sont du code, ils sont donc seulement listés ici.',
  'configVite.proxy': 'Proxy de l’aperçu',
  'configVite.proxyHelp': 'Envoie certaines requêtes de l’aperçu vers un autre serveur, comme une API. Écrit en code.',
  'configVite.reportCompressedSize': 'Indiquer les tailles compressées',
  'configVite.reportCompressedSizeHelp': 'Liste la taille compressée de chaque fichier après un build. Désactivé accélère un peu les gros builds.',
  'configVite.sourcemap': 'Source maps', // same
  'configVite.sourcemap.file': 'Fichiers séparés',
  'configVite.sourcemap.hidden': 'Fichiers, sans lien',
  'configVite.sourcemap.inline': 'Dans chaque script',
  'configVite.sourcemapHelp':
    'Relie les scripts construits à votre code pour le débogage. Tout le monde peut les lire, laissez-les donc désactivées pour un site public.',
  'configVite.ssrExternal': 'Garder hors du build serveur',
  'configVite.ssrExternalHelp': 'Les paquets chargés tels quels quand les pages sont générées à la demande.',
  'configVite.ssrNoExternal': 'Inclure dans le build serveur',
  'configVite.ssrNoExternalHelp': 'Les paquets intégrés au code serveur au lieu d’être chargés depuis node_modules.',
  'configVite.target': 'Compatibilité JavaScript des navigateurs',
  'configVite.targetHelp':
    'Les anciens navigateurs pour lesquels écrire les scripts, comme es2020 ou safari15.4. La syntaxe plus récente est réécrite pour eux.',
} as const satisfies CatalogOf<MessageKey>;

// French `sitemapPanel` strings (the Sitemap panel). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/sitemapPanel';

export const messages = {
  'sitemapPanel.build.again': 'Réessayer',
  'sitemapPanel.build.failed': 'Le dernier build a échoué',
  'sitemapPanel.build.first': 'Créer le sitemap',
  'sitemapPanel.build.help':
    'Fait le build de votre site en arrière-plan pour montrer le sitemap exact qu’il publie. Les fichiers de votre projet ne sont pas modifiés.',
  'sitemapPanel.code.show': 'Afficher la configuration en code',
  'sitemapPanel.dialog.done': 'Terminé',
  'sitemapPanel.empty.build': 'Faites le build de votre site une fois pour voir exactement quelles pages votre sitemap liste.',
  'sitemapPanel.empty.building': 'Vos pages apparaissent ici quand le build est terminé.',
  'sitemapPanel.empty.buildingTitle': 'Build de votre sitemap en cours',
  'sitemapPanel.empty.desktop': 'Votre sitemap est créé quand le build de votre site est fait.',
  'sitemapPanel.empty.desktopNote': 'Faire le build dans Stacki Desktop',
  'sitemapPanel.empty.nothing': 'Votre sitemap apparaît une fois le build de votre site fait ou son aperçu lancé.',
  'sitemapPanel.empty.preview': 'Votre propre code crée ce sitemap. Lancez l’aperçu pour le voir.',
  'sitemapPanel.empty.title': 'Pas encore de sitemap',
  'sitemapPanel.facts.justNow': 'à l’instant',
  'sitemapPanel.file.title': 'Afficher {name}',
  'sitemapPanel.help.current': 'À jour : ce build correspond à vos pages et réglages actuels.',
  'sitemapPanel.help.desktop':
    'Le build s’exécute sur votre ordinateur, il est donc disponible dans Stacki Desktop. Ouvrez-y ce projet pour le construire et voir son sitemap.',
  'sitemapPanel.help.earlier':
    'Build précédent : le sitemap laissé par votre dernier build. Il peut ne plus correspondre à vos pages ; refaites le build pour en être sûr.',
  'sitemapPanel.help.extra': 'Adresses ajoutées à la main : listées dans votre sitemap bien qu’aucune page de ce projet ne les crée.',
  'sitemapPanel.help.listed': 'Toutes les pages que votre sitemap liste, pour que les moteurs de recherche puissent les trouver.',
  'sitemapPanel.help.live': 'En direct : votre aperçu en cours a créé ce sitemap à l’instant.',
  'sitemapPanel.help.missing':
    'Pages de votre site que ce sitemap ne liste pas. Chacune en donne la raison dans son infobulle ; les moteurs de recherche peuvent quand même les trouver par des liens.',
  'sitemapPanel.help.paths': 'Les pages sont affichées par leur nom, avec leur adresse à côté. Activez cette option pour n’afficher que les adresses.',
  'sitemapPanel.help.robots': 'robots.txt indique aux moteurs de recherche où se trouve votre sitemap. Vérifiez qu’il pointe ici.',
  'sitemapPanel.help.rules': 'Pages et dossiers que votre sitemap laisse de côté. Retirez-en un pour le lister de nouveau au prochain build.',
  'sitemapPanel.help.server':
    'Créé à chaque visite : un serveur crée cette page quand quelqu’un l’ouvre, au lieu d’une seule fois lors du build de votre site.',
  'sitemapPanel.help.settings':
    'Choisissez les pages que votre sitemap liste, ajoutez d’autres adresses et réglez la fréquence de changement et l’importance des pages.',
  'sitemapPanel.help.sitemap':
    'Un sitemap liste les pages de votre site pour que les moteurs de recherche les trouvent toutes. Il est créé lors du build de votre site.',
  'sitemapPanel.help.stale':
    'Obsolète : vous avez modifié des pages ou des réglages après ce build. Refaites le build pour voir le sitemap que votre site publierait maintenant.',
  'sitemapPanel.menu.copy': 'Copier l’adresse du sitemap',
  'sitemapPanel.menu.file': 'Afficher sitemap.xml',
  'sitemapPanel.menu.fileHelp': 'Le fichier exactement tel qu’il a été créé, en lecture seule.',
  'sitemapPanel.menu.paths': 'Afficher les adresses seulement',
  'sitemapPanel.menu.robots': 'Vérifier robots.txt',
  'sitemapPanel.menu.settings': 'Réglages du sitemap…',
  'sitemapPanel.options.title': 'Options de {name}',
  'sitemapPanel.row.actions': 'Actions pour {name}',
  'sitemapPanel.row.edit': 'Modifier l’adresse',
  'sitemapPanel.row.open': 'Afficher dans Pages',
  'sitemapPanel.row.openHelp': 'Ouvre {name} dans le panneau Pages et sur le canevas.',
  'sitemapPanel.row.options': 'Options de la page…',
  'sitemapPanel.row.optionsHelp': 'Sa dernière modification, la fréquence de ses changements et son importance.',
  'sitemapPanel.row.remove': 'Retirer l’adresse',
  'sitemapPanel.search.clear': 'Effacer la recherche',
  'sitemapPanel.search.none': 'Aucune page ne correspond à « {query} ».',
  'sitemapPanel.settings.pages': 'Pages exclues',
  'sitemapPanel.settings.title': 'Réglages du sitemap',
  'sitemapPanel.source.code': 'Votre code',
  'sitemapPanel.source.emdash': 'EmDash', // same
  'sitemapPanel.source.file': 'Un fichier',
  'sitemapPanel.state.current': 'À jour',
  'sitemapPanel.state.earlier': 'Build précédent',
  'sitemapPanel.state.live': 'En direct',
  'sitemapPanel.state.stale': 'Obsolète',
  'sitemapPanel.tab.empty': 'Rien ici.',
  'sitemapPanel.tab.extra': 'Ajoutées',
  'sitemapPanel.tab.listed': 'Listées',
  'sitemapPanel.tab.missing': 'Manquantes',
  'sitemapPanel.version.result': 'Dernier',
} as const satisfies CatalogOf<MessageKey>;

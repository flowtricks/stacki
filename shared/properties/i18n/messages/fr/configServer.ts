// French `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Plus grande requête de formulaire ou d’action',
  'configServer.actionBodySizeHelp':
    'Le maximum de données, en octets, qu’un formulaire ou une action peut envoyer à une page générée à la demande. La valeur par défaut est 1 MB.',
  'configServer.allowedDomains': 'Hôtes de transfert autorisés',
  'configServer.allowedDomainsHelp': 'Les hôtes qu’un proxy placé devant votre site peut indiquer quand il transfère des requêtes. Écrits en code.',
  'configServer.allowedHosts': 'Adresses d’aperçu autorisées',
  'configServer.allowedHostsHelp':
    'D’autres noms par lesquels l’aperçu peut être ouvert, comme mysite.test. Nécessaire quand un tunnel ou un proxy y transfère le trafic.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp':
    'Ajoute une politique qui indique aux navigateurs quels scripts et styles peuvent s’exécuter. Les politiques détaillées s’écrivent en code.',
  'configServer.envSchemaHelp':
    'Les variables d’environnement qu’attend votre site, par nom. Leurs types et valeurs restent dans le code et les fichiers .env.',
  'configServer.headers': 'En-têtes de l’aperçu',
  'configServer.headersHelp': 'Des en-têtes HTTP supplémentaires que l’aperçu envoie avec chaque page. Écrits en code.',
  'configServer.islandBodySize': 'Plus grande requête d’îlot serveur',
  'configServer.islandBodySizeHelp': 'Le maximum de données, en octets, qu’un îlot serveur peut renvoyer. La valeur par défaut est 1 MB.',
  'configServer.open': 'Ouvrir un onglet du navigateur',
  'configServer.openHelp': 'Ouvre votre navigateur au démarrage du serveur propre à Astro. L’aperçu de Stacki n’en a pas besoin.',
  'configServer.toolbarPlacement': 'Position de la barre d’outils',
  'configServer.toolbarPlacement.center': 'En bas au centre',
  'configServer.toolbarPlacement.left': 'En bas à gauche',
  'configServer.toolbarPlacement.right': 'En bas à droite',
  'configServer.toolbarPlacementHelp': 'L’emplacement de la barre d’outils d’Astro dans l’aperçu.',
  'configServer.validateSecrets': 'Vérifier les secrets au démarrage',
  'configServer.validateSecretsHelp': 'Vérifie que les variables secrètes sont présentes au démarrage du site, et pas seulement quand une page les utilise.',
} as const satisfies CatalogOf<MessageKey>;

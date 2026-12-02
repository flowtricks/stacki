// French `cmsSheet` strings. Held to English’s keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'Les feuilles sont récupérées dans Stacki Desktop. Ouvrez ce site là-bas pour en ajouter ou en actualiser une.',
  'cmsSheet.link.credentials': 'Retirez le nom d’utilisateur et le mot de passe du lien. Seuls les liens publics fonctionnent ici.',
  'cmsSheet.link.empty': 'Collez un lien vers une feuille Google Sheets ou un fichier CSV.',
  'cmsSheet.link.lookalike': 'Cette adresse ressemble seulement à Google Sheets. Copiez le lien depuis Partager dans Google Sheets.',
  'cmsSheet.link.notALink': 'Ce n’est pas une adresse web complète. Vérifiez le lien et collez-le à nouveau.',
  'cmsSheet.link.notASheet': 'C’est un lien Google, mais pas vers une feuille. Ouvrez la feuille et copiez son lien.',
  'cmsSheet.link.notHttps': 'Seuls les liens en https:// fonctionnent ici.',
  'cmsSheet.link.privateAddress': 'Ce lien pointe vers cet ordinateur ou un réseau privé. Seuls les liens publics fonctionnent ici.',
  'cmsSheet.link.tooLong': 'Ce lien est trop long. Copiez-le à nouveau depuis Partager dans Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki ne reconnaît pas ce lien Google Sheets. Copiez-le depuis Partager dans Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} n’a pas encore été récupérée sur cet ordinateur. Utilisez Actualiser.',
  'cmsSheet.menu.label': 'Options de la feuille',
  'cmsSheet.menu.openGoogle': 'Ouvrir dans Google Sheets',
  'cmsSheet.menu.openLink': 'Ouvrir le lien',
  'cmsSheet.menu.replace': 'Remplacer le lien…',
  'cmsSheet.notASheet': '{collection} n’est pas une source de feuille ajoutée par Stacki.',
  'cmsSheet.problem.movedAway': 'Ce lien envoie Stacki vers un autre site, et Stacki ne le suit pas.',
  'cmsSheet.problem.notFound': 'Google Sheets ne trouve pas cette feuille. Vérifiez le lien.',
  'cmsSheet.problem.notShared': 'Cette feuille n’est pas partagée. Réglez-la sur « Tous les utilisateurs disposant du lien » (lecteur).',
  'cmsSheet.problem.webPage': 'Ce lien ouvre une page web, pas un fichier CSV.',
  'cmsSheet.refresh.desktopTip': 'Actualisez cette feuille dans Stacki Desktop. La copie enregistrée dans votre site est affichée.',
  'cmsSheet.refresh.staleTag': 'Non actualisée',
  'cmsSheet.refresh.wait': 'Actualisée à l’instant. Réessayez dans {seconds} s.',
  'cmsSheet.refusal.addresses':
    'Certaines lignes de cette feuille n’ont pas d’adresse de page, ou en partagent une. Corrigez-les dans la feuille, puis chargez-la à nouveau.',
  'cmsSheet.refusal.columnsChanged':
    'Les colonnes de cette feuille ne correspondent pas. Chargez-la à nouveau, ou utilisez une feuille avec les mêmes colonnes.',
  'cmsSheet.refusal.unreadable': 'Cette feuille n’a pas pu être lue comme un tableau.',
  'cmsSheet.replace.confirm': 'Remplacer le lien',
  'cmsSheet.replace.tip': 'Le nouveau lien doit avoir les mêmes colonnes, pour que vos pages continuent d’afficher les bonnes valeurs.',
  'cmsSheet.replace.title': 'Remplacer le lien de {collection}',
  'cmsSheet.settings.columnsInSheet': 'Les colonnes de cette collection viennent de la feuille. Modifiez-les là-bas, puis actualisez.',
  'cmsSheet.step.csvLink': 'Fichier CSV sur {host}',
  'cmsSheet.step.firstTab': 'Premier onglet',
  'cmsSheet.step.googleSheet': 'Feuille Google Sheets',
  'cmsSheet.step.link': 'Lien',
  'cmsSheet.step.linkPlaceholder': 'Collez un lien Google Sheets ou CSV',
  'cmsSheet.step.linkTip':
    'Partagez la feuille avec « Tous les utilisateurs disposant du lien » (lecteur), ou publiez-la sur le web, puis collez son lien. Tout lien CSV public fonctionne aussi. Données publiques uniquement : pas de connexion, pas de clés.',
  'cmsSheet.step.load': 'Charger',
  'cmsSheet.step.loadAgain': 'Charger à nouveau',
  'cmsSheet.step.publishedSheet': 'Feuille Google Sheets publiée',
  'cmsSheet.step.snapshot': 'Enregistrer une copie dans le projet',
  'cmsSheet.step.snapshotTip':
    'Conserve les lignes dans {file}, pour que votre site se génère encore quand la feuille est inaccessible. Stacki met à jour la copie à chaque actualisation.',
  'cmsSheet.step.tab': 'Onglet {tab}',
  'cmsSheet.step.tabTip': 'Pour utiliser un autre onglet, ouvrez-le dans Google Sheets et copiez à nouveau le lien.',
  'cmsSheet.undo.replace': 'Remplacer le lien de la feuille',
} as const satisfies CatalogOf<MessageKey>;

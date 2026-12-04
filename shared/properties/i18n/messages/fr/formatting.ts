// French `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Ajouter la prise en charge d’Astro à Prettier',
  'formatting.astro.added': 'Prettier formate désormais les fichiers .astro.',
  'formatting.astro.adding': 'Ajout de la prise en charge d’Astro à Prettier…',
  'formatting.astro.copy': 'Copier les lignes',
  'formatting.astro.failed': 'Stacki n’a pas pu ajouter la prise en charge d’Astro à Prettier.',
  'formatting.astro.failedDetail': 'Stacki n’a pas pu ajouter la prise en charge d’Astro à Prettier : {detail}',
  'formatting.astro.manualBody':
    'Cette configuration Prettier est écrite sous forme de code, Stacki vous la laisse donc. Ajoutez-y ces lignes, puis formatez à nouveau.',
  'formatting.astro.manualTitle': 'Ajoutez ces lignes à {file}',
  'formatting.choice.none': 'Aucun formateur',
  'formatting.choice.notInstalled': 'Non installé dans ce projet',
  'formatting.choice.project': 'De ce projet',
  'formatting.choice.projectDetected': 'De ce projet ({formatter})',
  'formatting.choice.projectNothing': 'De ce projet (aucun trouvé)',
  'formatting.create.label': 'Formateur',
  'formatting.formatterFallback': 'Le formateur',
  'formatting.reason.astroSupport': 'Prettier a besoin de son plugin Astro pour formater les fichiers .astro.',
  'formatting.reason.notInstalled': '{formatter} n’est pas installé dans ce projet. Installez-le, puis réessayez.',
  'formatting.reason.other': 'Ce projet se formate avec {formatter}, que Stacki ne peut pas encore exécuter.',
  'formatting.reason.setting': 'Le formatage est désactivé pour ce projet dans Réglages > Réglages de l’éditeur.',
  'formatting.settings.formatter.info': 'Formate le code avec le formateur installé dans ce projet, selon ses propres réglages. Raccourci : {shortcut}.',
  'formatting.settings.formatter.label': 'Formateur',
  'formatting.settings.saveFailed': 'Stacki n’a pas pu enregistrer le réglage du formateur.',
  'formatting.settings.unreadable':
    'Le réglage du formateur du projet n’a pas pu être lu, les valeurs par défaut sont donc utilisées. Une modification ici le remplace.',
} as const satisfies CatalogOf<MessageKey>;

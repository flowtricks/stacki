// French `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.format': 'Formater',
  'formatting.action.formatWith': 'Formater avec {formatter}',
  'formatting.choice.none': 'Aucun formateur',
  'formatting.choice.notInstalled': 'Non installé dans ce projet',
  'formatting.choice.project': 'De ce projet',
  'formatting.choice.projectDetected': 'De ce projet ({formatter})',
  'formatting.choice.projectNothing': 'De ce projet (aucun trouvé)',
  'formatting.create.label': 'Formateur',
  'formatting.error.busy': 'Un autre formatage est encore en cours. Réessayez dans un instant.',
  'formatting.error.failed': '{formatter} n’a pas pu formater ce code.',
  'formatting.error.failedDetail': '{formatter} n’a pas pu formater ce code : {detail}',
  'formatting.error.nodeMissing': 'Node.js est introuvable, le formateur n’a donc pas pu s’exécuter.',
  'formatting.error.outputInvalid': '{formatter} a répondu autre chose que du code, rien n’a donc été modifié.',
  'formatting.error.outputTooLarge': '{formatter} a répondu avec plus de texte que Stacki n’en accepte, rien n’a donc été modifié.',
  'formatting.error.timeout': '{formatter} a mis plus de 10 secondes et a été arrêté.',
  'formatting.error.tooLarge': 'Ce code est trop volumineux pour être formaté.',
  'formatting.formatterFallback': 'Le formateur',
  'formatting.reason.failedInfo': 'Stacki n’a pas pu lire le formateur de ce projet.',
  'formatting.reason.noProject': 'Ouvrez un projet pour formater son code.',
  'formatting.reason.nothing': 'Ce projet n’a pas de formateur. Choisissez-en un dans Réglages > Réglages de l’éditeur.',
  'formatting.reason.notInstalled': '{formatter} n’est pas installé dans ce projet. Installez-le, puis réessayez.',
  'formatting.reason.other': 'Ce projet se formate avec {formatter}, que Stacki ne peut pas encore exécuter.',
  'formatting.reason.reading': 'Vérification du formateur de ce projet…',
  'formatting.reason.setting': 'Le formatage est désactivé pour ce projet dans Réglages > Réglages de l’éditeur.',
  'formatting.reason.unhosted': 'Le formatage s’exécute dans l’app Stacki, avec le formateur du projet.',
  'formatting.reason.unsupported': '{formatter} ne formate pas les fichiers {extension}.',
  'formatting.reason.unsupportedFile': '{formatter} ne formate pas ce code.',
  'formatting.settings.formatOnSave.info':
    'Formate un fichier de l’éditeur de fichiers à chaque enregistrement. Si le formatage échoue, le fichier est enregistré tel que saisi.',
  'formatting.settings.formatOnSave.label': 'Formater à l’enregistrement',
  'formatting.settings.formatter.info': 'Formate le code avec le formateur installé dans ce projet, selon ses propres réglages. Raccourci : {shortcut}.',
  'formatting.settings.formatter.label': 'Formateur',
  'formatting.settings.noProject': 'Ouvrez un projet pour choisir son formateur.',
  'formatting.settings.saveFailed': 'Stacki n’a pas pu enregistrer le réglage du formateur.',
  'formatting.settings.unreadable':
    'Le réglage du formateur du projet n’a pas pu être lu, les valeurs par défaut sont donc utilisées. Une modification ici le remplace.',
} as const satisfies CatalogOf<MessageKey>;

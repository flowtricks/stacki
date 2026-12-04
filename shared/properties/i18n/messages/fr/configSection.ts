// French `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Fermer',
  'configSection.done': 'Terminé',
  'configSection.inSection': 'Dans {section}',
  'configSection.more': 'Plus d’options',
  'configSection.pending': {
    one: '{count} modification à vérifier',
    other: '{count} modifications à vérifier',
  },
  'configSection.reset': 'Réinitialiser la section',
  'configSection.resetHelp': 'Remet chaque option définie ici à la valeur par défaut d’Astro. Vous vérifiez la modification avant son enregistrement.',
  'configSection.summary.code': '{label} défini dans le code',
  'configSection.summary.default': 'Par défaut',
  'configSection.summary.entries': {
    one: '{label} : {count} entrée',
    other: '{label} : {count} entrées',
  },
  'configSection.summary.imageDomains': {
    one: 'Images distantes de {count} site',
    other: 'Images distantes de {count} sites',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} langue',
    other: '{count} langues',
  },
  'configSection.summary.more': '+{count} de plus',
  'configSection.summary.off': '{label} désactivé',
  'configSection.summary.on': '{label} activé',
  'configSection.summary.value': '{label} : {value}',
  'configSection.tooMany': 'Ce sont plus de modifications qu’un enregistrement n’en accepte. Appuyez d’abord sur Terminé pour certaines, puis pour les autres.',
} as const satisfies CatalogOf<MessageKey>;

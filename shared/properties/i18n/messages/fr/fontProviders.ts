// French `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Afficher ses polices',
  'fontProviders.adobe.notFound': 'Adobe Fonts n’a aucun projet web publié avec cet ID. Vérifiez l’ID et publiez le projet sur fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID du projet web',
  'fontProviders.adobe.projectHelp':
    'Sur fonts.adobe.com, ouvrez Mes Adobe Fonts, puis Projets web. L’ID est le code court affiché avec votre projet. Ce n’est pas un mot de passe : chaque page qui utilise le projet l’affiche. Stacki ne vous demande jamais votre mot de passe Adobe.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki ne sait pas lire ce fournisseur, il le laisse donc tel quel. Modifiez-le dans le code.',
  'fontProviders.draft.package': 'Choisissez le paquet d’où vient la police.',
  'fontProviders.draft.project': 'Saisissez l’ID de votre projet web Adobe Fonts.',
  'fontProviders.freeCommercial': 'Gratuite pour un usage commercial',
  'fontProviders.fromProvider': 'Depuis {provider}',
  'fontProviders.package.add': 'Ajouter un paquet…',
  'fontProviders.package.choose': 'Choisir un paquet',
  'fontProviders.package.chooseFamily': 'Choisir une police',
  'fontProviders.package.family': 'Police',
  'fontProviders.package.familyHelp': 'Les polices que déclare la feuille de style du paquet.',
  'fontProviders.package.none': 'Aucun paquet de polices dans ce projet pour l’instant.',
  'fontProviders.package.notInstalled': 'Dans package.json, pas encore installé',
  'fontProviders.package.package': 'Paquet',
  'fontProviders.package.packageHelp':
    'Les paquets de polices que votre projet liste dans package.json. À la compilation du site, Astro lit les fichiers de la police dans le paquet.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Peut-être non pris en charge',
  'fontProviders.support.missing': '{name} n’est pas dans cette police, donc il n’a aucun effet.',
  'fontProviders.support.remove': 'Retirer {name}',
  'fontProviders.support.unknown': 'Impossible de vérifier ce que cette police prend en charge.',
} as const satisfies CatalogOf<MessageKey>;

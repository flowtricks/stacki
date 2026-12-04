// French `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Afficher ses polices',
  'fontOrigins.adobe.notFound': 'Adobe Fonts n’a aucun projet web publié avec cet ID. Vérifiez l’ID et publiez le projet sur fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID du projet web',
  'fontOrigins.adobe.projectHelp':
    'Sur fonts.adobe.com, ouvrez Mes Adobe Fonts, puis Projets web. L’ID est le code court affiché avec votre projet. Ce n’est pas un mot de passe : chaque page qui utilise le projet l’affiche. Stacki ne vous demande jamais votre mot de passe Adobe.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki ne sait pas lire ce fournisseur, il le laisse donc tel quel. Modifiez-le dans le code.',
  'fontOrigins.draft.package': 'Choisissez le paquet d’où vient la police.',
  'fontOrigins.draft.project': 'Saisissez l’ID de votre projet web Adobe Fonts.',
  'fontOrigins.freeCommercial': 'Gratuite pour un usage commercial',
  'fontOrigins.fromProvider': 'Depuis {provider}',
  'fontOrigins.package.add': 'Ajouter un paquet…',
  'fontOrigins.package.choose': 'Choisir un paquet',
  'fontOrigins.package.chooseFamily': 'Choisir une police',
  'fontOrigins.package.family': 'Police',
  'fontOrigins.package.familyHelp': 'Les polices que déclare la feuille de style du paquet.',
  'fontOrigins.package.none': 'Aucun paquet de polices dans ce projet pour l’instant.',
  'fontOrigins.package.notInstalled': 'Dans package.json, pas encore installé',
  'fontOrigins.package.package': 'Paquet',
  'fontOrigins.package.packageHelp':
    'Les paquets de polices que votre projet liste dans package.json. À la compilation du site, Astro lit les fichiers de la police dans le paquet.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Peut-être non pris en charge',
  'fontOrigins.support.missing': '{name} n’est pas dans cette police, donc il n’a aucun effet.',
  'fontOrigins.support.remove': 'Retirer {name}',
  'fontOrigins.support.unknown': 'Impossible de vérifier ce que cette police prend en charge.',
} as const satisfies CatalogOf<MessageKey>;

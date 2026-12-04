// English `fontOrigins` strings: the font providers beyond Google Fonts and Fontsource in Settings > Fonts (an Adobe
// Fonts web project, a font package, Google Icons, a provider Stacki cannot name). Desktop only: the Fonts screen is
// not in Studio, so Studio's catalogs leave this namespace out (studio/scripts/catalogBundle.ts). Alphabetical. The
// other locales hold exactly these keys, checked by the compiler and the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'fontOrigins.adobe.load': 'Show its fonts',
  'fontOrigins.adobe.notFound': 'Adobe Fonts has no published web project with this ID. Check the ID, and publish the project on fonts.adobe.com.',
  'fontOrigins.adobe.project': 'Web project ID',
  'fontOrigins.adobe.projectHelp':
    'On fonts.adobe.com, open My Adobe Fonts, then Web Projects. The ID is the short code shown with your project. It isn’t a password: every page that uses the project shows it. Stacki never asks for your Adobe password.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234',
  'fontOrigins.custom': 'Stacki can’t read this provider, so it leaves it as written. Change it in the code.',
  'fontOrigins.draft.package': 'Choose the package the font comes from.',
  'fontOrigins.draft.project': 'Type the ID of your Adobe Fonts web project.',
  'fontOrigins.freeCommercial': 'Free for commercial use',
  'fontOrigins.fromProvider': 'From {provider}',
  'fontOrigins.package.add': 'Add a package…',
  'fontOrigins.package.choose': 'Choose a package',
  'fontOrigins.package.chooseFamily': 'Choose a font',
  'fontOrigins.package.family': 'Font',
  'fontOrigins.package.familyHelp': 'The fonts the package’s stylesheet declares.',
  'fontOrigins.package.none': 'No font packages in this project yet.',
  'fontOrigins.package.notInstalled': 'In package.json, not installed yet',
  'fontOrigins.package.package': 'Package',
  'fontOrigins.package.packageHelp': 'Font packages your project lists in package.json. When the site is built, Astro reads the font’s files from the package.',
  'fontOrigins.provider.googleicons': 'Google Icons',
  'fontOrigins.support.mayNot': 'May not be supported',
  'fontOrigins.support.missing': '{name} isn’t in this font, so it has no effect.',
  'fontOrigins.support.remove': 'Remove {name}',
  'fontOrigins.support.unknown': 'Couldn’t check what this font supports.',
} as const satisfies CatalogOf<`fontOrigins.${string}`>;

export type MessageKey = keyof typeof messages;

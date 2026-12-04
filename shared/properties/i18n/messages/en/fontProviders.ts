// English `fontProviders` strings: the font providers beyond Google Fonts and Fontsource in Settings > Fonts (an Adobe
// Fonts web project, a font package, Google Icons, a provider Stacki cannot name). Desktop only: the Fonts screen is
// not in Studio, so Studio's catalogs leave this namespace out (studio/scripts/catalogBundle.ts). Alphabetical. The
// other locales hold exactly these keys, checked by the compiler and the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'fontProviders.adobe.load': 'Show its fonts',
  'fontProviders.adobe.notFound': 'Adobe Fonts has no published web project with this ID. Check the ID, and publish the project on fonts.adobe.com.',
  'fontProviders.adobe.project': 'Web project ID',
  'fontProviders.adobe.projectHelp':
    'On fonts.adobe.com, open My Adobe Fonts, then Web Projects. The ID is the short code shown with your project. It isn’t a password: every page that uses the project shows it. Stacki never asks for your Adobe password.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234',
  'fontProviders.custom': 'Stacki can’t read this provider, so it leaves it as written. Change it in the code.',
  'fontProviders.draft.package': 'Choose the package the font comes from.',
  'fontProviders.draft.project': 'Type the ID of your Adobe Fonts web project.',
  'fontProviders.freeCommercial': 'Free for commercial use',
  'fontProviders.fromProvider': 'From {provider}',
  'fontProviders.package.add': 'Add a package…',
  'fontProviders.package.choose': 'Choose a package',
  'fontProviders.package.chooseFamily': 'Choose a font',
  'fontProviders.package.family': 'Font',
  'fontProviders.package.familyHelp': 'The fonts the package’s stylesheet declares.',
  'fontProviders.package.none': 'No font packages in this project yet.',
  'fontProviders.package.notInstalled': 'In package.json, not installed yet',
  'fontProviders.package.package': 'Package',
  'fontProviders.package.packageHelp':
    'Font packages your project lists in package.json. When the site is built, Astro reads the font’s files from the package.',
  'fontProviders.provider.googleicons': 'Google Icons',
  'fontProviders.support.mayNot': 'May not be supported',
  'fontProviders.support.missing': '{name} isn’t in this font, so it has no effect.',
  'fontProviders.support.remove': 'Remove {name}',
  'fontProviders.support.unknown': 'Couldn’t check what this font supports.',
} as const satisfies CatalogOf<`fontProviders.${string}`>;

export type MessageKey = keyof typeof messages;

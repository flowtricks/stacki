// English `formatting` strings: the Format button and shortcut, why formatting is unavailable, what went wrong, the
// formatter choice in Settings and in the new-project wizards (docs/formatting.md). Alphabetical. The other locales
// hold exactly these keys, checked by the compiler and the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'formatting.action.addAstroSupport': 'Add Astro support to Prettier',
  'formatting.astro.added': 'Prettier now formats .astro files.',
  'formatting.astro.adding': 'Adding Astro support to Prettier…',
  'formatting.astro.copy': 'Copy lines',
  'formatting.astro.failed': 'Stacki could not add Astro support to Prettier.',
  'formatting.astro.failedDetail': 'Stacki could not add Astro support to Prettier: {detail}',
  'formatting.astro.manualBody': 'This Prettier config is written as code, so Stacki leaves it to you. Add these lines to it, then format again.',
  'formatting.astro.manualTitle': 'Add these lines to {file}',
  'formatting.choice.none': 'No formatter',
  'formatting.choice.notInstalled': 'Not installed in this project',
  'formatting.choice.project': 'From this project',
  'formatting.choice.projectDetected': 'From this project ({formatter})',
  'formatting.choice.projectNothing': 'From this project (none found)',
  'formatting.create.label': 'Formatter',
  'formatting.formatterFallback': 'The formatter',
  'formatting.reason.astroSupport': 'Prettier needs its Astro plugin to format .astro files.',
  'formatting.reason.notInstalled': '{formatter} is not installed in this project. Install it, then try again.',
  'formatting.reason.other': 'This project formats with {formatter}, which Stacki cannot run yet.',
  'formatting.reason.setting': 'Formatting is turned off for this project in Settings > Editor.',
  'formatting.settings.formatter.info': 'Formats code with the formatter installed in this project, using its own settings. Shortcut: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatter',
  'formatting.settings.saveFailed': 'Stacki could not save the formatter setting.',
  'formatting.settings.unreadable': 'The project’s formatter setting could not be read, so the defaults are in use. A change here replaces it.',
} as const satisfies CatalogOf<`formatting.${string}`>;

export type MessageKey = keyof typeof messages;

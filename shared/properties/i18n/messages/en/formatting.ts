// English `formatting` strings: the Format button and shortcut, why formatting is unavailable, what went wrong, the
// formatter choice in Settings and in the new-project wizards (docs/formatting.md). Alphabetical. The other locales
// hold exactly these keys, checked by the compiler and the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'formatting.action.format': 'Format',
  'formatting.action.formatWith': 'Format with {formatter}',
  'formatting.choice.none': 'No formatter',
  'formatting.choice.notInstalled': 'Not installed in this project',
  'formatting.choice.project': 'From this project',
  'formatting.choice.projectDetected': 'From this project ({formatter})',
  'formatting.choice.projectNothing': 'From this project (none found)',
  'formatting.create.label': 'Formatter',
  'formatting.error.busy': 'Another format is still running. Try again in a moment.',
  'formatting.error.failed': '{formatter} could not format this code.',
  'formatting.error.failedDetail': '{formatter} could not format this code: {detail}',
  'formatting.error.nodeMissing': 'Node.js was not found, so the formatter could not run.',
  'formatting.error.outputInvalid': '{formatter} answered with something that is not code, so nothing was changed.',
  'formatting.error.outputTooLarge': '{formatter} answered with more text than Stacki accepts, so nothing was changed.',
  'formatting.error.timeout': '{formatter} took longer than 10 seconds and was stopped.',
  'formatting.error.tooLarge': 'This code is too large to format.',
  'formatting.formatterFallback': 'The formatter',
  'formatting.reason.failedInfo': 'Stacki could not read this project’s formatter.',
  'formatting.reason.noProject': 'Open a project to format its code.',
  'formatting.reason.nothing': 'This project has no formatter. Choose one in Settings > Editor.',
  'formatting.reason.notInstalled': '{formatter} is not installed in this project. Install it, then try again.',
  'formatting.reason.other': 'This project formats with {formatter}, which Stacki cannot run yet.',
  'formatting.reason.reading': 'Checking this project’s formatter…',
  'formatting.reason.setting': 'Formatting is turned off for this project in Settings > Editor.',
  'formatting.reason.unhosted': 'Formatting runs in the Stacki app, with the project’s own formatter.',
  'formatting.reason.unsupported': '{formatter} does not format {extension} files.',
  'formatting.reason.unsupportedFile': '{formatter} does not format this code.',
  'formatting.settings.formatOnSave.info': 'Formats a file in the Files editor each time it is saved. If formatting fails, the file is saved as typed.',
  'formatting.settings.formatOnSave.label': 'Format on save',
  'formatting.settings.formatter.info': 'Formats code with the formatter installed in this project, using its own settings. Shortcut: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatter',
  'formatting.settings.noProject': 'Open a project to choose its formatter.',
  'formatting.settings.saveFailed': 'Stacki could not save the formatter setting.',
  'formatting.settings.unreadable': 'The project’s formatter setting could not be read, so the defaults are in use. A change here replaces it.',
} as const satisfies CatalogOf<`formatting.${string}`>;

export type MessageKey = keyof typeof messages;

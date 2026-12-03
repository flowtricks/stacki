// English `recovery` strings: the source of truth for every key beginning `recovery.` (docs/i18n.md). Alphabetical.
// What a person reads when something fails: the recovery screen, the notice over a stalled open, over the canvas and over a dev server that is down.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'recovery.pane.canvas': 'The canvas',
  'recovery.pane.codeView': 'The code view',
  'recovery.pane.leftPanel': 'This panel',
  'recovery.pane.rightPanel': 'This panel',
  'recovery.reason.loadFailed': 'The app window could not load ({description}, code {code}).',
  'recovery.reason.loopGuard': 'It was reloaded {count} times and kept failing, so Stacki stopped trying.',
  'recovery.reason.renderError': 'The interface crashed while drawing: {message}',
  'recovery.reason.rendererGone': 'The app window stopped unexpectedly ({reason}).',
  'recovery.screen.copied': 'Copied',
  'recovery.screen.copyDetails': 'Copy details',
  'recovery.screen.filesSafe': 'Your project files on disk were not changed.',
  'recovery.screen.openProject': 'Open another project',
  'recovery.screen.reload': 'Reload',
  'recovery.screen.title': 'Stacki needs to recover',
} as const satisfies CatalogOf<`recovery.${string}`>;

export type MessageKey = keyof typeof messages;

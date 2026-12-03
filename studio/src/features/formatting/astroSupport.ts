// Studio's Astro support for Prettier, in place of Desktop's src/ui/codeFormat/astroSupport.tsx
// (scripts/shared-source.json): Studio installs no packages and runs no formatter, so there is nothing to add and a
// press of Format says only that formatting runs in the Stacki app (docs/formatting.md, "Studio").
import type { Translator } from '../../../vendor/stacki/src/lib/i18n/localeContext';
import { reportActionToast } from '../../../vendor/stacki/src/ui/errorNotices';
import type { FormatBlocker } from './formatCode';
import { formatBlockerText } from './formatMessages';

export function runAddAstroSupport(_projectPath: string, _translate: Translator): Promise<boolean> {
  return Promise.resolve(false);
}

export function reportFormatBlocker(blocker: FormatBlocker, _projectPath: string | undefined, translate: Translator, _retry: () => void): void {
  reportActionToast(formatBlockerText(translate, blocker), 'info', [], { key: 'code-format' });
}

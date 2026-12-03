// Studio's formatting words, in place of Desktop's src/ui/codeFormat/formatMessages.ts (scripts/shared-source.json).
// Studio never runs a formatter (docs/formatting.md, "Studio"), so every reason and every failure is the one sentence
// that formatting runs in the Stacki app. Desktop's `formatting` catalogs stay out of the release
// (scripts/catalogBundle.ts DESKTOP_ONLY_NAMESPACES); these two words live in the `studio` namespace instead.
import type { Translator } from '../../../vendor/stacki/src/lib/i18n/localeContext';
import { currentDesktopPlatform } from '../../../vendor/stacki/src/lib/shortcutLabel';
import type { FormatBlocker, FormatError } from './formatCode';

export function formatShortcutLabel(platform: NodeJS.Platform = currentDesktopPlatform()): string {
  return platform === 'darwin' ? '⇧⌥F' : 'Shift+Alt+F';
}

export function astroSupportActionText(translate: Translator): string {
  return translate('studio.format.unavailable');
}

export function formatActionText(translate: Translator): string {
  return translate('studio.format.action');
}

export function formatReadyText(translate: Translator, _info: unknown): string {
  return translate('studio.format.unavailable');
}

export function formatterLabelOf(_info: unknown): string {
  return '';
}

export function formatBlockerText(translate: Translator, _blocker: FormatBlocker): string {
  return translate('studio.format.unavailable');
}

export function formatErrorText(translate: Translator, _error: FormatError, _formatter: string): string {
  return translate('studio.format.unavailable');
}

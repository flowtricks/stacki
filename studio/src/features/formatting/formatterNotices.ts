// Studio's formatter-choice notices, in place of Desktop's src/ui/codeFormat/formatterNotices.ts
// (scripts/shared-source.json). Studio runs no formatter, so none of these answers reaches it; keeping Desktop's words
// out keeps the `formatting` catalogs out of Studio's release (scripts/catalogBundle.ts DESKTOP_ONLY_NAMESPACES).
import type { CodeFormatReply } from '../../../vendor/stacki/shared/ipc/codeIntel';
import type { Translator } from '../../../vendor/stacki/src/lib/i18n/localeContext';

export function formatterChoiceNotice(
  _reply: Extract<CodeFormatReply, { readonly kind: 'off' | 'not-installed' | 'other-formatter' }>,
  _translate: Translator,
): string {
  return '';
}

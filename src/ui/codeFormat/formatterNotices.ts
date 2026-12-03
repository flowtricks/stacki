// What Format says when the project's formatter choice stops it (docs/formatting.md): formatting turned off for the
// project, a chosen formatter that is not installed, a formatter Stacki does not run. Kept apart from useCodeFormat.ts
// so Studio, which runs no formatter, maps it to its own and carries none of the formatting catalogs.
import type { CodeFormatReply } from '../../../shared/ipc/codeIntel';
import type { Translator } from '../../lib/i18n/localeContext';

export function formatterChoiceNotice(
  reply: Extract<CodeFormatReply, { readonly kind: 'off' | 'not-installed' | 'other-formatter' }>,
  translate: Translator,
): string {
  switch (reply.kind) {
    case 'off':
      return translate('formatting.reason.setting');
    case 'not-installed':
      return translate('formatting.reason.notInstalled', { formatter: reply.formatter === '' ? translate('formatting.formatterFallback') : reply.formatter });
    case 'other-formatter':
      return translate('formatting.reason.other', { formatter: reply.formatter });
    default: {
      const exhaustive: never = reply;
      return exhaustive;
    }
  }
}

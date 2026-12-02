// What a field says when going back to a plain value cleared code that value
// could not hold: the {} toggle (propFieldModel.ts) and a conditional's unlink
// (ConditionalValue.tsx). The clearing write is one undo step, so Undo brings
// the code back; the notice's action restores it too, for a host with no undo
// (a property form).
//
// The notice lasts only while its action still means what it says
// (toastRelevance.ts): `ticket` is taken just before the clearing write, which is
// the one edit the notice explains. ⌘Z or a redo, any later edit, another
// document or another selection takes the notice down, since its action would
// then rewrite the code over a state it no longer describes.

import type { Translator } from '../../../shared/properties/i18n/messageRef';
import { reportActionToast } from '../../ui/errorNotices';
import type { ToastBinding, ToastTicket } from '../../ui/toastRelevance';

/** Says the code was cleared, offering `restore` to write it back. */
export function reportCodeCleared(translate: Translator, ticket: ToastTicket, restore: () => void): void {
  reportActionToast(translate('props.codeCleared.notice'), 'info', [{ label: translate('props.codeCleared.restore'), run: restore }], {
    binding: fieldBinding(ticket),
  });
}

/** Says a binding was replaced by the field's plain control, offering `restore` to write the expression back (⌘Z does too). */
export function reportBindingRemoved(translate: Translator, ticket: ToastTicket, restore: () => void): void {
  reportActionToast(translate('props.bindingRemoved.notice'), 'info', [{ label: translate('props.bindingRemoved.undo'), run: restore }], {
    binding: fieldBinding(ticket),
  });
}

function fieldBinding(ticket: ToastTicket): ToastBinding {
  return { ticket, editsOwn: 1, selection: 'dismiss' };
}

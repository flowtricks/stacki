// Asks, in the app's own choice dialog, what to do with a draft the server's copy replaced (draftReplacement.ts). Why a dialog: the
// conflict pauses saving, and a person who never opens the status menu must still see that a choice is waiting and make it. Each
// conflict is asked about once; a dismissed dialog leaves the same two choices in the status menu, and a reload asks again.
import { useEffect } from 'react';
import { choiceDialog } from '../../../vendor/stacki/src/ui/ConfirmDialog';
import { useTranslate } from '../../../vendor/stacki/src/lib/i18n/useTranslate';
import type { ReplacedDraft } from './draftReplacement';
import type { SharedDocument } from './useDocument';

// Held weakly: a conflict leaves with its document, and the same conflict is never asked about twice, even if the header remounts.
const asked = new WeakSet<ReplacedDraft>();

export function useReplacedDraftChoice(document: SharedDocument | undefined) {
  const translate = useTranslate();
  const replacement = document?.replacement;
  useEffect(() => {
    if (document === undefined) {
      return;
    }
    if (replacement === undefined) {
      return;
    }
    if (asked.has(replacement)) {
      return;
    }
    asked.add(replacement);
    void choiceDialog({
      title: translate('studio.draftReplaced.dialogTitle'),
      body: translate('studio.draftReplaced.dialogBody'),
      choices: [
        { id: 'keep', label: translate('studio.draftReplaced.keep'), hint: translate('studio.draftReplaced.keepHint'), recommended: true },
        { id: 'latest', label: translate('studio.draftReplaced.latest'), hint: translate('studio.draftReplaced.latestHint') },
      ],
      cancelLabel: translate('studio.draftReplaced.later'),
    }).then((answer) => {
      switch (answer) {
        case 'keep':
        case 'latest':
          document.resolveReplacedDraft(answer);
          return;
        case undefined:
          // "Decide later", Escape or a click outside: the status menu keeps both choices.
          return;
        default:
          throw new Error(`Assertion failed: the dialog answers only with its own choices, not ${answer}`);
      }
    });
  }, [document, replacement, translate]);
}

// The Redirects screen's life: the list (src/ui/settingsSource/useHostScreen.ts) and the edits made from it. Each edit
// is written at once as one step of the app's undo, and said in a toast whose Undo runs that same history step, so ⌘Z
// and the toast never disagree; the toast goes away by itself once another edit, an undo or a redo makes its Undo mean
// something else (src/ui/toastRelevance.ts). Nothing asks "are you sure": every change can be taken back.
import { useCallback } from 'react';
import type { RedirectEdit, RedirectError, RedirectsState } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { RedirectsHost } from '../../lib/redirectsHost';
import { reportActionToast } from '../../ui/errorNotices';
import { ScreenCache, useHostScreen, type HostScreen } from '../../ui/settingsSource/useHostScreen';
import { toastTicket } from '../../ui/toastRelevance';
import { REDIRECT_ERROR_KEYS } from './redirectsText';

const CACHE = new ScreenCache<RedirectsState>();

export interface RedirectsScreen extends HostScreen<RedirectsState, RedirectError> {
  /** Writes the edit and says so with `message` and an Undo; true when it was written (a failure is its own toast). */
  readonly write: (edit: RedirectEdit, message: string) => Promise<boolean>;
}

export function useRedirects(host: RedirectsHost): RedirectsScreen {
  const translate = useTranslate();
  const screen = useHostScreen<RedirectsState, RedirectError>(host, {
    cache: CACHE,
    errorText: (error: RedirectError) => translate(REDIRECT_ERROR_KEYS[error.code]),
    undoLabel: translate('redirects.undo.label'),
    failedText: translate('redirects.error.filesystem'),
  });
  const { run } = screen;
  const write = useCallback(
    async (edit: RedirectEdit, message: string): Promise<boolean> => {
      // Taken before the write: the one edit this toast explains (toastRelevance.ts).
      const ticket = toastTicket();
      const written = await run((current) => host.change({ revision: current.revision, edit }));
      if (written) {
        const undo = host.undo;
        reportActionToast(message, 'success', undo === undefined ? [] : [{ label: translate('redirects.undo'), run: undo }], {
          binding: { ticket, editsOwn: 1, selection: 'keep' },
        });
      }
      return written;
    },
    [host, run, translate],
  );
  return { ...screen, write };
}

// The Redirects screen's life: the list (src/ui/settingsSource/useHostScreen.ts) and the one edit being made. An
// edit is drafted in a window, previewed by the host ("Review changes"), and written as one undo step on Save.
import { useCallback } from 'react';
import type { RedirectEdit, RedirectError, RedirectsPlan, RedirectsState } from '../../../shared/properties/redirects/redirectsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { RedirectsHost } from '../../lib/redirectsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import { ScreenCache, useHostScreen, type HostScreen } from '../../ui/settingsSource/useHostScreen';
import { REDIRECT_ERROR_KEYS } from './redirectsText';

const CACHE = new ScreenCache<RedirectsState>();

export interface RedirectsScreen extends HostScreen<RedirectsState, RedirectError> {
  /** What the edit would change; undefined when it cannot be made (the toast says why). */
  readonly preview: (edit: RedirectEdit) => Promise<RedirectsPlan | undefined>;
  /** Writes the edit; true when it was written. */
  readonly save: (edit: RedirectEdit) => Promise<boolean>;
}

export function useRedirects(host: RedirectsHost): RedirectsScreen {
  const translate = useTranslate();
  const screen = useHostScreen<RedirectsState, RedirectError>(host, {
    cache: CACHE,
    errorText: (error: RedirectError) => translate(REDIRECT_ERROR_KEYS[error.code]),
    undoLabel: translate('redirects.undo.label'),
    failedText: translate('redirects.error.filesystem'),
  });
  const state = screen.load.kind === 'ready' ? screen.load.state : undefined;
  const preview = useCallback(
    async (edit: RedirectEdit): Promise<RedirectsPlan | undefined> => {
      if (state === undefined) {
        return undefined;
      }
      try {
        const planned = await host.preview({ revision: state.revision, edit });
        if (planned.ok) {
          return planned.value;
        }
        reportErrorToast(translate(REDIRECT_ERROR_KEYS[planned.error.code]));
      } catch (failure: unknown) {
        console.warn('Previewing a redirect failed.', failure);
        reportErrorToast(translate('redirects.error.filesystem'));
      }
      return undefined;
    },
    [host, state, translate],
  );
  const save = useCallback((edit: RedirectEdit) => screen.run((current) => host.change({ revision: current.revision, edit })), [host, screen]);
  return { ...screen, preview, save };
}

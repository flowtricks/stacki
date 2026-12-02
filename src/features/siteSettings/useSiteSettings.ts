// The Site settings screen's life: the description (src/ui/settingsSource/useHostScreen.ts) and the one change
// being reviewed. A control proposes a change; the host previews it ("Review changes"); Save writes it as one
// undo step. Nothing is written before Save.
import { useCallback, useState } from 'react';
import type { SiteChange, SiteError, SitePlan, SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SiteSettingsHost } from '../../lib/siteSettingsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import { ScreenCache, useHostScreen, type HostScreen } from '../../ui/settingsSource/useHostScreen';
import { SITE_ERROR_KEYS } from './siteSettingsText';

const CACHE = new ScreenCache<SiteSettingsState>();

export type SiteReview =
  | { readonly kind: 'none' }
  | { readonly kind: 'planning'; readonly changes: readonly SiteChange[] }
  | { readonly kind: 'ready'; readonly changes: readonly SiteChange[]; readonly plan: SitePlan }
  | { readonly kind: 'saving'; readonly changes: readonly SiteChange[]; readonly plan: SitePlan };

export interface SiteSettingsScreen extends HostScreen<SiteSettingsState, SiteError> {
  readonly review: SiteReview;
  /** Asks the host what these changes would do, and shows it. */
  readonly propose: (changes: readonly SiteChange[]) => void;
  readonly cancel: () => void;
  /** Writes the reviewed changes; true when they were written. */
  readonly save: () => Promise<boolean>;
}

export function useSiteSettings(host: SiteSettingsHost): SiteSettingsScreen {
  const translate = useTranslate();
  const screen = useHostScreen<SiteSettingsState, SiteError>(host, {
    cache: CACHE,
    errorText: (error: SiteError) => translate(SITE_ERROR_KEYS[error.code]),
    undoLabel: translate('site.undo.label'),
    failedText: translate('site.error.filesystem'),
  });
  const [review, setReview] = useState<SiteReview>({ kind: 'none' });
  const state = screen.load.kind === 'ready' ? screen.load.state : undefined;

  const propose = useCallback(
    (changes: readonly SiteChange[]): void => {
      if (state === undefined || changes.length === 0) {
        return;
      }
      setReview({ kind: 'planning', changes });
      host.preview({ revision: state.revision, changes }).then(
        (planned) => {
          if (planned.ok) {
            setReview({ kind: 'ready', changes, plan: planned.value });
          } else {
            reportErrorToast(translate(SITE_ERROR_KEYS[planned.error.code]));
            setReview({ kind: 'none' });
            screen.reload();
          }
        },
        (failure: unknown) => {
          console.warn('Previewing a site setting failed.', failure);
          reportErrorToast(translate('site.error.filesystem'));
          setReview({ kind: 'none' });
        },
      );
    },
    [host, screen, state, translate],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (review.kind !== 'ready') {
      return false;
    }
    setReview({ ...review, kind: 'saving' });
    const written = await screen.run((current) => host.change({ revision: current.revision, changes: review.changes }));
    setReview(written ? { kind: 'none' } : { kind: 'ready', changes: review.changes, plan: review.plan });
    return written;
  }, [host, review, screen]);

  return { ...screen, review, propose, cancel: () => setReview({ kind: 'none' }), save };
}

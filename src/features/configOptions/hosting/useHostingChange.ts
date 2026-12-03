// The Hosting rows' one change at a time: a choice is planned by the host (nothing written), shown in Review changes,
// and written only on Save; Cancel drops it. Choosing "Build on each visit" in a site with no adapter opens the
// host's "Add a server adapter" dialog instead. A refused plan or write is a toast and the review closes; nothing is
// appended to the screen.
import { useCallback, useRef, useState } from 'react';
import type { HostingChange, HostingPlan } from '../../../../shared/properties/siteHosting';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import type { SiteHostingHost } from '../../../lib/siteHostingHost';
import { reportErrorToast } from '../../../ui/errorNotices';

export type HostingReview =
  | { readonly kind: 'none' }
  | { readonly kind: 'adapter-dialog' }
  | { readonly kind: 'planning'; readonly change: HostingChange }
  | { readonly kind: 'ready'; readonly plan: HostingPlan; readonly removePackage: boolean }
  | { readonly kind: 'saving'; readonly plan: HostingPlan; readonly removePackage: boolean };

export interface HostingChanges {
  readonly review: HostingReview;
  readonly propose: (change: HostingChange) => void;
  readonly openAdapterDialog: () => void;
  readonly toggleRemovePackage: () => void;
  readonly cancel: () => void;
  /** Writes the reviewed change; true when it was written. */
  readonly save: () => Promise<boolean>;
}

export function useHostingChange(host: SiteHostingHost | undefined): HostingChanges {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [review, setReview] = useState<HostingReview>({ kind: 'none' });
  // A plan that arrives after Cancel (or after another choice) is dropped: only the latest request may open a review.
  const latest = useRef(0);

  const propose = useCallback(
    (change: HostingChange): void => {
      if (host === undefined) {
        return;
      }
      latest.current += 1;
      const request = latest.current;
      setReview({ kind: 'planning', change });
      host.plan(change).then(
        (planned) => {
          if (request !== latest.current) {
            return;
          }
          if (planned.ok) {
            setReview({ kind: 'ready', plan: planned.value, removePackage: false });
            return;
          }
          reportErrorToast(translateDescribed(planned.error));
          setReview({ kind: 'none' });
        },
        (failure: unknown) => {
          console.warn('Planning a hosting change failed.', failure);
          reportErrorToast(translate('site.error.filesystem'));
          setReview({ kind: 'none' });
        },
      );
    },
    [host, translate, translateDescribed],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (host === undefined || review.kind !== 'ready') {
      return false;
    }
    const { plan, removePackage } = review;
    setReview({ kind: 'saving', plan, removePackage });
    const applied = await host.apply({ change: plan.change, revision: plan.revision, removePackage: removePackage && plan.removable !== undefined });
    if (!applied.ok) {
      reportErrorToast(translateDescribed(applied.error));
      setReview({ kind: 'ready', plan, removePackage });
      return false;
    }
    if (removePackage && plan.removable !== undefined && !applied.value.packageRemoved) {
      reportErrorToast(translate('siteHosting.error.remove', { package: plan.removable }));
    }
    setReview({ kind: 'none' });
    return true;
  }, [host, review, translate, translateDescribed]);

  const cancel = useCallback((): void => {
    latest.current += 1;
    setReview({ kind: 'none' });
  }, []);

  const toggleRemovePackage = useCallback((): void => {
    setReview((current) => (current.kind === 'ready' ? { ...current, removePackage: !current.removePackage } : current));
  }, []);

  const openAdapterDialog = useCallback((): void => {
    latest.current += 1;
    setReview({ kind: 'adapter-dialog' });
  }, []);

  return { review, propose, openAdapterDialog, toggleRemovePackage, cancel, save };
}

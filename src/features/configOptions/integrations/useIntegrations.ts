// The Add-ons rows' life: the add-ons read from the host (again whenever astro.config's revision moves), and one
// edit at a time: proposed, planned by the host (nothing written), shown in Review changes, written only on Save.
// Cancel drops it. Refusals are toasts; nothing is appended to the screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Digest } from '../../../../shared/core/brand';
import type { IntegrationEdit, IntegrationPlan, IntegrationsView } from '../../../../shared/properties/siteIntegrations';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import type { SiteIntegrationsHost } from '../../../lib/siteIntegrationsHost';
import { reportErrorToast } from '../../../ui/errorNotices';

export type IntegrationReview =
  | { readonly kind: 'none' }
  | { readonly kind: 'planning'; readonly edit: IntegrationEdit }
  | { readonly kind: 'ready'; readonly plan: IntegrationPlan; readonly removePackage: boolean }
  | { readonly kind: 'saving'; readonly plan: IntegrationPlan; readonly removePackage: boolean };

export interface Integrations {
  /** Undefined until the host answers, or where there is no host. */
  readonly view: IntegrationsView | undefined;
  readonly review: IntegrationReview;
  readonly propose: (edit: IntegrationEdit) => void;
  readonly toggleRemovePackage: () => void;
  readonly cancel: () => void;
  readonly save: () => Promise<boolean>;
}

export function useIntegrations(host: SiteIntegrationsHost | undefined, revision: Digest): Integrations {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [view, setView] = useState<IntegrationsView | undefined>(undefined);
  const [review, setReview] = useState<IntegrationReview>({ kind: 'none' });
  const latest = useRef(0);

  useEffect(() => {
    if (host === undefined) {
      return undefined;
    }
    let live = true;
    void host.read().then((read) => {
      if (!live) {
        return;
      }
      if (read.ok) {
        setView(read.value);
      } else {
        reportErrorToast(translateDescribed(read.error));
      }
    });
    return () => {
      live = false;
    };
  }, [host, revision, translateDescribed]);

  const propose = useCallback(
    (edit: IntegrationEdit): void => {
      if (host === undefined) {
        return;
      }
      latest.current += 1;
      const request = latest.current;
      setReview({ kind: 'planning', edit });
      host.plan(edit).then(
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
          console.warn('Planning an add-on change failed.', failure);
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
    const applied = await host.apply({ edit: plan.edit, revision: plan.revision, removePackage: removePackage && plan.removable !== undefined });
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

  return { view, review, propose, toggleRemovePackage, cancel, save };
}

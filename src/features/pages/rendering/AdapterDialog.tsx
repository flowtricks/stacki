// "Add a server adapter": what choosing "Build on each visit" in a site with no adapter opens. One sentence says why
// an adapter is needed; the host's adapter is chosen when the site's host is known, otherwise the person picks one.
// Review changes shows every file the step writes as a highlighted diff, and the package it installs. Confirming
// installs the package, writes those files and the page's mode as one undo step; Cancel changes nothing.
// Failures are toasts; nothing is appended to the dialog.
import { Fragment, useEffect, useState } from 'react';
import type { AdapterPlan } from '../../../../shared/properties/adapterPlan';
import { ADAPTER_PACKAGES, RENDERING_ADAPTERS, type RenderingAdapter } from '../../../../shared/properties/pageRendering';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import { reportErrorToast } from '../../../ui/errorNotices';
import Popup from '../../../ui/Popup';
import { SkeletonRows } from '../../../ui/Skeleton';
import TipAnchor from '../../../ui/TipAnchor';
import type { PageRenderingHost } from './renderingHost';

type Review =
  | { readonly kind: 'planning'; readonly adapter: RenderingAdapter | undefined }
  | { readonly kind: 'ready'; readonly plan: AdapterPlan; readonly picked: boolean }
  | { readonly kind: 'adding'; readonly plan: AdapterPlan; readonly picked: boolean };

/** What the dialog needs of a host: Page settings' rendering host, or Settings > Site's hosting rows (for the site's mode). */
export type AdapterDialogHost = Pick<PageRenderingHost, 'planAdapter' | 'addAdapter' | 'adapterUnavailable' | 'drawDiff'>;

export function AdapterDialog({ host, close }: { readonly host: AdapterDialogHost; readonly close: () => void }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [review, setReview] = useState<Review>({ kind: 'planning', adapter: undefined });
  const planAdapter = host.planAdapter;
  const planning = review.kind === 'planning' ? review.adapter : undefined;
  const isPlanning = review.kind === 'planning';
  useEffect(() => {
    if (!isPlanning || planAdapter === undefined) {
      return undefined;
    }
    let live = true;
    void planAdapter(planning).then((planned) => {
      if (!live) {
        return;
      }
      if (planned.ok) {
        // Once the person has picked, the dropdown stays: the host's choice is only where it starts.
        setReview({ kind: 'ready', plan: planned.value, picked: planning !== undefined });
        return;
      }
      reportErrorToast(translateDescribed(planned.error));
      close();
    });
    return () => {
      live = false;
    };
  }, [isPlanning, planning, planAdapter, translateDescribed, close]);
  const confirm = async (): Promise<void> => {
    if (review.kind !== 'ready') {
      return;
    }
    setReview({ ...review, kind: 'adding' });
    const added = await host.addAdapter(review.plan.adapter);
    if (added.ok) {
      close();
      return;
    }
    reportErrorToast(translateDescribed(added.error));
    setReview({ ...review, kind: 'ready' });
  };
  const unavailable = host.adapterUnavailable === undefined ? undefined : translateDescribed(host.adapterUnavailable);
  const plan = review.kind === 'planning' ? undefined : review.plan;
  const confirmButton = (
    <button type="button" className="primary" disabled={review.kind !== 'ready' || unavailable !== undefined} onClick={() => void confirm()}>
      {translate('pages.rendering.adapter.confirm')}
    </button>
  );
  return (
    <Popup className="modal page-rendering-adapter" label={translate('pages.rendering.adapter.title')} onClose={close} dismissible={review.kind !== 'adding'}>
      {({ close: dismiss }) => (
        <div className="page-rendering-adapter-body">
          <div className="page-settings-title">{translate('pages.rendering.adapter.title')}</div>
          <p className="page-rendering-adapter-reason">{translate('pages.rendering.adapter.reason')}</p>
          {plan !== undefined && (!plan.fromHost || (review.kind !== 'planning' && review.picked)) && (
            <div className="page-settings-field">
              <label>{translate('pages.rendering.adapter.choose')}</label>
              <Dropdown
                ariaLabel={translate('pages.rendering.adapter.choose')}
                value={plan.adapter}
                disabled={review.kind !== 'ready'}
                options={RENDERING_ADAPTERS.map((adapter) => ({ value: adapter, label: ADAPTER_PACKAGES[adapter].label }))}
                onChange={(adapter) => {
                  if (adapter !== plan.adapter) {
                    setReview({ kind: 'planning', adapter });
                  }
                }}
              />
            </div>
          )}
          {unavailable === undefined && <ReviewChanges plan={plan} host={host} />}
          <div className="page-settings-confirm-buttons">
            <button type="button" disabled={review.kind === 'adding'} onClick={dismiss}>
              {translate('ui.cancel')}
            </button>
            {/* What confirming does beyond the review (or why it cannot be done here) is the button's tooltip. */}
            <TipAnchor text={unavailable ?? translate('pages.rendering.adapter.undoNote')}>{confirmButton}</TipAnchor>
          </div>
        </div>
      )}
    </Popup>
  );
}

// Every file the step writes, as the AI panel shows a change: a highlighted diff per file. A skeleton while main plans.
function ReviewChanges({ plan, host }: { readonly plan: AdapterPlan | undefined; readonly host: AdapterDialogHost }) {
  const translate = useTranslate();
  return (
    <section className="page-settings-section page-rendering-review">
      <h3>{translate('pages.rendering.adapter.review')}</h3>
      {plan === undefined ? (
        <SkeletonRows count={4} />
      ) : (
        <>
          {/* The package is part of the change: listed first, as the files are, never as a note under them. */}
          <div className="page-rendering-package">{translate('pages.rendering.adapter.install', { package: plan.packageName })}</div>
          {plan.files.map((file) => (
            <Fragment key={file.file}>{host.drawDiff(file)}</Fragment>
          ))}
        </>
      )}
    </section>
  );
}

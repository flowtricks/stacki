// "Review changes" for a Hosting row, in the Site screen's own review window: the package it installs (listed first,
// as part of the change), the lines of astro.config it swaps, and the pages it affects, in plain words. When an
// adapter is taken out or switched, a switch offers to remove the old package too, off by default (as the Packages
// screen keeps a package unless asked). Save installs, writes one undo step, and the confirm button's tip says what
// Undo will and will not put back. Cancel changes nothing. Failures are toasts; nothing is appended to the window.
import type { ReactNode } from 'react';
import { previewOf } from '../../../../shared/properties/siteSettings/changePreview';
import type { HostingPlan, PageList } from '../../../../shared/properties/siteHosting';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import { CodeInline } from '../../../ui/CodeBlock';
import Popup from '../../../ui/Popup';
import { ChangeReview } from '../../../ui/settingsSource/ChangeReview';
import { Skeleton, SkeletonRows } from '../../../ui/Skeleton';
import { Switch } from '../../../ui/Switch';
import TipAnchor from '../../../ui/TipAnchor';
import type { HostingReview } from './useHostingChange';
import { useGrowingSlice } from '../../../ui/growingSlice';

export function HostingReviewDialog({
  review,
  onRemovePackage,
  onCancel,
  onSave,
}: {
  readonly review: HostingReview;
  readonly onRemovePackage: () => void;
  readonly onCancel: () => void;
  readonly onSave: () => Promise<boolean>;
}) {
  const translate = useTranslate();
  if (review.kind === 'none' || review.kind === 'adapter-dialog') {
    return undefined;
  }
  const plan = review.kind === 'planning' ? undefined : review.plan;
  const removePackage = review.kind === 'planning' ? false : review.removePackage;
  return (
    <Popup
      className="modal config-review-dialog"
      role="dialog"
      label={translate('site.review.title')}
      onClose={onCancel}
      dismissible={review.kind !== 'saving'}
    >
      {({ close }) => (
        <>
          <div className="modal-header">{translate('site.review.title')}</div>
          <div className="modal-body config-review-body" data-hosting-review="">
            {plan === undefined ? (
              <div className="config-review-loading" aria-busy="true">
                <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
              </div>
            ) : (
              <>
                {plan.install !== undefined && (
                  <div className="source-impact" data-impact="install">
                    <span className="source-impact-title">{translate('siteHosting.review.install', { package: plan.install })}</span>
                  </div>
                )}
                <ChangeReview changes={plan.files.map((file) => previewOf(file.file, file.before, file.after))}>
                  <Impact plan={plan} />
                </ChangeReview>
                {plan.removable !== undefined && (
                  <label className="site-hosting-remove" data-remove-package={removePackage ? 'yes' : 'no'}>
                    <TipAnchor text={translate('siteHosting.review.removeHelp')}>
                      <span className="site-hosting-remove-label">{translate('siteHosting.review.remove', { package: plan.removable })}</span>
                    </TipAnchor>
                    <Switch
                      label={translate('siteHosting.review.remove', { package: plan.removable })}
                      checked={removePackage}
                      disabled={review.kind === 'saving'}
                      onToggle={onRemovePackage}
                    />
                  </label>
                )}
              </>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close} disabled={review.kind === 'saving'}>
              {translate('site.cancel')}
            </button>
            {/* What Undo will and will not put back is the button's tip, never a note under the review. */}
            <TipAnchor text={plan === undefined ? undefined : translate(undoNoteKey(plan, { removePackage }))}>
              <button
                type="button"
                className="primary"
                disabled={review.kind !== 'ready'}
                onClick={() =>
                  void onSave().then((written) => {
                    if (written) {
                      close();
                    }
                  })
                }
              >
                {translate('site.review.save')}
              </button>
            </TipAnchor>
          </div>
        </>
      )}
    </Popup>
  );
}

function undoNoteKey(plan: HostingPlan, options: { readonly removePackage: boolean }): MessageKey {
  if (options.removePackage && plan.removable !== undefined) {
    return 'siteHosting.review.undoRemoved';
  }
  return plan.install === undefined ? 'siteHosting.review.undo' : 'siteHosting.review.undoInstalled';
}

// The pages a change affects, each line naming a few and counting the rest. A change that affects none says nothing.
function Impact({ plan }: { readonly plan: HostingPlan }) {
  const translate = useTranslate();
  const { serverPages, followPages, needsPaths } = plan.impact;
  const adapterGoes = plan.change.kind === 'no-adapter';
  return (
    <>
      <PagesLine kind="follow" pages={followPages} title={translate(plan.mode === 'server' ? 'siteHosting.impact.toServer' : 'siteHosting.impact.toStatic')} />
      <PagesLine kind="server" pages={serverPages} title={translate(adapterGoes ? 'siteHosting.impact.serverStops' : 'siteHosting.impact.serverStays')} />
      <PagesLine kind="paths" pages={needsPaths} title={translate('siteHosting.impact.needsPaths')} />
    </>
  );
}

function PagesLine({ kind, pages, title }: { readonly kind: string; readonly pages: PageList; readonly title: string }): ReactNode {
  const slice = useGrowingSlice(kind, pages.names.length, 100);
  if (pages.names.length === 0) {
    return undefined;
  }
  return (
    <div className="source-impact" data-impact={kind}>
      <span className="source-impact-title">{title}</span>
      <div className="source-impact-row source-impact-list" ref={slice.rootRef}>
        {pages.names.slice(0, slice.shown).map((name) => (
          <CodeInline key={name} text={name} />
        ))}
        {slice.more && <span ref={slice.sentinelRef} aria-hidden="true" />}
      </div>
    </div>
  );
}

// "Review changes" for an add-on edit, in the Site screen's own review window: the lines of astro.config it swaps,
// and, when an add-on is taken out, a switch to remove its package too (off: kept by default, as Packages keeps a
// package unless asked). The confirm button's tip says what Undo puts back. Cancel changes nothing.
import { previewOf } from '../../../../shared/properties/siteSettings/changePreview';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Popup from '../../../ui/Popup';
import { ChangeReview } from '../../../ui/settingsSource/ChangeReview';
import { Skeleton, SkeletonRows } from '../../../ui/Skeleton';
import { Switch } from '../../../ui/Switch';
import TipAnchor from '../../../ui/TipAnchor';
import type { IntegrationReview } from './useIntegrations';

export function IntegrationReviewDialog({
  review,
  onRemovePackage,
  onCancel,
  onSave,
}: {
  readonly review: IntegrationReview;
  readonly onRemovePackage: () => void;
  readonly onCancel: () => void;
  readonly onSave: () => Promise<boolean>;
}) {
  const translate = useTranslate();
  if (review.kind === 'none') {
    return undefined;
  }
  const plan = review.kind === 'planning' ? undefined : review.plan;
  const removePackage = review.kind === 'planning' ? false : review.removePackage;
  const undoNote =
    plan === undefined ? undefined : translate(removePackage && plan.removable !== undefined ? 'siteHosting.review.undoRemoved' : 'siteHosting.review.undo');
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
          <div className="modal-body config-review-body" data-integration-review="">
            {plan === undefined ? (
              <div className="config-review-loading" aria-busy="true">
                <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
              </div>
            ) : (
              <>
                <ChangeReview changes={plan.files.map((file) => previewOf(file.file, file.before, file.after))} />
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
            <TipAnchor text={undoNote}>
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

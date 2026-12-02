// "Review changes" for config options: the lines of astro.config a change takes out and puts in, highlighted as
// code (the shared ChangeReview), before anything is written. Save writes it as one undo step.
import { useTranslate } from '../../lib/i18n/useTranslate';
import Popup from '../../ui/Popup';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { ChangeReview } from '../../ui/settingsSource/ChangeReview';
import type { ConfigReview } from './useConfigOptions';

export function ConfigReviewDialog({
  review,
  onCancel,
  onSave,
}: {
  readonly review: ConfigReview;
  readonly onCancel: () => void;
  readonly onSave: () => Promise<boolean>;
}) {
  const translate = useTranslate();
  if (review.kind === 'none') {
    return undefined;
  }
  const plan = review.kind === 'planning' ? undefined : review.plan;
  return (
    <Popup className="modal config-review-dialog" role="dialog" label={translate('config.review.title')} onClose={onCancel}>
      {({ close }) => (
        <>
          <div className="modal-header">{translate('config.review.title')}</div>
          <div className="modal-body config-review-body">
            {plan === undefined ? (
              <div className="config-review-loading" aria-busy="true">
                <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
              </div>
            ) : (
              <ChangeReview changes={plan.changes} />
            )}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close} disabled={review.kind === 'saving'}>
              {translate('config.cancel')}
            </button>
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
              {translate('config.review.save')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

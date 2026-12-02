// "Review changes" for a site setting: the lines of astro.config it swaps, and for a change to how addresses are
// made, a few addresses before and after and the files that may need a look. Save writes it as one undo step.
// What reading files cannot tell (links pages build with code) is said in a tip, never a paragraph.
import type { SitePlan } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { ArrowRightIcon } from '../../ui/Icons';
import InfoHint from '../../ui/InfoHint';
import Popup from '../../ui/Popup';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { ChangeReview } from '../../ui/settingsSource/ChangeReview';
import type { SiteReview as Review } from './useSiteSettings';

function Impact({ plan }: { readonly plan: SitePlan }) {
  const translate = useTranslate();
  const { examples, files, filesMore, searchFiles } = plan.impact;
  if (examples.length === 0 && files.length === 0 && !searchFiles) {
    return undefined;
  }
  return (
    <>
      {examples.length > 0 && (
        <div className="source-impact" data-impact="examples">
          <span className="source-impact-title">
            {translate('site.impact.examples')}
            <InfoHint text={translate('site.impact.examplesHelp')} />
          </span>
          {examples.map((example) => (
            <div key={example.before} className="source-impact-row">
              <CodeInline text={example.before} />
              <ArrowRightIcon size={11} className="source-impact-arrow" />
              <CodeInline text={example.after} />
            </div>
          ))}
        </div>
      )}
      {(files.length > 0 || searchFiles) && (
        <div className="source-impact" data-impact="files">
          <span className="source-impact-title">
            {translate('site.impact.files')}
            <InfoHint text={translate('site.impact.filesHelp')} />
          </span>
          {searchFiles && <div className="source-impact-row">{translate('site.impact.searchFiles')}</div>}
          {files.map((file) => (
            <div key={file.file} className="source-impact-row">
              <CodeInline text={file.file} />
              <span className="seo-muted">{translate(file.reason === 'site-address' ? 'site.impact.siteAddress' : 'site.impact.rootLink')}</span>
            </div>
          ))}
          {filesMore > 0 && <div className="source-impact-row seo-muted">{translate('site.impact.more', { count: filesMore })}</div>}
        </div>
      )}
    </>
  );
}

export function SiteReviewDialog({
  review,
  onCancel,
  onSave,
}: {
  readonly review: Review;
  readonly onCancel: () => void;
  readonly onSave: () => Promise<boolean>;
}) {
  const translate = useTranslate();
  if (review.kind === 'none') {
    return undefined;
  }
  const plan = review.kind === 'planning' ? undefined : review.plan;
  return (
    <Popup className="modal site-review-dialog" role="dialog" label={translate('site.review.title')} onClose={onCancel}>
      {({ close }) => (
        <>
          <div className="modal-header">{translate('site.review.title')}</div>
          <div className="modal-body site-review-body">
            {plan === undefined ? (
              <div className="site-review-loading" aria-busy="true">
                <SkeletonRows count={4} row={(width) => <Skeleton width={`${width}%`} height="18px" />} />
              </div>
            ) : (
              <ChangeReview changes={plan.changes}>
                <Impact plan={plan} />
              </ChangeReview>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close} disabled={review.kind === 'saving'}>
              {translate('site.cancel')}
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
              {translate('site.review.save')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

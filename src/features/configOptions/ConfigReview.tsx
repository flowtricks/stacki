// "Review changes" for config options: the lines of astro.config a change takes out and puts in, highlighted as
// code (the shared ChangeReview), before anything is written, and for a change to how addresses are made (web
// address, base path, ending slash, page files) a few addresses before and after and the files that may need a look.
// What reading files cannot tell (links pages build with code) is said in a tip, never a paragraph. Save writes it as
// one undo step.
import type { ConfigPlan } from '../../../shared/properties/configOptions/configOptionsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { ArrowRightIcon } from '../../ui/Icons';
import { useGrowingSlice } from '../../ui/growingSlice';
import InfoHint from '../../ui/InfoHint';
import Popup from '../../ui/Popup';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { ChangeReview } from '../../ui/settingsSource/ChangeReview';
import type { ConfigReview } from './useConfigOptions';

function Impact({ plan }: { readonly plan: ConfigPlan }) {
  const translate = useTranslate();
  const { examples, files, searchFiles } = plan.impact;
  const slice = useGrowingSlice('impact', files.length, 100);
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
          <div className="source-impact-list" ref={slice.rootRef}>
            {files.slice(0, slice.shown).map((file) => (
              <div key={file.file} className="source-impact-row">
                <CodeInline text={file.file} />
                <span className="seo-muted">{translate(file.reason === 'site-address' ? 'site.impact.siteAddress' : 'site.impact.rootLink')}</span>
              </div>
            ))}
            {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
          </div>
        </div>
      )}
    </>
  );
}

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
              <ChangeReview changes={plan.changes}>
                <Impact plan={plan} />
              </ChangeReview>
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

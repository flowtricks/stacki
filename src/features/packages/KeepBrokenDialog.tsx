// "Your site was already broken before this change. Keep it anyway?": asked when the site fails to build with the
// change and, once everything was put back, without it too (both were really built). It shows both errors and says
// whether they are the same. The change is not in the site while this is open, so every way out but Keep (Undo, Escape,
// leaving the screen, quitting) leaves the site as it was before.
import { useId, useState } from 'react';
import type { FailedBuild, JobOutcome, PackageJob } from '../../../shared/properties/packages/packagesContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import HelpTip from '../../ui/HelpTip';
import Popup from '../../ui/Popup';
import '../../ui/seo/seo.css';
import { helped, plain } from './helpTopics';
import { BuildOutput } from './JobProgress';
import { JOB_KEYS } from './packagesText';

export interface KeepQuestion {
  readonly job: PackageJob;
  readonly outcome: Extract<JobOutcome, { readonly kind: 'broken-before' }>;
  /** The changed site's build and the unchanged site's, as they ran. */
  readonly builds: readonly FailedBuild[];
}

export function KeepBrokenDialog({
  question,
  onKeep,
  onUndo,
}: {
  readonly question: KeepQuestion;
  /** Makes the change again; true once it has started. */
  readonly onKeep: (offer: string) => Promise<boolean>;
  readonly onUndo: () => void;
}) {
  const translate = useTranslate();
  const titleId = useId();
  const [starting, setStarting] = useState(false);
  const [shown, setShown] = useState<'error' | 'output'>('error');
  const { job, outcome } = question;
  const same = outcome.error === 'same';
  // The site as it was comes first: that is the error it already had.
  const builds = [...question.builds].sort((first, second) => Number(first.site === 'changed') - Number(second.site === 'changed'));
  return (
    <Popup className="modal packages-output-dialog" role="alertdialog" labelledBy={titleId} onClose={onUndo}>
      {({ close }) => (
        <>
          <div className="modal-header" id={titleId}>
            {translate('packages.broken.title')}
          </div>
          <div className="modal-body packages-output-body" data-keep-question={outcome.error}>
            <p className="packages-output-why">
              {translate('packages.broken.question', { subject: translate(JOB_KEYS[job.kind], { name: job.name, count: job.count }) })}
            </p>
            <div className="packages-keep-facts">
              <span className={same ? 'seo-chip' : 'seo-chip seo-chip-warn'}>
                {translate(same ? 'packages.broken.sameError' : 'packages.broken.differentError')}
                <HelpTip text={translate(same ? 'packages.broken.sameErrorHelp' : 'packages.broken.differentErrorHelp')} />
              </span>
              <button type="button" className="ghost" {...plain('details')} onClick={() => setShown(shown === 'error' ? 'output' : 'error')}>
                {translate(shown === 'error' ? 'packages.output.show' : 'packages.output.showError')}
              </button>
            </div>
            {builds.map((build) => (
              <BuildOutput key={build.site} build={build} shown={shown} />
            ))}
          </div>
          <div className="modal-footer">
            <button type="button" data-action="undo-broken" {...helped('undo')} disabled={starting} onClick={close}>
              {translate('packages.done.undo')}
            </button>
            <button
              type="button"
              className="primary"
              data-action="keep-broken"
              {...helped('undo')}
              disabled={starting}
              onClick={() => {
                setStarting(true);
                // Once it runs, the screen's own status replaces the question; when it did not start, it stays open.
                void onKeep(outcome.offer).then((started) => {
                  if (!started) {
                    setStarting(false);
                  }
                });
              }}
            >
              {translate('packages.broken.keep')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

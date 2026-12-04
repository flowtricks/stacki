// A package change while it runs, as one row at the top of the list: the package's logo, what is happening
// ("Updating gsap"), the step it is on ("Step 2 of 3 · installing") and a determinate bar by step, never a spinner
// or "Loading…". Details opens the run's output in a window of its own (OutputDialog); Stop stops it, and
// everything is put back. Once the run ends the toast says how, with "Show output" for a failure, and the row goes.
import { useId, type CSSProperties } from 'react';
import { assert } from '../../../shared/core/assert';
import type { JobPhase, JobStatus } from '../../../shared/properties/packages/packagesContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { close as centralClose } from '../../ui/central/centralGeometry';
import { CodeBlock } from '../../ui/CodeBlock';
import { LogBlock } from '../../ui/LogBlock';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';
import { plain } from './helpTopics';
import { PackageLogo } from './PackageLogo';
import { JOB_KEYS, PHASE_KEYS } from './packagesText';

const StopIcon = centralIcon(centralClose, 12);

/** The steps a change goes through, in order; putting things back is a step of its own after a failure. */
const STEPS: readonly JobPhase[] = ['saving', 'installing', 'configuring', 'building'];

/** Step `index` of `count`, 1-based, for the bar and its words; a phase past the run (putting back) is the last. */
export function jobStep(phase: JobPhase): { readonly step: number; readonly count: number } {
  const index = STEPS.indexOf(phase);
  const step = index < 0 ? STEPS.length : index + 1;
  assert(step >= 1, 'jobStep: steps count from one');
  assert(step <= STEPS.length, 'jobStep: a step is within the run');
  return { step, count: STEPS.length };
}

/** The commands a run's output shows, read from its `> ` lines: the code in it, highlighted apart from the log. */
export function outputCommands(log: string): readonly string[] {
  return log
    .split('\n')
    .filter((line) => line.startsWith('> ') && /^> (npm|pnpm|yarn|bun) /.test(line))
    .map((line) => line.slice(2).trim());
}

export function JobProgress({ status, onDetails, onStop }: { readonly status: JobStatus; readonly onDetails: () => void; readonly onStop: () => void }) {
  const translate = useTranslate();
  const job = status.job;
  if (job?.state !== 'running') {
    return undefined;
  }
  const { step, count } = jobStep(job.phase);
  const subject = translate(JOB_KEYS[job.kind], { name: job.name, count: job.count });
  const percent = Math.round((step / (count + 1)) * 100);
  const barStyle: CSSProperties & { readonly '--packages-progress': string } = { '--packages-progress': `${percent}%` };
  return (
    <div className="packages-progress" data-job={job.phase} aria-live="polite">
      <PackageLogo name={job.count === 1 ? job.name : 'packages'} />
      <span className="packages-progress-words">
        <span className="packages-progress-title">{subject}</span>
        <span className="packages-progress-step">{translate('packages.progress.step', { step, count, phase: translate(PHASE_KEYS[job.phase]) })}</span>
        <span
          className="packages-progress-bar"
          role="progressbar"
          aria-label={subject}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          style={barStyle}
        />
      </span>
      <button type="button" className="packages-progress-details" {...plain('details')} onClick={onDetails}>
        {translate('packages.progress.details')}
      </button>
      <TipAnchor text={translate('packages.progress.stop')}>
        <button type="button" className="ghost packages-progress-stop" aria-label={translate('packages.progress.stop')} {...plain('stop')} onClick={onStop}>
          <StopIcon size={12} />
        </button>
      </TipAnchor>
    </div>
  );
}

/** The run's output: its commands highlighted as code, then the log as it came (logs are text, never highlighted). */
export function OutputDialog({ status, onClose }: { readonly status: JobStatus; readonly onClose: () => void }) {
  const translate = useTranslate();
  const titleId = useId();
  const job = status.job;
  const subject = job === undefined ? translate('packages.output.label') : translate(JOB_KEYS[job.kind], { name: job.name, count: job.count });
  const commands = outputCommands(status.log);
  return (
    <Popup className="modal packages-output-dialog" role="dialog" labelledBy={titleId} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header" id={titleId}>
            {subject}
          </div>
          <div className="modal-body packages-output-body" data-output="">
            {commands.length > 0 && <CodeBlock text={commands.join('\n')} language="shell" label={translate('packages.review.command')} />}
            <LogBlock text={status.log} charsMax={16_000} label={translate('packages.output.label')} />
          </div>
          <div className="modal-footer">
            <button type="button" {...plain('close')} onClick={close}>
              {translate('packages.details.close')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

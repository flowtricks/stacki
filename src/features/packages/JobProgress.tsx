// A package change while it runs, as one row at the top of the list: the package's logo, what is happening
// ("Updating gsap"), the step it is on ("Step 2 of 3 · installing") and a determinate bar by step, never a spinner
// or "Loading…". Details opens the run's output in a window of its own (OutputDialog); Stop stops it, and
// everything is put back. Once the run ends the toast says how, with "Show output" for a failure, and the row goes.
import { useId, type CSSProperties } from 'react';
import { assert } from '../../../shared/core/assert';
import type { FailedBuild, JobPhase, JobStatus } from '../../../shared/properties/packages/packagesContract';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { close as centralClose } from '../../ui/central/centralGeometry';
import { CodeBlock } from '../../ui/CodeBlock';
import { useCopy, type CopyState } from '../../ui/copyText';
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

const BUILD_TITLES = {
  changed: 'packages.output.buildChanged',
  unchanged: 'packages.output.buildUnchanged',
} as const satisfies Record<FailedBuild['site'], MessageKey>;
const COPY_WORDS = {
  idle: 'workspace.notifications.copy',
  copied: 'workspace.notifications.copied',
  failed: 'workspace.notifications.copyFailed',
} as const satisfies Record<CopyState, MessageKey>;

/** One failed build's whole output, or its error alone, with a button that copies the whole output. */
export function BuildOutput({ build, shown }: { readonly build: FailedBuild; readonly shown: 'error' | 'output' }) {
  const translate = useTranslate();
  const { state, copy } = useCopy();
  const title = translate(BUILD_TITLES[build.site]);
  return (
    <section className="packages-output-build" data-build={build.site}>
      <div className="packages-output-head">
        <span className="packages-output-title">{title}</span>
        <button type="button" className="ghost" data-copy={state} {...plain('copy')} onClick={() => copy(build.output)}>
          {translate(COPY_WORDS[state])}
        </button>
      </div>
      <LogBlock text={build[shown]} charsMax={16_000} label={title} />
    </section>
  );
}

/**
 * Why the site did not build. The error comes first, on its own: the one the site has without the change when it has
 * one, because that is the one to fix before any change can be kept.
 */
function FailedBuilds({ builds }: { readonly builds: readonly FailedBuild[] }) {
  const translate = useTranslate();
  const cause = builds.find((build) => build.site === 'unchanged') ?? builds[0];
  if (cause === undefined) {
    return undefined;
  }
  const words = translate(cause.site === 'unchanged' ? 'packages.output.errorUnchanged' : 'packages.output.errorChanged');
  return (
    <>
      <p className="packages-output-why">{words}</p>
      <div className="packages-output-error" data-build-error="">
        <LogBlock text={cause.error} charsMax={16_000} label={words} />
      </div>
      {builds.map((build) => (
        <BuildOutput key={build.site} build={build} shown="output" />
      ))}
    </>
  );
}

/** The run's output: a failed build's error and output, or its commands highlighted as code, then the log as it came (logs are text, never highlighted). */
export function OutputDialog({ status, onClose }: { readonly status: JobStatus; readonly onClose: () => void }) {
  const translate = useTranslate();
  const titleId = useId();
  const job = status.job;
  const subject = job === undefined ? translate('packages.output.label') : translate(JOB_KEYS[job.kind], { name: job.name, count: job.count });
  const commands = outputCommands(status.log);
  // While the run is still putting things back, its live output is what is read.
  const whyShown = job?.state === 'finished' && status.failedBuilds.length > 0;
  return (
    <Popup className="modal packages-output-dialog" role="dialog" labelledBy={titleId} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header" id={titleId}>
            {subject}
          </div>
          <div className="modal-body packages-output-body" data-output="">
            {!whyShown && commands.length > 0 && <CodeBlock text={commands.join('\n')} language="shell" label={translate('packages.review.command')} />}
            {whyShown ? (
              <FailedBuilds builds={status.failedBuilds} />
            ) : (
              <LogBlock text={status.log} charsMax={16_000} label={translate('packages.output.label')} />
            )}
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

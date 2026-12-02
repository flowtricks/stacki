// The Packages screen (Settings > Packages): "Project health" at the top, then the project's packages in plain
// words, with Add, Update and Remove one at a time. Everything shown is read from the project's files; asking the
// public registry (updates, search) and npm's advisory service (security) happens only after a one-time plain notice
// per project on this computer. A change is reviewed first and then runs in the background — a save point, the
// package manager with install scripts blocked, a test build, and everything put back if it fails — with its
// progress in a status toast and its output here. Only one change runs at a time; Studio shows status only.
import { useEffect, useState } from 'react';
import type { OnlineCheck, PackageChange, PackageRow, PackagesPlan, PackagesState, ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { packageManagerLabel } from '../../../shared/properties/packageManager';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box as centralBox, add as centralAdd } from '../../ui/central/centralGeometry';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import InfoHint from '../../ui/InfoHint';
import { LogBlock } from '../../ui/LogBlock';
import { Skeleton } from '../../ui/Skeleton';
import { SeoChip, SeoSection, SeoSkeleton } from '../../ui/seo/SeoFrame';
import { AddPackageDialog } from './AddPackageDialog';
import { ChangeReviewDialog } from './ChangeReview';
import { PackageList, type ListFilter } from './PackageList';
import { BLOCK_KEYS, JOB_KEYS, PACKAGES_ERROR_KEYS, PHASE_KEYS } from './packagesText';
import { ProjectHealth } from './ProjectHealth';
import { usePackages, type PackagesScreen as Screen } from './usePackages';
import '../../ui/rowSurface.css';
import './packages.css';

const PackagesIcon = centralIcon(centralBox);
const AddIcon = centralIcon(centralAdd);

type Review =
  | { readonly kind: 'none' }
  | { readonly kind: 'add' }
  | { readonly kind: 'review'; readonly change: PackageChange; readonly scripts: ScriptsChoice; readonly plan: PackagesPlan | undefined };

function madeLine(translate: Translator, state: PackagesState): string {
  const manager = packageManagerLabel(state.manager.manager);
  return state.manager.lockfile === undefined
    ? translate('packages.made.noLock', { manager })
    : translate('packages.made', { manager, file: state.manager.lockfile });
}

/** The one-time plain notice before the first online check of a kind, with what will be sent. */
async function askConsent(translate: Translator, check: OnlineCheck, state: PackagesState): Promise<boolean> {
  const names = state.packages.filter((row) => row.source === 'registry').map((row) => row.name);
  const answer = await confirmDialog({
    title: translate(check === 'updates' ? 'packages.consent.updatesTitle' : 'packages.consent.securityTitle'),
    body: (
      <div className="packages-consent" data-consent={check}>
        <span>{translate(check === 'updates' ? 'packages.consent.updatesBody' : 'packages.consent.securityBody')}</span>
        <span>{translate('packages.consent.private')}</span>
        <details className="packages-consent-sent">
          <summary>{translate('packages.consent.whatIsSent')}</summary>
          <span className="packages-consent-names">
            {check === 'updates' ? names.join(', ') : translate('packages.consent.securitySent', { count: names.length })}
          </span>
        </details>
      </div>
    ),
    confirmLabel: translate('packages.consent.allow'),
    cancelLabel: translate('packages.consent.notNow'),
  });
  return answer !== false;
}

function JobBar({ screen }: { readonly screen: Screen }) {
  const translate = useTranslate();
  const job = screen.job?.job;
  if (job === undefined) {
    return undefined;
  }
  const subject = translate(JOB_KEYS[job.kind], { name: job.name });
  const running = job.state === 'running';
  return (
    <div className="packages-job" data-job={job.state} aria-live="polite">
      <div className="packages-job-head">
        <span className="packages-job-title">
          {running ? translate('packages.jobRunning', { subject, phase: translate(PHASE_KEYS[job.phase]) }) : translate('packages.jobFinished', { subject })}
        </span>
        {running && (
          <button type="button" className="site-link" onClick={screen.cancel}>
            {translate('packages.cancel')}
          </button>
        )}
        <button type="button" className="site-link" aria-expanded={screen.outputOpen} onClick={() => screen.setOutputOpen(!screen.outputOpen)}>
          {translate(screen.outputOpen ? 'packages.output.hide' : 'packages.output.show')}
        </button>
      </div>
      {running && <Skeleton width="100%" height="4px" />}
      {screen.outputOpen && <LogBlock text={screen.job?.log ?? ''} charsMax={16_000} label={translate('packages.output.label')} />}
    </div>
  );
}

export default function PackagesScreen({ host }: { readonly host: PackagesHost }) {
  const translate = useTranslate();
  const screen = usePackages(host);
  const [filter, setFilter] = useState<ListFilter>('all');
  const [review, setReview] = useState<Review>({ kind: 'none' });
  const state = screen.load.kind === 'ready' ? screen.load.state : undefined;
  const reviewChange = review.kind === 'review' ? review.change : undefined;
  const reviewScripts = review.kind === 'review' ? review.scripts : 'blocked';
  const revision = state?.revision;

  // Plans the change under review whenever it, or its scripts choice, changes.
  useEffect(() => {
    if (reviewChange === undefined || revision === undefined) {
      return undefined;
    }
    let current = true;
    host.plan({ revision, change: reviewChange, scripts: reviewScripts }).then(
      (planned) => {
        if (!current) {
          return;
        }
        if (planned.ok) {
          setReview({ kind: 'review', change: reviewChange, scripts: reviewScripts, plan: planned.value });
        } else {
          reportErrorToast(translate(PACKAGES_ERROR_KEYS[planned.error.code]));
          setReview({ kind: 'none' });
          screen.reload();
        }
      },
      () => current && setReview({ kind: 'none' }),
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the plan depends on the change, its scripts and the revision only; the screen's reload is stable
  }, [host, reviewChange, reviewScripts, revision, translate]);

  if (screen.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (screen.load.kind === 'failed' || state === undefined) {
    return (
      <EmptyState
        icon={<PackagesIcon size={18} />}
        title={translate('packages.loadFailed')}
        action={
          <button type="button" onClick={screen.reload}>
            {translate('packages.retry')}
          </button>
        }
      />
    );
  }
  const running = screen.job?.job?.state === 'running';
  const canChange = host.access.kind === 'change' && state.block === undefined && state.canRun && state.packageFiles !== 'changed';
  const online = async (check: OnlineCheck): Promise<void> => {
    const consent = check === 'updates' ? state.online.updates : state.online.security;
    if (consent !== 'allowed') {
      if (!(await askConsent(translate, check, state))) {
        return;
      }
      if ((await screen.setConsent(check, true)) === undefined) {
        return;
      }
    }
    await screen.checkOnline();
  };
  const openReview = (change: PackageChange, scripts: ScriptsChoice): void => setReview({ kind: 'review', change, scripts, plan: undefined });
  const addPackage = async (): Promise<void> => {
    if (state.online.updates !== 'allowed') {
      if (!(await askConsent(translate, 'updates', state))) {
        return;
      }
      if ((await screen.setConsent('updates', true)) === undefined) {
        return;
      }
    }
    setReview({ kind: 'add' });
  };
  const astro = state.packages.find((row) => row.name === 'astro');
  return (
    <div className="seo packages-screen" data-packages-screen="">
      <div className="seo-head">
        <div className="seo-head-row">
          <div className="seo-heading">
            <span className="seo-made">{madeLine(translate, state)}</span>
            <InfoHint text={translate('packages.madeHelp')} />
          </div>
        </div>
        <div className="seo-chips">
          {state.block !== undefined && <SeoChip tone="warn" label={translate(BLOCK_KEYS[state.block].label)} help={translate(BLOCK_KEYS[state.block].help)} />}
          {state.block === undefined && state.packageFiles === 'changed' && (
            <SeoChip tone="warn" label={translate('packages.unsavedFiles')} help={translate('packages.unsavedFilesHelp')} />
          )}
          {host.access.kind === 'look' && <SeoChip tone="warn" label={translate('packages.lookOnly')} help={translate('packages.lookOnlyHelp')} />}
          {!state.canRun && <SeoChip label={translate('packages.statusOnly')} help={translate('packages.statusOnlyHelp')} />}
        </div>
      </div>
      <JobBar screen={screen} />
      <SeoSection title={translate('packages.health.title')} help={translate('packages.health.help')}>
        <ProjectHealth
          state={state}
          checking={screen.checking}
          actions={{
            updateAstro:
              canChange && !running && astro !== undefined ? (version) => openReview({ kind: 'update', name: 'astro', version }, 'blocked') : undefined,
            checkUpdates: () => void online('updates'),
            turnOnSecurity: () => void online('security'),
            showUpdates: () => setFilter('updates'),
            showWarnings: () => setFilter('warnings'),
            showSecurity: () => setFilter('security'),
          }}
        />
      </SeoSection>
      <SeoSection
        title={translate('packages.list.title')}
        help={translate(state.usesComplete ? 'packages.list.help' : 'packages.list.helpPartial')}
        action={
          canChange ? (
            <button type="button" className="site-link" disabled={running} onClick={() => void addPackage()}>
              <AddIcon size={12} />
              {translate('packages.add')}
            </button>
          ) : undefined
        }
      >
        <PackageList
          state={state}
          filter={filter}
          onFilter={setFilter}
          look={!canChange || running}
          actions={{
            update: (row: PackageRow, version: string) => openReview({ kind: 'update', name: row.name, version }, 'blocked'),
            remove: (row: PackageRow) => openReview({ kind: 'remove', name: row.name }, 'blocked'),
            openFile: host.openFile,
          }}
        />
      </SeoSection>
      {review.kind === 'add' && (
        <AddPackageDialog
          host={host}
          installed={new Set(state.packages.map((row) => row.name))}
          onReview={openReview}
          onClose={() => setReview({ kind: 'none' })}
        />
      )}
      {review.kind === 'review' && (
        <ChangeReviewDialog
          change={review.change}
          scripts={review.scripts}
          plan={review.plan}
          look={!canChange || running}
          onScripts={(scripts) => setReview({ ...review, scripts, plan: undefined })}
          onCancel={() => setReview({ kind: 'none' })}
          onConfirm={async () => {
            if (review.plan === undefined) {
              return false;
            }
            const started = await screen.start({
              kind: 'change',
              request: { revision: state.revision, change: review.change, scripts: review.scripts },
              plan: review.plan.digest,
            });
            if (started) {
              setReview({ kind: 'none' });
            }
            return started;
          }}
        />
      )}
    </div>
  );
}

// The Packages screen (Settings > Packages), laid out as docs/packages-screen.md says: one status pill (its detail
// is a popover), the manager's name, Add; then the packages as one-line rows in collapsible sections, with Add,
// Update and Remove one at a time. Everything shown is read from the project's files; asking the
// public registry (updates, search) and npm's advisory service (security) happens only after a one-time plain notice
// per project on this computer. A change is reviewed first and then runs in the background — a save point, the
// package manager with install scripts blocked, a test build, and everything put back if it fails — with its
// progress in a status toast and its output here. Only one change runs at a time; Studio shows status only.
// A package's details (where it is used, its versions, Update and Remove) open in a window of their own from its row,
// or from a result in Add for a package already in the project (PackageDetailsDialog.tsx).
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
import { LogBlock } from '../../ui/LogBlock';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { healthChecks } from '../../../shared/properties/packages/healthChecks';
import { AddPackageDialog } from './AddPackageDialog';
import { ChangeReviewDialog } from './PackageChangeReview';
import { HealthSummary } from './HealthSummary';
import { PackageDetailsDialog } from './PackageDetailsDialog';
import { PackageList } from './PackageList';
import { rowMarks } from './packageMarks';
import { BLOCK_KEYS, JOB_KEYS, PACKAGES_ERROR_KEYS, PHASE_KEYS } from './packagesText';
import { hasSeenRegistryNotice, rememberRegistryNotice } from './registryNotice';
import { HoverTip } from './StatusMark';
import { usePackages, type PackagesScreen as Screen } from './usePackages';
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

/** The one quiet chip that says why the screen only looks, when it does; the reason is its tooltip. */
function statusChip(
  translate: Translator,
  state: PackagesState,
  access: PackagesHost['access'],
): { readonly label: string; readonly help: string } | undefined {
  if (state.block !== undefined) {
    return { label: translate(BLOCK_KEYS[state.block].label), help: translate(BLOCK_KEYS[state.block].help) };
  }
  if (state.packageFiles === 'changed') {
    return { label: translate('packages.unsavedFiles'), help: translate('packages.unsavedFilesHelp') };
  }
  if (access.kind === 'look') {
    return { label: translate('packages.lookOnly'), help: translate('packages.lookOnlyHelp') };
  }
  return state.canRun ? undefined : { label: translate('packages.statusOnly'), help: translate('packages.statusOnlyHelp') };
}

/** The first frame while the project is read: the real layout's shape, never a spinner or words. */
function PackagesSkeleton() {
  return (
    <div className="packages-screen" aria-busy="true">
      <div className="packages-top">
        <Skeleton width="120px" height="24px" radius="999px" />
      </div>
      <SkeletonRows count={8} row={(width) => <Skeleton width={`${width}%`} height="28px" />} />
    </div>
  );
}

/**
 * The one-time plain notice before the first online check of a kind, with what will be sent: once per person
 * (registryNotice.ts), as the Fonts screen asks once; later projects are allowed quietly when the person acts.
 */
async function askConsent(translate: Translator, check: OnlineCheck, state: PackagesState): Promise<boolean> {
  if (hasSeenRegistryNotice(check)) {
    return true;
  }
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
  if (answer === false) {
    return false;
  }
  rememberRegistryNotice(check);
  return true;
}

function JobBar({ screen }: { readonly screen: Screen }) {
  const translate = useTranslate();
  const job = screen.job?.job;
  if (job === undefined) {
    return undefined;
  }
  const subject = translate(JOB_KEYS[job.kind], { name: job.name, count: job.count });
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
  const [reveal, setReveal] = useState(0);
  const [review, setReview] = useState<Review>({ kind: 'none' });
  /** The package whose details window is open, by name: it follows the row through reloads and closes if it goes. */
  const [details, setDetails] = useState<string | undefined>(undefined);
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
    return <PackagesSkeleton />;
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
  const checks = healthChecks(state);
  const anyAllowed = state.online.updates === 'allowed' || state.online.security === 'allowed';
  const chip = statusChip(translate, state, host.access);
  const detailsRow = details === undefined ? undefined : state.packages.find((row) => row.name === details);
  // Why the details window's Update and Remove are off, as their tooltip; undefined when they can run.
  const changeBlocked = chip?.help ?? (running ? translate('packages.details.busy') : canChange ? undefined : translate('packages.statusOnlyHelp'));
  return (
    <div className="packages-screen" data-packages-screen="">
      <div className="packages-top">
        <HealthSummary
          checks={checks}
          checking={screen.checking}
          made={madeLine(translate, state)}
          actions={{
            updateAstro:
              canChange && !running && astro !== undefined ? (version) => openReview({ kind: 'update', name: 'astro', version }, 'blocked') : undefined,
            checkUpdates: () => online('updates'),
            turnOnSecurity: () => online('security'),
            reveal: () => setReveal((count) => count + 1),
            checkAll: anyAllowed ? () => void screen.checkOnline() : undefined,
          }}
        />
        <HoverTip
          title={madeLine(translate, state)}
          help={`${translate('packages.madeHelp')} ${translate(state.usesComplete ? 'packages.list.help' : 'packages.list.helpPartial')}`}
          className="packages-manager"
        >
          {packageManagerLabel(state.manager.manager)}
        </HoverTip>
        {chip !== undefined && (
          <TipAnchor text={chip.help}>
            <span className="packages-chip" tabIndex={0} data-chip="">
              {chip.label}
            </span>
          </TipAnchor>
        )}
        {canChange && (
          <button type="button" className="packages-add" disabled={running} onClick={() => void addPackage()}>
            <AddIcon size={12} />
            {translate('packages.add')}
          </button>
        )}
      </div>
      <JobBar screen={screen} />
      <PackageList state={state} project={host.project} reveal={reveal} onOpen={setDetails} />
      {detailsRow !== undefined && (
        <PackageDetailsDialog
          row={detailsRow}
          marks={rowMarks(detailsRow, state.online.advisories)}
          online={state.online}
          actions={{
            update: (row: PackageRow, version: string) => openReview({ kind: 'update', name: row.name, version }, 'blocked'),
            remove: (row: PackageRow) => openReview({ kind: 'remove', name: row.name }, 'blocked'),
            openFile: host.openFile,
            blocked: changeBlocked,
          }}
          onClose={() => setDetails(undefined)}
        />
      )}
      {review.kind === 'add' && (
        <AddPackageDialog
          host={host}
          openFonts={host.openFonts}
          installed={new Set(state.packages.map((row) => row.name))}
          onReview={openReview}
          onShowInstalled={setDetails}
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

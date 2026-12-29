// The Packages panel (Settings > Packages), laid out as docs/packages-panel.md says: it leads with the two things a
// designer does here, "Add package" (the one blue button) and "Keep things up to date" (one status line and one
// button, with the project's health one click away); then the packages, one line each, in sections by purpose; and
// at the very end the package manager in plain words with its "?". Everything shown is read from the project's
// files; asking the public registry (updates, search, a package's details) and npm's advisory service (security)
// happens only after a one-time plain notice. A change is reviewed first (or, for small updates, runs at once with
// Undo) and then runs in the background — a save point, the package manager with install scripts blocked, a test
// build, and everything put back if it fails — with a progress row here and its output a click away.
import { useEffect, useState } from 'react';
import type { OnlineCheck, PackageChange, PackageRow, PackagesPlan, PackagesState, ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { BUN_VERSION_MIN, packageManagerLabel } from '../../../shared/properties/packageManager';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { box as centralBox, add as centralAdd } from '../../ui/central/centralGeometry';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { healthChecks } from '../../../shared/properties/packages/healthChecks';
import { AddPackageDialog } from './AddPackageDialog';
import { helped, PackagesHelp, plain } from './helpTopics';
import { JobProgress, OutputDialog } from './JobProgress';
import { KeepBrokenDialog } from './KeepBrokenDialog';
import { KeepUpToDate } from './KeepUpToDate';
import { ChangeReviewDialog } from './PackageChangeReview';
import { PackageDetailsDialog } from './PackageDetailsDialog';
import { PackageList } from './PackageList';
import { rowMarks } from './packageMarks';
import { blockKeys, PACKAGES_ERROR_KEYS } from './packagesText';
import { hasSeenRegistryNotice, rememberRegistryNotice } from './registryNotice';
import { UpdateAllDialog } from './UpdateAllDialog';
import { updateCandidates } from './updatePicks';
import { usePackages } from './usePackages';
import './packages.css';

const PackagesIcon = centralIcon(centralBox);
const AddIcon = centralIcon(centralAdd);

type Review =
  | { readonly kind: 'none' }
  | { readonly kind: 'add' }
  | { readonly kind: 'update-all' }
  | { readonly kind: 'review'; readonly change: PackageChange; readonly scripts: ScriptsChoice; readonly plan: PackagesPlan | undefined };

function madeLine(translate: Translator, state: PackagesState): string {
  const manager = packageManagerLabel(state.manager.manager);
  return state.manager.lockfile === undefined
    ? translate('packages.made.noLock', { manager })
    : translate('packages.made', { manager, file: state.manager.lockfile });
}

/** Why the panel only looks, when it does: the footer's quiet chip, and the tooltip on every change it turns off. */
function lookReason(
  translate: Translator,
  state: PackagesState,
  access: PackagesHost['access'],
): { readonly label: string; readonly help: string } | undefined {
  if (state.block !== undefined) {
    const keys = blockKeys(state.block, state.manager.manager);
    const manager = packageManagerLabel(state.manager.manager);
    return { label: translate(keys.label, { manager }), help: translate(keys.help, { manager, needed: shortVersion(BUN_VERSION_MIN) }) };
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
      <Skeleton width="100%" height="28px" radius="6px" />
      <Skeleton width="100%" height="58px" radius="8px" />
      <SkeletonRows count={8} row={(width) => <Skeleton width={`${width}%`} height="24px" />} />
    </div>
  );
}

/**
 * The one-time plain notice before the first online check of a kind, with what will be sent: once per person
 * (registryNotice.ts), as the Fonts screen asks once; later projects are allowed quietly when the person acts.
 */
async function askConsent(translate: Translator, check: OnlineCheck, state: PackagesState): Promise<boolean> {
  return askConsents(translate, [check], state);
}

/** The notices for several checks in one window (the setup card's Turn on asks for security and updates together). */
async function askConsents(translate: Translator, checks: readonly OnlineCheck[], state: PackagesState): Promise<boolean> {
  const unseen = checks.filter((check) => !hasSeenRegistryNotice(check));
  if (unseen.length === 0) {
    return true;
  }
  const security = unseen.includes('security');
  const updates = unseen.includes('updates');
  const names = state.packages.filter((row) => row.source === 'registry').map((row) => row.name);
  const answer = await confirmDialog({
    title: translate(security ? 'packages.consent.securityTitle' : 'packages.consent.updatesTitle'),
    body: (
      <div className="packages-consent" data-consent={unseen.join(' ')}>
        {security && <span>{translate('packages.consent.securityBody')}</span>}
        {updates && <span>{translate('packages.consent.updatesBody')}</span>}
        <span>{translate('packages.consent.private')}</span>
        <details className="packages-consent-sent">
          <summary>{translate('packages.consent.whatIsSent')}</summary>
          {updates && <span className="packages-consent-names">{names.join(', ')}</span>}
          {security && <span className="packages-consent-names">{translate('packages.consent.securitySent', { count: names.length })}</span>}
        </details>
      </div>
    ),
    confirmLabel: translate('packages.consent.allow'),
    cancelLabel: translate('packages.consent.notNow'),
  });
  if (answer === false) {
    return false;
  }
  for (const check of unseen) {
    rememberRegistryNotice(check);
  }
  return true;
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
          <button type="button" {...plain('retry')} onClick={screen.reload}>
            {translate('packages.retry')}
          </button>
        }
      />
    );
  }
  const running = screen.job?.job?.state === 'running';
  const reason = lookReason(translate, state, host.access);
  // Why changes are off right now, for the tooltip on every control that would make one; undefined when they can run.
  const changeBlocked = reason?.help ?? (running ? translate('packages.details.busy') : undefined);
  // The setup card's Turn on: both online checks at once, each notice shown once, then both run, so the card goes
  // straight to results. Each check can still be turned on alone where it is offered on its own.
  const onlineAll = async (): Promise<void> => {
    const asked = (['security', 'updates'] as const).filter((check) => (check === 'updates' ? state.online.updates : state.online.security) !== 'allowed');
    // One notice for both, never two windows in a row: a second confirmation opened while the first is still closing
    // would be answered by the first one's close.
    if (asked.length > 0 && !(await askConsents(translate, asked, state))) {
      return;
    }
    for (const check of asked) {
      if ((await screen.setConsent(check, true)) === undefined) {
        return;
      }
    }
    await screen.checkOnline();
  };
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
  // Small updates run at once: planned, then started on the plan's digest, with Undo in the toast when it ends. One that
  // has something to say first, or changes more than package.json, opens its review instead: the answer is then false,
  // because nothing was started and the review has taken the window's place.
  const runNow = async (change: PackageChange): Promise<boolean> => {
    const planned = await host.plan({ revision: state.revision, change, scripts: 'blocked' });
    if (!planned.ok) {
      reportErrorToast(translate(PACKAGES_ERROR_KEYS[planned.error.code]));
      screen.reload();
      return false;
    }
    if (planned.value.notices.length > 0 || planned.value.files.length > 1) {
      openReview(change, 'blocked');
      return false;
    }
    return screen.start({ kind: 'change', request: { revision: state.revision, change, scripts: 'blocked' }, plan: planned.value.digest });
  };
  const astro = state.packages.find((row) => row.name === 'astro');
  const checks = healthChecks(state);
  // Astro has a card of its own, so Update packages lists the rest.
  const candidates = updateCandidates(state.packages).filter((candidate) => candidate.name !== 'astro');
  const anyAllowed = state.online.updates === 'allowed' || state.online.security === 'allowed';
  const detailsRow = details === undefined ? undefined : state.packages.find((row) => row.name === details);
  const job = screen.job;
  const addButton = (
    <TipAnchor text={changeBlocked}>
      <button
        type="button"
        className="primary packages-add"
        data-action="add"
        disabled={changeBlocked !== undefined}
        {...plain('add')}
        onClick={() => void addPackage()}
      >
        <AddIcon size={12} />
        {translate('packages.lead.add')}
      </button>
    </TipAnchor>
  );
  return (
    <div className="packages-screen" data-packages-screen="">
      {state.packages.length > 0 && (
        <div className="packages-lead">
          {addButton}
          <KeepUpToDate
            checks={checks}
            checking={screen.checking}
            offline={screen.offline}
            onReview={candidates.length === 0 ? undefined : () => setReview({ kind: 'update-all' })}
            reviewBlocked={changeBlocked}
            actions={{
              // A small Astro update runs at once, with Undo in the toast; a major one is reviewed first.
              updateAstro:
                changeBlocked === undefined && astro !== undefined
                  ? (version) => {
                      const change: PackageChange = { kind: 'update', name: 'astro', version };
                      if (checks.astro.kind === 'installed' && checks.astro.newer?.major === true) {
                        openReview(change, 'blocked');
                      } else {
                        void runNow(change);
                      }
                    }
                  : undefined,
              checkUpdates: () => online('updates'),
              turnOnSecurity: () => online('security'),
              turnOnAll: onlineAll,
              reveal: () => setReveal((count) => count + 1),
              // The new file imports from Cloudflare's `cf`, so adding that package is what brings the file with it.
              createCloudflareConfig:
                changeBlocked === undefined
                  ? (version) => openReview({ kind: 'add', name: 'cf', version, section: 'devDependencies', integration: false }, 'blocked')
                  : undefined,
              checkAll: anyAllowed ? () => void screen.checkOnline() : undefined,
            }}
          />
        </div>
      )}
      {job !== undefined && <JobProgress status={job} onDetails={() => screen.setOutputOpen(true)} onStop={screen.cancel} />}
      {state.packages.length === 0 ? (
        <EmptyState
          icon={<PackagesIcon size={18} />}
          title={translate(state.manifest === 'read' ? 'packages.empty.title' : 'packages.noManifest')}
          description={translate('packages.empty.body')}
          action={state.manifest === 'read' ? addButton : undefined}
        />
      ) : (
        <PackageList state={state} project={host.project} reveal={reveal} onOpen={setDetails} />
      )}
      <div className="packages-foot" data-foot="">
        <span className="packages-foot-made" dir="auto">
          {madeLine(translate, state)}
        </span>
        <PackagesHelp topic={state.manager.lockfile === undefined ? 'manager' : 'lockfile'} />
        {reason !== undefined && (
          <TipAnchor text={reason.help}>
            <span className="packages-chip" tabIndex={0} data-chip="" {...helped('manager')}>
              {reason.label}
            </span>
          </TipAnchor>
        )}
      </div>
      {detailsRow !== undefined && (
        <PackageDetailsDialog
          host={host}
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
          offline={screen.offline}
          onReview={openReview}
          onShowInstalled={setDetails}
          onClose={() => setReview({ kind: 'none' })}
        />
      )}
      {review.kind === 'update-all' && (
        <UpdateAllDialog
          candidates={candidates}
          onRun={runNow}
          onReview={(change) => openReview(change, 'blocked')}
          onClose={() => setReview({ kind: 'none' })}
        />
      )}
      {review.kind === 'review' && (
        <ChangeReviewDialog
          change={review.change}
          scripts={review.scripts}
          plan={review.plan}
          look={changeBlocked !== undefined}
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
      {screen.question !== undefined && (
        <KeepBrokenDialog question={screen.question} onKeep={(token) => screen.start({ kind: 'keep', token })} onUndo={() => void screen.undoBroken()} />
      )}
      {screen.outputOpen && screen.question === undefined && job !== undefined && <OutputDialog status={job} onClose={() => screen.setOutputOpen(false)} />}
    </div>
  );
}

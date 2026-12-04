// Keeping packages up to date, as up to three cards on the panel, each one row of the same design (owner, 2026-12-04):
// Each card is ONE compact row, as short as the panel allows (owner, 2026-12-04): an icon, a title and one muted line
// that cut with an ellipsis, and a short small button at the row's end, never a full-width button under the text.
// - Astro, only when a newer Astro exists: its logo, "Astro 7.4.14", "You have 7.4.13", Update (blue when it is the
//   only thing to do; a major one says so and its Review opens Review changes first).
// - Updates: "3 updates" with its "?", "1 major" under it, and Review; "Not checked yet" with Check now; offline or failed with Try
//   again; a skeleton while it checks. Nothing to say (checked, none found): no card.
// - Security: Central's shield, "No known security issues" (or "2 security issues" in the warning colour, with
//   Review), "Checked yesterday", and a refresh at the row's end. While the check is off it is the Turn on card, which
//   turns both checks on and runs them.
// - When all three would only say "fine", they collapse into one calm line: "Everything is up to date · checked
//   yesterday". Problems (Node.js, the package manager, packages that need a look) are compact rows of their own.
// One fill per card, nothing nested. The package manager and lockfile are said once, in the panel's footer.
import { assert } from '../../../shared/core/assert';
import type { HealthChecks } from '../../../shared/properties/packages/healthChecks';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowRotateClockwise as centralRefresh,
  arrowUp as centralArrowUp,
  checkCircle as centralCheckCircle,
  globe as centralGlobe,
  shieldSearch as centralShield,
} from '../../ui/central/centralGeometry';
import { Skeleton } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { ProblemLines, type HealthActions } from './HealthDetail';
import { helped, PackagesHelp, plain } from './helpTopics';
import { PackageLogo } from './PackageLogo';

const CalmIcon = centralIcon(centralCheckCircle, 16);
const UpdateIcon = centralIcon(centralArrowUp, 16);
const OfflineIcon = centralIcon(centralGlobe, 16);
const RefreshIcon = centralIcon(centralRefresh, 12);
// Central's shield, its "security, safety, scan" icon: the one security mark the app's set has.
const ShieldIcon = centralIcon(centralShield, 16);

/** Where the update check stands, worked out from the checks; drawn by the Packages card. */
export type KeepState =
  | { readonly kind: 'offline' }
  | { readonly kind: 'unchecked' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'found'; readonly updates: number; readonly major: number }
  | { readonly kind: 'current'; readonly at: number };

/** The update check's state; Astro's own update is its own card, so it is not counted here. */
export function keepState(checks: HealthChecks, facts: { readonly checking: boolean; readonly offline: boolean }): KeepState {
  if (facts.checking) {
    return { kind: 'checking' };
  }
  if (facts.offline) {
    return { kind: 'offline' };
  }
  const check = checks.updates.check;
  switch (check.kind) {
    case 'off':
    case 'unchecked':
      return { kind: 'unchecked' };
    case 'failed':
      return { kind: 'failed' };
    case 'done': {
      const updates = checks.updates.small + checks.updates.major;
      assert(checks.updates.major <= updates, 'keepState: major updates are among the updates');
      return updates === 0 ? { kind: 'current', at: check.at } : { kind: 'found', updates, major: checks.updates.major };
    }
    default: {
      const exhaustive: never = check;
      return exhaustive;
    }
  }
}

/** The Packages card's words for found updates: every count named, majors last. */
export function keepWords(translate: Translator, state: Extract<KeepState, { readonly kind: 'found' }>): string {
  assert(state.updates > 0, 'keepWords: a found state counts updates');
  const parts = [translate('packages.summary.updates', { count: state.updates })];
  if (state.major > 0) {
    parts.push(translate('packages.keep.major', { count: state.major }));
  }
  return parts.join(' · ');
}

/**
 * The one calm line, when nothing needs doing: updates checked and none found, no newer Astro, no problem, and the
 * security check ran clean. A check that is off or not run is never summed up as "everything is up to date".
 */
export function allCurrent(checks: HealthChecks, state: KeepState): boolean {
  const astroNewer = checks.astro.kind === 'installed' && checks.astro.newer !== undefined;
  const securityClean = checks.security.check.kind === 'done' && checks.security.count === 0;
  return state.kind === 'current' && !astroNewer && securityClean && checks.problems.length === 0 && checks.astro.kind === 'installed';
}

/** What the security card says: off (it becomes the Turn on card), not checked, issues found, or none found. */
export type SecurityCard =
  | { readonly kind: 'off' }
  | { readonly kind: 'unchecked' }
  | { readonly kind: 'issues'; readonly count: number; readonly at: number }
  | { readonly kind: 'clean'; readonly at: number };

export function securityCardOf(checks: HealthChecks): SecurityCard {
  const check = checks.security.check;
  switch (check.kind) {
    case 'off':
      return { kind: 'off' };
    case 'unchecked':
    case 'failed':
      return { kind: 'unchecked' };
    case 'done':
      assert(checks.security.count >= 0, 'securityCardOf: a count is never negative');
      return checks.security.count > 0 ? { kind: 'issues', count: checks.security.count, at: check.at } : { kind: 'clean', at: check.at };
    default: {
      const exhaustive: never = check;
      return exhaustive;
    }
  }
}

/** Whether the updates card has something to say: anything but "checked, none found" (Astro has its own card). */
export function updatesCardShown(state: KeepState): boolean {
  return state.kind !== 'current';
}

/**
 * One calm row: an icon (Central's shield for security), a title, one muted line, and ONE primary action at the end;
 * while its check runs the muted line becomes a skeleton and the action waits. On a narrow panel the action moves under
 * the words, full width; the buttons never stack beside each other.
 */
function SetupCard({
  setup,
  pending,
  disabled,
  onRun,
}: {
  readonly setup: 'security' | 'updates';
  readonly pending: boolean;
  readonly disabled: boolean;
  readonly onRun: () => void;
}) {
  const translate = useTranslate();
  const security = setup === 'security';
  return (
    <div className="packages-card packages-card-setup" data-card="setup" data-setup={setup} aria-busy={pending}>
      <span className="packages-card-icon" aria-hidden="true">
        {security ? <ShieldIcon size={16} /> : <UpdateIcon size={14} />}
      </span>
      <span className="packages-card-words">
        <span className="packages-card-title">
          <span data-keep-words="">{translate(security ? 'packages.keep.securityOff' : 'packages.keep.unchecked')}</span>
          <PackagesHelp topic={security ? 'security' : 'updateRisk'} />
        </span>
        {pending ? (
          <span className="packages-card-skeleton" data-progress="">
            <Skeleton width="80%" height="10px" />
          </span>
        ) : (
          <span className="packages-card-muted">
            <span className="packages-keep-words">{translate(security ? 'packages.keep.setupSecurity' : 'packages.keep.setupUpdates')}</span>
          </span>
        )}
      </span>
      <button
        type="button"
        className="primary packages-card-action"
        data-action={security ? 'turn-on' : 'check-now'}
        disabled={pending || disabled}
        {...helped(security ? 'security' : 'updateRisk')}
        onClick={onRun}
      >
        {translate(security ? 'packages.health.turnOn' : 'packages.keep.checkNow')}
      </button>
    </div>
  );
}

/** The small refresh at the end of the security card: checks again (security, and updates with it). */
function Refresh({ label, disabled, onClick }: { readonly label: string; readonly disabled: boolean; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      className="ghost packages-keep-small"
      disabled={disabled}
      aria-label={label}
      data-tooltip={label}
      {...plain('retry')}
      onClick={onClick}
    >
      <RefreshIcon size={12} />
    </button>
  );
}

export interface KeepActions extends HealthActions {
  /** Runs every check the person allowed again; undefined when none is allowed yet. */
  readonly checkAll: (() => void) | undefined;
  /** Turns on the security and update checks together and runs both (the setup card's one action). */
  readonly turnOnAll: () => Promise<void>;
}

export function KeepUpToDate({
  checks,
  checking,
  offline,
  actions,
  onReview,
  reviewBlocked,
}: {
  readonly checks: HealthChecks;
  readonly checking: boolean;
  readonly offline: boolean;
  readonly actions: KeepActions;
  /** Opens "Update packages"; undefined when there is nothing to update. */
  readonly onReview: (() => void) | undefined;
  /** Why updates cannot run here (another manager, a role without Code): Review and Update Astro are off, with this tooltip. */
  readonly reviewBlocked: string | undefined;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const relative = (at: number): string => format.formatRelativeTime(at, Date.now());
  const state = keepState(checks, { checking, offline });
  const check = (): void => void actions.checkUpdates();
  const again = actions.checkAll ?? check;
  const busy = checking || offline;

  if (allCurrent(checks, state)) {
    assert(state.kind === 'current', 'KeepUpToDate: the calm line follows a clean update check');
    return (
      <section className="packages-calm" data-keep="all-current" aria-label={translate('packages.keep.title')}>
        <span className="packages-calm-icon" aria-hidden="true">
          <CalmIcon size={14} />
        </span>
        <span className="packages-calm-words" data-keep-words="">
          {translate('packages.keep.allCurrent', { when: relative(state.at) })}
        </span>
        <Refresh label={translate('packages.keep.checkAgain')} disabled={busy} onClick={again} />
      </section>
    );
  }

  const astro = checks.astro.kind === 'installed' && checks.astro.newer !== undefined && !offline ? checks.astro : undefined;
  const astroNewer = astro?.newer;
  const security = securityCardOf(checks);
  let words: string | undefined;
  let action: { readonly label: string; readonly run: (() => void) | undefined; readonly off: string | undefined; readonly primary: boolean } | undefined;
  switch (state.kind) {
    case 'offline':
      words = translate('packages.keep.offline');
      action = { label: translate('packages.retry'), run: check, off: undefined, primary: false };
      break;
    case 'unchecked':
      words = translate('packages.keep.unchecked');
      action = { label: translate('packages.keep.checkNow'), run: check, off: undefined, primary: true };
      break;
    case 'failed':
      words = translate('packages.keep.failed');
      action = { label: translate('packages.retry'), run: check, off: undefined, primary: false };
      break;
    case 'checking':
      words = undefined;
      action = undefined;
      break;
    case 'found':
      // Short enough for one line at 260px: "3 updates", with "1 major" as the muted line under it.
      words = translate('packages.summary.updates', { count: state.updates });
      action = { label: translate('packages.keep.review'), run: onReview, off: reviewBlocked, primary: true };
      break;
    case 'current':
      words = undefined;
      action = undefined;
      break;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
  // With security off the security card is the Turn on card, which turns both checks on: no second Check now beside it.
  const updatesShown = updatesCardShown(state) && !(security.kind === 'off' && state.kind === 'unchecked');
  // Update Astro is blue only when it is the one thing to do; beside another blue action it steps back.
  const astroPrimary = !(updatesShown && action?.primary === true) && security.kind !== 'off';
  return (
    <section className="packages-keep" data-keep={state.kind} aria-label={translate('packages.keep.title')}>
      {astro !== undefined && astroNewer !== undefined && (
        <div className="packages-card" data-card="astro">
          <PackageLogo name="astro" />
          <span className="packages-card-words">
            <span className="packages-card-title">
              <span>{translate('packages.keep.astroVersion', { version: shortVersion(astroNewer.version) })}</span>
            </span>
            <span className="packages-card-muted">
              {translate(astroNewer.major ? 'packages.keep.astroMajor' : 'packages.keep.astroYouHave', { version: shortVersion(astro.installed) })}
            </span>
          </span>
          <TipAnchor text={reviewBlocked}>
            <button
              type="button"
              className={astroPrimary ? 'primary packages-card-action' : 'packages-card-action'}
              data-action="update-astro"
              disabled={actions.updateAstro === undefined}
              {...helped(astroNewer.major ? 'updateKinds' : 'updateRisk')}
              onClick={() => actions.updateAstro?.(astroNewer.version)}
            >
              {translate(astroNewer.major ? 'packages.keep.review' : 'packages.update')}
            </button>
          </TipAnchor>
        </div>
      )}
      {updatesShown && (
        <div className="packages-card" data-card="updates" data-tone={state.kind === 'found' ? 'update' : 'quiet'} aria-busy={state.kind === 'checking'}>
          <span className="packages-card-icon" aria-hidden="true">
            {state.kind === 'offline' ? <OfflineIcon size={14} /> : <UpdateIcon size={14} />}
          </span>
          <span className="packages-card-words">
            <span className="packages-card-title">
              {words === undefined ? (
                <span className="packages-card-skeleton" data-progress="">
                  <Skeleton width="60%" height="10px" />
                </span>
              ) : (
                <span data-keep-words="">{words}</span>
              )}
              {state.kind === 'found' && <PackagesHelp topic="updateKinds" />}
              {state.kind === 'offline' && <PackagesHelp topic="offline" />}
            </span>
            {state.kind === 'unchecked' && (
              <span className="packages-card-muted">
                <span className="packages-keep-words">{translate('packages.keep.setupUpdates')}</span>
              </span>
            )}
            {state.kind === 'found' && state.major > 0 && (
              <span className="packages-card-muted">
                <span className="packages-keep-words">{translate('packages.keep.major', { count: state.major })}</span>
              </span>
            )}
          </span>
          {action !== undefined && (
            <TipAnchor text={action.off}>
              <button
                type="button"
                className={action.primary ? 'primary packages-card-action' : 'packages-card-action'}
                disabled={action.run === undefined || action.off !== undefined}
                {...helped(action.primary ? 'updateKinds' : 'updateRisk')}
                onClick={action.run}
              >
                {action.label}
              </button>
            </TipAnchor>
          )}
        </div>
      )}
      {security.kind === 'off' ? (
        <SetupCard setup="security" pending={checking} disabled={offline} onRun={() => void actions.turnOnAll()} />
      ) : (
        <div className="packages-card" data-card="security" data-tone={security.kind === 'issues' ? 'problem' : security.kind === 'clean' ? 'calm' : 'quiet'}>
          <span className="packages-card-icon" aria-hidden="true">
            <ShieldIcon size={16} />
          </span>
          <span className="packages-card-words">
            <span className="packages-card-title" data-security-title="">
              <span data-keep-security={security.kind}>
                {security.kind === 'issues'
                  ? translate('packages.summary.security', { count: security.count })
                  : translate(security.kind === 'clean' ? 'packages.check.securityNone' : 'packages.check.securityNotChecked')}
              </span>
              {security.kind === 'issues' && <PackagesHelp topic="security" />}
            </span>
            {checking ? (
              <span className="packages-card-skeleton" data-progress="">
                <Skeleton width="50%" height="10px" />
              </span>
            ) : (
              (security.kind === 'issues' || security.kind === 'clean') && (
                <span className="packages-card-muted">
                  <span className="packages-keep-words">{translate('packages.keep.checkedWhen', { when: relative(security.at) })}</span>
                </span>
              )
            )}
          </span>
          {/* Before Review: on a narrow panel Review moves under, full width, and the refresh keeps the first row's end. */}
          <Refresh label={translate('packages.keep.checkAgain')} disabled={busy} onClick={again} />
          {security.kind === 'issues' && (
            <button type="button" className="packages-card-action" data-action="review-security" {...plain('health')} onClick={actions.reveal}>
              {translate('packages.keep.review')}
            </button>
          )}
        </div>
      )}
      {(checks.problems.length > 0 || checks.astro.kind === 'missing') && (
        <div className="packages-problems" data-problems="">
          <ProblemLines checks={checks} actions={actions} />
        </div>
      )}
    </section>
  );
}

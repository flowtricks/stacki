// Keeping packages up to date, as small cards on the panel (owner, 2026-12-04: "still feels busy"; split it):
// - An Astro card, only when a newer Astro exists: its logo, "Astro 7.4.14 is available", a muted "You have 7.4.13",
//   and one button, Update Astro: blue when it is the only thing to do, secondary otherwise. A major Astro update
//   says so and its button opens Review changes first.
// - A Packages card: "3 updates · 1 major" with Review (or Check, Try again, or a skeleton while checking), and the
//   security check as its muted second line with a small refresh at the end.
// - When nothing needs doing, both collapse into one calm line: "Everything is up to date · checked yesterday".
// - The project's problems (Node.js, the package manager, packages that need a look) are compact rows of their own,
//   only when there are any (HealthDetail.tsx).
// Cards sit on the panel side by side in a column, each one fill; nothing inside them draws another. The package
// manager and lockfile are said once, in the panel's footer.
import { assert } from '../../../shared/core/assert';
import type { CheckState, HealthChecks } from '../../../shared/properties/packages/healthChecks';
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

/** The security line's words and its small action, from the security check's state. */
function securityLine(
  translate: Translator,
  check: CheckState,
  count: number,
  relative: (at: number) => string,
): { readonly words: string; readonly tone: 'calm' | 'problem' | 'off'; readonly action: 'turn-on' | 'check' } {
  switch (check.kind) {
    case 'off':
      return { words: translate('packages.keep.securityOff'), tone: 'off', action: 'turn-on' };
    case 'unchecked':
    case 'failed':
      return { words: translate('packages.check.securityNotChecked'), tone: 'off', action: 'check' };
    case 'done':
      return count > 0
        ? { words: translate('packages.keep.securityIssues', { count, when: relative(check.at) }), tone: 'problem', action: 'check' }
        : { words: translate('packages.keep.securityNone', { when: relative(check.at) }), tone: 'calm', action: 'check' };
    default: {
      const exhaustive: never = check;
      return exhaustive;
    }
  }
}

/**
 * What to set up before anything can be said, when the update check has not run: the security check while it is off
 * ("Security check is off", Turn on, which allows the security and update checks together and runs both at once), else the update check ("Not
 * checked yet", Check now). Undefined once updates were checked: the Packages card says what was found.
 */
export function setupOf(checks: HealthChecks): 'security' | 'updates' | undefined {
  const updates = checks.updates.check.kind;
  if (updates !== 'off' && updates !== 'unchecked') {
    return undefined;
  }
  return checks.security.check.kind === 'off' ? 'security' : 'updates';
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

/** The small refresh at the end of a line: checks again (the security check, and updates with it). */
function Refresh({ label, disabled, onClick }: { readonly label: string; readonly disabled: boolean; readonly onClick: () => void }) {
  return (
    <TipAnchor text={label}>
      <button type="button" className="ghost packages-keep-small" disabled={disabled} aria-label={label} {...plain('retry')} onClick={onClick}>
        <RefreshIcon size={12} />
      </button>
    </TipAnchor>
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
  const security = securityLine(translate, checks.security.check, checks.security.count, relative);
  let words: string | undefined;
  let action: { readonly label: string; readonly run: (() => void) | undefined; readonly off: string | undefined; readonly primary: boolean } | undefined;
  switch (state.kind) {
    case 'offline':
      words = translate('packages.keep.offline');
      action = { label: translate('packages.retry'), run: check, off: undefined, primary: false };
      break;
    case 'unchecked':
      words = translate('packages.keep.unchecked');
      action = { label: translate('packages.keep.check'), run: check, off: undefined, primary: false };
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
      words = keepWords(translate, state);
      action = { label: translate('packages.keep.review'), run: onReview, off: reviewBlocked, primary: true };
      break;
    case 'current':
      // The time is said once, on the security line under it.
      words = translate('packages.keep.packagesCurrent');
      action = undefined;
      break;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
  // Nothing checked yet: one calm card that sets checking up, the security check first (setupOf).
  const setup = setupOf(checks);
  // Update Astro is blue only when it is the one thing to do; beside Review it steps back.
  const astroPrimary = action === undefined || !action.primary;
  const packagesTone = state.kind === 'offline' ? 'offline' : state.kind === 'found' ? 'update' : state.kind === 'current' ? 'calm' : 'quiet';
  return (
    <section className="packages-keep" data-keep={state.kind} aria-label={translate('packages.keep.title')}>
      {astro !== undefined && astroNewer !== undefined && (
        <div className="packages-card" data-card="astro">
          <PackageLogo name="astro" />
          <span className="packages-card-words">
            <span className="packages-card-title">{translate('packages.keep.astroAvailable', { version: shortVersion(astroNewer.version) })}</span>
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
              {translate(astroNewer.major ? 'packages.keep.review' : 'packages.keep.updateAstro')}
            </button>
          </TipAnchor>
        </div>
      )}
      {setup !== undefined ? (
        <SetupCard setup={setup} pending={checking} disabled={offline} onRun={setup === 'security' ? () => void actions.turnOnAll() : check} />
      ) : (
        <div className="packages-card" data-card="packages" data-tone={packagesTone}>
          <span className="packages-card-icon" aria-hidden="true">
            {state.kind === 'offline' ? <OfflineIcon size={14} /> : state.kind === 'current' ? <CalmIcon size={14} /> : <UpdateIcon size={14} />}
          </span>
          <span className="packages-card-words">
            <span className="packages-card-title">
              {words === undefined ? (
                <span className="packages-card-skeleton" aria-busy="true">
                  <Skeleton width="60%" height="10px" />
                </span>
              ) : (
                <span data-keep-words="">{words}</span>
              )}
              {state.kind === 'found' && <PackagesHelp topic="updateKinds" />}
              {state.kind === 'offline' && <PackagesHelp topic="offline" />}
            </span>
            <span className="packages-card-muted" data-keep-security={security.tone}>
              <span className="packages-keep-words">{security.words}</span>
              {security.action === 'turn-on' && (
                <TipAnchor text={translate('packages.check.securityOffHelp')}>
                  <button
                    type="button"
                    className="site-link packages-keep-link"
                    disabled={busy}
                    {...helped('security')}
                    onClick={() => void actions.turnOnSecurity()}
                  >
                    {translate('packages.health.turnOn')}
                  </button>
                </TipAnchor>
              )}
              {security.action === 'check' && <Refresh label={translate('packages.keep.checkAgain')} disabled={busy} onClick={again} />}
            </span>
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
      {(checks.problems.length > 0 || checks.astro.kind === 'missing') && (
        <div className="packages-problems" data-problems="">
          <ProblemLines checks={checks} actions={actions} />
        </div>
      )}
    </section>
  );
}

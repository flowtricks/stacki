// "Keep things up to date": the second of the two jobs the Packages panel leads with (docs/packages-panel.md). One
// block on one fill, its lines set apart by spacing only (owner, 2026-12-03: no "…", no popover, no box in the box):
// - the title with its "?";
// - a newer Astro, when there is one, on its own line with an inline Update: Astro is the framework, so it comes first;
// - the status line: "3 updates · 1 major" with Review, "Up to date · 2 minutes ago", "Not checked yet" with Check,
//   or "You’re offline" with Try again; a check that is running shows a skeleton there, never words;
// - the project's problems (Node.js, the package manager, packages that need a look), one line each (HealthDetail.tsx);
// - security as a muted last line ("No known security issues · checked yesterday") with a small Check again (or
//   Turn on while it is off).
// The package manager and lockfile are said once, in the panel's footer.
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
  warning as centralWarning,
} from '../../ui/central/centralGeometry';
import { Skeleton } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { ProblemLines, type HealthActions } from './HealthDetail';
import { helped, PackagesHelp, plain } from './helpTopics';

const CalmIcon = centralIcon(centralCheckCircle, 16);
const ProblemIcon = centralIcon(centralWarning, 16);
const UpdateIcon = centralIcon(centralArrowUp, 16);
const OfflineIcon = centralIcon(centralGlobe, 16);
const RefreshIcon = centralIcon(centralRefresh, 12);

/** Where the update check stands, worked out from the checks; drawn as the box's status line. */
export type KeepState =
  | { readonly kind: 'offline' }
  | { readonly kind: 'unchecked' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'found'; readonly updates: number; readonly major: number }
  | { readonly kind: 'current'; readonly at: number };

/** The update check's state; Astro's own update is its own line, so it is not counted here. */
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

/** The status line's words for found updates: every count named, majors last. */
export function keepWords(translate: Translator, state: Extract<KeepState, { readonly kind: 'found' }>): string {
  assert(state.updates > 0, 'keepWords: a found state counts updates');
  const parts = [translate('packages.summary.updates', { count: state.updates })];
  if (state.major > 0) {
    parts.push(translate('packages.keep.major', { count: state.major }));
  }
  return parts.join(' · ');
}

/** The box's tone, for its icon: a problem or a security issue first, then updates, then calm or quiet. */
function toneOf(checks: HealthChecks, state: KeepState): 'calm' | 'update' | 'problem' | 'quiet' {
  if (checks.security.count > 0 || checks.problems.some((row) => row.kind !== 'changes-other-manager')) {
    return 'problem';
  }
  const astroNewer = checks.astro.kind === 'installed' && checks.astro.newer !== undefined;
  if (state.kind === 'found' || astroNewer) {
    return 'update';
  }
  return state.kind === 'current' ? 'calm' : 'quiet';
}

function StateIcon({ tone, offline }: { readonly tone: ReturnType<typeof toneOf>; readonly offline: boolean }) {
  if (offline) {
    return <OfflineIcon size={14} />;
  }
  switch (tone) {
    case 'problem':
      return <ProblemIcon size={14} />;
    case 'calm':
      return <CalmIcon size={14} />;
    case 'update':
    case 'quiet':
      return <UpdateIcon size={14} />;
    default: {
      const exhaustive: never = tone;
      return exhaustive;
    }
  }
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
  /** `checkAll` runs every check the person allowed again; undefined when none is allowed yet. */
  readonly actions: HealthActions & { readonly checkAll: (() => void) | undefined };
  /** Opens "Update packages"; undefined when there is nothing to update. */
  readonly onReview: (() => void) | undefined;
  /** Why updates cannot run here (another manager, a role without Code): Review and Update are off, with this tooltip. */
  readonly reviewBlocked: string | undefined;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const relative = (at: number): string => format.formatRelativeTime(at, Date.now());
  const state = keepState(checks, { checking, offline });
  const tone = toneOf(checks, state);
  const check = (): void => void actions.checkUpdates();
  const again = actions.checkAll ?? check;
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
      words = translate('packages.keep.current', { when: relative(state.at) });
      action = undefined;
      break;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
  const astro = checks.astro.kind === 'installed' && checks.astro.newer !== undefined && !offline ? checks.astro : undefined;
  const astroNewer = astro?.newer;
  const security = securityLine(translate, checks.security.check, checks.security.count, relative);
  const securityRun = security.action === 'turn-on' ? () => void actions.turnOnSecurity() : again;
  return (
    <section className="packages-keep" data-keep={state.kind} data-tone={tone} aria-label={translate('packages.keep.title')}>
      <div className="packages-keep-head">
        <span className="packages-keep-icon" aria-hidden="true">
          <StateIcon tone={tone} offline={state.kind === 'offline'} />
        </span>
        <h3 className="packages-keep-title">{translate('packages.keep.title')}</h3>
        <PackagesHelp topic={state.kind === 'offline' ? 'offline' : 'updateRisk'} />
      </div>
      {astro !== undefined && astroNewer !== undefined && (
        <div className="packages-keep-line" data-keep-astro="">
          <span className="packages-keep-words packages-keep-strong">
            {translate('packages.keep.astro', { installed: shortVersion(astro.installed), latest: shortVersion(astroNewer.version) })}
          </span>
          <TipAnchor text={reviewBlocked}>
            <button
              type="button"
              className="packages-keep-action"
              disabled={actions.updateAstro === undefined}
              {...helped(astroNewer.major ? 'updateKinds' : 'updateRisk')}
              onClick={() => actions.updateAstro?.(astroNewer.version)}
            >
              {translate('packages.update')}
            </button>
          </TipAnchor>
        </div>
      )}
      <div className="packages-keep-line" data-keep-status="">
        {words === undefined ? (
          <span className="packages-keep-words" aria-busy="true">
            <Skeleton width="70%" height="10px" />
          </span>
        ) : (
          <span className="packages-keep-words" data-keep-words="">
            {words}
          </span>
        )}
        {action !== undefined && (
          <TipAnchor text={action.off}>
            <button
              type="button"
              className={action.primary ? 'primary packages-keep-action' : 'packages-keep-action'}
              disabled={action.run === undefined || action.off !== undefined}
              {...helped(action.primary ? 'updateKinds' : 'updateRisk')}
              onClick={action.run}
            >
              {action.label}
            </button>
          </TipAnchor>
        )}
      </div>
      <ProblemLines checks={checks} actions={actions} />
      <div className="packages-keep-line packages-keep-muted" data-keep-security={security.tone}>
        <span className="packages-keep-words">{security.words}</span>
        <TipAnchor text={security.action === 'turn-on' ? translate('packages.check.securityOffHelp') : translate('packages.keep.checkAgain')}>
          <button
            type="button"
            className="ghost packages-keep-small"
            disabled={checking || offline}
            aria-label={security.action === 'turn-on' ? translate('packages.health.turnOn') : translate('packages.keep.checkAgain')}
            {...(security.action === 'turn-on' ? helped('security') : plain('retry'))}
            onClick={securityRun}
          >
            {security.action === 'turn-on' ? translate('packages.health.turnOn') : <RefreshIcon size={12} />}
          </button>
        </TipAnchor>
      </div>
    </section>
  );
}

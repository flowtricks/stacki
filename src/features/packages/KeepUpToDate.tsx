// "Keep things up to date": the second of the two jobs the Packages panel leads with (docs/packages-panel.md). One
// block on a fill: a title with its "?", then one status line and one button. The line says, in a few words, what the
// last check found ("3 updates · 1 major", "1 security issue · 2 updates", "Up to date"), that nothing was checked
// yet, or that the computer is offline; the button does the next thing (Check, Review, Try again). Checking shows a
// skeleton in the line's place, never words. The project's other health (Node.js, the package manager, packages
// that need a look, the security check) is one click away in the health detail, a popover from the "…" button.
import { useRef, useState } from 'react';
import { healthSummary, type HealthChecks } from '../../../shared/properties/packages/healthChecks';
import { assert } from '../../../shared/core/assert';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowUp as centralArrowUp,
  checkCircle as centralCheckCircle,
  globe as centralGlobe,
  more as centralMore,
  warning as centralWarning,
} from '../../ui/central/centralGeometry';
import Popup from '../../ui/Popup';
import { Skeleton } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { anchoredBox } from './anchoredBox';
import { HealthDetail, type HealthActions } from './HealthDetail';
import { helped, PackagesHelp, plain } from './helpTopics';

/** The detail's width, and the height it usually needs (it scrolls inside itself when the window is shorter). */
const POPOVER_WIDTH_PX = 340;
const POPOVER_HEIGHT_PX = 420;

const CalmIcon = centralIcon(centralCheckCircle, 16);
const ProblemIcon = centralIcon(centralWarning, 16);
const UpdateIcon = centralIcon(centralArrowUp, 16);
const OfflineIcon = centralIcon(centralGlobe, 16);
const MoreIcon = centralIcon(centralMore, 16);

/** Where "Keep things up to date" stands, worked out from the checks; drawn by the block. */
export type KeepState =
  | { readonly kind: 'offline' }
  | { readonly kind: 'unchecked' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'found'; readonly security: number; readonly problems: number; readonly updates: number; readonly major: number }
  | { readonly kind: 'current'; readonly at: number };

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
      const summary = healthSummary(checks);
      const astroMajor = checks.astro.kind === 'installed' && checks.astro.newer?.major === true ? 1 : 0;
      const major = checks.updates.major + astroMajor;
      assert(major <= summary.updates, 'keepState: major updates are among the updates');
      if (summary.updates + summary.security + summary.problems === 0) {
        return { kind: 'current', at: check.at };
      }
      return { kind: 'found', security: summary.security, problems: summary.problems, updates: summary.updates, major };
    }
    default: {
      const exhaustive: never = check;
      return exhaustive;
    }
  }
}

/** The status line's words: most urgent first, every count named. */
export function keepWords(translate: Translator, state: Extract<KeepState, { readonly kind: 'found' }>): string {
  const parts: string[] = [];
  if (state.security > 0) {
    parts.push(translate('packages.summary.security', { count: state.security }));
  }
  if (state.problems > 0) {
    parts.push(translate('packages.summary.problems', { count: state.problems }));
  }
  if (state.updates > 0) {
    parts.push(translate('packages.summary.updates', { count: state.updates }));
  }
  if (state.major > 0) {
    parts.push(translate('packages.keep.major', { count: state.major }));
  }
  assert(parts.length > 0, 'keepWords: a found state counts something');
  return parts.join(' · ');
}

function StateIcon({ state }: { readonly state: KeepState }) {
  switch (state.kind) {
    case 'offline':
      return <OfflineIcon size={14} />;
    case 'found':
      return state.security + state.problems > 0 ? <ProblemIcon size={14} /> : <UpdateIcon size={14} />;
    case 'current':
      return <CalmIcon size={14} />;
    case 'unchecked':
    case 'failed':
    case 'checking':
      return <UpdateIcon size={14} />;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

function toneOf(state: KeepState): 'calm' | 'update' | 'problem' | 'quiet' {
  if (state.kind === 'current') {
    return 'calm';
  }
  if (state.kind === 'found') {
    return state.security + state.problems > 0 ? 'problem' : 'update';
  }
  return 'quiet';
}

export function KeepUpToDate({
  checks,
  checking,
  offline,
  actions,
  made,
  onReview,
  reviewBlocked,
}: {
  readonly checks: HealthChecks;
  readonly checking: boolean;
  readonly offline: boolean;
  /** `checkAll` runs every check the person allowed again; undefined when none is allowed yet. */
  readonly actions: HealthActions & { readonly checkAll: (() => void) | undefined };
  readonly made: string;
  /** Opens "Update packages"; undefined when there is nothing to update. */
  readonly onReview: (() => void) | undefined;
  /** Why updates cannot run here (another manager, a role without Code, Studio): Review is off, with this tooltip. */
  readonly reviewBlocked: string | undefined;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const [anchor, setAnchor] = useState<HTMLElement | undefined>(undefined);
  const more = useRef<HTMLButtonElement>(null);
  const state = keepState(checks, { checking, offline });
  const close = (): void => setAnchor(undefined);
  const closing = (run: () => void) => (): void => {
    close();
    run();
  };
  // A check started from the detail may first ask (the one-time notice, a dialog of its own, which closes this
  // popover); once the check has its answer the detail opens again, so the person sees the result.
  const reopening = (run: () => Promise<void>) => async (): Promise<void> => {
    await run();
    const button = more.current;
    if (button !== null && button.isConnected) {
      setAnchor(button);
    }
  };
  const check = (): void => void actions.checkUpdates();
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
      action = { label: translate('packages.keep.check'), run: undefined, off: undefined, primary: false };
      break;
    case 'found':
      words = keepWords(translate, state);
      action =
        state.updates > 0
          ? { label: translate('packages.keep.review'), run: onReview, off: reviewBlocked, primary: true }
          : { label: translate('packages.keep.checkAgain'), run: actions.checkAll ?? check, off: undefined, primary: false };
      break;
    case 'current':
      words = translate('packages.keep.current', { when: format.formatRelativeTime(state.at, Date.now()) });
      action = { label: translate('packages.keep.checkAgain'), run: actions.checkAll ?? check, off: undefined, primary: false };
      break;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
  const disabled = action.run === undefined || action.off !== undefined;
  return (
    <section className="packages-keep" data-keep={state.kind} data-tone={toneOf(state)} aria-label={translate('packages.keep.title')}>
      <div className="packages-keep-head">
        <span className="packages-keep-icon" aria-hidden="true">
          <StateIcon state={state} />
        </span>
        <h3 className="packages-keep-title">{translate('packages.keep.title')}</h3>
        <PackagesHelp topic={state.kind === 'offline' ? 'offline' : 'updateRisk'} />
        <TipAnchor text={translate('packages.health.title')} className="packages-keep-more-wrap">
          <button
            ref={more}
            type="button"
            className="ghost packages-keep-more"
            aria-label={translate('packages.health.title')}
            aria-haspopup="dialog"
            aria-expanded={anchor !== undefined}
            {...plain('health')}
            onClick={(event) => setAnchor(anchor === undefined ? event.currentTarget : undefined)}
          >
            <MoreIcon size={14} />
          </button>
        </TipAnchor>
      </div>
      <div className="packages-keep-status">
        {words === undefined ? (
          <span className="packages-keep-words" aria-busy="true">
            <Skeleton width="70%" height="10px" />
          </span>
        ) : (
          <span className="packages-keep-words" data-keep-words="">
            {words}
          </span>
        )}
        <TipAnchor text={action.off}>
          <button
            type="button"
            className={action.primary ? 'primary packages-keep-action' : 'packages-keep-action'}
            disabled={disabled}
            {...helped(action.primary ? 'updateKinds' : 'updateRisk')}
            onClick={action.run}
          >
            {action.label}
          </button>
        </TipAnchor>
      </div>
      {anchor !== undefined && (
        <Popup
          mode="popover"
          anchor={anchor}
          className="packages-health-popover"
          style={anchoredBox(anchor, POPOVER_WIDTH_PX, POPOVER_HEIGHT_PX)}
          role="dialog"
          label={translate('packages.health.title')}
          onClose={close}
        >
          <HealthDetail
            checks={checks}
            checking={checking}
            made={made}
            actions={{
              ...actions,
              checkUpdates: reopening(actions.checkUpdates),
              turnOnSecurity: reopening(actions.turnOnSecurity),
              updateAstro: actions.updateAstro === undefined ? undefined : (version) => closing(() => actions.updateAstro?.(version))(),
              reveal: closing(actions.reveal),
            }}
            footer={
              actions.checkAll !== undefined && (
                <div className="packages-health-foot">
                  <button type="button" className="site-link" disabled={checking} {...plain('retry')} onClick={actions.checkAll}>
                    {translate('packages.health.checkAgain')}
                  </button>
                </div>
              )
            }
          />
        </Popup>
      )}
    </section>
  );
}

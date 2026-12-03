// The health detail the summary pill opens (docs/packages-screen.md): problems that stop the site running first,
// in plain words, then one line per check — Astro's version, package updates, security — each with its own state,
// its own action and its own "Checked 2 minutes ago" (healthChecks.ts). A check that is running shows a skeleton
// in its own line; a failed one says it was not checked (the error itself was a toast). Reasons are tooltips on the
// lines, never paragraphs. Node.js is never installed by Stacki: when it is too old the row shows how to update it.
import { useState, type ReactNode } from 'react';
import type { AstroLine, CheckState, HealthChecks } from '../../../shared/properties/packages/healthChecks';
import type { HealthRow } from '../../../shared/properties/packages/projectHealth';
import { packageManagerLabel } from '../../../shared/properties/packageManager';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowUp as centralArrowUp,
  checkCircle as centralCheckCircle,
  circle as centralCircle,
  warning as centralWarning,
} from '../../ui/central/centralGeometry';
import { CodeInline } from '../../ui/CodeBlock';
import Popup from '../../ui/Popup';
import { Skeleton } from '../../ui/Skeleton';
import { anchoredBox } from './anchoredBox';
import { HoverTip } from './StatusMark';

const CalmIcon = centralIcon(centralCheckCircle, 12);
const ProblemIcon = centralIcon(centralWarning, 12);
const UpdateIcon = centralIcon(centralArrowUp, 12);
const OffIcon = centralIcon(centralCircle, 12);

export interface HealthActions {
  readonly updateAstro: ((version: string) => void) | undefined;
  /** Both may ask first (the one-time notice); they settle once the check has its answer. */
  readonly checkUpdates: () => Promise<void>;
  readonly turnOnSecurity: () => Promise<void>;
  /** Opens and shows the list's "Needs attention" section. */
  readonly reveal: () => void;
}

type LineTone = 'calm' | 'problem' | 'danger' | 'update' | 'off';

interface Action {
  readonly label: string;
  readonly run: () => void;
}

function problemWords(
  translate: Translator,
  row: HealthRow,
  list: (items: readonly string[]) => string,
): { readonly text: string; readonly help: string | undefined } {
  switch (row.kind) {
    case 'node-missing':
      return { text: translate('packages.health.nodeMissing'), help: translate('packages.health.nodeMissingHelp') };
    case 'node-old':
      return {
        text: translate('packages.health.nodeOld', {
          installed: shortVersion(row.installed),
          needed: row.lowest === undefined ? row.needs : shortVersion(row.lowest),
        }),
        help: translate('packages.health.nodeOldHelp'),
      };
    case 'manager-missing':
      return {
        text: translate('packages.health.managerMissing', { manager: packageManagerLabel(row.manager) }),
        help: translate('packages.health.managerMissingHelp', { manager: packageManagerLabel(row.manager) }),
      };
    case 'manager-conflict':
      return {
        text: translate('packages.health.managerConflict', { managers: list([row.manager, ...row.conflicts].map(packageManagerLabel)) }),
        help: translate('packages.health.managerConflictHelp'),
      };
    case 'manager-no-lockfile':
      return {
        text: translate('packages.health.noLockfile'),
        help: translate('packages.health.noLockfileHelp', { manager: packageManagerLabel(row.manager) }),
      };
    case 'manager-not-installed':
      return {
        text: translate('packages.health.notInstalled'),
        help: translate('packages.health.notInstalledHelp', { manager: packageManagerLabel(row.manager) }),
      };
    case 'package-warnings':
      return { text: translate('packages.health.warnings', { count: row.count }), help: translate('packages.health.warningsHelp') };
    case 'changes-other-manager':
      return {
        text: translate('packages.health.otherManager', { manager: packageManagerLabel(row.manager) }),
        help: translate('packages.health.otherManagerHelp'),
      };
    // The check lines say these; healthChecks() never lists them as problems.
    case 'security':
    case 'security-failed':
    case 'astro-missing':
    case 'astro-update':
    case 'updates':
    case 'updates-failed':
    case 'updates-unchecked':
    case 'security-unchecked':
      throw new Error(`Assertion failed: problemWords: ${row.kind} is a check line, not a problem`);
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}

function LineIcon({ tone }: { readonly tone: LineTone }) {
  switch (tone) {
    case 'calm':
      return <CalmIcon size={12} />;
    case 'problem':
    case 'danger':
      return <ProblemIcon size={12} />;
    case 'update':
      return <UpdateIcon size={12} />;
    case 'off':
      return <OffIcon size={12} />;
    default: {
      const exhaustive: never = tone;
      return exhaustive;
    }
  }
}

/** One line of the detail: an icon, what it is about, its state, when it last ran, and its one action. */
function Line({
  id,
  tone,
  title,
  status,
  help,
  when,
  action,
  busy,
}: {
  readonly id: string;
  readonly tone: LineTone;
  readonly title: string;
  readonly status: string | undefined;
  readonly help: string | undefined;
  readonly when: string | undefined;
  readonly action: Action | undefined;
  readonly busy: boolean;
}) {
  return (
    <div className="packages-line" data-line={id} data-tone={tone} aria-busy={busy}>
      <span className="packages-line-icon">
        <LineIcon tone={tone} />
      </span>
      <span className="packages-line-words">
        <HoverTip title={help === undefined ? undefined : title} help={help} className="packages-line-title">
          {title}
        </HoverTip>
        {busy ? (
          <Skeleton width="60%" height="10px" />
        ) : (
          <span className="packages-line-status">{[status, when].filter((part): part is string => part !== undefined).join(' · ')}</span>
        )}
      </span>
      {action !== undefined && !busy && (
        <button type="button" className="site-link packages-line-action" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );
}

function whenOf(translate: Translator, check: CheckState, relative: (at: number) => string): string | undefined {
  switch (check.kind) {
    case 'done':
      return translate('packages.check.checkedAt', { when: relative(check.at) });
    case 'failed':
      return check.at === undefined ? undefined : translate('packages.health.lastChecked', { when: relative(check.at) });
    case 'off':
    case 'unchecked':
      return undefined;
    default: {
      const exhaustive: never = check;
      return exhaustive;
    }
  }
}

function astroLineProps(
  translate: Translator,
  astro: AstroLine,
  actions: HealthActions,
): Pick<Parameters<typeof Line>[0], 'tone' | 'title' | 'status' | 'help' | 'action'> {
  if (astro.kind === 'missing') {
    return {
      tone: 'problem',
      title: translate('packages.health.astroMissing'),
      status: undefined,
      help: translate('packages.health.astroMissingHelp'),
      action: undefined,
    };
  }
  const title = translate('packages.check.astroTitle', { version: shortVersion(astro.installed) });
  if (astro.check.kind !== 'done') {
    return { tone: 'off', title, status: translate('packages.check.notChecked'), help: undefined, action: undefined };
  }
  if (astro.newer === undefined) {
    return { tone: 'calm', title, status: translate('packages.check.upToDate'), help: undefined, action: undefined };
  }
  const version = astro.newer.version;
  return {
    tone: 'update',
    title,
    status: translate('packages.check.astroNewer', { version: shortVersion(version) }),
    help: astro.newer.major ? translate('packages.majorHelp') : undefined,
    action: actions.updateAstro === undefined ? undefined : { label: translate('packages.update'), run: () => actions.updateAstro?.(version) },
  };
}

function CheckLines({ checks, checking, actions }: { readonly checks: HealthChecks; readonly checking: boolean; readonly actions: HealthActions }) {
  const translate = useTranslate();
  const format = useFormat();
  const relative = (at: number): string => format.formatRelativeTime(at, Date.now());
  const { updates, security } = checks;
  const found = updates.small + updates.major;
  const updatesLine = ((): Pick<Parameters<typeof Line>[0], 'tone' | 'status' | 'help' | 'action'> => {
    switch (updates.check.kind) {
      case 'off':
      case 'unchecked':
        return {
          tone: 'off',
          status: translate('packages.check.notChecked'),
          help: translate('packages.health.updatesUncheckedHelp'),
          action: { label: translate('packages.health.checkUpdates'), run: () => void actions.checkUpdates() },
        };
      case 'failed':
        return {
          tone: 'off',
          status: translate('packages.check.notChecked'),
          help: undefined,
          action: { label: translate('packages.retry'), run: () => void actions.checkUpdates() },
        };
      case 'done':
        return found === 0
          ? { tone: 'calm', status: translate('packages.check.updatesNone'), help: undefined, action: undefined }
          : {
              tone: 'update',
              status: translate('packages.health.updates', { count: found }),
              help: updates.major > 0 ? translate('packages.health.updatesMajor', { count: updates.major }) : undefined,
              action: { label: translate('packages.health.show'), run: actions.reveal },
            };
      default: {
        const exhaustive: never = updates.check;
        return exhaustive;
      }
    }
  })();
  const securityLine = ((): Pick<Parameters<typeof Line>[0], 'tone' | 'status' | 'help' | 'action'> => {
    switch (security.check.kind) {
      case 'off':
        return {
          tone: 'off',
          status: translate('packages.health.securityUnchecked'),
          help: translate('packages.check.securityOffHelp'),
          action: { label: translate('packages.health.turnOn'), run: () => void actions.turnOnSecurity() },
        };
      case 'unchecked':
        return {
          tone: 'off',
          status: translate('packages.check.securityNotChecked'),
          help: undefined,
          action: { label: translate('packages.check.checkNow'), run: () => void actions.turnOnSecurity() },
        };
      case 'failed':
        return {
          tone: 'off',
          status: translate('packages.check.securityNotChecked'),
          help: undefined,
          action: { label: translate('packages.retry'), run: () => void actions.turnOnSecurity() },
        };
      case 'done':
        return security.count === 0
          ? { tone: 'calm', status: translate('packages.check.securityNone'), help: undefined, action: undefined }
          : {
              tone: 'danger',
              status: translate('packages.summary.security', { count: security.count }),
              help: translate('packages.health.securityHelp'),
              action: { label: translate('packages.health.show'), run: actions.reveal },
            };
      default: {
        const exhaustive: never = security.check;
        return exhaustive;
      }
    }
  })();
  return (
    <>
      <Line
        id="astro"
        {...astroLineProps(translate, checks.astro, actions)}
        when={undefined}
        busy={checking && checks.astro.kind === 'installed' && updates.check.kind !== 'off'}
      />
      <Line
        id="updates"
        title={translate('packages.check.updatesTitle')}
        {...updatesLine}
        when={whenOf(translate, updates.check, relative)}
        busy={checking && updates.check.kind !== 'off'}
      />
      <Line
        id="security"
        title={translate('packages.check.securityTitle')}
        {...securityLine}
        when={whenOf(translate, security.check, relative)}
        busy={checking && security.check.kind !== 'off'}
      />
    </>
  );
}

/** How to get a newer Node.js: steps in a small window, never done by Stacki itself. */
function NodeSteps({ row }: { readonly row: Extract<HealthRow, { readonly kind: 'node-old' | 'node-missing' }> }) {
  const translate = useTranslate();
  const [anchor, setAnchor] = useState<HTMLElement | undefined>(undefined);
  const needed = row.kind === 'node-old' && row.lowest !== undefined ? shortVersion(row.lowest) : 'LTS';
  return (
    <>
      <button type="button" className="site-link packages-line-action" onClick={(event) => setAnchor(event.currentTarget)}>
        {translate('packages.health.howToFix')}
      </button>
      {anchor !== undefined && (
        <Popup
          mode="popover"
          anchor={anchor}
          className="packages-steps"
          style={anchoredBox(anchor, 280, 160)}
          role="dialog"
          label={translate('packages.health.howToFix')}
          onClose={() => setAnchor(undefined)}
        >
          <ol className="packages-steps-list">
            <li>{translate('packages.node.stepDownload', { version: needed })}</li>
            <li>
              {translate('packages.node.stepManager')} {/* i18n-ignore: a shell command, never translated. */}
              <CodeInline text="nvm install --lts" language="shell" />
            </li>
            <li>{translate('packages.node.stepRestart')}</li>
          </ol>
        </Popup>
      )}
    </>
  );
}

export function HealthDetail({
  checks,
  checking,
  actions,
  made,
  footer,
}: {
  readonly checks: HealthChecks;
  readonly checking: boolean;
  readonly actions: HealthActions;
  /** "npm · package-lock.json". */
  readonly made: string;
  readonly footer: ReactNode;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const list = (items: readonly string[]): string => format.formatList(items, 'and');
  return (
    <div className="packages-health" data-health="" data-plain="health">
      <div className="packages-health-head">
        <span className="packages-health-title">{translate('packages.health.title')}</span>
        <span className="packages-health-made">{made}</span>
      </div>
      {checks.problems.map((row) => {
        const words = problemWords(translate, row, list);
        const tone: LineTone = row.kind === 'changes-other-manager' ? 'off' : 'problem';
        return (
          <div key={row.kind} className="packages-line" data-line={row.kind} data-tone={tone}>
            <span className="packages-line-icon">
              <LineIcon tone={tone} />
            </span>
            <span className="packages-line-words">
              <HoverTip title={words.help === undefined ? undefined : words.text} help={words.help} className="packages-line-title">
                {words.text}
              </HoverTip>
            </span>
            {(row.kind === 'node-old' || row.kind === 'node-missing') && <NodeSteps row={row} />}
            {row.kind === 'package-warnings' && (
              <button type="button" className="site-link packages-line-action" onClick={actions.reveal}>
                {translate('packages.health.show')}
              </button>
            )}
          </div>
        );
      })}
      <CheckLines checks={checks} checking={checking} actions={actions} />
      {footer}
    </div>
  );
}

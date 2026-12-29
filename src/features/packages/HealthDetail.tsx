// The project's problems, drawn inside "Keep things up to date" (owner, 2026-12-03: no popover, no "…"): what stops
// the site running (Node.js, the package manager) and packages that need a look, in plain words, one line each,
// reasons as tooltips, never paragraphs. Node.js is never installed by Stacki: when it is too old the line shows how
// to update it. The checks themselves (Astro, updates, security) are the box's own lines (KeepUpToDate.tsx).
import { useState } from 'react';
import type { HealthChecks } from '../../../shared/properties/packages/healthChecks';
import type { HealthRow } from '../../../shared/properties/packages/projectHealth';
import { BUN_VERSION_MIN, packageManagerLabel } from '../../../shared/properties/packageManager';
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
  /** Opens every section and shows the first package with a mark (a problem line's Show). */
  readonly reveal: () => void;
  /** Opens the review that makes cloudflare.config.ts; undefined while changes are off, and the line then has no button. */
  readonly createCloudflareConfig: ((cfVersion: string) => void) | undefined;
}

type LineTone = 'calm' | 'problem' | 'danger' | 'update' | 'off';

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
    case 'manager-old':
      return {
        text: translate('packages.health.managerOld', { manager: packageManagerLabel(row.manager), installed: row.installed }),
        help: translate('packages.health.managerOldHelp', { manager: packageManagerLabel(row.manager), needed: shortVersion(BUN_VERSION_MIN) }),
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
    case 'cloudflare-config':
      return {
        text: translate('packages.health.cloudflareConfig'),
        help: translate('packages.health.cloudflareConfigHelp', { file: row.file }),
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

/**
 * The project's problems (Node.js, the package manager, packages that need a look), one line each, drawn inside
 * "Keep things up to date" (owner, 2026-12-03: no popover). Each line says what is wrong, with how to fix it as its
 * tooltip, and its one action; lines are set apart by spacing, never by fills.
 */
export function ProblemLines({
  checks,
  actions,
}: {
  readonly checks: HealthChecks;
  readonly actions: Pick<HealthActions, 'reveal' | 'createCloudflareConfig'>;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const list = (items: readonly string[]): string => format.formatList(items, 'and');
  return (
    <>
      {checks.astro.kind === 'missing' && (
        <div className="packages-line" data-line="astro-missing" data-tone="problem" data-plain="health">
          <span className="packages-line-icon">
            <LineIcon tone="problem" />
          </span>
          <span className="packages-line-words">
            <HoverTip title={translate('packages.health.astroMissing')} help={translate('packages.health.astroMissingHelp')} className="packages-line-title">
              {translate('packages.health.astroMissing')}
            </HoverTip>
          </span>
        </div>
      )}
      {checks.problems.map((row) => {
        const words = problemWords(translate, row, list);
        const tone: LineTone = row.kind === 'changes-other-manager' ? 'off' : 'problem';
        return (
          <div key={row.kind} className="packages-line" data-line={row.kind} data-tone={tone} data-plain="health">
            <span className="packages-line-icon">
              <LineIcon tone={tone} />
            </span>
            <span className="packages-line-words">
              <HoverTip title={words.help === undefined ? undefined : words.text} help={words.help} className="packages-line-title">
                {words.text}
              </HoverTip>
            </span>
            {(row.kind === 'node-old' || row.kind === 'node-missing') && <NodeSteps row={row} />}
            {row.kind === 'cloudflare-config' && actions.createCloudflareConfig !== undefined && (
              <button
                type="button"
                className="site-link packages-line-action"
                data-action="create-cloudflare-config"
                onClick={() => actions.createCloudflareConfig?.(row.cfVersion)}
              >
                {translate('packages.health.createFile')}
              </button>
            )}
            {row.kind === 'package-warnings' && (
              <button type="button" className="site-link packages-line-action" onClick={actions.reveal}>
                {translate('packages.health.show')}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

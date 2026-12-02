// "Project health", the top of the Packages screen (owner's addendum): one calm line when all is fine, else short
// rows in plain words, problems first. No version arrows: "Your site runs on Astro 7.4. A newer version, 7.5, is
// available." Each row's reason or fix is a tip; a row that can be acted on has its one button. Node.js is never
// installed by Stacki: when it is too old the row shows how to update it.
import { useState } from 'react';
import { healthTone, projectHealth, type HealthRow } from '../../../shared/properties/packages/projectHealth';
import { packageManagerLabel } from '../../../shared/properties/packageManager';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { PackagesState } from '../../../shared/properties/packages/packagesContract';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { checkCircle as centralCheckCircle, warning as centralWarning, arrowUp as centralArrowUp, info as centralInfo } from '../../ui/central/centralGeometry';
import { CodeInline } from '../../ui/CodeBlock';
import InfoHint from '../../ui/InfoHint';
import Popup from '../../ui/Popup';

const CalmIcon = centralIcon(centralCheckCircle);
const ProblemIcon = centralIcon(centralWarning);
const UpdateIcon = centralIcon(centralArrowUp);
const OfferIcon = centralIcon(centralInfo);

export interface HealthActions {
  readonly updateAstro: ((version: string) => void) | undefined;
  readonly checkUpdates: () => void;
  readonly turnOnSecurity: () => void;
  readonly showUpdates: () => void;
  readonly showWarnings: () => void;
  readonly showSecurity: () => void;
}

interface RowWords {
  readonly text: string;
  readonly help: string | undefined;
  readonly action: { readonly label: string; readonly run: () => void; readonly primary: boolean } | undefined;
}

function rowWords(translate: Translator, row: HealthRow, actions: HealthActions, list: (items: readonly string[]) => string): RowWords {
  switch (row.kind) {
    case 'security':
      return {
        text: translate(row.direct > 0 ? 'packages.health.security' : 'packages.health.securityIndirect', { count: row.count }),
        help: translate('packages.health.securityHelp'),
        action: { label: translate('packages.health.show'), run: actions.showSecurity, primary: false },
      };
    case 'security-failed':
      return {
        text: translate('packages.health.securityFailed'),
        help: undefined,
        action: { label: translate('packages.retry'), run: actions.turnOnSecurity, primary: false },
      };
    case 'node-missing':
      return { text: translate('packages.health.nodeMissing'), help: translate('packages.health.nodeMissingHelp'), action: undefined };
    case 'node-old':
      return {
        text: translate('packages.health.nodeOld', {
          installed: shortVersion(row.installed),
          needed: row.lowest === undefined ? row.needs : shortVersion(row.lowest),
        }),
        help: translate('packages.health.nodeOldHelp'),
        action: undefined,
      };
    case 'astro-missing':
      return { text: translate('packages.health.astroMissing'), help: translate('packages.health.astroMissingHelp'), action: undefined };
    case 'manager-missing':
      return {
        text: translate('packages.health.managerMissing', { manager: packageManagerLabel(row.manager) }),
        help: translate('packages.health.managerMissingHelp', { manager: packageManagerLabel(row.manager) }),
        action: undefined,
      };
    case 'manager-conflict':
      return {
        text: translate('packages.health.managerConflict', { managers: list([row.manager, ...row.conflicts].map(packageManagerLabel)) }),
        help: translate('packages.health.managerConflictHelp'),
        action: undefined,
      };
    case 'manager-no-lockfile':
      return {
        text: translate('packages.health.noLockfile'),
        help: translate('packages.health.noLockfileHelp', { manager: packageManagerLabel(row.manager) }),
        action: undefined,
      };
    case 'manager-not-installed':
      return {
        text: translate('packages.health.notInstalled'),
        help: translate('packages.health.notInstalledHelp', { manager: packageManagerLabel(row.manager) }),
        action: undefined,
      };
    case 'package-warnings':
      return {
        text: translate('packages.health.warnings', { count: row.count }),
        help: translate('packages.health.warningsHelp'),
        action: { label: translate('packages.health.show'), run: actions.showWarnings, primary: false },
      };
    case 'astro-update':
      return {
        text: translate('packages.health.astroUpdate', { installed: shortVersion(row.installed), latest: shortVersion(row.latest) }),
        help: row.major ? translate('packages.majorHelp') : undefined,
        action:
          actions.updateAstro === undefined ? undefined : { label: translate('packages.update'), run: () => actions.updateAstro?.(row.latest), primary: true },
      };
    case 'updates':
      return {
        text: translate('packages.health.updates', { count: row.small + row.major }),
        help: row.major > 0 ? translate('packages.health.updatesMajor', { count: row.major }) : undefined,
        action: { label: translate('packages.health.show'), run: actions.showUpdates, primary: false },
      };
    case 'updates-failed':
      return {
        text: translate('packages.health.updatesFailed'),
        help: undefined,
        action: { label: translate('packages.retry'), run: actions.checkUpdates, primary: false },
      };
    case 'changes-other-manager':
      return {
        text: translate('packages.health.otherManager', { manager: packageManagerLabel(row.manager) }),
        help: translate('packages.health.otherManagerHelp'),
        action: undefined,
      };
    case 'updates-unchecked':
      return {
        text: translate('packages.health.updatesUnchecked'),
        help: translate('packages.health.updatesUncheckedHelp'),
        action: { label: translate('packages.health.checkUpdates'), run: actions.checkUpdates, primary: false },
      };
    case 'security-unchecked':
      return {
        text: translate('packages.health.securityUnchecked'),
        help: translate('packages.health.securityUncheckedHelp'),
        action: { label: translate('packages.health.turnOn'), run: actions.turnOnSecurity, primary: false },
      };
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}

/** How to get a newer Node.js: steps in a small window, never done by Stacki itself. */
function NodeSteps({ row }: { readonly row: Extract<HealthRow, { readonly kind: 'node-old' | 'node-missing' }> }) {
  const translate = useTranslate();
  const [anchor, setAnchor] = useState<HTMLElement | undefined>(undefined);
  const needed = row.kind === 'node-old' && row.lowest !== undefined ? shortVersion(row.lowest) : 'LTS';
  return (
    <>
      <button type="button" className="site-link" onClick={(event) => setAnchor(event.currentTarget)}>
        {translate('packages.health.howToFix')}
      </button>
      {anchor !== undefined && (
        <Popup
          mode="popover"
          anchor={anchor}
          className="packages-steps"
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

export function ProjectHealth({ state, actions, checking }: { readonly state: PackagesState; readonly actions: HealthActions; readonly checking: boolean }) {
  const translate = useTranslate();
  const format = useFormat();
  const health = projectHealth(state);
  const list = (items: readonly string[]): string => format.formatList(items, 'and');
  const checkedAt = state.online.updatesCheckedAt;
  return (
    <div className="packages-health" data-health={health.calm ?? 'attention'}>
      {health.calm !== undefined && (
        <div className="packages-calm" data-health-row="calm">
          <CalmIcon size={14} />
          <span>{translate(health.calm === 'up-to-date' ? 'packages.health.upToDate' : 'packages.health.nothingFound')}</span>
        </div>
      )}
      {health.rows.map((row) => {
        const tone = healthTone(row);
        const words = rowWords(translate, row, actions, list);
        const Icon = tone === 'problem' ? ProblemIcon : tone === 'update' ? UpdateIcon : OfferIcon;
        return (
          <div key={row.kind} className="packages-health-row" data-tone={tone} data-health-row={row.kind}>
            <Icon size={14} className="packages-health-icon" />
            <span className="packages-health-text">
              {words.text}
              {words.help !== undefined && <InfoHint text={words.help} />}
            </span>
            {(row.kind === 'node-old' || row.kind === 'node-missing') && <NodeSteps row={row} />}
            {words.action !== undefined && (
              <button
                type="button"
                className={words.action.primary ? 'primary packages-health-action' : 'site-link'}
                disabled={checking && (row.kind === 'updates-unchecked' || row.kind === 'updates-failed')}
                onClick={words.action.run}
              >
                {words.action.label}
              </button>
            )}
          </div>
        );
      })}
      {checkedAt !== undefined && (
        <span className="packages-checked" data-checked="">
          {checking
            ? translate('packages.health.checking')
            : translate('packages.health.lastChecked', { when: format.formatRelativeTime(checkedAt, Date.now()) })}
          {!checking && (
            <button type="button" className="site-link" onClick={actions.checkUpdates}>
              {translate('packages.health.checkAgain')}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

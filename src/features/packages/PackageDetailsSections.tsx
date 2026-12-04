// The first three sections of a package's details window (PackageDetailsDialog.tsx): About, Versions and Security.
// Plain words, short lines, versions in the app's mono; nothing draws a border. Every fact is read from the row the
// host sent; nothing here asks the registry.
import type { Advisory, OnlineFacts, PackageRow as Row, PackageUse } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { globe as centralGlobe, server as centralServer, wand as centralWand } from '../../ui/central/centralGeometry';
import { FileTypeIcon } from '../../ui/ElementIcons';
import { PlugIcon, TerminalIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { PackagesHelp } from './helpTopics';
import { GLOSSARY_KEYS, SEVERITY_KEYS, USE_KEYS, warningText } from './packagesText';
import { plainDescription } from './plainDescription';
import { HoverTip } from './StatusMark';

const SiteIcon = centralIcon(centralGlobe, 12);
const BuildIcon = centralIcon(centralWand, 12);
const ServerIcon = centralIcon(centralServer, 12);

/** A row's plain-words purpose: Stacki's translated glossary first, else the package's own text, stripped. */
export function purposeOf(translate: Translator, row: Row): { readonly text: string; readonly own: boolean } | undefined {
  if (row.glossary !== undefined) {
    return { text: translate(GLOSSARY_KEYS[row.glossary]), own: false };
  }
  const text = plainDescription(row.description);
  return text === undefined ? undefined : { text, own: true };
}

export type Verdict = 'not-installed' | 'up-to-date' | 'small' | 'major' | 'not-checked' | 'failed' | 'private';

const VERDICT_KEYS: Readonly<Record<Verdict, MessageKey>> = {
  'not-installed': 'packages.details.verdict.notInstalled',
  'up-to-date': 'packages.details.verdict.upToDate',
  small: 'packages.details.verdict.small',
  major: 'packages.details.verdict.major',
  'not-checked': 'packages.details.verdict.notChecked',
  failed: 'packages.details.verdict.failed',
  private: 'packages.details.verdict.private',
};

/** The one-line verdict under the versions: not installed first, then what the update check said. */
export function versionVerdict(row: Pick<Row, 'installed' | 'latest'>): Verdict {
  if (row.installed === undefined) {
    return 'not-installed';
  }
  switch (row.latest.kind) {
    case 'checked':
      switch (row.latest.update) {
        case 'small':
          return 'small';
        case 'major':
          return 'major';
        case 'none':
        case 'unknown':
          return 'up-to-date';
        default: {
          const exhaustive: never = row.latest.update;
          return exhaustive;
        }
      }
    case 'not-checked':
      return 'not-checked';
    case 'failed':
      return 'failed';
    case 'private':
      return 'private';
    default: {
      const exhaustive: never = row.latest;
      return exhaustive;
    }
  }
}

/**
 * What the package is for: Stacki's translated words first; else its README's opening paragraph, once the registry was
 * asked (richer than the one-line description, and never shown beside it); else its own description.
 */
export function AboutSection({ row, readme }: { readonly row: Row; readonly readme: string | undefined }) {
  const translate = useTranslate();
  const known = purposeOf(translate, row);
  const purpose = known !== undefined && !known.own ? known : readme !== undefined ? { text: readme, own: true } : known;
  return (
    <>
      {purpose === undefined ? (
        <span className="packages-uses">{translate('packages.details.noDescription')}</span>
      ) : (
        <HoverTip title={purpose.own ? translate('packages.ownDescription') : undefined} className="packages-details-purpose-wrap">
          <span className="packages-details-purpose" data-own={purpose.own ? 'true' : 'false'}>
            {purpose.text}
          </span>
        </HoverTip>
      )}
      <UseChips uses={row.uses} />
    </>
  );
}

export function VersionsSection({ row }: { readonly row: Row }) {
  const translate = useTranslate();
  const newest = row.latest.kind === 'checked' ? row.latest.version : undefined;
  const verdict = versionVerdict(row);
  return (
    <>
      <dl className="packages-facts">
        <dt className="packages-fact-name">{translate('packages.details.installed')}</dt>
        <dd className="packages-fact-value">
          <span className="packages-mono">{row.installed === undefined ? translate('packages.notInstalledShort') : row.installed}</span>
        </dd>
        <dt className="packages-fact-name">
          {translate('packages.fact.wanted')}
          <PackagesHelp topic="range" />
        </dt>
        <dd className="packages-fact-value">
          <span className="packages-mono">{row.wanted}</span>
        </dd>
        {newest !== undefined && (
          <>
            <dt className="packages-fact-name">
              {translate('packages.fact.newest')}
              <PackagesHelp topic="updateKinds" />
            </dt>
            <dd className="packages-fact-value" data-newer={verdict === 'small' || verdict === 'major' ? 'true' : 'false'}>
              <span className="packages-mono">{newest}</span>
            </dd>
          </>
        )}
        <dt className="packages-fact-name">
          {translate('packages.fact.kept')}
          <PackagesHelp topic="dependency" />
        </dt>
        <dd className="packages-fact-value" data-needed={row.section}>
          {row.section === 'dependencies' ? <SiteIcon size={12} /> : <BuildIcon size={12} />}
          <span>{translate(row.section === 'dependencies' ? 'packages.section.dependencies' : 'packages.section.devDependencies')}</span>
        </dd>
        {row.source !== 'registry' && (
          <>
            <dt className="packages-fact-name">{translate('packages.fact.source')}</dt>
            <dd className="packages-fact-value">
              <TipAnchor text={translate('packages.source.privateHelp')}>
                <span>{translate('packages.source.private')}</span>
              </TipAnchor>
            </dd>
          </>
        )}
      </dl>
      <span className="packages-details-verdict" data-verdict={verdict}>
        {translate(VERDICT_KEYS[verdict], { version: newest === undefined ? '' : shortVersion(newest) })}
      </span>
      {row.warnings.map((warning) => (
        <span key={warningText(translate, warning)} className="packages-flag" data-warning={warning.kind}>
          {warningText(translate, warning)}
          {(warning.kind === 'peer-missing' || warning.kind === 'peer-mismatch') && <PackagesHelp topic="peer" />}
        </span>
      ))}
    </>
  );
}

export function SecuritySection({ online, advisories }: { readonly online: OnlineFacts; readonly advisories: readonly Advisory[] }) {
  const translate = useTranslate();
  if (advisories.length > 0) {
    return (
      <>
        {advisories.map((advisory) => (
          <TipAnchor key={`${advisory.id}:${advisory.version}`} text={translate('packages.advisoryHelp', { range: advisory.range })}>
            <span className="packages-flag" data-advisory={advisory.severity}>
              {translate('packages.advisory', { severity: translate(SEVERITY_KEYS[advisory.severity]), title: advisory.title })}
            </span>
          </TipAnchor>
        ))}
      </>
    );
  }
  const status = securityStatus(online);
  return (
    <HoverTip title={translate('packages.health.securityHelp')} className="packages-details-status-wrap">
      <span className="packages-details-status" data-security={status}>
        {translate(SECURITY_KEYS[status])}
      </span>
    </HoverTip>
  );
}

type SecurityStatus = 'off' | 'clear' | 'not-checked';

const SECURITY_KEYS: Readonly<Record<SecurityStatus, MessageKey>> = {
  off: 'packages.health.securityUnchecked',
  clear: 'packages.check.securityNone',
  'not-checked': 'packages.check.securityNotChecked',
};

/** The security check's state for a package with no findings: off, ran clean, or on but not (yet) run. */
function securityStatus(online: Pick<OnlineFacts, 'security' | 'securityCheckedAt' | 'securityFailed'>): SecurityStatus {
  if (online.security !== 'allowed') {
    return 'off';
  }
  if (online.securityFailed) {
    return 'not-checked';
  }
  return online.securityCheckedAt === undefined ? 'not-checked' : 'clear';
}

/** What the package is found doing, as small chips with the matching icon; "No direct use found" when nothing. */
function UseChips({ uses }: { readonly uses: Row['uses'] }) {
  const translate = useTranslate();
  if (uses.length === 0) {
    return <span className="packages-uses">{translate('packages.noUse')}</span>;
  }
  return (
    <div className="packages-chips" data-uses="">
      {uses.map((use) => (
        <span key={use} className="packages-use-chip" data-use={use}>
          <UseIcon use={use} />
          <span className="packages-chip-name">{translate(USE_KEYS[use])}</span>
        </span>
      ))}
    </div>
  );
}

function UseIcon({ use }: { readonly use: PackageUse }) {
  switch (use) {
    case 'astro':
      return <FileTypeIcon name="page.astro" size={12} />;
    case 'integration':
      return <PlugIcon size={12} />;
    case 'adapter':
      return <ServerIcon size={12} />;
    case 'config':
      return <FileTypeIcon name="astro.config.mjs" size={12} />;
    case 'code':
      return <FileTypeIcon name="code.ts" size={12} />;
    case 'styles':
      return <FileTypeIcon name="styles.css" size={12} />;
    case 'scripts':
      return <TerminalIcon size={12} />;
    default: {
      const exhaustive: never = use;
      return exhaustive;
    }
  }
}

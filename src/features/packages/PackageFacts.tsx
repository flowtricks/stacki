// A package's facts in its details window (owner, 2026-12-03: "it needs a nicer design"): one surface, no stacked
// cards. The package's purpose is the lead line under the title; then ONE aligned two-column list, labels muted in a
// single label column, values regular, versions in the code font and everything else in the interface font, grouped
// by spacing: what is installed and what may come (Version as "6.0.3 → 7.0.2" with a Major chip, Range, Used by), how
// safe it is (Security), and what the registry says (License, Size, Weekly downloads). Only Range and the Major chip
// carry a "?": those are the two a designer cannot read without one. The links are a row of small buttons at the end;
// a major update's note is a calm callout beside the Update button (MajorCallout).
import type { ReactNode } from 'react';
import type { Advisory, OnlineFacts, PackageDetails, PackageRow as Row } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import { assert } from '../../../shared/core/assert';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { external as centralExternal, warning as centralWarning } from '../../ui/central/centralGeometry';
import { Skeleton } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { PackagesHelp, plain } from './helpTopics';
import { purposeOf } from './PackageDetailsSections';
import { SEVERITY_KEYS, warningText } from './packagesText';

const ExternalIcon = centralIcon(centralExternal, 12);
const WarningIcon = centralIcon(centralWarning, 12);

/** What the registry says about the package, asked once when the window opens and the person allowed it. */
export type RegistryFacts =
  { readonly kind: 'off' } | { readonly kind: 'loading' } | { readonly kind: 'failed' } | { readonly kind: 'ready'; readonly details: PackageDetails };

/** Where a repository lists what changed in each version: its releases page, for a GitHub repository only. */
export function changesPage(repository: string | undefined): string | undefined {
  if (repository === undefined) {
    return undefined;
  }
  return /^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(repository) ? `${repository}/releases` : undefined;
}

function Fact({
  id,
  label,
  help,
  group,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly help?: ReactNode;
  readonly group?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className="packages-fact" data-fact={id} data-group-start={group === true ? 'true' : undefined}>
      <dt className="packages-fact-label">{label}</dt>
      <dd className="packages-fact-value">
        {children}
        {help}
      </dd>
    </div>
  );
}

/** The lead line: Stacki's translated words, else the README's opening paragraph, else the package's own words. */
export function PackageLead({ row, readme }: { readonly row: Row; readonly readme: string | undefined }) {
  const translate = useTranslate();
  const known = purposeOf(translate, row);
  const lead = known !== undefined && !known.own ? known : readme !== undefined ? { text: readme, own: true } : known;
  if (lead === undefined) {
    return (
      <p className="packages-details-lead" data-lead="none">
        {translate('packages.details.noDescription')}
      </p>
    );
  }
  return (
    <TipAnchor text={lead.own ? translate('packages.ownDescription') : undefined}>
      <p className="packages-details-lead packages-details-purpose" data-lead={lead.own ? 'own' : 'stacki'}>
        {lead.text}
      </p>
    </TipAnchor>
  );
}

export function PackageFacts({
  row,
  facts,
  online,
  advisories,
}: {
  readonly row: Row;
  readonly facts: RegistryFacts;
  readonly online: OnlineFacts;
  readonly advisories: readonly Advisory[];
}) {
  const translate = useTranslate();
  const format = useFormat();
  const newest = row.latest.kind === 'checked' && (row.latest.update === 'small' || row.latest.update === 'major') ? row.latest.version : undefined;
  const major = row.latest.kind === 'checked' && row.latest.update === 'major';
  const details = facts.kind === 'ready' ? facts.details : undefined;
  const security =
    advisories.length > 0
      ? translate('packages.summary.security', { count: advisories.length })
      : online.security !== 'allowed'
        ? translate('packages.health.securityUnchecked')
        : online.securityCheckedAt === undefined || online.securityFailed
          ? translate('packages.check.securityNotChecked')
          : translate('packages.check.securityNone');
  assert(security.length > 0, 'PackageFacts: the security row always says something');
  return (
    <>
      <dl className="packages-fact-list" data-facts="">
        <Fact id="version" label={translate('packages.details.fact.version')}>
          {row.installed === undefined ? (
            <span>{translate('packages.notInstalledShort')}</span>
          ) : (
            <span className="packages-mono" dir="ltr">
              {row.installed}
            </span>
          )}
          {newest !== undefined && (
            <>
              <span className="packages-fact-arrow" aria-hidden="true">
                →
              </span>
              <span className="packages-mono packages-fact-newest" data-newer="true" dir="ltr">
                {newest}
              </span>
            </>
          )}
          {major && (
            <span className="packages-fact-chip" data-chip="major">
              {translate('packages.details.chip.major')}
              <PackagesHelp topic="updateKinds" />
            </span>
          )}
        </Fact>
        <Fact id="range" label={translate('packages.details.fact.range')} help={<PackagesHelp topic="range" />}>
          <span className="packages-mono" dir="ltr">
            {row.wanted}
          </span>
        </Fact>
        <Fact id="used-by" label={translate('packages.details.fact.usedBy')}>
          <span data-needed={row.section}>
            {translate(row.section === 'dependencies' ? 'packages.section.dependencies' : 'packages.section.devDependencies')}
          </span>
          {row.uses.length === 0 && <span className="packages-fact-helper">{translate('packages.details.notImported')}</span>}
        </Fact>
        {row.source !== 'registry' && (
          <Fact id="source" label={translate('packages.fact.source')}>
            <span>{translate('packages.source.private')}</span>
          </Fact>
        )}
        <Fact id="security" label={translate('packages.details.security')} group>
          <span data-security={advisories.length > 0 ? 'issues' : 'none'}>{security}</span>
        </Fact>
        {facts.kind === 'loading' && (
          <div className="packages-fact" data-fact="loading" data-group-start="true" aria-busy="true">
            <dt className="packages-fact-label">
              <Skeleton width="70%" height="10px" />
            </dt>
            <dd className="packages-fact-value">
              <Skeleton width="40%" height="10px" />
            </dd>
          </div>
        )}
        {details !== undefined && (
          <>
            <Fact id="license" label={translate('packages.add.license')} group>
              <span>{details.license ?? translate('packages.add.unknown')}</span>
            </Fact>
            {details.unpackedBytes !== undefined && (
              <Fact id="size" label={translate('packages.add.size')}>
                <span>{format.formatBytes(details.unpackedBytes)}</span>
              </Fact>
            )}
            {details.downloadsWeekly !== undefined && (
              <Fact id="downloads" label={translate('packages.details.fact.downloads')}>
                <span>{format.formatNumber(details.downloadsWeekly, { notation: 'compact' })}</span>
              </Fact>
            )}
          </>
        )}
      </dl>
      {(row.warnings.length > 0 || advisories.length > 0) && (
        <div className="packages-details-flags">
          {advisories.map((advisory) => (
            <TipAnchor key={`${advisory.id}:${advisory.version}`} text={translate('packages.advisoryHelp', { range: advisory.range })}>
              <span className="packages-flag" data-advisory={advisory.severity}>
                {translate('packages.advisory', { severity: translate(SEVERITY_KEYS[advisory.severity]), title: advisory.title })}
              </span>
            </TipAnchor>
          ))}
          {row.warnings.map((warning) => (
            <span key={warningText(translate, warning)} className="packages-flag" data-warning={warning.kind}>
              {warningText(translate, warning)}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

/** The links, as a row of small secondary buttons with icons: Website, Source, npm. */
export function PackageLinks({ details, page }: { readonly details: PackageDetails | undefined; readonly page: string | undefined }) {
  const translate = useTranslate();
  const links: { readonly key: string; readonly label: string; readonly href: string }[] = [];
  if (details?.homepage !== undefined) {
    links.push({ key: 'homepage', label: translate('packages.details.homepage'), href: details.homepage });
  }
  if (details?.repository !== undefined) {
    links.push({ key: 'repository', label: translate('packages.details.link.source'), href: details.repository });
  }
  if (page !== undefined) {
    links.push({ key: 'npm', label: 'npm', href: page });
  }
  if (links.length === 0) {
    return undefined;
  }
  return (
    <div className="packages-details-links" data-links="">
      {links.map((link) => (
        <a key={link.key} className="packages-link-button" href={link.href} target="_blank" rel="noreferrer" data-link={link.key} {...plain('link')}>
          <ExternalIcon size={12} />
          {link.label}
        </a>
      ))}
    </div>
  );
}

/** A major update's note, beside Update: an amber icon, one line, and where to read what changed when known. */
export function MajorCallout({ version, changes }: { readonly version: string; readonly changes: string | undefined }) {
  const translate = useTranslate();
  return (
    <div className="packages-major-callout" data-callout="major" role="note">
      <WarningIcon size={12} />
      <span className="packages-major-callout-text">{translate('packages.details.majorNote', { version: shortVersion(version) })}</span>
      {changes !== undefined && (
        <a className="packages-major-callout-link" href={changes} target="_blank" rel="noreferrer" data-link="changes" {...plain('link')}>
          {translate('packages.details.seeChanges')}
        </a>
      )}
    </div>
  );
}

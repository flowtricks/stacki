// A package's details, in a window of their own (owner, 2026-12-02: "this needs big improvement. maybe it should open
// a popup with all these details. upgrade and delete buttons need icons and should be sticky"). Clicking a row, or
// Enter or Space on it, opens it; Escape or the close icon closes it and focus goes back to the row (Popup.tsx: a
// native modal dialog, so focus stays inside while it is open). Three parts:
// - Head: the logo tile, the name, the installed version and the row's own status marks, and close.
// - Body, which scrolls (stable gutter, fills only): About (plain-words purpose, what it is used for), Versions (what
//   is installed, what package.json asks for, the newest, and a one-line verdict), Security (the check's state and
//   any findings, with the package's own warnings), Where it's used (tabs by kind of file; UsedInFiles.tsx) and Parts
//   you use (PackageParts.tsx). About also carries what the registry says once the person allowed asking it: the
//   README's opening paragraph, license, size, weekly downloads and links (Website, Source code, Open on npm). Each
//   section heading has its "?" (helpTopics.ts).
// - Foot, always in view while the body scrolls: Remove (its tooltip says when the package is still used in the
//   project's files) and Update to X, with their icons. Both go
//   through "Review changes" (PackageChangeReview.tsx) exactly as before: one undo step each. When a change is not
//   possible (only looking, another change running, Studio) the buttons stay, disabled, and say why in a tooltip.
// Opening a file closes the window first, so the code window it opens is not under it.
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Advisory, OnlineFacts, PackageDetails, PackageRow as Row } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { CodeReveal } from '../../lib/codeReveal';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowUp as centralArrowUp,
  braces as centralBraces,
  close as centralClose,
  external as centralExternal,
  history as centralHistory,
  info as centralInfo,
  mapPin as centralMapPin,
  shieldSearch as centralShield,
  trashCanSimple as centralTrash,
} from '../../ui/central/centralGeometry';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';
import { helped, PackagesHelp, plain, type HelpTopic } from './helpTopics';
import type { RowMark } from './packageMarks';
import { PackageLogo } from './PackageLogo';
import { PackageParts } from './PackageParts';
import { AboutSection, SecuritySection, VersionsSection } from './PackageDetailsSections';
import { RowMarks } from './RowMarks';
import { UsedInFiles } from './UsedInFiles';

const UpdateIcon = centralIcon(centralArrowUp, 12);
const RemoveIcon = centralIcon(centralTrash, 12);
const CloseIcon = centralIcon(centralClose, 16);
const ExternalIcon = centralIcon(centralExternal, 12);
const AboutIcon = centralIcon(centralInfo, 12);
const VersionsIcon = centralIcon(centralHistory, 12);
const SecurityIcon = centralIcon(centralShield, 12);
const UsedInIcon = centralIcon(centralMapPin, 12);
const PartsIcon = centralIcon(centralBraces, 12);

export interface DetailsActions {
  readonly update: (row: Row, version: string) => void;
  readonly remove: (row: Row) => void;
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
  /** Why packages cannot be changed right now, for the disabled buttons' tooltip; undefined when they can. */
  readonly blocked: string | undefined;
}

/** The newer version Update moves to; undefined when there is none or updates were not checked. */
export function updateTarget(row: Row): string | undefined {
  if (row.latest.kind !== 'checked') {
    return undefined;
  }
  return row.latest.update === 'small' || row.latest.update === 'major' ? row.latest.version : undefined;
}

/** Why Update is off, when it is: changes blocked, no newer version, or not checked. Undefined: it can run. */
export function updateBlock(translate: Translator, row: Row, blocked: string | undefined): string | undefined {
  if (blocked !== undefined) {
    return blocked;
  }
  switch (row.latest.kind) {
    case 'checked':
      return updateTarget(row) === undefined ? translate('packages.details.updateNone') : undefined;
    case 'not-checked':
    case 'failed':
      return translate('packages.details.updateUnchecked');
    case 'private':
      return translate('packages.details.updatePrivate');
    default: {
      const exhaustive: never = row.latest;
      return exhaustive;
    }
  }
}

/** The public registry's page for a package that comes from it; undefined for one that does not. */
export function registryPage(row: Pick<Row, 'name' | 'source'>): string | undefined {
  return row.source === 'registry' ? `https://www.npmjs.com/package/${row.name}` : undefined;
}

function Section({
  id,
  icon,
  title,
  help,
  children,
}: {
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly help: HelpTopic | undefined;
  readonly children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="packages-details-section" data-details-section={id} aria-labelledby={headingId}>
      <h3 className="packages-details-heading" id={headingId}>
        <span className="packages-details-heading-icon">{icon}</span>
        {title}
        {help !== undefined && <PackagesHelp topic={help} />}
      </h3>
      {children}
    </section>
  );
}

/** What the registry says about the package, asked once when the window opens and the person allowed it. */
type RegistryFacts =
  { readonly kind: 'off' } | { readonly kind: 'loading' } | { readonly kind: 'failed' } | { readonly kind: 'ready'; readonly details: PackageDetails };

function useRegistryFacts(host: Pick<PackagesHost, 'details'>, row: Pick<Row, 'name' | 'source'>, consent: { readonly allowed: boolean }): RegistryFacts {
  const asks = consent.allowed && row.source === 'registry';
  const [facts, setFacts] = useState<RegistryFacts>(asks ? { kind: 'loading' } : { kind: 'off' });
  useEffect(() => {
    if (!asks) {
      setFacts({ kind: 'off' });
      return undefined;
    }
    let current = true;
    setFacts({ kind: 'loading' });
    host.details(row.name).then(
      (result) => current && setFacts(result.ok ? { kind: 'ready', details: result.value } : { kind: 'failed' }),
      () => current && setFacts({ kind: 'failed' }),
    );
    return () => {
      current = false;
    };
  }, [host, row.name, asks]);
  return facts;
}

/** The registry's facts: the README's opening paragraph, license, size and links; skeleton rows while they come. */
function RegistrySection({ facts, page }: { readonly facts: RegistryFacts; readonly page: string | undefined }) {
  const translate = useTranslate();
  const format = useFormat();
  if (facts.kind === 'loading') {
    return (
      <div aria-busy="true" className="packages-details-loading">
        <SkeletonRows count={3} row={(width) => <Skeleton width={`${width}%`} height="12px" />} />
      </div>
    );
  }
  const details = facts.kind === 'ready' ? facts.details : undefined;
  const links: { readonly key: string; readonly label: string; readonly href: string }[] = [];
  if (details?.homepage !== undefined) {
    links.push({ key: 'homepage', label: translate('packages.details.homepage'), href: details.homepage });
  }
  if (details?.repository !== undefined) {
    links.push({ key: 'repository', label: translate('packages.details.repository'), href: details.repository });
  }
  if (page !== undefined) {
    links.push({ key: 'npm', label: translate('packages.details.openNpm'), href: page });
  }
  return (
    <>
      {details !== undefined && (
        <dl className="packages-facts">
          <dt className="packages-fact-name">{translate('packages.add.license')}</dt>
          <dd className="packages-fact-value">{details.license ?? translate('packages.add.unknown')}</dd>
          {details.unpackedBytes !== undefined && (
            <>
              <dt className="packages-fact-name">{translate('packages.add.size')}</dt>
              <dd className="packages-fact-value">{format.formatBytes(details.unpackedBytes)}</dd>
            </>
          )}
          {details.downloadsWeekly !== undefined && (
            <>
              <dt className="packages-fact-name">
                {translate('packages.add.weekly')}
                <PackagesHelp topic="downloads" />
              </dt>
              <dd className="packages-fact-value">{format.formatNumber(details.downloadsWeekly)}</dd>
            </>
          )}
        </dl>
      )}
      {links.length > 0 && (
        <div className="packages-details-links" data-links="">
          {links.map((link) => (
            <a key={link.key} className="packages-details-link" href={link.href} target="_blank" rel="noreferrer" data-link={link.key} {...plain('link')}>
              <ExternalIcon size={12} />
              {link.label}
            </a>
          ))}
        </div>
      )}
    </>
  );
}

export function PackageDetailsDialog({
  host,
  row,
  marks,
  online,
  actions,
  onClose,
}: {
  readonly host: Pick<PackagesHost, 'details'>;
  readonly row: Row;
  readonly marks: readonly RowMark[];
  readonly online: OnlineFacts;
  readonly actions: DetailsActions;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const titleId = useId();
  const own: readonly Advisory[] = online.advisories.filter((advisory) => advisory.package === row.name);
  const target = updateTarget(row);
  const updateOff = updateBlock(translate, row, actions.blocked);
  const page = registryPage(row);
  const fileCount = row.useFiles.length + row.useFilesMore;
  const facts = useRegistryFacts(host, row, { allowed: online.updates === 'allowed' });
  // Remove stays possible while the package is still imported, but says so first: the build would break and be put back.
  const removeTip = actions.blocked ?? (fileCount > 0 ? translate('packages.details.removeUsed', { count: fileCount }) : undefined);
  return (
    <Popup className="modal packages-details-dialog" role="dialog" labelledBy={titleId} onClose={onClose}>
      {({ close, finish }) => {
        const openFile = actions.openFile;
        // The code window opens under nothing: this window leaves first, then the file opens at its place.
        const open =
          openFile === undefined
            ? undefined
            : (path: string, at: CodeReveal | undefined) =>
                finish(() => {
                  onClose();
                  openFile(path, at);
                });
        return (
          <>
            <div className="packages-details-head" data-package={row.name}>
              <PackageLogo name={row.name} />
              <h2 className="packages-details-name" id={titleId}>
                {row.name}
              </h2>
              <span className="packages-details-version">
                {row.installed === undefined ? translate('packages.notInstalledShort') : shortVersion(row.installed)}
              </span>
              <RowMarks marks={marks} />
              {/* No tooltip: the window opens with focus here, and a tip shown at once would cover the head. */}
              <button
                type="button"
                className="ghost packages-details-close"
                aria-label={translate('packages.details.close')}
                {...plain('close')}
                onClick={close}
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="packages-details-body" data-details-body="">
              <Section id="about" icon={<AboutIcon size={12} />} title={translate('packages.details.about')} help={row.integration ? 'integration' : 'package'}>
                <AboutSection row={row} readme={facts.kind === 'ready' ? facts.details.readme : undefined} />
                <RegistrySection facts={facts} page={page} />
              </Section>
              <Section id="versions" icon={<VersionsIcon size={12} />} title={translate('packages.details.versions')} help="lockfile">
                <VersionsSection row={row} />
              </Section>
              <Section id="security" icon={<SecurityIcon size={12} />} title={translate('packages.details.security')} help="security">
                <SecuritySection online={online} advisories={own} />
              </Section>
              <Section
                id="used-in"
                icon={<UsedInIcon size={12} />}
                title={fileCount === 0 ? translate('packages.details.usedIn') : translate('packages.details.usedInCount', { count: fileCount })}
                help="usedIn"
              >
                <UsedInFiles files={row.useFiles} more={row.useFilesMore} open={open} />
              </Section>
              {row.parts.length > 0 && (
                <Section id="parts" icon={<PartsIcon size={12} />} title={translate('packages.parts.title')} help={undefined}>
                  <PackageParts parts={row.parts} open={open} />
                </Section>
              )}
            </div>
            <div className="modal-footer packages-details-foot" data-details-foot="">
              <span className="packages-details-foot-gap" />
              <TipAnchor text={removeTip}>
                <button
                  type="button"
                  className="packages-details-remove"
                  data-action="remove"
                  data-still-used={fileCount > 0 ? 'true' : 'false'}
                  {...helped('usedIn')}
                  disabled={actions.blocked !== undefined}
                  onClick={() =>
                    finish(() => {
                      onClose();
                      actions.remove(row);
                    })
                  }
                >
                  <RemoveIcon size={12} />
                  {translate('packages.remove')}
                </button>
              </TipAnchor>
              <TipAnchor text={updateOff}>
                <button
                  type="button"
                  className="primary packages-details-update"
                  data-action="update"
                  {...helped('updateRisk')}
                  disabled={updateOff !== undefined || target === undefined}
                  onClick={() => {
                    if (target !== undefined) {
                      finish(() => {
                        onClose();
                        actions.update(row, target);
                      });
                    }
                  }}
                >
                  <UpdateIcon size={12} />
                  {target === undefined ? translate('packages.update') : translate('packages.updateTo', { version: shortVersion(target) })}
                </button>
              </TipAnchor>
            </div>
          </>
        );
      }}
    </Popup>
  );
}

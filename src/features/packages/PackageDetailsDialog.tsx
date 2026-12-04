// A package's details, in a window of their own (owner, 2026-12-02: "this needs big improvement. maybe it should open
// a popup with all these details. upgrade and delete buttons need icons and should be sticky"). Clicking a row, or
// Enter or Space on it, opens it; Escape or the close icon closes it and focus goes back to the row (Popup.tsx: a
// native modal dialog, so focus stays inside while it is open). Three parts:
// - Head: the logo tile, the name, the installed version and the row's own status marks, and close.
// - Body, which scrolls (stable gutter), on ONE surface (owner, 2026-12-03: no stacked cards): the purpose as the lead
//   line, the facts as one aligned list (PackageFacts.tsx), then Where it's used (tabs by kind of file; UsedInFiles.tsx)
//   and Parts you use (PackageParts.tsx) under plain headings, and the links as a row of small buttons.
// - Foot, always in view while the body scrolls: a major update's calm callout (with "See what changed" when the
//   releases page is known), then Remove (its tooltip says when the package is still used) and Update to X. Both go
//   through "Review changes" (PackageChangeReview.tsx): one undo step each. When a change is not possible (only
//   looking, another change running) the buttons stay, disabled, and say why in a tooltip.
// Opening a file closes the window first, so the code window it opens is not under it.
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Advisory, OnlineFacts, PackageRow as Row } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { CodeReveal } from '../../lib/codeReveal';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { PackagesHost } from '../../lib/packagesHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowUp as centralArrowUp,
  braces as centralBraces,
  close as centralClose,
  mapPin as centralMapPin,
  trashCanSimple as centralTrash,
} from '../../ui/central/centralGeometry';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';
import { helped, PackagesHelp, plain, type HelpTopic } from './helpTopics';
import type { RowMark } from './packageMarks';
import { PackageLogo } from './PackageLogo';
import { PackageParts } from './PackageParts';
import { changesPage, MajorCallout, PackageFacts, PackageLead, PackageLinks, type RegistryFacts } from './PackageFacts';
import { RowMarks } from './RowMarks';
import { UsedInFiles } from './UsedInFiles';

const UpdateIcon = centralIcon(centralArrowUp, 12);
const RemoveIcon = centralIcon(centralTrash, 12);
const CloseIcon = centralIcon(centralClose, 16);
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
  const details = facts.kind === 'ready' ? facts.details : undefined;
  const major = row.latest.kind === 'checked' && row.latest.update === 'major';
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
              <PackageLead row={row} readme={details?.readme} />
              <PackageFacts row={row} facts={facts} online={online} advisories={own} />
              <Section
                id="used-in"
                icon={<UsedInIcon size={12} />}
                title={fileCount === 0 ? translate('packages.details.usedIn') : translate('packages.details.usedInCount', { count: fileCount })}
                help={undefined}
              >
                <UsedInFiles files={row.useFiles} more={row.useFilesMore} open={open} />
              </Section>
              {row.parts.length > 0 && (
                <Section id="parts" icon={<PartsIcon size={12} />} title={translate('packages.parts.title')} help={undefined}>
                  <PackageParts parts={row.parts} open={open} />
                </Section>
              )}
              <PackageLinks details={details} page={page} />
            </div>
            <div className="modal-footer packages-details-foot" data-details-foot="">
              {major && target !== undefined ? (
                <MajorCallout version={target} changes={changesPage(details?.repository)} />
              ) : (
                <span className="packages-details-foot-gap" />
              )}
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

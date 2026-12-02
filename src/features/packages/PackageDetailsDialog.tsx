// A package's details, in a window of their own (owner, 2026-12-02: "this needs big improvement. maybe it should open
// a popup with all these details. upgrade and delete buttons need icons and should be sticky"). Clicking a row, or
// Enter or Space on it, opens it; Escape or the close icon closes it and focus goes back to the row (Popup.tsx: a
// native modal dialog, so focus stays inside while it is open). Three parts:
// - Head: the logo tile, the name, the installed version and the row's own status marks, and close.
// - Body, which scrolls (stable gutter, fills only): About (plain-words purpose, what it is used for), Versions (what
//   is installed, what package.json asks for, the newest, and a one-line verdict), Security (the check's state and
//   any findings, with the package's own warnings), Where it's used (tabs by kind of file; UsedInFiles.tsx) and Parts
//   you use (PackageParts.tsx).
// - Foot, always in view while the body scrolls: Open on npm, then Remove and Update to X with their icons. Both go
//   through "Review changes" (PackageChangeReview.tsx) exactly as before: one undo step each. When a change is not
//   possible (only looking, another change running, Studio) the buttons stay, disabled, and say why in a tooltip.
// Opening a file closes the window first, so the code window it opens is not under it.
import { useId, type ReactNode } from 'react';
import type { Advisory, OnlineFacts, PackageRow as Row } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { CodeReveal } from '../../lib/codeReveal';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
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

function Section({ id, icon, title, children }: { readonly id: string; readonly icon: ReactNode; readonly title: string; readonly children: ReactNode }) {
  const headingId = useId();
  return (
    <section className="packages-details-section" data-details-section={id} aria-labelledby={headingId}>
      <h3 className="packages-details-heading" id={headingId}>
        <span className="packages-details-heading-icon">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export function PackageDetailsDialog({
  row,
  marks,
  online,
  actions,
  onClose,
}: {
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
              <button type="button" className="ghost packages-details-close" aria-label={translate('packages.details.close')} onClick={close}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="packages-details-body" data-details-body="">
              <Section id="about" icon={<AboutIcon size={12} />} title={translate('packages.details.about')}>
                <AboutSection row={row} />
              </Section>
              <Section id="versions" icon={<VersionsIcon size={12} />} title={translate('packages.details.versions')}>
                <VersionsSection row={row} />
              </Section>
              <Section id="security" icon={<SecurityIcon size={12} />} title={translate('packages.details.security')}>
                <SecuritySection online={online} advisories={own} />
              </Section>
              <Section
                id="used-in"
                icon={<UsedInIcon size={12} />}
                title={fileCount === 0 ? translate('packages.details.usedIn') : translate('packages.details.usedInCount', { count: fileCount })}
              >
                <UsedInFiles files={row.useFiles} more={row.useFilesMore} open={open} />
              </Section>
              {row.parts.length > 0 && (
                <Section id="parts" icon={<PartsIcon size={12} />} title={translate('packages.parts.title')}>
                  <PackageParts parts={row.parts} open={open} />
                </Section>
              )}
            </div>
            <div className="modal-footer packages-details-foot" data-details-foot="">
              {page !== undefined && (
                <a className="packages-details-link" href={page} target="_blank" rel="noreferrer" data-registry-link="">
                  <ExternalIcon size={12} />
                  {translate('packages.details.openNpm')}
                </a>
              )}
              <span className="packages-details-foot-gap" />
              <TipAnchor text={actions.blocked}>
                <button
                  type="button"
                  className="packages-details-remove"
                  data-action="remove"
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

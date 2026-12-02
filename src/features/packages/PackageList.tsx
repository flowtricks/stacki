// The project's packages, grouped as "Runs your website", "Helps build it" and "Not recognized" (plan 4.1). A row
// says what the package is in plain words, the version installed, whether a newer one is out (Small or Major
// update) and what it is found doing; opened, it shows what package.json asks for, where it is used, its warnings
// and, when the person may change packages, Update and Remove. "No direct use found" is never "unused".
import { useState } from 'react';
import type { PackageGroup } from '../../../shared/properties/packages/packageGlossary';
import type { Advisory, PackageRow as Row, PackagesState } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { chevronDown as centralChevronDown, chevronRight as centralChevronRight, warning as centralWarning } from '../../ui/central/centralGeometry';
import { CodeInline } from '../../ui/CodeBlock';
import InfoHint from '../../ui/InfoHint';
import { FILTER_KEYS, GLOSSARY_KEYS, SEVERITY_KEYS, USE_KEYS, warningText } from './packagesText';

const OpenIcon = centralIcon(centralChevronDown);
const ClosedIcon = centralIcon(centralChevronRight);
const WarnIcon = centralIcon(centralWarning);

export type ListFilter = 'all' | 'updates' | 'warnings' | 'security';

const GROUPS: readonly PackageGroup[] = ['site', 'build', 'unknown'];
const GROUP_KEYS = {
  site: { label: 'packages.group.site', help: 'packages.group.siteHelp' },
  build: { label: 'packages.group.build', help: 'packages.group.buildHelp' },
  unknown: { label: 'packages.group.unknown', help: 'packages.group.unknownHelp' },
} as const;

export interface RowActions {
  readonly update: ((row: Row, version: string) => void) | undefined;
  readonly remove: ((row: Row) => void) | undefined;
  readonly openFile: ((file: string) => void) | undefined;
}

function descriptionOf(translate: Translator, row: Row): { readonly text: string; readonly own: boolean } | undefined {
  if (row.glossary !== undefined) {
    return { text: translate(GLOSSARY_KEYS[row.glossary]), own: false };
  }
  return row.description === undefined ? undefined : { text: row.description, own: true };
}

function matches(row: Row, filter: ListFilter, advisories: readonly Advisory[]): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'updates':
      return row.latest.kind === 'checked' && (row.latest.update === 'small' || row.latest.update === 'major');
    case 'warnings':
      return row.warnings.some((warning) => warning.kind !== 'not-installed');
    case 'security':
      return advisories.some((advisory) => advisory.package === row.name);
    default: {
      const exhaustive: never = filter;
      return exhaustive;
    }
  }
}

function UpdateTag({ row }: { readonly row: Row }) {
  const translate = useTranslate();
  if (row.latest.kind !== 'checked' || (row.latest.update !== 'small' && row.latest.update !== 'major')) {
    return undefined;
  }
  const major = row.latest.update === 'major';
  return (
    <span className={major ? 'packages-tag packages-tag-major' : 'packages-tag'} data-update={row.latest.update}>
      {translate(major ? 'packages.tag.major' : 'packages.tag.small')}
      <InfoHint text={major ? translate('packages.majorHelp') : translate('packages.tag.smallHelp', { version: row.latest.version })} />
    </span>
  );
}

function PackageLine({
  row,
  advisories,
  actions,
  look,
}: {
  readonly row: Row;
  readonly advisories: readonly Advisory[];
  readonly actions: RowActions;
  readonly look: boolean;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const description = descriptionOf(translate, row);
  const warned = row.warnings.some((warning) => warning.kind !== 'not-installed') || advisories.length > 0;
  const uses = row.uses.map((use) => translate(USE_KEYS[use]));
  const latest = row.latest.kind === 'checked' ? row.latest.version : undefined;
  const canUpdate = latest !== undefined && row.latest.kind === 'checked' && (row.latest.update === 'small' || row.latest.update === 'major');
  return (
    <div className="ui-row packages-row" data-package={row.name} data-open={open ? 'true' : 'false'}>
      <button type="button" className="ui-row-trigger packages-row-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <OpenIcon size={12} /> : <ClosedIcon size={12} />}
        <span className="packages-name">{row.name}</span>
        <span className="packages-version">{row.installed === undefined ? translate('packages.notInstalledShort') : shortVersion(row.installed)}</span>
        {warned && <WarnIcon size={12} className="packages-warn-icon" />}
        <UpdateTag row={row} />
      </button>
      {description !== undefined && (
        <span className="packages-description">
          {description.text}
          {description.own && <InfoHint text={translate('packages.ownDescription')} />}
        </span>
      )}
      <span className="packages-uses">
        {uses.length > 0 ? translate('packages.usedFor', { uses: format.formatList(uses, 'and') }) : translate('packages.noUse')}
        {uses.length === 0 && <InfoHint text={translate('packages.noUseHelp')} />}
      </span>
      {open && (
        <div className="packages-detail" data-detail="">
          <div className="packages-facts">
            <span className="packages-fact-name">{translate('packages.fact.wanted')}</span>
            <CodeInline text={row.wanted} />
            <span className="packages-fact-name">{translate('packages.fact.kept')}</span>
            <span>{translate(row.section === 'dependencies' ? 'packages.section.dependencies' : 'packages.section.devDependencies')}</span>
            {latest !== undefined && (
              <>
                <span className="packages-fact-name">{translate('packages.fact.newest')}</span>
                <span>{latest}</span>
              </>
            )}
            {row.source !== 'registry' && (
              <>
                <span className="packages-fact-name">{translate('packages.fact.source')}</span>
                <span>
                  {translate('packages.source.private')}
                  <InfoHint text={translate('packages.source.privateHelp')} />
                </span>
              </>
            )}
          </div>
          {row.useFiles.length > 0 && (
            <div className="packages-files">
              {row.useFiles.map((file) =>
                actions.openFile === undefined ? (
                  <CodeInline key={file} text={file} className="site-tag" />
                ) : (
                  <button key={file} type="button" className="packages-file" onClick={() => actions.openFile?.(file)}>
                    <CodeInline text={file} />
                  </button>
                ),
              )}
              {row.useFilesMore > 0 && <span className="seo-muted">{translate('packages.moreFiles', { count: row.useFilesMore })}</span>}
            </div>
          )}
          {row.warnings.map((warning) => (
            <span key={warningText(translate, warning)} className="packages-warning" data-warning={warning.kind}>
              {warningText(translate, warning)}
            </span>
          ))}
          {advisories.map((advisory) => (
            <span key={`${advisory.id}:${advisory.version}`} className="packages-warning" data-advisory={advisory.severity}>
              {translate('packages.advisory', { severity: translate(SEVERITY_KEYS[advisory.severity]), title: advisory.title })}
              <InfoHint text={translate('packages.advisoryHelp', { range: advisory.range })} />
            </span>
          ))}
          {!look && (
            <div className="packages-actions">
              {canUpdate && actions.update !== undefined && (
                <button type="button" className="primary" onClick={() => actions.update?.(row, latest)}>
                  {translate('packages.updateTo', { version: shortVersion(latest) })}
                </button>
              )}
              {actions.remove !== undefined && (
                <button type="button" className="packages-remove" onClick={() => actions.remove?.(row)}>
                  {translate('packages.remove')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PackageList({
  state,
  filter,
  onFilter,
  actions,
  look,
}: {
  readonly state: PackagesState;
  readonly filter: ListFilter;
  readonly onFilter: (filter: ListFilter) => void;
  readonly actions: RowActions;
  readonly look: boolean;
}) {
  const translate = useTranslate();
  const advisories = state.online.advisories;
  const shown = state.packages.filter((row) => matches(row, filter, advisories));
  if (state.packages.length === 0) {
    return <span className="seo-muted">{translate(state.manifest === 'read' ? 'packages.none' : 'packages.noManifest')}</span>;
  }
  return (
    <div className="packages-list" data-filter={filter}>
      {filter !== 'all' && (
        <div className="packages-filter">
          <span>{translate(FILTER_KEYS[filter])}</span>
          <button type="button" className="site-link" onClick={() => onFilter('all')}>
            {translate('packages.filter.showAll')}
          </button>
        </div>
      )}
      {GROUPS.map((group) => {
        const rows = shown.filter((row) => row.group === group);
        if (rows.length === 0) {
          return undefined;
        }
        return (
          <div key={group} className="packages-group" data-group={group}>
            <span className="packages-group-title">
              {translate(GROUP_KEYS[group].label)}
              <InfoHint text={translate(GROUP_KEYS[group].help)} />
            </span>
            {rows.map((row) => (
              <PackageLine key={row.name} row={row} advisories={advisories.filter((advisory) => advisory.package === row.name)} actions={actions} look={look} />
            ))}
          </div>
        );
      })}
      {state.packagesMore > 0 && <span className="seo-muted">{translate('packages.morePackages', { count: state.packagesMore })}</span>}
    </div>
  );
}

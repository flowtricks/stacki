// One package in one line: its logo, its name, a mark for each thing that needs a look, and its version at the end
// (docs/packages-screen.md). Its purpose is the button's description and its name's tooltip, never a paragraph under
// it. Opened (click, Enter or Space), it shows the purpose, what it is used for, what package.json asks for, where it
// is used (file icons and short names), the parts it imports, its warnings and, when the person may change packages,
// Update and Remove. "No direct use found" is never
// "unused".
import { useId } from 'react';
import type { Advisory, PackageRow as Row, PackageUse } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { globe as centralGlobe, server as centralServer, wand as centralWand } from '../../ui/central/centralGeometry';
import { FileTypeIcon } from '../../ui/ElementIcons';
import { PlugIcon, TerminalIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import type { RowMark } from './packageMarks';
import { PackageLogo } from './PackageLogo';
import { GLOSSARY_KEYS, SEVERITY_KEYS, USE_KEYS, warningText } from './packagesText';
import { plainDescription } from './plainDescription';
import { RowMarks } from './RowMarks';
import { HoverTip } from './StatusMark';
import { PackageParts, partsSummary } from './PackageParts';
import { UsedInFiles } from './UsedInFiles';

const SiteIcon = centralIcon(centralGlobe, 12);
const BuildIcon = centralIcon(centralWand, 12);
const ServerIcon = centralIcon(centralServer, 12);

export interface RowActions {
  readonly update: ((row: Row, version: string) => void) | undefined;
  readonly remove: ((row: Row) => void) | undefined;
  readonly openFile: ((file: string) => void) | undefined;
}

/** A row's plain-words purpose: Stacki's translated glossary first, else the package's own text, stripped. */
export function purposeOf(translate: Translator, row: Row): { readonly text: string; readonly own: boolean } | undefined {
  if (row.glossary !== undefined) {
    return { text: translate(GLOSSARY_KEYS[row.glossary]), own: false };
  }
  const text = plainDescription(row.description);
  return text === undefined ? undefined : { text, own: true };
}

export function PackageRow({
  row,
  marks,
  advisories,
  open,
  onToggle,
  actions,
  look,
}: {
  readonly row: Row;
  readonly marks: readonly RowMark[];
  readonly advisories: readonly Advisory[];
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly actions: RowActions;
  readonly look: boolean;
}) {
  const translate = useTranslate();
  const purpose = purposeOf(translate, row);
  const parts = partsSummary(row.parts);
  const purposeId = useId();
  const detailId = useId();
  return (
    <div className="packages-row" data-package={row.name} data-open={open ? 'true' : 'false'}>
      <button
        type="button"
        className="packages-row-head"
        data-nav=""
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        aria-describedby={purpose === undefined ? undefined : purposeId}
        onClick={onToggle}
      >
        <PackageLogo name={row.name} />
        <HoverTip
          title={purpose?.text ?? (parts === undefined ? undefined : row.name)}
          help={parts === undefined ? undefined : translate('packages.parts.summary', { parts })}
          className="packages-name"
        >
          {row.name}
        </HoverTip>
        <RowMarks marks={marks} />
        <span className="packages-version">{row.installed === undefined ? translate('packages.notInstalledShort') : shortVersion(row.installed)}</span>
      </button>
      {purpose !== undefined && (
        <span id={purposeId} className="packages-described">
          {purpose.text}
        </span>
      )}
      {open && <RowDetail id={detailId} row={row} purpose={purpose} advisories={advisories} actions={actions} look={look} />}
    </div>
  );
}

function RowDetail({
  id,
  row,
  purpose,
  advisories,
  actions,
  look,
}: {
  readonly id: string;
  readonly row: Row;
  readonly purpose: ReturnType<typeof purposeOf>;
  readonly advisories: readonly Advisory[];
  readonly actions: RowActions;
  readonly look: boolean;
}) {
  const translate = useTranslate();
  const latest = row.latest.kind === 'checked' && (row.latest.update === 'small' || row.latest.update === 'major') ? row.latest.version : undefined;
  const newest = row.latest.kind === 'checked' ? row.latest.version : undefined;
  const own = advisories.filter((advisory) => advisory.package === row.name);
  return (
    <div className="packages-detail" id={id} data-detail="">
      {purpose !== undefined && (
        // At most two lines in the card; the whole text, and whose words they are, in the tooltip.
        <HoverTip title={purpose.text} help={purpose.own ? translate('packages.ownDescription') : undefined} className="packages-purpose-wrap">
          <span className="packages-purpose" data-own={purpose.own ? 'true' : 'false'}>
            {purpose.text}
          </span>
        </HoverTip>
      )}
      <UseChips uses={row.uses} />
      <dl className="packages-facts">
        <dt className="packages-fact-name">{translate('packages.fact.wanted')}</dt>
        <dd className="packages-fact-value">
          <span className="packages-mono">{row.wanted}</span>
        </dd>
        <dt className="packages-fact-name">{translate('packages.fact.kept')}</dt>
        <dd className="packages-fact-value" data-needed={row.section}>
          {row.section === 'dependencies' ? <SiteIcon size={12} /> : <BuildIcon size={12} />}
          <span>{translate(row.section === 'dependencies' ? 'packages.section.dependencies' : 'packages.section.devDependencies')}</span>
        </dd>
        {newest !== undefined && (
          <>
            <dt className="packages-fact-name">{translate('packages.fact.newest')}</dt>
            <dd className="packages-fact-value" data-newer={latest === undefined ? 'false' : 'true'}>
              <span className="packages-mono">{newest}</span>
            </dd>
          </>
        )}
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
      <PackageParts parts={row.parts} open={actions.openFile} />
      <UsedInFiles files={row.useFiles} more={row.useFilesMore} open={actions.openFile} />
      {row.warnings.map((warning) => (
        <span key={warningText(translate, warning)} className="packages-flag" data-warning={warning.kind}>
          {warningText(translate, warning)}
        </span>
      ))}
      {own.map((advisory) => (
        <TipAnchor key={`${advisory.id}:${advisory.version}`} text={translate('packages.advisoryHelp', { range: advisory.range })}>
          <span className="packages-flag" data-advisory={advisory.severity}>
            {translate('packages.advisory', { severity: translate(SEVERITY_KEYS[advisory.severity]), title: advisory.title })}
          </span>
        </TipAnchor>
      ))}
      {!look && (
        <div className="packages-actions">
          {latest !== undefined && actions.update !== undefined && (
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
  );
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

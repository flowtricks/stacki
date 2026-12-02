// One package in one line: its logo, its name, a mark for each thing that needs a look, and its version at the end
// (docs/packages-screen.md). Its purpose is the button's description and its name's tooltip, never a paragraph under
// it. Opened (click, Enter or Space), it shows the purpose, what it is used for, what package.json asks for, where it
// is used, its warnings and, when the person may change packages, Update and Remove. "No direct use found" is never
// "unused".
import { useId } from 'react';
import type { Advisory, PackageRow as Row } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import type { Translator } from '../../lib/i18n/localeContext';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import TipAnchor from '../../ui/TipAnchor';
import type { RowMark } from './packageMarks';
import { PackageLogo } from './PackageLogo';
import { GLOSSARY_KEYS, SEVERITY_KEYS, USE_KEYS, warningText } from './packagesText';
import { plainDescription } from './plainDescription';
import { RowMarks } from './RowMarks';
import { HoverTip } from './StatusMark';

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
        <HoverTip title={purpose?.text} className="packages-name">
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
  const format = useFormat();
  const uses = row.uses.map((use) => translate(USE_KEYS[use]));
  const latest = row.latest.kind === 'checked' && (row.latest.update === 'small' || row.latest.update === 'major') ? row.latest.version : undefined;
  const newest = row.latest.kind === 'checked' ? row.latest.version : undefined;
  const own = advisories.filter((advisory) => advisory.package === row.name);
  return (
    <div className="packages-detail" id={id} data-detail="">
      {purpose !== undefined && (
        <TipAnchor text={purpose.own ? translate('packages.ownDescription') : undefined}>
          <span className="packages-purpose" data-own={purpose.own ? 'true' : 'false'}>
            {purpose.text}
          </span>
        </TipAnchor>
      )}
      <span className="packages-uses">
        {uses.length > 0 ? translate('packages.usedFor', { uses: format.formatList(uses, 'and') }) : translate('packages.noUse')}
      </span>
      <div className="packages-facts">
        <span className="packages-fact-name">{translate('packages.fact.wanted')}</span>
        <CodeInline text={row.wanted} />
        <span className="packages-fact-name">{translate('packages.fact.kept')}</span>
        <span>{translate(row.section === 'dependencies' ? 'packages.section.dependencies' : 'packages.section.devDependencies')}</span>
        {newest !== undefined && (
          <>
            <span className="packages-fact-name">{translate('packages.fact.newest')}</span>
            <span>{newest}</span>
          </>
        )}
        {row.source !== 'registry' && (
          <>
            <span className="packages-fact-name">{translate('packages.fact.source')}</span>
            <TipAnchor text={translate('packages.source.privateHelp')}>
              <span>{translate('packages.source.private')}</span>
            </TipAnchor>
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
          {row.useFilesMore > 0 && <span className="packages-more">{translate('packages.moreFiles', { count: row.useFilesMore })}</span>}
        </div>
      )}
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

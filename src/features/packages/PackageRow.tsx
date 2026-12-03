// One package in one line: its logo, its name, a mark for each thing that needs a look, and its version at the end
// (docs/packages-screen.md). Its purpose is the button's description and its name's tooltip, never a paragraph under
// it. A click, Enter or Space opens the package's details window (PackageDetailsDialog.tsx); the row itself never
// grows (owner, 2026-12-02).
import { useId } from 'react';
import type { PackageRow as Row } from '../../../shared/properties/packages/packagesContract';
import { shortVersion } from '../../../shared/properties/packages/semver';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { RowMark } from './packageMarks';
import { PackageLogo } from './PackageLogo';
import { purposeOf } from './PackageDetailsSections';
import { partsSummary } from './PackageParts';
import { RowMarks } from './RowMarks';
import { HoverTip } from './StatusMark';

export { purposeOf } from './PackageDetailsSections';

export function PackageRow({ row, marks, onOpen }: { readonly row: Row; readonly marks: readonly RowMark[]; readonly onOpen: () => void }) {
  const translate = useTranslate();
  const purpose = purposeOf(translate, row);
  const parts = partsSummary(row.parts);
  const purposeId = useId();
  return (
    <div className="packages-row" data-package={row.name} data-marked={marks.some((mark) => mark.kind !== 'no-use') ? 'true' : 'false'}>
      <button
        type="button"
        className="packages-row-head"
        data-nav=""
        data-plain="row"
        aria-haspopup="dialog"
        aria-describedby={purpose === undefined ? undefined : purposeId}
        onClick={onOpen}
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
        <span className="packages-version" dir="ltr">
          {row.installed === undefined ? translate('packages.notInstalledShort') : shortVersion(row.installed)}
        </span>
      </button>
      {purpose !== undefined && (
        <span id={purposeId} className="packages-described">
          {purpose.text}
        </span>
      )}
    </div>
  );
}

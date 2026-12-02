// The choices for an existing spreadsheet file: which file (the project's own .csv and .tsv files, by folder; one
// already added says so and cannot be picked again), whether its first row names the columns, the delimiter (the
// one read from the file shown, any other choosable), the column whose values become page addresses (its gaps
// counted on a warning mark, the lines in its tooltip), and the collection's name. Every control is a custom
// Dropdown, Switch or field; nothing explains itself in a paragraph.
import type { SourceStart, TablePreview } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import type { TableDelimiter } from '../../../../../shared/properties/cmsSources/sourceConfig';
import type { CsvDelimiterChoice } from '../../../../../shared/properties/dataSources/csv/csvTypes';
import { useFormat, useTranslate } from '../../../../lib/i18n/useTranslate';
import type { Translator } from '../../../../lib/i18n/localeContext';
import Dropdown, { type DropdownOption } from '../../../../ui/Dropdown';
import { WarningTriangleIcon } from '../../../../ui/Icons';
import { SwitchRow } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import { addressGaps, linesText } from './csvStepModel';
import { DELIMITER_ORDER, delimiterLabel } from './csvLabels';

export function CsvFilePicker(props: { readonly files: SourceStart['files']; readonly value: string | undefined; readonly onChange: (file: string) => void }) {
  const translate = useTranslate();
  const options: DropdownOption<string>[] = props.files.map((file) => ({
    value: file.path,
    label: file.path.split('/').pop() ?? file.path,
    group: file.path.split('/').slice(0, -1).join('/'),
    disabled: file.collection !== undefined,
    ...(file.collection === undefined ? {} : { description: translate('cmsSources.refusal.alreadyAdded', { subject: file.collection }) }),
    keywords: file.path,
  }));
  return (
    <div className="csv-field">
      <span className="csv-field-label">{translate('cmsSources.csvStep.file')}</span>
      <Dropdown
        ariaLabel={translate('cmsSources.csvStep.file')}
        value={props.value ?? ''}
        options={options}
        placeholder={translate(props.files.length === 0 ? 'cmsSources.csvStep.noFiles' : 'cmsSources.csvStep.chooseFile')}
        disabled={props.files.length === 0}
        searchable
        searchPlaceholder={translate('cmsSources.csvStep.searchFiles')}
        onChange={props.onChange}
      />
    </div>
  );
}

export function CsvReadOptions(props: {
  readonly preview: Extract<TablePreview, { kind: 'table' }> | undefined;
  readonly delimiter: CsvDelimiterChoice;
  readonly header: 'first-row' | 'none';
  readonly onDelimiter: (delimiter: TableDelimiter) => void;
  readonly onHeader: (header: 'first-row' | 'none') => void;
}) {
  const translate = useTranslate();
  const shown = props.delimiter === 'detect' ? props.preview?.delimiter : props.delimiter;
  const options = DELIMITER_ORDER.map((delimiter) => ({
    value: delimiter,
    label: delimiterLabel(delimiter, translate),
    ...(props.delimiter === 'detect' && delimiter === props.preview?.delimiter ? { hint: translate('cmsSources.csvStep.detected') } : {}),
  }));
  return (
    <div className="csv-options">
      <div className="csv-field">
        <span className="csv-field-label">{translate('cmsSources.csvStep.delimiter')}</span>
        <Dropdown
          ariaLabel={translate('cmsSources.csvStep.delimiter')}
          value={shown ?? 'comma'}
          options={options}
          disabled={props.preview === undefined}
          onChange={props.onDelimiter}
        />
      </div>
      <SwitchRow
        label={translate('cmsSources.csvStep.header')}
        checked={props.header === 'first-row'}
        onToggle={() => props.onHeader(props.header === 'first-row' ? 'none' : 'first-row')}
      />
    </div>
  );
}

export function CsvAddressChoice(props: {
  readonly preview: Extract<TablePreview, { kind: 'table' }> | undefined;
  readonly value: string | undefined;
  readonly onChange: (column: string) => void;
}) {
  const translate = useTranslate();
  const format = useFormat();
  const gaps = props.preview === undefined ? undefined : addressGaps(props.preview, props.value);
  const options = (props.preview?.columns ?? []).map((column) => ({
    value: column.name,
    label: column.name,
    ...(column.address.emptyCount + column.address.duplicateCount > 0
      ? { description: translate('cmsSources.csvStep.addressGapCount', { count: column.address.emptyCount + column.address.duplicateCount }) }
      : {}),
  }));
  const problem = gaps === undefined ? undefined : gapText(gaps, translate, (items) => format.formatList(items, 'and'));
  return (
    <div className="csv-field">
      <span className="csv-field-label">{translate('cmsSources.csvStep.address')}</span>
      <span className="csv-field-control">
        <Dropdown
          ariaLabel={translate('cmsSources.csvStep.address')}
          value={props.value ?? ''}
          options={options}
          optionLayout="stacked"
          disabled={props.preview === undefined}
          invalid={problem !== undefined}
          onChange={props.onChange}
        />
        {problem !== undefined && (
          <TipAnchor text={problem} className="csv-address-gaps">
            <WarningTriangleIcon size={12} />
            <span>{translate('cmsSources.csvStep.addressGapCount', { count: (gaps?.emptyCount ?? 0) + (gaps?.duplicateCount ?? 0) })}</span>
          </TipAnchor>
        )}
      </span>
    </div>
  );
}

function gapText(
  gaps: NonNullable<ReturnType<typeof addressGaps>>,
  translate: Translator,
  formatList: (items: readonly string[]) => string,
): string | undefined {
  const parts: string[] = [];
  if (gaps.emptyCount > 0) {
    parts.push(translate('cmsSources.csvStep.addressEmpty', { count: gaps.emptyCount, lines: linesText(gaps.emptyLines, gaps.emptyCount, formatList) }));
  }
  if (gaps.duplicateCount > 0) {
    parts.push(
      translate('cmsSources.csvStep.addressRepeated', { count: gaps.duplicateCount, lines: linesText(gaps.duplicateLines, gaps.duplicateCount, formatList) }),
    );
  }
  return parts.length === 0 ? undefined : parts.join(' ');
}

export function CollectionNameField(props: { readonly value: string; readonly invalid: boolean; readonly onChange: (value: string) => void }) {
  const translate = useTranslate();
  return (
    <label className="csv-field">
      <span className="csv-field-label">{translate('cmsSources.csvStep.name')}</span>
      <input
        className={props.invalid ? 'is-invalid' : undefined}
        aria-invalid={props.invalid}
        value={props.value}
        placeholder={translate('cmsSources.csvStep.namePlaceholder')}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  );
}

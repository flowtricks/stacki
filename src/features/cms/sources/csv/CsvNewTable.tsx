// A new empty table: its name (the file goes in src/data/), and its columns as a short list to name, type, add to,
// remove from and pick the page address column in. The table starts with no rows; rows are added in the CMS table.
import type { CsvFieldType } from '../../../../../shared/properties/cmsSources/csvFields';
import { CSV_SOURCE_LIMITS } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { PlusIcon, TrashIcon } from '../../../../ui/Icons';
import TipAnchor from '../../../../ui/TipAnchor';
import { CollectionNameField } from './CsvFileOptions';
import { collectionNameOf, newTableFile, type CsvStepState } from './csvStepModel';
import { fieldTypeOptions } from './csvLabels';

type NewState = Extract<CsvStepState, { origin: 'new' }>;

export function CsvNewTable(props: { readonly state: NewState; readonly onChange: (state: NewState) => void }) {
  const translate = useTranslate();
  const { state } = props;
  const file = newTableFile(state.name);
  const setColumn = (index: number, name: string) => {
    const previous = state.columns[index];
    const columns = state.columns.map((column, at) => (at === index ? name : column));
    // The address column follows its own rename.
    props.onChange({ ...state, columns, idColumn: previous === state.idColumn ? name : state.idColumn });
  };
  const options = fieldTypeOptions(translate);
  return (
    <div className="csv-new-table">
      <TipAnchor text={file === undefined ? undefined : translate('cmsSources.csvStep.newFile', { file })}>
        <CollectionNameField
          value={state.name}
          invalid={state.name.trim() !== '' && collectionNameOf(state.name) === undefined}
          onChange={(name) => props.onChange({ ...state, name })}
        />
      </TipAnchor>
      <div className="csv-field">
        <span className="csv-field-label">{translate('cmsSources.csvStep.columns')}</span>
        <ol className="csv-columns">
          {state.columns.map((column, index) => (
            <li key={index} className={column === state.idColumn ? 'is-address' : undefined}>
              <input
                value={column}
                aria-label={translate('cmsSources.csvStep.columnName', { number: index + 1 })}
                onChange={(event) => setColumn(index, event.target.value)}
              />
              <Dropdown
                ariaLabel={translate('cmsSources.csvStep.typeOf', { column })}
                value={state.types[column] ?? 'text'}
                options={options}
                onChange={(type: CsvFieldType) => props.onChange({ ...state, types: { ...state.types, [column]: type } })}
              />
              <TipAnchor text={translate('cmsSources.csvStep.addressTip')}>
                <button
                  type="button"
                  className={`ghost csv-address-pick${column === state.idColumn ? ' is-on' : ''}`}
                  aria-pressed={column === state.idColumn}
                  onClick={() => props.onChange({ ...state, idColumn: column })}
                >
                  {translate('cmsSources.csvStep.addressShort')}
                </button>
              </TipAnchor>
              <button
                type="button"
                className="ghost"
                aria-label={translate('cmsSources.csvStep.removeColumn', { column })}
                data-tooltip={translate('cmsSources.csvStep.removeColumn', { column })}
                disabled={state.columns.length <= 1 || column === state.idColumn}
                onClick={() => props.onChange({ ...state, columns: state.columns.filter((_, at) => at !== index) })}
              >
                <TrashIcon size={12} />
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="csv-add-column"
          disabled={state.columns.length >= CSV_SOURCE_LIMITS.columnsMax}
          onClick={() => props.onChange({ ...state, columns: [...state.columns, ''] })}
        >
          <PlusIcon size={12} /> {translate('cmsSources.csvStep.addColumn')}
        </button>
      </div>
    </div>
  );
}

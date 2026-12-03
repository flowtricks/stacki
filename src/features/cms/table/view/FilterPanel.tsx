// The Filter panel, as Airtable's reads: "Where <field> <operator> <value>", then "and"/"or" before each further
// condition (one choice for the whole filter). The operators offered depend on the field's kind; the value is typed,
// picked from the field's choices, or several picked for "has any of". Changes apply as they are made.
import {
  CMS_VIEWS_LIMITS,
  type CmsView,
  type CmsViewCondition,
  type CmsViewConjunction,
  type CmsViewOperator,
} from '../../../../../shared/properties/cmsViews';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import MultiSelect from '../../../../ui/MultiSelect';
import { CloseIcon, PlusIcon } from '../../../../ui/Icons';
import type { TableColumn } from '../tableTypes';
import { fieldOptions } from './fieldOptions';
import { freshId } from './viewModel';
import { operatorLabel } from './viewLabels';
import { operandOf, operatorsFor } from './viewValues';

export function FilterPanel(props: { readonly view: CmsView; readonly columns: readonly TableColumn[]; readonly onChange: (view: CmsView) => void }) {
  const translate = useTranslate();
  const { view, columns } = props;
  const { conditions, conjunction } = view.filter;
  const setConditions = (next: readonly CmsViewCondition[]) => props.onChange({ ...view, filter: { ...view.filter, conditions: next } });
  const replace = (id: string, change: (condition: CmsViewCondition) => CmsViewCondition) =>
    setConditions(conditions.map((condition) => (condition.id === id ? change(condition) : condition)));
  return (
    <div className="cms-grid-panel-body">
      <div className="cms-grid-panel-heading">{translate('cmsGrid.filter.title')}</div>
      {conditions.length === 0 && <div className="cms-grid-panel-empty">{translate('cmsGrid.filter.none')}</div>}
      {conditions.map((condition, index) => (
        <div className="cms-grid-panel-row is-filter" key={condition.id}>
          <span className="cms-grid-conjunction">
            {index === 0 ? (
              translate('cmsGrid.filter.where')
            ) : index === 1 ? (
              <Dropdown<CmsViewConjunction>
                ariaLabel={translate('cmsGrid.filter.conjunction')}
                value={conjunction}
                options={[
                  { value: 'and', label: translate('cmsGrid.filter.and') },
                  { value: 'or', label: translate('cmsGrid.filter.or') },
                ]}
                onChange={(next) => props.onChange({ ...view, filter: { ...view.filter, conjunction: next } })}
              />
            ) : (
              translate(conjunction === 'and' ? 'cmsGrid.filter.and' : 'cmsGrid.filter.or')
            )}
          </span>
          <ConditionEditor
            condition={condition}
            columns={columns}
            onChange={(next) => replace(condition.id, () => next)}
            onRemove={() => setConditions(conditions.filter((entry) => entry.id !== condition.id))}
          />
        </div>
      ))}
      <button
        type="button"
        className="ghost cms-grid-add"
        disabled={columns.length === 0 || conditions.length >= CMS_VIEWS_LIMITS.conditionsMax}
        onClick={() => {
          const column = columns[0];
          if (column !== undefined) {
            setConditions([...conditions, newCondition(column, conditions)]);
          }
        }}
      >
        <PlusIcon size={12} />
        {translate('cmsGrid.filter.add')}
      </button>
    </div>
  );
}

/** A condition on `column`, its operator the first the column's kind offers, its value empty. */
export function newCondition(column: Pick<TableColumn, 'key' | 'kind'>, existing: readonly CmsViewCondition[]): CmsViewCondition {
  const operator = operatorsFor(column.kind)[0] ?? 'isNotEmpty';
  return {
    id: freshId(
      'c',
      existing.map((condition) => condition.id),
    ),
    field: column.key,
    operator,
    value: [],
  };
}

function ConditionEditor(props: {
  readonly condition: CmsViewCondition;
  readonly columns: readonly TableColumn[];
  readonly onChange: (condition: CmsViewCondition) => void;
  readonly onRemove: () => void;
}) {
  const translate = useTranslate();
  const { condition } = props;
  const column = props.columns.find((candidate) => candidate.key === condition.field);
  const kind = column?.kind ?? 'text';
  const operators = operatorsFor(kind);
  return (
    <>
      <Dropdown<string>
        className="cms-grid-field-dropdown"
        ariaLabel={translate('cmsGrid.field')}
        searchable={props.columns.length > 8}
        value={condition.field}
        options={fieldOptions(props.columns)}
        onChange={(field) => {
          const next = props.columns.find((candidate) => candidate.key === field);
          // A field of another kind starts over: its operators and values mean something else.
          const same = next?.kind === kind;
          props.onChange({
            ...condition,
            field,
            operator: same ? condition.operator : (operatorsFor(next?.kind ?? 'text')[0] ?? 'isNotEmpty'),
            value: same ? condition.value : [],
          });
        }}
      />
      <Dropdown<CmsViewOperator>
        className="cms-grid-operator-dropdown"
        ariaLabel={translate('cmsGrid.filter.operator')}
        value={condition.operator}
        options={operators.map((operator) => ({ value: operator, label: operatorLabel(operator, kind, translate) }))}
        onChange={(operator) => props.onChange({ ...condition, operator, value: operandOf(operator) === 'none' ? [] : condition.value })}
      />
      <span className="cms-grid-condition-value">
        <ConditionValue condition={condition} column={column} onChange={(value) => props.onChange({ ...condition, value })} />
      </span>
      <button
        type="button"
        className="ghost cms-grid-icon-button"
        data-tooltip={translate('cmsGrid.remove')}
        aria-label={translate('cmsGrid.remove')}
        onClick={props.onRemove}
      >
        <CloseIcon size={12} />
      </button>
    </>
  );
}

function ConditionValue(props: {
  readonly condition: CmsViewCondition;
  readonly column: TableColumn | undefined;
  readonly onChange: (value: readonly string[]) => void;
}) {
  const translate = useTranslate();
  const { condition, column } = props;
  const operand = operandOf(condition.operator);
  const label = translate('cmsGrid.filter.value');
  if (operand === 'none' || column === undefined) {
    return undefined;
  }
  const options = column.options.map((option) => ({ value: option.value, label: option.label }));
  if (operand === 'many') {
    return (
      <MultiSelect<string>
        ariaLabel={label}
        values={condition.value}
        options={options}
        placeholder={translate('cmsGrid.filter.pickValues')}
        valuesMax={CMS_VIEWS_LIMITS.valuesMax}
        valueOfText={(text) => {
          const trimmed = text.trim().slice(0, CMS_VIEWS_LIMITS.valueCharsMax);
          return trimmed === '' ? undefined : trimmed;
        }}
        onChange={props.onChange}
      />
    );
  }
  if (options.length > 0 && (condition.operator === 'is' || condition.operator === 'isNot')) {
    return (
      <Dropdown<string>
        ariaLabel={label}
        value={condition.value[0] ?? ''}
        placeholder={translate('cmsGrid.filter.pickValue')}
        options={options}
        searchable={options.length > 8}
        onChange={(value) => props.onChange([value])}
      />
    );
  }
  const date = column.kind === 'date';
  return (
    <input
      className="cms-grid-value-input"
      type={date ? 'date' : 'text'}
      inputMode={column.kind === 'number' ? 'decimal' : 'text'}
      value={condition.value[0] ?? ''}
      maxLength={CMS_VIEWS_LIMITS.valueCharsMax}
      aria-label={label}
      placeholder={translate('cmsGrid.filter.typeValue')}
      onChange={(event) => props.onChange(event.target.value === '' ? [] : [event.target.value])}
    />
  );
}

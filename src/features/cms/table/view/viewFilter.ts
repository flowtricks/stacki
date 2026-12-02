// Whether a row passes a view's filter: every condition (and) or any (or), each evaluated by its column's kind.
// A condition still being written (no field, or no value where one is needed) is left out, as Airtable leaves out an
// incomplete one, so adding a condition never empties the table before it says anything. A value not read yet (a
// CMS item off screen) passes: hiding what is not known would look like missing content.
import { assert } from '../../../../../shared/core/assert';
import type { CmsViewCondition, CmsViewFilter } from '../../../../../shared/properties/cmsViews';
import { dayOf, isEmptyValue, itemsOf, operandOf, operatorsFor, timeOf, valueText, type CellValue, type ValueKind } from './viewValues';

export interface FilterColumn {
  readonly key: string;
  readonly kind: ValueKind;
}

/** The conditions that take part: complete, on a column the table has, with an operator its kind offers. */
export function activeConditions(filter: CmsViewFilter, columns: ReadonlyMap<string, FilterColumn>): readonly CmsViewCondition[] {
  return filter.conditions.filter((condition) => {
    const column = columns.get(condition.field);
    if (column === undefined || !operatorsFor(column.kind).includes(condition.operator)) {
      return false;
    }
    const operand = operandOf(condition.operator);
    if (operand === 'none') {
      return true;
    }
    return condition.value.some((entry) => entry.trim() !== '');
  });
}

/** Whether one row passes; `valueOf` answers undefined for a value not read yet. */
export function passes(
  conditions: readonly CmsViewCondition[],
  conjunction: CmsViewFilter['conjunction'],
  columns: ReadonlyMap<string, FilterColumn>,
  valueOf: (column: FilterColumn) => CellValue | undefined,
): boolean {
  if (conditions.length === 0) {
    return true;
  }
  for (const condition of conditions) {
    const column = columns.get(condition.field);
    assert(column !== undefined, 'passes: an active condition names a column');
    const value = valueOf(column);
    const held = value === undefined ? true : holds(condition, column.kind, value);
    if (conjunction === 'or') {
      if (held) {
        return true;
      }
    } else if (!held) {
      return false;
    }
  }
  return conjunction === 'and';
}

/** One condition against one value. */
export function holds(condition: Pick<CmsViewCondition, 'operator' | 'value'>, kind: ValueKind, value: CellValue): boolean {
  const first = (condition.value[0] ?? '').trim();
  const wanted = condition.value.map((entry) => entry.trim().toLocaleLowerCase()).filter((entry) => entry !== '');
  const text = valueText(value).toLocaleLowerCase();
  switch (condition.operator) {
    case 'isEmpty':
      return isEmptyValue(value);
    case 'isNotEmpty':
      return !isEmptyValue(value);
    case 'checked':
      return value.kind === 'boolean' && value.value;
    case 'unchecked':
      return !(value.kind === 'boolean' && value.value);
    case 'contains':
      return kind === 'list'
        ? itemsOf(value).some((item) => item.toLocaleLowerCase().includes(first.toLocaleLowerCase()))
        : text.includes(first.toLocaleLowerCase());
    case 'notContains':
      return !text.includes(first.toLocaleLowerCase());
    case 'is':
      return text === first.toLocaleLowerCase();
    case 'isNot':
      return text !== first.toLocaleLowerCase();
    case 'equal':
    case 'notEqual':
    case 'less':
    case 'greater':
    case 'lessOrEqual':
    case 'greaterOrEqual':
      return compareNumber(condition.operator, value, first);
    case 'before':
    case 'after':
    case 'on':
      return compareDate(condition.operator, value, first);
    case 'hasAnyOf':
      return lowerItems(value).some((item) => wanted.includes(item));
    case 'hasAllOf': {
      const items = lowerItems(value);
      return wanted.every((entry) => items.includes(entry));
    }
    case 'isExactly': {
      const items = new Set(lowerItems(value));
      return items.size === new Set(wanted).size && wanted.every((entry) => items.has(entry));
    }
    default: {
      const exhaustive: never = condition.operator;
      return exhaustive;
    }
  }
}

function lowerItems(value: CellValue): readonly string[] {
  return itemsOf(value).map((item) => item.toLocaleLowerCase());
}

function compareNumber(operator: 'equal' | 'notEqual' | 'less' | 'greater' | 'lessOrEqual' | 'greaterOrEqual', value: CellValue, operand: string): boolean {
  const target = Number(operand);
  if (!Number.isFinite(target)) {
    // A value that is not a number compares with nothing; the filter field says so as it is typed.
    return true;
  }
  if (value.kind !== 'number') {
    // An empty cell is never equal, less or greater: only "is not" holds, as in a spreadsheet.
    return operator === 'notEqual';
  }
  switch (operator) {
    case 'equal':
      return value.number === target;
    case 'notEqual':
      return value.number !== target;
    case 'less':
      return value.number < target;
    case 'greater':
      return value.number > target;
    case 'lessOrEqual':
      return value.number <= target;
    case 'greaterOrEqual':
      return value.number >= target;
    default: {
      const exhaustive: never = operator;
      return exhaustive;
    }
  }
}

function compareDate(operator: 'before' | 'after' | 'on', value: CellValue, operand: string): boolean {
  const target = dayOf(operand);
  if (target === undefined) {
    return true;
  }
  const day = dayOf(valueText(value));
  if (day === undefined) {
    return false;
  }
  if (operator === 'on') {
    return day === target;
  }
  const time = timeOf(day);
  const targetTime = timeOf(target);
  assert(time !== undefined, 'compareDate: a day read back is a time');
  assert(targetTime !== undefined, 'compareDate: the operand day is a time');
  return operator === 'before' ? time < targetTime : time > targetTime;
}

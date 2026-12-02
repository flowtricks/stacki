// The words the view bar shows for an operator and a sort direction, by the field's kind, as Airtable words them:
// a text field sorts A to Z, a number 1 to 9, a date oldest first, a switch unchecked first.
import type { CmsViewDirection, CmsViewOperator } from '../../../../../shared/properties/cmsViews';
import type { Translator } from '../../../../lib/i18n/localeContext';
import type { ValueKind } from './viewValues';

export function directionLabel(kind: ValueKind, direction: CmsViewDirection, translate: Translator): string {
  const up = direction === 'ascending';
  switch (kind) {
    case 'number':
      return translate(up ? 'cmsGrid.sort.numberUp' : 'cmsGrid.sort.numberDown');
    case 'date':
      return translate(up ? 'cmsGrid.sort.dateUp' : 'cmsGrid.sort.dateDown');
    case 'boolean':
      return translate(up ? 'cmsGrid.sort.checkUp' : 'cmsGrid.sort.checkDown');
    case 'text':
    case 'choice':
    case 'list':
    case 'other':
      return translate(up ? 'cmsGrid.sort.textUp' : 'cmsGrid.sort.textDown');
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function operatorLabel(operator: CmsViewOperator, kind: ValueKind, translate: Translator): string {
  switch (operator) {
    case 'contains':
      return translate('cmsGrid.filter.contains');
    case 'notContains':
      return translate('cmsGrid.filter.notContains');
    case 'is':
      return translate('cmsGrid.filter.is');
    case 'isNot':
      return translate('cmsGrid.filter.isNot');
    case 'isEmpty':
      return translate('cmsGrid.filter.isEmpty');
    case 'isNotEmpty':
      return translate('cmsGrid.filter.isNotEmpty');
    case 'equal':
      return '=';
    case 'notEqual':
      return '≠';
    case 'less':
      return '<';
    case 'greater':
      return '>';
    case 'lessOrEqual':
      return '≤';
    case 'greaterOrEqual':
      return '≥';
    case 'before':
      return translate('cmsGrid.filter.before');
    case 'after':
      return translate('cmsGrid.filter.after');
    case 'on':
      return translate('cmsGrid.filter.on');
    case 'hasAnyOf':
      return translate(kind === 'choice' ? 'cmsGrid.filter.isAnyOf' : 'cmsGrid.filter.hasAnyOf');
    case 'hasAllOf':
      return translate('cmsGrid.filter.hasAllOf');
    case 'isExactly':
      return translate('cmsGrid.filter.isExactly');
    case 'checked':
      return translate('cmsGrid.filter.checked');
    case 'unchecked':
      return translate('cmsGrid.filter.unchecked');
    default: {
      const exhaustive: never = operator;
      return exhaustive;
    }
  }
}

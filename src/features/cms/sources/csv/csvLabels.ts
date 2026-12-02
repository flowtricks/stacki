// The CSV step's words for values: field types, delimiters, and a codec problem as one sentence with its place.
import type { CsvFieldType } from '../../../../../shared/properties/cmsSources/csvFields';
import { CSV_FIELD_TYPES } from '../../../../../shared/properties/cmsSources/csvFields';
import { csvProblemKey } from '../../../../../shared/properties/cmsSources/csvProblemKeys';
import type { TableDelimiter } from '../../../../../shared/properties/cmsSources/sourceConfig';
import type { CsvProblemCode } from '../../../../../shared/properties/dataSources/csv/csvTypes';
import type { Translator } from '../../../../lib/i18n/localeContext';
import type { DropdownOption } from '../../../../ui/Dropdown';

export function fieldTypeLabel(type: CsvFieldType, translate: Translator): string {
  switch (type) {
    case 'text':
      return translate('cmsSources.type.text');
    case 'long-text':
      return translate('cmsSources.type.longText');
    case 'number':
      return translate('cmsSources.type.number');
    case 'boolean':
      return translate('cmsSources.type.boolean');
    case 'date':
      return translate('cmsSources.type.date');
    case 'link':
      return translate('cmsSources.type.link');
    case 'image':
      return translate('cmsSources.type.image');
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

export function fieldTypeOptions(translate: Translator): readonly DropdownOption<CsvFieldType>[] {
  return CSV_FIELD_TYPES.map((type) => ({ value: type, label: fieldTypeLabel(type, translate) }));
}

export const DELIMITER_ORDER: readonly TableDelimiter[] = ['comma', 'semicolon', 'tab', 'pipe'];

export function delimiterLabel(delimiter: TableDelimiter, translate: Translator): string {
  switch (delimiter) {
    case 'comma':
      return translate('cmsSources.delimiter.comma');
    case 'semicolon':
      return translate('cmsSources.delimiter.semicolon');
    case 'tab':
      return translate('cmsSources.delimiter.tab');
    case 'pipe':
      return translate('cmsSources.delimiter.pipe');
    default: {
      const exhaustive: never = delimiter;
      return exhaustive;
    }
  }
}

/** A codec problem as the toast says it: the sentence, with the line (and column) it is on. */
export function problemText(
  problem: { readonly code: CsvProblemCode; readonly line: number | undefined; readonly field: number | undefined },
  translate: Translator,
): string {
  return translate(csvProblemKey(problem.code), { line: problem.line ?? 0, column: problem.field ?? 0 });
}

// Each CSV codec problem's sentence in the catalog (`cmsSources.csv.*`), so Desktop main, Studio's server and the
// Add source dialog say the same words, translated, with the line the problem is on. The codec's own English
// sentences (csvProblems.ts) stay for logs and the generated loader's build errors.
import type { CsvProblemCode } from '../dataSources/csv/csvTypes';
import type { MessageKey } from '../i18n/messageRef';

const CSV_KEYS = {
  'bytes-over-limit': 'cmsSources.csv.bytesOverLimit',
  'quote-unclosed': 'cmsSources.csv.quoteUnclosed',
  'encoding-invalid': 'cmsSources.csv.encoding',
  'encoding-utf16': 'cmsSources.csv.encoding',
  'edit-row-missing': 'cmsSources.table.rowGone',
  'edit-column-missing': 'cmsSources.table.fieldGone',
  'edit-cells-count': 'cmsSources.csv.cellsCount',
  'edit-column-name-empty': 'cmsSources.csv.columnNameEmpty',
  'edit-column-name-taken': 'cmsSources.csv.columnNameTaken',
  'edit-last-column': 'cmsSources.csv.lastColumn',
  'edit-no-header': 'cmsSources.csv.noHeader',
  'id-column-missing': 'cmsSources.csv.idColumnMissing',
  'id-empty': 'cmsSources.csv.idEmpty',
  'id-duplicate': 'cmsSources.csv.idDuplicate',
} as const satisfies Record<CsvProblemCode, MessageKey>;

/** The catalog key for a codec problem; its sentence takes `{line}` (and `{column}`) where the problem has a place. */
export function csvProblemKey(code: CsvProblemCode): MessageKey {
  return CSV_KEYS[code];
}

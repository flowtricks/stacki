// TSV as a content-entry format: the CSV codec with the tab as its delimiter, always. A `.tsv`
// file is never sniffed, because its extension already says what separates its cells.

import { tableFormat } from './csv';

const tsv = tableFormat('tab');
const parseData = tsv.parseData;
const applyEdits = tsv.applyEdits;
const DELETE = tsv.DELETE;

export { parseData, applyEdits, DELETE };

// A sheet source's rows as the CMS table lists them: read from the last fetch this computer kept, or the copy saved
// in the project (sheetState.ts), with the codec and the rules the generated loader uses (the same ids, field keys and
// left-out empty cells as the build), always read-only. The build fetches the sheet itself; these rows are what
// Stacki last saw, and the Refresh tooltip says when that was.
import path from 'node:path';

import { assert } from '../../../../shared/core/assert';
import { described } from '../../../../shared/properties/i18n/messageRef';
import { entryTitleOf, titleFieldsOf } from '../../../../shared/properties/entryTitle';
import type { SourceConfig } from '../../../../shared/properties/cmsSources/sourceConfig';
import type { ContentCollection, ListResult } from '../../contentEntries';
import { recognizeCollection } from '../collectionSources';
import { cellKinds, csvSourceEntries, readCsvSource } from '../csvTable';
import { sheetRowsFile } from './sheetState';

export type SheetSourceOptions = Extract<SourceConfig, { readonly kind: 'sheet-link' }>;

/** A sheet source's options, when the collection is one Stacki recognises as such (descriptor and marker). */
export function sheetSourceOptions(projectPath: string, collection: ContentCollection): SheetSourceOptions | undefined {
  assert(path.isAbsolute(projectPath), 'A sheet source is read in a project by its full path');
  const recognized = recognizeCollection(projectPath, collection);
  return recognized.kind === 'sheet-link' ? recognized.config : undefined;
}

/** The collection's listing when it is a sheet source; undefined for any other collection. */
export function sheetSourceListing(projectPath: string, collection: ContentCollection): ListResult | undefined {
  const options = sheetSourceOptions(projectPath, collection);
  if (options === undefined) {
    return undefined;
  }
  const file = sheetRowsFile(projectPath, collection.name, options.snapshot);
  if (file === undefined) {
    const problem = described('cmsSheet.listing.notFetched', { collection: collection.name });
    return { entries: [], readOnly: true, reason: problem.message, ...(problem.messageRef === undefined ? {} : { reasonRef: problem.messageRef }) };
  }
  const read = readCsvSource(projectPath, file, options);
  const entries = read.ok ? csvSourceEntries(read.value, options, cellKinds(collection.schema, read.value.keys)) : read;
  if (!entries.ok) {
    const problem = described('cmsBackend.data.parseFailed', { file, detail: entries.error.message });
    return { entries: [], readOnly: true, reason: problem.message, ...(problem.messageRef === undefined ? {} : { reasonRef: problem.messageRef }) };
  }
  const titleFields = titleFieldsOf(collection.schema);
  const listed = entries.value.map((entry) => ({
    id: entry.id,
    file,
    format: 'csv',
    locator: [entry.row],
    data: entry.data,
    title: entryTitleOf(entry.data, { id: entry.id, fields: titleFields }),
  }));
  assert(
    listed.every((entry) => entry.id.length > 0),
    'Every listed sheet row has its page address',
  );
  return { entries: listed, readOnly: true, shape: 'array', parsed: true, skippedRows: 0 };
}

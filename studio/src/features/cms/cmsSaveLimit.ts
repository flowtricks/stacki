// The editor's check before a CMS request leaves the browser: a save that the server would refuse for size is refused here, with the
// same sentence, so nothing over the limit is uploaded first. The check only refuses what is certain to be over (dataFileLimit.ts):
//
// - Any CMS request whose body is over DATA_FILE_REQUEST_BYTES_MAX, the bound the server reads the CMS route with.
// - A table save of a JSON data file whose records, written compactly, are already over DATA_FILE_SAVE_BYTES_MAX. The file the server
//   writes is the same records indented, so it is never smaller: compact JSON is a lower bound.
//
// Every other size (a CSV, YAML or TOML entry, which the server serializes) is left to the server, whose refusal carries the same
// sentence. The editor never refuses a save the server would take.
import { assert } from '../../../vendor/stacki/shared/core/assert';
import { DATA_FILE_REQUEST_BYTES_MAX, DATA_FILE_SAVE_BYTES_MAX, DATA_FILE_SAVE_MEGABYTES, utf8ByteLength } from '../../shared/dataFileLimit';
import { studioTranslate } from '../../shared/studioTranslate';

/** The toast text for a data file over the limit, in the language on screen. */
export function dataFileTooLargeText(): string {
  return studioTranslate('studio.dataFile.tooLarge', { size: DATA_FILE_SAVE_MEGABYTES });
}

/** The refusal for a CMS request that is certain to be over the size limit, or undefined when it may be sent. */
export function cmsSaveRefusal(operation: string, payload: unknown, body: string): string | undefined {
  assert(operation.length > 0, 'A CMS request names its operation');
  if (utf8ByteLength(body, DATA_FILE_REQUEST_BYTES_MAX) > DATA_FILE_REQUEST_BYTES_MAX) {
    return dataFileTooLargeText();
  }
  if (operation !== 'cms:write') {
    return undefined;
  }
  const records = jsonTableRecords(payload);
  if (records === undefined) {
    return undefined;
  }
  const compact = JSON.stringify(records);
  assert(compact.length <= body.length, 'The records are part of the request body');
  return utf8ByteLength(compact, DATA_FILE_SAVE_BYTES_MAX) > DATA_FILE_SAVE_BYTES_MAX ? dataFileTooLargeText() : undefined;
}

// The records of a table save to a JSON data file. A module collection (`file.ts#name`) is code, not a data file, and keeps its own limit.
function jsonTableRecords(payload: unknown): unknown {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return undefined;
  }
  const rel: unknown = Reflect.get(payload, 'rel');
  if (typeof rel !== 'string' || !/\.json$/i.test(rel)) {
    return undefined;
  }
  return Reflect.get(payload, 'data');
}

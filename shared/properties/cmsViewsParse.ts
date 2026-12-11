// The boundary parser of `.stacki/cms-views.json` (cmsViews.ts says what the file holds). Anything the app would not
// write is an error value naming where it is, so a person who hand-edited the file can find the mistake. Callers read
// an error as "no saved views" and never write over the file. A file of any size parses: each walk visits only what
// the file holds.
import { err, ok, type AppError, type Result } from '../core/result';
import {
  CMS_VIEW_CONJUNCTIONS,
  CMS_VIEW_DIRECTIONS,
  CMS_VIEW_OPERATORS,
  CMS_VIEW_ROW_HEIGHTS,
  CMS_VIEWS_LIMITS,
  EMPTY_CMS_VIEWS,
  type CmsCollectionViews,
  type CmsView,
  type CmsViewCondition,
  type CmsViewFilter,
  type CmsViewSort,
  type CmsViewsFile,
} from './cmsViews';

type Fields = ReadonlyMap<string, unknown>;

/** The file's bytes to a value. `undefined` (no file yet) reads as no saved views. */
export function parseCmsViewsSource(source: string | undefined): Result<CmsViewsFile> {
  if (source === undefined) {
    return ok(EMPTY_CMS_VIEWS);
  }
  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch (error: unknown) {
    return failure('unreadable', `not valid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  return parseCmsViews(input);
}

/** A parsed JSON value to a value, every field checked. */
export function parseCmsViews(input: unknown): Result<CmsViewsFile> {
  const fields = objectFields(input);
  if (fields === undefined) {
    return failure('shape', 'expected an object');
  }
  if (fields.get('version') !== 1) {
    return failure('version', 'unsupported version, expected 1');
  }
  const collections = objectFields(fields.get('collections'));
  if (collections === undefined) {
    return failure('shape', 'collections must be an object');
  }
  const parsed: Record<string, CmsCollectionViews> = {};
  for (const [key, value] of collections) {
    if (key === '') {
      return failure('key', 'a collection key is empty');
    }
    const views = parseCollection(value, key);
    if (!views.ok) {
      return views;
    }
    parsed[key] = views.value;
  }
  return ok({ version: 1, collections: parsed });
}

function parseCollection(input: unknown, key: string): Result<CmsCollectionViews> {
  const fields = objectFields(input);
  const views = fields?.get('views');
  if (!Array.isArray(views)) {
    return failure('shape', `${key}: views must be an array`);
  }
  const parsed: CmsView[] = [];
  const ids = new Set<string>();
  for (const entry of views) {
    const view = parseView(entry, key);
    if (!view.ok) {
      return view;
    }
    if (ids.has(view.value.id)) {
      return failure('duplicate', `${key}: the view id "${view.value.id}" is used twice`);
    }
    ids.add(view.value.id);
    parsed.push(view.value);
  }
  return ok({ views: parsed });
}

function parseView(input: unknown, key: string): Result<CmsView> {
  const fields = objectFields(input);
  if (fields === undefined) {
    return failure('shape', `${key}: a view must be an object`);
  }
  const id = filledText(fields.get('id'));
  const name = filledText(fields.get('name'));
  if (id === undefined || name === undefined) {
    return failure('shape', `${key}: a view needs an id and a name`);
  }
  const where = `${key}, view "${name}"`;
  const order = fieldKeys(fields.get('order'));
  const hidden = fieldKeys(fields.get('hidden'));
  const pinned = fieldKeys(fields.get('pinned'));
  if (order === undefined || hidden === undefined || pinned === undefined) {
    return failure('fields', `${where}: order, hidden and pinned are lists of field keys, each named once`);
  }
  const widths = parseWidths(fields.get('widths'));
  if (widths === undefined) {
    return failure('widths', `${where}: widths are whole pixels from ${CMS_VIEWS_LIMITS.widthPxMin} to ${CMS_VIEWS_LIMITS.widthPxMax}`);
  }
  const sorts = parseSorts(fields.get('sorts'));
  if (sorts === undefined) {
    return failure('sorts', `${where}: sorts are { field, direction } entries`);
  }
  const filter = parseFilter(fields.get('filter'));
  if (filter === undefined) {
    return failure('filter', `${where}: the filter is { conjunction, conditions }`);
  }
  const rawGroup = fields.get('group');
  const group = rawGroup === undefined ? undefined : parseSort(rawGroup);
  if (rawGroup !== undefined && group === undefined) {
    return failure('group', `${where}: group is { field, direction }`);
  }
  const rowHeight = CMS_VIEW_ROW_HEIGHTS.find((height) => height === fields.get('rowHeight'));
  if (rowHeight === undefined) {
    return failure('rowHeight', `${where}: rowHeight is short, medium or tall`);
  }
  return ok({ id, name, order, hidden, pinned, widths, sorts, filter, group, rowHeight });
}

function parseSorts(input: unknown): readonly CmsViewSort[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  const sorts: CmsViewSort[] = [];
  for (const entry of input) {
    const sort = parseSort(entry);
    if (sort === undefined) {
      return undefined;
    }
    sorts.push(sort);
  }
  return sorts;
}

function parseSort(input: unknown): CmsViewSort | undefined {
  const fields = objectFields(input);
  const field = filledText(fields?.get('field'));
  const direction = CMS_VIEW_DIRECTIONS.find((candidate) => candidate === fields?.get('direction'));
  if (field === undefined || direction === undefined) {
    return undefined;
  }
  return { field, direction };
}

function parseFilter(input: unknown): CmsViewFilter | undefined {
  const fields = objectFields(input);
  const conjunction = CMS_VIEW_CONJUNCTIONS.find((candidate) => candidate === fields?.get('conjunction'));
  const conditions = fields?.get('conditions');
  if (conjunction === undefined || !Array.isArray(conditions)) {
    return undefined;
  }
  const parsed: CmsViewCondition[] = [];
  for (const entry of conditions) {
    const condition = parseCondition(entry);
    if (condition === undefined) {
      return undefined;
    }
    parsed.push(condition);
  }
  return { conjunction, conditions: parsed };
}

function parseCondition(input: unknown): CmsViewCondition | undefined {
  const fields = objectFields(input);
  const id = filledText(fields?.get('id'));
  const field = filledText(fields?.get('field'));
  const operator = CMS_VIEW_OPERATORS.find((candidate) => candidate === fields?.get('operator'));
  const value = fields?.get('value');
  if (id === undefined || field === undefined || operator === undefined || !Array.isArray(value)) {
    return undefined;
  }
  const values: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') {
      return undefined;
    }
    values.push(entry);
  }
  return { id, field, operator, value: values };
}

function parseWidths(input: unknown): Readonly<Record<string, number>> | undefined {
  const fields = objectFields(input);
  if (fields === undefined) {
    return undefined;
  }
  const widths: Record<string, number> = {};
  for (const [key, width] of fields) {
    if (key === '') {
      return undefined;
    }
    if (typeof width !== 'number' || !Number.isSafeInteger(width)) {
      return undefined;
    }
    if (width < CMS_VIEWS_LIMITS.widthPxMin || width > CMS_VIEWS_LIMITS.widthPxMax) {
      return undefined;
    }
    widths[key] = width;
  }
  return widths;
}

function fieldKeys(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  // A set, so a collection with thousands of fields is checked for repeats in one pass.
  const keys = new Set<string>();
  for (const entry of input) {
    const key = filledText(entry);
    if (key === undefined || keys.has(key)) {
      return undefined;
    }
    keys.add(key);
  }
  return [...keys];
}

function filledText(input: unknown): string | undefined {
  if (typeof input !== 'string' || input === '') {
    return undefined;
  }
  return input;
}

function objectFields(input: unknown): Fields | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  return new Map<string, unknown>(Object.entries(input));
}

function failure(code: string, detail: string): Result<never, AppError> {
  return err({ code: `cms-views-${code}`, message: `.stacki/cms-views.json: ${detail}` });
}

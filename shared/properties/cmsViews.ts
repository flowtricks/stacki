// `.stacki/cms-views.json`: the saved table views of each CMS collection, shared by the team.
//
//   { "version": 1, "collections": { "local:content/faqs.json": { "views": [ { "id": "grid", "name": "Grid", ... } ] } } }
//
// It is a tracked project file in the same family as `.stacki/components.json` and `.stacki/guide.json`, shared by
// Desktop and Studio and committed with the project, so a team works from one set of views. A view only says how a
// collection is shown (which fields, in what order, pinned, how wide, sorted, filtered and grouped, and how tall its
// rows are). It never holds an item's content, and changing it never touches a schema or a content file.
//
// A view names fields by key. A field renamed or removed in the schema later leaves a key that names nothing; the
// file keeps it (another branch may still have the field) and the table drops it when it draws (cmsViewsModel.ts).
//
// Boundary: `parseCmsViewsSource` (cmsViewsParse.ts) takes the file's bytes, or `undefined` when there is no file, and
// answers a `Result`; a hand-edited or merged file that does not parse is an error value, never a crash, and the app
// never writes over it. The bounds sit next to the code that enforces them (AGENTS.md section 10).
import { assert } from '../core/assert';

export const CMS_VIEWS_FILE = '.stacki/cms-views.json';

export const CMS_VIEWS_LIMITS = {
  /** Collections with saved views in one project. */
  collectionsMax: 500,
  /** Characters of a collection's key (`local:<file>` or `remote:<connection>:<collection>`). */
  collectionKeyCharsMax: 400,
  /** Views one collection keeps: more than a team scans in a menu would be noise. */
  viewsMax: 32,
  /** Characters of a view's id and of its name. */
  idCharsMax: 40,
  nameCharsMax: 80,
  /** Field keys one list (order, hidden, pinned, widths) names: the table shows 64 columns, with room for renamed ones. */
  fieldsMax: 128,
  fieldKeyCharsMax: 200,
  /** Sorts applied in turn, and conditions in one filter. */
  sortsMax: 8,
  conditionsMax: 16,
  /** Values one condition compares against (has any of …), and characters in each. */
  valuesMax: 50,
  valueCharsMax: 500,
  /** The narrowest and widest a column is saved at; the table clamps to the same bounds. */
  widthPxMin: 72,
  widthPxMax: 800,
} as const satisfies Record<string, number>;

export const CMS_VIEW_ROW_HEIGHTS = ['short', 'medium', 'tall'] as const;
export type CmsViewRowHeight = (typeof CMS_VIEW_ROW_HEIGHTS)[number];

export const CMS_VIEW_DIRECTIONS = ['ascending', 'descending'] as const;
export type CmsViewDirection = (typeof CMS_VIEW_DIRECTIONS)[number];

export const CMS_VIEW_CONJUNCTIONS = ['and', 'or'] as const;
export type CmsViewConjunction = (typeof CMS_VIEW_CONJUNCTIONS)[number];

/** Every comparison a condition can make; which apply to a field depends on its kind (viewOperators.ts). */
export const CMS_VIEW_OPERATORS = [
  'contains',
  'notContains',
  'is',
  'isNot',
  'isEmpty',
  'isNotEmpty',
  'equal',
  'notEqual',
  'less',
  'greater',
  'lessOrEqual',
  'greaterOrEqual',
  'before',
  'after',
  'on',
  'hasAnyOf',
  'hasAllOf',
  'isExactly',
  'checked',
  'unchecked',
] as const;
export type CmsViewOperator = (typeof CMS_VIEW_OPERATORS)[number];

export interface CmsViewSort {
  readonly field: string;
  readonly direction: CmsViewDirection;
}

export interface CmsViewCondition {
  /** Stable within its filter, so a row being edited keeps its place while others are added and removed. */
  readonly id: string;
  readonly field: string;
  readonly operator: CmsViewOperator;
  /** What the field is compared with: one entry for most operators, several for "has any of", none for "is empty". */
  readonly value: readonly string[];
}

export interface CmsViewFilter {
  readonly conjunction: CmsViewConjunction;
  readonly conditions: readonly CmsViewCondition[];
}

export interface CmsView {
  readonly id: string;
  readonly name: string;
  /** Field keys in the order they are shown; a field not named follows in the schema's order. */
  readonly order: readonly string[];
  readonly hidden: readonly string[];
  /** Fields kept at the start edge as the table scrolls sideways; the title is always pinned and never listed. */
  readonly pinned: readonly string[];
  readonly widths: Readonly<Record<string, number>>;
  readonly sorts: readonly CmsViewSort[];
  readonly filter: CmsViewFilter;
  /** Rows gathered under one heading per value of this field; absent shows one list. */
  readonly group: CmsViewSort | undefined;
  readonly rowHeight: CmsViewRowHeight;
}

export interface CmsCollectionViews {
  /** The first view is the collection's default: the one a person who never chose sees. */
  readonly views: readonly CmsView[];
}

export interface CmsViewsFile {
  readonly version: 1;
  readonly collections: Readonly<Record<string, CmsCollectionViews>>;
}

export const EMPTY_CMS_VIEWS: CmsViewsFile = { version: 1, collections: {} };

export const EMPTY_FILTER: CmsViewFilter = { conjunction: 'and', conditions: [] };

/** A view that shows everything in the schema's order: what a collection without saved views shows. */
export function plainView(id: string, name: string): CmsView {
  assert(id.length > 0, 'plainView: a view has an id');
  assert(name.length > 0, 'plainView: a view has a name');
  return { id, name, order: [], hidden: [], pinned: [], widths: {}, sorts: [], filter: EMPTY_FILTER, group: undefined, rowHeight: 'short' };
}

/** The pretty-printed file text: two-space indent, a trailing newline, a view's empty group left out. */
export function serializeCmsViews(file: CmsViewsFile): string {
  assert(file.version === 1, 'serializeCmsViews: version 1');
  const keys = Object.keys(file.collections);
  assert(keys.length <= CMS_VIEWS_LIMITS.collectionsMax, 'serializeCmsViews: collections are bounded');
  // Sorted keys: two people saving views of different collections touch different lines of the diff.
  const collections: Record<string, unknown> = {};
  for (const key of [...keys].sort()) {
    const views = file.collections[key]?.views ?? [];
    assert(views.length <= CMS_VIEWS_LIMITS.viewsMax, 'serializeCmsViews: views are bounded');
    if (views.length > 0) {
      collections[key] = { views: views.map(viewRecord) };
    }
  }
  return `${JSON.stringify({ version: 1, collections }, undefined, 2)}\n`;
}

function viewRecord(view: CmsView): Record<string, unknown> {
  const record: Record<string, unknown> = {
    id: view.id,
    name: view.name,
    order: view.order,
    hidden: view.hidden,
    pinned: view.pinned,
    widths: view.widths,
    sorts: view.sorts,
    filter: view.filter,
    rowHeight: view.rowHeight,
  };
  if (view.group !== undefined) {
    record['group'] = view.group;
  }
  return record;
}

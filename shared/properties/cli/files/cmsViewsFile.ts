// i18n-ignore-file: the CLI and its MCP tools speak to agents and scripts in English; none of this is interface text.
// `.stacki/cms-views.json`: the saved table views of each CMS collection.
import {
  CMS_VIEW_CONJUNCTIONS,
  CMS_VIEW_DIRECTIONS,
  CMS_VIEW_OPERATORS,
  CMS_VIEW_ROW_HEIGHTS,
  CMS_VIEWS_LIMITS,
  EMPTY_CMS_VIEWS,
  serializeCmsViews,
} from '../../cmsViews';
import { PLATFORM_LIMITS } from '../../../core/limits';
import { parseCmsViews } from '../../cmsViewsParse';
import { arrayOf, field, integer, literal, mapOf, objectOf, oneOf, text, type FieldSchema, type FileSchema } from '../stackiSchema';

const fieldKey = text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 });
const fieldKeys = (description: string): FieldSchema =>
  field(arrayOf(fieldKey, PLATFORM_LIMITS.arrayLengthMax, { unique: true }), description, { required: true });
const sortFields = {
  field: field(fieldKey, 'The field key.', { required: true }),
  direction: field(oneOf(...CMS_VIEW_DIRECTIONS), 'ascending (A to Z, 1 to 9, oldest first) or descending.', { required: true }),
};

/** The app's canonical writer on a document: parsed first, so a document the app refuses throws its reason. */
function serializeCmsViewsDocument(document: Record<string, unknown>): string {
  const parsed = parseCmsViews(document);
  if (!parsed.ok) {
    throw new Error(parsed.error.message);
  }
  return serializeCmsViews(parsed.value);
}

export const CMS_VIEWS_FILE_SCHEMA: FileSchema = {
  id: 'cmsViews',
  file: '.stacki/cms-views.json',
  description:
    "Saved table views of each CMS collection: which fields show, their order, pins and widths, sorts, filters, grouping and row height. A view never changes a schema or an item's content.",
  requires: 'panel:cms',
  metadataKind: 'cmsViews',
  fields: {
    version: field(literal(1), 'The file format version.', { required: true }),
    collections: field(
      mapOf(
        objectOf({
          views: field(
            arrayOf(
              objectOf({
                id: field(text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }), 'Unique within the collection.', { required: true }),
                name: field(text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }), 'The name the view menu shows.', { required: true }),
                order: fieldKeys('Field keys in the order shown; fields not named follow in the schema order.'),
                hidden: fieldKeys('Field keys the view hides.'),
                pinned: fieldKeys('Field keys kept at the start edge while the table scrolls sideways; the title is always pinned.'),
                widths: field(
                  mapOf(integer(CMS_VIEWS_LIMITS.widthPxMin, CMS_VIEWS_LIMITS.widthPxMax), PLATFORM_LIMITS.arrayLengthMax, 'a field key'),
                  'Column widths in pixels by field key.',
                  { required: true },
                ),
                sorts: field(arrayOf(objectOf(sortFields), PLATFORM_LIMITS.arrayLengthMax), 'Sorts applied in turn.', { required: true }),
                filter: field(
                  objectOf({
                    conjunction: field(oneOf(...CMS_VIEW_CONJUNCTIONS), 'Whether every condition (and) or any condition (or) must hold.', {
                      required: true,
                    }),
                    conditions: field(
                      arrayOf(
                        objectOf({
                          id: field(text(PLATFORM_LIMITS.stringUnitsMax, { charsMin: 1 }), 'Unique within the filter.', { required: true }),
                          field: field(fieldKey, 'The field key.', { required: true }),
                          operator: field(oneOf(...CMS_VIEW_OPERATORS), 'The comparison; which apply depends on the field type.', { required: true }),
                          value: field(
                            arrayOf(text(PLATFORM_LIMITS.stringUnitsMax), PLATFORM_LIMITS.arrayLengthMax),
                            'What the field is compared with: one entry for most operators, several for hasAnyOf, hasAllOf and isExactly, none for isEmpty.',
                            { required: true },
                          ),
                        }),
                        PLATFORM_LIMITS.arrayLengthMax,
                      ),
                      'The conditions.',
                      { required: true },
                    ),
                  }),
                  'Which items show.',
                  { required: true },
                ),
                group: field(objectOf(sortFields), 'Items gathered under one heading per value of this field.', { default: 'none' }),
                rowHeight: field(oneOf(...CMS_VIEW_ROW_HEIGHTS), 'How tall rows are; tall wraps long text.', { required: true }),
              }),
              PLATFORM_LIMITS.arrayLengthMax,
            ),
            'The views, the default first.',
            { required: true },
          ),
        }),
        PLATFORM_LIMITS.arrayLengthMax,
        'a collection key: local:<data file> or remote:<connection id>:<collection>',
      ),
      'Saved views by collection.',
      { required: true },
    ),
  },
  empty: { version: EMPTY_CMS_VIEWS.version, collections: {} },
  serialize: serializeCmsViewsDocument,
  commands: [],
  parserSources: ['shared/properties/cmsViews.ts', 'shared/properties/cmsViewsParse.ts'],
};

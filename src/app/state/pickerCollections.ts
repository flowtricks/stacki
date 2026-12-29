// The project's collections as the binding picker lists them: each with the fields its schema declares, read by the CMS
// panel's own schema reader, so the picker and the entry editor never disagree about what a collection holds.
//
// It lives here because src/editor, which draws the fields (entryFields.ts), cannot import a feature.
import type { Data } from '../../../shared/core/boundary';
import { collectionFields } from '../../features/content/contentSchema';
import type { EntryField, PickerCollection } from '../../editor/entryFields';

interface ListedCollection {
  readonly name: string;
  readonly count?: number;
  readonly loaderKind?: string;
  readonly schema?: Data;
}

export function pickerCollection(collection: ListedCollection): PickerCollection {
  const fields = declaredFields(collection.schema);
  return {
    name: collection.name,
    ...(collection.count === undefined || !countsEntries(collection.loaderKind) ? {} : { count: collection.count }),
    ...(fields === undefined ? {} : { fields }),
  };
}

// Main counts the entries of Astro's own two loaders from the project's files. Any other reads 0 there, which is "not
// known", and calling its entries empty would be wrong.
function countsEntries(loaderKind: string | undefined): boolean {
  return loaderKind === undefined || loaderKind === 'glob' || loaderKind === 'file';
}

// Undefined where the schema does not name one set of fields: none, one that holds anything, one whose entries differ in
// kind (a union), or one the reader does not understand. The picker then shows what it read from an entry.
function declaredFields(schema: Data | undefined): readonly EntryField[] | undefined {
  if (schema === undefined) {
    return undefined;
  }
  try {
    const { fields } = collectionFields(schema);
    return fields.length === 0 ? undefined : fields;
  } catch (error: unknown) {
    void error;
    return undefined;
  }
}

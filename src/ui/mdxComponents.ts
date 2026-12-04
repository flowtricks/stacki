// The project's components, for an MDX body's component blocks: their props (what a block's card edits) and their
// files (what an inserted block imports). The shell holds the project scan and provides it around the CMS panes; a
// rich text field anywhere else gets an empty list and edits a component's props as the attributes it already has.
import { createContext } from 'react';
import type { ScanComponent } from '../../shared/properties/projectScan';
import { foldForSearch } from './dropdownSearch';

export const MdxComponentsContext = createContext<readonly ScanComponent[]>([]);

/** The components an MDX body can insert: the project's own files, not layouts and not a package's. */
export function insertableComponents(components: readonly ScanComponent[]): readonly ScanComponent[] {
  return components
    .filter((component) => component.isLayout !== true)
    .filter((component) => component.file !== undefined)
    .filter((component) => /^[A-Z]\w*$/.test(component.name));
}

/** A row of the Component menu: the component and the folder heading it sits under. */
export interface ComponentPickerRow {
  readonly component: ScanComponent;
  readonly folder: string;
}

/**
 * The Component menu's rows for a folded query (`foldForSearch`): grouped by folder in name order, as the Components
 * panel lists them, then each folder's components by name. A query keeps the components whose name or folder holds
 * it, a name that starts with it first within its folder.
 */
export function componentPickerRows(components: readonly ScanComponent[], query: string): readonly ComponentPickerRow[] {
  const rows = insertableComponents(components)
    .filter((component) => query === '' || foldForSearch(`${component.name} ${component.folder}`).includes(query))
    .map((component) => ({ component, folder: component.folder }));
  const starts = (row: ComponentPickerRow): number => (query !== '' && foldForSearch(row.component.name).startsWith(query) ? 0 : 1);
  return [...rows].sort(
    (first, second) => first.folder.localeCompare(second.folder) || starts(first) - starts(second) || first.component.name.localeCompare(second.component.name),
  );
}

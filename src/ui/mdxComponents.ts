// The project's components, for an MDX body's component blocks: their props (what a block's card edits) and their
// files (what an inserted block imports). The shell holds the project scan and provides it around the CMS panes; a
// rich text field anywhere else gets an empty list and edits a component's props as the attributes it already has.
import { createContext } from 'react';
import type { ScanComponent } from '../../shared/properties/projectScan';

export const MdxComponentsContext = createContext<readonly ScanComponent[]>([]);

/** The components an MDX body can insert: the project's own files, not layouts and not a package's. */
export function insertableComponents(components: readonly ScanComponent[]): readonly ScanComponent[] {
  return components
    .filter((component) => component.isLayout !== true)
    .filter((component) => component.file !== undefined)
    .filter((component) => /^[A-Z]\w*$/.test(component.name));
}

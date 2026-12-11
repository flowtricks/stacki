// The file's image imports as picker rows. The data tree leaves media out (it
// lists data), so a chip bound to `inline1` used to read "not in scope" in the
// very picker it opened. These rows close that gap: each image import the
// frontmatter makes is a root in the frontmatter group's "Imports" part, after
// the frontmatter's own values (the picker draws it nested under the frontmatter heading), so the picker can reveal it and an image field
// can pick it.
//
// Component imports are left out on purpose: a component is placed on the
// page, and a binding to one would print the component itself into a field.

import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { assert } from '../../../shared/core/assert';
import type { DataContext } from '../../editor/dataScope';
import type { TreeNode } from '../../editor/dataSample';
import type { ImportLike } from '../../editor/dataSource';
import { dataTree } from '../../editor/dataSuggest';
import { kindOfImport } from '../../ui/chipKind/chipScope';
import { IMPORTS_PART } from '../../editor/dataParts';
import { isSourceSection } from './dataPickerModel';

/** At most this many import rows: a frontmatter with more is generated, and the rest stay reachable by writing them. */
export const IMPORT_ROWS_MAX = PLATFORM_LIMITS.arrayLengthMax;

/** The tree a binding picker draws: dataTree, with the file's image imports after its own values. */
export function pickerTree(context: DataContext | undefined): TreeNode[] {
  const tree = dataTree(context);
  return withImportRoots(tree, context?.imports ?? []);
}

/** `tree` with one row per image import no root already names, placed before the groups the file does not read yet. */
export function withImportRoots(tree: readonly TreeNode[], imports: readonly ImportLike[]): TreeNode[] {
  const taken = new Set(tree.map((node) => node.path));
  const rows: TreeNode[] = [];
  for (const imp of imports.slice(0, IMPORT_ROWS_MAX)) {
    const row = importRow(imp, taken);
    if (row !== undefined) {
      taken.add(row.path);
      rows.push(row);
    }
  }
  assert(rows.length <= IMPORT_ROWS_MAX, 'withImportRoots: import rows are bounded');
  const at = tree.findIndex((node) => isSourceSection(node.section));
  const cut = at < 0 ? tree.length : at;
  const out = [...tree.slice(0, cut), ...rows, ...tree.slice(cut)];
  assert(out.length === tree.length + rows.length, 'withImportRoots: every root is kept');
  return out;
}

function importRow(imp: ImportLike, taken: ReadonlySet<string>): TreeNode | undefined {
  const name = imp.name ?? '';
  if (name === '') {
    return undefined;
  }
  if (taken.has(name)) {
    return undefined;
  }
  const value = kindOfImport(imp);
  if (value === undefined) {
    return undefined;
  }
  if (value.kind !== 'image') {
    return undefined;
  }
  const importSpec = value.source === undefined || value.source === '' ? {} : { importSpec: value.source };
  return { path: name, key: name, kind: 'image', preview: value.detail ?? '', children: undefined, section: 'frontmatter', part: IMPORTS_PART, ...importSpec };
}

// Renaming an import's binding or a variable, and every use of it in this file: the variable rename's own scope
// analysis (shared/engine/variableRename.ts), which reads the frontmatter and each piece of template code as code,
// so an inner `(arrow) =>` or a loop's own `item` of the same name is never touched, and which now also renames a
// component's open and close tags. It runs on the file with import attributes masked (importAttributes.ts), and its
// changes are applied to the file as written, so a JSON import's `with { type: "json" }` stays byte for byte.
import { assert } from '../../core/assert';
import { bindingRenameChanges, type FileCode } from '../variableRename';
import { newNameProblem, takenNames } from './bindingNames';
import { maskedFile } from './readInventory';
import type { FrontmatterInventory, ManagerPlan } from './managerTypes';

/** Renames `from` to `to` across the file: its declaration, every read, and every tag it is drawn as. */
export function planRenameBinding(file: FileCode, inventory: FrontmatterInventory, rename: { readonly from: string; readonly to: string }): ManagerPlan {
  assert(rename.from !== '', 'A rename names what it renames');
  if (rename.from === rename.to) {
    return { ok: false, problem: { code: 'no-change' } };
  }
  if (!inventory.valid) {
    return { ok: false, problem: { code: 'frontmatter-invalid' } };
  }
  const drawn = inventory.usages.get(rename.from)?.some((usage) => usage.form === 'tag') === true || inventory.codeTags.has(rename.from);
  const problem = newNameProblem(rename.to, { taken: takenNames(inventory), tag: drawn });
  if (problem !== undefined) {
    return { ok: false, problem };
  }
  const planned = bindingRenameChanges(maskedFile(file), rename);
  if (!planned.ok) {
    return { ok: false, problem: { code: 'rename-refused', problem: planned.problem } };
  }
  return { ok: true, changes: planned.changes };
}

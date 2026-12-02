// The one entry every Frontmatter manager edit goes through: the operation planned against the page as it is,
// then the write guard (writeGuard.ts). Desktop runs it inside a gesture, so it is planned again against the bytes
// the edit is sent to; Studio runs it on its document's text. An operation names an import by its order and its
// source together, so an edit planned against an older text cannot land on a different import.
import type { FileCode } from '../variableRename';
import { planAddImport, type NewImport } from './addImport';
import { planAddVariable, type NewVariableKind } from './addVariable';
import { readInventory } from './readInventory';
import { planRemoveImport, planRemoveVariable } from './removeBinding';
import { planRenameBinding } from './renameBinding';
import { planMoveImport, planMoveVariable } from './reorderStatement';
import { planSwitchSource } from './switchSource';
import { planValueEdit } from './valueEdit';
import { guardedText } from './writeGuard';
import type { FrontmatterInventory, ManagerPlan, ManagerProblem } from './managerTypes';

/** An import as an operation names it. */
export interface ImportRef {
  readonly order: number;
  readonly spec: string;
}

export type ManagerOperation =
  | { readonly kind: 'rename'; readonly from: string; readonly to: string }
  | { readonly kind: 'remove-import'; readonly entry: ImportRef; readonly withUses: boolean }
  | { readonly kind: 'remove-variable'; readonly name: string; readonly withUses: boolean }
  | { readonly kind: 'switch-source'; readonly entry: ImportRef; readonly spec: string }
  | { readonly kind: 'move-import'; readonly from: ImportRef; readonly to: ImportRef }
  | { readonly kind: 'move-variable'; readonly from: string; readonly to: string }
  | { readonly kind: 'add-import'; readonly entry: NewImport }
  | { readonly kind: 'add-variable'; readonly variableKind: NewVariableKind }
  | { readonly kind: 'value'; readonly name: string; readonly text: string };

export type ManagerEditResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: ManagerProblem };

/** The page `operation` makes of `file`, guarded, or why it is refused. */
export function planManagerEdit(file: FileCode, operation: ManagerOperation): ManagerEditResult {
  const inventory = readInventory(file);
  if (inventory.frontmatter === undefined) {
    return { ok: false, problem: { code: 'not-found' } };
  }
  const plan = planned(file, inventory, operation);
  if (!plan.ok) {
    return plan;
  }
  return guardedText(file, plan.changes);
}

function planned(file: FileCode, inventory: FrontmatterInventory, operation: ManagerOperation): ManagerPlan {
  switch (operation.kind) {
    case 'rename':
      return planRenameBinding(file, inventory, operation);
    case 'remove-import':
      return stale(inventory, operation.entry) ?? planRemoveImport(file, inventory, operation.entry.order, { withUses: operation.withUses });
    case 'remove-variable':
      return planRemoveVariable(file, inventory, operation.name, { withUses: operation.withUses });
    case 'switch-source':
      return stale(inventory, operation.entry) ?? planSwitchSource(inventory, operation.entry.order, operation.spec);
    case 'move-import':
      return (
        stale(inventory, operation.from) ??
        stale(inventory, operation.to) ??
        planMoveImport(file.source, inventory, { from: operation.from.order, to: operation.to.order })
      );
    case 'move-variable':
      return planMoveVariable(file.source, inventory, operation);
    case 'add-import':
      return planAddImport(file.source, inventory, operation.entry);
    case 'add-variable':
      return planAddVariable(file.source, inventory, operation.variableKind);
    case 'value':
      return planValueEdit(file.source, inventory, operation);
    default: {
      const exhaustive: never = operation;
      return exhaustive;
    }
  }
}

// An import that is no longer at its order with its source: the page changed under the edit.
function stale(inventory: FrontmatterInventory, entry: ImportRef): ManagerPlan | undefined {
  return inventory.imports[entry.order]?.spec === entry.spec ? undefined : { ok: false, problem: { code: 'not-found' } };
}

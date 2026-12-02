// A Frontmatter manager edit as a gesture of the page writer: one `code-patch` request, so it is one write and one
// undo step through the same queue, preflight and file guard as every canvas edit. The operation is planned again
// against the bytes the request is sent to (an earlier gesture may have changed them since the panel checked it),
// guarded again there (shared/engine/frontmatterManager/writeGuard.ts), and a plan that no longer holds sends
// nothing rather than half an edit.
import { assert } from '../../shared/core/assert';
import { diffCodePatch } from '../../shared/engine/codePatch';
import type { Edit } from '../../shared/engine/editRequest';
import { planManagerEdit, type ManagerEditResult, type ManagerOperation } from '../../shared/engine/frontmatterManager/managerEdit';
import type { FileCode } from '../../shared/engine/variableRename';
import type { EditorModel } from './pageView';
import type { EditGesture } from './pageEdits';
import { predictedRename } from './predictedRename';

/** The gesture for `operation`, checked first against `file`: the plan's refusal when it would not be written. */
export function frontmatterManagerGesture(
  file: FileCode,
  operation: ManagerOperation,
): { readonly ok: true; readonly gesture: EditGesture } | { readonly ok: false; readonly result: Extract<ManagerEditResult, { readonly ok: false }> } {
  const checked = planManagerEdit(file, operation);
  if (!checked.ok) {
    return { ok: false, result: checked };
  }
  assert(checked.text !== file.source, 'A planned edit changes the page');
  const gesture: EditGesture = {
    coalesceKey: operation.kind === 'value' ? `frontmatter-value:${operation.name}` : undefined,
    urgency: operation.kind !== 'value',
    stream: undefined,
    request: (_refOf, origin) => {
      const planned = origin.source === file.source ? checked : planManagerEdit(origin, operation);
      if (!planned.ok) {
        return undefined;
      }
      const patch = diffCodePatch(origin.source, planned.text);
      if (!patch.ok || patch.value.length === 0) {
        return undefined;
      }
      const edit: Edit = { tag: 'code-patch', hunks: patch.value };
      return [edit];
    },
    // The page is parsed again once the patch lands; until then a rename shows its new name and the rest shows as it was.
    apply: (model: EditorModel) => (operation.kind === 'rename' ? predictedRename(model, operation) : model),
  };
  return { ok: true, gesture };
}

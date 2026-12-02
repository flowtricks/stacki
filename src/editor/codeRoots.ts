// The markup code returns stays as many pieces as the code has places for. A function the template calls
// (FunctionNode) and a loop whose callback is code (`bodyParts`) keep the person's code as parts around each piece
// of markup it returns: one part more than pieces. A gesture that takes a piece away (Delete, Cut, a move out) or
// adds one beside it (Duplicate, Paste, a drop) would leave a `return` with nothing to return, or markup outside any
// `return`, and no write can say that; editing inside a piece, or wrapping it, keeps the count. The app refuses such a
// gesture before it is queued (appHistory.ts, commitEdit), and the planner refuses it on the bytes
// (shared/engine/planTree.ts, returnedByFunction).
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import type { EditorModel, EditorNode } from './pageView';

/** Whether every piece of code-returned markup in `model` still has its place in the code. */
export function codeRootsKept(model: EditorModel): boolean {
  const pending: EditorNode[] = [...model.nodes];
  for (let index = 0; index < pending.length; index++) {
    assert(index < LIMITS.treeNodesMax, 'codeRootsKept: the tree is bounded');
    const node = pending[index];
    assert(node !== undefined, 'codeRootsKept: the visit index is in bounds');
    const parts = codeParts(node);
    if (parts !== undefined && parts.length !== (node.children?.length ?? 0) + 1) {
      return false;
    }
    pending.push(...(node.children ?? []));
  }
  return true;
}

function codeParts(node: EditorNode): readonly string[] | undefined {
  if (node.kind === 'function') {
    return node.parts;
  }
  return node.kind === 'map' ? node.bodyParts : undefined;
}

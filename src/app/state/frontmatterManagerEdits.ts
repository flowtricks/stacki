// The Frontmatter manager's one writer in Desktop: an operation checked against the page's origin, then committed
// as a gesture through the history's commitEdit, the same single page-write path every canvas edit takes (one
// undo step, the edit queue, main's preflight and its file guards). A refusal comes back as the planner's reason.
import { useCallback } from 'react';
import type { ManagerOperation } from '../../../shared/engine/frontmatterManager/managerEdit';
import type { ManagerProblem } from '../../../shared/engine/frontmatterManager/managerTypes';
import { frontmatterManagerGesture } from '../../editor/frontmatterManagerGesture';
import type { useCoreState } from './appLifecycle';
import type { useHistory } from './appNodeEdits';

export function useFrontmatterManagerEdits(coreState: ReturnType<typeof useCoreState>, history: ReturnType<typeof useHistory>) {
  const { pageStateRef } = coreState;
  const { commitEdit } = history;
  const applyFrontmatterOperation = useCallback(
    (operation: ManagerOperation): ManagerProblem | undefined => {
      const state = pageStateRef.current.pageState;
      const origin = state?.editable ? state.origin : undefined;
      if (origin === undefined) {
        return { code: 'not-found' };
      }
      const built = frontmatterManagerGesture(origin, operation);
      if (!built.ok) {
        return built.result.problem;
      }
      return commitEdit(built.gesture) ? undefined : { code: 'not-found' };
    },
    [commitEdit, pageStateRef],
  );
  return { applyFrontmatterOperation };
}

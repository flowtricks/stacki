// Where ⌘[ and ⌘] move a node: past the one sibling row above or below it, and never out of its parent.
// Counted in Navigator rows, not in tree nodes, because a press has to do something the person can see: a
// comment folded into the row it labels goes with that row, and whitespace between two elements is no row.
// Pure: the tree in, the place out, in the terms a Navigator drop uses (the index counts the list as it is).
import { labelsNode } from '../../../shared/page/leadingNote';
import { findParentNode } from '../../editor/editorTree';
import { blank, type InsertPlace } from '../../editor/insertGestures';
import type { EditorNode } from '../../editor/pageView';
import type { SiblingStep } from '../../editor/siblingShortcuts';
import { navigatorHostsDrop } from '../../features/structure/navigatorDrop';

/** The place one step away, or undefined at either end and where the siblings are JavaScript rather than markup. */
export function siblingStepPlace(nodes: readonly EditorNode[], nodeId: string, step: SiblingStep): InsertPlace | undefined {
  const parent = findParentNode(nodes, nodeId);
  // A condition's branches are its children, and no branch may change places with the other.
  if (parent?.kind === 'cond') {
    return undefined;
  }
  if (parent !== undefined && !navigatorHostsDrop(parent)) {
    return undefined;
  }
  const siblings = parent === undefined ? nodes : (parent.children ?? []);
  const index = siblings.findIndex((sibling) => sibling.id === nodeId);
  if (index < 0) {
    return undefined; // The selection's node is gone: an edit outside Stacki took it.
  }
  const landing = step === 'earlier' ? indexEarlier(siblings, index) : indexLater(siblings, index);
  return landing === undefined ? undefined : { parentId: parent?.id, index: landing };
}

// Before the row above: before that row's label, when it has one.
function indexEarlier(siblings: readonly EditorNode[], index: number): number | undefined {
  const top = isLabelled(siblings, index) ? index - 1 : index;
  for (let above = top - 1; above >= 0; above--) {
    const sibling = siblings[above];
    if (sibling !== undefined && !blank(sibling)) {
      return isLabelled(siblings, above) ? above - 1 : above;
    }
  }
  return undefined;
}

// After the row below: past the label and the node it labels, when the row has one.
function indexLater(siblings: readonly EditorNode[], index: number): number | undefined {
  const offset = siblings.slice(index + 1).findIndex((sibling) => !blank(sibling));
  if (offset < 0) {
    return undefined;
  }
  const below = index + 1 + offset;
  return isLabelled(siblings, below + 1) ? below + 2 : below + 1;
}

/** Whether the node at `index` has a comment folded into its row. */
function isLabelled(siblings: readonly EditorNode[], index: number): boolean {
  const note = siblings[index - 1];
  const node = siblings[index];
  if (note === undefined || node === undefined) {
    return false;
  }
  return labelsNode(note.kind, node.kind);
}

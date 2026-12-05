// Which nodes of the open file answer for their own words on the canvas.
//
// A Fragment and a loop put no element on the page. When what one renders is
// words alone (`<Fragment set:html={text} />` in a Paragraph, a loop of names),
// the browser names the element around the words, and the canvas could not
// select the Fragment or the loop: its outline was drawn from the Navigator and
// nothing on the canvas reached it. The frame measures those words and lets them
// select their holder (electron/preload/frameUnionTarget.ts), but the page alone
// cannot tell such words from a text node written beside a block sibling, which
// stays its element's. So the editor, which knows the kinds, names the holders.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { TreeView } from '../../editor/treeView';

/** The canvas paths (`prefix` + index trail) of every Fragment and loop in `nodes`, in document order. */
export function wordHolderPaths(nodes: readonly TreeView[] | undefined, prefix: string): readonly string[] {
  const out: string[] = [];
  // Iterative, so a deep page costs no stack; the stack holds what is still to visit, last child first.
  const pending: { readonly node: TreeView; readonly trail: string }[] = [];
  const pushChildren = (list: readonly TreeView[] | undefined, trail: string): void => {
    const children = list ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      assert(child !== undefined, 'wordHolderPaths: an index below the length names a child');
      pending.push({ node: child, trail: trail === '' ? String(index) : `${trail}.${index}` });
    }
  };
  pushChildren(nodes, '');
  let visited = 0;
  while (pending.length > 0) {
    const entry = pending.pop();
    assert(entry !== undefined, 'wordHolderPaths: a non-empty stack has a top');
    visited += 1;
    assert(visited <= LIMITS.treeNodesMax, 'wordHolderPaths: a tree holds a bounded number of nodes');
    if (holdsWords(entry.node)) {
      out.push(prefix + entry.trail);
    }
    pushChildren(entry.node.children, entry.trail);
  }
  return out;
}

function holdsWords(node: TreeView): boolean {
  if (node.kind === 'map') {
    return true;
  }
  // As isFragmentNode reads a page node (liveClasses.ts): `<Fragment>` is parsed as a component or an element.
  if (node.kind === 'component' || node.kind === 'element') {
    return node.name === 'Fragment';
  }
  return false;
}

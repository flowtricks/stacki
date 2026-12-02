// Walking the page tree the parser gave, for the manager's reads: a node's children, every node in order, and where
// a node is written. Bounded by the tree's own bounds.
import { assert } from '../../core/assert';
import { LIMITS } from '../../core/limits';
import type { PageNode } from '../../page/pageNode';
import type { Span } from './managerTypes';

/** The nodes directly inside `node`. */
export function childrenOf(node: PageNode): readonly PageNode[] {
  switch (node.kind) {
    case 'element':
    case 'component':
      return node.children ?? [];
    case 'branch':
    case 'map':
    case 'function':
    case 'cond':
    case 'chunk-group':
      return node.children;
    case 'text':
    case 'raw':
    case 'expr':
    case 'raw-line':
    case 'comment':
      return [];
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

/** Every node of the tree, parents before children. */
export function allNodes(nodes: readonly PageNode[]): readonly PageNode[] {
  const pending = [...nodes];
  // Every node is visited once; the tree's node bound bounds the loop.
  for (let at = 0; at < pending.length; at++) {
    assert(at < LIMITS.treeNodesMax, 'A page tree stays inside its node bound');
    const node = pending[at];
    assert(node !== undefined, 'A pending node is there');
    pending.push(...childrenOf(node));
  }
  return pending;
}

/** Where a node is written, or undefined for a node the parse did not place. */
export function rangeOf(node: PageNode): Span | undefined {
  return node.start === undefined || node.end === undefined ? undefined : { from: node.start, to: node.end };
}

// The Properties panel's template walks (reads, renames, removals, variant
// instances) read a page through Stacki's own template reader
// (electron/parse/astroTemplateTree.ts), never the Astro compiler, whose
// WebAssembly heap ran out on pages of a few hundred kilobytes. Each walk is
// bounded by the number of nodes the reader built, never by a fixed page size:
// a page is user content and may be any size (AGENTS.md rule 11). Positions
// are UTF-16 offsets into the source, so a walk slices the text it read.
import { assert } from '../../shared/core/assert';
import type { Result } from '../../shared/core/result';
import { parseTemplateTree, type TemplateNode, type TemplateTree } from '../parse/astroTemplateTree';

export type { TemplateAttribute, TemplateNode, TemplateTree } from '../parse/astroTemplateTree';

/** The template's tree and its node count, or where and why it cannot be read. */
export function parseCountedTemplate(source: string): Result<TemplateTree> {
  const tree = parseTemplateTree(source);
  if (tree.ok) {
    assert(tree.value.nodeCount >= 1, 'parseCountedTemplate: the root is counted');
    assert(tree.value.root.type === 'root', 'parseCountedTemplate: the tree starts at its root');
  }
  return tree;
}

/**
 * The template's children, queued for a walk: a loop, not `push(...children)`,
 * because a spread of hundreds of thousands of children overflows the
 * argument limit. `budget` is the template's node count; a queue that outgrows
 * it would mean a node was reached twice.
 */
export function queueTemplateChildren<T>(pending: T[], children: readonly TemplateNode[], budget: number, entry: (child: TemplateNode) => T): void {
  assert(Number.isSafeInteger(budget), 'queueTemplateChildren: the budget is an integer');
  for (const child of children) {
    pending.push(entry(child));
  }
  assert(pending.length <= budget, 'queueTemplateChildren: a walk queues no more nodes than the template has');
}

// The index of the last entry at or below `value` in an ascending list, or -1.
function lastAtOrBefore(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  // Binary search: the range halves each step, so it ends within log2(length) + 1 steps.
  const stepsMax = Math.ceil(Math.log2(sorted.length + 1)) + 1;
  for (let steps = 0; low < high; steps += 1) {
    assert(steps <= stepsMax, 'lastAtOrBefore: a binary search halves its range');
    const middle = low + Math.floor((high - low) / 2);
    const entry = sorted[middle];
    assert(entry !== undefined, 'lastAtOrBefore: the middle is in range');
    if (entry <= value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low - 1;
}

// The line starts of the source read last: a walk asks for many lines of one source in a row, so one entry is the
// whole cache, and a new source replaces it instead of growing a store.
let lastLines: { readonly source: string; readonly starts: readonly number[] } | undefined;

/** The 1-based line holding a UTF-16 offset into `source`: a binary search over line starts found in one pass. */
export function sourceLineAt(source: string, position: number): number {
  assert(position >= 0, 'A line is asked for inside the source');
  assert(position <= source.length, 'A line is asked for inside the source');
  if (lastLines?.source !== source) {
    const starts = [0];
    for (let index = source.indexOf('\n'); index >= 0; index = source.indexOf('\n', index + 1)) {
      starts.push(index + 1);
    }
    lastLines = { source, starts };
  }
  // A newline at `position` itself still ends the line before it: only starts at or before `position` count.
  const line = lastAtOrBefore(lastLines.starts, position) + 1;
  assert(line >= 1, 'sourceLineAt: lines are 1-based');
  assert(line <= lastLines.starts.length, 'sourceLineAt: the line exists');
  return line;
}

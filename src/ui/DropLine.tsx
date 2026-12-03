// The insertion line every reorderable list draws where a dragged row would land: the Navigator's and Pages' drop
// gaps (TreeDragDrop.tsx), the Roles tab's pinned apps (RolePinnedApps.tsx), list fields, the CMS, loop settings,
// the Variables sheet and the Frontmatter manager. One component and one rule (styles.css `.drop-indicator`) so the
// accent, thickness, rounded ends and glow match wherever a row is dropped. The rule is the owner's: a list is
// reordered by dragging, and the drop is shown by this line between rows, never by a row's border, outline or fill
// (docs/ui-conventions.md, .claude/skills/reorder-by-drag/SKILL.md).
//
// It is absolutely placed in the centre of its container, so it never moves layout and never becomes a drop target.
import { assert } from '../../shared/core/assert';

export function DropLine() {
  return <div className="drop-indicator" aria-hidden="true" />;
}

/** Which edge of a row a drop line is drawn on. */
export type DropEdge = 'before' | 'after';

/**
 * The line on one edge of a row: a zero-height gap (styles.css `.drop-gap`) at the row's top or bottom, starting
 * where the row starts, so a nested list's line is indented with its rows. The row must be a positioned box
 * (relative, absolute or sticky); the row's own fill, border and size never change.
 */
export function DropGap({ edge }: { readonly edge: DropEdge }) {
  return (
    <span className={`drop-gap is-${edge}`} aria-hidden="true">
      <DropLine />
    </span>
  );
}

/**
 * Which edge of row `index` carries the line for a drag whose landing gap is `gap` (0 before the first row, `count`
 * after the last), or undefined. Every gap is drawn once: on the row it precedes, or under the last row for the end,
 * so the line sits between rows exactly where the row would land, never on two rows at once.
 */
export function dropEdgeOf(index: number, gap: number | undefined, count: number): DropEdge | undefined {
  assert(Number.isSafeInteger(index), 'dropEdgeOf: the row index is an integer');
  assert(index >= 0, 'dropEdgeOf: the row is one of the list');
  assert(index < count, 'dropEdgeOf: the row is one of the list');
  if (gap === undefined) {
    return undefined;
  }
  assert(gap >= 0, 'dropEdgeOf: the gap is inside the list');
  assert(gap <= count, 'dropEdgeOf: the gap is inside the list');
  if (gap === index) {
    return 'before';
  }
  if (gap === count) {
    return index === count - 1 ? 'after' : undefined;
  }
  return undefined;
}

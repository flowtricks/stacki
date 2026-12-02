// Which row a picker opened from a chip reveals. A chip holds what its field
// is written as (`services?.[0].data.title`, `Astro.props.heading`, `inline1`,
// `a ? b : c`); the tree keys its rows by plain paths (`services[0].data.title`,
// `heading`). This turns the first into the second, or into nothing when the
// expression is not a path at all, so the picker opens ON the value a chip
// reads and selects nothing (and says nothing) for one it computes.
//
// Pure, so the tests can pin every odd expression without a renderer.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { CHIP_KIND_LIMITS, parseChipPath } from '../../ui/chipKind/chipKind';

/** The parts of a picker row a reveal reads. */
export interface RevealNode {
  readonly path: string;
  readonly section?: string | undefined;
  readonly children: readonly RevealNode[] | undefined;
}

/**
 * The tree path the picker reveals for `expression`, or undefined when there is
 * none to reveal: no expression, or one that is not a plain path (a call, a
 * ternary, arithmetic). A plain path the tree does not hold is still returned,
 * so the picker can mark it where it belongs (DataPicker's withCurrent).
 */
export function revealPathOf(expression: string | undefined, tree: readonly RevealNode[]): string | undefined {
  const text = (expression ?? '').trim();
  if (text.length === 0) {
    return undefined;
  }
  // Past the chip resolver's own bound a chip reads as an expression, so the picker reveals nothing either.
  if (text.length > CHIP_KIND_LIMITS.expressionCharsMax) {
    return undefined;
  }
  const parsed = parseChipPath(text);
  if (parsed === undefined) {
    return undefined;
  }
  assert(parsed.key.length > 0, 'revealPathOf: a parsed path has a key');
  const paths = treePaths(tree);
  if (paths.has(parsed.key)) {
    return parsed.key;
  }
  // `Astro.props.heading` is the prop the picker lists as `heading` (its props group).
  const prop = propPathOf(parsed.root, parsed.key);
  if (prop !== undefined) {
    if (paths.has(prop) || paths.has(prop.split(/[.[]/)[0] ?? '')) {
      return prop;
    }
  }
  // `inline1.src` reads a member of an imported image, whose row has no fields of its own: the import is the row.
  const imported = tree.find((node) => node.section === IMPORTS_SECTION && node.path === parsed.root);
  if (imported !== undefined) {
    return imported.path;
  }
  return parsed.key;
}

/** The picker's group of the file's imports (pickerImports.ts), listed after its frontmatter. */
export const IMPORTS_SECTION = 'imports';

// `Astro.props.x…` as the props group keys it: `x…`. Undefined for any other path.
function propPathOf(root: string, key: string): string | undefined {
  const prefix = 'Astro.props.';
  if (root !== 'Astro') {
    return undefined;
  }
  if (!key.startsWith(prefix)) {
    return undefined;
  }
  const rest = key.slice(prefix.length);
  return rest.length === 0 ? undefined : rest;
}

/** Every row path of `tree`, at most treeNodesMax of them, walked without recursion. */
export function treePaths(tree: readonly RevealNode[]): ReadonlySet<string> {
  const paths = new Set<string>();
  const pending: RevealNode[] = [...tree];
  for (let visited = 0; pending.length > 0; visited++) {
    if (visited < LIMITS.treeNodesMax) {
      const node = pending.pop();
      assert(node !== undefined, 'treePaths: a queued node');
      paths.add(node.path);
      for (const child of node.children ?? []) {
        pending.push(child);
      }
    } else {
      break;
    }
  }
  assert(paths.size <= LIMITS.treeNodesMax, 'treePaths: node limit');
  return paths;
}

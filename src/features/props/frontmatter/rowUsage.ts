// How often a row's names are used, worded for the head of its menu: reads for an asset, a file or a variable,
// instances for a component, and the first few places, each a line number and its code. Read from the inventory's one
// usage pass, so a redraw counts nothing again.
import type { FrontmatterInventory, Usage } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import { assert } from '../../../../shared/core/assert';
import type { Translator } from '../../../lib/i18n/localeContext';

/** Places quoted at the head of a row's menu; the count above them stays exact. */
export const USAGE_LINES_MAX = 8;

export interface RowUsage {
  readonly count: number;
  /** `Used 3 times`, `2 instances`, or `Not used on this page`. */
  readonly label: string;
  /** The first lines that use it, in file order, one entry per line, at most USAGE_LINES_MAX. */
  readonly listed: readonly Usage[];
  /** `and 4 more` when uses fall outside the lines listed; undefined when every use is on a listed line. */
  readonly more: string | undefined;
}

/** Every listed use of `names`, in file order. */
export function usagesOf(inventory: FrontmatterInventory, names: readonly string[]): readonly Usage[] {
  const all = names.flatMap((name) => inventory.usages.get(name) ?? []);
  return all.sort((first, second) => first.span.from - second.span.from).slice(0, FRONTMATTER_MANAGER_LIMITS.usagesListedMax);
}

/** The exact count of uses of `names`. */
export function usageCount(inventory: FrontmatterInventory, names: readonly string[]): number {
  return names.reduce((total, name) => total + (inventory.usageCounts.get(name) ?? 0), 0);
}

export function rowUsage(
  inventory: FrontmatterInventory,
  names: readonly string[],
  options: { readonly translate: Translator; readonly instances: boolean },
): RowUsage {
  const { translate } = options;
  const count = usageCount(inventory, names);
  assert(Number.isSafeInteger(count), 'A usage count is a whole number');
  assert(count >= 0, 'A usage count is never negative');
  // Three reads on one line are one line to look at: each line is listed once, and the count stays exact.
  const lines = count === 0 ? [] : linesOf(usagesOf(inventory, names));
  const listed = lines.slice(0, USAGE_LINES_MAX).map((line) => line.first);
  const covered = lines.slice(0, USAGE_LINES_MAX).reduce((total, line) => total + line.uses, 0);
  assert(covered <= count, 'The listed lines hold no more uses than the count');
  const label =
    count === 0
      ? translate('frontmatter.unused')
      : options.instances
        ? translate('frontmatter.usage.instances', { count })
        : translate('frontmatter.usage.times', { count });
  const more = count > covered && listed.length > 0 ? translate('frontmatter.delete.more', { count: count - covered }) : undefined;
  return { count, label, listed, more };
}

/** Uses grouped by line, in file order: the first use on each line and how many share it. */
function linesOf(usages: readonly Usage[]): readonly { readonly first: Usage; readonly uses: number }[] {
  const lines: { first: Usage; uses: number }[] = [];
  for (const usage of usages) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.first.line === usage.line) {
      last.uses += 1;
    } else {
      lines.push({ first: usage, uses: 1 });
    }
  }
  assert(lines.length <= usages.length, 'Grouping by line never adds lines');
  return lines;
}

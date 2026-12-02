// How often a row's names are used, worded for its count and its tooltip: reads for an asset, a file or a variable,
// instances for a component. Read from the inventory's one usage pass, so a redraw counts nothing again.
import type { FrontmatterInventory, Usage } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';
import type { Translator } from '../../../lib/i18n/localeContext';
import type { RowUsage } from './ManagedRow';

/** Lines quoted in a tooltip; the count above them stays exact. */
const TOOLTIP_LINES_MAX = 8;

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
  const listed = usagesOf(inventory, names);
  const label = options.instances ? translate('frontmatter.usage.instances', { count }) : translate('frontmatter.usage.times', { count });
  const lines = listed.slice(0, TOOLTIP_LINES_MAX).map((usage) => translate('frontmatter.usage.line', { line: usage.line, excerpt: usage.excerpt }));
  if (count > lines.length && lines.length > 0) {
    lines.push(translate('frontmatter.delete.more', { count: count - lines.length }));
  }
  return { count, label, where: lines.length === 0 ? undefined : lines.join('\n') };
}

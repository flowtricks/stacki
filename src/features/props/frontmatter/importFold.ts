// Which file imports belong to one variable alone. `import { getServices } from "@/utils/content.ts"` read only by
// `const services = await getServices()` is one thing to the person, not two: the import is left out of Other files and
// shown with the variable (its menu offers what the import row offered, its tip names the file). An import read
// anywhere else too (the template, another variable, other frontmatter code) keeps its own row.
//
// Decided from the inventory's one usage pass (rowUsage.ts): every use of every name the import binds must lie inside a
// single variable's declaration. A list of uses cut short at its bound cannot prove that, so such an import keeps its
// row.
import { assert } from '../../../../shared/core/assert';
import { sectionOf } from '../../../../shared/engine/frontmatterManager/importGroup';
import type { FrontmatterInventory, ManagedImport } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { usageCount } from './rowUsage';

/** The file imports each variable holds alone, by variable name; the imports not listed keep their own rows. */
export function foldedImports(inventory: FrontmatterInventory): ReadonlyMap<string, readonly ManagedImport[]> {
  const folded = new Map<string, ManagedImport[]>();
  for (const entry of inventory.imports) {
    const owner = soleVariableOf(inventory, entry);
    if (owner !== undefined) {
      folded.set(owner, [...(folded.get(owner) ?? []), entry]);
    }
  }
  assert(
    [...folded.values()].every((entries) => entries.length > 0),
    'A variable listed holds at least one import',
  );
  return folded;
}

/** Whether an import is shown with a variable rather than as its own row. */
export function isFolded(folded: ReadonlyMap<string, readonly ManagedImport[]>, entry: ManagedImport): boolean {
  return [...folded.values()].some((entries) => entries.includes(entry));
}

// The one variable every use of the import's names lies inside, or undefined.
function soleVariableOf(inventory: FrontmatterInventory, entry: ManagedImport): string | undefined {
  if (sectionOf(entry.group) !== 'files' || entry.typeOnly) {
    return undefined;
  }
  if (entry.group === 'package' || entry.group === 'astro') {
    return undefined; // Only a project file is something the person keeps beside the variable; a module keeps its row.
  }
  const names = entry.bindings.map((binding) => binding.local);
  if (names.length === 0) {
    return undefined; // A side effect binds nothing to read.
  }
  const uses = names.flatMap((name) => inventory.usages.get(name) ?? []);
  const count = usageCount(inventory, names);
  if (uses.length === 0 || uses.length < count) {
    return undefined; // Unused, or uses past the listed bound that cannot be checked.
  }
  const owners = new Set(
    uses.map((use) => {
      if (use.place !== 'frontmatter') {
        return undefined;
      }
      return inventory.variables.find((variable) => variable.statement.from <= use.span.from && use.span.to <= variable.statement.to)?.name;
    }),
  );
  if (owners.size !== 1) {
    return undefined;
  }
  const [owner] = owners;
  return owner;
}

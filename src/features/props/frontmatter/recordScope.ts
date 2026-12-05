// The names a record's cell can read (RecordsField.tsx): the frontmatter's imports, and the variables declared
// before the list, since one declared after it is not yet set when the list is built. Each is sorted into a family,
// so a cell that reads an image offers images, with their thumbnails, and a cell that reads words offers variables,
// with their values. Pure: the inventory in, plain values out.
import { assert } from '../../../../shared/core/assert';
import type { FrontmatterInventory, ImportGroup } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { FRONTMATTER_MANAGER_LIMITS } from '../../../../shared/engine/frontmatterManager/managerLimits';

/** What a name stands for, as the picker groups it. */
export type ScopeFamily = 'image' | 'variable' | 'component' | 'file';

export const SCOPE_FAMILIES = ['image', 'variable', 'component', 'file'] as const satisfies readonly ScopeFamily[];

export interface ScopeName {
  readonly name: string;
  readonly family: ScopeFamily;
  /** The import's source for an imported name (an image's thumbnail is resolved from it); undefined for a variable. */
  readonly spec: string | undefined;
  /** What a variable of words, a number or a switch holds, for the picker to show beside its name. */
  readonly preview: string | undefined;
}

// Characters of a variable's value shown beside its name in the picker; the row's tooltip is the rest of the app's.
const PREVIEW_CHARS_MAX = 80;

/** The names variable `owner` can read while the frontmatter runs, imports first, in the order they are written. */
export function scopeNamesFor(inventory: FrontmatterInventory, owner: string): readonly ScopeName[] {
  const variable = inventory.variables.find((candidate) => candidate.name === owner);
  assert(variable !== undefined, 'scopeNamesFor: the owner is a variable of the page');
  const imported = inventory.imports.flatMap((entry) =>
    entry.typeOnly
      ? []
      : entry.bindings.flatMap((binding) =>
          binding.typeOnly ? [] : [{ name: binding.local, family: familyOfGroup(entry.group), spec: entry.spec, preview: undefined }],
        ),
  );
  const declared = inventory.variables
    .filter((candidate) => candidate.statement.to <= variable.statement.from)
    .map((candidate): ScopeName => ({ name: candidate.name, family: 'variable', spec: undefined, preview: previewOf(candidate.value) }));
  const names = [...imported, ...declared];
  assert(names.length <= FRONTMATTER_MANAGER_LIMITS.importsMax + FRONTMATTER_MANAGER_LIMITS.variablesMax * 2, 'scopeNamesFor: the names are bounded');
  return names;
}

/**
 * The names a cell reading `current` is offered: those of its family, so an image is swapped for an image. A cell
 * that reads a name outside the scope (a global) or none yet is offered every name.
 */
export function fittingNames(names: readonly ScopeName[], current: string | undefined): readonly ScopeName[] {
  const family = names.find((candidate) => candidate.name === current)?.family;
  return family === undefined ? names : names.filter((candidate) => candidate.family === family);
}

function familyOfGroup(group: ImportGroup): ScopeFamily {
  switch (group) {
    case 'asset':
      return 'image';
    case 'component':
      return 'component';
    case 'code':
    case 'data':
    case 'content':
    case 'style':
    case 'package':
    case 'astro':
      return 'file';
    default: {
      const exhaustive: never = group;
      return exhaustive;
    }
  }
}

function previewOf(value: FrontmatterInventory['variables'][number]['value']): string | undefined {
  if (value.kind !== 'data') {
    return undefined;
  }
  const data = value.value;
  switch (data.kind) {
    case 'string':
      return data.value.length > PREVIEW_CHARS_MAX ? `${data.value.slice(0, PREVIEW_CHARS_MAX)}…` : data.value;
    case 'number':
      return String(data.value);
    case 'boolean':
      return String(data.value);
    case 'null':
    case 'reference':
    case 'expression':
    case 'array':
    case 'object':
      return undefined;
    default: {
      const exhaustive: never = data;
      return exhaustive;
    }
  }
}

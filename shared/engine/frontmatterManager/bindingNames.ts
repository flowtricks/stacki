// Names for new bindings and checks on names a person types. A new import is named after its file (`inline-1.webp`
// becomes `inline1`, `Section.astro` stays `Section`), made unique against everything the page already declares or
// reads, so adding one can never capture or shadow another.
import { assert } from '../../core/assert';
import { variableNameProblem } from '../variableRename';
import { FRONTMATTER_MANAGER_LIMITS } from './managerLimits';
import type { FrontmatterInventory, ManagerProblem } from './managerTypes';

/** Every name a new binding must not take: declared at the top, imported, or read anywhere on the page. */
export function takenNames(inventory: FrontmatterInventory): ReadonlySet<string> {
  const taken = new Set<string>();
  for (const entry of inventory.imports) {
    for (const binding of entry.bindings) {
      taken.add(binding.local);
    }
  }
  for (const statement of inventory.statements) {
    for (const name of statement.declares) {
      taken.add(name);
    }
  }
  for (const name of inventory.usageCounts.keys()) {
    taken.add(name);
  }
  for (const name of ['Astro', 'Props', 'Fragment', 'Code', 'Image', 'Picture']) {
    taken.add(name);
  }
  return taken;
}

/** Why `name` cannot be what a binding is renamed to, or undefined when it can. */
export function newNameProblem(name: string, options: { readonly taken: ReadonlySet<string>; readonly tag: boolean }): ManagerProblem | undefined {
  const problem = variableNameProblem(name);
  if (problem !== undefined) {
    return problem.problem.code === 'reserved-word' ? { code: 'reserved-word', name } : { code: 'invalid-name', name };
  }
  if (options.taken.has(name)) {
    return { code: 'name-taken', name };
  }
  // A lower-case tag is an HTML element to Astro: `<section>` would stop drawing the component.
  if (options.tag && !/^[A-Z]/.test(name)) {
    return { code: 'tag-name-case', name };
  }
  return undefined;
}

/** A name for a binding to the file `path`, in the case a page writes it in, not yet taken. */
export function uniqueBindingName(path: string, options: { readonly taken: ReadonlySet<string>; readonly pascal: boolean }): string {
  const file = path.split('/').pop() ?? '';
  const stem = file.replace(/\.[^.]*$/, '').replace(/\.[^.]*$/, '');
  const words = stem.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
  const joined = words.map((word, index) => (index === 0 && !options.pascal ? lowerFirst(word) : upperFirst(word))).join('');
  const base = identifierFrom(joined === '' ? (options.pascal ? 'Component' : 'asset') : joined, options);
  return uniqueName(base, options.taken);
}

/** `base`, or `base2`, `base3`… the first not taken. */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  assert(base !== '', 'A name has a base');
  if (!taken.has(base) && variableNameProblem(base) === undefined) {
    return base;
  }
  for (let attempt = 2; attempt <= FRONTMATTER_MANAGER_LIMITS.uniqueNameAttemptsMax; attempt++) {
    const candidate = `${base}${attempt}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  assert(false, 'A page never declares a thousand names of one stem');
}

function identifierFrom(text: string, casing: { readonly pascal: boolean }): string {
  const { pascal } = casing;
  const cleaned = text.replace(/[^\p{ID_Continue}$]/gu, '');
  const leading = /^[\p{ID_Start}$_]/u.test(cleaned) ? cleaned : `${pascal ? 'C' : '_'}${cleaned}`;
  return pascal ? upperFirst(leading) : leading;
}

function upperFirst(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function lowerFirst(word: string): string {
  return word.charAt(0).toLowerCase() + word.slice(1);
}

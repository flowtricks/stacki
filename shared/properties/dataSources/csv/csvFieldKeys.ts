// Keys and addresses derived from CSV text, the same in Stacki and in the generated loader.
//
//   csvFieldKeys(["First name", "first-name", "2026"])  → ["firstName", "firstName2", "column2026"]
//   csvSlugOf("Anna Müller")                           → "anna-muller"
//
// A field key is what the schema and every binding use; the column's own name stays its label.
// Both rules are written again, character for character, in the loader file Stacki puts in a
// project (csvLoaderSource.ts); the parity test runs both on the same names.

import { assert } from '../../../core/assert';

/** camelCase of a column name: words of letters and digits, first lower-case, others capitalised. */
export function csvFieldKeyOf(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');
  const key = words.map((word, index) => (index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join('');
  if (key === '') {
    return 'column';
  }
  // A key must be an identifier-like name; one starting with a digit gets a word in front.
  return /^\p{N}/u.test(key) ? `column${key}` : key;
}

/** Field keys for a header, unique: a repeated key gets 2, 3… */
export function csvFieldKeys(names: readonly string[]): readonly string[] {
  const taken = new Set<string>();
  // Where each repeated key's search got to: keys are only ever taken, so it never starts over.
  const reached = new Map<string, number>();
  const keys = names.map((name) => {
    const base = csvFieldKeyOf(name);
    let key = base;
    // At most one key per column is taken, so a free suffix exists within that many tries.
    for (let suffix = reached.get(base) ?? 2; taken.has(key) && suffix <= names.length + 1; suffix += 1) {
      key = `${base}${suffix}`;
      reached.set(base, suffix);
    }
    taken.add(key);
    return key;
  });
  assert(taken.size === keys.length, 'csvFieldKeys: every key is unique');
  return keys;
}

/** A page address from a cell: lower-case words of letters and digits joined by hyphens. */
export function csvSlugOf(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

// Finding a name in code as a whole identifier. `\b` cannot say where one ends: `$` is part of an identifier but not
// of `\w`, so `\b\$cart\b` never matches after a space and `\bcart\b` matches inside `$cart`. Either reading lets a
// cleanup delete a declaration or an import the page still uses.
import { assert } from '../core/assert';

const NAME_CHARS_MAX = 1_024;

/** A pattern's source matching `name` where no identifier character touches it; `name` is read literally. */
export function identifierMentionSource(name: string): string {
  assert(name.length > 0, 'identifierMention: a name is not empty');
  assert(name.length <= NAME_CHARS_MAX, 'identifierMention: a name is bounded');
  return `(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`;
}

export function identifierMention(name: string): RegExp {
  return new RegExp(identifierMentionSource(name));
}

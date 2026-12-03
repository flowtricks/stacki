// Text placed inside a regular expression must match itself and nothing else. Escaping only the characters a caller
// expects (an identifier's `$`, a CSS variable's `-`) holds until a name carries one more: a backslash, a dot, a
// bracket. One escape for every syntax character keeps each pattern built from a name exact, whatever the name holds.

import { assert } from './assert';

// Every character with a meaning in a pattern outside a character class. `-` and `/` are left alone: they mean
// nothing there, and escaping them would be an error under the `u` and `v` flags.
const PATTERN_SYNTAX = /[\\^$.*+?()[\]{}|]/g;

/** The text as a pattern that matches exactly that text. */
export function escapeRegExp(text: string): string {
  const escaped = text.replace(PATTERN_SYNTAX, '\\$&');
  assert(escaped.length >= text.length, 'escapeRegExp: escaping only adds characters');
  assert(new RegExp(`^(?:${escaped})$`).test(text), 'escapeRegExp: the pattern matches its own text');
  return escaped;
}

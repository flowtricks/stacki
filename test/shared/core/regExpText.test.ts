// Goal: text escaped by escapeRegExp matches itself and nothing else, whatever characters it holds. Code scanning
// flagged patterns built from names that escaped only `$`, so a name with a backslash, a dot or a bracket changed what
// the pattern meant.
// Method: plain identifiers keep their spelling, every syntax character is escaped and matches only itself, hostile
// names (a trailing backslash, an alternation, a lookbehind opener) neither throw nor widen the match, and the escaped
// text stays valid under the `u` and `v` flags.
import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeRegExp } from '#dist/shared/core/regExpText.js';

test('a plain identifier keeps its spelling, and `$` is escaped', () => {
  assert.equal(escapeRegExp('title'), 'title');
  assert.equal(escapeRegExp('$item'), '\\$item');
  assert.equal(escapeRegExp('--brand-color'), '--brand-color');
  assert.equal(escapeRegExp(''), '');
});

test('every syntax character matches only itself', () => {
  for (const character of '\\^$.*+?()[]{}|') {
    const pattern = new RegExp(`^${escapeRegExp(character)}$`);
    assert.ok(pattern.test(character), `${character} matches itself`);
    assert.ok(!pattern.test('a'), `${character} matches nothing else`);
  }
});

test('hostile names neither throw nor widen the match', () => {
  const hostile = ['name\\', 'a|b', '(?<=x)', 'a.b', '[a-z]+', '\\d', '$&', 'x{1,2}', '\\'];
  for (const name of hostile) {
    const pattern = new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`);
    assert.ok(pattern.test(` ${name} `), `${name} is found as written`);
  }
  assert.ok(!new RegExp(`^${escapeRegExp('a|b')}$`).test('a'), 'an alternation is text');
  assert.ok(!new RegExp(`^${escapeRegExp('a.b')}$`).test('axb'), 'a dot is text');
  assert.ok(!new RegExp(`^${escapeRegExp('\\d')}$`).test('7'), 'a backslash class is text');
});

test('the escaped text is valid under the u and v flags', () => {
  for (const flags of ['u', 'v']) {
    const text = 'a-b/c.d$e\\f';
    assert.ok(new RegExp(`^${escapeRegExp(text)}$`, flags).test(text), flags);
  }
});

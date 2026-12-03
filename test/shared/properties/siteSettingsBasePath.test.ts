// Goal: a site's base path is `/` or folders of web-safe characters joined by single slashes, and reading one takes
// time in proportion to its length. Code scanning (js/redos) flagged the old `(segment/?)*` pattern, which retried
// every way of splitting a long segment once the path failed at its end.
// Method: each accepted shape passes, each refused shape throws, and a hostile 2,000-character path (a setting holds
// at most 2,048) that fails only at its last character is refused well inside a second.
import assert from 'node:assert/strict';
import test from 'node:test';
import { basePathValue } from '#dist/shared/properties/siteSettings/siteSettingsContract.js';

test('a base path of folders is accepted as written', () => {
  for (const value of ['/', '/docs', '/docs/', '/docs/v2', '/docs/v2/', '/a.b~c_d-e%20f']) {
    assert.equal(basePathValue(value), value);
  }
});

test('anything else is refused', () => {
  assert.throws(() => basePathValue(''), /A setting is short text/);
  for (const value of ['docs', '//', '/docs//v2', '/docs v2', '/docs?x', '/docs#y', '/ä']) {
    assert.throws(() => basePathValue(value), /A base path starts with \//, value);
  }
});

test('a long hostile path is refused in linear time', () => {
  const hostile = `/${'%'.repeat(2_000)}!`;
  const started = performance.now();
  assert.throws(() => basePathValue(hostile), /A base path starts with \//);
  assert.ok(performance.now() - started < 1_000, 'the pattern does not backtrack');
});

// Goal: a site's base path is `/` or folders of web-safe characters joined by single slashes, and reading one takes
// time in proportion to its length. Code scanning (js/redos) flagged the old `(segment/?)*` pattern, which retried
// every way of splitting a long segment once the path failed at its end.
// Method: each accepted shape passes, each refused shape throws, and a hostile 2,000-character path (a setting holds
// at most 2,048) that fails only at its last character is refused. Linear is shown by comparing the machine with
// itself (timeGrowth): the hostile path at 250 and at 2,000 characters, timed alternately in the same run. Eight times
// the input reads about 8x when linear and 64x or far more when the pattern backtracks; the bound sits between.
import assert from 'node:assert/strict';
import test from 'node:test';
import { basePathValue } from '#dist/shared/properties/siteSettings/siteSettingsContract.js';
import { timeGrowth } from '../../helpers/scaleFixtures.ts';

test('a base path of folders is accepted as written', () => {
  for (const value of ['/', '/docs', '/docs/', '/docs/v2', '/docs/v2/', '/a.b~c_d-e%20f']) {
    assert.equal(basePathValue(value), value);
  }
});

test('anything else is refused', () => {
  assert.throws(() => basePathValue(''), /A setting is text without spaces around it/);
  for (const value of ['docs', '//', '/docs//v2', '/docs v2', '/docs?x', '/docs#y', '/ä']) {
    assert.throws(() => basePathValue(value), /A base path starts with \//, value);
  }
});

test('a long hostile path is refused in linear time', () => {
  const hostileOf = (length: number): string => `/${'%'.repeat(length)}!`;
  const hostile = hostileOf(2_000);
  assert.throws(() => basePathValue(hostile), /A base path starts with \//);
  // Each timing refuses the path many times, so one size takes long enough to time against the clock's resolution.
  const refuseRepeatedly = (value: string) => () => {
    for (let repeat = 0; repeat < 200; repeat += 1) {
      assert.throws(() => basePathValue(value));
    }
  };
  const growth = timeGrowth({ small: refuseRepeatedly(hostileOf(250)), large: refuseRepeatedly(hostile) });
  assert.ok(growth < 24, `the pattern does not backtrack (8x the path took ${growth.toFixed(1)}x as long)`);
});

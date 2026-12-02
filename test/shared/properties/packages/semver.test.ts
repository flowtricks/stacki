// Goal: version numbers and ranges are read the way npm reads them, so "Node.js 22.12 is too old for Astro 7.4" and
// "a newer version is a major step" are right at the edges: prereleases, caret and tilde below 1.0, x-ranges,
// hyphen ranges, unions, partial bounds, and anything that is not a range (a tag, a link, a workspace) reads as
// unknown rather than as a guess. Method: tables of versions against ranges checked with the pure functions, each
// row a case npm's own documentation names; bad input in every slot.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareVersions,
  formatVersion,
  lowestOf,
  parseRange,
  parseVersion,
  shortVersion,
  updateKindOf,
  versionMeets,
} from '#dist/shared/properties/packages/semver.js';

test('versions parse, compare and print as npm orders them', () => {
  const version = (text: string) => {
    const parsed = parseVersion(text);
    assert.ok(parsed, text);
    return parsed;
  };
  assert.deepEqual(version('v1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [] });
  assert.equal(formatVersion(version('1.2.3-beta.2+build.7')), '1.2.3-beta.2');
  const ordered = [
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.beta',
    '1.0.0-beta',
    '1.0.0-beta.2',
    '1.0.0-beta.11',
    '1.0.0-rc.1',
    '1.0.0',
    '1.0.1',
    '1.10.0',
    '2.0.0',
  ];
  for (let index = 1; index < ordered.length; index += 1) {
    assert.equal(compareVersions(version(ordered[index - 1] ?? ''), version(ordered[index] ?? '')), -1, `${ordered[index - 1]} < ${ordered[index]}`);
  }
  for (const bad of ['', '1', '1.2', '1.2.3.4', '01.2.3', '1.2.x', '1.2.3-', '1.2.3-be!ta', 'latest', `${'9'.repeat(16)}.0.0`, '1'.repeat(300)]) {
    assert.equal(parseVersion(bad), undefined, bad);
  }
});

test('ranges hold the versions npm says they hold', () => {
  const rows: readonly (readonly [string, string, boolean])[] = [
    ['22.12.0', '>=22.12.0', true],
    ['22.11.9', '>=22.12.0', false],
    ['23.0.0', '^20.19.5 || >=22.12.0', true],
    ['21.0.0', '^20.19.5 || >=22.12.0', false],
    ['20.19.5', '^20.19.5 || >=22.12.0', true],
    ['1.9.9', '^1.2.3', true],
    ['2.0.0', '^1.2.3', false],
    ['0.2.9', '^0.2.3', true],
    ['0.3.0', '^0.2.3', false],
    ['0.0.4', '^0.0.3', false],
    ['1.2.9', '~1.2.3', true],
    ['1.3.0', '~1.2.3', false],
    ['1.9.0', '1.x', true],
    ['2.0.0', '1.x', false],
    ['1.2.5', '1.2', true],
    ['5.0.0', '*', true],
    ['5.0.0', '', true],
    ['2.3.4', '1.2.3 - 2.3.4', true],
    ['2.3.5', '1.2.3 - 2.3.4', false],
    ['2.9.0', '1.2.3 - 2.x', true],
    ['3.0.0', '1.2.3 - 2.x', false],
    ['1.5.0', '>= 1.2.3 < 2', true],
    ['2.0.0', '>1', true],
    ['1.9.9', '>1', false],
    ['1.9.9', '<=1', true],
    ['2.0.0', '<=1.x', false],
    ['1.2.3', '=1.2.3', true],
    ['1.2.3', 'v1.2.3', true],
  ];
  for (const [version, range, expected] of rows) {
    assert.equal(versionMeets(version, range), expected, `${version} in ${range}`);
  }
});

test('a prerelease meets a range only through a bound of its own release', () => {
  assert.equal(versionMeets('8.0.0-beta.1', '^7.0.0'), false);
  assert.equal(versionMeets('7.1.0-beta.1', '^7.0.0'), false);
  assert.equal(versionMeets('7.0.0-beta.3', '>=7.0.0-beta.1 <8'), true);
  assert.equal(versionMeets('7.0.1-beta.3', '>=7.0.0-beta.1 <8'), false);
});

test('anything that is not a range is unknown, never a guess', () => {
  for (const spec of [
    'latest',
    'next',
    'workspace:*',
    'npm:other@1',
    'file:../x',
    'github:owner/repo',
    'https://x.test/a.tgz',
    '1.2.3 || garbage',
    'a'.repeat(300),
  ]) {
    assert.equal(parseRange(spec), undefined, spec);
    assert.equal(versionMeets('1.2.3', spec), undefined, spec);
  }
  assert.equal(versionMeets('not a version', '^1'), undefined);
  assert.equal(parseRange(Array.from({ length: 17 }, () => '1').join(' || ')), undefined, 'more alternatives than the bound');
});

test('the lowest release a range lets in names what Node.js to install', () => {
  const lowest = (range: string) => {
    const parsed = parseRange(range);
    assert.ok(parsed, range);
    const found = lowestOf(parsed);
    return found === undefined ? undefined : formatVersion(found);
  };
  assert.equal(lowest('>=22.12.0'), '22.12.0');
  assert.equal(lowest('^20.19.5 || >=22.12.0'), '20.19.5');
  assert.equal(lowest('<23'), undefined);
  assert.equal(lowest('*'), undefined);
});

test('an update is small, major or unknown, and below 1.0 a middle step is major', () => {
  assert.equal(updateKindOf('7.4.13', '7.5.0'), 'small');
  assert.equal(updateKindOf('7.4.13', '7.4.14'), 'small');
  assert.equal(updateKindOf('7.4.13', '8.0.0'), 'major');
  assert.equal(updateKindOf('0.4.1', '0.5.0'), 'major');
  assert.equal(updateKindOf('0.4.1', '0.4.2'), 'small');
  assert.equal(updateKindOf('0.0.3', '0.0.4'), 'major');
  assert.equal(updateKindOf('7.5.0', '7.5.0'), 'none');
  assert.equal(updateKindOf('8.0.0', '7.5.0'), 'none', 'an older newest version is no update');
  assert.equal(updateKindOf('latest', '7.5.0'), 'unknown');
});

test('versions read short in a sentence', () => {
  assert.equal(shortVersion('5.1.0'), '5.1');
  assert.equal(shortVersion('5.1.3'), '5.1.3');
  assert.equal(shortVersion('6.0.0-beta.1'), '6.0.0-beta.1');
  assert.equal(shortVersion('odd'), 'odd');
});

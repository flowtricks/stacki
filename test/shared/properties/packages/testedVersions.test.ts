// Goal: the tested list decides what a new setup installs (the newest release of the newest tested major that takes the
// site's Astro) and what is warned about (a major newer than every listed one), and nothing else.
// Method: made-up release lists beside the real peer ranges of @astrojs/cloudflare 13, 14 and 15.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseTestedVersion, newestTestedMajor, testedMajorsOf, untestedAgainst } from '#dist/shared/properties/packages/testedVersions.js';
import { parsePublishedVersions } from '#dist/shared/properties/packages/registryReplies.js';

const NAME = '@astrojs/cloudflare';
const release = (version: string, astro: string | undefined, deprecated = false) => ({ version, astro, deprecated });
const PUBLISHED = [
  release('13.7.0', '^6.3.0'),
  release('14.2.0', '^7.2.0'),
  release('14.10.0', '^7.4.0'),
  release('14.9.1', '^7.3.0'),
  release('15.0.0', '^7.5.0'),
  release('15.0.1', '^7.5.0'),
  release('15.1.0-beta.1', '^7.5.0'),
  release('16.0.0', '^7.5.0'),
];

test('a new setup takes the newest release of the newest tested major that takes the site’s Astro', () => {
  assert.equal(chooseTestedVersion(NAME, PUBLISHED, '7.5.2'), '15.0.1');
  // 10 is newer than 9: versions are compared as numbers, not as text.
  assert.equal(chooseTestedVersion(NAME, PUBLISHED, '7.4.13'), '14.10.0');
  // An older release of the same major is better than the next major down.
  assert.equal(chooseTestedVersion(NAME, PUBLISHED, '7.3.0'), '14.9.1');
  assert.equal(chooseTestedVersion(NAME, PUBLISHED, '6.9.0'), '13.7.0');
});

test('no version is chosen for an Astro too old for every tested major', () => {
  assert.equal(chooseTestedVersion(NAME, PUBLISHED, '5.1.0'), undefined);
  assert.equal(chooseTestedVersion(NAME, [], '7.5.2'), undefined);
});

test('an untested major, a prerelease and a deprecated release are never chosen', () => {
  assert.equal(chooseTestedVersion(NAME, [release('16.0.0', '^7.5.0')], '7.5.2'), undefined);
  assert.equal(chooseTestedVersion(NAME, [release('15.1.0-beta.1', '^7.5.0')], '7.5.2'), undefined);
  assert.equal(chooseTestedVersion(NAME, [release('15.0.1', '^7.5.0', true), release('15.0.0', '^7.5.0')], '7.5.2'), '15.0.0');
});

test('an Astro Stacki cannot read does not stop a setup', () => {
  assert.equal(chooseTestedVersion(NAME, PUBLISHED, undefined), '15.0.1');
});

test('only a major newer than every tested one is untested', () => {
  const newest = newestTestedMajor(NAME);
  assert.equal(untestedAgainst(NAME, `${newest + 1}.0.0`), newest);
  assert.equal(untestedAgainst(NAME, `${newest}.99.0`), undefined);
  assert.equal(untestedAgainst(NAME, '9.0.0'), undefined);
  assert.equal(untestedAgainst(NAME, 'not a version'), undefined);
  assert.equal(untestedAgainst('left-pad', '99.0.0'), undefined);
  assert.equal(testedMajorsOf('left-pad'), undefined);
});

test('the registry’s document is read for versions, Astro ranges and deprecations, and refused when it is another’s', () => {
  const document = {
    name: NAME,
    versions: {
      '15.0.0': { peerDependencies: { astro: '^7.5.0' }, deprecated: 'use 15.0.1' },
      '15.0.1': { peerDependencies: { astro: '^7.5.0' } },
      nonsense: {},
      '1.0.0': 7,
    },
  };
  assert.deepEqual(parsePublishedVersions(document, NAME), [release('15.0.0', '^7.5.0', true), release('15.0.1', '^7.5.0'), release('1.0.0', undefined)]);
  assert.throws(() => parsePublishedVersions(document, 'astro'), /names the package/);
  assert.throws(() => parsePublishedVersions({ name: NAME }, NAME), /names the package/);
  assert.throws(() => parsePublishedVersions('<html>', NAME), /names the package/);
});

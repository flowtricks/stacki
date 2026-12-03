// Goal: the boundaries the redesigned Packages panel added hold against hostile input. "Update all" requests name
// 2 or more packages, each once, each to an exact version, and a run's count stays in range; a package's links are
// only ever https web pages (git, github and shorthand forms rewritten; mail, ssh, file, credentials and junk
// refused); a README becomes one plain paragraph (headings, badges, HTML, lists and code fences skipped, Markdown
// marks stripped, long text cut), and a README of the wrong type or with no prose gives nothing.
// Method: the pure parsers, given known-good shapes and every bad shape we can name, read back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeNames, parsePackageChange } from '#dist/shared/properties/packages/packagesContract.js';
import { PACKAGES_LIMITS } from '#dist/shared/properties/packages/packagesLimits.js';
import { parseJobStatus, parsePackageDetails } from '#dist/shared/properties/packages/packagesReplies.js';
import { httpsAddress, parsePackument, readmeSummary } from '#dist/shared/properties/packages/registryReplies.js';

test('"Update all" requests are parsed with their bounds', () => {
  const change = parsePackageChange({
    kind: 'update-many',
    updates: [
      { name: 'gsap', version: '3.13.0' },
      { name: '@astrojs/mdx', version: '4.3.0' },
    ],
  });
  assert.deepEqual(changeNames(change), ['gsap', '@astrojs/mdx']);
  const bad: readonly unknown[] = [
    { kind: 'update-many', updates: [{ name: 'gsap', version: '3.13.0' }] },
    { kind: 'update-many', updates: [] },
    { kind: 'update-many', updates: 'gsap' },
    {
      kind: 'update-many',
      updates: [
        { name: 'gsap', version: '3.13.0' },
        { name: 'gsap', version: '3.14.0' },
      ],
    },
    {
      kind: 'update-many',
      updates: [
        { name: 'gsap', version: '^3.13.0' },
        { name: 'zod', version: '4.0.0' },
      ],
    },
    {
      kind: 'update-many',
      updates: [
        { name: '--save', version: '1.0.0' },
        { name: 'zod', version: '4.0.0' },
      ],
    },
    { kind: 'update-many', updates: Array.from({ length: PACKAGES_LIMITS.updateNamesMax + 1 }, (_, index) => ({ name: `p${index}`, version: '1.0.0' })) },
  ];
  for (const input of bad) {
    assert.throws(() => parsePackageChange(input), Error, JSON.stringify(input).slice(0, 80));
  }
  const many = Array.from({ length: PACKAGES_LIMITS.updateNamesMax }, (_, index) => ({ name: `p${index}`, version: '1.0.0' }));
  assert.equal(changeNames(parsePackageChange({ kind: 'update-many', updates: many })).length, PACKAGES_LIMITS.updateNamesMax, 'every direct package fits');
});

test('a run says how many packages it changes, within range', () => {
  const job = (count: unknown) => ({
    job: { id: 'a', kind: 'update-many', name: 'gsap', count, state: 'running', phase: 'installing', startedAt: 1 },
    log: '',
  });
  assert.equal(parseJobStatus(job(3)).job?.count, 3);
  for (const count of [0, -1, 1.5, PACKAGES_LIMITS.updateNamesMax + 1, '2']) {
    assert.throws(() => parseJobStatus(job(count)));
  }
});

test('package links are https web pages only', () => {
  const good: readonly (readonly [unknown, string])[] = [
    ['https://gsap.com', 'https://gsap.com/'],
    ['git+https://github.com/greensock/GSAP.git', 'https://github.com/greensock/GSAP'],
    ['git://github.com/a/b.git', 'https://github.com/a/b'],
    ['github:withastro/astro', 'https://github.com/withastro/astro'],
    ['withastro/astro', 'https://github.com/withastro/astro'],
    ['https://example.com/docs#install', 'https://example.com/docs'],
  ];
  for (const [input, output] of good) {
    assert.equal(httpsAddress(input), output);
  }
  const bad: readonly unknown[] = [
    'http://example.com',
    'mailto:a@b.c',
    'ssh://git@github.com/a/b',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:secret@example.com',
    '../local',
    '',
    `https://example.com/${'a'.repeat(PACKAGES_LIMITS.linkCharsMax)}`,
    42,
    { url: 'https://example.com' },
    undefined,
  ];
  for (const input of bad) {
    assert.equal(httpsAddress(input), undefined, String(input).slice(0, 60));
  }
});

test('a README becomes one plain paragraph', () => {
  const readme = [
    '# GSAP',
    '[![npm](https://img.shields.io/npm/v/gsap.svg)](https://npm.im/gsap) ![badge](x.svg)',
    '<p align="center"><img src="logo.svg"></p>',
    '```js\nconst words = "this is a long code sample that should never be read as prose at all";\n\nmore code here that is long enough\n```',
    '- a list item that is long enough to count as prose if lists were read',
    'GSAP is a **framework-agnostic** JavaScript animation library, see [the docs](https://gsap.com) and `gsap.to()`.',
    'A second paragraph.',
  ].join('\n\n');
  assert.equal(readmeSummary(readme), 'GSAP is a framework-agnostic JavaScript animation library, see the docs and gsap.to().');
  const long = readmeSummary(`${'word '.repeat(400)}`);
  assert.ok(long !== undefined && long.length === PACKAGES_LIMITS.readmeCharsMax && long.endsWith('…'), 'a long paragraph is cut');
  for (const input of [undefined, 42, '', '# Only a heading', '```\nnever closed code fence that goes on and on and on and on\n', 'short']) {
    assert.equal(readmeSummary(input), undefined);
  }
  assert.equal(
    readmeSummary(`# ${'x'.repeat(PACKAGES_LIMITS.readmeScanCharsMax + 10)}\n\nA paragraph far past the part that is read, long enough.`),
    undefined,
  );
});

test('a package document gives its first publish date and README summary; the details reply refuses unsafe links', () => {
  const facts = parsePackument(
    { name: 'gsap', time: { created: '2020-01-01T00:00:00.000Z' }, readme: 'Animate anything on the web with one small library.' },
    'gsap',
    Date.now(),
  );
  assert.deepEqual(facts, { created: '2020-01-01T00:00:00.000Z', readme: 'Animate anything on the web with one small library.' });
  assert.throws(() => parsePackument({ name: 'other' }, 'gsap', Date.now()));
  const details = {
    name: 'gsap',
    version: '3.13.0',
    maintainers: [],
    maintainersCount: 0,
    installScripts: false,
    deprecated: false,
    integration: false,
    peers: [],
    homepage: 'https://gsap.com/',
    readme: 'Animate anything.',
  };
  assert.equal(parsePackageDetails(details).homepage, 'https://gsap.com/');
  assert.throws(() => parsePackageDetails({ ...details, homepage: 'javascript:alert(1)' }));
  assert.throws(() => parsePackageDetails({ ...details, repository: 'http://example.com' }));
  assert.throws(() => parsePackageDetails({ ...details, readme: 'x'.repeat(PACKAGES_LIMITS.readmeCharsMax + 1) }));
});

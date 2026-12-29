// Goal: every value crossing the Packages screen's boundaries is parsed with bounds before use: requests from the
// screen (a change, a start, a consent, a search), replies from the host, package.json and installed manifests, and
// what the public registry and the advisory service send back. A name that could be read as a command-line option
// or a path never passes. Method: one known-good shape per parser, then each known-bad shape (wrong type, missing
// field, past a bound, hostile text), asserting a throw or a dropped entry; registry replies come from stored
// examples of the real reply shapes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exactVersion, packageName, packageOfSpecifier, sourceOfSpec } from '#dist/shared/properties/packages/packageNames.js';
import { parseInstalledManifest, parseProjectManifest } from '#dist/shared/properties/packages/packageManifest.js';
import {
  parsePackagesChangeRequest,
  parsePackagesConsentRequest,
  parsePackagesSearchRequest,
  parsePackagesStartRequest,
} from '#dist/shared/properties/packages/packagesContract.js';
import { parseJobStatus, parsePackagesPlan, parsePackagesResult, parseSearchHits, parseUseFile } from '#dist/shared/properties/packages/packagesReplies.js';
import { parseAdvisories, parseLatestManifest, parseSearchPage, parseWeeklyDownloads } from '#dist/shared/properties/packages/registryReplies.js';

const REVISION = 'a'.repeat(64);

test('package names follow npm’s rules, and nothing that reads as an option or a path passes', () => {
  for (const good of ['astro', '@astrojs/mdx', 'left-pad', 'a.b_c~d', '@a/b']) {
    assert.equal(packageName(good), good);
  }
  for (const bad of [
    '',
    '-g',
    '--registry=https://evil.test',
    '../x',
    '@scope',
    '@/x',
    'Astro',
    'a b',
    'a/b/c',
    '.hidden',
    '_private',
    'x'.repeat(215),
    'node_modules',
    7,
    undefined,
  ]) {
    assert.throws(() => packageName(bad), String(bad));
  }
  assert.equal(exactVersion('7.4.13'), '7.4.13');
  for (const bad of ['^7.4.13', 'latest', '7', '7.4.13+meta', '-1.0.0', '', 7]) {
    assert.throws(() => exactVersion(bad), String(bad));
  }
});

test('where package.json says a package comes from', () => {
  const rows: readonly (readonly [string, string])[] = [
    ['^7.4.13', 'registry'],
    ['latest', 'registry'],
    ['*', 'registry'],
    ['beta', 'registry'],
    ['npm:other@1', 'alias'],
    ['workspace:*', 'workspace'],
    ['file:../ui', 'local'],
    ['../ui', 'local'],
    ['link:../ui', 'link'],
    ['github:owner/repo', 'git'],
    ['owner/repo#main', 'git'],
    ['git+https://x.test/r.git', 'git'],
    ['https://x.test/a.tgz', 'git'],
  ];
  for (const [spec, source] of rows) {
    assert.equal(sourceOfSpec(spec), source, spec);
  }
  assert.equal(packageOfSpecifier('@astrojs/mdx/components'), '@astrojs/mdx');
  assert.equal(packageOfSpecifier('astro:content'), undefined);
  assert.equal(packageOfSpecifier('node:fs'), undefined);
  assert.equal(packageOfSpecifier('./local'), undefined);
  assert.equal(packageOfSpecifier('tailwindcss'), 'tailwindcss');
});

test('requests: a change, a start, a consent and a search parse; every bad shape throws', () => {
  const change = {
    revision: REVISION,
    change: { kind: 'add', name: '@astrojs/mdx', version: '4.3.0', section: 'dependencies', integration: true },
    scripts: 'blocked',
  };
  assert.deepEqual(parsePackagesChangeRequest(change), change);
  assert.deepEqual(parsePackagesStartRequest({ kind: 'revert', token: 'abc-1', direction: 'undo' }), { kind: 'revert', token: 'abc-1', direction: 'undo' });
  assert.equal(parsePackagesStartRequest({ kind: 'change', request: change, plan: REVISION }).kind, 'change');
  assert.deepEqual(parsePackagesStartRequest({ kind: 'keep', token: 'offer-1', plan: REVISION }), { kind: 'keep', token: 'offer-1' });
  assert.throws(() => parsePackagesStartRequest({ kind: 'keep', token: '../x' }));
  const bads: readonly unknown[] = [
    { ...change, scripts: 'sometimes' },
    { ...change, revision: 'nope' },
    { ...change, change: { ...change.change, name: '--save-dev' } },
    { ...change, change: { ...change.change, version: '^4' } },
    { ...change, change: { ...change.change, section: 'peerDependencies' } },
    { ...change, change: { kind: 'install', name: 'x' } },
    { ...change, change: { kind: 'update', name: 'astro' } },
  ];
  for (const bad of bads) {
    assert.throws(() => parsePackagesChangeRequest(bad), JSON.stringify(bad));
  }
  assert.throws(() => parsePackagesStartRequest({ kind: 'revert', token: '../x', direction: 'undo' }));
  assert.throws(() => parsePackagesStartRequest({ kind: 'revert', token: 'a', direction: 'sideways' }));
  assert.throws(() => parsePackagesStartRequest({ kind: 'change', request: change }));
  assert.deepEqual(parsePackagesConsentRequest({ check: 'security', allow: false }), { check: 'security', allow: false });
  assert.throws(() => parsePackagesConsentRequest({ check: 'telemetry', allow: true }));
  assert.throws(() => parsePackagesConsentRequest({ check: 'updates', allow: 'yes' }));
  assert.deepEqual(parsePackagesSearchRequest({ text: '  astro icon  ' }), { text: 'astro icon' });
  for (const text of ['', '   ', 'x'.repeat(121), 5]) {
    assert.throws(() => parsePackagesSearchRequest({ text }), String(text));
  }
});

test('replies: a plan, a job status and an error parse; hostile or oversized ones throw', () => {
  const plan = {
    digest: REVISION,
    change: { kind: 'update', name: 'astro', version: '7.5.0' },
    targets: ['astro@7.5.0'],
    command: 'npm_config_save_prefix=^ npm install astro@7.5.0 --save-prod --no-audit --no-fund --ignore-scripts',
    files: [{ file: 'package.json', line: 3, removed: ['"astro": "^7.4.13"'], added: ['"astro": "^7.5.0"'], more: 0, created: false }],
    major: false,
    integration: 'none',
    notices: [{ kind: 'untested-version', name: '@astrojs/cloudflare', version: '16.0.0', tested: '15' }],
    savePoint: 'clean',
    uses: ['astro'],
    useFiles: ['astro.config.mjs'],
  };
  assert.equal(parsePackagesPlan(plan).command, plan.command);
  assert.throws(() => parsePackagesPlan({ ...plan, files: [{ ...plan.files[0], file: '../etc/passwd' }] }));
  // A plan names every target, however many (AGENTS.md rule 11).
  assert.equal(parsePackagesPlan({ ...plan, targets: Array.from({ length: 5_000 }, () => 'a') }).targets.length, 5_000);
  assert.throws(() => parsePackagesPlan({ ...plan, integration: 'maybe' }));
  assert.deepEqual(parsePackagesPlan(plan).notices, plan.notices);
  assert.throws(() => parsePackagesPlan({ ...plan, notices: undefined }), 'a plan always says whether there is something to know first');
  assert.throws(() => parsePackagesPlan({ ...plan, notices: [{ ...plan.notices[0], kind: 'other' }] }));
  const status = parseJobStatus({
    job: {
      id: 'j1',
      kind: 'update',
      count: 1,
      name: 'astro',
      state: 'finished',
      startedAt: 5,
      outcome: { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' },
    },
    log: 'npm ERR!',
    failedBuilds: [{ site: 'changed', error: 'Cannot find package', output: 'building…\nCannot find package' }],
  });
  assert.equal(status.job?.state, 'finished');
  assert.equal(status.failedBuilds[0]?.error, 'Cannot find package');
  const failedBuild = { site: 'unchanged', error: 'x', output: 'x' };
  const ended = { job: undefined, log: '' };
  assert.equal(parseJobStatus({ ...ended, failedBuilds: [failedBuild, failedBuild] }).failedBuilds.length, 2);
  assert.throws(() => parseJobStatus({ ...ended, failedBuilds: [failedBuild, failedBuild, failedBuild] }), 'a run builds twice at most');
  assert.throws(() => parseJobStatus({ ...ended, failedBuilds: [{ ...failedBuild, site: 'other' }] }));
  assert.throws(() => parseJobStatus({ ...ended, failedBuilds: [{ ...failedBuild, output: 'x'.repeat(16 * 1024 + 1) }] }));
  const question = (outcome: unknown) => parseJobStatus({ ...ended, failedBuilds: [], job: { ...status.job, outcome } }).job;
  const asked = { kind: 'broken-before', offer: 'offer-1', error: 'different' };
  const parsed = question(asked);
  assert.ok(parsed?.state === 'finished');
  assert.deepEqual(parsed.outcome, asked);
  assert.throws(() => question({ ...asked, error: undefined }), 'whether the error is the same is always said');
  assert.throws(() => question({ kind: 'kept', undo: undefined, build: 'skipped' }));
  assert.throws(() => parseJobStatus(ended), 'a reply always says which builds failed');
  assert.throws(() =>
    parseJobStatus({ job: { id: 'j', kind: 'update', name: 'astro', state: 'running', phase: 'dancing', startedAt: 1 }, log: '', failedBuilds: [] }),
  );
  assert.throws(() => parseJobStatus({ job: undefined, log: 'x'.repeat(16 * 1024 + 1), failedBuilds: [] }));
  assert.deepEqual(
    parsePackagesResult({ ok: false, error: { code: 'busy' } }, () => 1),
    { ok: false, error: { code: 'busy' } },
  );
  assert.throws(() => parsePackagesResult({ ok: false, error: { code: 'meltdown' } }, () => 1));
  assert.throws(() => parsePackagesResult({}, () => 1));
});

test('a file a package is used in: its path and its places, 1-based, in reading order, bounded', () => {
  const good = {
    path: 'src/components/global/Motion.astro',
    spots: [
      { line: 13, column: 19 },
      { line: 13, column: 40 },
      { line: 20, column: 1 },
    ],
  };
  assert.deepEqual(parseUseFile(good), good);
  assert.deepEqual(parseUseFile({ path: 'astro.config.mjs', spots: [] }), { path: 'astro.config.mjs', spots: [] }, 'a file with no place opens at its top');
  for (const bad of [
    { ...good, path: '../etc/passwd' },
    { ...good, path: '/abs/file.astro' },
    { ...good, spots: [{ line: 0, column: 1 }] },
    { ...good, spots: [{ line: 1, column: 0 }] },
    { ...good, spots: [{ line: 1.5, column: 1 }] },
    {
      ...good,
      spots: [
        { line: 3, column: 1 },
        { line: 2, column: 1 },
      ],
    },
    {
      ...good,
      spots: [
        { line: 2, column: 4 },
        { line: 2, column: 4 },
      ],
    },
    { ...good, spots: 'line 13' },
    { path: good.path },
    'src/pages/index.astro',
  ]) {
    assert.throws(() => parseUseFile(bad), JSON.stringify(bad).slice(0, 80));
  }
  const long = { ...good, spots: Array.from({ length: 5_000 }, (_, index) => ({ line: index * 200 + 1, column: 1 })) };
  assert.equal(parseUseFile(long).spots.length, 5_000, 'every place in a long file');
});

test('package.json and installed manifests are read as data with bounds', () => {
  const project = parseProjectManifest(
    JSON.stringify({
      name: 'site',
      packageManager: 'npm@10.9.9',
      engines: { node: '>=22' },
      dependencies: { astro: '^7.4.13', '--evil': '1.0.0', ok: 5, '@astrojs/mdx': '^4' },
      devDependencies: { prettier: '3.6.2' },
      scripts: { build: 'astro build', check: 'astro check && prettier --check .' },
    }),
  );
  assert.ok(project.ok);
  assert.deepEqual([...project.value.dependencies.keys()], ['astro', '@astrojs/mdx'], 'bad names and non-text versions are dropped');
  assert.equal(project.value.nodeRange, '>=22');
  assert.equal(project.value.scripts.get('build'), 'astro build');
  assert.deepEqual(parseProjectManifest('[1]'), { ok: false, error: 'not-object' });
  assert.deepEqual(parseProjectManifest('{ nope'), { ok: false, error: 'not-json' });
  const names = Object.fromEntries(Array.from({ length: 5_000 }, (_, index) => [`package-${index}`, '^1.0.0']));
  const scripts = Object.fromEntries(Array.from({ length: 1_000 }, (_, index) => [`script-${index}`, 'x'.repeat(3_000)]));
  const large = parseProjectManifest(JSON.stringify({ dependencies: names, scripts }));
  assert.ok(large.ok);
  assert.equal(large.value.dependencies.size, 5_000);
  assert.equal(large.value.scripts.size, 1_000);
  const installed = parseInstalledManifest(
    JSON.stringify({
      name: '@astrojs/react',
      version: '4.3.0',
      description: '  Use   React\ncomponents  ',
      license: { type: 'MIT' },
      peerDependencies: { react: '^18 || ^19', 'react-dom': '^18 || ^19', '@types/react': '*' },
      peerDependenciesMeta: { '@types/react': { optional: true } },
      engines: { node: '>=18.17' },
      bin: { 'astro-react': 'bin.js', '../evil': 'x' },
      keywords: ['astro-integration', 5],
      scripts: { postinstall: 'node setup.js' },
    }),
  );
  assert.ok(installed.ok);
  assert.equal(installed.value.description, 'Use React components');
  assert.equal(installed.value.license, 'MIT');
  assert.ok(installed.value.optionalPeers.has('@types/react'));
  assert.deepEqual(installed.value.bins, ['astro-react']);
  assert.equal(installed.value.installScripts, true);
});

test('registry replies: a latest manifest, a search page, downloads and advisories', () => {
  const latest = parseLatestManifest(
    {
      name: '@astrojs/mdx',
      version: '4.3.0',
      description: 'Add support for MDX pages\u0000 in your Astro site',
      license: 'MIT',
      dist: { unpackedSize: 61234 },
      maintainers: [{ name: 'fks', email: 'x@y.test' }, { name: 'matthewp' }],
      keywords: ['Astro-Integration'],
      engines: { node: '^18.17.1 || ^20.3.0 || >=22.0.0' },
      peerDependencies: { astro: '^5.0.0' },
      deprecated: '',
    },
    '@astrojs/mdx',
  );
  assert.equal(latest.description, 'Add support for MDX pages in your Astro site', 'control characters never reach the screen');
  assert.equal(latest.integration, true);
  assert.equal(latest.unpackedBytes, 61234);
  assert.deepEqual(latest.maintainers, ['fks', 'matthewp']);
  assert.equal(latest.deprecated, false);
  assert.throws(() => parseLatestManifest({ name: 'other', version: '1.0.0' }, '@astrojs/mdx'), 'a reply for another package');
  assert.throws(() => parseLatestManifest({ name: 'x', version: 'latest' }, 'x'));
  assert.throws(() => parseLatestManifest('not json', 'x'));
  const page = parseSearchPage({
    objects: [
      {
        downloads: { weekly: 1234, monthly: 5000 },
        package: {
          name: 'astro-icon',
          version: '1.1.5',
          description: 'Icons',
          date: '2025-06-01T10:00:00.000Z',
          publisher: { username: 'natemoo-re' },
          maintainers: [{ username: 'a' }, { username: 'b' }],
          license: 'MIT',
          keywords: ['astro-integration'],
        },
      },
      { package: { name: '--bad', version: '1.0.0' } },
      { package: { name: 'ok', version: 'nope' } },
      { package: { name: 'nodate', version: '1.0.0', date: 'yesterday' } },
    ],
  });
  assert.deepEqual(
    page.map((hit) => hit.name),
    ['astro-icon', 'nodate'],
  );
  assert.equal(page[0]?.downloadsWeekly, 1234);
  assert.equal(page[1]?.published, undefined);
  assert.throws(() => parseSearchPage({ results: [] }));
  assert.equal(parseWeeklyDownloads({ downloads: 42, package: 'x' }), 42);
  assert.equal(parseWeeklyDownloads({ downloads: -1 }), undefined);
  const advisories = parseAdvisories(
    {
      tar: [{ id: 1, title: 'Arbitrary file write', severity: 'high', vulnerable_versions: '<6.2.1' }],
      sneaky: [{ id: 2, title: 'not asked', severity: 'low', vulnerable_versions: '*' }],
      lodash: [{ id: 3, title: 'x', severity: 'catastrophic', vulnerable_versions: '*' }],
    },
    new Set(['tar', 'lodash']),
  );
  assert.deepEqual([...advisories.keys()], ['tar']);
  assert.throws(() => parseAdvisories([], new Set()));
  assert.deepEqual(parseSearchHits([]), []);
});

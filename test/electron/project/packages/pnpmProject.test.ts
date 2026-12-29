// Goal: Settings > Packages changes a pnpm project as reviewed or not at all. Update, update all, add, remove, undo
// and redo leave package.json, pnpm-lock.yaml and node_modules agreeing, keep each entry's version style and make no
// package-lock.json; install scripts run only when allowed; pnpm-workspace.yaml is never left changed; a failed
// build, a stopped run, a pin that cannot run and a missing pnpm put everything back or touch nothing.
// Method: the real service and command runner drive a real pnpm on temporary sites (test/helpers/pnpmSite.ts), whose
// packages come from a registry on this computer: no network, and pnpm's store is the test's own. A fixture `astro`
// builds, and fails when the installed tiny-lib is the broken version. pnpm 11 is the repository's development
// dependency; docs/packages.md names the command that runs the suite on another version.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { needsFreshModules, pnpmUpdateStyle } from '#dist/electron/project/packages/pnpmProject.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import { toRecord } from '#dist/shared/core/record.js';
import type { JobOutcome, PackagesChangeRequest, ScriptsChoice } from '#dist/shared/properties/packages/packagesContract.js';
import { snapshotFolder } from '../../../helpers/packagesStandIn.ts';
import { pnpmSite, type FixtureLibrary, type PnpmSite } from '../../../helpers/pnpmSite.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const ALL = { packages: true, code: true };
const QUIET = ['--ignore-scripts', '--config.strict-dep-builds=false'];

const ASTRO_CLI = `import * as fs from 'node:fs';
import * as path from 'node:path';
const lib = path.join(process.cwd(), 'node_modules', 'tiny-lib', 'BROKEN');
if (fs.existsSync(lib)) { console.error('[vite] Build failed: tiny-lib'); process.exit(1); }
if (fs.existsSync('src/BROKEN_SITE')) { console.error('Could not resolve ./Missing.astro'); process.exit(1); }
fs.writeFileSync(path.join(process.argv[process.argv.indexOf('--outDir') + 1], 'index.html'), '<h1>ok</h1>');
console.log('Complete!');
`;
const ASTRO = { manifest: { bin: { astro: 'cli.js' }, engines: { node: '>=20' } }, files: { 'cli.js': `#!/usr/bin/env node\n${ASTRO_CLI}` } };
/** Writes a file in the project the moment an install script runs. */
const SCRIPT = "node -e \"require('fs').writeFileSync(require('path').join(process.env.INIT_CWD, 'SCRIPT_RAN'), 'yes')\"";
/** An install script that says it started and then waits, so a test can stop pnpm in the middle of an install. */
const WAITING_SCRIPT = "node -e \"require('fs').writeFileSync(require('path').join(process.env.INIT_CWD, 'STARTED'), 'yes'); setTimeout(() => {}, 60000)\"";

const LIBRARY: FixtureLibrary = {
  astro: { '7.4.2': ASTRO, '7.4.14': ASTRO },
  'tiny-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': { files: { BROKEN: 'yes' } } },
  'tilde-lib': { '1.0.0': {}, '1.0.4': {}, '1.2.0': {} },
  'exact-lib': { '1.0.0': {}, '1.1.0': {} },
  'range-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': {} },
  '@scope/tool': { '1.0.0': { manifest: { dependencies: { 'deep-lib': '^1.0.0' } } }, '1.1.0': { manifest: { dependencies: { 'deep-lib': '^1.0.0' } } } },
  'deep-lib': { '1.0.0': {}, '1.1.0': {} },
  'slow-lib': { '1.0.0': {}, '1.1.0': { manifest: { scripts: { postinstall: WAITING_SCRIPT } } } },
  'young-lib': { '1.0.0': {}, '1.1.0': { young: true } },
  'script-lib': { '1.0.0': { manifest: { scripts: { postinstall: SCRIPT } } } },
  'waiting-lib': { '1.0.0': { manifest: { scripts: { postinstall: WAITING_SCRIPT } } } },
};

interface Harness extends PnpmSite {
  readonly service: PackagesService;
  readonly restarts: string[];
}

async function harness(
  context: TestContext,
  options: { readonly manifest?: Readonly<Record<string, unknown>>; readonly files?: Readonly<Record<string, string>> } = {},
): Promise<Harness> {
  const site = await pnpmSite(context, {
    library: LIBRARY,
    manifest: { dependencies: { astro: '^7.4.2', 'tiny-lib': '^1.0.0' }, ...options.manifest },
    files: { 'src/pages/index.astro': '<h1>Hello</h1>\n', ...options.files },
  });
  const restarts: string[] = [];
  const service = new PackagesService({
    run: (program, args, cwd, onLog, runOptions) => runCreateCommand(program, args, cwd, onLog, runOptions),
    // The installed fixture's own entry, reached through pnpm's link.
    cli: (_bin, args) => [process.execPath, [path.join(site.root, 'node_modules', 'astro', 'cli.js'), ...args]],
    fetch: () => assert.fail('No test here reaches the network'),
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => process.versions.node,
    managerVersion: async () => site.version,
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: (root) => {
      restarts.push(root);
    },
    now: Date.now,
    homePath: undefined,
  });
  return { ...site, service, restarts };
}

/**
 * Installs these versions while package.json keeps its ranges, as a site installed a while ago has them. The versions
 * are installed exactly, then the ranges are written back in package.json and in the lockfile's record of it.
 */
async function installedAt(site: PnpmSite, versions: Readonly<Record<string, string>>): Promise<void> {
  const file = path.join(site.root, 'package.json');
  const lockfile = path.join(site.root, 'pnpm-lock.yaml');
  const ranges = fs.readFileSync(file, 'utf8');
  const listed = new Map(Object.entries({ ...manifestOf(site.root).dependencies, ...manifestOf(site.root).devDependencies }));
  let exact = ranges;
  for (const [name, version] of Object.entries(versions)) {
    exact = exact.replace(`"${name}": "${String(listed.get(name))}"`, `"${name}": "${version}"`);
  }
  fs.writeFileSync(file, exact);
  await site.pnpm(['install', '--no-frozen-lockfile', ...QUIET]);
  let lock = fs.readFileSync(lockfile, 'utf8');
  for (const [name, version] of Object.entries(versions)) {
    const key = name.startsWith('@') ? `'${name}'` : name;
    const range = String(listed.get(name));
    lock = lock.replace(`${key}:\n        specifier: ${version}\n`, `${key}:\n        specifier: ${/^[\^~\d]/.test(range) ? range : `'${range}'`}\n`);
  }
  fs.writeFileSync(lockfile, lock);
  fs.writeFileSync(file, ranges);
  await site.pnpm(['install', '--frozen-lockfile', ...QUIET]);
  for (const [name, version] of Object.entries(versions)) {
    assert.equal(installed(site.root, name), version, `the site starts with ${name} ${version}`);
  }
}

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  return toRecord(value) ?? assert.fail(`${file} holds an object`);
}

function installed(root: string, name: string): string | undefined {
  const file = path.join(root, 'node_modules', ...name.split('/'), 'package.json');
  return fs.existsSync(file) ? String(readRecord(file)['version']) : undefined;
}

interface Listed {
  readonly dependencies: Readonly<Record<string, unknown>>;
  readonly devDependencies: Readonly<Record<string, unknown>>;
}

function manifestOf(root: string): Listed {
  const manifest = readRecord(path.join(root, 'package.json'));
  return { dependencies: toRecord(manifest['dependencies']) ?? {}, devDependencies: toRecord(manifest['devDependencies']) ?? {} };
}

/** The project's own files: what must be byte for byte the same after a put back. */
function projectFiles(root: string): Readonly<Record<string, string | undefined>> {
  const read = (name: string) => (fs.existsSync(path.join(root, name)) ? fs.readFileSync(path.join(root, name), 'utf8') : undefined);
  return Object.fromEntries(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package-lock.json', '.npmrc'].map((name) => [name, read(name)]));
}

/** Only an install that agrees with package.json and the lockfile passes: pnpm's own check. */
async function assertAgrees(site: PnpmSite): Promise<void> {
  const before = projectFiles(site.root);
  await site.pnpm(['install', '--frozen-lockfile', '--offline', '--ignore-scripts', '--config.strict-dep-builds=false']);
  assert.deepEqual(projectFiles(site.root), before, 'pnpm finds nothing to write');
  assert.equal(before['package-lock.json'], undefined, 'no npm lockfile was made');
}

async function finished(site: Harness): Promise<{ readonly outcome: JobOutcome; readonly log: string }> {
  await site.service.idle();
  const job = site.service.job(site.root, ALL);
  assert.ok(job.ok);
  assert.ok(job.value.job?.state === 'finished');
  return { outcome: job.value.job.outcome, log: job.value.log };
}

async function begin(site: Harness, change: PackagesChangeRequest['change'], scripts: ScriptsChoice = 'blocked') {
  const state = await site.service.read(site.root, ALL);
  assert.ok(state.ok);
  assert.equal(state.value.block, undefined, String(state.value.block));
  const request: PackagesChangeRequest = { revision: state.value.revision, change, scripts };
  const plan = await site.service.plan(site.root, request, ALL);
  assert.ok(plan.ok, plan.ok ? '' : JSON.stringify(plan.error));
  const started = await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL);
  assert.ok(started.ok, started.ok ? '' : JSON.stringify(started.error));
  return plan.value;
}

async function change(site: Harness, wanted: PackagesChangeRequest['change'], scripts: ScriptsChoice = 'blocked') {
  const plan = await begin(site, wanted, scripts);
  return { plan, ...(await finished(site)) };
}

async function revert(site: Harness, kept: JobOutcome, direction: 'undo' | 'redo') {
  assert.ok(kept.kind === 'kept');
  assert.ok(kept.undo !== undefined);
  const started = await site.service.start(site.root, { kind: 'revert', token: kept.undo, direction }, ALL);
  assert.ok(started.ok, started.ok ? '' : JSON.stringify(started.error));
  return finished(site);
}

test('an Astro update is kept, undone and redone, and every file agrees each time', async (context) => {
  const site = await harness(context);
  await installedAt(site, { astro: '7.4.2', 'tiny-lib': '1.0.0' });
  const before = projectFiles(site.root);
  const { outcome, log, plan } = await change(site, { kind: 'update', name: 'astro', version: '7.4.14' });
  assert.equal(outcome.kind, 'kept', log);
  assert.equal(manifestOf(site.root).dependencies['astro'], '^7.4.14');
  assert.equal(installed(site.root, 'astro'), '7.4.14');
  assert.equal(installed(site.root, 'tiny-lib'), '1.0.0', 'no other package moves');
  await assertAgrees(site);
  // What the review showed is what ran.
  const shown = JSON.stringify(plan);
  const ran = log.split('\n').find((line) => line.startsWith('> pnpm update'));
  assert.ok(ran !== undefined, log);
  assert.ok(shown.includes(ran.slice(2)), `${ran} is in the review: ${shown}`);
  assert.equal(site.restarts.length, 1);
  const undone = await revert(site, outcome, 'undo');
  assert.equal(undone.outcome.kind, 'reverted', undone.log);
  assert.deepEqual(projectFiles(site.root), before);
  assert.equal(installed(site.root, 'astro'), '7.4.2');
  await assertAgrees(site);
  const redone = await revert(site, outcome, 'redo');
  assert.equal(redone.outcome.kind, 'reverted', redone.log);
  assert.equal(installed(site.root, 'astro'), '7.4.14');
  await assertAgrees(site);
});

test('update all keeps every entry’s own style and section', async (context) => {
  const site = await harness(context, {
    manifest: {
      dependencies: { astro: '^7.4.2', 'tilde-lib': '~1.0.0', 'exact-lib': '1.0.0', 'range-lib': '>=1.0.0' },
      devDependencies: { '@scope/tool': '^1.0.0', 'tiny-lib': '^1.0.0' },
    },
  });
  await installedAt(site, { astro: '7.4.2', 'tilde-lib': '1.0.0', 'exact-lib': '1.0.0', 'range-lib': '1.0.0', '@scope/tool': '1.0.0', 'tiny-lib': '1.0.0' });
  const updates = [
    { name: 'astro', version: '7.4.14' },
    { name: 'tilde-lib', version: '1.0.4' },
    { name: 'exact-lib', version: '1.1.0' },
    { name: 'range-lib', version: '1.1.0' },
    { name: '@scope/tool', version: '1.1.0' },
    { name: 'tiny-lib', version: '1.1.0' },
  ];
  const { outcome, log } = await change(site, { kind: 'update-many', updates });
  assert.equal(outcome.kind, 'kept', log);
  assert.deepEqual(manifestOf(site.root).dependencies, { astro: '^7.4.14', 'tilde-lib': '~1.0.4', 'exact-lib': '1.1.0', 'range-lib': '1.1.0' });
  assert.deepEqual(manifestOf(site.root).devDependencies, { '@scope/tool': '^1.1.0', 'tiny-lib': '^1.1.0' });
  for (const { name, version } of updates) {
    assert.equal(installed(site.root, name), version, name);
  }
  await assertAgrees(site);
});

test('a package is added to either section, written as reviewed, and removed again', async (context) => {
  const site = await harness(context);
  for (const section of ['dependencies', 'devDependencies'] as const) {
    const added = await change(site, { kind: 'add', name: '@scope/tool', version: '1.1.0', section, integration: false });
    assert.equal(added.outcome.kind, 'kept', added.log);
    assert.equal(manifestOf(site.root)[section]['@scope/tool'], '1.1.0');
    assert.match(JSON.stringify(added.plan), /@scope\/tool[^,]*1\.1\.0/);
    await assertAgrees(site);
    const removed = await change(site, { kind: 'remove', name: '@scope/tool' });
    assert.equal(removed.outcome.kind, 'kept', removed.log);
    assert.equal(manifestOf(site.root)[section]['@scope/tool'], undefined);
    assert.equal(installed(site.root, '@scope/tool'), undefined);
    await assertAgrees(site);
  }
});

test('an update that breaks the build is put back whole', async (context) => {
  const site = await harness(context);
  await installedAt(site, { astro: '7.4.2', 'tiny-lib': '1.0.0' });
  const before = projectFiles(site.root);
  const library = snapshotFolder(fs.realpathSync(path.join(site.root, 'node_modules', 'tiny-lib')));
  const { outcome, log } = await change(site, { kind: 'update', name: 'tiny-lib', version: '2.0.0' });
  assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' }, log);
  assert.deepEqual(projectFiles(site.root), before);
  assert.deepEqual(snapshotFolder(fs.realpathSync(path.join(site.root, 'node_modules', 'tiny-lib'))), library);
  await assertAgrees(site);
});

test('an install stopped in the middle is put back, node_modules included', async (context) => {
  const site = await harness(context);
  const before = projectFiles(site.root);
  await begin(site, { kind: 'add', name: 'waiting-lib', version: '1.0.0', section: 'dependencies', integration: false }, 'allowed');
  await waitFor({
    what: 'the added package’s install script running',
    read: () => fs.existsSync(path.join(site.root, 'STARTED')),
    until: (started: boolean) => started,
  });
  assert.ok(site.service.cancel(site.root, ALL).ok);
  const { outcome, log } = await finished(site);
  assert.equal(outcome.kind, 'restored', log);
  assert.ok(outcome.kind === 'restored');
  assert.equal(outcome.reason, 'cancelled');
  assert.deepEqual(projectFiles(site.root), before);
  assert.equal(installed(site.root, 'waiting-lib'), undefined);
  assert.equal(installed(site.root, 'tiny-lib'), '1.1.0');
  await assertAgrees(site);
});

test('a stopped update leaves no package, nor a package’s own package, at the new version', async (context) => {
  const site = await harness(context, { manifest: { dependencies: { astro: '^7.4.2', 'slow-lib': '^1.0.0', 'deep-lib': '^1.0.0', '@scope/tool': '1.0.0' } } });
  await installedAt(site, { astro: '7.4.2', 'slow-lib': '1.0.0', 'deep-lib': '1.0.0' });
  const versions = () => ({
    slow: installed(site.root, 'slow-lib'),
    deep: installed(site.root, 'deep-lib'),
    inside: installed(path.join(fs.realpathSync(path.join(site.root, 'node_modules', '@scope', 'tool')), '..', '..', '..'), 'deep-lib'),
  });
  const old = versions();
  const before = projectFiles(site.root);
  const updates = [
    { name: 'slow-lib', version: '1.1.0' },
    { name: 'deep-lib', version: '1.1.0' },
  ];
  await begin(site, { kind: 'update-many', updates }, 'allowed');
  await waitFor({
    what: 'the updated package’s install script running',
    read: () => fs.existsSync(path.join(site.root, 'STARTED')),
    until: (started: boolean) => started,
  });
  assert.equal(versions().deep, '1.1.0', 'the new versions are already linked');
  assert.ok(site.service.cancel(site.root, ALL).ok);
  const { outcome, log } = await finished(site);
  assert.equal(outcome.kind, 'restored', log);
  assert.deepEqual(versions(), old);
  assert.deepEqual(projectFiles(site.root), before);
  await assertAgrees(site);
});

test('install scripts run only when allowed, and no list of them is written into the project', async (context) => {
  const site = await harness(context);
  const add = { kind: 'add', name: 'script-lib', version: '1.0.0', section: 'dependencies', integration: false } as const;
  const blocked = await change(site, add);
  assert.equal(blocked.outcome.kind, 'kept', blocked.log);
  assert.equal(fs.existsSync(path.join(site.root, 'SCRIPT_RAN')), false, 'blocked scripts do not run');
  assert.equal(fs.existsSync(path.join(site.root, 'pnpm-workspace.yaml')), false, 'pnpm’s settings file is not made');
  assert.equal((await change(site, { kind: 'remove', name: 'script-lib' })).outcome.kind, 'kept');
  const allowed = await change(site, add, 'allowed');
  assert.equal(allowed.outcome.kind, 'kept', allowed.log);
  assert.equal(fs.existsSync(path.join(site.root, 'SCRIPT_RAN')), true, 'allowed scripts run');
  assert.equal(fs.existsSync(path.join(site.root, 'pnpm-workspace.yaml')), false);
  assert.deepEqual(Object.keys(readRecord(path.join(site.root, 'package.json'))), ['name', 'private', 'dependencies']);
});

test('pnpm’s settings file keeps its bytes, for a version published today and for a list of builds', async (context) => {
  const settings = "# Our settings.\npackages:\n  - '.'\nonlyBuiltDependencies:\n  - deep-lib\n";
  const site = await harness(context, { manifest: { dependencies: { astro: '^7.4.2', 'young-lib': '1.0.0' } }, files: { 'pnpm-workspace.yaml': settings } });
  const { outcome, log } = await change(site, { kind: 'update', name: 'young-lib', version: '1.1.0' });
  assert.equal(outcome.kind, 'kept', log);
  assert.equal(installed(site.root, 'young-lib'), '1.1.0');
  assert.equal(projectFiles(site.root)['pnpm-workspace.yaml'], settings);
  if (site.version.startsWith('9.')) {
    return; // pnpm 9 reads no list of builds from this file.
  }
  const allowed = await change(site, { kind: 'add', name: 'script-lib', version: '1.0.0', section: 'dependencies', integration: false }, 'allowed');
  assert.equal(allowed.outcome.kind, 'kept', allowed.log);
  assert.equal(fs.existsSync(path.join(site.root, 'SCRIPT_RAN')), true);
  assert.equal(projectFiles(site.root)['pnpm-workspace.yaml'], settings);
});

test('a version the project’s overrides hold back is not reported as updated', async (context) => {
  const site = await harness(context, {
    manifest: { pnpm: { overrides: { 'tiny-lib': '1.0.0' } } },
    files: { 'pnpm-workspace.yaml': "packages:\n  - '.'\noverrides:\n  tiny-lib: '1.0.0'\n" },
  });
  const before = projectFiles(site.root);
  const { outcome, log } = await change(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  assert.equal(outcome.kind, 'restored', log);
  assert.deepEqual(projectFiles(site.root), before);
  assert.equal(installed(site.root, 'tiny-lib'), '1.0.0');
});

test('a missing pnpm changes nothing, and npm is never used in its place', async (context) => {
  const site = await harness(context);
  const before = projectFiles(site.root);
  const empty = path.join(site.parent, 'empty');
  fs.mkdirSync(empty);
  const kept = process.env['PATH'];
  process.env['PATH'] = empty;
  try {
    const { outcome, log } = await change(site, { kind: 'remove', name: 'tiny-lib' });
    assert.deepEqual(outcome.kind === 'restored' ? outcome.reason : outcome.kind, 'install-failed', log);
    assert.doesNotMatch(log, /> npm /);
  } finally {
    process.env['PATH'] = kept;
  }
  assert.deepEqual(projectFiles(site.root), before);
  assert.equal(installed(site.root, 'tiny-lib'), '1.1.0');
});

test('a pin on a pnpm that cannot be fetched touches nothing', async (context) => {
  const site = await harness(context);
  if (site.version.startsWith('9.')) {
    context.skip('pnpm 9 does not switch to the pinned version');
    return;
  }
  const file = path.join(site.root, 'package.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"private": true,', '"private": true,\n  "packageManager": "pnpm@99.0.0",'));
  const before = projectFiles(site.root);
  const { outcome, log } = await change(site, { kind: 'remove', name: 'tiny-lib' });
  assert.equal(outcome.kind, 'restored', log);
  assert.doesNotMatch(log, /> pnpm remove/, 'the change itself is never started');
  assert.deepEqual(projectFiles(site.root), before);
});

test('a site inside a workspace, even one above its repository, is look only', async (context) => {
  const site = await harness(context);
  fs.mkdirSync(path.join(site.root, '.git'));
  assert.equal(await blockOf(site), undefined, 'the site alone can change');
  fs.writeFileSync(path.join(site.parent, 'pnpm-workspace.yaml'), 'packages:\n  - site\n');
  assert.equal(await blockOf(site), 'workspace', 'pnpm would write the lockfile above the repository');
});

async function blockOf(site: Harness): Promise<string | undefined> {
  const state = await site.service.read(site.root, ALL);
  assert.ok(state.ok);
  return state.value.block;
}

test('on a site that was already broken, a change is asked about, kept whole and undone whole', async (context) => {
  const site = await harness(context, { files: { 'src/BROKEN_SITE': 'yes' } });
  await installedAt(site, { 'tiny-lib': '1.0.0' });
  const before = projectFiles(site.root);
  for (const wanted of [{ kind: 'update', name: 'tiny-lib', version: '1.1.0' } as const, { kind: 'remove', name: 'tiny-lib' } as const]) {
    const { outcome, log } = await change(site, wanted);
    assert.ok(outcome.kind === 'broken-before', log);
    assert.equal(outcome.error, 'same');
    assert.deepEqual(projectFiles(site.root), before, 'the site is as it was while the question is open');
    assert.equal(installed(site.root, 'tiny-lib'), '1.0.0');
    await assertAgrees(site);
    const started = await site.service.start(site.root, { kind: 'keep', token: outcome.offer }, ALL);
    assert.ok(started.ok, started.ok ? '' : started.error.code);
    const kept = await finished(site);
    assert.ok(kept.outcome.kind === 'kept', kept.log);
    assert.equal(kept.outcome.build, 'failed');
    assert.equal(installed(site.root, 'tiny-lib'), wanted.kind === 'remove' ? undefined : '1.1.0');
    await assertAgrees(site);
    await revert(site, kept.outcome, 'undo');
    assert.deepEqual(projectFiles(site.root), before);
    assert.equal(installed(site.root, 'tiny-lib'), '1.0.0');
  }
});

test('a package from a folder or a link stays as it is, and other packages can still be changed', async (context) => {
  const site = await harness(context, {
    manifest: { dependencies: { astro: '^7.4.2', 'folder-lib': 'file:./folder', 'linked-lib': 'link:./linked', 'tiny-lib': '^1.0.0' } },
    files: {
      'folder/package.json': '{ "name": "folder-lib", "version": "1.0.0" }\n',
      'linked/package.json': '{ "name": "linked-lib", "version": "1.0.0" }\n',
    },
  });
  await installedAt(site, { 'tiny-lib': '1.0.0' });
  const before = projectFiles(site.root);
  assert.match(String(before['pnpm-lock.yaml']), /folder-lib@file:folder:/, 'pnpm writes the folder where a version goes');
  const state = await site.service.read(site.root, ALL);
  assert.ok(state.ok);
  assert.equal(state.value.block, undefined);
  for (const name of ['folder-lib', 'linked-lib']) {
    assert.equal(state.value.packages.find((row) => row.name === name)?.installed, '1.0.0', `${name} shows its own version`);
    const request: PackagesChangeRequest = { revision: state.value.revision, change: { kind: 'update', name, version: '1.1.0' }, scripts: 'blocked' };
    assert.equal((await site.service.plan(site.root, request, ALL)).ok, false, `${name} cannot be updated`);
  }
  const updated = await change(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  assert.equal(updated.outcome.kind, 'kept', updated.log);
  await assertAgrees(site);
  const added = await change(site, { kind: 'add', name: 'exact-lib', version: '1.0.0', section: 'dependencies', integration: false });
  assert.equal(added.outcome.kind, 'kept', added.log);
  const removed = await change(site, { kind: 'remove', name: 'exact-lib' });
  assert.equal(removed.outcome.kind, 'kept', removed.log);
  await assertAgrees(site);
  assert.equal(installed(site.root, 'tiny-lib'), '1.1.0');
  for (const [name, wanted] of [
    ['folder-lib', 'file:./folder'],
    ['linked-lib', 'link:./linked'],
  ] as const) {
    assert.equal(manifestOf(site.root).dependencies[name], wanted);
    assert.equal(installed(site.root, name), '1.0.0');
  }
  // A failed build puts everything back with them there too.
  const kept = projectFiles(site.root);
  const broken = await change(site, { kind: 'update', name: 'tiny-lib', version: '2.0.0' });
  assert.equal(broken.outcome.kind, 'restored', broken.log);
  assert.deepEqual(projectFiles(site.root), kept);
  await assertAgrees(site);
});

test('catalog, link and git entries cannot be updated', async (context) => {
  const linked = { 'linked/package.json': '{ "name": "linked-lib", "version": "1.0.0" }\n' };
  const site = await harness(context, {
    manifest: { dependencies: { astro: '^7.4.2', 'tiny-lib': 'catalog:', 'linked-lib': 'link:./linked' } },
    files: { ...linked, 'pnpm-workspace.yaml': "packages:\n  - '.'\ncatalog:\n  tiny-lib: ^1.0.0\n" },
  });
  const state = await site.service.read(site.root, ALL);
  assert.ok(state.ok);
  assert.equal(state.value.block, undefined);
  for (const name of ['tiny-lib', 'linked-lib']) {
    const request: PackagesChangeRequest = { revision: state.value.revision, change: { kind: 'update', name, version: '1.1.0' }, scripts: 'blocked' };
    assert.equal((await site.service.plan(site.root, request, ALL)).ok, false, name);
  }
});

test('how an update is asked for follows the entry’s own style', () => {
  for (const [wanted, version, keeps, style] of [
    ['^1.0.0', '1.1.0', true, '^'],
    ['*', '1.1.0', true, '^'],
    ['~1.0.0', '1.1.0', true, '~'],
    ['1.x', '1.1.0', true, '~'],
    ['1.0.0', '1.1.0', true, 'exact'],
    ['>=1.0.0', '1.1.0', false, 'exact'],
    ['latest', '1.1.0', false, 'exact'],
    ['1.0.0 - 1.1.0', '1.1.0', false, 'exact'],
    ['^8.0.0-beta.1', '8.0.0', false, 'exact'],
    ['^8.0.0', '9.0.0-beta.1', false, 'exact'],
  ] as const) {
    assert.deepEqual(pnpmUpdateStyle(wanted, version), { keeps, style }, wanted);
  }
});

test('only pnpm’s own request for a fresh install is answered with one', () => {
  assert.equal(needsFreshModules('ERR_PNPM_UNEXPECTED_STORE  Unexpected store location'), true);
  assert.equal(needsFreshModules('ERR_PNPM_PUBLIC_HOIST_PATTERN_DIFF'), true);
  assert.equal(needsFreshModules('ERR_PNPM_NO_MATURE_MATCHING_VERSION'), false);
  assert.equal(needsFreshModules('exited with code 1'), false);
});

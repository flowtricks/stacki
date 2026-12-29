// Goal: Settings > Packages changes a Bun project as reviewed or not at all, in both of Bun's layouts (hoisted and
// isolated). Add, update, update all, a major update, remove, undo and redo leave package.json, bun.lock and
// node_modules agreeing, package.json exactly as the review showed it, and no other lockfile; install scripts run only
// when allowed, though Bun runs those of `trustedDependencies` by itself; a failed build, a stopped or timed-out run, a
// lockfile Bun cannot read, a version held back and a missing Bun put everything back, or touch nothing.
// Method: the real service and command runner drive a real Bun on temporary sites (test/helpers/bunSite.ts), whose
// packages come from a registry on this computer: no network, and Bun's cache and home are the test's own. A put back
// is proven by comparing every file and link of node_modules with what was there before. A fixture `astro` builds, and
// fails when the installed tiny-lib is the broken version. docs/packages.md names the command that runs the suite on
// another version of Bun.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { TEST_BUILDS_FOLDER } from '#dist/electron/project/packages/buildFolder.js';
import { bunEntries, forgetStoreCopies, removeBunStrays } from '#dist/electron/project/packages/bunModules.js';
import { bunTooOld, bunUpdateStyle, bunWorkspaceAbove, bunWritesExact, withoutSecrets } from '#dist/electron/project/packages/bunProject.js';
import { runInstall } from '#dist/electron/project/packages/packageInstaller.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import { toRecord } from '#dist/shared/core/record.js';
import { BUN_VERSION_MIN } from '#dist/shared/properties/packageManager.js';
import type { JobOutcome, PackagesChangeRequest, PackagesPlan, PackagesState, ScriptsChoice } from '#dist/shared/properties/packages/packagesContract.js';
import { BUN_LAYOUTS, bunSite, type BunLayout, type BunSite } from '../../../helpers/bunSite.ts';
import type { FixtureLibrary } from '../../../helpers/pnpmSite.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const ALL = { packages: true, code: true };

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
const SCRIPT = "node -e \"require('fs').writeFileSync(require('path').join(process.cwd().split('node_modules')[0], 'SCRIPT_RAN'), 'yes')\"";
/** An install script that says it started and then waits, so a test can stop Bun in the middle of an install. */
const WAITING_SCRIPT =
  "node -e \"require('fs').writeFileSync(require('path').join(process.cwd().split('node_modules')[0], 'STARTED'), 'yes'); setTimeout(() => {}, 60000)\"";
const needs = (dependencies: Readonly<Record<string, string>>) => ({ manifest: { dependencies } });

const LIBRARY: FixtureLibrary = {
  astro: { '7.4.2': ASTRO, '7.4.14': ASTRO },
  'tiny-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': { files: { BROKEN: 'yes' } } },
  'major-lib': { '1.0.0': needs({ 'deep-lib': '^1.0.0' }), '2.0.0': needs({ 'deep-lib': '^2.0.0', 'new-deep': '1.0.0' }) },
  'tilde-lib': { '1.0.0': {}, '1.0.4': {}, '1.2.0': {} },
  'exact-lib': { '1.0.0': {}, '1.1.0': {} },
  'range-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': {} },
  '@scope/tool': { '1.0.0': needs({ 'deep-lib': '^1.0.0' }), '1.1.0': needs({ 'deep-lib': '^1.0.0' }) },
  // Needs another deep-lib than the site's, so a hoisted install puts one inside its own folder.
  'nesting-lib': { '1.0.0': { manifest: { dependencies: { 'deep-lib': '2.0.0' }, bin: { nesting: 'index.js' } } } },
  'deep-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': {} },
  'new-deep': { '1.0.0': {} },
  'peer-lib': { '1.0.0': { manifest: { peerDependencies: { 'deep-lib': '^1.0.0' } } } },
  'picky-lib': { '1.0.0': { manifest: { peerDependencies: { 'tiny-lib': '^2.0.0' } } } },
  'slow-lib': { '1.0.0': {}, '1.1.0': { manifest: { scripts: { postinstall: WAITING_SCRIPT } } } },
  'young-lib': { '1.0.0': {}, '1.1.0': { young: true } },
  'script-lib': { '1.0.0': { manifest: { scripts: { postinstall: SCRIPT } } }, '1.1.0': { manifest: { scripts: { postinstall: SCRIPT } } } },
  'waiting-lib': { '1.0.0': { manifest: { scripts: { postinstall: WAITING_SCRIPT } } } },
};

interface Harness extends BunSite {
  readonly service: PackagesService;
  readonly restarts: string[];
}

async function harness(
  context: TestContext,
  layout: BunLayout,
  options: { readonly manifest?: Readonly<Record<string, unknown>>; readonly files?: Readonly<Record<string, string>>; readonly version?: string } = {},
): Promise<Harness> {
  const site = await bunSite(context, {
    layout,
    library: LIBRARY,
    manifest: { dependencies: { astro: '^7.4.2', 'tiny-lib': '^1.0.0' }, ...options.manifest },
    files: { 'src/pages/index.astro': '<h1>Hello</h1>\n', ...options.files },
  });
  const restarts: string[] = [];
  const service = new PackagesService({
    run: (program, args, cwd, onLog, runOptions) => runCreateCommand(program, args, cwd, onLog, runOptions),
    // The installed fixture's own entry, reached through Bun's link.
    cli: (_bin, args) => [process.execPath, [path.join(site.root, 'node_modules', 'astro', 'cli.js'), ...args]],
    fetch: () => assert.fail('No test here reaches the network'),
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => process.versions.node,
    managerVersion: async () => options.version ?? site.version,
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: (root) => {
      restarts.push(root);
    },
    now: Date.now,
    homePath: undefined,
  });
  return { ...site, service, restarts };
}

const fileOf = (root: string, name: string): string => path.join(root, name);

function edit(root: string, name: string, change: (text: string) => string): void {
  fs.writeFileSync(fileOf(root, name), change(fs.readFileSync(fileOf(root, name), 'utf8')));
}

/** Adds lines to the `[install]` table, the last thing in the helper's bunfig.toml. */
const bunfig = (root: string, lines: string): void => edit(root, 'bunfig.toml', (text) => `${text}${lines}\n`);

/** Installs these versions while package.json keeps its ranges, as a site installed a while ago has them. */
async function installedAt(site: BunSite, versions: Readonly<Record<string, string>>): Promise<void> {
  const ranges = fs.readFileSync(fileOf(site.root, 'package.json'), 'utf8');
  const listed = new Map(Object.entries({ ...manifestOf(site.root).dependencies, ...manifestOf(site.root).devDependencies }));
  for (const [name, version] of Object.entries(versions)) {
    edit(site.root, 'package.json', (text) => text.replace(`"${name}": "${String(listed.get(name))}"`, `"${name}": "${version}"`));
  }
  await site.bun(['install', '--ignore-scripts']);
  fs.writeFileSync(fileOf(site.root, 'package.json'), ranges);
  await site.bun(['install', '--ignore-scripts']);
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
  const names = ['package.json', 'bun.lock', 'bun.lockb', 'bunfig.toml', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'SCRIPT_RAN'];
  return Object.fromEntries(names.map((name) => [name, fs.existsSync(fileOf(root, name)) ? fs.readFileSync(fileOf(root, name), 'utf8') : undefined]));
}

/** Every file, folder and link in node_modules, by its path there: a file with its bytes, a link with what it opens. */
function modulesOf(root: string): ReadonlyMap<string, string> {
  const base = path.join(root, 'node_modules');
  const found = new Map<string, string>();
  const pending = [base];
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      const name = path.relative(base, full).split(path.sep).join('/');
      if (entry.isSymbolicLink()) {
        found.set(name, fs.existsSync(full) ? `link to ${path.relative(root, fs.realpathSync.native(full))}` : 'a link to nothing');
      } else if (entry.isDirectory()) {
        found.set(name, 'folder');
        pending.push(full);
      } else {
        found.set(name, fs.readFileSync(full, 'latin1'));
      }
    }
  }
  return found;
}

function assertSameModules(root: string, before: ReadonlyMap<string, string>): void {
  const now = modulesOf(root);
  assert.deepEqual(
    [...now.keys()].filter((name) => !before.has(name)),
    [],
    'nothing is left behind in node_modules',
  );
  assert.deepEqual(
    [...before].filter(([name, value]) => now.get(name) !== value).map(([name]) => name),
    [],
    'everything that was there is there, the same',
  );
}

/** The version bun.lock holds for a package the project lists. */
function locked(root: string, name: string): string | undefined {
  return new RegExp(`^ {4}"${name}": \\["${name}@([^"]+)"`, 'm').exec(fs.readFileSync(fileOf(root, 'bun.lock'), 'utf8'))?.[1];
}

/** Bun's own check that the lockfile and package.json agree, and ours that node_modules holds what the lockfile says. */
async function assertAgrees(site: BunSite): Promise<void> {
  const before = projectFiles(site.root);
  await site.bun(['install', '--frozen-lockfile', '--ignore-scripts']);
  assert.deepEqual(projectFiles(site.root), before, 'Bun finds nothing to write');
  for (const name of ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb']) {
    assert.equal(before[name], undefined, `no ${name} was made`);
  }
  const { dependencies, devDependencies } = manifestOf(site.root);
  for (const name of Object.keys({ ...dependencies, ...devDependencies })) {
    assert.equal(installed(site.root, name), locked(site.root, name), `${name} is installed as locked`);
  }
}

async function finished(site: Harness): Promise<{ readonly outcome: JobOutcome; readonly log: string }> {
  await site.service.idle();
  const job = site.service.job(site.root, ALL);
  assert.ok(job.ok);
  assert.ok(job.value.job?.state === 'finished');
  return { outcome: job.value.job.outcome, log: job.value.log };
}

async function stateOf(site: Harness): Promise<PackagesState> {
  const state = await site.service.read(site.root, ALL);
  assert.ok(state.ok);
  return state.value;
}

async function begin(site: Harness, change: PackagesChangeRequest['change'], scripts: ScriptsChoice = 'blocked'): Promise<PackagesPlan> {
  const state = await stateOf(site);
  assert.equal(state.block, undefined, String(state.block));
  const request: PackagesChangeRequest = { revision: state.revision, change, scripts };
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

/** A change that is kept: the review named every command that ran, and nothing but what it showed was written. */
async function keep(site: Harness, wanted: PackagesChangeRequest['change'], scripts: ScriptsChoice = 'blocked') {
  const before = fs.readFileSync(fileOf(site.root, 'package.json'), 'utf8');
  const result = await change(site, wanted, scripts);
  assert.equal(result.outcome.kind, 'kept', result.log);
  for (const command of result.plan.command.split('\n')) {
    assert.ok(result.log.includes(`> ${command}\n`), `${command} is what ran: ${result.log}`);
  }
  assertAsReviewed(result.plan, before, fs.readFileSync(fileOf(site.root, 'package.json'), 'utf8'));
  return result;
}

const linesOf = (text: string): readonly string[] => text.split(/\r?\n/);

/** The lines the review showed, put into the old file, are the new file: nothing else was written. */
function assertAsReviewed(plan: PackagesPlan, before: string, after: string): void {
  const shown = plan.files.find((file) => file.file === 'package.json') ?? assert.fail('the review shows package.json');
  const reviewed = [...linesOf(before)];
  assert.deepEqual(reviewed.splice(shown.line - 1, shown.removed.length, ...shown.added), shown.removed);
  assert.deepEqual(linesOf(after), reviewed);
}

async function revert(site: Harness, kept: JobOutcome, direction: 'undo' | 'redo') {
  assert.ok(kept.kind === 'kept');
  assert.ok(kept.undo !== undefined);
  const started = await site.service.start(site.root, { kind: 'revert', token: kept.undo, direction }, ALL);
  assert.ok(started.ok, started.ok ? '' : JSON.stringify(started.error));
  const result = await finished(site);
  assert.equal(result.outcome.kind, 'reverted', result.log);
}

const add = (name: string, version: string, section: 'dependencies' | 'devDependencies' = 'dependencies') =>
  ({ kind: 'add', name, version, section, integration: false }) as const;
const update = (name: string, version: string) => ({ kind: 'update', name, version }) as const;

const started = (site: BunSite) =>
  waitFor({
    what: 'the package’s install script running',
    read: () => fs.existsSync(fileOf(site.root, 'STARTED')),
    until: (running: boolean) => running,
    pollCountMax: 1_200, // A busy runner starts Bun, and Node for the script, slowly.
  });

for (const layout of BUN_LAYOUTS) {
  test(`${layout}: an update is kept, undone and redone, and every file agrees each time`, async (context) => {
    const site = await harness(context, layout);
    await installedAt(site, { astro: '7.4.2', 'tiny-lib': '1.0.0' });
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const { outcome } = await keep(site, update('astro', '7.4.14'));
    assert.equal(manifestOf(site.root).dependencies['astro'], '^7.4.14');
    assert.equal(installed(site.root, 'astro'), '7.4.14');
    assert.equal(installed(site.root, 'tiny-lib'), '1.0.0', 'no other package moves');
    await assertAgrees(site);
    assert.equal(site.restarts.length, 1);
    const after = projectFiles(site.root);
    await revert(site, outcome, 'undo');
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
    await assertAgrees(site);
    await revert(site, outcome, 'redo');
    assert.deepEqual(projectFiles(site.root), after);
    assert.equal(installed(site.root, 'astro'), '7.4.14');
    await assertAgrees(site);
  });

  test(`${layout}: a major update brings its own packages, and an undo takes them out`, async (context) => {
    const site = await harness(context, layout, { manifest: { dependencies: { astro: '^7.4.2', 'major-lib': '^1.0.0' } } });
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const { outcome, plan } = await keep(site, update('major-lib', '2.0.0'));
    assert.equal(plan.major, true);
    assert.equal(manifestOf(site.root).dependencies['major-lib'], '^2.0.0');
    assert.equal(locked(site.root, 'new-deep'), '1.0.0');
    await assertAgrees(site);
    await revert(site, outcome, 'undo');
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
  });

  test(`${layout}: update all keeps every entry’s own style, section and place`, async (context) => {
    const site = await harness(context, layout, {
      manifest: {
        // Not in alphabetical order: an update leaves the order alone.
        dependencies: { 'tilde-lib': '~1.0.0', astro: '^7.4.2', 'exact-lib': '1.0.0' },
        devDependencies: { 'tiny-lib': '^1.0.0', '@scope/tool': '^1.0.0', 'range-lib': '>=1.0.0' },
      },
    });
    await installedAt(site, { astro: '7.4.2', 'tilde-lib': '1.0.0', 'exact-lib': '1.0.0', 'range-lib': '1.0.0', '@scope/tool': '1.0.0', 'tiny-lib': '1.0.0' });
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const updates = [
      { name: 'astro', version: '7.4.14' },
      { name: 'tilde-lib', version: '1.0.4' },
      { name: 'exact-lib', version: '1.1.0' },
      { name: 'range-lib', version: '1.1.0' },
      { name: '@scope/tool', version: '1.1.0' },
      { name: 'tiny-lib', version: '1.1.0' },
    ];
    const { outcome } = await keep(site, { kind: 'update-many', updates });
    assert.deepEqual(manifestOf(site.root).dependencies, { 'tilde-lib': '~1.0.4', astro: '^7.4.14', 'exact-lib': '1.1.0' });
    assert.deepEqual(manifestOf(site.root).devDependencies, { '@scope/tool': '^1.1.0', 'range-lib': '1.1.0', 'tiny-lib': '^1.1.0' });
    for (const { name, version } of updates) {
      assert.equal(installed(site.root, name), version, name);
    }
    await assertAgrees(site);
    await revert(site, outcome, 'undo');
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
  });

  test(`${layout}: a package is added to either section, removed, and each is undone and redone`, async (context) => {
    const site = await harness(context, layout, { manifest: { dependencies: { astro: '^7.4.2', 'deep-lib': '^1.0.0', 'tiny-lib': '^1.0.0' } } });
    const empty = projectFiles(site.root);
    for (const section of ['dependencies', 'devDependencies'] as const) {
      // Taken each time: a removal by Bun keeps the package's copy in its isolated store, which nothing links to.
      const emptyModules = modulesOf(site.root);
      const added = await keep(site, add('nesting-lib', '1.0.0', section));
      assert.equal(manifestOf(site.root)[section]['nesting-lib'], '1.0.0');
      await assertAgrees(site);
      const withIt = projectFiles(site.root);
      await revert(site, added.outcome, 'undo');
      assert.deepEqual(projectFiles(site.root), empty);
      assertSameModules(site.root, emptyModules);
      await revert(site, added.outcome, 'redo');
      assert.deepEqual(projectFiles(site.root), withIt);
      await assertAgrees(site);
      const removed = await keep(site, { kind: 'remove', name: 'nesting-lib' });
      assert.equal(manifestOf(site.root)[section]['nesting-lib'], undefined);
      assert.equal(installed(site.root, 'nesting-lib'), undefined);
      assert.deepEqual(readRecord(fileOf(site.root, 'package.json')), JSON.parse(String(empty['package.json'])), 'an emptied list is dropped');
      await assertAgrees(site);
      await revert(site, removed.outcome, 'undo');
      assert.equal(installed(site.root, 'nesting-lib'), '1.0.0');
      await assertAgrees(site);
      await revert(site, removed.outcome, 'redo');
      assert.equal(installed(site.root, 'nesting-lib'), undefined);
    }
  });

  test(`${layout}: an update that breaks the build is put back whole`, async (context) => {
    const site = await harness(context, layout);
    await installedAt(site, { astro: '7.4.2', 'tiny-lib': '1.0.0' });
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const { outcome, log } = await change(site, update('tiny-lib', '2.0.0'));
    assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' }, log);
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
    await assertAgrees(site);
  });

  test(`${layout}: an addition stopped in the middle is put back, trusted packages and node_modules included`, async (context) => {
    const site = await harness(context, layout, { manifest: { dependencies: { astro: '^7.4.2' }, trustedDependencies: ['tiny-lib'] } });
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    await begin(site, add('waiting-lib', '1.0.0'), 'allowed');
    await started(site);
    assert.ok(site.service.cancel(site.root, ALL).ok);
    const { outcome, log } = await finished(site);
    assert.deepEqual(outcome, { kind: 'restored', reason: 'cancelled', buildBefore: 'not-checked' }, log);
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
    await assertAgrees(site);
  });

  test(`${layout}: a stopped update leaves no package, nor a package’s own package, at the new version`, async (context) => {
    const site = await harness(context, layout, {
      manifest: { dependencies: { astro: '^7.4.2', 'slow-lib': '^1.0.0', 'deep-lib': '1.0.0', '@scope/tool': '1.0.0' } },
    });
    await installedAt(site, { astro: '7.4.2', 'slow-lib': '1.0.0' });
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const updates = [
      { name: 'slow-lib', version: '1.1.0' },
      { name: 'deep-lib', version: '1.1.0' },
    ];
    await begin(site, { kind: 'update-many', updates }, 'allowed');
    await started(site);
    assert.ok(site.service.cancel(site.root, ALL).ok);
    const { outcome, log } = await finished(site);
    assert.equal(outcome.kind, 'restored', log);
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
    await assertAgrees(site);
  });

  test(`${layout}: a run out of time is put back the same way`, async (context) => {
    const site = await harness(context, layout);
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    // The install waits for a minute, so whatever the machine's speed only the time bound ends it.
    const outcome = await runInstall(
      { root: site.root, manager: 'bun', run: runCreateCommand, onLog: () => undefined },
      { kind: 'add', targets: ['waiting-lib@1.0.0'], section: 'dependencies', exact: false },
      { scripts: 'allowed', signal: new AbortController().signal, timeoutMs: 3_000 },
    );
    assert.deepEqual(outcome, { kind: 'failed', reason: 'timeout', restore: { kind: 'restored' } });
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
  });

  test(`${layout}: install scripts run only when allowed, once, even those of trusted packages`, async (context) => {
    const ran = (site: BunSite): boolean => fs.existsSync(fileOf(site.root, 'SCRIPT_RAN'));
    // Bun runs the scripts of `trustedDependencies` without being asked.
    const trusting = await harness(context, layout, {
      manifest: { dependencies: { astro: '^7.4.2', 'tiny-lib': '^1.0.0' }, trustedDependencies: ['script-lib'] },
    });
    const added = await keep(trusting, add('script-lib', '1.0.0'));
    const updated = await keep(trusting, update('script-lib', '1.1.0'));
    await revert(trusting, updated.outcome, 'undo');
    const removed = await keep(trusting, { kind: 'remove', name: 'script-lib' });
    await revert(trusting, removed.outcome, 'undo');
    assert.equal(ran(trusting), false, 'blocked scripts never run: add, update, remove, undo');
    assert.deepEqual(readRecord(fileOf(trusting.root, 'package.json'))['trustedDependencies'], ['script-lib'], 'the project’s own list stays');
    assert.ok(added.plan.command.includes('--ignore-scripts'));
  });

  test(`${layout}: allowed scripts run for this one install, and no list of them is written`, async (context) => {
    const site = await harness(context, layout);
    const ran = (): boolean => fs.existsSync(fileOf(site.root, 'SCRIPT_RAN'));
    // Added and removed first: Bun up to 1.4.3 then links its kept copy again without running the script.
    await keep(site, add('script-lib', '1.0.0'));
    await keep(site, { kind: 'remove', name: 'script-lib' });
    assert.equal(ran(), false);
    await keep(site, add('script-lib', '1.0.0'), 'allowed');
    assert.equal(ran(), true, 'the allowed script ran');
    assert.deepEqual(Object.keys(readRecord(fileOf(site.root, 'package.json'))), ['name', 'private', 'dependencies']);
    assert.doesNotMatch(String(projectFiles(site.root)['bun.lock']), /trustedDependencies/);
    await assertAgrees(site);
    fs.rmSync(fileOf(site.root, 'SCRIPT_RAN'));
    await keep(site, update('script-lib', '1.1.0'), 'allowed');
    assert.equal(ran(), true, 'an update too');
    await assertAgrees(site);
  });

  test(`${layout}: a version the project holds back is not reported as updated, nor a patch lost`, async (context) => {
    const patch =
      "diff --git a/index.js b/index.js\nindex 1..2 100644\n--- a/index.js\n+++ b/index.js\n@@ -1 +1 @@\n-export const version = '1.0.0';\n+export const version = 'PATCHED';\n";
    const site = await harness(context, layout, {
      manifest: {
        dependencies: { astro: '^7.4.2', 'tiny-lib': '^1.0.0', 'exact-lib': '1.0.0', 'tilde-lib': '1.0.0' },
        overrides: { 'tiny-lib': '1.0.0' },
        patchedDependencies: { 'exact-lib@1.0.0': 'patches/exact-lib.patch' },
      },
      files: { 'patches/exact-lib.patch': patch },
    });
    const patched = (): string => fs.readFileSync(path.join(site.root, 'node_modules', 'exact-lib', 'index.js'), 'utf8');
    assert.match(patched(), /PATCHED/);
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const held = await change(site, update('tiny-lib', '1.1.0'));
    assert.equal(held.outcome.kind, 'restored', held.log);
    assert.match(held.log, /tiny-lib is at 1\.0\.0 instead of 1\.1\.0/);
    const lost = await change(site, update('exact-lib', '1.1.0'));
    assert.equal(lost.outcome.kind, 'restored', lost.log);
    assert.match(lost.log, /a patch for exact-lib@1\.0\.0/);
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
    await keep(site, update('tilde-lib', '1.0.4'));
    assert.match(patched(), /PATCHED/, 'another package’s update leaves the patch in place');
  });

  test(`${layout}: bunfig.toml decides: exact versions, the youngest release allowed, and where the cache is`, async (context) => {
    const site = await harness(context, layout, { manifest: { dependencies: { astro: '^7.4.2', 'young-lib': '1.0.0', 'tiny-lib': '^1.0.0' } } });
    await installedAt(site, { 'tiny-lib': '1.0.0' });
    const cache = path.join(site.parent, 'own-cache');
    delete process.env['BUN_INSTALL_CACHE_DIR'];
    bunfig(site.root, `exact = true\nminimumReleaseAge = 259200\ncache = { dir = '${cache}' }`);
    const settings = projectFiles(site.root)['bunfig.toml'];
    await keep(site, update('tiny-lib', '1.1.0'));
    assert.equal(manifestOf(site.root).dependencies['tiny-lib'], '1.1.0');
    assert.ok(fs.existsSync(cache), 'Bun kept its cache where the project says');
    const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
    const young = await change(site, update('young-lib', '1.1.0'));
    assert.equal(young.outcome.kind, 'restored', young.log);
    assert.match(young.log, /minimum-release-age/, 'Bun says why');
    assert.deepEqual(projectFiles(site.root), before);
    assertSameModules(site.root, modules);
    assert.equal(projectFiles(site.root)['bunfig.toml'], settings);
  });

  test(`${layout}: warnings are right for packages Bun installs itself`, async (context) => {
    const site = await harness(context, layout, {
      manifest: { dependencies: { astro: '^7.4.2', 'tiny-lib': '^1.0.0', 'peer-lib': '1.0.0', 'picky-lib': '1.0.0' } },
    });
    const state = await stateOf(site);
    const warnings = (name: string) => state.packages.find((row) => row.name === name)?.warnings;
    assert.deepEqual(warnings('peer-lib'), [], 'a peer nobody listed was installed beside it');
    assert.deepEqual(warnings('picky-lib'), [{ kind: 'peer-mismatch', peer: 'tiny-lib', range: '^2.0.0', installed: '1.1.0' }]);
    edit(site.root, 'package.json', (text) => text.replace('"tiny-lib": "^1.0.0"', '"tiny-lib": "^2.0.0"'));
    const moved = (await stateOf(site)).packages.find((row) => row.name === 'tiny-lib');
    assert.deepEqual(moved?.warnings, [{ kind: 'mismatch', installed: '1.1.0' }]);
  });
}

for (const layout of BUN_LAYOUTS) {
  test(`${layout}: a test build’s folder outlives a change only while another Stacki uses it`, async (context) => {
    const site = await harness(context, layout);
    const builds = path.join(site.root, 'node_modules', TEST_BUILDS_FOLDER);
    // The site's own deploy output, moved aside by a build (buildFolder.ts): losing the folder would lose it.
    const leave = (owner: number): string => {
      const output = path.join(builds, `${String(owner)}-left`, 'kept', '.vercel', 'output');
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(path.join(output, 'config.json'), 'mine');
      return path.join(output, 'config.json');
    };
    // A process that has ended: a crash left this one, and the read before a change puts the output back.
    leave(spawnSync(process.execPath, ['--version']).pid);
    const { outcome } = await keep(site, add('exact-lib', '1.0.0'));
    assert.equal(fs.existsSync(builds), false, 'nothing of a build is left after a change');
    assert.equal(fs.readFileSync(path.join(site.root, '.vercel', 'output', 'config.json'), 'utf8'), 'mine');
    // The process that started this test still runs, as another Stacki would: its build is not ours to touch.
    const held = leave(process.ppid);
    await revert(site, outcome, 'undo');
    assert.equal(fs.readFileSync(held, 'utf8'), 'mine', 'an undo and its repair of node_modules leave it');
    const broken = await change(site, update('tiny-lib', '2.0.0'));
    assert.equal(broken.outcome.kind, 'restored', broken.log);
    assert.equal(fs.readFileSync(held, 'utf8'), 'mine', 'so does a put back');
    assert.deepEqual(
      fs.readdirSync(builds).filter((name) => name !== '.gitignore'),
      [`${String(process.ppid)}-left`],
      'our own builds are gone',
    );
  });
}

test('package.json keeps its line endings, its short lists and its keys’ order', async (context) => {
  const site = await harness(context, 'isolated');
  const text =
    '{\r\n\t"name": "site",\r\n\t"files": ["a", "b"],\r\n\t"dependencies": {\r\n\t\t"tiny-lib": "1.1.0",\r\n\t\t"astro": "7.4.14"\r\n\t},\r\n\t"private": true\r\n}';
  fs.writeFileSync(fileOf(site.root, 'package.json'), text);
  await site.bun(['install', '--ignore-scripts']);
  fs.writeFileSync(fileOf(site.root, 'package.json'), text);
  await keep(site, add('exact-lib', '1.0.0', 'devDependencies'));
  const added = text.replace('\t"private": true\r\n', '\t"private": true,\r\n\t"devDependencies": {\r\n\t\t"exact-lib": "1.0.0"\r\n\t}\r\n');
  assert.equal(projectFiles(site.root)['package.json'], added);
  await keep(site, { kind: 'remove', name: 'exact-lib' });
  assert.equal(projectFiles(site.root)['package.json'], text);
  await assertAgrees(site);
});

test('a lockfile this Bun cannot read touches nothing', async (context) => {
  const site = await harness(context, 'hoisted');
  await installedAt(site, { astro: '7.4.2', 'tiny-lib': '1.0.0' });
  edit(site.root, 'bun.lock', (text) => text.replace(/"lockfileVersion": \d+/, '"lockfileVersion": 99'));
  const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
  const { outcome, log } = await change(site, update('astro', '7.4.14'));
  assert.deepEqual(outcome, { kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' }, log);
  assert.doesNotMatch(log, /> bun update/, 'the change itself is never started: Bun would forget every locked version');
  assert.deepEqual(projectFiles(site.root), before);
  assertSameModules(site.root, modules);
});

test('a missing Bun changes nothing, and npm is never used in its place', async (context) => {
  const site = await harness(context, 'isolated');
  const [before, modules] = [projectFiles(site.root), modulesOf(site.root)];
  const empty = path.join(site.parent, 'empty');
  fs.mkdirSync(empty);
  const kept = process.env['PATH'];
  process.env['PATH'] = empty;
  try {
    const { outcome, log } = await change(site, { kind: 'remove', name: 'tiny-lib' });
    assert.deepEqual(outcome, { kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' }, log);
    assert.doesNotMatch(log, /> npm /);
  } finally {
    process.env['PATH'] = kept;
  }
  assert.deepEqual(projectFiles(site.root), before);
  assertSameModules(site.root, modules);
});

test('a registry’s user, password and token are never in the output', async (context) => {
  const site = await harness(context, 'hoisted');
  edit(site.root, 'bunfig.toml', (text) =>
    text.replace(
      /registry = "http:\/\/([^"]+)"/,
      (_match, address: string) => `registry = { url = "http://person:hidden-word@${address}", token = "hidden-token" }`,
    ),
  );
  const { outcome, log } = await change(site, add('not-there', '1.0.0'));
  assert.equal(outcome.kind, 'restored', log);
  assert.match(log, /not-there/);
  assert.doesNotMatch(log, /hidden/);
  const hide = withoutSecrets(site.root, site.parent);
  assert.equal(hide('GET https://person:pw@host.example/x with hidden-token'), 'GET https://***@host.example/x with ***');
});

test('what cannot be changed here says why', async (context) => {
  const old = await harness(context, 'hoisted', { version: '1.2.23' });
  assert.equal((await stateOf(old)).block, 'tool-old');
  assert.equal(bunTooOld(BUN_VERSION_MIN), false);
  const site = await harness(context, 'hoisted');
  assert.equal((await stateOf(site)).block, undefined);
  fs.writeFileSync(path.join(site.parent, 'package.json'), JSON.stringify({ workspaces: ['si*'] }));
  fs.mkdirSync(path.join(site.root, '.git'));
  assert.equal((await stateOf(site)).block, 'workspace', 'Bun would write the lockfile above the repository');
  fs.rmSync(path.join(site.parent, 'package.json'));
  fs.renameSync(fileOf(site.root, 'bun.lock'), fileOf(site.root, 'bun.lockb'));
  assert.equal((await stateOf(site)).block, 'lock-binary');
});

test('on a site that was already broken, a change is asked about, kept whole and undone whole', async (context) => {
  for (const layout of BUN_LAYOUTS) {
    const site = await harness(context, layout, { files: { 'src/BROKEN_SITE': 'yes' } });
    await installedAt(site, { 'tiny-lib': '1.0.0' });
    const [files, modules] = [projectFiles(site.root), modulesOf(site.root)];
    for (const wanted of [update('tiny-lib', '1.1.0'), { kind: 'remove', name: 'tiny-lib' } as const]) {
      const { outcome, log } = await change(site, wanted);
      assert.ok(outcome.kind === 'broken-before', log);
      assert.equal(outcome.error, 'same');
      assert.deepEqual(projectFiles(site.root), files, 'the site is as it was while the question is open');
      assertSameModules(site.root, modules);
      const started = await site.service.start(site.root, { kind: 'keep', token: outcome.offer }, ALL);
      assert.ok(started.ok, started.ok ? '' : started.error.code);
      const kept = await finished(site);
      assert.ok(kept.outcome.kind === 'kept', kept.log);
      assert.equal(kept.outcome.build, 'failed');
      assert.equal(installed(site.root, 'tiny-lib'), wanted.kind === 'remove' ? undefined : '1.1.0');
      await assertAgrees(site);
      await revert(site, kept.outcome, 'undo');
      assert.deepEqual(projectFiles(site.root), files);
      assertSameModules(site.root, modules);
    }
  }
});

test('a workspace above counts only when it names the project', async (context) => {
  const site = await bunSite(context, { layout: 'hoisted', library: LIBRARY, manifest: { dependencies: { 'tiny-lib': '1.0.0' } } });
  const above = (manifest: unknown): boolean => {
    fs.writeFileSync(path.join(site.parent, 'package.json'), JSON.stringify(manifest));
    return bunWorkspaceAbove(site.root);
  };
  for (const [workspaces, member] of [
    [['site'], true],
    [['./site/'], true],
    [['*'], true],
    [['**'], true],
    [{ packages: ['s*'], catalog: {} }, true],
    [['other', 'apps/*'], false],
    [{}, false],
    [7, false],
  ] as const) {
    assert.equal(above({ workspaces }), member, JSON.stringify(workspaces));
  }
  // The same question, put to Bun: it writes the other folder's lockfile exactly when the answer is yes.
  above({ name: 'top', private: true, workspaces: ['site'] });
  await site.bun(['add', 'exact-lib@1.0.0', '--ignore-scripts']);
  assert.ok(fs.existsSync(path.join(site.parent, 'bun.lock')));
});

test('catalog, folder, link and workspace entries are shown and cannot be updated, and do not stop other changes', async (context) => {
  for (const layout of BUN_LAYOUTS) {
    const site = await harness(context, layout, {
      manifest: {
        workspaces: { packages: ['packages/*'], catalog: { 'tiny-lib': '^1.0.0' } },
        dependencies: { astro: '^7.4.2', 'tiny-lib': 'catalog:', 'folder-lib': 'file:./folder', member: 'workspace:*', 'exact-lib': '1.0.0' },
      },
      files: {
        'folder/package.json': '{ "name": "folder-lib", "version": "1.0.0" }\n',
        'packages/member/package.json': '{ "name": "member", "version": "1.0.0" }\n',
      },
    });
    const state = await stateOf(site);
    assert.equal(state.block, undefined);
    assert.deepEqual(
      state.packages.flatMap((row) => row.warnings),
      [],
    );
    for (const name of ['tiny-lib', 'folder-lib', 'member']) {
      const request: PackagesChangeRequest = { revision: state.revision, change: update(name, '1.1.0'), scripts: 'blocked' };
      assert.equal((await site.service.plan(site.root, request, ALL)).ok, false, name);
    }
    await keep(site, update('exact-lib', '1.1.0'));
    assert.equal(installed(site.root, 'exact-lib'), '1.1.0');
    assert.equal(manifestOf(site.root).dependencies['tiny-lib'], 'catalog:');
  }
});

test('a workspace member shows the versions it uses, not the ones the workspace shares', async (context) => {
  for (const layout of BUN_LAYOUTS) {
    const site = await harness(context, layout, {
      manifest: { workspaces: ['apps/*'], dependencies: { astro: '^7.4.2', 'exact-lib': '1.0.0', '@scope/tool': '1.0.0', 'deep-lib': '1.0.0' } },
      files: Object.fromEntries(
        // A plain and a scoped member name, since bun.lock starts the member's own entries with it.
        ['web', '@apps/shop'].map((name, index) => [
          `apps/${index}/package.json`,
          JSON.stringify({ name, dependencies: { 'exact-lib': '1.1.0', '@scope/tool': '1.1.0', 'deep-lib': '1.0.0' } }),
        ]),
      ),
    });
    assert.match(fs.readFileSync(fileOf(site.root, 'bun.lock'), 'utf8'), /"@apps\/shop\/@scope\/tool"/, 'Bun lists the member’s own versions apart');
    // Without installed packages the versions can only come from the lockfile.
    for (const folder of ['node_modules', 'apps/0/node_modules', 'apps/1/node_modules']) {
      fs.rmSync(path.join(site.root, folder), { recursive: true, force: true });
    }
    const shown = async (root: string): Promise<Readonly<Record<string, string | undefined>>> => {
      const state = await site.service.read(root, ALL);
      assert.ok(state.ok);
      return Object.fromEntries(state.value.packages.filter((row) => row.name !== 'astro').map((row) => [row.name, row.installed]));
    };
    for (const member of ['0', '1']) {
      const versions = await shown(path.join(site.root, 'apps', member));
      assert.deepEqual(versions, { 'exact-lib': '1.1.0', '@scope/tool': '1.1.0', 'deep-lib': '1.0.0' }, `${layout}, member ${member}`);
    }
    assert.deepEqual(await shown(site.root), { 'exact-lib': '1.0.0', '@scope/tool': '1.0.0', 'deep-lib': '1.0.0' }, `${layout}, the workspace itself`);
  }
});

test('whether Bun writes exact versions is read from its settings, the project’s first', (context) => {
  const folder = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'stacki-bunfig-'));
  const [root, home] = [path.join(folder, 'site'), path.join(folder, 'home')];
  const configured = process.env['XDG_CONFIG_HOME'];
  delete process.env['XDG_CONFIG_HOME'];
  context.after(() => {
    if (configured !== undefined) {
      process.env['XDG_CONFIG_HOME'] = configured;
    }
    fs.rmSync(folder, { recursive: true, force: true });
  });
  fs.mkdirSync(root);
  fs.mkdirSync(home);
  assert.equal(bunWritesExact(root, home), false);
  fs.writeFileSync(path.join(home, '.npmrc'), 'save-exact=true\n');
  assert.equal(bunWritesExact(root, home), true);
  fs.writeFileSync(path.join(home, '.bunfig.toml'), '[install]\nexact = false\n');
  assert.equal(bunWritesExact(root, home), false);
  fs.writeFileSync(path.join(root, 'bunfig.toml'), 'install.exact = true\n');
  assert.equal(bunWritesExact(root, home), true);
  fs.writeFileSync(path.join(root, 'bunfig.toml'), '[install\nexact = ');
  assert.equal(bunWritesExact(root, home), false, 'a broken file is Bun’s to refuse');
});

test('how an update is asked for follows the entry’s own style', () => {
  for (const [wanted, version, keeps, style] of [
    ['^1.0.0', '1.1.0', true, '^'],
    ['^1', '1.1.0', true, '^'],
    ['~1.0.0', '1.1.0', true, '~'],
    ['1.0.0', '1.1.0', true, 'exact'],
    ['~1', '1.1.0', false, 'exact'],
    ['1.x', '1.1.0', false, 'exact'],
    ['*', '1.1.0', false, 'exact'],
    ['>=1.0.0', '1.1.0', false, 'exact'],
    ['latest', '1.1.0', false, 'exact'],
    ['^8.0.0-beta.1', '8.0.0', false, 'exact'],
    ['^8.0.0', '9.0.0-beta.1', false, 'exact'],
  ] as const) {
    assert.deepEqual(bunUpdateStyle(wanted, version, { exact: false }), { keeps, style }, wanted);
    assert.deepEqual(bunUpdateStyle(wanted, version, { exact: true }), { keeps, style: 'exact' }, `${wanted}, exact`);
  }
});

test('what a stopped run leaves behind is taken out, and nothing a link points to', (context) => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'stacki-strays-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (name: string): void => {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    fs.writeFileSync(path.join(root, name, 'package.json'), '{}');
  };
  const there = (name: string): boolean => fs.existsSync(path.join(root, name));
  const kept = ['node_modules/a', 'node_modules/@scope/b/node_modules/c', 'node_modules/.bun/a@1.0.0/node_modules/a', 'node_modules/.vite'];
  kept.forEach(put);
  const before = bunEntries([root]);
  const strays = [
    'node_modules/.old-0B7BCF5A51DF3E9C',
    'node_modules/.bun-tmp-a678db8ce8544f24',
    'node_modules/.old_modules-a26333912aaab3a2/a',
    'node_modules/added',
    'node_modules/@scope/added',
    'node_modules/@other/added',
    'node_modules/a/node_modules/added',
    'node_modules/.bun/a@1.1.0/node_modules/a',
    'node_modules/.bun/node_modules/added',
  ];
  strays.forEach(put);
  put('outside');
  fs.symlinkSync(path.join(root, 'outside'), path.join(root, 'node_modules', 'linked'), 'junction');
  const notOurs = ['node_modules/.cache', `node_modules/${TEST_BUILDS_FOLDER}/1-x`, `node_modules/.old_modules-aad641994da5c749/${TEST_BUILDS_FOLDER}/1-x`];
  notOurs.forEach(put);
  removeBunStrays([root], before);
  assert.deepEqual(strays.filter(there), []);
  assert.equal(there('node_modules/@other'), false);
  assert.deepEqual(
    [...kept, ...notOurs, 'outside/package.json'].filter((name) => !there(name)),
    [],
  );
  assert.equal(there('node_modules/linked'), false);
  ['node_modules/.bun/@scope+b@1.0.0', 'node_modules/.bun/@scope+b@1.0.0+hash', 'node_modules/.bun/@scope+b@1.0.01'].forEach(put);
  forgetStoreCopies([root], ['@scope/b@1.0.0']);
  assert.equal(there('node_modules/.bun/@scope+b@1.0.0'), false);
  assert.equal(there('node_modules/.bun/@scope+b@1.0.0+hash'), false);
  assert.equal(there('node_modules/.bun/@scope+b@1.0.01'), true, 'another version is left');
});

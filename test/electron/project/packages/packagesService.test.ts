// Goal: the Packages service describes a project from its files alone, and a change runs only as reviewed and
// leaves the project either changed and building, or exactly as it was: an update, an add with its integration
// switched on, a removal, and undo and redo succeed; a failed install, a build the change breaks, a cancel, a
// timeout and a project folder that cannot be written all put package.json, the lockfile and node_modules back (or
// name what could not be); install scripts run only when allowed; a change needs clean package files, the same
// files it was planned on, the plan it was shown, Code permission and no other run; earlier work is saved first.
// Method: temporary npm sites with a lockfile and a stand-in `npm` on PATH (test/helpers/packagesStandIn.ts), run by
// the real command runner (starter.ts); a stand-in `astro` builds or fails on cue. The whole folder is compared
// before and after each failure. No network: the fetch given to the service fails the test if it is ever called.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import type { PackageFilesState, PackagesChangeRequest, ScriptsChoice } from '#dist/shared/properties/packages/packagesContract.js';
import { snapshotFolder, standInSite, type StandInLibrary } from '../../../helpers/packagesStandIn.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const ALL = { packages: true, code: true };

const LIBRARY: StandInLibrary = {
  astro: { '7.4.13': { manifest: { engines: { node: '>=22.12.0' }, bin: { astro: 'bin.js' } } } },
  'tiny-lib': {
    '1.0.0': { files: { 'index.js': 'export const hello = () => "1.0";\n' } },
    '1.1.0': { files: { 'index.js': 'export const hello = () => "1.1";\n' } },
    '2.0.0': { files: { 'index.js': 'export const goodbye = 1;\n', BROKEN: 'yes' } },
  },
  '@astrojs/mdx': { '4.3.0': { manifest: { keywords: ['astro-integration'], peerDependencies: { astro: '^7.0.0' } } } },
  'hostile-pkg': { '1.0.0': { postinstall: 'HOSTILE_SCRIPT_RAN', manifest: { scripts: { postinstall: 'node steal.js' } } } },
  'needs-react': { '1.0.0': { manifest: { peerDependencies: { react: '^18' } } } },
  'small-lib': { '1.0.0': {}, '1.2.0': {} },
};

const CONFIG = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://example.com',\n});\n";

interface Harness {
  readonly service: PackagesService;
  readonly root: string;
  readonly calls: () => readonly (readonly string[])[];
  readonly restarts: string[];
  readonly savePoints: string[];
  readonly history: { packageFiles: PackageFilesState; unsaved: boolean | undefined; saveFails: boolean };
  readonly timeoutMs: { value: number | undefined };
}

function harness(
  context: TestContext,
  extra: { readonly dependencies?: Readonly<Record<string, string>>; readonly installed?: Readonly<Record<string, string>> } = {},
): Harness {
  const site = standInSite(context, {
    library: LIBRARY,
    latest: { '@astrojs/mdx': '4.3.0', 'hostile-pkg': '1.0.0' },
    dependencies: { astro: '^7.4.13', 'tiny-lib': '^1.0.0', ...extra.dependencies },
    installed: { astro: '7.4.13', 'tiny-lib': '1.0.0', ...extra.installed },
    files: {
      'astro.config.mjs': CONFIG,
      'src/pages/index.astro': "---\nimport { hello } from 'tiny-lib';\n---\n<h1>{hello()}</h1>\n",
    },
    astro: 'stand-in',
  });
  const restarts: string[] = [];
  const savePoints: string[] = [];
  const history: Harness['history'] = { packageFiles: 'clean', unsaved: false, saveFails: false };
  const timeoutMs: { value: number | undefined } = { value: undefined };
  const service = new PackagesService({
    run: (program, args, cwd, onLog, options) => runCreateCommand(program, args, cwd, onLog, { ...options, timeoutMs: timeoutMs.value ?? options.timeoutMs }),
    cli: (bin, args) => [bin, args],
    fetch: () => assert.fail('No test here reaches the network'),
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => '22.23.4',
    managerVersion: async () => '10.9.9',
    history: {
      packageFiles: async () => history.packageFiles,
      unsaved: async () => history.unsaved,
      savePoint: async (_root, message) => {
        if (history.saveFails) {
          throw new Error('git refused');
        }
        savePoints.push(message);
      },
    },
    restartPreview: (root) => restarts.push(root),
    now: Date.now,
    homePath: undefined,
  });
  return { service, root: site.root, calls: site.calls, restarts, savePoints, history, timeoutMs };
}

async function state(site: Harness) {
  const read = await site.service.read(site.root, ALL);
  assert.ok(read.ok, 'the project reads');
  return read.value;
}

async function run(site: Harness, change: PackagesChangeRequest['change'], scripts: ScriptsChoice = 'blocked') {
  const before = await state(site);
  const request = { revision: before.revision, change, scripts };
  const plan = await site.service.plan(site.root, request, ALL);
  assert.ok(plan.ok, `the change plans: ${plan.ok ? '' : plan.error.code}`);
  const started = await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL);
  assert.ok(started.ok, `the change starts: ${started.ok ? '' : started.error.code}`);
  await site.service.idle();
  const status = site.service.job(site.root, ALL);
  assert.ok(status.ok);
  const job = status.value.job;
  assert.ok(job !== undefined && job.state === 'finished', 'the run finished');
  return { plan: plan.value, outcome: job.outcome, log: status.value.log };
}

function installedVersion(site: Harness, name: string): unknown {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(site.root, 'node_modules', name, 'package.json'), 'utf8'));
  return typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'version') : undefined;
}

test('the project is described from its files: groups, uses, warnings and why changes are offered', async (context) => {
  const site = harness(context, { dependencies: { 'needs-react': '^1.0.0', 'local-ui': 'file:../ui' }, installed: { 'needs-react': '1.0.0' } });
  const value = await state(site);
  assert.equal(value.block, undefined);
  assert.equal(value.manager.manager, 'npm');
  assert.equal(value.manager.lockfile, 'package-lock.json');
  assert.equal(value.node.astroNeeds, '>=22.12.0');
  const row = (name: string) => value.packages.find((each) => each.name === name);
  assert.equal(row('astro')?.glossary, 'astro');
  assert.deepEqual(row('tiny-lib')?.uses, ['code']);
  assert.deepEqual(row('tiny-lib')?.useFiles, [{ path: 'src/pages/index.astro', spots: [{ line: 2, column: 24 }] }]);
  assert.equal(row('tiny-lib')?.group, 'site');
  assert.deepEqual(row('needs-react')?.warnings, [{ kind: 'peer-missing', peer: 'react', range: '^18' }]);
  assert.equal(row('needs-react')?.group, 'unknown', 'nothing found using it: not recognized, never "unused"');
  assert.equal(row('local-ui')?.source, 'local');
  assert.deepEqual(row('local-ui')?.latest, { kind: 'private' });
  assert.deepEqual(row('local-ui')?.warnings, [{ kind: 'not-installed' }]);
  assert.equal(value.online.updates, 'unasked', 'nothing is checked online until allowed');
  assert.deepEqual(await site.service.read(site.root, { packages: false, code: true }), { ok: false, error: { code: 'needs-permission' } });
});

test('an update is planned, run with scripts blocked, test-built, kept, and undone and redone', async (context) => {
  const site = harness(context);
  const { plan, outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  assert.equal(plan.command, 'npm_config_save_prefix=^ npm install tiny-lib@1.1.0 --save-prod --no-audit --no-fund --ignore-scripts');
  assert.deepEqual(plan.files[0]?.added, ['    "tiny-lib": "^1.1.0"']);
  assert.equal(plan.major, false);
  assert.equal(plan.savePoint, 'clean');
  assert.equal(outcome.kind, 'kept');
  assert.ok(outcome.kind === 'kept' && outcome.build === 'passed' && outcome.undo !== undefined);
  assert.equal(installedVersion(site, 'tiny-lib'), '1.1.0');
  assert.match(fs.readFileSync(path.join(site.root, 'package.json'), 'utf8'), /"tiny-lib": "\^1.1.0"/);
  assert.deepEqual(site.restarts, [site.root], 'the preview is asked to restart once');
  const token = outcome.kind === 'kept' ? outcome.undo : undefined;
  assert.ok(token !== undefined);
  const undone = await site.service.start(site.root, { kind: 'revert', token, direction: 'undo' }, ALL);
  assert.ok(undone.ok);
  await site.service.idle();
  assert.equal(installedVersion(site, 'tiny-lib'), '1.0.0', 'undo puts the old version back');
  assert.match(fs.readFileSync(path.join(site.root, 'package.json'), 'utf8'), /"tiny-lib": "\^1.0.0"/);
  assert.ok((await site.service.start(site.root, { kind: 'revert', token, direction: 'redo' }, ALL)).ok);
  await site.service.idle();
  assert.equal(installedVersion(site, 'tiny-lib'), '1.1.0', 'redo brings the update back');
  assert.ok(
    site.calls().every((args) => args.includes('--ignore-scripts')),
    'every run had scripts blocked',
  );
});

test('a major update is marked before it runs', async (context) => {
  const site = harness(context);
  const before = await state(site);
  const plan = await site.service.plan(
    site.root,
    { revision: before.revision, change: { kind: 'update', name: 'tiny-lib', version: '2.0.0' }, scripts: 'blocked' },
    ALL,
  );
  assert.ok(plan.ok && plan.value.major);
});

test('an update that breaks the build is put back, and the site is checked to have built before', async (context) => {
  const site = harness(context);
  const before = snapshotFolder(site.root);
  const { outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '2.0.0' });
  assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' });
  assert.deepEqual(snapshotFolder(site.root), before, 'every file, node_modules included, is as it was');
  assert.deepEqual(site.restarts, [], 'nothing changed, so no restart');
});

test('a failed install is put back whole', async (context) => {
  const site = harness(context);
  const before = snapshotFolder(site.root);
  process.env['STANDIN_MODE'] = 'fail';
  const { outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  delete process.env['STANDIN_MODE'];
  assert.deepEqual(outcome, { kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('a restore that cannot finish names what differs', async (context) => {
  const site = harness(context);
  // The add fails, and so does the reinstall that should put node_modules back.
  process.env['STANDIN_MODE'] = 'fail-all';
  const { outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  delete process.env['STANDIN_MODE'];
  assert.equal(outcome.kind, 'recovery');
  assert.equal(fs.readFileSync(path.join(site.root, 'package.json'), 'utf8').includes('"tiny-lib": "^1.0.0"'), true, 'the files were still written back');
});

test('a project folder that cannot be written is reported, never claimed restored', async (context) => {
  const site = harness(context);
  process.env['STANDIN_MODE'] = 'readonly';
  const { outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  delete process.env['STANDIN_MODE'];
  fs.chmodSync(site.root, 0o755);
  assert.equal(outcome.kind, 'recovery');
  assert.ok(outcome.kind === 'recovery' && outcome.files.includes('package.json'), JSON.stringify(outcome));
});

test('a cancel stops the run and puts everything back', async (context) => {
  const site = harness(context);
  const before = snapshotFolder(site.root);
  process.env['STANDIN_MODE'] = 'hang';
  const state0 = await state(site);
  const request = { revision: state0.revision, change: { kind: 'update', name: 'tiny-lib', version: '1.1.0' }, scripts: 'blocked' } as const;
  const plan = await site.service.plan(site.root, request, ALL);
  assert.ok(plan.ok);
  assert.ok((await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL)).ok);
  const busy = await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL);
  assert.deepEqual(busy, { ok: false, error: { code: 'busy' } }, 'one run at a time');
  // The stand-in npm has logged the change, so the cancel lands on a run in progress.
  await waitFor({
    what: 'the stand-in npm running the change',
    read: () => fs.readFileSync(path.join(path.dirname(site.root), 'npm.log'), 'utf8'),
    until: (log: string) => log.includes('tiny-lib'),
  });
  delete process.env['STANDIN_MODE'];
  assert.ok(site.service.cancel(site.root, ALL).ok);
  await site.service.idle();
  const job = site.service.job(site.root, ALL);
  assert.ok(job.ok && job.value.job?.state === 'finished');
  assert.deepEqual(job.value.job.outcome, { kind: 'restored', reason: 'cancelled', buildBefore: 'not-checked' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('a run past its time is stopped and put back', async (context) => {
  const site = harness(context);
  const before = snapshotFolder(site.root);
  site.timeoutMs.value = 1500;
  process.env['STANDIN_MODE'] = 'hang';
  const state0 = await state(site);
  const request = { revision: state0.revision, change: { kind: 'update', name: 'tiny-lib', version: '1.1.0' }, scripts: 'blocked' } as const;
  const plan = await site.service.plan(site.root, request, ALL);
  assert.ok(plan.ok);
  assert.ok((await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL)).ok);
  // The restore runs with scripts blocked and must not hang too.
  setTimeout(() => delete process.env['STANDIN_MODE'], 500);
  await site.service.idle();
  const job = site.service.job(site.root, ALL);
  assert.ok(job.ok && job.value.job?.state === 'finished');
  assert.deepEqual(job.value.job.outcome, { kind: 'restored', reason: 'timeout', buildBefore: 'not-checked' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('install scripts run only when allowed for that one install', async (context) => {
  const site = harness(context);
  const blocked = await run(site, { kind: 'add', name: 'hostile-pkg', version: '1.0.0', section: 'dependencies', integration: false }, 'blocked');
  assert.equal(blocked.outcome.kind, 'kept');
  assert.equal(fs.existsSync(path.join(site.root, 'HOSTILE_SCRIPT_RAN')), false, 'blocked by default');
  const second = harness(context);
  const allowed = await run(second, { kind: 'add', name: 'hostile-pkg', version: '1.0.0', section: 'dependencies', integration: false }, 'allowed');
  assert.equal(allowed.outcome.kind, 'kept');
  assert.ok(!allowed.plan.command.includes('--ignore-scripts'));
  assert.equal(fs.existsSync(path.join(second.root, 'HOSTILE_SCRIPT_RAN')), true, 'allowed by name, it ran');
});

test('an integration is added and switched on in astro.config, shown first in the review', async (context) => {
  const site = harness(context);
  const { plan, outcome } = await run(site, { kind: 'add', name: '@astrojs/mdx', version: '4.3.0', section: 'dependencies', integration: true });
  assert.equal(plan.integration, 'added');
  assert.ok(plan.files.some((file) => file.file === 'astro.config.mjs' && file.added.some((line) => line.includes('mdx()'))));
  assert.equal(outcome.kind, 'kept');
  const config = fs.readFileSync(path.join(site.root, 'astro.config.mjs'), 'utf8');
  assert.match(config, /import mdx from '@astrojs\/mdx';/);
  assert.match(config, /integrations: \[mdx\(\)\]/);
  assert.match(config, /site: 'https:\/\/example.com'/, 'nothing else in the config changed');
  const after = await state(site);
  assert.deepEqual(after.packages.find((row) => row.name === '@astrojs/mdx')?.uses, ['integration']);
  const removal = await site.service.plan(site.root, { revision: after.revision, change: { kind: 'remove', name: '@astrojs/mdx' }, scripts: 'blocked' }, ALL);
  assert.deepEqual(removal, { ok: false, error: { code: 'in-use' } }, 'astro.config still switches it on');
});

test('an integration whose config Stacki cannot extend is installed and shown as code to add', async (context) => {
  const site = harness(context, {});
  fs.writeFileSync(path.join(site.root, 'astro.config.mjs'), "import shared from './shared.mjs';\nexport default { ...shared };\n");
  const before = await state(site);
  const plan = await site.service.plan(
    site.root,
    {
      revision: before.revision,
      change: { kind: 'add', name: '@astrojs/mdx', version: '4.3.0', section: 'dependencies', integration: true },
      scripts: 'blocked',
    },
    ALL,
  );
  assert.ok(plan.ok);
  assert.equal(plan.value.integration, 'code');
  assert.match(plan.value.snippet ?? '', /integrations: \[mdx\(\)\]/);
});

test('a removal runs and leaves no trace of the package', async (context) => {
  const site = harness(context, { dependencies: { 'needs-react': '^1.0.0' }, installed: { 'needs-react': '1.0.0' } });
  const { outcome } = await run(site, { kind: 'remove', name: 'needs-react' });
  assert.equal(outcome.kind, 'kept');
  assert.equal(fs.existsSync(path.join(site.root, 'node_modules', 'needs-react')), false);
  assert.doesNotMatch(fs.readFileSync(path.join(site.root, 'package.json'), 'utf8'), /needs-react/);
});

test('changes need clean package files, the files they were planned on, the plan shown, and Code permission', async (context) => {
  const site = harness(context);
  const value = await state(site);
  const request = { revision: value.revision, change: { kind: 'update', name: 'tiny-lib', version: '1.1.0' }, scripts: 'blocked' } as const;
  assert.deepEqual(await site.service.plan(site.root, request, { packages: true, code: false }), { ok: false, error: { code: 'needs-permission' } });
  site.history.packageFiles = 'changed';
  assert.deepEqual(await site.service.plan(site.root, request, ALL), { ok: false, error: { code: 'package-files-changed' } });
  site.history.packageFiles = 'clean';
  const plan = await site.service.plan(site.root, request, ALL);
  assert.ok(plan.ok);
  const wrongPlan = await site.service.start(site.root, { kind: 'change', request: { ...request, scripts: 'allowed' }, plan: plan.value.digest }, ALL);
  assert.deepEqual(wrongPlan, { ok: false, error: { code: 'changed' } }, 'a start names the plan it was shown');
  fs.appendFileSync(path.join(site.root, 'package.json'), '\n');
  const moved = await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL);
  assert.deepEqual(moved, { ok: false, error: { code: 'changed' } }, 'package.json changed since it was read');
  assert.deepEqual(site.calls(), [], 'nothing ran');
  fs.rmSync(path.join(site.root, 'package-lock.json'));
  const unlocked = await state(site);
  assert.equal(unlocked.block, 'no-lockfile');
  assert.deepEqual(await site.service.plan(site.root, { ...request, revision: unlocked.revision }, ALL), { ok: false, error: { code: 'blocked' } });
});

test('earlier work is saved first; when that fails nothing runs', async (context) => {
  const site = harness(context);
  site.history.unsaved = true;
  const { plan, outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  assert.equal(plan.savePoint, 'will-save');
  assert.equal(outcome.kind, 'kept');
  assert.deepEqual(site.savePoints, ['Save point before changing tiny-lib']);
  const second = harness(context);
  second.history.unsaved = true;
  second.history.saveFails = true;
  const failed = await run(second, { kind: 'update', name: 'tiny-lib', version: '1.1.0' });
  assert.deepEqual(failed.outcome, { kind: 'restored', reason: 'save-failed', buildBefore: 'not-checked' });
  assert.deepEqual(second.calls(), [], 'nothing was installed');
});

test('online checks are refused until allowed, and allowing is remembered per project', async (context) => {
  const site = harness(context);
  assert.deepEqual(await site.service.check(site.root, ALL), { ok: false, error: { code: 'consent-needed' } });
  assert.deepEqual(await site.service.search(site.root, { text: 'icons' }, ALL), { ok: false, error: { code: 'consent-needed' } });
  const declined = await site.service.consent(site.root, { check: 'security', allow: false }, ALL);
  assert.ok(declined.ok && declined.value.online.security === 'declined');
});

test('"Update all" runs every ticked update as one change: one save point, one build, one undo step', async (context) => {
  const site = harness(context, { dependencies: { 'small-lib': '^1.0.0' }, installed: { 'small-lib': '1.0.0' } });
  const { plan, outcome } = await run(site, {
    kind: 'update-many',
    updates: [
      { name: 'tiny-lib', version: '1.1.0' },
      { name: 'small-lib', version: '1.2.0' },
    ],
  });
  assert.deepEqual(plan.targets, ['tiny-lib@1.1.0', 'small-lib@1.2.0'], 'both share a section and a version style: one command');
  assert.equal(plan.command, 'npm_config_save_prefix=^ npm install tiny-lib@1.1.0 small-lib@1.2.0 --save-prod --no-audit --no-fund --ignore-scripts');
  assert.deepEqual(plan.files[0]?.added, ['    "small-lib": "^1.2.0",', '    "tiny-lib": "^1.1.0"']);
  assert.equal(plan.major, false);
  assert.ok(outcome.kind === 'kept' && outcome.undo !== undefined);
  assert.equal(installedVersion(site, 'tiny-lib'), '1.1.0');
  assert.equal(installedVersion(site, 'small-lib'), '1.2.0');
  const status = site.service.job(site.root, ALL);
  assert.ok(status.ok && status.value.job?.kind === 'update-many' && status.value.job.count === 2, 'the run says it changed two packages');
  const token = outcome.kind === 'kept' ? outcome.undo : undefined;
  assert.ok(token !== undefined);
  assert.ok((await site.service.start(site.root, { kind: 'revert', token, direction: 'undo' }, ALL)).ok);
  await site.service.idle();
  assert.equal(installedVersion(site, 'tiny-lib'), '1.0.0', 'one undo puts both back');
  assert.equal(installedVersion(site, 'small-lib'), '1.0.0');
});

test('"Update all" with a failed install puts every package back, and refuses an update that is not one', async (context) => {
  const site = harness(context, { dependencies: { 'small-lib': '^1.0.0' }, installed: { 'small-lib': '1.0.0' } });
  const before = snapshotFolder(site.root);
  process.env['STANDIN_MODE'] = 'fail';
  const { outcome } = await run(site, {
    kind: 'update-many',
    updates: [
      { name: 'tiny-lib', version: '2.0.0' },
      { name: 'small-lib', version: '1.2.0' },
    ],
  });
  delete process.env['STANDIN_MODE'];
  assert.deepEqual(outcome, { kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' });
  assert.deepEqual(snapshotFolder(site.root), before, 'nothing of either update is left');
  const value = await state(site);
  const same = await site.service.plan(
    site.root,
    {
      revision: value.revision,
      change: {
        kind: 'update-many',
        updates: [
          { name: 'tiny-lib', version: '1.0.0' },
          { name: 'small-lib', version: '1.2.0' },
        ],
      },
      scripts: 'blocked',
    },
    ALL,
  );
  assert.deepEqual(same, { ok: false, error: { code: 'invalid' } }, 'a package already at that version is not an update');
  const unlisted = await site.service.plan(
    site.root,
    {
      revision: value.revision,
      change: {
        kind: 'update-many',
        updates: [
          { name: 'tiny-lib', version: '1.1.0' },
          { name: 'not-listed', version: '1.0.0' },
        ],
      },
      scripts: 'blocked',
    },
    ALL,
  );
  assert.deepEqual(unlisted, { ok: false, error: { code: 'invalid' } }, 'a package package.json does not list cannot be updated');
});

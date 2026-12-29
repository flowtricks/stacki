// Goal: a site that already failed to build can still take a package change, and only such a site. Every pair of answers
// is held to its outcome: built before and after (kept), built before and fails after (put back), failed before and
// builds after (kept), failed both times (asked, with Keep and Undo). "Failed before" counts only when a build of the
// site as it was really ran and failed; one that was stopped, ran out of time or could not start leaves it unknown, and
// the change is put back. While the question is open the site is byte for byte as it was, so closing the window,
// quitting or changing project needs no clean-up.
// Method: the real service runs a stand-in npm and a stand-in Astro (test/helpers/packagesStandIn.ts). The stand-in
// Astro fails on a broken tiny-lib, and on a file `src/BROKEN_SITE` with that file's text as its error. Whole folders
// are compared, node_modules included.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { sameBuildError } from '#dist/electron/project/packages/buildError.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import type { JobStatus, PackageChange, ScriptsChoice } from '#dist/shared/properties/packages/packagesContract.js';
import { snapshotFolder, standInSite, type StandInLibrary } from '../../../helpers/packagesStandIn.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const ALL = { packages: true, code: true };
const SITE_ERROR = 'Could not resolve ./Missing.astro';
const CONFIG = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n";
const UPDATE: PackageChange = { kind: 'update', name: 'tiny-lib', version: '1.1.0' };
/** Its version breaks the build by itself, with an error of its own. */
const BREAKING: PackageChange = { kind: 'update', name: 'tiny-lib', version: '2.0.0' };

const LIBRARY: StandInLibrary = {
  astro: { '7.4.13': { manifest: { bin: { astro: 'bin.js' } } }, '7.5.0': { manifest: { bin: { astro: 'bin.js' } } } },
  'tiny-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': { files: { BROKEN: 'yes' } } },
  'other-lib': { '1.0.0': {}, '1.1.0': {} },
  'script-lib': { '1.0.0': {}, '1.1.0': { postinstall: 'SCRIPT_RAN', manifest: { scripts: { postinstall: 'node setup.js' } } } },
  '@astrojs/mdx': { '4.3.0': { manifest: { keywords: ['astro-integration'] } } },
};

interface Harness {
  readonly root: string;
  readonly service: PackagesService;
  /** A second app on the same project: what is there after a quit and a new start. */
  readonly restarted: () => PackagesService;
  readonly restarts: string[];
  readonly savePoints: string[];
  readonly unsaved: { value: boolean };
  /** What the next runs of the build use instead of the project's Astro. */
  readonly build: { program: string | undefined; timeoutMs: number | undefined };
}

function harness(context: TestContext, options: { readonly brokenBefore: boolean }): Harness {
  const site = standInSite(context, {
    library: LIBRARY,
    latest: { '@astrojs/mdx': '4.3.0' },
    dependencies: { astro: '^7.4.13', 'tiny-lib': '^1.0.0', 'other-lib': '^1.0.0', 'script-lib': '^1.0.0' },
    installed: { astro: '7.4.13', 'tiny-lib': '1.0.0', 'other-lib': '1.0.0', 'script-lib': '1.0.0' },
    files: { 'astro.config.mjs': CONFIG, 'src/pages/index.astro': '<h1>Hello</h1>\n', ...(options.brokenBefore ? { 'src/BROKEN_SITE': SITE_ERROR } : {}) },
    astro: 'stand-in',
  });
  const restarts: string[] = [];
  const savePoints: string[] = [];
  const unsaved: Harness['unsaved'] = { value: false };
  const build: Harness['build'] = { program: undefined, timeoutMs: undefined };
  const start = (): PackagesService =>
    new PackagesService({
      run: (program, args, cwd, onLog, runOptions) =>
        runCreateCommand(program, args, cwd, onLog, {
          ...runOptions,
          timeoutMs: args[0] === 'build' ? (build.timeoutMs ?? runOptions.timeoutMs) : runOptions.timeoutMs,
        }),
      cli: (bin, args) => [build.program ?? bin, args],
      fetch: () => assert.fail('No test here reaches the network'),
      memory: memoryOnly(),
      textPort: plainTextPort,
      nodeVersion: async () => '22.23.4',
      managerVersion: async () => '10.9.9',
      history: { packageFiles: async () => 'clean', unsaved: async () => unsaved.value, savePoint: async (_root, message) => void savePoints.push(message) },
      restartPreview: (root) => restarts.push(root),
      now: Date.now,
      homePath: undefined,
    });
  return { root: site.root, service: start(), restarted: start, restarts, savePoints, unsaved, build };
}

async function begin(site: Harness, change: PackageChange, scripts: ScriptsChoice = 'blocked'): Promise<void> {
  const state = await site.service.read(site.root, ALL);
  assert.ok(state.ok);
  const request = { revision: state.value.revision, change, scripts };
  const plan = await site.service.plan(site.root, request, ALL);
  assert.ok(plan.ok, plan.ok ? '' : plan.error.code);
  assert.ok((await site.service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL)).ok);
}

function statusOf(site: Harness, service = site.service): JobStatus {
  const status = service.job(site.root, ALL);
  assert.ok(status.ok);
  return status.value;
}

async function ended(site: Harness) {
  await site.service.idle();
  const status = statusOf(site);
  assert.ok(status.job?.state === 'finished', 'the run finished');
  return { outcome: status.job.outcome, status };
}

async function change(site: Harness, wanted: PackageChange, scripts: ScriptsChoice = 'blocked') {
  await begin(site, wanted, scripts);
  return ended(site);
}

/** Runs a change that ends in the question; its offer, with the site proven to be exactly as it was. */
async function asked(site: Harness, wanted: PackageChange, scripts: ScriptsChoice = 'blocked') {
  const before = snapshotFolder(site.root);
  const { outcome, status } = await change(site, wanted, scripts);
  assert.ok(outcome.kind === 'broken-before', JSON.stringify([outcome, status.log]));
  assert.deepEqual(snapshotFolder(site.root), before, 'while the question is open, the site is as it was');
  assert.deepEqual(site.restarts, [], 'nothing changed, so the preview goes on');
  return { offer: outcome.offer, error: outcome.error, status, before };
}

async function keep(site: Harness, offer: string) {
  const started = await site.service.start(site.root, { kind: 'keep', token: offer }, ALL);
  assert.ok(started.ok, started.ok ? '' : started.error.code);
  return ended(site);
}

function installed(site: Harness, name: string): string | undefined {
  const file = path.join(site.root, 'node_modules', ...name.split('/'), 'package.json');
  return fs.existsSync(file) ? /"version":"([^"]+)"/.exec(fs.readFileSync(file, 'utf8'))?.[1] : undefined;
}

const manifest = (site: Harness): string => fs.readFileSync(path.join(site.root, 'package.json'), 'utf8');

test('a site that built before is never asked about: a change that breaks it is put back', async (context) => {
  const site = harness(context, { brokenBefore: false });
  assert.deepEqual((await change(site, UPDATE)).outcome.kind, 'kept');
  const before = snapshotFolder(site.root);
  const { outcome } = await change(site, BREAKING);
  assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('a change that mends a broken site is kept without a question', async (context) => {
  const site = harness(context, { brokenBefore: false });
  // The site is broken by the version it has, and the update takes that away.
  fs.writeFileSync(path.join(site.root, 'node_modules', 'tiny-lib', 'BROKEN'), 'yes');
  const { outcome } = await change(site, UPDATE);
  assert.ok(outcome.kind === 'kept');
  assert.equal(outcome.build, 'passed');
});

test('a site that was already broken is asked about, with both errors and whether they differ', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const same = await asked(site, UPDATE);
  assert.equal(same.error, 'same');
  assert.deepEqual(
    same.status.failedBuilds.map((build) => [build.site, build.error]),
    [
      ['changed', SITE_ERROR],
      ['unchanged', SITE_ERROR],
    ],
  );
  const different = await asked(site, BREAKING);
  assert.equal(different.error, 'different');
  assert.deepEqual(
    different.status.failedBuilds.map((build) => [build.site, build.error]),
    [
      ['changed', '[vite] Build failed: tiny-lib'],
      ['unchanged', SITE_ERROR],
    ],
  );
  assert.notEqual(different.offer, same.offer);
  const stale = await site.service.start(site.root, { kind: 'keep', token: same.offer }, ALL);
  assert.deepEqual(stale, { ok: false, error: { code: 'undo-gone' } }, 'a new change answers the question about the earlier one');
});

test('Keep makes the change, and it can be undone and redone like any other', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const { offer, before } = await asked(site, UPDATE);
  site.unsaved.value = true; // Edited while the question was open.
  const { outcome } = await keep(site, offer);
  assert.ok(outcome.kind === 'kept', JSON.stringify(outcome));
  assert.equal(outcome.build, 'failed', 'it is never said that the site builds');
  assert.equal(installed(site, 'tiny-lib'), '1.1.0');
  assert.match(manifest(site), /"tiny-lib": "\^1\.1\.0"/);
  assert.deepEqual(site.restarts, [site.root]);
  assert.deepEqual(site.savePoints, ['Save point before changing tiny-lib'], 'work since then is saved first');
  assert.ok(outcome.undo !== undefined);
  const kept = snapshotFolder(site.root);
  for (const [direction, wanted] of [
    ['undo', before],
    ['redo', kept],
  ] as const) {
    assert.ok((await site.service.start(site.root, { kind: 'revert', token: outcome.undo, direction }, ALL)).ok);
    assert.deepEqual((await ended(site)).outcome, { kind: 'reverted' });
    assert.deepEqual(snapshotFolder(site.root), wanted, direction);
  }
});

test('Undo leaves the site as it was, and the question is closed for good', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const { offer, before } = await asked(site, BREAKING);
  assert.ok(site.service.cancel(site.root, ALL).ok);
  const { outcome } = await ended(site);
  assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'failed' });
  assert.deepEqual(await site.service.start(site.root, { kind: 'keep', token: offer }, ALL), { ok: false, error: { code: 'undo-gone' } });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('every kind of change is asked about, and Keep makes exactly that change', async (context) => {
  for (const [wanted, made] of [
    [UPDATE, (site: Harness) => installed(site, 'tiny-lib') === '1.1.0'],
    [{ kind: 'update', name: 'astro', version: '7.5.0' }, (site: Harness) => installed(site, 'astro') === '7.5.0'],
    [
      {
        kind: 'update-many',
        updates: [
          { name: 'tiny-lib', version: '1.1.0' },
          { name: 'other-lib', version: '1.1.0' },
        ],
      },
      (site: Harness) => installed(site, 'tiny-lib') === '1.1.0' && installed(site, 'other-lib') === '1.1.0',
    ],
    [{ kind: 'remove', name: 'other-lib' }, (site: Harness) => installed(site, 'other-lib') === undefined && !manifest(site).includes('other-lib')],
    [
      { kind: 'add', name: '@astrojs/mdx', version: '4.3.0', section: 'dependencies', integration: true },
      (site: Harness) => installed(site, '@astrojs/mdx') === '4.3.0' && fs.readFileSync(path.join(site.root, 'astro.config.mjs'), 'utf8').includes('mdx()'),
    ],
  ] as const satisfies readonly (readonly [PackageChange, (site: Harness) => boolean])[]) {
    const site = harness(context, { brokenBefore: true });
    const { offer, before } = await asked(site, wanted);
    const { outcome } = await keep(site, offer);
    assert.ok(outcome.kind === 'kept', `${wanted.kind}: ${JSON.stringify(outcome)}`);
    assert.ok(made(site), `${wanted.kind} is in the site`);
    // The project's own file that went with it is taken back too.
    assert.ok(outcome.undo !== undefined);
    assert.ok((await site.service.start(site.root, { kind: 'revert', token: outcome.undo, direction: 'undo' }, ALL)).ok);
    await site.service.idle();
    assert.deepEqual(snapshotFolder(site.root), before, `${wanted.kind} is undone whole`);
  }
});

test('Keep runs install scripts only when they were allowed for that change', async (context) => {
  for (const scripts of ['blocked', 'allowed'] as const) {
    const site = harness(context, { brokenBefore: true });
    const state = await site.service.read(site.root, ALL);
    assert.ok(state.ok);
    const marker = path.join(site.root, 'SCRIPT_RAN');
    const { outcome } = await change(site, { kind: 'update', name: 'script-lib', version: '1.1.0' }, scripts);
    assert.ok(outcome.kind === 'broken-before');
    fs.rmSync(marker, { force: true }); // What a script did cannot be put back; Keep must run it again.
    assert.equal((await keep(site, outcome.offer)).outcome.kind, 'kept');
    assert.equal(fs.existsSync(marker), scripts === 'allowed', scripts);
  }
});

test('closing the window or changing project leaves the question open and the site whole; quitting ends both', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const elsewhere = path.join(path.dirname(site.root), 'another');
  fs.mkdirSync(elsewhere);
  const { offer, before } = await asked(site, UPDATE);
  // Another project says nothing of this one, and coming back finds the same question.
  const other = site.service.job(elsewhere, ALL);
  assert.ok(other.ok && other.value.job === undefined);
  assert.deepEqual(await site.service.start(elsewhere, { kind: 'keep', token: offer }, ALL), { ok: false, error: { code: 'undo-gone' } });
  const again = statusOf(site).job;
  assert.ok(again?.state === 'finished' && again.outcome.kind === 'broken-before');
  // After a quit there is no question, nothing to finish, and the site takes changes as before.
  const next = site.restarted();
  assert.equal(statusOf(site, next).job, undefined);
  const state = await next.read(site.root, ALL);
  assert.ok(state.ok);
  assert.equal(state.value.block, undefined);
  assert.deepEqual(await next.start(site.root, { kind: 'keep', token: offer }, ALL), { ok: false, error: { code: 'undo-gone' } });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('Keep is refused when the package files changed while the question was open', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const { offer } = await asked(site, UPDATE);
  fs.writeFileSync(path.join(site.root, 'package.json'), `${manifest(site)}\n`);
  const edited = snapshotFolder(site.root);
  assert.deepEqual(await site.service.start(site.root, { kind: 'keep', token: offer }, ALL), { ok: false, error: { code: 'changed' } });
  assert.deepEqual(snapshotFolder(site.root), edited, 'nothing is written over the edit');
  assert.equal((await ended(site)).outcome.kind, 'restored', 'and the question is closed');
});

test('Keep that cannot finish puts everything back', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const { offer, before } = await asked(site, UPDATE);
  process.env['STANDIN_MODE'] = 'fail';
  const { outcome } = await keep(site, offer);
  delete process.env['STANDIN_MODE'];
  assert.deepEqual(outcome, { kind: 'restored', reason: 'install-failed', buildBefore: 'not-checked' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

/** Waits until the changed site's build has failed and the site as it was is being built. */
const checking = (site: Harness): Promise<unknown> =>
  waitFor({
    what: 'the build of the site as it was',
    read: () => statusOf(site),
    until: (status: JobStatus) => status.job?.state === 'running' && status.job.phase === 'checking' && status.log.endsWith('> astro build\n\n'),
  });

test('a build of the site as it was that is stopped or runs out of time proves nothing: no question', async (context) => {
  for (const end of ['cancel', 'timeout'] as const) {
    const site = harness(context, { brokenBefore: false });
    fs.writeFileSync(path.join(site.root, 'src', 'BROKEN_SITE'), 'HANG');
    const before = snapshotFolder(site.root);
    site.build.timeoutMs = end === 'timeout' ? 3_000 : undefined;
    await begin(site, BREAKING); // Fails on tiny-lib before it would hang.
    if (end === 'cancel') {
      await checking(site);
      assert.ok(site.service.cancel(site.root, ALL).ok);
    }
    const { outcome } = await ended(site);
    assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'not-checked' }, end);
    assert.deepEqual(snapshotFolder(site.root), before);
  }
});

test('a build that cannot be started proves nothing either, before or after', async (context) => {
  const site = harness(context, { brokenBefore: true });
  const before = snapshotFolder(site.root);
  site.build.program = path.join(site.root, 'no-such-program');
  const { outcome } = await change(site, UPDATE);
  assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'not-checked' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('an error is the same past what differs between two builds, and different otherwise', () => {
  const error = (folder: string, hash: string, time: string, name: string): string =>
    `Cannot find '${name}' in /site/node_modules/.stacki-build/${folder}/out/server/chunks/page_${hash}.mjs\nafter ${time}`;
  assert.ok(sameBuildError(error('41-aB3dE9', 'Dx81hQ_a', '1.21s', 'a'), error('41-Zz0Yy1', 'C-0Kq9Lm', '903ms', 'a')));
  assert.ok(!sameBuildError(error('41-aB3dE9', 'Dx81hQ_a', '1.21s', 'a'), error('41-aB3dE9', 'Dx81hQ_a', '1.21s', 'b')));
  assert.ok(sameBuildError('one\r\ntwo', 'one\ntwo '));
});

// Goal: going to a Cloudflare adapter that reads cloudflare.config.ts is one reviewed change: the new file is shown first,
// made with the update, undone with it, and what could not be carried into it is named; and any change to a version
// Stacki has not been tested with says so without stopping it.
// Method: temporary npm sites with a stand-in `npm` and `astro` (packagesStandIn.ts), run by the real service, and a
// stand-in for Cloudflare's converter. The whole folder is compared before and after. No network.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import type { convertWranglerConfig } from '#dist/electron/project/cloudflare/convertConfig.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import type { PackageChange } from '#dist/shared/properties/packages/packagesContract.js';
import { parsePackagesPlan, parsePackagesState } from '#dist/shared/properties/packages/packagesReplies.js';
import { snapshotFolder, standInSite } from '../../../helpers/packagesStandIn.ts';

const ALL = { packages: true, code: true };
const ADAPTER = '@astrojs/cloudflare';
const WRANGLER = '{ // Mine.\n"name":"site","main":"@astrojs/cloudflare/entrypoints/server","vars":{"STRIPE_SECRET":"sk"}}\n';
const CONFIG = 'import { defineConfig } from "cf/config";\n\nexport default defineConfig({});\n';
const LEFT = [
  { path: 'vars.STRIPE_SECRET', reason: { kind: 'secret' } },
  { path: 'alias', reason: { kind: 'tool', text: 'Move `alias` to your Vite config.' } },
] as const;

const converts: typeof convertWranglerConfig = async () => ({ ok: true, value: { text: CONFIG, left: LEFT } });

function harness(
  context: TestContext,
  options: { readonly adapter?: string; readonly convert?: typeof convertWranglerConfig; readonly files?: Readonly<Record<string, string>> } = {},
) {
  const adapter = options.adapter ?? '14.4.11';
  const versions = Object.fromEntries(['14.4.11', '14.4.12', '15.0.1', '15.1.0', '99.0.0'].map((version) => [version, {}]));
  const site = standInSite(context, {
    library: {
      astro: { '7.5.0': { manifest: { bin: { astro: 'bin.js' } } } },
      [ADAPTER]: versions,
      cf: { '1.4.0': {} },
      'tiny-lib': { '1.0.0': {}, '1.1.0': {}, '2.0.0': { files: { BROKEN: 'yes' } } },
    },
    dependencies: { astro: '^7.5.0', [ADAPTER]: `^${adapter}`, 'tiny-lib': '^1.0.0' },
    installed: { astro: '7.5.0', [ADAPTER]: adapter, 'tiny-lib': '1.0.0' },
    files: { 'wrangler.jsonc': WRANGLER, '.gitignore': 'node_modules/\n', ...options.files },
    astro: 'stand-in',
  });
  const service = new PackagesService({
    run: runCreateCommand,
    cli: (bin, args) => [bin, args],
    fetch: () => assert.fail('No test here reaches the network'),
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => '22.23.4',
    managerVersion: async () => '10.9.9',
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: () => undefined,
    now: Date.now,
    homePath: undefined,
    convertCloudflare: options.convert ?? converts,
  });
  return { service, root: site.root, calls: site.calls };
}

type Site = ReturnType<typeof harness>;

async function state(site: Site) {
  const read = await site.service.read(site.root, ALL);
  assert.ok(read.ok);
  return parsePackagesState(JSON.parse(JSON.stringify(read.value)));
}

async function planned(site: Site, change: PackageChange) {
  const { revision } = await state(site);
  const plan = await site.service.plan(site.root, { revision, change, scripts: 'blocked' }, ALL);
  assert.ok(plan.ok, plan.ok ? '' : plan.error.code);
  // As the screen gets it: over the bridge, through the parser.
  return parsePackagesPlan(JSON.parse(JSON.stringify(plan.value)));
}

async function run(site: Site, change: PackageChange) {
  const plan = await planned(site, change);
  const { revision } = await state(site);
  const started = await site.service.start(site.root, { kind: 'change', request: { revision, change, scripts: 'blocked' }, plan: plan.digest }, ALL);
  assert.ok(started.ok, started.ok ? '' : started.error.code);
  await site.service.idle();
  const status = site.service.job(site.root, ALL);
  assert.ok(status.ok && status.value.job?.state === 'finished');
  return { plan, outcome: status.value.job.outcome };
}

const read = (site: Site, file: string): string | undefined => {
  const at = path.join(site.root, file);
  return fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : undefined;
};

for (const [how, change] of [
  ['its own update', { kind: 'update', name: ADAPTER, version: '15.0.1' }],
  [
    '"Update all"',
    {
      kind: 'update-many',
      updates: [
        { name: ADAPTER, version: '15.0.1' },
        { name: 'tiny-lib', version: '1.1.0' },
      ],
    },
  ],
] as const) {
  test(`14 to 15 by ${how} makes cloudflare.config.ts, and one undo takes everything back`, async (context) => {
    const site = harness(context);
    const before = snapshotFolder(site.root);
    const { plan, outcome } = await run(site, change);
    assert.deepEqual(plan.notices, [{ kind: 'cloudflare-config', source: 'wrangler.jsonc', left: LEFT }]);
    assert.deepEqual(
      plan.files.map((file) => [file.file, file.created]),
      [
        ['package.json', false],
        ['cloudflare.config.ts', true],
        ['.gitignore', false],
      ],
    );
    assert.equal(plan.targets.at(-1), 'cf@1.4.0');
    assert.match(plan.command, /\n.*npm install cf@1\.4\.0 --save-dev/);
    assert.ok(outcome.kind === 'kept' && outcome.undo !== undefined, JSON.stringify(outcome));
    assert.equal(read(site, 'cloudflare.config.ts'), CONFIG);
    assert.equal(read(site, 'wrangler.jsonc'), WRANGLER, 'The person’s own file stays as it is');
    assert.equal(read(site, '.gitignore'), 'node_modules/\n.cloudflare/\n');
    assert.match(read(site, 'package.json') ?? '', /"devDependencies": \{\s+"cf": "\^1\.4\.0"/);
    const undone = await site.service.start(site.root, { kind: 'revert', token: outcome.undo, direction: 'undo' }, ALL);
    assert.ok(undone.ok);
    await site.service.idle();
    assert.deepEqual(snapshotFolder(site.root), before, 'Nothing of the move is left');
    const redone = await site.service.start(site.root, { kind: 'revert', token: outcome.undo, direction: 'redo' }, ALL);
    assert.ok(redone.ok);
    await site.service.idle();
    assert.equal(read(site, 'cloudflare.config.ts'), CONFIG);
  });
}

test('a site that does not build with the change gets every file back', async (context) => {
  const site = harness(context);
  const before = snapshotFolder(site.root);
  const { outcome } = await run(site, {
    kind: 'update-many',
    updates: [
      { name: ADAPTER, version: '15.0.1' },
      { name: 'tiny-lib', version: '2.0.0' },
    ],
  });
  assert.deepEqual(outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' });
  assert.deepEqual(snapshotFolder(site.root), before);
});

test('nothing goes along with an update inside 14, or on a site that has the new file', async (context) => {
  const convert: typeof convertWranglerConfig = async () => assert.fail('There is nothing to convert');
  const within = await planned(harness(context, { convert }), { kind: 'update', name: ADAPTER, version: '14.4.12' });
  assert.deepEqual([within.notices, within.files.map((file) => file.file)], [[], ['package.json']]);
  const own = harness(context, { convert, files: { 'cloudflare.config.ts': CONFIG } });
  assert.deepEqual((await planned(own, { kind: 'update', name: ADAPTER, version: '15.0.1' })).notices, []);
});

test('a Wrangler file that cannot be converted is said before anything runs', async (context) => {
  for (const reason of ['unreadable', 'failed'] as const) {
    const site = harness(context, { convert: async () => ({ ok: false, error: reason }) });
    const plan = await planned(site, { kind: 'update', name: ADAPTER, version: '15.0.1' });
    assert.deepEqual(plan.notices, [{ kind: 'cloudflare-config-failed', source: 'wrangler.jsonc', reason }]);
    assert.deepEqual(plan.targets, [`${ADAPTER}@15.0.1`], 'Nothing is added for a file that is not made');
  }
});

test('a site already on 15 with only a Wrangler file is offered the same, and is right afterwards', async (context) => {
  const site = harness(context, { adapter: '15.0.1' });
  assert.deepEqual((await state(site)).cloudflare, { wranglerFile: 'wrangler.jsonc', cfVersion: '1.4.0' });
  const add = { kind: 'add', name: 'cf', version: '1.4.0', section: 'devDependencies', integration: false } as const;
  const { plan, outcome } = await run(site, add);
  assert.deepEqual(plan.notices, [{ kind: 'cloudflare-config', source: 'wrangler.jsonc', left: LEFT }]);
  assert.deepEqual(plan.targets, ['cf@1.4.0'], 'The package is added once');
  assert.equal(outcome.kind, 'kept', JSON.stringify(outcome));
  assert.equal((await state(site)).cloudflare, undefined);
  const { revision } = await state(site);
  const again = await site.service.plan(site.root, { revision, change: add, scripts: 'blocked' }, ALL);
  assert.deepEqual(again, { ok: false, error: { code: 'invalid' } }, 'A package that is there is not added again');
});

test('where cf is a dependency already, only the file is made', async (context) => {
  const site = harness(context, { adapter: '15.0.1' });
  const manifest = path.join(site.root, 'package.json');
  fs.writeFileSync(manifest, (read(site, 'package.json') ?? '').replace('"tiny-lib": "^1.0.0"', '"tiny-lib": "^1.0.0",\n    "cf": "1.3.0"'));
  const kept = read(site, 'package.json');
  const { plan, outcome } = await run(site, { kind: 'add', name: 'cf', version: '1.4.0', section: 'devDependencies', integration: false });
  assert.deepEqual(
    plan.files.map((file) => file.file),
    ['cloudflare.config.ts', '.gitignore'],
  );
  assert.equal(outcome.kind, 'kept', JSON.stringify(outcome));
  assert.equal(read(site, 'package.json'), kept, 'The person’s own version stays');
  assert.equal(read(site, 'cloudflare.config.ts'), CONFIG);
});

test('a version Stacki has not been tested with is named beside the config change, by every route, and still goes ahead', async (context) => {
  const untested = { kind: 'untested-version', name: ADAPTER, version: '99.0.0', tested: '15' } as const;
  const one = await planned(harness(context), { kind: 'update', name: ADAPTER, version: '99.0.0' });
  assert.deepEqual(
    one.notices.map((notice) => notice.kind),
    ['untested-version', 'cloudflare-config'],
    'One review says both',
  );
  assert.deepEqual(one.notices[0], untested);
  const many = {
    kind: 'update-many',
    updates: [
      { name: ADAPTER, version: '99.0.0' },
      { name: 'tiny-lib', version: '1.1.0' },
    ],
  } as const;
  assert.deepEqual((await planned(harness(context), many)).notices[0], untested);
  const added = await planned(harness(context), { kind: 'add', name: 'wrangler', version: '99.0.0', section: 'devDependencies', integration: false });
  assert.deepEqual(added.notices, [{ kind: 'untested-version', name: 'wrangler', version: '99.0.0', tested: '4' }]);
  assert.equal((await run(harness(context), many)).outcome.kind, 'kept');
  const failed = await run(harness(context), { ...many, updates: [many.updates[0], { name: 'tiny-lib', version: '2.0.0' }] });
  assert.deepEqual(failed.outcome, {
    kind: 'restored',
    reason: 'build-failed',
    buildBefore: 'passed',
    untested: { name: ADAPTER, version: '99.0.0' },
  });
});

test('a site already on an untested major opens as one on the newest tested, and a failure names it', async (context) => {
  const site = harness(context, { adapter: '99.0.0', files: { 'cloudflare.config.ts': CONFIG } });
  assert.equal((await state(site)).cloudflare, undefined);
  const { plan, outcome } = await run(site, { kind: 'update', name: 'tiny-lib', version: '2.0.0' });
  assert.deepEqual(plan.notices, []);
  assert.deepEqual(outcome.kind === 'restored' ? outcome.untested : undefined, { name: ADAPTER, version: '99.0.0' });
});

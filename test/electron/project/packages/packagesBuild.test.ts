// Goal: the test build that decides whether a package change is kept is a real Astro build. An update whose new
// version the site's code still works with builds and is kept; an update that breaks the code fails the real build,
// is put back whole, and the site is built once more to show it built before. Method: a small Astro site under the OS
// temp directory whose node_modules links every package of the Astro Studio installs (studio/node_modules, Astro
// 7.4.13) except one small library, which a stand-in npm on PATH installs and reinstalls from a fixed library
// (test/helpers/packagesStandIn.ts); the service runs the project's own `astro build` into a temporary folder. Without
// that Astro installed the suite says so and skips. Nothing reaches the network.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { resolveCliEntry } from '#dist/electron/lib/nodeTools.js';
import { plainTextPort } from '#dist/electron/project/changeSteps/textFiles.js';
import { memoryOnly } from '#dist/electron/project/packages/packagesMemory.js';
import { PackagesService } from '#dist/electron/project/packages/packagesService.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import { snapshotFolder, standInSite } from '../../../helpers/packagesStandIn.ts';

const STUDIO_MODULES = path.resolve('studio/node_modules');
const ALL = { packages: true, code: true };
const ESM = { type: 'module', main: 'index.js' };

test('a real Astro build keeps a working update and puts back one that breaks the site', async (context) => {
  if (!fs.existsSync(path.join(STUDIO_MODULES, 'astro', 'bin', 'astro.mjs'))) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const site = standInSite(context, {
    library: {
      'tiny-lib': {
        '1.0.0': { manifest: ESM, files: { 'index.js': 'export const hello = () => "one";\n' } },
        '1.1.0': { manifest: ESM, files: { 'index.js': 'export const hello = () => "one point one";\n' } },
        '1.2.0': { manifest: ESM, files: { 'index.js': 'export const hello = () => "one point two";\n' } },
        '2.0.0': { manifest: ESM, files: { 'index.js': 'export const goodbye = () => "two";\n' } },
      },
    },
    dependencies: { astro: '^7.4.13', 'tiny-lib': '^1.0.0' },
    installed: { 'tiny-lib': '1.0.0' },
    files: {
      'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
      'src/pages/index.astro': "---\nimport { hello } from 'tiny-lib';\n---\n<h1>{hello()}</h1>\n",
    },
    astro: 'none',
  });
  // Every installed package but the one the stand-in manages is the Studio's own, linked, never changed.
  // Caches (.vite, .astro) are left out so this build never shares one with another suite's.
  for (const entry of fs.readdirSync(STUDIO_MODULES)) {
    const target = path.join(site.root, 'node_modules', entry);
    if (entry.startsWith('.') && entry !== '.bin') {
      continue;
    }
    if (!fs.existsSync(target)) {
      fs.symlinkSync(path.join(STUDIO_MODULES, entry), target, 'dir');
    }
  }
  const service = new PackagesService({
    run: (program, args, cwd, onLog, options) => runCreateCommand(program, args, cwd, onLog, options),
    // The project's .bin/astro (astro.cmd on Windows, which Node cannot run as a script), turned into its JavaScript
    // entry by Desktop's own resolveCliEntry and run by this Node, as nodeCliCommand does.
    cli: (bin, args) => {
      const entry = resolveCliEntry(bin);
      assert.ok(entry !== undefined, `the astro entry behind ${bin} is found`);
      return [process.execPath, [entry, ...args]];
    },
    fetch: () => assert.fail('No build test reaches the network'),
    memory: memoryOnly(),
    textPort: plainTextPort,
    nodeVersion: async () => process.versions.node,
    managerVersion: async () => '10.9.9',
    history: { packageFiles: async () => 'clean', unsaved: async () => false, savePoint: async () => undefined },
    restartPreview: () => undefined,
    now: Date.now,
    homePath: undefined,
  });
  const update = async (version: string) => {
    const state = await service.read(site.root, ALL);
    assert.ok(state.ok);
    assert.equal(state.value.block, undefined, String(state.value.block));
    const request = { revision: state.value.revision, change: { kind: 'update', name: 'tiny-lib', version }, scripts: 'blocked' } as const;
    const plan = await service.plan(site.root, request, ALL);
    assert.ok(plan.ok);
    assert.ok((await service.start(site.root, { kind: 'change', request, plan: plan.value.digest }, ALL)).ok);
    await service.idle();
    const job = service.job(site.root, ALL);
    assert.ok(job.ok && job.value.job?.state === 'finished');
    return { outcome: job.value.job.outcome, log: job.value.log, failedBuilds: job.value.failedBuilds };
  };
  const kept = await update('1.1.0');
  assert.equal(kept.outcome.kind, 'kept', kept.log);
  assert.match(kept.log, /astro build/);
  assert.equal(fs.existsSync(path.join(site.root, 'dist')), false, 'the test build never writes the site’s own dist');
  const before = snapshotFolder(path.join(site.root, 'node_modules', 'tiny-lib'));
  const manifest = fs.readFileSync(path.join(site.root, 'package.json'), 'utf8');
  const broken = await update('2.0.0');
  assert.deepEqual(broken.outcome, { kind: 'restored', reason: 'build-failed', buildBefore: 'passed' }, broken.log);
  assert.match(broken.log, /hello/, 'the build’s own error is in the output');
  assert.deepEqual(
    broken.failedBuilds.map((build) => build.site),
    ['changed'],
  );
  assert.match(broken.failedBuilds[0]?.error ?? '', /hello/, 'the error is told on its own');
  assert.doesNotMatch(broken.failedBuilds[0]?.error ?? '', /Stack trace|\[build\]/);
  assert.deepEqual(snapshotFolder(path.join(site.root, 'node_modules', 'tiny-lib')), before);
  assert.equal(fs.readFileSync(path.join(site.root, 'package.json'), 'utf8'), manifest);
  // The same site, now broken by its own code: Astro's own words are told to be the same error or another.
  const page = path.join(site.root, 'src', 'pages', 'index.astro');
  const working = fs.readFileSync(page, 'utf8');
  fs.writeFileSync(page, "---\nimport { hello } from 'tiny-lib';\nhello();\nthrow new Error('No menu found');\n---\n<h1>{hello()}</h1>\n");
  const same = await update('1.2.0');
  assert.ok(same.outcome.kind === 'broken-before', same.log);
  assert.equal(same.outcome.error, 'same', JSON.stringify(same.failedBuilds.map((build) => build.error)));
  assert.match(same.failedBuilds[1]?.error ?? '', /No menu found/);
  const different = await update('2.0.0');
  assert.ok(different.outcome.kind === 'broken-before', different.log);
  assert.equal(different.outcome.error, 'different', JSON.stringify(different.failedBuilds.map((build) => build.error)));
  fs.writeFileSync(page, working);
});

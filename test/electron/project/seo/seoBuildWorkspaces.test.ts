// Goal: "Build to see the result" builds a site of a workspace, whichever manager installed it. Its packages may be at
// the workspace's root (Bun hoisted) or be links to a store there (pnpm, Bun isolated), its config may read a file above
// the site, and it may use another package of the workspace; the copy that is built must reach all three, and a program
// the build writes and then runs, as a server-rendered site's does, must find its packages from where it was written.
// Method: the real pnpm and Bun install small packages from a registry on this computer. In place of Astro, the build is
// a Node program in the copy that does those things, so no network and no real build is needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { buildInTemporary } from '#dist/electron/project/seo/seoBuild.js';
import { bunSite, BUN_LAYOUTS } from '../../../helpers/bunSite.ts';
import { pnpmSite, type FixtureLibrary } from '../../../helpers/pnpmSite.ts';

const BUILD_TIMEOUT_MS = 60_000;
const LIBRARY: FixtureLibrary = { 'tiny-lib': { '1.0.0': {} } };
const BUILD = `const fs = require('fs');
const path = require('path');
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
// What a server build does: write a program, run it, and let it find the site's packages from where it is.
fs.writeFileSync(path.join(out, 'server.cjs'), "module.exports = require('tiny-lib').version + ' ' + require('@web/ui').name;");
const made = require(path.join(out, 'server.cjs'));
fs.writeFileSync(path.join(out, 'robots.txt'), made + ' ' + require('../../address.json').site);
`;
const FILES = {
  'address.json': '{ "site": "https://vets.example" }\n',
  'packages/ui/package.json': JSON.stringify({ name: '@web/ui', version: '1.0.0', main: 'index.js' }),
  'packages/ui/index.js': "exports.name = 'ui';\n",
  'apps/web/package.json': JSON.stringify({ name: 'web', dependencies: { 'tiny-lib': '1.0.0', '@web/ui': 'workspace:*' } }),
  'apps/web/build.cjs': BUILD,
};

const LAYOUTS: Readonly<Record<string, (context: TestContext) => Promise<{ readonly parent: string; readonly root: string }>>> = {
  pnpm: (context) =>
    pnpmSite(context, { library: LIBRARY, manifest: {}, files: { ...FILES, 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n  - packages/*\n' } }),
  ...Object.fromEntries(
    BUN_LAYOUTS.map((layout) => [
      `Bun ${layout}`,
      (context: TestContext) => bunSite(context, { layout, library: LIBRARY, manifest: { workspaces: ['apps/*', 'packages/*'] }, files: FILES }),
    ]),
  ),
};

for (const [name, make] of Object.entries(LAYOUTS)) {
  test(`${name} workspace: the copy builds with the workspace's packages and files, and the site is left alone`, async (context) => {
    const { parent, root } = await make(context);
    const site = path.join(root, 'apps', 'web');
    const temporary = path.join(parent, 'builds');
    fs.mkdirSync(temporary);
    const before = fs.readdirSync(site).sort();
    const built = await buildInTemporary(
      site,
      'dist',
      {
        temporaryRoot: () => temporary,
        timeoutMs: BUILD_TIMEOUT_MS,
        start: (copy, out) => spawn(process.execPath, ['build.cjs', out], { cwd: copy, stdio: ['ignore', 'pipe', 'pipe'] }),
      },
      new AbortController().signal,
    );
    assert.ok(built.ok, 'the build finishes');
    assert.equal(fs.readFileSync(path.join(built.value.out, 'robots.txt'), 'utf8'), '1.0.0 ui https://vets.example');
    await built.value.done();
    assert.deepEqual(fs.readdirSync(temporary), [], 'the copy is removed');
    assert.deepEqual(fs.readdirSync(site).sort(), before);
    assert.ok(fs.existsSync(path.join(root, 'packages', 'ui', 'index.js')), 'removing the copy removes its links, never what they lead to');
  });
}

// Goal: a site publishes the same whichever package manager installed it. A publish builds a copy of the site, so the
// copy needs the packages where that manager put them, the site's own files when it sits inside a workspace, and its
// scripts run by a program that agrees to run them.
// Method: the copy is made by the app's own snapshot from real Git repositories, with node_modules laid out by hand as
// npm and pnpm leave it, links and all, and a Node process in the copy then imports the packages. The scripts are run
// by the real pnpm and the real Bun, on sites they installed from a registry on this computer (test/helpers/pnpmSite.ts
// and bunSite.ts), Bun in both of its layouts. Windows' ways of finding a manager are asked on every platform.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { git, setToolPathHome } from '#dist/electron/lib/nodeTools.js';
import { deployToolInstallArguments } from '#dist/electron/project/publishAccount.js';
import { runPublishCommandOutput, runPublishScripts } from '#dist/electron/project/publishCommands.js';
import { packageManagerInstalled, projectHasWrangler, resolvePublishExecutable } from '#dist/electron/project/publishExecutable.js';
import { siteScriptCommand } from '#dist/electron/project/publishScript.js';
import { createPublishSnapshot, type PublishSnapshot } from '#dist/electron/project/publishSnapshot.js';
import { BUN_LAYOUTS, bunSite } from '../../helpers/bunSite.ts';
import { pnpmSite } from '../../helpers/pnpmSite.ts';
import { buildProject, removeProject, type FixtureFiles } from '../../helpers/projectFixtures.ts';

setToolPathHome(homedir());

const PRINT = "import { name } from 'direct';\nimport { shared } from '../../tools/shared.mjs';\nprocess.stdout.write(name + ' ' + shared);\n";
const DIRECT: FixtureFiles = {
  'package.json': '{"name":"direct","version":"1.0.0","type":"module","main":"index.js"}',
  // A dependency of its own: reached only when the link to the package resolves to its real folder.
  'index.js': "export { name } from 'indirect';\n",
};
const INDIRECT: FixtureFiles = {
  'package.json': '{"name":"indirect","version":"1.0.0","type":"module","main":"index.js"}',
  'index.js': "export const name = 'installed';\n",
};
const WORKSPACE: FixtureFiles = {
  '.gitignore': 'node_modules/\n',
  'package.json': '{"private":true,"workspaces":["apps/*"]}',
  'tools/shared.mjs': "export const shared = 'above';\n",
  'apps/web/package.json': '{"name":"web","private":true,"type":"module"}',
  'apps/web/print.mjs': PRINT,
};

function under(folder: string, files: FixtureFiles): FixtureFiles {
  return Object.fromEntries(Object.entries(files).map(([name, text]) => [`${folder}/${name}`, text]));
}

function build(context: TestContext, files: FixtureFiles, links: Readonly<Record<string, string>> = {}): string {
  const { root } = buildProject(files, 'stacki-publish-managers-');
  context.after(() => removeProject(root));
  for (const [link, target] of Object.entries(links)) {
    const file = path.join(root, ...link.split('/'));
    const folder = path.join(root, ...target.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Relative, as pnpm and Bun write them; Windows gets the junction they use there, which holds a full path.
    fs.symlinkSync(process.platform === 'win32' ? folder : path.relative(path.dirname(file), folder), file, 'junction');
  }
  return root;
}

async function snapshotOf(context: TestContext, root: string): Promise<PublishSnapshot> {
  const captured = await createPublishSnapshot(root);
  assert.ok(captured.ok, captured.ok ? '' : captured.error.message);
  context.after(() => fs.rmSync(captured.value.temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return captured.value;
}

/** One commit of everything: a publish takes the site's folder as it is on disk, and the rest as last committed. */
async function commitAll(root: string): Promise<void> {
  await git(root, ['init', '--initial-branch=main']);
  await git(root, ['add', '--all']);
  await git(root, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--message=site']);
}

const printed = (site: string): string => execFileSync(process.execPath, ['print.mjs'], { cwd: site, encoding: 'utf8' });

test('a site in a workspace is copied with what it reads above its folder, and runs on hoisted packages', async (context) => {
  // The hoisted layout of npm, Yarn and Bun: everything is at the workspace’s root, and the site has no node_modules.
  const root = build(context, { ...WORKSPACE, ...under('node_modules/direct', DIRECT), ...under('node_modules/indirect', INDIRECT) });
  await commitAll(root);
  const snapshot = await snapshotOf(context, path.join(root, 'apps', 'web'));
  assert.equal(path.basename(snapshot.root), 'web');
  assert.ok(fs.existsSync(path.join(snapshot.root, 'package.json')), 'the copy to build is the site, not the repository');
  assert.equal(printed(snapshot.root), 'installed above');
});

test('a site in a pnpm workspace runs on its own linked packages', async (context) => {
  const store = 'node_modules/.pnpm/direct@1.0.0/node_modules';
  const files = { ...WORKSPACE, ...under(`${store}/direct`, DIRECT), ...under(`${store}/indirect`, INDIRECT) };
  const root = build(context, files, { 'apps/web/node_modules/direct': `${store}/direct` });
  await commitAll(root);
  const snapshot = await snapshotOf(context, path.join(root, 'apps', 'web'));
  assert.equal(printed(snapshot.root), 'installed above');
});

test('a site in a real Bun workspace is built by Bun in both layouts', async (context) => {
  for (const layout of BUN_LAYOUTS) {
    const site = await bunSite(context, {
      layout,
      library: {
        direct: { '1.0.0': { manifest: { dependencies: { indirect: '1.0.0' } }, files: { 'index.js': "export { name } from 'indirect';\n" } } },
        indirect: { '1.0.0': { files: { 'index.js': "export const name = 'installed';\n" } } },
      },
      manifest: { workspaces: ['apps/*'] },
      files: {
        '.gitignore': 'node_modules/\n',
        'tools/shared.mjs': "export const shared = 'above';\n",
        'apps/web/package.json': JSON.stringify({
          name: 'web',
          private: true,
          type: 'module',
          dependencies: { direct: '1.0.0' },
          devEngines: { packageManager: { name: 'bun', onFail: 'error' } },
          scripts: { prebuild: 'node build.mjs before', build: 'bun run inner', inner: 'node build.mjs built' },
        }),
        'apps/web/build.mjs':
          "import { appendFileSync } from 'node:fs';\nimport { name } from 'direct';\nimport { shared } from '../../tools/shared.mjs';\nappendFileSync('steps.txt', [process.argv[2], name, shared].join(' ') + '\\n');\n",
      },
    });
    await commitAll(site.root);
    const snapshot = await snapshotOf(context, path.join(site.root, 'apps', 'web'));
    await runPublishScripts(snapshot.root, ['build']);
    assert.equal(fs.readFileSync(path.join(snapshot.root, 'steps.txt'), 'utf8'), 'before installed above\nbuilt installed above\n', layout);
  }
});

test('a site whose folder holds only the preview’s own files still takes its packages from the workspace', async (context) => {
  const files = { ...WORKSPACE, ...under('node_modules/direct', DIRECT), ...under('node_modules/indirect', INDIRECT) };
  const root = build(context, { ...files, 'apps/web/node_modules/.avb/astro.config.mjs': 'export default {};\n' });
  await commitAll(root);
  const snapshot = await snapshotOf(context, path.join(root, 'apps', 'web'));
  assert.equal(printed(snapshot.root), 'installed above');
});

test('a site with nothing installed anywhere is refused, and nothing above the repository is used', async (context) => {
  const root = build(context, { ...under('repository', WORKSPACE), 'node_modules/direct/package.json': '{}' });
  await git(path.join(root, 'repository'), ['init', '--initial-branch=main']);
  const captured = await createPublishSnapshot(path.join(root, 'repository', 'apps', 'web'));
  assert.equal(captured.ok, false);
});

const NEVER = (): boolean => false;
const ALWAYS = (): boolean => true;

test('scripts run with the site’s own pnpm or Bun, and with npm for every other site', (context) => {
  const site = (files: FixtureFiles): string => build(context, { 'package.json': '{}', ...files });
  const command = (root: string, installed: () => boolean) => {
    const { executable, arguments: list } = siteScriptCommand(root, 'build', installed);
    return [executable, ...list];
  };
  assert.deepEqual(command(site({ 'pnpm-lock.yaml': '' }), ALWAYS), ['pnpm', 'run', 'build']);
  assert.deepEqual(command(site({ 'bun.lock': '' }), ALWAYS), ['bun', 'run', 'build']);
  assert.deepEqual(command(site({ 'yarn.lock': '' }), ALWAYS), ['npm', 'run', 'build']);
  assert.deepEqual(command(site({ 'package-lock.json': '{}' }), ALWAYS), ['npm', 'run', 'build']);
  assert.deepEqual(command(site({}), ALWAYS), ['npm', 'run', 'build']);
  // A manager this computer lacks: npm comes with Node, and ran every script until now.
  assert.deepEqual(command(site({ 'pnpm-lock.yaml': '' }), NEVER), ['npm', 'run', 'build']);
  assert.deepEqual(command(site({ 'bun.lock': '' }), NEVER), ['npm', 'run', 'build']);
  // npm's and Yarn's runs get no setting they did not have.
  assert.deepEqual(siteScriptCommand(site({ 'package-lock.json': '{}' }), 'build', ALWAYS).environment, {});
  assert.deepEqual(siteScriptCommand(site({ 'yarn.lock': '' }), 'build', ALWAYS).environment, {});
});

test('a pnpm site that npm refuses to run is built by pnpm, and its installed packages are left alone', async (context) => {
  const site = await pnpmSite(context, {
    library: { tiny: { '1.0.0': {} } },
    manifest: {
      type: 'module',
      dependencies: { tiny: '1.0.0' },
      // What `pnpm init` writes: npm answers any script here with EBADDEVENGINES.
      devEngines: { packageManager: { name: 'pnpm', onFail: 'error' } },
      // The build calls pnpm itself, as many do; that run must not install through the link either.
      scripts: { prebuild: 'node step.mjs before', build: 'pnpm run inner', inner: 'node step.mjs built' },
    },
    files: {
      '.gitignore': 'node_modules/\n',
      'step.mjs':
        "import { appendFileSync } from 'node:fs';\nimport { version } from 'tiny';\nappendFileSync('steps.txt', process.argv[2] + ' ' + version + '\\n');\n",
    },
  });
  const record = path.join(site.root, 'node_modules', '.modules.yaml');
  await git(site.root, ['init', '--initial-branch=main']);
  const snapshot = await snapshotOf(context, site.root);
  // A date no install could write again, so any rewrite of the record shows.
  const past = new Date('2020-01-01T00:00:00Z');
  fs.utimesSync(record, past, past);
  await runPublishScripts(snapshot.root, ['build']);
  assert.equal(fs.readFileSync(path.join(snapshot.root, 'steps.txt'), 'utf8'), 'before 1.0.0\nbuilt 1.0.0\n');
  assert.equal(fs.statSync(record).mtimeMs, past.getTime(), 'the publish ran no install in the person’s node_modules');
});

test('Wrangler is added by pnpm to a site that is also the root of a workspace', async (context) => {
  // Every pnpm-workspace.yaml makes one, and pnpm 11 writes its settings there. pnpm 10 and earlier refuse to add to
  // that folder unless told; the pnpm of these tests may be newer, so the option is checked by name as well.
  const site = await pnpmSite(context, {
    library: { tiny: { '1.0.0': {} }, wrangler: { '4.0.0': {}, '4.2.0': {}, '5.0.0': {} } },
    manifest: { dependencies: { tiny: '1.0.0' } },
    files: { 'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n" },
  });
  const list = deployToolInstallArguments('pnpm', 'wrangler');
  assert.ok(list.includes('--config.ignore-workspace-root-check=true'));
  await runPublishCommandOutput(site.root, { executable: 'pnpm', arguments: list, environment: {} });
  assert.ok(projectHasWrangler(site.root));
  // Wrangler 5 is out in this library, and Stacki has not been tested with it: setup takes the newest 4.
  const manifest = fs.readFileSync(path.join(site.root, 'node_modules', 'wrangler', 'package.json'), 'utf8');
  assert.match(manifest, /"version":\s*"4\.2\.0"/);
});

/** Runs `check` with PATH holding only `folder`, where a manager was put. */
function withPath(folder: string, check: () => void): void {
  const previous = process.env['PATH'];
  process.env['PATH'] = folder;
  try {
    check();
  } finally {
    process.env['PATH'] = previous;
  }
}

test('Windows: each way of installing pnpm and Bun is started without a shell', (context) => {
  const root = build(context, {
    'site/package.json': '{}',
    'installer/pnpm.exe': 'MZ',
    'installer/bun.exe': 'MZ',
    'global/pnpm.cmd': '',
    'global/node_modules/pnpm/package.json': '{"bin":{"pnpm":"bin/pnpm.mjs"}}',
    'global/node_modules/pnpm/bin/pnpm.mjs': '',
    'global/bun.cmd': '',
    'global/node_modules/bun/package.json': '{"bin":{"bun":"bin/bun.exe"}}',
    'global/node_modules/bun/bin/bun.exe': 'MZ',
    'corepack/pnpm.cmd': '',
    'corepack/node_modules/corepack/dist/pnpm.js': '',
    // Corepack comes with Node, but its shim for pnpm is there only once it was turned on.
    'node/node_modules/corepack/dist/pnpm.js': '',
  });
  const site = path.join(root, 'site');
  const started = (manager: 'pnpm' | 'bun') => resolvePublishExecutable(site, { executable: manager, arguments: ['run', 'build'], environment: {} }, 'win32');
  const inside = (relative: string): string => path.join(root, ...relative.split('/'));
  withPath(inside('installer'), () => {
    assert.deepEqual(started('pnpm'), { executable: 'pnpm.exe', arguments: ['run', 'build'] });
    assert.deepEqual(started('bun'), { executable: 'bun.exe', arguments: ['run', 'build'] });
  });
  withPath(inside('global'), () => {
    assert.deepEqual(started('pnpm'), { executable: 'node.exe', arguments: [inside('global/node_modules/pnpm/bin/pnpm.mjs'), 'run', 'build'] });
    assert.deepEqual(started('bun'), { executable: inside('global/node_modules/bun/bin/bun.exe'), arguments: ['run', 'build'] });
  });
  withPath(inside('corepack'), () => {
    assert.deepEqual(started('pnpm'), { executable: 'node.exe', arguments: [inside('corepack/node_modules/corepack/dist/pnpm.js'), 'run', 'build'] });
  });
  withPath(inside('node'), () => {
    assert.equal(packageManagerInstalled(site, 'pnpm', 'win32'), false);
    assert.equal(packageManagerInstalled(site, 'bun', 'win32'), false);
  });
});

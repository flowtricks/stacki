// Goal: Studio finds and installs a site's packages whichever manager the site uses: npm, pnpm or Bun, alone or in a
// workspace whose packages are spread over several folders.
// Method: sites are laid out by hand in temporary folders, with the links each manager leaves, and Studio's own steps
// run on them: the manifests the image gets, the image's packages linked into a container, a draft's packages, and the
// config that lets the browser load them. Node itself then resolves the packages from the draft. The config is also loaded
// by Vite, as Astro loads it, with awkward characters in its paths. Nothing is installed.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runnerImport } from 'vite';
import { installedPackageFolders, linkImageDependencies, linkInstalledPackages } from '../scripts/dependencies';
import { prepareSiteCache } from '../scripts/siteCache';
import { frozenInstallArguments, imageManagerPackage, siteInstall } from '../scripts/siteInstall';
import { writeStudioConfig } from '../scripts/workspace';
import { record } from '../src/shared/validation';

async function folder(context: TestContext, files: Readonly<Record<string, string>>): Promise<string> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'studio-site-install-')));
  context.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, ...name.split('/'));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  return root;
}

test('each manager’s lockfile decides the install, and npm stays the answer for every other site', async (context) => {
  const pnpm = await folder(context, { 'pnpm-lock.yaml': 'lockfileVersion: 9', 'pnpm-workspace.yaml': 'overrides: {}' });
  assert.deepEqual(await siteInstall(pnpm), { manager: 'pnpm', files: ['pnpm-lock.yaml', 'pnpm-workspace.yaml'] });
  assert.deepEqual(await siteInstall(await folder(context, { 'bun.lock': '{}' })), { manager: 'bun', files: ['bun.lock'] });
  assert.deepEqual(await siteInstall(await folder(context, { 'bun.lockb': 'b' })), { manager: 'bun', files: ['bun.lockb'] });
  const npm = { manager: 'npm', files: ['package-lock.json'] };
  assert.deepEqual(await siteInstall(await folder(context, { 'package-lock.json': '{}' })), npm);
  assert.deepEqual(await siteInstall(await folder(context, { 'yarn.lock': '' })), npm);
  assert.deepEqual(await siteInstall(await folder(context, {})), npm);
  // Named in package.json, but with nothing a frozen install could follow.
  assert.deepEqual(await siteInstall(await folder(context, { 'package.json': '{"packageManager":"pnpm@11.0.0"}', 'package-lock.json': '{}' })), npm);
  assert.deepEqual(frozenInstallArguments('npm', { ownWorkspace: false }), ['ci']);
  assert.deepEqual(frozenInstallArguments('bun', { ownWorkspace: false }), ['install', '--frozen-lockfile']);
  assert.ok(frozenInstallArguments('pnpm', { ownWorkspace: false }).includes('--ignore-workspace'));
  assert.ok(!frozenInstallArguments('pnpm', { ownWorkspace: true }).includes('--ignore-workspace'));
});

test('the image gets the version of the manager that package.json names, and nothing else from that field', async (context) => {
  const named = async (packageManager: string, manager: 'pnpm' | 'bun') =>
    imageManagerPackage(await folder(context, { 'package.json': JSON.stringify({ packageManager }) }), manager);
  assert.equal(await named('pnpm@10.4.1+sha512.abc', 'pnpm'), 'pnpm@10.4.1');
  assert.equal(await named('bun@1.5.0', 'bun'), 'bun@1.5.0');
  assert.equal(await named('pnpm@10.4.1', 'bun'), 'bun@1');
  assert.equal(await named('pnpm@latest || rm -rf .', 'pnpm'), 'pnpm@11');
  assert.equal(await imageManagerPackage(await folder(context, { 'package.json': '{}' }), 'pnpm'), 'pnpm@11');
});

test('the image’s manifests follow the site from one manager to another', async (context) => {
  const root = await folder(context, { 'package.json': '{"name":"site"}', 'package-lock.json': '{}', '.npmrc': '//registry/:_authToken=secret' });
  const image = path.join(await folder(context, {}), 'site');
  const held = async () => [...(await readdir(image))].sort();
  await prepareSiteCache(root, image);
  assert.deepEqual(await held(), ['package-lock.json', 'package.json']);
  await rm(path.join(root, 'package-lock.json'));
  await writeFile(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9');
  await writeFile(path.join(root, 'pnpm-workspace.yaml'), 'overrides: {}');
  await prepareSiteCache(root, image);
  assert.deepEqual(await held(), ['.package-manager', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
  assert.equal(await readFile(path.join(image, '.package-manager'), 'utf8'), 'pnpm@11');
  await rm(path.join(root, 'pnpm-lock.yaml'));
  await rm(path.join(root, 'pnpm-workspace.yaml'));
  await prepareSiteCache(root, image);
  assert.deepEqual(await held(), ['package.json']);
  assert.equal(await readFile(path.join(image, 'package.json'), 'utf8'), '{"private":true}');
});

test('a container reuses the image’s packages only while everything that decided them is the same', async (context) => {
  const manifests = { 'pnpm-lock.yaml': 'lockfileVersion: 9', 'pnpm-workspace.yaml': 'overrides: {}' };
  const root = await folder(context, manifests);
  const image = await folder(context, { ...manifests, 'node_modules/astro/package.json': '{}' });
  await writeFile(path.join(root, 'pnpm-workspace.yaml'), 'overrides: { a: 1 }');
  assert.equal(await linkImageDependencies(root, image), false);
  await writeFile(path.join(root, 'pnpm-workspace.yaml'), manifests['pnpm-workspace.yaml']);
  assert.equal(await linkImageDependencies(root, image), true);
  assert.equal(await realpath(path.join(root, 'node_modules')), await realpath(path.join(image, 'node_modules')));
  // The image could not install from the manifests alone, and holds no packages: the container installs them itself.
  const bun = await folder(context, { 'bun.lock': '{}' });
  assert.equal(await linkImageDependencies(bun, await folder(context, { 'bun.lock': '{}' })), false);
});

const VERSION = (version: string): string => JSON.stringify({ version });

test('a draft of a workspace site gets the hoisted packages and the site’s own, the nearest first', async (context) => {
  const root = await folder(context, {
    'package.json': '{"private":true,"workspaces":["apps/*"]}',
    'node_modules/astro/package.json': VERSION('7.0.0'),
    'node_modules/shared/package.json': VERSION('1.0.0'),
    'node_modules/@scope/above/package.json': VERSION('1.0.0'),
    'apps/web/package.json': '{"name":"web"}',
    'apps/web/node_modules/shared/package.json': VERSION('2.0.0'),
    'apps/web/node_modules/@scope/own/package.json': VERSION('3.0.0'),
    // Stacki's own files: a node_modules of the site that holds no packages must not hide the workspace's.
    'apps/web/node_modules/.avb/astro.config.mjs': '',
  });
  const store = path.join(root, 'node_modules', '.bun', 'linked@4.0.0', 'node_modules', 'linked');
  await mkdir(store, { recursive: true });
  await writeFile(path.join(store, 'package.json'), VERSION('4.0.0'));
  await symlink(store, path.join(root, 'apps', 'web', 'node_modules', 'linked'), 'junction');
  const folders = await installedPackageFolders(path.join(root, 'apps', 'web'));
  assert.equal(folders.length, 2);
  // Outside the site, where walking up finds nothing: STUDIO_WORKSPACE can name any folder.
  const draft = await folder(context, { 'package.json': '{"name":"web"}' });
  await linkInstalledPackages(folders, draft);
  const version = (name: string): unknown => record(createRequire(path.join(draft, 'package.json'))(`${name}/package.json`))['version'];
  const found = () => ['astro', 'shared', '@scope/above', '@scope/own', 'linked'].map(version);
  assert.deepEqual(found(), ['7.0.0', '2.0.0', '1.0.0', '3.0.0', '4.0.0']);
  // The next start sees what was installed since, and takes down links only.
  await mkdir(path.join(root, 'node_modules', 'later'));
  await writeFile(path.join(root, 'node_modules', 'later', 'package.json'), VERSION('5.0.0'));
  await linkInstalledPackages(folders, draft);
  assert.equal(version('later'), '5.0.0');
  assert.equal(await readFile(path.join(root, 'node_modules', 'shared', 'package.json'), 'utf8'), VERSION('1.0.0'));
});

test('a draft of a site on its own is linked whole, and one with nothing installed is left to an install', async (context) => {
  const root = await folder(context, { 'package.json': '{}', 'node_modules/astro/package.json': '{}' });
  const draft = await folder(context, {});
  await linkInstalledPackages(await installedPackageFolders(root), draft);
  assert.equal(await realpath(path.join(draft, 'node_modules')), await realpath(path.join(root, 'node_modules')));
  assert.deepEqual(await installedPackageFolders(await folder(context, { 'package.json': '{}', 'node_modules/.avb/x': '' })), []);
});

test('the draft’s server may hand the browser the packages it links to', async (context) => {
  const root = await folder(context, { 'package.json': '{"type":"module"}', 'dist/integration.mjs': 'export default () => ({ name: "studio" });\n' });
  await writeStudioConfig(root, root, 4350, ['C:\\site\\node_modules', '/workspace/node_modules']);
  const file = path.join(root, 'astro.studio.config.mjs');
  await writeFile(file, await readFile(path.join(root, 'astro.studio.config.ts'), 'utf8'));
  const loaded = record((await import(pathToFileURL(file).href)) as unknown);
  const plugins = record(record(loaded['default'])['vite'])['plugins'];
  assert.ok(Array.isArray(plugins));
  const allow = ['/site'];
  for (const plugin of plugins) {
    const hook = record(plugin)['configResolved'];
    assert.ok(typeof hook === 'function');
    Reflect.apply(hook, undefined, [{ server: { fs: { allow } } }]);
  }
  assert.deepEqual(allow, ['/site', 'C:/site/node_modules', '/workspace/node_modules']);
});

test('the config gives back paths with quotes, backslashes, markup and line separators exactly', async (context) => {
  const base = await folder(context, { 'package.json': '{"type":"module"}' });
  // Windows allows neither a double quote nor < and > in a name, and a backslash there separates folders.
  const root = path.join(base, process.platform === 'win32' ? "it's a \u2028 site" : `it's "a" \\ </script> \u2028 site`);
  // Vite reads a backslash in a path it loads as a folder separator, so the two files it loads are kept clear of one.
  const packageRoot = path.join(base, process.platform === 'win32' ? "it's a \u2028 studio" : `it's "a" </script> \u2028 studio`);
  await mkdir(root, { recursive: true });
  await mkdir(path.join(packageRoot, 'dist'), { recursive: true });
  await writeFile(path.join(packageRoot, 'dist/integration.mjs'), 'export default (options) => ({ name: "studio", options });\n');
  const packages = [`/it's "a" </script> <!-- \u2028\u2029 \${site}/node_modules`];
  await writeStudioConfig(root, packageRoot, 4350, packages);
  const source = await readFile(path.join(root, 'astro.studio.config.ts'), 'utf8');
  assert.doesNotMatch(source, /<|[\u2028\u2029]/, 'nothing in a path can end the block around the code');
  const file = path.join(base, 'astro.studio.config.ts');
  await writeFile(file, source);
  const loaded = record((await runnerImport(file, { root: base, configFile: false, logLevel: 'silent' })).module);
  const config = record(loaded['default']);
  const integrations = config['integrations'];
  assert.ok(Array.isArray(integrations));
  assert.deepEqual(record(integrations[0])['options'], { root, assets: path.join(packageRoot, 'dist'), port: 4350 });
  const plugins = record(config['vite'])['plugins'];
  assert.ok(Array.isArray(plugins));
  const hook = record(plugins[0])['configResolved'];
  assert.ok(typeof hook === 'function');
  const allow: string[] = [];
  Reflect.apply(hook, undefined, [{ server: { fs: { allow } } }]);
  assert.deepEqual(allow, packages);
});

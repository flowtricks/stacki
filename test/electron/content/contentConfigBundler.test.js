// Goal: the CMS panel's Content Collections open on an Astro 7 project with nothing set up by hand.
// Astro 7 brings Vite 8, which bundles with rolldown and installs no esbuild; the content-config
// reader once required esbuild, so every Astro 7 project failed with "needs the project
// dependencies installed" and the panel showed only an error. These checks hold the reader to
// either bundler, and the first-open path (no config yet, then a first collection) to working.
// Method: findBundler (workers/bundleConfig.mjs, run in a child process per bundle) is checked against
// throwaway projects whose node_modules hold fake bundler packages, for the order it tries them in and
// the negative space (none, a module with no build).
// The reader itself is then run for real against throwaway projects whose node_modules link the
// real `astro` and `rolldown` from studio/node_modules, and no esbuild: a project with no config,
// a valid config, one edited after a read, a malformed one, one that throws, and one with no
// dependencies at all. The reload bug is held too: main never loads a project's bundler itself (Node
// remembers a package.json it looked for and missed, for the life of the process), and a read made
// mid-install is followed by a working read once the install completes, with no restart. Studio's dependencies are installed by every CI job; without them the
// real-bundle checks skip and say why.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { liveRunnerCount, readContentConfig, stopAllServices, stopAllServicesSettled } = require('#dist/electron/content/contentConfig.js');
const { parseContentConfig } = require('#dist/electron/app/mainValidation.js');
const { astroRemoteService } = require('#dist/electron/content/astroRemoteService.js');
const { repoPath } = require('../../helpers/sources.js');
const { pathToFileURL } = require('node:url');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const WORKER = pathToFileURL(repoPath('electron/content/workers/bundleConfig.mjs')).href;
const bundlerOf = async (directory) => (await import(WORKER)).findBundler(directory);

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL_BUNDLER = ['astro', 'rolldown'].every((name) => fs.existsSync(path.join(STUDIO_MODULES, name, 'package.json')));
const realOnly = REAL_BUNDLER ? {} : { skip: 'studio/node_modules has no astro and rolldown (run npm --prefix studio ci)' };

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  loader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
  schema: z.object({ title: z.string() }),
});

export const collections = { posts };
`;

const projects = [];
test.after(() => {
  stopAllServices();
  for (const directory of projects) {
    removeFolder(directory);
  }
});

// A throwaway project: a package.json, and the given files.
function project(files) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-content-bundler-')));
  projects.push(directory);
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name: 'fixture', private: true, type: 'module' }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), text);
  }
  return directory;
}

// A package in the project's node_modules whose main module is `source`.
function fakePackage(name, source) {
  return [`node_modules/${name}/package.json`, JSON.stringify({ name, main: 'index.cjs' }), `node_modules/${name}/index.cjs`, source];
}

function withPackages(...packages) {
  const files = {};
  for (const [packageFile, packageText, mainFile, mainText] of packages) {
    files[packageFile] = packageText;
    files[mainFile] = mainText;
  }
  return files;
}

// A project whose node_modules link Studio's real astro (for astro/zod) and rolldown: an Astro 7 install, no esbuild.
function astro7Project(files) {
  const directory = project(files);
  fs.mkdirSync(path.join(directory, 'node_modules'), { recursive: true });
  for (const name of ['astro', 'rolldown']) {
    fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(directory, 'node_modules', name), 'dir');
  }
  assert.equal(fs.existsSync(path.join(directory, 'node_modules', 'esbuild')), false, 'The fixture has no esbuild');
  return directory;
}

test('a project with no bundler installed has none', async () => {
  assert.equal(await bundlerOf(project({})), undefined);
});

test('a bundler package with no build function is not a bundler', async () => {
  const directory = project(withPackages(fakePackage('rolldown', 'module.exports = { version: "1" };')));
  assert.equal(await bundlerOf(directory), undefined);
});

test('a project with only rolldown, as every Astro 7 project is, is bundled with rolldown', async () => {
  const directory = project(withPackages(fakePackage('rolldown', 'exports.build = async () => ({ output: [] });')));
  assert.equal((await bundlerOf(directory))?.kind, 'rolldown');
});

test('a project with esbuild keeps esbuild, as every project before Astro 7 was read', async () => {
  const directory = project(
    withPackages(
      fakePackage('rolldown', 'exports.build = async () => ({ output: [] });'),
      fakePackage('esbuild', 'exports.build = async () => ({ metafile: { inputs: {} } });'),
    ),
  );
  assert.equal((await bundlerOf(directory))?.kind, 'esbuild');
});

test('main never loads the project bundler itself: the bundle runs in a child process', async () => {
  const directory = project({
    'src/content.config.ts': CONFIG,
    ...withPackages(fakePackage('rolldown', 'exports.build = async () => ({ output: [] });')),
  });
  await readContentConfig(directory, { force: true });
  const loaded = Object.keys(require.cache).filter((file) => file.startsWith(path.join(directory, 'node_modules')));
  assert.deepEqual(loaded, [], 'no module of the project is in main’s require cache');
});

test('a read made mid-install, then the install finishing, reads the config with no restart', realOnly, async () => {
  const directory = project({ 'src/content.config.ts': CONFIG, 'src/content/posts/hello.md': '---\ntitle: Hello\n---\n' });
  const modules = path.join(directory, 'node_modules');
  fs.mkdirSync(modules, { recursive: true });
  // An astro of the project's own: from Studio's real folder, Studio's own Vite and rolldown would be found.
  fs.mkdirSync(path.join(modules, 'astro'));
  fs.writeFileSync(path.join(modules, 'astro', 'package.json'), JSON.stringify({ name: 'astro', type: 'module', exports: { './zod': './zod.js' } }));
  const zod = pathToFileURL(fs.realpathSync(path.join(STUDIO_MODULES, 'zod', 'index.js'))).href;
  fs.writeFileSync(path.join(modules, 'astro', 'zod.js'), `export { z } from ${JSON.stringify(zod)};\n`);
  // Half an install: rolldown's folder is there, its package.json is not yet.
  fs.mkdirSync(path.join(modules, 'rolldown'));
  const during = await readContentConfig(directory, { force: true });
  assert.equal(during.error, 'Reading the content config needs the project dependencies installed.');
  fs.rmdirSync(path.join(modules, 'rolldown'));
  fs.symlinkSync(path.join(STUDIO_MODULES, 'rolldown'), path.join(modules, 'rolldown'), 'dir');
  const after = await readContentConfig(directory);
  assert.equal(after.error, undefined, JSON.stringify(after));
  assert.deepEqual(
    after.collections.map((collection) => collection.name),
    ['posts'],
  );
});

test('a project with no node_modules is not given one by a read', async () => {
  const directory = project({ 'src/content.config.ts': CONFIG });
  await readContentConfig(directory, { force: true });
  assert.equal(fs.existsSync(path.join(directory, 'node_modules')), false);
});

test('a project with no content config reads as missing, not as a failure', realOnly, async () => {
  const result = await readContentConfig(astro7Project({ 'src/pages/index.astro': '<h1>Home</h1>\n' }), { force: true });
  assert.equal(result.missing, true);
  assert.deepEqual(result.collections, []);
});

test('an Astro 7 project with no esbuild has its content config read', realOnly, async () => {
  const directory = astro7Project({ 'src/content.config.ts': CONFIG, 'src/content/posts/hello.md': '---\ntitle: Hello\n---\n' });
  const result = await readContentConfig(directory, { force: true });
  assert.equal(result.error, undefined);
  assert.deepEqual(
    result.collections.map((collection) => [collection.name, collection.loader.kind]),
    [['posts', 'glob']],
  );
});

test('an edit to the config after a read is seen on the next read', realOnly, async () => {
  const directory = astro7Project({ 'src/content.config.ts': CONFIG });
  assert.equal((await readContentConfig(directory, { force: true })).collections.length, 1);
  const config = path.join(directory, 'src', 'content.config.ts');
  fs.writeFileSync(
    config,
    CONFIG.replace(
      'export const collections = { posts };',
      'const notes = defineCollection({ loader: glob({ base: "./src/content/notes", pattern: "**/*.md" }) });\nexport const collections = { posts, notes };',
    ),
  );
  // A later modification time, so the bundle's inputs are seen to change even on a coarse clock.
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(config, later, later);
  const reread = await readContentConfig(directory);
  assert.deepEqual(reread.collections.map((collection) => collection.name).sort(), ['notes', 'posts']);
});

test('a malformed config is an answer the panel shows, not a crash', realOnly, async () => {
  const result = await readContentConfig(astro7Project({ 'src/content.config.ts': 'export const collections = { posts: ;\n' }), { force: true });
  assert.equal(typeof result.error, 'string');
  assert.ok(result.error.length > 0);
  assert.deepEqual(result.collections, []);
});

test('a config that throws is an answer the panel shows, not a crash', realOnly, async () => {
  const result = await readContentConfig(astro7Project({ 'src/content.config.ts': 'throw new Error("config exploded");\n' }), { force: true });
  assert.match(result.error, /config exploded/);
  assert.deepEqual(result.collections, []);
});

test('a project with no dependencies installed says so', async () => {
  const result = await readContentConfig(project({ 'src/content.config.ts': CONFIG }), { force: true });
  assert.equal(result.error, 'Reading the content config needs the project dependencies installed.');
  assert.deepEqual(result.collections, []);
});

test('the first open of Content Collections on a fresh Astro 7 project: empty, then a first collection and entry', realOnly, async () => {
  const directory = astro7Project({ 'src/pages/index.astro': '<h1>Home</h1>\n' });
  const service = astroRemoteService(directory, {
    readConfig: async () => parseContentConfig(await readContentConfig(directory)),
    trash: async () => {},
  });
  assert.deepEqual(await service.collections(), []);
  await service.createCollection('posts');
  assert.ok(fs.existsSync(path.join(directory, 'src', 'content.config.ts')), 'The first collection writes the config');
  assert.deepEqual(
    (await service.collections()).map((collection) => collection.name),
    ['posts'],
  );
  const entry = await service.create('posts');
  assert.equal((await service.documents('posts')).documents[0]?.id, entry.id);
});

// Windows refuses to remove a folder a live process works in (EBUSY), and the runner works in its project folder; a
// stop only asks it to end. So whatever removes a project after closing it waits for the runners to have exited.
test('stopping the services can be waited on until every runner has exited', realOnly, async () => {
  const directory = astro7Project({ 'src/content.config.ts': CONFIG, 'src/content/posts/hello.md': '---\ntitle: Hello\n---\nHi\n' });
  const result = await readContentConfig(directory, { force: true });
  assert.ok(Array.isArray(result.collections), JSON.stringify(result));
  assert.ok(liveRunnerCount() >= 1, 'the runner that read the config is still running');
  assert.equal(await stopAllServicesSettled(), 'exited');
  assert.equal(liveRunnerCount(), 0, 'no runner is left once the wait ends');
  assert.equal(await stopAllServicesSettled(), 'exited', 'with nothing running the wait ends at once');
  removeFolder(directory);
  assert.equal(fs.existsSync(directory), false);
});

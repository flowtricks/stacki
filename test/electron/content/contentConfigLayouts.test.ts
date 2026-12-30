// Goal: Content Collections work whichever package manager installed the project. pnpm, and Bun's isolated linker, put
// only what package.json names at the top of node_modules: Astro is there, its Vite and Vite's bundler are not. The
// config reader once looked only at the top, so a new pnpm project with everything installed was told to install its
// dependencies.
// Method: a site naming only `astro` is installed by the real pnpm (test/helpers/pnpmSite.ts) and by the real Bun, in its
// hoisted and its isolated layout (test/helpers/bunSite.ts), for a Vite that brings esbuild (Vite 7) and one that
// brings rolldown (Vite 8). On each, the CMS panel's own service makes a first collection, adds and edits an entry, and
// the reader then reads and checks a config with a loader of the project's own. The packages are stand-ins of the
// real shape (Vite refuses `vite/package.json`, rolldown is an ES module) around this repository's esbuild and zod, so
// nothing is downloaded; rolldown's stand-in answers its `build` options with esbuild. findBundler is then asked
// directly, on layouts written by hand, for the order and the negative space: the project's own bundler first, and one
// that does not load.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseContentConfig } from '#dist/electron/app/mainValidation.js';
import { astroRemoteService } from '#dist/electron/content/astroRemoteService.js';
import { readContentConfig, stopAllServicesSettled, validateEntry } from '#dist/electron/content/contentConfig.js';
import { bunSite, type BunLayout } from '../../helpers/bunSite.ts';
import { writeIsolatedInstall, type IsolatedPackage } from '../../helpers/isolatedInstall.ts';
import { longTemporaryFolder } from '../../helpers/longTemporaryFolder.ts';
import { pnpmSite, type FixtureLibrary } from '../../helpers/pnpmSite.ts';
import { removeFolder } from '../../helpers/removeFolder.ts';

const BUNDLERS = ['esbuild', 'rolldown'] as const;
type Bundler = (typeof BUNDLERS)[number];

const repositoryModule = (file: string): string => JSON.stringify(pathToFileURL(path.resolve('node_modules', file)).href);
const ESBUILD = repositoryModule('esbuild/lib/main.js');

// Rolldown's `build`, as the reader calls it: the same options, answered by esbuild, and rolldown's shape of answer.
const ROLLDOWN = `import esbuild from ${ESBUILD};
export async function build(options) {
  const built = await esbuild.build({
    entryPoints: [options.input],
    outfile: options.output.file,
    absWorkingDir: options.cwd,
    tsconfig: options.tsconfig,
    alias: options.resolve.alias,
    banner: { js: options.output.banner },
    define: options.transform.define,
    bundle: true,
    platform: 'node',
    format: 'esm',
    external: ['astro/zod'],
    metafile: true,
    logLevel: 'silent',
  });
  return { output: [{ moduleIds: Object.keys(built.metafile.inputs) }] };
}
`;

const BUNDLER_PACKAGES: Readonly<Record<Bundler, IsolatedPackage>> = {
  esbuild: { files: { 'index.js': `import esbuild from ${ESBUILD};\nexport const build = esbuild.build;\n` } },
  rolldown: { files: { 'index.js': ROLLDOWN } },
};

const packagesWith = (bundler: Bundler): Readonly<Record<string, IsolatedPackage>> => ({
  astro: {
    manifest: { exports: { './zod': './zod.js' } },
    files: { 'zod.js': `export { z } from ${repositoryModule('zod/index.js')};\n` },
    needs: ['vite'],
  },
  vite: { manifest: { exports: { '.': './index.js' } }, files: { 'index.js': 'export {};\n' }, needs: [bundler] },
  [bundler]: { ...BUNDLER_PACKAGES[bundler], manifest: { exports: { '.': './index.js' } } },
});

const SITE = { type: 'module', dependencies: { astro: '1.0.0' } };

function libraryWith(bundler: Bundler): FixtureLibrary {
  return Object.fromEntries(
    Object.entries(packagesWith(bundler)).map(([name, entry]) => {
      const dependencies = Object.fromEntries((entry.needs ?? []).map((needed) => [needed, '1.0.0']));
      return [name, { '1.0.0': { manifest: { ...entry.manifest, dependencies }, files: entry.files ?? {} } }];
    }),
  );
}

async function pnpmProject(context: TestContext, bundler: Bundler): Promise<string> {
  return (await pnpmSite(context, { library: libraryWith(bundler), manifest: SITE })).root;
}

const bunProject =
  (layout: BunLayout) =>
  async (context: TestContext, bundler: Bundler): Promise<string> =>
    (await bunSite(context, { layout, library: libraryWith(bundler), manifest: SITE })).root;

function emptyProject(context: TestContext): string {
  const root = longTemporaryFolder('stacki-layout-');
  context.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"site","private":true,"type":"module","dependencies":{"astro":"1.0.0"}}');
  return root;
}

const LAYOUTS = [
  { name: 'pnpm', make: pnpmProject, reached: 'through Astro' },
  { name: 'Bun isolated', make: bunProject('isolated'), reached: 'through Astro' },
  { name: 'Bun hoisted', make: bunProject('hoisted'), reached: 'at the top' },
] as const;

const CONFIG = `import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { remote } from './loaders/remote';

const posts = defineCollection({
  loader: glob({ base: './src/content/posts', pattern: '**/*.md' }),
  schema: ({ image }) =>
    z.object({ title: z.string(), cover: image().optional(), next: reference('posts').optional() }).refine((entry) => entry.title !== 'Untitled', 'Give it a title'),
});
const news = defineCollection({ loader: remote(), schema: z.object({ headline: z.string() }) });
export const collections = { posts, news };
`;

for (const bundler of BUNDLERS) {
  for (const layout of LAYOUTS) {
    test(`${layout.name}, with the ${bundler} Vite brings: a first collection, an entry, and a config with a loader`, async (context) => {
      // Before the folder goes: Windows will not remove one a live process works in.
      context.after(() => stopAllServicesSettled());
      const root = await layout.make(context, bundler);
      const top = fs.readdirSync(path.join(root, 'node_modules')).filter((name) => !name.startsWith('.'));
      assert.deepEqual(top.sort(), layout.reached === 'at the top' ? ['astro', bundler, 'vite'].sort() : ['astro'], 'the layout is the one it is named for');

      const service = astroRemoteService(root, {
        readConfig: async () => parseContentConfig(await readContentConfig(root)),
        trash: async () => {},
      });
      assert.deepEqual(await service.collections(), []);
      await service.createCollection('posts');
      assert.deepEqual(
        (await service.collections()).map((collection) => collection.name),
        ['posts'],
      );
      const entry = await service.create('posts');
      const written = await service.write({ id: entry.id, field: 'title', value: 'Hello' });
      assert.equal(written.fields.find((field) => field.name === 'title')?.value, 'Hello');

      fs.mkdirSync(path.join(root, 'src', 'loaders'));
      fs.writeFileSync(path.join(root, 'src', 'loaders', 'remote.ts'), "export const remote = () => ({ name: 'remote', load: async () => {} });\n");
      fs.writeFileSync(path.join(root, 'src', 'content.config.ts'), CONFIG);
      const read = parseContentConfig(await readContentConfig(root, { force: true }));
      assert.equal(read.error, undefined);
      assert.deepEqual(
        read.collections.map((collection) => [collection.name, collection.loader?.kind]),
        [
          ['posts', 'glob'],
          ['news', 'custom'],
        ],
      );
      const checked = await validateEntry(root, { collection: 'posts', data: { title: 'Untitled' } });
      assert.deepEqual(checked, { issues: [{ path: [], message: 'Give it a title', code: 'custom' }] });
    });
  }
}

test('a project opened through a link is read as well as one opened where it is', async (context) => {
  context.after(() => stopAllServicesSettled());
  const root = emptyProject(context);
  writeIsolatedInstall(root, packagesWith('esbuild'), ['astro']);
  const holder = longTemporaryFolder('stacki-layout-link-');
  context.after(() => removeFolder(holder));
  const linked = path.join(holder, 'site');
  fs.symlinkSync(root, linked, process.platform === 'win32' ? 'junction' : 'dir');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'content.config.ts'), 'export const collections = {};\n');
  assert.equal(parseContentConfig(await readContentConfig(linked, { force: true })).error, undefined);
});

interface FoundBundler {
  readonly kind: string;
  readonly build: (options: unknown) => Promise<unknown>;
}

// The worker is authored JavaScript with no declarations, so its one export is narrowed here.
async function findBundler(root: string): Promise<FoundBundler | undefined> {
  const worker: unknown = await import(pathToFileURL(path.resolve('electron/content/workers/bundleConfig.mjs')).href);
  assert.ok(typeof worker === 'object' && worker !== null && 'findBundler' in worker && typeof worker.findBundler === 'function');
  const found: unknown = Reflect.apply(worker.findBundler, undefined, [root]);
  if (found === undefined) {
    return undefined;
  }
  assert.ok(typeof found === 'object' && found !== null && 'kind' in found && 'build' in found);
  const { kind, build } = found;
  assert.ok(typeof kind === 'string' && typeof build === 'function');
  return { kind, build: async (options): Promise<unknown> => Reflect.apply(build, undefined, [options]) };
}

const naming = (name: string): IsolatedPackage => ({ files: { 'index.js': `export const build = async () => '${name}';\n` }, manifest: { main: 'index.js' } });

test('a bundler the project reaches itself is kept, before any that Astro or Vite brings', async (context) => {
  const root = emptyProject(context);
  writeIsolatedInstall(root, { astro: { needs: ['vite', 'esbuild'] }, vite: { needs: ['esbuild'] }, esbuild: naming('inner'), rolldown: naming('own') }, [
    'astro',
    'rolldown',
  ]);
  const found = await findBundler(root);
  assert.equal(found?.kind, 'rolldown');
  assert.equal(await found.build({}), 'own');
});

test('Astro without a Vite, and a project without Astro, have no bundler', async (context) => {
  const root = emptyProject(context);
  assert.equal(await findBundler(root), undefined);
  writeIsolatedInstall(root, { astro: {} }, ['astro']);
  assert.equal(await findBundler(root), undefined);
});

test('a bundler that is installed but does not load says why, not that the dependencies are missing', async (context) => {
  context.after(() => stopAllServicesSettled());
  const root = emptyProject(context);
  const broken: IsolatedPackage = { manifest: { main: 'index.js' }, files: { 'index.js': "throw new Error('Cannot find native binding');\n" } };
  writeIsolatedInstall(root, { astro: { needs: ['vite'] }, vite: { needs: ['rolldown'] }, rolldown: broken }, ['astro']);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'content.config.ts'), 'export const collections = {};\n');
  assert.equal(parseContentConfig(await readContentConfig(root, { force: true })).error, 'Cannot find native binding');
});

// Astro reads an alias of the workspace's root config from the site's folder too, where TypeScript and the bundlers do not.
const ROOT_ALIASES = [
  { name: 'from the root', target: './apps/site/src/*' },
  { name: 'from the site', target: './src/*' },
  { name: 'by the site’s folder', target: '${configDir}/src/*' },
];

function aliasedMember(target: string): Readonly<Record<string, string>> {
  return {
    'tsconfig.base.json': JSON.stringify({ compilerOptions: { paths: { '@/*': [target] } } }),
    'apps/site/package.json': JSON.stringify({ name: 'site', ...SITE }),
    'apps/site/tsconfig.json': '{"extends":"../../tsconfig.base.json"}',
    'apps/site/src/folder.ts': "export const folder = './src/posts';\n",
    'apps/site/src/content.config.ts': `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { folder } from '@/folder';
export const collections = { posts: defineCollection({ loader: glob({ base: folder, pattern: '**/*.md' }), schema: z.object({ title: z.string() }) }) };
`,
  };
}

const WORKSPACES = [
  {
    name: 'pnpm',
    make: (context: TestContext, bundler: Bundler, files: Readonly<Record<string, string>>) =>
      pnpmSite(context, { library: libraryWith(bundler), manifest: {}, files: { ...files, 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n' } }),
  },
  ...(['isolated', 'hoisted'] as const).map((layout) => ({
    name: `Bun ${layout}`,
    make: (context: TestContext, bundler: Bundler, files: Readonly<Record<string, string>>) =>
      bunSite(context, { layout, library: libraryWith(bundler), manifest: { workspaces: ['apps/*'] }, files }),
  })),
];

for (const bundler of BUNDLERS) {
  for (const workspace of WORKSPACES) {
    test(`a ${workspace.name} workspace, with ${bundler}: a config that imports through an alias of the root config is read`, async (context) => {
      context.after(() => stopAllServicesSettled());
      const { root } = await workspace.make(context, bundler, aliasedMember('./src/*'));
      for (const { name, target } of ROOT_ALIASES) {
        fs.writeFileSync(path.join(root, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { paths: { '@/*': [target] } } }));
        const site = path.join(root, 'apps', 'site');
        // The bundle is kept until a source changes, and an alias is no source: each spelling is read anew.
        await stopAllServicesSettled();
        const manifest = parseContentConfig(await readContentConfig(site));
        assert.equal(manifest.error, undefined, name);
        assert.deepEqual(
          manifest.collections.map((collection) => collection.name),
          ['posts'],
          name,
        );
      }
    });
  }
}

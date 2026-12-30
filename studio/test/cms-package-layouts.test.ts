// Goal: Studio reads a site's content collections whichever package manager installed it. pnpm and Bun's isolated
// linker leave Vite's bundler out of reach from the site, and out of reach from Studio itself where Studio was
// installed without its own build tools; the reader then said the site's dependencies were not installed.
// Method: the content reader is bundled as Studio ships it, into a folder with no bundler anywhere above it, and runs
// in a process of its own on a site laid out as Bun's isolated linker does (../../test/helpers/isolatedInstall.ts),
// through the staging folder with linked packages that the CMS panel reads from. A site in a workspace is laid out as
// npm, Yarn and Bun hoist one, with every package at the workspace's root and none in the site. The site's packages are stand-ins
// around this repository's esbuild and zod, so nothing is installed. A site with no bundler still says so.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { writeIsolatedInstall, type IsolatedPackage } from '../../test/helpers/isolatedInstall';
import { removeFolder } from '../../test/helpers/removeFolder';
import { CONTENT_WORKERS_ENV } from '../src/features/cms/cmsRuntime';
import { codeLiteral } from '../vendor/stacki/shared/core/codeLiteral';

const CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
export const collections = { posts: defineCollection({ loader: glob({ base: './src/posts', pattern: '**/*.md' }), schema: z.object({ title: z.string() }) }) };
`;

// What the CMS panel does for a read, printing the answer: the reader may log too, so the answer has a line of its own.
const READ = `import { cmsSources, withCmsSnapshot } from './src/features/cms/cmsSnapshot';
import { readContentConfig } from './vendor/stacki/electron/content/contentConfig';
const root = process.argv[2] ?? '';
const answer = await withCmsSnapshot(root, await cmsSources(root), (stage) => readContentConfig(stage));
process.stdout.write('\\nANSWER ' + JSON.stringify(answer) + '\\n');
process.exit(0);
`;

const repositoryModule = (file: string): string => codeLiteral(pathToFileURL(path.resolve('node_modules', file)).href);

const ASTRO: IsolatedPackage = {
  manifest: { exports: { './zod': './zod.js' } },
  files: { 'zod.js': `export { z } from ${repositoryModule('zod/index.js')};\n` },
};

async function temporaryFolder(context: TestContext): Promise<string> {
  const folder = await realpath(await mkdtemp(path.join(tmpdir(), 'studio-package-layout-')));
  context.after(() => removeFolder(folder));
  return folder;
}

type Packages = Readonly<Record<string, IsolatedPackage>>;

/** The answer of the bundled reader for a site at `place`, whose packages `install` lays out in the folder it is given. */
async function readSite(context: TestContext, place: string, install: (folder: string) => void): Promise<unknown> {
  const folder = await temporaryFolder(context);
  const reader = path.join(folder, 'studio', 'reader.mjs');
  await build({
    stdin: { contents: READ, resolveDir: process.cwd(), loader: 'ts' },
    outfile: reader,
    bundle: true,
    platform: 'node',
    format: 'esm',
    // Studio's own dependencies are left out of its bundle; here they are bundled too, with what a CommonJS one expects to have.
    banner: {
      js: `import { createRequire as layoutRequire } from 'node:module';\nconst require = layoutRequire(${repositoryModule('../package.json')});\nconst __filename = import.meta.filename;`,
    },
    logLevel: 'silent',
  });
  const root = path.join(folder, place);
  await mkdir(path.join(root, 'src/posts'), { recursive: true });
  await mkdir(path.join(root, 'public'));
  await writeFile(path.join(root, 'package.json'), '{"name":"site","private":true,"type":"module","dependencies":{"astro":"1.0.0"}}');
  await writeFile(path.join(root, 'src/content.config.ts'), CONFIG);
  await writeFile(path.join(root, 'src/posts/hello.md'), '---\ntitle: Hello\n---\n');
  install(folder);
  const { stdout } = await promisify(execFile)(process.execPath, [reader, root], {
    cwd: folder,
    env: { ...process.env, [CONTENT_WORKERS_ENV]: path.resolve('vendor/stacki/electron/content/workers') },
  });
  const line = stdout.split('\n').find((text) => text.startsWith('ANSWER '));
  assert.ok(line !== undefined, 'the reader answered');
  const answer: unknown = JSON.parse(line.slice('ANSWER '.length));
  return answer;
}

const isolated =
  (packages: Packages) =>
  (folder: string): void =>
    writeIsolatedInstall(path.join(folder, 'site'), packages, ['astro']);

function assertPosts(answer: unknown): void {
  assert.ok(typeof answer === 'object' && answer !== null && 'collections' in answer);
  assert.equal('error' in answer ? answer.error : undefined, undefined);
  assert.ok(Array.isArray(answer.collections));
  assert.deepEqual(
    answer.collections.map((collection: { readonly name: unknown }) => collection.name),
    ['posts'],
  );
}

const ESBUILD: IsolatedPackage = {
  manifest: { main: 'index.js' },
  files: { 'index.js': `import esbuild from ${repositoryModule('esbuild/lib/main.js')};\nexport const build = esbuild.build;\n` },
};

test('a site whose bundler only Vite reaches has its collections read', async (context) => {
  const packages = {
    astro: { ...ASTRO, needs: ['vite'] },
    vite: { manifest: { exports: { '.': './index.js' } }, files: { 'index.js': 'export {};\n' }, needs: ['esbuild'] },
    esbuild: ESBUILD,
  };
  assertPosts(await readSite(context, 'site', isolated(packages)));
});

test('a workspace site whose packages are all at the root has its collections read', async (context) => {
  const answer = await readSite(context, 'workspace/apps/site', (folder) => {
    const workspace = path.join(folder, 'workspace');
    writeFileSync(path.join(workspace, 'package.json'), '{"private":true,"workspaces":["apps/*"]}');
    writeIsolatedInstall(workspace, { astro: ASTRO, esbuild: ESBUILD }, ['astro', 'esbuild']);
  });
  assertPosts(answer);
});

// The aliases a root config declares, as TypeScript reads them (from the root's folder) and as Astro also does (the site's).
const ROOT_ALIASES = [
  { name: 'from the root', target: './apps/site/src/*' },
  { name: 'from the site', target: './src/*' },
  { name: 'by the site’s folder', target: '${configDir}/src/*' },
];

for (const { name, target } of ROOT_ALIASES) {
  test(`an import through an alias of the workspace’s root config, written ${name}, is followed`, async (context) => {
    const answer = await readSite(context, 'workspace/apps/site', (folder) => {
      const workspace = path.join(folder, 'workspace');
      const site = path.join(workspace, 'apps/site');
      writeFileSync(path.join(workspace, 'package.json'), '{"private":true,"workspaces":["apps/*"]}');
      writeFileSync(path.join(workspace, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { paths: { '@/*': [target] } } }));
      writeFileSync(path.join(site, 'tsconfig.json'), '{"extends":"../../tsconfig.base.json"}');
      writeFileSync(path.join(site, 'src/folder.ts'), "export const folder = './src/posts';\n");
      writeFileSync(path.join(site, 'src/content.config.ts'), `import { folder } from '@/folder';\n${CONFIG.replace("'./src/posts'", 'folder')}`);
      writeIsolatedInstall(workspace, { astro: ASTRO, esbuild: ESBUILD }, ['astro', 'esbuild']);
    });
    assertPosts(answer);
  });
}

test('packages installed above a site that is in no workspace are not used', async (context) => {
  const answer = await readSite(context, 'loose/site', (folder) => {
    writeIsolatedInstall(path.join(folder, 'loose'), { astro: ASTRO, esbuild: ESBUILD }, ['astro', 'esbuild']);
  });
  assert.ok(typeof answer === 'object' && answer !== null && 'error' in answer);
  assert.equal(answer.error, 'Reading the content config needs the project dependencies installed.');
});

test('a site with no bundler at all says its dependencies are needed', async (context) => {
  const answer = await readSite(context, 'site', isolated({ astro: ASTRO }));
  assert.ok(typeof answer === 'object' && answer !== null && 'error' in answer);
  assert.equal(answer.error, 'Reading the content config needs the project dependencies installed.');
});

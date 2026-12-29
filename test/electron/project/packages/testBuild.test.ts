// Goal: Stacki's own builds of a site succeed whenever the site's own `astro build` does. A server-rendered site is the
// case that used to fail: its build runs the server bundle it has just written to make the prerendered pages, and that
// bundle imports packages by name, which Node finds only from inside the project. Every such build "failed", so no
// package update was ever kept. Also held: the site's own `dist` and an adapter's own folders are never changed,
// nothing is left behind when a build passes, fails, is stopped or never ended, and git sees nothing of it.
// Method: real builds of a small site with a tiny adapter of its own and one prerendered page, whose node_modules links
// the Astro of studio/node_modules (the suite skips the real builds without it) and holds one small library the bundle
// imports, laid out as npm and hoisted Bun do (a plain folder), as pnpm and isolated Bun do (a link into a store), and
// as a workspace does (installed at its root). `astro build` itself runs first, as the measure. The folder's own rules
// are tested with a stand-in build, which needs no Astro. No network, no real project.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { resolveCliEntry } from '#dist/electron/lib/nodeTools.js';
import { buildError } from '#dist/electron/project/packages/buildError.js';
import { clearTestBuilds, openTestBuildFolder, TEST_BUILDS_FOLDER } from '#dist/electron/project/packages/buildFolder.js';
import type { CommandRunner } from '#dist/electron/project/packages/packageInstaller.js';
import { testBuild } from '#dist/electron/project/packages/testBuild.js';
import { buildInTemporary } from '#dist/electron/project/seo/seoBuild.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';

const STUDIO_MODULES = path.resolve('studio/node_modules');
const ASTRO_ENTRY = path.join(STUDIO_MODULES, 'astro', 'bin', 'astro.mjs');
const BUILD_TIMEOUT_MS = 180_000;
const REMOVE = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 } as const;

const LAYOUTS = ['folders', 'store', 'workspace'] as const;
type Layout = (typeof LAYOUTS)[number];

// The smallest adapter Astro accepts, and, as the real ones do, a folder of its own at the project's top.
const CONFIG = `import * as fs from 'node:fs';
import { defineConfig } from 'astro/config';
const adapter = {
  name: 'tiny-adapter',
  hooks: {
    'astro:config:done': ({ setAdapter }) => {
      setAdapter({ name: 'tiny-adapter', serverEntrypoint: new URL('./server-entry.mjs', import.meta.url), entrypointResolution: 'auto', supportedAstroFeatures: { serverOutput: 'stable', staticOutput: 'stable' } });
    },
    'astro:build:done': () => {
      fs.rmSync(new URL('./.vercel/output', import.meta.url), { recursive: true, force: true });
      fs.mkdirSync(new URL('./.vercel/output', import.meta.url), { recursive: true });
      fs.writeFileSync(new URL('./.vercel/output/config.json', import.meta.url), 'made by a test build');
    },
  },
};
export default defineConfig({ site: 'https://vets.example', output: 'server', adapter });
`;

const FILES: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "site", "type": "module", "dependencies": { "astro": "^7", "tiny-lib": "^1.0.0" } }\n',
  'astro.config.mjs': CONFIG,
  'server-entry.mjs': 'export default { fetch: () => new Response("ok") };\n',
  'src/pages/index.astro': "---\nimport { hello } from 'tiny-lib';\nexport const prerender = true;\n---\n<h1>{hello()}</h1>\n",
  'src/pages/live.astro': "---\nimport { hello } from 'tiny-lib';\nexport const prerender = false;\n---\n<h1>{hello()}</h1>\n",
};

function write(folder: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
  }
}

function temporary(context: TestContext, name: string): string {
  const folder = longTemporaryFolder(name);
  context.after(() => fs.rmSync(folder, REMOVE));
  return folder;
}

// The site, with its packages where each package manager puts them.
function serverSite(context: TestContext, layout: Layout): string {
  const parent = temporary(context, 'stacki-server-site-');
  const root = layout === 'workspace' ? path.join(parent, 'apps', 'web') : parent;
  write(root, FILES);
  if (layout === 'workspace') {
    write(parent, { 'package.json': '{ "name": "all", "private": true, "workspaces": ["apps/*"] }\n', 'tsconfig.base.json': '{}\n' });
    write(root, { 'tsconfig.json': '{ "extends": "../../tsconfig.base.json" }\n' });
  }
  const modules = path.join(parent, 'node_modules');
  fs.mkdirSync(modules, { recursive: true });
  for (const name of fs.readdirSync(STUDIO_MODULES)) {
    if (!name.startsWith('.')) {
      fs.symlinkSync(path.join(STUDIO_MODULES, name), path.join(modules, name), 'junction');
    }
  }
  const library = layout === 'store' ? path.join(modules, '.pnpm', 'tiny-lib@1.0.0', 'node_modules', 'tiny-lib') : path.join(modules, 'tiny-lib');
  write(library, {
    'package.json': '{ "name": "tiny-lib", "version": "1.0.0", "type": "module", "main": "index.js" }\n',
    'index.js': 'export const hello = () => "hello from tiny-lib";\n',
  });
  if (layout === 'store') {
    fs.symlinkSync(library, path.join(modules, 'tiny-lib'), 'junction');
  }
  // The programs' own files, by each name a package manager leaves on this system.
  write(path.join(modules, '.bin'), { [process.platform === 'win32' ? 'astro.cmd' : 'astro']: '' });
  return root;
}

const runner: CommandRunner = (program, args, cwd, onLog, options) => runCreateCommand(program, args, cwd, onLog, options);

// Desktop's own way from the .bin file to a script (nodeCliCommand, without its search for this computer's Node).
function astroCli(bin: string, args: readonly string[]): readonly [string, readonly string[]] {
  const entry = resolveCliEntry(bin);
  assert.ok(entry !== undefined, `the astro entry behind ${bin} is found`);
  return [process.execPath, [entry, ...args]];
}

function environment(): NodeJS.ProcessEnv {
  const value: NodeJS.ProcessEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' };
  delete value['ELECTRON_RUN_AS_NODE'];
  return value;
}

/** Every file under `root` outside the packages, with its text, and what node_modules holds at its top. */
function contents(root: string): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  const folders = [root];
  for (const folder of folders) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const at = path.join(folder, entry.name);
      const name = path.relative(root, at).split(path.sep).join('/');
      if (entry.name === 'node_modules' || entry.name === '.astro') {
        // `.astro` and node_modules/.vite, .astro are Astro's own caches, which the preview writes all the time.
        found[name] = fs
          .readdirSync(at)
          .filter((inner) => inner !== '.vite' && inner !== '.astro')
          .filter(() => entry.name === 'node_modules')
          .join(' ');
      } else if (entry.isDirectory()) {
        folders.push(at);
      } else {
        found[name] = fs.readFileSync(at, 'utf8');
      }
    }
  }
  delete found['.astro'];
  if (found['node_modules'] === '') {
    delete found['node_modules'];
  }
  return found;
}

for (const layout of LAYOUTS) {
  test(`a server-rendered site that builds on its own passes both of Stacki's builds (${layout})`, async (context) => {
    if (!fs.existsSync(ASTRO_ENTRY)) {
      context.skip('Astro is not installed in studio/node_modules');
      return;
    }
    const root = serverSite(context, layout);
    const own = spawnSync(process.execPath, [ASTRO_ENTRY, 'build'], { cwd: root, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, env: environment() });
    assert.equal(own.status, 0, `${own.stdout}\n${own.stderr}`);
    // What the person's last build and deploy left, which both builds must keep.
    write(root, { 'dist/mine.txt': 'the person’s own build', '.vercel/output/config.json': 'the person’s own output', '.vercel/project.json': '{}' });
    const before = contents(root);

    let log = '';
    const signal = AbortSignal.timeout(BUILD_TIMEOUT_MS);
    await testBuild(root, { run: runner, cli: astroCli }, signal, (text) => {
      log += text;
    }).catch((error: unknown) => assert.fail(`${String(error)}\n${log}`));
    assert.match(log, /index\.html/, 'the page was really made');
    assert.deepEqual(contents(root), before, 'the test build changed nothing in the project');

    const temporaryRoot = temporary(context, 'stacki-seo-builds-');
    let printed = '';
    const built = await buildInTemporary(
      root,
      'dist',
      {
        temporaryRoot: () => temporaryRoot,
        timeoutMs: BUILD_TIMEOUT_MS,
        start: (site, out) => {
          const child = spawn(process.execPath, [ASTRO_ENTRY, 'build', '--outDir', out], { cwd: site, env: environment(), stdio: ['ignore', 'pipe', 'pipe'] });
          child.stdout.on('data', (chunk: Buffer) => (printed += chunk.toString('utf8')));
          child.stderr.on('data', (chunk: Buffer) => (printed += chunk.toString('utf8')));
          return child;
        },
      },
      signal,
    );
    assert.ok(built.ok, printed);
    assert.match(fs.readFileSync(path.join(built.value.out, 'client', 'index.html'), 'utf8'), /hello from tiny-lib/);
    await built.value.done();
    assert.deepEqual(fs.readdirSync(temporaryRoot), [], 'the temporary copy is removed');
    assert.deepEqual(contents(root), before, 'the SEO build changed nothing in the project');
  });
}

// A project with no packages but the `astro` program, for the rules about the folder itself.
function plainSite(context: TestContext, files: Readonly<Record<string, string>> = {}): string {
  const root = temporary(context, 'stacki-build-folder-');
  const bin = process.platform === 'win32' ? 'astro.cmd' : 'astro';
  write(root, { 'package.json': '{ "type": "module" }\n', [`node_modules/.bin/${bin}`]: '', ...files });
  return root;
}

const PLAIN_CLI = (_bin: string, args: readonly string[]): readonly [string, readonly string[]] => ['stand-in', args];

test('a build that fails or is stopped leaves nothing, and an adapter’s own output comes back', async (context) => {
  const root = plainSite(context, {
    '.vercel/output/config.json': 'mine',
    '.vercel/project.json': '{}',
    '.netlify/state.json': '{}',
    'dist/index.html': 'mine',
  });
  const before = contents(root);
  for (const message of ['astro build exited with code 1.', 'The command was cancelled.', 'astro build took over 10 minutes and was stopped.']) {
    let out = '';
    const run: CommandRunner = (_program, args) => {
      out = args[args.indexOf('--outDir') + 1] ?? '';
      assert.equal(fs.existsSync(path.join(root, '.vercel', 'output')), false, 'the adapter starts without the person’s output');
      write(root, { '.vercel/output/config.json': 'half made', '.netlify/v1/config.json': 'half made', '.wrangler/deploy/config.json': 'half made' });
      write(out, { 'server/entry.mjs': '' });
      return Promise.reject(new Error(message));
    };
    await assert.rejects(
      testBuild(root, { run, cli: PLAIN_CLI }, new AbortController().signal, () => undefined),
      { message },
    );
    assert.ok(out.startsWith(path.join(root, 'node_modules') + path.sep), 'the build writes where the packages are found');
    assert.deepEqual(contents(root), before, message);
  }
});

test('what a crash leaves is cleared the next time, and only that', (context) => {
  const root = plainSite(context, { '.vercel/output/config.json': 'mine' });
  const before = contents(root);
  // The crash: the folder is opened and never removed, with the adapter's output half made.
  const crashed = openTestBuildFolder(root);
  write(root, { '.vercel/output/config.json': 'half made', '.netlify/build/entry.mjs': 'half made' });
  write(crashed.out, { 'index.html': 'x' });
  // Another Stacki's build that still runs: the parent of this process is alive for as long as the test is.
  const running = path.join(root, 'node_modules', TEST_BUILDS_FOLDER, `${String(process.ppid)}-abcdef`);
  fs.mkdirSync(running);
  clearTestBuilds(root);
  assert.equal(fs.readFileSync(path.join(root, '.vercel', 'output', 'config.json'), 'utf8'), 'mine');
  assert.equal(fs.existsSync(path.join(root, '.netlify')), false);
  assert.equal(fs.existsSync(crashed.out), false);
  assert.ok(fs.existsSync(running), 'a build of another process is left alone');
  fs.rmSync(running, REMOVE);
  openTestBuildFolder(root).remove();
  assert.deepEqual(contents(root), before);
});

test('git never sees a build, even where node_modules is not ignored', (context) => {
  const root = plainSite(context);
  const git = (...args: readonly string[]): string => {
    const ran = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout;
  };
  git('init', '--quiet');
  git('add', '--all');
  git('commit', '--quiet', '--no-gpg-sign', '--message', 'first');
  const folder = openTestBuildFolder(root);
  write(folder.out, { 'server/entry.mjs': '' });
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '');
  folder.remove();
  assert.equal(git('status', '--porcelain'), '');
});

test('the error is told apart from the progress before it and the stack after it', () => {
  const progress = '\n> astro build\n\n05:39:26 [build] output: "server"\n05:39:26 [vite] ✓ built in 42ms\n';
  const stack = '  Stack trace:\n    at packageResolve (node:internal/modules/esm/resolve:772:81)\n';
  assert.equal(
    buildError(`${progress}Cannot find package 'react' imported from /site/entry.mjs\n${stack}`),
    "Cannot find package 'react' imported from /site/entry.mjs",
  );
  assert.equal(
    buildError(
      `${progress}05:45:07 [ERROR] [vite] ✗ Build failed in 169ms\n[CompilerError] Expected closing tag.\n  Location:\n    /site/bad.astro:1:12\n${stack}`,
    ),
    '[CompilerError] Expected closing tag.\n  Location:\n    /site/bad.astro:1:12',
  );
  assert.equal(
    buildError('\n> astro build\n\n[config] Astro found issue(s):\n\n! output: Did not match union.\n\n'),
    '[config] Astro found issue(s):\n\n! output: Did not match union.',
  );
  assert.equal(buildError(progress), '05:39:26 [vite] ✓ built in 42ms', 'with nothing after the progress, where it stopped');
  assert.equal(buildError('Error: boom\r\n    at file:///site/astro.config.mjs:1:7\r\n'), 'Error: boom');
  assert.equal(buildError(''), '');
});

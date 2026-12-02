// Goal: what the editors show for robots.txt and the sitemap is what real Astro makes. For an endpoint-made
// robots.txt, the running preview's answer, a build into a temporary folder and the project's own build are the
// same file; for @astrojs/sitemap the list worked out from the project's files is the list the build writes
// (exactly for static pages, and the pages a `[slug]` file makes are the ones its route matches); for
// astro-robots-txt the preview from its options is the file the build writes.
// Method: fixture projects under the OS temp directory whose node_modules link Astro from studio/node_modules
// (Astro 7, as Studio installs it), built with the real `astro build` and served by the real `astro dev` on a free
// loopback port. @astrojs/sitemap and astro-robots-txt are not dependencies of this repository: their cases run
// when STACKI_SEO_FIXTURE_MODULES names a node_modules folder holding them (an offline `npm install` of
// @astrojs/sitemap@3.7.6 and astro-robots-txt@1.0.0) and say they skipped otherwise. No network is used.
// Cleanup runs last-registered first (`onCleanup`): the dev server is stopped, and waited for, before the folder it
// serves is removed. Why: node:test runs `after` hooks in the order they were added, so the fixture's removal used to
// run first, while the server was still writing Vite's cache into node_modules. When that removal lost the race it
// threw ENOTEMPTY, the hooks after it were skipped, the server was never stopped, and its open pipes kept the suite
// alive until the gate killed it at 10 minutes. Every cleanup now runs whatever an earlier one threw, and the server's
// output is always read (its tail kept for a failure message), so a full pipe can never stall it.
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { type TestContext } from 'node:test';
import { readGenerated } from '#dist/electron/project/seo/generatedResult.js';
import { SEO_BUILD_PREFIX, type SeoBuildSeams } from '#dist/electron/project/seo/seoBuild.js';
import { SeoGenerated } from '#dist/electron/project/seo/seoGeneratedService.js';
import { SeoService } from '#dist/electron/project/seo/seoService.js';
import { readSiteModel } from '#dist/electron/project/seo/siteModel.js';
import { routeMatcher } from '#dist/shared/properties/seo/sitemap/sitemapRoutes.js';
import { parseSitemapFile } from '#dist/shared/properties/seo/sitemap/sitemapXml.js';
import { pollUntil, waitFor } from '../../../helpers/waitFor.js';

const STUDIO_MODULES = path.resolve('studio/node_modules');
const ASTRO_BIN = path.join(STUDIO_MODULES, 'astro/bin/astro.mjs');
const EXTRA_MODULES = process.env['STACKI_SEO_FIXTURE_MODULES'];
// A build of these small sites takes seconds; the bounds only stop a hung one.
const BUILD_TIMEOUT_MS = 180_000;
const DEV_READY_MS_MAX = 90_000;
// One ask of the starting server every half second, up to DEV_READY_MS_MAX.
const DEV_READY_POLL_MS = 500;
// SIGTERM lets Vite close its watchers and sockets; past this it is SIGKILLed (Astro's own grace is 5 s).
const DEV_STOP_MS_MAX = 10_000;
const DEV_STOP_POLL_MS = 100;
// The tail of the server's output kept for a failure message.
const DEV_OUTPUT_CHARS_MAX = 16_000;

function environment(): NodeJS.ProcessEnv {
  const value: NodeJS.ProcessEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ASTRO_DEV_BACKGROUND: '1', NO_COLOR: '1' };
  delete value['ELECTRON_RUN_AS_NODE'];
  return value;
}

// Every package Studio's Astro brings, linked, and the extra packages on top, so a fixture resolves like a project.
function linkModules(project: string, extra: string | undefined): void {
  const target = path.join(project, 'node_modules');
  fs.mkdirSync(target);
  const link = (source: string, name: string): void => {
    const at = path.join(target, name);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.rmSync(at, { force: true, recursive: true });
    fs.symlinkSync(source, at, 'junction');
  };
  for (const folder of [STUDIO_MODULES, ...(extra === undefined ? [] : [extra])]) {
    for (const name of fs.readdirSync(folder)) {
      if (name.startsWith('.')) {
        continue;
      }
      if (name.startsWith('@')) {
        for (const inner of fs.readdirSync(path.join(folder, name))) {
          link(path.join(folder, name, inner), `${name}/${inner}`);
        }
      } else {
        link(path.join(folder, name), name);
      }
    }
  }
}

// The cleanups of each test, run in reverse order of registration from one `after` hook. All run; the first error is
// rethrown once they have.
const cleanups = new WeakMap<TestContext, (() => void | Promise<void>)[]>();

function onCleanup(context: TestContext, run: () => void | Promise<void>): void {
  const known = cleanups.get(context);
  if (known !== undefined) {
    known.push(run);
    return;
  }
  const stack = [run];
  cleanups.set(context, stack);
  context.after(async () => {
    const errors: unknown[] = [];
    for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
      try {
        await next();
      } catch (error: unknown) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw errors[0];
    }
  });
}

function fixture(context: TestContext, files: Readonly<Record<string, string>>, extra?: string): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-seo-astro-')));
  onCleanup(context, () => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries({ 'package.json': '{ "name": "seo-fixture", "type": "module", "dependencies": { "astro": "^7" } }\n', ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  linkModules(root, extra);
  return root;
}

function build(root: string): void {
  const run = spawnSync(process.execPath, [ASTRO_BIN, 'build'], { cwd: root, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, env: environment() });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
}

// The seams Desktop uses (electron/handlers/seoHandlers.ts), with Studio's Astro as the project's own.
function realBuild(): SeoBuildSeams & { readonly temporary: string } {
  const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-seo-astro-builds-')));
  return {
    temporary,
    temporaryRoot: () => temporary,
    timeoutMs: BUILD_TIMEOUT_MS,
    start: (site, out) =>
      spawn(process.execPath, [ASTRO_BIN, 'build', '--outDir', out], {
        cwd: site,
        env: environment(),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      }),
  };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address !== null ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

async function devServer(context: TestContext, root: string): Promise<string> {
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, [ASTRO_BIN, 'dev', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: root,
    env: environment(),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  let output = '';
  const keep = (chunk: Buffer): void => {
    output = (output + chunk.toString('utf8')).slice(-DEV_OUTPUT_CHARS_MAX);
  };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  let running = true;
  void exited.then(() => {
    running = false;
  });
  onCleanup(context, async () => {
    if (running) {
      signalGroup(child, 'SIGTERM');
      const stop = await pollUntil({
        what: 'astro dev stopped',
        read: () => running,
        until: (alive: boolean) => !alive,
        pollIntervalMs: DEV_STOP_POLL_MS,
        pollCountMax: Math.ceil(DEV_STOP_MS_MAX / DEV_STOP_POLL_MS),
      });
      if (stop.kind === 'timedOut') {
        signalGroup(child, 'SIGKILL');
        await exited;
      }
    }
    assert.equal(running, false, 'the dev server has exited');
  });
  const origin = `http://127.0.0.1:${port}`;
  const state = await waitFor({
    what: 'astro dev answering',
    read: async (): Promise<'answering' | 'exited' | 'starting'> => {
      if (!running) {
        return 'exited';
      }
      try {
        const answer = await fetch(`${origin}/`, { signal: AbortSignal.timeout(2000) });
        await answer.body?.cancel();
        return 'answering';
      } catch {
        return 'starting';
      }
    },
    until: (value: string) => value !== 'starting',
    pollIntervalMs: DEV_READY_POLL_MS,
    pollCountMax: Math.ceil(DEV_READY_MS_MAX / DEV_READY_POLL_MS),
  });
  assert.equal(state, 'answering', `astro dev exited before answering:\n${output}`);
  return origin;
}

// The server and everything it started (Vite's esbuild) are one process group.
function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    process.kill(process.platform === 'win32' ? (child.pid ?? 0) : -(child.pid ?? 0), signal);
  } catch {
    child.kill(signal);
  }
}

function urlsOf(texts: readonly string[]): readonly string[] {
  return texts.flatMap((text) => {
    const parsed = parseSitemapFile(text);
    return parsed.kind === 'urlset' ? parsed.entries.map((entry) => entry.url) : [];
  });
}

const ROBOTS_ENDPOINT = `export function GET({ site }) {
  const sitemap = new URL('sitemap-index.xml', site);
  return new Response(['User-agent: *', 'Disallow: /admin/', '', 'User-agent: GPTBot', 'Disallow: /', '', 'Sitemap: ' + sitemap.href, ''].join('\\n'));
}
`;

test('an endpoint-made robots.txt: the preview’s answer, a temporary build and the real build are one file', async (context) => {
  if (!fs.existsSync(ASTRO_BIN)) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const root = fixture(context, {
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({ site: 'https://vets.example' });\n",
    'src/pages/index.astro': '<h1>Home</h1>\n',
    'src/pages/robots.txt.ts': ROBOTS_ENDPOINT,
  });
  build(root);
  const built = fs.readFileSync(path.join(root, 'dist/robots.txt'), 'utf8');
  assert.match(built, /Sitemap: https:\/\/vets\.example\/sitemap-index\.xml/);
  const builtAtMs = fs.statSync(path.join(root, 'dist/robots.txt')).mtimeMs;

  const stopped = await readGenerated(readSiteModel(root), 'robots', { previewOrigin: undefined, ask: {}, canBuild: true });
  assert.equal(stopped.problem, 'stopped');
  assert.equal(stopped.lastBuild?.files[0]?.text, built, 'the last build is offered as it is');

  const seams = realBuild();
  onCleanup(context, () => fs.rmSync(seams.temporary, { recursive: true, force: true }));
  const temporary = await new SeoGenerated().build(root, 'robots', { previewOrigin: undefined, ask: {}, canBuild: true }, seams);
  assert.equal(temporary.problem, undefined);
  assert.equal(temporary.result?.origin, 'built');
  assert.equal(temporary.result?.files[0]?.text, built, 'a temporary build makes the same file');
  assert.equal(fs.statSync(path.join(root, 'dist/robots.txt')).mtimeMs, builtAtMs, 'the project’s own dist/ is untouched');
  assert.deepEqual(
    fs.readdirSync(seams.temporary).filter((name) => name.startsWith(SEO_BUILD_PREFIX)),
    [],
    'the temporary build is removed',
  );

  const origin = await devServer(context, root);
  const served = await readGenerated(readSiteModel(root), 'robots', { previewOrigin: origin, ask: {}, canBuild: true });
  assert.equal(served.problem, undefined);
  assert.equal(served.result?.origin, 'served');
  assert.equal(served.result?.files[0]?.text, built, 'the running preview serves what the build writes');
});

const SITEMAP_CONFIG = (settings: string): string =>
  `import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\nexport default defineConfig({ site: 'https://vets.example', ${settings} integrations: [sitemap()] });\n`;

const SITE_PAGES = {
  'src/pages/index.astro': '<h1>Home</h1>\n',
  'src/pages/about.astro': '<h1>About</h1>\n',
  'src/pages/locations/index.astro': '<h1>Locations</h1>\n',
  'src/pages/blog/first-post.md': '# First\n',
  'src/pages/404.astro': '<h1>Not found</h1>\n',
  'src/pages/_draft.astro': '<h1>Draft</h1>\n',
};

test('@astrojs/sitemap: the worked-out list is the list the build writes', async (context) => {
  if (!fs.existsSync(ASTRO_BIN) || EXTRA_MODULES === undefined) {
    context.skip('needs Astro in studio/node_modules and STACKI_SEO_FIXTURE_MODULES with @astrojs/sitemap');
    return;
  }
  const cases: readonly (readonly [string, string])[] = [
    ['defaults', ''],
    ['a base, no closing slash', "base: '/docs', trailingSlash: 'never',"],
    ['a closing slash always', "trailingSlash: 'always',"],
    ['files, not folders', "build: { format: 'file' },"],
  ];
  for (const [name, settings] of cases) {
    const root = fixture(context, { 'astro.config.mjs': SITEMAP_CONFIG(settings), ...SITE_PAGES }, EXTRA_MODULES);
    const view = new SeoService({ canSave: () => true }).read(root, { target: 'sitemap', file: undefined }).view;
    assert.ok(view.kind === 'integration', name);
    assert.equal(view.accuracy, 'exact', name);
    build(root);
    const index = fs.readdirSync(path.join(root, 'dist')).filter((file) => /^sitemap-\d+\.xml$/.test(file));
    const built = urlsOf(index.map((file) => fs.readFileSync(path.join(root, 'dist', file), 'utf8')));
    assert.deepEqual([...view.preview.map((row) => row.url)].sort(), [...built].sort(), `${name}: the preview is the built list`);
    const last = await readGenerated(readSiteModel(root), 'sitemap', { previewOrigin: undefined, ask: {}, canBuild: true });
    assert.deepEqual([...urlsOf(last.lastBuild?.files.map((file) => file.text) ?? [])].sort(), [...built].sort(), `${name}: the last build is read whole`);
  }
});

test('@astrojs/sitemap: pages made from content are the ones their route matches; the list is marked an estimate', async (context) => {
  if (!fs.existsSync(ASTRO_BIN) || EXTRA_MODULES === undefined) {
    context.skip('needs Astro in studio/node_modules and STACKI_SEO_FIXTURE_MODULES with @astrojs/sitemap');
    return;
  }
  const root = fixture(
    context,
    {
      'astro.config.mjs': SITEMAP_CONFIG(''),
      ...SITE_PAGES,
      'src/pages/vets/[slug].astro':
        "---\nexport function getStaticPaths() { return [{ params: { slug: 'dr-ann' } }, { params: { slug: 'dr-bo' } }]; }\nconst { slug } = Astro.params;\n---\n<h1>{slug}</h1>\n",
    },
    EXTRA_MODULES,
  );
  const view = new SeoService({ canSave: () => true }).read(root, { target: 'sitemap', file: undefined }).view;
  assert.ok(view.kind === 'integration');
  assert.equal(view.accuracy, 'estimate', 'Approximate: only a build knows the vets');
  build(root);
  const built = urlsOf(
    fs
      .readdirSync(path.join(root, 'dist'))
      .filter((file) => /^sitemap-\d+\.xml$/.test(file))
      .map((file) => fs.readFileSync(path.join(root, 'dist', file), 'utf8')),
  );
  const statics = view.preview.filter((row) => row.from === 'page').map((row) => row.url);
  const dynamic = view.preview.filter((row) => row.from === 'dynamic');
  assert.deepEqual(
    dynamic.map((row) => row.path),
    ['/vets/[slug]/'],
  );
  const matches = routeMatcher(dynamic[0]?.path ?? '/');
  const made = built.filter((url) => !statics.includes(url));
  assert.deepEqual(made.sort(), ['https://vets.example/vets/dr-ann/', 'https://vets.example/vets/dr-bo/']);
  assert.ok(
    made.every((url) => matches(new URL(url).pathname)),
    'each page made from content is found under its route',
  );
  assert.ok(
    statics.every((url) => built.includes(url)),
    'every static page of the preview is built',
  );
});

test('astro-robots-txt: the preview from its options is the file the build writes', async (context) => {
  if (!fs.existsSync(ASTRO_BIN) || EXTRA_MODULES === undefined) {
    context.skip('needs Astro in studio/node_modules and STACKI_SEO_FIXTURE_MODULES with astro-robots-txt');
    return;
  }
  const root = fixture(
    context,
    {
      'astro.config.mjs':
        "import { defineConfig } from 'astro/config';\nimport robotsTxt from 'astro-robots-txt';\n" +
        "export default defineConfig({ site: 'https://vets.example', integrations: [robotsTxt({ policy: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/book/confirm'] }, { userAgent: 'GPTBot', disallow: '/' }] })] });\n",
      'src/pages/index.astro': '<h1>Home</h1>\n',
    },
    EXTRA_MODULES,
  );
  const reply = await readGenerated(readSiteModel(root), 'robots', { previewOrigin: undefined, ask: {}, canBuild: true });
  assert.equal(reply.result?.origin, 'preview');
  build(root);
  assert.equal(reply.result?.files[0]?.text, fs.readFileSync(path.join(root, 'dist/robots.txt'), 'utf8'));
});

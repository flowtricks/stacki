// Goal: a page's rendering change and the "Add a server adapter" step are planned from disk, refuse every case they
// cannot do safely, write exactly the reviewed files through the writer Desktop uses, and undo byte for byte; and the
// adapter is installed (through the safe installer, with a stand-in package manager) before anything is written,
// with nothing written when the install fails.
// Method: temporary Astro projects (no adapter, an adapter, a computed adapter, no config, a dynamic page with and
// without getStaticPaths, a page whose mode is code, a Markdown page). Each case snapshots every file first, so
// "nothing written" is checked over the whole tree. The installer's runner is a stand-in: no network, no npm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adapterTexts, pageModeStep, stepOf } from '#dist/electron/project/rendering/renderingSteps.js';
import { addAdapter, planAdapter } from '#dist/electron/handlers/pageRenderingHandlers.js';
import { applyRelocationStep, inverseStep } from '#dist/electron/project/pageRelocationWrite.js';
import { desktopRenameWriter } from '#dist/electron/project/pageRenameDesktop.js';
import { installPackage } from '#dist/electron/project/seo/seoInstall.js';
import { withPageRendering } from '#dist/electron/project/rendering/scanRendering.js';

type Files = Readonly<Record<string, string>>;

function project(files: Files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rendering-'));
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, ...file.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  const read = (file: string) => fs.readFileSync(path.join(root, ...file.split('/')), 'utf8');
  const snapshot = (): Files => {
    const found: Record<string, string> = {};
    const pending = [''];
    for (let index = 0; index < pending.length && index < 1_000; index++) {
      const folder = pending[index] ?? '';
      for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
        const file = folder ? folder + '/' + entry.name : entry.name;
        if (file === '.stacki/io') {
          continue;
        }
        if (entry.isDirectory()) {
          pending.push(file);
        } else {
          found[file] = read(file);
        }
      }
    }
    return found;
  };
  return { root, read, snapshot, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const CONFIG = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({\n  site: 'https://example.com',\n});\n";
const CONFIG_NODE =
  "import { defineConfig } from 'astro/config';\nimport node from '@astrojs/node';\n\nexport default defineConfig({\n  adapter: node({ mode: 'standalone' }),\n});\n";
const ABOUT = '---\nimport Base from \'../layouts/Base.astro\';\n---\n<Base title="About"><h1>About</h1></Base>\n';
const POST_PATHS = '---\nexport function getStaticPaths() {\n  return [{ params: { slug: "a" } }];\n}\nconst { slug } = Astro.params;\n---\n<h1>{slug}</h1>\n';
const POST_BARE = '---\nconst { slug } = Astro.params;\n---\n<h1>{slug}</h1>\n';
const PACKAGE = '{\n  "name": "site",\n  "dependencies": { "astro": "*" }\n}\n';

const okInstall = () => Promise.resolve({ ok: true as const, value: undefined });

test('mode: a page in a site with an adapter is built on each visit with one line, and undone byte for byte', () => {
  const site = project({ 'astro.config.mjs': CONFIG_NODE, 'src/pages/about.astro': ABOUT });
  try {
    const before = site.snapshot();
    const step = pageModeStep(site.root, 'about.astro', 'server');
    assert.ok(step.ok);
    assert.ok(applyRelocationStep(step.value, desktopRenameWriter()).ok);
    assert.equal(site.read('src/pages/about.astro'), '---\nexport const prerender = false;\n' + ABOUT.slice(4));
    assert.deepEqual(Object.keys(site.snapshot()).sort(), Object.keys(before).sort());
    assert.ok(applyRelocationStep(inverseStep(step.value), desktopRenameWriter()).ok);
    assert.deepEqual(site.snapshot(), before);
  } finally {
    site.close();
  }
});

test('mode: refusals name the reason and write nothing', () => {
  const site = project({
    'astro.config.mjs': CONFIG,
    'src/pages/about.astro': ABOUT,
    'src/pages/blog/[slug].astro': '---\nexport const prerender = false;\nconst { slug } = Astro.params;\n---\n<h1>{slug}</h1>\n',
    'src/pages/code.astro': '---\nexport const prerender = import.meta.env.PROD;\n---\n<p/>\n',
    'src/pages/post.md': '# Post\n',
  });
  try {
    const before = site.snapshot();
    const codes = [
      pageModeStep(site.root, 'about.astro', 'server'),
      pageModeStep(site.root, 'about.astro', 'static'),
      pageModeStep(site.root, 'blog/[slug].astro', 'static'),
      pageModeStep(site.root, 'code.astro', 'static'),
      pageModeStep(site.root, 'post.md', 'server'),
      pageModeStep(site.root, 'missing.astro', 'static'),
    ].map((result) => (result.ok ? 'ok' : result.error.code));
    assert.deepEqual(codes, ['needs-adapter', 'unchanged', 'needs-paths', 'code', 'needs-adapter', 'missing']);
    assert.deepEqual(site.snapshot(), before);
  } finally {
    site.close();
  }
});

test('adapter: the review lists the config and the page, written as one step and undone together', async () => {
  const site = project({ 'astro.config.mjs': CONFIG, 'src/pages/about.astro': ABOUT, 'package.json': PACKAGE });
  try {
    const before = site.snapshot();
    const plan = planAdapter(site.root, 'about.astro', undefined, undefined);
    assert.ok(plan.ok);
    assert.equal(plan.value.adapter, 'node');
    assert.equal(plan.value.fromHost, false);
    assert.deepEqual(
      plan.value.files.map((file) => file.file),
      ['astro.config.mjs', 'src/pages/about.astro'],
    );
    // Planning writes nothing.
    assert.deepEqual(site.snapshot(), before);
    const hosted = planAdapter(site.root, 'about.astro', undefined, 'netlify');
    assert.ok(hosted.ok && hosted.value.adapter === 'netlify' && hosted.value.fromHost);
    const installed: string[] = [];
    const texts = await addAdapter(site.root, 'about.astro', 'node', (_root, name) => {
      installed.push(name);
      return okInstall();
    });
    assert.ok(texts.ok);
    assert.deepEqual(installed, ['@astrojs/node']);
    assert.deepEqual(texts.value, plan.value.files);
    const step = stepOf(site.root, texts.value);
    assert.ok(applyRelocationStep(step, desktopRenameWriter()).ok);
    assert.ok(site.read('astro.config.mjs').includes("adapter: node({ mode: 'standalone' }),"));
    assert.ok(site.read('src/pages/about.astro').startsWith('---\nexport const prerender = false;\n'));
    assert.ok(applyRelocationStep(inverseStep(step), desktopRenameWriter()).ok);
    assert.deepEqual(site.snapshot(), before);
  } finally {
    site.close();
  }
});

test('adapter: a failed install writes nothing, and the installer puts package.json back', async () => {
  const site = project({ 'astro.config.mjs': CONFIG, 'src/pages/about.astro': ABOUT, 'package.json': PACKAGE });
  try {
    const before = site.snapshot();
    const failing = async (root: string, name: string) => {
      const installed = await installPackage(root, { name, version: undefined }, (_program, args, cwd) => {
        if (!args.includes('@astrojs/node')) {
          // The installer's own restore: a plain install over the package files it has already put back.
          return Promise.resolve('');
        }
        // A stand-in package manager that changes the manifest, then fails, as an interrupted install would.
        fs.writeFileSync(path.join(cwd, 'package.json'), '{"broken": true}');
        fs.writeFileSync(path.join(cwd, 'package-lock.json'), '{}');
        return Promise.reject(new Error('offline'));
      });
      return installed.ok ? installed : { ok: false as const, error: { kind: 'failed' as const, detail: installed.error } };
    };
    const result = await addAdapter(site.root, 'about.astro', 'node', failing);
    assert.deepEqual(result.ok ? 'ok' : result.error.code, 'install-failed');
    assert.deepEqual(site.snapshot(), before);
  } finally {
    site.close();
  }
});

test('adapter: refused where it cannot be added with certainty', () => {
  const cases: readonly [Files, string, string][] = [
    [{ 'src/pages/about.astro': ABOUT }, 'about.astro', 'no-config'],
    [{ 'astro.config.mjs': CONFIG_NODE, 'src/pages/about.astro': ABOUT }, 'about.astro', 'adapter-set'],
    [{ 'astro.config.mjs': 'export default defineConfig({ ...shared });\n', 'src/pages/about.astro': ABOUT }, 'about.astro', 'adapter-set'],
    [{ 'astro.config.mjs': CONFIG, 'src/pages/code.astro': '---\nexport const prerender = isProd;\n---\n' }, 'code.astro', 'code'],
  ];
  for (const [files, page, code] of cases) {
    const site = project(files);
    try {
      const result = adapterTexts(site.root, page, 'node');
      assert.equal(result.ok ? 'ok' : result.error.code, code);
    } finally {
      site.close();
    }
  }
});

test('adapter: a dynamic page keeps its getStaticPaths and gains the server line', () => {
  const site = project({ 'astro.config.mjs': CONFIG, 'src/pages/blog/[slug].astro': POST_PATHS });
  try {
    const result = adapterTexts(site.root, 'blog/[slug].astro', 'vercel');
    assert.ok(result.ok);
    assert.equal(result.value[1]?.after, '---\nexport const prerender = false;\n' + POST_PATHS.slice(4));
  } finally {
    site.close();
  }
});

test('scan: each page carries its rendering; a dynamic page also says whether it lists its addresses', () => {
  const pages = [
    { path: '/site/src/pages/about.astro', name: 'about.astro', route: '/about' },
    { path: '/site/src/pages/live.astro', name: 'live.astro', route: '/live' },
    { path: '/site/src/pages/blog/[slug].astro', name: 'blog/[slug].astro', route: '/blog/[slug]' },
    { path: '/site/src/pages/post.md', name: 'post.md', route: '/post' },
    { path: '/site/src/pages/unread.astro', name: 'unread.astro', route: '/unread' },
  ];
  const sources = [
    { file: '/site/src/pages/about.astro', text: ABOUT },
    { file: '/site/src/pages/live.astro', text: '---\nexport const prerender = false;\n---\n' },
    { file: '/site/src/pages/blog/[slug].astro', text: POST_BARE },
  ];
  const scanned = withPageRendering(pages, sources, { output: 'static', adapter: 'present' });
  assert.deepEqual(
    scanned.map((page) => [page.name, page.rendering, page.staticPaths]),
    [
      ['about.astro', 'static', undefined],
      ['live.astro', 'server', undefined],
      ['blog/[slug].astro', 'static', false],
      ['post.md', 'static', undefined],
      ['unread.astro', undefined, undefined],
    ],
  );
});

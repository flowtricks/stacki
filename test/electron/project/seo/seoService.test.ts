// Goal: every way a project makes robots.txt or a sitemap is detected and described honestly, the visual
// changes write only the data file they belong to, config edits keep every other byte, undo restores exactly,
// and a caller without code permission can never read source, change configuration or install anything.
// Method: temporary projects built file by file, driven through the same service Desktop and Studio call, with
// the whole folder compared before and after.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import { SeoService, type SeoHost } from '#dist/electron/project/seo/seoService.js';
import type { SeoChanged, SeoResult, SeoState } from '#dist/shared/properties/seo/seoContract.js';
import { parseSeoState, parseSitemapDetection } from '#dist/shared/properties/seo/seoContract.js';
import { projectContents, seoProject } from '../../../helpers/seoProject.ts';

const CODE = { code: true };
const CLIENT = { code: false };

function service(host: Pick<SeoHost, 'install'> & { readonly canSave?: SeoHost['canSave'] } = {}): SeoService {
  return new SeoService({ canSave: () => true, ...host });
}

function read(root: string, target: 'robots' | 'sitemap', file?: string): SeoState {
  const state = service().read(root, { target, file });
  // Every reply the service makes passes the screens' parser.
  assert.deepEqual(JSON.parse(JSON.stringify(parseSeoState(JSON.parse(JSON.stringify(state))))), JSON.parse(JSON.stringify(state)));
  return state;
}

function value(result: SeoResult<SeoChanged>): SeoChanged {
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

function code(result: { readonly ok: boolean; readonly error?: { readonly code: string } }): string {
  assert.ok(!result.ok);
  return result.error?.code ?? '';
}

function exclusion(root: string): string {
  const view = read(root, 'sitemap').view;
  assert.ok(view.kind === 'integration');
  return view.exclude;
}

const PAGES = {
  'src/pages/index.astro': '<h1>Home</h1>\n',
  'src/pages/about.astro': '<h1>About</h1>\n',
  'src/pages/thanks.md': '# Thanks\n',
  'src/pages/blog/index.astro': '<h1>Blog</h1>\n',
  'src/pages/blog/[slug].astro': '---\nexport function getStaticPaths() { return []; }\n---\n',
  'src/pages/404.astro': '<h1>No</h1>\n',
  'src/pages/_draft.astro': '',
};

const CONFIG = `// Our site.
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://example.com', // the real one
  integrations: [
    sitemap(),
  ],
});
`;
const SITEMAP_MANIFEST = '{ "dependencies": { "astro": "^7", "@astrojs/sitemap": "^3" } }\n';

test('nothing yet: both editors offer to set up, and a client can create the public files', async () => {
  const root = seoProject({ ...PAGES });
  const robots = read(root, 'robots');
  assert.equal(robots.view.kind, 'none');
  assert.deepEqual(robots.setups, ['robots-file']);
  const editor = service();
  const made = value(
    await editor.setUp(
      root,
      { target: 'robots', setup: 'robots-file', revision: editor.read(root, { target: 'robots', file: undefined }).revision, site: undefined },
      CLIENT,
    ),
  );
  assert.equal(made.state.view.kind, 'file');
  assert.equal(projectContents(root)['public/robots.txt'], 'User-agent: *\nAllow: /\n');
  assert.deepEqual(read(root, 'sitemap').setups, ['sitemap-install', 'sitemap-file']);
  const needsSite = await editor.setUp(
    root,
    { target: 'sitemap', setup: 'sitemap-file', revision: editor.read(root, { target: 'sitemap', file: undefined }).revision, site: undefined },
    CLIENT,
  );
  assert.equal(code(needsSite), 'site-required');
  const sitemap = value(
    await editor.setUp(
      root,
      { target: 'sitemap', setup: 'sitemap-file', revision: editor.read(root, { target: 'sitemap', file: undefined }).revision, site: 'https://example.com' },
      CLIENT,
    ),
  );
  assert.equal(sitemap.state.view.kind, 'file');
  const text = projectContents(root)['public/sitemap.xml'] ?? '';
  assert.ok(text.includes('<loc>https://example.com/about/</loc>'));
  assert.ok(!text.includes('404') && !text.includes('[slug]') && !text.includes('_draft'));
  // Undo removes the file the setup made, and redo puts it back.
  value(await editor.revert(root, { token: sitemap.undo ?? '', direction: 'undo' }, CLIENT));
  assert.equal(projectContents(root)['public/sitemap.xml'], undefined);
  value(await editor.revert(root, { token: sitemap.undo ?? '', direction: 'redo' }, CLIENT));
  assert.equal(projectContents(root)['public/sitemap.xml'], text);
});

test('a public robots.txt takes a client change to that file alone, with undo and a stale check', async () => {
  const source = '# keep me\nUser-agent: *\nDisallow: /admin\n';
  const root = seoProject({ ...PAGES, 'public/robots.txt': source });
  const editor = service();
  const state = editor.read(root, { target: 'robots', file: undefined });
  const before = projectContents(root);
  const changed = value(
    await editor.change(
      root,
      { target: 'robots', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'add-rule', group: 0, kind: 'disallow', path: '/thanks/' } },
      CLIENT,
    ),
  );
  assert.deepEqual(projectContents(root), { ...before, 'public/robots.txt': `${source}Disallow: /thanks/\n` });
  assert.equal(
    code(
      await editor.change(root, { target: 'robots', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'remove-rule', line: 2 } }, CLIENT),
    ),
    'changed',
  );
  fs.appendFileSync(path.join(root, 'public/robots.txt'), '# typed elsewhere\n');
  assert.equal(code(await editor.revert(root, { token: changed.undo ?? '', direction: 'undo' }, CLIENT)), 'changed');
});

test('without code permission there is no source, no config change, no install', async () => {
  const root = seoProject({ ...PAGES, 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': CONFIG, 'public/robots.txt': 'User-agent: *\n' });
  const editor = service({ install: () => assert.fail('A client never installs') });
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  const before = projectContents(root);
  assert.equal(code(editor.readSource(root, { target: 'sitemap', file: 'astro.config.mjs' }, CLIENT)), 'needs-code');
  assert.equal(code(await editor.saveSource(root, { target: 'robots', file: 'public/robots.txt', revision: state.revision, text: 'x' }, CLIENT)), 'needs-code');
  assert.equal(
    code(await editor.setUp(root, { target: 'sitemap', setup: 'sitemap-connect', revision: state.revision, site: undefined }, CLIENT)),
    'needs-code',
  );
  assert.equal(
    code(
      await editor.change(
        root,
        { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'option', name: 'priority', value: 0.5 } },
        CLIENT,
      ),
    ),
    'needs-code',
  );
  assert.deepEqual(projectContents(root), before);
  // Even a code caller reads only the files the editor lists.
  assert.equal(code(editor.readSource(root, { target: 'sitemap', file: 'src/pages/about.astro' }, CODE)), 'denied');
});

test('connecting @astrojs/sitemap adds only its lines, and pages are then data a client edits', async () => {
  const root = seoProject({ ...PAGES, 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': CONFIG });
  const editor = service();
  const start = editor.read(root, { target: 'sitemap', file: undefined });
  assert.equal(start.view.kind === 'integration' && start.view.exclude, 'connectable');
  assert.deepEqual(start.setups, ['sitemap-connect']);
  const connected = value(await editor.setUp(root, { target: 'sitemap', setup: 'sitemap-connect', revision: start.revision, site: undefined }, CODE));
  const config = projectContents(root)['astro.config.mjs'] ?? '';
  assert.ok(
    config.startsWith(
      "// Our site.\nimport { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\nimport sitemapSettings from './src/sitemap.settings.json' with { type: 'json' };\n",
    ),
  );
  assert.ok(config.includes("  site: 'https://example.com', // the real one\n"));
  assert.ok(config.includes('    sitemap({\n      filter: keepInSitemap,\n      customPages: sitemapSettings.extraUrls,\n    }),'), config);
  const view = connected.state.view;
  assert.ok(view.kind === 'integration' && view.exclude === 'ready' && view.extra === 'settings', JSON.stringify(view));
  const left = value(
    await editor.change(
      root,
      { target: 'sitemap', revision: connected.state.revision, file: undefined, dryRun: false, edit: { op: 'rules', add: ['/thanks', '/blog/*'], remove: [] } },
      CLIENT,
    ),
  );
  assert.equal(projectContents(root)['astro.config.mjs'], config);
  const after = left.state.view;
  assert.ok(after.kind === 'integration');
  assert.deepEqual(
    after.preview.map((row) => [row.path, row.state]),
    [
      ['/', 'in'],
      ['/about/', 'in'],
      ['/blog/', 'out'],
      ['/blog/[slug]/', 'unknown'],
      ['/thanks/', 'out'],
    ],
  );
  assert.equal(after.accuracy, 'estimate');
  value(
    await editor.change(
      root,
      {
        target: 'sitemap',
        revision: left.state.revision,
        file: undefined,
        dryRun: false,
        edit: { op: 'addresses', add: ['https://example.com/shop'], remove: [] },
      },
      CLIENT,
    ),
  );
  value(
    await editor.revert(root, { token: connected.undo ?? '', direction: 'undo' }, CODE).then((result) => {
      // The settings file moved on since the setup, so undoing the setup is refused rather than losing choices.
      assert.equal(code(result), 'changed');
      return editor
        .setUp(
          root,
          { target: 'sitemap', setup: 'sitemap-connect', revision: editor.read(root, { target: 'sitemap', file: undefined }).revision, site: undefined },
          CODE,
        )
        .then((again) => {
          assert.equal(code(again), 'exists');
          return { ok: true as const, value: left };
        });
    }),
  );
});

test('a filter and other code of the site are never rewritten', async () => {
  const custom = CONFIG.replace(
    'sitemap(),',
    "sitemap({\n      filter: (page) => !page.includes('/secret/'),\n      serialize(item) { return item; },\n      changefreq: 'weekly',\n    }),",
  );
  const root = seoProject({ ...PAGES, 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': custom });
  const editor = service();
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  const view = state.view;
  assert.ok(view.kind === 'integration' && view.exclude === 'custom' && view.accuracy === 'estimate');
  assert.ok(view.preview.every((row) => row.state === 'unknown'));
  assert.deepEqual(view.changefreq, { kind: 'value', value: 'weekly' });
  assert.equal(
    code(
      await editor.change(
        root,
        { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'rules', add: ['/a'], remove: [] } },
        CODE,
      ),
    ),
    'unusual-config',
  );
  const connected = value(await editor.setUp(root, { target: 'sitemap', setup: 'sitemap-connect', revision: state.revision, site: undefined }, CODE));
  const config = projectContents(root)['astro.config.mjs'] ?? '';
  assert.ok(config.includes("filter: (page) => !page.includes('/secret/'),"));
  assert.ok(config.includes('customPages: sitemapSettings.extraUrls'));
  assert.ok(!config.includes('keepInSitemap'));
  const changed = value(
    await editor.change(
      root,
      { target: 'sitemap', revision: connected.state.revision, file: undefined, dryRun: false, edit: { op: 'option', name: 'changefreq', value: 'daily' } },
      CODE,
    ),
  );
  assert.equal(projectContents(root)['astro.config.mjs'], config.replace("'weekly'", "'daily'"));
  value(
    await editor.change(
      root,
      { target: 'sitemap', revision: changed.state.revision, file: undefined, dryRun: false, edit: { op: 'option', name: 'changefreq', value: undefined } },
      CODE,
    ),
  );
  assert.equal(projectContents(root)['astro.config.mjs'], config.replace("      changefreq: 'weekly',\n", ''));
});

test('a managed filter that was edited by hand becomes the site own code', async () => {
  const root = seoProject({ ...PAGES, 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': CONFIG });
  const editor = service();
  value(
    await editor.setUp(
      root,
      { target: 'sitemap', setup: 'sitemap-connect', revision: editor.read(root, { target: 'sitemap', file: undefined }).revision, site: undefined },
      CODE,
    ),
  );
  const file = path.join(root, 'astro.config.mjs');
  const config = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, config.replaceAll("'", '"').replace('  const path', '\n\n  // reformatted\n  const path'));
  assert.equal(exclusion(root), 'ready');
  fs.writeFileSync(file, config.replace('return !', 'return page.length < 80 && !'));
  assert.equal(exclusion(root), 'custom');
});

test('a plain customPages list in the config is edited in place, by code callers only', async () => {
  const config = CONFIG.replace('sitemap(),', "sitemap({ customPages: ['https://example.com/a'] }),");
  const root = seoProject({ ...PAGES, 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': config });
  const editor = service();
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  const edit = { op: 'addresses' as const, add: ["https://example.com/o'brien"], remove: [] };
  assert.equal(code(await editor.change(root, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit }, CLIENT)), 'needs-code');
  value(await editor.change(root, { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit }, CODE));
  assert.ok(projectContents(root)['astro.config.mjs']?.includes("customPages: ['https://example.com/a', 'https://example.com/o\\'brien']"));
});

test('installing adds the package first and leaves the project alone when it cannot finish', async () => {
  const config = "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n";
  const root = seoProject({ ...PAGES, 'astro.config.ts': config });
  const before = projectContents(root);
  const failing = service({ install: () => Promise.resolve({ ok: false, error: 'offline' }) });
  const request = (editor: SeoService) => ({
    target: 'sitemap' as const,
    setup: 'sitemap-install' as const,
    revision: editor.read(root, { target: 'sitemap', file: undefined }).revision,
    site: 'https://example.com',
  });
  assert.equal(code(await failing.setUp(root, request(failing), CODE)), 'install-failed');
  assert.deepEqual(projectContents(root), before);
  const installed: string[] = [];
  const working = service({
    install: (_root, name) => {
      installed.push(name);
      return Promise.resolve({ ok: true, value: undefined });
    },
  });
  const done = value(await working.setUp(root, request(working), CODE));
  assert.deepEqual(installed, ['@astrojs/sitemap']);
  const written = projectContents(root)['astro.config.ts'] ?? '';
  assert.ok(written.includes("site: 'https://example.com',") && written.includes('integrations: [sitemap({'), written);
  assert.ok(written.includes('function keepInSitemap(page: string)'));
  value(await working.revert(root, { token: done.undo ?? '', direction: 'undo' }, CODE));
  assert.deepEqual(projectContents(root), before);
});

test('a config the editor cannot change with certainty is left untouched, and nothing is installed', async () => {
  const root = seoProject({ ...PAGES, 'astro.config.mjs': "export default makeConfig({ site: 'https://x.test' });\n" });
  const editor = service({ install: () => assert.fail('Nothing installs when the config cannot be edited') });
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  assert.deepEqual(state.setups, ['sitemap-file']);
});

test('static sitemaps, several of them, are chosen between and edited', async () => {
  const sheet = (url: string) => `<urlset>\n  <url>\n    <loc>${url}</loc>\n  </url>\n</urlset>\n`;
  const root = seoProject({
    ...PAGES,
    'public/sitemap.xml': sheet('https://x.test/'),
    'public/sitemap-news.xml': sheet('https://x.test/n'),
    'public/feed.xml': '<rss/>',
  });
  const state = read(root, 'sitemap');
  assert.ok(state.view.kind === 'file' && state.view.file === 'public/sitemap.xml');
  assert.deepEqual(state.view.kind === 'file' && 'files' in state.view && state.view.files, ['public/sitemap.xml', 'public/sitemap-news.xml']);
  assert.ok(!state.notes.some((note) => note.code === 'conflict'));
  const editor = service();
  const other = editor.read(root, { target: 'sitemap', file: 'public/sitemap-news.xml' });
  value(
    await editor.change(
      root,
      {
        target: 'sitemap',
        revision: other.revision,
        file: 'public/sitemap-news.xml',
        dryRun: false,
        edit: { op: 'addresses', add: ['https://x.test/m'], remove: [] },
      },
      CLIENT,
    ),
  );
  assert.ok(projectContents(root)['public/sitemap-news.xml']?.includes('/m'));
  assert.equal(projectContents(root)['public/sitemap.xml'], sheet('https://x.test/'));
});

test('endpoints, other integrations, build scripts, redirects and hosts are detected and shown read-only', () => {
  const endpoint = seoProject({
    'src/pages/robots.txt.ts': 'export const GET = () => new Response(import.meta.env.PROD ? "a" : "b");\n',
    'src/pages/sitemap.xml.ts': 'export const GET = () => new Response("<urlset/>");\n',
    'wrangler.jsonc': '{}',
  });
  const robots = read(endpoint, 'robots');
  assert.equal(robots.view.kind, 'generated');
  assert.deepEqual(
    robots.sources.map((source) => source.kind),
    ['endpoint'],
  );
  assert.deepEqual(
    robots.notes.map((note) => note.code),
    ['cloudflare', 'environments'],
  );
  assert.equal(read(endpoint, 'sitemap').view.kind, 'generated');
  const integration = seoProject({
    'package.json': '{ "dependencies": { "astro-robots-txt": "1" }, "scripts": { "postbuild": "next-sitemap" } }',
    'astro.config.mjs':
      "import robotsTxt from 'astro-robots-txt';\nexport default { site: 'https://x.test', base: '/docs/', integrations: [robotsTxt({ policy: [{ userAgent: '*', disallow: ['/a b'] }] })] };\n",
    'public/robots.txt': 'User-agent: *\n',
    'netlify.toml': '[[redirects]]\nfrom = "/robots.txt"\n',
  });
  const made = read(integration, 'robots');
  assert.deepEqual(
    made.sources.map((source) => source.kind),
    ['integration', 'public-file', 'redirect'],
  );
  assert.ok(
    made.view.kind === 'generated' &&
      'text' in made.view &&
      made.view.text === 'User-agent: *\nDisallow: /a%20b\nSitemap: https://x.test/docs/sitemap-index.xml\n',
    JSON.stringify(made.view),
  );
  assert.deepEqual(
    made.notes.map((note) => note.code),
    ['conflict', 'base-path'],
  );
  assert.deepEqual(
    read(integration, 'sitemap').sources.map((source) => source.kind),
    ['build-script'],
  );
  // Files that only mention these files can hold unrelated secrets: reported, never opened.
  assert.deepEqual(
    made.codeFiles.map((entry) => entry.file),
    ['astro.config.mjs', 'public/robots.txt'],
  );
  for (const file of ['netlify.toml', 'package.json']) {
    const opened = service().readSource(integration, { target: 'robots', file }, CODE);
    assert.ok(!opened.ok && opened.error.code === 'denied', file);
  }
  const starlight = seoProject({
    'astro.config.mjs': "import starlight from '@astrojs/starlight';\nexport default { site: 'https://x.test', integrations: [starlight({ title: 'x' })] };\n",
  });
  assert.deepEqual(read(starlight, 'sitemap').sources, [{ kind: 'integration', file: 'astro.config.mjs', name: '@astrojs/starlight' }]);
  const emdash = seoProject({ 'astro.config.mjs': "import emdash from 'emdash/astro';\nexport default { integrations: [emdash({})] };\n" });
  assert.equal(read(emdash, 'robots').sources[0]?.kind, 'emdash');
});

test('the code view saves a file that still reads as what it is, and undoes', async () => {
  const root = seoProject({ 'src/pages/robots.txt.ts': 'export const GET = () => new Response("a");\n' });
  const editor = service();
  const opened = editor.readSource(root, { target: 'robots', file: 'src/pages/robots.txt.ts' }, CODE);
  assert.ok(opened.ok);
  const save = (text: string, revision = opened.value.revision) =>
    editor.saveSource(root, { target: 'robots', file: 'src/pages/robots.txt.ts', revision, text }, CODE);
  assert.equal(code(await save('export const GET = (')), 'invalid');
  const saved = value(await save('export const GET = () => new Response("b");\n'));
  assert.equal(code(await save('x')), 'changed');
  value(await editor.revert(root, { token: saved.undo ?? '', direction: 'undo' }, CODE));
  assert.ok(projectContents(root)['src/pages/robots.txt.ts']?.includes('"a"'));
});

test('a host that cannot save the config refuses it and offers no config setup', async () => {
  const root = seoProject({ ...PAGES, 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': CONFIG });
  const editor = service({ canSave: (file) => file.startsWith('src/') || file.startsWith('public/') });
  const state = editor.read(root, { target: 'sitemap', file: undefined });
  assert.deepEqual(state.setups, []);
  assert.deepEqual(state.codeFiles, [{ file: 'astro.config.mjs', writable: false }]);
  assert.equal(
    code(
      await editor.change(
        root,
        { target: 'sitemap', revision: state.revision, file: undefined, dryRun: false, edit: { op: 'option', name: 'priority', value: 1 } },
        CODE,
      ),
    ),
    'config-desktop',
  );
});

test('a link in the project is never followed', async () => {
  const outside = seoProject({ 'secret.txt': 'secret\n' });
  const root = seoProject({});
  fs.mkdirSync(path.join(root, 'public'));
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'public/robots.txt'));
  const state = read(root, 'robots');
  assert.notEqual(state.view.kind, 'file');
  const editor = service();
  await editor.setUp(
    root,
    { target: 'robots', setup: 'robots-file', revision: editor.read(root, { target: 'robots', file: undefined }).revision, site: undefined },
    CODE,
  );
  assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'secret\n');
});

// Owner request 2026-12-02: robots.txt's Sitemap section finds the site's own sitemap from each source, makes its
// full address from `site`, says when `site` is missing, and says when there is none.
test("robots.txt finds the site's sitemap from each source, with its address only when the site has one", () => {
  const integration = read(seoProject({ 'package.json': SITEMAP_MANIFEST, 'astro.config.mjs': CONFIG, ...PAGES }), 'robots');
  assert.ok(integration.target === 'robots');
  assert.deepEqual(integration.sitemap, {
    kind: 'found',
    origin: 'integration',
    files: ['sitemap-index.xml'],
    addresses: ['https://example.com/sitemap-index.xml'],
  });
  const site = "export default { site: 'https://x.test' };\n";
  const file = read(
    seoProject({ 'astro.config.mjs': site, 'public/sitemap.xml': '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n' }),
    'robots',
  );
  assert.ok(file.target === 'robots');
  assert.deepEqual(file.sitemap, { kind: 'found', origin: 'file', files: ['sitemap.xml'], addresses: ['https://x.test/sitemap.xml'] });
  const endpoint = read(
    seoProject({ 'astro.config.mjs': site, 'src/pages/sitemap.xml.ts': 'export const GET = () => new Response("<urlset/>");\n' }),
    'robots',
  );
  assert.ok(endpoint.target === 'robots');
  assert.deepEqual(endpoint.sitemap, { kind: 'found', origin: 'endpoint', files: ['sitemap.xml'], addresses: ['https://x.test/sitemap.xml'] });
  // No `site`: the sitemap is found, but no address can be made from it, so none is offered.
  const noSite = read(seoProject({ 'public/sitemap.xml': '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n' }), 'robots');
  assert.ok(noSite.target === 'robots');
  assert.deepEqual(noSite.sitemap, { kind: 'found', origin: 'file', files: ['sitemap.xml'], addresses: [] });
  const none = read(seoProject({ ...PAGES }), 'robots');
  assert.ok(none.target === 'robots');
  assert.deepEqual(none.sitemap, { kind: 'none' });
});

test('the detected sitemap passes the boundary parser, and a bad one is refused', () => {
  const good = { kind: 'found', origin: 'file', files: ['sitemap.xml'], addresses: ['https://x.test/sitemap.xml'] };
  assert.deepEqual(parseSitemapDetection(good), good);
  assert.deepEqual(parseSitemapDetection({ kind: 'none' }), { kind: 'none' });
  assert.deepEqual(parseSitemapDetection({ ...good, addresses: [] }), { ...good, addresses: [] });
  const many = { ...good, files: Array.from({ length: 40 }, (_, index) => `sitemap-${index}.xml`), addresses: [] };
  assert.deepEqual(parseSitemapDetection(many), many, 'every sitemap the site serves is listed');
  for (const bad of [
    { ...good, addresses: ['ftp://x.test/sitemap.xml'] },
    { ...good, addresses: ['javascript:alert(1)'] },
    { ...good, addresses: [`https://x.test/${'a'.repeat(2 * 1024 * 1024)}`] },
    { ...good, files: [] },
    { ...good, files: ['a.xml', 'b.xml'] },
    { ...good, origin: 'somewhere' },
    { kind: 'maybe' },
    'found',
  ]) {
    assert.throws(() => parseSitemapDetection(bad), Error, JSON.stringify(bad).slice(0, 80));
  }
});

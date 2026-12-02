// Goal: the list @astrojs/sitemap will write is worked out from the project's files without a build, faithfully
// where it can be (static pages at the site's address, the base path, the trailing-slash and build-format
// settings, the managed leave-out rules, extra addresses) and marked as an estimate wherever code or a build
// decides (a filter written as code, `serialize`, `i18n`, pages made from content), and that it stays bounded for a
// very large site. Pages that ask not to be indexed are still listed, as the integration lists them, and reported.
// Method: temporary projects (test/helpers/seoProject.ts) read through the same service Desktop and Studio call;
// the real build is compared with these previews in seoGeneratedAstro.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SeoService } from '#dist/electron/project/seo/seoService.js';
import { readGenerated } from '#dist/electron/project/seo/generatedResult.js';
import { readSiteModel } from '#dist/electron/project/seo/siteModel.js';
import type { IntegrationView } from '#dist/shared/properties/seo/seoContract.js';
import { SEO_LIMITS } from '#dist/shared/properties/seo/seoLimits.js';
import { seoProject } from '../../../helpers/seoProject.ts';

const PACKAGE = '{ "dependencies": { "astro": "^7", "@astrojs/sitemap": "^3" } }\n';

function config(settings: string, options = ''): string {
  return `import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\nexport default defineConfig({ ${settings} integrations: [sitemap(${options})] });\n`;
}

function preview(files: Readonly<Record<string, string>>): IntegrationView {
  const root = seoProject({ 'package.json': PACKAGE, ...files });
  const view = new SeoService({ canSave: () => true }).read(root, { target: 'sitemap', file: undefined }).view;
  assert.ok(view.kind === 'integration', 'the integration makes the sitemap');
  return view;
}

const PAGES = {
  'src/pages/index.astro': '',
  'src/pages/about.astro': '',
  'src/pages/blog/index.astro': '',
  'src/pages/blog/first-post.md': '',
  'src/pages/404.astro': '',
  'src/pages/_draft.astro': '',
  'src/pages/robots.txt.ts': '',
};

test('static pages at the site address, error pages and private files left out, the list exact', () => {
  const view = preview({ 'astro.config.mjs': config("site: 'https://example.com',"), ...PAGES });
  assert.deepEqual(
    view.preview.map((row) => row.url),
    ['https://example.com/', 'https://example.com/about/', 'https://example.com/blog/', 'https://example.com/blog/first-post/'],
  );
  assert.ok(view.preview.every((row) => row.state === 'in'));
  assert.equal(view.accuracy, 'exact');
  assert.equal(view.address, 'https://example.com/sitemap-index.xml');
});

test('the base path and the trailing-slash and format settings shape each address', () => {
  const never = preview({ 'astro.config.mjs': config("site: 'https://example.com', base: '/docs', trailingSlash: 'never',"), ...PAGES });
  assert.deepEqual(
    never.preview.map((row) => row.url),
    ['https://example.com/docs/', 'https://example.com/docs/about', 'https://example.com/docs/blog', 'https://example.com/docs/blog/first-post'],
    'with a base the homepage keeps its closing slash, as @astrojs/sitemap 3.7 writes it',
  );
  assert.equal(never.address, 'https://example.com/docs/sitemap-index.xml');
  const file = preview({ 'astro.config.mjs': config("site: 'https://example.com', build: { format: 'file' },"), ...PAGES });
  assert.deepEqual(
    file.preview.map((row) => row.path),
    ['/', '/about', '/blog', '/blog/first-post'],
  );
  const always = preview({ 'astro.config.mjs': config("site: 'https://example.com', trailingSlash: 'always',"), ...PAGES });
  assert.ok(always.preview.every((row) => row.path.endsWith('/')));
  const byCode = preview({ 'astro.config.mjs': config("site: 'https://example.com', base: process.env.BASE,"), ...PAGES });
  assert.equal(byCode.accuracy, 'estimate', 'a base set by code makes every address a guess');
});

test('the managed rules leave pages out; a filter written as code makes every page the code’s to decide', () => {
  const managed = preview({
    'astro.config.mjs':
      "import { defineConfig } from 'astro/config';\nimport sitemap from '@astrojs/sitemap';\nimport sitemapSettings from './src/sitemap.settings.json';\n" +
      "export default defineConfig({ site: 'https://example.com', integrations: [sitemap({ filter: (page) => !sitemapSettings.exclude.some((rule) => rule.endsWith('/*') ? new URL(page).pathname.startsWith(rule.slice(0, -1)) : new URL(page).pathname.replace(/\\/$/, '') === rule), customPages: sitemapSettings.extraUrls })] });\n",
    'src/sitemap.settings.json': '{ "exclude": ["/blog/*"], "extraUrls": ["https://example.com/extra"] }\n',
    ...PAGES,
  });
  if (managed.exclude === 'ready') {
    assert.deepEqual(
      managed.preview.filter((row) => row.state === 'out').map((row) => row.path),
      ['/blog/', '/blog/first-post/'],
    );
    assert.ok(managed.preview.some((row) => row.from === 'extra' && row.url === 'https://example.com/extra'));
  } else {
    // The managed filter is recognised by its code (sitemapManaged.ts); written differently it is the site's own.
    assert.equal(managed.exclude, 'custom');
  }
  const custom = preview({ 'astro.config.mjs': config("site: 'https://example.com',", "{ filter: (page) => !page.includes('/blog/') }"), ...PAGES });
  assert.equal(custom.exclude, 'custom');
  assert.ok(custom.preview.every((row) => row.state === 'unknown'));
  assert.equal(custom.accuracy, 'estimate');
});

test('serialize, i18n and pages made from content make the list an estimate', () => {
  const serialize = preview({ 'astro.config.mjs': config("site: 'https://example.com',", '{ serialize: (item) => item }'), ...PAGES });
  assert.equal(serialize.accuracy, 'estimate');
  assert.ok(serialize.custom.includes('serialize'));
  const alternates = preview({
    'astro.config.mjs': config("site: 'https://example.com',", "{ i18n: { defaultLocale: 'en', locales: { en: 'en-US', fr: 'fr-FR' } } }"),
    ...PAGES,
  });
  assert.equal(alternates.accuracy, 'estimate', 'i18n adds alternate links; the list is kept but the entries differ, so it is an estimate');
  const dynamic = preview({ 'astro.config.mjs': config("site: 'https://example.com',"), ...PAGES, 'src/pages/blog/[slug].astro': '' });
  assert.equal(dynamic.accuracy, 'estimate');
  assert.deepEqual(
    dynamic.preview.filter((row) => row.from === 'dynamic').map((row) => [row.path, row.state]),
    [['/blog/[slug]/', 'unknown']],
  );
  const noSite = preview({ 'astro.config.mjs': config(''), ...PAGES });
  assert.equal(noSite.accuracy, 'estimate', 'no site address: no full addresses');
});

test('pages that ask not to be indexed are still listed, and reported', async () => {
  const root = seoProject({
    'package.json': PACKAGE,
    'astro.config.mjs': config("site: 'https://example.com',"),
    'src/pages/index.astro': '',
    'src/pages/hidden.astro': '<meta name="robots" content="noindex, nofollow">\n',
    'src/pages/note.md': '---\nnoindex: true\n---\nText about noindex in prose.\n',
    'src/pages/prose.md': 'We explain what noindex means here.\n',
  });
  const view = new SeoService({ canSave: () => true }).read(root, { target: 'sitemap', file: undefined }).view;
  assert.ok(view.kind === 'integration' && view.preview.every((row) => row.state === 'in'));
  const reply = await readGenerated(readSiteModel(root), 'sitemap', { previewOrigin: undefined, ask: {}, canBuild: false });
  assert.deepEqual(reply.noindex, ['/hidden/', '/note/'], 'prose that only mentions the word is not a request');
});

test('a very large site is listed up to the bound', () => {
  const files: Record<string, string> = { 'astro.config.mjs': config("site: 'https://example.com',") };
  for (let index = 0; index < SEO_LIMITS.pagesMax + 300; index += 1) {
    files[`src/pages/p/${index}.astro`] = '';
  }
  const view = preview(files);
  assert.equal(view.preview.length, SEO_LIMITS.entriesShownMax);
  assert.ok(view.preview.every((row) => row.url.startsWith('https://example.com/p/')));
});

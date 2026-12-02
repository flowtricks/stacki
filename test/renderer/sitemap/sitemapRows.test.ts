// Goal: the sitemap's page list says, for every row, whether the page is in the sitemap and why, in plain words;
// files that make many pages are grouped under what they are made from with their count, and open onto their
// pages when the running preview or a build knows them; a sitemap made by code is read with the editors' own
// parser, bad files counted and left out; and the editor shows the best result there is, a last build only when
// picked or when nothing else can be shown.
// Method: the pure row builders and the result choice, bundled through the renderer's bundler
// (test/helpers/rendererModule.js), over hand-made views and replies with a stand-in translator that returns the
// key and its parameters, so each assertion names the words the row will use.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type * as RowsModule from '../../../src/features/sitemap/sitemapRows.ts';
import type * as ChoiceModule from '../../../src/ui/seo/generatedChoice.ts';
import type { IntegrationView } from '../../../shared/properties/seo/seoContract.ts';
import type { GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated.ts';

const loadRenderer: unknown = createRequire(import.meta.url)('../../helpers/rendererModule.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
assert.ok(isLoader(loadRenderer));
const isRows = (value: unknown): value is typeof RowsModule => typeof value === 'object' && value !== null && 'previewItems' in value && 'resultItems' in value;
const isChoice = (value: unknown): value is typeof ChoiceModule =>
  typeof value === 'object' && value !== null && 'effectiveChoice' in value && 'originTag' in value;
const rows = loadRenderer('src/features/sitemap/sitemapRows.ts');
const choice = loadRenderer('src/ui/seo/generatedChoice.ts');
assert.ok(isRows(rows));
assert.ok(isChoice(choice));
const { comparedItems, filterItems, listedCount, previewItems, resultItems, sharedState, summaryOf, writtenPath } = rows;
const { effectiveChoice, originTag, rawText, resultOf } = choice;

// The key and its parameters, so a test reads which words a row will show.
const translate = (key: string, params?: Readonly<Record<string, unknown>>): string => (params === undefined ? key : `${key} ${JSON.stringify(params)}`);

const VIEW: IntegrationView = {
  kind: 'integration',
  exclude: 'ready',
  rules: ['/blog/*', '/about'],
  hiding: { file: 'src/sitemap.settings.json', list: undefined, readers: [] },
  extra: 'settings',
  extraUrls: ['https://example.com/extra'],
  changefreq: { kind: 'unset' },
  priority: { kind: 'unset' },
  custom: [],
  address: 'https://example.com/sitemap-index.xml',
  accuracy: 'estimate',
  preview: [
    { url: 'https://example.com/', path: '/', state: 'in', from: 'page' },
    { url: 'https://example.com/about/', path: '/about/', state: 'out', from: 'page' },
    { url: 'https://example.com/blog/a/', path: '/blog/a/', state: 'out', from: 'page' },
    { url: 'https://example.com/private/', path: '/private/', state: 'in', from: 'page' },
    { url: 'https://example.com/locations/[clinic]/', path: '/locations/[clinic]/', state: 'unknown', from: 'dynamic' },
    { url: 'https://example.com/vets/[slug]/', path: '/vets/[slug]/', state: 'unknown', from: 'dynamic' },
    { url: 'https://example.com/extra', path: '/extra', state: 'in', from: 'extra' },
  ],
};

test('each row says where the page stands and why', () => {
  const items = previewItems(translate, {
    view: VIEW,
    site: 'https://example.com',
    routes: [
      {
        file: 'src/pages/locations/[clinic].astro',
        path: '/locations/[clinic]/',
        collection: 'locations',
        paths: ['/locations/north/', '/locations/south/'],
        total: 2,
      },
      { file: 'src/pages/vets/[slug].astro', path: '/vets/[slug]/', collection: undefined, paths: undefined, total: undefined },
    ],
    noindex: new Set(['/private/']),
    built: ['https://example.com/vets/ann/', 'https://example.com/vets/bo/', 'https://example.com/other/'],
  });
  const by = new Map(items.map((item) => [item.path, item]));
  assert.equal(by.get('/')?.why, 'seo.sitemap.why.chosen');
  assert.equal(by.get('/about')?.why, 'seo.sitemap.why.leftOut');
  assert.equal(by.get('/blog/a')?.why, 'seo.sitemap.why.folder', 'left out with its folder');
  assert.equal(by.get('/private')?.why, 'seo.sitemap.why.noindex', 'listed, though it asks not to be indexed');
  assert.equal(by.get('/extra')?.origin, 'extra', 'an address added by hand is a row of its own, drawn with the link icon');
  assert.equal(by.get('/private')?.noindex, true);
  const locations = by.get('/locations/[clinic]');
  assert.equal(locations?.kind, 'dynamic');
  assert.equal(locations?.route?.label, 'seo.sitemap.fromContent {"name":"Locations"}');
  assert.ok(
    locations?.route?.pages.every((page) => page.fromRoute === true),
    'the pages of a collection know they are made from content',
  );
  assert.equal(locations?.route?.total, 2);
  assert.deepEqual(
    locations?.route?.pages.map((page) => [page.url, page.listed]),
    [
      ['https://example.com/locations/north/', 'in'],
      ['https://example.com/locations/south/', 'in'],
    ],
  );
  const vets = by.get('/vets/[slug]');
  assert.equal(vets?.route?.label, 'seo.sitemap.madeFromFile');
  assert.deepEqual(
    vets?.route?.pages.map((page) => page.path),
    ['/vets/ann', '/vets/bo'],
    'found in the build, the other address left alone',
  );
  assert.equal(vets?.route?.total, 2);
  assert.equal(listedCount(items), 2 + 2 + 2 + 1, 'home, private, the known pages of both routes, and the address added by hand');
  assert.deepEqual(
    filterItems(items, 'out').map((item) => item.path),
    ['/about', '/blog/a'],
  );
  assert.deepEqual(
    filterItems(items, 'content').map((item) => item.path),
    ['/locations/[clinic]', '/vets/[slug]'],
  );
  assert.deepEqual(
    filterItems(items, 'extra').map((item) => item.path),
    ['/extra'],
  );
  assert.deepEqual(filterItems(items, 'server'), [], 'nothing is built on each visit without the scan saying so');
  assert.deepEqual(summaryOf(items), { all: 4 + 2 + 2 + 1, content: 4, server: 0, out: 2, extra: 1 });
  assert.deepEqual(summaryOf([]), { all: 0, content: 0, server: 0, out: 0, extra: 0 });
});

test('a filter written as code makes every row the code’s to decide', () => {
  const items = previewItems(translate, {
    view: { ...VIEW, exclude: 'custom', rules: [], preview: VIEW.preview.map((row) => ({ ...row, state: 'unknown' as const })) },
    site: 'https://example.com',
    routes: [{ file: 'src/pages/locations/[clinic].astro', path: '/locations/[clinic]/', collection: 'locations', paths: ['/locations/north/'], total: 1 }],
    noindex: new Set(),
    built: [],
  });
  assert.ok(items.filter((item) => item.kind === 'page' && item.origin !== 'extra').every((item) => item.why === 'seo.sitemap.why.code'));
  assert.equal(items.find((item) => item.kind === 'dynamic' && item.route?.total === 1)?.route?.pages[0]?.listed, 'unknown');
  const every = previewItems(translate, { view: { ...VIEW, exclude: 'connectable', rules: [] }, site: undefined, routes: [], noindex: new Set(), built: [] });
  assert.equal(every[0]?.why, 'seo.sitemap.why.every');
  assert.equal(every.find((item) => item.kind === 'dynamic')?.route?.total, undefined, 'unknown until the preview or a build says');
});

function result(files: GeneratedResult['files'], origin: GeneratedResult['origin'] = 'served'): GeneratedResult {
  return { origin, accuracy: 'exact', files, filesSkipped: 0, madeAtMs: origin === 'last-build' ? Date.now() - 3_600_000 : undefined };
}

test('a sitemap made by code is read with the sitemap parser; a file that is not one is counted and left out', () => {
  const read = resultItems(
    result([
      {
        path: '/sitemap-index.xml',
        text: '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://e.com/s-0.xml</loc></sitemap></sitemapindex>',
      },
      {
        path: '/s-0.xml',
        text: '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://e.com/a/</loc><lastmod>2026-01-02</lastmod><priority>0.8</priority></url><url><loc>https://e.com/b/</loc></url></urlset>',
      },
      { path: '/s-1.xml', text: '<html><body>Error</body></html>' },
      { path: '/s-2.xml', text: '<urlset><url><loc>https://e.com/c' },
    ]),
  );
  assert.deepEqual(
    read.items.map((item) => [item.path, item.hints]),
    [
      ['/a', '2026-01-02 · 0.8'],
      ['/b', undefined],
    ],
  );
  assert.equal(read.total, 2);
  assert.equal(read.unreadable, 2);
});

const REPLY: GeneratedReply = {
  result: undefined,
  problem: undefined,
  lastBuild: undefined,
  served: true,
  running: true,
  buildable: true,
  routes: [],
  noindex: [],
};

test('the best there is is shown; a last build only when picked or when nothing else can be', () => {
  const served = result([{ path: '/robots.txt', text: 'a' }]);
  const last = result([{ path: '/robots.txt', text: 'b' }], 'last-build');
  assert.equal(effectiveChoice({ ...REPLY, result: served, lastBuild: last }, { preview: false }, undefined), 'result');
  assert.equal(effectiveChoice({ ...REPLY, result: served, lastBuild: last }, { preview: false }, 'last-build'), 'last-build');
  assert.equal(effectiveChoice({ ...REPLY, lastBuild: last }, { preview: false }, undefined), 'last-build', 'nothing else: the last build, with its age');
  assert.equal(effectiveChoice({ ...REPLY, lastBuild: last }, { preview: true }, undefined), 'preview', 'the editor’s own list comes before an old build');
  assert.equal(effectiveChoice({ ...REPLY, result: served }, { preview: true }, 'last-build'), 'result', 'a pick that is gone falls back');
  assert.equal(effectiveChoice(REPLY, { preview: false }, undefined), undefined);
  assert.equal(resultOf({ ...REPLY, result: served }, 'preview'), undefined);
  const format = { formatRelativeTime: () => '1 hour ago' };
  const now = Date.now();
  assert.equal(originTag(translate, format, last, 'sitemap', now).label, 'seo.generated.lastBuildAge {"age":"1 hour ago"}');
  assert.equal(originTag(translate, format, served, 'robots', now).label, 'seo.generated.live');
  assert.equal(originTag(translate, format, { ...served, origin: 'preview' }, 'sitemap', now).tip, 'seo.generated.previewHelp');
  assert.equal(originTag(translate, format, { ...served, accuracy: 'approximate' }, 'sitemap', now).tone, 'warn');
  assert.equal(originTag(translate, format, { ...served, accuracy: 'approximate' }, 'sitemap', now).kind, 'approximate');
  assert.equal(rawText(served), 'a');
  assert.equal(
    rawText(
      result([
        { path: '/a.xml', text: 'x' },
        { path: '/b.xml', text: 'y' },
      ]),
    ),
    '<!-- /a.xml -->\nx\n\n<!-- /b.xml -->\ny',
  );
});

test('what holds for every page is said once; one page that differs brings back the marks', () => {
  const unknown = (path: string) => ({ path, url: `https://e.com${path}`, listed: 'unknown' as const, kind: 'page' as const });
  assert.equal(sharedState([unknown('/'), unknown('/a')]), 'unknown');
  assert.equal(sharedState([unknown('/'), { ...unknown('/a'), listed: 'in' as const }]), undefined);
  assert.equal(sharedState([]), undefined, 'an empty list says nothing');
});

test('a result is held against the project: an address no page makes, and a page the result does not list', () => {
  const read = resultItems(
    result(
      [
        {
          path: '/sitemap.xml',
          text: '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://e.com/</loc></url><url><loc>https://e.com/vets/ann/</loc></url><url><loc>https://e.com/old/</loc></url></urlset>',
        },
      ],
      'built',
    ),
  );
  const pages = [
    { path: '/', file: 'src/pages/index.astro', kind: 'page' as const },
    { path: '/about/', file: 'src/pages/about.astro', kind: 'page' as const },
    { path: '/404/', file: 'src/pages/404.astro', kind: 'page' as const },
    { path: '/vets/[slug]/', file: 'src/pages/vets/[slug].astro', kind: 'dynamic' as const },
  ];
  const compared = comparedItems(translate, { items: read.items, pages, site: 'https://e.com' });
  const by = new Map(compared.map((item) => [item.path, item]));
  assert.equal(by.get('/')?.compared, undefined);
  assert.equal(by.get('/vets/ann')?.compared, undefined, 'a page made from content matches its file');
  assert.equal(by.get('/vets/ann')?.fromRoute, true);
  assert.equal(by.get('/old')?.compared, 'result-only');
  assert.equal(by.get('/old')?.why, 'seo.sitemap.why.resultOnly');
  assert.equal(by.get('/about')?.compared, 'pages-only');
  assert.equal(by.get('/about')?.listed, 'out');
  assert.equal(by.get('/404'), undefined, 'error pages are never expected in a sitemap');
  assert.deepEqual(comparedItems(translate, { items: read.items, pages: [], site: undefined }), read.items, 'without pages nothing is compared');
  assert.deepEqual(comparedItems(translate, { items: [], pages, site: undefined }), [], 'an empty result stays empty');
  assert.equal(writtenPath('https://e.com/vets/ann/'), '/vets/ann/', 'the address as the file writes it keeps its slash');
  assert.equal(writtenPath('/about'), '/about');
});

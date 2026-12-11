// Goal: the sitemap's redesigned list and header decide the right thing from plain data. The build button moves
// through its states (before a build, building, built, out of date, a failed build back to where it was); a build
// made here is kept over later reads and stamped; each row leads with the icon of its kind (page, homepage,
// content, address added by hand; a kind the list does not know draws as a page), is named as the Pages panel names
// it (falling back to its path when the panel does not know it), and is marked as built on each visit from the
// scan; a search keeps the tree and cuts the text where it matched; and the built result's pill says how old it is.
// Method: the pure helpers, bundled through the renderer's bundler (test/helpers/rendererModule.js), over hand-made
// items, scans and replies, with a stand-in translator that returns the key and its parameters, so each assertion
// names the words a screen would use. Invalid inputs (an empty path, a search that is not trimmed) must throw.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type * as BuildStepModule from '../../../src/ui/seo/buildStep.ts';
import type * as GeneratedModule from '../../../src/ui/seo/useGenerated.ts';
import type * as ChoiceModule from '../../../src/ui/seo/generatedChoice.ts';
import type * as FactsModule from '../../../src/features/sitemap/sitemapFacts.ts';
import type * as SearchModule from '../../../src/features/sitemap/sitemapSearch.ts';
import type * as TreeModule from '../../../src/features/sitemap/sitemapTree.ts';
import type { GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated.ts';
import type { ScanPage } from '../../../shared/properties/projectScan.ts';
import type { PageItem } from '../../../src/features/sitemap/sitemapTree.ts';

const loadRenderer: unknown = createRequire(import.meta.url)('../../helpers/rendererModule.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
assert.ok(isLoader(loadRenderer));
const has =
  <T>(name: string) =>
  (value: unknown): value is T =>
    typeof value === 'object' && value !== null && name in value;
const buildModule = loadRenderer('src/ui/seo/buildStep.ts');
const generatedModule = loadRenderer('src/ui/seo/useGenerated.ts');
const choiceModule = loadRenderer('src/ui/seo/generatedChoice.ts');
const factsModule = loadRenderer('src/features/sitemap/sitemapFacts.ts');
const searchModule = loadRenderer('src/features/sitemap/sitemapSearch.ts');
const treeModule = loadRenderer('src/features/sitemap/sitemapTree.ts');
assert.ok(has<typeof BuildStepModule>('buildStep')(buildModule));
assert.ok(has<typeof GeneratedModule>('withKeptBuild')(generatedModule));
assert.ok(has<typeof ChoiceModule>('originTag')(choiceModule));
assert.ok(has<typeof FactsModule>('pageFacts')(factsModule));
assert.ok(has<typeof SearchModule>('markedParts')(searchModule));
assert.ok(has<typeof TreeModule>('visibleRows')(treeModule));
const { buildStep } = buildModule;
const { withKeptBuild, stampedBuild } = generatedModule;
const { originTag } = choiceModule;
const { pageFacts, rowIcon, rowTitle, withFacts, factOf } = factsModule;
const { markedParts, splitPath } = searchModule;
const { treeRows, visibleRows } = treeModule;

const translate = (key: string, params?: Readonly<Record<string, unknown>>): string => (params === undefined ? key : `${key} ${JSON.stringify(params)}`);

test('the build button: before, during and after a build, and out of date', () => {
  assert.equal(buildStep({ buildable: false, building: false, built: undefined, needed: 'estimate' }), undefined, 'no build where none can be made');
  assert.deepEqual(buildStep({ buildable: true, building: false, built: undefined, needed: 'estimate' }), { kind: 'build', emphasis: 'primary' });
  assert.deepEqual(buildStep({ buildable: true, building: false, built: undefined, needed: 'nothing' }), { kind: 'build', emphasis: 'primary' });
  assert.deepEqual(buildStep({ buildable: true, building: false, built: undefined, needed: 'exact' }), { kind: 'build', emphasis: 'plain' });
  assert.deepEqual(buildStep({ buildable: true, building: true, built: undefined, needed: 'estimate' }), { kind: 'building', emphasis: 'primary' });
  assert.deepEqual(buildStep({ buildable: true, building: true, built: 'current', needed: 'exact' }), { kind: 'building', emphasis: 'plain' });
  assert.deepEqual(buildStep({ buildable: true, building: false, built: 'current', needed: 'exact' }), { kind: 'rebuild', emphasis: 'plain' });
  assert.deepEqual(
    buildStep({ buildable: true, building: false, built: 'stale', needed: 'exact' }),
    { kind: 'rebuild', emphasis: 'primary' },
    'out of date: rebuilding is next',
  );
  // A failed build lands no result, so the step goes back to where it stood before.
  assert.deepEqual(buildStep({ buildable: true, building: false, built: undefined, needed: 'estimate' }), { kind: 'build', emphasis: 'primary' });
  assert.throws(() => buildStep({ buildable: false, building: true, built: undefined, needed: 'exact' }), /Assertion failed/);
});

const REPLY: GeneratedReply = {
  result: undefined,
  problem: undefined,
  lastBuild: undefined,
  served: false,
  running: true,
  buildable: true,
  routes: [],
  noindex: [],
};
const built: GeneratedResult = {
  origin: 'built',
  accuracy: 'exact',
  files: [{ path: '/sitemap-0.xml', text: '<urlset/>' }],
  filesSkipped: 0,
  madeAtMs: undefined,
};

test('a build made here stays over later reads until the live answer comes, stamped with when it landed', () => {
  assert.equal(withKeptBuild(REPLY, undefined), REPLY);
  assert.equal(withKeptBuild(REPLY, built).result, built, 'a read that knows only the preview keeps the build');
  const served: GeneratedResult = { ...built, origin: 'served' };
  assert.equal(withKeptBuild({ ...REPLY, result: served }, built).result, served, 'the live answer wins');
  assert.throws(() => withKeptBuild(REPLY, served), /Only a build made here is kept/);
  assert.equal(stampedBuild(built, 1000).madeAtMs, 1000);
  assert.equal(stampedBuild({ ...built, madeAtMs: 5 }, 1000).madeAtMs, 5, 'the host’s own time is kept');
});

test('the pill names a build with its age, just now for the first minute', () => {
  const format = { formatRelativeTime: (value: number | Date, now: number | Date) => `${String(Number(now) - Number(value))} ms ago` };
  const now = 10 * 60_000;
  assert.equal(originTag(translate, format, { ...built, madeAtMs: now - 30_000 }, 'sitemap', now).label, 'seo.generated.builtJustNow');
  assert.equal(originTag(translate, format, { ...built, madeAtMs: now - 120_000 }, 'sitemap', now).label, 'seo.generated.builtAge {"age":"120000 ms ago"}');
  assert.equal(originTag(translate, format, { ...built, madeAtMs: now - 120_000 }, 'sitemap', now).kind, 'built');
  // A rebuild stamps a new time, so the age starts again.
  assert.equal(originTag(translate, format, stampedBuild(built, now), 'sitemap', now).label, 'seo.generated.builtJustNow');
  assert.throws(() => originTag(translate, format, built, 'sitemap', Number.NaN), /now is a time/);
});

const scan = (name: string, extra: { readonly title?: string; readonly rendering?: ScanPage['rendering'] } = {}): ScanPage => ({
  path: `/project/src/pages/${name}`,
  name,
  route: '',
  ...extra,
});

test('each row leads with its kind’s icon and is named as the Pages panel names it', () => {
  const pages = [
    { path: '/', file: 'src/pages/index.astro', kind: 'page' as const },
    { path: '/book/', file: 'src/pages/book.astro', kind: 'page' as const },
    { path: '/about/', file: 'src/pages/about.astro', kind: 'page' as const },
    { path: '/live/', file: 'src/pages/live.astro', kind: 'page' as const },
    { path: '/vets/[slug]/', file: 'src/pages/vets/[slug].astro', kind: 'dynamic' as const },
    { path: '/elsewhere/', file: 'other/elsewhere.astro', kind: 'page' as const },
  ];
  const facts = pageFacts(translate, {
    pages,
    scan: [
      scan('index.astro'),
      scan('book.astro', { title: 'Book a visit' }),
      scan('about.astro'),
      scan('live.astro', { rendering: 'server' }),
      scan('vets/[slug].astro', { rendering: 'server' }),
    ],
  });
  const item = (
    path: string,
    extra: Pick<PageItem, 'kind' | 'fromRoute' | 'origin' | 'route'> | Pick<PageItem, 'fromRoute'> | Pick<PageItem, 'origin'> | Record<never, never> = {},
  ): PageItem => ({ path, url: `https://e.com${path}`, listed: 'in', kind: 'page', ...extra });
  assert.equal(rowIcon(item('/')), 'home');
  assert.equal(rowIcon(item('/book')), 'page');
  assert.equal(rowIcon(item('/vets/[slug]', { kind: 'dynamic' })), 'content');
  assert.equal(rowIcon(item('/vets/ann', { fromRoute: true })), 'content');
  assert.equal(rowIcon(item('/extra', { origin: 'extra' })), 'link');
  assert.equal(rowIcon(item('/whatever')), 'page', 'a page the list knows nothing of draws as a page');
  assert.equal(rowTitle(facts, item('/')), 'ui.page.home');
  assert.equal(rowTitle(facts, item('/book')), 'Book a visit', 'the title the Pages panel shows');
  assert.equal(rowTitle(facts, item('/about')), 'about', 'no title: the file’s name, as the Pages panel does');
  assert.equal(rowTitle(facts, item('/elsewhere')), undefined, 'a page the scan does not know keeps its path');
  assert.equal(rowTitle(facts, item('/vets/ann', { fromRoute: true })), undefined, 'one page of many made from content has no title of its own');
  const joined = withFacts(
    [
      item('/live'),
      item('/book'),
      item('/vets/[slug]', { kind: 'dynamic', route: { label: 'Vets', total: 1, pages: [item('/vets/ann', { fromRoute: true })] } }),
    ],
    facts,
  );
  assert.deepEqual(
    joined.map((each) => each.server),
    [true, false, true],
  );
  assert.equal(joined[2]?.route?.pages[0]?.server, true, 'a page made from content is built as its file is');
  assert.equal(factOf(facts, item('/vets/bo'))?.server, true);
  assert.deepEqual(withFacts([item('/live')], pageFacts(translate, { pages, scan: [] })), [item('/live')], 'no scan: the rows as they are');
});

test('a search keeps the tree and cuts each name where it matched', () => {
  const page = (path: string): PageItem => ({ path, url: `https://e.com${path}`, listed: 'in', kind: 'page' });
  const rows = treeRows([page('/'), page('/locations'), page('/locations/north-end'), page('/locations/riverside'), page('/services/dental')], '/');
  const found = visibleRows(rows, new Set(['/locations']), 'north');
  assert.deepEqual(
    found.map((row) => `${row.kind}:${row.path}`),
    ['folder:/locations', 'page:/locations/north-end'],
    'the folder that holds the match stays, opened, though it was closed',
  );
  assert.deepEqual(visibleRows(rows, new Set(), 'nothing-like-it'), []);
  assert.deepEqual(markedParts('/locations/north-end', 'NORTH'), [
    { text: '/locations/', match: false },
    { text: 'north', match: true },
    { text: '-end', match: false },
  ]);
  assert.deepEqual(markedParts('abc', ''), [{ text: 'abc', match: false }]);
  assert.equal(markedParts('a'.repeat(100), 'a').filter((part) => part.match).length, 100, 'every match is marked');
  assert.deepEqual(splitPath('/'), { parent: '', last: '/' });
  assert.deepEqual(splitPath('/about'), { parent: '/', last: 'about' });
  assert.deepEqual(splitPath('/locations/north-end/'), { parent: '/locations/', last: 'north-end/' });
  assert.throws(() => splitPath(''), /never empty/);
});

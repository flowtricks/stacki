// Goal: the Sitemap screen's hide and show choices mean the right change for each way a site hides pages, and say
// why where none can be made: one rule for a folder or a content group, a page inside a hidden folder refused with
// its reason, a list of single pages never written as many entries, the site's own code never changed. The list
// and its counts answer a click at once. A folder's own page is the folder row, never a child repeating it. An
// address typed into "Other addresses" is parsed once: a path or a full address on the site's origin, bounded, and
// not already listed.
// Method: the pure modules (sitemapHiding.ts, sitemapTree.ts, sitemapAddress.ts, sitemapRows.ts, the View file
// result choice), bundled through the renderer's bundler (test/helpers/rendererModule.js), over hand-made pages and
// views; valid inputs, each refusal, and valid data as it becomes invalid.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type * as HidingModule from '../../../src/features/sitemap/sitemapHiding.ts';
import type * as TreeModule from '../../../src/features/sitemap/sitemapTree.ts';
import type * as AddressModule from '../../../src/features/sitemap/sitemapAddress.ts';
import type * as RowsModule from '../../../src/features/sitemap/sitemapRows.ts';
import type { PageItem } from '../../../src/features/sitemap/sitemapTree.ts';
import type { IntegrationView } from '../../../shared/properties/seo/seoContract.ts';

const loadRenderer: unknown = createRequire(import.meta.url)('../../helpers/rendererModule.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
assert.ok(isLoader(loadRenderer));
const has =
  <T>(name: string) =>
  (value: unknown): value is T =>
    typeof value === 'object' && value !== null && name in value;
const hidingModule = loadRenderer('src/features/sitemap/sitemapHiding.ts');
const treeModule = loadRenderer('src/features/sitemap/sitemapTree.ts');
const addressModule = loadRenderer('src/features/sitemap/sitemapAddress.ts');
const rowsModule = loadRenderer('src/features/sitemap/sitemapRows.ts');
assert.ok(has<typeof HidingModule>('hideChoice')(hidingModule));
assert.ok(has<typeof TreeModule>('treeRows')(treeModule));
assert.ok(has<typeof AddressModule>('sitemapAddress')(addressModule));
assert.ok(has<typeof RowsModule>('listedCount')(rowsModule));
const { hideChoice, groupRule, groupFolder, groupHidden, viewAfter, rulesAfter } = hidingModule;
const { treeRows } = treeModule;
const { sitemapAddress } = addressModule;
const { listedCount, leftOutCount, pageTotal, previewItems } = rowsModule;

type PageExtra = { readonly listed?: PageItem['listed']; readonly origin?: PageItem['origin'] };
const page = (path: string, extra: PageExtra = {}): PageItem => ({ path, url: `https://e.com${path}/`, listed: 'in', kind: 'page', ...extra });
const group = (path: string, pages: readonly PageItem[] = []): PageItem => ({
  path,
  url: `https://e.com${path}/`,
  listed: 'unknown',
  kind: 'dynamic',
  route: { label: 'Vets', total: pages.length === 0 ? 3 : pages.length, pages },
});

const HIDING = { file: 'src/sitemap.settings.json', list: undefined, readers: [] };
const VIEW: IntegrationView = {
  kind: 'integration',
  exclude: 'ready',
  rules: ['/blog/*'],
  hiding: HIDING,
  extra: 'settings',
  extraUrls: [],
  changefreq: { kind: 'unset' },
  priority: { kind: 'unset' },
  custom: [],
  address: undefined,
  accuracy: 'exact',
  preview: [
    { url: 'https://e.com/', path: '/', state: 'in', from: 'page' },
    { url: 'https://e.com/about/', path: '/about/', state: 'in', from: 'page' },
    { url: 'https://e.com/blog/', path: '/blog/', state: 'out', from: 'page' },
    { url: 'https://e.com/blog/a/', path: '/blog/a/', state: 'out', from: 'page' },
    { url: 'https://e.com/vets/[vet]/', path: '/vets/[vet]/', state: 'unknown', from: 'dynamic' },
  ],
};
const ITEMS = [page('/'), page('/about'), page('/blog', { listed: 'out' }), page('/blog/a', { listed: 'out' }), group('/vets/[vet]')];
const CODE = { canCode: true };

test('settings rules: a page, a folder and a content group are each one rule', () => {
  const blogRow = treeRows(ITEMS, '/').find((row) => row.kind === 'folder' && row.path === '/blog');
  assert.ok(blogRow !== undefined && blogRow.kind === 'folder');
  assert.deepEqual(hideChoice(VIEW, { kind: 'page', page: page('/about') }, { mode: 'hide', items: ITEMS, ...CODE }), {
    kind: 'change',
    change: { add: ['/about'], remove: [] },
    leaving: [page('/about')],
    review: false,
  });
  const folder = hideChoice(VIEW, { kind: 'folder', row: blogRow }, { mode: 'show', items: ITEMS, ...CODE });
  assert.ok(folder.kind === 'change');
  assert.deepEqual(folder.change, { add: [], remove: ['/blog/*'] });
  const vets = ITEMS[4];
  assert.ok(vets !== undefined);
  const hidden = hideChoice(VIEW, { kind: 'group', item: vets }, { mode: 'hide', items: ITEMS, ...CODE });
  assert.ok(hidden.kind === 'change');
  assert.deepEqual(hidden.change, { add: ['/vets/*'], remove: [] }, 'one pattern, not one rule per page');
  assert.equal(groupHidden(['/vets/*'], vets), true, 'the group then reads as hidden through its pattern');
  assert.equal(groupHidden(['/vets'], vets), false);
});

test('a page inside a hidden folder cannot be shown on its own, and says why', () => {
  const inside = page('/blog/a', { listed: 'out' });
  assert.deepEqual(hideChoice(VIEW, { kind: 'page', page: inside }, { mode: 'show', items: ITEMS, ...CODE }), { kind: 'blocked', reason: 'inside-hidden' });
});

test('a content group shares its folder or sits at the top: refused, never many rules', () => {
  const services = group('/services/[service]');
  assert.deepEqual(groupRule(services, [page('/services'), services]), { blocked: 'group-shared' });
  assert.deepEqual(groupRule(services, [services, page('/about')]), { folder: '/services' });
  assert.deepEqual(groupRule(group('/[slug]'), [group('/[slug]')]), { blocked: 'group-root' });
  assert.equal(groupFolder('/a/[x]/b'), undefined, 'a route whose last part is not the one dynamic part');
  assert.equal(groupFolder('/[lang]/[slug]'), undefined);
  assert.equal(groupFolder('/docs/guides/[slug]'), '/docs/guides');
});

test('a list the site keeps: single pages only, reviewed; its own entries removed exactly', () => {
  const view = { ...VIEW, exclude: 'list' as const, rules: ['/404', '/thanks/', 'private'] };
  assert.deepEqual(hideChoice(view, { kind: 'page', page: page('/about') }, { mode: 'hide', items: ITEMS, ...CODE }), {
    kind: 'change',
    change: { add: ['/about'], remove: [] },
    leaving: [page('/about')],
    review: true,
  });
  const thanks = hideChoice(view, { kind: 'page', page: page('/thanks', { listed: 'out' }) }, { mode: 'show', items: ITEMS, ...CODE });
  assert.ok(thanks.kind === 'change');
  assert.deepEqual(thanks.change.remove, ['/thanks/'], 'the entry as the list writes it');
  assert.deepEqual(hideChoice(view, { kind: 'page', page: page('/private', { listed: 'out' }) }, { mode: 'show', items: ITEMS, ...CODE }), {
    kind: 'blocked',
    reason: 'entry-unwritable',
  });
  const rows = treeRows(ITEMS, '/');
  const folder = rows.find((row) => row.kind === 'folder');
  assert.ok(folder !== undefined && folder.kind === 'folder');
  assert.deepEqual(hideChoice(view, { kind: 'folder', row: folder }, { mode: 'hide', items: ITEMS, ...CODE }), { kind: 'blocked', reason: 'list-pages-only' });
  assert.deepEqual(hideChoice(view, { kind: 'page', page: page('/about') }, { mode: 'hide', items: ITEMS, canCode: false }), {
    kind: 'blocked',
    reason: 'not-allowed',
  });
});

test('code decides: nothing can be hidden; no filter yet: the same rules, reviewed', () => {
  assert.deepEqual(hideChoice({ ...VIEW, exclude: 'custom' }, { kind: 'page', page: page('/about') }, { mode: 'hide', items: ITEMS, ...CODE }), {
    kind: 'blocked',
    reason: 'code',
  });
  const first = hideChoice({ ...VIEW, exclude: 'connectable', rules: [] }, { kind: 'page', page: page('/about') }, { mode: 'hide', items: ITEMS, ...CODE });
  assert.ok(first.kind === 'change' && first.review);
});

test('the list and its counts answer the click before the host does', () => {
  const site = { site: 'https://e.com', routes: [], noindex: new Set<string>(), built: [] };
  const before = previewItems((key) => key, { view: VIEW, ...site });
  const after = viewAfter(VIEW, { add: ['/about'], remove: [] });
  assert.equal(after.preview.find((row) => row.path === '/about/')?.state, 'out');
  const items = previewItems((key) => key, { view: after, ...site });
  assert.equal(listedCount(items), listedCount(before) - 1 - 0, 'one fewer listed');
  assert.equal(leftOutCount(items), leftOutCount(before) + 1);
  const shown = viewAfter(VIEW, { add: [], remove: ['/blog/*'] });
  assert.ok(shown.preview.filter((row) => row.from === 'page').every((row) => row.state === 'in'));
  const hiddenGroup = viewAfter(VIEW, { add: ['/vets/*'], remove: [] });
  const grouped = previewItems((key) => key, { view: hiddenGroup, ...site });
  const vets = grouped.find((item) => item.kind === 'dynamic');
  assert.equal(vets?.listed, 'out', 'a hidden group is hidden as a whole');
  assert.equal(listedCount(grouped), listedCount(before) - 0, 'its unknown pages were never counted as listed');
  assert.deepEqual(rulesAfter(['/a', '/b'], { add: ['/c', '/c'], remove: ['/a'] }), ['/b', '/c']);
  assert.deepEqual(viewAfter({ ...VIEW, exclude: 'custom' }, { add: ['/about'], remove: [] }), { ...VIEW, exclude: 'custom' }, 'code: nothing drawn ahead');
});

test('the tree: a folder own page is the folder row, never a child that repeats it', () => {
  const rows = treeRows(
    [page('/'), page('/services'), page('/services/dental'), group('/services/[service]'), page('/team/ann'), page('/docs/guides'), page('/docs/guides/a')],
    '/',
  );
  assert.deepEqual(
    rows.map((row) => `${row.kind}:${row.path}${row.kind === 'folder' && row.index !== undefined ? ' (page)' : ''}`),
    [
      'page:/',
      'folder:/docs',
      'folder:/docs/guides (page)',
      'page:/docs/guides/a',
      'folder:/services (page)',
      'page:/services/[service]',
      'page:/services/dental',
      'folder:/team',
      'page:/team/ann',
    ],
  );
  const services = rows.find((row) => row.kind === 'folder' && row.path === '/services');
  assert.ok(services?.kind === 'folder');
  assert.equal(services.pages.length, 3, 'its rows still hold its own page');
  assert.equal(pageTotal(services.pages), 5, 'its count: its own page, /services/dental, and the 3 pages the group makes');
  assert.ok(
    rows.every((row) => row.kind !== 'page' || row.path !== '/services'),
    'no /services/services child',
  );
  const extraAtFolder = treeRows([page('/x', { origin: 'extra' }), page('/x/y')], '/');
  assert.deepEqual(
    extraAtFolder.map((row) => `${row.kind}:${row.path}`),
    ['folder:/x', 'page:/x', 'page:/x/y'],
    'an address added by hand stays its own row',
  );
  const based = treeRows([page('/docs'), page('/docs/a')], '/docs');
  assert.deepEqual(
    based.map((row) => row.kind),
    ['page', 'page'],
    'the base is never a folder row',
  );
});

test('an address typed into Other addresses: parsed once, each refusal named', () => {
  const context = { site: 'https://e.com', listed: ['https://e.com/about/', 'https://e.com/extra'] };
  assert.deepEqual(sitemapAddress('/events/spring', context), { ok: true, value: 'https://e.com/events/spring' });
  assert.deepEqual(sitemapAddress('  https://e.com/events  ', context), { ok: true, value: 'https://e.com/events' });
  assert.deepEqual(sitemapAddress('', context), { ok: false, error: 'empty' });
  assert.deepEqual(sitemapAddress('/about', context), { ok: false, error: 'duplicate' }, 'the slash aside, it is listed');
  assert.deepEqual(sitemapAddress('https://e.com/extra/', context), { ok: false, error: 'duplicate' });
  assert.deepEqual(sitemapAddress('https://other.com/x', context), { ok: false, error: 'other-site' });
  assert.deepEqual(sitemapAddress('/x', { site: undefined, listed: [] }), { ok: false, error: 'needs-site' });
  assert.deepEqual(sitemapAddress('https://any.com/x', { site: undefined, listed: [] }), { ok: true, value: 'https://any.com/x' });
  assert.deepEqual(sitemapAddress('//evil.com/x', context), { ok: false, error: 'invalid' });
  assert.deepEqual(sitemapAddress('/a b', context), { ok: false, error: 'invalid' });
  assert.deepEqual(sitemapAddress('/a#b', context), { ok: false, error: 'invalid' });
  assert.deepEqual(sitemapAddress('ftp://e.com/x', context), { ok: false, error: 'invalid' });
  assert.deepEqual(sitemapAddress('/a\nb', context), { ok: false, error: 'invalid' });
  const browserMax = 2 * 1024 * 1024;
  assert.equal(sitemapAddress(`/${'a'.repeat(5_000)}`, context).ok, true, 'a long address is the site’s own');
  assert.deepEqual(sitemapAddress(`/${'a'.repeat(browserMax)}`, context), { ok: false, error: 'too-long' });
  assert.deepEqual(sitemapAddress(`/${'a'.repeat(browserMax - 5)}`, context), { ok: false, error: 'too-long' }, 'too long once it is a full address');
});

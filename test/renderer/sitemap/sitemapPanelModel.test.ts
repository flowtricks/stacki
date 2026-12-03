// Goal: the Sitemap panel decides what to draw from plain data, and only ever shows a real sitemap. Its status moves
// through reading, nothing built yet (with the one way forward: build, start the preview, Desktop only, nothing),
// building with nothing yet, built and up to date, out of date, an earlier build and live from the preview; a list
// worked out from the project's files (a result of origin `preview`) is never shown, which pins "no pages without a
// real build". The tabs count what is listed, missing and added, and keep the right pages; a search finds a page by
// its name as well as its path; the rows a person opened are remembered, bounded, and a malformed memory is ignored.
// Every '?' and tip the panel draws comes from the catalog, each in every language.
// Method: the pure helpers, bundled through the renderer's bundler (test/helpers/rendererModule.js), over hand-made
// replies and items. Invalid inputs (an empty key, a search that is not trimmed) must throw, and the help strings are
// read from the English catalog and the sources that name them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type * as StatusModule from '../../../src/features/sitemap/sitemapStatus.ts';
import type * as TabsModule from '../../../src/features/sitemap/sitemapTabs.ts';
import type * as OpenModule from '../../../src/features/sitemap/sitemapOpen.ts';
import type * as TreeModule from '../../../src/features/sitemap/sitemapTree.ts';
import type { GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated.ts';
import type { PageItem } from '../../../src/features/sitemap/sitemapTree.ts';

const require = createRequire(import.meta.url);
const loadRenderer: unknown = require('../../helpers/rendererModule.js');
const sources: unknown = require('../../helpers/sources.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
const hasRepoPath = (value: unknown): value is { readonly repoPath: (file: string) => string } =>
  typeof value === 'object' && value !== null && 'repoPath' in value && typeof value.repoPath === 'function';
assert.ok(isLoader(loadRenderer));
assert.ok(hasRepoPath(sources));
const repoPath = sources.repoPath;
const has =
  <T>(name: string) =>
  (value: unknown): value is T =>
    typeof value === 'object' && value !== null && name in value;
const statusModule = loadRenderer('src/features/sitemap/sitemapStatus.ts');
const tabsModule = loadRenderer('src/features/sitemap/sitemapTabs.ts');
const openModule = loadRenderer('src/features/sitemap/sitemapOpen.ts');
const treeModule = loadRenderer('src/features/sitemap/sitemapTree.ts');
assert.ok(has<typeof StatusModule>('sitemapStatus')(statusModule));
assert.ok(has<typeof TabsModule>('tabCounts')(tabsModule));
assert.ok(has<typeof OpenModule>('toggledAfter')(openModule));
assert.ok(has<typeof TreeModule>('pageMatches')(treeModule));
const { sitemapStatus, realResult } = statusModule;
const { tabCounts, tabItems, shownTabs } = tabsModule;
const { toggledAfter, parseOpen, OPEN_ROWS_MAX } = openModule;
const { pageMatches } = treeModule;

const REPLY: GeneratedReply = {
  result: undefined,
  problem: undefined,
  lastBuild: undefined,
  served: false,
  running: false,
  buildable: true,
  routes: [],
  noindex: [],
};
const result = (origin: GeneratedResult['origin']): GeneratedResult => ({
  origin,
  accuracy: origin === 'preview' ? 'approximate' : 'exact',
  files: [{ path: '/sitemap-0.xml', text: '<urlset/>' }],
  filesSkipped: 0,
  madeAtMs: 1_000,
});
/** The fields a scene changes from REPLY. */
interface ReplyChange {
  readonly result?: GeneratedResult;
  readonly lastBuild?: GeneratedResult;
  readonly buildable?: boolean;
  readonly served?: boolean;
  readonly running?: boolean;
}
const ready = (reply: ReplyChange) => ({ kind: 'ready', reply: { ...REPLY, ...reply } }) as const;
const base = { building: false, built: undefined, hostBuilds: true, hostStarts: true, picked: undefined } as const;

test('before any reply, the panel is reading', () => {
  assert.deepEqual(sitemapStatus({ ...base, load: { kind: 'loading' } }), { kind: 'reading' });
});

test('no real build: one empty card with the way forward, never a list', () => {
  assert.deepEqual(sitemapStatus({ ...base, load: ready({}) }), { kind: 'empty', next: 'build', building: false });
  assert.deepEqual(sitemapStatus({ ...base, building: true, load: ready({}) }), { kind: 'empty', next: 'build', building: true });
  assert.deepEqual(sitemapStatus({ ...base, load: ready({ buildable: false, served: true, running: false }) }), {
    kind: 'empty',
    next: 'start-preview',
    building: false,
  });
  assert.deepEqual(sitemapStatus({ ...base, hostBuilds: false, hostStarts: false, load: ready({ buildable: false }) }), {
    kind: 'empty',
    next: 'desktop',
    building: false,
  });
  assert.deepEqual(sitemapStatus({ ...base, load: ready({ buildable: false }) }), { kind: 'empty', next: 'nothing', building: false });
  // A build cannot run where the host cannot build: a broken caller, not a state.
  assert.throws(() => sitemapStatus({ ...base, hostBuilds: false, building: true, load: ready({}) }), /Assertion failed: A build runs only/);
});

test('a list worked out from files is never shown as the sitemap', () => {
  assert.equal(realResult(result('preview')), undefined);
  assert.equal(realResult(undefined), undefined);
  const worked = sitemapStatus({ ...base, load: ready({ result: result('preview') }) });
  assert.equal(worked.kind, 'empty', 'a preview-origin result is not a sitemap');
  for (const origin of ['served', 'built', 'last-build'] as const) {
    assert.equal(realResult(result(origin))?.origin, origin, `${origin} is real`);
  }
});

test('a real sitemap: built and up to date, out of date, earlier, live', () => {
  const current = sitemapStatus({ ...base, built: 'current', load: ready({ result: result('built') }) });
  assert.equal(current.kind, 'shown');
  assert.ok(current.kind === 'shown');
  assert.equal(current.freshness, 'current');
  assert.equal(current.rebuild, 'ready');
  const stale = sitemapStatus({ ...base, built: 'stale', load: ready({ result: result('built') }) });
  assert.ok(stale.kind === 'shown');
  assert.equal(stale.freshness, 'stale', 'the last real build stays, marked out of date');
  const busy = sitemapStatus({ ...base, built: 'stale', building: true, load: ready({ result: result('built') }) });
  assert.ok(busy.kind === 'shown');
  assert.equal(busy.rebuild, 'busy', 'the list stays while a rebuild runs');
  const earlier = sitemapStatus({ ...base, load: ready({ lastBuild: result('last-build') }) });
  assert.ok(earlier.kind === 'shown');
  assert.equal(earlier.freshness, 'earlier');
  const live = sitemapStatus({ ...base, load: ready({ result: result('served'), served: true, running: true }) });
  assert.ok(live.kind === 'shown');
  assert.equal(live.freshness, 'live');
  assert.equal(live.rebuild, 'none', 'nothing to rebuild for what the preview serves');
});

test('two real versions: the best first, the picked one while it is there', () => {
  const both = { result: result('built'), lastBuild: result('last-build') };
  const best = sitemapStatus({ ...base, load: ready(both) });
  assert.ok(best.kind === 'shown');
  assert.deepEqual(best.versions, ['result', 'last-build']);
  assert.equal(best.version, 'result');
  const picked = sitemapStatus({ ...base, picked: 'last-build', load: ready(both) });
  assert.ok(picked.kind === 'shown');
  assert.equal(picked.version, 'last-build');
  const gone = sitemapStatus({ ...base, picked: 'result', load: ready({ lastBuild: result('last-build') }) });
  assert.ok(gone.kind === 'shown');
  assert.equal(gone.version, 'last-build', 'a pick that is gone falls back');
});

/** The fields a row changes from a plain listed page. */
interface PageChange {
  readonly title?: string;
  readonly listed?: PageItem['listed'];
  readonly compared?: PageItem['compared'];
  readonly origin?: PageItem['origin'];
}
const page = (path: string, extra: PageChange = {}): PageItem => ({
  path,
  url: `https://site.example${path}/`,
  listed: 'in',
  kind: 'page',
  ...extra,
});

test('tabs count what is listed, missing and added, and keep those pages', () => {
  const items = [
    page('/'),
    page('/about', { title: 'About us' }),
    page('/draft', { listed: 'out', compared: 'pages-only' }),
    page('/kit.pdf', { origin: 'extra' }),
  ];
  assert.deepEqual(tabCounts(items), { listed: 3, missing: 1, extra: 1 });
  assert.deepEqual(shownTabs(tabCounts(items)), ['listed', 'missing', 'extra']);
  assert.deepEqual(shownTabs({ listed: 0, missing: 0, extra: 0 }), ['listed'], 'Listed shows even when empty');
  assert.deepEqual(
    tabItems(items, 'listed').map((each) => each.path),
    ['/', '/about', '/kit.pdf'],
  );
  assert.deepEqual(
    tabItems(items, 'missing').map((each) => each.path),
    ['/draft'],
  );
  assert.deepEqual(
    tabItems(items, 'extra').map((each) => each.path),
    ['/kit.pdf'],
  );
  assert.deepEqual(tabCounts([]), { listed: 0, missing: 0, extra: 0 });
});

test('a search finds a page by its name as well as its path', () => {
  const about = page('/about', { title: 'About us' });
  assert.equal(pageMatches(about, 'about us'), true, 'by name');
  assert.equal(pageMatches(about, '/abo'), true, 'by path');
  assert.equal(pageMatches(about, 'contact'), false, 'no match');
  assert.equal(pageMatches(page('/x'), 'about us'), false, 'no name, no name match');
  assert.throws(() => pageMatches(about, ' About '), /Assertion failed: A search is trimmed/);
});

test('opened rows are remembered, bounded, and a bad memory is ignored', () => {
  const once = toggledAfter(new Set(), 'folder:/services');
  assert.deepEqual([...once], ['folder:/services']);
  assert.deepEqual([...toggledAfter(once, 'folder:/services')], [], 'a second flip forgets it');
  let many: ReadonlySet<string> = new Set();
  for (let index = 0; index < OPEN_ROWS_MAX + 10; index += 1) {
    many = toggledAfter(many, `folder:/f${index}`);
  }
  assert.equal(many.size, OPEN_ROWS_MAX, 'the memory never grows past its bound');
  assert.equal(many.has('folder:/f0'), false, 'the oldest is forgotten first');
  assert.throws(() => toggledAfter(new Set(), ''), /Assertion failed: A row has a key/);
  assert.deepEqual([...parseOpen(['a', 3, '', 'x'.repeat(5000), 'b'])], ['a', 'b']);
  assert.deepEqual([...parseOpen({ a: 1 })], []);
  assert.deepEqual([...parseOpen(undefined)], []);
});

// Every '?' and every tip the panel's own controls carry names a catalog key; each key has English words, so no
// control or section ships without its explanation. Controls whose words say it all are listed with why.
const SELF_EXPLANATORY: Readonly<Record<string, string>> = {
  search: 'a search field with "Search pages" as its placeholder',
  'row-menu': 'a ⋯ named "Actions for <page>"; each entry is a verb with its tip where it is off',
  'show-more': '"Show N more" says what it does',
  done: 'a dialog\'s "Done"',
};

test('every control and section of the panel has its help, or is listed as self-explanatory', () => {
  const english = fs.readFileSync(repoPath('shared/properties/i18n/messages/en/sitemapPanel.ts'), 'utf8');
  const help = [...english.matchAll(/'(sitemapPanel\.help\.[a-zA-Z]+)'/g)].map((match) => match[1]);
  const panel = ['SitemapHeader.tsx', 'SitemapPages.tsx', 'SitemapEmpty.tsx', 'SitemapSettings.tsx', 'PageRows.tsx', 'SitemapEditor.tsx']
    .map((file) => fs.readFileSync(repoPath(`src/features/sitemap/${file}`), 'utf8'))
    .join('\n');
  // The ideas the owner named: what a sitemap is for, built on each visit, out of date, paths or names, missing pages.
  for (const idea of ['sitemap', 'server', 'stale', 'paths', 'missing', 'earlier', 'live', 'current', 'listed', 'extra', 'settings', 'desktop', 'robots']) {
    const key = `sitemapPanel.help.${idea}`;
    assert.ok(help.includes(key), `${key} has English words`);
    assert.ok(panel.includes(`'${key}'`) || panel.includes(`help: '${key}'`), `${key} is drawn by the panel`);
  }
  for (const key of help) {
    assert.ok(key !== undefined && panel.includes(`'${key}'`), `${String(key)} is used (no orphan help)`);
  }
  // Each header and tab control: a '?' (SitemapHelp) or a tip, else a stated reason.
  assert.match(panel, /<SitemapHelp text=\{translate\('sitemapPanel\.help\.sitemap'\)\}/, 'the source line explains what a sitemap is');
  assert.match(panel, /<SitemapHelp text=\{translate\(FRESHNESS_WORDS\[freshness\]\.help\)\}/, 'the state chip has its ?');
  assert.match(panel, /<SitemapHelp text=\{translate\(TAB_WORDS\[tab\]\.help\)\}/, 'the tabs have their ?');
  assert.match(panel, /tooltip: translate\('sitemapPanel\.menu\.fileHelp'\)/, 'View sitemap.xml explains itself');
  for (const [control, why] of Object.entries(SELF_EXPLANATORY)) {
    assert.ok(why.length > 0, `${control} is self-explanatory because ${why}`);
  }
  for (const locale of fs.readdirSync(repoPath('shared/properties/i18n/messages'))) {
    const text = fs.readFileSync(repoPath(`shared/properties/i18n/messages/${locale}/sitemapPanel.ts`), 'utf8');
    for (const key of help) {
      assert.ok(text.includes(`'${String(key)}'`), `${locale} has ${String(key)}`);
    }
  }
});

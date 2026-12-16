// Goal: Enter in the preview URL bar opens what the typed address names (issue #157). `addressPath` turns a full URL or
// a bare path into the path alone, dropping query and hash, and names nothing for empty input; `addressTarget` picks
// a page file of that path first, then a route an integration injected (`injectRoute()`), and otherwise reports no
// match carrying the route. A trailing slash on either side is ignored, except that '/' stays the root.
// Method: bundle the pure module through the renderer's bundler (test/helpers/rendererModule.js) and call it with
// hand-picked addresses, pages and injected routes, valid and invalid.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type * as AddressModule from '../../../src/app/state/addressTarget.ts';
import type { WireInjectedRoute } from '../../../shared/ipc/ipcResults.ts';

const loadRenderer: unknown = createRequire(import.meta.url)('../../helpers/rendererModule.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isAddress = (value: unknown): value is typeof AddressModule =>
  isRecord(value) && typeof value['addressPath'] === 'function' && typeof value['addressTarget'] === 'function';

function load<T>(file: string, check: (value: unknown) => value is T): T {
  assert.ok(isLoader(loadRenderer), 'the renderer loader is a function');
  const loaded = loadRenderer(file);
  assert.ok(check(loaded), `${file} exports what this test calls`);
  return loaded;
}

const { addressPath, addressTarget } = load('src/app/state/addressTarget.ts', isAddress);

interface Page {
  readonly route: string;
  readonly file: string;
}

const injected = (route: string): WireInjectedRoute => ({ route, entrypoint: 'my-integration/styleguide.astro', from: 'my-integration', params: [] });

const pages: readonly Page[] = [
  { route: '/', file: 'src/pages/index.astro' },
  { route: '/about', file: 'src/pages/about.astro' },
  { route: '/blog/', file: 'src/pages/blog/index.astro' },
];
const routes: readonly WireInjectedRoute[] = [injected('/styleguide'), injected('/docs/'), injected('/about')];

test('addressPath takes the path of a full URL', () => {
  assert.equal(addressPath('http://localhost:4321/styleguide'), '/styleguide');
  assert.equal(addressPath('HTTPS://example.com/a/b'), '/a/b');
});

test('addressPath names the root for a URL with no path', () => {
  assert.equal(addressPath('http://localhost:4321'), '/');
  assert.equal(addressPath('http://localhost:4321/'), '/');
});

test('addressPath adds the leading slash to a bare path', () => {
  assert.equal(addressPath('styleguide'), '/styleguide');
  assert.equal(addressPath('/styleguide'), '/styleguide');
  assert.equal(addressPath('  about  '), '/about');
});

test('addressPath drops the query and the hash', () => {
  assert.equal(addressPath('/about?x=1'), '/about');
  assert.equal(addressPath('/about#team'), '/about');
  assert.equal(addressPath('http://localhost:4321/about?x=1#team'), '/about');
  assert.equal(addressPath('http://localhost:4321?x=1'), '/');
});

test('addressPath names nothing for empty or blank input', () => {
  assert.equal(addressPath(''), undefined);
  assert.equal(addressPath('   '), undefined);
  assert.equal(addressPath('\t\n'), undefined);
});

test('addressTarget finds a page file by its route', () => {
  const target = addressTarget('/about', pages, []);
  assert.equal(target.kind, 'page');
  assert.ok(target.kind === 'page');
  assert.equal(target.page.file, 'src/pages/about.astro');
});

test('addressTarget finds an injected route that has no page file', () => {
  const target = addressTarget('/styleguide', pages, routes);
  assert.equal(target.kind, 'injected');
  assert.ok(target.kind === 'injected');
  assert.equal(target.route.route, '/styleguide');
  assert.equal(target.route.from, 'my-integration');
});

test('addressTarget ignores a trailing slash on the typed route', () => {
  const page = addressTarget('/about/', pages, []);
  assert.ok(page.kind === 'page');
  assert.equal(page.page.route, '/about');
  const entry = addressTarget('/styleguide/', pages, routes);
  assert.ok(entry.kind === 'injected');
  assert.equal(entry.route.route, '/styleguide');
});

test('addressTarget ignores a trailing slash on the known route', () => {
  const page = addressTarget('/blog', pages, []);
  assert.ok(page.kind === 'page');
  assert.equal(page.page.route, '/blog/');
  const entry = addressTarget('/docs', pages, routes);
  assert.ok(entry.kind === 'injected');
  assert.equal(entry.route.route, '/docs/');
});

test('addressTarget opens the root page for "/"', () => {
  const target = addressTarget('/', pages, routes);
  assert.ok(target.kind === 'page');
  assert.equal(target.page.file, 'src/pages/index.astro');
});

test('addressTarget matches the root address only to the root page', () => {
  const target = addressTarget('/', [{ route: '/home', file: 'src/pages/home.astro' }], []);
  assert.deepEqual(target, { kind: 'none', route: '/' });
});

test('addressTarget prefers a page file over an injected route of the same path', () => {
  const target = addressTarget('/about', pages, routes);
  assert.equal(target.kind, 'page');
  assert.ok(target.kind === 'page');
  assert.equal(target.page.file, 'src/pages/about.astro');
});

test('addressTarget reports no match, carrying the route as typed', () => {
  assert.deepEqual(addressTarget('/missing', pages, routes), { kind: 'none', route: '/missing' });
  assert.deepEqual(addressTarget('/missing/', pages, routes), { kind: 'none', route: '/missing/' });
  assert.deepEqual(addressTarget('/styleguide', [], []), { kind: 'none', route: '/styleguide' });
});

test('addressTarget does not match a prefix or a longer path', () => {
  assert.equal(addressTarget('/abou', pages, routes).kind, 'none');
  assert.equal(addressTarget('/about/team', pages, routes).kind, 'none');
  assert.equal(addressTarget('/styleguides', pages, routes).kind, 'none');
});

test('the typed address flows from addressPath into addressTarget', () => {
  const route = addressPath('http://localhost:4321/styleguide/?theme=dark#top');
  assert.equal(route, '/styleguide/');
  assert.ok(route !== undefined);
  assert.equal(addressTarget(route, pages, routes).kind, 'injected');
});
